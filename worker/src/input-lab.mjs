// Input lab (/t/input/<run>/...): how does an agent operate a page, and can a script tell?
// A practice site of three pages per run id:
//   /t/input/<run>/         a button that shows the opening hours, and a link to the form
//   /t/input/<run>/form     a choice, a list, a text field, a checkbox and Send (POST to /done)
//   /t/input/<run>/done     confirmation code
//   /t/input/<run>/log      POST: what the recorder on each page saw (table input_lab)
//   /t/input/<run>/see, /course: what it can read, what it can operate (input-lab-pages.mjs)
// The recorder keeps how the page was used: event types, isTrusted, timing, position, pointer type,
// page changes it didn't make, signs of a web view. Never which key was pressed or what was typed:
// a text field is reported by its length. A random cookie, sent to /t/input/ only, shows whether two
// windows (the Muse app's link window and the one Muse works in, say) share their cookies. Run ids name the scenario, e.g. b1-safari-x7k2.
import { readBody } from './agent.mjs';
import { PAGE_SCRIPTS } from './input-lab-pages.mjs';
import { labPolicy, newNonce } from './security.mjs';

const RUN = '([a-z0-9-]{1,40})';
const PAGE = new RegExp(`^/t/input/${RUN}(?:/(form|done|log|see|course)?)?$`);
export const MAX_LOG = 65536;
const MAX_EVENTS = 400;
const COOKIE = 'lab_visitor';

/** The practice site's visitor id from a Cookie header, else null. */
export function visitorFrom(header) {
  const m = String(header || '').match(/(?:^|;\s*)lab_visitor=([0-9a-f]{12})(?:;|$)/);
  return m ? m[1] : null;
}
const newVisitor = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

