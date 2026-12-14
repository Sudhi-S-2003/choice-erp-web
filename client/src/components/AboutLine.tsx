// The about line: the copyright and the version of the web app that runs (APP_VERSION: package.json's, the image's tag; 0.2.0
// part 11). 13 Dec 2026 (owner: "copyright version out box ... best ui"): it left the account menu, which holds actions, for
// quiet footers: the foot of the main screens' sidebar and of a desk's sidebar on a large screen, the foot of My account
// (reachable from the account menu on every desk and every phone), and the sign-in screens, the same line since 15 Dec 2026
// (owner; they left the version out before). Plain small text in normal case: not a heading, not a Tab stop.
import { APP_VERSION } from '../lib/appVersion';
import { businessToday } from '../lib/time';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** "© 2026 Choice ERP · Version 0.2.0"; the year is today's (the business date), never a year written in the code. */
export function aboutText(year: string = businessToday().slice(0, 4)): string {
  return `© ${year} Choice ERP · Version ${APP_VERSION}`;
}

export function AboutLine({ className }: { className?: string }) {
  // slate-500: small text needs 4.5:1 on white
  return <p className={cx('text-xs text-slate-500', className)}>{aboutText()}</p>;
}
