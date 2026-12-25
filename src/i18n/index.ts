import { en, type MessageKey, type Messages } from './locales/en';
import { ptBR } from './locales/pt-BR';

export type Locale = 'en' | 'pt-BR';
export type { MessageKey, Messages };

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'pt-BR'] as const;

const DICTS: Record<Locale, Messages> = {
  en,
  'pt-BR': ptBR,
};

const STORAGE_KEY = 'token-goblin-lang';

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

export function applyDomTranslations(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n as MessageKey;
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach(el => {
    const key = el.dataset.i18nHtml as MessageKey;
    if (key) el.innerHTML = t(key);
  });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach(el => {
    const key = el.dataset.i18nPlaceholder as MessageKey;
    if (key) el.placeholder = t(key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach(el => {
    const key = el.dataset.i18nTitle as MessageKey;
    if (key) el.title = t(key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria-label]').forEach(el => {
    const key = el.dataset.i18nAriaLabel as MessageKey;
    if (key) el.setAttribute('aria-label', t(key));
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-tip]').forEach(el => {
    const raw = el.dataset.i18nTip;
    if (!raw) return;
    const [titleKey, bodyKey] = raw.split('|') as [MessageKey, MessageKey];
    if (titleKey && bodyKey) {
      el.dataset.tip = `${t(titleKey)}|${t(bodyKey)}`;
    }
  });
}

export function setLocale(locale: Locale, persist = true): void {
  currentLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    applyDomTranslations(document);
    const langBtn = document.getElementById('langBtn');
    if (langBtn) {
      const title = t('topbar.switchLangTitle');
      langBtn.title = title;
      langBtn.setAttribute('aria-label', title);
      const lbl = langBtn.querySelector('[data-lang-label]');
      if (lbl) lbl.textContent = t('topbar.langLabel');
    }
  }
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }
}

export function toggleLocale(): Locale {
  const next: Locale = currentLocale === 'en' ? 'pt-BR' : 'en';
  setLocale(next, true);
  return next;
}

export function initLocale(): Locale {
  let resolved: Locale | null = null;

  if (typeof location !== 'undefined') {
    const searchLang = new URLSearchParams(location.search).get('lang');
    resolved = normalizeLocale(searchLang);
    if (!resolved && location.hash.includes('?')) {
      const hashQuery = location.hash.split('?')[1] || '';
      resolved = normalizeLocale(new URLSearchParams(hashQuery).get('lang'));
    }
  }

  if (!resolved) {
    try {
      resolved = normalizeLocale(localStorage.getItem(STORAGE_KEY));
    } catch {
      // ignore
    }
  }

  const finalLocale: Locale = resolved || 'en';
  setLocale(finalLocale, false);
  return finalLocale;
}
