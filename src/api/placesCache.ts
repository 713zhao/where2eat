import type { Language, LatLon, Restaurant } from '../types';
import { haversineMeters } from '../utils/geo';
import type { PlacesResult } from './places';

// Everything found around a spot, kept on the device, so spinning again there (usually the office)
// is instant and doesn't use more paid searches. The settings only filter it.
const STORAGE_KEY = 'where2eat.places.v3';
// v1 only held what the settings asked for at the time; v2 had no opening hours.
const OLD_STORAGE_KEYS = ['where2eat.places.v1', 'where2eat.places.v2'];
// Also the longest Google allows coordinates to be kept.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LISTS = 10;
const SAME_SPOT_METERS = 200;

interface SavedSearch {
  lat: number;
  lon: number;
  /** Names come in the language of the search. */
  language: Language;
  savedAt: number;
  source: PlacesResult['source'];
  restaurants: Restaurant[];
}

function readAll(): SavedSearch[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((s) => Array.isArray(s?.restaurants) && Date.now() - s.savedAt < MAX_AGE_MS);
  } catch {
    return [];
  }
}

/** Newest first. When storage is full, the oldest lists make room. */
function writeAll(list: SavedSearch[]) {
  for (let keep = Math.min(list.length, MAX_LISTS); keep >= 0; keep--) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, keep)));
      return;
    } catch {
      // full, or storage unavailable - then the next visit just searches again
    }
  }
}

/** Deletes lists older than a month, wherever they were saved. */
export function dropOldSearches() {
  try {
    OLD_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage unavailable
  }
  writeAll(readAll());
}

/** The list saved for this spot, with distances from where the user is now, or null. */
export function findSavedSearch(at: LatLon, language: Language): SavedSearch | null {
  const best = readAll()
    .filter((s) => s.language === language)
    .map((s) => ({ s, away: haversineMeters(at, s) }))
    .filter(({ away }) => away <= SAME_SPOT_METERS)
    .sort((a, b) => a.away - b.away)[0]?.s;
  if (!best) return null;
  const restaurants = best.restaurants
    .map((r) => ({ ...r, distanceMeters: haversineMeters(at, r) }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  return { ...best, restaurants };
}

/** Keeps a new list, replacing any for the same spot. */
export function saveSearch(at: LatLon, language: Language, { restaurants, source, complete }: PlacesResult) {
  if (restaurants.length === 0 || !complete) return;
  const others = readAll().filter((s) => s.language !== language || haversineMeters(at, s) > SAME_SPOT_METERS);
  writeAll([{ lat: at.lat, lon: at.lon, language, savedAt: Date.now(), source, restaurants }, ...others]);
}
