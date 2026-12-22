import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/actor.mjs';

// Values as logged in the worker's hits table (Oct 2026)
const CHATGPT_USER = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot';
const CLAUDE_USER = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +claude-user@anthropic.com)';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const CHROMIUM_ONLY = '"Chromium";v="155", "Not(A:Brand";v="24"';
const GOOGLE_CHROME = '"Not:A-Brand";v="8", "Chromium";v="156", "Google Chrome";v="156"';

test('fetchers declare themselves in the user agent', () => {
  assert.deepEqual(classify({ user_agent: CHATGPT_USER }), {
    actor: 'fetcher', assistant: 'openai-chatgpt', confidence: 'declared', evidence: ['ua:ChatGPT-User'],
  });
  assert.equal(classify({ user_agent: CLAUDE_USER }).assistant, 'anthropic-claude');
  assert.equal(classify({ user_agent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)' }).actor, 'crawler');
});

test('a Web Bot Auth signature makes a browsing agent', () => {
  const r = classify({
    user_agent: MAC, sec_ch_ua: GOOGLE_CHROME, signature_agent: '"https://chatgpt.com"', signed: 1,
  });
  assert.deepEqual(r, {
    actor: 'agent-hosted', assistant: 'openai-chatgpt', confidence: 'signed', evidence: ['signature-agent:chatgpt.com'],
  });
  assert.equal(classify({ signature_agent: 'chatgpt.com', signed: 1, signature_verified: true }).confidence, 'verified');
  // dictionary form from the newer drafts
  assert.equal(classify({ signature_agent: 'sig1="https://chatgpt.com"', signed: 1 }).assistant, 'openai-chatgpt');
  // a signed fetcher stays a fetcher
  assert.equal(classify({ user_agent: CHATGPT_USER, signature_agent: '"https://chatgpt.com"', signed: 1 }).actor, 'fetcher');
  // unknown signer: still an agent, assistant unknown
  assert.equal(classify({ user_agent: LINUX, signature_agent: '"https://agent.example"', signed: 1 }).assistant, null);
});

test('Meta Muse is inferred from the cloud browser hint and Chromium-only brand', () => {
  const r = classify({ user_agent: LINUX, sec_ch_ua: CHROMIUM_ONLY, agent_hint: 'arm-software-gpu' });
  assert.deepEqual(r, {
    actor: 'agent-hosted', assistant: null, confidence: 'inferred', evidence: ['hint:arm-software-gpu', 'brand:chromium-only'],
  });
  // server side only, before any beacon
  assert.equal(classify({ user_agent: LINUX, sec_ch_ua: CHROMIUM_ONLY }).actor, 'agent-hosted');
});

test('branded browsers and missing signals stay human', () => {
  assert.equal(classify({ user_agent: LINUX.replace('155', '156'), sec_ch_ua: GOOGLE_CHROME }).actor, 'human');
  assert.equal(classify({ user_agent: MAC, sec_ch_ua: CHROMIUM_ONLY }).actor, 'human');
  assert.equal(classify({ user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }).actor, 'human');
  assert.equal(classify().actor, 'human');
});

test('Claude Duet names itself in an otherwise ordinary Chrome user agent', () => {
  const r = classify({
    user_agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-Agent/1.0) Chrome/156.0.0.0 Safari/537.36',
    sec_ch_ua: GOOGLE_CHROME,
  });
  assert.deepEqual(r, {
    actor: 'agent-hosted', assistant: 'anthropic-claude', confidence: 'declared', evidence: ['ua:Claude-Agent'],
  });
});

test('Google-Agent names itself in a Chrome user agent without client hints', () => {
  const r = classify({
    user_agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko; compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent) Chrome/156.0.8078.47 Safari/537.36',
  });
  assert.deepEqual(r, {
    actor: 'agent-hosted', assistant: 'google-gemini', confidence: 'declared', evidence: ['ua:Google-Agent'],
  });
});

test('Manus names itself and signs its page loads', () => {
  const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36; Manus-User/1.0';
  assert.deepEqual(classify({ user_agent: ua }), {
    actor: 'agent-hosted', assistant: 'manus', confidence: 'declared', evidence: ['ua:Manus-User'],
  });
  const signed = classify({ user_agent: ua, signature_agent: '"https://api.manus.im"', signed: 1 });
  assert.equal(signed.assistant, 'manus');
  assert.equal(signed.confidence, 'signed');
});

