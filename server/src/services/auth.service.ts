import { Admin, type AdminDoc } from '../models/Admin.model.js';
import { RefreshToken } from '../models/RefreshToken.model.js';
import { ADMIN_ROLES, type AdminRole } from '../config/constants.js';
import { comparePassword } from '../utils/password.js';
import { Unauthorized } from '../errors/httpErrors.js';
import { createSessionStore, signSessionAccess, verifySessionAccess } from './session.service.js';
import type { Types } from 'mongoose';

const sessions = createSessionStore(RefreshToken, 'adminId');

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: AdminRole;
}

function toAuthAdmin(admin: AdminDoc & { _id: Types.ObjectId }) {
  if (admin.isActive !== true || !ADMIN_ROLES.includes(admin.role as AdminRole)) {
    throw Unauthorized('Account is no longer active');
  }
  return { id: String(admin._id), name: admin.name, email: admin.email, role: admin.role as AdminRole };
}

async function loadActiveAdmin(id: string) {
  const admin = await Admin.findById(id).select('+sessionGeneration').lean();
  if (!admin) throw Unauthorized('Account is no longer active');
  return { user: toAuthAdmin(admin), sessionGeneration: admin.sessionGeneration ?? 0 };
}

export async function getAdminById(id: string) {
  return (await loadActiveAdmin(id)).user;
}

export async function login(email: string, password: string, userAgent?: string) {
  const account = await Admin.findOne({ email: email.toLowerCase(), isActive: true }).select('+sessionGeneration');
  if (!account || !await comparePassword(password, account.passwordHash)) {
    throw Unauthorized('Invalid email or password');
  }
  const admin = toAuthAdmin(account);
  const session = await sessions.issue(admin.id, account.sessionGeneration ?? 0, userAgent);
  return { admin, ...session, accessToken: signSessionAccess('admin', admin.id, session.sessionId) };
}

export async function refresh(rawToken: unknown, expectedSessionId?: string) {
  const { user: admin, ...session } = await sessions.rotate(rawToken, expectedSessionId, loadActiveAdmin);
  return { admin, ...session, accessToken: signSessionAccess('admin', admin.id, session.sessionId) };
}

export async function logout(rawToken: unknown, expectedSessionId?: string, authorization?: string) {
  const clearCookie = await sessions.revoke(rawToken, expectedSessionId);
  await sessions.revokeFromAccess(authorization, 'admin');
  return clearCookie;
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  const { sub, sid } = verifySessionAccess(token, 'admin');
  const admin = await sessions.authenticate(sid, sub, loadActiveAdmin);
  return { sub, email: admin.email, role: admin.role };
}
