import { customerApi, customerSession } from './customerClient';
import type { ApiSuccess } from './client';
import type { CustomerUser } from './types';

export function register(input: { name: string; email: string; password: string; phone?: string }): Promise<void> {
  return customerSession.authenticate('register', input);
}

export function login(email: string, password: string): Promise<void> {
  return customerSession.authenticate('login', { email, password });
}

export async function updateProfile(updates: {
  name?: string;
  phone?: string;
  address?: string;
  district?: string;
}): Promise<void> {
  const { generation } = customerSession.getSnapshot();
  const res = await customerApi.patch<ApiSuccess<{ customer: CustomerUser }>>('/customer/auth/profile', updates);
  customerSession.updateUser(res.data.data.customer, generation);
}
