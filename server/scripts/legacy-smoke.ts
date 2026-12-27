import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MongoMemoryServer } from 'mongodb-memory-server';

const root = fileURLToPath(new URL('../../', import.meta.url));
const serverEntry = new URL('../dist/index.js', import.meta.url);
if (!existsSync(serverEntry)) throw new Error('Build the existing backend before running its smoke check.');
process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';

async function loopbackPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitFor(child: ChildProcess, url: string) {
  const limit = Date.now() + 60000;
  while (Date.now() < limit && child.exitCode === null && child.signalCode === null) {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
    if (response?.ok) return response;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Local smoke endpoint failed to start: ${url}`);
}

async function stop(child: ChildProcess | undefined) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill();
  await exited;
}

async function main() {
  const temporaryRoot = await realpath(tmpdir());
  const temporary = await mkdtemp(join(temporaryRoot, 'priyopet-legacy-smoke-'));
  let mongo: MongoMemoryServer | undefined;
  let api: ChildProcess | undefined;
  let web: ChildProcess | undefined;
  try {
    const port = await loopbackPort();
    const frontPort = await loopbackPort();
    const frontend = `http://127.0.0.1:${frontPort}`;
    const backend = `http://127.0.0.1:${port}/api`;
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(
      ([key]) => !/^(POSTGRES_|MONGODB_|CLOUDINARY_|MAIL_|SMTP_|BKASH_|JWT_|COOKIE_)/i.test(key),
    ));
    mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger', launchTimeout: 30000 } });
    // Use the real built startup with a loopback-only listener for this smoke invocation.
    const startup = `
      import { Server } from 'node:net';
      const listen = Server.prototype.listen;
      Server.prototype.listen = function(port, ...args) {
        return typeof port === 'number' ? listen.call(this, port, '127.0.0.1', ...args) : listen.call(this, port, ...args);
      };
      await import(${JSON.stringify(serverEntry.href)});
    `;
    api = spawn(process.execPath, ['--input-type=module', '-e', startup], {
      cwd: temporary, windowsHide: true, stdio: 'ignore', env: {
        ...cleanEnv, NODE_ENV: 'test', PORT: String(port), MONGODB_URI: mongo.getUri(),
        FRONTEND_URL: frontend, JWT_ACCESS_SECRET: 'synthetic-legacy-smoke-jwt-key-no-production',
      },
    });
    const health = await waitFor(api, `${backend}/health`);
    const healthBody = await health.json();
    if (typeof healthBody !== 'object' || healthBody === null || !('success' in healthBody) || healthBody.success !== true) {
      throw new Error('Mongo-backed health check was unsuccessful.');
    }
    const publicResponse = await fetch(`${backend}/public/shop/products`);
    const privateResponse = await fetch(`${backend}/admin/auth/me`);
    if (!publicResponse.ok || privateResponse.status !== 401) throw new Error('Unexpected public or protected route response.');
    console.log('PASS: existing MongoDB startup, public catalogue API and protected admin route without PostgreSQL configuration.');

    const browser = [
      process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium',
    ].find((path) => path && existsSync(path));
    if (!browser) { console.log('UNVERIFIED: installed Chromium not found for browser smoke.'); return; }

    web = spawn(process.execPath, [
      join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(frontPort), '--strictPort',
    ], { cwd: root, windowsHide: true, stdio: 'ignore', env: { ...cleanEnv, VITE_API_BASE_URL: backend } });
    await waitFor(web, frontend);
    for (const [index, [path, content]] of [['/shop', 'Pet Accessories Shop'], ['/admin/login', 'Admin Panel']].entries()) {
      const { stdout } = await promisify(execFile)(browser, [
        '--headless', '--disable-gpu', '--disable-background-networking', '--disable-extensions', '--no-first-run',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
        `--user-data-dir=${join(temporary, `browser-${index}`)}`, '--virtual-time-budget=15000', '--dump-dom',
        frontend + path,
      ], { windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
      if (!stdout.includes(content)) throw new Error(`Chromium smoke did not render ${path}.`);
      console.log(`PASS: Chromium rendered ${path}.`);
    }
  } finally {
    await stop(web);
    await stop(api);
    await mongo?.stop();
    const resolved = await realpath(temporary);
    if (dirname(resolved) !== temporaryRoot || !basename(resolved).startsWith('priyopet-legacy-smoke-')) {
      console.error('Unexpected path for legacy smoke cleanup.');
      process.exitCode = 1;
    } else {
      await rm(resolved, { recursive: true, maxRetries: 3 });
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Legacy smoke failed.');
  process.exitCode = 1;
});
