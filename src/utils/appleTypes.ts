import type { LatLon, PlaceType, Restaurant } from '../types';
import { haversineMeters } from './geo.ts';

/** A place as ios/App/App/AppleMapsPlugin.swift reports it. */
export interface ApplePlace {
  name: string;
  lat: number;
  lon: number;
  /** Which of our searches found it. */
  foundAs: PlaceType;
  /** What Apple says it is; missing for anything that isn't a place to eat or drink. */
  category?: 'restaurant' | 'cafe' | 'pub';
  address?: string;
}

const FOOD_COURT = /food ?(court|cent(re|er)|village|junction|republic|hall)|hawker|kopitiam|koufu|pa ?sat|美食|食阁|小贩|熟食/i;
// Apple also lists places that only staff or hotel guests can use.
const STAFF_ONLY = /\b(team|staff|crew|employee) (dining|canteen|cafeteria|restaurant)|service pantry|in[- ]room dining/i;

function idFor(p: ApplePlace): string {
  let h = 0;
  for (const c of p.name) h = (Math.imul(h, 31) + c.codePointAt(0)!) >>> 0;
  return `apple-${Math.round(p.lat * 1e4)}_${Math.round(p.lon * 1e4)}_${h.toString(36)}`;
}

/** Apple doesn't say what's a food court or fast food, so that comes from which search found a place, and its name. */
export function fromApplePlaces(places: ApplePlace[], center: LatLon, radiusMeters: number): Restaurant[] {
  const byId = new Map<string, Restaurant>();
  for (const p of places) {
    const isFoodCourt = p.foundAs === 'food_court' && FOOD_COURT.test(p.name);
    if ((!isFoodCourt && !p.category) || STAFF_ONLY.test(p.name)) continue;
    const distanceMeters = haversineMeters(center, p);
    if (distanceMeters > radiusMeters) continue;
    const id = idFor(p);
    const amenity = isFoodCourt ? 'food_court' : p.foundAs === 'fast_food' && p.category === 'restaurant' ? 'fast_food' : p.category!;
    // The more telling type wins when several searches found the same place.
    if (byId.has(id) && amenity !== 'food_court' && amenity !== 'fast_food') continue;
    if (byId.get(id)?.amenity === 'food_court') continue;
    byId.set(id, { id, name: p.name, amenity, lat: p.lat, lon: p.lon, distanceMeters, address: p.address });
  }
  return [...byId.values()].sort((a, b) => a.distanceMeters - b.distanceMeters);
}
