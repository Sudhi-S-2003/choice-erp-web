// Who did it and what it says, in words, for the order history, the overview's recent activity and the activity log: a service's
// own work carries its technical name, and its lines carry status codes. Pure: no data access.

/** The services that act by themselves, as staff know them; any other service is "System". */
const SERVICE_NAME: Record<string, string> = {
  'compliance-einvoice-service': 'e-Invoice and e-Way Bill',
  'tally-sync-service': 'Tally sync',
};

/** The name to show for work no person did ("svc:tally-sync-service" → "Tally sync"); null for a person's id. */
export function systemActor(id: string | null | undefined): string | null {
  if (!id) return null;
  const service = id.startsWith('svc:') ? id.slice(4) : id;
  if (SERVICE_NAME[service]) return SERVICE_NAME[service];
  return id !== service || id === 'system' || service.endsWith('-service') ? 'System' : null;
}

/** The statutory statuses order-sales writes in a document's line. */
const STATUTORY_WORDS: Record<string, string> = {
  PENDING: 'waiting',
  PENDING_RETRY: 'waiting to be made',
  GENERATED: 'made',
  PART_A: 'made, no vehicle yet',
  ACTIVE: 'active',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
  DEAD_LETTER: 'failed',
  NOT_APPLICABLE: 'not needed',
  NOT_REQUIRED: 'not needed',
};

/** "e-Invoice PENDING_RETRY, e-Way Bill PART_A" → "e-Invoice waiting to be made, e-Way Bill made, no vehicle yet". */
export const auditDetail = (detail: string) => detail.replace(/\b(e-Invoice|e-Way Bill) ([A-Z][A-Z_]+)\b/g, (all, doc: string, code: string) => (STATUTORY_WORDS[code] ? `${doc} ${STATUTORY_WORDS[code]}` : all));
