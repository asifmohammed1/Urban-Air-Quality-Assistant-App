import { Gauge, Thermometer, Wind } from 'lucide-react';
import type {
  InversionRiskAssessment,
  PollutantMetric,
  WeatherSnapshot,
} from '../shared/airQualityModel.ts';
import { SectionCard } from './ui/SectionCard.tsx';

interface InversionDiagnosticCardProps {
  inversionRisk: InversionRiskAssessment;
  weather: WeatherSnapshot | null;
  pollutants: PollutantMetric[];
}

export function InversionDiagnosticCard({
  inversionRisk,
  weather,
  pollutants,
}: InversionDiagnosticCardProps) {
  return (
    <SectionCard className="flex flex-col justify-between lg:col-span-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Winter Inversion Diagnostic</h2>
          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0">
            Risk {inversionRisk.score}/100 · {inversionRisk.severity}
          </span>
        </div>

        <p className="mt-2.5 text-sm text-slate-700 leading-relaxed">{inversionRisk.summary}</p>

        {weather && (
          <dl className="mt-5 grid grid-cols-3 gap-3 border-y border-slate-100 py-4 text-center">
            <div>
              <dt className="flex items-center justify-center gap-1 text-xs text-slate-500">
                <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Temp</span>
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {weather.temperatureC.toFixed(1)}°C
              </dd>
            </div>
            <div>
              <dt className="flex items-center justify-center gap-1 text-xs text-slate-500">
                <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Wind</span>
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {weather.windSpeedKmh.toFixed(0)} km/h
              </dd>
            </div>
            <div>
              <dt className="flex items-center justify-center gap-1 text-xs text-slate-500">
                <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pressure</span>
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {Math.round(weather.pressureHpa)} hPa
              </dd>
            </div>
          </dl>
        )}

        <ul className="mt-4 space-y-2 text-xs text-slate-600">
          {inversionRisk.factors.map((factor) => (
            <li key={factor} className="leading-relaxed">
              • {factor}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <h3 className="text-xs font-semibold text-slate-800 mb-2">Measured Urban Pollutants</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th scope="col" className="py-1.5 font-medium">
                  Pollutant
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  Concentration
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pollutants.slice(0, 5).map((p) => (
                <tr key={p.code} className="hover:bg-slate-50">
                  <td className="py-1.5 font-medium text-slate-800">{p.displayName}</td>
                  <td className="py-1.5 text-right font-mono text-slate-700 tabular-nums">
                    {p.value.toFixed(1)}{' '}
                    <span className="text-[11px] text-slate-500">
                      {p.units === 'MICROGRAMS_PER_CUBIC_METER' ? 'µg/m³' : 'ppb'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SectionCard>
  );
}
