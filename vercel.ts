import { routes, type VercelConfig } from '@vercel/config/v1';

const environment = process.env.VERCEL_ENV;
const profile = process.env.PRIYOPET_WEB_RELEASE_PROFILE;
const mode = process.env.PRIYOPET_WEB_RELEASE_MODE;
const enabled = profile === 'staging' || profile === 'production';
if ((environment === 'preview' && profile !== 'staging') ||
    (enabled && profile !== (environment === 'preview' ? 'staging' : environment)) ||
    (mode && (profile !== 'production' || !['candidate', 'live'].includes(mode))) ||
    (profile && !enabled)) {
  throw new Error('Configure the matching PriyoPet profile for this Vercel environment');
}

export const config: VercelConfig = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: enabled ? 'npm run build -- --mode postgres-release' : 'npm run build',
  outputDirectory: 'dist',
  ...(enabled ? { functions: { 'api/priyopet-preview.mjs': { maxDuration: 70 } } } : {}),
  rewrites: [
    ...(enabled ? [routes.rewrite('/api/:path*', '/api/priyopet-preview')] : []),
    { source: '/((?!(?:api|design-preview|assets)(?:/|$)|\\.well-known/|.*\\.[^/]+$).*)', destination: '/index.html' },
  ],
};