test('Google-Agent signatures use the g label and agent.bot.goog', () => {
  const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko; compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent) Chrome/156.0.8078.47 Safari/537.36';
  const r = classify({ user_agent: ua, signature_agent: 'g="https://agent.bot.goog"', signed: 1 });
  assert.equal(r.actor, 'agent-hosted');
  assert.equal(r.assistant, 'google-gemini');
  assert.equal(r.confidence, 'signed');
  assert.deepEqual(r.evidence.slice(0, 1), ['signature-agent:agent.bot.goog']);
});

test("Gemini's URL fetcher is a fetcher, not Google-Agent", () => {
  assert.deepEqual(classify({ user_agent: 'GoogleAgent-URLContext' }), {
    actor: 'fetcher', assistant: 'google-gemini', confidence: 'declared', evidence: ['ua:GoogleAgent-URLContext'],
  });
});

test('local agents are only reported when declared', () => {
  const r = classify({
    user_agent: MAC, sec_ch_ua: GOOGLE_CHROME, declared_actor: 'agent-local', declared_assistant: 'anthropic-claude',
  });
  assert.equal(r.actor, 'agent-local');
  assert.equal(r.assistant, 'anthropic-claude');
  assert.equal(r.confidence, 'declared');
});

test('Muse\'s Poppy client is a fetcher for Meta AI', () => {
  const r = classify({ user_agent: 'Muse-PersonalAgent/0.3' });
  assert.deepEqual([r.actor, r.assistant, r.confidence], ['fetcher', 'meta-ai', 'declared']);
});

test("Muse's link preview fetcher is Meta AI's, not a generic crawler", () => {
  const r = classify({ user_agent: 'EctoBot/1.0 (OpenGraph Preview)' });
  assert.deepEqual([r.actor, r.assistant, r.confidence], ['fetcher', 'meta-ai', 'declared']);
});

test('other bots are crawlers without an assistant', () => {
  const r = classify({ user_agent: 'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)' });
  assert.deepEqual([r.actor, r.assistant], ['crawler', null]);
});

test('link previews are fetchers, not people', () => {
  assert.deepEqual(classify({ user_agent: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' }), {
    actor: 'fetcher', assistant: null, confidence: 'declared', evidence: ['ua:facebookexternalhit'],
  });
  assert.equal(classify({ user_agent: 'WhatsApp/2.23.20.0' }).actor, 'fetcher');
});

test("Google-Agent's direct fetch is a fetcher, its browser an agent", () => {
  const fetch = 'Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)';
  assert.deepEqual(classify({ user_agent: fetch }), {
    actor: 'fetcher', assistant: 'google-gemini', confidence: 'declared', evidence: ['ua:Google-Agent-fetch'],
  });
  const signed = classify({ user_agent: fetch, signature_agent: 'g="https://agent.bot.goog"', signed: 1 });
  assert.deepEqual([signed.actor, signed.assistant, signed.confidence], ['fetcher', 'google-gemini', 'signed']);
});

test('Muse and Grok Bot signatures name their assistant', () => {
  const muse = classify({
    user_agent: LINUX, sec_ch_ua: CHROMIUM_ONLY, signature_agent: '"https://muse.ai"', signed: 1,
  });
  assert.deepEqual([muse.actor, muse.assistant], ['agent-hosted', 'meta-ai']);
  // Muse's Windows face: unsigned it looks like a person
  const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
  assert.equal(classify({
    user_agent: WINDOWS, sec_ch_ua: GOOGLE_CHROME, signature_agent: '"https://muse.ai"', signed: 1,
  }).assistant, 'meta-ai');
  assert.equal(classify({ user_agent: WINDOWS, sec_ch_ua: GOOGLE_CHROME }).actor, 'human');
  const grok = classify({
    user_agent: MAC, sec_ch_ua: GOOGLE_CHROME, signature_agent: '"https://cursorusercontent.com"', signed: 1,
  });
  assert.deepEqual([grok.actor, grok.assistant], ['agent-hosted', 'spacexsi-grok']);
});

test("Grok Bot's HTTP fetcher is Grok's, not a generic crawler", () => {
  assert.deepEqual(classify({ user_agent: 'Cursor-GrokBot-HTTP/1.0' }), {
    actor: 'fetcher', assistant: 'spacexsi-grok', confidence: 'declared', evidence: ['ua:Cursor-GrokBot-HTTP'],
  });
});

test("Grok's link preview fetcher is Grok's, also behind Google's front end", () => {
  ['GrokBot-LinkPreview/1.0', 'GrokBot-LinkPreview/1.0,gzip(gfe)'].forEach((ua) => {
    const r = classify({ user_agent: ua });
    assert.deepEqual([r.actor, r.assistant, r.confidence], ['fetcher', 'spacexsi-grok', 'declared']);
  });
});
