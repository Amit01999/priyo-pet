import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';
import { formatBdtMinor, formatBusinessDate, readDisplayLocale } from '../server/src/localization/display';
import type { Appointment, Demo, Pet, Role } from './model';
import { translations } from './translations';
export const languageKey = 'priyopet.preview.display';
export function display(language: string) {
  const locale = readDisplayLocale(language);
  const bn = locale === 'bn-BD';
  const t = (key: string) => (bn ? (translations[key] ?? key) : key);
  const n = (value: number) => new Intl.NumberFormat(locale).format(value);
  const day = (value: string) => (value ? formatBusinessDate(value, locale) : '—');
  const time = (value: string) => (bn ? value.replace(/\d/g, (d) => n(Number(d))) : value);
  const money = (value: number, exact = false) => {
    const result = formatBdtMinor(BigInt(value), locale);
    return exact ? result : result.replace(/\.[0০]{2}$/, '');
  };
  return { locale, bn, t, n, day, time, money };
}
export type Overlay = {
  type:
    | 'appointment'
    | 'invoice'
    | 'batch'
    | 'operations'
    | 'return'
    | 'closing'
    | 'emergency'
    | 'orders'
    | 'search'
    | 'notifications'
    | 'reset'
    | 'navigation'
    | 'activity'
    | 'payments'
    | 'collected'
    | 'month'
    | 'daily'
    | 'planned'
    | 'dues';
  id?: string;
  date?: string;
  time?: string;
  doctor?: string;
  pet?: string;
};
type Portal = ReturnType<typeof display> & {
  data: Demo;
  setData: Dispatch<SetStateAction<Demo>>;
  role: Role;
  go: (to: string) => void;
  overlay: Overlay | null;
  open: (overlay: Overlay | null) => void;
  notify: (key: string) => void;
  pet: (id: string) => Pet;
  client: (pet: Pet) => Demo['clients'][number];
  selected: Appointment;
};
export const Context = createContext<Portal>(null);
export const usePortal = () => useContext(Context);
