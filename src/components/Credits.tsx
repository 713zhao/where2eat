import { SITE_URL } from '../api/backend';
import type { PlacesResult } from '../api/places';
import { useT } from '../i18n';

/** Data credits required by Google Maps Platform and OpenStreetMap, plus the privacy link. */
export function Credits({ source }: { source: PlacesResult['source'] | null }) {
  const t = useT();
  return (
    <footer className="credits">
      {source === 'google' && <span translate="no">Google Maps</span>}
      {source === 'apple' && <span translate="no">Apple Maps</span>}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap contributors
      </a>
      <a href={`${SITE_URL}/privacy`} target="_blank" rel="noreferrer">
        {t.privacy}
      </a>
    </footer>
  );
}
