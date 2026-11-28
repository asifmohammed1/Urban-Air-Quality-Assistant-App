import { useCallback, useState } from 'react';
import { Layers } from 'lucide-react';
import {
  estimateRouteComparison,
  type CleanSanctuary,
  type GeoCoordinates,
  type RouteComparison,
} from '../shared/airQualityModel.ts';
import { GoogleMapView } from './GoogleMapView.tsx';
import { RouteComparisonBanner, SanctuaryList } from './SanctuaryList.tsx';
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
      return { coordKey, sanctuary: next, comparison: next ? nextComparison : null };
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

            {routeComparison && <RouteComparisonBanner comparison={routeComparison} />}
          </div>

          <SanctuaryList
            sanctuaries={sanctuaries}
            selectedId={selectedSanctuary?.id ?? null}
            onSelect={handleSelectSanctuary}
          />
        </div>
      </SectionCard>
    </section>
  );
}
