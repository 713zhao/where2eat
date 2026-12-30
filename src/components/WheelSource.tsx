import { useT } from '../i18n';
import './Favorites.css';

export type WheelMode = 'nearby' | 'favorites';

interface WheelSourceProps {
  mode: WheelMode;
  favoriteCount: number;
  disabled: boolean;
  onChange: (mode: WheelMode) => void;
}

/** Picks what goes on the wheel: places nearby, or the user's favorites. */
export function WheelSource({ mode, favoriteCount, disabled, onChange }: WheelSourceProps) {
  const t = useT();
  return (
    <div className="wheel-source" role="group" aria-label={t.wheelSource}>
      <button type="button" aria-pressed={mode === 'nearby'} disabled={disabled} onClick={() => onChange('nearby')}>
        📍 {t.nearby}
      </button>
      <button type="button" aria-pressed={mode === 'favorites'} disabled={disabled} onClick={() => onChange('favorites')}>
        ⭐ {t.favorites}
        {favoriteCount > 0 && ` (${favoriteCount})`}
      </button>
    </div>
  );
}
