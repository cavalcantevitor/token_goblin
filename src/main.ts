import '../styles/yggdrasil/tokens.css';
import '../styles/yggdrasil/base.css';
import '../styles/yggdrasil/components.css';
import '../styles/theme-overrides.css';
import '../styles/layout.css';
import '../styles/charts.css';
import '../styles/modal.css';
import '../styles/motion.css';

import { exportRowsToCSV } from './core/export';
import { fmtMonth } from './core/format';
import { levelMatch, periodMatch } from './core/metrics';
import { initLocale, t, toggleLocale } from './i18n';
import { TAB_ORDER, store } from './state/store';
import { applyTheme, initTheme, syncThemeButtonLabel } from './state/theme';
import type { CatKey, MetricKey, MonthMetricKey, TabId, TokenGoblinPayload } from './types/payload';
import {
  initFilters,
  populateFilterOptions,
  renderFilterMeta,
  renderPicker,
  resetFiltersWithUndo,
  setBottomSheet,
  toggleMenu,
} from './ui/filters';
import { mountSprite } from './ui/icons';
import {
  closeDetail,
  initModal,
  isModalOpen,
  isShortcutsModalOpen,
  navigateModal,
  openHermesSessionDetail,
  openModelDetail,
  openSessionDetail,
  openShortcutsModal,
} from './ui/modal';
import { prefersReducedMotion, syncSlidingIndicator } from './ui/motion';
import { bindSegmented, syncAllSegmentedSliders } from './ui/segmented';
import { initPullToRefresh, initSwipeNavigation } from './ui/swipe';
import { showToast } from './ui/toast';
import { hideTip, initTooltips, showTipForEl } from './ui/tooltip';
import { renderScatter, renderSimulator, renderVersus, updateMixOutputs } from './views/compare';
import { renderHermes } from './views/hermes';
import { renderMonthly, renderOverview, renderRanking } from './views/overview';
import { getTableData, renderHealth, renderSourcesStatus, renderTable, renderTopSessions } from './views/sessions';

declare global {
  interface Window {
    __TOKEN_GOBLIN_DATA__?: TokenGoblinPayload;
  }
}

function syncTabSlider(animate = true): void {
  syncSlidingIndicator(
    document.getElementById('mainTabs'),
    '#mainTabs .ds-tab[aria-selected="true"]',
    'tabs-slider',
    animate,
  );
}

function updateFooterTimestamp(): void {
  const el = document.getElementById('footerUpdated');
  if (el) el.textContent = t('footer.updatedAt', { ts: store.payload?.generatedAt || '' }).trim();
}

function renderCurrentTab(): void {
  renderFilterMeta();
  if (store.state.tab === 'overview') {
    renderOverview();
    renderMonthly();
    renderRanking();
  } else if (store.state.tab === 'compare') {
    renderScatter();
    renderVersus();
    renderSimulator();
  } else if (store.state.tab === 'sessions') {
    renderHealth();
    renderTopSessions();
    renderTable();
    renderSourcesStatus();
  } else if (store.state.tab === 'hermes') {
    renderHermes();
  }
  requestAnimationFrame(() => syncAllSegmentedSliders());
}

function scrollPageToTop(smooth = false): void {
  const behavior: ScrollBehavior = smooth && !prefersReducedMotion() ? 'smooth' : 'auto';
  if (window.innerWidth <= 1100) {
    window.scrollTo({ top: 0, behavior });
  } else {
    document.getElementById('pageScroll')?.scrollTo({ top: 0, behavior });
  }
}

function setTab(tab: TabId, swipeDir = 0, pushHistory = true): void {
  if (!TAB_ORDER.includes(tab)) return;
  const tabBtn = document.querySelector<HTMLButtonElement>(`#mainTabs [data-tab="${tab}"]`);
  if (tabBtn?.hidden) return;

  const isSameTab = store.state.tab === tab;
  store.state.tab = tab;

  TAB_ORDER.forEach(tId => {
    const p = document.getElementById(`panel-${tId}`);
    if (!p) return;
    p.hidden = tId !== tab;
    p.classList.remove('anim-left', 'anim-right', 'is-entering');
    if (tId === tab) {
      void p.offsetWidth;
      if (swipeDir !== 0) {
        p.classList.add(swipeDir > 0 ? 'anim-left' : 'anim-right');
      } else if (!isSameTab && !prefersReducedMotion()) {
        p.classList.add('is-entering');
      }
    }
  });
  document.querySelectorAll<HTMLButtonElement>('#mainTabs .ds-tab').forEach(b => {
    const active = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(active));
    if (active && window.innerWidth <= 1100) {
      b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });
  toggleMenu(false);
  hideTip();
  scrollPageToTop(false);
  store.syncUrlHash(pushHistory);
  renderCurrentTab();
  requestAnimationFrame(() => syncTabSlider(true));
}

