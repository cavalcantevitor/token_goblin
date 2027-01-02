import { t } from '../i18n';
import { TAB_ORDER, store } from '../state/store';
import { applyTheme } from '../state/theme';
import type { GroupMode, TabId } from '../types/payload';
import { closeAllPopovers, isAnyPopoverOpen, resetFiltersWithUndo, setBottomSheet, toggleMenu } from './filters';
import { closeDetail, isModalOpen, isShortcutsModalOpen, navigateModal, openShortcutsModal } from './modal';
import { showToast } from './toast';
import { hideTip } from './tooltip';

export interface ShortcutsDeps {
  setTab: (tab: TabId, swipeDir?: number, pushHistory?: boolean) => void;
  stepPeriod: (dir: -1 | 1) => void;
  renderCurrentTab: () => void;
  syncGroupCtl: (val: GroupMode) => void;
  syncThemeCtl: (val: 'dark' | 'light') => void;
  applyLanguageUI: () => void;
  refreshLiveData: () => void;
}

export function initShortcuts(deps: ShortcutsDeps): void {
  document.addEventListener('keydown', e => {
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (isModalOpen()) closeDetail();
      else if (isAnyPopoverOpen()) closeAllPopovers();
      else if (document.getElementById('filterSidebar')?.classList.contains('is-sheet-open')) setBottomSheet(false);
      else hideTip();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

    if (isModalOpen()) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateModal(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateModal(1);
        return;
      }
      if (e.key === '?' && isShortcutsModalOpen()) {
        e.preventDefault();
        closeDetail();
        return;
      }
      return;
    }

    if (e.key === '?') {
      e.preventDefault();
      openShortcutsModal();
    } else if (e.key >= '1' && e.key <= '4') {
      deps.setTab(TAB_ORDER[Number(e.key) - 1], 0, true);
    } else if (e.key === '[') {
      deps.stepPeriod(-1);
    } else if (e.key === ']') {
      deps.stepPeriod(1);
    } else if (e.key === 'g' || e.key === 'G') {
      if (store.state.tab !== 'hermes') {
        const order: GroupMode[] = ['variant', 'model', 'harness'];
        const next = order[(order.indexOf(store.state.group) + 1) % order.length];
        store.state.group = next;
        deps.syncGroupCtl(next);
        deps.renderCurrentTab();
        showToast(
          next === 'harness'
            ? t('toast.groupedByHarness')
            : next === 'model'
              ? t('toast.groupedByModels')
              : t('toast.groupedByVariants'),
        );
      }
    } else if (e.key === '0') {
      resetFiltersWithUndo(store.state.tab === 'hermes' ? 'hermes' : 'global', deps.renderCurrentTab);
    } else if (e.key === 't' || e.key === 'T') {
      const nextTheme = store.state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(nextTheme, true);
      deps.syncThemeCtl(nextTheme);
    } else if (e.key === 'l' || e.key === 'L') {
      deps.applyLanguageUI();
    } else if (e.key === '/' && store.state.tab !== 'hermes') {
      e.preventDefault();
      toggleMenu(true);
    } else if ((e.key === 'r' || e.key === 'R') && (store.apiAvailable || store.linkedFileAvailable)) {
      deps.refreshLiveData();
    }
  });
}
