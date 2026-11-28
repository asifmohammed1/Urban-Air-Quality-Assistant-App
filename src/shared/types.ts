export type SensitiveGroup =
  | 'children'
  | 'elderly'
  | 'respiratory'
  | 'pregnant'
  | 'athletes';

export type CommuteMode = 'gas_car' | 'hybrid_ev' | 'public_transit' | 'walk_bike';
export type HeatingSource = 'wood_coal' | 'natural_gas' | 'electric_heat_pump';
export type FiltrationLevel = 'none' | 'diy_merv13' | 'hepa_purifier';
export type AqiScale = 'uaqi' | 'us_epa';
export type InversionSeverity = 'Low' | 'Moderate' | 'High' | 'Severe';
export type AqiSeverityLevel = 'Excellent' | 'Moderate' | 'Sensitive Risk' | 'Unhealthy' | 'Severe';

export interface HouseholdProfile {
  householdName: string;
  householdSize: number;
  sensitiveGroups: SensitiveGroup[];
  commuteMode: CommuteMode;
  dailyCommuteKm: number;
  heatingSource: HeatingSource;
  filtrationLevel: FiltrationLevel;
  homeSizeSqM: number;
}

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface PollutantMetric {
  code: string;
  displayName: string;
  fullName: string;
  value: number;
  units: string;
  sources?: string;
  effects?: string;
}

export interface AqiIndexMetric {
  code: string;
  displayName: string;
  aqi: number;
  aqiDisplay: string;
  category: string;
  dominantPollutant: string;
  colorHex: string;
}

export interface HealthRecommendationsMap {
  generalPopulation?: string;
  elderly?: string;
  lungDiseasePopulation?: string;
  heartDiseasePopulation?: string;
  athletes?: string;
  pregnantWomen?: string;
  children?: string;
}

export interface AirQualitySnapshot {
  dateTime: string;
  regionCode: string;
  universalAqi: AqiIndexMetric | null;
  localAqi: AqiIndexMetric | null;
  pollutants: PollutantMetric[];
  healthRecommendations: HealthRecommendationsMap;
  dataSource?: string;
}

export interface HourlyAirQualityPoint {
  dateTime: string;
  aqi: number;
  category: string;
  dominantPollutant: string;
  pm25Value?: number;
}

export interface WeatherSnapshot {
  currentTime: string;
  conditionText: string;
  conditionType: string;
  temperatureC: number;
  feelsLikeC: number;
  relativeHumidity: number;
  windSpeedKmh: number;
  windDirectionCardinal: string;
  pressureHpa: number;
  visibilityKm: number;
  isDaytime: boolean;
}

export interface HourlyWeatherPoint {
  startTime: string;
  temperatureC: number;
  windSpeedKmh: number;
  relativeHumidity: number;
  precipitationPercent: number;
}

export interface InversionRiskAssessment {
  severity: InversionSeverity;
  score: number;
  factors: string[];
  summary: string;
}

export interface DailyWindowAnalysis {
  scale: AqiScale;
  cleanestWindow: {
    startIso: string;
    endIso: string;
    avgAqi: number;
    label: string;
  } | null;
  peakSmogWindow: {
    startIso: string;
    endIso: string;
    avgAqi: number;
    label: string;
  } | null;
  hourlySeries: Array<{
    timeLabel: string;
    isoTime: string;
    aqi: number;
    windSpeedKmh: number | null;
    temperatureC: number | null;
  }>;
}

export interface CleanSanctuary {
  id: string;
  name: string;
  address: string;
  category: string;
  lat: number;
  lng: number;
  openNow: boolean | null;
  mapsUri: string;
  distanceMeters: number;
}

export interface EnvironmentTelemetry {
  resolvedAddress: string;
  airQuality: AirQualitySnapshot;
  weather: WeatherSnapshot | null;
  inversionRisk: InversionRiskAssessment;
  forecastWindows: DailyWindowAnalysis;
  sanctuaries: CleanSanctuary[];
}

export interface ChoiceToggleState {
  adoptTransitOrWalk: boolean;
  adoptTimedVentilationAndFiltration: boolean;
  adoptElectricCookingOrHeating: boolean;
  wearN95DuringPeak: boolean;
}

export interface ImpactMetrics {
  dailyCo2SavedGrams: number;
  dailyNoxSavedGrams: number;
  pm25InhalationReductionPct: number;
  estimatedIndoorPm25DropPct: number;
  estimatedIndoorPm25UgM3: number;
  whoPm25Multiple: number;
}

export interface RoutineRecommendation {
  timeWindow: string;
  title: string;
  guidance: string;
  emissionImpact: string;
  exposureImpact: string;
  priority: 'critical' | 'recommended' | 'optional';
}

export interface IndoorHack {
  title: string;
  mechanism: string;
  actionSteps: string[];
  directImpact: string;
  estimatedCostTier: 'Free' | 'Low-Cost' | 'Upgrade';
}

export interface SustainableSwap {
  currentHabit: string;
  sustainableAlternative: string;
  directHealthBenefit: string;
  emissionReduction: string;
  feasibilityNote: string;
}

export interface AdvisorPlan {
  headline: string;
  winterSmogSummary: string;
  dailyRoutines: RoutineRecommendation[];
  indoorHacks: IndoorHack[];
  sustainableSwaps: SustainableSwap[];
  communityAction: string;
  generatedAt: string;
}

export interface ActionPlanInput {
  locationName: string;
  coordinates: GeoCoordinates;
  householdProfile: HouseholdProfile;
  currentUaqi: number;
  aqiScale?: AqiScale;
  currentCategory: string;
  dominantPollutant: string;
  pm25UgM3: number;
  no2Ppb: number;
  inversionSeverity: string;
  inversionSummary: string;
  cleanestWindowLabel: string | null;
  peakSmogWindowLabel: string | null;
  windSpeedKmh: number;
  temperatureC: number;
}

export interface GroundedSourceLink {
  title: string;
  uri: string;
  kind: 'web' | 'maps';
}

export interface AdvisorAnswer {
  markdown: string;
  sources: GroundedSourceLink[];
}

export interface AdvisorQuestionInput {
  question: string;
  locationName: string;
  coordinates: GeoCoordinates;
  mode: 'search_policy' | 'maps_sanctuaries';
  currentUaqi: number;
  aqiScale?: AqiScale;
  pm25UgM3: number;
  householdSummary: string;
}

export interface RouteComparison {
  destinationName: string;
  transitSummary: string | null;
  walkSummary: string | null;
  driveSummary: string | null;
  co2SavedGrams: number | null;
}

export interface AqiSeverityInfo {
  level: AqiSeverityLevel;
  hex: string;
  maskAdvice: string;
}

export const WHO_24H_PM25_LIMIT = 15;
export const CAR_CO2_GRAMS_PER_KM = 192;
export const CAR_NOX_GRAMS_PER_KM = 0.35;

export const DEFAULT_HOUSEHOLD_PROFILE: HouseholdProfile = {
  householdName: 'Rivera Family',
  householdSize: 4,
  sensitiveGroups: ['children', 'elderly'],
  commuteMode: 'gas_car',
  dailyCommuteKm: 18,
  heatingSource: 'natural_gas',
  filtrationLevel: 'diy_merv13',
  homeSizeSqM: 110,
};
