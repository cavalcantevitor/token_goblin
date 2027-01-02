import '../styles/yggdrasil/tokens.css';
import '../styles/yggdrasil/base.css';
import '../styles/yggdrasil/components.css';
import '../styles/theme-overrides.css';
import '../styles/layout.css';
import '../styles/charts.css';
import '../styles/modal.css';
import '../styles/motion.css';

import { IMPORT_FORMAT_LABELS, importUsageText } from '@token-goblin/core/importers';
import { exportRowsToCSV } from './core/export';
import {
  clearLinkedFile,
  getLinkedFileHandle,
  isFileLinkSupported,
  pickAndLinkLocalFile,
  refreshLinkedLocalFile,
} from './core/file-link';
import { fmtMonth } from './core/format';
import { clearSavedPayload, loadSavedPayload, saveLocalPayload } from './core/web-storage';
import { LEVEL_FILTER_KEYS, computeReasoningGroups, levelMatch, periodMatch } from './core/metrics';
import { getLocale, initLocale, setLocale, t, toggleLocale, type Locale } from './i18n';
import { TAB_ORDER, store } from './state/store';
import { isCompactLayout, syncTableScrollFades } from './ui/layout';
import { applyTheme, initTheme, syncThemeButtonLabel } from './state/theme';
import type {
  CatKey,
  GroupMode,
  MetricKey,
  MonthMetricKey,
  TabId,
  TemporalMetricKey,
  TemporalMode,
  TokenGoblinPayload,
  TrendGranularity,
} from './types/payload';
import {
  closeAllPopovers,
  initFilters,
  isAnyPopoverOpen,
  isInsideActivePopover,
  populateFilterOptions,
  renderFilterMeta,
  renderHarnessMenu,
  renderHermesModelsMenu,
  renderPeriodMenu,
  resetFiltersWithUndo,
  setBottomSheet,
  syncFilterSheetInert,
  toggleMenu,
} from './ui/filters';
import { initShortcuts } from './ui/shortcuts';
import { mountSprite } from './ui/icons';
import {
  closeDetail,
  initModal,
  isModalOpen,
  isShortcutsModalOpen,
  isWhatsNewModalOpen,
  maybeOpenWhatsNew,
  navigateModal,
  openHermesSessionDetail,
  openModelDetail,
  openSessionDetail,
  openShortcutsModal,
  openWhatsNewModal,
} from './ui/modal';
import { prefersReducedMotion, syncSlidingIndicator } from './ui/motion';
import { bindSegmented, syncAllSegmentedSliders } from './ui/segmented';
import { initPullToRefresh, initSwipeNavigation } from './ui/swipe';
import { showToast } from './ui/toast';
import { hideTip, initTooltips, showTipForEl } from './ui/tooltip';
import { renderScatter, renderVersus, selectReasoningTier } from './views/compare';
import { renderHermes } from './views/hermes';
import { renderMonthly, renderOverview, renderRanking } from './views/overview';
import { renderTemporal } from './views/temporal';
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
    renderTemporal();
    renderRanking();
  } else if (store.state.tab === 'compare') {
    renderScatter();
    renderVersus();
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
  if (isCompactLayout()) {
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
    if (active && isCompactLayout()) {
      b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });
  closeAllPopovers();
  hideTip();
  scrollPageToTop(false);
  store.syncUrlHash(pushHistory);
  renderCurrentTab();
  requestAnimationFrame(() => syncTabSlider(true));
}

