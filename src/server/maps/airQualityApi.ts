import type {
  AirQualitySnapshot,
  AqiIndexMetric,
  AqiScale,
  GeoCoordinates,
  HourlyAirQualityPoint,
  PollutantMetric,
} from '../../shared/airQualityModel.ts';
import { fetchOpenMeteoAirQuality } from '../../shared/openTelemetry.ts';
import { TtlCache } from '../cache.ts';
import {
  coordKey,
  fetchMapsJson,
  getMapsApiKey,
  rgbToHex,
  UpstreamApiError,
  warnFallback,
} from './mapsClient.ts';

const aqCache = new TtlCache<AirQualitySnapshot>(150, 10 * 60 * 1000);
const aqForecastCache = new TtlCache<{ points: HourlyAirQualityPoint[]; scale: AqiScale }>(
  150,
  20 * 60 * 1000
);

interface RawAqIndex {
  code?: string;
  displayName?: string;
  aqi?: number;
  aqiDisplay?: string;
  category?: string;
  dominantPollutant?: string;
  color?: { red?: number; green?: number; blue?: number };
}

interface RawAqResponse {
  dateTime?: string;
  regionCode?: string;
  indexes?: RawAqIndex[];
  pollutants?: Array<{
    code?: string;
    displayName?: string;
    fullName?: string;
    concentration?: { value?: number; units?: string };
    additionalInfo?: { sources?: string; effects?: string };
  }>;
  healthRecommendations?: AirQualitySnapshot['healthRecommendations'];
}

function mapRawIndex(idx?: RawAqIndex): AqiIndexMetric | null {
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
}

function mapRawAqSnapshot(data: RawAqResponse): AirQualitySnapshot {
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

  return {
    dateTime: data.dateTime ?? new Date().toISOString(),
    regionCode: data.regionCode ?? 'us',
    universalAqi: mapRawIndex(uaqiRaw),
    localAqi: mapRawIndex(localRaw ?? undefined),
    pollutants,
    healthRecommendations: data.healthRecommendations ?? {},
    dataSource: 'Google Maps Air Quality API',
  };
}

/** Fetches current air quality from Google Air Quality API with live Open-Meteo CAMS fallback. */
export async function fetchCurrentAirQuality(coords: GeoCoordinates): Promise<AirQualitySnapshot> {
  const key = `aq:${coordKey(coords.lat, coords.lng)}`;
  const cached = aqCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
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

      const snapshot = mapRawAqSnapshot(data);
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

/** Fetches a 24-hour hourly air quality forecast matching the active AQI scale. */
export async function fetchAirQualityForecast(
  coords: GeoCoordinates,
  preferredScale: AqiScale = 'uaqi'
): Promise<{ points: HourlyAirQualityPoint[]; scale: AqiScale }> {
  const cacheKey = `aqf:${coordKey(coords.lat, coords.lng)}:${preferredScale}`;
  const cached = aqForecastCache.get(cacheKey);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey && preferredScale === 'uaqi') {
    const nextHourMs = Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3_600_000;
    const endHourMs = nextHourMs + 23 * 3_600_000;

    interface RawForecastResponse {
      hourlyForecasts?: Array<{
        dateTime?: string;
        indexes?: Array<{
          code?: string;
          aqi?: number;
          category?: string;
          dominantPollutant?: string;
        }>;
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

export function clearAirQualityCaches(): void {
  aqCache.clear();
  aqForecastCache.clear();
}
