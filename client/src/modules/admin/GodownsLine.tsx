// One person's godowns in words, book by book, on their staff page.
import { useQueries } from '@tanstack/react-query';
import { listGodowns } from '../../api/masters';
import { ALL_GODOWNS, type HeldGodowns } from '../../auth/godown';
import { useSession } from '../../auth/session';
import { countOf } from '../../lib/format';
import { shortGodown } from '../../lib/godown';
import { companyName } from '../../real/companies';

export function GodownsLine({ companies, godowns }: { companies: readonly string[]; godowns: Record<string, HeldGodowns> }) {
  const mine = useSession((s) => s.me?.godowns);
  // Names only where there are ids to name
  const lists = useQueries({
    queries: companies.map((company) => ({
      queryKey: ['staff', 'godowns', company],
      queryFn: ({ signal }: { signal: AbortSignal }) => listGodowns(signal, company),
      enabled: !!mine?.[company] && godowns[company] !== ALL_GODOWNS && !!godowns[company]?.length,
    })),
  });
  return (
    <>
      {companies.map((company, i) => {
        const held = godowns[company] ?? [];
        const names = held === ALL_GODOWNS ? [] : held.map((id) => lists[i].data?.find((g) => g.id === id)?.name).filter((n): n is string => !!n);
        const words = held === ALL_GODOWNS ? 'every godown' : held.length === 0 ? 'none' : names.length === held.length ? names.map(shortGodown).join(', ') : countOf(held.length, 'godown', 'godowns');
        return (
          <span key={company} className="block">
            {companies.length > 1 && <span className="text-slate-600">{companyName(company)}: </span>}
            {held.length === 0 ? <span className="text-slate-600">{companies.length > 1 ? words : 'None'}</span> : words.charAt(0).toUpperCase() + words.slice(1)}
          </span>
        );
      })}
    </>
  );
}
