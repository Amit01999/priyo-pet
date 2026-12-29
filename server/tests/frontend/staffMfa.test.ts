import { expect, it } from 'vitest';
import { parseStaffCode } from '../../../src/lib/staffMfa';

it('accepts only a six-digit authenticator code and distinguishes an authenticator setup key', () => {
  expect(parseStaffCode('totp', ' 012 345 ')).toBe('012345');
  expect(parseStaffCode('totp', 'JKLMNPQRSTUVWXYZ234567AB')).toBeNull();
  expect(parseStaffCode('totp', '12345A')).toBeNull();
  expect(parseStaffCode('totp', '1234567')).toBeNull();
});

it('requires the user to select recovery and provide a full recovery code', () => {
  const recovery = 'AB'.repeat(32);
  expect(parseStaffCode('recovery', ` ${recovery} `)).toBe(recovery.toLowerCase());
  expect(parseStaffCode('totp', recovery)).toBeNull();
  expect(parseStaffCode('recovery', '012345')).toBeNull();
});
