import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { BadRequest, Conflict, Forbidden, NotFound, Unauthorized } from '../../../errors/httpErrors.js';
import { comparePassword, hashPassword } from '../../../utils/password.js';
import { generateOpaqueToken, hashToken } from '../../../utils/tokens.js';
import { registerSchema } from '../../../validators/customerAuth.validators.js';
import { postgresErrorCode } from '../errors.js';
import type {
  Account,
  AccountInsert,
  AccountKey,
  AuditEntry,
  IdentityRepository,
  IdentityTransaction,
  Realm,
  Session,
} from './repository.js';
import {
  equalDigest,
  identityTokens,
  isOpaque,
  isPublicId,
  makePublicId,
  type IdentitySettings,
} from './tokens.js';

const loginError = () => Unauthorized('Invalid email or password');
const sessionError = () => Unauthorized('Session expired, please log in again');
const factorError = () => Unauthorized('Unable to verify authentication factor');
const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((email) => email.toLowerCase());
const refreshWindowMs = 5000;
const challengeMs = 5 * 60_000;
const enrollmentMs = 10 * 60_000;
const attemptWindowMs = 15 * 60_000;
const maxFactorFailures = 8;
const privileged = (account: Account) =>
  account.realm === 'staff' && (account.staffRole === 'admin' || account.staffRole === 'superadmin');
const usable = (account?: Account): account is Account =>
  !!account?.active && !account.archivedAt && (account.realm === 'customer' || privileged(account));

function parseRefresh(raw: unknown) {
  if (typeof raw !== 'string' || raw.length !== 89) return;
  const [id, secret] = raw.split('.');
  if (isPublicId(id) && isOpaque(secret)) return { id, digest: hashToken(raw) };
}

export function identityProfile(account: Account) {
  const { publicId: id, name, email, phone, address, district, staffRole, realm } = account;
  return realm === 'staff'
    ? { id, name, email, role: staffRole }
    : { id, name, email, phone: phone ?? undefined, address: address ?? '', district: district ?? '' };
}

function validatePassword(password: string) {
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72 || password.includes('\0')) {
    throw BadRequest('Use a password of at least 8 characters and at most 72 UTF-8 bytes');
  }
}

function audit(
  tx: IdentityTransaction,
  event: AuditEntry['event'],
  realm: Realm,
  account?: Account,
  actorKind: AuditEntry['actorKind'] = 'self',
  actorId = account?.id,
) {
  return tx.audit({
    event,
    realm,
    subjectId: account?.id,
    actorKind,
    actorId: actorKind === 'anonymous' || actorKind === 'system' ? null : actorId,
  });
}

