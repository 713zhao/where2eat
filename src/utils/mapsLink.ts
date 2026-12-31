import type { Restaurant } from '../types';

/** Found by Apple Maps, so Google may not know it, or isn't working right now. */
export const isFromApple = (r: Restaurant) => r.id.startsWith('apple-');

export function appleMapsUrl(r: Restaurant): string {
  return `https://maps.apple.com/?q=${encodeURIComponent(r.name)}&ll=${r.lat},${r.lon}`;
}

/**
 * Google Maps link for a place. Uses the real Google place ID when the place
 * came from Google Places, so the link opens that exact listing; otherwise
 * searches by name near the place's coordinates.
 */
export function googleMapsUrl(r: Restaurant): string {
  if (r.googlePlaceId) {
    const query = encodeURIComponent(r.name);
    return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(r.googlePlaceId)}`;
  }
  // A place the user added holds their own position, which must not end up in a shared link.
  const where = r.isCustom || r.locationUnknown ? (r.address ?? '') : `${r.lat},${r.lon}`;
  const query = encodeURIComponent(`${r.name} ${where}`.trim());
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}
