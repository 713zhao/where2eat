// Loads the Google Maps JavaScript API once, on demand, using the browser key
// from VITE_GOOGLE_MAPS_API_KEY (baked in at build time). This key is public by
// design - it ships to the browser - so it must be restricted by HTTP referrer
// in Google Cloud Console. It is deliberately separate from the server-side
// GOOGLE_PLACES_API_KEY, which must never reach the browser.

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '';
export const GOOGLE_MAPS_MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim() || 'DEMO_MAP_ID';
const LOAD_TIMEOUT_MS = 15000;
const CALLBACK_NAME = '__where2eatMapsReady';

export const isGoogleMapsConfigured = API_KEY.length > 0;

let loadPromise: Promise<void> | null = null;

/**
 * `language` (e.g. "zh-CN") sets the language of Google's own map labels and
 * controls. Google only reads it when the script first loads, so a later
 * change takes effect on the next page load.
 */
export function loadGoogleMaps(language?: string): Promise<void> {
  if (!isGoogleMapsConfigured) {
    return Promise.reject(new Error('VITE_GOOGLE_MAPS_API_KEY is not set'));
  }
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    if (typeof window.google?.maps?.importLibrary === 'function') {
      resolve();
      return;
    }

    const w = window as unknown as Record<string, unknown>;
    w[CALLBACK_NAME] = () => {
      clearTimeout(timer);
      delete w[CALLBACK_NAME];
      resolve();
    };

    const params = new URLSearchParams({
      key: API_KEY,
      v: 'weekly',
      loading: 'async',
      callback: CALLBACK_NAME,
    });
    if (language) params.set('language', language);
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      loadPromise = null;
      w[CALLBACK_NAME] = () => {}; // in case it still arrives
      script.remove();
      reject(new Error('Failed to load Google Maps'));
    };
    script.onerror = fail;
    // Where Google is blocked, the request can hang instead of failing.
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    document.head.appendChild(script);
  });

  return loadPromise;
}
