// Parts of a person's staff page (0.2.0 part 8; choice-doc plans/0.2.0/STAFF-RECORDS.md section 3):
// - PhoneLine: always a phone line, in one of four cases. Their own phone (tap to call); a working colleague's phone through
//   "contact via", labelled so it is never read as their own, the colleague's name linking to the colleague's page; a warning
//   when that colleague has left or has no phone, with "Choose another contact" for whoever may edit; or "No phone". The
//   colleague's phone is read from their record in the same answer (GET /staff/users/:id), never copied.
// - EmploymentHistory: every period, newest first, each with who recorded it, and "Correct" for whoever may.
import { AlertTriangle, Pencil, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { recordedByName, type Account, type EmploymentPeriod } from '../../api/staff';
import { Button, Table, TableScroll, TBody, TD, TH, THead, TR } from '../../components/ui';
import { formatPhone, reachOf, telOf } from '../../domain/staffRecord';
import { formatDay, formatInstant } from '../../lib/time';
import { companyName } from '../../real/companies';

const CALL = 'inline-flex min-h-[32px] items-center gap-1 font-semibold text-brand-700 hover:underline [@media(pointer:coarse)]:min-h-[44px]';

/** The book names of a colleague: "Choice Trade Links", "Choice Trade Links and Food Solutions". */
export const booksText = (companies: readonly string[]) => companies.map(companyName).join(' and ');

export function PhoneLine({ account, onChooseContact }: { account: Pick<Account, 'phone' | 'contactVia'>; onChooseContact?: () => void }) {
  const reach = reachOf(account);
  if (reach.kind === 'OWN')
    return (
      <a href={telOf(reach.phone)} className={CALL}>
        <Phone className="h-3.5 w-3.5" aria-hidden /> {formatPhone(reach.phone)}
      </a>
    );
  if (reach.kind === 'VIA') {
    const c = reach.colleague;
    return (
      <span>
        <span className="text-slate-600">Contact via </span>
        <Link to={`/admin/staff/${encodeURIComponent(c.id)}`} className="font-medium text-brand-700 hover:underline">
          {c.name}
        </Link>
        {c.designation && <>, {c.designation}</>}
        {c.companies.length > 0 && <>, {booksText(c.companies)}</>}:{' '}
        <a href={telOf(reach.phone)} className={CALL}>
          <Phone className="h-3.5 w-3.5" aria-hidden /> {formatPhone(reach.phone)}
        </a>
        <span className="block text-xs text-slate-500">Not their own phone: the colleague answers.</span>
      </span>
    );
  }
  if (reach.kind === 'VIA_BROKEN')
    return (
      <span className="block">
        <span className="inline-flex items-start gap-1.5 text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            No phone; contact via{' '}
            <Link to={`/admin/staff/${encodeURIComponent(reach.colleague.id)}`} className="font-medium underline">
              {reach.colleague.name}
            </Link>{' '}
            ({reach.why})
          </span>
        </span>
        {onChooseContact && (
          <Button variant="secondary" size="sm" className="mt-1 block" onClick={onChooseContact} offline="ok">
            Choose another contact
          </Button>
        )}
      </span>
    );
  return <span className="text-slate-600">No phone</span>;
}

const recorded = (by: EmploymentPeriod['joinedRecordedBy'], at: string | null | undefined) => {
  const name = recordedByName(by);
  return [name ? `by ${name}` : '', at ? formatInstant(at) : ''].filter(Boolean).join(', ');
};

export function EmploymentHistory({ periods, onCorrect }: { periods: readonly EmploymentPeriod[]; onCorrect?: (p: EmploymentPeriod) => void }) {
  if (periods.length === 0) return <p className="px-5 py-4 text-sm text-slate-600">No employment period recorded yet.</p>;
  return (
    <TableScroll label="Employment history">
      <Table className="min-w-[46rem]">
        <THead>
          <TH width="9rem">Joined</TH>
          <TH width="11rem">Left</TH>
          <TH>Notes</TH>
          {onCorrect && (
            <TH width="7rem">
              <span className="sr-only">Actions</span>
            </TH>
          )}
        </THead>
        <TBody>
          {periods.map((p) => (
            <TR key={p.id} hover={false} className="align-top">
              <TD>
                <span className="font-medium text-slate-900">{formatDay(p.joinedOn)}</span>
                {recorded(p.joinedRecordedBy, p.joinedRecordedAt) && <span className="block text-xs text-slate-500">Recorded {recorded(p.joinedRecordedBy, p.joinedRecordedAt)}</span>}
              </TD>
              <TD>
                {p.leftOn ? (
                  <>
                    <span className="font-medium text-slate-900">{formatDay(p.leftOn)}</span>
                    {p.leftReason && <span className="block text-slate-700">{p.leftReason.name}</span>}
                    {recorded(p.leftRecordedBy, p.leftRecordedAt) && <span className="block text-xs text-slate-500">Recorded {recorded(p.leftRecordedBy, p.leftRecordedAt)}</span>}
                  </>
                ) : (
                  <span className="text-emerald-700">Still working</span>
                )}
              </TD>
              <TD>
                {p.joinNote && <span className="block break-words">Joining: {p.joinNote}</span>}
                {p.leftNote && <span className="block break-words">Leaving: {p.leftNote}</span>}
                {!p.joinNote && !p.leftNote && <span className="text-slate-500">—</span>}
              </TD>
              {onCorrect && (
                <TD align="right">
                  <Button size="sm" variant="ghost" offline="ok" onClick={() => onCorrect(p)}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden /> Correct<span className="sr-only"> the period from {formatDay(p.joinedOn)}</span>
                  </Button>
                </TD>
              )}
            </TR>
          ))}
        </TBody>
      </Table>
    </TableScroll>
  );
}
