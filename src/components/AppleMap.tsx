import { useEffect, useRef, useState } from 'react';
import { appleMapPicture, type MapPicture } from '../api/appleMaps';
import { placeName, useT } from '../i18n';
import type { LatLon, Restaurant } from '../types';
import { sliceColor } from '../utils/colors';
import { distanceLabel } from '../utils/favorites';
import { appleMapsUrl } from '../utils/mapsLink';
import './PlacesMap.css';

interface AppleMapProps {
  center: LatLon;
  items: Restaurant[];
  winnerId?: string | null;
  isLiveLocation: boolean;
}

const HEIGHT = 320;
/** Apple's logo, bottom left, has to stay visible. Only happens when zoomed in: otherwise there's room around the pins. */
const coversLogo = ({ x, y }: { x: number; y: number }) => x < 85 && y > HEIGHT - 40;

/** For the iPhone app when Google's map doesn't work: a picture from Apple Maps with the same numbered pins. */
export function AppleMap({ center, items, winnerId, isLiveLocation }: AppleMapProps) {
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<(MapPicture & { pins: Array<{ item: Restaurant; number: number }> }) | null>(null);
  const [zoom, setZoom] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const winner = items.find((r) => r.id === winnerId && !r.isCustom && !r.locationUnknown);
  const middle = winner ?? center;

  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const pins = items.map((item, i) => ({ item, number: i + 1 })).filter(({ item }) => !item.isCustom && !item.locationUnknown);
    const width = Math.round(boxRef.current?.clientWidth ?? 360);
    const draw = (triesLeft: number) =>
      appleMapPicture([middle, center, ...pins.map((p) => p.item)], width, HEIGHT, zoom)
        .then((p) => {
          if (!cancelled) setPicture({ ...p, pins });
        })
        .catch((err) => {
          console.warn(err);
          // Without internet the last picture, or the empty box, stays.
          if (!cancelled && triesLeft > 0) timer = window.setTimeout(draw, 2000, triesLeft - 1);
        });
    timer = window.setTimeout(draw, 250, 3); // several quick changes make one picture
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, center.lat, center.lon, middle.lat, middle.lon, zoom]);

  const open = picture?.pins.find((p) => p.item.id === openId)?.item;
  const distance = open && distanceLabel(open);
  const at = (i: number) => ({ left: picture!.spots[i].x, top: picture!.spots[i].y });
  return (
    <section className="places-map-wrap" aria-label={t.mapLabel}>
      <div ref={boxRef} className="places-map apple-map">
        {picture && (
          <>
            <img src={picture.image} alt="" onClick={() => setOpenId(null)} />
            <span className={isLiveLocation ? 'map-you-dot' : 'map-you-dot is-fallback'} style={at(1)} title={isLiveLocation ? t.youAreHere : t.searchCenter} />
            {picture.pins.map(({ item, number }, i) => coversLogo(picture.spots[i + 2]) ? null : (
              <button
                key={item.id}
                type="button"
                className={item.id === winnerId ? 'apple-pin is-winner' : 'apple-pin'}
                style={{ ...at(i + 2), background: sliceColor(number - 1) }}
                aria-label={`${number}. ${placeName(item, t)}`}
                onClick={() => setOpenId(item.id)}
              >
                {number}
              </button>
            ))}
          </>
        )}
        <div className="apple-zoom">
          <button type="button" aria-label={t.zoomIn} disabled={zoom >= 16} onClick={() => setZoom(zoom * 2)}>
            +
          </button>
          <button type="button" aria-label={t.zoomOut} disabled={zoom <= 0.5} onClick={() => setZoom(zoom / 2)}>
            −
          </button>
        </div>
        {open && (
          <div className="map-info apple-info">
            <strong>{placeName(open, t)}</strong>
            {(open.rating != null || distance) && (
              <div>
                {open.rating != null && `⭐ ${open.rating} `}
                {distance && t.away(distance)}
              </div>
            )}
            {open.address && <div className="map-info-addr">{open.address}</div>}
            <a href={appleMapsUrl(open)} target="_blank" rel="noreferrer">
              {t.openInAppleMaps}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
