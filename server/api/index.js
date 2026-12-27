// The established Vercel rewrite preserves the original URL. Import only the
// selected application so a Preview invocation never loads MongoDB credentials.
let application;

async function initialize() {
  if (process.env.PRIYOPET_VERCEL_DATASTORE === 'postgres') {
    const { initializeVercelApplication } = await import('../dist/db/postgres/application/vercelRuntime.js');
    return initializeVercelApplication();
  }
  if (process.env.VERCEL_ENV !== 'production' ||
      ![undefined, 'mongo'].includes(process.env.PRIYOPET_VERCEL_DATASTORE)) {
    throw new Error('No approved datastore for this deployment');
  }
  process.env.NODE_ENV ??= 'production';
  const [{ connectDB }, { createApp }] = await Promise.all([
    import('../dist/config/db.js'), import('../dist/app.js'),
  ]);
  await connectDB();
  return createApp();
}

export default async function handler(req, res) {
  application ??= initialize().catch(error => {
    application = undefined;
    throw error;
  });
  let app;
  try {
    app = await application;
  } catch {
    console.error('PriyoPet application initialization failed');
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ success: false, message: 'Service unavailable', errorCode: 'INTERNAL_ERROR' }));
    return;
  }
  app(req, res);
}
