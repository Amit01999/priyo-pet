import jwt from 'jsonwebtoken';
import { Types, type Model } from 'mongoose';
import { env } from '../config/env.js';
import { ERROR_CODES } from '../config/constants.js';
import { Conflict, Unauthorized } from '../errors/httpErrors.js';
import { generateOpaqueToken, hashToken } from '../utils/tokens.js';

export type Identity = 'admin' | 'customer';
type LoadActiveAccount<User> = (id: string) => Promise<{ user: User; sessionGeneration: number }>;
const ISSUER = 'priyopet';
const REFRESH_RACE_WINDOW_MS = 5_000;
const RETAINED_REFRESH_HASHES = 32;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const REFRESH_SECRET = /^[a-f\d]{64}$/;

export interface RefreshSession {
  _id: Types.ObjectId;
  adminId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  sessionVersion?: number;
  accountGeneration?: number;
  tokenHash: string;
  previousTokenHashes?: string[];
  rotatedAt?: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent?: string;
}

export function signSessionAccess(identity: Identity, sub: string, sessionId: string): string {
  return jwt.sign({ purpose: 'access', identity, sid: sessionId }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: `priyopet:${identity}`,
    subject: sub,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifySessionAccess(token: string, identity: Identity): { sub: string; sid: string } {
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: `priyopet:${identity}`,
    });
    if (
      typeof claims === 'string' || claims.purpose !== 'access' || claims.identity !== identity ||
      typeof claims.exp !== 'number' || typeof claims.sub !== 'string' || !OBJECT_ID.test(claims.sub) ||
      typeof claims.sid !== 'string' || !OBJECT_ID.test(claims.sid)
    ) {
      throw Unauthorized('Invalid or expired access token');
    }
    return { sub: claims.sub, sid: claims.sid };
  } catch {
    throw Unauthorized('Invalid or expired access token');
  }
}

function parseRefreshToken(token: unknown) {
  if (typeof token !== 'string') return null;
  const [id, secret, extra] = token.split('.');
  if (extra !== undefined || !OBJECT_ID.test(id) || !secret || !REFRESH_SECRET.test(secret)) return null;
  return { id, tokenHash: hashToken(token) };
}

function expiresAt(now: Date): Date {
  return new Date(now.getTime() + env.REFRESH_TOKEN_EXPIRES_IN_DAYS * 86_400_000);
}

export function createSessionStore(
  model: Model<RefreshSession>,
  ownerField: 'adminId' | 'customerId'
) {
  async function issue(ownerId: string, accountGeneration: number, userAgent?: string) {
    const id = new Types.ObjectId();
    const raw = `${id}.${generateOpaqueToken()}`;
    await model.create({
      _id: id,
      [ownerField]: ownerId,
      sessionVersion: 1,
      accountGeneration,
      tokenHash: hashToken(raw),
      expiresAt: expiresAt(new Date()),
      userAgent,
    });
    return { sessionId: String(id), refreshToken: raw };
  }

  async function rotate<User>(rawToken: unknown, expectedSessionId: string | undefined, loadActiveAccount: LoadActiveAccount<User>) {
    const parsed = parseRefreshToken(rawToken);
    if (!parsed || (expectedSessionId !== undefined && expectedSessionId !== parsed.id)) {
      throw Unauthorized('Session expired, please log in again');
    }
    const { id, tokenHash } = parsed;
    const active = { _id: id, sessionVersion: 1, revokedAt: null, expiresAt: { $gt: new Date() } };
    const stored = await model.findOne(active);
    if (!stored) throw Unauthorized('Session expired, please log in again');

    const superseded = stored.tokenHash !== tokenHash;
    if (superseded && !stored.previousTokenHashes?.includes(tokenHash)) {
      throw Unauthorized('Session expired, please log in again');
    }

    const ownerId = stored[ownerField];
    if (!ownerId) throw Unauthorized('Session expired, please log in again');
    const accountId = String(ownerId);
    const accountGeneration = stored.accountGeneration ?? 0;
    const account = await loadActiveAccount(accountId);
    assertGeneration(accountGeneration, account.sessionGeneration);

    if (superseded) {
      if (stored.rotatedAt && Date.now() - stored.rotatedAt.getTime() < REFRESH_RACE_WINDOW_MS) {
        throw Conflict('Session refresh already in progress', ERROR_CODES.REFRESH_CONFLICT);
      }
      await model.updateOne(active, { $set: { revokedAt: new Date() } });
      throw Unauthorized('Session expired, please log in again');
    }

    const now = new Date();
    const next = `${id}.${generateOpaqueToken()}`;
    const updated = await model.updateOne(
      { ...active, expiresAt: { $gt: now }, tokenHash },
      {
        $set: { tokenHash: hashToken(next), rotatedAt: now, expiresAt: expiresAt(now) },
        $push: { previousTokenHashes: { $each: [tokenHash], $slice: -RETAINED_REFRESH_HASHES } },
      }
    );
    // A lifecycle change can commit after the first account read because rotation writes a separate document.
    const currentAccount = await loadActiveAccount(accountId);
    assertGeneration(accountGeneration, currentAccount.sessionGeneration);
    if (!updated.modifiedCount) throw Conflict('Session changed during refresh', ERROR_CODES.REFRESH_CONFLICT);
    return { user: currentAccount.user, sessionId: id, refreshToken: next };
  }

  async function authenticate<User>(sessionId: string, ownerId: string, loadActiveAccount: LoadActiveAccount<User>) {
    const [session, account] = await Promise.all([model.findOne({
      _id: sessionId,
      [ownerField]: ownerId,
      sessionVersion: 1,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).select('accountGeneration').lean(), loadActiveAccount(ownerId)]);
    if (!session) throw Unauthorized('Session expired, please log in again');
    assertGeneration(session.accountGeneration ?? 0, account.sessionGeneration);
    return account.user;
  }

  async function revoke(rawToken: unknown, expectedSessionId?: string): Promise<boolean> {
    const parsed = parseRefreshToken(rawToken);
    if (!parsed) return true;
    if (expectedSessionId !== undefined && expectedSessionId !== parsed.id) return false;
    await model.updateOne(
      {
        _id: parsed.id, sessionVersion: 1, revokedAt: null,
        $or: [{ tokenHash: parsed.tokenHash }, { previousTokenHashes: parsed.tokenHash }],
      },
      { $set: { revokedAt: new Date() } }
    );
    return true;
  }

  async function revokeFromAccess(token: string | undefined, identity: Identity) {
    if (!token?.startsWith('Bearer ')) return;
    let claims: { sub: string; sid: string };
    try {
      claims = verifySessionAccess(token.slice(7), identity);
    } catch {
      return;
    }
    await model.updateOne(
      { _id: claims.sid, [ownerField]: claims.sub, sessionVersion: 1, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }

  return { issue, rotate, authenticate, revoke, revokeFromAccess };
}

function assertGeneration(accountGeneration: number, currentGeneration: number) {
  if (accountGeneration !== currentGeneration) throw Unauthorized('Session expired, please log in again');
}
