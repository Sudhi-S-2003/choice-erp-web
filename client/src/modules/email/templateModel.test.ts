// The template editor's model (P8 phase 3): a version read into forms and written back exactly (a built-in template's
// values untouched, a custom one's declarations without loss), the block forms of the closed catalogue, moving and
// removing, the value picker's two groups, putting a {{...}} at the caret, and where the service's issues go.
import { describe, expect, it } from 'vitest';
import type { ApiContent, ApiVariables } from '../../api/email';
import { isSecurityCategory, SECURITY_CATEGORY, VARIABLE_TYPE_LABEL } from '../../domain/email';
import {
  addableBlocks,
  blockFromRaw,
  blockToRaw,
  bodyOf,
  conditionOptions,
  contentChanges,
  contentFromEditor,
  dataVariables,
  editorFromContent,
  emptyBlock,
  exampleValue,
  fieldId,
  formFromVariable,
  hashText,
  insertAt,
  insertItem,
  issueWhere,
  issuesWithin,
  listExampleProblem,
  moveItem,
  pathCandidates,
  pickerGroups,
  placeholder,
  removeItem,
  sameContent,
  shiftFieldId,
  variableFromForm,
  within,
  type EditorBlock,
} from './templateModel';

/** The invoice copy as the service ships it (engine system-templates/customer.ts, section 5.2 of the plan). */
const INVOICE: ApiContent = {
  subject: 'Invoice {{data.invoiceNo}} for {{data.amount}}',
  preheader: 'Payment: {{data.payment}}. The invoice PDF is attached.',
  header: { text: 'Invoice {{data.invoiceNo}}' },
  blocks: [
    { type: 'text', text: 'Dear {{recipient.name}},\n\nThank you for your business.' },
    {
      type: 'details',
      rows: [
        { label: 'Invoice', value: '{{data.invoiceNo}}' },
        { label: 'Order', value: '{{data.orderNo}}', if: 'data.orderNo' },
        { label: 'Amount', value: '{{data.amount}}', emphasis: true },
      ],
    },
    { type: 'note', text: 'Pay by the due date.', tone: 'warning', if: 'data.dueDate' },
    { type: 'button', label: 'Open', url: 'https://erp.example.com/x' },
    { type: 'table', source: 'data.bills', columns: [{ label: 'Bill', field: 'billNo' }, { label: 'Amount', field: 'amount', align: 'right', format: 'inr' }], total: { label: 'Total', value: '{{data.total}}' }, maxRows: 20 },
    { type: 'divider' },
  ],
  footer: null,
  variables: [
    { name: 'invoiceNo', type: 'text', required: true, label: 'Invoice number', maxLength: 40, example: 'CW-05696/26-27' },
    { name: 'amount', type: 'money', required: true, label: 'Invoice total', example: '10540.00' },
    { name: 'payment', type: 'choice', required: true, label: 'When payment is due', example: 'DUE', options: [{ value: 'DUE', label: 'Due by {{data.dueDate}}' }, { value: 'PAID', label: 'Paid' }] },
    { name: 'dueDate', type: 'date', required: false, label: 'Due date', example: '2026-10-16' },
    { name: 'orderNo', type: 'text', required: false, label: 'Order number', example: 'ORD-1' },
    { name: 'bills', type: 'list', required: false, label: 'Bills', example: [{ billNo: 'CW-1', amount: '120.00' }], item: [{ name: 'billNo', type: 'text', label: 'Bill', required: true }, { name: 'amount', type: 'money', label: 'Amount', required: true }] },
    { name: 'total', type: 'money', required: false, label: 'Total', example: '120.00' },
    { name: 'urgent', type: 'boolean', required: false, label: 'Urgent', example: false },
  ],
};

describe('a version read into the forms and back', () => {
  it('writes a built-in template back exactly as it came: its values untouched, its blocks with the same keys', () => {
    const state = editorFromContent(INVOICE, 'SYSTEM');
    expect(state.variables.kind).toBe('fixed');
    const back = contentFromEditor(state);
    expect(back.variables).toBe(INVOICE.variables);
    expect(back).toEqual(bodyOf(INVOICE));
    expect(sameContent(back, contentFromEditor(editorFromContent(INVOICE, 'SYSTEM')))).toBe(true);
  });

  it('a custom template’s declarations go back without loss', () => {
    const state = editorFromContent(INVOICE, 'CUSTOM');
    expect(state.variables.kind).toBe('custom');
    expect(contentFromEditor(state).variables).toEqual(INVOICE.variables);
  });

  it('an empty optional part goes as null, never ""', () => {
    const state = editorFromContent({ ...INVOICE, preheader: '', header: null }, 'SYSTEM');
    state.footer = '   ';
    const c = contentFromEditor(state);
    expect(c.preheader).toBeNull();
    expect(c.header).toBeNull();
    expect(c.footer).toBeNull();
  });
});

