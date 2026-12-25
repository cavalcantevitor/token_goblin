import { store } from './store';

/** Instant, synchronized Dark <-> Light toggle without mid-gray transition flash. */
export function applyTheme(theme: 'dark' | 'light', animate = false): void {
  store.state.theme = theme;
  const root = document.documentElement;

  const commit = () => {
    root.setAttribute('data-theme', theme);
    const btn = document.getElementById('themeBtn');
    const useEl = document.getElementById('themeIconUse');
    const toLight = theme === 'dark';
    if (useEl) useEl.setAttribute('href', toLight ? '#ic-sun' : '#ic-moon');
    if (btn) {
      const title = toLight ? 'Alternar para modo claro (tecla T)' : 'Alternar para modo escuro (tecla T)';
      btn.title = title;
      btn.setAttribute('aria-label', title);
    }
    try {
      localStorage.setItem('token-goblin-theme', theme);
    } catch {
      // ignore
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
  let saved: 'dark' | 'light' = 'dark';
  try {
    const v = localStorage.getItem('token-goblin-theme') || localStorage.getItem('llm-cost-v4-theme');
    if (v === 'light' || v === 'dark') saved = v;
  } catch {
    // ignore
  }
  applyTheme(saved, false);
}
