// Shows what arrived with the visit. Server-side values are injected by the Cloudflare
// worker as <script type="application/json" id="server-echo">; fragments never reach a
// server, so the page also beacons document.referrer, query and hash to /t/beacon.
// It also shows and beacons browser values that tell hosted (cloud) browsers apart.

import { probe } from '../../scripts/agent-hint.js';

function serverEcho() {
  const el = document.getElementById('server-echo');
  if (!el) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function value(text) {
  const code = document.createElement('code');
  code.textContent = text || '(none)';
  return code;
}

function sendBeacon(server, env) {
  if (!server?.hit || !navigator.sendBeacon) return;
  const payload = JSON.stringify({
    hit: server.hit,
    path: window.location.pathname,
    document_referrer: document.referrer,
    search: window.location.search,
    hash: window.location.hash,
    agent_hint: env?.label ?? null,
    client: env?.values ?? null,
  });
  navigator.sendBeacon('/t/beacon', new Blob([payload], { type: 'application/json' }));
}

function list(rows) {
  const dl = document.createElement('dl');
  rows.forEach(([label, v]) => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.append(value(v));
    dl.append(dt, dd);
  });
  return dl;
}

export default async function decorate(block) {
  const heading = block.textContent.trim() || 'What this page received';
  const server = serverEcho();
  const params = new URLSearchParams(window.location.search);
  const utm = [...params.keys()].filter((k) => k.toLowerCase().startsWith('utm_'));

  const rows = [
    ['Referer (server)', server ? server.referer : 'not available on this host'],
    ['document.referrer', document.referrer],
    ['utm_source', params.get('utm_source')],
    ['Other utm_* parameters', utm.filter((k) => k !== 'utm_source').map((k) => `${k}=${params.get(k)}`).join('&')],
    ['Query string', window.location.search],
    ['Fragment', window.location.hash],
    ['Sec-Fetch-Site', server?.sec_fetch_site],
    // Web Bot Auth: page JS can't read request headers, so the worker echoes them
    ['Signature-Agent', server?.signature_agent],
    ['Signature-Input', server?.signature_input],
    ['Signature', server?.signature],
    ['User agent', navigator.userAgent],
  ];

  const h = document.createElement('h2');
  h.textContent = heading;
  const dl = list(rows);
  const note = document.createElement('p');
  note.className = 'test-echo-note';
  note.textContent = server
    ? `Logged as hit ${server.hit}, with the IP address, for research.`
    : 'The server-side referrer is only shown on attribution.now.';
  block.replaceChildren(h, dl, note);

  let env = null;
  try {
    env = await probe();
  } catch {
    // keep the page and the referrer beacon working
  }
  if (env) {
    const h3 = document.createElement('h3');
    h3.textContent = 'Browser environment';
    const v = env.values;
    note.before(h3, list([
      ['Cloud browser hint', env.label || 'none'],
      ['CPU architecture (Client Hints)', [v.architecture, v.bitness && `${v.bitness}-bit`].filter(Boolean).join(', ')],
      ['Platform', [v.platform, v.platformVersion].filter(Boolean).join(' ')],
      ['Browser brands', v.brands],
      ['WebGL renderer', v.renderer === null ? 'WebGL unavailable' : v.renderer],
      ['navigator.webdriver', String(v.webdriver)],
      ['Screen / viewport', `${v.screen} / ${v.viewport} @${v.devicePixelRatio}x`],
      ['Time zone', v.timezone],
      ['Languages', v.languages],
      ['CPU cores / memory', `${v.hardwareConcurrency ?? '?'} / ${v.deviceMemory ?? '?'} GB`],
      ['Touch points', String(v.maxTouchPoints)],
    ]));
  }
  sendBeacon(server, env);
}
