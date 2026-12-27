import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { readReleaseConfig } from '../../src/db/postgres/application/releaseConfig.js';

function fixture(){
  return {
    NODE_ENV:'production',
    PRIYOPET_RELEASE_ENABLED:'1',
    PRIYOPET_RELEASE_PROFILE:'staging',
    PRIYOPET_RELEASE_ORIGIN:'https://staging.priyopet.example.org',
    PRIYOPET_RELEASE_DATABASE_URL:'postgresql://priyopet_release_runtime:fixture-only@db.example.test:5432/priyopet_release',
    PRIYOPET_RELEASE_DATABASE_CA_FILE:'fixture-ca.pem',
    PRIYOPET_SQL_ACCESS_KEY:randomBytes(32).toString('hex'),
    PRIYOPET_SQL_MFA_KEY:randomBytes(32).toString('hex'),
  };
}
it('parses explicit release settings without a default payment merchant',()=>{
  const config=readReleaseConfig(fixture());
  expect(config).toMatchObject({profile:'staging',apiPort:4410,database:{database:'priyopet_release',user:'priyopet_release_runtime'}});
  expect(config.merchant).toBeUndefined();
});
it.each([
  {NODE_ENV:'development'},
  {PRIYOPET_RELEASE_ENABLED:undefined},
  {PRIYOPET_SQL_ISOLATED:'1'},
  {PRIYOPET_SQL_API_DOCS_APPROVED:'1'},
  {PRIYOPET_SQL_SANDBOX_TRANSPORT_APPROVED:'1'},
  {PRIYOPET_RELEASE_ORIGIN:'http://localhost:5176'},
  {PRIYOPET_RELEASE_ORIGIN:'https://clinic.example.org/path'},
  {PRIYOPET_RELEASE_DATABASE_URL:'postgresql://priyopet_test_app:fixture-only@127.0.0.1:55433/priyopet_test'},
  {PRIYOPET_RELEASE_DATABASE_URL:'postgresql://priyopet_release_runtime:fixture-only@db.example.test/priyopet_release?sslmode=disable'},
  {PRIYOPET_RELEASE_MERCHANT:'01700000000'},
])('rejects incompatible settings %o',override=>{
  expect(()=>readReleaseConfig({...fixture(),...override})).toThrow();
});
