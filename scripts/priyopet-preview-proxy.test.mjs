import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreviewProxy } from '../api/priyopet-preview.mjs';
import { removePostgresRewriteCapture } from '../server/api/index.js';

const frontend = 'https://frontend-git-crm-example.vercel.app';
const backend = 'https://backend-git-crm-example.vercel.app';
const env = {
  VERCEL_ENV: 'preview',
  PRIYOPET_WEB_RELEASE_PROFILE: 'staging',
  PRIYOPET_WEB_API_ORIGIN: backend,
  VERCEL_BRANCH_URL: new URL(frontend).hostname,
};

test('routes app requests through the protected Preview with server-issued identity', async () => {
  const proxy = createPreviewProxy({ env, token: async () => 'test-platform-identity', send: async (url, options) => {
    assert.equal(url.href, `${backend}/api/customer/auth/refresh?lang=bn`);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'manual');
    assert.equal(new Headers(options.headers).get('x-vercel-trusted-oidc-idp-token'), 'test-platform-identity');
    assert.equal(options.headers.get('cookie'), '__Secure-priyoPgCustomerRefresh=test-old');
    assert.equal(options.headers.get('origin'), frontend);
    assert.equal(options.headers.get('authorization'), 'Bearer test-app-token');
    assert.equal(options.headers.get('idempotency-key'), 'test-request-key');
    assert.equal(options.headers.has('x-forwarded-for'), false);
    assert.equal(options.headers.has('x-vercel-protection-bypass'), false);
    assert.equal(await new Response(options.body).text(), '{"sessionId":"test-session"}');
    const cookies = new Headers({ 'content-type': 'application/json' });
    cookies.append('set-cookie', '__Secure-priyoPgCustomerRefresh=test-new; Secure; HttpOnly; Path=/api/customer/auth');
    cookies.append('set-cookie', '__Secure-priyoPgStaffRefresh=; Secure; HttpOnly; Path=/api/admin/auth');
    cookies.append('set-cookie', '_vercel_jwt=test-browser-protection');
    cookies.append('set-cookie', '__Secure-priyoPgCustomerRefresh=unsafe; Domain=.vercel.app');
    return new Response('{"success":true}', { headers: cookies });
  } });
  const result = await proxy(new Request(`${frontend}/api/customer/auth/refresh?lang=bn&x-vercel-protection-bypass=untrusted`, {
    method: 'POST', body: '{"sessionId":"test-session"}', headers: {
      'content-type': 'application/json', origin: frontend, authorization: 'Bearer test-app-token',
      cookie: '_vercel_jwt=test-browser-protection; __Secure-priyoPgCustomerRefresh=test-old',
      'idempotency-key': 'test-request-key', 'x-forwarded-for': '192.0.2.8',
      'x-vercel-protection-bypass': 'untrusted', 'x-vercel-trusted-oidc-idp-token': 'untrusted',
    },
  }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(result.headers.getSetCookie(), [
    '__Secure-priyoPgCustomerRefresh=test-new; Secure; HttpOnly; Path=/api/customer/auth',
    '__Secure-priyoPgStaffRefresh=; Secure; HttpOnly; Path=/api/admin/auth',
  ]);
});

test('fails closed without a separate branch-specific staging upstream', async () => {
  const forbidden = () => assert.fail('Protection identity and upstream must remain unused');
  const request = new Request(`${frontend}/api/readiness`);
  const cases = [undefined, 'https://priyo-pet-zv4p.vercel.app', `${backend}/api`, `${backend}:444`, frontend,
    'https://backend-git-crm-example.vercel.app.evil.example'];
  for (const target of cases) {
    const proxy = createPreviewProxy({ env: { ...env, PRIYOPET_WEB_API_ORIGIN: target }, token: forbidden, send: forbidden });
    assert.equal((await proxy(request)).status, 503);
  }
  const production = createPreviewProxy({ env: { ...env, VERCEL_ENV: 'production' }, token: forbidden, send: forbidden });
  assert.equal((await production(request)).status, 404);
});

test('preserves report query fields while dropping just the Vercel path capture', async () => {
  const proxy = createPreviewProxy({ env, token: async () => 'test-platform-identity', send: async url => {
    assert.equal(url.pathname, '/api/workspace/reports/daily-finance');
    assert.deepEqual([...url.searchParams], [
      ['from','2026-12-28'],['to','2026-12-28'],['locale','bn-BD'],['path','unexpected-client-value'],
    ]);
    return Response.json({success:true});
  } });
  const response=await proxy(new Request(`${frontend}/api/workspace/reports/daily-finance?from=2026-12-28&to=2026-12-28&locale=bn-BD&path=workspace%2Freports%2Fdaily-finance&path=unexpected-client-value`));
  assert.equal(response.status,200);
});

test('removes a matching backend rewrite capture without dropping other query parameters', () => {
  const request={url:'/api/workspace/reports/daily-finance?from=2026-12-28&to=2026-12-28&0=api%2Fworkspace%2Freports%2Fdaily-finance&0=unrelated'};
  removePostgresRewriteCapture(request);
  assert.equal(request.url,'/api/workspace/reports/daily-finance?from=2026-12-28&to=2026-12-28&0=unrelated');
});

test('preserves API errors and PDF bytes while suppressing platform redirects', async () => {
  const responses = [
    Response.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
    new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="example.pdf"' } }),
    Response.redirect('https://example.test/invalid-destination'),
  ];
  const proxy = createPreviewProxy({ env, token: async () => 'test-platform-identity', send: async () => responses.shift() });
  const request = new Request(`${frontend}/api/customer/orders/test/invoice`);
  const denied = await proxy(request);
  assert.equal(denied.status, 401);
  assert.equal((await denied.json()).message, 'Unauthorized');
  const file = await proxy(request);
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="example.pdf"');
  assert.equal(await file.text(), '%PDF-1.7');
  const redirect = await proxy(request);
  assert.equal(redirect.status, 503);
  assert.equal(redirect.headers.has('location'), false);
});

test('keeps the protected production candidate separate from both Preview and live origins', async () => {
  const front = 'https://priyopet-frontend-candidate-example.vercel.app';
  const upstream = 'https://priyopet-backend-candidate-example.vercel.app';
  const request = new Request(`${front}/api/readiness`);
  const settings = { VERCEL_ENV:'production', PRIYOPET_WEB_RELEASE_PROFILE:'production', PRIYOPET_WEB_API_ORIGIN:upstream };
  const send = async (destination, options) => {
    assert.equal(destination.href, `${upstream}/api/readiness`);
    assert.equal(options.headers.get('x-vercel-trusted-oidc-idp-token'), 'test-production-identity');
    return Response.json({ success:true });
  };
  const token = async () => 'test-production-identity';
  assert.equal((await createPreviewProxy({ env:settings,token,send })(request)).status, 200);
  for (const invalid of [backend,'https://api.priyopet.com','https://priyopet-backend-example.vercel.app']) {
    assert.equal((await createPreviewProxy({ env:{ ...settings,PRIYOPET_WEB_API_ORIGIN:invalid },token,send })(request)).status,503);
  }
  assert.equal((await createPreviewProxy({ env:{ ...settings,PRIYOPET_WEB_RELEASE_MODE:'live' },token,send })(request)).status,503);
});
