import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import type { Restaurant } from '../types';
import { createShareCard, shareMessage, sharePicture, shareText } from '../utils/share';
import './ConfigModal.css';
import './Favorites.css';

export function ShareModal({ place, onClose }: { place: Restaurant; onClose: () => void }) {
  const t = useT();
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    createShareCard(place, t)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setCard({ blob, url });
      })
      .catch(() => {
        if (!cancelled) setStatus(t.shareFailed);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [place, t]);

  const fail = () => setStatus(t.shareFailed);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h2>{t.shareTitle}</h2>
        {card && <img className="share-preview" src={card.url} alt={t.shareText(place.name)} />}
        <div className="share-actions">
          <button className="btn-primary" disabled={!card} onClick={() => card && sharePicture(card.blob).catch(fail)}>
            {t.sendPicture}
          </button>
          <button
            className="btn-secondary"
            onClick={() =>
              shareText(shareMessage(place, t))
                .then((copied) => copied && setStatus(t.copied))
                .catch(fail)
            }
          >
            {t.sendText}
          </button>
          <button className="link-button" onClick={onClose}>
            {t.close}
          </button>
        </div>
        {status && <p role="status">{status}</p>}
      </div>
    </div>
  );
}