function stepPeriod(dir: -1 | 1): void {
  if (store.state.tab === 'hermes' || !store.allMonths.length) return;
  const seq = ['all', ...store.allMonths];
  const single = store.singleSelectedMonth();
  const curVal = store.state.periodPreset === 'all' ? 'all' : single || 'all';
  const curIdx = seq.indexOf(curVal);
  const baseIdx = curIdx >= 0 ? curIdx : 0;
  const nextVal = seq[(baseIdx + dir + seq.length) % seq.length];

  if (nextVal === 'all') {
    store.state.periodPreset = 'all';
    store.state.periodMonths = new Set(store.allMonths);
  } else {
    store.state.periodPreset = null;
    store.state.periodMonths = new Set([nextVal]);
  }
  renderPeriodMenu();
  store.syncUrlHash();
  renderCurrentTab();
  showToast(
    nextVal === 'all'
      ? t('toast.periodAll')
      : t('toast.periodSelected', { month: fmtMonth(nextVal) }),
  );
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
    // fallback to browser-saved or static JSON
  }
  const linkedHandle = await getLinkedFileHandle();
  if (linkedHandle) {
    store.linkedFileAvailable = true;
  }
  const saved = await loadSavedPayload();
  if (saved) {
    store.hasSavedLocalData = true;
    return saved.payload;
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

async function fetchDemoPayload(): Promise<TokenGoblinPayload> {
  const demo = await fetch('./data/demo.v2.json', { cache: 'no-store' });
  if (!demo.ok) throw new Error(t('error.loadDemoFailed'));
  return (await demo.json()) as TokenGoblinPayload;
}

async function refreshLiveData(): Promise<void> {
  if (!store.apiAvailable && !store.linkedFileAvailable) return;
  const btn = document.getElementById('refreshBtn') as HTMLButtonElement | null;
  if (btn) {
    btn.classList.add('is-spinning');
    btn.disabled = true;
  }
  try {
    if (store.apiAvailable) {
      const refreshToken = document.querySelector('meta[name="tg-refresh-token"]')?.getAttribute('content') || '';
      const res = await fetch('/api/refresh', {
        method: 'POST',
        headers: refreshToken ? { 'X-Token-Goblin-Refresh': refreshToken } : undefined,
      });
      if (res.status === 403) {
        showToast(t('toast.refreshForbidden'), { variant: 'error' });
        return;
      }
      if (!res.ok) throw new Error('Refresh failed');
      const next = (await res.json()) as TokenGoblinPayload;
      store.setPayload(next, true);
      populateFilterOptions();
      updateFooterTimestamp();
      renderCurrentTab();
      showToast(t('toast.dataUpdated'));
    } else if (store.linkedFileAvailable) {
      const linked = await refreshLinkedLocalFile();
      if (!linked) throw new Error('No linked file');
      await saveLocalPayload(linked.result.payload, linked.filename, linked.result.format);
      store.hasSavedLocalData = true;
      store.isDemo = false;
      store.setPayload(linked.result.payload, true);
      populateFilterOptions();
      updateFooterTimestamp();
      renderCurrentTab();
      showToast(t('toast.linkedFileRefreshed', { count: linked.result.recordCount }));
    }
  } catch {
    showToast(t('toast.refreshUnavailable'), { variant: 'warn' });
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
    store.state.periodPreset = 'all';
    store.state.periodMonths = new Set(store.allMonths);
    store.state.tools = new Set(store.allTools);
    store.state.levels = new Set(LEVEL_FILTER_KEYS);
    store.state.billings = new Set(store.allBillings);
    store.state.hermesModels = new Set(store.hermesAllModels);
    store.state.hermesPeriodPreset = 'all';
    store.state.hermesPeriodMonths = new Set(store.hermesAllMonths);
    store.state.hermesSources = new Set(store.hermesAllSources);
    store.state.hermesTasks = new Set(store.hermesAllTasks);
    store.state.hermesMinAmp = 0;
    populateFilterOptions();
    updateFooterTimestamp();
    const demoBadge = document.getElementById('demoBadge');
    if (demoBadge) demoBadge.hidden = !store.isDemo;
    const hasHermes = (next.hermes?.sessions?.length || 0) > 0;
    const hermesBtn = document.querySelector<HTMLButtonElement>('#mainTabs [data-tab="hermes"]');
    if (hermesBtn) hermesBtn.hidden = !hasHermes;
    if (!hasHermes && store.state.tab === 'hermes') setTab('overview', 0, false);
    else renderCurrentTab();
  };

  const syncZeroServerControls = () => {
    const refreshEl = document.getElementById('refreshBtn');
    if (refreshEl) refreshEl.hidden = !(store.apiAvailable || store.linkedFileAvailable);
    const linkBtn = document.getElementById('settingsLinkFileBtn');
    if (linkBtn) linkBtn.hidden = store.apiAvailable || !isFileLinkSupported();
    const clearBtn = document.getElementById('settingsClearLocalBtn');
    if (clearBtn) clearBtn.hidden = store.apiAvailable || !store.hasSavedLocalData;
  };

  const importLocalUsageFile = async (file: File) => {
    try {
      const text = await file.text();
      const result = importUsageText(text, file.name);
      await saveLocalPayload(result.payload, file.name, result.format);
      store.hasSavedLocalData = true;
      applyLoadedPayload(result.payload, false);
      syncZeroServerControls();
      showToast(
        result.warnings.length
          ? t('toast.importWarnings', { count: result.warnings.length })
          : t('toast.fileImported', {
              format: IMPORT_FORMAT_LABELS[result.format],
              count: result.recordCount,
            }),
      );
    } catch {
      showToast(t('toast.jsonInvalid'), { variant: 'error' });
    }
  };

  const demoBadge = document.getElementById('demoBadge');
  if (demoBadge) demoBadge.hidden = !store.isDemo;

  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', refreshLiveData);
  }
  syncZeroServerControls();

  const loadJsonBtn = document.getElementById('loadJsonBtn');
  const loadJsonInput = document.getElementById('loadJsonInput') as HTMLInputElement | null;
  if (loadJsonBtn && loadJsonInput) {
    loadJsonBtn.hidden = store.apiAvailable;
    loadJsonBtn.addEventListener('click', () => loadJsonInput.click());
    loadJsonInput.addEventListener('change', () => {
      const file = loadJsonInput.files?.[0];
      if (file) void importLocalUsageFile(file);
      loadJsonInput.value = '';
    });
  }

  document.getElementById('settingsLinkFileBtn')?.addEventListener('click', async () => {
    closeAllPopovers();
    if (!isFileLinkSupported()) {
      showToast(t('toast.linkedFileUnsupported'), { variant: 'warn' });
      return;
    }
    try {
      const linked = await pickAndLinkLocalFile();
      if (!linked) return;
      await saveLocalPayload(linked.result.payload, linked.filename, linked.result.format);
      store.linkedFileAvailable = true;
      store.hasSavedLocalData = true;
      applyLoadedPayload(linked.result.payload, false);
      syncZeroServerControls();
      showToast(t('toast.linkedFileSaved'));
    } catch {
      showToast(t('toast.jsonInvalid'), { variant: 'error' });
    }
  });

  document.getElementById('settingsClearLocalBtn')?.addEventListener('click', async () => {
    closeAllPopovers();
    await clearSavedPayload();
    await clearLinkedFile();
    store.hasSavedLocalData = false;
    store.linkedFileAvailable = false;
    try {
      const demo = await fetchDemoPayload();
      applyLoadedPayload(demo, true);
      syncZeroServerControls();
      showToast(t('toast.localDataCleared'));
    } catch {
      showToast(t('error.loadDemoFailed'), { variant: 'error' });
    }
  });

  if (!store.apiAvailable) {
    window.addEventListener('dragover', e => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    });
    window.addEventListener('drop', e => {
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.(json|csv|jsonl)$/i.test(file.name)) {
        e.preventDefault();
        void importLocalUsageFile(file);
      }
    });
  }

  // Hide Hermes tab if there is no Hermes data on this machine
  const hasHermes = (payload.hermes?.sessions?.length || 0) > 0;
  const hermesTabBtn = document.querySelector<HTMLButtonElement>('#mainTabs [data-tab="hermes"]');
  if (hermesTabBtn) hermesTabBtn.hidden = !hasHermes;
  if (!hasHermes && store.state.tab === 'hermes') store.state.tab = 'overview';

  const syncLangSubmenu = (loc: Locale) => {
    const curEl = document.getElementById('settingsLangCurrent');
    if (curEl) curEl.textContent = loc === 'pt-BR' ? 'Português' : 'English';
    document.querySelectorAll<HTMLButtonElement>('#settingsLangView [data-lang-opt]').forEach(btn => {
      btn.setAttribute('aria-checked', String(btn.dataset.langOpt === loc));
    });
  };

  const setSettingsSubmenu = (openLang: boolean) => {
    const mainView = document.getElementById('settingsMainView');
    const langView = document.getElementById('settingsLangView');
    if (!mainView || !langView) return;
    mainView.hidden = openLang;
    langView.hidden = !openLang;
    document.getElementById('settingsLangTrigger')?.setAttribute('aria-expanded', String(openLang));
    if (!openLang) requestAnimationFrame(() => syncAllSegmentedSliders());
  };

  const applyLanguageUI = (nextLocale?: Locale) => {
    if (nextLocale) setLocale(nextLocale, true);
    else toggleLocale();
    syncThemeButtonLabel();
    syncLangSubmenu(getLocale());
    populateFilterOptions();
    updateFooterTimestamp();
    renderCurrentTab();
    if (isShortcutsModalOpen()) {
      openShortcutsModal();
    } else if (isWhatsNewModalOpen()) {
      openWhatsNewModal();
    } else if (isModalOpen()) {
      closeDetail();
    }
    requestAnimationFrame(() => {
      syncTabSlider(false);
      syncAllSegmentedSliders();
    });
    showToast(t('toast.langSwitched'));
  };

  // Segmented controls & inline Language submenu inside Gear Settings popover
  const syncThemeCtl = bindSegmented<'dark' | 'light'>('themeSettingCtl', store.state.theme, v => {
    applyTheme(v, true);
  });
  syncLangSubmenu(getLocale());
  document.getElementById('settingsLangTrigger')?.addEventListener('click', e => {
    e.stopPropagation();
    setSettingsSubmenu(true);
  });
  document.getElementById('settingsLangBack')?.addEventListener('click', e => {
    e.stopPropagation();
    setSettingsSubmenu(false);
  });
  document.getElementById('settingsLangView')?.addEventListener('click', e => {
    const opt = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-lang-opt]');
    if (!opt?.dataset.langOpt) return;
    e.stopPropagation();
    const next = opt.dataset.langOpt as Locale;
    if (next !== getLocale()) applyLanguageUI(next);
    setSettingsSubmenu(false);
  });
  document.getElementById('settingsWhatsNewBtn')?.addEventListener('click', () => {
    closeAllPopovers();
    openWhatsNewModal();
  });
  document.getElementById('settingsShortcutsBtn')?.addEventListener('click', () => {
    closeAllPopovers();
    openShortcutsModal();
  });
  document.getElementById('footerShortcutsBtn')?.addEventListener('click', () => openShortcutsModal());

  initFilters(renderCurrentTab);
  initSwipeNavigation((tab, dir) => setTab(tab, dir, true));
  initPullToRefresh(() => store.apiAvailable || store.linkedFileAvailable, refreshLiveData);

  // Segmented controls with sliding pill indicator
  bindSegmented<TrendGranularity>('trendGranularityCtl', store.state.trendGranularity, v => {
    store.state.trendGranularity = v;
    renderMonthly();
  });
  bindSegmented<MonthMetricKey>('monthMetricCtl', store.state.monthMetric, v => {
    store.state.monthMetric = v;
    renderMonthly();
  });
  bindSegmented<TemporalMetricKey>('temporalMetricCtl', store.state.temporalMetric, v => {
    store.state.temporalMetric = v;
    renderTemporal();
  });
  bindSegmented<TemporalMode>('temporalModeCtl', store.state.temporalMode, v => {
    store.state.temporalMode = v;
    renderTemporal();
  });
  bindSegmented<'abs' | 'pct'>('scaleCtl', store.state.scale, v => {
    store.state.scale = v;
    renderRanking();
  });
  const syncGroupCtl = bindSegmented<GroupMode>('groupCtl', store.state.group, v => {
    store.state.group = v;
    renderCurrentTab();
  });
  const syncVsMode = bindSegmented<'reasoning' | 'free'>('vsModeCtl', store.state.vsMode, v => {
    store.state.vsMode = v;
    renderVersus();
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
    populateFilterOptions();
    setTab(store.state.tab, 0, false);
  });

  window.addEventListener('resize', () => {
    syncTabSlider(false);
    syncAllSegmentedSliders();
    syncTableScrollFades();
    syncFilterSheetInert();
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
  document.getElementById('csvBtn')?.addEventListener('click', () => {
    const { sorted } = getTableData();
    exportRowsToCSV(sorted, store.periodKeyForExport());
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
      const clicked = mc.dataset.month;
      const single = store.singleSelectedMonth();
      if ((e.metaKey || e.ctrlKey || e.shiftKey) && store.state.periodPreset === null) {
        const next = new Set(store.state.periodMonths);
        if (next.has(clicked)) next.delete(clicked);
        else next.add(clicked);
        store.state.periodMonths = next;
        store.state.periodPreset = next.size === store.allMonths.length || next.size === 0 ? 'all' : null;
        if (store.state.periodPreset === 'all') store.state.periodMonths = new Set(store.allMonths);
      } else if (single === clicked) {
        store.state.periodPreset = 'all';
        store.state.periodMonths = new Set(store.allMonths);
      } else {
        store.state.periodPreset = null;
        store.state.periodMonths = new Set([clicked]);
      }
      renderPeriodMenu();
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
    const vm = target.closest<HTMLElement>('[data-vs-mode]');
    if (vm?.dataset.vsMode === 'reasoning' || vm?.dataset.vsMode === 'free') {
      store.state.vsMode = vm.dataset.vsMode;
      syncVsMode(vm.dataset.vsMode);
      renderVersus();
      return;
    }
    const vmod = target.closest<HTMLElement>('[data-vs-model]');
    if (vmod?.dataset.vsModel) {
      store.state.vsModel = vmod.dataset.vsModel;
      store.state.vsA = null;
      store.state.vsB = null;
      store.state.vsLastTier = null;
      renderVersus();
      return;
    }
    const tierBtn = target.closest<HTMLElement>('[data-tier-id]');
    if (tierBtn?.dataset.tierId) {
      selectReasoningTier(tierBtn.dataset.tierId);
      return;
    }
    const cmp = target.closest<HTMLElement>('[data-compare]');
    if (cmp?.dataset.compare) {
      const id = cmp.dataset.compare;
      const modelName = id.startsWith('var:') ? id.slice(4).split('|')[0] : null;
      const groups = computeReasoningGroups(store.collapsedVariants());
      if (modelName && groups.some(g => g.model === modelName)) {
        store.state.vsMode = 'reasoning';
        syncVsMode('reasoning');
        store.state.vsModel = modelName;
        store.state.vsA = null;
        store.state.vsB = null;
      } else {
        store.state.vsMode = 'free';
        syncVsMode('free');
        store.state.vsA = id;
      }
      closeDetail();
      setTab('compare', 0, true);
      document.getElementById('versusCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
    const hm = target.closest<HTMLElement>('[data-hermes-model]');
    if (hm?.dataset.hermesModel) {
      const m = hm.dataset.hermesModel;
      if (store.state.hermesModels.size === 1 && store.state.hermesModels.has(m)) {
        store.state.hermesModels = new Set(store.hermesAllModels);
      } else {
        store.state.hermesModels = new Set([m]);
      }
      renderHermesModelsMenu();
      store.syncUrlHash();
      renderCurrentTab();
      return;
    }
    const hs = target.closest<HTMLElement>('[data-hermes-sess]');
    if (hs?.dataset.hermesSess) {
      const view = store.hermesView();
      const list = [...(view?.filteredSessions || [])].sort((a, b) =>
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
            periodMatch(x.month, x.date, store.state.periodPreset, store.state.periodMonths, store.periodCtx()) &&
            store.state.tools.has(x.tool) &&
            levelMatch(x.level, store.state.levels) &&
            store.state.billings.has(x.billing),
        )
        .slice(0, 10);
      const found = list.find(x => x.id === gs.dataset.sessId);
      if (found) openSessionDetail(found, list);
      return;
    }
    const harnessRow = target.closest<HTMLElement>('[data-harness-row]');
    if (harnessRow?.dataset.harnessRow) {
      const tool = harnessRow.dataset.harnessRow;
      if (store.state.tools.size === 1 && store.state.tools.has(tool)) {
        store.state.tools = new Set(store.allTools);
      } else {
        store.state.tools = new Set([tool]);
      }
      renderHarnessMenu();
      store.syncUrlHash();
      renderCurrentTab();
      return;
    }
    const row = target.closest<HTMLElement>('[data-row]');
    if (row?.dataset.row && !target.closest('.ds-modal')) {
      const container = row.closest('#rankRows, #tbody, #breakdownMobCards');
      const siblingIds = container
        ? Array.from(container.querySelectorAll<HTMLElement>('[data-row]'))
            .map(el => el.dataset.row!)
            .filter(Boolean)
        : undefined;
      openModelDetail(row.dataset.row, siblingIds);
      return;
    }
    if (isAnyPopoverOpen() && !isInsideActivePopover(target)) {
      closeAllPopovers();
    }
    if (!target.closest('[data-tip], .info-tip, #touchTipSheet')) hideTip();
  });

  initShortcuts({
    setTab,
    stepPeriod,
    renderCurrentTab,
    syncGroupCtl,
    syncThemeCtl,
    applyLanguageUI,
    refreshLiveData,
  });

  setTab(store.state.tab, 0, false);
  requestAnimationFrame(() => {
    syncTabSlider(false);
    syncAllSegmentedSliders();
    syncTableScrollFades();
    maybeOpenWhatsNew(store.isDemo);
  });
}

bootstrap().catch(err => {
  console.error(err);
  document.body.innerHTML = `<div style="padding:32px;font-family:sans-serif"><h2>${t('error.loadTitle')}</h2><pre>${String(err)}</pre></div>`;
});