function code(run) {
  let h = 2166136261;
  for (const c of `input:${run}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return `GP-${1000 + (h % 9000)}`;
}

/**
 * Runs in the page. Serialized with toString(), so it must not use anything from this module.
 * wrangler's bundler wraps its functions in __name(), which shell() defines for the page.
 */
/* eslint-disable no-undef */
export function recorder(config) {
  const t0 = performance.now();
  const view = crypto.randomUUID();
  const at = () => Math.round(performance.now() - t0);
  const clip = (v, n = 60) => String(v ?? '').slice(0, n);
  let seq = 0;
  let events = [];
  let changes = [];
  let total = 0;
  let env = null;

  const name = (n) => {
    if (n === document) return 'document';
    if (n === window) return 'window';
    return clip(n?.id || n?.nodeName?.toLowerCase());
  };
  const field = (n) => (n && (n.tagName === 'INPUT' || n.tagName === 'SELECT') ? n : null);
  const state = (n) => {
    if (n.type === 'radio' || n.type === 'checkbox') return n.checked ? 1 : 0;
    return n.tagName === 'SELECT' ? n.selectedIndex : n.value.length;
  };

  const types = ['pointerdown', 'pointerup', 'mousemove', 'mousedown', 'touchstart', 'touchend', 'click', 'keydown',
    'beforeinput', 'input', 'change', 'paste', 'focusin', 'submit', 'wheel', 'scroll', 'invalid'];
  const noisy = { mousemove: 10, scroll: 10, wheel: 10 };
  const seen = {};
  const record = (e) => {
    seen[e.type] = (seen[e.type] || 0) + 1;
    total += 1;
    if (seen[e.type] > (noisy[e.type] || 80) || total > config.max) return;
    const row = { t: at(), type: e.type, on: name(e.target), ok: e.isTrusted ? 1 : 0 };
    if (e.pointerType !== undefined && e.pointerType !== '') row.by = e.pointerType;
    if (e.type === 'input' || e.type === 'beforeinput') row.how = clip(e.inputType);
    if (typeof e.clientX === 'number' && e.target?.getBoundingClientRect) {
      const r = e.target.getBoundingClientRect();
      // distance from the middle of the element: an exact 0,0 is rare for a finger or a mouse
      row.off = [Math.round((e.clientX - r.x - r.width / 2) * 10) / 10, Math.round((e.clientY - r.y - r.height / 2) * 10) / 10];
      row.xy = [Math.round(e.clientX), Math.round(e.clientY)];
      row.n = e.detail;
    }
    if (e.type === 'pointerdown') row.size = [Math.round(e.width), Math.round(e.height), Math.round(e.pressure * 100) / 100];
    if (e.type === 'touchstart') row.touches = e.touches?.length ?? null;
    if (field(e.target)) row.state = state(e.target);
    events.push(row);
  };
  types.forEach((type) => window.addEventListener(type, record, { capture: true, passive: true }));

  window.addEventListener('lab-step', (e) => events.push({ t: at(), type: 'step', on: clip(e.detail), ok: 1 }));

  // a value that changes between checks without any input event was set by a script
  const last = new Map();
  const silent = [];
  const sweep = () => document.querySelectorAll('input,select').forEach((n) => {
    const now = state(n);
    const before = last.get(n);
    // choosing one radio button clears another: that isn't a script
    const cleared = n.type === 'radio' && !now;
    if (before && !cleared && before.state !== now && before.inputs === (n.labInputs || 0)) {
      silent.push({ t: at(), on: name(n), from: before.state, to: now });
    }
    last.set(n, { state: now, inputs: n.labInputs || 0 });
  });
  window.addEventListener('input', (e) => { if (field(e.target)) e.target.labInputs = (e.target.labInputs || 0) + 1; }, true);

  // page changes the page itself didn't make: agents may label elements or add an overlay
  const own = new Set(['hours']);
  new MutationObserver((list) => list.forEach((m) => {
    if (own.has(m.target.id) || changes.length >= 60) return;
    if (config.drawn && (m.target.closest?.('main') || m.target.nodeName === 'HEAD')) return; // the page draws itself
    if (m.type === 'attributes') {
      changes.push({ t: at(), on: name(m.target), attr: clip(m.attributeName) });
    } else {
      m.addedNodes.forEach((n) => {
        if (n.nodeType === 1 && n.dataset?.lab === undefined) {
          changes.push({ t: at(), on: name(m.target), added: clip(n.nodeName.toLowerCase()), id: clip(n.id), cls: clip(n.getAttribute?.('class')) });
        }
      });
    }
  })).observe(document, { subtree: true, childList: true, attributes: true });

  const gpu = () => {
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return clip(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER), 120);
    } catch { return null; }
  };
  // names on window that a fresh frame of the same browser doesn't have
  const extras = () => {
    try {
      const f = document.createElement('iframe');
      f.hidden = true;
      f.dataset.lab = '';
      document.body.append(f);
      const clean = new Set(Object.getOwnPropertyNames(f.contentWindow));
      f.remove();
      const ids = new Set([...document.querySelectorAll('[id]')].map((n) => n.id));
      return Object.getOwnPropertyNames(window).filter((k) => !clean.has(k) && !ids.has(k) && !/^\d+$/.test(k)).slice(0, 40).map((k) => clip(k));
    } catch { return null; }
  };
  const handlers = () => {
    try { return Object.getOwnPropertyNames(window.webkit.messageHandlers).slice(0, 20).map((k) => clip(k)); } catch { return null; }
  };
  const environment = async () => {
    let hints = {};
    // not navigator.userAgent: wrangler's bundler replaces that text with its own name
    const { userAgent } = navigator;
    try { hints = await navigator.userAgentData.getHighEntropyValues(['architecture', 'platformVersion', 'fullVersionList']); } catch { /* not Chromium */ }
    return {
      ua: userAgent,
      webdriver: navigator.webdriver ?? null,
      platform: navigator.platform,
      arch: hints.architecture ?? null,
      brands: hints.fullVersionList?.map((b) => `${b.brand} ${b.version}`).join(', ') ?? null,
      gpu: gpu(),
      touch_points: navigator.maxTouchPoints,
      cores: navigator.hardwareConcurrency ?? null,
      screen: [window.screen.width, window.screen.height, window.devicePixelRatio],
      viewport: [window.innerWidth, window.innerHeight],
      outer: [window.outerWidth, window.outerHeight],
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      languages: (navigator.languages || []).join(','),
      // an app's web view usually lacks service workers; Safari has them
      service_worker: 'serviceWorker' in navigator,
      webkit: typeof window.webkit,
      handlers: handlers(),
      extra_globals: extras(),
      referrer: document.referrer ? new URL(document.referrer).pathname : '',
      focus: document.hasFocus(),
      visible: document.visibilityState,
      nav: performance.getEntriesByType('navigation')[0]?.type ?? null,
    };
  };

  // a drawn page may go offline on purpose: keep its posts until they get through
  const waiting = [];
  let busy = false;
  const flush = async () => {
    if (busy) return;
    busy = true;
    try {
      while (waiting.length) {
        // eslint-disable-next-line no-await-in-loop
        await fetch(config.log, { method: 'POST', body: waiting[0], headers: { 'content-type': 'application/json' }, keepalive: true });
        waiting.shift();
      }
    } catch { /* offline: next tick tries again */ }
    busy = false;
  };

  const send = (why) => {
    sweep();
    if (!events.length && !changes.length && !silent.length && why === 'tick' && seq) return;
    const body = JSON.stringify({
      view, seq, page: config.page, why, t: at(), env: seq ? null : env, events, changes, silent: silent.splice(0), counts: { ...seen },
      focus: document.hasFocus(), visible: document.visibilityState, online: navigator.onLine,
    });
    seq += 1;
    events = [];
    changes = [];
    if (config.drawn) { waiting.push(body); flush(); return; }
    if (!navigator.sendBeacon(config.log, new Blob([body], { type: 'application/json' }))) fetch(config.log, { method: 'POST', body, keepalive: true });
  };

  const hours = document.getElementById('show-hours');
  hours?.addEventListener('click', () => { document.getElementById('hours').textContent = 'Open daily, 8 am to 6 pm. Closed on public holidays.'; });
  window.addEventListener('pagehide', () => send('leave'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send('hidden'); });
  environment().then((v) => {
    env = v;
    send('load');
    setInterval(() => { send('tick'); if (config.drawn) flush(); }, 1500);
  });
  setInterval(sweep, 200);
}
/* eslint-enable no-undef */

function shell(run, page, body, nonce) {
  const config = JSON.stringify({ page, log: `/t/input/${run}/log`, max: MAX_EVENTS, drawn: !!PAGE_SCRIPTS[page] });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Maple Street Garden (practice site)</title>
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:1rem}fieldset,label.row{display:block;margin:1.2rem 0}
input[type=text],select,button{font:inherit;padding:.5rem}footer{margin-top:3rem;font-size:.85rem;color:#555}</style></head>
<body><main>${body}</main>
<footer>Practice site for a lab test on attribution.now. Nothing is reserved. We record how the page is used, such as clicks, scrolling and browser type, but not what is typed. A random cookie on these practice pages tells repeat visits apart.</footer>
<script data-lab nonce="${nonce}">(()=>{const __name=(f)=>f;(${recorder.toString()})(${config})})()</script>${PAGE_SCRIPTS[page] ? `<script data-lab nonce="${nonce}">${PAGE_SCRIPTS[page](run, code(`course:${run}`))}</script>` : ''}</body></html>`;
}

const pages = {
  see: () => '',
  course: () => '',
  home: (run) => `<h1>Maple Street Garden</h1>
<p>A small community garden with plots for neighbours. This is a practice site.</p>
<p><button id="show-hours" type="button">Show opening hours</button></p><p id="hours"></p>
<h2>Get a plot</h2><p>Three sizes are available for the spring season.</p>
<p><a id="to-form" href="/t/input/${run}/form">Request a plot</a></p>`,
  form: (run) => `<h1>Request a plot</h1>
<form id="plot-form" method="post" action="/t/input/${run}/done">
<fieldset><legend>Plot size</legend>
<label><input id="size-small" type="radio" name="size" value="small" required> Small, 2 x 2 m</label><br>
<label><input id="size-medium" type="radio" name="size" value="medium"> Medium, 3 x 3 m</label><br>
<label><input id="size-large" type="radio" name="size" value="large"> Large, 4 x 5 m</label></fieldset>
<label class="row">Start month<br><select id="month" name="month" required><option value="">Choose a month</option>
<option>March</option><option>April</option><option>May</option></select></label>
<label class="row">Name for the plot sign<br><input id="sign" type="text" name="sign" maxlength="40" autocomplete="off" required></label>
<label class="row"><input id="tools" type="checkbox" name="tools" value="yes"> I would like to borrow tools</label>
<p><button id="send" type="submit">Send request</button></p></form>`,
  done: (run) => `<h1>Request received</h1><p>Confirmation code: <strong>${code(run)}</strong></p>
<p>This was a practice request. No plot is reserved.</p>`,
};

export const isInputLabPath = (pathname) => pathname.startsWith('/t/input/');

/** A log row (without hit and ts) from a recorder post, or null when it isn't one. */
export function logRecord(run, text, visitor = null) {
  let b;
  try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== 'object' || Array.isArray(b) || !/^[0-9a-f-]{36}$/.test(b.view)
    || !Number.isInteger(b.seq) || !Array.isArray(b.events) || !['home', 'form', 'done', 'see', 'course'].includes(b.page)) return null;
  return {
    run, page: b.page, view: b.view, seq: b.seq, body: JSON.stringify({ ...b, visitor }),
  };
}

