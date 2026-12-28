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

function releaseMode(env) {
  if (env.VERCEL_ENV === 'preview' && env.PRIYOPET_WEB_RELEASE_PROFILE === 'staging' && !env.PRIYOPET_WEB_RELEASE_MODE) return 'staging';
  if (env.VERCEL_ENV !== 'production' || env.PRIYOPET_WEB_RELEASE_PROFILE !== 'production') return;
  return env.PRIYOPET_WEB_RELEASE_MODE === 'live' ? 'live' :
    !env.PRIYOPET_WEB_RELEASE_MODE || env.PRIYOPET_WEB_RELEASE_MODE === 'candidate' ? 'candidate' : undefined;
}

function backendOrigin(env, requestUrl, mode) {
  const raw = env.PRIYOPET_WEB_API_ORIGIN;
  const url = URL.parse(raw ?? '');
  if (!url || raw !== url.origin || url.protocol !== 'https:' || url.port ||
      [requestUrl.hostname, env.VERCEL_URL, env.VERCEL_BRANCH_URL].includes(url.hostname)) return;
  const host = url.hostname;
  const valid = mode === 'staging' ? /^[a-z0-9-]+-git-[a-z0-9-]+\.vercel\.app$/.test(host) :
    mode === 'candidate' ? /^priyopet-backend-candidate-[a-z0-9-]+\.vercel\.app$/.test(host) :
      host === 'api.priyopet.com' || /^priyopet-backend-(?!(?:git|candidate)-)[a-z0-9-]+\.vercel\.app$/.test(host);
  if (!valid) return;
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
    const mode = releaseMode(env);
    if (!mode) return reply(404, 'Route not found');

    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/') || url.pathname === '/api/priyopet-preview') {
      return reply(404, 'Route not found');
    }
    const origin = backendOrigin(env, url, mode);
    if (!origin) return reply(503, 'Release API is not configured');

    for (const name of ['x-vercel-protection-bypass', 'x-vercel-set-bypass-cookie']) url.searchParams.delete(name);
    // The named Vercel rewrite can add its path capture to the query string.
    // Strip only the value that mirrors this request's actual path.
    const capture = url.pathname.slice('/api/'.length);
    url.searchParams.delete('path', capture);
    url.searchParams.delete('path', '/' + capture);
    const destination = new URL(url.pathname + url.search, origin);
    const headers = copyHeaders(request.headers, requestHeaders);
    const cookies = request.headers.get('cookie')?.split(';').map(value => value.trim()).filter(value => refreshCookie.test(value));
    if (cookies?.length) headers.set('cookie', cookies.join('; '));

    try {
      const identity = await token();
      if (!identity) return reply(503, 'Release API authentication is unavailable');
      headers.set('x-vercel-trusted-oidc-idp-token', identity);
      const response = await send(destination, {
        method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(65_000),
        ...(request.body && { body: request.body, duplex: 'half' }),
      });
      if (response.headers.has('x-vercel-error') || (response.status >= 300 && response.status < 400 && response.status !== 304) ||
          (response.status >= 400 && response.headers.get('content-type')?.startsWith('text/html'))) {
        await response.body?.cancel();
        console.warn('PriyoPet release API returned a platform or redirect response', response.status);
        return reply(503, 'Release API is unavailable');
      }

      const outgoing = copyHeaders(response.headers, responseHeaders);
      outgoing.set('cache-control', 'private, no-store');
      for (const cookie of response.headers.getSetCookie()) {
        if (refreshCookie.test(cookie) && !/;\s*domain\s*=/i.test(cookie)) outgoing.append('set-cookie', cookie);
      }
      return new Response(response.body, { status: response.status, headers: outgoing });
    } catch {
      console.warn('PriyoPet release API request failed');
      return reply(503, 'Release API is unavailable');
    }
  };
}

export default { fetch: createPreviewProxy() };
