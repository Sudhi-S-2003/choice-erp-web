// P9e (D-T2): the person's display time zone. It changes only how times are shown (with the zone's name when it is not the
// company's), never which day a record belongs to. Saved with PATCH /auth/me/preferences (null follows the company); its answer,
// the zone as auth stored it, goes into the session, so every screen takes it at once. Keys: the list as every dropdown (type to
// search, Enter chooses), then Tab to Save and Enter.
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { TimeZonePreference } from '../../api/auth';
import { accountApi } from '../../api/staff';
import { useSession } from '../../auth/session';
import { SearchSelect, type SelectOption } from '../../components/SearchSelect';
import { Button } from '../../components/ui';
import { useTimeZones } from '../../hooks/useTimeZones';
import { formatInstant, now, nowIso, timeZoneNames, zoneLabel } from '../../lib/time';
import { toast } from '../../store/toast';
import { SettingsCard } from './SettingsCard';

/**
 * The display time zone's choices: "Company time zone" first (it follows the company: the value '' sends null), then every
 * IANA zone the browser knows, each with its name at `at` ("Asia/Dubai", hint "GMT+4"), so typing "dubai" or "gmt+4" finds it.
 */
export function displayZoneOptions(businessZone: string, names: readonly string[], at: Date = now()): SelectOption[] {
  return [
    { value: '', label: `Company time zone (${businessZone})`, hint: zoneLabel(businessZone, at) },
    ...names.map((zone) => ({ value: zone, label: zone.replace(/_/g, ' '), hint: zoneLabel(zone, at) })),
  ];
}

/**
 * What the setting shows as saved: "Company time zone" ('') when the person chose none (displayTimeZoneSet false), else the
 * zone they chose, even the company's own, spelt as auth stored it (Temporal's spelling: `America/New_York`).
 */
export const savedDisplayZone = (p: Pick<TimeZonePreference, 'displayTimeZone' | 'displayTimeZoneSet'>) => (p.displayTimeZoneSet ? p.displayTimeZone : '');

export function DisplayTimeZone() {
  const { businessZone, displayZone, followsCompany } = useTimeZones();
  const takePreference = useSession((s) => s.setTimeZonePreference);
  const saved = savedDisplayZone({ displayTimeZone: displayZone, displayTimeZoneSet: !followsCompany });
  const [choice, setChoice] = useState<string | null>(null);
  const value = choice ?? saved;
  const options = useMemo(() => displayZoneOptions(businessZone, timeZoneNames()), [businessZone]);
  const save = useMutation({
    mutationFn: (zone: string) => accountApi.setDisplayTimeZone(zone || null),
    // The answer is the truth: the zone as auth stored it (`america/new_york` comes back `America/New_York`), or none
    onSuccess: (p) => {
      takePreference(p);
      setChoice(null);
      toast.success(p.displayTimeZoneSet ? `Times now show in ${p.displayTimeZone}.` : `Times now show in the company's time zone (${p.businessTimeZone}).`);
    },
    onError: (e) => toast.error(e),
  });
  return (
    <SettingsCard title="Time zone">
      {/* One column no wider than the card (13 Dec 2026, UI audit): the dropdown's one-line label must not set its least width */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 px-5 py-4">
        <div>
          <label htmlFor="display-time-zone" className="label">
            Show times in
          </label>
          {/* A saved name the list spells otherwise still shows as it was stored */}
          <SearchSelect id="display-time-zone" value={value} onChange={setChoice} options={options} search searchPlaceholder="City, region or GMT offset" selectedLabel={value ? value.replace(/_/g, ' ') : undefined} />
        </div>
        <p className="text-sm text-slate-700" role="status">
          A time now reads <b className="whitespace-nowrap">{formatInstant(nowIso(), value || businessZone, 'dateTime')}</b>
        </p>
        <p className="text-xs text-slate-600">Only how times are shown. The day a bill, receipt or report belongs to stays the company&rsquo;s ({businessZone}).</p>
        {/* Nothing to save until another zone is chosen */}
        {value !== saved && (
          <div className="flex gap-2">
            <Button size="sm" busy={save.isPending} busyLabel="Saving…" onClick={() => save.mutate(value)}>
              Save time zone
            </Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setChoice(null)}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    </SettingsCard>
  );
}
