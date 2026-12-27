const knownErrors = {
  '23503': 'foreign_key',
  '23505': 'unique',
  '23514': 'check',
  '23P01': 'exclusion',
  '40001': 'serialization',
  '40P01': 'deadlock',
  '55P03': 'lock_timeout',
  '57014': 'statement_timeout',
} as const;

export function postgresErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : undefined;
}

export function normalizePostgresError(error: unknown) {
  const code = postgresErrorCode(error);
  if (code && Object.hasOwn(knownErrors, code)) return knownErrors[code as keyof typeof knownErrors];
  if (code?.startsWith('08') || code === '57P01') return 'connection';
  if (typeof error === 'object' && error !== null && 'code' in error &&
      (error.code === 'ECONNRESET' || error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT')) {
    return 'connection';
  }
  return 'postgres_error';
}
