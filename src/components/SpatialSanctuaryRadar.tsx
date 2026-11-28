import { useState, type KeyboardEvent } from 'react';
import { Compass } from 'lucide-react';
import type { CleanSanctuary, GeoCoordinates } from '../shared/airQualityModel.ts';
import { ExternalLinkAnchor } from './ui/ExternalLinkAnchor.tsx';

interface SpatialSanctuaryRadarProps {
  center: GeoCoordinates;
  locationLabel: string;
  sanctuaries: CleanSanctuary[];
  selectedSanctuary: CleanSanctuary | null;
  onSelectSanctuary: (s: CleanSanctuary) => void;
}

const SIZE = 400;
const CX = SIZE / 2;
const CY = SIZE / 2;
const MAX_RADIUS_PX = 158;

function RadarGridRings({ maxRangeMeters }: { maxRangeMeters: number }) {
  return (
    <>
      {[0.25, 0.5, 0.75, 1].map((fraction) => {
        const r = MAX_RADIUS_PX * fraction;
        const kmLabel = `${((maxRangeMeters * fraction) / 1000).toFixed(1)} km`;
        return (
          <g key={fraction}>
            <circle
              cx={CX}
              cy={CY}
              r={r}
              fill="none"
              stroke="#cbd5e1"
              strokeDasharray={fraction === 1 ? undefined : '4 4'}
            />
            <text x={CX + 4} y={CY - r + 11} className="fill-slate-400 text-[9px] font-mono">
              {kmLabel}
            </text>
          </g>
        );
      })}
      <line
        x1={CX}
        y1={CY - MAX_RADIUS_PX - 8}
        x2={CX}
        y2={CY + MAX_RADIUS_PX + 8}
        stroke="#e2e8f0"
      />
      <line
        x1={CX - MAX_RADIUS_PX - 8}
        y1={CY}
        x2={CX + MAX_RADIUS_PX + 8}
        y2={CY}
        stroke="#e2e8f0"
      />
      <text
        x={CX}
        y={CY - MAX_RADIUS_PX - 12}
        textAnchor="middle"
        className="fill-slate-500 text-[10px] font-semibold"
      >
        N
      </text>
      <text
        x={CX}
        y={CY + MAX_RADIUS_PX + 20}
        textAnchor="middle"
        className="fill-slate-500 text-[10px] font-semibold"
      >
        S
      </text>
      <text
        x={CX + MAX_RADIUS_PX + 14}
        y={CY + 3}
        textAnchor="middle"
        className="fill-slate-500 text-[10px] font-semibold"
      >
        E
      </text>
      <text
        x={CX - MAX_RADIUS_PX - 14}
        y={CY + 3}
        textAnchor="middle"
        className="fill-slate-500 text-[10px] font-semibold"
      >
        W
      </text>
    </>
  );
}

function RadarSanctuaryDot({
  sanctuary,
  point,
  isSelected,
  isFocused,
  onSelect,
  onFocusChange,
}: {
  sanctuary: CleanSanctuary;
  point: { x: number; y: number };
  isSelected: boolean;
  isFocused: boolean;
  onSelect: () => void;
  onFocusChange: (focused: boolean) => void;
}) {
  const handleKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <g
      tabIndex={0}
      role="button"
      aria-label={`Select ${sanctuary.name}, ${(sanctuary.distanceMeters / 1000).toFixed(2)} kilometers away`}
      aria-pressed={isSelected}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      className="cursor-pointer focus:outline-none"
    >
      {isFocused && (
        <circle
          cx={point.x}
          cy={point.y}
          r={isSelected ? 12 : 10}
          fill="none"
          stroke="#0f766e"
          strokeWidth="2"
        />
      )}
      <circle
        cx={point.x}
        cy={point.y}
        r={isSelected ? 7 : 5}
        fill={isSelected ? '#0f766e' : '#1e293b'}
        stroke="#ffffff"
        strokeWidth="2"
      >
        <title>{`${sanctuary.name} (${(sanctuary.distanceMeters / 1000).toFixed(2)} km)`}</title>
      </circle>
    </g>
  );
}

export function SpatialSanctuaryRadar({
  center,
  locationLabel,
  sanctuaries,
  selectedSanctuary,
  onSelectSanctuary,
}: SpatialSanctuaryRadarProps) {
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const maxRangeMeters = Math.max(4000, ...sanctuaries.map((s) => s.distanceMeters + 300));
  const cosLat = Math.cos((center.lat * Math.PI) / 180) || 1;

  const project = (lat: number, lng: number) => {
    const dxMeters = (lng - center.lng) * cosLat * 111_320;
    const dyMeters = (lat - center.lat) * 111_320;
    const scale = MAX_RADIUS_PX / maxRangeMeters;
    return { x: CX + dxMeters * scale, y: CY - dyMeters * scale };
  };

  const selectedPt = selectedSanctuary
    ? project(selectedSanctuary.lat, selectedSanctuary.lng)
    : null;

  return (
    <div className="relative flex h-[420px] w-full flex-col items-center justify-between overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex w-full items-center justify-between gap-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 truncate">
          <Compass className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
          <span className="truncate">Spatial Sanctuary Radar · {locationLabel}</span>
        </span>
        <ExternalLinkAnchor
          href={`https://www.openstreetmap.org/?mlat=${center.lat}&mlon=${center.lng}#map=14/${center.lat}/${center.lng}`}
          label="Open in OpenStreetMap"
          className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline shrink-0"
        />
      </div>

      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="h-[325px] w-full max-w-[360px]"
        role="img"
        aria-label="Radial neighborhood map of nearby clean-air shelters and transit hubs"
      >
        <title>Spatial Sanctuary Radar for {locationLabel}</title>
        <desc>
          Interactive compass showing {sanctuaries.length} nearby indoor shelters and transit hubs
          within {(maxRangeMeters / 1000).toFixed(1)} kilometers.
        </desc>

        <RadarGridRings maxRangeMeters={maxRangeMeters} />

        {selectedPt && (
          <line
            x1={CX}
            y1={CY}
            x2={selectedPt.x}
            y2={selectedPt.y}
            stroke="#0f766e"
            strokeWidth="2"
            strokeDasharray="5 3"
          />
        )}

        {sanctuaries.map((s) => (
          <RadarSanctuaryDot
            key={s.id}
            sanctuary={s}
            point={project(s.lat, s.lng)}
            isSelected={selectedSanctuary?.id === s.id}
            isFocused={focusedId === s.id}
            onSelect={() => onSelectSanctuary(s)}
            onFocusChange={(focused) =>
              setFocusedId((prev) => (focused ? s.id : prev === s.id ? null : prev))
            }
          />
        ))}

        <circle cx={CX} cy={CY} r="7" fill="#0f766e" stroke="#ffffff" strokeWidth="2.5" />
        <text
          x={CX}
          y={CY + 19}
          textAnchor="middle"
          className="fill-slate-800 text-[10px] font-semibold"
        >
          Active Area
        </text>
      </svg>

      <div className="w-full text-center text-xs text-slate-500 tabular-nums">
        {selectedSanctuary ? (
          <span>
            Selected: <strong className="text-slate-800">{selectedSanctuary.name}</strong> (
            {(selectedSanctuary.distanceMeters / 1000).toFixed(2)} km)
          </span>
        ) : (
          <span>
            Select any shelter dot or list item to inspect distance & zero-tailpipe savings.
          </span>
        )}
      </div>
    </div>
  );
}
