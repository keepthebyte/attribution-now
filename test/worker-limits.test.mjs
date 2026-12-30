import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/src/index.mjs';
import {
  clearOldAddresses, clearOldBudgets, clientKey, reserveLog, withinLimits,
} from '../worker/src/limits.mjs';

const ORIGIN = 'https://attribution.now';
const limiter = (max) => {
  const seen = {};
  return { seen, limit: async ({ key }) => { seen[key] = (seen[key] || 0) + 1; return { success: seen[key] <= max }; } };
};
const closed = { limit: async () => ({ success: false }) };

/** Worker environment with a D1 stand-in that counts writes. */
function setup(extra = {}, capFull = false) {
  const writes = [];
  const waits = [];
  const env = {
    CANONICAL_HOST: 'attribution.now',
    HITS: {
      prepare: (sql) => ({
        bind: () => ({
          run: async () => {
            if (sql.includes('log_budget')) return { meta: { changes: capFull ? 0 : 1 } };
            writes.push(sql);
            return { meta: { changes: 1 } };
          },
        }),
      }),
    },
    ...extra,
  };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const send = async (path, init) => {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
    await Promise.all(waits);
    return res;
  };
  return { send, writes };
}

test('clients are told apart by IPv4 address or IPv6 /48', () => {
  assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('2001:db8:1:2::3'), clientKey('2001:db8:1:ffff::9'));
  assert.equal(clientKey(null), 'unknown');
});

test('both limits apply, and a missing or failing limiter never blocks', async () => {
  const env = { CLIENT_LIMIT: limiter(2), TOTAL_LIMIT: limiter(3) };
  assert.equal(await withinLimits(env, '203.0.113.1'), true);
  assert.equal(await withinLimits(env, '203.0.113.1'), true);
  assert.equal(await withinLimits(env, '203.0.113.1'), false);
  assert.equal(await withinLimits(env, '203.0.113.2'), true);
  assert.equal(await withinLimits(env, '203.0.113.3'), false);
  assert.equal(await withinLimits({}, '203.0.113.1'), true);
  assert.equal(await withinLimits({ CLIENT_LIMIT: { limit: async () => { throw new Error('down'); } } }, 'x'), true);
});

test('over the limit, lab pages, agent endpoints and posts get 429 and write nothing', async () => {
  const { send, writes } = setup({ CLIENT_LIMIT: closed });
  for (const [path, init] of [
    ['/t/browse/r1/'], ['/t/jslab/static/r1'], ['/poppy/tasks'], ['/', { method: 'POST', body: '{}' }],
    ['/t/beacon', { method: 'POST', body: '{}' }],
  ]) {
    // eslint-disable-next-line no-await-in-loop
    const res = await send(path, init);
    assert.equal(res.status, 429, path);
    assert.equal(res.headers.get('retry-after'), '60');
  }
  assert.equal(writes.length, 0);
});

test('over the limit, discovery files are still served but not logged', async () => {
  const over = setup({ CLIENT_LIMIT: closed });
  assert.equal((await over.send('/.well-known/agent-card.json')).status, 200);
  assert.equal(over.writes.length, 0);
  const under = setup({ CLIENT_LIMIT: limiter(5) });
  assert.equal((await under.send('/.well-known/agent-card.json')).status, 200);
  assert.equal(under.writes.length, 1);
});

test('a large beacon or form is refused without reading it to the end', async () => {
  const { send, writes } = setup();
  for (const path of ['/t/beacon', '/t/browse/r1/submit']) {
    let sent = 0;
    const body = new ReadableStream({
      pull(c) {
        sent += 1;
        if (sent > 1000) c.close();
        else c.enqueue(new Uint8Array(16384).fill(97));
      },
    });
    // eslint-disable-next-line no-await-in-loop
    assert.equal((await send(path, { method: 'POST', body, duplex: 'half' })).status, 413, path);
    assert.ok(sent < 20, `${path} read ${sent} chunks`);
  }
  assert.ok(!writes.some((sql) => /beacons|browse_forms/.test(sql)));
});

test('a normal beacon is still stored', async () => {
  const { send, writes } = setup();
  const body = JSON.stringify({ hit: '123e4567-e89b-12d3-a456-426614174000', path: '/t/check' });
  assert.equal((await send('/t/beacon', { method: 'POST', body })).status, 204);
  assert.equal(writes.length, 1);
});

/** An in-memory database with all migrations, and a D1-shaped wrapper around it. */
function database() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../worker/migrations/', import.meta.url);
  readdirSync(dir).sort().forEach((f) => db.exec(readFileSync(new URL(f, dir), 'utf8')));
  const d1 = {
    prepare: (sql) => ({ bind: (...v) => ({ run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }) }) }),
  };
  return { db, d1 };
}

test('full addresses are removed after 30 days, the prefix and newer rows stay', async () => {
  const { db, d1 } = database();
  const add = db.prepare("INSERT INTO hits (hit, ts, method, path, query, ip, ip_family, ip_prefix) VALUES (?, ?, 'GET', '/', '', '203.0.113.9', 4, '203.0.113.0/24')");
  for (let i = 0; i < 5001; i += 1) add.run(`old${i}`, '2026-12-12T00:00:00.000Z');
  add.run('new', '2026-12-20T00:00:00.000Z');
  assert.equal(await clearOldAddresses(d1, new Date('2027-01-12T00:00:00Z')), 5001);
  const row = (hit) => ({ ...db.prepare('SELECT ip, ip_prefix FROM hits WHERE hit = ?').get(hit) });
  assert.deepEqual(row('old5000'), { ip: null, ip_prefix: '203.0.113.0/24' });
  assert.deepEqual(row('new'), { ip: '203.0.113.9', ip_prefix: '203.0.113.0/24' });
  assert.equal(await clearOldAddresses(d1, new Date('2027-01-12T00:00:00Z')), 0);
});

test('the hard cap counts per minute and per day, and old counters are removed', async () => {
  const { db, d1 } = database();
  const cap = { minute: 2, day: 3 };
  const at = (t) => reserveLog(d1, new Date(`2030-01-0${t}Z`), cap);
  assert.equal(await at('1T10:00:01'), true);
  assert.equal(await at('1T10:00:02'), true);
  assert.equal(await at('1T10:00:03'), false, 'minute full');
  assert.equal(await at('1T10:01:00'), true, 'next minute');
  assert.equal(await at('1T10:02:00'), false, 'day full');
  assert.equal(await at('2T00:00:00'), true, 'next day');
  assert.equal(db.prepare("SELECT n FROM log_budget WHERE bucket = '2030-01-01'").get().n, 3);
  await clearOldBudgets(d1, new Date('2030-01-02T09:17:00Z'));
  assert.deepEqual(db.prepare('SELECT bucket FROM log_budget ORDER BY bucket').all().map((r) => r.bucket), ['2030-01-02', '2030-01-02T00:00']);
});

test('a failing counter does not stop logging', async () => {
  assert.equal(await reserveLog({ prepare: () => { throw new Error('no such table'); } }, new Date('2031-01-01T00:00:00Z')), true);
});

// last: a full bucket is remembered for the rest of the minute
test('at the hard cap, lab pages are refused and discovery files served, with nothing written', async () => {
  const { send, writes } = setup({}, true);
  assert.equal((await send('/.well-known/agent-card.json')).status, 200);
  assert.equal((await send('/t/browse/r1/')).status, 429);
  assert.equal(writes.length, 0);
});
