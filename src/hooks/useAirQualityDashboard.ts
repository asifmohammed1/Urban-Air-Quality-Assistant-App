import { useCallback, useEffect, useRef, useState } from 'react';
import { HttpFetchError, safeFetchJson } from '../lib/http.ts';
import {
  getPrimaryAqiContext,
  type ActionPlanInput,
  type AdvisorPlan,
  type EnvironmentTelemetry,
  type GeoCoordinates,
  type HouseholdProfile,
} from '../shared/airQualityModel.ts';
import { pickDifferentPreset, WINTER_SMOG_PRESETS } from '../shared/cityPresets.ts';
import { buildAdaptiveActionPlan } from '../shared/fallbackAdvisor.ts';
import { fetchOpenTelemetrySnapshot, geocodeOpenMeteo } from '../shared/openTelemetry.ts';
import { useHouseholdProfile } from './useHouseholdProfile.ts';

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function buildActionPlanInput(
  telemetry: EnvironmentTelemetry,
  profile: HouseholdProfile,
  locationName: string,
  coordinates: GeoCoordinates
): ActionPlanInput {
  const pm25 = telemetry.airQuality.pollutants.find((p) => p.code === 'pm25')?.value ?? 12;
  const no2 = telemetry.airQuality.pollutants.find((p) => p.code === 'no2')?.value ?? 15;
  const { metric, scale } = getPrimaryAqiContext(telemetry.airQuality);

  return {
    locationName,
    coordinates,
    householdProfile: profile,
    currentAqi: metric?.aqi ?? 55,
    aqiScale: scale,
    currentCategory: metric?.category ?? 'Moderate air quality',
    dominantPollutant: metric?.dominantPollutant ?? 'pm25',
    pm25UgM3: pm25,
    no2Ppb: no2,
    inversionSeverity: telemetry.inversionRisk.severity,
    inversionSummary: telemetry.inversionRisk.summary,
    cleanestWindowLabel: telemetry.forecastWindows.cleanestWindow?.label ?? null,
    peakSmogWindowLabel: telemetry.forecastWindows.peakSmogWindow?.label ?? null,
    windSpeedKmh: telemetry.weather?.windSpeedKmh ?? 8,
    temperatureC: telemetry.weather?.temperatureC ?? 6,
  };
}

async function requestEnvironmentTelemetry(
  coords: GeoCoordinates,
  signal: AbortSignal
): Promise<EnvironmentTelemetry> {
  try {
    return await safeFetchJson<EnvironmentTelemetry>('/api/environment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(coords),
      signal,
    });
  } catch (apiErr) {
    if (apiErr instanceof HttpFetchError && (apiErr.status === 404 || apiErr.status >= 500)) {
      return fetchOpenTelemetrySnapshot(coords, signal);
    }
    throw apiErr;
  }
}

async function requestGeocodeAddress(
  query: string
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  try {
    return await safeFetchJson<{ lat: number; lng: number; formattedAddress: string }>(
      '/api/geocode',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: query }),
      }
    );
  } catch (apiErr) {
    if (apiErr instanceof HttpFetchError && (apiErr.status === 404 || apiErr.status >= 500)) {
      return geocodeOpenMeteo(query);
    }
    throw apiErr;
  }
}

