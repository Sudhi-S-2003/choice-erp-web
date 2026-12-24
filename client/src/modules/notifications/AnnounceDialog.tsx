// A new announcement to staff (POST /notifications, notification:broadcast), in the app's Dialog (a bottom sheet on a phone):
// title, message, an in-app link, by e-mail too, to all staff of the open book or to chosen people (GET /staff/users, by
// staff:picker). Before it goes, a confirmation says who it reaches. One request id per draft, so a double click or a retried
// send is the same announcement (the service answers `duplicate`). Moved here from the notifications page (web 0.1.0,
// 26 Nov 2026); the send refreshes this person's notification queries, so the sent list shows it at the top.
import { useQuery } from '@tanstack/react-query';
import { Send, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { IN_APP_PATH, recipientsOutsideBook } from '../../api/notifications';
import { staffApi } from '../../api/staff';
import { Dialog } from '../../components/Dialog';
import { Button, ErrorBox, Segmented, TextArea, cx } from '../../components/ui';
import { ErrorRef } from '../../components/messages';
import { useNotificationActions } from '../../hooks/useNotifications';
import { useSession } from '../../auth/session';
import { confirm } from '../../store/confirm';
import { toast } from '../../store/toast';

export interface AnnounceDraft {
  title: string;
  body: string;
  link: string;
  who: 'all' | 'selected';
  picked: readonly string[];
}

/** Whether a draft can go, and what to fix (null while the title is still empty, or when nothing is wrong). */
export function announceCheck(d: AnnounceDraft): { ready: boolean; problem: string | null } {
  const titleOk = d.title.trim().length >= 3 && !/[\r\n]/.test(d.title);
  const linkOk = !d.link.trim() || IN_APP_PATH.test(d.link.trim());
  const bodyOk = d.body.trim().length > 0;
  const audienceOk = d.who === 'all' || d.picked.length > 0;
  const problem = !d.title.trim()
    ? null
    : !titleOk
      ? 'The title needs at least 3 characters.'
      : !linkOk
        ? 'The link must be a path in this app, such as /billing/dispatch.'
        : !audienceOk
          ? 'Choose at least one person.'
          : null;
  return { ready: titleOk && bodyOk && linkOk && audienceOk, problem };
}

/** Who it reaches, for the confirmation: "All staff who work in Choice Foods", "Asha Rao and Vikram S", "5 people: ...". */
export function reachWords(who: AnnounceDraft['who'], names: readonly string[], book: string | null, byEmail: boolean): string {
  const whom =
    who === 'all'
      ? `all staff who work in ${book ?? 'this book'}`
      : names.length <= 3
        ? names.join(names.length === 2 ? ' and ' : ', ')
        : `${names.length} people: ${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
  return `It reaches ${whom}, in the app${byEmail ? ' and by e-mail to their staff address' : ''}. It cannot be taken back once sent.`;
}

/** People listed at a time in the picker (no scroll box inside the dialog), and asked of the server in one call. */
const SHOWN_STAFF = 8;
const STAFF_PAGE = 50;

const newRequestId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Mounted only while open, so each opening starts a fresh draft with its own request id. */
export function AnnounceDialog({ open, onClose, canPickStaff }: { open: boolean; onClose: () => void; canPickStaff: boolean }) {
  return open ? <AnnounceForm onClose={onClose} canPickStaff={canPickStaff} /> : null;
}

function AnnounceForm({ onClose, canPickStaff }: { onClose: () => void; canPickStaff: boolean }) {
  const { broadcast } = useNotificationActions();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [byEmail, setByEmail] = useState(false);
  const [who, setWho] = useState<'all' | 'selected'>('all');
  // The chosen people, with their names for the confirmation (a later search may no longer list them)
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const [search, setSearch] = useState('');
  // One id per draft: a double click or a retried call is the same announcement
  const [requestId] = useState(newRequestId);
  // An announcement belongs to the open book: someone without this book is skipped by the service (it reached nobody,
  // 17 Nov 2026), so they show greyed out with the reason instead of being choosable
  const book = useSession((s) => s.activeCompany);
  // Asked once typing pauses, not on every key
  const term = useDebouncedValue(search.trim());
  const staff = useQuery({
    queryKey: ['staff-notifications', 'staff-picker', term],
    queryFn: ({ signal }) => staffApi.list({ isActive: true, limit: STAFF_PAGE, sortBy: 'name', sortOrder: 'asc', ...(term && { search: term }) }, signal),
    enabled: canPickStaff && who === 'selected',
    staleTime: 60_000,
  });
  const pickedIds = Object.keys(picked);
  // People who work in this book first; the first SHOWN_STAFF of them, the rest found by typing more
  const sortedStaff = useMemo(
    () => [...(staff.data?.items ?? [])].sort((a, b) => Number(!!book && !a.companies.includes(book)) - Number(!!book && !b.companies.includes(book))),
    [staff.data, book],
  );
  const shownStaff = sortedStaff.slice(0, SHOWN_STAFF);
  const moreStaff = Math.max(0, (staff.data?.pagination?.totalItems ?? sortedStaff.length) - shownStaff.length);

  // 400 RECIPIENT_NOT_IN_BOOK: chosen people without this book, each listed; shown in the form and marked
  const refused = who === 'selected' ? recipientsOutsideBook(broadcast.error) : null;
  const refusedNow = refused?.filter((id) => id in picked) ?? [];
  const takeOffRefused = () => {
    setPicked((x) => Object.fromEntries(Object.entries(x).filter(([id]) => !refused?.includes(id))));
    broadcast.reset();
  };
  const toggle = (id: string, name: string, on: boolean) =>
    setPicked((x) => {
      const next = { ...x };
      if (on) next[id] = name;
      else delete next[id];
      return next;
    });

  const { ready, problem } = announceCheck({ title, body, link, who, picked: pickedIds });
  const dirty = !!(title.trim() || body.trim() || link.trim() || pickedIds.length);

  const send = async () => {
    const ok = await confirm({
      title: `Send "${title.trim()}"?`,
      message: reachWords(who, Object.values(picked), book, byEmail),
      confirmLabel: 'Send announcement',
      cancelLabel: 'Keep editing',
    });
    if (!ok) return;
    broadcast.mutate(
      { title, body, actionUrl: link, channels: byEmail ? ['IN_APP', 'EMAIL'] : ['IN_APP'], audience: who === 'all' ? { kind: 'all' } : { kind: 'selected', userIds: pickedIds }, clientRequestId: requestId },
      {
        onSuccess: (r) => {
          // Written out in the background (202): how many it reached shows in the list within seconds
          toast.success(r.duplicate ? 'That announcement was already sent.' : 'Announcement queued. The list shows how many it reached.');
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="New announcement"
      subtitle={`To staff in ${book ?? 'this book'}`}
      size="md"
      dirty={dirty && !broadcast.isPending}
      dismissible={!broadcast.isPending}
      footer={
        <>
          <Button variant="secondary" offline="ok" disabled={broadcast.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button data-primary offline="pause" disabled={!ready} busy={broadcast.isPending} busyLabel="Sending…" onClick={() => void send()}>
            <Send className="h-4 w-4" /> Send announcement
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block">
          <span className="label">Title</span>
          <input className="input" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value.replace(/[\r\n]/g, ' '))} placeholder="Godown closed on Sunday" aria-invalid={!!title && title.trim().length < 3} />
        </label>
        <label className="block">
          <span className="label">Message</span>
          <TextArea minRows={4} value={body} maxLength={3000} onChange={(e) => setBody(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Link (optional)</span>
          <input className="input font-mono text-sm" value={link} maxLength={300} onChange={(e) => setLink(e.target.value)} placeholder="/billing/dispatch" aria-invalid={!!link.trim() && !IN_APP_PATH.test(link.trim())} />
        </label>
        <div>
          <span className="label">Send to</span>
          <Segmented
            value={who}
            onChange={setWho}
            options={[{ value: 'all', label: 'All staff' }, ...(canPickStaff ? [{ value: 'selected' as const, label: 'Chosen people' }] : [])]}
          />
          {who === 'selected' && (
            <div className="mt-2 space-y-2">
              {/* Who it goes to, always in sight: a chip each, × takes one off */}
              {pickedIds.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label={`${pickedIds.length} chosen`}>
                  {Object.entries(picked).map(([id, name]) => (
                    <li key={id}>
                      <span
                        className={cx(
                          'inline-flex items-center gap-1 rounded-full py-1 pl-3 pr-1 text-sm font-medium',
                          refusedNow.includes(id) ? 'bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200' : 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200',
                        )}
                      >
                        {name}
                        <button
                          type="button"
                          onClick={() => toggle(id, name, false)}
                          aria-label={`Take ${name} off`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search staff by name" aria-label="Search staff" />
              {/* No scroll box inside the dialog (its last rows hid under the footer, 26 Nov 2026): the first matches only, and a
                  word when there are more, so only the dialog scrolls */}
              <div className="space-y-0.5 rounded-xl border border-slate-200 p-1.5">
                {staff.isPending ? (
                  <p className="p-2 text-xs text-slate-600">Loading staff…</p>
                ) : staff.isError ? (
                  <p className="p-2 text-xs text-rose-700" role="alert">
                    {staff.error.message}
                    <ErrorRef error={staff.error} />
                  </p>
                ) : shownStaff.length === 0 ? (
                  <p className="p-2 text-xs text-slate-600">No one matches “{search.trim()}”.</p>
                ) : (
                  shownStaff.map((s) => {
                      const inBook = !book || s.companies.includes(book);
                      const turnedAway = refusedNow.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={cx(
                            'flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm',
                            inBook ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed text-slate-400',
                            turnedAway && 'bg-rose-50 ring-1 ring-inset ring-rose-200',
                          )}
                        >
                          <input type="checkbox" className={inBook ? 'cursor-pointer' : 'cursor-not-allowed'} disabled={!inBook} checked={inBook && s.id in picked} onChange={(e) => toggle(s.id, s.fullName, e.target.checked)} />
                          <span className="min-w-0 flex-1 break-words">
                            {s.fullName}
                            {!inBook && <span className="block text-xs text-slate-500">Does not work in {book}: cannot receive it here</span>}
                            {inBook && turnedAway && <span className="block text-xs font-medium text-rose-700">No access to {book ?? 'this book'}: take them off to send</span>}
                          </span>
                          <span className="shrink-0 text-xs text-slate-500">{s.role.name}</span>
                        </label>
                      );
                    })
                )}
                {moreStaff > 0 && (
                  <p className="px-2 pb-1 pt-1.5 text-xs text-slate-500">
                    {moreStaff} more{staff.data?.items && staff.data.items.length >= STAFF_PAGE ? ' or so' : ''}: type more of the name to find them.
                  </p>
                )}
              </div>
              {refusedNow.length > 0 && (
                <ErrorBox error={broadcast.error}>
                  <span className="block">
                    {broadcast.error?.message}: {refusedNow.length === 1 ? 'the person marked in red above' : `the ${refusedNow.length} people marked in red above`}.
                  </span>
                  <button type="button" className="mt-1 text-xs font-semibold text-rose-800 underline" onClick={takeOffRefused}>
                    Take {refusedNow.length === 1 ? 'them' : `all ${refusedNow.length}`} off the list
                  </button>
                </ErrorBox>
              )}
            </div>
          )}
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="cursor-pointer" checked={byEmail} onChange={(e) => setByEmail(e.target.checked)} />
          Also by e-mail to their staff address
        </label>
        {problem && (
          <p className="text-xs text-rose-700" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  );
}
