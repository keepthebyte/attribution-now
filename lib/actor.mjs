// Who is driving a request: a person, an AI agent, or an automated fetcher/crawler.
// "Source" (referrer, UTM) says which assistant sent a visit; "actor" says who made it.
// Pure function over request signals, so it runs in the worker, in reports and in node --test.
//
// Actors:
//   crawler       indexes or trains; never on behalf of one person (GPTBot, ClaudeBot)
//   fetcher       fetches a page for one user's question, no browser (ChatGPT-User, Claude-User,
//                 Cursor-GrokBot-HTTP, GrokBot-LinkPreview, Google-Agent's direct fetch)
//                 or builds the link preview for one person's message (facebookexternalhit)
//   agent-hosted  drives a real browser in the lab's cloud for one person (Meta Muse,
//                 ChatGPT Dots, Claude Duet, Google-Agent, Grok Bot, Instinct,
//                 Manus)
//   agent-local   drives the user's own browser (Claude in Chrome); not detectable from
//                 headers today, so only returned when the caller passes a declared hint
//   human         nothing above matched
//
// Confidence: verified (signature checked by the caller), signed (signature present, not
// checked), declared (user agent token; anyone can send it), inferred (heuristics).

/**
 * User agent tokens published by the labs. Order matters: first match wins.
 * An entry matches when the user agent contains `token`, or, when it has one, matches `re`.
 */
