import { Preferences } from '@capacitor/preferences';
import { useCallback, useEffect, useState } from 'react';
import { isNativeApp } from '../api/backend';
import type { LatLon, Restaurant } from '../types';

const STORAGE_KEY = 'where2eat.favorites.v1';
// Google's terms allow keeping a place's coordinates for at most 30 days (its place ID can be kept).
const GOOGLE_DETAILS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface Favorite {
  id: string;
  name: string;
  amenity: string;
  cuisine?: string;
  address?: string;
  lat?: number;
  lon?: number;
  googlePlaceId?: string;
  stallCount?: number;
  isCustom?: boolean;
  /** A hotel, mall and the like. */
  isVenue?: boolean;
  /** From a shared link, which doesn't say what kind of place it is. */
  typeUnknown?: boolean;
  savedAt: number;
}

export interface NewPlace {
  name: string;
  address?: string;
  /** Roughly where the place is: the user's own position, when they said it's near them. */
  location?: LatLon;
}

function dropStaleDetails(f: Favorite): Favorite {
  if (!f.googlePlaceId || Date.now() - f.savedAt < GOOGLE_DETAILS_MAX_AGE_MS) return f;
  return { ...f, lat: undefined, lon: undefined, address: undefined };
}

function parse(raw: string | null): Favorite[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(list) ? list.filter((f) => f?.id && f?.name).map(dropStaleDetails) : [];
  } catch {
    return [];
  }
}

function readLocal(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function save(list: Favorite[]) {
  const raw = JSON.stringify(list);
  try {
    localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // unavailable (private mode, quota) - favorites still work for this session
  }
  // iOS may clear a web view's storage when space runs low, so the app keeps its own copy too.
  if (isNativeApp) Preferences.set({ key: STORAGE_KEY, value: raw }).catch(() => {});
}

function fromRestaurant(r: Restaurant): Favorite {
  return {
    id: r.id,
    name: r.name,
    amenity: r.amenity,
    cuisine: r.cuisine,
    address: r.address,
    lat: r.lat,
    lon: r.lon,
    googlePlaceId: r.googlePlaceId,
    stallCount: r.stallCount,
    isVenue: r.isVenue,
    typeUnknown: r.typeUnknown,
    savedAt: Date.now(),
  };
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<Favorite[]>(() => parse(readLocal()));

  useEffect(() => {
    if (!isNativeApp || readLocal() !== null) return;
    Preferences.get({ key: STORAGE_KEY })
      .then(({ value }) => {
        const restored = parse(value);
        if (restored.length > 0) setFavorites((current) => (current.length > 0 ? current : restored));
      })
      .catch(() => {});
  }, []);

  const update = useCallback((change: (list: Favorite[]) => Favorite[]) => {
    setFavorites((current) => {
      const next = change(current);
      if (next !== current) save(next);
      return next;
    });
  }, []);

  const toggleFavorite = useCallback(
    (r: Restaurant) =>
      update((list) => (list.some((f) => f.id === r.id) ? list.filter((f) => f.id !== r.id) : [...list, fromRestaurant(r)])),
    [update],
  );

  const addPlace = useCallback(
    ({ name, address, location }: NewPlace) => {
      const now = Date.now();
      update((list) => [
        ...list,
        {
          id: `custom-${now}`,
          name,
          address,
          lat: location?.lat,
          lon: location?.lon,
          amenity: 'restaurant',
          isCustom: true,
          savedAt: now,
        },
      ]);
    },
    [update],
  );

  const addAll = useCallback(
    (places: Favorite[]) => update((list) => [...list, ...places.filter((p) => !list.some((f) => f.id === p.id))]),
    [update],
  );

  /** Refreshes saved details from a new search, so favorites near you stay up to date. */
  const refreshFrom = useCallback(
    (found: Restaurant[]) =>
      update((list) => {
        const byId = new Map(found.map((r) => [r.id, r]));
        if (!list.some((f) => byId.has(f.id))) return list;
        return list.map((f) => {
          const r = byId.get(f.id);
          return r ? fromRestaurant(r) : f;
        });
      }),
    [update],
  );

  return { favorites, toggleFavorite, addPlace, addAll, refreshFrom };
}
