// The one way to choose a file, in place of a visible <input type="file">, whose "Choose file / No file chosen" differs in
// every browser. A button in the app's own look opens the system's file chooser; the chosen file's name shows beside it
// with a button that removes it.
//
//   <FileButton label="Choose a CSV file" accept=".csv,text/csv" onFiles={([file]) => void pick(file)} />
//   <FileButton label="Take a photo of the cheque" accept="image/*" capture="environment" size="lg" onFiles={…} />
//
// - `onFiles` gets the chosen files (one unless `multiple`), and an empty list when the person removes them. The same
//   file can be chosen again (after fixing it) and is read again.
// - With a mouse, files can also be dropped on the button and its name; what `accept` does not take is left out, with a
//   short message saying so. Touch screens have no dragging, so there it is the button alone.
// - `fileName` shows a name the screen holds instead (null for none): for a screen that clears it after an upload.
// - The button is `Button` (components/ui.tsx), so `variant`, `size`, `busy` and `busyLabel` work as on any button.
import { Upload, X } from 'lucide-react';
import { useRef, useState, type ComponentProps, type DragEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { andList, countOf } from '../lib/format';
import { Button } from './ui';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const COARSE_POINTER = '(pointer: coarse)';

type ButtonProps = ComponentProps<typeof Button>;

export interface FileButtonProps {
  /** Gets the chosen (or dropped) files; [] when the person removes them. */
  onFiles: (files: File[]) => void;
  /** The button's words ("Choose a CSV file", "Take a photo"). */
  label: ReactNode;
  /** As the file input's: `.csv,text/csv`, `image/*`, `application/pdf`. Dropped files are checked against it too. */
  accept?: string;
  multiple?: boolean;
  /** As the file input's: `environment` opens a phone's back camera. */
  capture?: InputHTMLAttributes<HTMLInputElement>['capture'];
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: ReactNode;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  /** Before the words; Upload by default, null for none. */
  icon?: ReactNode;
  /** The button's id (a <label htmlFor> or a screen's focus target). */
  id?: string;
  /** Show the chosen file's name and the button that removes it (default true). */
  showChosen?: boolean;
  /** The name to show, held by the screen (null for none), instead of the last file chosen here. */
  fileName?: string | null;
  /** Files can be dropped on it with a mouse (default true). */
  droppable?: boolean;
  /** The row's classes (button, name and message). */
  className?: string;
  buttonClassName?: string;
  /** As on Button: 'pause' disables an upload that saves while the desk is offline; 'ok' keeps it usable. */
  offline?: ButtonProps['offline'];
  /** The button takes a dialog's first focus (Dialog looks for `data-autofocus`). */
  autoFocus?: boolean;
}

/** Whether `accept` (`.csv,text/csv`, `image/*`) takes the file, by its name's ending or its type; anything without `accept`. */
export function acceptsFile(file: { name: string; type: string }, accept?: string): boolean {
  const rules = (accept ?? '')
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return rules.some((r) => (r.startsWith('.') ? name.endsWith(r) : r.endsWith('/*') ? type.startsWith(r.slice(0, -1)) : type === r));
}

/** The chosen files in a few words: `prices.csv`; `a.pdf, b.pdf and c.pdf`; `a.pdf, b.pdf and 5 more files`. */
export function chosenText(files: readonly { name: string }[]): string {
  if (files.length <= 3) return andList(files.map((f) => f.name));
  return `${files[0].name}, ${files[1].name} and ${countOf(files.length - 2, 'more file', 'more files')}`;
}

/** What to say about dropped files that were left out (`fitting`: how many `accept` takes); null when none was. */
export function droppedProblem(dropped: number, fitting: number, multiple: boolean): string | null {
  if (dropped === 0 || (fitting === dropped && (multiple || dropped === 1))) return null;
  if (fitting === 0) return dropped === 1 ? 'That kind of file is not taken here.' : 'None of those files is a kind taken here.';
  if (!multiple && fitting > 1) return 'Only one file is taken here: the first that fits was used.';
  return `${countOf(dropped - fitting, 'file')} left out: not a kind taken here.`;
}

export function FileButton({
  onFiles,
  label,
  accept,
  multiple = false,
  capture,
  disabled = false,
  busy = false,
  busyLabel,
  variant = 'secondary',
  size = 'md',
  icon,
  id,
  showChosen = true,
  fileName,
  droppable = true,
  className,
  buttonClassName,
  offline,
  autoFocus = false,
}: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [chosen, setChosen] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const touch = useMediaQuery(COARSE_POINTER, false);
  const canDrop = droppable && !touch && !disabled && !busy;
  const shownName = fileName !== undefined ? fileName : chosen.length ? chosenText(chosen) : null;

  const take = (files: File[]) => {
    setChosen(files);
    onFiles(files);
  };

  const remove = () => {
    setChosen([]);
    setProblem(null);
    onFiles([]);
  };

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!canDrop || !hasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    setDragging(true);
  };
  const dragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!canDrop || !hasFiles(e)) return;
    e.preventDefault(); // allows the drop
    e.dataTransfer.dropEffect = 'copy';
  };
  const dragLeave = () => {
    if (!canDrop) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const drop = (e: DragEvent<HTMLDivElement>) => {
    if (!canDrop || !hasFiles(e)) return;
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    const all = Array.from(e.dataTransfer.files);
    const fit = all.filter((f) => acceptsFile(f, accept));
    const files = multiple ? fit : fit.slice(0, 1);
    setProblem(droppedProblem(all.length, fit.length, multiple));
    if (files.length) take(files);
  };

  return (
    <div
      onDragEnter={dragEnter}
      onDragOver={dragOver}
      onDragLeave={dragLeave}
      onDrop={drop}
      className={cx('flex flex-wrap items-center gap-2 rounded-xl transition-shadow duration-fast ease-standard', dragging && 'ring-2 ring-brand-500/40 ring-offset-2', className)}
    >
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        capture={capture}
        disabled={disabled}
        tabIndex={-1}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Cleared once read, so choosing the same file again (after fixing it) reads it again
          e.target.value = '';
          if (!files.length) return;
          setProblem(null);
          take(files);
        }}
      />
      <Button id={id} variant={variant} size={size} disabled={disabled} busy={busy} busyLabel={busyLabel} offline={offline} data-autofocus={autoFocus || undefined} onClick={() => input.current?.click()} className={buttonClassName}>
        {icon === undefined ? <Upload className="h-4 w-4" aria-hidden /> : icon}
        {label}
      </Button>
      {showChosen && shownName && (
        <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-slate-100 py-0.5 pl-2.5 pr-0.5 text-sm text-slate-700">
          <span className="min-w-0 [overflow-wrap:anywhere]">{shownName}</span>
          <button
            type="button"
            aria-label={`Remove ${shownName}`}
            disabled={disabled || busy}
            onClick={remove}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-fast ease-standard hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:text-slate-300 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </span>
      )}
      {problem && (
        <p role="alert" className="basis-full text-xs text-rose-700">
          {problem}
        </p>
      )}
    </div>
  );
}