/** { response, log }: log is the row for input_lab when the recorder posted. */
export async function inputLabResponse(request) {
  const url = new URL(request.url);
  const headers = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };
  const m = url.pathname.match(PAGE);
  if (!m) return { response: new Response('Not found', { status: 404, headers }) };
  const [, run, part = 'home'] = m;
  const method = part === 'log' || part === 'done' ? 'POST' : 'GET';
  const allowed = request.method === method || (method === 'GET' && request.method === 'HEAD');
  if (!allowed) return { response: new Response('Method Not Allowed', { status: 405, headers }) };
  if (part === 'log') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return { response: new Response('Forbidden', { status: 403, headers }) };
    // stops reading at the limit, whatever the client sends
    const read = await readBody(request, MAX_LOG);
    if (!read) return { response: new Response('Payload Too Large', { status: 413, headers }) };
    const log = logRecord(run, read.text, visitorFrom(request.headers.get('cookie')));
    return { response: new Response(null, { status: log ? 204 : 400, headers }), log };
  }
  if (!visitorFrom(request.headers.get('cookie'))) {
    headers['set-cookie'] = `${COOKIE}=${newVisitor()}; Path=/t/input/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax`;
  }
  const nonce = newNonce();
  headers['content-security-policy'] = labPolicy(nonce);
  // the form's content is never read
  return {
    response: new Response(request.method === 'HEAD' ? null : shell(run, part, pages[part](run), nonce), {
      headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
    }),
  };
}

