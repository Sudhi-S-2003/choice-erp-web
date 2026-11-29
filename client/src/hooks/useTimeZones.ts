// The session's time zones for a screen (P9; choice-doc plans/DATES-AND-TIME.md section 2): the company's business zone,
// which decides which day a record belongs to, and the person's display zone, which decides how an instant is shown. From
// GET /auth/me; Asia/Kolkata until it is read. A screen that reads them re-renders when the person changes their display
// zone. Code outside React reads the same through lib/time.ts businessZone() and displayZone().
import { useMemo } from 'react';
import { useSession } from '../auth/session';
import { DEFAULT_BUSINESS_ZONE, isTimeZone } from '../lib/time';

export interface TimeZones {
  businessZone: string;
  displayZone: string;
  /** The person chose no display zone: times follow the company's (GET /auth/me displayTimeZoneSet false). A zone chosen, even
   *  the company's own, is not following. */
  followsCompany: boolean;
}

export function useTimeZones(): TimeZones {
  const me = useSession((s) => s.me);
  return useMemo(() => {
    const businessZone = isTimeZone(me?.businessTimeZone) ? me.businessTimeZone : DEFAULT_BUSINESS_ZONE;
    const displayZone = isTimeZone(me?.displayTimeZone) ? me.displayTimeZone : businessZone;
    return { businessZone, displayZone, followsCompany: !me?.displayTimeZoneSet };
  }, [me]);
}
