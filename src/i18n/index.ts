import {
  SUPPORTED_LOCALES,
  getLocale,
  getNumberLocale,
  normalizeLocale,
  setLocale as setCoreLocale,
  t,
  type Locale,
  type MessageKey,
  type Messages,
} from '@token-goblin/core/i18n';

export { SUPPORTED_LOCALES, getLocale, getNumberLocale, normalizeLocale, t };
export type { Locale, MessageKey, Messages };

const STORAGE_KEY = 'token-goblin-lang';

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
  setCoreLocale(locale);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    applyDomTranslations(document);
    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', t('meta.description'));
    document.querySelectorAll<HTMLButtonElement>('#langSettingCtl .ds-seg-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.val === locale));
    });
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
  const next: Locale = getLocale() === 'en' ? 'pt-BR' : 'en';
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