describe('the block forms (the closed catalogue)', () => {
  it('a new block is empty and keeps only the catalogue’s keys, each optional one only with something in it', () => {
    expect(blockToRaw(emptyBlock('text'))).toEqual({ type: 'text', text: '' });
    expect(blockToRaw(emptyBlock('note'))).toEqual({ type: 'note', text: '' });
    expect(blockToRaw(emptyBlock('details'))).toEqual({ type: 'details', rows: [{ label: '', value: '' }] });
    expect(blockToRaw(emptyBlock('table'))).toEqual({ type: 'table', source: '', columns: [{ label: '', field: '' }] });
    expect(blockToRaw(emptyBlock('button'))).toEqual({ type: 'button', label: '', url: '' });
    expect(blockToRaw(emptyBlock('code'))).toEqual({ type: 'code', value: '' });
    expect(blockToRaw(emptyBlock('divider'))).toEqual({ type: 'divider' });
  });

  it('reads each block’s fields and writes them back as stored', () => {
    for (const raw of INVOICE.blocks) expect(blockToRaw(blockFromRaw(raw))).toEqual(raw);
  });

  it('a condition, a bold row, a warning, a total and the most rows go as the service takes them', () => {
    const table = blockFromRaw({ type: 'table', source: 'data.bills', columns: [{ label: 'Bill', field: 'billNo' }] }) as Extract<EditorBlock, { type: 'table' }>;
    expect(blockToRaw({ ...table, if: ' data.bills ', maxRows: '25', total: { label: '', value: '' } })).toEqual({ type: 'table', if: 'data.bills', source: 'data.bills', columns: [{ label: 'Bill', field: 'billNo' }], maxRows: 25 });
    // Something that is not a whole number goes as typed, for the service to name
    expect(blockToRaw({ ...table, maxRows: 'many' })).toMatchObject({ maxRows: 'many' });
    const note = blockFromRaw({ type: 'note', text: 'x' }) as Extract<EditorBlock, { type: 'note' }>;
    expect(blockToRaw({ ...note, tone: 'warning' })).toEqual({ type: 'note', text: 'x', tone: 'warning' });
  });

  it('a type the catalogue does not have reads as a text block (the service lists it)', () => {
    expect(blockFromRaw({ type: 'html', text: '<b>x</b>' }).type).toBe('text');
  });

  it('offers a code block only in a security template, which is never edited here', () => {
    expect(addableBlocks('TRANSACTIONAL')).not.toContain('code');
    expect(addableBlocks('BROADCAST')).toEqual(['text', 'details', 'table', 'button', 'note', 'divider']);
    expect(addableBlocks('SECURITY')).toContain('code');
    // The category is asked through the e-mail domain's helper, never compared on a screen
    expect(isSecurityCategory(SECURITY_CATEGORY)).toBe(true);
    expect(isSecurityCategory('TRANSACTIONAL')).toBe(false);
    expect(isSecurityCategory(null)).toBe(false);
  });

  it('moves, removes and inserts in a list, never past its ends', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
    expect(removeItem(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    expect(insertItem(['a', 'c'], 1, 'b')).toEqual(['a', 'b', 'c']);
    expect(insertItem(['a'], 9, 'b')).toEqual(['a', 'b']);
  });
});

describe('a custom template’s values', () => {
  it('reads each declaration into a form and back', () => {
    for (const v of INVOICE.variables) expect(variableFromForm(formFromVariable(v))).toEqual(v);
  });

  it('a constraint goes only on the types it means something for', () => {
    const f = formFromVariable({ name: 'days', type: 'number', required: true, label: 'Days', example: 15 });
    expect(variableFromForm({ ...f, maxLength: '20', min: '1', max: '365', integer: true, format: 'days' })).toEqual({ name: 'days', type: 'number', required: true, label: 'Days', example: 15, format: 'days', min: 1, max: 365, integer: true });
    expect(variableFromForm({ ...f, type: 'text', integer: true, min: '1', format: 'days' })).toEqual({ name: 'days', type: 'text', required: true, label: 'Days', example: '15' });
  });

  it('reads an example by its type: a figure, true or false, a list’s rows, money as typed', () => {
    expect(exampleValue('number', '15')).toBe(15);
    expect(exampleValue('percent', '75.5')).toBe(75.5);
    expect(exampleValue('number', 'fifteen')).toBe('fifteen');
    expect(exampleValue('money', '10540.00')).toBe('10540.00');
    expect(exampleValue('boolean', 'true')).toBe(true);
    expect(exampleValue('list', '[{"billNo":"CW-1"}]')).toEqual([{ billNo: 'CW-1' }]);
    expect(exampleValue('text', '   ')).toBeUndefined();
    expect(listExampleProblem('[{"billNo":"CW-1"}]')).toBeNull();
    expect(listExampleProblem('[1, 2]')).toMatch(/list of objects/);
    expect(listExampleProblem('{oops')).toMatch(/not valid JSON/);
  });

  it('lists the data values for the picker and the conditions', () => {
    const data = dataVariables(editorFromContent(INVOICE, 'SYSTEM').variables);
    expect(data.map((d) => d.name)).toEqual(['invoiceNo', 'amount', 'payment', 'dueDate', 'orderNo', 'bills', 'total', 'urgent']);
    expect(data.find((d) => d.name === 'bills')?.item.map((i) => i.name)).toEqual(['billNo', 'amount']);
  });
});

const CATALOG: ApiVariables = {
  providers: [
    { root: 'company', description: 'The company the e-mail is from', audiences: ['CUSTOMER', 'STAFF'], fields: [{ name: 'name', path: 'company.name', type: 'text', required: true, description: 'Trading name', example: 'Choice Trade Links' }, { name: 'phone', path: 'company.phone', type: 'phone', required: false, description: 'Phone number', example: '0471 2345678' }] },
    { root: 'customer', description: 'The customer the e-mail is about', audiences: ['CUSTOMER'], fields: [{ name: 'code', path: 'customer.code', type: 'text', required: true, description: 'Customer code', example: 'CUST-001' }] },
    { root: 'staff', description: 'The member of staff', audiences: ['STAFF'], fields: [{ name: 'username', path: 'staff.username', type: 'text', required: true, description: 'User name', example: 'divya' }] },
  ],
  dataTypes: [{ type: 'date', formats: ['medium', 'long'] }],
};
const words = (t: string) => VARIABLE_TYPE_LABEL[t as keyof typeof VARIABLE_TYPE_LABEL] ?? t;

describe('the value picker', () => {
  it('groups the system values of the template’s audience and the caller’s values, each with its type', () => {
    const data = dataVariables(editorFromContent(INVOICE, 'SYSTEM').variables);
    const [system, caller] = pickerGroups(CATALOG, 'CUSTOMER', data, '', words);
    expect(system.title).toBe('Filled in by the system');
    expect(system.items.map((i) => i.path)).toEqual(['company.name', 'company.phone', 'customer.code']);
    expect(caller.title).toBe('Sent by the caller (data)');
    // A list goes only in a table, a yes or no only in a condition: neither in a sentence
    expect(caller.items.map((i) => i.path)).not.toContain('data.bills');
    expect(caller.items.map((i) => i.path)).not.toContain('data.urgent');
    expect(caller.items.find((i) => i.path === 'data.amount')?.type).toBe('Amount in rupees');
    const staff = pickerGroups(CATALOG, 'STAFF', [], '', words)[0];
    expect(staff.items.map((i) => i.path)).toEqual(['company.name', 'company.phone', 'staff.username']);
  });

  it('narrows by every word typed, in any order', () => {
    const data = dataVariables(editorFromContent(INVOICE, 'SYSTEM').variables);
    const [system, caller] = pickerGroups(CATALOG, 'CUSTOMER', data, 'number invoice', words);
    expect(system.items).toEqual([]);
    expect(caller.items.map((i) => i.path)).toEqual(['data.invoiceNo']);
  });

  it('puts the placeholder in place of the selection, the caret just after it', () => {
    expect(placeholder('data.invoiceNo')).toBe('{{data.invoiceNo}}');
    expect(placeholder('data.dueDate', 'long')).toBe('{{data.dueDate | long}}');
    expect(insertAt('Dear ,', 5, 5, '{{recipient.name}}')).toEqual({ text: 'Dear {{recipient.name}},', caret: 23 });
    expect(insertAt('Invoice XXX', 8, 11, '{{data.invoiceNo}}')).toEqual({ text: 'Invoice {{data.invoiceNo}}', caret: 26 });
    expect(insertAt('Hi', null, null, '{{company.name}}')).toEqual({ text: 'Hi{{company.name}}', caret: 18 });
    expect(insertAt('Hi', 99, 1, 'X')).toEqual({ text: 'HiX', caret: 3 });
  });

  it('offers as conditions every data value and the system values that may be missing', () => {
    const data = dataVariables(editorFromContent(INVOICE, 'SYSTEM').variables);
    const values = conditionOptions(CATALOG, 'CUSTOMER', data).map((o) => o.value);
    expect(values).toContain('data.orderNo');
    expect(values).toContain('company.phone');
    expect(values).not.toContain('company.name');
  });
});

describe('the service’s issues on screen', () => {
  it('each part of the version has an element id, and an issue falls back to its row, its block, its list', () => {
    expect(fieldId('blocks[2].rows[1].value')).toBe('tpl-blocks-2-rows-1-value');
    expect(fieldId('subject')).toBe('tpl-subject');
    expect(fieldId('header.text')).toBe('tpl-header-text');
    expect(pathCandidates('blocks[2].rows[1].value')).toEqual(['blocks[2].rows[1].value', 'blocks[2].rows[1]', 'blocks[2].rows', 'blocks[2]', 'blocks']);
    expect(pathCandidates('header.text')).toEqual(['header.text', 'header']);
  });

  it('an issue of block 1 is not one of block 10', () => {
    expect(within('blocks[1].text', 'blocks[1]')).toBe(true);
    expect(within('blocks[10].text', 'blocks[1]')).toBe(false);
    const issues = [
      { path: 'blocks[1].text', rule: 'UNKNOWN_VARIABLE', message: 'x' },
      { path: 'blocks[10]', rule: 'SHAPE', message: 'y' },
    ];
    expect(issuesWithin(issues, 'blocks[1]')).toHaveLength(1);
  });

  it('says where an issue is in words', () => {
    const state = editorFromContent(INVOICE, 'SYSTEM');
    expect(issueWhere('subject', state)).toBe('Subject');
    expect(issueWhere('preheader', state)).toBe('Preview line');
    expect(issueWhere('blocks[1].rows[2].value', state)).toBe('Block 2 (Details panel), row 3, value');
    expect(issueWhere('blocks[4].columns[0].format', state)).toBe('Block 5 (Table), column 1, format');
    expect(issueWhere('variables[2].options[1].label', state)).toBe('Value data.payment, option 2, label');
  });

  it('keeps a field’s id when its block or row moves; leaves other ids alone', () => {
    expect(shiftFieldId('tpl-blocks-2-rows-1-label', 'tpl-blocks-2', 'tpl-blocks-1')).toBe('tpl-blocks-1-rows-1-label');
    expect(shiftFieldId('tpl-blocks-2', 'tpl-blocks-2', 'tpl-blocks-3')).toBe('tpl-blocks-3');
    expect(shiftFieldId('tpl-blocks-20-text', 'tpl-blocks-2', 'tpl-blocks-1')).toBe('tpl-blocks-20-text');
    expect(shiftFieldId('tpl-blocks-1-rows-0-value', 'tpl-blocks-1-rows-0', 'tpl-blocks-1-rows-1')).toBe('tpl-blocks-1-rows-1-value');
  });

  it('stamps content the same way each time, and says what changed between two versions', () => {
    const a = bodyOf(INVOICE);
    expect(hashText(JSON.stringify(a))).toBe(hashText(JSON.stringify(bodyOf(INVOICE))));
    expect(hashText('a')).not.toBe(hashText('b'));
    const b = { ...a, subject: 'New subject', blocks: [...a.blocks.slice(0, 2), { type: 'text', text: 'Changed' }, ...a.blocks.slice(3)], variables: [...a.variables, { name: 'extra', type: 'text', required: false, label: 'Extra', example: 'x' }] };
    expect(contentChanges(a, b)).toEqual(['Subject', 'Block 3 changed', 'Values added: extra']);
    expect(contentChanges(a, a)).toEqual([]);
  });
});
