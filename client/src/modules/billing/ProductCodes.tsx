// C2 point 17: 3-letter product shorthands. Billing staff (and the supervisor) set or clear each
// item's code; Suggest derives an unused one from the name. Codes are A–Z, uppercase and unique, and
// the order-entry search puts an exact code match first.
import { Keyboard, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Button, CodeChip, PageHeader, cx } from '../../components/ui';
import { useActor } from '../../hooks/useActor';
import { useAction, useItems } from '../../hooks/useApi';
import { api } from '../../services/api';
import { SHORT_CODE } from '../../services/shortcodes';
import type { ItemView } from '../../services/views';
import { toast } from '../../store/toast';

function CodeRow({ item, taken }: { item: ItemView; taken: Map<string, string> }) {
  const actor = useActor();
  const [code, setCode] = useState(item.shortCode ?? '');
  const save = useAction((next: string | null) => api.setShortCode(item.id, next, actor.id));
  const suggest = useAction(() => api.suggestShortCode(item.id));
  const value = code.trim().toUpperCase();
  const clash = value && taken.get(value) !== undefined && taken.get(value) !== item.id;
  const invalid = value !== '' && !SHORT_CODE.test(value);
  const changed = value !== (item.shortCode ?? '');
  const submit = (next: string | null) => save.mutate(next, { onSuccess: (i) => toast.success(i.shortCode ? `${i.name} is now ${i.shortCode}.` : `Code cleared for ${i.name}.`) });
  return (
    <tr className="border-t border-slate-100">
      <td className="px-3 py-2">
        <div className="flex items-center gap-1.5 font-medium text-slate-900">
          <CodeChip code={item.shortCode} /> {item.name}
        </div>
        <div className="font-mono text-xs text-slate-400">{item.sku}</div>
      </td>
      <td className="px-3 py-2">
        <input
          className={cx('input w-20 text-center font-mono font-bold uppercase tracking-widest', (clash || invalid) && 'border-rose-400')}
          maxLength={3}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && changed && !clash && !invalid && value && submit(value)}
          aria-label={`Shorthand for ${item.name}`}
          placeholder="—"
        />
        {clash && <div className="mt-0.5 text-[11px] text-rose-600">Already used</div>}
        {invalid && <div className="mt-0.5 text-[11px] text-rose-600">3 letters A–Z</div>}
      </td>
      <td className="px-3 py-2 text-right">
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" disabled={suggest.isPending} onClick={() => suggest.mutate(undefined, { onSuccess: (c) => (c ? setCode(c) : toast.warning('No free code left for this name.')) })}>
            <Sparkles className="h-3.5 w-3.5" /> Suggest
          </Button>
          <Button size="sm" disabled={!changed || !value || !!clash || invalid || save.isPending} onClick={() => submit(value)}>
            Save
          </Button>
          <Button size="sm" variant="secondary" offline="pause" disabled={!item.shortCode || save.isPending} onClick={() => {
              setCode('');
              submit(null);
            }}>
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        </div>
      </td>
    </tr>
  );
}

export default function ProductCodes() {
  const { data: items = [] } = useItems('');
  const taken = new Map(items.filter((i) => i.shortCode).map((i) => [i.shortCode!, i.id]));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Sales desk"
        title="Product codes"
        subtitle="Three-letter shorthands for fast billing: type the code in order entry and the product comes up first."
      />
      <section className="card overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-3 py-2">
                <span className="inline-flex items-center gap-1.5">
                  <Keyboard className="h-4 w-4" /> Product
                </span>
              </th>
              <th className="px-3 py-2">Code</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <CodeRow key={`${i.id}-${i.shortCode ?? ''}`} item={i} taken={taken} />
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
