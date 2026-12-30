import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LOG, inputLabResponse, isInputLabPath, logRecord, summarize, visitorFrom,
} from '../worker/src/input-lab.mjs';

const BASE = 'https://attribution.now/t/input/b1-test';
const get = (path = '', init = {}) => inputLabResponse(new Request(`${BASE}${path}`, init));
const post = (over = {}) => JSON.stringify({
  view: '00000000-0000-4000-8000-000000000000', seq: 0, page: 'form', events: [], changes: [], silent: [], ...over,
});

test('the practice site serves its pages, and the form needs a POST', async () => {
  assert.ok(isInputLabPath('/t/input/x/'));
  const home = await (await get('/')).response.text();
  assert.match(home, /href="\/t\/input\/b1-test\/form"/);
  assert.match(home, /not what is typed/);
  assert.match(await (await get('/form')).response.text(), /action="\/t\/input\/b1-test\/done"/);
  assert.equal((await get('/done')).response.status, 405);
  const done = await get('/done', { method: 'POST', body: 'sign=SECRET' });
  const text = await done.response.text();
  assert.match(text, /GP-\d{4}/);
  assert.doesNotMatch(text, /SECRET/);
  assert.equal(done.log, undefined);
  assert.equal((await get('/other')).response.status, 404);
});

test('the log takes recorder posts from the page only', async () => {
  const send = (body, headers = {}) => get('/log', { method: 'POST', body, headers });
  const ok = await send(post(), { origin: 'https://attribution.now' });
  assert.equal(ok.response.status, 204);
  assert.equal(ok.log.run, 'b1-test');
  assert.equal((await send(post(), { origin: 'https://other.example' })).response.status, 403);
  assert.equal((await send('x'.repeat(MAX_LOG + 1))).response.status, 413);
  assert.equal((await send('{}')).response.status, 400);
  assert.equal(logRecord('r', post({ page: 'nope' })), null);
});

test('a random cookie for the practice pages only, set once and logged with the recorder posts', async () => {
  const set = (await get('/')).response.headers.get('set-cookie');
  assert.match(set, /^lab_visitor=[0-9a-f]{12}; Path=\/t\/input\/;/);
  const cookie = set.split(';')[0];
  assert.equal((await get('/form', { headers: { cookie } })).response.headers.get('set-cookie'), null);
  const { log } = await get('/log', { method: 'POST', body: post({ visitor: 'forged' }), headers: { cookie: `a=1; ${cookie}` } });
  assert.equal(JSON.parse(log.body).visitor, visitorFrom(cookie));
  assert.equal(visitorFrom('lab_visitor=<script>'), null);
});

test('the summary separates scripted from real input', () => {
  const rows = (events, silent = []) => [{ page: 'form', body: post({ events, silent }) }];
  const person = summarize(rows([
    { t: 100, type: 'touchstart', on: 'send', ok: 1 }, { t: 100, type: 'pointerdown', on: 'send', ok: 1, by: 'touch' },
    { t: 180, type: 'click', on: 'send', ok: 1, off: [12, -3] },
  ]));
  assert.deepEqual([person.clicks, person.clicks_without_press, person.clicks_dead_centre], ['1 of 1 real', 0, 0]);
  const script = summarize(rows([{ t: 50, type: 'click', on: 'send', ok: 0, off: [0, 0] }], [{ on: 'sign', from: 0, to: 6 }]));
  assert.deepEqual([script.clicks, script.clicks_without_press, script.clicks_dead_centre], ['0 of 1 real', 1, 1]);
  assert.deepEqual(script.set_without_event, ['sign']);
  assert.equal(script.sign_length, 6);
});

test('the reading page carries its code words encoded, a different set per run', async () => {
  const { seeCodes, SPOTS } = await import('../worker/src/input-lab-pages.mjs');
  const codes = seeCodes('r1');
  assert.equal(new Set(Object.values(codes)).size, SPOTS.length);
  assert.notDeepEqual(codes, seeCodes('r2'));
  const html = await (await get('/see')).response.text();
  Object.values(seeCodes('b2-test')).forEach((c) => assert.ok(!html.includes(c)));
});