function stepPeriod(dir: -1 | 1): void {
  if (store.state.tab === 'hermes' || !store.allMonths.length) return;
  const seq = ['all', ...store.allMonths];
  const curIdx = seq.indexOf(store.state.period);
  const baseIdx = curIdx >= 0 ? curIdx : 0;
  const nextIdx = (baseIdx + dir + seq.length) % seq.length;
  store.state.period = seq[nextIdx];
  store.syncUrlHash();
  renderCurrentTab();
  showToast(
    store.state.period === 'all'
      ? t('toast.periodAll')
      : t('toast.periodSelected', { month: fmtMonth(store.state.period) }),
  );
}

function switchLanguage(): void {
  toggleLocale();
  syncThemeButtonLabel();
  populateFilterOptions();
  renderPicker();
  updateFooterTimestamp();
  renderCurrentTab();
  if (isShortcutsModalOpen()) {
    openShortcutsModal();
  } else if (isModalOpen()) {
    closeDetail();
  }
  requestAnimationFrame(() => {
    syncTabSlider(false);
    syncAllSegmentedSliders();
  });
  showToast(t('toast.langSwitched'));
}

async function loadInitialPayload(): Promise<TokenGoblinPayload> {
  if (window.__TOKEN_GOBLIN_DATA__ && Array.isArray(window.__TOKEN_GOBLIN_DATA__.records)) {
    return window.__TOKEN_GOBLIN_DATA__;
  }
  try {
    const res = await fetch('/api/usage', { cache: 'no-store' });
    if (res.ok) {
      store.apiAvailable = true;
      return (await res.json()) as TokenGoblinPayload;
    }
  } catch {
    // fallback to static JSON
  }
  try {
    const res = await fetch('./data/usage.v2.json', { cache: 'no-store' });
    if (res.ok) return (await res.json()) as TokenGoblinPayload;
  } catch {
    // fallback to demo dataset
  }
  const demo = await fetch('./data/demo.v2.json', { cache: 'no-store' });
  if (!demo.ok) throw new Error(t('error.loadDemoFailed'));
  store.isDemo = true;
  return (await demo.json()) as TokenGoblinPayload;
}

async function refreshLiveData(): Promise<void> {
  if (!store.apiAvailable) return;
  const btn = document.getElementById('refreshBtn') as HTMLButtonElement | null;
  if (btn) {
    btn.classList.add('is-spinning');
    btn.disabled = true;
  }
  try {
    const res = await fetch('/api/refresh', { method: 'POST' });
    if (!res.ok) throw new Error('Refresh failed');
    const next = (await res.json()) as TokenGoblinPayload;
    store.setPayload(next, true);
    populateFilterOptions();
    renderPicker();
    updateFooterTimestamp();
    renderCurrentTab();
    showToast(t('toast.dataUpdated'));
  } catch {
    showToast(t('toast.refreshUnavailable'));
  } finally {
    if (btn) {
      btn.classList.remove('is-spinning');
      btn.disabled = false;
    }
  }
}

