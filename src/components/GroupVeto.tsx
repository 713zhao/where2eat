import { useT } from '../i18n';
import './Favorites.css';

interface GroupVetoProps {
  /** Whose turn it is, counting from 1, or null when nobody is choosing. */
  turn: number | null;
  people: number;
  vetoed: number;
  onPass: () => void;
  onStop: () => void;
  onUndo: () => void;
}

/** Above the list: whose turn it is to take a place off the wheel, and afterwards a way to undo it. */
export function GroupVeto({ turn, people, vetoed, onPass, onStop, onUndo }: GroupVetoProps) {
  const t = useT();
  if (turn === null && vetoed === 0) return null;
  return (
    <div className="veto-bar" role="status">
      <strong>{turn === null ? t.vetoDone(vetoed) : t.vetoTurn(turn, people)}</strong>
      <span>
        {turn === null ? (
          <button type="button" onClick={onUndo}>{t.vetoUndo}</button>
        ) : (
          <>
            <button type="button" onClick={onPass}>{t.vetoPass}</button>
            <button type="button" onClick={onStop}>{t.vetoStop}</button>
          </>
        )}
      </span>
    </div>
  );
}
