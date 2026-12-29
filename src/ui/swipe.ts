import { t } from '../i18n';
import { TAB_ORDER, store } from '../state/store';
import type { TabId } from '../types/payload';
import { isCompactLayout } from './layout';
import { prefersReducedMotion } from './motion';

function visibleTabs(): TabId[] {
  const els = Array.from(document.querySelectorAll<HTMLElement>('#mainTabs .ds-tab:not([hidden])'));
  const ids = els.map(el => el.dataset.tab as TabId).filter(Boolean);
  return ids.length ? ids : TAB_ORDER;
}

export function initSwipeNavigation(onSwitchTab: (tab: TabId, dir: number) => void): void {
  let sx = 0;
  let sy = 0;
  let st = 0;
  let ignore = false;
  let axis: 'none' | 'h' | 'v' = 'none';
  let activePanel: HTMLElement | null = null;

  const isScrollableAncestor = (el: HTMLElement | null): boolean => {
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.matches('input[type="range"], select, .ds-menu, .hourly-bars--24, .snowball-svg')) return true;
      if (cur.matches('.ds-table-wrap, .month-scroll, .ds-tabs') && cur.scrollWidth > cur.clientWidth + 4) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  document.addEventListener(
    'touchstart',
    e => {
      if (!isCompactLayout() || e.touches.length !== 1) {
        ignore = true;
        return;
      }
      if (
        document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ||
        document.getElementById('drawerBackdrop')?.classList.contains('is-open') ||
        isScrollableAncestor(e.target as HTMLElement | null)
      ) {
        ignore = true;
        return;
      }
      ignore = false;
      axis = 'none';
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      st = Date.now();
      activePanel = document.getElementById(`panel-${store.state.tab}`);
    },
    { passive: true },
  );

  document.addEventListener(
    'touchmove',
    e => {
      if (ignore || !e.touches.length || !activePanel) return;
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (axis === 'none') {
        if (Math.hypot(dx, dy) < 10) return;
        axis = Math.abs(dx) > Math.abs(dy) * 1.35 ? 'h' : 'v';
      }
      if (axis !== 'h' || prefersReducedMotion()) return;
      const tabs = visibleTabs();
      const idx = tabs.indexOf(store.state.tab);
      const atEdge = (dx > 0 && idx <= 0) || (dx < 0 && idx >= tabs.length - 1);
      const damp = atEdge ? 0.1 : 0.28;
      const clamped = Math.max(-72, Math.min(72, dx * damp));
      activePanel.style.transition = 'none';
      activePanel.style.transform = `translateX(${clamped.toFixed(1)}px)`;
    },
    { passive: true },
  );

  const finish = (e: TouchEvent) => {
    if (ignore) return;
    const panel = activePanel;
    activePanel = null;
    if (panel) {
      panel.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = '';
      window.setTimeout(() => {
        panel.style.transition = '';
      }, 200);
    }
    if (!e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    const dt = Date.now() - st;
    const minDist = dt < 260 ? 42 : 58;
    if (axis !== 'v' && dt < 700 && Math.abs(dx) >= minDist && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const tabs = visibleTabs();
      const idx = tabs.indexOf(store.state.tab);
      const nextIdx = dx < 0 ? idx + 1 : idx - 1;
      if (nextIdx >= 0 && nextIdx < tabs.length) {
        onSwitchTab(tabs[nextIdx], dx < 0 ? 1 : -1);
      }
    }
  };

  document.addEventListener('touchend', finish, { passive: true });
  document.addEventListener('touchcancel', finish, { passive: true });
}

/** Horizontal swipe inside the Detail Modal to step previous/next item. */
export function attachModalSwipe(
  modalEl: HTMLElement | null,
  onPrev: () => void,
  onNext: () => void,
): void {
  if (!modalEl) return;
  let sx = 0;
  let sy = 0;
  let st = 0;
  let ignore = false;

  modalEl.addEventListener(
    'touchstart',
    e => {
      if (!isCompactLayout() || e.touches.length !== 1) {
        ignore = true;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('.ds-table-wrap, .snowball-svg, input, select, button')) {
        ignore = true;
        return;
      }
      ignore = false;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      st = Date.now();
    },
    { passive: true },
  );

  modalEl.addEventListener(
    'touchend',
    e => {
      if (ignore || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      const dt = Date.now() - st;
      if (dt < 650 && Math.abs(dx) >= 54 && Math.abs(dx) > Math.abs(dy) * 1.55) {
        if (dx < 0) onNext();
        else onPrev();
      }
    },
    { passive: true },
  );
}

/** Mobile Pull-to-refresh — strictly active only when local live server (--serve) is detected. */
export function initPullToRefresh(
  isEnabled: () => boolean,
  onRefresh: () => Promise<void>,
): void {
  const pill = document.getElementById('ptrPill');
  const scroll = document.getElementById('pageScroll');
  if (!pill || !scroll) return;

  let sy = 0;
  let pulling = false;
  let ready = false;
  let busy = false;

  const pageScrollTop = () => {
    if (isCompactLayout()) return window.scrollY || document.documentElement.scrollTop || 0;
    return scroll.scrollTop;
  };

  document.addEventListener(
    'touchstart',
    e => {
      if (busy || !isCompactLayout() || !isEnabled() || e.touches.length !== 1) return;
      if (
        pageScrollTop() > 2 ||
        document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ||
        document.getElementById('drawerBackdrop')?.classList.contains('is-open')
      ) {
        return;
      }
      sy = e.touches[0].clientY;
      pulling = true;
      ready = false;
    },
    { passive: true },
  );

  document.addEventListener(
    'touchmove',
    e => {
      if (!pulling || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - sy;
      if (dy <= 10 || pageScrollTop() > 2) {
        pill.classList.remove('is-show');
        pill.style.transform = 'translate(-50%, -48px)';
        ready = false;
        return;
      }
      const pull = Math.min(92, dy * 0.45);
      pill.classList.add('is-show');
      pill.style.transform = `translate(-50%, ${Math.round(pull - 36)}px)`;
      ready = dy >= 76;
      const lbl = pill.querySelector('span');
      if (lbl) lbl.textContent = ready ? t('gestures.releaseToRefresh') : t('gestures.pullToRefresh');
    },
    { passive: true },
  );

  const finish = async () => {
    if (!pulling) return;
    pulling = false;
    if (ready && !busy) {
      busy = true;
      const lbl = pill.querySelector('span');
      if (lbl) lbl.textContent = t('gestures.refreshing');
      pill.style.transform = 'translate(-50%, 6px)';
      try {
        await onRefresh();
      } finally {
        busy = false;
        pill.classList.remove('is-show');
        pill.style.transform = 'translate(-50%, -48px)';
      }
    } else {
      pill.classList.remove('is-show');
      pill.style.transform = 'translate(-50%, -48px)';
    }
  };

  document.addEventListener('touchend', finish, { passive: true });
  document.addEventListener('touchcancel', finish, { passive: true });
}
