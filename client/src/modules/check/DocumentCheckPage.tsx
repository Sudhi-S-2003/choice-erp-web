// The public check of a document we issued (0.3.0 part D; choice-doc plans/0.3.0/PDF-SIGNING.md section 6): type the code
// printed on it, scan its QR (which opens /document-checker/<code>), or choose the PDF. No sign-in, and the file stays on the device.
import { useQuery } from '@tanstack/react-query';
import { Ban, CheckCircle2, FileStack, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { checkCode, checkFile, isPdf, type CheckAnswer } from '../../api/documentCheck';
import { isApiError } from '../../api/errors';
import { FileButton } from '../../components/FileButton';
import { Button, cx } from '../../components/ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { formatINR } from '../../lib/format';
import { formatBusinessDate, formatInstant } from '../../lib/time';
import { AuthShell } from '../auth/AuthShell';
import { ErrorBox, TextField } from '../auth/fields';

const INDIA = 'Asia/Kolkata';
type By = 'code' | 'file';

const MARK = {
  GENUINE: { word: 'Valid', icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  CANCELLED: { word: 'Cancelled', icon: Ban, tone: 'bg-rose-50 text-rose-800 ring-rose-200' },
  REPLACED: { word: 'Replaced', icon: FileStack, tone: 'bg-amber-50 text-amber-900 ring-amber-200' },
} as const;

/** The answer in words. "Not found" says only what is known: from the file alone nobody can tell which reason it is. */
export function answerWords({ result, document }: CheckAnswer, by: By): string {
  if (result === 'CANCELLED') return 'We issued this, but it is cancelled.';
  if (result === 'REPLACED') return 'We issued this, but there is a newer one.';
  if (result === 'GENUINE') return by === 'file' ? `This is the original file from ${document!.company}.` : `${document!.company} issued this document.`;
  return by === 'file'
    ? 'This is not our original file. It was changed, saved again by another app, or not made by us. Type the code printed on it to see what we issued, and compare.'
    : 'We did not issue a document with this code. Check the code and try again.';
}

export default function DocumentCheckPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const phone = useMediaQuery('(pointer: coarse)', false);
  const [typed, setTyped] = useState(code);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const byCode = useQuery({ queryKey: ['document-check', code], queryFn: ({ signal }) => checkCode(code, signal), enabled: code !== '' && !file, retry: false, staleTime: 0 });
  const byFile = useQuery({ queryKey: ['document-check-file', file?.name, file?.size, file?.lastModified], queryFn: () => checkFile(file!), enabled: file !== null, retry: false, staleTime: 0, gcTime: 0 });
  const by: By = file ? 'file' : 'code';
  const asked = file ? byFile : byCode;
  // A new problem (no code, not a PDF) takes the place of the answer before it
  const answer = asked.isFetching || problem ? undefined : asked.data;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = typed.trim();
    setFile(null);
    setProblem(next ? null : 'Type the code printed on the document.');
    if (!next) return;
    if (next === code) void byCode.refetch();
    else navigate(`/document-checker/${encodeURIComponent(next)}`);
  };

  const choose = async ([chosen]: File[]) => {
    setFile(null);
    setProblem(null);
    if (!chosen) return;
    if (await isPdf(chosen)) setFile(chosen);
    else setProblem('The selected file must be a PDF.');
  };

  const again = () => {
    setFile(null);
    setTyped('');
    setProblem(null);
    navigate('/document-checker');
  };

  if (answer?.document) return <Slip answer={answer} by={by} onAgain={again} />;
  const error = asked.isFetching || problem ? null : asked.error;
  return (
    <AuthShell title="Check a document" intro="See whether we issued a bill, receipt or order, and whether it still stands.">
      <div className="space-y-5">
        {answer && <Answer>{answerWords(answer, by)}</Answer>}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        {error && <ErrorBox>{isApiError(error) && error.status === 400 ? error.message : 'We could not check it just now. Wait a minute and try again.'}</ErrorBox>}
        <form onSubmit={submit} noValidate className="space-y-4">
          <TextField label="Code printed on the document" value={typed} onChange={setTyped} autoComplete="off" maxLength={40} hint="16 letters and digits, at the foot of every page" />
          <Button type="submit" size="lg" className="w-full" disabled={asked.isFetching}>
            {asked.isFetching && <Loader2 className="h-4 w-4 animate-spin" />}
            Check the code
          </Button>
        </form>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span className="h-px flex-1 bg-slate-200" /> or <span className="h-px flex-1 bg-slate-200" />
        </div>
        <div>
          <FileButton label="Choose the PDF file" accept="application/pdf,.pdf" size="lg" onFiles={(files) => void choose(files)} fileName={file?.name ?? null} buttonClassName="w-full" className="[&>button]:w-full" />
          <p className="mt-2 text-xs text-slate-500">Your file stays on {phone ? 'your phone' : 'this computer'}. Only its fingerprint is checked.</p>
        </div>
      </div>
    </AuthShell>
  );
}

/** What we issued, drawn like a small document. The customer is never named. */
export function Slip({ answer, by, onAgain }: { answer: CheckAnswer; by: By; onAgain: () => void }) {
  const doc = answer.document!;
  const { word, icon: Icon, tone } = MARK[answer.result as keyof typeof MARK];
  return (
    <AuthShell title={by === 'code' ? 'Compare this with your copy' : 'What we issued'}>
      <div className="space-y-5">
        <Answer>{answerWords(answer, by)}</Answer>
        <article className="rounded-xl p-4 ring-1 ring-inset ring-slate-300">
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{doc.company}</p>
              <p className="text-sm text-slate-600">{doc.title}</p>
            </div>
            <span className={cx('inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold ring-1 ring-inset', tone)}>
              <Icon className="h-4 w-4" aria-hidden /> {word}
            </span>
          </header>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-dashed border-slate-300 pt-4 text-sm">
            <Line label="Number">{doc.number}</Line>
            <Line label="Date">{formatBusinessDate(doc.date)}</Line>
            {doc.total !== null && <Line label="Total">{formatINR(doc.total)}</Line>}
            <Line label="Issued">{formatInstant(doc.issuedAt, INDIA)}</Line>
            {answer.at && <Line label={word}>{formatInstant(answer.at, INDIA)}</Line>}
          </dl>
        </article>
        {by === 'code' && answer.result === 'GENUINE' && <p className="text-xs text-slate-500">If any line on your copy differs, it was changed. To check every word, choose the PDF file instead.</p>}
        <Button variant="secondary" size="lg" className="w-full" onClick={onAgain}>
          Check another
        </Button>
      </div>
    </AuthShell>
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-slate-500">{label}</dt>
    <dd className="text-right font-medium tabular-nums text-slate-900 [overflow-wrap:anywhere]">{children}</dd>
  </>
);

/** The answer takes the focus, so a screen reader says it and a phone scrolls to it. */
function Answer({ children }: { children: ReactNode }) {
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => box.current?.focus(), [children]);
  return (
    <p ref={box} tabIndex={-1} role="status" className="font-medium text-slate-900 focus:outline-none">
      {children}
    </p>
  );
}
