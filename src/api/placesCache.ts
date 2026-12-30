import type { Language, LatLon, PlaceType } from '../types';
import { haversineMeters } from '../utils/geo';
import type { PlacesResult } from './places';

// Lists found earlier, kept on the device, so spinning again at the same spot (usually the office)
// is instant and doesn't use another paid search.
const STORAGE_KEY = 'where2eat.places.v1';
// Also the longest Google allows coordinates to be kept.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LISTS = 10;
const SAME_SPOT_METERS = 300;

interface SavedSearch extends PlacesResult {
  lat: number;
  lon: number;
  /** Radius, place types and language: a list only fits a search with the same ones. */
  key: string;
  savedAt: number;
}

export interface SearchOptions {
  radiusMeters: number;
  placeTypes: PlaceType[];
  language: Language;
}

const keyOf = (o: SearchOptions) => `${o.radiusMeters}|${[...o.placeTypes].sort().join()}|${o.language}`;

function readAll(): SavedSearch[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((s) => Array.isArray(s?.restaurants) && Date.now() - s.savedAt < MAX_AGE_MS);
  } catch {
    return [];
  }
}

function writeAll(list: SavedSearch[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // unavailable or full - the next visit just searches again
  }
}

/** Deletes lists older than a month, wherever they were saved. */
export function dropOldSearches() {
  writeAll(readAll());
}

/** The list saved for this spot, with distances from where the user is now, or null. */
export function findSavedSearch(at: LatLon, options: SearchOptions): (PlacesResult & { savedAt: number }) | null {
  const key = keyOf(options);
  const reach = Math.min(SAME_SPOT_METERS, options.radiusMeters / 3);
  const best = readAll()
    .filter((s) => s.key === key)
    .map((s) => ({ s, away: haversineMeters(at, s) }))
    .filter(({ away }) => away <= reach)
    .sort((a, b) => a.away - b.away)[0]?.s;
  if (!best) return null;
  const restaurants = best.restaurants
    .map((r) => ({ ...r, distanceMeters: haversineMeters(at, r) }))
    .filter((r) => r.distanceMeters <= options.radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  return restaurants.length > 0 ? { restaurants, source: best.source, savedAt: best.savedAt } : null;
}

/** Keeps a new list, replacing any for the same spot. */
export function saveSearch(at: LatLon, options: SearchOptions, { restaurants, source }: PlacesResult) {
  // Nominatim is a thin last resort: worth trying the better sources again next time.
  if (restaurants.length === 0 || source === 'nominatim') return;
  const key = keyOf(options);
  const reach = Math.min(SAME_SPOT_METERS, options.radiusMeters / 3);
  const others = readAll().filter((s) => s.key !== key || haversineMeters(at, s) > reach);
  const entry: SavedSearch = { lat: at.lat, lon: at.lon, key, savedAt: Date.now(), source, restaurants };
  writeAll([entry, ...others].slice(0, MAX_LISTS));
}
