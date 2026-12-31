import type { Favorite } from '../hooks/useFavorites';
import type { LatLon, Restaurant, RouletteConfig } from '../types';
import { formatDistance, haversineMeters } from './geo';
import { isOpenAt } from './hours';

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
    isVenue: f.isVenue,
    typeUnknown: f.typeUnknown,
    ...at,
    locationUnknown: !known,
    distanceMeters: known && from ? haversineMeters(from, at) : Infinity,
  };
}

/** A favorite with today's details, when the search around here found it too. */
export function withFound(f: Restaurant, r: Restaurant | undefined): Restaurant {
  if (!r) return f;
  return { ...f, amenity: r.amenity, cuisine: r.cuisine, lat: r.lat, lon: r.lon, locationUnknown: undefined, distanceMeters: r.distanceMeters, hours: r.hours, isVenue: r.isVenue, typeUnknown: undefined };
}

export type LeftOutReason = 'far' | 'type' | 'cuisine' | 'venue' | 'closed';

/** Why the settings keep a favorite off the wheel, or null. What isn't known about a place never counts against it. */
export function leftOutReason(r: Restaurant, config: RouletteConfig, cuisines: Set<string>, openAt: number | null): LeftOutReason | null {
  if (Number.isFinite(r.distanceMeters) && r.distanceMeters > config.radiusMeters) return 'far';
  if (!r.isCustom && !r.typeUnknown) {
    if (!(config.placeTypes as Record<string, boolean>)[r.amenity]) return 'type';
    if (cuisines.size > 0 && !(r.cuisine && cuisines.has(r.cuisine))) return 'cuisine';
  }
  if (config.hideVenues && r.isVenue) return 'venue';
  if (openAt !== null && isOpenAt(r.hours, openAt) === false) return 'closed';
  return null;
}

/** "273 m", or null when there's no meaningful distance to show. */
export function distanceLabel(r: Restaurant): string | null {
  return r.isCustom || !Number.isFinite(r.distanceMeters) ? null : formatDistance(r.distanceMeters);
}
