import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpFetchError, safeFetchJson } from '../lib/http.ts';
import { TtlCache } from '../server/cache.ts';
import {
  askAirAdvisor,
  generateHouseholdActionPlan,
  synthesizeBriefingAudio,
} from '../server/geminiService.ts';
import { clearAirQualityCaches, fetchCurrentAirQuality } from '../server/maps/airQualityApi.ts';
import { UpstreamApiError } from '../server/maps/mapsClient.ts';
import { DEFAULT_HOUSEHOLD_PROFILE } from '../shared/airQualityModel.ts';
import { pickDifferentPreset, WINTER_SMOG_PRESETS } from '../shared/cityPresets.ts';
import { buildAdaptiveActionPlan, buildAdaptiveAdvisorAnswer } from '../shared/fallbackAdvisor.ts';
import {
  degreesToCardinal,
  fetchOpenMeteoAirQuality,
  wmoCodeToCondition,
} from '../shared/openTelemetry.ts';
import {
  advisorChatSchema,
  coordinatesSchema,
  geocodeQuerySchema,
  householdProfileSchema,
} from '../shared/validation.ts';

const originalMapsKey = process.env.GOOGLE_MAPS_API_KEY;
const originalViteMapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
const originalGeminiKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  clearAirQualityCaches();
  process.env.GOOGLE_MAPS_API_KEY = originalMapsKey;
  process.env.VITE_GOOGLE_MAPS_API_KEY = originalViteMapsKey;
  process.env.GEMINI_API_KEY = originalGeminiKey;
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

describe('Shared validation schemas & city presets', () => {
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
        currentAqi: 20,
        pm25UgM3: 110,
        householdSummary: '4 people',
      }).success
    ).toBe(false);
  });

  it('picks a deterministic non-duplicate city preset from the pool', () => {
    const current = WINTER_SMOG_PRESETS[0];
    const next = pickDifferentPreset(current.coords, 0);
    expect(next.id).not.toBe(current.id);
  });
});

describe('safeFetchJson, openTelemetry & fallbackAdvisor helpers', () => {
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

  it('safely handles malformed timestamps in Open-Meteo responses without RangeError', async () => {
    const futureIso = new Date(Date.now() + 2 * 3_600_000).toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            current: { time: 'not-a-date', us_aqi: 95, pm2_5: 32 },
            hourly: { time: ['bad-ts', futureIso], us_aqi: [95, 88], pm2_5: [32, 28] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    const bundle = await fetchOpenMeteoAirQuality({ lat: 17.385, lng: 78.4867 });
    expect(Number.isNaN(Date.parse(bundle.snapshot.dateTime))).toBe(false);
    expect(bundle.forecast).toHaveLength(1);
    expect(bundle.forecast[0].aqi).toBe(88);
  });

  it('generates deterministic fallback action plans and grounded advisor answers', () => {
    const plan = buildAdaptiveActionPlan(
      {
        locationName: 'Hyderabad, IN',
        coordinates: { lat: 17.385, lng: 78.4867 },
        householdProfile: DEFAULT_HOUSEHOLD_PROFILE,
        currentAqi: 132,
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
      },
      0
    );

    expect(plan.dailyRoutines).toHaveLength(4);
    expect(plan.indoorHacks).toHaveLength(3);
    expect(plan.sustainableSwaps).toHaveLength(3);
    expect(plan.headline).toContain('Hyderabad, IN');

    const answer = buildAdaptiveAdvisorAnswer({
      question: 'How do I build a DIY MERV-13 box fan filter?',
      locationName: 'Hyderabad, IN',
      coordinates: { lat: 17.385, lng: 78.4867 },
      mode: 'search_policy',
      currentAqi: 132,
      aqiScale: 'us_epa',
      pm25UgM3: 48,
      householdSummary: '4 people',
    });

    expect(answer.markdown).toContain('MERV-13');
    expect(answer.sources.length).toBeGreaterThan(0);
  });
});

describe('Server Maps & Gemini service resilience', () => {
  it('sends Google Maps solution attribution header and parses Air Quality response', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-maps-key';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          dateTime: '2026-01-10T10:00:00Z',
          regionCode: 'in',
          indexes: [
            {
              code: 'uaqi',
              displayName: 'Universal AQI',
              aqi: 62,
              category: 'Good air quality',
              dominantPollutant: 'pm25',
            },
          ],
          pollutants: [{ code: 'pm25', displayName: 'PM2.5', concentration: { value: 24 } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const snapshot = await fetchCurrentAirQuality({ lat: 17.385, lng: 78.4867 });
    expect(snapshot.dataSource).toBe('Google Maps Air Quality API');
    expect(snapshot.universalAqi?.aqi).toBe(62);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Goog-Maps-Solution-ID']).toBe('gmp_mcp_codeassist_v1_aistudio');
  });

  it('propagates quota errors on 429 and falls back to Open-Meteo on 403', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-maps-key';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED' } }), {
          status: 429,
        })
      )
    );
    await expect(fetchCurrentAirQuality({ lat: 28.61, lng: 77.2 })).rejects.toThrow(
      UpstreamApiError
    );

    const fallbackFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            current: { time: '2026-01-10T10:00', us_aqi: 112, pm2_5: 40 },
            hourly: { time: ['2026-01-10T10:00'], us_aqi: [112], pm2_5: [40] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fallbackFetch);

    const fallbackSnapshot = await fetchCurrentAirQuality({ lat: 40.76, lng: -111.89 });
    expect(fallbackSnapshot.dataSource).toContain('Open-Meteo');
  });

  it('falls back gracefully in Gemini service when GEMINI_API_KEY is unset', async () => {
    delete process.env.GEMINI_API_KEY;
    const plan = await generateHouseholdActionPlan({
      locationName: 'Milan, IT',
      coordinates: { lat: 45.4642, lng: 9.19 },
      householdProfile: DEFAULT_HOUSEHOLD_PROFILE,
      currentAqi: 120,
      aqiScale: 'us_epa',
      currentCategory: 'Unhealthy for Sensitive Groups',
      dominantPollutant: 'pm25',
      pm25UgM3: 44,
      no2Ppb: 25,
      inversionSeverity: 'High',
      inversionSummary: 'Valley stagnation.',
      cleanestWindowLabel: '2:00 PM - 4:00 PM',
      peakSmogWindowLabel: '8:00 PM - 10:00 PM',
      windSpeedKmh: 3.2,
      temperatureC: 4,
    });
    expect(plan.headline).toContain('Milan, IT');

    const answer = await askAirAdvisor({
      question: 'Best indoor shelters nearby?',
      locationName: 'Milan, IT',
      coordinates: { lat: 45.4642, lng: 9.19 },
      mode: 'maps_sanctuaries',
      currentAqi: 120,
      aqiScale: 'us_epa',
      pm25UgM3: 44,
      householdSummary: '4 people',
    });
    expect(answer.markdown).toContain('Milan, IT');

    const audio = await synthesizeBriefingAudio('Daily air quality briefing for Milan.');
    expect(audio).toBeNull();
  });
});
