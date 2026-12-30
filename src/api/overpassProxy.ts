import type { Language, LatLon, PlaceType, Restaurant } from '../types';
import { backendError, postToBackend } from './backend';
import { buildQuery, parseOverpassResponse, type OverpassResponse } from './overpass';

const PROXY_ENDPOINT = '/api/overpass';
const REQUEST_TIMEOUT_MS = 15000;

/**
 * Fallback path for when the browser can't reach Overpass directly (e.g. an ISP or
 * carrier filters those specific domains). Calls our own same-origin Cloudflare Pages
 * Function, which forwards the query to Overpass server-side from Cloudflare's
 * network instead of the visitor's. Only exists on the Pages deployment - fails
 * harmlessly (404) anywhere else, like local dev or the Workers deployment, letting
 * the caller fall through to the next tier.
 */
export async function fetchNearbyRestaurantsViaProxy(
  center: LatLon,
  radiusMeters: number,
  placeTypes: PlaceType[],
  language: Language = 'en',
): Promise<Restaurant[]> {
  if (placeTypes.length === 0) return [];

  const query = buildQuery(center, radiusMeters, placeTypes);
  const response = await postToBackend(PROXY_ENDPOINT, { query }, REQUEST_TIMEOUT_MS);
  if (!response.ok) throw backendError(response);
  return parseOverpassResponse(response.data as OverpassResponse, center, radiusMeters, language);
}
