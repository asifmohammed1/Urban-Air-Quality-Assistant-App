import { Clock } from 'lucide-react';
import type { DailyWindowAnalysis } from '../shared/airQualityModel.ts';

interface AqiForecastChartProps {
  forecastWindows: DailyWindowAnalysis;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 148;
const PAD_X = 24;
const PAD_Y = 18;
const PLOT_W = CHART_WIDTH - PAD_X * 2;
const PLOT_H = CHART_HEIGHT - PAD_Y * 2;

export function AqiForecastChart({ forecastWindows }: AqiForecastChartProps) {
  const series = forecastWindows.hourlySeries;
  const isUsScale = forecastWindows.scale === 'us_epa';
  const shortTag = isUsScale ? 'US-AQI' : 'UAQI';
  const maxAqi = isUsScale ? Math.max(200, ...series.map((s) => s.aqi)) : 100;

  const yForValue = (val: number) => {
    const clamped = Math.max(0, Math.min(maxAqi, val));
    return PAD_Y + (1 - clamped / maxAqi) * PLOT_H;
  };

  const polyPoints =
    series.length > 1
      ? series
          .map((pt, idx) => {
            const x = PAD_X + (idx / (series.length - 1)) * PLOT_W;
            return `${x.toFixed(1)},${yForValue(pt.aqi).toFixed(1)}`;
          })
          .join(' ')
      : '';

  const chartSummary = [
    `24-hour ${shortTag} forecast across ${series.length} hourly points.`,
    forecastWindows.cleanestWindow
      ? `Cleanest outdoor window: ${forecastWindows.cleanestWindow.label} (${shortTag} ${forecastWindows.cleanestWindow.avgAqi}).`
      : '',
    forecastWindows.peakSmogWindow
      ? `Peak smog trap: ${forecastWindows.peakSmogWindow.label} (${shortTag} ${forecastWindows.peakSmogWindow.avgAqi}).`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="mt-6 border-t border-slate-100 pt-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-semibold text-slate-900">
          {isUsScale
            ? 'Next 24-Hour US EPA AQI Trajectory (Lower = Cleaner Air)'
            : 'Next 24-Hour Universal AQI Trajectory (Higher = Cleaner Air)'}
        </h2>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 tabular-nums">
          {forecastWindows.cleanestWindow && (
            <span className="inline-flex items-center gap-1.5 text-emerald-800 font-medium">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Cleanest window: {forecastWindows.cleanestWindow.label} ({shortTag}{' '}
              {forecastWindows.cleanestWindow.avgAqi})
            </span>
          )}
          {forecastWindows.peakSmogWindow && (
            <span className="inline-flex items-center gap-1.5 text-amber-900 font-medium">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Peak smog trap: {forecastWindows.peakSmogWindow.label} ({shortTag}{' '}
              {forecastWindows.peakSmogWindow.avgAqi})
            </span>
          )}
        </div>
      </div>

      {series.length > 1 ? (
        <div className="mt-3 overflow-x-auto">
          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            className="h-36 w-full min-w-[460px]"
            role="img"
            aria-label="24-hour AQI forecast trend"
          >
            <title>24-hour air quality forecast trajectory</title>
            <desc>{chartSummary}</desc>
            <line
              x1={PAD_X}
              y1={yForValue(isUsScale ? 50 : 80)}
              x2={CHART_WIDTH - PAD_X}
              y2={yForValue(isUsScale ? 50 : 80)}
              stroke="#a7f3d0"
              strokeDasharray="4 4"
            />
            <line
              x1={PAD_X}
              y1={yForValue(isUsScale ? 150 : 40)}
              x2={CHART_WIDTH - PAD_X}
              y2={yForValue(isUsScale ? 150 : 40)}
              stroke="#fcd34d"
              strokeDasharray="4 4"
            />
            <polyline
              fill="none"
              stroke="#0f766e"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyPoints}
            />
            {series.map((pt, idx) => {
              const x = PAD_X + (idx / (series.length - 1)) * PLOT_W;
              const y = yForValue(pt.aqi);
              const showTick = idx % 4 === 0 || idx === series.length - 1;
              return (
                <g key={pt.isoTime}>
                  <circle cx={x} cy={y} r="3" fill="#0f766e">
                    <title>{`${pt.timeLabel}: ${shortTag} ${pt.aqi}`}</title>
                  </circle>
                  {showTick && (
                    <text
                      x={x}
                      y={CHART_HEIGHT - 2}
                      textAnchor="middle"
                      className="fill-slate-500 text-[10px] font-mono"
                    >
                      {pt.timeLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          Hourly forecast curve is temporarily unavailable for this coordinate.
        </p>
      )}
    </div>
  );
}
