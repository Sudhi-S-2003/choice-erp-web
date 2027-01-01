// Which godowns a person works in, book by book: every godown (also ones added later), or the ones ticked. Only a godown the
// supervisor holds can be given; one the person already has may stay or go. The rule itself is the service's
// (staff-godowns.service.ts); this only shows what it would refuse.
import { useQueries } from '@tanstack/react-query';
import { listGodowns } from '../../api/masters';
import { ALL_GODOWNS, mayOpenGodown, type HeldGodowns } from '../../auth/godown';
import { useSession } from '../../auth/session';
import { ErrorBox } from '../../components/ui';
import { shortGodown } from '../../lib/godown';
import { companyName } from '../../real/companies';

export type GodownChoice = Record<string, HeldGodowns>;

const NONE: HeldGodowns = [];
const BOX = 'h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600';
const ROW = 'flex min-h-[36px] items-center gap-2.5 text-sm [@media(pointer:coarse)]:min-h-[44px]';

interface Props {
  companies: readonly string[];
  value: GodownChoice;
  /** What the person has now: it may be kept even where the supervisor could not give it. */
  had?: GodownChoice;
  onChange: (company: string, held: HeldGodowns) => void;
}

export function GodownAccessFields({ companies, value, had = {}, onChange }: Props) {
  const mine = useSession((s) => s.me?.godowns);
  // A book the supervisor does not work in is not theirs to read: it stays as it is
  const lists = useQueries({
    queries: companies.map((company) => ({ queryKey: ['staff', 'godowns', company], queryFn: ({ signal }: { signal: AbortSignal }) => listGodowns(signal, company), enabled: !!mine?.[company] })),
  });

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {companies.map((company, i) => {
        const held = value[company] ?? NONE;
        const before = had[company] ?? NONE;
        const own = mine?.[company];
        const everyone = held === ALL_GODOWNS;
        const { data, error } = lists[i];
        const mayGive = (id: string) => mayOpenGodown(before, id) || (own !== undefined && mayOpenGodown(own, id));
        const mayGiveAll = before === ALL_GODOWNS || own === ALL_GODOWNS;
        return (
          <fieldset key={company} className="rounded-xl border border-slate-200 px-4 pb-3 pt-1">
            <legend className="px-1 text-sm font-semibold text-slate-900">{companyName(company)}</legend>
            {own === undefined ? (
              <p className="py-2 text-sm text-slate-600">You don't work in this book, so its godowns stay as they are.</p>
            ) : error ? (
              <ErrorBox error={error} />
            ) : !data ? (
              <p role="status" className="py-2 text-sm text-slate-600">
                Loading its godowns…
              </p>
            ) : (
              <>
                <label className={`${ROW} border-b border-slate-100 font-medium ${mayGiveAll ? '' : 'text-slate-500'}`}>
                  <input type="checkbox" className={BOX} checked={everyone} disabled={!mayGiveAll} onChange={() => onChange(company, everyone ? [] : ALL_GODOWNS)} />
                  <span>
                    Every godown <span className="font-normal text-slate-500">also ones added later</span>
                  </span>
                </label>
                {data.filter((g) => g.isActive || (!everyone && held.includes(g.id))).map((g) => {
                  const on = everyone || held.includes(g.id);
                  const can = !everyone && mayGive(g.id);
                  return (
                    <label key={g.id} className={`${ROW} ${can ? '' : 'text-slate-500'}`}>
                      <input
                        type="checkbox"
                        className={BOX}
                        checked={on}
                        disabled={!can}
                        onChange={() => !everyone && onChange(company, on ? held.filter((x) => x !== g.id) : [...held, g.id])}
                      />
                      <span className="min-w-0 break-words">
                        {shortGodown(g.name)}
                        {!g.isActive && <span className="text-slate-500"> (closed)</span>}
                        {!everyone && !can && <span className="text-slate-500"> · you don't work in this godown</span>}
                      </span>
                    </label>
                  );
                })}
              </>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

/** What PUT /staff/users/:id/godowns takes: the whole answer, book by book. */
export const godownsBody = (choice: GodownChoice) =>
  Object.entries(choice).map(([companyId, held]) => (held === ALL_GODOWNS ? { companyId, all: true } : { companyId, godownIds: [...held] }));
