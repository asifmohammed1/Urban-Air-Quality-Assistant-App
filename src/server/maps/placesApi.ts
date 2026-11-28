import {
  haversineDistanceMeters,
  type CleanSanctuary,
  type GeoCoordinates,
} from '../../shared/airQualityModel.ts';
import { fetchOverpassSanctuaries } from '../../shared/openTelemetry.ts';
import { TtlCache } from '../cache.ts';
import {
  coordKey,
  fetchMapsJson,
  getMapsApiKey,
  UpstreamApiError,
  warnFallback,
} from './mapsClient.ts';

const placesCache = new TtlCache<CleanSanctuary[]>(150, 15 * 60 * 1000);

/** Finds nearby indoor clean-air shelters and transit hubs via Places API (New) or Overpass fallback. */
export async function fetchNearbyCleanSanctuaries(
  coords: GeoCoordinates
): Promise<CleanSanctuary[]> {
  const key = `places:${coordKey(coords.lat, coords.lng)}`;
  const cached = placesCache.get(key);
  if (cached) return cached;

  const apiKey = getMapsApiKey();
  if (apiKey) {
    interface RawPlacesResponse {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        primaryType?: string;
        primaryTypeDisplayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
        googleMapsUri?: string;
        currentOpeningHours?: { openNow?: boolean };
      }>;
    }

    try {
      const data = await fetchMapsJson<RawPlacesResponse>(
        'https://places.googleapis.com/v1/places:searchNearby',
        {
          method: 'POST',
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.googleMapsUri,places.currentOpeningHours.openNow',
          },
          body: JSON.stringify({
            includedTypes: [
              'library',
              'museum',
              'community_center',
              'pharmacy',
              'subway_station',
              'train_station',
            ],
            maxResultCount: 8,
            rankPreference: 'DISTANCE',
            locationRestriction: {
              circle: { center: { latitude: coords.lat, longitude: coords.lng }, radius: 4000 },
            },
            languageCode: 'en',
          }),
        }
      );

      const results: CleanSanctuary[] = [];
      for (const p of data.places ?? []) {
        const lat = p.location?.latitude;
        const lng = p.location?.longitude;
        if (typeof lat !== 'number' || typeof lng !== 'number') continue;
        results.push({
          id: p.id ?? `${lat}-${lng}`,
          name: p.displayName?.text ?? 'Community Location',
          address: p.formattedAddress ?? 'Address unavailable',
          category: p.primaryTypeDisplayName?.text ?? p.primaryType ?? 'Indoor Space',
          lat,
          lng,
          openNow: p.currentOpeningHours?.openNow ?? null,
          mapsUri:
            p.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
          distanceMeters: haversineDistanceMeters(coords, { lat, lng }),
        });
      }

      placesCache.set(key, results);
      return results;
    } catch (error) {
      if (error instanceof UpstreamApiError && error.isQuotaExceeded) throw error;
      warnFallback('PlacesNearby', error);
    }
  }

  const osmResults = await fetchOverpassSanctuaries(coords);
  placesCache.set(key, osmResults);
  return osmResults;
}
