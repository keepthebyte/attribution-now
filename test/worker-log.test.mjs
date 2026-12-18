import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  beaconRecord, echoJson, hitRecord, insert, isRumBeacon, originPath, poppySid,
} from '../worker/src/log.mjs';

const HIT = '123e4567-e89b-12d3-a456-426614174000';

test('unique test URLs map to the test page', () => {
  assert.equal(originPath('/t/ref-01/openai-chatgpt/web-desktop/inline-citation'), '/t/ref-01');
  assert.equal(originPath('/t/ref-01/'), '/t/ref-01');
  assert.equal(originPath('/t/check'), '/t/check');
  assert.equal(originPath('/t/mrg-01'), '/t/mrg-01');
});

test('hit record keeps the fields we need, incl. the client IP (since Dec 12, 2026)', () => {
  const req = new Request('https://attribution.now/t/mrg-01?a=1&b=2&utm_source=chatgpt.com', {
    headers: {
      referer: 'https://chatgpt.com/', 'user-agent': 'UA', 'sec-fetch-site': 'cross-site', 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9',
    },
  });
  const rec = hitRecord(req, HIT, new Date('2026-10-20T00:00:00Z'));
  assert.equal(rec.referer, 'https://chatgpt.com/');
  assert.equal(rec.query, '?a=1&b=2&utm_source=chatgpt.com');
  assert.equal(rec.ts, '2026-10-20T00:00:00.000Z');
  assert.equal(rec.ip, '203.0.113.9'); assert.equal(rec.ip_family, 4); assert.equal(rec.ip_prefix, '203.0.113.0/24');
});

test('hit record keeps agent signals', () => {
  const req = new Request('https://attribution.now/t/check', {
    headers: {
      'signature-agent': '"https://agent.example"', 'signature-input': 'sig1=("@authority");tag="web-bot-auth"', signature: 'sig1=:abc:', 'sec-ch-ua-platform': '"Linux"',
    },
  });
  Object.defineProperty(req, 'cf', { value: { asn: 32934, asOrganization: 'Facebook' } });
  const rec = hitRecord(req, HIT);
  assert.equal(rec.asn, 32934);
  assert.equal(rec.as_org, 'Facebook');
  assert.equal(rec.signature_agent, '"https://agent.example"');
  assert.equal(rec.signed, 1);
  assert.equal(rec.sec_ch_ua_platform, '"Linux"');
  assert.equal(hitRecord(new Request('https://attribution.now/t/check'), HIT).signed, 0);
});

test('beacon keeps the cloud browser hint and client values as JSON', () => {
  const rec = beaconRecord({
    hit: HIT, path: '/t/check', agent_hint: 'arm-software-gpu', client: { architecture: 'arm', renderer: 'SwiftShader' },
  });
  assert.equal(rec.agent_hint, 'arm-software-gpu');
  assert.deepEqual(JSON.parse(rec.client), { architecture: 'arm', renderer: 'SwiftShader' });
  assert.equal(beaconRecord({ hit: HIT, path: '/t/check', client: 'x' }).client, null);
});

test('only RUM beacon POSTs are logged, not the enhancer script', () => {
  assert.equal(isRumBeacon(new Request('https://attribution.now/.rum/1', { method: 'POST' })), true);
  assert.equal(isRumBeacon(new Request('https://attribution.now/.rum/100', { method: 'POST' })), true);
  assert.equal(isRumBeacon(new Request('https://attribution.now/.rum/@adobe/helix-rum-enhancer@^2/src/index.js')), false);
  assert.equal(isRumBeacon(new Request('https://attribution.now/.rum/1')), false);
});

test('beacon validation', () => {
  assert.equal(beaconRecord({ hit: 'x', path: '/t/check' }), null);
  assert.equal(beaconRecord({ hit: HIT, path: '/elsewhere' }), null);
  const rec = beaconRecord({
    hit: HIT, path: '/t/mrg-02', hash: '#section-2', search: '?utm_source=gemini', document_referrer: 'x'.repeat(5000),
  });
  assert.equal(rec.hash, '#section-2');
  assert.equal(rec.document_referrer.length, 2048);
});

test('echo JSON cannot close the script tag', () => {
  assert.ok(!echoJson({ hit: HIT, referer: '</script><b>', path: '/t/check' }).includes('<'));
});

test('echo JSON carries the Web Bot Auth headers', () => {
  const request = new Request('https://attribution.now/t/check', {
    headers: {
      'signature-agent': '"https://agent.example"',
      'signature-input': 'sig1=("@authority" "signature-agent");created=1;keyid="k";tag="web-bot-auth"',
      signature: 'sig1=:YWJj:',
    },
  });
  const echo = JSON.parse(echoJson(hitRecord(request, HIT), request));
  assert.equal(echo.signature_agent, '"https://agent.example"');
  assert.match(echo.signature_input, /tag="web-bot-auth"/);
  assert.equal(echo.signature, 'sig1=:YWJj:');
  assert.equal(JSON.parse(echoJson(hitRecord(new Request('https://attribution.now/t/check'), HIT))).signature, null);
});

test('insert builds a parameterized statement', () => {
  assert.deepEqual(insert('hits', { a: 1, b: null }), { sql: 'INSERT INTO hits (a, b) VALUES (?, ?)', values: [1, null] });
});

test('ipInfo: family and /48 or /24 prefix', async () => {
  const { ipInfo } = await import('../worker/src/log.mjs');
  assert.deepEqual(ipInfo('2606:54c1:1:7ad::15e:ef'), { ip: '2606:54c1:1:7ad::15e:ef', ip_family: 6, ip_prefix: '2606:54c1:1::/48' });
  assert.deepEqual(ipInfo('2606:54c1::1'), { ip: '2606:54c1::1', ip_family: 6, ip_prefix: '2606:54c1:0::/48' });
  assert.deepEqual(ipInfo('104.28.1.9'), { ip: '104.28.1.9', ip_family: 4, ip_prefix: '104.28.1.0/24' });
  assert.deepEqual(ipInfo(null), { ip: null, ip_family: null, ip_prefix: null });
});

test('a Poppy-Session header on any request is logged with its claimed sid, unverified', () => {
  const payload = Buffer.from(JSON.stringify({ sid: 'sid-42', sub: 'u' })).toString('base64url');
  const req = new Request('https://attribution.now/labs/meta-ai?poppy_ref=abcdefghjk', {
    headers: { 'poppy-session': `eyJhbGciOiJFUzI1NiJ9.${payload}.sig` },
  });
  const rec = hitRecord(req, HIT);
  assert.equal(rec.poppy_session, 1);
  assert.equal(rec.poppy_sid, 'sid-42');
  assert.equal(rec.query, '?poppy_ref=abcdefghjk');
  assert.equal(poppySid('not a token'), null);
  const plain = hitRecord(new Request('https://attribution.now/'), HIT);
  assert.deepEqual([plain.poppy_session, plain.poppy_sid], [0, null]);
});
