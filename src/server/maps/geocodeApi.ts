import type { GeoCoordinates } from '../../shared/airQualityModel.ts';
import { geocodeOpenMeteo, reverseGeocodeNominatim } from '../../shared/openTelemetry.ts';
import { TtlCache } from '../cache.ts';
import {
  coordKey,
  fetchMapsJson,
  getMapsApiKey,
  UpstreamApiError,
  warnFallback,
} from './mapsClient.ts';

const reverseGeocodeCache = new TtlCache<string>(200, 30 * 60 * 1000);

/** Resolves coordinates into a human-readable address using Google Geocoding v4 or Nominatim fallback. */
export async function reverseGeocodeCoordinates(coords: GeoCoordinates): Promise<string> {
  const cacheKey = `rev:${coordKey(coords.lat, coords.lng)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const url = new URL('https://geocode.googleapis.com/v4/geocode/location');
      url.searchParams.set('location.latitude', String(coords.lat));
      url.searchParams.set('location.longitude', String(coords.lng));
      url.searchParams.set('languageCode', 'en');

      const data = await fetchMapsJson<{ results?: Array<{ formattedAddress?: string }> }>(
        url.toString(),
        {
          method: 'GET',
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'results.formattedAddress',
          },
        }
      );
      const resolved = data.results?.[0]?.formattedAddress;
      if (resolved) {
        reverseGeocodeCache.set(cacheKey, resolved);
        return resolved;
      }
    } catch (error) {
      warnFallback('ReverseGeocode', error);
    }
  }

  const nomResolved = await reverseGeocodeNominatim(coords);
  if (nomResolved) {
    reverseGeocodeCache.set(cacheKey, nomResolved);
    return nomResolved;
  }

  return `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`;
}

/** Resolves a free-form address or city string into coordinates via Google Geocoding v4 or Open-Meteo. */
export async function forwardGeocodeAddress(
  address: string
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  const apiKey = getMapsApiKey();

  if (apiKey) {
    try {
      const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(address)}?languageCode=en`;
      const data = await fetchMapsJson<{
        results?: Array<{
          formattedAddress?: string;
          location?: { latitude?: number; longitude?: number };
        }>;
      }>(url, {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'results.location,results.formattedAddress',
        },
      });

      const first = data.results?.[0];
      const lat = first?.location?.latitude;
      const lng = first?.location?.longitude;
      if (typeof lat === 'number' && typeof lng === 'number') {
        return { lat, lng, formattedAddress: first?.formattedAddress ?? address };
      }
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('ForwardGeocode', error);
    }
  }

  return geocodeOpenMeteo(address);
}
