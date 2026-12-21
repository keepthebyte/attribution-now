// Search indexing hints for responses from the AEM proxy (aem-proxy.mjs strips every
// x-robots-tag from the origin, so the ones we want are added back here):
//  - the Markdown copy of a page (/why.md, /index.md) points to the HTML page as canonical,
//    so search engines keep one URL while agents can still read the Markdown
//  - building blocks that are not pages (nav, footer, fragments, widgets, .plain.html)
//    are kept out of the index

const NOT_PAGES = /^\/(nav|footer)$|^\/(fragments|widgets)\/|\.plain\.html$/;

export function canonicalFor(url) {
  if (!url.pathname.endsWith('.md')) return null;
  const path = url.pathname.slice(0, -3);
  return `${url.origin}${path === '/index' ? '/' : path}`;
}

export function withIndexingHints(url, response) {
  if (!response.ok) return response;
  const canonical = canonicalFor(url);
  if (canonical) {
    response.headers.set('link', `<${canonical}>; rel="canonical"`);
  } else if (NOT_PAGES.test(url.pathname)) {
    response.headers.set('x-robots-tag', 'noindex');
  }
  return response;
}
