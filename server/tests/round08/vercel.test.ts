import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { parseNeonUrl, readVercelReleaseConfig } from '../../src/db/postgres/application/neonConfig.js';
import { configuredPrivateUploads } from '../../src/db/postgres/application/privateUploadStore.js';
import { configuredVercelProviders } from '../../src/db/postgres/application/vercelProviders.js';

const pooled = 'postgresql://priyopet_release_runtime:login-placeholder@ep-priyo-fixture-pooler.us-east-2.aws.neon.tech/priyopet_release?sslmode=require';
const direct = 'postgresql://priyopet_release_migrator:login-placeholder@ep-priyo-fixture.us-east-2.aws.neon.tech/priyopet_release?sslmode=require';

function preview() {
  return {
    VERCEL_ENV: 'preview',
    PRIYOPET_RELEASE_ENABLED: '1',
    PRIYOPET_RELEASE_PROFILE: 'staging',
    PRIYOPET_RELEASE_ORIGIN: 'https://priyopet-preview-branch.vercel.app',
    PRIYOPET_NEON_RUNTIME_URL: pooled,
    PRIYOPET_NEON_RUNTIME_HOST: 'ep-priyo-fixture-pooler.us-east-2.aws.neon.tech',
    PRIYOPET_SQL_ACCESS_KEY: randomBytes(32).toString('hex'),
    PRIYOPET_SQL_MFA_KEY: randomBytes(32).toString('hex'),
  };
}

it('requires TLS with host validation, limits the pool and separates runtime from the direct migration role', () => {
  expect(readVercelReleaseConfig(preview()).database).toMatchObject({ ssl: { rejectUnauthorized: true }, max: 3 });
  expect(parseNeonUrl(direct, 'migration').host).not.toContain('-pooler');
  expect(() => parseNeonUrl(pooled, 'migration')).toThrow();
  expect(() => parseNeonUrl(direct, 'runtime')).toThrow();
  expect(() => parseNeonUrl(pooled.replace('sslmode=require','sslmode=disable'), 'runtime')).toThrow();
  expect(() => readVercelReleaseConfig({...preview(),PRIYOPET_NEON_RUNTIME_HOST:'ep-other-pooler.us-east-2.aws.neon.tech'})).toThrow();
});

it('accepts current Neon compute cluster hostnames and still matches the pinned host', () => {
  const currentPooled = pooled.replace('.us-east-2.', '.c-11.us-east-2.');
  const currentDirect = direct.replace('.us-east-2.', '.c-11.us-east-2.');
  expect(parseNeonUrl(currentDirect, 'migration').host).toBe('ep-priyo-fixture.c-11.us-east-2.aws.neon.tech');
  expect(readVercelReleaseConfig({
    ...preview(), PRIYOPET_NEON_RUNTIME_URL: currentPooled,
    PRIYOPET_NEON_RUNTIME_HOST: 'ep-priyo-fixture-pooler.c-11.us-east-2.aws.neon.tech',
  }).database.host).toBe('ep-priyo-fixture-pooler.c-11.us-east-2.aws.neon.tech');
  expect(() => parseNeonUrl(currentPooled.replace('.c-11.', '.other.'), 'runtime')).toThrow();
});

it.each([
  { PRIYOPET_RELEASE_ORIGIN: 'https://www.priyopet.com' },
  { PRIYOPET_RELEASE_PROFILE: 'production' },
  { PRIYOPET_RELEASE_ENABLED: '0' },
  { PRIYOPET_RELEASE_MERCHANT: '01900000001' },
  { PRIYOPET_RELEASE_CAMPAIGN_BOOKING: '1' },
  { PRIYOPET_NEON_POOL_MAX: '9' },
  { PRIYOPET_SQL_BACKGROUND_APPROVED: '1' },
  { PRIYOPET_SQL_SANDBOX_TRANSPORT_APPROVED: '1' },
])('rejects incompatible Preview settings %o', override => {
  expect(() => readVercelReleaseConfig({...preview(), ...override})).toThrow();
});

it('keeps hosted provider settings inert in Preview and disables unapproved production delivery', () => {
  const env = { PRIYOPET_PROVIDER_CHANNELS_APPROVED: '1', PRIYOPET_PROVIDER_CHANNELS: 'whatsapp,email' };
  expect(configuredVercelProviders({...env, PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED: '1'}, false)).toBeUndefined();
  expect(configuredVercelProviders(env, true)?.dispatch).toBeUndefined();
});

it('signs only the matching staging bucket and binds a single PUT to size, type and checksum without network access', async () => {
  const env = {
    PRIYOPET_PRIVATE_UPLOADS_APPROVED: '1',
    PRIYOPET_PRIVATE_UPLOAD_BUCKET: 'priyopet-fixture-staging',
    PRIYOPET_PRIVATE_UPLOAD_REGION: 'ap-southeast-1',
    PRIYOPET_PRIVATE_UPLOAD_ACCESS_KEY: 'FIXTUREACCESS',
    PRIYOPET_PRIVATE_UPLOAD_SECRET_KEY: 'fixture-secret-never-a-real-key',
  };
  expect(() => configuredPrivateUploads(env, 'production')).toThrow();
  const signer = configuredPrivateUploads(env, 'staging');
  const grant = await signer?.grant({ id: '00000000-0000-4000-8000-000000000001', media_type: 'image/png',
    bytes: 120, checksum: 'a'.repeat(64) });
  expect(grant?.headers).toMatchObject({ 'Content-Type': 'image/png', 'If-None-Match': '*' });
  const url = new URL(grant!.url);
  expect(url.hostname).toBe('priyopet-fixture-staging.s3.ap-southeast-1.amazonaws.com');
  expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  expect(url.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual(
    expect.arrayContaining(['content-type','content-length','if-none-match','x-amz-checksum-sha256']));
});
