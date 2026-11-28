import {
  haversineDistanceMeters,
  type AirQualitySnapshot,
  type AqiIndexMetric,
  type AqiScale,
  type CleanSanctuary,
  type GeoCoordinates,
  type HourlyAirQualityPoint,
  type HourlyWeatherPoint,
  type PollutantMetric,
  type WeatherSnapshot,
} from '../shared/airQualityModel.ts';
import {
  fetchOpenMeteoAirQuality,
  fetchOpenMeteoWeather,
  fetchOverpassSanctuaries,
  geocodeOpenMeteo,
  reverseGeocodeNominatim,
} from '../shared/openTelemetry.ts';
import { TtlCache } from './cache.ts';

const MAPS_ATTRIBUTION_HEADER = 'gmp_mcp_codeassist_v1_aistudio';
const REQUEST_TIMEOUT_MS = 10_000;

const aqCache = new TtlCache<AirQualitySnapshot>(150, 10 * 60 * 1000);
const aqForecastCache = new TtlCache<{ points: HourlyAirQualityPoint[]; scale: AqiScale }>(
  150,
  20 * 60 * 1000
);
const weatherCache = new TtlCache<WeatherSnapshot>(150, 10 * 60 * 1000);
const weatherForecastCache = new TtlCache<HourlyWeatherPoint[]>(150, 20 * 60 * 1000);
const placesCache = new TtlCache<CleanSanctuary[]>(150, 15 * 60 * 1000);
const reverseGeocodeCache = new TtlCache<string>(200, 30 * 60 * 1000);

export class UpstreamApiError extends Error {
  readonly status: number;
  readonly isQuotaExceeded: boolean;

  constructor(message: string, status: number, isQuotaExceeded = false) {
    super(message);
    this.name = 'UpstreamApiError';
    this.status = status;
    this.isQuotaExceeded = isQuotaExceeded;
  }
}

