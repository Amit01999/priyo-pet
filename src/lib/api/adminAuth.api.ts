import { api, adminSession, type ApiSuccess } from './client';
import type { AdminUser } from './types';

export function login(email: string, password: string): Promise<void> {
  return adminSession.authenticate('login', { email, password });
}

export async function fetchMe(): Promise<AdminUser> {
  const res = await api.get<ApiSuccess<{ admin: AdminUser }>>('/admin/auth/me');
  return res.data.data.admin;
}
