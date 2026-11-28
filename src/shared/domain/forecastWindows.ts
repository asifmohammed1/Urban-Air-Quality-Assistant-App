import type {
  AqiScale,
  DailyWindowAnalysis,
  HourlyAirQualityPoint,
  HourlyWeatherPoint,
} from '../types.ts';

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
