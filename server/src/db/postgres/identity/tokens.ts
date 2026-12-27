import { createCipheriv, createDecipheriv, createSecretKey, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Secret, TOTP } from 'otpauth';
import type { Realm } from './repository.js';

export const identityIssuer = 'priyopet-postgres-identity';
export const isPublicId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
export const isOpaque = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const makePublicId = () => randomBytes(12).toString('hex');
export const equalDigest = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

export type IdentitySettings = {
  accessKey: Buffer;
  mfaEncryptionKey: Buffer;
  accessSeconds?: number;
  refreshMs?: number;
  clock?: () => Date;
};

export function identityTokens(settings: IdentitySettings) {
  if (
    settings.accessKey.length < 32 ||
    settings.mfaEncryptionKey.length !== 32 ||
    settings.accessKey.equals(settings.mfaEncryptionKey)
  )
    throw new Error('Invalid identity key configuration');
  const jwtKey = createSecretKey(settings.accessKey);
  const factorKey = createSecretKey(settings.mfaEncryptionKey);
  const ttl = settings.accessSeconds ?? 15 * 60;
  if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > 3600) throw new Error('Invalid access token lifetime');
  const audience = (realm: Realm) => 'priyopet-pg:' + realm;

  return {
    sign(realm: Realm, sub: string, sid: string, now: Date) {
      const iat = Math.floor(now.getTime() / 1000);
      return jwt.sign({ purpose: 'access', realm, sid, iat, exp: iat + ttl }, jwtKey, {
        algorithm: 'HS256',
        issuer: identityIssuer,
        audience: audience(realm),
        subject: sub,
      });
    },
    verify(realm: Realm, token: unknown, now: Date) {
      if (typeof token !== 'string' || token.length > 4096) return;
      try {
        const claims = jwt.verify(token, jwtKey, {
          algorithms: ['HS256'],
          issuer: identityIssuer,
          audience: audience(realm),
          clockTimestamp: Math.floor(now.getTime() / 1000),
        });
        if (
          typeof claims !== 'string' &&
          claims.realm === realm &&
          claims.purpose === 'access' &&
          typeof claims.exp === 'number' &&
          isPublicId(claims.sub) &&
          isPublicId(claims.sid)
        ) {
          return { publicId: claims.sub, sid: claims.sid };
        }
      } catch {
        // Expose a single authentication failure at the service boundary.
      }
    },
    newFactor(accountId: string) {
      const secret = new Secret({ size: 20 });
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', factorKey, nonce, { authTagLength: 16 });
      cipher.setAAD(Buffer.from(accountId));
      const ciphertext = Buffer.concat([cipher.update(secret.base32, 'utf8'), cipher.final()]);
      const sealedSecret = Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
      return { secret: secret.base32, sealedSecret };
    },
    verifiedStep(accountId: string, sealedSecret: string, code: string, now: Date) {
      if (!/^\d{6}$/.test(code)) return;
      const packed = Buffer.from(sealedSecret, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', factorKey, packed.subarray(0, 12), {
        authTagLength: 16,
      });
      decipher.setAAD(Buffer.from(accountId));
      decipher.setAuthTag(packed.subarray(12, 28));
      const secret = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
      const totp = new TOTP({ secret: Secret.fromBase32(secret), algorithm: 'SHA1', digits: 6, period: 30 });
      const timestamp = now.getTime();
      const offset = totp.validate({ token: code, timestamp, window: 1 });
      if (offset !== null) return Math.floor(timestamp / 30_000) + offset;
    },
  };
}
