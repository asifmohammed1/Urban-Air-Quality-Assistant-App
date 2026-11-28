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
import { buildAdaptiveActionPlan } from '../shared/fallbackAdvisor.ts';
import { fetchOpenTelemetrySnapshot, geocodeOpenMeteo } from '../shared/openTelemetry.ts';

export interface CityPreset {
  id: string;
  label: string;
  subtitle: string;
  coords: GeoCoordinates;
}

export const WINTER_SMOG_PRESETS: ReadonlyArray<CityPreset> = [
  { id: 'hyderabad', label: 'Hyderabad, IN', subtitle: 'Deccan Winter Haze', coords: { lat: 17.385, lng: 78.4867 } },
  { id: 'delhi', label: 'New Delhi, IN', subtitle: 'Severe Winter Smog', coords: { lat: 28.6139, lng: 77.209 } },
  { id: 'slc', label: 'Salt Lake City, UT', subtitle: 'Mountain Basin Inversion', coords: { lat: 40.7608, lng: -111.891 } },
  { id: 'milan', label: 'Milan, IT', subtitle: 'Po Valley Stagnation', coords: { lat: 45.4642, lng: 9.19 } },
  { id: 'london', label: 'London, UK', subtitle: 'Urban Corridor', coords: { lat: 51.5072, lng: -0.1276 } },
  { id: 'fairbanks', label: 'Fairbanks, AK', subtitle: 'Subarctic Ice Fog & Smoke', coords: { lat: 64.8378, lng: -147.7164 } },
];

export const RANDOM_LOCATION_POOL: ReadonlyArray<CityPreset> = [
  ...WINTER_SMOG_PRESETS,
  { id: 'lahore', label: 'Lahore, PK', subtitle: 'Indus Basin Inversion', coords: { lat: 31.5204, lng: 74.3587 } },
  { id: 'kathmandu', label: 'Kathmandu, NP', subtitle: 'Himalayan Valley Bowl', coords: { lat: 27.7172, lng: 85.324 } },
  { id: 'warsaw', label: 'Warsaw, PL', subtitle: 'Winter Heating Smog', coords: { lat: 52.2297, lng: 21.0122 } },
  { id: 'ulaanbaatar', label: 'Ulaanbaatar, MN', subtitle: 'Cold-Air Basin Trap', coords: { lat: 47.8864, lng: 106.9057 } },
  { id: 'beijing', label: 'Beijing, CN', subtitle: 'North China Plain Haze', coords: { lat: 39.9042, lng: 116.4074 } },
  { id: 'bishkek', label: 'Bishkek, KG', subtitle: 'Foothill Winter Smog', coords: { lat: 42.8746, lng: 74.5698 } },
];

const PROFILE_STORAGE_KEY = 'clearhearth_household_profile_v1';

function loadSavedProfile(): HouseholdProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_HOUSEHOLD_PROFILE;
    return { ...DEFAULT_HOUSEHOLD_PROFILE, ...(JSON.parse(raw) as Partial<HouseholdProfile>) };
  } catch {
    return DEFAULT_HOUSEHOLD_PROFILE;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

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
  locationLabelRef.current = locationLabel;
  const coordsRef = useRef<GeoCoordinates>(coords);
  coordsRef.current = coords;

  const telemetryAbortRef = useRef<AbortController | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);

  const updateProfile = useCallback((next: HouseholdProfile) => {
    setProfile(next);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      console.warn('[ClearHearth] Unable to persist household profile to localStorage.');
    }
  }, []);

  const loadTelemetry = useCallback(async (targetCoords: GeoCoordinates, explicitLabel?: string) => {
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
  }, []);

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
        const pm25 = currentTelemetry.airQuality.pollutants.find((p) => p.code === 'pm25')?.value ?? 12;
        const no2 = currentTelemetry.airQuality.pollutants.find((p) => p.code === 'no2')?.value ?? 15;
        const { metric, scale } = getPrimaryAqiContext(currentTelemetry.airQuality);

        const planInput: ActionPlanInput = {
          locationName: activeLocationName,
          coordinates: activeCoords,
          householdProfile: activeProfile,
          currentUaqi: metric?.aqi ?? 55,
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
    const candidates = RANDOM_LOCATION_POOL.filter(
      (c) =>
        Math.abs(c.coords.lat - coords.lat) > 0.05 ||
        Math.abs(c.coords.lng - coords.lng) > 0.05
    );
    const chosen =
      candidates[Math.floor(Math.random() * candidates.length)] ?? RANDOM_LOCATION_POOL[0];
    pendingLabelRef.current = chosen.label;
    setLocationLabel(chosen.label);
    setCoords(chosen.coords);
  }, [coords]);

  const searchAddress = useCallback(async (query: string) => {
    setError(null);
    let payload: { lat: number; lng: number; formattedAddress: string } | null = null;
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
    reloadTelemetry: () => void loadTelemetry(coords, locationLabel),
    regeneratePlan: () => telemetry && void refreshPlan(telemetry, profile, locationLabel, coords),
  };
}