export function getMapsApiKey(): string {
  return (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
}

function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(3)},${lng.toFixed(3)}`;
}

function rgbToHex(color?: { red?: number; green?: number; blue?: number }): string {
  if (!color) return '#0f766e';
  const normalize = (val?: number): number => {
    if (val === undefined) return 0;
    return val <= 1 ? Math.round(val * 255) : Math.round(val);
  };
  const r = normalize(color.red).toString(16).padStart(2, '0');
  const g = normalize(color.green).toString(16).padStart(2, '0');
  const b = normalize(color.blue).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

async function fetchMapsJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Maps-Solution-ID': MAPS_ATTRIBUTION_HEADER,
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorMessage = `Google Maps Platform error (${response.status})`;
    let isQuotaExceeded = response.status === 429;
    try {
      const payload = (await response.json()) as { error?: { message?: string; status?: string } };
      if (payload.error?.message) errorMessage = payload.error.message;
      if (payload.error?.status === 'RESOURCE_EXHAUSTED') isQuotaExceeded = true;
    } catch {
      errorMessage = `Google Maps Platform error (${response.status})`;
    }
    throw new UpstreamApiError(errorMessage, response.status, isQuotaExceeded);
  }

  return (await response.json()) as T;
}

function warnFallback(service: string, error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`[ClearHearth] ${service} fallback activated: ${reason}`);
}

export async function fetchCurrentAirQuality(coords: GeoCoordinates): Promise<AirQualitySnapshot> {
  const key = `aq:${coordKey(coords.lat, coords.lng)}`;
  const cached = aqCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    interface RawAqResponse {
      dateTime?: string;
      regionCode?: string;
      indexes?: Array<{
        code?: string;
        displayName?: string;
        aqi?: number;
        aqiDisplay?: string;
        category?: string;
        dominantPollutant?: string;
        color?: { red?: number; green?: number; blue?: number };
      }>;
      pollutants?: Array<{
        code?: string;
        displayName?: string;
        fullName?: string;
        concentration?: { value?: number; units?: string };
        additionalInfo?: { sources?: string; effects?: string };
      }>;
      healthRecommendations?: AirQualitySnapshot['healthRecommendations'];
    }

    try {
      const data = await fetchMapsJson<RawAqResponse>(
        `https://airquality.googleapis.com/v1/currentConditions:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          body: JSON.stringify({
            universalAqi: true,
            location: { latitude: coords.lat, longitude: coords.lng },
            extraComputations: [
              'HEALTH_RECOMMENDATIONS',
              'DOMINANT_POLLUTANT_CONCENTRATION',
              'POLLUTANT_CONCENTRATION',
              'LOCAL_AQI',
              'POLLUTANT_ADDITIONAL_INFO',
            ],
            languageCode: 'en',
          }),
        }
      );

      const mapIndex = (idx?: NonNullable<RawAqResponse['indexes']>[number]): AqiIndexMetric | null => {
        if (!idx || typeof idx.aqi !== 'number') return null;
        return {
          code: idx.code ?? 'uaqi',
          displayName: idx.displayName ?? 'Air Quality Index',
          aqi: idx.aqi,
          aqiDisplay: idx.aqiDisplay ?? String(idx.aqi),
          category: idx.category ?? 'Unavailable',
          dominantPollutant: idx.dominantPollutant ?? 'pm25',
          colorHex: rgbToHex(idx.color),
        };
      };

      const uaqiRaw = data.indexes?.find((i) => i.code === 'uaqi') ?? data.indexes?.[0];
      const localRaw = data.indexes?.find((i) => i.code !== 'uaqi') ?? null;

      const pollutants: PollutantMetric[] = (data.pollutants ?? []).map((p) => ({
        code: p.code ?? 'unknown',
        displayName: p.displayName ?? p.code?.toUpperCase() ?? 'Pollutant',
        fullName: p.fullName ?? p.displayName ?? 'Air Pollutant',
        value: typeof p.concentration?.value === 'number' ? p.concentration.value : 0,
        units: p.concentration?.units ?? 'MICROGRAMS_PER_CUBIC_METER',
        sources: p.additionalInfo?.sources,
        effects: p.additionalInfo?.effects,
      }));

      const snapshot: AirQualitySnapshot = {
        dateTime: data.dateTime ?? new Date().toISOString(),
        regionCode: data.regionCode ?? 'us',
        universalAqi: mapIndex(uaqiRaw),
        localAqi: mapIndex(localRaw ?? undefined),
        pollutants,
        healthRecommendations: data.healthRecommendations ?? {},
        dataSource: 'Google Maps Air Quality API',
      };

      aqCache.set(key, snapshot);
      return snapshot;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('AirQuality', error);
    }
  }

  const bundle = await fetchOpenMeteoAirQuality(coords);
  aqCache.set(key, bundle.snapshot);
  aqForecastCache.set(`aqf:${coordKey(coords.lat, coords.lng)}:us_epa`, {
    points: bundle.forecast,
    scale: 'us_epa',
  });
  return bundle.snapshot;
}

