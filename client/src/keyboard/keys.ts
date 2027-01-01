// Every key the app answers, in one place (rule.md, section 4). The key handlers, the help overlay (F1), the printable
// cheat sheet (/help/shortcuts) and the key hints on buttons all read this, so they cannot disagree. Adding, changing or
// removing a key changes this file in the same change. The TallyPrime column is from TallyHelp's "Keyboard Shortcuts in
// TallyPrime" (TallyPrime 7.2); the plan's section 5 says why each key is what it is.

import { ACCESS } from '../auth/access';
import type { Permission } from '../auth/permissions.generated';

export type KeyGroup = 'Everywhere' | 'Moving around' | 'Dates' | 'Vouchers' | 'Dialogs' | 'Menus' | 'Forms' | 'Lists' | 'Screens' | 'Messages';

export interface KeyDef {
  /** How the key is written: `Alt+G`, `Ctrl+F8`, `F3`, `Esc`, `Enter`, `Up`, `?`. The first is the one shown on buttons. */
  keys: readonly string[];
  /** What it does here, in words. */
  does: string;
  /** What the same key does in TallyPrime, where it has a meaning there. */
  tally?: string;
  group: KeyGroup;
  /** Works while typing in a field: all its keys (true), none (false), or only these. */
  inFields: boolean | readonly string[];
  /** A held key repeats it (moving through a list); otherwise holding it acts once. */
  repeat?: boolean;
  /** What the key opens, a plural noun for the no-access message ("You don't have access to supplier payments."). */
  noun?: string;
  /** The key works only for a person this rule lets through (from auth/access.ts: the backend route's permissions). */
  needs?: readonly Permission[];
}

