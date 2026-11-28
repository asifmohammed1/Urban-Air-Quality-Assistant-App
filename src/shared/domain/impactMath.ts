import {
  CAR_CO2_GRAMS_PER_KM,
  CAR_NOX_GRAMS_PER_KM,
  WHO_24H_PM25_LIMIT,
  type ChoiceToggleState,
  type CleanSanctuary,
  type HouseholdProfile,
  type ImpactMetrics,
  type RouteComparison,
} from '../types.ts';

const WINTER_COLD_START_MULTIPLIER = 1.18;

function estimateCommuteSavings(profile: HouseholdProfile): { co2Grams: number; noxGrams: number } {
  if (profile.commuteMode === 'gas_car') {
    return {
      co2Grams: Math.round(
        profile.dailyCommuteKm * CAR_CO2_GRAMS_PER_KM * WINTER_COLD_START_MULTIPLIER * 0.68
      ),
      noxGrams: Number(
        (
          profile.dailyCommuteKm *
          CAR_NOX_GRAMS_PER_KM *
          WINTER_COLD_START_MULTIPLIER *
          0.75
        ).toFixed(2)
      ),
    };
  }
  if (profile.commuteMode === 'hybrid_ev') {
    return {
      co2Grams: Math.round(profile.dailyCommuteKm * 85 * 0.6),
      noxGrams: Number((profile.dailyCommuteKm * 0.12 * 0.7).toFixed(2)),
    };
  }
  return {
    co2Grams: Math.round(profile.dailyCommuteKm * CAR_CO2_GRAMS_PER_KM * 0.75),
    noxGrams: Number((profile.dailyCommuteKm * CAR_NOX_GRAMS_PER_KM * 0.8).toFixed(2)),
  };
}

/** Estimates daily CO2e/NOx avoided and indoor/inhaled PM2.5 reduction from toggled household choices. */
export function calculateChoiceImpact(
  profile: HouseholdProfile,
  pm25UgM3: number,
  options: ChoiceToggleState
): ImpactMetrics {
  const commute = options.adoptTransitOrWalk
    ? estimateCommuteSavings(profile)
    : { co2Grams: 0, noxGrams: 0 };

  const indoorSourceAddition =
    profile.heatingSource === 'wood_coal' ? 14 : profile.heatingSource === 'natural_gas' ? 4.5 : 0;
  const baselineIndoorPm25 = pm25UgM3 * 0.65 + indoorSourceAddition;

  let reductionFactor = 0;
  if (options.adoptTimedVentilationAndFiltration) {
    reductionFactor +=
      profile.filtrationLevel === 'hepa_purifier'
        ? 0.58
        : profile.filtrationLevel === 'diy_merv13'
          ? 0.48
          : 0.25;
  }
  if (options.adoptElectricCookingOrHeating && profile.heatingSource !== 'electric_heat_pump') {
    reductionFactor += 0.18;
  }

  const cappedIndoorDrop = Math.min(0.82, reductionFactor);
  const estimatedIndoorPm25UgM3 = Number(
    Math.max(1.5, baselineIndoorPm25 * (1 - cappedIndoorDrop)).toFixed(1)
  );

  const inhalationReduction =
    (options.adoptTimedVentilationAndFiltration ? 25 : 0) +
    (options.wearN95DuringPeak ? 55 : 0) +
    (options.adoptElectricCookingOrHeating ? 10 : 0);

  return {
    dailyCo2SavedGrams: commute.co2Grams,
    dailyNoxSavedGrams: commute.noxGrams,
    pm25InhalationReductionPct: Math.min(92, inhalationReduction),
    estimatedIndoorPm25DropPct: Math.round(cappedIndoorDrop * 100),
    estimatedIndoorPm25UgM3,
    whoPm25Multiple: Number((pm25UgM3 / WHO_24H_PM25_LIMIT).toFixed(1)),
  };
}

/** Estimates walking, transit, and driving times plus CO2e savings for a nearby sanctuary. */
export function estimateRouteComparison(sanctuary: CleanSanctuary): RouteComparison {
  const km = sanctuary.distanceMeters / 1000;
  const walkMins = Math.max(2, Math.round((km / 4.8) * 60));
  const transitMins = Math.max(3, Math.round((km / 20) * 60) + 4);
  const driveMins = Math.max(2, Math.round((km / 24) * 60));

  return {
    destinationName: sanctuary.name,
    transitSummary: `~${transitMins} min (${km.toFixed(1)} km)`,
    walkSummary: km <= 3.5 ? `~${walkMins} min (${km.toFixed(1)} km)` : null,
    driveSummary: `~${driveMins} min (${km.toFixed(1)} km)`,
    co2SavedGrams: Math.round(km * CAR_CO2_GRAMS_PER_KM * 0.72),
  };
}
