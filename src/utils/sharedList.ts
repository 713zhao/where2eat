import { SITE_URL } from '../api/backend';
import type { Favorite } from '../hooks/useFavorites';

// The whole list travels inside the link, after the #, which browsers don't send to any server.
const MARK = '#list=';
export const MAX_SHARED = 50;

type Row = [id: string, name: string, address?: string | null, lat?: number, lon?: number];

const round = (n: number) => Math.round(n * 1e5) / 1e5;

function toRow(f: Favorite): Row {
  if (f.googlePlaceId) return [`g:${f.googlePlaceId}`, f.name];
  // A place someone typed in was saved with their own position, so that stays out.
  if (f.isCustom) return f.address ? [f.id, f.name, f.address] : [f.id, f.name];
  return f.lat != null && f.lon != null
    ? [f.id, f.name, f.address ?? null, round(f.lat), round(f.lon)]
    : [f.id, f.name];
}

export function listCode(favorites: Favorite[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(favorites.slice(0, MAX_SHARED).map(toRow)));
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const listLink = (code: string) => `${SITE_URL}/${MARK}${code}`;
/** Opens the same list in the iPhone app. */
export const appListLink = (code: string) => `nomspin://open${MARK}${code}`;

/** The list in a link, or null when there is none or it's damaged. Links come from anyone, so nothing is trusted. */
export function readListLink(url: string): { code: string; places: Favorite[] } | null {
  const start = url.indexOf(MARK);
  if (start < 0) return null;
  const code = url.slice(start + MARK.length);
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const rows: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
    if (!Array.isArray(rows)) return null;
    const seen = new Set<string>();
    const places = rows.slice(0, MAX_SHARED).flatMap((row): Favorite[] => {
      if (!Array.isArray(row)) return [];
      const [key, rawName, address, lat, lon] = row as unknown[];
      if (typeof key !== 'string' || !/^[\w:-]{3,300}$/.test(key) || typeof rawName !== 'string') return [];
      const name = rawName.trim().slice(0, 80);
      const googlePlaceId = key.startsWith('g:') ? key.slice(2) : undefined;
      const id = googlePlaceId ? `google-${googlePlaceId}` : key;
      if (!name || seen.has(id)) return [];
      seen.add(id);
      const located = typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      return [
        {
          id,
          name,
          amenity: 'restaurant',
          typeUnknown: true,
          address: typeof address === 'string' ? address.slice(0, 160) : undefined,
          lat: located ? lat : undefined,
          lon: located ? lon : undefined,
          googlePlaceId,
          isCustom: id.startsWith('custom-') || undefined,
          savedAt: Date.now(),
        },
      ];
    });
    return places.length > 0 ? { code, places } : null;
  } catch {
    return null;
  }
}
