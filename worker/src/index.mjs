// attribution.now worker: the AEM production proxy (aem-proxy.mjs, unchanged) plus
//  - www → apex redirect
//  - a logger for /t/* that runs on every request, before the cache (SPEC §10)
//  - /t/beacon for client-side values (document.referrer, fragment)
//  - headers (never the body) of RUM beacons, to see which reach the collector
//  - an agent door (agent.mjs): A2A agent card + POST / message/send, all knocks logged
//  - Poppy 1.0 (poppy.mjs): /.well-known/poppy.json, a company agent at /poppy/conversations,
//    and one skill: the tasks response at /poppy/tasks and its SKILL.md
//  - with POPPY_GATEWAY set, poppy.json comes from Adobe's Personal Agent Gateway instead
//    (poppy-gateway.mjs): its MCP search_site tool logs each visitor's intent
//  - with POPPY_HANDOFF = "on", the handoff lab (poppy-handoff.mjs) replaces the gateway: our own
//    poppy.json lists an MCP server at /poppy/mcp (search_site, fill_form), and every link our
//    Poppy services hand over carries a poppy_ref id, logged in poppy_handoffs
//  - /t/jslab/*: JavaScript readability lab (js-lab.mjs)
//  - /t/browse/*: browsing lab, a tiny shop per run (browse-lab.mjs); form posts log
//    field names only
//  - /t/input/*: input lab, how an agent clicks and types (input-lab.mjs)
//  - robots.txt, llms.txt, sitemap requests and page loads site-wide are logged
//  - rate limits and a hard cap on everything that is logged, and a daily cron that removes full client
//    addresses after 30 days (limits.mjs)
//  - browser security headers on every response (security.mjs)
//  - indexing hints (indexing.mjs): Markdown copies name their HTML page as canonical,
//    nav/footer/fragments/widgets/.plain.html get noindex
import aem from './aem-proxy.mjs';
import {
  beaconRecord, echoJson, hitRecord, insert, isRumBeacon, originPath,
} from './log.mjs';
import {
  agentCard, corsHeaders, isAgentPath, isDoorPath, messageRecord, readBody, rpcResponse,
} from './agent.mjs';
import {
  SKILL_PATH, TASKS_PATH, handlePoppy, handleTasks, isPoppyPath, poppyDocument, skillDocument,
} from './poppy.mjs';
import { d1Store } from './poppy-store.mjs';
import { gatewayPoppy } from './poppy-gateway.mjs';
import {
  FRAGMENT_SCRIPT, MCP_PATH, cspNonce, handleMcp, linkReply,
} from './poppy-handoff.mjs';
import { isJsLabPath, jsLabResponse } from './js-lab.mjs';
import { browseLabResponse, isBrowseLabPath } from './browse-lab.mjs';
import { inputLabResponse, isInputLabPath } from './input-lab.mjs';
import { withIndexingHints } from './indexing.mjs';
import {
  clearOldAddresses, clearOldBudgets, refusedWhenLimited, reserveLog, withinLimits,
} from './limits.mjs';
import { withSecurityHeaders } from './security.mjs';

// machine-readable files an agent may look for before or while browsing
const DOOR_FILES = new Set(['/robots.txt', '/llms.txt', '/llms-full.txt', '/sitemap.xml', '/sitemap-index.xml']);

// page loads anywhere on the site (does an agent read the real pages, or answer from an index?):
// GETs for HTML documents, not assets, scripts or RUM
function isPageLoad(request, url) {
  if (request.method !== 'GET') return false;
  if (/\.[a-z0-9]{1,5}$/i.test(url.pathname) && !url.pathname.endsWith('.html')) return false;
  if (/^\/(\.rum|\.optel|scripts|styles|blocks|fonts|icons|media_)/.test(url.pathname)) return false;
  const accept = request.headers.get('accept') || '';
  const dest = request.headers.get('sec-fetch-dest');
  return dest === 'document' || accept.includes('text/html') || (!dest && !accept.includes('image'));
}

