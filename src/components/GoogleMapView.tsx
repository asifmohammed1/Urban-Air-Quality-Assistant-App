import { useEffect } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CAR_CO2_GRAMS_PER_KM,
  estimateRouteComparison,
  type CleanSanctuary,
  type GeoCoordinates,
  type RouteComparison,
} from '../shared/airQualityModel.ts';
import { ExternalLinkAnchor } from './ui/ExternalLinkAnchor.tsx';

interface GoogleMapViewProps {
  center: GeoCoordinates;
  locationLabel: string;
  sanctuaries: CleanSanctuary[];
  selectedSanctuary: CleanSanctuary | null;
  mapsApiKey: string;
  showHeatmap: boolean;
  onSelectSanctuary: (s: CleanSanctuary) => void;
  onComparisonReady: (cmp: RouteComparison | null) => void;
  onMapsAuthFailure: () => void;
  onSelectCoordinates: (coords: GeoCoordinates) => void;
}

function MapsApiStatusWatcher({ onFailure }: { onFailure: () => void }) {
  const status = useApiLoadingStatus();
  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
      onFailure();
    }
  }, [status, onFailure]);
  return null;
}

function HeatmapOverlayController({ enabled, apiKey }: { enabled: boolean; apiKey: string }) {
  const map = useMap();

  useEffect(() => {
    if (!map || !apiKey) return;
    if (!enabled) {
      map.overlayMapTypes.clear();
      return;
    }

    const airQualityLayer = new google.maps.ImageMapType({
      getTileUrl: (coord, zoom) => {
        if (zoom < 0 || zoom > 16) return null;
        const numTiles = 1 << zoom;
        if (coord.y < 0 || coord.y >= numTiles) return null;
        const x = ((coord.x % numTiles) + numTiles) % numTiles;
        return `https://airquality.googleapis.com/v1/mapTypes/US_AQI/heatmapTiles/${zoom}/${x}/${coord.y}?key=${encodeURIComponent(apiKey)}`;
      },
      tileSize: new google.maps.Size(256, 256),
      maxZoom: 16,
      minZoom: 0,
      name: 'US AQI Heatmap',
      opacity: 0.55,
    });

    map.overlayMapTypes.clear();
    map.overlayMapTypes.insertAt(0, airQualityLayer);
    return () => map.overlayMapTypes.clear();
  }, [map, enabled, apiKey]);

  return null;
}

