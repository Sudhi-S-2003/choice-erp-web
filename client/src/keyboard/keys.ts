// Every key the app answers, in one place (rule.md, section 4). The key handlers, the help overlay (F1), the printable
// cheat sheet (/help/shortcuts) and the key hints on buttons all read this, so they cannot disagree. Adding, changing or
// removing a key changes this file in the same change. The TallyPrime column is from TallyHelp's "Keyboard Shortcuts in
// TallyPrime" (TallyPrime 7.2); the plan's section 5 says why each key is what it is.

import { ACCESS } from '../auth/access';
import type { Permission } from '../auth/permissions.generated';

export type KeyGroup ='Everywhere' | 'Vouchers' | 'Dialogs' | 'Menus' | 'Forms' | 'Lists' | 'Messages';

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
  /** Not live in Phase 1: what the key will open, a plural noun ("Supplier payments come to the live system in Phase 2"). */
  phase2?: string;
  /** The key works only for a person this rule lets through (from auth/access.ts: the backend route's permissions). */
  needs?: readonly Permission[];
}

export const KEYS = {
  // Everywhere: the app shell
  goTo: { keys: ['Alt+G', 'Ctrl+K'], does: 'Go To: find a screen or a command and open it', tally: 'Go To', group: 'Everywhere', inFields: true },
  switchTo: { keys: ['Ctrl+G'], does: 'Switch To: the same search, opening in place of this screen', tally: 'Switch To', group: 'Everywhere', inFields: true },
  switchBook: { keys: ['F3'], does: 'Switch book (CTL or FS), for a person with both', tally: 'Switch company', group: 'Everywhere', inFields: true },
  help: { keys: ['F1', 'Ctrl+F1', '?'], does: 'The keys that work on this screen', tally: 'Help', group: 'Everywhere', inFields: ['F1', 'Ctrl+F1'] },
  back: { keys: ['Esc'], does: 'Back one screen', tally: 'Back', group: 'Everywhere', inFields: false },
  closeScreen: { keys: ['Ctrl+Q'], does: 'Close this screen and go to your home screen', tally: 'Quit', group: 'Everywhere', inFields: true },
  messages: { keys: ['Alt+T'], does: 'Move to the newest message; Esc there closes it', group: 'Messages', inFields: true },

  // Vouchers: each opens its desk for a person with the permission. None is live in Phase 1.
  contra: { keys: ['F4'], does: 'Office cash Contra (cash to bank, bank to cash)', tally: 'Contra', group: 'Vouchers', inFields: true, phase2: 'Office cash entries', needs: ACCESS.contraVoucher },
  payment: { keys: ['F5'], does: 'Supplier payment', tally: 'Payment', group: 'Vouchers', inFields: true, phase2: 'Supplier payments', needs: ACCESS.paymentVoucher },
  receipt: { keys: ['F6'], does: 'Customer receipt (collection)', tally: 'Receipt', group: 'Vouchers', inFields: true, phase2: 'Customer receipts', needs: ACCESS.receiptVoucher },
  sales: { keys: ['F8', 'Ctrl+F8'], does: 'New order at the billing counter', tally: 'Sales, Sales Order', group: 'Vouchers', inFields: true, phase2: 'Orders', needs: ACCESS.salesVoucher },
  deliveryNote: { keys: ['Alt+F8'], does: 'Dispatch and trips', tally: 'Delivery Note', group: 'Vouchers', inFields: true, phase2: 'Trips', needs: ACCESS.deliveryNote },
  purchase: { keys: ['F9'], does: 'Supplier bill entry', tally: 'Purchase', group: 'Vouchers', inFields: true, phase2: 'Supplier bills', needs: ACCESS.purchaseVoucher },
  purchaseOrder: { keys: ['Ctrl+F9'], does: 'New purchase order', tally: 'Purchase Order', group: 'Vouchers', inFields: true, phase2: 'Purchase orders', needs: ACCESS.purchaseOrderVoucher },
  receiptNote: { keys: ['Alt+F9'], does: 'Goods arrival (GRN)', tally: 'Receipt Note', group: 'Vouchers', inFields: true, phase2: 'Goods arrivals', needs: ACCESS.receiptNote },
  creditNote: { keys: ['Alt+F6'], does: 'Credit notes', tally: 'Credit Note', group: 'Vouchers', inFields: true, phase2: 'Credit notes', needs: ACCESS.creditNote },
  stock: { keys: ['Alt+F7', 'Ctrl+F7'], does: 'Stock documents and stock take', tally: 'Stock Journal, Physical Stock', group: 'Vouchers', inFields: true, phase2: 'Stock documents', needs: ACCESS.stockVoucher },
  allVouchers: { keys: ['F10'], does: 'Every screen you can open, to pick from', tally: 'All vouchers and masters', group: 'Vouchers', inFields: true },

  // Dialogs
  dialogClose: { keys: ['Esc'], does: 'Close the dialog; asks first if it has changes', tally: 'Back', group: 'Dialogs', inFields: true },
  confirmYes: { keys: ['Y', 'Ctrl+A'], does: 'In a confirmation: yes, do it', tally: 'Yes; Accept', group: 'Dialogs', inFields: false },
  confirmNo: { keys: ['N', 'Esc'], does: 'In a confirmation: no, cancel', tally: 'No', group: 'Dialogs', inFields: false },
  noteNewLine: { keys: ['Shift+Enter'], does: 'In a note: a new line (Enter confirms)', group: 'Dialogs', inFields: true },

  // Menus (the profile menu, row actions, the role switch)
  menuOpen: { keys: ['Enter', 'Space', 'Down'], does: 'On a menu button: open the menu', group: 'Menus', inFields: false },
  menuMove: { keys: ['Up', 'Down', 'Home', 'End'], does: 'Move through the menu; a letter jumps to the next item starting with it', group: 'Menus', inFields: false, repeat: true },
  menuClose: { keys: ['Esc'], does: 'Close the menu and go back to its button', group: 'Menus', inFields: false },

  // Forms
  save: { keys: ['Ctrl+A'], does: 'Save this form (in a field, use Shift+Home or Shift+End to select text)', tally: 'Accept', group: 'Forms', inFields: true },
  nextField: { keys: ['Enter'], does: 'Next field; on the last one, save', tally: 'Next field; accept', group: 'Forms', inFields: true },
  clearField: { keys: ['Esc'], does: 'In a search box or a sign-in field: clear what you typed (in an edit form, Esc asks before discarding)', tally: 'Remove what was typed', group: 'Forms', inFields: true },

  // Lists and tables
  filter: { keys: ['Ctrl+F'], does: 'Filter this list', tally: 'Filter', group: 'Lists', inFields: true },
  create: { keys: ['Alt+C'], does: 'Create a new one from this list (a person, a role)', tally: 'Create a master', group: 'Lists', inFields: true },
  rowMove: { keys: ['Down', 'Up'], does: 'Next and previous row', tally: 'Next and previous line', group: 'Lists', inFields: false, repeat: true },
  rowOpen: { keys: ['Enter'], does: 'Open the row', tally: 'Drill down', group: 'Lists', inFields: false },
  rowActions: { keys: ['Alt+Enter'], does: "The row's actions (disable, reset password)", tally: 'Expand', group: 'Lists', inFields: false },
  pageMove: { keys: ['PgDn', 'PgUp'], does: 'Next and previous page', tally: 'Next and previous voucher', group: 'Lists', inFields: false },
} as const satisfies Record<string, KeyDef>;

export type KeyId = keyof typeof KEYS;

export const GROUP_ORDER: readonly KeyGroup[] = ['Everywhere', 'Vouchers', 'Lists', 'Forms', 'Dialogs', 'Menus', 'Messages'];

/** The first way to press it, for hints on buttons: "Save Ctrl+A". */
export const keyHint = (id: KeyId) => KEYS[id].keys[0];
