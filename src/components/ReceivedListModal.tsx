import { isNativeApp } from '../api/backend';
import type { Favorite } from '../hooks/useFavorites';
import { useT } from '../i18n';
import { appListLink } from '../utils/sharedList';
import './ConfigModal.css';
import './Favorites.css';

interface ReceivedListModalProps {
  list: { code: string; places: Favorite[] };
  favoriteIds: Set<string>;
  onAdd: () => void;
  onClose: () => void;
}

/** Someone opened a link to a shared list: show what's in it before anything is saved. */
export function ReceivedListModal({ list, favoriteIds, onAdd, onClose }: ReceivedListModalProps) {
  const t = useT();
  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true">
        <h2>{t.receivedTitle(list.places.length)}</h2>
        <ul className="received-list">
          {list.places.map((p) => (
            <li key={p.id}>
              {p.name}
              {favoriteIds.has(p.id) && <small> ★ {t.saved}</small>}
            </li>
          ))}
        </ul>
        <div className="share-actions">
          <button className="btn-primary" onClick={onAdd}>
            {t.receivedAdd}
          </button>
          {!isNativeApp && /iPhone/.test(navigator.userAgent) && (
            <a className="btn-secondary" href={appListLink(list.code)}>
              {t.openInApp}
            </a>
          )}
          <button className="link-button" onClick={onClose}>
            {t.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
