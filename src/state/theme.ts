import { store } from './store';
import {
  readSavedTheme,
  readThemeParam,
  resolveTheme,
  themeChrome,
  type ThemeName,
} from './theme-resolve';

let followSystem = false;
let systemThemeMedia: MediaQueryList | null = null;

export function syncThemeButtonLabel(): void {
  const theme = store.state.theme;
  document.querySelectorAll<HTMLButtonElement>('#themeSettingCtl .ds-seg-btn').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.val === theme));
  });
}

function syncThemeChrome(theme: ThemeName): void {
  const chrome = themeChrome(theme);
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  const colorMeta = document.querySelector('meta[name="theme-color"]');
  if (schemeMeta) schemeMeta.setAttribute('content', chrome.colorScheme);
  if (colorMeta) colorMeta.setAttribute('content', chrome.themeColor);
}

/** Instant, synchronized Dark <-> Light toggle without mid-gray transition flash. */
export function applyTheme(theme: ThemeName, animate = false, persist = true): void {
  store.state.theme = theme;
  if (persist) followSystem = false;
  const root = document.documentElement;

  const commit = () => {
    root.setAttribute('data-theme', theme);
    syncThemeChrome(theme);
    const useEl = document.getElementById('themeIconUse');
    const toLight = theme === 'dark';
    if (useEl) useEl.setAttribute('href', toLight ? '#ic-sun' : '#ic-moon');
    syncThemeButtonLabel();
    if (persist) {
      try {
        localStorage.setItem('token-goblin-theme', theme);
      } catch {
        // ignore
      }
    }
  };

  if (animate) {
    root.classList.add('is-theme-switching');
    commit();
    // Force style recalc before removing the lock so every surface snaps in 1 frame
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.remove('is-theme-switching'));
  } else {
    commit();
  }
}

function prefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return true;
  }
}

function onSystemThemeChange(): void {
  if (!followSystem) return;
  applyTheme(prefersDark() ? 'dark' : 'light', false, false);
}

export function initTheme(): void {
  const paramTheme = typeof location !== 'undefined'
    ? readThemeParam(location.search, location.hash)
    : null;
  let storage: Storage | null = null;
  try {
    storage = localStorage;
  } catch {
    storage = null;
  }
  const resolved = resolveTheme({
    paramTheme,
    savedTheme: readSavedTheme(storage),
    prefersDark: prefersDark(),
  });
  followSystem = resolved.followSystem;
  applyTheme(resolved.theme, false, false);

  if (!systemThemeMedia && typeof window !== 'undefined' && window.matchMedia) {
    systemThemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    systemThemeMedia.addEventListener('change', onSystemThemeChange);
  }
}
