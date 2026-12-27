import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { formatBdtMinor, formatBusinessDate } from '../src/localization/display.js';

const assets = fileURLToPath(new URL('../assets/', import.meta.url));
const output = fileURLToPath(new URL('../../docs/upgrade/phase-03b-01-artifacts/', import.meta.url));
const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));
if (!browser) throw new Error('Set CHROME_PATH to an installed Chromium browser.');

const data = (name: string, type: string) => `data:${type};base64,${readFileSync(join(assets, name)).toString('base64')}`;
const logo = data('logo1.png', 'image/png');
const amount = (value: bigint) => formatBdtMinor(value, 'bn-BD');
const businessDate = formatBusinessDate('2026-03-07', 'bn-BD');
const qr = '<div class="qr" aria-label="Nonoperational QR placeholder">QR<br>নমুনা<br><small>INACTIVE</small></div>';
const invoiceLines = [
  { bn: 'পরামর্শ সেবা', en: 'Consultation fixture', qty: 1n, price: 55000n },
  { bn: 'নথি পর্যালোচনা', en: 'Record review fixture', qty: 1n, price: 25000n },
  { bn: 'পরিচর্যার ব্রাশ', en: 'Grooming brush fixture', qty: 2n, price: 15025n },
  { bn: 'ভ্রমণের পাত্র', en: 'Travel bowl fixture', qty: 1n, price: 19950n },
];
const subtotal = invoiceLines.reduce((total, line) => total + line.qty * line.price, 0n);
const discount = 10000n;
const paid = 70000n;
const total = subtotal - discount;
const balance = total - paid;
if (subtotal !== 130000n || total !== 120000n || balance !== 50000n) throw new Error('Invalid sample invoice totals.');

function stylesheet(thermal: boolean) {
  return `
  @font-face{font-family:Noto;src:url('${data('fonts/NotoSansBengali-Regular.ttf', 'font/ttf')}')}
  @font-face{font-family:Noto;src:url('${data('fonts/NotoSansBengali-Bold.ttf', 'font/ttf')}');font-weight:700}
  @page{size:${thermal ? '80mm 170mm' : 'A4'};margin:${thermal ? '4mm' : '14mm 16mm'}}
  :root{color:#193c39;background:#fff;font:${thermal ? '10px' : '13px'}/1.58 Noto,Arial,sans-serif}
  *{box-sizing:border-box}body{margin:0}h1,h2,p{margin:0}small{font-size:.78em}
  header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #16675e;padding:0 0 10px}
  header img{width:${thermal ? '95px' : '146px'};height:54px;object-fit:contain;object-position:left center}
  .badge{background:#e5f3ef;color:#10483e;border:1px solid #9dc7bb;padding:3px 8px;border-radius:2px;font-weight:700}
  h1{font-size:${thermal ? '16px' : '29px'};margin-top:15px;line-height:1.35;color:#133d39}
  h2{font-size:${thermal ? '12px' : '16px'};color:#155b51;margin:14px 0 4px}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:9px;padding:10px 12px;margin:15px 0 12px;background:#f0f7f5;border-left:3px solid #167266}
  .muted{color:#486663} .section{margin-top:13px}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  th,td{text-align:left;padding:${thermal ? '4px 2px' : '7px 9px'};border-bottom:1px solid #d0e3de;overflow-wrap:anywhere}
  th{background:#e3f0ec;color:#14493e}thead{display:table-header-group}tr{break-inside:avoid}
  .num{text-align:right;font-variant-numeric:tabular-nums}
  .total{margin:${thermal ? '9px auto' : '16px 0 0 auto'};width:${thermal ? '100%' : '52%'}}
  .balance{background:#e5f3ef;font-weight:700}.tail{display:flex;align-items:center;gap:14px;margin-top:18px}
  .qr{width:59px;min-width:59px;border:2px dotted #24554b;text-align:center;font-weight:700;padding:3px}
  footer{border-top:1px solid #91b8ad;padding-top:7px;margin-top:13px;color:#486663}
  .page{break-before:page} html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  `;
}

function document(title: string, content: string, thermal = false) {
  return `<!doctype html><html lang="bn"><meta charset="utf-8"><title>${title}</title>
  <style>${stylesheet(thermal)}</style><body>
  <header><img src="${logo}" alt="Priyo Pet"><span class="badge">SAMPLE / নমুনা</span></header>
  ${content}</body></html>`;
}

const names = `<strong>অভিভাবক / Client</strong><br>নমুনা নন্দিতা · Demo Nandita
  <br><strong>পোষা প্রাণী / Pet</strong><br>চন্দ্রবিন্দু · Demo Milo`;
