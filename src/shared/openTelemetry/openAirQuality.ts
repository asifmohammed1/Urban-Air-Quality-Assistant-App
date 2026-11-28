import {
  getAqiSeverityMeta,
  WHO_24H_PM25_LIMIT,
  type AirQualitySnapshot,
  type GeoCoordinates,
  type HourlyAirQualityPoint,
  type PollutantMetric,
} from '../airQualityModel.ts';
import { composeSignal, OPEN_FETCH_TIMEOUT_MS, toSafeIsoTime } from './openHttp.ts';

interface OpenMeteoCurrentAq {
  time?: string;
  us_aqi?: number;
  pm2_5?: number;
  pm10?: number;
  nitrogen_dioxide?: number;
  ozone?: number;
  carbon_monoxide?: number;
  sulphur_dioxide?: number;
}

interface OpenMeteoHourlyAq {
  time?: string[];
  us_aqi?: Array<number | null>;
  pm2_5?: Array<number | null>;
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

function buildPollutantList(cur: OpenMeteoCurrentAq): {
  pollutants: PollutantMetric[];
  dominantPollutant: string;
} {
  const pm25 = Number(cur.pm2_5 ?? 12);
  const pm10 = Number(cur.pm10 ?? 20);
  const no2 = Number(cur.nitrogen_dioxide ?? 15);
  const o3 = Number(cur.ozone ?? 40);
  const co = Number(cur.carbon_monoxide ?? 250);
  const so2 = Number(cur.sulphur_dioxide ?? 5);

  const unit = 'MICROGRAMS_PER_CUBIC_METER';
  return {
    dominantPollutant: selectDominantPollutant(pm25, pm10, no2, o3),
    pollutants: [
      {
        code: 'pm25',
        displayName: 'PM2.5',
        fullName: 'Fine particulate matter (<2.5 µm)',
        value: pm25,
        units: unit,
      },
      {
        code: 'pm10',
        displayName: 'PM10',
        fullName: 'Inhalable particulate matter (<10 µm)',
        value: pm10,
        units: unit,
      },
      { code: 'no2', displayName: 'NO2', fullName: 'Nitrogen dioxide', value: no2, units: unit },
      { code: 'o3', displayName: 'O3', fullName: 'Ground-level ozone', value: o3, units: unit },
      { code: 'co', displayName: 'CO', fullName: 'Carbon monoxide', value: co, units: unit },
      { code: 'so2', displayName: 'SO2', fullName: 'Sulfur dioxide', value: so2, units: unit },
    ],
  };
}

function mapHourlyAqSeries(
  hourly: OpenMeteoHourlyAq | undefined,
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
    const rawAqi = aqis[i];
    const rawPm25 = pm25s[i];
    const hAqi = typeof rawAqi === 'number' ? Math.round(rawAqi) : fallbackAqi;
    forecast.push({
      dateTime: iso,
      aqi: hAqi,
      category: getAqiSeverityMeta(hAqi, true).level,
      dominantPollutant,
      pm25Value: typeof rawPm25 === 'number' ? rawPm25 : undefined,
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
    current?: OpenMeteoCurrentAq;
    hourly?: OpenMeteoHourlyAq;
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
