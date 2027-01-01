// A brand, category, group or unit chosen from inventory's lists (release 0.1.0, M6 and M7), searched on the server as you type:
// the item form, the item filters, a claim's brand, the merge dialog. The list is first asked when the field opens, and the chosen
// one's name stays shown whatever the last search found.
import { useMemo, useState } from 'react';
import type { TaxonKind } from '../api/taxa';
import { useTaxonOptions } from '../hooks/useTaxa';
import { useUnitOptions } from '../hooks/useUnits';
import { moreMatches, SearchSelect, type SearchSelectProps, type SelectOption } from './SearchSelect';

/** One page of a server search, as a field shows it. */
export interface SearchedOptions {
  options: SelectOption[];
  total?: number | null;
  capped?: boolean;
  loading: boolean;
}

export interface MasterFieldProps extends Pick<SearchSelectProps, 'id' | 'ariaLabel' | 'className' | 'placeholder' | 'disabled' | 'invalid' | 'describedBy' | 'autoFocus'> {
  value: string;
  onChange: (id: string) => void;
  /** The chosen one's name, for a value that came with the record (the options hold only the last search's answer). */
  name?: string | null;
  /** The first choice, for none ("All brands", "No brand"); left out where one must be chosen. */
  none?: string;
  /** Left out of the choices (the one being merged). */
  except?: string;
}

/** The field itself, over any server search's answer (the scan desks search document-scan's own lists). */
export function SearchedSelect({ found, onSearch, name, none, except, ...field }: MasterFieldProps & { found: SearchedOptions; onSearch: (text: string) => void }) {
  const { options, total, capped, loading } = found;
  const shown = useMemo<SelectOption[]>(() => [...(none ? [{ value: '', label: none }] : []), ...options.filter((o) => o.value !== except)], [none, options, except]);
  return <SearchSelect {...field} options={shown} search onSearch={onSearch} loading={loading} selectedLabel={name ?? undefined} more={moreMatches(options.length, total, capped)} />;
}

/** A brand, category or group in use. */
export function TaxonPicker({ kind, ...field }: MasterFieldProps & { kind: TaxonKind }) {
  const [text, setText] = useState<string | null>(null);
  const found = useTaxonOptions(kind, text ?? '', text !== null);
  return <SearchedSelect {...field} found={found} onSearch={setText} />;
}

/** A unit in use. */
export function UnitPicker(field: MasterFieldProps) {
  const [text, setText] = useState<string | null>(null);
  const found = useUnitOptions(text ?? '', text !== null);
  return <SearchedSelect {...field} found={found} onSearch={setText} />;
}
