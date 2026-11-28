import type { GeoCoordinates } from './types.ts';

export interface CityPreset {
  id: string;
  label: string;
  subtitle: string;
  coords: GeoCoordinates;
}

export const WINTER_SMOG_PRESETS: ReadonlyArray<CityPreset> = [
  {
    id: 'hyderabad',
    label: 'Hyderabad, IN',
    subtitle: 'Deccan Winter Haze',
    coords: { lat: 17.385, lng: 78.4867 },
  },
  {
    id: 'delhi',
    label: 'New Delhi, IN',
    subtitle: 'Severe Winter Smog',
    coords: { lat: 28.6139, lng: 77.209 },
  },
  {
    id: 'slc',
    label: 'Salt Lake City, UT',
    subtitle: 'Mountain Basin Inversion',
    coords: { lat: 40.7608, lng: -111.891 },
  },
  {
    id: 'milan',
    label: 'Milan, IT',
    subtitle: 'Po Valley Stagnation',
    coords: { lat: 45.4642, lng: 9.19 },
  },
  {
    id: 'london',
    label: 'London, UK',
    subtitle: 'Urban Corridor',
    coords: { lat: 51.5072, lng: -0.1276 },
  },
  {
    id: 'fairbanks',
    label: 'Fairbanks, AK',
    subtitle: 'Subarctic Ice Fog & Smoke',
    coords: { lat: 64.8378, lng: -147.7164 },
  },
];

export const RANDOM_LOCATION_POOL: ReadonlyArray<CityPreset> = [
  ...WINTER_SMOG_PRESETS,
  {
    id: 'lahore',
    label: 'Lahore, PK',
    subtitle: 'Indus Basin Inversion',
    coords: { lat: 31.5204, lng: 74.3587 },
  },
  {
    id: 'kathmandu',
    label: 'Kathmandu, NP',
    subtitle: 'Himalayan Valley Bowl',
    coords: { lat: 27.7172, lng: 85.324 },
  },
  {
    id: 'warsaw',
    label: 'Warsaw, PL',
    subtitle: 'Winter Heating Smog',
    coords: { lat: 52.2297, lng: 21.0122 },
  },
  {
    id: 'ulaanbaatar',
    label: 'Ulaanbaatar, MN',
    subtitle: 'Cold-Air Basin Trap',
    coords: { lat: 47.8864, lng: 106.9057 },
  },
  {
    id: 'beijing',
    label: 'Beijing, CN',
    subtitle: 'North China Plain Haze',
    coords: { lat: 39.9042, lng: 116.4074 },
  },
  {
    id: 'bishkek',
    label: 'Bishkek, KG',
    subtitle: 'Foothill Winter Smog',
    coords: { lat: 42.8746, lng: 74.5698 },
  },
];

/** Selects a different city preset from the pool using an optional deterministic seed index. */
export function pickDifferentPreset(current: GeoCoordinates, randomIndex?: number): CityPreset {
  const candidates = RANDOM_LOCATION_POOL.filter(
    (c) =>
      Math.abs(c.coords.lat - current.lat) > 0.05 || Math.abs(c.coords.lng - current.lng) > 0.05
  );
  const pool = candidates.length > 0 ? candidates : RANDOM_LOCATION_POOL;
  const idx =
    typeof randomIndex === 'number'
      ? Math.abs(Math.floor(randomIndex)) % pool.length
      : Math.floor(Math.random() * pool.length);
  return pool[idx];
}