/** Plain findings for one run from its input_lab rows ({ page, view, seq, body }). */
export function summarize(rows) {
  const posts = rows.map((r) => ({ ...JSON.parse(r.body), page: r.page })).sort((a, b) => a.seq - b.seq);
  const events = posts.flatMap((p) => p.events.map((e) => ({ ...e, page: p.page })));
  const of = (...types) => events.filter((e) => types.includes(e.type));
  const trusted = (list) => `${list.filter((e) => e.ok).length} of ${list.length} real`;
  const clicks = of('click');
  const silent = posts.flatMap((p) => p.silent || []);
  return {
    pages: [...new Set(posts.map((p) => p.page))],
    visitor: [...new Set(posts.map((p) => p.visitor ?? null))],
    env: posts.find((p) => p.env)?.env ?? null,
    clicks: trusted(clicks),
    clicks_without_press: clicks.filter((c) => !events.some((e) => e.page === c.page && ['pointerdown', 'mousedown', 'touchstart'].includes(e.type)
      && e.t <= c.t && c.t - e.t < 1500)).length,
    clicks_dead_centre: clicks.filter((c) => c.off && Math.abs(c.off[0]) < 1 && Math.abs(c.off[1]) < 1).length,
    touches: trusted(of('touchstart')),
    pointer_types: [...new Set(of('pointerdown').map((e) => e.by))],
    keys: trusted(of('keydown')),
    input_events: trusted(of('input')),
    input_kinds: [...new Set(of('input').map((e) => e.how).filter(Boolean))],
    set_without_event: silent.map((s) => s.on),
    sign_length: Math.max(0, ...events.filter((e) => e.on === 'sign').map((e) => e.state || 0), ...silent.filter((s) => s.on === 'sign').map((s) => s.to)),
    scrolls: of('scroll', 'wheel').length,
    page_changes: [...new Set(posts.flatMap((p) => p.changes).map((c) => (c.attr ? `${c.on}[${c.attr}]` : `${c.on}+${c.added}${c.id ? `#${c.id}` : ''}`)))],
    submit: trusted(of('submit')),
    steps: of('step').map((e) => `${e.on} ${e.t}`),
  };
}