export async function fetchAirQualityForecast(
  coords: GeoCoordinates,
  preferredScale: AqiScale = 'uaqi'
): Promise<{ points: HourlyAirQualityPoint[]; scale: AqiScale }> {
  const cacheKey = `aqf:${coordKey(coords.lat, coords.lng)}:${preferredScale}`;
  const cached = aqForecastCache.get(cacheKey);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey && preferredScale === 'uaqi') {
    const nextHourMs = Math.ceil(Date.now() / 3600000) * 3600000 + 3600000;
    const endHourMs = nextHourMs + 23 * 3600000;

    interface RawForecastResponse {
      hourlyForecasts?: Array<{
        dateTime?: string;
        indexes?: Array<{ code?: string; aqi?: number; category?: string; dominantPollutant?: string }>;
        pollutants?: Array<{ code?: string; concentration?: { value?: number } }>;
      }>;
    }

    try {
      const data = await fetchMapsJson<RawForecastResponse>(
        `https://airquality.googleapis.com/v1/forecast:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          body: JSON.stringify({
            universalAqi: true,
            location: { latitude: coords.lat, longitude: coords.lng },
            period: {
              startTime: new Date(nextHourMs).toISOString(),
              endTime: new Date(endHourMs).toISOString(),
            },
            pageSize: 24,
            languageCode: 'en',
            extraComputations: ['DOMINANT_POLLUTANT_CONCENTRATION'],
          }),
        }
      );

      const points: HourlyAirQualityPoint[] = (data.hourlyForecasts ?? []).map((entry) => {
        const uaqi = entry.indexes?.find((i) => i.code === 'uaqi') ?? entry.indexes?.[0];
        const pm25 = entry.pollutants?.find((p) => p.code === 'pm25')?.concentration?.value;
        return {
          dateTime: entry.dateTime ?? new Date().toISOString(),
          aqi: typeof uaqi?.aqi === 'number' ? uaqi.aqi : 50,
          category: uaqi?.category ?? 'Moderate',
          dominantPollutant: uaqi?.dominantPollutant ?? 'pm25',
          pm25Value: pm25,
        };
      });

      const result = { points, scale: 'uaqi' as const };
      aqForecastCache.set(cacheKey, result);
      return result;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('AirQualityForecast', error);
    }
  }

  const bundle = await fetchOpenMeteoAirQuality(coords);
  const result = { points: bundle.forecast, scale: 'us_epa' as const };
  aqForecastCache.set(`aqf:${coordKey(coords.lat, coords.lng)}:us_epa`, result);
  return result;
}

export async function fetchCurrentWeather(coords: GeoCoordinates): Promise<WeatherSnapshot | null> {
  const key = `wx:${coordKey(coords.lat, coords.lng)}`;
  const cached = weatherCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    interface RawWeatherResponse {
      currentTime?: string;
      isDaytime?: boolean;
      weatherCondition?: { type?: string; description?: { text?: string } };
      temperature?: { degrees?: number };
      feelsLikeTemperature?: { degrees?: number };
      relativeHumidity?: number;
      airPressure?: { meanSeaLevelMillibars?: number };
      wind?: { direction?: { cardinal?: string }; speed?: { value?: number } };
      visibility?: { distance?: number };
    }

    const url = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('location.latitude', String(coords.lat));
    url.searchParams.set('location.longitude', String(coords.lng));

    try {
      const data = await fetchMapsJson<RawWeatherResponse>(url.toString(), { method: 'GET' });
      const snapshot: WeatherSnapshot = {
        currentTime: data.currentTime ?? new Date().toISOString(),
        conditionText: data.weatherCondition?.description?.text ?? 'Clear',
        conditionType: data.weatherCondition?.type ?? 'CLEAR',
        temperatureC: data.temperature?.degrees ?? 10,
        feelsLikeC: data.feelsLikeTemperature?.degrees ?? data.temperature?.degrees ?? 10,
        relativeHumidity: data.relativeHumidity ?? 50,
        windSpeedKmh: data.wind?.speed?.value ?? 8,
        windDirectionCardinal: data.wind?.direction?.cardinal ?? 'CALM',
        pressureHpa: data.airPressure?.meanSeaLevelMillibars ?? 1015,
        visibilityKm: data.visibility?.distance ?? 10,
        isDaytime: data.isDaytime ?? true,
      };
      weatherCache.set(key, snapshot);
      return snapshot;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('CurrentWeather', error);
    }
  }

  try {
    const bundle = await fetchOpenMeteoWeather(coords);
    weatherCache.set(key, bundle.current);
    weatherForecastCache.set(`wxf:${coordKey(coords.lat, coords.lng)}`, bundle.hourly);
    return bundle.current;
  } catch (error) {
    warnFallback('OpenMeteoWeather', error);
    return null;
  }
}

export async function fetchHourlyWeatherForecast(coords: GeoCoordinates): Promise<HourlyWeatherPoint[]> {
  const key = `wxf:${coordKey(coords.lat, coords.lng)}`;
  const cached = weatherForecastCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    interface RawHourlyWeatherResponse {
      forecastHours?: Array<{
        interval?: { startTime?: string };
        temperature?: { degrees?: number };
        wind?: { speed?: { value?: number } };
        relativeHumidity?: number;
        precipitation?: { probability?: { percent?: number } };
      }>;
    }

    const url = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('location.latitude', String(coords.lat));
    url.searchParams.set('location.longitude', String(coords.lng));
    url.searchParams.set('hours', '24');
    url.searchParams.set('pageSize', '24');

    try {
      const data = await fetchMapsJson<RawHourlyWeatherResponse>(url.toString(), { method: 'GET' });
      const points: HourlyWeatherPoint[] = (data.forecastHours ?? []).map((h) => ({
        startTime: h.interval?.startTime ?? new Date().toISOString(),
        temperatureC: h.temperature?.degrees ?? 10,
        windSpeedKmh: h.wind?.speed?.value ?? 8,
        relativeHumidity: h.relativeHumidity ?? 50,
        precipitationPercent: h.precipitation?.probability?.percent ?? 0,
      }));
      weatherForecastCache.set(key, points);
      return points;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('WeatherForecast', error);
    }
  }

  try {
    const bundle = await fetchOpenMeteoWeather(coords);
    weatherCache.set(`wx:${coordKey(coords.lat, coords.lng)}`, bundle.current);
    weatherForecastCache.set(key, bundle.hourly);
    return bundle.hourly;
  } catch (error) {
    warnFallback('OpenMeteoForecast', error);
    return [];
  }
}

export async function fetchNearbyCleanSanctuaries(coords: GeoCoordinates): Promise<CleanSanctuary[]> {
  const key = `places:${coordKey(coords.lat, coords.lng)}`;
  const cached = placesCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    interface RawPlacesResponse {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        primaryType?: string;
        primaryTypeDisplayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
        googleMapsUri?: string;
        currentOpeningHours?: { openNow?: boolean };
      }>;
    }

    try {
      const data = await fetchMapsJson<RawPlacesResponse>(
        'https://places.googleapis.com/v1/places:searchNearby',
        {
          method: 'POST',
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.googleMapsUri,places.currentOpeningHours.openNow',
          },
          body: JSON.stringify({
            includedTypes: [
              'library',
              'museum',
              'community_center',
              'pharmacy',
              'subway_station',
              'train_station',
            ],
            maxResultCount: 8,
            rankPreference: 'DISTANCE',
            locationRestriction: {
              circle: { center: { latitude: coords.lat, longitude: coords.lng }, radius: 4000 },
            },
            languageCode: 'en',
          }),
        }
      );

      const results: CleanSanctuary[] = [];
      for (const p of data.places ?? []) {
        const lat = p.location?.latitude;
        const lng = p.location?.longitude;
        if (typeof lat !== 'number' || typeof lng !== 'number') continue;
        results.push({
          id: p.id ?? `${lat}-${lng}`,
          name: p.displayName?.text ?? 'Community Location',
          address: p.formattedAddress ?? 'Address unavailable',
          category: p.primaryTypeDisplayName?.text ?? p.primaryType ?? 'Indoor Space',
          lat,
          lng,
          openNow: p.currentOpeningHours?.openNow ?? null,
          mapsUri: p.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
          distanceMeters: haversineDistanceMeters(coords, { lat, lng }),
        });
      }

      placesCache.set(key, results);
      return results;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('PlacesNearby', error);
    }
  }

  const osmResults = await fetchOverpassSanctuaries(coords);
  placesCache.set(key, osmResults);
  return osmResults;
}

export async function reverseGeocodeCoordinates(coords: GeoCoordinates): Promise<string> {
  const cacheKey = `rev:${coordKey(coords.lat, coords.lng)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
      url.searchParams.set('location.latitude', String(coords.lat));
      url.searchParams.set('location.longitude', String(coords.lng));
      url.searchParams.set('languageCode', 'en');

      const data = await fetchMapsJson<{ results?: Array<{ formattedAddress?: string }> }>(
        url.toString(),
        {
          method: 'GET',
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'results.formattedAddress',
          },
        }
      );
      const resolved = data.results?.[0]?.formattedAddress;
      if (resolved) {
        reverseGeocodeCache.set(cacheKey, resolved);
        return resolved;
      }
    } catch (error) {
      warnFallback('ReverseGeocode', error);
    }
  }

  const nomResolved = await reverseGeocodeNominatim(coords);
  if (nomResolved) {
    reverseGeocodeCache.set(cacheKey, nomResolved);
    return nomResolved;
  }

  return `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`;
}

export async function forwardGeocodeAddress(
  address: string
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const apiKey = getMapsApiKey();

  if (apiKey) {
    try {
      const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(address)}?languageCode=en`;
      const data = await fetchMapsJson<{
        results?: Array<{ formattedAddress?: string; location?: { latitude?: number; longitude?: number } }>;
      }>(url, {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'results.location,results.formattedAddress',
        },
      });

      const first = data.results?.[0];
      const lat = first?.location?.latitude;
      const lng = first?.location?.longitude;
      if (typeof lat === 'number' && typeof lng === 'number') {
        return { lat, lng, formattedAddress: first?.formattedAddress ?? address };
      }
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('ForwardGeocode', error);
    }
  }

  return geocodeOpenMeteo(address);
}
