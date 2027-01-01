// A template's version history (choice-doc plans/EMAIL-TEMPLATE-ENGINE.md section 8): every published version, newest
// first, with its change note. View one (drawn with its examples), compare two (what changed, and both drawn side by side),
// or restore one: it is copied into the draft and goes live only when that draft is published as a new number, so history
// stays a straight line. Published versions never change.
import { Eye, GitCompare, History, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { LoadFailed } from '../../components/messages';
import { Badge, Button, Dialog, Pagination, SkeletonForm, SkeletonTable, cx } from '../../components/ui';
import { useEmailVersion, useEmailVersions, useVersionPreview } from '../../hooks/useEmail';
import { useKeysetPages, useLearnNext } from '../../hooks/useKeysetPages';
import { shortName } from '../../lib/format';
import { EmailPreview } from './EmailFrame';
import { byWords } from './shared';
import { bodyOf, contentChanges } from './templateModel';

export function VersionHistory({ templateKey, name, onRestore, restoring, mayRestore, onClose }: { templateKey: string; name: string; onRestore: (n: number) => void; restoring: number | null; mayRestore: boolean; onClose: () => void }) {
  const pages = useKeysetPages(templateKey, 10);
  const { data, error, isFetching, isPlaceholderData, refetch } = useEmailVersions(templateKey, { cursor: pages.cursor, limit: pages.pageSize });
  useLearnNext(pages, data, !isPlaceholderData);
  const [viewing, setViewing] = useState<number | null>(null);
  const [compare, setCompare] = useState<number[]>([]);
  const toggleCompare = (n: number) => setCompare((c) => (c.includes(n) ? c.filter((x) => x !== n) : [...c, n].slice(-2)));
  return (
    <Dialog
      open
      size="xl"
      title={`${name}: versions`}
      subtitle="Published versions never change. Restoring one copies it into the draft; it goes live when the draft is published."
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        {error && !data ? (
          <LoadFailed error={error} onRetry={refetch} what="the versions" />
        ) : !data ? (
          <SkeletonTable columns={3} rows={4} widths={[1, 3, 1.4]} tableOnly label="Loading the versions…" />
        ) : data.rows.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <History className="h-4 w-4" aria-hidden="true" /> Nothing published yet: the first publish makes version 1.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {data.rows.map((v) => (
                <li key={v.number} className={cx('flex flex-wrap items-start gap-3 px-3 py-2.5', viewing === v.number && 'bg-brand-50/50')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">Version {v.number}</span>
                      {v.live && (
                        <Badge tone="emerald" dot>
                          Live
                        </Badge>
                      )}
                      <span className="text-xs text-slate-600">{v.publishedAt || v.publishedByName ? `published ${byWords(v.publishedAt, v.publishedByName)}` : ''}</span>
                    </div>
                    {/* Maker and checker: who drafted it, when that was someone else than who published it */}
                    {v.createdByName && v.createdByName !== v.publishedByName && <p className="text-xs text-slate-600">Drafted by {shortName(v.createdByName)}</p>}
                    {v.changeNote && <p className="mt-0.5 break-words text-sm text-slate-700">“{v.changeNote}”</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 [@media(pointer:coarse)]:min-h-[44px]">
                      <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={compare.includes(v.number)} onChange={() => toggleCompare(v.number)} />
                      Compare
                    </label>
                    <Button size="sm" variant="secondary" aria-pressed={viewing === v.number} onClick={() => setViewing((x) => (x === v.number ? null : v.number))}>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View<span className="sr-only"> version {v.number}</span>
                    </Button>
                    {mayRestore && !v.live && (
                      <Button size="sm" variant="secondary" offline="pause" busy={restoring === v.number} busyLabel="Restoring…" onClick={() => onRestore(v.number)}>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Restore<span className="sr-only"> version {v.number}</span>
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination {...pages.bar(data, isFetching)} noun="versions" keyboard={false} />
          </>
        )}
        {compare.length === 2 ? <Compare templateKey={templateKey} a={Math.min(...compare)} b={Math.max(...compare)} /> : compare.length === 1 && <p className="text-xs text-slate-600">Tick a second version to compare.</p>}
        {viewing !== null && compare.length < 2 && <VersionView templateKey={templateKey} n={viewing} />}
      </div>
    </Dialog>
  );
}

function VersionView({ templateKey, n }: { templateKey: string; n: number }) {
  const preview = useVersionPreview(templateKey, n);
  if (preview.error) return <LoadFailed error={preview.error} onRetry={preview.refetch} what={`version ${n}`} />;
  if (!preview.data) return <SkeletonForm fields={3} />;
  return <EmailPreview email={preview.data} title={`Version ${n}`} note={`Version ${n}, filled with its examples.`} onRefresh={() => void preview.refetch()} refreshing={preview.isFetching} />;
}

function Compare({ templateKey, a, b }: { templateKey: string; a: number; b: number }) {
  const older = useEmailVersion(templateKey, a);
  const newer = useEmailVersion(templateKey, b);
  const failed = older.error ?? newer.error;
  if (failed) return <LoadFailed error={failed} onRetry={() => void Promise.all([older.refetch(), newer.refetch()])} what="the versions to compare" />;
  if (!older.data || !newer.data) return <SkeletonForm fields={3} />;
  const before = bodyOf(older.data.content);
  const after = bodyOf(newer.data.content);
  const changes = contentChanges(before, after);
  const parts: { label: string; was: string; now: string }[] = [
    { label: 'Subject', was: before.subject, now: after.subject },
    { label: 'Preview line', was: before.preheader ?? '', now: after.preheader ?? '' },
    { label: 'Header', was: before.header?.text ?? '', now: after.header?.text ?? '' },
    { label: 'Footer', was: before.footer ?? '', now: after.footer ?? '' },
  ].filter((p) => p.was !== p.now);
  return (
    <section className="space-y-3" aria-label={`Version ${a} and version ${b}`}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <GitCompare className="h-4 w-4" aria-hidden="true" /> Version {a} and version {b}
      </h3>
      {changes.length === 0 ? <p className="text-sm text-slate-600">No change in content.</p> : <p className="text-sm text-slate-700">Changed: {changes.join('; ')}.</p>}
      {parts.length > 0 && (
        <dl className="grid gap-2 text-sm sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)]">
          <span className="hidden sm:block" />
          <span className="hidden text-xs font-semibold text-slate-600 sm:block">Version {a}</span>
          <span className="hidden text-xs font-semibold text-slate-600 sm:block">Version {b}</span>
          {parts.map((p) => (
            <div key={p.label} className="contents">
              <dt className="font-medium text-slate-700">{p.label}</dt>
              <dd className="break-words rounded-lg bg-rose-50 px-2 py-1 text-slate-800">
                <span className="sr-only">Version {a}: </span>
                {p.was || <span className="text-slate-400">empty</span>}
              </dd>
              <dd className="break-words rounded-lg bg-emerald-50 px-2 py-1 text-slate-800">
                <span className="sr-only">Version {b}: </span>
                {p.now || <span className="text-slate-400">empty</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <VersionView templateKey={templateKey} n={a} />
        <VersionView templateKey={templateKey} n={b} />
      </div>
    </section>
  );
}
