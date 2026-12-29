import { useEffect, useMemo, useRef } from 'react';
import { CalendarCheck, ChevronDown, Flame, PiggyBank, ShieldCheck } from 'lucide-react';
import type { Category, Transaction } from '../../db/repo';
import { todayISO } from '../../lib/dates';
import { sparkle } from '../../lib/motion';
import { trophies, type Trophy } from '../../lib/trophies';
import { showToast } from '../../store/useAppStore';

const ICONS: Record<Trophy['id'], typeof Flame> = {
  week: Flame,
  month: CalendarCheck,
  budget: ShieldCheck,
  savings: PiggyBank,
};

interface Props {
  history: Transaction[];
  spending: Transaction[];
  categories: Category[];
}

/** Folded away by default, so it never competes with the numbers. */
export default function TrophyStrip({ history, spending, categories }: Props) {
  const list = useMemo(
    () => trophies(history, spending, categories, todayISO()),
    [history, spending, categories],
  );
  const earned = list.filter((t) => t.earned);

  // Only what is earned while Home is open is news; the rest was earned before.
  const known = useRef<Trophy[]>(earned);
  useEffect(() => {
    const fresh = earned.find((t) => !known.current.some((k) => k.id === t.id));
    known.current = earned;
    if (!fresh) return;
    showToast(`Trophy earned: ${fresh.name}`);
    sparkle();
  });

  return (
    <details className="trophies">
      <summary>
        <span className="section-title">Chronicle trophies</span>
        <span className="muted">
          {earned.length} of {list.length}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <ul>
        {list.map(({ id, name, earned, progress }) => {
          const Icon = ICONS[id];
          return (
            <li key={id} className={earned ? 'trophy earned' : 'trophy'}>
              <span className="row-avatar" aria-hidden="true">
                <Icon size={22} strokeWidth={1.75} />
              </span>
              <strong>{name}</strong>
              <span className="muted">{progress}</span>
              <span className="pill">{earned ? 'Earned' : 'Not earned yet'}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
