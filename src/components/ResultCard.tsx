import { useState } from 'react';
import { placeName, useT } from '../i18n';
import type { Restaurant, RouletteConfig } from '../types';
import { distanceLabel } from '../utils/favorites';
import { appleMapsUrl, googleMapsUrl, isFromApple } from '../utils/mapsLink';
import { ShareModal } from './ShareModal';
import './ConfigModal.css';
import './ResultCard.css';

interface ResultCardProps {
  winner: Restaurant;
  config: RouletteConfig;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onRespinExcluding: () => void;
  onRespinFresh: () => void;
  onClose: () => void;
}

/** The winner, in a window over the wheel. */
export function ResultCard({ winner, config, isFavorite, onToggleFavorite, onRespinExcluding, onRespinFresh, onClose }: ResultCardProps) {
  const t = useT();
  const [sharing, setSharing] = useState(false);
  const distance = distanceLabel(winner);

  return (
    // A tap beside the window doesn't close it: right after a spin that would be too easy to do by accident.
    <div className="modal-backdrop">
      <div className="modal-card result-card" role="dialog" aria-modal="true" aria-labelledby="result-name">
        <button className="result-close" onClick={onClose} aria-label={t.close}>
          ✕
        </button>
        <p className="result-kicker">{t.winnerKicker}</p>
        <h2 className="result-name" id="result-name">{placeName(winner, t)}</h2>
        <p className="result-meta">
          {[winner.cuisine, distance && t.away(distance), winner.isCustom && t.addedByYou, winner.isMock && t.demoData]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="result-plan">
          {t.forGroup(config.groupSize, config.budgetPerPerson)}
        </p>
        <div className="result-actions">
          <a className="btn-primary" href={isFromApple(winner) ? appleMapsUrl(winner) : googleMapsUrl(winner)} target="_blank" rel="noreferrer">
            {isFromApple(winner) ? t.openInAppleMaps : t.openInGoogleMaps}
          </a>
          {!winner.isMock && (
            <>
              <button className="btn-share" onClick={() => setSharing(true)}>
                {t.share}
              </button>
              <button className="btn-secondary" aria-pressed={isFavorite} onClick={onToggleFavorite}>
                {isFavorite ? `★ ${t.saved}` : `☆ ${t.saveFavorite}`}
              </button>
            </>
          )}
          <button className="btn-secondary" onClick={onRespinExcluding}>
            {t.respinExcluding}
          </button>
          <button className="btn-secondary" onClick={onRespinFresh}>
            {t.spinAgain}
          </button>
        </div>
      </div>
      {sharing && <ShareModal place={winner} onClose={() => setSharing(false)} />}
    </div>
  );
}