export const UA_TOKENS = [
  { token: 'ChatGPT-User', actor: 'fetcher', assistant: 'openai-chatgpt' },
  { token: 'OAI-SearchBot', actor: 'crawler', assistant: 'openai-chatgpt' },
  { token: 'GPTBot', actor: 'crawler', assistant: 'openai-chatgpt' },
  // seen from Claude Duet's cloud browser (Oct 2026), next to a full Chrome user agent
  { token: 'Claude-Agent', actor: 'agent-hosted', assistant: 'anthropic-claude' },
  { token: 'Claude-User', actor: 'fetcher', assistant: 'anthropic-claude' },
  // Gemini Agent fetching a page without its browser (Dec 2026, with network access on):
  // "Mozilla/5.0 (compatible; Google-Agent; +https://…)", no Chrome/, runs no JavaScript
  {
    token: 'Google-Agent-fetch', re: /^Mozilla\/5\.0 \(compatible; Google-Agent\b/, actor: 'fetcher', assistant: 'google-gemini',
  },
  // Gemini Agent's remote browser (Oct 2026), Linux or Android Chrome user agent
  { token: 'Google-Agent', actor: 'agent-hosted', assistant: 'google-gemini' },
  // Gemini chat reads a URL it is given before answering (Nov 2026; plain "Google" in Oct 2026).
  // Not documented by Google; seen from AS15169.
  { token: 'GoogleAgent-URLContext', actor: 'fetcher', assistant: 'google-gemini' },
  { token: 'Claude-SearchBot', actor: 'crawler', assistant: 'anthropic-claude' },
  { token: 'ClaudeBot', actor: 'crawler', assistant: 'anthropic-claude' },
  // Manus's cloud browser (Oct 2026), appended to a Chrome user agent
  { token: 'Manus-User', actor: 'agent-hosted', assistant: 'manus' },
  { token: 'Perplexity-User', actor: 'fetcher', assistant: 'perplexity' },
  { token: 'PerplexityBot', actor: 'crawler', assistant: 'perplexity' },
  // Muse's Personal Agent Protocol client (Nov 2026): reads /.well-known/poppy.json and talks
  // to a site's agent for one person, without a browser
  { token: 'Muse-PersonalAgent', actor: 'fetcher', assistant: 'meta-ai' },
  // Link-card preview after a Muse answer on muse.ai (Dec 2026), from Amazon's network,
  // 13 to 38 seconds after the answer; runs no JavaScript
  { token: 'EctoBot', actor: 'fetcher', assistant: 'meta-ai' },
  { token: 'Meta-ExternalFetcher', actor: 'fetcher', assistant: 'meta-ai' },
  { token: 'Meta-ExternalAgent', actor: 'crawler', assistant: 'meta-ai' },
  // Grok Bot's page fetcher (Dec 2026, CDN logs), from Cursor's published cloud addresses,
  // unsigned. Grok Bot's browser itself sends no name.
  { token: 'Cursor-GrokBot-HTTP', actor: 'fetcher', assistant: 'spacexsi-grok' },
  // Grok's link preview fetcher (Dec 2026, CDN logs), unsigned, from many networks; also asks for icons
  { token: 'GrokBot-LinkPreview', actor: 'fetcher', assistant: 'spacexsi-grok' },
  { token: 'MistralAI-User', actor: 'fetcher', assistant: 'mistral-lechat' },
  // link previews: the Muse app fetches the social card as a person composes a message
  // (Oct 2026). The same fetcher serves Facebook, Messenger and Instagram, so no assistant.
  { token: 'facebookexternalhit', actor: 'fetcher', assistant: null },
  { token: 'WhatsApp/', actor: 'fetcher', assistant: null },
];

/** Signature-Agent origins (Web Bot Auth) we have seen or the labs document. */
export const SIGNATURE_AGENTS = {
  'chatgpt.com': 'openai-chatgpt',
  'api.manus.im': 'manus',
  // Google-Agent's Web Bot Auth experiment, sent as g="https://agent.bot.goog" (Nov 2026)
  'agent.bot.goog': 'google-gemini',
  // Muse's browser signs some visits (Dec 2026); never through home internet providers
  'muse.ai': 'meta-ai',
  // Grok Bot's cloud computer (Cursor), seen when the person routes it through their own device
  'cursorusercontent.com': 'spacexsi-grok',
};

const matchToken = (ua) => UA_TOKENS.find((t) => (t.re ? t.re.test(ua) : ua.includes(t.token)));

const CHROME_BRANDS = /"(Google Chrome|Microsoft Edge|Opera|Brave|Vivaldi|Samsung Internet)"/;
const GENERIC_BOT = /bot\b|crawl|spider|slurp|headless/i;

function signatureHost(value) {
  if (!value) return null;
  const raw = value.trim().replace(/^[a-z0-9_-]+=/i, '').replace(/^"|"$/g, '');
  try {
    return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
  } catch {
    return null;
  }
}

/**
 * Classify one request.
 * @param {object} s signals, using the column names of the worker's hits table:
 *   user_agent, sec_ch_ua, signature_agent, signed (0/1),
 *   plus optional agent_hint (cloud browser label from the page beacon),
 *   signature_verified (boolean, only when the caller checked the key directory) and
 *   declared_actor ('agent-local' when e.g. an extension says so; never guessed here).
 * @returns {{ actor: string, assistant: string|null, confidence: string|null, evidence: string[] }}
 */
export function classify(s = {}) {
  const ua = s.user_agent || '';
  const evidence = [];

  const host = signatureHost(s.signature_agent);
  if (host || s.signed) {
    evidence.push(host ? `signature-agent:${host}` : 'signature');
    const hit = matchToken(ua);
    return {
      // a signed fetcher or crawler keeps its role; anything else signed is a browsing agent
      actor: hit ? hit.actor : 'agent-hosted',
      assistant: SIGNATURE_AGENTS[host] ?? hit?.assistant ?? null,
      confidence: s.signature_verified ? 'verified' : 'signed',
      evidence,
    };
  }

  const token = matchToken(ua);
  if (token) {
    evidence.push(`ua:${token.token}`);
    return {
      actor: token.actor, assistant: token.assistant, confidence: 'declared', evidence,
    };
  }

  if (s.declared_actor === 'agent-local') {
    evidence.push('declared:agent-local');
    return {
      actor: 'agent-local', assistant: s.declared_assistant ?? null, confidence: 'declared', evidence,
    };
  }

  if (s.agent_hint) evidence.push(`hint:${s.agent_hint}`);
  // Headless and embedded Chromium builds send only the "Chromium" brand; branded browsers
  // add their own. Linux x86_64 is what hosted browsers claim, whatever CPU they run on.
  if (s.sec_ch_ua && !CHROME_BRANDS.test(s.sec_ch_ua) && /Linux x86_64/.test(ua)) {
    evidence.push('brand:chromium-only');
  }
  if (evidence.length) {
    return {
      actor: 'agent-hosted', assistant: null, confidence: 'inferred', evidence,
    };
  }

  if (GENERIC_BOT.test(ua)) {
    return {
      actor: 'crawler', assistant: null, confidence: 'declared', evidence: ['ua:generic-bot'],
    };
  }
  return {
    actor: 'human', assistant: null, confidence: null, evidence,
  };
}
