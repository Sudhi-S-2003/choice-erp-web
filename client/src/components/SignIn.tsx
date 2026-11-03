// A1: sign-in — one tile per company (Tally CHOICE TRADE LINKS and FOOD SOLUTIONS). Each company is its own
// book; the users and personas are the same in both. Where this checkout has the local real dataset, each tile
// also offers Real data (local); the public site only ever has the demo data.
import { Building2, Database, Loader2, ShieldAlert, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { COMPANY_LABEL, canUseReal, useBook } from '../store/book';
import type { CompanyCode, DataMode } from '../types';
import { BrandMark } from './RoleSwitcherBar';
import { cx } from './ui';

const TILES: { code: CompanyCode; godowns: string; series: string }[] = [
  { code: 'CTL', godowns: 'Main · World Market', series: 'CW · CR · CLU' },
  { code: 'FS', godowns: 'Main', series: 'FW · FR · FLU' },
];

export function SignIn() {
  const { open, loading, error } = useBook();
  const [busy, setBusy] = useState<string | null>(null);

  const go = async (company: CompanyCode, mode: DataMode) => {
    setBusy(`${company}-${mode}`);
    await open(company, mode);
    setBusy(null);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-3xl">
        <div className="mb-8 flex items-center gap-3">
          <BrandMark className="h-10 w-10 text-lg" />
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Choice ERP</h1>
            <p className="text-sm text-slate-500">Choose the company to work in. You can switch from the header at any time.</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {TILES.map((t) => {
            const label = COMPANY_LABEL[t.code];
            const real = canUseReal(t.code);
            return (
              <section key={t.code} className="card tint-order flex flex-col p-5" aria-label={label.name}>
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 ring-1 ring-inset ring-order-200">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-label-sm font-semibold uppercase tracking-wider text-slate-500">{label.short}</div>
                    <h2 className="text-lg font-bold leading-tight text-slate-900">{label.tally}</h2>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div>
                    <dt className="flex items-center gap-1 text-slate-500">
                      <Warehouse className="h-3.5 w-3.5" /> Godowns
                    </dt>
                    <dd className="font-medium text-slate-800">{t.godowns}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Invoice series</dt>
                    <dd className="font-mono font-medium text-slate-800">{t.series}</dd>
                  </div>
                </dl>
                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void go(t.code, 'demo')}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-60"
                  >
                    {busy === `${t.code}-demo` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />} Demo data
                  </button>
                  {real && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void go(t.code, 'real')}
                      className={cx(
                        'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-rose-700 ring-1 ring-inset ring-rose-300 hover:bg-rose-50',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-60',
                      )}
                    >
                      {busy === `${t.code}-real` ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />} Real data (local)
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 ring-1 ring-inset ring-rose-200">{error}</p>}
        <p className="mt-6 text-xs text-slate-500">
          Each company keeps its own customers, items, suppliers, godowns, numbering and documents. People and roles are shared: pick a desk from the bar at the top
          once you are in.
          {TILES.some((t) => canUseReal(t.code)) && (
            <>
              {' '}
              <b className="text-rose-700">Real data stays on this PC</b>: it is built from the Tally exports, kept out of git and never deployed.
            </>
          )}
        </p>
      </div>
    </main>
  );
}
