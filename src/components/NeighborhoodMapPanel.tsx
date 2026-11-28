import { useCallback, useState } from 'react';
import { Layers, Navigation } from 'lucide-react';
import {
  estimateRouteComparison,
  type CleanSanctuary,
  type GeoCoordinates,
  type RouteComparison,
} from '../shared/airQualityModel.ts';
import { GoogleMapView } from './GoogleMapView.tsx';
import { SpatialSanctuaryRadar } from './SpatialSanctuaryRadar.tsx';
import { SectionCard } from './ui/SectionCard.tsx';

interface NeighborhoodMapPanelProps {
  center: GeoCoordinates;
  locationLabel: string;
  sanctuaries: CleanSanctuary[];
  mapsApiKey: string;
  mapsEnabled: boolean;
  onMapsAuthFailure: () => void;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
}

interface ScopedSelection {
  coordKey: string;
  sanctuary: CleanSanctuary | null;
  comparison: RouteComparison | null;
}

export function NeighborhoodMapPanel({
  center,
  locationLabel,
  sanctuaries,
  mapsApiKey,
  mapsEnabled,
  onMapsAuthFailure,
  onSelectCoordinates,
}: NeighborhoodMapPanelProps) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const coordKey = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;
  const [selection, setSelection] = useState<ScopedSelection>({
    coordKey,
    sanctuary: null,
    comparison: null,
  });

  const selectedSanctuary = selection.coordKey === coordKey ? selection.sanctuary : null;
  const routeComparison = selection.coordKey === coordKey ? selection.comparison : null;

  const handleSelectSanctuary = (place: CleanSanctuary) => {
    setSelection((prev) => {
      const current = prev.coordKey === coordKey ? prev.sanctuary : null;
      const next = current?.id === place.id ? null : place;
      const nextComparison = !mapsEnabled
        ? next
          ? estimateRouteComparison(next)
          : null
        : prev.coordKey === coordKey
          ? prev.comparison
          : null;
      return {
        coordKey,
        sanctuary: next,
        comparison: next ? nextComparison : null,
      };
    });
  };

  const handleComparisonReady = useCallback(
    (comparison: RouteComparison | null) => {
      setSelection((prev) => ({
        coordKey,
        sanctuary: prev.coordKey === coordKey ? prev.sanctuary : null,
        comparison,
      }));
    },
    [coordKey]
  );

  return (
    <section
      id="neighborhood-map"
      aria-label="Interactive air quality map and clean-air sanctuaries"
      className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8"
    >
      <SectionCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Clean-Air Sanctuaries & Low-Emission Routes
            </h2>
            <p className="text-sm text-slate-600">
              Click any indoor shelter, pharmacy, or transit hub to compare zero-tailpipe routes vs.
              driving.
            </p>
          </div>

          {mapsEnabled && (
            <button
              type="button"
              aria-pressed={showHeatmap}
              onClick={() => setShowHeatmap((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors min-h-10 cursor-pointer whitespace-nowrap shrink-0 ${
                showHeatmap
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Layers className="h-4 w-4" aria-hidden="true" />
              <span>{showHeatmap ? 'AQI Heatmap: On' : 'AQI Heatmap: Off'}</span>
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-8">
            {mapsEnabled && mapsApiKey ? (
              <GoogleMapView
                center={center}
                locationLabel={locationLabel}
                sanctuaries={sanctuaries}
                selectedSanctuary={selectedSanctuary}
                mapsApiKey={mapsApiKey}
                showHeatmap={showHeatmap}
                onSelectSanctuary={handleSelectSanctuary}
                onComparisonReady={handleComparisonReady}
                onMapsAuthFailure={onMapsAuthFailure}
                onSelectCoordinates={onSelectCoordinates}
              />
            ) : (
              <SpatialSanctuaryRadar
                center={center}
                locationLabel={locationLabel}
                sanctuaries={sanctuaries}
                selectedSanctuary={selectedSanctuary}
                onSelectSanctuary={handleSelectSanctuary}
              />
            )}

            {routeComparison && (
              <div
                aria-live="polite"
                className="mt-3 rounded-lg border border-teal-200 bg-teal-50/60 p-3.5 text-xs text-slate-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-teal-950">
                    Low-Emission Route to {routeComparison.destinationName}
                  </span>
                  {routeComparison.co2SavedGrams !== null && (
                    <span className="font-mono font-semibold text-teal-800 tabular-nums">
                      ~{routeComparison.co2SavedGrams} g CO2e avoided vs driving
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-4 text-slate-700 tabular-nums">
                  {routeComparison.transitSummary && (
                    <span>
                      Transit: <strong>{routeComparison.transitSummary}</strong>
                    </span>
                  )}
                  {routeComparison.walkSummary && (
                    <span>
                      Walk: <strong>{routeComparison.walkSummary}</strong>
                    </span>
                  )}
                  {routeComparison.driveSummary && (
                    <span>
                      Drive baseline: <strong>{routeComparison.driveSummary}</strong>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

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
                  const selected = selectedSanctuary?.id === place.id;
                  return (
                    <li key={place.id}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleSelectSanctuary(place)}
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
                        <div className="mt-0.5 text-xs text-slate-600 truncate">
                          {place.address}
                        </div>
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
        </div>
      </SectionCard>
    </section>
  );
}
