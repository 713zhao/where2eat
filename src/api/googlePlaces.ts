import { LANGUAGE_TAGS } from '../i18n';
import { MAX_RADIUS_METERS, PLACE_TYPES, type Language, type LatLon, type PlaceType, type Restaurant } from '../types';
import { haversineMeters } from '../utils/geo';
import { hoursFromGoogle, type GooglePeriod } from '../utils/hours';
import { backendError, postToBackend } from './backend';

const ENDPOINT = '/api/places';
const REQUEST_TIMEOUT_MS = 10000;

/** Thrown when no Google Places API key is configured - callers should skip this tier silently. */
export class GooglePlacesNotConfiguredError extends Error {}

interface GooglePlace {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  rating?: number;
  formattedAddress?: string;
  primaryType?: string;
  regularOpeningHours?: { periods?: GooglePeriod[] };
}

interface GooglePlacesResponse {
  places?: GooglePlace[];
}

const VENUE = /hotel|hostel|motel|resort|lodging|(^|_)inn$|guest_house|bed_and_breakfast|shopping_mall|department_store|museum|tourist_attraction|casino|convention_center|event_venue|movie_theater|amusement|supermarket|convenience_store|gas_station|airport/;

/** Google's own, finer type -> our PlaceType, or undefined for something else (a hotel with a restaurant). */
function typeFrom(primaryType = ''): PlaceType | undefined {
  if (primaryType === 'food_court') return 'food_court';
  if (['fast_food_restaurant', 'sandwich_shop', 'meal_takeaway'].includes(primaryType)) return 'fast_food';
  if (primaryType === 'restaurant' || primaryType.endsWith('_restaurant') || primaryType === 'bar_and_grill') return 'restaurant';
  if (/cafe|coffee|tea_house|bakery|dessert|ice_cream|juice/.test(primaryType)) return 'cafe';
  if (/(^|_)(bar|pub)$/.test(primaryType) || primaryType === 'night_club') return 'pub';
  return undefined;
}

// Google gives at most this many places per search, and has no next page.
const GOOGLE_MAX_RESULTS = 20;
const ALL_TYPES = Object.keys(PLACE_TYPES) as PlaceType[];
// So where there are more, these find the rest. Each one is a paid search.
const MORE_SEARCHES: Array<{ radiusMeters: number; placeTypes: PlaceType[] }> = [
  { radiusMeters: 300, placeTypes: ALL_TYPES },
  { radiusMeters: 1000, placeTypes: ['restaurant'] },
  { radiusMeters: 1000, placeTypes: ['cafe'] },
  { radiusMeters: 1000, placeTypes: ['fast_food', 'food_court'] },
  { radiusMeters: 1000, placeTypes: ['pub'] },
];

async function searchOnce(
  center: LatLon,
  radiusMeters: number,
  placeTypes: PlaceType[],
  language: Language,
): Promise<GooglePlace[]> {
  const response = await postToBackend(
    ENDPOINT,
    { lat: center.lat, lon: center.lon, radiusMeters, placeTypes, languageCode: LANGUAGE_TAGS[language] },
    REQUEST_TIMEOUT_MS,
  );
  if (response.status === 501) {
    throw new GooglePlacesNotConfiguredError('no API key configured');
  }
  if (!response.ok) throw backendError(response);
  return ((response.data ?? {}) as GooglePlacesResponse).places ?? [];
}

/**
 * Best-quality tier, tried first when configured. Goes through functions/api/places.ts, which holds the
 * Google Places API key server-side. One search where there are few places, six where there are many
 * (or always one, with `quick`). `complete` is false if some of the six failed.
 * Throws GooglePlacesNotConfiguredError when no key is set up - that's an expected, normal state (not a
 * failure), so callers should fall through to the OSM-based chain without surfacing an error for it.
 */
export async function fetchNearbyRestaurantsFromGoogle(
  center: LatLon,
  language: Language,
  quick: boolean,
): Promise<{ restaurants: Restaurant[]; complete: boolean }> {
  const found = new Map<string, GooglePlace>();
  // Which kind of search a place turned up in, for places whose own type doesn't say.
  const searchedAs = new Map<string, PlaceType>();

  const popular = await searchOnce(center, MAX_RADIUS_METERS, ALL_TYPES, language);
  popular.forEach((p) => found.set(p.id, p));

  let complete = true;
  if (popular.length >= GOOGLE_MAX_RESULTS && !quick) {
    const more = await Promise.allSettled(
      MORE_SEARCHES.map((s) => searchOnce(center, s.radiusMeters, s.placeTypes, language)),
    );
    more.forEach((result, i) => {
      if (result.status === 'rejected') {
        complete = false;
        return;
      }
      const { placeTypes } = MORE_SEARCHES[i];
      result.value.forEach((p) => {
        found.set(p.id, p);
        if (placeTypes !== ALL_TYPES && !searchedAs.has(p.id)) searchedAs.set(p.id, placeTypes[0]);
      });
    });
  }

  const restaurants = [...found.values()]
    .map((place): Restaurant | null => {
      const lat = place.location?.latitude;
      const lon = place.location?.longitude;
      const name = place.displayName?.text;
      if (lat == null || lon == null || !name) return null;

      return {
        id: `google-${place.id}`,
        name,
        amenity: typeFrom(place.primaryType) ?? searchedAs.get(place.id) ?? 'restaurant',
        lat,
        lon,
        distanceMeters: haversineMeters(center, { lat, lon }),
        address: place.formattedAddress,
        rating: place.rating,
        googlePlaceId: place.id,
        isVenue: VENUE.test(place.primaryType ?? '') || undefined,
        hours: hoursFromGoogle(place.regularOpeningHours?.periods),
      };
    })
    .filter((r): r is Restaurant => r !== null);

  restaurants.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return { restaurants, complete };
}
