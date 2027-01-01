// Home: what is waiting for the person, then their desks. A person with a home desk (auth/desks.ts `homeFor`) starts on that desk
// instead and comes here from the menu. Who they are, their roles and their books are on My account (23 Dec 2026: Home repeated
// them, with every page of the menu again as one block of links).
import { useIsFetching } from '@tanstack/react-query';
import { ArrowRight, BarChart3, CheckCircle2, ClipboardList, Receipt, ShieldCheck, ShoppingCart, Truck, Warehouse, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { desksFor, type DeskKey } from '../auth/desks';
import { useSession } from '../auth/session';
import { PageHeader, SectionTitle } from '../components/ui';
import { keyHint } from '../keyboard/keys';
import { CountBadge } from '../layouts/CountBadge';
import { useDeskEntry } from '../layouts/deskNav';
import { useMenuHere, waitingIn } from '../layouts/menuHere';
import { shortName } from '../lib/format';
import { businessToday, dayPart, formatDayLong } from '../lib/time';
import { MyDesk } from '../modules/staff/MyDesk';
import { companyName } from './companies';

/** What each desk is for, in a line, and its picture. */
const DESK_CARD: Record<DeskKey, { icon: LucideIcon; text: string }> = {
  billing: { icon: Receipt, text: 'Orders, dispatch, receipts and customers' },
  purchase: { icon: ShoppingCart, text: 'Purchase orders, bills, items and suppliers' },
  inventory: { icon: Warehouse, text: 'Picking, receiving, returns and counts' },
  security: { icon: ShieldCheck, text: 'Load checks and trips at the gate' },
  driver: { icon: Truck, text: 'Run sheet, deliveries and cash' },
  admin: { icon: ClipboardList, text: 'Approvals, staff, rules and Tally' },
  management: { icon: BarChart3, text: 'Figures, reports and the activity log' },
};

const CARD =
  'card group flex min-h-[64px] items-center gap-3.5 p-4 transition-colors duration-fast hover:border-brand-300 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';

export function RealHome() {
  const me = useSession((s) => s.me);
  const permissions = useSession((s) => s.permissions);
  const activeCompany = useSession((s) => s.activeCompany);
  const desks = useMemo(() => desksFor(permissions), [permissions]);
  const entryOf = useDeskEntry();
  if (!me) return null;
  const acting = me.roles.find((r) => r.code === me.actingRole)?.name ?? me.actingRole;

  return (
    <div className="max-w-6xl">
      <PageHeader title={`Good ${dayPart()}, ${shortName(me.fullName)}`} subtitle={[formatDayLong(businessToday()), activeCompany && companyName(activeCompany), acting].filter(Boolean).join(' · ')} />
      <WaitingForYou />
      {desks.length > 0 && (
        <section className="mt-7">
          <SectionTitle>Your desks</SectionTitle>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {desks.map((d) => {
              const { icon: Icon, text } = DESK_CARD[d.key];
              return (
                <li key={d.key}>
                  <Link to={entryOf(d)} className={`${CARD} h-full`}>
                    <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{d.label}</span>
                      <span className="block text-xs text-slate-600">{text}</span>
                    </span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-brand-700" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <p className="mt-6 text-sm text-slate-500 [@media(pointer:coarse)]:hidden">
        <kbd className="kbd">{keyHint('goTo')}</kbd> finds any screen or command. <kbd className="kbd">F1</kbd> shows the keys for the screen you are on.
      </p>
    </div>
  );
}

/** The menu's own counts as a list to work from. */
function WaitingForYou() {
  const menu = useMenuHere();
  const waiting = useMemo(() => waitingIn(menu), [menu]);
  // "Nothing" is said only once the counts have been read, never while they are on their way
  const reading = useIsFetching() > 0;
  return (
    <section aria-busy={(reading && waiting.length === 0) || undefined}>
      <SectionTitle>Waiting for you</SectionTitle>
      <MyDesk className="mb-3" />
      {waiting.length === 0 ? (
        <p className="card flex min-h-[64px] items-center gap-3 px-4 text-sm text-slate-600" role="status">
          {reading ? (
            'Looking at what is waiting…'
          ) : (
            <>
              <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" /> No page in your menu shows work waiting.
            </>
          )}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {waiting.map(({ item, group }) => (
            <li key={item.to}>
              <Link to={item.to} className={`${CARD} h-full`}>
                <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900">{item.label}</span>
                  <span className="block text-xs text-slate-600">{group}</span>
                </span>
                <CountBadge count={item.count!} className={`rounded-full px-2 text-xs font-bold leading-6 text-white ${item.tone === 'amber' ? 'bg-amber-500' : 'bg-rose-500'}`} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
