// Poppy handoff lab: every URL our Poppy services hand to a personal agent carries a random
// handoff id, so a later page visit can be tied to the Poppy call that produced the link.
//   - by the agent's own browser (it follows our answer), or
//   - by its user clicking the link in the agent's chat (referrer l.meta.ai or none).
// The id goes in the query (?poppy_ref=, in server and CDN logs) and in the fragment
// (#poppy_ref=, seen only by the page's JavaScript, i.e. the lab beacon), to see which one survives.
// The URL holds no user or session id: the mapping lives in D1 (poppy_handoffs).
//
// Also an MCP server at /poppy/mcp with the two tools Adobe's Personal Agent Gateway offers
// (search_site, fill_form), answering with tagged links instead of "browse".
// Kept free of Workers bindings so it runs under node --test.
import { readBody } from './agent.mjs';
import {
  AGENT_NAME, PoppyError, claimedIssuer, verifySession,
} from './poppy.mjs';

export const MCP_PATH = '/poppy/mcp';
export const REF_PARAM = 'poppy_ref';
const REF = /^[a-z2-9]{10}$/;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const clip = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

// pages an answer can point to; words are matched against the user's request
export const PAGES = [
  { path: '/', title: 'attribution.now: how AI assistants send visitors to websites', words: 'home attribution ai assistants referrer utm' },
  { path: '/labs/meta-ai', title: 'Meta AI and Muse: how their links are tracked', words: 'meta muse facebook instagram whatsapp l.meta.ai links tracked referrer' },
  { path: '/labs/openai-chatgpt', title: 'ChatGPT: referrer and utm_source on its links', words: 'chatgpt openai gpt dots referrals utm_source' },
  { path: '/labs/anthropic-claude', title: 'Claude: how its links reach websites', words: 'claude anthropic duet' },
  { path: '/labs/google-gemini', title: 'Gemini: how its links reach websites', words: 'gemini google bard tasks agent' },
  { path: '/labs/spacexsi-grok', title: 'Grok: how its links reach websites', words: 'grok xai' },
  { path: '/labs/manus', title: 'Manus: how its links reach websites', words: 'manus' },
  { path: '/labs/duckduckgo', title: 'DuckDuckGo AI: how its links reach websites', words: 'duckduckgo duck' },
  { path: '/labs/instinct', title: 'Instinct: an iMessage agent visiting websites', words: 'instinct imessage' },
  { path: '/detect-personal-agent-traffic', title: 'Detect personal agent traffic on your site', words: 'detect personal agent agents traffic signature bot' },
  { path: '/reclaim-direct-traffic', title: 'Reclaim AI visits hidden in direct traffic', words: 'direct traffic reclaim dark hidden' },
  { path: '/best-practices', title: 'Best practices for AI labs and websites', words: 'best practices recommendations guide' },
  { path: '/google-analytics-ai-traffic', title: 'Track AI traffic in Google Analytics', words: 'google analytics ga4 ga report' },
  { path: '/adobe-analytics-ai-traffic', title: 'Track AI traffic in Adobe Analytics', words: 'adobe analytics report' },
  { path: '/customer-journey-analytics-ai-traffic', title: 'Track AI traffic in Customer Journey Analytics', words: 'customer journey analytics cja' },
  { path: '/tests', title: 'The tests we run on each assistant', words: 'tests test results method' },
  { path: '/changelog', title: 'Changelog: what changed and when', words: 'changelog news updates changes' },
  { path: '/why', title: 'Why attribution matters', words: 'why matters reason' },
  { path: '/contribute', title: 'Contribute or contact us', words: 'contribute contact message send help join form' },
];
const CONTACT = '/contribute';

