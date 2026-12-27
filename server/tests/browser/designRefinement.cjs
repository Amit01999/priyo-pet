const { chromium } = require(process.argv[2] || 'playwright-core');
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:5187',
  url = origin + '/design-preview/';
const targets = [
  'admin',
  'doctor',
  'reception',
  'manager',
  'clients',
  'clients/new',
  'clients/CL-2401',
  'pets/PT-1042',
  'appointments',
  'consultation',
  'prescriptions',
  'billing',
  'inventory',
  'design-system',
];
const dir = path.resolve('docs/upgrade/phase-03b-ui-01-01-artifacts');
const viewports = [
  [1366, 768], [1920, 1080], [768, 1024], [390, 844],
  [360, 800], [1024, 768], [1280, 800], [1440, 900],
];

// Deliberately scrollable tables are checked at the cell and page boundaries.
// The control-name check is a smoke test, not an accessibility tree audit.
function inspectLayout() {
  const main = document.querySelector('main');
  const controls = document.querySelectorAll('button,a,select,textarea,input');
  const regions = document.querySelectorAll(
    'main button, main .panel, main .field, main .notice, main .metric, .topbar, ' +
      '.topbar button, .rail button, .records td, main .status, .calRow.now > span',
  );
  return {
    pageOverflow: document.documentElement.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth + 1,
    clipped: [...regions].filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 3)
      .map((e) => e.className),
    unnamed: [...controls].filter((e) =>
      e.getClientRects().length && !e.innerText && !e.getAttribute('aria-label') &&
      !e.title && !e.closest('label') && !e.getAttribute('aria-labelledby') && !e.querySelector('[alt]'),
    ).map((e) => e.outerHTML.slice(0, 130)),
  };
}
const blocked = [],
  errors = [];
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(16000);
    page.setDefaultNavigationTimeout(55000);
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log('page error', e.message.slice(0, 250));
    });
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('console error', m.text().slice(0, 130));
    });
    await page.route('**/*', (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin !== origin || req.method() !== 'GET' || u.pathname.startsWith('/api/')) {
        blocked.push(u.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const size = (width, height) => page.setViewportSize({ width, height });
    async function visit(target, lang = 'en') {
      if (page.url().startsWith(url))
        await page.evaluate((v) => localStorage.setItem('priyopet.preview.display', v), lang + '-BD');
      else
        await page.addInitScript((l) => {
          if (!localStorage.getItem('priyopet.preview.display'))
            localStorage.setItem('priyopet.preview.display', l);
        }, lang + '-BD');
      await page.goto(url + target, { waitUntil: 'domcontentloaded' });
      await page.locator('main h1').first().waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        const p = document.querySelector('.portrait');
        if (p) {
          const m = getComputedStyle(p).backgroundImage.match(/^url\("(.*)"\)$/);
          if (m) {
            const img = new Image();
            img.src = m[1];
            await img.decode();
          }
        }
      });
      await page.waitForTimeout(120);
    }
    const btn = (name) => page.getByRole('button', { name, exact: true }).first();
    const click = async (name) => btn(name).click();
    const field = (name) => page.getByLabel(name, { exact: true }).first();
    const fill = async (name, v) => field(name).fill(v);
    const visible = async (name) => page.getByText(name, { exact: true }).first().waitFor();
    const modal = page.getByRole('dialog').last();
    const escape = () => page.keyboard.press('Escape');
    const role = async (name) => {
      await click('Demo role');
      await page.getByRole('menuitem', { name, exact: true }).click();
    };
    if (process.argv.includes('--matrix')) {
      let cases = 0;
      for (const target of targets) {
        await size(1366, 768);
        await visit(target);
        for (const lang of ['en', 'bn']) {
          if (lang === 'bn') await page.locator('.langToggle').click();
          await page.waitForFunction((l) => document.documentElement.lang === l + '-BD', lang);
          for (const [w, h] of viewports) {
            await size(w, h);
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(95);
            const result = await page.evaluate(inspectLayout);
            assert.deepEqual(result, { pageOverflow: false, clipped: [], unnamed: [] },
              [target, lang, w, h, JSON.stringify(result)].join(' '));
            cases++;
          }
        }
      }
      assert.equal(cases, 224);
      assert.deepEqual(blocked, []);
      assert.deepEqual(errors, []);
      console.log('PASS 224 layouts, no API, external calls or uncaught page errors');
      return;
    }
    const captures = process.argv.includes('--capture');
    const states = path.join(dir, 'interactions');
    if (captures) fs.mkdirSync(states, { recursive: true });
    let checks = 0;
    const state = async (name, region) => {
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(125);
      const trouble = await page.evaluate(() => {
        const over = [
          ...document.querySelectorAll(
            'main button,main .panel,.pp-layer,.pp-layer button,.notice,.posSummary,.clinicalBar',
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 3)
          .map((e) => e.className);
        return [document.documentElement.scrollWidth > innerWidth, ...over];
      });
      assert.deepEqual(trouble, [false], name + ' overflowing ' + JSON.stringify(trouble));
      if (captures)
        await (region || page).screenshot({ path: path.join(states, name + '.png'), animations: 'disabled' });
      checks++;
    };
    const focused = async () =>
      assert(
        await page.evaluate(() => {
          const el = document.activeElement,
            box = el.getBoundingClientRect();
          const front = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return front === el || el.contains(front);
        }),
      );
    const active = async () => assert.equal(await page.locator('aside [aria-current=page]').count(), 1);

    {
      await size(360, 800);
      await visit('prescriptions');
      await active();
      const top = await page.evaluate(() =>
        ['.patientContext .patient', '.patientContext .notice', '.rxMain input', '.rxActions'].map(
          (s) => document.querySelector(s).getBoundingClientRect().top,
        ),
      );
      assert(top[0] < top[1] && top[1] < top[2] && top[2] < top[3]);
      assert((await page.locator('.patientContext').innerText()).includes('Latest weight'));
      await visible('Unavailable · expired batch');
      await state('rx-mobile-en');
      await field('Templates').selectOption('Routine review');
      await fill('Dose', 'Sample A');
      await fill('Frequency', 'Sample B');
      await fill('Duration', 'Sample C');
      await fill('Instructions', 'Demo only · no treatment instructions');
      await fill('Follow-up date', '2026-12-30');
      await page.locator('textarea').focus();
      await focused();
      await page.locator('.clinicalBar').click();
      await modal.getByText('Latest weight').waitFor();
      await escape();
      await page.locator('.patientContext .link').click();
      await fill('Clinical notes', 'Demo observation');
      await fill('Weight (kg)', '4.2');
      await click('Write prescription');
      assert.equal(await field('Dose').inputValue(), 'Sample A');
      await visible('Unsaved changes');
      await click('Save draft');
      await visible('Draft');
      await size(1366, 900);
      await page.locator('.noticeToast').waitFor({ state: 'hidden' });
      await state('prescription-draft-en', page.locator('.rxGrid'));
      await click('Finalize');
      await modal.getByText(/AP-8301/).waitFor();
      await click('Confirm');
      await visible('Finalized');
      assert(await btn('Finalize amendment').isDisabled());
      await fill('Instructions', 'Amended sample only');
      await click('Finalize amendment');
      await click('Confirm');
      await page.locator('.versionLog button').nth(1).waitFor();
      await page.locator('.noticeToast').waitFor({ state: 'hidden' });
      await state('prescription-versions-en', page.locator('.rxGrid'));
      await page.locator('.versionLog button').first().click();
      await modal.getByText('Demo only · no treatment instructions').waitFor();
      await escape();
      await click('Switch language');
      await size(390, 844);
      await page.evaluate(() => scrollTo(0, 0));
      await page.locator('.noticeToast').waitFor({ state: 'hidden' });
      await state('rx-mobile-bn');
      await visit('prescriptions');
      const combo = page.getByRole('combobox', { name: 'Search medicine or generic name' });
      await combo.fill('Alpha');
      await combo.press('ArrowDown');
      await combo.press('Enter');
      await visible('Unsaved changes');
      await role('Receptionist');
      assert(!(await page.locator('main').innerText()).includes('Doctor commissions'));
      await role('Doctor');
      await click('Prescriptions');
      await visible('Unsaved changes');
      await page.locator('.rxSelection').getByText('Felora A').waitFor();
      console.log('PASS prescription order, navigation recovery, autocomplete, versions, role change');
      await size(390, 844);
      await visit('billing');
      const bar = page.locator('.posSummary');
      assert((await bar.innerText()).includes('785.00'));
      assert(await page.locator('.choice').filter({ hasText: 'Canora C' }).isDisabled());
      await page.locator('.choice').filter({ hasText: 'Coat brush' }).click();
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      assert((await bar.boundingBox()).y < 135);
      await state('pos-summary-en');
      await click('View invoice');
      await modal.waitFor();
      await click('Go to payment');
      await page.waitForTimeout(180);
      await focused();
      await fill('Discount ৳', '25.25');
      await fill('Paid ৳', '400.10');
      await visible('৳709.65');
      await field('Payment method').selectOption('bKash');
      await fill('Reference', 'DEMO-TEST-01');
      await modal.getByText('Partial', { exact: true }).waitFor();
      await modal.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await state('pos-partial-en');
      await click('Receipt preview');
      await modal.locator('.thermal').waitFor();
      await state('receipt-en', modal.locator('.thermal'));
      await escape();
      await click('Save demo invoice');
      await click('Confirm');
      await modal.getByText('৳709.65').waitFor();
      await escape();
      await size(768, 1024);
      await visit('billing', 'bn');
      await page.locator('.posSummary button').click();
      await page.locator('#paymentInput').fill('৪০০');
      await modal.locator('.totals').waitFor();
      await state('pos-tablet-bn');
      await escape();
      await focused();
      await size(1366, 900);
      await visit('billing');
      await fill('Discount ৳', '25.25');
      await fill('Paid ৳', '400.10');
      await visible('৳359.65');
      await state('pos-desktop-en', page.locator('.sale>.panel').last());
      await field('Unit').selectOption('100');
      await page.getByRole('alert').waitFor();
      assert(await btn('Save demo invoice').isDisabled());
      console.log('PASS sticky POS, exact partial balance, receipt, keyboard and insufficient stock');
    }

    {
      await size(1366, 940);
      await visit('inventory');
      await click('Batch details Canora C');
      await modal.getByText('21 units', { exact: true }).first().waitFor();
      await modal.getByText('0 units', { exact: true }).first().waitFor();
      await state('expired-batch-en', modal);
      await escape();
      await focused();
      await click('Batch details Petora A');
      await modal.getByText('95 units', { exact: true }).first().waitFor();
      await state('mixed-lots-en', modal);
      await click('Adjustment');
      await fill('Quantity change', '-96');
      await fill('Adjustment reason', 'Test count');
      assert(await btn('Apply in demo').isDisabled());
      await fill('Quantity change', '-2');
      await click('Apply in demo');
      await modal.getByText('93 units', { exact: true }).first().waitFor();
      await escape();
      await role('Receptionist');
      await click('Pharmacy');
      await page.getByRole('link', { name: 'Inventory', exact: true }).click();
      await click('Batch details Petora A');
      assert(!(await modal.innerText()).includes('Cost'));
      await modal.getByText('93 units', { exact: true }).first().waitFor();
      await escape();
      await role('Administrator');
      await click('Toggle sidebar');
      await active();
      await click('Toggle sidebar');
      await page.locator('.metric').nth(1).click();
      await modal.waitFor();
      await state('collections-en', modal);
      await escape();
      await click('Notifications');
      await modal.getByText('Waiting patients').click();
      await modal.waitFor({ state: 'hidden' });
      assert.equal(await field('Status').inputValue(), 'Arrived');
      await active();
      await role('Manager');
      await field('Date range').selectOption('7 days');
      await page
        .locator('.comparison')
        .getByText(/Previous period/)
        .waitFor();
      await size(768, 1024);
      await visit('inventory', 'bn');
      await page.locator('button.textLink').filter({ hasText: 'Petora A' }).click();
      await modal.waitFor();
      await state('stock-tablet-bn');
      await escape();
      console.log('PASS quantity, reason, cost boundary, navigation, notifications and reporting');
      await size(1366, 900);
      await visit('consultation');
      await fill('Weight (kg)', '4.2');
      await fill('Symptoms', 'Sample observation only');
      await fill('Diagnosis', 'Demo record · awaiting review');
      await fill('Clinical notes', 'Synthetic note for owner walkthrough');
      await click('Save notes');
      await page.locator('.noticeToast').waitFor({ state: 'hidden' });
      await state('consultation-en', page.locator('main'));
      await size(390, 844);
      await visit('clients');
      await click('Global search');
      const q = modal.getByRole('searchbox');
      await q.fill('Milo');
      await state('search-en');
      await q.fill('no-match-0000');
      await visible('No matching records');
      await state('empty-en');
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        assert(await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')));
      }
      await escape();
      await modal.waitFor({ state: 'hidden' });
      await focused();
      await page.keyboard.press('Control+k');
      await modal.getByRole('searchbox').fill('Nusrat');
      await page.keyboard.press('Enter');
      await visible('Client details');
      await size(320, 480);
      await visit('prescriptions');
      await state('reflow-rx-en');
      await visit('billing', 'bn');
      await page.locator('.posSummary button').click();
      await modal.waitFor();
      await page.locator('#paymentInput').focus();
      await focused();
      await state('reflow-pos-bn');
      await escape();
      console.log('PASS keyboard, modal, clinical notes, short viewport and reflow');
    }

    {
      await size(1366, 920);
      await visit('clients/CL-2401');
      await click('Outstanding only');
      await visible('PP-26-4094');
      await state('family-balance-en', page.locator('.panel').filter({ has: page.locator('.duePanel') }));
      await page.locator('.line').filter({ hasText: 'PP-26-4094' }).first().click();
      await modal.getByText(/Simba/).waitFor();
      await escape();
      await click('View all invoices');
      await click('Next page');
      await visible('PP-26-4094');
      await role('Doctor');
      await page.keyboard.press('Control+k');
      await modal.getByRole('searchbox').fill('Nusrat');
      await modal.getByRole('searchbox').press('Enter');
      await visible('Client details');
      assert.equal(await page.locator('.duePanel').count(), 0);
      await visit('pets/PT-1042', 'bn');
      await page.locator('.historyEntry summary').first().click();
      await state('timeline-bn', page.locator('main'));
      await page.locator('.timelineDates input').first().fill('2026-12-23');
      assert.equal(await page.locator('.historyEntry').count(), 0);
      await visit('clients/new');
      await click('Save registration');
      assert.equal(await page.evaluate(() => document.activeElement.name), 'name');
      await state('validation-en');
      await fill('Full name *', 'Example family');
      await fill('Phone *', '01000001001');
      await page
        .getByRole('status')
        .getByText(/Nusrat/)
        .waitFor();
      await fill('Pet name *', 'Example kitten');
      await click('Cancel');
      await modal.waitFor();
      await escape();
      assert.equal(await field('Pet name *').inputValue(), 'Example kitten');
      await click('Existing client');
      await page.getByRole('searchbox').fill('Bruno');
      await field('Client').selectOption('CL-2402');
      await click('New client');
      await fill('Phone *', '01000009998');
      await fill('Email', 'family@example.test');
      await fill('Breed', 'Domestic');
      await fill('Medicine allergies', 'Demo alert only');
      const sample = await page.evaluate(async () => {
        const img = new Image();
        img.src = '/design-preview/patients.png';
        await img.decode();
        return [0, 2].map((i) => {
          const c = document.createElement('canvas');
          c.width = c.height = 220;
          const w = img.naturalWidth / 3,
            h = img.naturalHeight / 3;
          c.getContext('2d').drawImage(img, w * i, 0, w, h, 0, 0, 220, 220);
          return c.toDataURL().split(',')[1];
        });
      });
      await page
        .locator('input[type=file]')
        .setInputFiles(
          sample.map((b, i) => ({
            name: 'Sample' + i + '.png',
            mimeType: 'image/png',
            buffer: Buffer.from(b, 'base64'),
          })),
        );
      await page.locator('.thumb').nth(1).waitFor();
      await page.getByLabel('Caption', { exact: true }).first().fill('Sample file');
      await state('registration-en', page.locator('.registration'));
      await click('Save registration');
      await visible('Pet profile');
      assert.equal(await page.locator('.thumb').count(), 2);
      await size(360, 800);
      await visit('clients/new', 'bn');
      await fill('পুরো নাম *', 'নমুনা অভিভাবক');
      await fill('ফোন *', '০১০০০০০৯৯৯৯');
      await fill('প্রাণীর নাম *', 'মেঘ');
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await state('intake-actions-bn');
      await click('নিবন্ধন সংরক্ষণ');
      await visible('মেঘ');
      await visit('clients/new');
      await fill('Full name *', 'Long synthetic family '.repeat(5));
      await fill('Phone *', '01000009995');
      await fill('Pet name *', 'ExamplePetWithALongName'.repeat(3));
      await click('Save registration');
      await visible('Pet profile');
      await page.locator('.noticeToast').waitFor({ state: 'hidden' });
      await state('long-profile-en');
      console.log(
        'PASS family history, restricted details, timeline, form validation, photos, long and Bengali names',
      );
      await size(1366, 950);
      await visit('appointments');
      await active();
      assert.equal(await page.locator('.calRow').nth(1).locator('button.free').count(), 0);
      await click('Jump to now ↓');
      assert(await page.locator('.calRow.now > span').evaluate((label) => {
        const range = document.createRange();
        range.selectNodeContents(label.firstChild);
        return range.getClientRects().length === 1 && label.scrollWidth <= label.clientWidth;
      }));
      await focused();
      await page.locator('.booking').filter({ hasText: 'Coco' }).click();
      await click('Reschedule');
      await field('Time').selectOption('09:00');
      await click('Save appointment');
      await visible('Choose a current or future time.');
      await field('Time').selectOption('11:00');
      await click('Save appointment');
      await modal.getByText(/overlaps/).waitFor();
      await state('conflict-en', modal);
      await field('Time').selectOption('15:00');
      await click('Save appointment');
      await modal.waitFor({ state: 'hidden' });
      await page.locator('.booking').filter({ hasText: 'Coco' }).click();
      await modal.getByText(/15:00/).waitFor();
      await state('rescheduled-en', modal);
      await escape();
      await click('Emergency reschedule');
      await state('emergency-en', modal);
      await escape();
      await click('Week');
      await click('Next');
      await click('Today');
      await click('List');
      await field('Status').selectOption('Cancelled');
      assert((await page.locator('.records').innerText()).includes('Cancelled'));
      await size(360, 800);
      await visit('appointments');
      await visible('Queue and upcoming');
      await state('agenda-en');
      await click('Toggle sidebar');
      await modal.getByRole('button', { name: 'Clients & pets' }).click();
      await state('mobile-nav-en');
      await escape();
      await focused();
      console.log('PASS calendar, elapsed slot, conflict, reschedule, agenda, drawer and focus');
    }

    {
      await size(1280, 800);
      await visit('billing');
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 640,
        height: 400,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await page.locator('.posSummary').waitFor();
      await click('View invoice');
      await click('Go to payment');
      await focused();
      await escape();
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await visit('prescriptions');
      await page.keyboard.press('Control+k');
      await modal.waitFor();
      await page.keyboard.press('Escape');
      await visit('design-system');
      await click('Error');
      await visible('Retry');
      await click('Retry');
      await click('Empty');
      await visible('No matching records');
      await click('Default');
      await btn('Open drawer').focus();
      await page.keyboard.press('Enter');
      await modal.waitFor();
      await escape();
      await modal.waitFor({ state: 'hidden' });
      assert(await btn('Open drawer').evaluate((e) => document.activeElement === e));
      assert(await page.evaluate(() => matchMedia('(prefers-reduced-motion:reduce)').matches));
      console.log('PASS 2x viewport reflow, drawer keyboard return, status examples and reduced motion');
    }
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
    console.log('PASS', checks, 'interaction states, no API, external calls or uncaught page errors');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
