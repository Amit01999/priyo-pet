import { z } from 'zod';
import { assertReleaseIsolation, releaseDatabase, releaseKey, releaseOrigin, releaseRuntimeRole } from './releaseConfig.js';

export const neonMigratorRole = 'priyopet_release_migrator';
export const neonBackupRole = 'priyopet_release_backup';
export const neonCandidateRole = 'priyopet_release_candidate';
export const neonProductionDatabase = 'priyopet_production';
export const productionFrontends = new Set(['https://www.priyopet.com', 'https://priyopet.com']);

export function parseNeonUrl(raw: string, role: 'runtime' | 'candidate' | 'migration' | 'backup',
  profile: 'staging' | 'production' = 'staging') {
  const url = new URL(raw);
  const user = role === 'runtime' ? releaseRuntimeRole : role === 'candidate' ? neonCandidateRole :
    role === 'migration' ? neonMigratorRole : neonBackupRole;
  const database = profile === 'production' ? neonProductionDatabase : releaseDatabase;
  const endpoint = /^(ep-[a-z0-9-]+)\.(?:c-\d+\.)?[a-z0-9-]+\.(?:aws|azure)\.neon\.tech$/.exec(url.hostname);
  const pooled = endpoint?.[1].endsWith('-pooler');
  const tls = url.searchParams.getAll('sslmode');
  if (!endpoint || pooled !== (role === 'runtime' || role === 'candidate') ||
      (role === 'candidate' && profile !== 'production') || !['postgresql:', 'postgres:'].includes(url.protocol) ||
      url.pathname !== '/' + database || url.username !== user || !url.password ||
      (url.port && url.port !== '5432') || url.hash ||
      [...url.searchParams.keys()].some(key => key !== 'sslmode') ||
      tls.length > 1 || (tls.length === 1 && !['require', 'verify-full'].includes(tls[0]))) {
    throw new Error('Unexpected Neon database target');
  }
  return {
    host: url.hostname, port: 5432, database, user,
    password: decodeURIComponent(url.password),
    ssl: { rejectUnauthorized: true } as const,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  };
}

export function readVercelReleaseConfig(env: NodeJS.ProcessEnv) {
  assertReleaseIsolation(env);
  const input = z.object({
    VERCEL_ENV: z.enum(['preview', 'production']),
    PRIYOPET_RELEASE_ENABLED: z.literal('1'),
    PRIYOPET_RELEASE_PROFILE: z.enum(['staging', 'production']),
    PRIYOPET_RELEASE_MODE: z.enum(['candidate', 'live']).optional(),
    PRIYOPET_RELEASE_ORIGIN: releaseOrigin,
    PRIYOPET_NEON_RUNTIME_URL: z.string().min(1),
    PRIYOPET_NEON_RUNTIME_HOST: z.string().min(1),
    PRIYOPET_NEON_POOL_MAX: z.coerce.number().int().min(1).max(8).default(3),
    PRIYOPET_RELEASE_MERCHANT: z.string().regex(/^01[3-9]\d{8}$/).optional(),
    PRIYOPET_RELEASE_CAMPAIGN_BOOKING: z.enum(['0', '1']).default('0'),
    PRIYOPET_SQL_ACCESS_KEY: releaseKey,
    PRIYOPET_SQL_MFA_KEY: releaseKey,
    PRIYOPET_SQL_BACKGROUND_APPROVED: z.enum(['0', '1']).default('0'),
    CRON_SECRET: z.string().min(32).max(256).regex(/^[\w.-]+$/).optional(),
  }).parse(env);
  const production = input.VERCEL_ENV === 'production';
  const mode = production ? input.PRIYOPET_RELEASE_MODE ?? 'candidate' : 'staging';
  const origin = input.PRIYOPET_RELEASE_ORIGIN;
  const database = parseNeonUrl(input.PRIYOPET_NEON_RUNTIME_URL, mode === 'candidate' ? 'candidate' : 'runtime',
    input.PRIYOPET_RELEASE_PROFILE);
  const candidateOrigin = /^https:\/\/priyopet-frontend-candidate-[a-z0-9-]+\.vercel\.app$/.test(origin);
  if (input.PRIYOPET_RELEASE_PROFILE !== (production ? 'production' : 'staging') ||
      database.host !== input.PRIYOPET_NEON_RUNTIME_HOST ||
      productionFrontends.has(origin) !== (mode === 'live') ||
      (mode === 'candidate' && !candidateOrigin) || (!production && input.PRIYOPET_RELEASE_MODE) ||
      (!production && (input.PRIYOPET_RELEASE_MERCHANT || input.PRIYOPET_RELEASE_CAMPAIGN_BOOKING === '1')) ||
      (mode === 'candidate' && (input.PRIYOPET_RELEASE_MERCHANT || input.PRIYOPET_RELEASE_CAMPAIGN_BOOKING === '1' ||
        input.PRIYOPET_SQL_BACKGROUND_APPROVED === '1')) ||
      input.PRIYOPET_RELEASE_MERCHANT === '01700000000' ||
      input.PRIYOPET_SQL_ACCESS_KEY.toLowerCase() === input.PRIYOPET_SQL_MFA_KEY.toLowerCase() ||
      (input.PRIYOPET_SQL_BACKGROUND_APPROVED === '1' && !input.CRON_SECRET)) {
    throw new Error('Incompatible Vercel release settings');
  }
  return {
    profile: input.PRIYOPET_RELEASE_PROFILE, mode, origin,
    merchant: input.PRIYOPET_RELEASE_MERCHANT,
    campaignRegistration: input.PRIYOPET_RELEASE_CAMPAIGN_BOOKING === '1',
    cronSecret: input.PRIYOPET_SQL_BACKGROUND_APPROVED === '1' ? input.CRON_SECRET : undefined,
    database: { ...database, max: input.PRIYOPET_NEON_POOL_MAX },
    identity: {
      accessKey: Buffer.from(input.PRIYOPET_SQL_ACCESS_KEY, 'hex'),
      mfaEncryptionKey: Buffer.from(input.PRIYOPET_SQL_MFA_KEY, 'hex'),
    },
  };
}

export type VercelReleaseConfig = ReturnType<typeof readVercelReleaseConfig>;
