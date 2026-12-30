import { Capacitor, CapacitorHttp } from '@capacitor/core';

/** The live site. The iPhone app has no server of its own, so its /api calls go here. */
export const SITE_URL = 'https://whereeat.pages.dev';

export const isNativeApp = Capacitor.isNativePlatform();

export interface BackendResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

/**
 * POSTs JSON to one of our Pages Functions. On the web that's a same-origin
 * fetch; in the app it's a native request to the live site, because the app's
 * own origin (capacitor://localhost) would be blocked by CORS.
 */
export async function postToBackend(path: string, body: unknown, timeoutMs: number): Promise<BackendResponse> {
  if (isNativeApp) {
    const response = await CapacitorHttp.post({
      url: SITE_URL + path,
      headers: { 'Content-Type': 'application/json' },
      data: body,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    let data: unknown = response.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        data = null;
      }
    }
    return { ok: response.status >= 200 && response.status < 300, status: response.status, data };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data: unknown = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timeout);
  }
}

/** Error text for a failed call, including the server's own reason when it gave one. */
export function backendError({ status, data }: BackendResponse): Error {
  const detail = data && typeof data === 'object' && 'error' in data ? String(data.error) : null;
  return new Error(`status ${status}${detail ? ` (${detail})` : ''}`);
}
