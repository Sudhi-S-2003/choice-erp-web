// A5: the Tally chip everyone sees on a document (GET /tally/chips). The sync console's own shapes are in
// api/tallyViews.ts.

export interface TallyChipView {
  label: string;
  tone: 'slate' | 'emerald' | 'amber' | 'rose';
}
