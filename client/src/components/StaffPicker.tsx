// A person chosen from the staff, searched on the server (0.2.0 step 2a-2, B3): the field asks for its first page when it opens,
// narrows as you type, and keeps the chosen person's name (read by id) whatever the last search found. `holds` offers only the
// people whose roles grant a permission by name (the inspector, the stock counter); a filter over old records passes
// `includeInactive` so people who have left can still be chosen.
import { useState } from 'react';
import { useNamesById } from '../hooks/useNames';
import { useStaffOptions, type StaffSearch } from '../hooks/useStaffPicker';
import { SearchedSelect, type MasterFieldProps } from './MasterPicker';

export function StaffPicker({ holds, includeInactive, name, value, ...field }: MasterFieldProps & StaffSearch) {
  const [text, setText] = useState<string | null>(null);
  const found = useStaffOptions(text ?? '', { holds, includeInactive }, text !== null);
  const chosen = useNamesById('users', value && !name ? [value] : []);
  return <SearchedSelect {...field} value={value} found={found} onSearch={setText} name={name ?? chosen.get(value)?.fullName ?? null} />;
}
