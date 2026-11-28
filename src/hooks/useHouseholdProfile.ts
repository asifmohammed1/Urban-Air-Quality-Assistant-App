import { useCallback, useState } from 'react';
import { DEFAULT_HOUSEHOLD_PROFILE, type HouseholdProfile } from '../shared/airQualityModel.ts';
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

/** Manages the user's household air & mobility profile with Zod-validated localStorage persistence. */
export function useHouseholdProfile() {
  const [profile, setProfile] = useState<HouseholdProfile>(loadSavedProfile);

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

  return { profile, updateProfile };
}
