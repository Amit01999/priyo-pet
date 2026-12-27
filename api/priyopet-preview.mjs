import { getVercelOidcToken } from '@vercel/oidc';

const requestHeaders = [
  'accept', 'authorization', 'content-type', 'idempotency-key', 'if-match', 'if-none-match',
  'if-modified-since', 'if-range', 'origin', 'range',
];
const responseHeaders = [
  'accept-ranges', 'content-disposition', 'content-language', 'content-range', 'content-security-policy',
  'content-type', 'etag', 'last-modified', 'retry-after', 'www-authenticate', 'x-content-type-options',
];
const refreshCookie = /^__Secure-priyoPg(?:Staff|Customer)Refresh=/;

function reply(status, message) {
  return Response.json({ success: false, message }, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function backendOrigin(env, requestUrl) {
  const raw = env.PRIYOPET_WEB_API_ORIGIN;
  const url = URL.parse(raw ?? '');
  if (!url || raw !== url.origin || url.protocol !== 'https:' || url.port ||
      !/^[a-z0-9-]+-git-[a-z0-9-]+\.vercel\.app$/.test(url.hostname) ||
      [requestUrl.hostname, env.VERCEL_URL, env.VERCEL_BRANCH_URL].includes(url.hostname)) return;
  return url.origin;
}

function copyHeaders(source, names) {
  const headers = new Headers();
  for (const name of names) {
    const value = source.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

export function createPreviewProxy({ env = process.env, token = getVercelOidcToken, send = fetch } = {}) {
  return async function proxy(request) {
    if (env.VERCEL_ENV !== 'preview' || env.PRIYOPET_WEB_RELEASE_PROFILE !== 'staging') {
      return reply(404, 'Route not found');
    }

    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/') || url.pathname === '/api/priyopet-preview') {
      return reply(404, 'Route not found');
    }
    const origin = backendOrigin(env, url);
    if (!origin) return reply(503, 'Staging API is not configured');

    for (const name of ['x-vercel-protection-bypass', 'x-vercel-set-bypass-cookie']) url.searchParams.delete(name);
    const destination = new URL(url.pathname + url.search, origin);
    const headers = copyHeaders(request.headers, requestHeaders);
    const cookies = request.headers.get('cookie')?.split(';').map(value => value.trim()).filter(value => refreshCookie.test(value));
    if (cookies?.length) headers.set('cookie', cookies.join('; '));

    try {
      const identity = await token();
      if (!identity) return reply(503, 'Staging API authentication is unavailable');
      headers.set('x-vercel-trusted-oidc-idp-token', identity);
      const response = await send(destination, {
        method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(65_000),
        ...(request.body && { body: request.body, duplex: 'half' }),
      });
      if (response.headers.has('x-vercel-error') || (response.status >= 300 && response.status < 400 && response.status !== 304) ||
          (response.status >= 400 && response.headers.get('content-type')?.startsWith('text/html'))) {
        await response.body?.cancel();
        console.warn('PriyoPet staging API returned a platform or redirect response', response.status);
        return reply(503, 'Staging API is unavailable');
      }

      const outgoing = copyHeaders(response.headers, responseHeaders);
      outgoing.set('cache-control', 'private, no-store');
      for (const cookie of response.headers.getSetCookie()) {
        if (refreshCookie.test(cookie) && !/;\s*domain\s*=/i.test(cookie)) outgoing.append('set-cookie', cookie);
      }
      return new Response(response.body, { status: response.status, headers: outgoing });
    } catch {
      console.warn('PriyoPet staging API request failed');
      return reply(503, 'Staging API is unavailable');
    }
  };
}

export default { fetch: createPreviewProxy() };
