import { placeName, useT } from '../i18n';
import type { Restaurant } from '../types';
import type { LeftOutReason } from '../utils/favorites';
import { formatDistance } from '../utils/geo';
import './NotIncludedList.css';

interface LeftOutFavoritesProps {
  items: Array<{ place: Restaurant; reason: LeftOutReason }>;
  radiusMeters: number;
  onRemove: (item: Restaurant) => void;
}

/** Favorites the settings keep off the wheel, and why, so nobody thinks they were lost. */
export function LeftOutFavorites({ items, radiusMeters, onRemove }: LeftOutFavoritesProps) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <details className="not-included left-out">
      <summary>{t.leftOutTitle(items.length)}</summary>
      <ul className="not-included-list">
        {items.map(({ place, reason }) => (
          <li key={place.id} className="not-included-item">
            <span>
              {placeName(place, t)}{' '}
              <small>
                {reason === 'far'
                  ? place.isCustom // its position is only roughly right
                    ? t.furtherThan(radiusMeters)
                    : t.away(formatDistance(place.distanceMeters))
                  : t.leftOutReasons[reason]}
              </small>
            </span>
            <button type="button" className="legend-star" aria-pressed onClick={() => onRemove(place)} aria-label={t.favoriteNamed(placeName(place, t))}>
              ★
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
