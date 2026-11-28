import type {
  AirQualitySnapshot,
  InversionRiskAssessment,
  InversionSeverity,
  WeatherSnapshot,
} from '../types.ts';

const INVERSION_SUMMARIES: Record<InversionSeverity, string> = {
  Severe:
    'Strong winter inversion trap: stagnant cold air under high pressure is locking exhaust and heating particles near ground level.',
  High: 'Elevated trapping risk: weak surface winds and cool air are slowing pollution dispersion until midday warming.',
  Moderate:
    'Moderate dispersion: pollutants may pool during evening rush hour and calm overnight cooling.',
  Low: 'Favorable atmospheric mixing: current wind and pressure help disperse urban emissions.',
};

interface FactorEvaluation {
  points: number;
  factor: string | null;
}

function scoreWindFactor(windSpeedKmh: number): FactorEvaluation {
  if (windSpeedKmh < 6) {
    return {
      points: 35,
      factor: `Stagnant wind (${windSpeedKmh.toFixed(1)} km/h) prevents horizontal smog dispersion.`,
    };
  }
  if (windSpeedKmh < 12) {
    return {
      points: 20,
      factor: `Light breeze (${windSpeedKmh.toFixed(1)} km/h) allows partial urban plume accumulation.`,
    };
  }
  return {
    points: 0,
    factor: `Active wind (${windSpeedKmh.toFixed(1)} km/h) helps ventilate street canyons.`,
  };
}

function scorePressureFactor(pressureHpa: number): FactorEvaluation {
  if (pressureHpa >= 1022) {
    return {
      points: 25,
      factor: `High pressure (${Math.round(pressureHpa)} hPa) suppresses vertical air mixing.`,
    };
  }
  if (pressureHpa >= 1016) {
    return {
      points: 12,
      factor: `Elevated pressure (${Math.round(pressureHpa)} hPa) slightly caps atmospheric mixing.`,
    };
  }
  return { points: 0, factor: null };
}

function scoreTemperatureFactor(temperatureC: number): FactorEvaluation {
  if (temperatureC <= 5) {
    return {
      points: 20,
      factor: `Cold surface air (${temperatureC.toFixed(1)}°C) intensifies evening thermal inversion & heating emissions.`,
    };
  }
  if (temperatureC <= 13) {
    return {
      points: 10,
      factor: `Cool boundary layer (${temperatureC.toFixed(1)}°C) slows morning inversion breakup.`,
    };
  }
  return { points: 0, factor: null };
}

function classifyInversionSeverity(score: number): InversionSeverity {
  if (score >= 75) return 'Severe';
  if (score >= 52) return 'High';
  if (score >= 28) return 'Moderate';
  return 'Low';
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

  const pm25 = airQuality?.pollutants.find((p) => p.code === 'pm25')?.value ?? 0;
  const evaluations: FactorEvaluation[] = [
    scoreWindFactor(weather.windSpeedKmh),
    scorePressureFactor(weather.pressureHpa),
    scoreTemperatureFactor(weather.temperatureC),
    weather.relativeHumidity >= 75
      ? {
          points: 10,
          factor: `High humidity (${weather.relativeHumidity}%) promotes hygroscopic particle growth and haze.`,
        }
      : { points: 0, factor: null },
    pm25 > 35
      ? {
          points: 15,
          factor: `Elevated PM2.5 (${pm25.toFixed(1)} µg/m³) confirms fine particulate buildup.`,
        }
      : { points: 0, factor: null },
  ];

  const totalScore = evaluations.reduce((sum, item) => sum + item.points, 0);
  const boundedScore = Math.min(100, Math.max(0, totalScore));
  const severity = classifyInversionSeverity(boundedScore);

  return {
    severity,
    score: boundedScore,
    factors: evaluations.map((e) => e.factor).filter((f): f is string => Boolean(f)),
    summary: INVERSION_SUMMARIES[severity],
  };
}