export const KEYS = {
  // Everywhere: the app shell
  // Ctrl+K first, the one shown everywhere: Chrome's Gemini panel takes Alt+G before the page sees it (web walk, 14 Dec 2026).
  // Alt+G stays, Tally's key, for a browser that leaves it free.
  goTo: { keys: ['Ctrl+K', 'Alt+G'], does: 'Go To: find a screen or a command and open it (Alt+G too, where the browser leaves it free: Chrome keeps it for Gemini)', tally: 'Go To', group: 'Everywhere', inFields: true },
  switchTo: { keys: ['Ctrl+G'], does: 'Switch To: the same search, opening in place of this screen', tally: 'Switch To', group: 'Everywhere', inFields: true },
  switchBook: { keys: ['F3'], does: 'Switch book (CTL or FS), for a person with both', tally: 'Switch company', group: 'Everywhere', inFields: true },
  switchGodown: { keys: ['Ctrl+F3'], does: 'Switch godown, on the Godown desk, for a person with more than one', group: 'Everywhere', inFields: true },
  help: { keys: ['F1', 'Ctrl+F1', '?'], does: 'The keys that work on this screen', tally: 'Help', group: 'Everywhere', inFields: ['F1', 'Ctrl+F1'] },
  // Owner, 15 Dec 2026. TallyPrime has no refresh key and uses Alt+R mostly to repeat a narration while entering a voucher; a page
  // that makes a new record has no Refresh, so it takes nothing away there. Ctrl+R stays the browser's, and F5 is Payment.
  refresh: { keys: ['Alt+R'], does: 'Refresh this screen: read its lists and figures again (not while making a new record). In Tally this key repeats a narration', group: 'Everywhere', inFields: true },
  back: { keys: ['Esc'], does: 'Back one screen (anything open, such as a list or a calendar, closes first)', tally: 'Back', group: 'Everywhere', inFields: false },
  closeScreen: { keys: ['Ctrl+Q'], does: 'Close this screen and go to your home screen', tally: 'Quit', group: 'Everywhere', inFields: true },
  messages: { keys: ['Alt+T'], does: 'Move to the newest message; Esc there closes it', group: 'Messages', inFields: true },

  // Moving around: the browser's own keys, which every screen answers (no mouse needed anywhere). Listed, not bound.
  tabMove: { keys: ['Tab', 'Shift+Tab'], does: 'Next and previous button, link, field or row; a blue ring shows where you are', group: 'Moving around', inFields: true },
  skipToMain: { keys: ['Tab', 'Enter'], does: 'The first Tab on a screen shows "Skip to main content"; Enter jumps past the menus to the screen', group: 'Moving around', inFields: false },
  press: { keys: ['Enter', 'Space'], does: 'Press the button or open the link or row you are on; Space ticks a box', group: 'Moving around', inFields: false },
  choose: { keys: ['Up', 'Down', 'PgUp', 'PgDn', 'Home', 'End'], does: 'In an open drop-down list: Up and Down move, PgUp and PgDn eight at a time, Home and End to the first and last (Ctrl+Home and Ctrl+End where it has a search box), a letter jumps, Enter chooses, Esc closes', group: 'Moving around', inFields: true, repeat: true },
  pickByTyping: { keys: ['A–Z', '0–9'], does: 'On a closed drop-down: type the start of an option ("ka" for Kannur, "2025" for a year) to choose it; on one with a search box, a letter opens it with that letter in the search', group: 'Moving around', inFields: true },
  tabsMove: { keys: ['Left', 'Right', 'Up', 'Down', 'Home', 'End'], does: 'In a row of tabs (the Reports tabs): the next, previous, first or last tab, going round at the ends', group: 'Moving around', inFields: false, repeat: true },
  scrollBox: { keys: ['Left', 'Right'], does: 'In a wide table (Tab to its box): scroll sideways; Up and Down scroll a long list', group: 'Moving around', inFields: false, repeat: true },
  moreMenu: { keys: ['Enter'], does: 'On "More" in the menu bar of a narrow screen: the rest of the screens; Esc closes it', group: 'Moving around', inFields: false },
  // The date box (components/DateField.tsx: fieldKey, calendarKey), one line per key, so the sheet reads at a glance
  dateBox: { keys: ['Up', 'Down'], does: 'In a date box: type the date (22 Nov, 22/11/2026, t for today, +3 for three days on) and press Enter or Tab; Up and Down move it a day; Esc puts back what was there', group: 'Dates', inFields: true, repeat: true },
  dateCalendar: { keys: ['Alt+Down'], does: "In a date box: open the calendar (or press the box's calendar button)", group: 'Dates', inFields: true },
  calendarMove: { keys: ['Left', 'Right', 'Up', 'Down'], does: 'In the calendar: a day back or on, a week back or on', group: 'Dates', inFields: false, repeat: true },
  calendarMonth: { keys: ['PgUp', 'PgDn', 'Shift+PgUp', 'Shift+PgDn'], does: 'In the calendar: the month before or after; with Shift, the year', group: 'Dates', inFields: false, repeat: true },
  calendarWeek: { keys: ['Home', 'End'], does: "In the calendar: that week's Monday or Sunday", group: 'Dates', inFields: false },
  calendarPick: { keys: ['Enter', 'Space', 'Esc'], does: 'In the calendar: Enter or Space takes the day; Esc closes it and goes back to the date box', group: 'Dates', inFields: false },

  // Vouchers: each opens its screen for a person with the permission (real/shell.tsx, auth/desks.ts VOUCHER_SCREENS).
  contra: { keys: ['F4'], does: 'Office cash Contra (cash to bank, bank to cash)', tally: 'Contra', group: 'Vouchers', inFields: true, noun: 'Office cash entries', needs: ACCESS.contraVoucher },
  payment: { keys: ['F5'], does: 'Supplier payment', tally: 'Payment', group: 'Vouchers', inFields: true, noun: 'Supplier payments', needs: ACCESS.paymentVoucher },
  receipt: { keys: ['F6'], does: 'Customer receipt (collection)', tally: 'Receipt', group: 'Vouchers', inFields: true, noun: 'Customer receipts', needs: ACCESS.receiptVoucher },
  sales: { keys: ['F8', 'Ctrl+F8'], does: 'New order at the billing counter', tally: 'Sales, Sales Order', group: 'Vouchers', inFields: true, noun: 'Orders', needs: ACCESS.salesVoucher },
  deliveryNote: { keys: ['Alt+F8'], does: 'Dispatch and trips', tally: 'Delivery Note', group: 'Vouchers', inFields: true, noun: 'Trips', needs: ACCESS.deliveryNote },
  purchase: { keys: ['F9'], does: 'Supplier bill entry', tally: 'Purchase', group: 'Vouchers', inFields: true, noun: 'Supplier bills', needs: ACCESS.purchaseVoucher },
  purchaseOrder: { keys: ['Ctrl+F9'], does: 'New purchase order', tally: 'Purchase Order', group: 'Vouchers', inFields: true, noun: 'Purchase orders', needs: ACCESS.purchaseOrderVoucher },
  receiptNote: { keys: ['Alt+F9'], does: 'Goods arrival (GRN)', tally: 'Receipt Note', group: 'Vouchers', inFields: true, noun: 'Goods arrivals', needs: ACCESS.receiptNote },
  creditNote: { keys: ['Alt+F6'], does: 'Credit notes', tally: 'Credit Note', group: 'Vouchers', inFields: true, noun: 'Credit notes', needs: ACCESS.creditNote },
  stock: { keys: ['Alt+F7', 'Ctrl+F7'], does: 'Stock documents and stock take', tally: 'Stock Journal, Physical Stock', group: 'Vouchers', inFields: true, noun: 'Stock documents', needs: ACCESS.stockVoucher },
  allVouchers: { keys: ['F10'], does: 'Every screen you can open, to pick from', tally: 'All vouchers and masters', group: 'Vouchers', inFields: true },

  // Dialogs
  dialogClose: { keys: ['Esc'], does: 'Close the dialog; asks first if it has changes', tally: 'Back', group: 'Dialogs', inFields: true },
  confirmYes: { keys: ['Y', 'Ctrl+A'], does: 'In a confirmation: yes, do it', tally: 'Yes; Accept', group: 'Dialogs', inFields: false },
  // D2-50: a final post and a delete each have their own key, so the habit of Y or Ctrl+A cannot post or delete. Neither is
  // a Tally key in a question (Tally's own delete is Alt+D, then Y); Enter presses only the focused button, which there is Cancel
  confirmFinal: { keys: ['F'], does: 'In the review before a final or Tally-bound post (Cancel has the focus): post it. Y, Ctrl+A and Enter do not', group: 'Dialogs', inFields: false },
  confirmDelete: { keys: ['D'], does: 'In a delete or deactivate question (Cancel has the focus): delete or deactivate it. Y, Ctrl+A and Enter do not', group: 'Dialogs', inFields: false },
  confirmNo: { keys: ['N', 'Esc'], does: 'In a confirmation: no, cancel', tally: 'No', group: 'Dialogs', inFields: false },
  noteNewLine: { keys: ['Shift+Enter'], does: 'In a note: a new line. Enter confirms a required reason; on an optional note or a final step it moves to Cancel instead', group: 'Dialogs', inFields: true },
  // The credit approval's dialog (modules/admin/ApproveCreditDialog.tsx): radio buttons, so the browser's own arrows. Listed, not bound
  approveChoice: {
    keys: ['Up', 'Down', 'Left', 'Right'],
    does: 'Approving a credit hold: move between this bill only, an allowance for today and a standing allowance (the first has the focus); Tab to the amount and the last day; Enter opens the review and F approves from there; Esc cancels, asking first if you typed an amount or a day',
    group: 'Dialogs',
    inFields: false,
    repeat: true,
  },

  // Menus (the profile menu, row actions, the role switch)
  menuOpen: { keys: ['Enter', 'Space', 'Down', 'Up'], does: 'On a menu button: open the menu (Up opens it at the last item)', group: 'Menus', inFields: false },
  menuMove: { keys: ['Up', 'Down', 'Home', 'End'], does: 'Move through the menu; a letter jumps to the next item starting with it; Enter or Space chooses', group: 'Menus', inFields: false, repeat: true },
  menuClose: { keys: ['Esc'], does: 'Close the menu or the notifications panel and go back to its button', group: 'Menus', inFields: false },

  // Forms
  save: { keys: ['Ctrl+A'], does: "Save, in these forms: change password, add or edit a person, a person's roles and books, a leaving, a rejoining, a joining date or an employment period, a role you may edit, a vehicle, its papers, sending it to the workshop and back in service, an item, a customer, a customer's credit terms, a customer's minimum shelf life, a claim tag on a sale, a change to a credit allowance, an e-mail template's draft, its details, an e-mail layout, the e-mail settings and a post's draft (every other form: Tab to its save button and press Enter); in those fields select text with Shift+Home or Shift+End", tally: 'Accept', group: 'Forms', inFields: true },
  nextField: { keys: ['Enter'], does: 'Next field: on a new order line (item, quantity, rate, then the next line), at the billing counter from one note or coin count to the next, and in the sign-in, password and person forms, where Enter on the last field sends the form', tally: 'Next field; accept', group: 'Forms', inFields: true },
  oneLineSave: { keys: ['Enter'], does: "In a one-line form (a customer's e-mail address, a product code, a transfer line): add or save it", tally: 'Accept', group: 'Forms', inFields: true },
  clearField: { keys: ['Esc'], does: 'In a search box or a sign-in field: clear what you typed; in a type-ahead picker, close its list first (in an edit form, Esc asks before discarding)', tally: 'Remove what was typed', group: 'Forms', inFields: true },

  // Lists and tables
  filter: { keys: ['Ctrl+F'], does: "Go to this list's search box (a list without one leaves Ctrl+F to the browser's find)", tally: 'Filter', group: 'Lists', inFields: true },
  /** Web 0.1.0 (support-service contract section 15): a guide's own search, which also covers parts not loaded yet. Not Ctrl+F: that stays the browser's find on a guide. */
  findInGuide: { keys: ['/'], does: 'A post: go to "Search in this post" (Ctrl+F stays the find of the browser)', group: 'Screens', inFields: false },
  create: { keys: ['Alt+C'], does: "Create a new one from this list (a person, a role, a designation, a leaving reason, a vehicle, an item, a customer, an e-mail template, an e-mail layout, a post, a staff group, a tag; on a vehicle's page, a paper)", tally: 'Create a master', group: 'Lists', inFields: true },
  searchToList: { keys: ['Down'], does: 'From the search box of the staff, roles, vehicles and items lists: into the list', group: 'Lists', inFields: true },
  rowMove: { keys: ['Down', 'Up', 'Home', 'End'], does: "Next, previous, first and last row, in the lists you Tab into as one table: staff, roles, vehicles, a vehicle's papers and workshop visits, items, signed-in devices", tally: 'Next and previous line', group: 'Lists', inFields: false, repeat: true },
  rowOpen: { keys: ['Enter', 'Space'], does: 'Open the row: in those lists the highlighted one; in any other table, Tab to the row first', tally: 'Drill down', group: 'Lists', inFields: false },
  pageMove: { keys: ['PgDn', 'PgUp', ']', '['], does: 'Next and previous page of a list with a page bar', tally: 'Next and previous voucher', group: 'Lists', inFields: false },

  // On some screens: keys a screen answers itself (modules/billing/OrderEntry.tsx, modules/scan/ScanReview.tsx,
  // modules/management/charts.tsx)
  orderCustomer: { keys: ['F2', 'Ctrl+K'], does: 'New order: go to the customer search (Ctrl+K here, Go To elsewhere)', group: 'Screens', inFields: true },
  orderSubmit: { keys: ['F4', 'Ctrl+Enter'], does: 'New order: check it and open the review before it goes to inventory (F to send it from there); while changing a submitted order, the same for saving the changes (F4 here; Contra elsewhere)', tally: 'Accept', group: 'Screens', inFields: true },
  scanConfirm: { keys: ['F4', 'Ctrl+Enter'], does: 'Scanned document review: a supplier bill is checked and opens the review before it is entered (F enters it from there); an order becomes a draft in order entry, to review and submit there', tally: 'Accept', group: 'Screens', inFields: true },
  chartRead: { keys: ['Left', 'Right', 'Home', 'End'], does: 'MD dashboard chart (Tab to it): read each day', group: 'Screens', inFields: false, repeat: true },
  chartOpen: { keys: ['Enter'], does: 'MD dashboard chart: open the day you are on', group: 'Screens', inFields: false },
  chartHide: { keys: ['Esc'], does: "MD dashboard chart: hide the day's figures", group: 'Screens', inFields: false },
  // The e-mail template editor (modules/email/TemplateEditor.tsx). TallyPrime has no key for these; none is a browser's
  // or a Tally key (Ctrl+Space is the editors' "suggest" key; Alt+Left and Alt+Right stay the browser's Back and Forward)
  insertValue: { keys: ['Ctrl+Space'], does: 'E-mail template: put a value ({{...}}) where you are typing, chosen from the values the system fills in and the values the caller sends', group: 'Screens', inFields: true },
  blockMove: { keys: ['Alt+Up', 'Alt+Down'], does: 'E-mail template and post editor: move the block you are in up or down (in a template, also a detail row or a table column)', group: 'Screens', inFields: true },
  templatePublish: { keys: ['Ctrl+Enter'], does: 'E-mail template: publish the saved draft as the live version, asking for the change note (for those who publish)', group: 'Screens', inFields: true },
} as const satisfies Record<string, KeyDef>;

export type KeyId = keyof typeof KEYS;

/**
 * Keys the browser keeps for itself on Windows (Chrome and Edge): the page never sees them, so no key here may need one.
 * Alt+G is Chrome's Gemini panel (found 14 Dec 2026: the shown Go To key did nothing, Ctrl+G worked); the rest are the tab,
 * window and full-screen keys. Ctrl+F, Ctrl+G, Ctrl+K, F1 and the F-keys do reach the page first, so the app may answer them.
 */
export const BROWSER_KEEPS: readonly string[] = [
  'Alt+G', 'Ctrl+N', 'Ctrl+T', 'Ctrl+W', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Alt+F4', 'F11',
];

export const GROUP_ORDER: readonly KeyGroup[] = ['Everywhere', 'Moving around', 'Dates', 'Vouchers', 'Lists', 'Forms', 'Dialogs', 'Menus', 'Screens', 'Messages'];

/** The first way to press it, for hints on buttons: "Save Ctrl+A". */
export const keyHint = (id: KeyId) => KEYS[id].keys[0];