export function createIdentityService(repository: IdentityRepository, settings: IdentitySettings, policy: {
  workspaceStaff?: boolean;
  enforceAdministratorMfa?: boolean;
  passwordOnlyStaff?: boolean;
} = {}) {
  const tokens = identityTokens(settings);
  const clock = settings.clock ?? (() => new Date());
  const refreshMs = settings.refreshMs ?? 7 * 86_400_000;
  const usableForApplication = (account?: Account): account is Account =>
    !!account?.active && !account.archivedAt && (account.realm === 'customer' || privileged(account) ||
      Boolean(policy.workspaceStaff && account.realm === 'staff' && account.staffRole));
  // Only a successful password login starts a fresh window. Rotation never changes createdAt.
  const passwordDeadline = (start: Date) => +start + 7 * 86_400_000;
  const lifetime = (realm: Realm, now: Date, start: Date) => policy.passwordOnlyStaff && realm === 'staff'
    ? Math.min(refreshMs, passwordDeadline(start) - +now) : refreshMs;
  const sessionAllowed = (session: Session, account: Account, now: Date) =>
    usableForApplication(account) && !session.revokedAt && session.expiresAt > now &&
    session.generation === account.generation &&
    (policy.passwordOnlyStaff && account.realm === 'staff'
      ? +now < passwordDeadline(session.createdAt)
      : !(account.mfaRequired || (policy.enforceAdministratorMfa && privileged(account))) || session.mfaVerified);
  if (!Number.isSafeInteger(refreshMs) || refreshMs < 1 || refreshMs > 90 * 86_400_000) {
    throw new Error('Invalid refresh lifetime');
  }

  async function create(tx: IdentityTransaction, input: AccountInsert, hash: string) {
    const account = await tx.createAccount(input, hash);
    await audit(tx, 'account.created', account.realm, account, account.realm === 'staff' ? 'system' : 'self');
    return account;
  }

  async function insertAccount<T>(work: (tx: IdentityTransaction) => Promise<T>) {
    try {
      return await repository.transaction(work);
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause ?? error;
      if (
        postgresErrorCode(cause) === '23505' &&
        (cause as { constraint?: string }).constraint === 'identity_realm_email_ux'
      ) {
        throw Conflict('An account with this email already exists', ERROR_CODES.EMAIL_IN_USE);
      }
      throw error;
    }
  }

  async function issue(tx: IdentityTransaction, account: Account, now: Date, mfaVerified = false) {
    const sessionId = makePublicId();
    const refreshToken = sessionId + '.' + generateOpaqueToken();
    await tx.createSession({
      id: sessionId,
      accountId: account.id,
      generation: account.generation,
      tokenHash: hashToken(refreshToken),
      createdAt: now,
      expiresAt: new Date(+now + lifetime(account.realm, now, now)),
      mfaVerified,
    });
    await audit(tx, 'login.succeeded', account.realm, account);
    return {
      kind: 'session' as const,
      user: identityProfile(account),
      sessionId,
      refreshToken,
      refreshLifetimeMs: lifetime(account.realm, now, now),
      accessToken: tokens.sign(account.realm, account.publicId, sessionId, now),
    };
  }

  async function registerCustomer(input: { name: string; email: string; password: string; phone?: string }) {
    const registered = registerSchema.parse(input);
    const email = emailSchema.parse(registered.email);
    validatePassword(registered.password);
    const hash = await hashPassword(registered.password);
    const account = {
      realm: 'customer' as const,
      publicId: makePublicId(),
      name: registered.name,
      email,
      phone: registered.phone || null,
    };
    return insertAccount(async (tx) => issue(tx, await create(tx, account, hash), clock()));
  }

  // Trusted setup interface for isolated commissioning. It is not a staff management endpoint.
  async function provisionStaff(input: {
    name: string;
    email: string;
    password: string;
    role: 'admin' | 'superadmin';
  }) {
    validatePassword(input.password);
    const hash = await hashPassword(input.password);
    const account: AccountInsert = {
      realm: 'staff',
      staffRole: input.role,
      publicId: makePublicId(),
      name: z.string().trim().min(2).parse(input.name),
      email: emailSchema.parse(input.email),
    };
    return identityProfile(await insertAccount((tx) => create(tx, account, hash)));
  }

  async function login(realm: Realm, email: string, password: string) {
    const candidate = await repository.read.findEmail(realm, emailSchema.parse(email));
    // Spend one bcrypt operation for unknown identities as well. Legacy hash costs can differ.
    if (!candidate) await hashPassword(generateOpaqueToken());
    const verified = candidate ? await comparePassword(password, candidate.hash) : false;
    const result = await repository.transaction(async (tx) => {
      const account = candidate && (await tx.findAccount(candidate.account, true));
      if (!usableForApplication(account) || !verified || account.generation !== candidate?.account.generation) {
        await audit(tx, 'login.failed', realm, account, 'anonymous');
        return;
      }
      const now = clock();
      if (policy.passwordOnlyStaff && account.realm === 'staff') return issue(tx, account, now);
      if (policy.enforceAdministratorMfa && privileged(account) && !account.mfaRequired) {
        if (blockedFactor(account, now)) return;
        const existing = await tx.currentFactor(account.id);
        if (existing) await retireFactor(tx, existing.id, now);
        return { kind: 'enrollment' as const, id: account.publicId, ...await provisionFactor(tx, account, now, account) };
      }
      if (!account.mfaRequired) return issue(tx, account, now);

      const factor = await tx.currentFactor(account.id);
      if (!factor || factor.status !== 'active' || blockedFactor(account, now)) {
        await audit(tx, 'mfa.failed', realm, account, 'anonymous');
        return;
      }
      const challengeToken = generateOpaqueToken();
      const expiresAt = new Date(+now + challengeMs);
      await tx.createChallenge({
        id: hashToken(challengeToken),
        accountId: account.id,
        factorId: factor.id,
        generation: account.generation,
        expiresAt,
      });
      return { kind: 'challenge' as const, challengeToken, expiresAt };
    });
    if (!result) throw loginError();
    return result;
  }

  async function authenticatedAccount(realm: Realm, access: unknown) {
    const now = clock();
    const claims = tokens.verify(realm, access, now);
    const view = claims && (await repository.read.findSession(claims.sid));
    if (
      !view ||
      view.account.realm !== realm ||
      view.account.publicId !== claims?.publicId ||
      !sessionAllowed(view.session, view.account, now)
    )
      throw sessionError();
    return view.account;
  }

  async function authenticate(realm: Realm, access: unknown) {
    return identityProfile(await authenticatedAccount(realm, access));
  }

  async function refresh(realm: Realm, raw: unknown, expectedSid?: string) {
    const parsed = parseRefresh(raw);
    if (!parsed || (expectedSid !== undefined && parsed.id !== expectedSid)) throw sessionError();
    const result = await repository.transaction(async (tx) => {
      const view = await tx.findSession(parsed.id);
      if (!view || view.account.realm !== realm) return 'invalid';
      const account = await tx.findAccount(view.account, true);
      const session = (await tx.findSession(parsed.id))?.session;
      const now = clock();
      if (!account || !session || !sessionAllowed(session, account, now)) return 'invalid';
      if (!equalDigest(session.tokenHash, parsed.digest)) {
        const retired = session.retired.find((entry) => equalDigest(entry.digest, parsed.digest));
        if (!retired) return 'invalid';
        if (+now - retired.at < refreshWindowMs) return 'conflict';
        await tx.updateSession(session.id, { revokedAt: now }, now);
        await audit(tx, 'session.replayed', realm, account, 'anonymous');
        return 'invalid';
      }
      const next = session.id + '.' + generateOpaqueToken();
      await tx.updateSession(
        session.id,
        {
          tokenHash: hashToken(next),
          expiresAt: new Date(+now + lifetime(realm, now, session.createdAt)),
          retired: [...session.retired, { digest: session.tokenHash, at: +now }].slice(-32),
        },
        now,
      );
      return {
        kind: 'session' as const,
        user: identityProfile(account),
        sessionId: session.id,
        refreshToken: next,
        refreshLifetimeMs: lifetime(realm, now, session.createdAt),
        accessToken: tokens.sign(realm, account.publicId, session.id, now),
      };
    });
    if (result === 'conflict')
      throw Conflict('Session refresh already in progress', ERROR_CODES.REFRESH_CONFLICT);
    if (result === 'invalid') throw sessionError();
    return result;
  }

  async function logout(realm: Realm, raw: unknown, expectedSid?: string, access?: string) {
    const parsed = parseRefresh(raw);
    const claims = tokens.verify(realm, access, clock());
    const matchesCookie = !parsed || expectedSid === undefined || parsed.id === expectedSid;
    const targetIds = new Set<string>();
    if (parsed && matchesCookie) targetIds.add(parsed.id);
    if (claims && (expectedSid === undefined || claims.sid === expectedSid)) targetIds.add(claims.sid);

    for (const id of targetIds) {
      await repository.transaction(async (tx) => {
        const view = await tx.findSession(id);
        if (!view || view.account.realm !== realm) return;
        const account = await tx.findAccount(view.account, true);
        const session = (await tx.findSession(id))?.session;
        if (!account || !session || session.revokedAt) return;
        const validAccess =
          claims?.sid === id &&
          claims.publicId === account.publicId &&
          (expectedSid === undefined || claims.sid === expectedSid);
        const validRefresh =
          parsed?.id === id &&
          matchesCookie &&
          (equalDigest(session.tokenHash, parsed.digest) ||
            session.retired.some((entry) => equalDigest(entry.digest, parsed.digest)));
        if (!validAccess && !validRefresh) return;
        const now = clock();
        await tx.updateSession(id, { revokedAt: now }, now);
        await audit(tx, 'session.revoked', realm, account);
      });
    }
    return matchesCookie;
  }

  // Lifecycle methods are for trusted server commands. Future HTTP entrypoints must authorize the operator.
  async function setActive(key: AccountKey, enabled: boolean) {
    return repository.transaction(async (tx) => {
      const account = await tx.findAccount(key, true);
      if (!account || account.archivedAt) return false;
      if (account.active === enabled) return true;
      const now = clock();
      if (enabled) await tx.updateAccount(account.id, { active: true }, now);
      else await tx.invalidate(account, now, { active: false });
      await audit(tx, enabled ? 'account.activated' : 'account.deactivated', key.realm, account, 'system');
      return true;
    });
  }

  async function invalidateSessions(key: AccountKey) {
    return repository.transaction(async (tx) => {
      const account = await tx.findAccount(key, true);
      if (!account) return false;
      await tx.invalidate(account, clock());
      await audit(tx, 'sessions.invalidated', key.realm, account, 'system');
      return true;
    });
  }

  async function lockSelf(tx: IdentityTransaction, realm: Realm, access: string) {
    const claims = tokens.verify(realm, access, clock());
    if (!claims) throw sessionError();
    const account = await tx.findAccount({ realm, publicId: claims.publicId }, true);
    const session = (await tx.findSession(claims.sid))?.session;
    if (
      !account ||
      !session ||
      session.accountId !== account.id ||
      !sessionAllowed(session, account, clock())
    ) {
      throw sessionError();
    }
    return { account, session };
  }

  async function verifyPassword(realm: Realm, access: string, password: string) {
    const claims = tokens.verify(realm, access, clock());
    const candidate = claims && (await repository.read.findAccount({ realm, publicId: claims.publicId }));
    const hash = candidate && (await repository.read.readHash(candidate.id));
    if (!candidate || !hash || !(await comparePassword(password, hash))) throw loginError();
    return candidate.generation;
  }

  async function changePassword(realm: Realm, access: string, current: string, next: string) {
    validatePassword(next);
    const generation = await verifyPassword(realm, access, current);
    const hash = await hashPassword(next);
    await repository.transaction(async (tx) => {
      const { account } = await lockSelf(tx, realm, access);
      if (account.generation !== generation) throw sessionError();
      const now = clock();
      await tx.changeHash(account.id, hash, now);
      await tx.invalidate(account, now);
      await audit(tx, 'password.changed', realm, account);
    });
  }

  function blockedFactor(account: Account, now: Date) {
    return (
      !!account.mfaWindowEndsAt && account.mfaWindowEndsAt > now && account.mfaFailures >= maxFactorFailures
    );
  }

  async function failFactor(tx: IdentityTransaction, account: Account, now: Date) {
    const currentWindow = account.mfaWindowEndsAt && account.mfaWindowEndsAt > now;
    await tx.updateAccount(
      account.id,
      {
        mfaFailures: currentWindow ? account.mfaFailures + 1 : 1,
        mfaWindowEndsAt: currentWindow ? account.mfaWindowEndsAt : new Date(+now + attemptWindowMs),
      },
      now,
    );
    await audit(tx, 'mfa.failed', account.realm, account, 'anonymous');
  }

  async function provisionFactor(tx: IdentityTransaction, account: Account, now: Date, actor: Account) {
    const { secret, sealedSecret } = tokens.newFactor(account.id);
    const enrollmentToken = generateOpaqueToken();
    const expiresAt = new Date(+now + enrollmentMs);
    await tx.createFactor({
      accountId: account.id,
      status: 'pending',
      generation: account.generation,
      sealedSecret,
      enrollmentHash: hashToken(enrollmentToken),
      enrollmentExpiresAt: expiresAt,
      createdBy: actor.id,
    });
    await audit(tx, 'mfa.pending', 'staff', account, actor.id === account.id ? 'self' : 'staff', actor.id);
    return { secret, enrollmentToken, expiresAt };
  }

  async function retireFactor(tx: IdentityTransaction, factorId: string, now: Date) {
    await tx.updateFactor(
      factorId,
      { status: 'revoked', sealedSecret: null, enrollmentHash: null, enrollmentExpiresAt: null },
      now,
    );
  }

  async function beginEnrollment(access: string, password: string) {
    const generation = await verifyPassword('staff', access, password);
    return repository.transaction(async (tx) => {
      const { account } = await lockSelf(tx, 'staff', access);
      const now = clock();
      if (
        !privileged(account) ||
        account.generation !== generation ||
        account.mfaRequired ||
        blockedFactor(account, now)
      )
        throw factorError();
      const factor = await tx.currentFactor(account.id);
      if (factor) await retireFactor(tx, factor.id, now);
      return provisionFactor(tx, account, now, account);
    });
  }

  async function confirmEnrollment(key: AccountKey, raw: unknown, code: string) {
    if (key.realm !== 'staff' || !isOpaque(raw)) throw factorError();
    const result = await repository.transaction(async (tx) => {
      const account = await tx.findAccount(key, true);
      const now = clock();
      if (!usable(account) || !privileged(account) || blockedFactor(account, now)) return;
      const factor = await tx.currentFactor(account.id);
      if (
        !factor ||
        factor.status !== 'pending' ||
        factor.generation !== account.generation ||
        !factor.enrollmentExpiresAt ||
        factor.enrollmentExpiresAt <= now ||
        !factor.enrollmentHash ||
        !equalDigest(factor.enrollmentHash, hashToken(raw)) ||
        !factor.sealedSecret
      )
        return;
      const step = tokens.verifiedStep(account.id, factor.sealedSecret, code, now);
      if (step === undefined) return failFactor(tx, account, now);
      const codes = Array.from({ length: 8 }, () => generateOpaqueToken());
      await tx.updateFactor(
        factor.id,
        { status: 'active', lastStep: step, enrollmentHash: null, enrollmentExpiresAt: null },
        now,
      );
      await tx.createRecoveryCodes(factor.id, codes.map(hashToken));
      await tx.updateAccount(account.id, { mfaFailures: 0, mfaWindowEndsAt: null }, now);
      await tx.invalidate(account, now, { mfaRequired: true });
      await audit(tx, 'mfa.activated', 'staff', account);
      return { recoveryCodes: codes };
    });
    if (!result) throw factorError();
    return result;
  }

  async function completeChallenge(raw: unknown, proof: { kind: 'totp' | 'recovery'; value: string }) {
    if (!isOpaque(raw)) throw factorError();
    const digest = hashToken(raw);
    const result = await repository.transaction(async (tx) => {
      const first = await tx.findChallenge(digest);
      if (!first) return;
      const account = await tx.findAccount(first.account, true);
      const row = await tx.findChallenge(digest);
      const now = clock();
      if (
        !usableForApplication(account) ||
        !account.mfaRequired ||
        !row ||
        row.challenge.consumedAt ||
        row.challenge.expiresAt <= now ||
        row.challenge.generation !== account.generation ||
        blockedFactor(account, now)
      )
        return;
      const factor = await tx.currentFactor(account.id);
      if (
        !factor ||
        factor.status !== 'active' ||
        factor.id !== row.challenge.factorId ||
        !factor.sealedSecret
      )
        return;
      if (proof.kind === 'totp') {
        const step = tokens.verifiedStep(account.id, factor.sealedSecret, proof.value, now);
        if (step === undefined || step <= (factor.lastStep ?? -1)) return failFactor(tx, account, now);
        await tx.updateFactor(factor.id, { lastStep: step }, now);
      } else if (proof.kind === 'recovery') {
        if (
          !isOpaque(proof.value) ||
          !(await tx.consumeRecoveryCode(factor.id, hashToken(proof.value), now))
        ) {
          return failFactor(tx, account, now);
        }
        await audit(tx, 'mfa.recovery_used', 'staff', account);
      } else {
        return failFactor(tx, account, now);
      }
      await tx.consumeChallenge(digest, now);
      await tx.updateAccount(account.id, { mfaFailures: 0, mfaWindowEndsAt: null }, now);
      return issue(tx, account, now, true);
    });
    if (!result) throw factorError();
    return result;
  }

  // Phase 4 must verify the target outside this service before handing the replacement secret to that person.
  async function resetEnrollment(operatorAccess: string, operatorPassword: string, target: AccountKey) {
    if (target.realm !== 'staff') throw factorError();
    const operatorClaims = tokens.verify('staff', operatorAccess, clock());
    if (!operatorClaims || operatorClaims.publicId === target.publicId) throw factorError();
    const generation = await verifyPassword('staff', operatorAccess, operatorPassword);
    return repository.transaction(async (tx) => {
      // Order the two account locks identically across concurrent reset requests.
      for (const publicId of [operatorClaims.publicId, target.publicId].sort()) {
        await tx.findAccount({ realm: 'staff', publicId }, true);
      }
      const { account: actor, session } = await lockSelf(tx, 'staff', operatorAccess);
      const account = await tx.findAccount(target);
      if (
        actor.staffRole !== 'superadmin' ||
        actor.generation !== generation ||
        !session.mfaVerified ||
        !usable(account) ||
        !privileged(account) ||
        !account.mfaRequired
      )
        throw factorError();
      const now = clock();
      const factor = await tx.currentFactor(account.id);
      if (factor?.status === 'pending' && factor.enrollmentExpiresAt && factor.enrollmentExpiresAt > now) {
        throw factorError();
      }
      if (factor) await retireFactor(tx, factor.id, now);
      const updated = await tx.invalidate(account, now, { mfaRequired: true });
      await audit(tx, 'mfa.reset', 'staff', account, 'staff', actor.id);
      return provisionFactor(tx, updated, now, actor);
    });
  }

  const managedRole = z.enum(['admin', 'doctor', 'receptionist', 'manager']);

  async function createStaff(access: string, input: unknown) {
    const data = z.object({ name: z.string().trim().min(2).max(160), email: emailSchema,
      password: z.string().max(72), role: managedRole }).strict().parse(input);
    validatePassword(data.password);
    const hash = await hashPassword(data.password);
    return insertAccount(async (tx) => {
      const { account: actor } = await lockSelf(tx, 'staff', access);
      if (!privileged(actor) || (data.role === 'admin' && actor.staffRole !== 'superadmin')) throw Forbidden();
      const account = await tx.createAccount({ name: data.name, email: data.email, staffRole: data.role,
        realm: 'staff', publicId: makePublicId(), createdBy: actor.id }, hash);
      await audit(tx, 'account.created', 'staff', account, 'staff', actor.id);
      return identityProfile(account);
    });
  }

  async function updateStaff(access: string, publicId: string, input: unknown) {
    if (!isPublicId(publicId)) throw NotFound('Staff account not found');
    const data = z.object({ active: z.boolean().optional(), role: managedRole.optional() }).strict()
      .refine((fields) => fields.active !== undefined || fields.role !== undefined, 'Provide a role or active state').parse(input);
    return repository.transaction(async (tx) => {
      const claims = tokens.verify('staff', access, clock());
      if (!claims || claims.publicId === publicId) throw Forbidden();
      for (const key of [claims.publicId, publicId].sort()) await tx.findAccount({ realm: 'staff', publicId: key }, true);
      const { account: actor } = await lockSelf(tx, 'staff', access);
      if (!privileged(actor)) throw Forbidden();
      const target = await tx.findAccount({ realm: 'staff', publicId });
      if (!target || target.archivedAt) throw NotFound('Staff account not found');
      if (target.staffRole === 'superadmin' || (actor.staffRole !== 'superadmin' &&
        (target.staffRole === 'admin' || data.role === 'admin'))) throw Forbidden();
      const now = clock();
      const roleChanged = !!data.role && data.role !== target.staffRole;
      const activeChanged = data.active !== undefined && target.active !== data.active;
      if (!roleChanged && !activeChanged) return identityProfile(target);
      const targetActive = data.active ?? target.active;
      const updated = await tx.invalidate(target, now, { active: targetActive, staffRole: data.role });
      if (activeChanged) await audit(tx, targetActive ? 'account.activated' : 'account.deactivated', 'staff', target, 'staff', actor.id);
      if (roleChanged) await audit(tx, 'sessions.invalidated', 'staff', target, 'staff', actor.id);
      return identityProfile(updated);
    });
  }

  return {
    registerCustomer,
    provisionStaff,
    passwordOnlyStaff: policy.passwordOnlyStaff === true,
    login,
    authenticate,
    authenticatedAccount,
    refresh,
    logout,
    setActive,
    invalidateSessions,
    changePassword,
    beginEnrollment,
    confirmEnrollment,
    completeChallenge,
    resetEnrollment,
    createStaff,
    updateStaff,
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;
