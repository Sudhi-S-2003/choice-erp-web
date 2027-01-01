// A released trip's papers, read a few at a time to look through and print together (26 Dec 2026): one kind for every stop, or
// the manifest and every stop's papers. A trip carries up to 40 stops, so a set can be about 120 papers. A paper that fails never
// hides the others: it is named, so nobody drives off thinking the set is whole.
import type { DocumentRef, LoadedPdf } from '../../lib/documentPdf';
import type { NoPaper } from './noPaper';

/** One paper to read. Papers with the same `group` (a stop, or the manifest) show together under one choice of the switch. */
export interface TripPaper {
  group: string;
  /** What the switch says: the invoice number, or "Manifest" */
  label: string;
  customer?: string;
  /** "e-Way Bill" */
  one: string;
  /** The document, or why there is none */
  find: () => Promise<DocumentRef | NoPaper>;
}

export interface PaperGroup {
  group: string;
  label: string;
  customer?: string;
  files: LoadedPdf[];
}

export interface TripSet {
  /** In the order asked for */
  groups: PaperGroup[];
  /** Every group's files, in that order */
  files: LoadedPdf[];
  none: { paper: TripPaper; no: NoPaper }[];
  failed: { paper: TripPaper; error: Error }[];
}

export interface TripSetSteps {
  /** The paper's PDF, or why there is none */
  read: (paper: TripPaper) => Promise<LoadedPdf | NoPaper>;
  /** Told how many papers are done; answers false to stop (the dialog was closed) */
  onPaper?: (done: number) => boolean;
}

/** Papers read together: as many as document-render-service draws at once (its RENDER_LIMITS.inFlight). */
const AT_ONCE = 4;

export const isNoPaper = (got: object): got is NoPaper => 'why' in got;

/** Reads the papers, a few at a time, and answers them in the order asked for, whichever came first. */
export async function readTripSet(papers: readonly TripPaper[], { read, onPaper }: TripSetSteps): Promise<TripSet> {
  const got: (LoadedPdf | NoPaper | Error)[] = [];
  let next = 0;
  let done = 0;
  let open = true;
  const reader = async () => {
    while (open && next < papers.length) {
      const i = next++;
      got[i] = await read(papers[i]).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
      if (onPaper?.(++done) === false) open = false;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, reader));

  const set: TripSet = { groups: [], files: [], none: [], failed: [] };
  if (!open) return set;
  for (const [i, paper] of papers.entries()) {
    const file = got[i];
    if (file instanceof Error) set.failed.push({ paper, error: file });
    else if (isNoPaper(file)) set.none.push({ paper, no: file });
    else {
      set.files.push(file);
      const group = set.groups.find((g) => g.group === paper.group);
      if (group) group.files.push(file);
      else set.groups.push({ group: paper.group, label: paper.label, customer: paper.customer, files: [file] });
    }
  }
  return set;
}
