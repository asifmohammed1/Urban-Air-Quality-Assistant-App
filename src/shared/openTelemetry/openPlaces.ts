import {
  analyzeForecastWindows,
  assessWinterInversionRisk,
  haversineDistanceMeters,
  type CleanSanctuary,
  type EnvironmentTelemetry,
  type GeoCoordinates,
} from '../airQualityModel.ts';
import { fetchOpenMeteoAirQuality } from './openAirQuality.ts';
import { composeSignal, OPEN_FETCH_TIMEOUT_MS } from './openHttp.ts';
import { fetchOpenMeteoWeather } from './openWeather.ts';

function classifyOsmCategory(tags: Record<string, string> | undefined): string {
  if (tags?.amenity === 'library') return 'Public Library';
  if (tags?.amenity === 'community_centre') return 'Community Center';
  if (tags?.amenity === 'pharmacy') return 'Pharmacy';
  if (tags?.tourism === 'museum') return 'Museum';
  return 'Rail / Metro Hub';
}

/** Searches nearby filtered indoor spaces and transit hubs via OpenStreetMap Overpass API. */
export async function fetchOverpassSanctuaries(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<CleanSanctuary[]> {
  if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return [];
  const lat = Number(coords.lat.toFixed(6));
  const lng = Number(coords.lng.toFixed(6));
  const query = `[out:json][timeout:6];(node["amenity"~"^(library|community_centre|pharmacy)$"](around:3500,${lat},${lng});node["tourism"="museum"](around:3500,${lat},${lng});node["railway"~"^(station|subway_entrance)$"](around:3500,${lat},${lng}););out body 16;`;

  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: composeSignal(signal, 7000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!response.ok) return [];

    const raw = (await response.json()) as {
      elements?: Array<{ id: number; lat?: number; lon?: number; tags?: Record<string, string> }>;
    };
    const seen = new Set<string>();
    const results: CleanSanctuary[] = [];

    for (const el of raw.elements ?? []) {
      if (typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
      const name = el.tags?.name || el.tags?.['name:en'];
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());

      const street = [el.tags?.['addr:housenumber'], el.tags?.['addr:street']]
        .filter(Boolean)
        .join(' ');
      results.push({
        id: `osm-${el.id}`,
        name,
        address:
          street ||
          el.tags?.['addr:suburb'] ||
          el.tags?.['addr:city'] ||
          `${el.lat.toFixed(4)}, ${el.lon.toFixed(4)}`,
        category: classifyOsmCategory(el.tags),
        lat: el.lat,
        lng: el.lon,
        openNow: null,
        mapsUri: `https://www.openstreetmap.org/?mlat=${el.lat}&mlon=${el.lon}#map=16/${el.lat}/${el.lon}`,
        distanceMeters: haversineDistanceMeters(coords, { lat: el.lat, lng: el.lon }),
      });
    }

    return results.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 8);
  } catch {
    return [];
  }
}

/** Forward geocodes a city or neighborhood query using Open-Meteo Geocoding API. */
export async function geocodeOpenMeteo(
  address: string,
  signal?: AbortSignal
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', address);
  url.searchParams.set('count', '1');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const response = await fetch(url.toString(), {
    signal: composeSignal(signal, OPEN_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return null;

  const raw = (await response.json()) as {
    results?: Array<{
      name?: string;
      admin1?: string;
      country?: string;
      latitude?: number;
      longitude?: number;
    }>;
  };
  const match = raw.results?.[0];
  if (!match || typeof match.latitude !== 'number' || typeof match.longitude !== 'number') {
    return null;
  }

  return {
    lat: match.latitude,
    lng: match.longitude,
    formattedAddress:
      [match.name, match.admin1, match.country].filter(Boolean).join(', ') || address,
  };
}

/** Reverse geocodes coordinates into a concise locality label via OpenStreetMap Nominatim. */
export async function reverseGeocodeNominatim(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.lat}&lon=${coords.lng}&zoom=12`;
    const response = await fetch(url, {
      signal: composeSignal(signal, 5000),
      headers: { 'Accept-Language': 'en' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        country?: string;
      };
    };
    const city = data.address?.city || data.address?.town || data.address?.village;
    const concise = [city, data.address?.state, data.address?.country].filter(Boolean).join(', ');
    return concise || data.display_name || null;
  } catch {
    return null;
  }
}

/** Builds a full environmental telemetry snapshot directly from open meteorological endpoints. */
export async function fetchOpenTelemetrySnapshot(
  coords: GeoCoordinates,
  signal?: AbortSignal
): Promise<EnvironmentTelemetry> {
  const [aqBundle, wxBundle, sanctuaries] = await Promise.all([
    fetchOpenMeteoAirQuality(coords, signal),
    fetchOpenMeteoWeather(coords, signal).catch(() => null),
    fetchOverpassSanctuaries(coords, signal),
  ]);

  const weather = wxBundle?.current ?? null;
  const inversionRisk = assessWinterInversionRisk(weather, aqBundle.snapshot);
  const forecastWindows = analyzeForecastWindows(
    aqBundle.forecast,
    wxBundle?.hourly ?? [],
    'us_epa'
  );

  return {
    resolvedAddress: `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`,
    airQuality: aqBundle.snapshot,
    weather,
    inversionRisk,
    forecastWindows,
    sanctuaries,
  };
}
