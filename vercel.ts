import { routes, type VercelConfig } from '@vercel/config/v1';

const environment = process.env.VERCEL_ENV;
const profile = process.env.PRIYOPET_WEB_RELEASE_PROFILE;
const enabled = profile === 'staging' || profile === 'production';
if ((environment === 'preview' && profile !== 'staging') ||
    (enabled && profile !== (environment === 'preview' ? 'staging' : environment)) ||
    (profile && !enabled)) {
  throw new Error('Configure the matching PriyoPet profile for this Vercel environment');
}

function backendOrigin() {
  const url = new URL(process.env.PRIYOPET_WEB_API_ORIGIN ?? '');
  if (url.protocol !== 'https:' || url.origin !== process.env.PRIYOPET_WEB_API_ORIGIN ||
      !(url.hostname.endsWith('.vercel.app') || url.hostname === 'api.priyopet.com') ||
      url.hostname === process.env.VERCEL_URL || url.hostname === process.env.VERCEL_BRANCH_URL) {
    throw new Error('Configure a separate backend deployment origin');
  }
  return url.origin;
}

export const config: VercelConfig = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: enabled ? 'npm run build -- --mode postgres-release' : 'npm run build',
  outputDirectory: 'dist',
  ...(profile === 'staging' ? { functions: { 'api/priyopet-preview.mjs': { maxDuration: 70 } } } : {}),
  rewrites: [
    ...(profile === 'staging' ? [routes.rewrite('/api/:path*', '/api/priyopet-preview')] : []),
    ...(profile === 'production' ? [routes.rewrite('/api/(.*)', backendOrigin() + '/api/$1')] : []),
    { source: '/((?!(?:api|design-preview|assets)(?:/|$)|\\.well-known/|.*\\.[^/]+$).*)', destination: '/index.html' },
  ],
};
