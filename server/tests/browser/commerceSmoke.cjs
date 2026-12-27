const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const { createServer } = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const bcrypt = require('bcryptjs');

const root = path.resolve(__dirname, '../../..');
const server = path.join(root, 'server');
const { chromium } = require(process.argv[2] || 'playwright-core');

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await exited;
}

async function ready(child, url) {
  const end = Date.now() + 60_000;
  while (Date.now() < end && child.exitCode === null) {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Local smoke server did not start');
}

async function run() {
  const tmp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'priyopet-commerce-smoke-'));
  let mongo, api, web, browser;
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(POSTGRES_|MONGODB_|CLOUDINARY_|MAIL_|SMTP_|BKASH_|JWT_|COOKIE_|VITE_)/i.test(key),
    ),
  );
  const verifyOrder = process.argv.includes('--verify-order');
  const verifyCampaign = process.argv.includes('--verify-campaign');
  process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
  try {
    mongo = await MongoMemoryServer.create({
      instance: { storageEngine: 'wiredTiger' },
      binary: { version: '7.0.24' },
    });
    await mongoose.connect(mongo.getUri());
    const slug = 'isolated-commerce-smoke';
    const inserted = await mongoose.connection.collection('products').insertOne({
      slug,
      name: 'Browser Commerce Fixture',
      description: 'Isolated product',
      isEnabled: true,
      hasVariants: false,
      priceRegular: 18,
      priceDiscounted: 14.5,
      stock: 5,
      variants: [],
      images: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const port = await freePort();
    const frontendPort = await freePort();
    const backend = 'http://127.0.0.1:' + port;
    const frontend = 'http://127.0.0.1:' + frontendPort;
    // Force the real built entrypoint onto loopback and give dotenv an empty working directory.
    const start = `import { Server } from 'node:net';
      const listen=Server.prototype.listen;
      Server.prototype.listen=function(p,...args) {
        return typeof p==='number' ? listen.call(this,p,'127.0.0.1',...args) : listen.call(this,p,...args);
      };
      await import(${JSON.stringify(pathToFileURL(path.join(server, 'dist/index.js')).href)});`;
    api = spawn(process.execPath, ['--input-type=module', '-e', start], {
      cwd: tmp,
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...cleanEnv,
        NODE_ENV: 'test',
        PORT: String(port),
        MONGODB_URI: mongo.getUri(),
        FRONTEND_URL: frontend,
        JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
        ...(verifyOrder ? { BKASH_MERCHANT_NUMBER: '01700000000' } : {}),
      },
    });
    await ready(api, backend + '/api/health');
    const email = 'commerce-smoke@example.test';
    const password = randomBytes(18).toString('hex');
    const registered = await fetch(backend + '/api/customer/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Smoke Test Customer', email, password }),
    });
    assert.equal(registered.status, 201);
    web = spawn(
      process.execPath,
      [
        path.join(root, 'node_modules/vite/bin/vite.js'),
        '--host',
        '127.0.0.1',
        '--port',
        String(frontendPort),
        '--strictPort',
      ],
      {
        cwd: root,
        windowsHide: true,
        stdio: 'ignore',
        env: { ...cleanEnv, VITE_API_BASE_URL: backend + '/api' },
      },
    );
    await ready(web, frontend);
    browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    page.setDefaultTimeout(40_000);
    page.setDefaultNavigationTimeout(90_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return url.origin === frontend || url.origin === backend ? route.continue() : route.abort();
    });
    await page.goto(frontend + '/shop/' + slug, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Browser Commerce Fixture' }).waitFor();
    await page.getByRole('button', { name: 'কার্টে যোগ করুন' }).click();
    await page.waitForURL('**/account/login');
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL('**/shop/' + slug);
    const add = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url() === backend + '/api/customer/cart/items',
    );
    await page.getByRole('button', { name: 'কার্টে যোগ করুন' }).click();
    assert.equal((await add).status(), 200);
    await page.goto(frontend + '/account/cart', { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Browser Commerce Fixture' }).waitFor();
    const cart = await mongoose.connection
      .collection('carts')
      .findOne({ 'items.productId': inserted.insertedId });
    assert.equal(cart.items[0].quantity, 1);
    const product = await mongoose.connection.collection('products').findOne({ _id: inserted.insertedId });
    assert.equal(product.stock, 5);
    async function openStaffPage() {
      const operator = `commerce-operator-${randomBytes(4).toString('hex')}@example.test`;
      const staffPassword = randomBytes(20).toString('hex');
      await mongoose.connection.collection('admins').insertOne({ email: operator, name: 'Smoke Test Operator',
        passwordHash: await bcrypt.hash(staffPassword, 4), isActive: true, role: 'admin', sessionGeneration: 0 });
      const staff = await browser.newPage({ reducedMotion: 'reduce' });
      staff.on('pageerror', (error) => errors.push(error.message));
      staff.setDefaultTimeout(40_000);
      staff.setDefaultNavigationTimeout(90_000);
      await staff.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return url.origin === frontend || url.origin === backend ? route.continue() : route.abort();
      });
      await staff.goto(frontend + '/admin/login', { waitUntil: 'domcontentloaded' });
      await staff.locator('input[type=email]').fill(operator);
      await staff.locator('input[type=password]').fill(staffPassword);
      await staff.locator('button[type=submit]').click();
      await staff.waitForURL((url) => url.pathname.startsWith('/admin') && url.pathname !== '/admin/login');
      return staff;
    }
    if (verifyOrder) {
      await page.goto(frontend + '/checkout', { waitUntil: 'domcontentloaded' });
      await page.locator('input[name=shippingName]').fill('Smoke Test Customer');
      await page.locator('input[name=shippingPhone]').fill('01700000000');
      await page.locator('input[name=shippingDistrict]').fill('Dhaka');
      await page.locator('textarea[name=shippingAddress]').fill('Synthetic fixture address');
      await page.locator('input[name=paymentReference]').fill('BROWSER-' + randomBytes(8).toString('hex'));
      await page.getByRole('checkbox').check();
      const checkout = page.waitForResponse((response) => response.url() === backend + '/api/customer/orders' && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'অর্ডার জমা দিন' }).click();
      const placed = await checkout;
      assert.equal(placed.status(), 201);
      const order = (await placed.json()).data;
      await page.waitForURL('**/order-confirmation/' + order._id);
      await page.getByText('Pending Verification', { exact: true }).waitFor();
      assert.equal((await mongoose.connection.collection('products').findOne({ _id: inserted.insertedId })).stock, 4);
      assert.equal((await mongoose.connection.collection('carts').findOne({ _id: cart._id })).items.length, 0);

      const staff = await openStaffPage();
      await staff.goto(frontend + '/admin/shop-orders', { waitUntil: 'domcontentloaded' });
      await staff.getByRole('button', { name: 'View', exact: true }).click();
      const patch = (suffix) => staff.waitForResponse((response) => response.url().endsWith(`/shop/orders/${order._id}/${suffix}`)
        && response.request().method() === 'PATCH');
      const verified = patch('verify-payment');
      await staff.getByRole('button', { name: 'Verify Payment' }).click();
      assert.equal((await verified).status(), 200);
      assert.equal((await mongoose.connection.collection('products').findOne({ _id: inserted.insertedId })).stock, 4);
      await staff.getByRole('dialog').waitFor({ state: 'hidden' });
      await staff.getByText('Approved', { exact: true }).waitFor();
      await staff.getByRole('button', { name: 'View', exact: true }).click();
      const cancelled = patch('status');
      await staff.getByRole('button', { name: 'Mark as Cancelled' }).click();
      assert.equal((await cancelled).status(), 200);
      const record = await mongoose.connection.collection('orders').findOne({ _id: new mongoose.Types.ObjectId(order._id) });
      assert.equal(record.orderStatus, 'Cancelled');
      assert.equal(record.paymentStatus, 'Verified');
      assert.equal((await mongoose.connection.collection('products').findOne({ _id: inserted.insertedId })).stock, 5);
      console.log('PASS legacy Chromium checkout, customer pending status, staff payment verification, paid cancellation and single stock restoration');
    }
    if (verifyCampaign) {
      const slug = 'rabies-vaccination-2026';
      const at = Date.now();
      const date = new Date(at + 2 * 86_400_000).toISOString().slice(0, 10);
      await mongoose.connection.collection('campaigns').insertOne({ slug, title: 'Campaign Browser Fixture', sponsor: 'Fixture Sponsor',
        organizer: 'Fixture Organizer', venue: 'Fixture Venue', venueMapQuery: 'Fixture Venue', dates: [date], dailyStartTime: '09:00',
        slotDurationMinutes: 20, maxSlotsPerDay: 3, dayStatus: {}, registrationOpensAt: new Date(at - 86_400_000),
        registrationClosesAt: new Date(at + 86_400_000), slotDurationLocked: false, isActive: true });
      const created = await fetch(`${backend}/api/public/campaigns/${slug}/appointments`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guardianName: 'Browser Campaign Fixture',
          mobileNumber: '01700000000', email: 'campaign-smoke@example.test', petName: 'Fixture Pet', animalType: ['cat'], gender: 'male',
          age: 'y1_3', weight: '3kg', colorMarkings: 'White', previousVaccinationInfo: 'Synthetic', currentHealthStatus: 'healthy',
          hearAboutCampaign: 'facebook', appointmentDate: date, slotNumber: 1, consentAcknowledged: true,
          paymentReference: 'CAM-' + randomBytes(8).toString('hex'), paymentConfirmedByUser: true }) });
      assert.equal(created.status, 201);
      const { id } = (await created.json()).data;
      await page.goto(`${frontend}/campaigns/${slug}`, { waitUntil: 'domcontentloaded' });
      await page.getByText('বর্তমানে ক্যাম্পেইনের অ্যাপয়েন্টমেন্ট বুকিং বন্ধ রয়েছে।', { exact: true }).waitFor();
      assert.equal(await page.locator('#appointment-form form').count(), 0);
      const staff = await openStaffPage();
      await staff.goto(frontend + '/admin/appointments', { waitUntil: 'domcontentloaded' });
      await staff.getByRole('row').filter({ hasText: 'Browser Campaign Fixture' }).getByRole('button', { name: 'View' }).click();
      const verified = staff.waitForResponse((response) => response.url().endsWith(`/appointments/${id}/verify-payment`) && response.request().method() === 'PATCH');
      await staff.getByRole('button', { name: 'Verify Payment' }).click();
      assert.equal((await verified).status(), 200);
      const saved = await mongoose.connection.collection('appointments').findOne({ _id: new mongoose.Types.ObjectId(id) });
      assert.equal(saved.bookingStatus, 'Confirmed');
      assert.equal(saved.paymentStatus, 'Verified');
      console.log('PASS legacy Chromium campaign page preserves the disabled booking UI and staff can verify a synthetic appointment');
    }
    assert.equal(errors.length, 0);
    console.log(
      'PASS legacy MongoDB storefront, sign-in and cart reload in Chromium, with stock unchanged and PostgreSQL unset',
    );
  } finally {
    try {
      await browser?.close();
      await stop(web);
      await stop(api);
      await mongoose.disconnect();
      await mongo?.stop();
    } finally {
      const resolved = await fs.realpath(tmp);
      assert.equal(path.dirname(resolved), await fs.realpath(os.tmpdir()));
      assert(path.basename(resolved).startsWith('priyopet-commerce-smoke-'));
      await fs.rm(resolved, { recursive: true, maxRetries: 3 });
    }
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
