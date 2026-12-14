# Rules for choice-erp-web

Every change to this app follows these rules. A change that breaks one is not finished, however well it works otherwise.

## 1. Permissions inside, roles outside

The system is permission-based inside and shows roles outside.

- **A permission** is one thing a person may do: `order:create`, `inventory:stock_read`, `admin:users:manage`. The backend's list is the only list (auth-staff-service, `SYSTEM_PERMISSIONS`).
- **A role** is a named group of permissions: "Billing counter", "Godown", "Supervisor". People see role names. A supervisor can make new roles and change what any role holds, so a role name means nothing to the code.
- **Every screen, menu item, button, tab and key checks a permission, never a role name.** There is no `role === 'BILLING'` anywhere, and no map keyed on role codes.
- **The rule is the backend's own, from one file.** `src/auth/access.ts` is the only place the app decides who may open a screen, use a button or press a key, and each of its rules is the permission list of the backend route that screen or action calls. Those lists come from `src/auth/routes.generated.ts`, made from the services' controllers by `npm run sync-routes`, so a route that changes in the backend fails the type check here. Screens use `allows(held, ACCESS.x)` (`src/auth/can.ts`) or `useAllows()` (`src/auth/useAccess.ts`); no screen writes a permission code of its own. The demo keeps its own choices in one file too, `src/data/demoAccess.ts`.
- **Separation of duties: held by name.** Where the backend refuses the supervisor's wildcard for an action that must be done by the person whose duty it is (raising a credit note, counting cash, inspecting goods, the gate check, the staff pickers), the app checks the permission held by name, so `*` does not count there either. When a backend route or its permission changes, run `npm run sync-routes` (and `npm run sync-permissions` for the catalogue) in the same change.
- **Permission codes are never typed by hand.** They come from `src/auth/permissions.generated.ts`, made by `npm run sync-permissions` from the backend's file, so a wrong code does not compile. When the backend adds or renames a permission, run it again in the same change.
- **Every permission the backend declares is declared here**, all of them, whether or not a screen uses it yet: the generated file holds each code with its module, name, action and description, the lookup by code, the modules, and the codes no role may hold. Screens use only what they need.
- **The desks in the real app** (billing, purchase, godown, security, driver, supervisor, MD) open from the main layout's "Desks" group, each in its own layout. All seven run on the live API (`live: true` in `src/real/practiceDesks.ts`, since Stage 7, 17 Nov 2026); a desk not yet live would show "Practice data". Inside them the signed-in person's real permissions decide what shows: the demo's role picker is not used in the real app.
- **The demo follows the same rule.** Its personas are role labels, and what each may do comes from permissions, the backend's own sets for its roles (generated as demo seed data, never typed). A change that alters what a demo persona sees needs the owner's decision first.
- **The API follows it too.** If a screen needs a rule the backend expresses by role name, the backend is fixed to use a permission; the frontend never copies the role-name rule.
- **The supervisor's role holds `*`**, which means every permission, as the backend's guards treat it. `can()` already does.
- **A person's home screen** is the first desk, in the fixed order of `src/auth/desks.ts`, whose permission they hold.
- **Something a person may not do is not shown**, rather than shown and refused. The API refuses it anyway: hiding is for clarity, never the security.

## 2. Keyboard and mouse: both, fully

Every action works from the keyboard alone, and every action also works with a normal mouse and with touch. Neither is second best.

- **Everything by keyboard:** open any screen, find, create, edit, save, cancel, delete, print, export, switch book, switch role, sign out, and every dialog and list. If it can be clicked, it can be reached and done by keyboard.
- **Everything by mouse and touch too:** every key action has a visible control (a button, a menu item, a link) that does the same. Touch targets are at least 48 px on the godown, security and driver screens.
- **Focus is always visible** (never `outline: none` without a stronger replacement), follows the screen's reading order, starts in the first field, and comes back to where it was when a dialog closes. Dialogs keep focus inside until they close.
- **Enter** moves to the next field and, on the last, saves or submits. **Esc** closes a dialog, clears a field, or goes back one step, asking first if something is unsaved. **Tab** and **Shift+Tab** move through fields; **arrows** move through lists, grids and pickers.
- **Before a screen is merged**, do its whole job twice: once with the keyboard only, once with the mouse only.

## 3. Tally keys first

The staff come from TallyPrime, so a key means here what it means there.

