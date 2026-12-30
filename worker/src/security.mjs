// Browser security headers for every response, and a content security policy for the lab pages the
// worker builds itself (site pages get theirs from head.html). No Referrer-Policy here on purpose:
// referrers are what this site measures.

const HSTS = 'max-age=31557600';

/** The response with the headers that are missing. */
export function withSecurityHeaders(response) {
  const res = new Response(response.body, response);
  res.headers.set('x-content-type-options', 'nosniff');
  // only our own pages may put a page in a frame (clickjacking)
  res.headers.set('x-frame-options', 'SAMEORIGIN');
  if (!res.headers.has('strict-transport-security')) res.headers.set('strict-transport-security', HSTS);
  return res;
}

/** A random nonce for one response. */
export const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));

/** Policy for a lab page: only its own inline script runs, and forms stay on this site. */
export const labPolicy = (nonce) => `script-src 'nonce-${nonce}'; object-src 'none'; base-uri 'none'; `
  + "form-action 'self'; frame-ancestors 'self'";