/** Coordinates live air quality telemetry, household profile state, and tailored advisor plans. */
export function useAirQualityDashboard() {
  const [coords, setCoords] = useState<GeoCoordinates>(WINTER_SMOG_PRESETS[0].coords);
  const [locationLabel, setLocationLabel] = useState<string>(WINTER_SMOG_PRESETS[0].label);
  const { profile, updateProfile } = useHouseholdProfile();
  const [telemetry, setTelemetry] = useState<EnvironmentTelemetry | null>(null);
  const [plan, setPlan] = useState<AdvisorPlan | null>(null);
  const [isLoadingTelemetry, setIsLoadingTelemetry] = useState(true);
  const [isLoadingPlan, setIsLoadingPlan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const pendingLabelRef = useRef<string | undefined>(WINTER_SMOG_PRESETS[0].label);
  const locationLabelRef = useRef<string>(locationLabel);
  const coordsRef = useRef<GeoCoordinates>(coords);
  const telemetryAbortRef = useRef<AbortController | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    locationLabelRef.current = locationLabel;
    coordsRef.current = coords;
  }, [locationLabel, coords]);

  const loadTelemetry = useCallback(
    async (targetCoords: GeoCoordinates, explicitLabel?: string) => {
      telemetryAbortRef.current?.abort();
      const controller = new AbortController();
      telemetryAbortRef.current = controller;

      setIsLoadingTelemetry(true);
      setError(null);
      try {
        const data = await requestEnvironmentTelemetry(targetCoords, controller.signal);
        if (controller.signal.aborted) return;
        setTelemetry(data);
        setLocationLabel(
          explicitLabel ||
            data.resolvedAddress ||
            `${targetCoords.lat.toFixed(3)}, ${targetCoords.lng.toFixed(3)}`
        );
      } catch (err) {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : 'Unable to load environmental data.');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingTelemetry(false);
      }
    },
    []
  );

  useEffect(() => {
    const labelForRequest = pendingLabelRef.current;
    pendingLabelRef.current = undefined;
    void loadTelemetry(coords, labelForRequest);
    return () => telemetryAbortRef.current?.abort();
  }, [coords, loadTelemetry]);

  const refreshPlan = useCallback(
    async (
      currentTelemetry: EnvironmentTelemetry,
      activeProfile: HouseholdProfile,
      activeLocationName: string,
      activeCoords: GeoCoordinates
    ) => {
      planAbortRef.current?.abort();
      const controller = new AbortController();
      planAbortRef.current = controller;

      setIsLoadingPlan(true);
      setPlanError(null);
      try {
        const planInput = buildActionPlanInput(
          currentTelemetry,
          activeProfile,
          activeLocationName,
          activeCoords
        );
        const nextPlan = await safeFetchJson<AdvisorPlan>('/api/advisor/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(planInput),
          signal: controller.signal,
        }).catch((err) => {
          if (isAbortError(err)) throw err;
          return buildAdaptiveActionPlan(planInput);
        });
        if (!controller.signal.aborted) setPlan(nextPlan);
      } catch (err) {
        if (!isAbortError(err)) {
          setPlanError(
            err instanceof Error ? err.message : 'Could not generate tailored family guidance.'
          );
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingPlan(false);
      }
    },
    []
  );

  useEffect(() => {
    if (telemetry) {
      void refreshPlan(telemetry, profile, locationLabelRef.current, coordsRef.current);
    }
    return () => planAbortRef.current?.abort();
  }, [telemetry, profile, refreshPlan]);

  const selectLocation = useCallback((nextCoords: GeoCoordinates, label?: string) => {
    pendingLabelRef.current = label;
    if (label) setLocationLabel(label);
    setCoords(nextCoords);
  }, []);

  const selectRandomLocation = useCallback(() => {
    const chosen = pickDifferentPreset(coords);
    selectLocation(chosen.coords, chosen.label);
  }, [coords, selectLocation]);

  const searchAddress = useCallback(
    async (query: string) => {
      setError(null);
      const payload = await requestGeocodeAddress(query);
      if (!payload) {
        throw new Error('Location not found. Try a city name or street address.');
      }
      selectLocation({ lat: payload.lat, lng: payload.lng }, payload.formattedAddress);
    },
    [selectLocation]
  );

  const reloadTelemetry = useCallback(() => {
    void loadTelemetry(coordsRef.current, locationLabelRef.current);
  }, [loadTelemetry]);

  const regeneratePlan = useCallback(() => {
    if (telemetry) {
      void refreshPlan(telemetry, profile, locationLabelRef.current, coordsRef.current);
    }
  }, [telemetry, profile, refreshPlan]);

  return {
    coords,
    locationLabel,
    profile,
    telemetry,
    plan,
    isLoadingTelemetry,
    isLoadingPlan,
    error,
    planError,
    updateProfile,
    selectLocation,
    selectRandomLocation,
    searchAddress,
    reloadTelemetry,
    regeneratePlan,
  };
}
