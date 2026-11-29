// An instant on screen (P9; choice-doc plans/DATES-AND-TIME.md section 7): shown in the person's display zone in one of the
// named styles (lib/time.ts formatInstant: "22 Nov, 3:35 pm", with the year when it is not this year and the zone's name
// when it is not the company's), as a <time> element whose title gives the exact moment in UTC and the zone it is shown in.
//
//   <DateTimeText value={row.createdAt} />            22 Nov, 3:35 pm
//   <DateTimeText value={row.at} style="time" />      3:35 pm
import { useTimeZones } from '../hooks/useTimeZones';
import { formatInstant, toInstant, utcText, type InstantStyle } from '../lib/time';

export function DateTimeText({ value, style = 'dateTime', zone, className }: { value: string | Date | null | undefined; style?: InstantStyle; zone?: string; className?: string }) {
  const { displayZone } = useTimeZones();
  const shown = zone ?? displayZone;
  const instant = toInstant(value);
  if (!instant) return <span className={className}>—</span>;
  return (
    <time dateTime={instant.toISOString()} title={`${utcText(instant)} · shown in ${shown}`} className={className}>
      {formatInstant(instant, shown, style)}
    </time>
  );
}
