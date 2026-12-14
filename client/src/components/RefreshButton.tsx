// "Updated 2:35 pm [Refresh]" in the top bar of every screen and desk (real/shell.tsx TopBarControls): the one Refresh of the app,
// so no screen adds its own. What a press reads, and what it leaves alone: hooks/useScreenRefresh.ts. The time shows where the bar
// has room, and always in the tooltip. It shows busy for the press alone, not for the screen's own reads.
import { RefreshCw } from 'lucide-react';
import type { ScreenRefresh } from '../hooks/useScreenRefresh';
import { keyHint } from '../keyboard/keys';
import { useNetwork } from '../store/network';
import { DateTimeText } from './DateTimeText';
import { Tooltip } from './Tooltip';
import { cx } from './ui';

export function RefreshButton({ screen, compact = false }: { screen: ScreenRefresh; compact?: boolean }) {
  const online = useNetwork((s) => s.online);
  const { offered, readAt, busy, said, refresh } = screen;
  if (!offered) return null;
  const updated = readAt > 0 && (
    <>
      Updated <DateTimeText value={new Date(readAt)} style="time" />
    </>
  );
  // Off, it stays a Tab stop and says why: a disabled button would drop the keyboard's place
  const off = busy || !online;
  return (
    <div className="flex items-center">
      {updated && <span className="hidden whitespace-nowrap text-xs text-slate-500 xl:inline">{updated}</span>}
      <Tooltip content={online ? <>Refresh this screen ({keyHint('refresh')}){updated && <>. {updated}</>}</> : 'Offline: this screen is read again when the connection is back'} side="bottom">
        <button
          type="button"
          aria-label="Refresh this screen"
          aria-keyshortcuts={keyHint('refresh')}
          aria-disabled={off || undefined}
          aria-busy={busy || undefined}
          onClick={off ? undefined : () => void refresh()}
          className={cx(
            'inline-flex shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 aria-disabled:cursor-default aria-disabled:opacity-60',
            '[@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:w-12',
            compact ? 'h-8 w-8' : 'h-9 w-9',
          )}
        >
          <RefreshCw className={cx('h-4 w-4', busy && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
        </button>
      </Tooltip>
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}
