// npm run test:zones (P9g; choice-doc plans/DATES-AND-TIME.md section 8): the whole vitest suite under five process time
// zones, so nothing depends on the machine's zone: UTC, India, Los Angeles (daylight saving), Kiritimati (UTC+14) and
// Pago Pago (UTC-11). Each run must pass; the exit code says whether all did. Extra arguments go to vitest.
import { spawnSync } from 'node:child_process';

export const ZONES = ['UTC', 'Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'];

const extra = process.argv.slice(2);
const results = [];
for (const zone of ZONES) {
  console.log(`\n=== vitest with TZ=${zone}`);
  const run = spawnSync('npx', ['vitest', 'run', ...extra], { stdio: 'inherit', env: { ...process.env, TZ: zone }, shell: process.platform === 'win32' });
  results.push({ zone, ok: run.status === 0 });
}
console.log('\n=== test:zones');
for (const r of results) console.log(`${r.ok ? 'passed' : 'FAILED'}  TZ=${r.zone}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
