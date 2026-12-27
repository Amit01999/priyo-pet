import { API_BASE_URL } from './publicClient';
import { createSessionClient } from './sessionClient';
import type { CustomerUser } from './types';

export const customerSession = createSessionClient<CustomerUser>('customer', API_BASE_URL);
export const customerApi = customerSession.api;
