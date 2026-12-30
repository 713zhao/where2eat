import { useEffect, useRef, useState } from 'react';
import { placeName, useT } from '../i18n';
import type { Restaurant, RouletteConfig } from '../types';
import { distanceLabel } from '../utils/favorites';
import { googleMapsUrl } from '../utils/mapsLink';
import { ShareModal } from './ShareModal';
import './ResultCard.css';

interface ResultCardProps {
  winner: Restaurant;
  config: RouletteConfig;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onRespinExcluding: () => void;
  onRespinFresh: () => void;
}

export function ResultCard({ winner, config, isFavorite, onToggleFavorite, onRespinExcluding, onRespinFresh }: ResultCardProps) {
  const t = useT();
  const cardRef = useRef<HTMLDivElement>(null);

  // On a phone the card lands below the wheel and list, off screen.
  useEffect(() => {
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const [sharing, setSharing] = useState(false);
  const distance = distanceLabel(winner);

  return (
    <div className="result-card" ref={cardRef}>
      <p className="result-kicker">{t.winnerKicker}</p>
      <h2 className="result-name">{placeName(winner, t)}</h2>
      <p className="result-meta">
        {[winner.cuisine, distance && t.away(distance), winner.isCustom && t.addedByYou, winner.isMock && t.demoData]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="result-plan">
        {t.forGroup(config.groupSize, config.budgetPerPerson)}
      </p>
      <div className="result-actions">
        <a className="btn-primary" href={googleMapsUrl(winner)} target="_blank" rel="noreferrer">
          {t.openInGoogleMaps}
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
      {sharing && <ShareModal place={winner} onClose={() => setSharing(false)} />}
    </div>
  );
}
