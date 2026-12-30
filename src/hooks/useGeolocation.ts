import { Geolocation } from '@capacitor/geolocation';
import { useCallback, useEffect, useState } from 'react';
import { isNativeApp } from '../api/backend';
import type { LatLon } from '../types';

export type GeoErrorCode = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

interface GeolocationState {
  position: LatLon | null;
  error: GeoErrorCode | null;
  loading: boolean;
}

const OPTIONS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 };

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

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({ position: null, error: null, loading: true });

  /** Resolves once the answer is in, whether or not it's a position. */
  const requestLocation = useCallback((): Promise<void> => {
    if (isNativeApp) {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      return nativeLocation().then(setState);
    }

    if (!('geolocation' in navigator)) {
      setState({ position: null, error: 'unsupported', loading: false });
      return Promise.resolve();
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));
    return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
      (pos) => {
        setState({
          position: { lat: pos.coords.latitude, lon: pos.coords.longitude },
          error: null,
          loading: false,
        });
        resolve();
      },
      (err) => {
        const error: GeoErrorCode =
          err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable';
        setState({ position: null, error, loading: false });
        resolve();
      },
      OPTIONS,
    ));
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  return { ...state, requestLocation };
}
