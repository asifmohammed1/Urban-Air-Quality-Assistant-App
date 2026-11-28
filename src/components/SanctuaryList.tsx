import { Navigation } from 'lucide-react';
import type { CleanSanctuary, RouteComparison } from '../shared/airQualityModel.ts';

export function RouteComparisonBanner({ comparison }: { comparison: RouteComparison }) {
  return (
    <div
      aria-live="polite"
      className="mt-3 rounded-lg border border-teal-200 bg-teal-50/60 p-3.5 text-xs text-slate-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-teal-950">
          Low-Emission Route to {comparison.destinationName}
        </span>
        {comparison.co2SavedGrams !== null && (
          <span className="font-mono font-semibold text-teal-800 tabular-nums">
            ~{comparison.co2SavedGrams} g CO2e avoided vs driving
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-slate-700 tabular-nums">
        {comparison.transitSummary && (
          <span>
            Transit: <strong>{comparison.transitSummary}</strong>
          </span>
        )}
        {comparison.walkSummary && (
          <span>
            Walk: <strong>{comparison.walkSummary}</strong>
          </span>
        )}
        {comparison.driveSummary && (
          <span>
            Drive baseline: <strong>{comparison.driveSummary}</strong>
          </span>
        )}
      </div>
    </div>
  );
}

interface SanctuaryListProps {
  sanctuaries: CleanSanctuary[];
  selectedId: string | null;
  onSelect: (place: CleanSanctuary) => void;
}

export function SanctuaryList({ sanctuaries, selectedId, onSelect }: SanctuaryListProps) {
  return (
    <div className="flex flex-col lg:col-span-4">
      <h3 className="text-sm font-semibold text-slate-900 mb-3">
        Nearby Filtered Spaces & Transit ({sanctuaries.length})
      </h3>
      {sanctuaries.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          No indoor public spaces found within 3.5 km. Try selecting another city or using the
          Advisor below.
        </div>
      ) : (
        <ul className="space-y-2.5 overflow-y-auto max-h-[420px] pr-1">
          {sanctuaries.map((place) => {
            const selected = selectedId === place.id;
            return (
              <li key={place.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(place)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-teal-700 bg-teal-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">{place.category}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {(place.distanceMeters / 1000).toFixed(2)} km
                    </span>
                  </div>
                  <div className="mt-1 font-medium text-sm text-slate-900 truncate">
                    {place.name}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 truncate">{place.address}</div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="text-slate-600">
                      {place.openNow === true
                        ? 'Open now'
                        : place.openNow === false
                          ? 'Closed'
                          : 'Hours vary'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-teal-800">
                      <Navigation className="h-3 w-3" aria-hidden="true" />
                      <span>Compare route</span>
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
