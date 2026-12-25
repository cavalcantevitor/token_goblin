import { store } from './store';

export function syncThemeButtonLabel(): void {
  const theme = store.state.theme;
  document.querySelectorAll<HTMLButtonElement>('#themeSettingCtl .ds-seg-btn').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.val === theme));
  });
}

/** Instant, synchronized Dark <-> Light toggle without mid-gray transition flash. */
export function applyTheme(theme: 'dark' | 'light', animate = false, persist = true): void {
  store.state.theme = theme;
  const root = document.documentElement;

  const commit = () => {
    root.setAttribute('data-theme', theme);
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

export function initTheme(): void {
  if (typeof location !== 'undefined') {
    const searchTheme = new URLSearchParams(location.search).get('theme');
    const hashTheme = location.hash.includes('?')
      ? new URLSearchParams(location.hash.split('?')[1] || '').get('theme')
      : null;
    const paramTheme = searchTheme || hashTheme;
    if (paramTheme === 'light' || paramTheme === 'dark') {
      applyTheme(paramTheme, false, false);
      return;
    }
  }
  let saved: 'dark' | 'light' = 'dark';
  try {
    const v = localStorage.getItem('token-goblin-theme') || localStorage.getItem('llm-cost-v4-theme');
    if (v === 'light' || v === 'dark') saved = v;
  } catch {
    // ignore
  }
  applyTheme(saved, false, false);
}
