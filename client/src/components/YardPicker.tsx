// D: big tap targets to choose a yard — "taken from" when a journey starts, "parked at" when it ends.
import { MapPin } from 'lucide-react';
import { useYards } from '../hooks/useApi';
import { cx } from './ui';

/** The yards as buttons, one chosen (`aria-pressed`). `label` names the group for a screen reader: its visible label. */
export function YardPicker({ value, onChange, recordedId, label }: { value: string; onChange: (id: string) => void; recordedId?: string | null; label: string }) {
  const { data: yards = [] } = useYards();
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      {yards.map((y) => (
        <button
          key={y.id}
          type="button"
          onClick={() => onChange(y.id)}
          aria-pressed={value === y.id}
          className={cx(
            'flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold ring-1 ring-inset',
            value === y.id ? 'bg-teal-600 text-white ring-teal-600' : 'bg-white text-slate-700 ring-slate-300 active:bg-teal-50',
          )}
        >
          <MapPin className="h-4 w-4 shrink-0" /> <span className="min-w-0 break-words text-left">{y.name}</span>
          {recordedId === y.id && <span className={cx('text-[11px] font-normal', value === y.id ? 'text-white/80' : 'text-slate-400')}>· on record</span>}
        </button>
      ))}
    </div>
  );
}