const prescription = document('PriyoPet prescription prototype', `
  <h1>চিকিৎসাপত্র · Prescription</h1><p class="muted">প্রিন্ট বিন্যাস পরীক্ষা / Veterinary layout proof only</p>
  <div class="meta"><div>${names}</div><div><strong>চিকিৎসক / Doctor</strong><br>ডা. নমুনা রহমান · Dr Demo Rahman
  <br>Registration: DEMO-VET-000<br>ভিজিট / Visit: ${businessDate}<br>সংস্করণ / Version: SAMPLE-01</div></div>
  <h2>ভিজিটের তথ্য / Visit fields</h2>
  <p>পর্যবেক্ষণ: কৃত্রিম লেখা। রোগনির্ণয়ের ঘর: নমুনা মাত্র।<br>Observation and diagnosis fields use synthetic text.</p>
  <h2>ঔষধের বিন্যাস / Medication layout</h2>
  <table><thead><tr><th style="width:36%">ঔষধ / Medicine</th><th>মাত্রা / Dose</th><th>ব্যবধান / Interval</th><th>মেয়াদ / Duration</th></tr></thead>
  <tbody><tr><td>নমুনা A · PLACEHOLDER A</td><td>প্রযোজ্য নয় / N/A</td><td>—</td><td>—</td></tr>
  <tr><td>নমুনা B · PLACEHOLDER B</td><td>প্রযোজ্য নয় / N/A</td><td>—</td><td>—</td></tr></tbody></table>
  <h2>নির্দেশনা ও পরবর্তী সাক্ষাৎ / Instructions and follow-up layout</h2>
  <p>স্বাক্ষর, প্রত্যয়ন, স্বাস্থ্য ও ক্ষুদ্রাক্ষরের যুক্তবর্ণ পরীক্ষা।<br>দীর্ঘ বাক্য মোড়ানোর জন্য ইংরেজি ও বাংলা একসঙ্গে: Conjunct typography and long-text wrapping are inspected in this deliberately extended bilingual line.<br>No medication directions or follow-up schedule are provided.</p>
  <div class="tail">${qr}<span class="muted">যাচাইকরণ ঘর / Verification layout placeholder<br>Nonoperational. No clinical use.</span></div>
  <footer>Priyo Pet &amp; Vet Care · কেবল মুদ্রণ পরীক্ষা / Print prototype only</footer>`);

function lineTable(thermal: boolean) {
  const rows = invoiceLines.map((line) => `<tr><td>${line.bn}<br><small>${line.en}</small></td>
    <td class="num">${line.qty}</td>${thermal ? '' : `<td class="num">${amount(line.price)}</td>`}
    <td class="num">${amount(line.price * line.qty)}</td></tr>`).join('');
  return `<table><thead><tr><th style="width:${thermal ? '52%' : '50%'}">সেবা / পণ্য · Item</th>
    <th class="num">পরিমাণ</th>${thermal ? '' : '<th class="num">একক মূল্য</th>'}<th class="num">BDT</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function totals() {
  return '<table class="total"><tbody>' + [
    ['উপমোট / Subtotal', subtotal], ['ছাড় / Discount', discount], ['মোট / Total', total],
    ['পরিশোধিত / Paid', paid], ['বকেয়া / Outstanding', balance],
  ].map(([label, value], index) => `<tr${index === 4 ? ' class="balance"' : ''}><td>${label}</td>
    <td class="num">${amount(value as bigint)}</td></tr>`).join('') + '</tbody></table>';
}

const invoice = document('PriyoPet invoice prototype', `
  <h1>চালান · Invoice</h1><p class="muted">SAMPLE-INV-0001 · ${businessDate} · BDT</p>
  <div class="meta"><div>${names}</div><div><strong>প্রতিষ্ঠান / Clinic</strong><br>Priyo Pet &amp; Vet Care<br>সেবা ও পণ্য / Services and products</div></div>
  ${lineTable(false)}${totals()}
  <div class="tail">${qr}<span class="muted">নগদ · Cash fixture (no payment taken)<br>Nonoperational verification placeholder</span></div>
  <footer>নমুনা হিসাব / Synthetic amounts follow the Phase 3B.1 print fixture.</footer>
  <section class="page"><h1>হিসাবের সারসংক্ষেপ</h1><p>Invoice continuation · SAMPLE-INV-0001 · SAMPLE / নমুনা</p>
  <h2>মুদ্রণ ও পৃষ্ঠা বিভাজন / Pagination and print</h2>
  <p>বাংলা যুক্তাক্ষর, স্বরচিহ্ন ও মুদ্রা চিহ্নের পরীক্ষা।<br>Verifies an intentional page break and long bilingual text without changing the amounts recorded on page one.</p>
  <footer>কেবল নমুনা / No receipt, payment or live invoice was issued.</footer></section>`);

const receipt = document('PriyoPet thermal receipt prototype', `
  <h1>রসিদ · Receipt</h1><p>SAMPLE-INV-0001 · ${businessDate}</p>
  <p>${names}</p><section class="section">${lineTable(true)}${totals()}</section>
  <p>নগদ · Cash fixture</p><footer>৮০ মিমি · 80 mm<br>মুদ্রণ পরীক্ষা / Print prototype only</footer>`, true);

mkdirSync(output, { recursive: true });
const temporaryRoot = realpathSync(tmpdir());
const temporary = mkdtempSync(join(temporaryRoot, 'priyopet-pdf-'));
try {
  for (const [name, html] of [['prescription', prescription], ['invoice', invoice], ['thermal-receipt', receipt]]) {
    const input = join(temporary, `${name}.html`);
    const file = join(output, `priyopet-${name}-sample.pdf`);
    writeFileSync(input, html);
    execFileSync(browser, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--disable-extensions',
      '--disable-component-update', '--no-first-run', '--no-pdf-header-footer',
      `--user-data-dir=${join(temporary, name)}`, `--print-to-pdf=${file}`, pathToFileURL(input).href,
    ], { windowsHide: true, timeout: 45000, stdio: 'pipe' });
    if (!readFileSync(file).subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error(`No PDF printed for ${name}.`);
    console.log(file);
  }
} finally {
  const resolved = realpathSync(temporary);
  if (dirname(resolved) !== temporaryRoot || !basename(resolved).startsWith('priyopet-pdf-')) {
    console.error('Unexpected path for PDF fixture cleanup.');
    process.exitCode = 1;
  } else {
    rmSync(resolved, { recursive: true, maxRetries: 3 });
  }
}