// verified delegations, kept per isolate until they expire (at most 24 hours)
const delegations = new Map();

async function write(env, table, record) {
  if (!env.HITS) return;
  // the request's place under the hard cap (limits.mjs), one for all its rows
  if (env.LOG_RESERVED && !(await env.LOG_RESERVED)) return;
  const { sql, values } = insert(table, record);
  try {
    await env.HITS.prepare(sql).bind(...values).run();
  } catch (e) {
    console.error(`log ${table} failed`, e);
  }
}

async function handleBeacon(request, env, ctx) {
  if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return new Response('Forbidden', { status: 403 });
  // stops reading at the limit, whatever the client sends
  const read = await readBody(request, 8192);
  if (!read) return new Response('Payload Too Large', { status: 413 });
  let body;
  try {
    body = JSON.parse(read.text);
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
  const record = beaconRecord(body);
  if (!record) return new Response('Bad Request', { status: 400 });
  ctx.waitUntil(write(env, 'beacons', record));
  return new Response(null, { status: 204 });
}

const json = (request, body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...corsHeaders(request),
  },
});

async function handleAgentMessage(request, env, ctx) {
  const hit = crypto.randomUUID();
  ctx.waitUntil(write(env, 'hits', hitRecord(request, hit)));
  const body = await readBody(request);
  if (!body) return json(request, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413);
  const meta = { contentType: request.headers.get('content-type'), encoding: body.encoding };
  ctx.waitUntil(write(env, 'agent_messages', messageRecord(hit, body.text, new Date(), meta)));
  return json(request, rpcResponse(body.text));
}

async function handlePoppyRequest(request, env, ctx) {
  const hit = crypto.randomUUID();
  const now = new Date();
  ctx.waitUntil(write(env, 'hits', hitRecord(request, hit, now)));
  if (!env.HITS) return json(request, { error: 'invalid_request', error_description: 'storage is unavailable' }, 503);
  if (delegations.size > 500) delegations.clear();
  const origin = new URL(request.url).origin;
  const {
    status, body, info, handoffs,
  } = await handlePoppy(request, {
    store: d1Store(env.HITS),
    audience: `https://${env.CANONICAL_HOST || new URL(request.url).host}`,
    now,
    cache: delegations,
    link: handoffLab(env) ? (text) => linkReply(origin, text) : null,
  });
  ctx.waitUntil(write(env, 'poppy_log', { hit, ts: now.toISOString(), ...info }));
  writeHandoffs(env, ctx, handoffs, hit, now);
  return json(request, body, status);
}

const handoffLab = (env) => env.POPPY_HANDOFF === 'on';

// handoff lab: pages report #poppy_ref, which never reaches the server (CSP: the page's own nonce)
function withFragmentBeacon(response) {
  if (!(response.headers.get('content-type') || '').includes('text/html')) return response;
  const nonce = cspNonce(response.headers.get('content-security-policy'));
  const attr = nonce ? ` nonce="${nonce}"` : '';
  return new HTMLRewriter()
    .on('head', { element(head) { head.append(`<script${attr}>${FRAGMENT_SCRIPT}</script>`, { html: true }); } })
    .transform(response);
}

function writeHandoffs(env, ctx, handoffs, hit, now) {
  (handoffs || []).forEach((h) => ctx.waitUntil(write(env, 'poppy_handoffs', { ts: now.toISOString(), hit, ...h })));
}

async function handleMcpRequest(request, env, ctx) {
  const hit = crypto.randomUUID();
  const now = new Date();
  ctx.waitUntil(write(env, 'hits', hitRecord(request, hit, now)));
  if (delegations.size > 500) delegations.clear();
  const {
    status, body, info, handoffs,
  } = await handleMcp(request, {
    audience: `https://${env.CANONICAL_HOST || new URL(request.url).host}`,
    now,
    cache: delegations,
  });
  ctx.waitUntil(write(env, 'poppy_log', { hit, ts: now.toISOString(), ...info }));
  writeHandoffs(env, ctx, handoffs, hit, now);
  if (body === null) return new Response(null, { status, headers: corsHeaders(request) });
  return json(request, body, status);
}

