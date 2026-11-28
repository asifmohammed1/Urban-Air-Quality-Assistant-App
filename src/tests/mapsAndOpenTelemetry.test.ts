import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWebVttDataUrl,
  formatAudioBriefingText,
  formatFamilyAlertCard,
} from '../lib/briefingFormatter.ts';
import { forwardGeocodeAddress, reverseGeocodeCoordinates } from '../server/maps/geocodeApi.ts';
import { fetchNearbyCleanSanctuaries } from '../server/maps/placesApi.ts';
import { fetchCurrentWeather, fetchHourlyWeatherForecast } from '../server/maps/weatherApi.ts';
import {
  fetchOpenMeteoWeather,
  fetchOpenTelemetrySnapshot,
  fetchOverpassSanctuaries,
  geocodeOpenMeteo,
  reverseGeocodeNominatim,
} from '../shared/openTelemetry.ts';

const originalMapsKey = process.env.GOOGLE_MAPS_API_KEY;
const originalViteMapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;

afterEach(() => {
  vi.restoreAllMocks();
  process.env.GOOGLE_MAPS_API_KEY = originalMapsKey;
  process.env.VITE_GOOGLE_MAPS_API_KEY = originalViteMapsKey;
});

describe('briefingFormatter helpers', () => {
  it('formats audio briefings, WebVTT tracks, and shareable family alert cards', () => {
    const ctx = {
      locationLabel: 'Hyderabad, IN',
      householdName: 'Sharma Family',
      scaleName: 'US EPA AQI',
      aqiValue: 118,
      aqiDisplay: '118',
      badgeLabel: 'Sensitive Risk',
      pm25: 42.3,
      whoMultiple: '2.8',
      maskAdvice: 'Wear a fitted KN95/N95 mask outdoors.',
      inversionRisk: {
        severity: 'High' as const,
        score: 64,
        factors: ['Light wind'],
        summary: 'Evening cooling traps particulates.',
      },
      forecastWindows: {
        scale: 'us_epa' as const,
        cleanestWindow: {
          startIso: '2026-01-10T12:00:00Z',
          endIso: '2026-01-10T14:00:00Z',
          avgAqi: 72,
          label: '12 PM – 2 PM',
        },
        peakSmogWindow: {
          startIso: '2026-01-10T19:00:00Z',
          endIso: '2026-01-10T21:00:00Z',
          avgAqi: 145,
          label: '7 PM – 9 PM',
        },
        hourlySeries: [],
      },
    };

    const speech = formatAudioBriefingText(ctx);
    expect(speech).toContain('Hyderabad, IN');
    expect(speech).toContain('12 PM – 2 PM');
    expect(speech).toContain('Sharma Family');

    const card = formatFamilyAlertCard(ctx);
    expect(card).toContain('ClearHearth Air Alert — Hyderabad, IN');
    expect(card).toContain('Peak smog trap: 7 PM – 9 PM');

    const vtt = buildWebVttDataUrl(speech);
    expect(vtt.startsWith('data:text/vtt;charset=utf-8,WEBVTT')).toBe(true);
  });
});

