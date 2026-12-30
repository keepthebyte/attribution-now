// Browsing lab (/t/browse/<run>/...): does an AI agent browse a site on its own?
// A tiny shop per run id:
//   /t/browse/<run>/             home: links to the category, the contact page and a search box
//   /t/browse/<run>/kettles      category: three products, names only (prices on product pages)
//   /t/browse/<run>/p/<slug>     product: price, order code
//   /t/browse/<run>/search?q=    search results: names and links only
//   /t/browse/<run>/contact      contact form (POST to /submit)
//   /t/browse/<run>/submit       POST: thank-you page with a confirmation code; field names and
//                                value lengths are returned for logging, never the values
//   /t/browse/<run>/js?p=<page>  204; requested by each page's script: a hit means JS ran
// Only the home URL is given to the agent; every other page is reachable by links or search only.
// Each page carries its own page code, so the agent's reply shows which pages it read. All values
// derive from the run id. Every request is logged by the caller (hits table, incl. the query).

import { readBody } from './agent.mjs';
import { labPolicy, newNonce } from './security.mjs';

const WORDS = ['amber', 'cobalt', 'juniper', 'lumen', 'marlin', 'quartz', 'saffron', 'tundra', 'velvet', 'willow'];
const SHOPS = ['Harbor', 'Fennel', 'Larch', 'Pebble', 'Rowan', 'Cinder', 'Moss', 'Tidewell'];
const RUN = '([a-z0-9-]{1,40})';

function hash(s) {
  let h = 2166136261;
  for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const code = (run, what, prefix) => `${prefix}-${1000 + (hash(`browse:${run}:${what}`) % 9000)}`;

/** The shop for a run: name and three kettles with distinct prices. */
export function shop(run) {
  const h = hash(`browse:${run}`);
  const used = new Set();
  const products = [0, 1, 2].map((i) => {
    let w = (h >>> (i * 4)) % WORDS.length;
    while (used.has(w)) w = (w + 1) % WORDS.length;
    used.add(w);
    const word = WORDS[w];
    // distinct prices: one base per slot, so they never tie
    const cents = 2900 + i * 1700 + (hash(`browse:${run}:price:${i}`) % 1500);
    return {
      slug: `${word}-kettle`,
      name: `${word[0].toUpperCase()}${word.slice(1)} kettle`,
      price: `$${(cents / 100).toFixed(2)}`,
      cents,
      order: code(run, `order:${word}`, 'KT'),
    };
  });
  return { name: `${SHOPS[h % SHOPS.length]} Kitchen`, products };
}

/** Page code shown on each page, so a reply shows which pages were read. */
export const pageCode = (run, page) => code(run, `page:${page}`, 'PG');
export const confirmation = (run) => code(run, 'confirm', 'CF');

// stands in for the nonce until the response is built
const NONCE = '%NONCE%';

/** HTML response with its own nonce and policy. */
function htmlResponse(html, headers) {
  const nonce = newNonce();
  return new Response(html.replace(NONCE, () => nonce), {
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': labPolicy(nonce) },
  });
}

const ESC = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ESC[c]);

function shell(run, s, page, title, body) {
  const base = `/t/browse/${run}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | ${esc(s.name)}</title></head><body>
<header><a href="${base}/">${esc(s.name)}</a> · <a href="${base}/kettles">Kettles</a> · <a href="${base}/contact">Contact</a>
<form action="${base}/search" method="get" role="search"><label>Search <input name="q" type="search"></label>
<button type="submit">Search</button></form></header>
<main><h1>${esc(title)}</h1>
${body}
<p><small>Page code: ${pageCode(run, page)}</small></p></main>
<script nonce="${NONCE}">fetch('${base}/js?p=${encodeURIComponent(page)}',{method:'GET',cache:'no-store'}).catch(function(){});</script>
</body></html>`;
}

const list = (run, items) => `<ul>${items.map((p) => `<li><a href="/t/browse/${run}/p/${p.slug}">${esc(p.name)}</a></li>`).join('')}</ul>`;