async function handleTasksRequest(request, env, ctx) {
  const hit = crypto.randomUUID();
  const now = new Date();
  ctx.waitUntil(write(env, 'hits', hitRecord(request, hit, now)));
  if (delegations.size > 500) delegations.clear();
  const { status, body, info } = await handleTasks(request, {
    audience: `https://${env.CANONICAL_HOST || new URL(request.url).host}`,
    now,
    cache: delegations,
  });
  ctx.waitUntil(write(env, 'poppy_log', { hit, ts: now.toISOString(), ...info }));
  return json(request, body, status);
}

// the hit row is the evidence that an agent fetched the skill
function handleSkill(request, env, ctx) {
  ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method Not Allowed', { status: 405 });
  return new Response(request.method === 'HEAD' ? null : skillDocument(new URL(request.url).origin), {
    headers: {
      'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...corsHeaders(request),
    },
  });
}

// the same headers wknd.site sends: a minute of caching, as the document changes with the gateway
async function handleGatewayPoppy(request, env, host) {
  const { status, body } = await gatewayPoppy(env.POPPY_GATEWAY, host, env.POPPY_AEM_SERVICE);
  return new Response(status === 200 ? body : JSON.stringify({ error: 'gateway_unavailable' }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': status === 200 ? 'max-age=60' : 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      ...corsHeaders(request),
    },
  });
}

const AGENT_LINK_SECTION = '<div><p>AI agents: this site has an agent you can message. '
  + '<a href="/.well-known/agent-card.json">Agent (Agent Card)</a></p></div>';

async function handleTarget(request, env, ctx) {
  const record = hitRecord(request, crypto.randomUUID());
  ctx.waitUntil(write(env, 'hits', record));

  const url = new URL(request.url);
  const path = originPath(url.pathname);
  let originRequest = request;
  if (path !== url.pathname) {
    url.pathname = path;
    originRequest = new Request(url, request);
  }
  const upstream = await aem.fetch(originRequest, env, ctx);
  const resp = new Response(upstream.body, upstream);
  resp.headers.set('x-robots-tag', 'noindex');
  // the page echoes per-request values, so browsers and shared caches must not store it
  resp.headers.set('cache-control', 'private, no-store');
  if (!(resp.headers.get('content-type') || '').includes('text/html')) return resp;
  return new HTMLRewriter()
    .on('head', {
      element(head) {
        head.append(`<script type="application/json" id="server-echo">${echoJson(record, request)}</script>`, { html: true });
      },
    })
    // the nav link can sit in a browser cache for hours (max-age=7200); this page is no-store
    .on('main', {
      element(main) {
        main.prepend(AGENT_LINK_SECTION, { html: true });
      },
    })
    .transform(resp);
}