- **Where TallyPrime has a key for the action, use that key with Tally's meaning**: `Alt+G` Go To, `Ctrl+A` save, `Alt+C` create a master on the fly, `Ctrl+D` remove a line, `Alt+D` delete the document, `F3` switch company (book), `F8` sales, `F9` purchase, `F5` payment, `F6` receipt, `F4` Contra, `Alt+F9` goods received, `Alt+F6` credit note, `Ctrl+F` filter, `Alt+P` / `Ctrl+P` print, `Alt+E` / `Ctrl+E` export. The reference is TallyHelp's [Keyboard Shortcuts in TallyPrime](https://help.tallysolutions.com/keyboard-shortcuts-tally-prime/).
- **Where TallyPrime has no key for the action, choose another key**, one that does not clash with a Tally key or with the browser. One exception, the owner's choice (15 Dec 2026): `Alt+R` refreshes the screen, though Tally uses it to repeat a narration.
- **Never take a key the browser or the system keeps:** `Ctrl+N`, `Ctrl+T`, `Ctrl+W`, `Ctrl+Tab`, `Ctrl+1` to `Ctrl+9`, `Alt+F4`, `F11`, `F12`. Leave `Ctrl+R` to the browser too, as the way to reload.
- **Where the demo already uses a key** (`F2` customer search and `F4` submit on the order screen), keep it unless the owner decides otherwise.
- A key that opens a screen works only for a person whose permission allows that screen; otherwise it says so ("You don't have access to supplier payments") and stays put.
- **Test every new key** in Chrome and Edge on Windows: if the browser will not give it up, choose another and record why.

## 4. The keyboard cheat sheet is always up to date

- **One key catalogue** (`src/keyboard/keys.ts`, built with the app shell in Stage 2) declares every key: the key, what it does, where it works, its Tally meaning, and the permission it needs. The key handlers, the help overlay (`Shift+?`, `F1`, `Ctrl+F1`), the printable cheat sheet (`/help/shortcuts`) and the key hints on buttons are all built from it, so they cannot disagree.
- **Adding, changing or removing a key changes the catalogue in the same change.** A key that works but is missing from the cheat sheet, or listed but not working, is a bug.
- **Say so when a key changes** in the release notes, so the staff hear it before they find it.

## 5. Look and words

- **The demo's theme, kept exactly:** the colours, fonts and classes in `client/tailwind.config.js` and `client/src/index.css`, and the components in `client/src/components/ui.tsx`. No second component kit, and nothing new without a written reason.
- **No emoji** in the interface. Icons from `lucide-react`, with a text label on anything that changes data.
- **Plain words people use at work:** sentence case, buttons that say what happens ("Save", "Disable account"), the business's own terms (godown, bill, book, trip). Never "token", "401" or other technical words on screen.
- **Errors say what happened and what to do next.** Amounts in Indian format (₹1,24,500.00), dates as the demo writes them (11 Nov 2026).

## 6. One set of shared pieces

Every screen uses the same pieces from `client/src/components/` (exported through `components/ui.tsx`), so everything looks and works alike:

- **`Dialog`** for every dialog. The page behind is inert, focus moves in and comes back, `Esc` closes only the top one, and a form never closes on a stray click.
- **`confirm()`** before anything that cannot be undone. The title names the thing, the message says what happens, and the button says the action ("Disable account", never "Yes"). `Y` or `Ctrl+A` confirm; `N` or `Esc` cancel.
- **`askNote()`** when a reason is needed.
- **`toast`** for the result of an action. A refusal inside a form or dialog shows in that form (`ErrorBox`), not as a toast. A toast is never the only way to do something.
- **`Menu`** for every drop-down: the profile menu, row actions, role switch.
- **`Button busy`** with `useAction()` for every save, so a double click never sends twice. **`SkeletonRows`** while a table loads. **`useUnsavedGuard()`** wherever typing can be lost.
- **Never** `window.confirm`, `alert` or `prompt`, a hand-made overlay, or a second component library. A new shared piece needs a written reason in the plan's section 7 first.

## 7. No needless re-renders

- **Read stores with narrow selectors** that return a value already in the store (`useSession((s) => s.permissions)`), never a new object or array made in the selector: that re-renders on every change, and with `useSyncExternalStore` it can loop for ever.
- **Work out lists once:** `useMemo` for derived lists (screens, desks, filtered rows, columns), `useCallback` for handlers passed to memoised children, and functions that need nothing from the component (a row key) defined outside it.
- **An effect never sets state it depends on** without a guard, and a subscription (an event listener, a store) is added once, with its cleanup.
- **Keys and stores keep the latest handler in a ref** (`useKeys`, `useAction`), so passing a new function each render costs nothing.
- **A query key holds every input of its call**, so changing a filter fetches once, and the previous page stays on screen while the next loads.

## 8. Security

- **No token in the browser's reach.** The session is the API's `httpOnly` cookies; the code never stores or sends a token (`credentials: 'include'`).
- **Never log a token, a password or a person's details.** The lint refuses `console.log`.
- **Nothing secret in `VITE_` variables or `/config.json`:** both are visible to anyone who opens the app.
- **One person per browser.** Never keep a second person's tokens to switch between people; that waits for an auth-service change (the plan's section 8).

## 9. Build and hosting

- **One workflow:** pushing a tag builds the image and publishes it to GitHub Container Registry (`.github/workflows/publish-image.yml`), as each backend service does. No `latest`: each release is an exact version.
- **The Dockerfile builds as a non-root user and runs the lint, the tests, the type check and the build** before any image exists.
- **The image ships only what serves the app:** `FROM scratch`, the static-web-server binary (pinned by version and digest), the built files (with the demo's sample scans, which the desks' practice data uses until Phase 2) and `sws.toml`. No shell, no package manager, no Node, no source. It runs as a numeric non-root user (65532), on port 8080, with nothing it needs to write, so the root file system can be read-only. Add nothing to it without a reason written in the Dockerfile.
- **The same image runs everywhere.** Where the API is differs per environment: the Kubernetes Deployment mounts its own `config.json` over the built one. The Content-Security-Policy and cache rules are in `sws.toml`.
- **Hosted on Kubernetes** through the deploy repository, like the services: staging from `main`, production from the `production` branch.
- **Tests run in that build, not on a developer's machine.** Locally: `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run dev` to work against staging.
