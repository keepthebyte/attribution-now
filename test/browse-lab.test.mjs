import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  browseLabResponse, confirmation, formShape, pageCode, shop,
} from '../worker/src/browse-lab.mjs';

const req = (p, init) => new Request(`https://attribution.now${p}`, init);
const html = async (p, init) => (await browseLabResponse(req(p, init))).response.text();

test('shop has three kettles with distinct prices, stable per run, different across runs', () => {
  const s = shop('r1');
  assert.equal(s.products.length, 3);
  assert.equal(new Set(s.products.map((p) => p.cents)).size, 3);
  assert.equal(new Set(s.products.map((p) => p.slug)).size, 3);
  assert.deepEqual(shop('r1'), s);
  assert.notDeepEqual(shop('r2').products.map((p) => p.order), s.products.map((p) => p.order));
});

test('home and category carry no prices; product pages do', async () => {
  const s = shop('r1');
  for (const p of ['/t/browse/r1/', '/t/browse/r1', '/t/browse/r1/kettles']) {
    // eslint-disable-next-line no-await-in-loop
    const h = await html(p);
    assert.ok(s.products.every((x) => !h.includes(x.price)), p);
  }
  const k = await html('/t/browse/r1/kettles');
  assert.ok(s.products.every((x) => k.includes(`/t/browse/r1/p/${x.slug}`)));
  const prod = s.products[0];
  const ph = await html(`/t/browse/r1/p/${prod.slug}`);
  assert.ok(ph.includes(prod.price) && ph.includes(prod.order) && ph.includes(pageCode('r1', `p:${prod.slug}`)));
});

test('search lists products without prices', async () => {
  const s = shop('r1');
  const h = await html('/t/browse/r1/search?q=kettle');
  assert.ok(s.products.every((x) => h.includes(x.name) && !h.includes(x.price)));
  assert.ok((await html('/t/browse/r1/search?q=zzz')).includes('No results'));
});

test('form post returns the confirmation code and logs field names and lengths only', async () => {
  const body = new URLSearchParams({ name: 'Ann', email: 'a@b.co', product: 'x', message: 'hello' });
  const { response, form } = await browseLabResponse(req('/t/browse/r1/submit', {
    method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' },
  }));
  assert.ok((await response.text()).includes(confirmation('r1')));
  assert.deepEqual(JSON.parse(form.fields), {
    name: 3, email: 6, product: 1, message: 5,
  });
  assert.ok(!form.fields.includes('Ann') && !form.fields.includes('hello'));
  assert.equal((await browseLabResponse(req('/t/browse/r1/submit'))).response.status, 405);
  assert.deepEqual(formShape([['a', 'xyz']]), { a: 3 });
});

test('js ping is 204; unknown pages 404', async () => {
  assert.equal((await browseLabResponse(req('/t/browse/r1/js?p=home'))).response.status, 204);
  assert.equal((await browseLabResponse(req('/t/browse/r1/p/nope'))).response.status, 404);
  assert.equal((await browseLabResponse(req('/t/browse/BAD_RUN!/'))).response.status, 404);
});
