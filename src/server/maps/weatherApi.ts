import type {
  GeoCoordinates,
  HourlyWeatherPoint,
  WeatherSnapshot,
} from '../../shared/airQualityModel.ts';
import { fetchOpenMeteoWeather } from '../../shared/openTelemetry.ts';
import { TtlCache } from '../cache.ts';
import {
  coordKey,
  fetchMapsJson,
  getMapsApiKey,
  UpstreamApiError,
  warnFallback,
} from './mapsClient.ts';

const weatherCache = new TtlCache<WeatherSnapshot>(150, 10 * 60 * 1000);
const weatherForecastCache = new TtlCache<HourlyWeatherPoint[]>(150, 20 * 60 * 1000);

/** Fetches current weather conditions from Google Weather API with Open-Meteo fallback. */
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

/** Fetches 24-hour meteorological forecast from Google Weather API with Open-Meteo fallback. */
export async function fetchHourlyWeatherForecast(
  coords: GeoCoordinates
): Promise<HourlyWeatherPoint[]> {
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
