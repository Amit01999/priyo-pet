const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require(process.argv[2] || 'playwright-core');

const origin = 'http://127.0.0.1:5187';
const output = 'docs/upgrade/phase-03b-ui-02-artifacts/interactions';
const capture = process.argv.includes('--capture');

async function verify(browser, id, viewport, run, emulation) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce', ...emulation });
  const denied = [];
  const errors = [];
  let count = 0;
  page.setDefaultTimeout(14000);
  page.setDefaultNavigationTimeout(60000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || url.pathname.startsWith('/api') || req.method() !== 'GET') {
      denied.push(url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  try {
    const btn = (name) => page.getByRole('button', { name, exact: true }).first();
    const field = (name) => page.getByLabel(name, { exact: true }).first();
    const click = async (target) => {
      await (typeof target === 'string' ? btn(target) : target).click();
      count++;
    };
    const fill = async (name, value) => {
      await field(name).fill(value);
      count++;
    };
    const select = async (name, value) => {
      await field(name).selectOption(value);
      count++;
    };
    const see = (text) => page.getByText(text, { exact: true }).first().waitFor();
    const layer = page.getByRole('dialog').last();
    const visit = async (screen) => {
      await page.goto(origin + '/design-preview/' + screen, { waitUntil: 'domcontentloaded' });
      await page.locator('main h1').waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const dismiss = async () => {
      await page.keyboard.press('Escape');
      count++;
    };
    const role = async (name) => {
      await click('Demo role');
      await click(page.getByRole('menuitem', { name, exact: true }));
    };
    const search = async (name, result) => {
      await click('Global search');
      await fill('Search by name, phone or ID', name);
      if (result) await click(layer.getByRole('button', { name: result }).first());
    };
    const shot = async (name, target = page) => {
      await page.evaluate(() => document.fonts.ready);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
      if (capture)
        await target.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
    };
    const intake = async (person, phone, patient) => {
      await fill('Full name *', person);
      await fill('Phone *', phone);
      await fill('Pet name *', patient);
    };
    await run({ page, click, fill, select, see, shot, layer, role, search, visit, dismiss, intake });
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    console.log('PASS', id, count, 'primary interactions');
  } finally {
    await page.close();
  }
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
  const desktop = { width: 1366, height: 930 };
  const chosen = process.argv.find((arg) => /^--case=[A-H]$/.test(arg))?.slice(-1);
  const failures = [];
  async function scenario(id, viewport, steps, emulation) {
    if (chosen && id !== chosen) return;
    try {
      await verify(browser, id, viewport, steps, emulation);
    } catch (error) {
      failures.push(id);
      console.error('Scenario', id, error);
    }
  }
  if (capture) fs.mkdirSync(output, { recursive: true });
  try {
    await scenario('A', desktop, async ({ page, visit, click, fill, select, see, shot, layer, intake, search }) => {
      await visit('clients/new');
      await click('Existing client');
      await fill('Client, phone or pet name', 'Bruno');
      await select('Client', 'CL-2402');
      await click('New client');
      await intake('Review Family A', '01000001001', 'Review pet A');
      await page
        .getByRole('status')
        .getByText(/Nusrat/)
        .waitFor();
      await fill('Phone *', '01000009983');
      const crop = await page.evaluate(async () => {
        const img = new Image();
        img.src = '/design-preview/patients.png';
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 200;
        canvas
          .getContext('2d')
          .drawImage(img, 0, 0, img.naturalWidth / 3, img.naturalHeight / 3, 0, 0, 200, 200);
        return canvas.toDataURL().split(',')[1];
      });
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'Review.png', mimeType: 'image/png', buffer: Buffer.from(crop, 'base64') });
      await fill('Medicine allergies', 'Illustrative warning only');
      await click('Save registration');
      await see('Pet profile');
      await see('Medical alert · Ask the doctor before handling');
      assert.equal(await page.getByText(/Illustrative warning/).count(), 0);
      assert.equal(await page.locator('.thumb').count(), 1);
      await click('New appointment');
      assert.match(
        await layer.getByLabel('Patient', { exact: true }).locator('option:checked').innerText(),
        /Review pet A/,
      );
      await layer.getByLabel('Date', { exact: true }).fill('2026-12-24');
      await select('Time', '15:00');
      await shot('a-new-appointment-en', layer);
      await click('Save appointment');
      await see('Appointment updated');
      await search('Review pet A', /^AP-/);
      await layer.getByText('Review pet A', { exact: true }).waitFor();
      await layer.getByText('Scheduled', { exact: true }).waitFor();
    });
    await scenario('B', desktop, async ({ page, visit, click, see, shot, layer, role, search, dismiss }) => {
      await visit('reception');
      await search('Coco', /^AP-8304/);
      await layer.getByText('Coco', { exact: true }).waitFor();
      await dismiss();
      await search('Imran', /Imran Ali/);
      await see('Upcoming appointments');
      await click(page.getByRole('button', { name: /Appointment details · Coco · AP-8304/ }));
      await click('Check in');
      await see('Appointment updated');
      await role('Doctor');
      await search('Coco', /^Coco · Angora/);
      await see('Medical timeline');
      assert(await page.locator('.historyEntry').count() > 0);
      await search('Coco', /^AP-8304/);
      await layer.getByText('Arrived', { exact: true }).waitFor();
      await shot('b-existing-arrival-en', layer);
      await click('Open consultation');
      assert.match(await page.locator('h1').innerText(), /Consultation.*Coco/);
      await see('Recent visits');
    });
    await scenario('C', desktop, async ({ page, visit, click, fill, select, see, shot, layer, dismiss }) => {
      await visit('consultation');
      await page
        .getByText(/Allergy alert/)
        .first()
        .waitFor();
      await fill('Weight (kg)', '4.2');
      await fill('Clinical notes', 'Fictional consultation observation');
      await click('Save notes');
      await click('Write prescription');
      await select('Templates', 'Routine review');
      await fill('Dose', 'Example only');
      await fill('Frequency', 'Sample text');
      await fill('Duration', 'Sample text');
      await fill('Instructions', 'Fictional document for review');
      await click('Save draft');
      await click('Print preview');
      await layer.getByText('Fictional document for review', { exact: true }).waitFor();
      await shot('c-prescription-preview-en', layer);
      await dismiss();
      await click('Finalize');
      await click('Confirm');
      await see('Finalized');
      await click(page.locator('.versionLog button').first());
      await layer.getByText('Fictional document for review', { exact: true }).waitFor();
    });
    await scenario(
      'D',
      desktop,
      async ({ page, visit, click, select, fill, see, shot, layer, search, dismiss }) => {
        await visit('billing');
        await select('Client', 'CL-2401');
        await select('Patient', 'PT-1042');
      await click('Remove Consultation');
      await click(page.locator('.choice').filter({ hasText: 'Consultation' }));
        await click(page.locator('.choice').filter({ hasText: 'Coat brush' }));
        await fill('Discount ৳', '25.25');
        await fill('Paid ৳', '400.10');
        await select('Payment method', 'bKash');
        await fill('Reference', 'UI-REVIEW-02');
        await see('৳709.65');
        await click('Invoice preview');
        await layer.getByText('৳709.65', { exact: true }).waitFor();
        await dismiss();
        await click('Receipt preview');
        await layer.getByText('৳709.65', { exact: true }).waitFor();
        await shot('d-partial-receipt-en', layer);
        await dismiss();
        await click('Save demo invoice');
        await click('Confirm');
        await layer.getByText('৳709.65', { exact: true }).waitFor();
        const id = await layer
          .locator('.paper b,.paper h2,.paper h3')
          .filter({ hasText: /PP-26-/ })
          .first()
          .textContent();
        await dismiss();
        await search('Nusrat', /Nusrat Jahan/);
        await click('Outstanding only');
        await page
          .getByText(/1,209\.65/)
          .first()
          .waitFor();
        await shot('d-updated-history-en', page.locator('.panel').filter({ has: page.locator('.duePanel') }));
        assert.match(id, /PP-26-/);
      },
    );
    await scenario('E', desktop, async ({ page, visit, click, fill, see, shot, layer, dismiss }) => {
      await visit('inventory');
      await click('Batch details Canora C');
      await layer.getByText('21 units', { exact: true }).first().waitFor();
      await layer.getByText('0 units', { exact: true }).first().waitFor();
      await dismiss();
      await fill('Product, generic, SKU or barcode', 'Petora A');
      await click('Batch details Petora A');
      await layer.getByText('95 units', { exact: true }).first().waitFor();
      await layer.getByText(/1 box/).waitFor();
      await click('Adjustment');
      await fill('Quantity change', '-2');
      await fill('Adjustment reason', 'Fictional count during review');
      await click('Apply in demo');
      await layer.getByText('93 units', { exact: true }).first().waitFor();
      await click('Movement');
      await layer.getByText(/Fictional count during review/).waitFor();
      await shot('e-adjusted-batch-en', layer);
    });
    await scenario(
      'F',
      { width: 1920, height: 1080 },
      async ({ page, visit, click, select, see, shot, layer, dismiss }) => {
        await visit('manager');
        await select('Date range', '7 days');
        await page
          .getByText(/Recognized revenue/)
          .first()
          .waitFor();
        await page.getByText(/Previous period/).waitFor();
        await click(page.locator('.metric').nth(2));
        await layer.getByText('Outstanding invoices', { exact: true }).first().waitFor();
        await dismiss();
        await page.getByText('Gross profit', { exact: true }).waitFor();
        await page.getByText(/Difference/).first().waitFor();
        await shot('f-manager-period-en');
        await click(page.locator('button').filter({ hasText: 'Low stock' }).first());
        await page.waitForURL('**/inventory?filter=Low%20stock');
        await page.locator('main[data-screen="inventory"]').waitFor();
        await page.goBack({ waitUntil: 'domcontentloaded' });
        await click(page.locator('button').filter({ hasText: 'Expiring within 60 days' }).first());
        await page.waitForURL('**/inventory?filter=Expiring%20soon');
        await page.locator('main[data-screen="inventory"]').waitFor();
      },
    );
    await scenario(
      'G',
      { width: 390, height: 844 },
      async ({ page, visit, click, fill, select, see, shot, layer, role, intake, search, dismiss }) => {
        await visit('clients/new');
        await intake('Review Mobile', '01000009984', 'Review pet G');
        await click('Save registration');
        await see('Pet profile');
        await role('Doctor');
        await search('Milo', /^AP-8301/);
        await click('Open consultation');
        await page
          .getByText(/Allergy alert/)
          .first()
          .waitFor();
        await click('Write prescription');
        await select('Templates', 'Routine review');
        await fill('Dose', 'Mobile example');
        await role('Receptionist');
        assert.equal(await page.locator('.noticeToast').count(), 0);
        await click('Create invoice');
        await click(page.locator('.choice').filter({ hasText: 'Coat brush' }));
        await click('View invoice');
        await see('Current invoice');
        await shot('g-mobile-invoice-en');
        await dismiss();
        await role('Doctor');
        await click('Toggle sidebar');
        await click(layer.getByRole('button', { name: 'Prescriptions', exact: true }));
        await click(layer.getByRole('link', { name: 'Prescriptions', exact: true }));
        assert.equal(await page.getByLabel('Dose', { exact: true }).inputValue(), 'Mobile example');
        await see('Unsaved changes');
        await shot('g-returned-draft-en');
      },
      { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
    );
    await scenario(
      'H',
      { width: 768, height: 1024 },
      async ({ page, visit, click, select, fill, see, shot, layer, dismiss }) => {
        await visit('design-system');
        await see('Connection unavailable. Your entries are still on this screen.');
        await select('Review scenario', 'Permission denied');
        await see('This role cannot open the requested record.');
        await shot('h-denied-tablet-en');
        await select('Review scenario', 'Read-only record');
        await see('This historical record can be viewed. Editing is unavailable.');
        await select('Review scenario', 'Stale information');
        await see('This view may be outdated. Refresh before continuing.');
        await click(
          page
            .locator('main .panel')
            .filter({ hasText: 'Review states' })
            .getByRole('button', { name: 'Retry' }),
        );
        await see('Sample refreshed. No records were saved.');
        await select('Review scenario', 'Long content');
        await shot('h-long-amount-tablet-en');
        await click('Remove');
        assert.match(await layer.getAttribute('aria-describedby'), /.+/);
        await see('Remove this sample?');
        await dismiss();
        await click('Test loading');
        assert.equal(await page.locator('button[aria-busy="true"]').isDisabled(), true);
        await page.locator('.noticeToast').getByText('Saved', { exact: true }).waitFor();
        await visit('prescriptions/AP-stale');
        await page.getByText(/This visit is no longer available/).waitFor();
        assert.equal(await page.locator('.rxGrid').count(), 0);
        await visit('reception');
        await click(page.locator('button').filter({ hasText: 'Cash closing' }).first());
        await layer.getByText('Expected cash', { exact: true }).waitFor();
        await page.getByLabel('Counted cash', { exact: true }).fill('5000');
        await layer.getByText('Difference', { exact: true }).waitFor();
        await shot('h-cash-close-en', layer);
        await fill('Notes', 'Fictional cash count');
        await click('Close demo drawer');
        await see('Cash drawer closed');
        await click(page.locator('button').filter({ hasText: 'Cash closing' }).first());
        await layer.getByText('Fictional cash count', { exact: true }).waitFor();
        assert.equal(await layer.getByRole('button', { name: 'Close demo drawer', exact: true }).count(), 0);
      },
    );
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, []);
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
