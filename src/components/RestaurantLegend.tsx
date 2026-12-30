import { placeName, useT } from '../i18n';
import type { Restaurant } from '../types';
import { SLICE_COLORS } from '../utils/colors';
import { distanceLabel } from '../utils/favorites';
import './RestaurantLegend.css';


interface RestaurantLegendProps {
  items: Restaurant[];
  winnerId?: string | null;
  favoriteIds: Set<string>;
  onToggleFavorite: (item: Restaurant) => void;
  /** Left out when showing favorites: there, the star is what removes a place. */
  onExclude?: (id: string) => void;
  /** While the group is vetoing: the only thing to do with a place is take it off. */
  onVeto?: (id: string) => void;
  emptyText: string;
}

export function RestaurantLegend({ items, winnerId, favoriteIds, onToggleFavorite, onExclude, onVeto, emptyText }: RestaurantLegendProps) {
  const t = useT();
  if (items.length === 0) {
    return <p className="legend-empty">{emptyText}</p>;
  }

  return (
    <ul className="legend-list">
      {items.map((item, i) => (
        <li key={item.id} className={item.id === winnerId ? 'legend-item is-winner' : 'legend-item'}>
          <span className="legend-dot" style={{ background: SLICE_COLORS[i % SLICE_COLORS.length] }}>
            {i + 1}
          </span>
          <span className="legend-name">{placeName(item, t)}</span>
          {item.rating != null && <span className="legend-rating">⭐ {item.rating}</span>}
          <span className="legend-distance">{item.isCustom ? t.addedByYou : distanceLabel(item)}</span>
          {onVeto && (
            <button type="button" className="legend-veto" onClick={() => onVeto(item.id)} aria-label={t.vetoNamed(placeName(item, t))}>
              {t.veto}
            </button>
          )}
          {!onVeto && !item.isMock && (
            <button
              type="button"
              className="legend-star"
              aria-pressed={favoriteIds.has(item.id)}
              onClick={() => onToggleFavorite(item)}
              aria-label={t.favoriteNamed(placeName(item, t))}
            >
              {favoriteIds.has(item.id) ? '★' : '☆'}
            </button>
          )}
          {!onVeto && onExclude && !item.isCustom && (
            <button
              type="button"
              className="legend-exclude-btn"
              onClick={() => onExclude(item.id)}
              aria-label={t.removeNamed(placeName(item, t))}
              title={t.removeFromWheel}
            >
              🚫
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
