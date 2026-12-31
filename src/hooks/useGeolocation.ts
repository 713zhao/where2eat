import { Geolocation } from '@capacitor/geolocation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNativeApp } from '../api/backend';
import type { LatLon } from '../types';
import { haversineMeters } from '../utils/geo';

export type GeoErrorCode = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

interface GeolocationState {
  position: LatLon | null;
  error: GeoErrorCode | null;
  loading: boolean;
}

const OPTIONS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 };
/** Coming back to the app after this long, the user may be somewhere else. */
const CHECK_AGAIN_MS = 10 * 60_000;
/** Less than this is the same spot: not worth starting the wheel over. */
const MOVED_METERS = 200;

/** Native location in the app: asks once with the system prompt, instead of the web view's extra one. */
async function nativeLocation(): Promise<GeolocationState> {
  try {
    const pos = await Geolocation.getCurrentPosition(OPTIONS);
    return { position: { lat: pos.coords.latitude, lon: pos.coords.longitude }, error: null, loading: false };
  } catch {
    const permission = await Geolocation.checkPermissions().catch(() => null);
    const error: GeoErrorCode = !permission || permission.location === 'denied' ? 'denied' : 'unavailable';
    return { position: null, error, loading: false };
  }
}

function webLocation(): Promise<GeolocationState> {
  if (!('geolocation' in navigator)) return Promise.resolve({ position: null, error: 'unsupported', loading: false });
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ position: { lat: pos.coords.latitude, lon: pos.coords.longitude }, error: null, loading: false }),
      (err) => {
        const error: GeoErrorCode =
          err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable';
        resolve({ position: null, error, loading: false });
      },
      OPTIONS,
    ),
  );
}

const locate = () => (isNativeApp ? nativeLocation() : webLocation());

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({ position: null, error: null, loading: true });
  const checkedAt = useRef(0);

  /** Resolves once the answer is in, whether or not it's a position. */
  const requestLocation = useCallback(async (): Promise<void> => {
    checkedAt.current = Date.now();
    setState((prev) => ({ ...prev, loading: true, error: null }));
    setState(await locate());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the location comes from outside React
    requestLocation();
  }, [requestLocation]);

  // Back in the app after a while: look again without disturbing anything, and move only if the user did.
  const known = state.position !== null && !state.loading;
  useEffect(() => {
    if (!known) return;
    const onVisible = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - checkedAt.current < CHECK_AGAIN_MS) return;
      checkedAt.current = Date.now();
      const { position } = await locate();
      if (!position) return;
      setState((prev) =>
        prev.loading || (prev.position && haversineMeters(prev.position, position) <= MOVED_METERS) ? prev : { position, error: null, loading: false },
      );
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [known]);

  return { ...state, requestLocation };
}
