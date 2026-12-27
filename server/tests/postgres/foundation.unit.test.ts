import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { parsePostgresTarget, readPostgresConfig } from '../../src/db/postgres/config.js';
import { normalizePostgresError } from '../../src/db/postgres/errors.js';
import { runPostgresTransaction } from '../../src/db/postgres/transaction.js';
import { commonMessages, formatBdtMinor, formatBusinessDate, formatDhakaTimestamp, readDisplayLocale, validationMessageKeys } from '../../src/localization/display.js';

const testURL = 'postgresql://priyopet_test_app:local-example@127.0.0.1:55433/priyopet_test';

describe('PostgreSQL target safeguards', () => {
  it('requires an explicit dev or test target and the corresponding variable', () => {
    expect(() => parsePostgresTarget(undefined)).toThrow('explicitly');
    expect(() => parsePostgresTarget('production')).toThrow('explicitly');
    expect(() => readPostgresConfig('test', { POSTGRES_DATABASE_URL: testURL })).toThrow('POSTGRES_TEST_DATABASE_URL');
    expect(readPostgresConfig('test', { POSTGRES_TEST_DATABASE_URL: testURL })).toMatchObject({
      database: 'priyopet_test', host: '127.0.0.1', port: 55433, max: 8,
    });
  });

  it.each([
    testURL.replace('127.0.0.1', 'example.org'),
    testURL.replace('127.0.0.1', 'localhost'),
    testURL.replace(':55433', ''),
    testURL.replace('/priyopet_test', '/priyopet_dev'),
    testURL.replace('priyopet_test_app', 'postgres'),
    `${testURL}?host=example.org`,
    `${testURL}?options=-csearch_path%3Dpublic`,
    `${testURL}#unexpected`,
    testURL.replace('local-example', '%ZZ'),
  ])('rejects mismatched, ambiguous or remote connection options', (url) => {
    expect(() => readPostgresConfig('test', { POSTGRES_TEST_DATABASE_URL: url })).toThrow(/must use 127/);
  });

  it('rejects unbounded settings and keeps driver error details out of normalization', () => {
    expect(() => readPostgresConfig('test', { POSTGRES_TEST_DATABASE_URL: testURL, POSTGRES_POOL_MAX: '10000' }))
      .toThrow('POSTGRES_POOL_MAX');
    expect(normalizePostgresError({ code: '23505', detail: 'private@example.invalid' })).toBe('unique');
    expect(normalizePostgresError({ message: 'credential' })).toBe('postgres_error');
  });
});

describe('transaction orchestration', () => {
  function fixture() {
    const client = { query: vi.fn().mockResolvedValue({ rows: [] }), release: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
    const pool = { connect: vi.fn().mockResolvedValue(client) };
    return { client, pool, driver: pool as unknown as Pool };
  }

  it('retries a database serialization conflict within the explicit budget', async () => {
    const { client, driver, pool } = fixture();
    const work = vi.fn().mockRejectedValueOnce({ code: '40001' }).mockResolvedValueOnce('committed');
    await expect(runPostgresTransaction(driver, work, 1)).resolves.toBe('committed');
    expect(pool.connect).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'ROLLBACK', 'BEGIN', 'COMMIT']);
    expect(client.release).toHaveBeenCalledTimes(2);
  });

  it('does not replay unknown outcomes or violated constraints', async () => {
    const { client, driver, pool } = fixture();
    const error = { code: '08006' };
    client.query.mockResolvedValueOnce({}).mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    await expect(runPostgresTransaction(driver, async () => true, 3)).rejects.toBe(error);
    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(client.release).toHaveBeenCalledWith(true);
  });
});

describe('isolated bilingual formatter contracts', () => {
  it('formats exact minor units in both locales without conversion to Number', () => {
    expect(formatBdtMinor(120025n, 'en-BD')).toBe('৳1,200.25');
    expect(formatBdtMinor(120025n, 'bn-BD')).toBe('৳১,২০০.২৫');
    expect(formatBdtMinor(-7n, 'bn-BD')).toBe('−৳০.০৭');
    expect(formatBdtMinor(900719925474099301n, 'en-BD').replaceAll(',', '')).toBe('৳9007199254740993.01');
  });

  it('keeps date-only values independent of a Dhaka instant and rejects impossible dates', () => {
    expect(formatBusinessDate('2026-03-07', 'bn-BD')).toContain('৭ মার্চ');
    expect(formatDhakaTimestamp('2026-03-07T17:59:59Z', 'en-BD')).toMatch(/(?:7 Mar|Mar 7).*23:59/i);
    expect(formatDhakaTimestamp('2026-03-07T18:00:00Z', 'en-BD')).toMatch(/(?:8 Mar|Mar 8).*00:00/i);
    expect(() => formatBusinessDate('2026-02-30', 'en-BD')).toThrow('YYYY-MM-DD');
  });

  it('limits locale preferences and preserves stable validation keys', () => {
    expect(readDisplayLocale('bn-BD')).toBe('bn-BD');
    expect(readDisplayLocale('de')).toBe('en-BD');
    expect(commonMessages['bn-BD'][validationMessageKeys.VALIDATION_ERROR]).toContain('তথ্য');
  });
});
