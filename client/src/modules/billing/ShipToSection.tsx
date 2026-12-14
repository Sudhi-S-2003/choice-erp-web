// The bill's Ship to (0.2.0 D2-52, D8) on order entry: optional, closed until billing adds one. Every field is a plain input or the
// state list, so it is all by keyboard (Tab through, the list's letter jump) and by touch; the tick is a real checkbox.
import { MapPin, X } from 'lucide-react';
import { Button, Select } from '../../components/ui';
import { Field } from '../../components/Field';
import { GST_STATES, placeOfSupplyLabel } from '../../lib/gstStates';
import { emptyShipTo, shipToProblem, type ShipToDraft } from '../../domain/shipTo';

const STATE_OPTIONS = Object.keys(GST_STATES)
  .sort()
  .map((code) => ({ value: code, label: placeOfSupplyLabel(code) }));

interface Props {
  shipTo: ShipToDraft | null;
  thirdPartyDelivery: boolean;
  /** The place of supply the order will have, from placeOfSupplyFor */
  placeOfSupply: string | null;
  onChange: (patch: { shipTo?: ShipToDraft | null; thirdPartyDelivery?: boolean }) => void;
  disabled?: boolean;
}

export function ShipToSection({ shipTo, thirdPartyDelivery, placeOfSupply, onChange, disabled }: Props) {
  if (!shipTo) {
    return (
      <div>
        <span className="label">Ship to</span>
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onChange({ shipTo: emptyShipTo(), thirdPartyDelivery: false })}>
          <MapPin className="h-4 w-4" /> Add a Ship to
        </Button>
        <p className="mt-1 text-xs text-slate-500">The goods go to the customer's address. Add a Ship to when they go somewhere else.</p>
      </div>
    );
  }
  const set = (patch: Partial<ShipToDraft>) => onChange({ shipTo: { ...shipTo, ...patch } });
  const problem = shipToProblem(shipTo, thirdPartyDelivery);
  return (
    <fieldset disabled={disabled} className="rounded-lg border border-slate-200 p-3">
      <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-slate-700">
        <MapPin className="h-4 w-4" /> Ship to
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input className="input" value={shipTo.name} maxLength={200} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="GSTIN (if registered)">
          <input className="input font-mono uppercase" value={shipTo.gstin} maxLength={15} autoComplete="off" onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Address" wide>
          <input className="input" value={shipTo.address} maxLength={500} autoComplete="off" onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="City or town">
          <input className="input" value={shipTo.city} maxLength={100} autoComplete="off" onChange={(e) => set({ city: e.target.value })} />
        </Field>
        <Field label="Pincode">
          <input className="input tabular-nums" value={shipTo.pincode} inputMode="numeric" maxLength={6} autoComplete="off" onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })} />
        </Field>
        <Field label="State" htmlFor="ship-to-state" wide>
          <Select id="ship-to-state" value={shipTo.stateCode} onChange={(v) => set({ stateCode: v })} options={STATE_OPTIONS} placeholder="Choose the state" disabled={disabled} />
        </Field>
      </div>
      <label className="mt-3 flex min-h-12 cursor-pointer items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={thirdPartyDelivery} onChange={(e) => onChange({ thirdPartyDelivery: e.target.checked })} />
        <span>
          <b>Third party delivery</b>: the goods go to someone else on the customer's instruction, so GST follows the customer's own state, not the Ship to's
        </span>
      </label>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className={problem ? 'text-xs text-amber-700' : 'text-xs text-slate-500'}>
          {problem ?? (placeOfSupply ? `Place of supply ${placeOfSupplyLabel(placeOfSupply)}` : '')}
        </p>
        <Button variant="ghost" size="sm" onClick={() => onChange({ shipTo: null, thirdPartyDelivery: false })}>
          <X className="h-4 w-4" /> Remove the Ship to
        </Button>
      </div>
    </fieldset>
  );
}
