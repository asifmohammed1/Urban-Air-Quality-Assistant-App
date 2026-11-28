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

function composeSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeoutSignal]) : signal;
}

/** Converts wind bearing degrees (0-360) into an 8-point compass cardinal label. */
export function degreesToCardinal(deg?: number): string {
  if (typeof deg !== 'number' || Number.isNaN(deg)) return 'CALM';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((deg % 360) / 45) % 8];
}

/** Maps a WMO weather interpretation code into a human-readable condition label and type. */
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
      generalPopulation:
        'Moderate particulate load. Sensitive groups should limit heavy roadside exercise.',
      children: 'Keep high-exertion outdoor play short if coughing or wheezing occurs.',
    };
  }
  if (usAqi <= 150) {
    return {
      generalPopulation: 'Unhealthy for sensitive groups. Shift errands to cleaner midday hours.',
      children:
        'Children, seniors, and asthma-prone residents should wear fitted KN95/N95 masks outdoors.',
    };
  }
  return {
    generalPopulation:
      'Unhealthy urban smog level. Keep windows sealed, run HEPA/MERV-13 filtration, and wear N95 outdoors.',
    children:
      'Move children and older adults to filtered indoor spaces and avoid roadside exposure.',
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

function toSafeIsoTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function buildPollutantList(cur: {
  pm2_5?: number;
  pm10?: number;
  nitrogen_dioxide?: number;
  ozone?: number;
  carbon_monoxide?: number;
  sulphur_dioxide?: number;
}): { pollutants: PollutantMetric[]; dominantPollutant: string } {
  const pm25 = Number(cur.pm2_5 ?? 12);
  const pm10 = Number(cur.pm10 ?? 20);
  const no2 = Number(cur.nitrogen_dioxide ?? 15);
  const o3 = Number(cur.ozone ?? 40);
  const co = Number(cur.carbon_monoxide ?? 250);
  const so2 = Number(cur.sulphur_dioxide ?? 5);

  return {
    dominantPollutant: selectDominantPollutant(pm25, pm10, no2, o3),
    pollutants: [
      {
        code: 'pm25',
        displayName: 'PM2.5',
        fullName: 'Fine particulate matter (<2.5 µm)',
        value: pm25,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
      {
        code: 'pm10',
        displayName: 'PM10',
        fullName: 'Inhalable particulate matter (<10 µm)',
        value: pm10,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
      {
        code: 'no2',
        displayName: 'NO2',
        fullName: 'Nitrogen dioxide',
        value: no2,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
      {
        code: 'o3',
        displayName: 'O3',
        fullName: 'Ground-level ozone',
        value: o3,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
      {
        code: 'co',
        displayName: 'CO',
        fullName: 'Carbon monoxide',
        value: co,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
      {
        code: 'so2',
        displayName: 'SO2',
        fullName: 'Sulfur dioxide',
        value: so2,
        units: 'MICROGRAMS_PER_CUBIC_METER',
      },
    ],
  };
}

function mapHourlyAqSeries(
  hourly:
    { time?: string[]; us_aqi?: Array<number | null>; pm2_5?: Array<number | null> } | undefined,
  fallbackAqi: number,
  dominantPollutant: string
): HourlyAirQualityPoint[] {
  const times = hourly?.time ?? [];
  const aqis = hourly?.us_aqi ?? [];
  const pm25s = hourly?.pm2_5 ?? [];
  const cutoffMs = Date.now() - 3_600_000;
  const forecast: HourlyAirQualityPoint[] = [];

  for (let i = 0; i < times.length && forecast.length < 24; i++) {
    const iso = toSafeIsoTime(times[i]);
    if (!iso || new Date(iso).getTime() < cutoffMs) continue;
    const hAqi = typeof aqis[i] === 'number' ? Math.round(aqis[i] as number) : fallbackAqi;
    forecast.push({
      dateTime: iso,
      aqi: hAqi,
      category: getAqiSeverityMeta(hAqi, true).level,
      dominantPollutant,
      pm25Value: typeof pm25s[i] === 'number' ? (pm25s[i] as number) : undefined,
    });
  }
  return forecast;
}

/** Fetches live Open-Meteo CAMS current air quality and 24-hour forecast. */
export async function fetchOpenMeteoAirQuality(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<{ snapshot: AirQualitySnapshot; forecast: HourlyAirQualityPoint[] }> {
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  url.searchParams.set('latitude', String(coords.lat));
  url.searchParams.set('longitude', String(coords.lng));
  url.searchParams.set(
    'current',
    'us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,sulphur_dioxide'
  );
  url.searchParams.set('hourly', 'us_aqi,pm2_5');
  url.searchParams.set('forecast_days', '2');
  url.searchParams.set('timezone', 'auto');

  const response = await fetch(url.toString(), {
    signal: composeSignal(signal, OPEN_FETCH_TIMEOUT_MS),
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
    hourly?: { time?: string[]; us_aqi?: Array<number | null>; pm2_5?: Array<number | null> };
  };

  const cur = raw.current ?? {};
  const usAqi = Math.round(cur.us_aqi ?? 50);
  const meta = getAqiSeverityMeta(usAqi, true);
  const { pollutants, dominantPollutant } = buildPollutantList(cur);

  const snapshot: AirQualitySnapshot = {
    dateTime: toSafeIsoTime(cur.time) ?? new Date().toISOString(),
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

  return { snapshot, forecast: mapHourlyAqSeries(raw.hourly, usAqi, dominantPollutant) };
}

function mapHourlyWeatherSeries(
  hourly:
    | {
        time?: string[];
        temperature_2m?: Array<number | null>;
        wind_speed_10m?: Array<number | null>;
        relative_humidity_2m?: Array<number | null>;
        precipitation_probability?: Array<number | null>;
      }
    | undefined,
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

function classifyOsmCategory(tags: Record<string, string> | undefined): string {
  if (tags?.amenity === 'library') return 'Public Library';
  if (tags?.amenity === 'community_centre') return 'Community Center';
  if (tags?.amenity === 'pharmacy') return 'Pharmacy';
  if (tags?.tourism === 'museum') return 'Museum';
  return 'Rail / Metro Hub';
}

/** Searches nearby filtered indoor spaces and transit hubs via OpenStreetMap Overpass API. */
export async function fetchOverpassSanctuaries(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<CleanSanctuary[]> {
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return [];
  const lat = Number(coords.lat.toFixed(6));
  const lng = Number(coords.lng.toFixed(6));
  const query = `[out:json][timeout:6];(node["amenity"~"^(library|community_centre|pharmacy)$"](around:3500,${lat},${lng});node["tourism"="museum"](around:3500,${lat},${lng});node["railway"~"^(station|subway_entrance)$"](around:3500,${lat},${lng}););out body 16;`;

  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: composeSignal(signal, 7000),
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

      const street = [el.tags?.['addr:housenumber'], el.tags?.['addr:street']]
        .filter(Boolean)
        .join(' ');
      results.push({
        id: `osm-${el.id}`,
        name,
        address:
          street ||
          el.tags?.['addr:suburb'] ||
          el.tags?.['addr:city'] ||
          `${el.lat.toFixed(4)}, ${el.lon.toFixed(4)}`,
        category: classifyOsmCategory(el.tags),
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

/** Forward geocodes a city or neighborhood query using Open-Meteo Geocoding API. */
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
    signal: composeSignal(signal, OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return null;

  const raw = (await response.json()) as {
    results?: Array<{
      name?: string;
      admin1?: string;
      country?: string;
      latitude?: number;
      longitude?: number;
    }>;
  };
  const match = raw.results?.[0];
  if (!match || typeof match.latitude !== 'number' || typeof match.longitude !== 'number') {
    return null;
  }

  return {
    lat: match.latitude,
    lng: match.longitude,
    formattedAddress:
      [match.name, match.admin1, match.country].filter(Boolean).join(', ') || address,
  };
}

/** Reverse geocodes coordinates into a concise locality label via OpenStreetMap Nominatim. */
export async function reverseGeocodeNominatim(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.lat}&lon=${coords.lng}&zoom=12`;
    const response = await fetch(url, {
      signal: composeSignal(signal, 5000),
      headers: { 'Accept-Language': 'en' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        country?: string;
      };
    };
    const city = data.address?.city || data.address?.town || data.address?.village;
    const concise = [city, data.address?.state, data.address?.country].filter(Boolean).join(', ');
    return concise || data.display_name || null;
  } catch {
    return null;
  }
}

/** Builds a full environmental telemetry snapshot directly from open meteorological endpoints. */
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
  const forecastWindows = analyzeForecastWindows(
    aqBundle.forecast,
    wxBundle?.hourly ?? [],
    'us_epa'
  );

  return {
    resolvedAddress: `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`,
    airQuality: aqBundle.snapshot,
    weather,
    inversionRisk,
    forecastWindows,
    sanctuaries,
  };
}
