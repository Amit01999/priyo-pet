export const displayLocales = ['bn-BD', 'en-BD'] as const;
export type DisplayLocale = typeof displayLocales[number];

export interface LocalePreference {
  locale: DisplayLocale;
}

export function readDisplayLocale(value: unknown, fallback: DisplayLocale = 'en-BD'): DisplayLocale {
  return value === 'bn-BD' || value === 'en-BD' ? value : fallback;
}

export function formatBdtMinor(amount: bigint, locale: DisplayLocale) {
  const magnitude = amount < 0n ? -amount : amount;
  const integer = new Intl.NumberFormat(locale).format(magnitude / 100n);
  const fraction = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(magnitude % 100n);
  const separator = new Intl.NumberFormat(locale).formatToParts(0.5)
    .find((part) => part.type === 'decimal')?.value ?? '.';
  return `${amount < 0n ? '−' : ''}৳${integer}${separator}${fraction}`;
}

export function formatDhakaTimestamp(instant: string | Date, locale: DisplayLocale) {
  const date = new Date(instant);
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23',
  }).format(date);
}

export function formatBusinessDate(day: string, locale: DisplayLocale) {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== day) {
    throw new RangeError('Expected a valid YYYY-MM-DD business date.');
  }
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium' }).format(date);
}

export const commonMessages = {
  'en-BD': { actionSave: 'Save', validationError: 'Check the submitted information.' },
  'bn-BD': { actionSave: 'সংরক্ষণ করুন', validationError: 'দেওয়া তথ্য যাচাই করুন।' },
} satisfies Record<DisplayLocale, Record<string, string>>;

export const validationMessageKeys = {
  VALIDATION_ERROR: 'validationError',
} as const;
