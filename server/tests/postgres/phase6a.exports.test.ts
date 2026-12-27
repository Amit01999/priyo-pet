import ExcelJS from 'exceljs';
import { expect, it } from 'vitest';
import { buildCsv, buildXlsx } from '../../src/services/export.service.js';

it('preserves Bengali, spreadsheet safety, typed BDT and Dhaka time in a large buffered export', async () => {
  const records = Array.from({ length: 3000 }, (_, i) => ({
    guardianName: 'Synthetic guardian ' + (i + 1),
    petName: 'বাংলা বিড়াল',
    mobileNumber: '01700000000',
    notes: '=1+1',
    animalType: ['cat'],
    appointmentDate: '2042-05-15',
    appointmentTime: '09:00',
    paymentAmount: 150.25,
    createdAt: new Date('2042-05-14T19:05:00.000Z'),
  }));
  const start = performance.now();
  const memoryStart = process.memoryUsage();
  const csv = buildCsv(records);
  const csvMs = Math.round(performance.now() - start);
  const excelStart = performance.now();
  const excel = await buildXlsx(records);
  const xlsxMs = Math.round(performance.now() - excelStart);
  const memoryEnd = process.memoryUsage();
  expect(csv.split('\n')).toHaveLength(3001);
  expect(csv).toContain('বাংলা বিড়াল');
  expect(csv).toContain("'=1+1");
  expect(csv).toContain('150.25');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(excel);
  const sheet = workbook.getWorksheet('Appointments')!;
  expect(sheet.rowCount).toBe(3001);
  expect(sheet.getCell('C2').value).toBe('');
  expect(sheet.getCell('B2').value).toBe('01700000000');
  expect(sheet.getCell('E3001').value).toBe('বাংলা বিড়াল');
  expect(sheet.getCell('O2').value).toBe('2042-05-15');
  expect(sheet.getCell('S2').value).toBe("'=1+1");
  expect(sheet.getCell('V2').value).toBe(150.25);
  expect(sheet.getCell('Z2').value).toBe('2042-05-15 01:05:00');
  console.info('Synthetic formatter evidence', { rows: records.length, csvMs, xlsxMs, csvBytes: Buffer.byteLength(csv),
    xlsxBytes: Buffer.from(excel).byteLength, observedHeapDelta: memoryEnd.heapUsed - memoryStart.heapUsed,
    observedRssDelta: memoryEnd.rss - memoryStart.rss });
});
