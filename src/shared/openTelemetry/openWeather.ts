import type { GeoCoordinates, HourlyWeatherPoint, WeatherSnapshot } from '../airQualityModel.ts';
import {
  composeSignal,
  degreesToCardinal,
  OPEN_FETCH_TIMEOUT_MS,
  toSafeIsoTime,
  wmoCodeToCondition,
} from './openHttp.ts';

interface OpenMeteoCurrentWeather {
  time?: string;
  temperature_2m?: number;
  apparent_temperature?: number;
  relative_humidity_2m?: number;
  pressure_msl?: number;
  wind_speed_10m?: number;
  wind_direction_10m?: number;
  weather_code?: number;
  is_day?: number;
}

interface OpenMeteoHourlyWeather {
  time?: string[];
  temperature_2m?: Array<number | null>;
  wind_speed_10m?: Array<number | null>;
  relative_humidity_2m?: Array<number | null>;
  precipitation_probability?: Array<number | null>;
}

function mapHourlyWeatherSeries(
  hourly: OpenMeteoHourlyWeather | undefined,
  current: WeatherSnapshot
): HourlyWeatherPoint[] {
  const times = hourly?.time ?? [];
  const cutoffMs = Date.now() - 3_600_000;
  const points: HourlyWeatherPoint[] = [];

  for (let i = 0; i < times.length && points.length < 24; i++) {
    const iso = toSafeIsoTime(times[i]);
    if (!iso || new Date(iso).getTime() < cutoffMs) continue;
    points.push({
      startTime: iso,
      temperatureC: hourly?.temperature_2m?.[i] ?? current.temperatureC,
      windSpeedKmh: hourly?.wind_speed_10m?.[i] ?? current.windSpeedKmh,
      relativeHumidity: Math.round(hourly?.relative_humidity_2m?.[i] ?? current.relativeHumidity),
      precipitationPercent: Math.round(hourly?.precipitation_probability?.[i] ?? 0),
    });
  }
  return points;
}

/** Fetches live Open-Meteo current meteorological snapshot and 24-hour forecast. */
export async function fetchOpenMeteoWeather(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<{ current: WeatherSnapshot; hourly: HourlyWeatherPoint[] }> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(coords.lat));
  url.searchParams.set('longitude', String(coords.lng));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,pressure_msl,wind_speed_10m,wind_direction_10m,weather_code,is_day'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,wind_speed_10m,relative_humidity_2m,precipitation_probability'
  );
  url.searchParams.set('forecast_days', '2');
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url.toString(), {
    signal: composeSignal(signal, OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Open-Meteo Weather request failed (${response.status}).`);
  }

  const raw = (await response.json()) as {
    current?: OpenMeteoCurrentWeather;
    hourly?: OpenMeteoHourlyWeather;
  };
  const c = raw.current ?? {};
  const cond = wmoCodeToCondition(c.weather_code);

  const current: WeatherSnapshot = {
    currentTime: toSafeIsoTime(c.time) ?? new Date().toISOString(),
    conditionText: cond.text,
    conditionType: cond.type,
    temperatureC: c.temperature_2m ?? 15,
    feelsLikeC: c.apparent_temperature ?? c.temperature_2m ?? 15,
    relativeHumidity: Math.round(c.relative_humidity_2m ?? 50),
    windSpeedKmh: c.wind_speed_10m ?? 8,
    windDirectionCardinal: degreesToCardinal(c.wind_direction_10m),
    pressureHpa: c.pressure_msl ?? 1015,
    visibilityKm: 10,
    isDaytime: c.is_day !== 0,
  };

  return { current, hourly: mapHourlyWeatherSeries(raw.hourly, current) };
}
