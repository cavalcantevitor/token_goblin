import { en, type MessageKey, type Messages } from './locales/en';
import { ptBR } from './locales/pt-BR';

export type Locale = 'en' | 'pt-BR';
export type { MessageKey, Messages };

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'pt-BR'] as const;

const DICTS: Record<Locale, Messages> = {
  en,
  'pt-BR': ptBR,
};

let currentLocale: Locale = 'en';

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'pt' || v === 'pt-br' || v === 'pt_br') return 'pt-BR';
  if (v === 'en' || v === 'en-us' || v === 'en-gb') return 'en';
  return null;
}

export function getLocale(): Locale {
  return currentLocale;
}

export function getNumberLocale(): string {
  return currentLocale === 'pt-BR' ? 'pt-BR' : 'en-US';
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const dict = DICTS[currentLocale] || DICTS.en;
  let msg = dict[key] ?? DICTS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      msg = msg.replaceAll(`{${k}}`, String(v));
    }
  }
  return msg;
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function toggleLocale(): Locale {
  const next: Locale = currentLocale === 'en' ? 'pt-BR' : 'en';
  currentLocale = next;
  return next;
}
