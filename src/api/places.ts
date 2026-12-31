import { MAX_RADIUS_METERS, PLACE_TYPES, type Language, type LatLon, type PlaceType, type Restaurant } from '../types';
import { fetchNearbyRestaurantsFromApple } from './appleMaps';
import { isNativeApp } from './backend';
import { fetchNearbyRestaurantsFromGoogle, GooglePlacesNotConfiguredError } from './googlePlaces';
import { searchNearbyPlaces } from './nominatimSearch';
import { fetchNearbyRestaurants } from './overpass';
import { fetchNearbyRestaurantsViaProxy } from './overpassProxy';

export interface PlacesResult {
  restaurants: Restaurant[];
  /** Which service the results actually came from. */
  source: 'google' | 'apple' | 'overpass' | 'overpass-proxy' | 'nominatim';
  /** False when part of the search failed: fine to show, but not to keep for a month. */
  complete: boolean;
}

function describe(tag: string, err: unknown): string {
  return `${tag}: ${err instanceof Error ? err.message : String(err)}`;
}

const radiusMeters = MAX_RADIUS_METERS;
const placeTypes = Object.keys(PLACE_TYPES) as PlaceType[];

/**
 * Finds everything around a spot, whatever the settings: those only filter the list afterwards,
 * so changing them never needs another search. `quick` saves paid searches by settling for fewer places.
 *
 * Tries Google Places first when a key is configured (best data: real ratings,
 * broadest coverage) - silently skipped, not an error, when it isn't. In the
 * iPhone app, Apple Maps comes next (free, good coverage, no ratings). Then
 * Overpass directly (best OSM coverage, supports all place types in one
 * query). If that fails - including when a visitor's ISP/network blocks those
 * specific domains outright - retries through our own same-origin proxy
 * (api/overpassProxy.ts), which reaches Overpass from Cloudflare's network
 * instead of the visitor's. If that also fails, falls back to a single
 * Nominatim search (separate OSM infrastructure). Only throws once every tier
 * has failed, with a reason from each, so callers can fall back to demo data
 * with an accurate error message.
 */
export async function fetchNearbyPlaces(
  center: LatLon,
  language: Language,
  quick = false,
): Promise<PlacesResult> {
  const tierErrors: string[] = [];

  try {
    const { restaurants, complete } = await fetchNearbyRestaurantsFromGoogle(center, language, quick);
    if (restaurants.length > 0) {
      return { restaurants, source: 'google', complete };
    }
    tierErrors.push('google: returned no results');
  } catch (googleError) {
    if (!(googleError instanceof GooglePlacesNotConfiguredError)) {
      tierErrors.push(describe('google', googleError));
    }
  }

  if (isNativeApp) {
    try {
      const restaurants = await fetchNearbyRestaurantsFromApple(center);
      // Not "complete", so it isn't kept: the next visit tries Google again.
      if (restaurants.length > 0) return { restaurants, source: 'apple', complete: false };
      tierErrors.push('apple: returned no results');
    } catch (appleError) {
      tierErrors.push(describe('apple', appleError));
    }
  }

  try {
    const restaurants = await fetchNearbyRestaurants(center, radiusMeters, placeTypes, language);
    return { restaurants, source: 'overpass', complete: true };
  } catch (overpassError) {
    tierErrors.push(describe('direct', overpassError));

    try {
      const restaurants = await fetchNearbyRestaurantsViaProxy(center, radiusMeters, placeTypes, language);
      if (restaurants.length > 0) {
        return { restaurants, source: 'overpass-proxy', complete: true };
      }
      tierErrors.push('proxy: returned no results');
    } catch (proxyError) {
      tierErrors.push(describe('proxy', proxyError));
    }

    try {
      const fallback = await searchNearbyPlaces(center, radiusMeters, placeTypes, language);
      if (fallback.length > 0) {
        return { restaurants: fallback, source: 'nominatim', complete: false };
      }
      tierErrors.push('nominatim: returned no results');
    } catch (nominatimError) {
      tierErrors.push(describe('nominatim', nominatimError));
    }

    throw new Error(tierErrors.join(' || '));
  }
}
