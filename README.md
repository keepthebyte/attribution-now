# attribution.now

A site that helps AI labs improve attribution on outbound links (HTTP referrer + UTM), starting with ChatGPT, Gemini and Claude. See [SPEC.md](SPEC.md) and its decisions log.

Delivered by AEM Edge Delivery Services behind a Cloudflare worker. Data and generated pages come from this repo through BYOM; `/`, `/why`, `/reclaim-direct-traffic` and `/best-practices` are authored in SourceBus.

## Layout

| Path | What |
| --- | --- |
| `data/` | Test catalog, link locations, labs, results (append-only), changelog. JSON schemas in `data/schemas/`. |
| `content/` | Markdown for hand-written pages. `---` separates sections; `{{block:name}}` inserts a generated block. |
| `prompts/templates/` | Copy-paste prompt templates, filled per work item. |
| `lib/` | Data loading, status resolution, prompt rendering, and the reference `addAttribution()` with test vectors. |
| `build/` | `validate.mjs`, `render.mjs` (→ `dist/`), `preview.mjs` (local server), `sourcebus.mjs` (push pages to SourceBus + preview), `publish.mjs` (AEM Admin API), `config.json`. |
| `blocks/`, `scripts/`, `styles/`, `head.html` | EDS site code (from `adobe/aem-boilerplate`). Blocks: `status-table`, `work-item`, `scorecard`, `lab-tiles`, `changelog`, `test-echo`, and `columns (audiences)` for the homepage split. Design system in `DESIGN.md`. Section metadata `Style`: `card` sets a section on a page-coloured card; `analysts` (violet) and `labs` (pink) colour a whole section by audience. `columns (audiences)` puts analysts first; add `labs-first` to swap. |
| `widgets/` | [Widgets](https://www.aem.live/docs/widgets): an authored link to `/widgets/<name>/<name>.html` becomes the widget. `gemini-utm` charts Gemini's Sep 2026 tagging window with a self-hosted Chart.js (`vendor/`), data in `gemini-utm.json`. |
| `worker/` | Cloudflare worker: Adobe's AEM proxy (unchanged, `src/aem-proxy.mjs`) wrapped with the `/t/*` logger, D1 migrations, `export-hits`. |
| `test-kit/` | Target URLs and the manual checklist. |

## Local

```sh
npm install
npm run validate     # schemas + cross-references + every prompt renders
npm test             # reference implementation vectors, status rules, prompts, worker logger
npm run render       # dist/<path>.html for every page (add -- --byom to skip SourceBus paths)
npm run preview      # http://localhost:3000 with blocks, nav/footer and a simulated /t/* echo
npm run lint
```

## How status is computed

Per lab × surface × link location × test: newest result by date; on the same date a verified method (manual, automated, community) beats `reported`; then an exact surface/location beats `*`. A surface cell aggregates its locations (all works → Works, all missing → Missing, mixed → Partial), using verified results where any exist. When only reported results exist, the cell reads **Reported: <finding>**. Web-only tests are `n/a` on native surfaces.

## Push pages to SourceBus

The site's content source is SourceBus (`https://api.aem.live/keepthebyte/sites/attribution-now/source/`). To push rendered pages and preview them (add `--publish` to go live):

```sh
npm run render
AEM_TOKEN=<IMS token> node build/sourcebus.mjs /nav /footer / /why
```

This overwrites the SourceBus document at each path. Once `/`, `/why`, `/reclaim-direct-traffic` and `/best-practices` are edited in SourceBus, don't push them again.

## Infrastructure

Set up per [Cloudflare Setup (worker)](https://www.aem.live/docs/byo-cdn-cloudflare-worker-setup).

- **Domain**: registered at Gandi, nameservers delegated to Cloudflare.
- **Cloudflare** (zone `attribution.now`, Free plan): proxied CNAMEs for `@` and `www` to the `aem.live` origin, Always Use HTTPS, Browser Cache TTL "Respect Existing Headers", one cache rule (hostname contains `attribution.now` → eligible for cache, browser TTL from origin). The worker routes `attribution.now/*` and `www.attribution.now/*`.
- **Markdown for agents**: handled by Cloudflare rules in the dashboard, not by the worker or this repo. Two Single Redirect rules send `GET`/`HEAD` requests with `Accept: text/markdown` to `{path}.md` (`/` goes to `/index.md`) with a 302, and a Response Header Transform rule adds `Vary: Accept`. Redirects run before the worker, so `/t/*` is excluded to keep the logger seeing those requests, and `POST /` is left for the agent door. The older URL Rewrite rules, which returned a 200 at the same URL, are disabled as a rollback.
- **EDS site config** (configuration service; `fstab.yaml` is retired):
  - `content.source`: SourceBus, `https://api.aem.live/keepthebyte/sites/attribution-now/source`
  - `content.overlay`: `https://keepthebyte.github.io/attribution-now` (`markup`, suffix `.html`), deployed by the Build and publish workflow
  - `cdn.prod`: `cloudflare`, `plan: free`, so every publish purges the whole zone
- **Secrets**: `AEM_ADMIN_TOKEN` (admin API key) in the repo's Actions secrets.

Code reaches EDS through the AEM Code Sync GitHub app on every push. To check it, fetch a changed file from `https://main--attribution-now--keepthebyte.aem.page/` (or `{branch}--…`) and look for the change. If sync stalls (seen in October 2026: merges served old code for 15+ minutes and new branches returned 404), push to the branch again, or sync by hand with `curl -X POST -H "Authorization: Bearer $AEM_TOKEN" "https://admin.hlx.page/code/keepthebyte/attribution-now/main/*"`. Don't publish content that needs new block code until the code is live.

The worker limits what it logs (`worker/src/limits.mjs`, limits in `wrangler.toml`): over the limit, lab pages, agent endpoints and posts get a 429, and other pages are served without a log row. The rate limits count per machine, so a client that keeps opening new connections gets past them; a counter in D1 (`log_budget`) therefore caps logged requests at 600 a minute and 5,000 a day (UTC) in total. A burst can leave a gap in `hits`; look for `rate limited` and `log cap reached` in `npm run tail`.

Deploy worker changes with `cd worker && npm run deploy`; schema changes with `npm run migrate`. Export hits with `npm run export-hits -- --since 2026-10-20 --out exports/hits.csv`.

## Privacy

The worker logs `/t/*` requests, page loads across the site, requests for robots.txt, llms.txt and sitemaps, and messages to the agent endpoints: time, path, query, `Referer`, user agent, `Sec-Fetch-*`, `Sec-Purpose`, client hints, signature headers, TLS details, network and country. Browsing-lab form posts keep field names and lengths only. Since Dec 12, 2026 it also stores the client IP address (with its /48 or /24 prefix), to tell which network route an AI agent takes per request. A daily cron removes the full address after 30 days and keeps the prefix. The public notice is `content/privacy.md`: update it when logging changes. CSVs from `export-hits` contain addresses too, so delete old ones. Test pages are `noindex` (metadata and `X-Robots-Tag`) and `no-store`.

## License

[Apache License 2.0](LICENSE) for code, content and data. `worker/src/aem-proxy.mjs` is © Adobe, also Apache-2.0.
