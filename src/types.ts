import type { OpeningHours } from './utils/hours';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Restaurant {
  id: string;
  name: string;
  cuisine?: string;
  amenity: string;
  lat: number;
  lon: number;
  distanceMeters: number;
  address?: string;
  isMock?: boolean;
  /** From Google Places when configured (common), or OSM's sparse `stars` tag otherwise (rare). */
  rating?: number;
  /** Google Places ID, when the place came from Google - used to deep-link the exact listing. */
  googlePlaceId?: string;
  /** A hotel, mall, museum and the like: Google lists some because there's a restaurant inside. */
  isVenue?: boolean;
  /** Usual opening hours, when known. */
  hours?: OpeningHours;
  /** Set on a food court that absorbed this many nearby stalls (see utils/foodCourtMerge.ts). */
  stallCount?: number;
  /** Added by the user. Its coordinates are only roughly right, so they aren't shown or shared. */
  isCustom?: boolean;
  /** From a shared link, which doesn't say what kind of place it is. */
  typeUnknown?: boolean;
  /** True when lat/lon are placeholders (a saved place we have no coordinates for). */
  locationUnknown?: boolean;
}

export const PLACE_TYPES = {
  restaurant: 'Restaurant',
  fast_food: 'Fast Food',
  cafe: 'Cafe',
  pub: 'Bar / Pub',
  food_court: 'Food Court',
} as const;

export type PlaceType = keyof typeof PLACE_TYPES;

export type SortMode = 'mix' | 'nearest' | 'rating';

export type Language = 'en' | 'zh';

export interface RouletteConfig {
  radiusMeters: number;
  budgetPerPerson: number;
  groupSize: number;
  placeTypes: Record<PlaceType, boolean>;
  maxWheelItems: number;
  sortMode: SortMode;
  language: Language;
  /** Leave out places that are closed right now, as far as known. */
  openNow: boolean;
  hideVenues: boolean;
  /** Leave out what the wheel picked in the last so many days; 0 is off. */
  skipRecentDays: number;
}

/** Every search covers this much; the radius setting only filters what was found. */
export const MAX_RADIUS_METERS = 3000;

export const MIN_WHEEL_ITEMS = 2;
export const MAX_WHEEL_ITEMS = 30;

export const DEFAULT_CONFIG: RouletteConfig = {
  radiusMeters: 1000,
  budgetPerPerson: 10,
  groupSize: 4,
  placeTypes: {
    restaurant: true,
    fast_food: true,
    cafe: true,
    pub: true,
    food_court: true,
  },
  maxWheelItems: 16,
  sortMode: 'mix',
  language: 'en',
  openNow: false,
  hideVenues: true,
  skipRecentDays: 3,
};
