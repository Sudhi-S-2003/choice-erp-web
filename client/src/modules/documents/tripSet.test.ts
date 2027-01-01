// A trip's papers in one preview (26 Dec 2026): every page, in the order asked for, and a paper that fails is named.
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { joinPdfs, type LoadedPdf } from '../../lib/documentPdf';
import { isNoPaper, readTripSet, type TripPaper } from './tripSet';

/** A paper whose pages are `width` wide, so they can be told apart in the joined file; width 0: there is none */
const paper = (group: string, one: string, width: number): TripPaper => ({ group, label: group, one, find: async () => (width ? { path: String(width), docKey: `${group}:${one}` } : { why: 'not needed', due: false }) });
const pdf = async (width: number) => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) doc.addPage([width, 500]);
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const read: Parameters<typeof readTripSet>[1]['read'] = async (p) => {
  const doc = await p.find();
  return isNoPaper(doc) ? doc : { blob: await pdf(Number(doc.path)), fileName: 'x.pdf', offline: false, note: null };
};
const widths = async (files: LoadedPdf[]) => {
  const joined = await joinPdfs(files.map((f) => f.blob), 'All documents, TRIP-1');
  return (await PDFDocument.load(await joined.arrayBuffer())).getPages().map((p) => p.getWidth());
};

describe("a trip's papers in one preview", () => {
  it('gives the manifest and every stop, all pages, in order; each stop also has its own papers together', async () => {
    const set = await readTripSet([paper('Manifest', 'manifest', 100), paper('CW-1', 'tax invoice', 101), paper('CW-1', 'e-Way Bill', 102), paper('CW-2', 'tax invoice', 103)], { read });
    expect(await widths(set.files)).toEqual([100, 100, 101, 101, 102, 102, 103, 103]);
    expect(set.groups.map((g) => [g.label, g.files.length])).toEqual([['Manifest', 1], ['CW-1', 2], ['CW-2', 1]]);
    expect(await widths(set.groups[1].files)).toEqual([101, 101, 102, 102]);
  });

  it('a stop with none is counted, and one that fails is named: the others still show', async () => {
    const set = await readTripSet([paper('CW-1', 'e-Way Bill', 0), paper('CW-2', 'e-Way Bill', 102), paper('CW-3', 'e-Way Bill', 103)], {
      read: async (p) => {
        if (p.label === 'CW-2') throw new Error('Try again');
        return read(p);
      },
    });
    expect(set.none.map(({ paper: p, no }) => [p.label, no.why])).toEqual([['CW-1', 'not needed']]);
    expect(set.failed.map((f) => [f.paper.label, f.error.message])).toEqual([['CW-2', 'Try again']]);
    expect(await widths(set.files)).toEqual([103, 103]);
  });

  it('reads four at a time and keeps the order asked for; closing the dialog stops the reading', async () => {
    const papers = [101, 102, 103, 104, 105, 106].map((w) => paper(`CW-${w}`, 'tax invoice', w));
    let now = 0;
    let most = 0;
    const set = await readTripSet(papers, {
      read: async (p) => {
        most = Math.max(most, ++now);
        await new Promise((r) => setTimeout(r, p.label === 'CW-101' ? 30 : 1));
        now -= 1;
        return read(p);
      },
    });
    expect(most).toBe(4);
    expect(set.groups.map((g) => g.label)).toEqual(papers.map((p) => p.label));
    let asked = 0;
    await readTripSet(papers, { read: (p) => (asked++, read(p)), onPaper: () => false });
    expect(asked).toBe(4);
  });
});
