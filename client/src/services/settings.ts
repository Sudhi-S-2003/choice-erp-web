// Blueprint Module M: rules the supervisor can change without a developer.
import { getDb, transact } from './db';
import { audit } from './orders';
import { parse, settingsSchema } from './schemas';

export const getSettings = () => getDb().settings;

export function updateSettings(input: unknown, actorId: string) {
  const body = parse(settingsSchema, input);
  return transact((db) => {
    const before = { ...db.settings };
    Object.assign(db.settings, body);
    const changed = (Object.keys(body) as (keyof typeof body)[]).filter((k) => before[k] !== body[k]);
    if (changed.length) audit(db, actorId, null, 'SETTINGS_CHANGED', changed.map((k) => `${k}: ${before[k]} → ${body[k]}`).join(', '));
    return db.settings;
  });
}
