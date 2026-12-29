export type StaffCodeKind = 'totp' | 'recovery';

export function parseStaffCode(kind: StaffCodeKind, input: string) {
  const value = input.trim();
  if (kind === 'totp') {
    const digits = value.replace(/\s+/g, '');
    return /^\d{6}$/.test(digits) ? digits : null;
  }
  return /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null;
}
