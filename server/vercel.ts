const schedule = process.env.VERCEL_ENV === 'production' &&
  process.env.PRIYOPET_VERCEL_DATASTORE === 'postgres' &&
  process.env.PRIYOPET_RELEASE_ENABLED === '1' &&
  process.env.PRIYOPET_RELEASE_PROFILE === 'production' &&
  process.env.PRIYOPET_RELEASE_MODE === 'live' &&
  process.env.PRIYOPET_SQL_BACKGROUND_APPROVED === '1';

export const config = {
  framework: null,
  installCommand: 'npm ci',
  buildCommand: 'npm run build',
  functions: {
    'api/index.js': {
      maxDuration: 60,
      includeFiles: 'assets/fonts/**',
      excludeFiles: '{postgres.local,tests,scripts}/**',
    },
  },
  rewrites: [{ source: '/(.*)', destination: '/api' }],
  ...(schedule ? { crons: [
    { path: '/api/internal/maintenance', schedule: '*/5 * * * *' },
    ...(process.env.PRIYOPET_PROVIDER_CHANNELS_APPROVED === '1' && process.env.PRIYOPET_SQL_OUTBOUND_DISPATCH_APPROVED === '1' ?
      [{ path: '/api/internal/delivery', schedule: '* * * * *' }] : []),
  ] } : {}),
};