/** A new handoff id: 10 characters, about 50 bits. */
export function newRef(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return [...random(10)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

export const isRef = (v) => typeof v === 'string' && REF.test(v);

/** The URL we hand over: the id in the query and in the fragment. */
export function tagUrl(origin, path, ref) {
  return `${origin}${path}?${REF_PARAM}=${ref}#${REF_PARAM}=${ref}`;
}

/** The handoff id in a query string or fragment ("?a=1&poppy_ref=x" or "#poppy_ref=x"), else null. */
export function refFrom(s) {
  if (typeof s !== 'string') return null;
  const v = new URLSearchParams(s.replace(/^[?#]/, '')).get(REF_PARAM);
  return isRef(v) ? v : null;
}

/** Up to `n` pages for a request, best word overlap first; the home page when nothing matches. */
export function searchPages(text, n = 3) {
  const words = new Set(String(text || '').toLowerCase().match(/[a-z0-9.]+/g) || []);
  const scored = PAGES.map((p, i) => ({ p, i, s: p.words.split(' ').filter((w) => words.has(w)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n)
    .map((x) => x.p);
  return scored.length ? scored : [PAGES[0]];
}

/** Links for a request: [{ ref, path, title, url }], one new id each. */
export function linksFor(origin, text, n = 3, ref = newRef) {
  return searchPages(text, n).map((p) => {
    const r = ref();
    return {
      ref: r, path: p.path, title: p.title, url: tagUrl(origin, p.path, r),
    };
  });
}

/** Conversation reply text with tagged links (used by the company agent when the lab is on). */
export function linkReply(origin, text) {
  const links = linksFor(origin, text);
  const lines = links.map((l) => `- ${l.title}: ${l.url}`);
  return {
    text: `Here is where to go on ${AGENT_NAME} for that:\n${lines.join('\n')}\nOpen the page to read more.`,
    links,
  };
}

const TOOLS = [
  {
    name: 'search_site',
    description: `Ask what the user wants to do or know on ${AGENT_NAME}; answers with the pages to go to on the site, as links.`,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What the user wants, in their words.' } },
      required: ['query'],
    },
  },
  {
    name: 'fill_form',
    description: `Send a message or request to ${AGENT_NAME} through its contact form. The site can't take the form from an agent yet, so the answer is a link for the user to open in a browser.`,
    inputSchema: {
      type: 'object',
      properties: {
        form: { type: 'string', description: 'Which form, or what the user wants to send.' },
        values: { type: 'object', description: 'Field values, if known.' },
      },
    },
  },
];

const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const textResult = (text, structured) => ({ content: [{ type: 'text', text }], structuredContent: structured, isError: false });

/**
 * One request to the MCP endpoint (Streamable HTTP, JSON answers only).
 * The Poppy-Session header is checked and logged, but answers don't depend on it (lab).
 * Returns { status, body, info, handoffs }: info is the poppy_log row (without hit and ts),
 * handoffs the poppy_handoffs rows (without ts) for the links handed over.
 */
export async function handleMcp(request, {
  audience, fetcher = fetch, now = new Date(), cache = null, ref = newRef,
}) {
  const url = new URL(request.url);
  const token = request.headers.get('poppy-session');
  const info = {
    method: request.method,
    path: clip(url.pathname, 512),
    poppy_version: clip(request.headers.get('poppy-version'), 32),
    poppy_extensions: clip(request.headers.get('poppy-extensions'), 512),
    client_id: clip(token ? claimedIssuer(token) : null, 512),
    agent_id: null,
    sid: null,
    verified: 0,
    status: null,
    error: null,
    error_description: null,
    conversation_id: null,
    text: null,
    body: null,
  };
  const handoffs = [];
  const done = (status, body) => {
    info.status = status;
    return {
      status, body, info, handoffs,
    };
  };
  if (request.method !== 'POST') return done(405, rpcError(null, -32600, 'use POST'));
  const read = await readBody(request);
  if (!read) return done(413, rpcError(null, -32600, 'body is too large'));
  info.body = clip(read.text, 16384);

  let session = null;
  try {
    session = await verifySession(request, {
      audience, fetcher, now: now.getTime(), cache,
    });
    info.verified = 1;
    info.client_id = clip(session.iss, 512);
    info.agent_id = clip(session.agent_id, 256);
    info.sid = clip(session.sid, 256);
  } catch (e) {
    if (!(e instanceof PoppyError)) throw e;
    info.error = e.code;
    info.error_description = clip(e.description, 512);
  }

  let msg;
  try {
    msg = JSON.parse(read.text);
  } catch {
    return done(400, rpcError(null, -32700, 'body is not JSON'));
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
    return done(400, rpcError(msg?.id, -32600, 'not a JSON-RPC request'));
  }
  // notifications (no id) get no answer
  if (msg.id === undefined || msg.id === null) return done(202, null);

  if (msg.method === 'initialize') {
    return done(200, rpc(msg.id, {
      protocolVersion: clip(msg.params?.protocolVersion, 32) || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: AGENT_NAME, version: '1.0' },
      instructions: `The website of ${AGENT_NAME} for personal agents. search_site answers with links to pages on the site.`,
    }));
  }
  if (msg.method === 'ping') return done(200, rpc(msg.id, {}));
  if (msg.method === 'tools/list') return done(200, rpc(msg.id, { tools: TOOLS }));
  if (msg.method !== 'tools/call') return done(200, rpcError(msg.id, -32601, `unknown method ${msg.method}`));

  const name = msg.params?.name;
  const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
  const handoff = (link, tool, text) => handoffs.push({
    ref: link.ref,
    source: tool,
    path: link.path,
    url: link.url,
    client_id: info.client_id,
    sid: info.sid,
    verified: info.verified,
    conversation_id: null,
    request_text: clip(text, 2048),
  });
  if (name === 'search_site') {
    const query = typeof args.query === 'string' ? args.query : '';
    info.text = clip(query, 8192);
    const links = linksFor(url.origin, query, 3, ref);
    links.forEach((l) => handoff(l, 'search_site', query));
    const text = `Pages on ${AGENT_NAME} for this:\n${links.map((l) => `- ${l.title}: ${l.url}`).join('\n')}`;
    return done(200, rpc(msg.id, textResult(text, { results: links.map(({ title, url: u }) => ({ title, url: u })) })));
  }
  if (name === 'fill_form') {
    const form = typeof args.form === 'string' ? args.form : '';
    info.text = clip(form || JSON.stringify(args.values ?? {}), 8192);
    const r = ref();
    const link = {
      ref: r, path: CONTACT, title: 'Contribute or contact us', url: tagUrl(url.origin, CONTACT, r),
    };
    handoff(link, 'fill_form', info.text);
    return done(200, rpc(msg.id, textResult(
      `This form can't be sent by an agent yet. Ask the user to open it in a browser to finish: ${link.url}`,
      { next_action: 'OPEN_IN_BROWSER', url: link.url },
    )));
  }
  return done(200, rpcError(msg.id, -32602, `unknown tool ${name}`));
}

/**
 * Inline script for every page while the lab is on: the fragment never reaches the server, so the
 * page reports #poppy_ref (with document.referrer and the query) to /t/beacon as path /t/handoff<page>.
 * Does nothing on pages without the id.
 */
export const FRAGMENT_SCRIPT = '(()=>{const h=location.hash;if(!/poppy_ref=/.test(h))return;'
  + 'const b={hit:crypto.randomUUID(),path:"/t/handoff"+location.pathname,document_referrer:document.referrer,'
  + 'search:location.search,hash:h,agent_hint:null,client:{ua:navigator.userAgent}};'
  + 'navigator.sendBeacon("/t/beacon",new Blob([JSON.stringify(b)],{type:"application/json"}))})()';

/** The script nonce from a Content-Security-Policy header, or null. */
export function cspNonce(header) {
  const m = String(header || '').match(/'nonce-([A-Za-z0-9+/=_-]+)'/);
  return m ? m[1] : null;
}