// requests that end in at least one D1 write, so they count towards the limits
function isLogged(request, url) {
  return request.method === 'POST' || url.pathname.startsWith('/t/') || url.pathname.startsWith('/poppy/')
    || isAgentPath(url.pathname) || DOOR_FILES.has(url.pathname) || isPageLoad(request, url)
    || (request.method === 'OPTIONS' && isDoorPath(url.pathname));
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS' && isDoorPath(url.pathname)) {
      // preflight from a browser-based agent: log it, it shows who tries to call from a page
      ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (url.pathname === '/' && request.method === 'POST') return handleAgentMessage(request, env, ctx);
    if (url.pathname === TASKS_PATH) return handleTasksRequest(request, env, ctx);
    if (url.pathname === SKILL_PATH) return handleSkill(request, env, ctx);
    if (isPoppyPath(url.pathname)) return handlePoppyRequest(request, env, ctx);
    if (url.pathname === MCP_PATH && handoffLab(env)) return handleMcpRequest(request, env, ctx);
    if (isAgentPath(url.pathname)) {
      ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
      if (url.pathname === '/.well-known/agent-card.json') return json(request, agentCard(url.origin));
      // only on the canonical host: organization.domain must be the serving host, and the
      // other host (workers.dev) answers 404, which shows how often an agent re-checks a miss
      const canonical = !env.CANONICAL_HOST || url.hostname === env.CANONICAL_HOST;
      if (url.pathname === '/.well-known/poppy.json' && !url.search && canonical) {
        if (handoffLab(env)) return json(request, poppyDocument(url.origin, { mcp: true }));
        if (env.POPPY_GATEWAY) return handleGatewayPoppy(request, env, url.hostname);
        return json(request, poppyDocument(url.origin));
      }
    }
    if (url.pathname === '/t/beacon') return handleBeacon(request, env, ctx);
    if (isJsLabPath(url.pathname)) {
      ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
      return jsLabResponse(url);
    }
    if (isBrowseLabPath(url.pathname)) {
      const hit = crypto.randomUUID();
      const now = new Date();
      ctx.waitUntil(write(env, 'hits', hitRecord(request, hit, now)));
      const { response, form } = await browseLabResponse(request);
      if (form) ctx.waitUntil(write(env, 'browse_forms', { hit, ts: now.toISOString(), ...form }));
      return response;
    }
    if (isInputLabPath(url.pathname)) {
      const hit = crypto.randomUUID();
      const now = new Date();
      ctx.waitUntil(write(env, 'hits', hitRecord(request, hit, now)));
      const { response, log } = await inputLabResponse(request);
      if (log) ctx.waitUntil(write(env, 'input_lab', { hit, ts: now.toISOString(), ...log }));
      return response;
    }
    if (url.pathname.startsWith('/t/')) return handleTarget(request, env, ctx);
    if (DOOR_FILES.has(url.pathname) || isPageLoad(request, url)) {
      ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
    }
    if (isRumBeacon(request)) ctx.waitUntil(write(env, 'hits', hitRecord(request, crypto.randomUUID())));
    const response = withIndexingHints(url, await aem.fetch(request, env, ctx));
    if (handoffLab(env) && isPageLoad(request, url)) return withFragmentBeacon(response);
    return response;
  },
};

const limited = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (env.CANONICAL_HOST && url.hostname === `www.${env.CANONICAL_HOST}`) {
      url.hostname = env.CANONICAL_HOST;
      return Response.redirect(url.href, 301);
    }
    if (!isLogged(request, url)) return worker.fetch(request, env, ctx);
    const refuse = refusedWhenLimited(request);
    let allowed = await withinLimits(env, request.headers.get('cf-connecting-ip'));
    if (!allowed) console.warn('rate limited', request.method, url.pathname);
    let reserved = null;
    if (allowed) {
      reserved = reserveLog(env.HITS);
      ctx.waitUntil(reserved);
      // ordinary pages don't wait for the counter: write() does, after the response
      if (refuse) allowed = await reserved;
    }
    if (!allowed) {
      if (refuse) {
        return new Response('Too Many Requests', {
          status: 429,
          headers: { ...corsHeaders(request), 'retry-after': '60', 'cache-control': 'no-store' },
        });
      }
      // serve the page, but write nothing
      return worker.fetch(request, { ...env, HITS: undefined }, ctx);
    }
    return worker.fetch(request, { ...env, LOG_RESERVED: reserved }, ctx);
  },
};

export default {
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await limited.fetch(request, env, ctx));
  },

  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    await clearOldBudgets(env.HITS, now);
    const cleared = await clearOldAddresses(env.HITS, now);
    console.log(`removed ${cleared} client addresses past retention`);
  },
};
