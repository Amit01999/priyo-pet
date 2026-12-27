import { Customer, type CustomerDoc } from '../models/Customer.model.js';
import { CustomerRefreshToken } from '../models/CustomerRefreshToken.model.js';
import { comparePassword, hashPassword } from '../utils/password.js';
import { Unauthorized, Conflict } from '../errors/httpErrors.js';
import { ERROR_CODES } from '../config/constants.js';
import { createSessionStore, signSessionAccess, verifySessionAccess } from './session.service.js';
import type { Types } from 'mongoose';

const sessions = createSessionStore(CustomerRefreshToken, 'customerId');

export interface CustomerAccessTokenPayload {
  sub: string;
  email: string;
  type: 'customer';
}

function toAuthCustomer(customer: CustomerDoc & { _id: Types.ObjectId }) {
  return {
    id: String(customer._id),
    name: customer.name,
    email: customer.email,
    phone: customer.phone ?? undefined,
    address: customer.address,
    district: customer.district,
  };
}

async function signIn(account: CustomerDoc & { _id: Types.ObjectId }, userAgent?: string) {
  const customer = toAuthCustomer(account);
  const session = await sessions.issue(customer.id, account.sessionGeneration ?? 0, userAgent);
  return { customer, ...session, accessToken: signSessionAccess('customer', customer.id, session.sessionId) };
}

export async function register(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
}, userAgent?: string) {
  const email = input.email.toLowerCase();
  const existing = await Customer.exists({ email });
  if (existing) throw Conflict('An account with this email already exists', ERROR_CODES.EMAIL_IN_USE);

  const passwordHash = await hashPassword(input.password);
  try {
    const customer = await Customer.create({ name: input.name, email, phone: input.phone, passwordHash });
    return await signIn(customer, userAgent);
  } catch (error) {
    const duplicate = error as { code?: number; keyPattern?: { email?: number } };
    if (duplicate.code === 11000 && duplicate.keyPattern?.email) {
      throw Conflict('An account with this email already exists', ERROR_CODES.EMAIL_IN_USE);
    }
    throw error;
  }
}

export async function login(email: string, password: string, userAgent?: string) {
  const customer = await Customer.findOne({ email: email.toLowerCase(), isActive: true }).select('+sessionGeneration');
  if (!customer || !await comparePassword(password, customer.passwordHash)) {
    throw Unauthorized('Invalid email or password');
  }
  return signIn(customer, userAgent);
}

export async function refresh(rawToken: unknown, expectedSessionId?: string) {
  const { user: customer, ...session } = await sessions.rotate(rawToken, expectedSessionId, loadActiveCustomer);
  return { customer, ...session, accessToken: signSessionAccess('customer', customer.id, session.sessionId) };
}

export async function logout(rawToken: unknown, expectedSessionId?: string, authorization?: string) {
  const clearCookie = await sessions.revoke(rawToken, expectedSessionId);
  await sessions.revokeFromAccess(authorization, 'customer');
  return clearCookie;
}

export async function verifyCustomerAccessToken(token: string): Promise<CustomerAccessTokenPayload> {
  const { sub, sid } = verifySessionAccess(token, 'customer');
  const customer = await sessions.authenticate(sid, sub, loadActiveCustomer);
  return { sub, email: customer.email, type: 'customer' };
}

async function loadActiveCustomer(id: string) {
  const customer = await Customer.findOne({ _id: id, isActive: true }).select('+sessionGeneration').lean();
  if (!customer) throw Unauthorized('Account is no longer active');
  return { user: toAuthCustomer(customer), sessionGeneration: customer.sessionGeneration ?? 0 };
}

export async function getCustomerById(id: string) {
  return (await loadActiveCustomer(id)).user;
}

export async function updateProfile(
  id: string,
  updates: { name?: string; phone?: string; address?: string; district?: string }
) {
  const customer = await Customer.findOneAndUpdate({ _id: id, isActive: true }, { $set: updates }, { new: true }).lean();
  if (!customer) throw Unauthorized('Account is no longer active');
  return toAuthCustomer(customer);
}
