// Limits for everything the worker writes to D1: rate limits per client and per Cloudflare location,
// and the retention rule for client addresses. Kept free of Workers globals so it runs under node --test.
import { ipInfo, isRumBeacon } from './log.mjs';

/** Days a full client address stays in the hits table. The /24 or /48 prefix is kept. */
export const IP_RETENTION_DAYS = 30;
/** Logged requests per minute and per day (UTC), all clients and locations together. */
export const LOG_CAP = { minute: 600, day: 5000 };
const BATCH = 5000;
const MAX_BATCHES = 20;

/** Rate limit key of a client: the IPv4 address, or the /48 for IPv6 (one client can rotate through a /64). */
export function clientKey(ip) {
  const info = ipInfo(ip);
  return (info.ip_family === 6 ? info.ip_prefix : info.ip) || 'unknown';
}

/**
 * Over the limit, is the request refused? Lab pages, agent endpoints and posts are (429). Ordinary pages,
 * discovery files and RUM beacons are still served, only without a log row, so visitors never notice.
 */
export function refusedWhenLimited(request) {
  if (isRumBeacon(request)) return false;
  const { pathname } = new URL(request.url);
  return request.method === 'POST' || pathname.startsWith('/t/') || pathname.startsWith('/poppy/');
}

/** Is this request within both limits? Without the bindings, or when they fail, everything is allowed. */
export async function withinLimits(env, ip) {
  try {
    if (env.CLIENT_LIMIT && !(await env.CLIENT_LIMIT.limit({ key: clientKey(ip) })).success) return false;
    if (env.TOTAL_LIMIT && !(await env.TOTAL_LIMIT.limit({ key: 'all' })).success) return false;
  } catch (e) {
    console.error('rate limit check failed', e);
  }
  return true;
}

// A full bucket stays full, so an isolate that has seen one stops asking the database.
const full = new Set();

/**
 * Count a request against the hard cap; false when the minute or the day is full. The rate limit bindings
 * count per machine, so many separate connections get past them. This counter is in D1, so it is exact.
 * A full bucket is not written to. When the counter can't be read, logging goes on.
 */
export async function reserveLog(db, now = new Date(), cap = LOG_CAP) {
  if (!db) return true;
  const ts = now.toISOString();
  const buckets = [[ts.slice(0, 16), cap.minute], [ts.slice(0, 10), cap.day]];
  if (buckets.some(([bucket]) => full.has(bucket))) return false;
  try {
    for (const [bucket, max] of buckets) {
      // eslint-disable-next-line no-await-in-loop
      const { meta } = await db.prepare('INSERT INTO log_budget (bucket, n) VALUES (?, 1) '
        + 'ON CONFLICT (bucket) DO UPDATE SET n = n + 1 WHERE n < ?').bind(bucket, max).run();
      if (!meta.changes) {
        if (full.size > 100) full.clear();
        full.add(bucket);
        console.warn('log cap reached', bucket);
        return false;
      }
    }
  } catch (e) {
    console.error('log cap check failed', e);
  }
  return true;
}

/** Remove counters of past days. */
export async function clearOldBudgets(db, now = new Date()) {
  await db.prepare('DELETE FROM log_budget WHERE bucket < ?').bind(now.toISOString().slice(0, 10)).run();
}

/**
 * Remove full client addresses older than IP_RETENTION_DAYS, in batches. Returns the number of rows cleared.
 * What a run doesn't reach (more than BATCH * MAX_BATCHES rows) is cleared by the next one.
 */
export async function clearOldAddresses(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - IP_RETENTION_DAYS * 86400000).toISOString();
  const statement = db.prepare('UPDATE hits SET ip = NULL WHERE hit IN '
    + '(SELECT hit FROM hits WHERE ip IS NOT NULL AND ts < ? LIMIT ?)');
  let cleared = 0;
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const { meta } = await statement.bind(cutoff, BATCH).run();
    cleared += meta.changes;
    if (meta.changes < BATCH) break;
  }
  return cleared;
}
