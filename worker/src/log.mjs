// Pure helpers for the /t/* logger, kept free of Workers globals so they run under node --test.

const MAX = 2048;
const clip = (v, max = MAX) => (typeof v === 'string' ? v.slice(0, max) : null);
const HIT = /^[0-9a-f-]{36}$/;

/** Unique test URLs /t/<test>/<lab>/<surface>/<location> are served by the page at /t/<test>. */
export function originPath(pathname) {
  const m = pathname.match(/^\/t\/([a-z0-9-]+)\/.*$/);
  return m ? `/t/${m[1]}` : pathname;
}

/** RUM beacons (POST /.rum/<weight>), not the enhancer script GETs. */
export function isRumBeacon(request) {
  return request.method === 'POST' && /^\/\.(rum|optel)\/\d+$/.test(new URL(request.url).pathname);
}

const helloLen = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);

/** Row for the hits table. Deliberately no IP address or cf-connecting-ip. */
export function hitRecord(request, hit, now = new Date()) {
  const url = new URL(request.url);
  const h = request.headers;
  return {
    hit,
    ts: now.toISOString(),
    method: request.method,
    path: clip(url.pathname),
    query: clip(url.search),
    referer: clip(h.get('referer')),
    user_agent: clip(h.get('user-agent')),
    sec_fetch_site: clip(h.get('sec-fetch-site')),
    sec_fetch_dest: clip(h.get('sec-fetch-dest')),
    sec_fetch_mode: clip(h.get('sec-fetch-mode')),
    sec_purpose: clip(h.get('sec-purpose') || h.get('purpose')),
    country: clip(request.cf?.country ?? null),
    // network and self-declaration signals for agents (Web Bot Auth, Client Hints)
    asn: Number.isInteger(request.cf?.asn) ? request.cf.asn : null,
    as_org: clip(request.cf?.asOrganization ?? null),
    accept_language: clip(h.get('accept-language')),
    sec_ch_ua: clip(h.get('sec-ch-ua')),
    sec_ch_ua_platform: clip(h.get('sec-ch-ua-platform')),
    sec_ch_ua_mobile: clip(h.get('sec-ch-ua-mobile')),
    signature_agent: clip(h.get('signature-agent')),
    signature_input: clip(h.get('signature-input')),
    signed: h.has('signature') ? 1 : 0,
    // TLS fingerprint, to match agents against CDN logs (e.g. Fastly's tls_client_ja4).
    // JA4/JA3 come from Cloudflare Bot Management and are null without it;
    // the tls_* hashes are on every plan.
    ja4: clip(request.cf?.botManagement?.ja4 ?? null, 64),
    ja3: clip(request.cf?.botManagement?.ja3Hash ?? null, 64),
    http_protocol: clip(request.cf?.httpProtocol ?? null, 16),
    tls_version: clip(request.cf?.tlsVersion ?? null, 16),
    tls_cipher: clip(request.cf?.tlsCipher ?? null, 64),
    tls_hello_len: helloLen(request.cf?.tlsClientHelloLength),
    tls_ciphers_sha1: clip(request.cf?.tlsClientCiphersSha1 ?? null, 64),
    tls_ext_sha1: clip(request.cf?.tlsClientExtensionsSha1 ?? null, 64),
  };
}

/** Validated row for the beacons table, or null. */
export function beaconRecord(body, now = new Date()) {
  if (!body || typeof body !== 'object' || !HIT.test(body.hit || '')) return null;
  if (typeof body.path !== 'string' || !body.path.startsWith('/t/')) return null;
  return {
    hit: body.hit,
    ts: now.toISOString(),
    path: clip(body.path),
    document_referrer: clip(body.document_referrer),
    search: clip(body.search),
    hash: clip(body.hash),
    agent_hint: clip(body.agent_hint),
    client: body.client && typeof body.client === 'object' ? clip(JSON.stringify(body.client), 4096) : null,
  };
}

/**
 * JSON for <script type="application/json" id="server-echo">, safe inside HTML.
 * The Web Bot Auth headers are echoed back to the requester only (the page is no-store).
 * The raw `Signature` is not stored in the hits table, so it comes from the request.
 */
export function echoJson(record, request = null) {
  return JSON.stringify({
    hit: record.hit,
    referer: record.referer,
    sec_fetch_site: record.sec_fetch_site,
    path: record.path,
    signature_agent: record.signature_agent ?? null,
    signature_input: record.signature_input ?? null,
    signature: clip(request?.headers.get('signature') ?? null),
  }).replace(/</g, '\\u003c');
}

export function insert(table, record) {
  const keys = Object.keys(record);
  return {
    sql: `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    values: keys.map((k) => record[k]),
  };
}