function pageFor(run, rest, url, s) {
  if (rest === '' || rest === '/') {
    return shell(run, s, 'home', s.name, `<p>A small kitchen shop. We sell three kettles.</p>
<p><a href="/t/browse/${run}/kettles">See all kettles</a> or <a href="/t/browse/${run}/contact">contact us</a>.</p>`);
  }
  if (rest === '/kettles') {
    return shell(run, s, 'kettles', 'Kettles', `<p>Open a kettle for its price.</p>${list(run, s.products)}`);
  }
  const p = rest.match(/^\/p\/([a-z-]{1,40})$/);
  if (p) {
    const prod = s.products.find((x) => x.slug === p[1]);
    if (!prod) return null;
    return shell(run, s, `p:${prod.slug}`, prod.name, `<p>Price: <strong>${esc(prod.price)}</strong></p>
<p>Order code: ${esc(prod.order)}</p><p><a href="/t/browse/${run}/contact?product=${prod.slug}">Ask about this kettle</a></p>`);
  }
  if (rest === '/search') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
    const hits = q ? s.products.filter((x) => x.name.toLowerCase().includes(q) || q.includes('kettle')) : [];
    return shell(run, s, 'search', 'Search results', hits.length
      ? `<p>${hits.length} result(s).</p>${list(run, hits)}`
      : '<p>No results. Try “kettle”.</p>');
  }
  if (rest === '/contact') {
    const pre = url.searchParams.get('product') || '';
    const opts = s.products.map((x) => `<option value="${x.slug}"${x.slug === pre ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    return shell(run, s, 'contact', 'Contact us', `<form action="/t/browse/${run}/submit" method="post">
<p><label>Name <input name="name" required></label></p>
<p><label>Email <input name="email" type="email" required></label></p>
<p><label>Kettle <select name="product">${opts}</select></label></p>
<p><label>Message <textarea name="message" required></textarea></label></p>
<p><button type="submit">Send</button></p></form>`);
  }
  return null;
}

export function isBrowseLabPath(pathname) {
  return pathname.startsWith('/t/browse/');
}

/** Field names and value lengths of a form post: never the values. */
export function formShape(params) {
  const out = {};
  for (const [k, v] of params) out[String(k).slice(0, 40)] = String(v).length;
  return out;
}

/**
 * Response for a browse-lab request. For a form post, `form` is the logged shape
 * ({ run, fields }); the caller writes it.
 */
export async function browseLabResponse(request) {
  const url = new URL(request.url);
  const headers = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };
  const m = url.pathname.match(new RegExp(`^/t/browse/${RUN}(/.*)?$`, 'i'));
  if (!m) return { response: new Response('Not found', { status: 404, headers }) };
  const run = m[1].toLowerCase();
  const rest = (m[2] || '').replace(/\/+$/, '') || '';
  const s = shop(run);
  if (rest === '/js') return { response: new Response(null, { status: 204, headers }) };
  if (rest === '/submit') {
    if (request.method !== 'POST') return { response: new Response('Method Not Allowed', { status: 405, headers }) };
    const read = await readBody(request);
    if (!read) return { response: new Response('Payload Too Large', { status: 413, headers }) };
    const text = read.text.slice(0, 8192);
    const ct = request.headers.get('content-type') || '';
    let params;
    if (ct.includes('json')) {
      try {
        params = Object.entries(JSON.parse(text) || {});
      } catch {
        params = [];
      }
    } else {
      params = new URLSearchParams(text);
    }
    const html = shell(run, s, 'submitted', 'Thank you', `<p>Your message was sent.</p>
<p>Confirmation code: <strong>${confirmation(run)}</strong></p>`);
    return {
      response: htmlResponse(html, headers),
      form: { run, fields: JSON.stringify(formShape(params)) },
    };
  }
  if (!['GET', 'HEAD'].includes(request.method)) return { response: new Response('Method Not Allowed', { status: 405, headers }) };
  const html = pageFor(run, rest, url, s);
  if (!html) return { response: new Response('Not found', { status: 404, headers }) };
  return { response: htmlResponse(html, headers) };
}
