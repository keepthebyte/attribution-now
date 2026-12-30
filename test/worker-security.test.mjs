import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.mjs';
import { withSecurityHeaders } from '../worker/src/security.mjs';

const get = (path) => worker.fetch(
  new Request(`https://attribution.now${path}`),
  { CANONICAL_HOST: 'attribution.now' },
  { waitUntil: () => {} },
);

test('worker-made responses carry the security headers, redirects too', async () => {
  for (const path of ['/t/browse/r1/', '/t/browse/r1/js', '/t/jslab/data/r1.json', '/.well-known/agent-card.json']) {
    // eslint-disable-next-line no-await-in-loop
    const { headers } = await get(path);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN', path);
    assert.match(headers.get('strict-transport-security'), /^max-age=\d+/, path);
  }
  const www = await worker.fetch(new Request('https://www.attribution.now/tests'), { CANONICAL_HOST: 'attribution.now' }, {});
  assert.equal(www.status, 301);
  assert.equal(www.headers.get('location'), 'https://attribution.now/tests');
  assert.equal(www.headers.get('x-content-type-options'), 'nosniff');
});

test('headers set upstream are kept', () => {
  const res = withSecurityHeaders(new Response(null, {
    status: 304, headers: { 'strict-transport-security': 'max-age=1', 'content-security-policy': "base-uri 'self'" },
  }));
  assert.equal(res.status, 304);
  assert.equal(res.headers.get('strict-transport-security'), 'max-age=1');
  assert.equal(res.headers.get('content-security-policy'), "base-uri 'self'");
});

test('lab pages run only their own script, with a new nonce each time', async () => {
  const seen = new Set();
  for (const path of ['/t/browse/r1/', '/t/browse/r1/', '/t/jslab/js/r1', '/t/jslab/fetch/r1']) {
    // eslint-disable-next-line no-await-in-loop
    const res = await get(path);
    const nonce = res.headers.get('content-security-policy').match(/script-src 'nonce-([^']+)'/)[1];
    // eslint-disable-next-line no-await-in-loop
    const scripts = (await res.text()).match(/<script[^>]*>/g);
    assert.deepEqual(scripts, [`<script nonce="${nonce}">`], path);
    seen.add(nonce);
  }
  assert.equal(seen.size, 4);
});
