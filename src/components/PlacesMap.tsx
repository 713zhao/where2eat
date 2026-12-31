import { useEffect, useRef, useState } from 'react';
import { isNativeApp } from '../api/backend';
import { GOOGLE_MAPS_MAP_ID, isGoogleMapsConfigured, loadGoogleMaps } from '../api/googleMapsLoader';
import { LANGUAGE_TAGS, placeName, useT } from '../i18n';
import type { Language, LatLon, Restaurant } from '../types';
import { sliceColor } from '../utils/colors';
import { distanceLabel } from '../utils/favorites';
import { googleMapsUrl } from '../utils/mapsLink';
import { AppleMap } from './AppleMap';
import './PlacesMap.css';

interface PlacesMapProps {
  center: LatLon;
  items: Restaurant[];
  winnerId?: string | null;
  /** True when `center` is the user's real location (vs. a saved/demo fallback). */
  isLiveLocation: boolean;
  language: Language;
}

interface Libraries {
  maps: google.maps.MapsLibrary;
  marker: google.maps.MarkerLibrary;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Interactive Google Map showing your location plus every place on the wheel,
 * with numbered pins colored to match the wheel slices. The winner's pin is
 * enlarged and the map pans to it. Without Google the app shows an Apple map; the website
 * shows why, or nothing when no Maps key is set.
 */
export function PlacesMap({ center, items, winnerId, isLiveLocation, language }: PlacesMapProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);
  const markersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const [libs, setLibs] = useState<Libraries | null>(null);
  const [authFailed, setAuthFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load the API and create the map once.
  useEffect(() => {
    if (!isGoogleMapsConfigured) return;
    let cancelled = false;

    // Google calls this global when the key is rejected (bad key, referrer not allowed, billing off).
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
      setAuthFailed(true);
    };

    loadGoogleMaps(LANGUAGE_TAGS[language])
      .then(async () => {
        const [maps, marker] = await Promise.all([
          google.maps.importLibrary('maps') as Promise<google.maps.MapsLibrary>,
          google.maps.importLibrary('marker') as Promise<google.maps.MarkerLibrary>,
        ]);
        if (cancelled || !containerRef.current) return;
        mapRef.current = new maps.Map(containerRef.current, {
          center: { lat: center.lat, lng: center.lon },
          zoom: 15,
          mapId: GOOGLE_MAPS_MAP_ID,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: true,
          gestureHandling: 'cooperative',
        });
        infoWindowRef.current = new maps.InfoWindow();
        setLibs({ maps, marker });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
    // Map is created once; center/items updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // (Re)draw markers whenever the places, center, or winner change.
  useEffect(() => {
    const map = mapRef.current;
    if (!libs || !map || authFailed) return;
    const { AdvancedMarkerElement, PinElement } = libs.marker;

    markersRef.current.forEach((m) => (m.map = null));
    markersRef.current = [];
    infoWindowRef.current?.close();

    const bounds = new google.maps.LatLngBounds();
    const centerPos = { lat: center.lat, lng: center.lon };
    bounds.extend(centerPos);

    const youDot = document.createElement('div');
    youDot.className = isLiveLocation ? 'map-you-dot' : 'map-you-dot is-fallback';
    markersRef.current.push(
      new AdvancedMarkerElement({
        map,
        position: centerPos,
        content: youDot,
        title: isLiveLocation ? t.youAreHere : t.searchCenter,
        zIndex: 1,
      }),
    );

    items.forEach((item, i) => {
      if (item.isCustom || item.locationUnknown) return; // no exact spot to pin
      const isWinner = item.id === winnerId;
      const pin = new PinElement({
        background: sliceColor(i),
        borderColor: isWinner ? '#111827' : '#ffffff',
        glyphColor: '#ffffff',
        scale: isWinner ? 1.5 : 1,
      });
      // `glyphText` replaces the deprecated `glyph` (newer than our type definitions).
      (pin as unknown as { glyphText: string }).glyphText = String(i + 1);
      const position = { lat: item.lat, lng: item.lon };
      bounds.extend(position);

      const marker = new AdvancedMarkerElement({
        map,
        position,
        content: pin,
        title: `${i + 1}. ${placeName(item, t)}`,
        zIndex: isWinner ? 1000 : 10 + i,
        gmpClickable: true,
      });
      const showInfo = () => {
        const info = infoWindowRef.current;
        if (!info) return;
        const distance = distanceLabel(item);
        info.setContent(
          `<div class="map-info">
             <strong>${escapeHtml(placeName(item, t))}</strong>
             <div>${item.rating != null ? `⭐ ${item.rating} · ` : ''}${distance ? escapeHtml(t.away(distance)) : ''}</div>
             ${item.address ? `<div class="map-info-addr">${escapeHtml(item.address)}</div>` : ''}
             <a href="${googleMapsUrl(item)}" target="_blank" rel="noreferrer">${escapeHtml(t.openInGoogleMaps)}</a>
           </div>`,
        );
        info.open({ map, anchor: marker });
      };
      marker.addEventListener('gmp-click', showInfo);
      markersRef.current.push(marker);
    });

    const winner = items.find((r) => r.id === winnerId && !r.isCustom && !r.locationUnknown);
    if (winner) {
      map.panTo({ lat: winner.lat, lng: winner.lon });
      if ((map.getZoom() ?? 0) < 16) map.setZoom(16);
    } else if (items.length > 0) {
      map.fitBounds(bounds, 40);
    } else {
      map.setCenter(centerPos);
      map.setZoom(15);
    }
  }, [libs, items, winnerId, center.lat, center.lon, isLiveLocation, t, authFailed]);

  if (isNativeApp && (!isGoogleMapsConfigured || authFailed || error)) {
    return <AppleMap center={center} items={items} winnerId={winnerId} isLiveLocation={isLiveLocation} />;
  }
  if (!isGoogleMapsConfigured) return null;

  return (
    <section className="places-map-wrap" aria-label={t.mapLabel}>
      <div ref={containerRef} className="places-map" />
      {(authFailed || error) && <p className="places-map-error">🗺️ {authFailed ? t.mapKeyRejected : error}</p>}
    </section>
  );
}
