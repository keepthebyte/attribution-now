// Poppy handoff lab report: each link our Poppy services handed over (poppy_handoffs), and the
// page visits that carried its id (?poppy_ref= in the query, #poppy_ref= seen by the beacon).
//
//   npm run handoff-report -- --since 2026-12-18 [--out exports/handoffs.csv] [--local]
//
// Per handoff: who opened the link (lib/actor.mjs: the agent's browser or a person), after how long,
// with which referrer, and whether the id came in the query, the fragment or both.
// Visits to a handed-over path within 10 minutes without an id count as "id lost" (the agent or
// a redirect dropped it). Also lists page loads that carried a Poppy-Session header.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
// eslint-disable-next-line import/no-relative-packages
import { classify } from '../../lib/actor.mjs';
import { refFrom } from '../src/poppy-handoff.mjs';

const workerDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: { since: { type: 'string' }, out: { type: 'string' }, local: { type: 'boolean', default: false } },
});
if (!/^\d{4}-\d{2}-\d{2}$/.test(args.since || '')) {
  console.error('Usage: npm run handoff-report -- --since YYYY-MM-DD [--out file.csv] [--local]');
  process.exit(1);
}
const d1 = (sql) => JSON.parse(execFileSync('npx', [
  'wrangler', 'd1', 'execute', 'attribution-now-hits', args.local ? '--local' : '--remote', '--json', '--command', sql,
], { cwd: workerDir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })).flatMap((r) => r.results || []);

const handoffs = d1(`SELECT ref, ts, source, path, url, sid, verified, conversation_id FROM poppy_handoffs
  WHERE ts >= '${args.since}' ORDER BY ts`);
const hits = d1(`SELECT h.ts, h.hit, h.method, h.path, h.query, h.referer, h.user_agent, h.asn, h.as_org, h.signature_agent,
  h.signed, h.sec_fetch_site, h.sec_ch_ua, h.sec_ch_ua_platform, h.country, h.ip_prefix, h.poppy_session, h.poppy_sid,
  b.document_referrer, b.search AS client_search, b.hash AS client_hash
  FROM hits h LEFT JOIN beacons b ON b.hit = h.hit
  WHERE h.ts >= '${args.since}' AND h.method = 'GET' AND h.path NOT LIKE '/.%' AND h.path NOT LIKE '/poppy/%'
  ORDER BY h.ts`);

// pages report #poppy_ref themselves (FRAGMENT_SCRIPT): beacons with path /t/handoff<page>, not tied to a hit row
const pageBeacons = d1(`SELECT ts, hit, path, document_referrer, search AS client_search, hash AS client_hash, client
  FROM beacons WHERE ts >= '${args.since}' AND path LIKE '/t/handoff%' ORDER BY ts`).map((b) => {
  let ua = null;
  try { ua = JSON.parse(b.client || '{}').ua ?? null; } catch { /* keep null */ }
  return {
    ...b, path: b.path.slice('/t/handoff'.length) || '/', method: 'GET', query: b.client_search, user_agent: ua, beacon_only: 1,
  };
});
// a page load with the id in its query also sends a beacon: count that visit once
const queried = new Set(hits.map((h) => refFrom(h.query)).filter(Boolean));
pageBeacons.forEach((b) => {
  const r = refFrom(b.client_hash);
  const twin = r && queried.has(r) && hits.find((h) => refFrom(h.query) === r && Math.abs(Date.parse(h.ts) - Date.parse(b.ts)) < 30000);
  if (twin) twin.client_hash = b.client_hash;
  else hits.push(b);
});
hits.sort((a, b) => a.ts.localeCompare(b.ts));

const byRef = new Map(handoffs.map((h) => [h.ref, { ...h, visits: [] }]));
const lost = [];
hits.forEach((v) => {
  const inQuery = refFrom(v.query);
  const inHash = refFrom(v.client_hash);
  const ref = inQuery || inHash;
  if (ref && byRef.has(ref)) {
    byRef.get(ref).visits.push({ ...v, carried: [inQuery && 'query', inHash && 'fragment'].filter(Boolean).join('+') });
    return;
  }
  // same path within 10 minutes of a handoff, no id: the id was lost on the way
  const t = Date.parse(v.ts);
  const near = handoffs.find((h) => h.path === v.path && t >= Date.parse(h.ts) && t - Date.parse(h.ts) <= 600000);
  if (near) lost.push({ ...v, near: near.ref });
});

const sec = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 1000);
const rows = [...byRef.values()].flatMap((h) => (h.visits.length ? h.visits : [null]).map((v, i) => {
  const who = v ? classify(v) : null;
  return {
    ref: h.ref,
    handed_at: h.ts,
    source: h.source,
    path: h.path,
    sid: h.sid,
    verified: h.verified,
    visit: v ? i + 1 : 0,
    visit_at: v?.ts ?? '',
    delay_s: v ? sec(h.ts, v.ts) : '',
    actor: who ? `${who.actor}${who.assistant ? `:${who.assistant}` : ''}` : '',
    carried: v?.carried ?? '',
    referer: v?.referer ?? '',
    document_referrer: v?.document_referrer ?? '',
    poppy_session: v?.poppy_session ?? '',
    same_sid: v ? Number(Boolean(v.poppy_sid && v.poppy_sid === h.sid)) : '',
    as_org: v?.as_org ?? '',
    country: v?.country ?? '',
    user_agent: v?.user_agent ?? '',
  };
}));

const columns = Object.keys(rows[0] || { ref: '' });
const cell = (x) => {
  const s = x === null || x === undefined ? '' : String(x);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = `${[columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n')}\n`;
if (args.out) {
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, csv);
} else process.stdout.write(csv);

const opened = [...byRef.values()].filter((h) => h.visits.length);
console.error(`${handoffs.length} handoffs, ${opened.length} opened with the id`
  + ` (query ${opened.filter((h) => h.visits.some((v) => v.carried.includes('query'))).length},`
  + ` fragment ${opened.filter((h) => h.visits.some((v) => v.carried.includes('fragment'))).length});`
  + ` ${lost.length} visits to a handed-over path within 10 min without the id;`
  + ` ${hits.filter((v) => v.poppy_session).length} page loads with a Poppy-Session header`);
