import {
  analyzeForecastWindows,
  assessWinterInversionRisk,
  getAqiSeverityMeta,
  haversineDistanceMeters,
  WHO_24H_PM25_LIMIT,
  type AirQualitySnapshot,
  type CleanSanctuary,
  type EnvironmentTelemetry,
  type GeoCoordinates,
  type HourlyAirQualityPoint,
  type HourlyWeatherPoint,
  type PollutantMetric,
  type WeatherSnapshot,
} from './airQualityModel.ts';

const OPEN_FETCH_TIMEOUT_MS = 9000;

export function degreesToCardinal(deg?: number): string {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return 'CALM';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

export function wmoCodeToCondition(code?: number): { text: string; type: string } {
  if (code === undefined || code === 0) return { text: 'Clear sky', type: 'CLEAR' };
  if (code <= 3) return { text: 'Partly cloudy', type: 'PARTLY_CLOUDY' };
  if (code === 45 || code === 48) return { text: 'Fog / Winter Haze', type: 'FOG' };
  if (code >= 51 && code <= 67) return { text: 'Rain / Drizzle', type: 'RAIN' };
  if (code >= 71 && code <= 77) return { text: 'Snow', type: 'SNOW' };
  if (code >= 80 && code <= 82) return { text: 'Rain showers', type: 'SHOWERS' };
  if (code >= 95) return { text: 'Thunderstorm', type: 'THUNDERSTORM' };
  return { text: 'Cloudy', type: 'CLOUDY' };
}

function buildUsEpaRecommendations(usAqi: number): AirQualitySnapshot['healthRecommendations'] {
  if (usAqi <= 50) {
    return {
      generalPopulation: 'Air quality is satisfactory. Ideal time for natural cross-ventilation.',
      children: 'Safe for normal outdoor play and school recess.',
    };
  }
  if (usAqi <= 100) {
    return {
      generalPopulation: 'Moderate particulate load. Sensitive groups should limit heavy roadside exercise.',
      children: 'Keep high-exertion outdoor play short if coughing or wheezing occurs.',
    };
  }
  if (usAqi <= 150) {
    return {
      generalPopulation: 'Unhealthy for sensitive groups. Shift errands to cleaner midday hours.',
      children: 'Children, seniors, and asthma-prone residents should wear fitted KN95/N95 masks outdoors.',
    };
  }
  return {
    generalPopulation: 'Unhealthy urban smog level. Keep windows sealed, run HEPA/MERV-13 filtration, and wear N95 outdoors.',
    children: 'Move children and older adults to filtered indoor spaces and avoid roadside exposure.',
  };
}

function selectDominantPollutant(pm25: number, pm10: number, no2: number, o3: number): string {
  const candidates = [
    { code: 'pm25', ratio: pm25 / WHO_24H_PM25_LIMIT },
    { code: 'pm10', ratio: pm10 / 45 },
    { code: 'no2', ratio: no2 / 25 },
    { code: 'o3', ratio: o3 / 100 },
  ];
  candidates.sort((a, b) => b.ratio - a.ratio);
  return candidates[0].code;
}

export async function fetchOpenMeteoAirQuality(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<{ snapshot: AirQualitySnapshot; forecast: HourlyAirQualityPoint[] }> {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.searchParams.set('latitude', String(coords.lat));
  url.searchParams.set('longitude', String(coords.lng));
  url.searchParams.set('current', 'us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,sulphur_dioxide');
  url.searchParams.set('hourly', 'us_aqi,pm2_5');
  url.searchParams.set('forecast_days', '2');
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url.toString(), {
    signal: signal ?? AbortSignal.timeout(OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Open-Meteo Air Quality request failed (${response.status}).`);
  }

  const raw = (await response.json()) as {
    current?: {
      time?: string;
      us_aqi?: number;
      pm2_5?: number;
      pm10?: number;
      nitrogen_dioxide?: number;
      ozone?: number;
      carbon_monoxide?: number;
      sulphur_dioxide?: number;
    };
    hourly?: {
      time?: string[];
      us_aqi?: Array<number | null>;
      pm2_5?: Array<number | null>;
    };
  };

  const cur = raw.current ?? {};
  const usAqi = Math.round(cur.us_aqi ?? 50);
  const pm25 = Number(cur.pm2_5 ?? 12);
  const pm10 = Number(cur.pm10 ?? 20);
  const no2 = Number(cur.nitrogen_dioxide ?? 15);
  const o3 = Number(cur.ozone ?? 40);
  const co = Number(cur.carbon_monoxide ?? 250);
  const so2 = Number(cur.sulphur_dioxide ?? 5);

  const meta = getAqiSeverityMeta(usAqi, true);
  const dominantPollutant = selectDominantPollutant(pm25, pm10, no2, o3);

  const pollutants: PollutantMetric[] = [
    { code: 'pm25', displayName: 'PM2.5', fullName: 'Fine particulate matter (<2.5 µm)', value: pm25, units: 'MICROGRAMS_PER_CUBIC_METER' },
    { code: 'pm10', displayName: 'PM10', fullName: 'Inhalable particulate matter (<10 µm)', value: pm10, units: 'MICROGRAMS_PER_CUBIC_METER' },
    { code: 'no2', displayName: 'NO2', fullName: 'Nitrogen dioxide', value: no2, units: 'MICROGRAMS_PER_CUBIC_METER' },
    { code: 'o3', displayName: 'O3', fullName: 'Ground-level ozone', value: o3, units: 'MICROGRAMS_PER_CUBIC_METER' },
    { code: 'co', displayName: 'CO', fullName: 'Carbon monoxide', value: co, units: 'MICROGRAMS_PER_CUBIC_METER' },
    { code: 'so2', displayName: 'SO2', fullName: 'Sulfur dioxide', value: so2, units: 'MICROGRAMS_PER_CUBIC_METER' },
  ];

  const snapshot: AirQualitySnapshot = {
    dateTime: cur.time ? new Date(cur.time).toISOString() : new Date().toISOString(),
    regionCode: 'global',
    universalAqi: {
      code: 'us_epa',
      displayName: 'US EPA AQI',
      aqi: usAqi,
      aqiDisplay: String(usAqi),
      category: meta.level,
      dominantPollutant,
      colorHex: meta.hex,
    },
    localAqi: null,
    pollutants,
    healthRecommendations: buildUsEpaRecommendations(usAqi),
    dataSource: 'Open-Meteo CAMS Atmospheric Model',
  };

  const times = raw.hourly?.time ?? [];
  const aqis = raw.hourly?.us_aqi ?? [];
  const pm25s = raw.hourly?.pm2_5 ?? [];
  const nowMs = Date.now();
  const forecast: HourlyAirQualityPoint[] = [];

  for (let i = 0; i < times.length && forecast.length < 24; i++) {
    const tMs = new Date(times[i]).getTime();
    if (!Number.isNaN(tMs) && tMs < nowMs - 3600000) continue;
    const rawAqi = aqis[i];
    const hAqi = typeof rawAqi === 'number' ? Math.round(rawAqi) : usAqi;
    const rawPm = pm25s[i];
    forecast.push({
      dateTime: new Date(times[i]).toISOString(),
      aqi: hAqi,
      category: getAqiSeverityMeta(hAqi, true).level,
      dominantPollutant,
      pm25Value: typeof rawPm === 'number' ? rawPm : undefined,
    });
  }

  return { snapshot, forecast };
}

export async function fetchOpenMeteoWeather(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<{ current: WeatherSnapshot; hourly: HourlyWeatherPoint[] }> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(coords.lat));
  url.searchParams.set('longitude', String(coords.lng));
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,pressure_msl,wind_speed_10m,wind_direction_10m,weather_code,is_day');
  url.searchParams.set('hourly', 'temperature_2m,wind_speed_10m,relative_humidity_2m,precipitation_probability');
  url.searchParams.set('forecast_days', '2');
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url.toString(), {
    signal: signal ?? AbortSignal.timeout(OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Open-Meteo Weather request failed (${response.status}).`);
  }

  const raw = (await response.json()) as {
    current?: {
      time?: string;
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      pressure_msl?: number;
      wind_speed_10m?: number;
      wind_direction_10m?: number;
      weather_code?: number;
      is_day?: number;
    };
    hourly?: {
      time?: string[];
      temperature_2m?: Array<number | null>;
      wind_speed_10m?: Array<number | null>;
      relative_humidity_2m?: Array<number | null>;
      precipitation_probability?: Array<number | null>;
    };
  };

  const c = raw.current ?? {};
  const cond = wmoCodeToCondition(c.weather_code);
  const current: WeatherSnapshot = {
    currentTime: c.time ? new Date(c.time).toISOString() : new Date().toISOString(),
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

  const times = raw.hourly?.time ?? [];
  const nowMs = Date.now();
  const hourly: HourlyWeatherPoint[] = [];

  for (let i = 0; i < times.length && hourly.length < 24; i++) {
    const tMs = new Date(times[i]).getTime();
    if (!Number.isNaN(tMs) && tMs < nowMs - 3600000) continue;
    hourly.push({
      startTime: new Date(times[i]).toISOString(),
      temperatureC: raw.hourly?.temperature_2m?.[i] ?? current.temperatureC,
      windSpeedKmh: raw.hourly?.wind_speed_10m?.[i] ?? current.windSpeedKmh,
      relativeHumidity: Math.round(raw.hourly?.relative_humidity_2m?.[i] ?? current.relativeHumidity),
      precipitationPercent: Math.round(raw.hourly?.precipitation_probability?.[i] ?? 0),
    });
  }

  return { current, hourly };
}

export async function fetchOverpassSanctuaries(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<CleanSanctuary[]> {
  const query = `[out:json][timeout:6];(node["amenity"~"^(library|community_centre|pharmacy)$"](around:3500,${coords.lat},${coords.lng});node["tourism"="museum"](around:3500,${coords.lat},${coords.lng});node["railway"~"^(station|subway_entrance)$"](around:3500,${coords.lat},${coords.lng}););out body 16;`;
  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: signal ?? AbortSignal.timeout(7000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!response.ok) return [];

    const raw = (await response.json()) as {
      elements?: Array<{ id: number; lat?: number; lon?: number; tags?: Record<string, string> }>;
    };
    const seen = new Set<string>();
    const results: CleanSanctuary[] = [];

    for (const el of raw.elements ?? []) {
      if (typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
      const name = el.tags?.name || el.tags?.['name:en'];
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());

      const category =
        el.tags?.amenity === 'library'
          ? 'Public Library'
          : el.tags?.amenity === 'community_centre'
            ? 'Community Center'
            : el.tags?.amenity === 'pharmacy'
              ? 'Pharmacy'
              : el.tags?.tourism === 'museum'
                ? 'Museum'
                : 'Rail / Metro Hub';

      const street = [el.tags?.['addr:housenumber'], el.tags?.['addr:street']].filter(Boolean).join(' ');
      results.push({
        id: `osm-${el.id}`,
        name,
        address: street || el.tags?.['addr:suburb'] || el.tags?.['addr:city'] || `${el.lat.toFixed(4)}, ${el.lon.toFixed(4)}`,
        category,
        lat: el.lat,
        lng: el.lon,
        openNow: null,
        mapsUri: `https://www.openstreetmap.org/?mlat=${el.lat}&mlon=${el.lon}#map=16/${el.lat}/${el.lon}`,
        distanceMeters: haversineDistanceMeters(coords, { lat: el.lat, lng: el.lon }),
      });
    }

    return results.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 8);
  } catch {
    return [];
  }
}

export async function geocodeOpenMeteo(
  address: string,
  signal?: AbortSignal
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', address);
  url.searchParams.set('count', '1');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const response = await fetch(url.toString(), {
    signal: signal ?? AbortSignal.timeout(OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return null;

  const raw = (await response.json()) as {
    results?: Array<{ name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number }>;
  };
  const match = raw.results?.[0];
  if (!match || typeof match.latitude !== 'number' || typeof match.longitude !== 'number') {
    return null;
  }

  return {
    lat: match.latitude,
    lng: match.longitude,
    formattedAddress: [match.name, match.admin1, match.country].filter(Boolean).join(', ') || address,
  };
}

export async function reverseGeocodeNominatim(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.lat}&lon=${coords.lng}&zoom=12`;
    const response = await fetch(url, {
      signal: signal ?? AbortSignal.timeout(5000),
      headers: { 'Accept-Language': 'en' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: { city?: string; town?: string; village?: string; state?: string; country?: string };
    };
    const city = data.address?.city || data.address?.town || data.address?.village;
    const concise = [city, data.address?.state, data.address?.country].filter(Boolean).join(', ');
    return concise || data.display_name || null;
  } catch {
    return null;
  }
}

export async function fetchOpenTelemetrySnapshot(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<EnvironmentTelemetry> {
  const [aqBundle, wxBundle, sanctuaries] = await Promise.all([
    fetchOpenMeteoAirQuality(coords, signal),
    fetchOpenMeteoWeather(coords, signal).catch(() => null),
    fetchOverpassSanctuaries(coords, signal),
  ]);

  const weather = wxBundle?.current ?? null;
  const inversionRisk = assessWinterInversionRisk(weather, aqBundle.snapshot);
  const forecastWindows = analyzeForecastWindows(aqBundle.forecast, wxBundle?.hourly ?? [], 'us_epa');

  return {
    resolvedAddress: `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`,
    airQuality: aqBundle.snapshot,
    weather,
    inversionRisk,
    forecastWindows,
    sanctuaries,
  };
}
