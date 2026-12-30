import qrcode from 'qrcode-generator';
import { useMemo, useState } from 'react';
import type { Favorite } from '../hooks/useFavorites';
import { useT } from '../i18n';
import { listCode, listLink, MAX_SHARED } from '../utils/sharedList';
import { shareText } from '../utils/share';
import './ConfigModal.css';
import './Favorites.css';

// A longer link makes the squares too small to scan from a phone screen.
const MAX_QR_LENGTH = 1200;

export function ShareListModal({ favorites, onClose }: { favorites: Favorite[]; onClose: () => void }) {
  const t = useT();
  const [status, setStatus] = useState<string | null>(null);
  const link = useMemo(() => listLink(listCode(favorites)), [favorites]);
  const qr = useMemo(() => {
    if (link.length > MAX_QR_LENGTH) return null;
    const code = qrcode(0, 'L');
    code.addData(link, 'Byte');
    code.make();
    return code.createDataURL(6, 24);
  }, [link]);
  const count = Math.min(favorites.length, MAX_SHARED);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>{t.shareListTitle(count)}</h2>
        <p className="field-hint add-place-hint">{qr ? t.shareListHint : t.shareListTooLong}</p>
        {qr && <img className="list-qr" src={qr} alt={t.shareListTitle(count)} />}
        <div className="share-actions">
          <button
            className="btn-primary"
            onClick={() =>
              shareText(`${t.shareListText(count)}\n${link}`)
                .then((copied) => copied && setStatus(t.copied))
                .catch(() => setStatus(t.shareFailed))
            }
          >
            {t.sendLink}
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
