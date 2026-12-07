import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsLabFacts, jsLabResponse } from '../worker/src/js-lab.mjs';

const get = (p) => jsLabResponse(new URL(`https://attribution.now${p}`));

test('static page carries the facts in HTML', async () => {
  const f = jsLabFacts('r1');
  const html = await get('/t/jslab/static/r1').text();
  assert.ok(html.includes(f.price) && html.includes(f.code));
});

test('js and fetch pages do not carry the facts in HTML', async () => {
  const f = jsLabFacts('r1');
  for (const v of ['js', 'fetch']) {
    // eslint-disable-next-line no-await-in-loop
    const html = await get(`/t/jslab/${v}/r1`).text();
    assert.ok(!html.includes(f.price) && !html.includes(f.code), v);
  }
});

test('data file returns the facts; unknown paths 404', async () => {
  assert.deepEqual(await get('/t/jslab/data/r1.json').json(), jsLabFacts('r1'));
  assert.equal(get('/t/jslab/other/r1').status, 404);
});
