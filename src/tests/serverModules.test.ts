import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpFetchError, safeFetchJson } from '../lib/http.ts';
import { TtlCache } from '../server/cache.ts';
import {
  advisorChatSchema,
  coordinatesSchema,
  geocodeQuerySchema,
  householdProfileSchema,
} from '../server/validation.ts';
import { DEFAULT_HOUSEHOLD_PROFILE } from '../shared/airQualityModel.ts';
import { buildAdaptiveActionPlan, buildAdaptiveAdvisorAnswer } from '../shared/fallbackAdvisor.ts';
import { degreesToCardinal, wmoCodeToCondition } from '../shared/openTelemetry.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('TtlCache', () => {
  it('stores and retrieves items within TTL and evicts oldest entry past maxEntries', () => {
    const cache = new TtlCache<number>(2, 5000);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('expires entries after TTL elapses', () => {
    vi.useFakeTimers();
    const cache = new TtlCache<string>(10, 1000);
    cache.set('key', 'value');
    expect(cache.get('key')).toBe('value');

    vi.advanceTimersByTime(1500);
    expect(cache.get('key')).toBeUndefined();
  });
});

describe('API validation schemas', () => {
  it('validates geographic coordinate bounds strictly', () => {
    expect(coordinatesSchema.safeParse({ lat: 40.76, lng: -111.89 }).success).toBe(true);
    expect(coordinatesSchema.safeParse({ lat: 95, lng: 0 }).success).toBe(false);
    expect(coordinatesSchema.safeParse({ lat: 0, lng: 200 }).success).toBe(false);
  });

  it('rejects malformed household profile inputs', () => {
    const invalid = householdProfileSchema.safeParse({
      householdName: '',
      householdSize: 0,
      sensitiveGroups: ['unknown'],
      commuteMode: 'jetpack',
      dailyCommuteKm: -5,
      heatingSource: 'natural_gas',
      filtrationLevel: 'hepa_purifier',
      homeSizeSqM: 100,
    });
    expect(invalid.success).toBe(false);
  });

  it('validates advisor question length and geocode queries', () => {
    expect(geocodeQuerySchema.safeParse({ address: 'a' }).success).toBe(false);
    expect(geocodeQuerySchema.safeParse({ address: 'Hyderabad, IN' }).success).toBe(true);
    expect(
      advisorChatSchema.safeParse({
        question: 'x',
        locationName: 'Delhi',
        coordinates: { lat: 28.6, lng: 77.2 },
        mode: 'search_policy',
        currentUaqi: 20,
        pm25UgM3: 110,
        householdSummary: '4 people',
      }).success
    ).toBe(false);
  });
});

describe('safeFetchJson & shared openTelemetry/fallbackAdvisor helpers', () => {
  it('throws HttpFetchError when upstream returns HTML 404/502 page instead of JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html><body>404 Not Found</body></html>', {
          status: 404,
          headers: { 'content-type': 'text/html' },
        })
      )
    );

    await expect(safeFetchJson('/api/environment')).rejects.toThrow(HttpFetchError);
  });

  it('parses valid JSON responses cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
    );

    await expect(safeFetchJson<{ ok: boolean }>('/api/config/maps')).resolves.toEqual({ ok: true });
  });

  it('converts wind bearings and WMO weather codes cleanly', () => {
    expect(degreesToCardinal(0)).toBe('N');
    expect(degreesToCardinal(90)).toBe('E');
    expect(degreesToCardinal(undefined)).toBe('CALM');
    expect(wmoCodeToCondition(45).type).toBe('FOG');
    expect(wmoCodeToCondition(0).type).toBe('CLEAR');
  });

  it('generates structured fallback action plans and grounded advisor answers', () => {
    const plan = buildAdaptiveActionPlan({
      locationName: 'Hyderabad, IN',
      coordinates: { lat: 17.385, lng: 78.4867 },
      householdProfile: DEFAULT_HOUSEHOLD_PROFILE,
      currentUaqi: 132,
      aqiScale: 'us_epa',
      currentCategory: 'Sensitive Risk',
      dominantPollutant: 'pm25',
      pm25UgM3: 48,
      no2Ppb: 22,
      inversionSeverity: 'High',
      inversionSummary: 'Calm evening winds trap urban haze.',
      cleanestWindowLabel: '1:00 PM - 3:00 PM',
      peakSmogWindowLabel: '7:00 PM - 10:00 PM',
      windSpeedKmh: 4,
      temperatureC: 14,
    });

    expect(plan.dailyRoutines).toHaveLength(4);
    expect(plan.indoorHacks).toHaveLength(3);
    expect(plan.sustainableSwaps).toHaveLength(3);
    expect(plan.headline).toContain('Hyderabad, IN');

    const answer = buildAdaptiveAdvisorAnswer({
      question: 'How do I build a DIY MERV-13 box fan filter?',
      locationName: 'Hyderabad, IN',
      coordinates: { lat: 17.385, lng: 78.4867 },
      mode: 'search_policy',
      currentUaqi: 132,
      aqiScale: 'us_epa',
      pm25UgM3: 48,
      householdSummary: '4 people',
    });

    expect(answer.markdown).toContain('MERV-13');
    expect(answer.sources.length).toBeGreaterThan(0);
  });
});
