import { useState } from 'react';
import { CheckSquare, Square } from 'lucide-react';
import {
  calculateChoiceImpact,
  type ChoiceToggleState,
  type HouseholdProfile,
} from '../shared/airQualityModel.ts';
import { SectionCard } from './ui/SectionCard.tsx';

interface ImpactSimulatorCardProps {
  profile: HouseholdProfile;
  pm25UgM3: number;
}

export function ImpactSimulatorCard({ profile, pm25UgM3 }: ImpactSimulatorCardProps) {
  const [choices, setChoices] = useState<ChoiceToggleState>({
    adoptTransitOrWalk: true,
    adoptTimedVentilationAndFiltration: true,
    adoptElectricCookingOrHeating: false,
    wearN95DuringPeak: true,
  });

  const impact = calculateChoiceImpact(profile, pm25UgM3, choices);
  const toggleChoice = (key: keyof ChoiceToggleState) => {
    setChoices((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const options: ReadonlyArray<{ key: keyof ChoiceToggleState; label: string }> = [
    { key: 'adoptTransitOrWalk', label: `Transit / clean commute (${profile.dailyCommuteKm} km)` },
    { key: 'adoptTimedVentilationAndFiltration', label: 'Timed ventilation + HEPA / MERV-13' },
    { key: 'adoptElectricCookingOrHeating', label: 'Zero-combustion heating & cooking' },
    { key: 'wearN95DuringPeak', label: 'N95/FFP2 during peak smog hours' },
  ];

  return (
    <SectionCard>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Direct Impact of Your Daily Choices</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Toggle protective habits below to quantify real-time emissions avoided and indoor PM2.5
            reduction for {profile.householdName}.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-slate-100 pt-4 lg:border-t-0 lg:pt-0">
          <div>
            <div className="text-xs text-slate-500">CO2e Avoided</div>
            <div className="font-mono text-xl font-semibold text-teal-800 tabular-nums">
              {impact.dailyCo2SavedGrams.toLocaleString()} g/day
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">NOx Avoided</div>
            <div className="font-mono text-xl font-semibold text-teal-800 tabular-nums">
              {impact.dailyNoxSavedGrams.toFixed(1)} g/day
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Indoor PM2.5 Drop</div>
            <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
              -{impact.estimatedIndoorPm25DropPct}% ({impact.estimatedIndoorPm25UgM3} µg/m³)
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Peak Inhaled Cut</div>
            <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
              -{impact.pm25InhalationReductionPct}%
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 border-t border-slate-100 pt-4">
        {options.map((item) => {
          const active = choices[item.key];
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => toggleChoice(item.key)}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition-colors min-h-10 cursor-pointer ${
                active
                  ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {active ? (
                <CheckSquare className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              ) : (
                <Square className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </SectionCard>
  );
}
