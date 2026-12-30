import { useState, type FormEvent } from 'react';
import type { NewPlace } from '../hooks/useFavorites';
import { useT } from '../i18n';
import type { LatLon } from '../types';
import './ConfigModal.css';
import './Favorites.css';

interface AddPlaceModalProps {
  /** The user's real position, or null when unknown (then "near me" isn't offered). */
  position: LatLon | null;
  onAdd: (place: NewPlace) => void;
  onClose: () => void;
}

export function AddPlaceModal({ position, onAdd, onClose }: AddPlaceModalProps) {
  const t = useT();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [isNear, setIsNear] = useState(true);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onAdd({
      name: name.trim(),
      address: address.trim() || undefined,
      location: isNear && position ? position : undefined,
    });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{t.addPlace}</h2>
        <p className="field-hint add-place-hint">{t.addPlaceHint}</p>
        <label className="field">
          <span>{t.placeName}</span>
          <input
            type="text"
            value={name}
            maxLength={80}
            autoFocus
            enterKeyHint="done"
            placeholder={t.placeNameExample}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t.placeAddress}</span>
          <input type="text" value={address} maxLength={160} onChange={(e) => setAddress(e.target.value)} />
        </label>
        {position && (
          <label className="check-row">
            <input type="checkbox" checked={isNear} onChange={(e) => setIsNear(e.target.checked)} />
            <span>{t.nearMeNow}</span>
          </label>
        )}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" className="btn-primary" disabled={!name.trim()}>
            {t.add}
          </button>
        </div>
      </form>
    </div>
  );
}
