import { useT } from '../i18n';
import { MAX_WHEEL_ITEMS, MIN_WHEEL_ITEMS } from '../types';
import './Favorites.css';

interface WheelSizeProps {
  value: number;
  /** How many places there are to choose from. */
  available: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

/** − 16 + : how many nearby places go on the wheel. */
export function WheelSize({ value, available, disabled, onChange }: WheelSizeProps) {
  const t = useT();
  const max = Math.min(MAX_WHEEL_ITEMS, available);
  const shown = Math.min(value, max);
  return (
    <div className="wheel-size" role="group" aria-label={t.placesOnWheel}>
      <span>{t.placesOnWheel}</span>
      <button type="button" aria-label={t.fewerPlaces} disabled={disabled || shown <= MIN_WHEEL_ITEMS} onClick={() => onChange(shown - 1)}>
        −
      </button>
      <output>{shown}</output>
      <button type="button" aria-label={t.morePlaces} disabled={disabled || shown >= max} onClick={() => onChange(shown + 1)}>
        +
      </button>
    </div>
  );
}
