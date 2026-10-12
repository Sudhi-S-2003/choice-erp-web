/** "Godown 1 (Chackai)" → "Chackai" */
export const shortGodown = (name: string) => /\(([^)]+)\)/.exec(name)?.[1] ?? name;

/** Short unit labels used in tight grid cells. */
export const shortUom = (uom: string) => ({ Pack: 'Pk', Nos: 'Nos', Kg: 'Kg', Tin: 'Tin', Roll: 'Roll' })[uom] ?? uom;
