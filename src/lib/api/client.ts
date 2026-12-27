import axios from 'axios';
import { API_BASE_URL } from './publicClient';
import { createSessionClient } from './sessionClient';
import type { AdminUser } from './types';

export const adminSession = createSessionClient<AdminUser>('admin', API_BASE_URL);
export const api = adminSession.api;

export interface ApiSuccess<T> {
  success: true;
  message?: string;
  data: T;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  errorCode?: string;
  errors?: Record<string, string[]>;
}

export function getApiErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as ApiErrorBody | undefined;
    const firstFieldMessage = body?.errors && Object.values(body.errors).flat().find(Boolean);
    if (firstFieldMessage) return firstFieldMessage;
    if (body?.message) return body.message;
  }
  return fallback;
}

export function getApiErrorCode(error: unknown): string | undefined {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as ApiErrorBody | undefined;
    return body?.errorCode;
  }
  return undefined;
}

export function getApiFieldErrors(error: unknown): Record<string, string[]> | undefined {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as ApiErrorBody | undefined;
    return body?.errors;
  }
  return undefined;
}
