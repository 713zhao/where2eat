import type { Favorite } from '../hooks/useFavorites';
import type { LatLon, Restaurant } from '../types';
import { formatDistance, haversineMeters } from './geo';

/** Turns a saved favorite into a wheel entry. Distance is Infinity when we can't know it. */
export function favoriteToRestaurant(f: Favorite, from: LatLon | null): Restaurant {
  const known = f.lat != null && f.lon != null;
  const at = { lat: f.lat ?? 0, lon: f.lon ?? 0 };
  return {
    id: f.id,
    name: f.name,
    amenity: f.amenity,
    cuisine: f.cuisine,
    address: f.address,
    googlePlaceId: f.googlePlaceId,
    stallCount: f.stallCount,
    isCustom: f.isCustom,
    ...at,
    locationUnknown: !known,
    distanceMeters: known && from ? haversineMeters(from, at) : Infinity,
  };
}

/** "273 m", or null when there's no meaningful distance to show. */
export function distanceLabel(r: Restaurant): string | null {
  return r.isCustom || !Number.isFinite(r.distanceMeters) ? null : formatDistance(r.distanceMeters);
}
