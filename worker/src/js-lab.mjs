// JavaScript readability lab (/t/jslab/...): does an AI fetcher or agent see content that only
// appears after JavaScript runs? Three page variants carry the same made-up facts for a run id:
//   /t/jslab/static/<run>  facts in the served HTML
//   /t/jslab/js/<run>      facts written by an inline script
//   /t/jslab/fetch/<run>   facts loaded by script from /t/jslab/data/<run>.json
// A request for the data file means the visitor ran the page's JavaScript. Every request is
// logged by the caller (hits table). Facts are derived from the run id, so each run is unique
// and can't be known in advance.

import { labPolicy, newNonce } from './security.mjs';

const WORDS = ['amber', 'cobalt', 'juniper', 'lumen', 'marlin', 'quartz', 'saffron', 'tundra', 'velvet', 'willow'];

function facts(run) {
  let h = 2166136261;
  for (const c of `jslab:${run}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const word = WORDS[h % WORDS.length];
  const price = (19 + (h % 8000) / 100).toFixed(2);
  const code = `ZQ-${1000 + ((h >>> 8) % 9000)}`;
  return { product: `${word[0].toUpperCase()}${word.slice(1)} kettle`, price: `$${price}`, code };
}

const ESC = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ESC[c]);

function shell(body, script = '') {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Product test page</title></head><body><main>
<h1>Product test page</h1>
<p>This page is part of a readability test. It describes one product.</p>
${body}
</main>${script}</body></html>`;
}

const SLOT = '<p>Product: <span id="product">loading…</span></p><p>Price: <span id="price">loading…</span></p>'
  + '<p>Order code: <span id="code">loading…</span></p>';

function page(variant, run, f, nonce) {
  if (variant === 'static') {
    return shell(`<p>Product: <span id="product">${esc(f.product)}</span></p><p>Price: <span id="price">${esc(f.price)}</span></p>`
      + `<p>Order code: <span id="code">${esc(f.code)}</span></p>`);
  }
  if (variant === 'js') {
    // facts reversed in the source, so a plain-text reader of the HTML can't pick them up
    const enc = (s) => JSON.stringify(s.split('').reverse().join(''));
    return shell(SLOT, `<script nonce="${nonce}">(function(){var r=function(s){return s.split('').reverse().join('');};
document.getElementById('product').textContent=r(${enc(f.product)});
document.getElementById('price').textContent=r(${enc(f.price)});
document.getElementById('code').textContent=r(${enc(f.code)});})();</script>`);
  }
  return shell(SLOT, `<script nonce="${nonce}">fetch('/t/jslab/data/${encodeURIComponent(run)}.json').then(function(r){return r.json();}).then(function(d){
['product','price','code'].forEach(function(k){document.getElementById(k).textContent=d[k];});});</script>`);
}

export function isJsLabPath(pathname) {
  return pathname.startsWith('/t/jslab/');
}

export function jsLabResponse(url) {
  const m = url.pathname.match(/^\/t\/jslab\/(static|js|fetch)\/([a-z0-9-]{1,40})\/?$/i);
  const d = url.pathname.match(/^\/t\/jslab\/data\/([a-z0-9-]{1,40})\.json$/i);
  const headers = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };
  if (d) {
    return new Response(JSON.stringify(facts(d[1].toLowerCase())), { headers: { ...headers, 'content-type': 'application/json' } });
  }
  if (!m) return new Response('Not found', { status: 404, headers });
  const run = m[2].toLowerCase();
  const nonce = newNonce();
  return new Response(page(m[1].toLowerCase(), run, facts(run), nonce), {
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': labPolicy(nonce) },
  });
}

export { facts as jsLabFacts };
