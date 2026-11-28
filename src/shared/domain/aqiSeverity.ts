import type {
  AirQualitySnapshot,
  AqiIndexMetric,
  AqiScale,
  AqiSeverityInfo,
  GeoCoordinates,
} from '../types.ts';

const US_EPA_BANDS: ReadonlyArray<{ max: number; info: AqiSeverityInfo }> = [
  {
    max: 50,
    info: {
      level: 'Excellent',
      hex: '#047857',
      maskAdvice: 'Standard outdoor air; no respirator needed for most residents.',
    },
  },
  {
    max: 100,
    info: {
      level: 'Moderate',
      hex: '#b45309',
      maskAdvice: 'Sensitive children and seniors should keep high-exertion outdoor play brief.',
    },
  },
  {
    max: 150,
    info: {
      level: 'Sensitive Risk',
      hex: '#c2410c',
      maskAdvice:
        'Wear a well-fitted KN95/N95 mask outdoors for sensitive groups and limit outdoor cardio.',
    },
  },
  {
    max: 200,
    info: {
      level: 'Unhealthy',
      hex: '#be123c',
      maskAdvice: 'N95/FFP2 masks strongly advised for all outdoor errands; keep windows sealed.',
    },
  },
  {
    max: Infinity,
    info: {
      level: 'Severe',
      hex: '#991b1b',
      maskAdvice:
        'Hazardous smog: stay indoors with active HEPA filtration and use N95 masks if travel is unavoidable.',
    },
  },
];

const UAQI_BANDS: ReadonlyArray<{ min: number; info: AqiSeverityInfo }> = [
  {
    min: 80,
    info: {
      level: 'Excellent',
      hex: '#047857',
      maskAdvice: 'Clean air window; safe for outdoor family activities and cross-ventilation.',
    },
  },
  {
    min: 60,
    info: {
      level: 'Moderate',
      hex: '#0f766e',
      maskAdvice: 'Acceptable air quality; sensitive respiratory groups should monitor symptoms.',
    },
  },
  {
    min: 40,
    info: {
      level: 'Sensitive Risk',
      hex: '#b45309',
      maskAdvice:
        'Moderate winter haze; consider KN95/N95 for children, elderly, and asthma-prone commuters.',
    },
  },
  {
    min: 20,
    info: {
      level: 'Unhealthy',
      hex: '#c2410c',
      maskAdvice: 'High pollution load: wear N95/FFP2 outdoors and run indoor HEPA filtration.',
    },
  },
  {
    min: -Infinity,
    info: {
      level: 'Severe',
      hex: '#991b1b',
      maskAdvice:
        'Severe smog alert: avoid outdoor exertion, seal drafts, and filter indoor air continuously.',
    },
  },
];

/** Resolves the primary AQI metric and its active scale (Universal AQI vs. US EPA AQI). */
export function getPrimaryAqiContext(airQuality: AirQualitySnapshot | null): {
  metric: AqiIndexMetric | null;
  scale: AqiScale;
} {
  const metric = airQuality?.universalAqi ?? airQuality?.localAqi ?? null;
  const code = metric?.code?.toLowerCase() ?? 'uaqi';
  const scale: AqiScale = code === 'us_epa' || code === 'usa_epa' ? 'us_epa' : 'uaqi';
  return { metric, scale };
}

/** Maps a numeric AQI score to its severity level, color hex, and respiratory mask guidance. */
export function getAqiSeverityMeta(aqi: number, useUsScale = false): AqiSeverityInfo {
  if (useUsScale) {
    return (US_EPA_BANDS.find((b) => aqi <= b.max) ?? US_EPA_BANDS[US_EPA_BANDS.length - 1]).info;
  }
  return (UAQI_BANDS.find((b) => aqi >= b.min) ?? UAQI_BANDS[UAQI_BANDS.length - 1]).info;
}

/** Computes great-circle distance in meters between two geographic coordinates. */
export function haversineDistanceMeters(a: GeoCoordinates, b: GeoCoordinates): number {
  const earthRadiusMeters = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * earthRadiusMeters * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

/** Validates an external URL and permits only http: or https: links to prevent script injection. */
export function sanitizeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}
