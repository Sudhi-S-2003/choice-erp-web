// The godown the desk works in, in every Godown page's coloured header: tap it (or Ctrl+F3) to work in another. With one godown it
// only says which. The same place, look and choices on every page, so nobody records a pick or a count in the wrong godown. Each
// choice says how many orders wait there, and a dot on the button says that another godown has some.
import { Check, ChevronDown, Warehouse } from 'lucide-react';
import { useMemo } from 'react';
import { useOpenGodown } from '../hooks/useOpenGodown';
import { useWaitingPicks } from '../hooks/useWaitingPicks';
import { keyHint } from '../keyboard/keys';
import { countOf } from '../lib/format';
import { shortGodown } from '../lib/godown';
import { Menu } from './Menu';

const PILL = 'inline-flex max-w-full items-center gap-2 rounded-full bg-white/15 px-3.5 text-sm font-semibold normal-case tracking-normal text-white ring-1 ring-inset ring-white/30';

/** "3 orders to pick", "No orders to pick"; nothing until it is read. */
export const waitingText = (count: number | undefined) => (count === undefined ? undefined : `${count ? countOf(count, 'order') : 'No orders'} to pick`);

export function GodownSwitch() {
  const { open, godown, choices, change } = useOpenGodown();
  const ids = useMemo(() => (choices.length > 1 ? choices.map((c) => c.id) : []), [choices]);
  const waiting = useWaitingPicks(ids);
  if (!godown) return <span aria-hidden className={`${PILL} h-9 w-32 animate-pulse`} />;
  const name = shortGodown(godown.name);
  const words = (
    <>
      <Warehouse className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
    </>
  );
  if (choices.length < 2) return <span className={`${PILL} h-9`}>{words}</span>;
  const elsewhere = choices.filter((c) => c.id !== open && (waiting.get(c.id) ?? 0) > 0);
  const also = elsewhere.length ? ` ${elsewhere.map((c) => `${c.label}: ${waitingText(waiting.get(c.id))}`).join(', ')}.` : '';
  return (
    <Menu
      align="start"
      ariaLabel={`Godown: ${name}.${also} Switch godown (${keyHint('switchGodown')})`}
      buttonClassName={`${PILL} h-9 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white [@media(pointer:coarse)]:h-12`}
      label={
        <span className="inline-flex min-w-0 items-center gap-2">
          {words}
          {elsewhere.length > 0 && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
          <ChevronDown className="h-4 w-4 shrink-0 text-white/80" aria-hidden />
        </span>
      }
      items={[
        { key: 'h', kind: 'heading', label: 'Work in' },
        ...choices.map((c) => ({
          key: c.id,
          label: c.label,
          text: c.label,
          icon: c.id === open ? <Check className="h-4 w-4 text-brand-600" /> : <span className="block h-4 w-4" />,
          hint: [c.id === open && 'Open now', waitingText(waiting.get(c.id))].filter(Boolean).join(' · '),
          onSelect: () => void change(c.id),
        })),
      ]}
    />
  );
}