function RoutePolylineController({
  origin,
  destination,
  onComparisonReady,
}: {
  origin: GeoCoordinates;
  destination: CleanSanctuary | null;
  onComparisonReady: (cmp: RouteComparison | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  useEffect(() => {
    if (!map || !routesLib || !destination) {
      onComparisonReady(destination ? estimateRouteComparison(destination) : null);
      return;
    }

    let cancelled = false;
    let activePolylines: google.maps.Polyline[] = [];

    const runComparison = async () => {
      try {
        const destLatLng = { lat: destination.lat, lng: destination.lng };
        const fields = ['durationMillis', 'distanceMeters', 'path'];

        const formatRoute = (res?: { routes?: google.maps.routes.Route[] }) => {
          const r = res?.routes?.[0];
          if (!r) return null;
          const distKm = ((r.distanceMeters ?? 0) / 1000).toFixed(1);
          const mins = r.durationMillis ? Math.max(1, Math.round(r.durationMillis / 60_000)) : null;
          return {
            label: mins ? `${mins} min (${distKm} km)` : `${distKm} km`,
            distanceMeters: r.distanceMeters ?? 0,
            route: r,
          };
        };

        const [transitRes, walkRes, driveRes] = await Promise.allSettled([
          routesLib.Route.computeRoutes({
            origin,
            destination: destLatLng,
            travelMode: routesLib.TravelMode.TRANSIT,
            fields,
          }),
          routesLib.Route.computeRoutes({
            origin,
            destination: destLatLng,
            travelMode: routesLib.TravelMode.WALKING,
            fields,
          }),
          routesLib.Route.computeRoutes({
            origin,
            destination: destLatLng,
            travelMode: routesLib.TravelMode.DRIVING,
            fields,
          }),
        ]);

        if (cancelled) return;

        const transit = transitRes.status === 'fulfilled' ? formatRoute(transitRes.value) : null;
        const walk = walkRes.status === 'fulfilled' ? formatRoute(walkRes.value) : null;
        const drive = driveRes.status === 'fulfilled' ? formatRoute(driveRes.value) : null;

        const chosenRoute = transit?.route || walk?.route || drive?.route;
        if (chosenRoute) {
          activePolylines = chosenRoute.createPolylines({
            polylineOptions: { strokeColor: '#0f766e', strokeOpacity: 0.9, strokeWeight: 5 },
          });
          for (const line of activePolylines) line.setMap(map);
        }

        if (!transit && !walk && !drive) {
          onComparisonReady(estimateRouteComparison(destination));
          return;
        }

        const driveMeters = drive?.distanceMeters ?? destination.distanceMeters;
        onComparisonReady({
          destinationName: destination.name,
          transitSummary: transit?.label ?? null,
          walkSummary: walk?.label ?? null,
          driveSummary: drive?.label ?? null,
          co2SavedGrams: Math.round((driveMeters / 1000) * CAR_CO2_GRAMS_PER_KM * 0.72),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('RESOURCE_EXHAUSTED')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onComparisonReady(estimateRouteComparison(destination));
      }
    };

    void runComparison();

    return () => {
      cancelled = true;
      for (const line of activePolylines) line.setMap(null);
    };
  }, [map, routesLib, origin, destination, onComparisonReady]);

  return null;
}

function SanctuaryMarker({
  sanctuary,
  isSelected,
  onSelect,
}: {
  sanctuary: CleanSanctuary;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: sanctuary.lat, lng: sanctuary.lng }}
        onClick={onSelect}
        title={sanctuary.name}
      >
        <Pin
          background={isSelected ? '#0f766e' : '#1e293b'}
          borderColor="#ffffff"
          glyphColor="#ffffff"
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onSelect}>
          <div className="max-w-xs p-1 text-slate-900">
            <div className="text-xs text-slate-500">{sanctuary.category}</div>
            <div className="font-semibold text-sm">{sanctuary.name}</div>
            <div className="mt-0.5 text-xs text-slate-600">{sanctuary.address}</div>
            <div className="mt-2">
              <ExternalLinkAnchor
                href={sanctuary.mapsUri}
                label="Open Map Link"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 underline"
              />
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function GoogleMapView({
  center,
  locationLabel,
  sanctuaries,
  selectedSanctuary,
  mapsApiKey,
  showHeatmap,
  onSelectSanctuary,
  onComparisonReady,
  onMapsAuthFailure,
  onSelectCoordinates,
}: GoogleMapViewProps) {
  return (
    <div className="h-[420px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
      <GoogleMap
        defaultCenter={center}
        center={center}
        defaultZoom={13}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={(ev) => {
          if (ev.detail.latLng) {
            onSelectCoordinates({ lat: ev.detail.latLng.lat, lng: ev.detail.latLng.lng });
          }
        }}
        style={{ width: '100%', height: '100%' }}
      >
        <MapsApiStatusWatcher onFailure={onMapsAuthFailure} />
        <HeatmapOverlayController enabled={showHeatmap} apiKey={mapsApiKey} />
        <RoutePolylineController
          origin={center}
          destination={selectedSanctuary}
          onComparisonReady={onComparisonReady}
        />
        <AdvancedMarker position={center} title={locationLabel}>
          <Pin background="#0f766e" borderColor="#ffffff" glyphColor="#ffffff" scale={1.15} />
        </AdvancedMarker>
        {sanctuaries.map((s) => (
          <SanctuaryMarker
            key={s.id}
            sanctuary={s}
            isSelected={selectedSanctuary?.id === s.id}
            onSelect={() => onSelectSanctuary(s)}
          />
        ))}
      </GoogleMap>
    </div>
  );
}
