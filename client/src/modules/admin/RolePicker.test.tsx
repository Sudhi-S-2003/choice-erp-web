// The searched role picker (29 Nov 2026: the staff screens read every role before): what may be given, what a search offers,
// and the field as drawn, rendered on the server (no DOM) with the signed-in person's permissions set here.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../api/staff';
import { ACCESS } from '../../auth/access';
import { canGive, roleChoices, RolesField } from './RolePicker';
import { StaffListPage } from './StaffListPage';

const session = vi.hoisted(() => ({ state: { me: null, activeCompany: 'CTL' as string | null, permissions: new Set<string>() as ReadonlySet<string> } }));
vi.mock('../../auth/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../auth/session')>();
  const useSession = Object.assign(<T,>(select: (s: typeof session.state) => T) => select(session.state), { getState: () => session.state, subscribe: () => () => undefined });
  return { ...real, useSession };
});
const realError = console.error;
const quiet = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) realError(...args);
});
afterAll(() => quiet.mockRestore());

const holding = (...permissions: string[]) => {
  session.state = { ...session.state, permissions: new Set(permissions) };
};
let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  holding();
});
const render = (el: ReactNode) => renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);

const role = (code: string, permissions: string[], name = code): Role => ({ id: `id-${code}`, code, name, isSystemRole: false, isCustom: true, permissions, active: true });
const BILLING = role('BILLING', ['order:create', 'order:read'], 'Billing counter');
const GODOWN = role('GODOWN', ['inventory:pick_verify'], 'Godown');

describe('canGive', () => {
  it('gives a role only to someone who holds all it holds, or the wildcard', () => {
    expect(canGive(BILLING, new Set(['order:create', 'order:read']))).toBe(true);
    expect(canGive(BILLING, new Set(['order:create']))).toBe(false);
    expect(canGive(BILLING, new Set(['*']))).toBe(true);
    expect(canGive(role('EMPTY', []), new Set())).toBe(true);
  });
});

describe('roleChoices', () => {
  const held = new Set(['order:create', 'order:read']);
  it('leaves out the roles already chosen and greys out one the person may not give, with the reason', () => {
    const out = roleChoices([BILLING, GODOWN], [], held);
    expect(out).toEqual([
      { value: 'BILLING', label: 'Billing counter', hint: 'BILLING', disabled: false },
      { value: 'GODOWN', label: 'Godown', hint: "Holds access you don't have", disabled: true },
    ]);
    expect(roleChoices([BILLING, GODOWN], ['BILLING'], held).map((o) => o.value)).toEqual(['GODOWN']);
  });

  it('lets a role the person already holds be put back, though it could not be given', () => {
    const [godown] = roleChoices([GODOWN], [], held, new Set(['GODOWN']));
    expect(godown.disabled).toBe(false);
  });
});

describe('RolesField', () => {
  it('shows each chosen role as a chip with its name and a remove button, whatever the search found', () => {
    holding(...ACCESS.rolesScreen);
    const html = render(<RolesField chosen={['BILLING', 'GODOWN']} names={new Map([['BILLING', 'Billing counter']])} onAdd={() => undefined} onRemove={() => undefined} />);
    expect(html).toContain('aria-label="Chosen roles"');
    expect(html).toContain('Billing counter');
    expect(html).toContain('aria-label="Remove Billing counter"');
    // A role whose name is not known yet shows its code
    expect(html).toContain('aria-label="Remove GODOWN"');
    expect(html).toContain('Add another role…');
    // The remove button is 48 px under a finger
    expect(html).toContain('[@media(pointer:coarse)]:h-12');
  });

  it('is closed, and says why, to someone who may not read the role list', () => {
    const html = render(<RolesField chosen={[]} names={new Map()} onAdd={() => undefined} onRemove={() => undefined} />);
    expect(html).toContain('Only someone who manages roles can see them');
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).not.toContain('Chosen roles');
  });
});

describe('the staff list’s role filter (29 Nov 2026: one of the bar’s filters, a picker in its actions with a pill of its own before)', () => {
  const staff = (url: string) =>
    render(
      <MemoryRouter initialEntries={[url]}>
        <StaffListPage />
      </MemoryRouter>,
    );

  it('reads "Any role" with no role chosen and asks nothing before it is opened', () => {
    holding(...ACCESS.rolesScreen, ...ACCESS.staffScreen);
    const html = staff('/admin/staff');
    expect(html).toContain('Any role');
    // The search's query is there but not asked: it waits for the filter to open
    const searches = qc.getQueryCache().findAll({ queryKey: ['roles', 'search'] });
    expect(searches.length).toBeGreaterThan(0);
    expect(searches.every((q) => q.isDisabled())).toBe(true);
  });

  it('names a role restored from the address once its record is read, as the bar’s pill', () => {
    holding(...ACCESS.rolesScreen, ...ACCESS.staffScreen);
    qc.setQueryData(['roles', 'one', 'id-BILLING'], { ...BILLING, assignedUsers: [] });
    const html = staff('/admin/staff?role=id-BILLING');
    expect(html).toContain('aria-label="Remove Role: Billing counter"');
    expect(html).toContain('Clear filters');
  });

  it('has no role filter for someone who may not read the roles; a role from a link is a pill to take off', () => {
    holding(...ACCESS.staffScreen);
    const html = staff('/admin/staff?role=id-BILLING');
    expect(html).not.toContain('Any role');
    expect(html).toContain('aria-label="Remove Role: one role"');
  });
});
