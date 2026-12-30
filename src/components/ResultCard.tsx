import { Share } from '@capacitor/share';
import { useEffect, useRef } from 'react';
import { isNativeApp } from '../api/backend';
import { placeName, useT } from '../i18n';
import type { Restaurant, RouletteConfig } from '../types';
import { formatDistance } from '../utils/geo';
import { googleMapsUrl } from '../utils/mapsLink';
import './ResultCard.css';

interface ResultCardProps {
  winner: Restaurant;
  config: RouletteConfig;
  onRespinExcluding: () => void;
  onRespinFresh: () => void;
}

export function ResultCard({ winner, config, onRespinExcluding, onRespinFresh }: ResultCardProps) {
  const t = useT();
  const cardRef = useRef<HTMLDivElement>(null);

  // On a phone the card lands below the wheel and list, off screen.
  useEffect(() => {
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  // Rejects when the user closes the share sheet, which isn't an error.
  const share = () =>
    Share.share({ text: t.shareText(placeName(winner, t)), url: googleMapsUrl(winner) }).catch(() => {});

  return (
    <div className="result-card" ref={cardRef}>
      <p className="result-kicker">{t.winnerKicker}</p>
      <h2 className="result-name">{placeName(winner, t)}</h2>
      <p className="result-meta">
        {winner.cuisine ? `${winner.cuisine} · ` : ''}
        {t.away(formatDistance(winner.distanceMeters))}
        {winner.isMock ? ` · ${t.demoData}` : ''}
      </p>
      <p className="result-plan">
        {t.forGroup(config.groupSize, config.budgetPerPerson)}
      </p>
      <div className="result-actions">
        <a className="btn-primary" href={googleMapsUrl(winner)} target="_blank" rel="noreferrer">
          {t.openInGoogleMaps}
        </a>
        {isNativeApp && !winner.isMock && (
          <button className="btn-secondary" onClick={share}>
            {t.share}
          </button>
        )}
        <button className="btn-secondary" onClick={onRespinExcluding}>
          {t.respinExcluding}
        </button>
        <button className="btn-secondary" onClick={onRespinFresh}>
          {t.spinAgain}
        </button>
      </div>
    </div>
  );
}