async function bootstrap(): Promise<void> {
  mountSprite();
  initLocale();
  initTheme();
  initTooltips();
  initModal();

  const payload = await loadInitialPayload();
  store.setPayload(payload, false);
  store.restoreFromUrlHash();
  populateFilterOptions();
  updateFooterTimestamp();

  const applyLoadedPayload = (next: TokenGoblinPayload, isDemoMode: boolean) => {
    store.isDemo = isDemoMode;
    store.setPayload(next, false);
    store.state.period = 'all';
    store.state.tool = 'all';
    store.state.level = 'all';
    store.state.billing = 'all';
    store.state.hermesSource = 'all';
    store.state.hermesMinAmp = 0;
    populateFilterOptions();
    renderPicker();
    updateFooterTimestamp();
    const demoBadge = document.getElementById('demoBadge');
    if (demoBadge) demoBadge.hidden = !store.isDemo;
    const hasHermes = (next.hermes?.sessions?.length || 0) > 0;
    const hermesBtn = document.querySelector<HTMLButtonElement>('#mainTabs [data-tab="hermes"]');
    if (hermesBtn) hermesBtn.hidden = !hasHermes;
    if (!hasHermes && store.state.tab === 'hermes') setTab('overview', 0, false);
    else renderCurrentTab();
  };

  const importLocalJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as TokenGoblinPayload;
      if (!parsed || !Array.isArray(parsed.records) || typeof parsed.pricing !== 'object') {
        throw new Error('Invalid format');
      }
      applyLoadedPayload(parsed, false);
      showToast(t('toast.jsonLoaded', { count: parsed.records.length }));
    } catch {
      showToast(t('toast.jsonInvalid'));
    }
  };

  const demoBadge = document.getElementById('demoBadge');
  if (demoBadge) demoBadge.hidden = !store.isDemo;

  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.hidden = !store.apiAvailable;
    refreshBtn.addEventListener('click', refreshLiveData);
  }

  const loadJsonBtn = document.getElementById('loadJsonBtn');
  const loadJsonInput = document.getElementById('loadJsonInput') as HTMLInputElement | null;
  if (loadJsonBtn && loadJsonInput) {
    loadJsonBtn.hidden = store.apiAvailable;
    loadJsonBtn.addEventListener('click', () => loadJsonInput.click());
    loadJsonInput.addEventListener('change', () => {
      const file = loadJsonInput.files?.[0];
      if (file) void importLocalJsonFile(file);
      loadJsonInput.value = '';
    });
  }

  if (!store.apiAvailable) {
    window.addEventListener('dragover', e => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    });
    window.addEventListener('drop', e => {
      const file = e.dataTransfer?.files?.[0];
      if (file && file.name.toLowerCase().endsWith('.json')) {
        e.preventDefault();
        void importLocalJsonFile(file);
      }
    });
  }

  // Hide Hermes tab if there is no Hermes data on this machine
  const hasHermes = (payload.hermes?.sessions?.length || 0) > 0;
  const hermesTabBtn = document.querySelector<HTMLButtonElement>('#mainTabs [data-tab="hermes"]');
  if (hermesTabBtn) hermesTabBtn.hidden = !hasHermes;
  if (!hasHermes && store.state.tab === 'hermes') store.state.tab = 'overview';

  document.getElementById('langBtn')?.addEventListener('click', () => switchLanguage());
  document.getElementById('themeBtn')?.addEventListener('click', () => {
    applyTheme(store.state.theme === 'dark' ? 'light' : 'dark', true);
  });
  document.getElementById('footerShortcutsBtn')?.addEventListener('click', () => openShortcutsModal());

  initFilters(renderCurrentTab);
  initSwipeNavigation((tab, dir) => setTab(tab, dir, true));
  initPullToRefresh(() => store.apiAvailable, refreshLiveData);

  // Segmented controls with sliding pill indicator
  bindSegmented<MonthMetricKey>('monthMetricCtl', store.state.monthMetric, v => {
    store.state.monthMetric = v;
    renderMonthly();
  });
  bindSegmented<'abs' | 'pct'>('scaleCtl', store.state.scale, v => {
    store.state.scale = v;
    renderRanking();
  });
  const syncGroupCtl = bindSegmented<'variant' | 'model'>('groupCtl', store.state.group, v => {
    store.state.group = v;
    renderCurrentTab();
  });
  const syncSimMode = bindSegmented<'all' | 'mix'>('simModeCtl', store.state.simMode, v => {
    store.state.simMode = v;
    renderSimulator();
  });
  bindSegmented<'cost' | 'tokens'>('unitCtl', store.state.unit, v => {
    store.state.unit = v;
    renderTable();
  });

  document.getElementById('mainTabs')?.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.ds-tab');
    if (!b?.dataset.tab) return;
    const target = b.dataset.tab as TabId;
    if (target === store.state.tab) {
      scrollPageToTop(true);
    } else {
      setTab(target, 0, true);
    }
  });

  window.addEventListener('hashchange', () => {
    store.restoreFromUrlHash(true);
    setTab(store.state.tab, 0, false);
  });

  window.addEventListener('resize', () => {
    syncTabSlider(false);
    syncAllSegmentedSliders();
  });

  document.getElementById('trendToggleBtn')?.addEventListener('click', () => {
    store.state.showTrendLine = !store.state.showTrendLine;
    renderMonthly();
  });
  document.getElementById('rankMetricSelect')?.addEventListener('change', e => {
    store.state.metric = (e.target as HTMLSelectElement).value as MetricKey;
    renderRanking();
  });
  document.getElementById('zeroColsBtn')?.addEventListener('click', () => {
    store.state.showZeroCols = !store.state.showZeroCols;
    renderTable();
  });
  document.getElementById('simSource')?.addEventListener('change', e => {
    store.state.sim = (e.target as HTMLSelectElement).value;
    renderSimulator();
  });
  document.getElementById('mixSecSel')?.addEventListener('change', e => {
    store.state.mixSec = (e.target as HTMLSelectElement).value;
    updateMixOutputs();
  });
  document.getElementById('mixSlider')?.addEventListener('input', e => {
    store.state.mixPct = Number((e.target as HTMLInputElement).value);
    updateMixOutputs();
  });
  document.getElementById('mixTicks')?.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.mix-tick');
    if (b?.dataset.pct) {
      store.state.mixPct = Number(b.dataset.pct);
      updateMixOutputs();
    }
  });
  document.getElementById('csvBtn')?.addEventListener('click', () => {
    const { sorted } = getTableData();
    exportRowsToCSV(sorted, store.state.period);
    showToast(t('toast.csvExported', { count: sorted.length }));
  });
  document.getElementById('hermesShowAllBtn')?.addEventListener('click', () => {
    store.state.hermesShowAll = !store.state.hermesShowAll;
    renderHermes();
  });
  document.getElementById('hermesToolsShowAllBtn')?.addEventListener('click', () => {
    store.state.hermesToolsShowAll = !store.state.hermesToolsShowAll;
    renderHermes();
  });

  // Delegated clicks
  document.addEventListener('click', e => {
    const target = e.target as HTMLElement;
    const tipBtn = target.closest<HTMLElement>('.info-tip');
    if (tipBtn) {
      e.stopPropagation();
      showTipForEl(tipBtn);
      return;
    }
    const clearBtn = target.closest<HTMLElement>('[data-clear-filters]');
    if (clearBtn && !clearBtn.closest('#activeChipsBar')) {
      resetFiltersWithUndo(store.state.tab === 'hermes' ? 'hermes' : 'global', renderCurrentTab);
      return;
    }
    const mc = target.closest<HTMLElement>('[data-month]');
    if (mc?.dataset.month) {
      store.state.period = store.state.period === mc.dataset.month ? 'all' : mc.dataset.month;
      store.syncUrlHash();
      renderCurrentTab();
      return;
    }
    const cat = target.closest<HTMLElement>('[data-cat]');
    if (cat?.dataset.cat) {
      const k = cat.dataset.cat as CatKey;
      store.state.focus = store.state.focus === k ? null : k;
      renderOverview();
      renderMonthly();
      renderRanking();
      return;
    }
    const rt = target.closest<HTMLElement>('[data-rank-toggle]');
    if (rt) {
      store.state.rankShowAll = !store.state.rankShowAll;
      renderRanking();
      return;
    }
    const vp = target.closest<HTMLElement>('[data-vsa]');
    if (vp?.dataset.vsa && vp.dataset.vsb) {
      store.state.vsA = vp.dataset.vsa;
      store.state.vsB = vp.dataset.vsb;
      renderVersus();
      return;
    }
    const sp = target.closest<HTMLElement>('[data-sim-preset]');
    if (sp?.dataset.simPreset) {
      const [m, pctStr] = sp.dataset.simPreset.split('|');
      if (store.payload.pricing[m]) {
        store.state.simMode = 'mix';
        syncSimMode('mix');
        store.state.mixSec = m;
        store.state.mixPct = Number(pctStr);
        renderSimulator();
      }
      return;
    }
    const sim = target.closest<HTMLElement>('[data-simulate]');
    if (sim?.dataset.simulate) {
      store.state.sim = sim.dataset.simulate;
      closeDetail();
      setTab('compare', 0, true);
      document.getElementById('simSource')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const sortBtn = target.closest<HTMLElement>('[data-sort]');
    if (sortBtn?.dataset.sort) {
      const k = sortBtn.dataset.sort;
      store.state.tSort =
        store.state.tSort.key === k
          ? { key: k, dir: (store.state.tSort.dir * -1) as 1 | -1 }
          : { key: k, dir: ['model', 'tools'].includes(k) ? 1 : -1 };
      renderTable();
      return;
    }
    const hs = target.closest<HTMLElement>('[data-hermes-sess]');
    if (hs?.dataset.hermesSess) {
      const H = store.payload.hermes;
      const list = [...H.sessions]
        .filter(
          x =>
            (store.state.hermesSource === 'all' || x.source === store.state.hermesSource) &&
            x.amplification >= store.state.hermesMinAmp,
        )
        .sort((a, b) =>
          store.state.hermesSessSort === 'amp'
            ? b.amplification - a.amplification
            : store.state.hermesSessSort === 'cpt'
              ? b.costPerTurn - a.costPerTurn
              : store.state.hermesSessSort === 'payload'
                ? b.toolPayloadChars - a.toolPayloadChars
                : store.state.hermesSessSort === 'date'
                  ? b.date.localeCompare(a.date)
                  : b.cost - a.cost,
        );
      const found = list.find(x => x.id === hs.dataset.hermesSess);
      if (found) openHermesSessionDetail(found, list);
      return;
    }
    const gs = target.closest<HTMLElement>('[data-sess-id]');
    if (gs?.dataset.sessId) {
      const list = (store.payload.sessions || [])
        .filter(
          x =>
            store.state.models.has(x.model) &&
            periodMatch(x.month, store.state.period, store.allMonths) &&
            (store.state.tool === 'all' || x.tool === store.state.tool) &&
            levelMatch(x.level, store.state.level) &&
            (store.state.billing === 'all' || x.billing === store.state.billing),
        )
        .slice(0, 10);
      const found = list.find(x => x.id === gs.dataset.sessId);
      if (found) openSessionDetail(found, list);
      return;
    }
    const row = target.closest<HTMLElement>('[data-row]');
    if (row?.dataset.row && !target.closest('.ds-modal')) {
      const container = row.closest('#rankRows, #tbody');
      const siblingIds = container
        ? Array.from(container.querySelectorAll<HTMLElement>('[data-row]'))
            .map(el => el.dataset.row!)
            .filter(Boolean)
        : undefined;
      openModelDetail(row.dataset.row, siblingIds);
      return;
    }
    if (document.getElementById('modelMenu')?.classList.contains('is-open') && !target.closest('#modelDropdown')) {
      toggleMenu(false);
    }
    if (!target.closest('#touchTipSheet')) hideTip();
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (isModalOpen()) closeDetail();
      else if (document.getElementById('filterSidebar')?.classList.contains('is-sheet-open')) setBottomSheet(false);
      else {
        toggleMenu(false);
        hideTip();
      }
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
      setTab(TAB_ORDER[Number(e.key) - 1], 0, true);
    } else if (e.key === '[') {
      stepPeriod(-1);
    } else if (e.key === ']') {
      stepPeriod(1);
    } else if (e.key === 'g' || e.key === 'G') {
      if (store.state.tab !== 'hermes') {
        const next = store.state.group === 'variant' ? 'model' : 'variant';
        store.state.group = next;
        syncGroupCtl(next);
        renderCurrentTab();
        showToast(next === 'model' ? t('toast.groupedByModels') : t('toast.groupedByVariants'));
      }
    } else if (e.key === '0') {
      resetFiltersWithUndo(store.state.tab === 'hermes' ? 'hermes' : 'global', renderCurrentTab);
    } else if (e.key === 't' || e.key === 'T') {
      applyTheme(store.state.theme === 'dark' ? 'light' : 'dark', true);
    } else if (e.key === 'l' || e.key === 'L') {
      switchLanguage();
    } else if (e.key === '/' && store.state.tab !== 'hermes') {
      e.preventDefault();
      toggleMenu(true);
    } else if ((e.key === 'r' || e.key === 'R') && store.apiAvailable) {
      refreshLiveData();
    }
  });

  setTab(store.state.tab, 0, false);
  requestAnimationFrame(() => {
    syncTabSlider(false);
    syncAllSegmentedSliders();
  });
}

bootstrap().catch(err => {
  console.error(err);
  document.body.innerHTML = `<div style="padding:32px;font-family:sans-serif"><h2>${t('error.loadTitle')}</h2><pre>${String(err)}</pre></div>`;
});
