// A1: which company's book this tab works in, and on which data (demo / real, local only). Chosen on the
// sign-in screen's company tiles or the header's company switcher; remembered for the next visit. Each tab
// keeps its own open book (a phone tab can be in FS while a desktop tab is in CTL).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { hasRealData, loadRealBook } from '../data/realBook';
import { openBook } from '../services/db';
import { applyGodownMoves } from '../services/godowns';
import type { CompanyCode, DataMode } from '../types';
import { useDraftOrder } from './draftOrder';

export const COMPANY_LABEL: Record<CompanyCode, { name: string; tally: string; short: string }> = {
  CTL: { name: 'Choice Trade Links', tally: 'CHOICE TRADE LINKS', short: 'CTL' },
  FS: { name: 'Food Solutions', tally: 'FOOD SOLUTIONS', short: 'FS' },
};

interface BookState {
  /** null = signed out: the company tiles show. */
  company: CompanyCode | null;
  mode: DataMode;
  /** A book is loading from storage (or being built from the real dataset). */
  loading: boolean;
  error: string | null;
  open: (company: CompanyCode, mode: DataMode) => Promise<boolean>;
  signOut: () => void;
}

/** Real mode is offered only where this checkout has the local dataset (never on the public site). */
export const canUseReal = (company: CompanyCode) => hasRealData(company);

export const useBook = create<BookState>()(
  persist(
    (set, get) => ({
      company: null,
      mode: 'demo',
      loading: false,
      error: null,
      open: async (company, mode) => {
        const m: DataMode = mode === 'real' && canUseReal(company) ? 'real' : 'demo';
        set({ loading: true, error: null });
        try {
          await openBook({ company, mode: m }, m === 'real' ? () => loadRealBook(company) : undefined);
        } catch (e) {
          set({ loading: false, error: e instanceof Error ? e.message : String(e) });
          return false;
        }
        // Godowns the sister company moved to this one join its book now.
        try {
          applyGodownMoves();
        } catch {
          // offline: added the next time the book opens
        }
        // A draft belongs to the book it was started in.
        if (get().company !== company || get().mode !== m) useDraftOrder.getState().clearForBook();
        set({ company, mode: m, loading: false });
        return true;
      },
      signOut: () => set({ company: null }),
    }),
    { name: 'choice-erp-book-v1', partialize: (s) => ({ company: s.company, mode: s.mode }) },
  ),
);
