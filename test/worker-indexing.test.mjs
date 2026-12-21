import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalFor, withIndexingHints } from '../worker/src/indexing.mjs';

const hints = (path, status = 200) => withIndexingHints(
  new URL(`https://attribution.now${path}`),
  new Response('x', { status }),
).headers;

test('Markdown copies name their HTML page as canonical', () => {
  assert.equal(canonicalFor(new URL('https://attribution.now/why.md')), 'https://attribution.now/why');
  assert.equal(canonicalFor(new URL('https://attribution.now/index.md')), 'https://attribution.now/');
  assert.equal(canonicalFor(new URL('https://attribution.now/labs/meta-ai.md')), 'https://attribution.now/labs/meta-ai');
  assert.equal(hints('/why.md').get('link'), '<https://attribution.now/why>; rel="canonical"');
  assert.equal(hints('/why.md').get('x-robots-tag'), null);
});

test('building blocks that are not pages get noindex', () => {
  for (const path of ['/nav', '/footer', '/fragments/scorecard', '/widgets/gemini-utm/gemini-utm.html', '/why.plain.html', '/index.plain.html']) {
    assert.equal(hints(path).get('x-robots-tag'), 'noindex', path);
  }
});

test('pages stay indexable and errors are left alone', () => {
  for (const path of ['/', '/why', '/labs/meta-ai', '/navigation-guide', '/footer-notes']) {
    assert.equal(hints(path).get('x-robots-tag'), null, path);
    assert.equal(hints(path).get('link'), null, path);
  }
  assert.equal(hints('/missing.md', 404).get('link'), null);
});
