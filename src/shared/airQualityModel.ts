import {
  CAR_CO2_GRAMS_PER_KM,
  CAR_NOX_GRAMS_PER_KM,
  WHO_24H_PM25_LIMIT,
  type AirQualitySnapshot,
  type AqiIndexMetric,
  type AqiScale,
  type AqiSeverityInfo,
  type ChoiceToggleState,
  type CleanSanctuary,
  type DailyWindowAnalysis,
  type GeoCoordinates,
  type HouseholdProfile,
  type HourlyAirQualityPoint,
  type HourlyWeatherPoint,
  type ImpactMetrics,
  type InversionRiskAssessment,
  type InversionSeverity,
  type RouteComparison,
  type WeatherSnapshot,
} from './types.ts';

export * from './types.ts';

const US_EPA_BANDS: Array<{ max: number; info: AqiSeverityInfo }> = [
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

const UAQI_BANDS: Array<{ min: number; info: AqiSeverityInfo }> = [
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

const INVERSION_SUMMARIES: Record<InversionSeverity, string> = {
  Severe:
    'Strong winter inversion trap: stagnant cold air under high pressure is locking exhaust and heating particles near ground level.',
  High: 'Elevated trapping risk: weak surface winds and cool air are slowing pollution dispersion until midday warming.',
  Moderate:
    'Moderate dispersion: pollutants may pool during evening rush hour and calm overnight cooling.',
  Low: 'Favorable atmospheric mixing: current wind and pressure help disperse urban emissions.',
};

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

/** Scores winter thermal inversion trapping risk (0-100) from wind, pressure, temperature, humidity, and PM2.5. */
export function assessWinterInversionRisk(
  weather: WeatherSnapshot | null,
  airQuality: AirQualitySnapshot | null
): InversionRiskAssessment {
  if (!weather) {
    return {
      severity: 'Moderate',
      score: 45,
      factors: ['Meteorological telemetry unavailable; using baseline urban dispersion estimate.'],
      summary:
        'Monitor wind speed and evening cooling, which frequently trap winter PM2.5 near street level.',
    };
  }

  let score = 0;
  const factors: string[] = [];

  if (weather.windSpeedKmh < 6) {
    score += 35;
    factors.push(
      `Stagnant wind (${weather.windSpeedKmh.toFixed(1)} km/h) prevents horizontal smog dispersion.`
    );
  } else if (weather.windSpeedKmh < 12) {
    score += 20;
    factors.push(
      `Light breeze (${weather.windSpeedKmh.toFixed(1)} km/h) allows partial urban plume accumulation.`
    );
  } else {
    factors.push(
      `Active wind (${weather.windSpeedKmh.toFixed(1)} km/h) helps ventilate street canyons.`
    );
  }

  if (weather.pressureHpa >= 1022) {
    score += 25;
    factors.push(
      `High pressure (${Math.round(weather.pressureHpa)} hPa) suppresses vertical air mixing.`
    );
  } else if (weather.pressureHpa >= 1016) {
    score += 12;
    factors.push(
      `Elevated pressure (${Math.round(weather.pressureHpa)} hPa) slightly caps atmospheric mixing.`
    );
  }

  if (weather.temperatureC <= 5) {
    score += 20;
    factors.push(
      `Cold surface air (${weather.temperatureC.toFixed(1)}°C) intensifies evening thermal inversion & heating emissions.`
    );
  } else if (weather.temperatureC <= 13) {
    score += 10;
    factors.push(
      `Cool boundary layer (${weather.temperatureC.toFixed(1)}°C) slows morning inversion breakup.`
    );
  }

  if (weather.relativeHumidity >= 75) {
    score += 10;
    factors.push(
      `High humidity (${weather.relativeHumidity}%) promotes hygroscopic particle growth and haze.`
    );
  }

  const pm25 = airQuality?.pollutants.find((p) => p.code === 'pm25')?.value ?? 0;
  if (pm25 > 35) {
    score += 15;
    factors.push(`Elevated PM2.5 (${pm25.toFixed(1)} µg/m³) confirms fine particulate buildup.`);
  }

  const boundedScore = Math.min(100, Math.max(0, score));
  const severity: InversionSeverity =
    boundedScore >= 75
      ? 'Severe'
      : boundedScore >= 52
        ? 'High'
        : boundedScore >= 28
          ? 'Moderate'
          : 'Low';

  return {
    severity,
    score: boundedScore,
    factors,
    summary: INVERSION_SUMMARIES[severity],
  };
}

function formatHourLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('en-US', { hour: 'numeric', hour12: true });
}

/** Identifies the cleanest 2-hour outdoor window and peak smog risk window across a 24-hour forecast. */
export function analyzeForecastWindows(
  hourlyAq: HourlyAirQualityPoint[],
  hourlyWeather: HourlyWeatherPoint[],
  scale: AqiScale = 'uaqi'
): DailyWindowAnalysis {
  const weatherByHour = new Map(hourlyWeather.map((w) => [w.startTime.slice(0, 13), w]));

  const hourlySeries = hourlyAq.slice(0, 24).map((pt) => {
    const matchedWeather = weatherByHour.get(pt.dateTime.slice(0, 13));
    return {
      timeLabel: formatHourLabel(pt.dateTime),
      isoTime: pt.dateTime,
      aqi: pt.aqi,
      windSpeedKmh: matchedWeather ? matchedWeather.windSpeedKmh : null,
      temperatureC: matchedWeather ? matchedWeather.temperatureC : null,
    };
  });

  if (hourlySeries.length < 2) {
    return { scale, cleanestWindow: null, peakSmogWindow: null, hourlySeries };
  }

  let bestIdx = 0;
  let bestAvg = scale === 'us_epa' ? Infinity : -Infinity;
  let worstIdx = 0;
  let worstAvg = scale === 'us_epa' ? -Infinity : Infinity;

  for (let i = 0; i < hourlySeries.length - 1; i++) {
    const avg = (hourlySeries[i].aqi + hourlySeries[i + 1].aqi) / 2;
    const isBetter = scale === 'us_epa' ? avg < bestAvg : avg > bestAvg;
    const isWorse = scale === 'us_epa' ? avg > worstAvg : avg < worstAvg;
    if (isBetter) {
      bestAvg = avg;
      bestIdx = i;
    }
    if (isWorse) {
      worstAvg = avg;
      worstIdx = i;
    }
  }

  return {
    scale,
    cleanestWindow: {
      startIso: hourlySeries[bestIdx].isoTime,
      endIso: hourlySeries[bestIdx + 1].isoTime,
      avgAqi: Math.round(bestAvg),
      label: `${hourlySeries[bestIdx].timeLabel} – ${hourlySeries[bestIdx + 1].timeLabel}`,
    },
    peakSmogWindow: {
      startIso: hourlySeries[worstIdx].isoTime,
      endIso: hourlySeries[worstIdx + 1].isoTime,
      avgAqi: Math.round(worstAvg),
      label: `${hourlySeries[worstIdx].timeLabel} – ${hourlySeries[worstIdx + 1].timeLabel}`,
    },
    hourlySeries,
  };
}

/** Estimates daily CO2e/NOx avoided and indoor/inhaled PM2.5 reduction from toggled household choices. */
export function calculateChoiceImpact(
  profile: HouseholdProfile,
  pm25UgM3: number,
  options: ChoiceToggleState
): ImpactMetrics {
  const coldStartMultiplier = 1.18;
  let dailyCo2SavedGrams = 0;
  let dailyNoxSavedGrams = 0;

  if (options.adoptTransitOrWalk) {
    if (profile.commuteMode === 'gas_car') {
      dailyCo2SavedGrams = Math.round(
        profile.dailyCommuteKm * CAR_CO2_GRAMS_PER_KM * coldStartMultiplier * 0.68
      );
      dailyNoxSavedGrams = Number(
        (profile.dailyCommuteKm * CAR_NOX_GRAMS_PER_KM * coldStartMultiplier * 0.75).toFixed(2)
      );
    } else if (profile.commuteMode === 'hybrid_ev') {
      dailyCo2SavedGrams = Math.round(profile.dailyCommuteKm * 85 * 0.6);
      dailyNoxSavedGrams = Number((profile.dailyCommuteKm * 0.12 * 0.7).toFixed(2));
    } else {
      dailyCo2SavedGrams = Math.round(profile.dailyCommuteKm * CAR_CO2_GRAMS_PER_KM * 0.75);
      dailyNoxSavedGrams = Number((profile.dailyCommuteKm * CAR_NOX_GRAMS_PER_KM * 0.8).toFixed(2));
    }
  }

  const indoorSourceAddition =
    profile.heatingSource === 'wood_coal' ? 14 : profile.heatingSource === 'natural_gas' ? 4.5 : 0;
  const baselineIndoorPm25 = pm25UgM3 * 0.65 + indoorSourceAddition;

  let reductionFactor = 0;
  if (options.adoptTimedVentilationAndFiltration) {
    reductionFactor +=
      profile.filtrationLevel === 'hepa_purifier'
        ? 0.58
        : profile.filtrationLevel === 'diy_merv13'
          ? 0.48
          : 0.25;
  }
  if (options.adoptElectricCookingOrHeating && profile.heatingSource !== 'electric_heat_pump') {
    reductionFactor += 0.18;
  }

  const cappedIndoorDrop = Math.min(0.82, reductionFactor);
  const estimatedIndoorPm25UgM3 = Number(
    Math.max(1.5, baselineIndoorPm25 * (1 - cappedIndoorDrop)).toFixed(1)
  );

  const inhalationReduction =
    (options.adoptTimedVentilationAndFiltration ? 25 : 0) +
    (options.wearN95DuringPeak ? 55 : 0) +
    (options.adoptElectricCookingOrHeating ? 10 : 0);

  return {
    dailyCo2SavedGrams,
    dailyNoxSavedGrams,
    pm25InhalationReductionPct: Math.min(92, inhalationReduction),
    estimatedIndoorPm25DropPct: Math.round(cappedIndoorDrop * 100),
    estimatedIndoorPm25UgM3,
    whoPm25Multiple: Number((pm25UgM3 / WHO_24H_PM25_LIMIT).toFixed(1)),
  };
}

/** Estimates walking, transit, and driving times plus CO2e savings for a nearby sanctuary. */
export function estimateRouteComparison(sanctuary: CleanSanctuary): RouteComparison {
  const km = sanctuary.distanceMeters / 1000;
  const walkMins = Math.max(2, Math.round((km / 4.8) * 60));
  const transitMins = Math.max(3, Math.round((km / 20) * 60) + 4);
  const driveMins = Math.max(2, Math.round((km / 24) * 60));

  return {
    destinationName: sanctuary.name,
    transitSummary: `~${transitMins} min (${km.toFixed(1)} km)`,
    walkSummary: km <= 3.5 ? `~${walkMins} min (${km.toFixed(1)} km)` : null,
    driveSummary: `~${driveMins} min (${km.toFixed(1)} km)`,
    co2SavedGrams: Math.round(km * CAR_CO2_GRAMS_PER_KM * 0.72),
  };
}

/** Computes great-circle distance in meters between two geographic coordinates. */
export function haversineDistanceMeters(a: GeoCoordinates, b: GeoCoordinates): number {
  const earthRadiusMeters = 6371000;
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
