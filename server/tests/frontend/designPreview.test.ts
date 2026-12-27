import { describe, expect, it } from 'vitest';
import {
  activeVisit,
  allowed,
  amount,
  calculate,
  conflict,
  localPhone,
  matches,
  nearExpiry,
  occupied,
  productSales,
  resolveScreen,
  roles,
  screens,
  sellable,
  summary,
  today,
  validPhoto,
} from '../../../design-preview/model';
import { initialDemo } from '../../../design-preview/fixtures';
import { display, languageKey } from '../../../design-preview/context';
import { translations } from '../../../design-preview/translations';

describe('Isolated design preview', () => {
  it('keeps role routes and direct links scoped to the selected workspace', () => {
    for (const role of roles) {
      expect(resolveScreen('', role)).toBe(role);
      expect(resolveScreen('pets/PT-1042', role)).toBe('pets');
      for (const other of roles) expect(allowed(role, other)).toBe(other === role);
    }
    expect(resolveScreen('clients/new', 'reception')).toBe('clients/new');
    expect(resolveScreen('consultation/AP-8301', 'reception')).toBe('reception');
    expect(resolveScreen('inventory', 'doctor')).toBe('doctor');
    expect(resolveScreen('prescriptions', 'manager')).toBe('manager');
    expect(resolveScreen('billing', 'doctor')).toBe('doctor');
  });

  it('localizes every page title with exact BDT values and a separate preference', () => {
    const bn = display('bn-BD');
    for (const title of Object.values(screens)) expect(translations[title]).toMatch(/[ঀ-৿]/);
    expect(bn.money(123450)).toBe('৳১,২৩৪.৫০');
    expect(bn.time('10:30')).toBe('১০:৩০');
    expect(display('unknown').locale).toBe('en-BD');
    expect(languageKey).toBe('priyopet.preview.display');
  });

  it('matches local and international formatted numbers and bilingual names', () => {
    expect(localPhone('+880 1700-000000')).toBe('01700000000');
    expect(matches('০১৭০০০', '+880 1700 000000')).toBe(true);
    expect(matches('জাহান', 'নুসরাত জাহান')).toBe(true);
    expect(matches('mILO', 'Milo')).toBe(true);
    expect(matches('xq', 'Milo')).toBe(false);
  });

  it('isolates reset state and preserves linked patients and valid scheduling fixtures', () => {
    const data = initialDemo();
    for (const pet of data.pets) expect(data.clients.some((c) => c.id === pet.client)).toBe(true);
    for (const a of data.appointments.filter((a) => occupied(a) && a.date >= today)) {
      expect(data.pets.some((p) => p.id === a.pet)).toBe(true);
      expect(conflict(data.appointments, a)).toBe(false);
    }
    data.pets[0].name = 'Changed';
    data.items[3].stock = 0;
    const reset = initialDemo();
    expect(reset.pets[0].name).toBe('Milo');
    expect(reset.items[3].stock).toBe(28);
  });

  it('prevents doctor and patient overlaps, allows released slots and excludes breaks', () => {
    const [a, b] = initialDemo().appointments;
    expect(conflict([a], { ...b, time: a.time })).toBe(true);
    expect(conflict([a], { ...a, id: b.id, doctor: 'Other' })).toBe(true);
    expect(conflict([{ ...a, status: 'Cancelled' }], { ...b, time: a.time })).toBe(false);
    expect(conflict([], { ...a, time: '13:00' })).toBe(true);
  });

  it('does not substitute another patient for a stale or out-of-scope consultation', () => {
    const { appointments } = initialDemo();
    expect(activeVisit(appointments)?.pet).toBe('PT-1042');
    expect(activeVisit(appointments, 'AP-8302')?.pet).toBe('PT-1043');
    for (const id of ['AP-8307', 'AP-8308', 'missing']) expect(activeVisit(appointments, id)).toBeUndefined();
    appointments[0].status = 'Completed';
    expect(activeVisit(appointments, 'AP-8301')).toBeUndefined();
  });

  it('applies per-photo type and size boundaries before local decoding', () => {
    const size = 5 * 1024 * 1024;
    for (const type of ['image/jpeg', 'image/png']) {
      expect(validPhoto({ size, type })).toBe(true);
      expect(validPhoto({ size: size + 1, type })).toBe(false);
    }
    expect(validPhoto({ type: 'image/svg+xml', size: 50 })).toBe(false);
    expect(validPhoto({ type: 'image/png', size: 0 })).toBe(false);
  });

  it('uses minor units for mixed billing and aggregates units across duplicate SKU lines', () => {
    const { items } = initialDemo();
    const lines = [
      { sku: 'PP-1000', qty: 1, unit: 1 },
      { sku: 'PP-1003', qty: 1, unit: 10 },
    ];
    const result = calculate(lines, items, amount('২৫.২৫'), amount('400.10'));
    expect(result).toMatchObject({ subtotal: 78500, total: 75975, due: 35965 });
    expect(result.quantities.get('PP-1003')).toBe(10);
    expect(calculate([...lines, { ...lines[1], qty: 2 }], items, 0, 0).short?.sku).toBe('PP-1003');
    expect(amount('0.001')).toBeNull();
    expect(amount('-1')).toBeNull();
    expect(amount('1e4')).toBeNull();
  });

  it('blocks expired stock and protects exact pack conversions', () => {
    const { items } = initialDemo();
    expect(sellable(items[5])).toBe(0);
    expect(nearExpiry(items[3])).toBe(true);
    expect(nearExpiry(items[5])).toBe(false);
    expect(() => calculate([{ sku: 'PP-1008', qty: 1, unit: 100 }], items, 0, 0)).toThrow();
    expect(calculate([{ sku: 'PP-1004', qty: 1, unit: 100 }], items, 0, 0).quantities.get('PP-1004')).toBe(
      100,
    );
  });

  it('allocates a one-poisha discount once across products and repeated packs', () => {
    const { invoices, items } = initialDemo();
    const lines = [
      { sku: 'PP-1003', qty: 1, unit: 10 },
      { sku: 'PP-1003', qty: 1, unit: 1 },
      { sku: 'PP-1004', qty: 10, unit: 1 },
      { sku: 'PP-1010', qty: 1, unit: 1 },
    ];
    const sample = [{ ...invoices[0], lines, paid: 0, discount: 1 }];
    const rows = productSales(sample, items);
    expect(rows[0].units).toBe(11);
    expect(rows.reduce((sum, r) => sum + r.net, 0)).toBe(87849);
    expect(rows.reduce((sum, r) => sum + r.net, 0)).toBe(summary(sample, items).products);
    expect(productSales(invoices, items).reduce((sum, r) => sum + r.net, 0)).toBe(
      summary(invoices, items).products,
    );
  });

  it('reconciles collections, open balances, refunds and recognized sales across the demo', () => {
    const data = initialDemo();
    const result = summary(data.invoices, data.items);
    expect(result.refunds).toBeGreaterThan(0);
    expect(result.outstanding).toBeGreaterThan(0);
    expect(result.revenue).toBe(result.verified + result.outstanding - result.refunds);
    expect(result.revenue).toBe(result.products + result.services);
    expect(new Set(data.invoices.map((i) => i.id)).size).toBe(data.invoices.length);
    for (const invoice of data.invoices) {
      expect(data.pets.some((p) => p.id === invoice.pet)).toBe(true);
      const bill = calculate(invoice.lines, data.items, invoice.discount, invoice.paid);
      expect(bill.due).toBeGreaterThanOrEqual(0);
      expect(invoice.refund).toBeLessThanOrEqual(invoice.paid);
    }
  });
});
