import { useCallback, useEffect, useRef, useState } from 'react';
import { HttpFetchError, safeFetchJson } from '../lib/http.ts';
import {
  DEFAULT_HOUSEHOLD_PROFILE,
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
import { householdProfileSchema } from '../shared/validation.ts';

const PROFILE_STORAGE_KEY = 'clearhearth_household_profile_v1';

function loadSavedProfile(): HouseholdProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_HOUSEHOLD_PROFILE;
    const merged = {
      ...DEFAULT_HOUSEHOLD_PROFILE,
      ...(JSON.parse(raw) as Record<string, unknown>),
    };
    const validated = householdProfileSchema.safeParse(merged);
    return validated.success ? validated.data : DEFAULT_HOUSEHOLD_PROFILE;
  } catch {
    return DEFAULT_HOUSEHOLD_PROFILE;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** Coordinates live air quality telemetry, household profile persistence, and tailored advisor plan state. */
export function useAirQualityDashboard() {
  const [coords, setCoords] = useState<GeoCoordinates>(WINTER_SMOG_PRESETS[0].coords);
  const [locationLabel, setLocationLabel] = useState<string>(WINTER_SMOG_PRESETS[0].label);
  const [profile, setProfile] = useState<HouseholdProfile>(loadSavedProfile);
  const [telemetry, setTelemetry] = useState<EnvironmentTelemetry | null>(null);
  const [plan, setPlan] = useState<AdvisorPlan | null>(null);
  const [isLoadingTelemetry, setIsLoadingTelemetry] = useState<boolean>(true);
  const [isLoadingPlan, setIsLoadingPlan] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const pendingLabelRef = useRef<string | undefined>(WINTER_SMOG_PRESETS[0].label);
  const locationLabelRef = useRef<string>(locationLabel);
  const coordsRef = useRef<GeoCoordinates>(coords);

  useEffect(() => {
    locationLabelRef.current = locationLabel;
    coordsRef.current = coords;
  }, [locationLabel, coords]);

  const telemetryAbortRef = useRef<AbortController | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);

  const updateProfile = useCallback((next: HouseholdProfile) => {
    const parsed = householdProfileSchema.safeParse(next);
    const safeProfile = parsed.success ? parsed.data : next;
    setProfile(safeProfile);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(safeProfile));
    } catch {
      console.warn('[ClearHearth] Unable to persist household profile to localStorage.');
    }
  }, []);

  const loadTelemetry = useCallback(
    async (targetCoords: GeoCoordinates, explicitLabel?: string) => {
      telemetryAbortRef.current?.abort();
      const controller = new AbortController();
      telemetryAbortRef.current = controller;

      setIsLoadingTelemetry(true);
      setError(null);

      try {
        let data: EnvironmentTelemetry;
        try {
          data = await safeFetchJson<EnvironmentTelemetry>('/api/environment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(targetCoords),
            signal: controller.signal,
          });
        } catch (apiErr) {
          if (isAbortError(apiErr)) return;
          if (apiErr instanceof HttpFetchError && (apiErr.status === 404 || apiErr.status >= 500)) {
            data = await fetchOpenTelemetrySnapshot(targetCoords, controller.signal);
          } else {
            throw apiErr;
          }
        }

        if (controller.signal.aborted) return;
        setTelemetry(data);
        setLocationLabel(
          explicitLabel ||
            data.resolvedAddress ||
            `${targetCoords.lat.toFixed(3)}, ${targetCoords.lng.toFixed(3)}`
        );
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : 'Unable to load environmental data.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingTelemetry(false);
        }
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
        const pm25 =
          currentTelemetry.airQuality.pollutants.find((p) => p.code === 'pm25')?.value ?? 12;
        const no2 =
          currentTelemetry.airQuality.pollutants.find((p) => p.code === 'no2')?.value ?? 15;
        const { metric, scale } = getPrimaryAqiContext(currentTelemetry.airQuality);

        const planInput: ActionPlanInput = {
          locationName: activeLocationName,
          coordinates: activeCoords,
          householdProfile: activeProfile,
          currentAqi: metric?.aqi ?? 55,
          aqiScale: scale,
          currentCategory: metric?.category ?? 'Moderate air quality',
          dominantPollutant: metric?.dominantPollutant ?? 'pm25',
          pm25UgM3: pm25,
          no2Ppb: no2,
          inversionSeverity: currentTelemetry.inversionRisk.severity,
          inversionSummary: currentTelemetry.inversionRisk.summary,
          cleanestWindowLabel: currentTelemetry.forecastWindows.cleanestWindow?.label ?? null,
          peakSmogWindowLabel: currentTelemetry.forecastWindows.peakSmogWindow?.label ?? null,
          windSpeedKmh: currentTelemetry.weather?.windSpeedKmh ?? 8,
          temperatureC: currentTelemetry.weather?.temperatureC ?? 6,
        };

        let nextPlan: AdvisorPlan;
        try {
          nextPlan = await safeFetchJson<AdvisorPlan>('/api/advisor/plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(planInput),
            signal: controller.signal,
          });
        } catch (err) {
          if (isAbortError(err)) return;
          nextPlan = buildAdaptiveActionPlan(planInput);
        }

        if (!controller.signal.aborted) {
          setPlan(nextPlan);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        setPlanError(
          err instanceof Error ? err.message : 'Could not generate tailored family guidance.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPlan(false);
        }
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
    pendingLabelRef.current = chosen.label;
    setLocationLabel(chosen.label);
    setCoords(chosen.coords);
  }, [coords]);

  const searchAddress = useCallback(async (query: string) => {
    setError(null);
    let payload: { lat: number; lng: number; formattedAddress: string } | null;
    try {
      payload = await safeFetchJson<{ lat: number; lng: number; formattedAddress: string }>(
        '/api/geocode',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: query }),
        }
      );
    } catch (apiErr) {
      if (apiErr instanceof HttpFetchError && (apiErr.status === 404 || apiErr.status >= 500)) {
        payload = await geocodeOpenMeteo(query);
      } else {
        throw apiErr;
      }
    }

    if (!payload) {
      throw new Error('Location not found. Try a city name or street address.');
    }

    pendingLabelRef.current = payload.formattedAddress;
    setLocationLabel(payload.formattedAddress);
    setCoords({ lat: payload.lat, lng: payload.lng });
  }, []);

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