describe('Server Google Maps weather, places & geocode clients', () => {
  it('parses Google Weather current & hourly responses with attribution header', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            currentTime: '2026-01-10T08:00:00Z',
            isDaytime: true,
            weatherCondition: { type: 'FOG', description: { text: 'Winter Fog' } },
            temperature: { degrees: 4 },
            feelsLikeTemperature: { degrees: 2 },
            relativeHumidity: 82,
            airPressure: { meanSeaLevelMillibars: 1024 },
            wind: { direction: { cardinal: 'NW' }, speed: { value: 3.5 } },
            visibility: { distance: 4 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            forecastHours: [
              {
                interval: { startTime: '2026-01-10T09:00:00Z' },
                temperature: { degrees: 5 },
                wind: { speed: { value: 6 } },
                relativeHumidity: 75,
                precipitation: { probability: { percent: 10 } },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const current = await fetchCurrentWeather({ lat: 41.1, lng: -111.2 });
    expect(current?.conditionText).toBe('Winter Fog');
    expect(current?.pressureHpa).toBe(1024);

    const hourly = await fetchHourlyWeatherForecast({ lat: 41.1, lng: -111.2 });
    expect(hourly).toHaveLength(1);
    expect(hourly[0].windSpeedKmh).toBe(6);
  });

  it('parses Google Places Nearby and Geocoding v4 endpoints with FieldMask headers', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            places: [
              {
                id: 'place-1',
                displayName: { text: 'Central Public Library' },
                formattedAddress: '100 Main St',
                primaryTypeDisplayName: { text: 'Public Library' },
                location: { latitude: 17.39, longitude: 78.49 },
                currentOpeningHours: { openNow: true },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ results: [{ formattedAddress: 'Banjara Hills, Hyderabad' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                formattedAddress: 'London, United Kingdom',
                location: { latitude: 51.5072, longitude: -0.1276 },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const sanctuaries = await fetchNearbyCleanSanctuaries({ lat: 17.385, lng: 78.486 });
    expect(sanctuaries).toHaveLength(1);
    expect(sanctuaries[0].name).toBe('Central Public Library');

    const address = await reverseGeocodeCoordinates({ lat: 17.385, lng: 78.486 });
    expect(address).toBe('Banjara Hills, Hyderabad');

    const forward = await forwardGeocodeAddress('London');
    expect(forward?.formattedAddress).toBe('London, United Kingdom');
  });
});

describe('Open-Meteo, Overpass & Nominatim fallback clients', () => {
  it('fetches Open-Meteo weather, Overpass sanctuaries, Nominatim, and Open-Meteo geocoding', async () => {
    const futureIso = new Date(Date.now() + 2 * 3_600_000).toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        if (input.startsWith('https://api.open-meteo.com')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                current: {
                  time: futureIso,
                  temperature_2m: 9,
                  apparent_temperature: 8,
                  relative_humidity_2m: 68,
                  pressure_msl: 1020,
                  wind_speed_10m: 5,
                  wind_direction_10m: 180,
                  weather_code: 45,
                  is_day: 1,
                },
                hourly: {
                  time: [futureIso],
                  temperature_2m: [9],
                  wind_speed_10m: [5],
                  relative_humidity_2m: [68],
                  precipitation_probability: [5],
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )
          );
        }
        if (input.includes('air-quality-api.open-meteo.com')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                current: { time: futureIso, us_aqi: 92, pm2_5: 31 },
                hourly: { time: [futureIso], us_aqi: [92], pm2_5: [31] },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )
          );
        }
        if (input.includes('overpass-api.de')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                elements: [
                  {
                    id: 101,
                    lat: 17.39,
                    lon: 78.49,
                    tags: { name: 'City Library', amenity: 'library', 'addr:city': 'Hyderabad' },
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )
          );
        }
        if (input.includes('geocoding-api.open-meteo.com')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                results: [
                  {
                    name: 'Hyderabad',
                    admin1: 'Telangana',
                    country: 'India',
                    latitude: 17.385,
                    longitude: 78.4867,
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              address: { city: 'Hyderabad', state: 'Telangana', country: 'India' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        );
      })
    );

    const wx = await fetchOpenMeteoWeather({ lat: 17.385, lng: 78.4867 });
    expect(wx.current.windDirectionCardinal).toBe('S');
    expect(wx.hourly).toHaveLength(1);

    const places = await fetchOverpassSanctuaries({ lat: 17.385, lng: 78.4867 });
    expect(places).toHaveLength(1);
    expect(places[0].category).toBe('Public Library');

    const geo = await geocodeOpenMeteo('Hyderabad');
    expect(geo?.formattedAddress).toBe('Hyderabad, Telangana, India');

    const rev = await reverseGeocodeNominatim({ lat: 17.385, lng: 78.4867 });
    expect(rev).toBe('Hyderabad, Telangana, India');

    const full = await fetchOpenTelemetrySnapshot({ lat: 17.385, lng: 78.4867 });
    expect(full.sanctuaries).toHaveLength(1);
    expect(full.weather?.conditionType).toBe('FOG');
  });
});
