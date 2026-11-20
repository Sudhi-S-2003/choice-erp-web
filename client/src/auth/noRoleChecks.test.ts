// The app is permission-based: a role is only a label for a group of permissions and grants nothing by itself
// (rule.md, section 1). Every access check, route guard, menu item, button and conditional view asks about permissions,
// through src/auth. This test reads every source file and fails on the shapes a role check takes, so one cannot slip in.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) {
      if (name !== 'test') sources(file, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(file);
  }
  return out;
}

/** Every line of the app's code, without comments (a comment may talk about roles). */
const lines = sources(SRC).flatMap((file) =>
  readFileSync(file, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((text, i) => ({ where: `${path.relative(SRC, file).replace(/\\/g, '/')}:${i + 1}`, text: text.replace(/(^|[^:'"`])\/\/.*$/, '$1') })),
);

const offenders = (pattern: RegExp) => lines.filter((l) => pattern.test(l.text)).map((l) => `${l.where}  ${l.text.trim()}`);

// Seeded role codes that mean nothing else in this app (DRIVER and MD are also business words: a cash custody kind and
// the Cash to MD tab, so they are caught by the role-value rules below instead)
const ROLE_CODES = 'ADMIN|SUPERVISOR|MANAGEMENT|BILLING|INVENTORY|PURCHASE|SECURITY';

describe('no role checks: permissions are the only source of access', () => {
  it('never compares a role value with a fixed code', () => {
    // A person's role, not an element's ARIA role (`ariaRole === 'alertdialog'` in the dialog is accessibility)
    const roleValue = String.raw`\b(?![aA]ria)[\w.?\]\[]*[rR]ole(?:Code|Name)?\b`;
    const literal = String.raw`['"\`][^'"\`]*['"\`]`;
    expect(offenders(new RegExp(`${roleValue}\\s*(===|!==|==|!=)\\s*${literal}|${literal}\\s*(===|!==|==|!=)\\s*${roleValue}`))).toEqual([]);
  });

  it('never asks whether someone holds a role by its code', () => {
    expect(offenders(/[rR]oles\??\.(includes|some|every|indexOf|find|findIndex)\(\s*['"`]/)).toEqual([]);
  });

  it('never compares anything with a seeded role code', () => {
    expect(offenders(new RegExp(`(===|!==|==|!=)\\s*['"\`](${ROLE_CODES})['"\`]|['"\`](${ROLE_CODES})['"\`]\\s*(===|!==|==|!=)`))).toEqual([]);
  });

  it('never switches on a role', () => {
    expect(offenders(/switch\s*\(\s*[\w.?]*[rR]ole\w*\s*\)/)).toEqual([]);
  });

  it('does not hand screens the raw role code (useActor gives its name, for display only)', () => {
    const actor = readFileSync(path.join(SRC, 'hooks/useActor.ts'), 'utf8');
    const returned = actor.slice(actor.indexOf('return {'));
    expect(returned).not.toMatch(/^\s+role\s*[,:]/m);
  });
});
