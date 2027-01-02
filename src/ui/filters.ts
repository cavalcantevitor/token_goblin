import { PROVIDERS, esc, fmtMonth, labelSource, labelTask, providerLabel, providerLogo, providerOf, usd } from '../core/format';
import { LEVEL_FILTER_KEYS } from '../core/metrics';
import { t } from '../i18n';
import { store } from '../state/store';
import type { PeriodPreset } from '../types/payload';
import { attachDragToDismiss } from './drag-sheet';
import { syncAllSegmentedSliders } from './segmented';
import { showToast } from './toast';

import { isCompactLayout, isPhoneLayout } from './layout';

interface PopoverDef {
  menuId: string;
  triggerId: string;
  align: 'left' | 'right';
  alwaysPortal?: boolean;
}

const POPOVERS: PopoverDef[] = [
  { menuId: 'modelMenu', triggerId: 'pickerBtn', align: 'left' },
  { menuId: 'periodMenu', triggerId: 'periodBtn', align: 'left' },
  { menuId: 'harnessMenu', triggerId: 'harnessBtn', align: 'left' },
  { menuId: 'levelMenu', triggerId: 'levelBtn', align: 'left' },
  { menuId: 'billingMenu', triggerId: 'billingBtn', align: 'left' },
  { menuId: 'hermesModelsMenu', triggerId: 'hermesModelsBtn', align: 'left' },
  { menuId: 'hermesPeriodMenu', triggerId: 'hermesPeriodBtn', align: 'left' },
  { menuId: 'hermesSourceMenu', triggerId: 'hermesSourceBtn', align: 'left' },
  { menuId: 'hermesTaskMenu', triggerId: 'hermesTaskBtn', align: 'left' },
  { menuId: 'settingsMenu', triggerId: 'settingsBtn', align: 'right', alwaysPortal: true },
];

const homeParents = new WeakMap<HTMLElement, HTMLElement>();
let activePopover: PopoverDef | null = null;
const expandedProviders = new Set<string>();

export function syncScrollLock(): void {
  const sheetOpen = document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ?? false;
  const modalOpen = document.getElementById('drawerBackdrop')?.classList.contains('is-open') ?? false;
  document.documentElement.classList.toggle('is-scroll-locked', (sheetOpen && isPhoneLayout()) || (modalOpen && isCompactLayout()));
}

export function syncFabVisibility(): void {
  const sheetOpen = document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ?? false;
  const modalOpen = document.getElementById('drawerBackdrop')?.classList.contains('is-open') ?? false;
  document.getElementById('mobileFilterBtn')?.classList.toggle('is-hidden', sheetOpen || modalOpen);
  syncScrollLock();
}

function restoreMenuHome(menu: HTMLElement): void {
  const home = homeParents.get(menu);
  if (home && menu.parentElement !== home) {
    home.appendChild(menu);
  }
  menu.style.top = '';
  menu.style.left = '';
}

function positionPopover(def: PopoverDef): void {
  const menu = document.getElementById(def.menuId);
  const trigger = document.getElementById(def.triggerId);
  if (!menu || !trigger) return;

  const usePortal = def.alwaysPortal || !isPhoneLayout();
  if (!usePortal) {
    restoreMenuHome(menu);
    return;
  }

  const portal = document.getElementById('popoverPortal');
  if (portal) {
    if (!homeParents.has(menu) && menu.parentElement) {
      homeParents.set(menu, menu.parentElement);
    }
    if (menu.parentElement !== portal) {
      portal.appendChild(menu);
    }
  }

  const r = trigger.getBoundingClientRect();
  const menuW = menu.offsetWidth || 260;
  const menuH = Math.min(menu.offsetHeight || 340, window.innerHeight - 24);
  const fitsBelow = r.bottom + 6 + menuH <= window.innerHeight - 8;
  const top = fitsBelow ? r.bottom + 6 : Math.max(8, r.top - menuH - 6);
  const rawLeft = def.align === 'right' ? r.right - menuW : r.left;
  const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menuW - 8));

  menu.style.top = `${Math.round(top)}px`;
  menu.style.left = `${Math.round(left)}px`;
}

export function closeAllPopovers(): void {
  for (const def of POPOVERS) {
    const menu = document.getElementById(def.menuId);
    const trigger = document.getElementById(def.triggerId);
    if (menu) {
      menu.classList.remove('is-open');
      restoreMenuHome(menu);
    }
    trigger?.setAttribute('aria-expanded', 'false');
  }
  activePopover = null;
  const mainView = document.getElementById('settingsMainView');
  const langView = document.getElementById('settingsLangView');
  if (mainView && langView) {
    mainView.hidden = false;
    langView.hidden = true;
    document.getElementById('settingsLangTrigger')?.setAttribute('aria-expanded', 'false');
  }
}

export function togglePopover(menuId: string, open?: boolean): void {
  const def = POPOVERS.find(p => p.menuId === menuId);
  if (!def) return;
  const menu = document.getElementById(def.menuId);
  const trigger = document.getElementById(def.triggerId);
  if (!menu || !trigger) return;

  const currentlyOpen = menu.classList.contains('is-open');
  const next = open != null ? open : !currentlyOpen;

  closeAllPopovers();
  if (!next) return;

  if (menuId === 'modelMenu') renderPicker();
  else if (menuId === 'periodMenu') renderPeriodMenu();
  else if (menuId === 'harnessMenu') renderHarnessMenu();
  else if (menuId === 'levelMenu') renderLevelMenu();
  else if (menuId === 'billingMenu') renderBillingMenu();
  else if (menuId === 'hermesModelsMenu') renderHermesModelsMenu();
  else if (menuId === 'hermesPeriodMenu') renderHermesPeriodMenu();
  else if (menuId === 'hermesSourceMenu') renderHermesSourceMenu();
  else if (menuId === 'hermesTaskMenu') renderHermesTaskMenu();

  menu.classList.add('is-open');
  trigger.setAttribute('aria-expanded', 'true');
  activePopover = def;
  positionPopover(def);

  if (menuId === 'modelMenu') {
    document.getElementById('popSearch')?.focus({ preventScroll: true });
  } else if (menuId === 'settingsMenu') {
    requestAnimationFrame(() => syncAllSegmentedSliders());
  }
}

export function toggleMenu(open?: boolean): void {
  togglePopover('modelMenu', open);
}

export function isAnyPopoverOpen(): boolean {
  return activePopover !== null;
}

export function isInsideActivePopover(target: HTMLElement | null): boolean {
  if (!activePopover || !target) return false;
  return Boolean(
    target.closest(`#${activePopover.menuId}`) || target.closest(`#${activePopover.triggerId}`),
  );
}

export function syncFilterSheetInert(): void {
  const sb = document.getElementById('filterSidebar');
  if (!sb) return;
  const hiddenSheet = isPhoneLayout() && !sb.classList.contains('is-sheet-open');
  sb.toggleAttribute('inert', hiddenSheet);
  sb.setAttribute('aria-hidden', String(hiddenSheet));
}

export function setBottomSheet(open: boolean): void {
  const sb = document.getElementById('filterSidebar');
  const bd = document.getElementById('sidebarBackdrop');
  if (!sb || !bd) return;
  const wasOpen = sb.classList.contains('is-sheet-open');
  sb.classList.toggle('is-sheet-open', open);
  bd.classList.toggle('is-open', open);
  bd.setAttribute('aria-hidden', String(!open));
  document.getElementById('mobileFilterBtn')?.setAttribute('aria-expanded', String(open));
  if (!open) closeAllPopovers();
  syncFilterSheetInert();
  syncFabVisibility();
  if (open && !wasOpen) {
    document.getElementById('sheetCloseMob')?.focus({ preventScroll: true });
  } else if (!open && wasOpen && isPhoneLayout()) {
    document.getElementById('mobileFilterBtn')?.focus({ preventScroll: true });
  }
}

function trapSheetFocus(e: KeyboardEvent): void {
  if (e.key !== 'Tab') return;
  const sheet = document.getElementById('filterSidebar');
  if (!sheet?.classList.contains('is-sheet-open')) return;
  const focusables = Array.from(
    sheet.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'),
  ).filter(el => el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function levelFilterLabel(level: string): string {
  if (level === 'low') return 'Low';
  if (level === 'medium') return 'Medium';
  if (level === 'high') return 'High';
  if (level === 'xhigh') return 'XHigh';
  if (level === 'other') return t('sidebar.reasoningOther');
  return level;
}

function billingFilterLabel(billing: string): string {
  if (billing === 'api') return t('sidebar.billingApi');
  if (billing === 'subscription') return t('sidebar.billingSub');
  if (billing === 'free') return t('sidebar.billingFree');
  return billing;
}

function anchorYear(): string {
  return (store.anchorDate || store.allMonths[store.allMonths.length - 1] || '').slice(0, 4);
}

function effectivePeriodMonths(): Set<string> {
  const s = store.state;
  if (s.periodPreset === 'all') return new Set(store.allMonths);
  if (s.periodPreset === 'ytd') {
    const y = anchorYear();
    return new Set(store.allMonths.filter(m => m.startsWith(y + '-')));
  }
  if (s.periodPreset === 'today' || s.periodPreset === '7d' || s.periodPreset === '30d' || s.periodPreset === '90d') {
    return new Set();
  }
  return new Set(s.periodMonths);
}

export function renderPicker(): void {
  const q = store.state.search.trim().toLowerCase();
  const list = document.getElementById('popList');
  if (!list) return;
  list.innerHTML =
    PROVIDERS.map(p => {
      const ms = store.allModels.filter(m => providerOf(m) === p && (!q || m.includes(q)));
      if (!ms.length) return '';
      const selectedCount = ms.filter(m => store.state.models.has(m)).length;
      const allOn = selectedCount === ms.length;
      const someOn = selectedCount > 0 && !allOn;
      const provTotal = ms.reduce((sum, m) => sum + (store.modelTotal[m] || 0), 0);
      const isExpanded = Boolean(q) || expandedProviders.has(p);
      return `<div class="pop-group">
        <div class="pop-prov-head">
          <label class="ds-check pop-prov-chk"><input type="checkbox" data-prov="${p}" ${allOn ? 'checked' : ''} ${someOn ? 'data-indet="1"' : ''} aria-label="${esc(providerLabel(p))}"/></label>
          <button type="button" class="pop-prov-toggle" data-prov-toggle="${p}" aria-expanded="${isExpanded}">
            ${providerLogo(p)}
            <span class="pop-prov-name">${esc(providerLabel(p))}</span>
            <span class="pop-prov-count">${selectedCount}/${ms.length}</span>
            <span class="ds-mono pop-prov-cost">${provTotal ? usd(provTotal) : t('common.free')}</span>
            <svg class="ds-icon ds-icon--xs pop-prov-chev" aria-hidden="true"><use href="#ic-chev-right"/></svg>
          </button>
        </div>
        <div class="pop-prov-models" ${isExpanded ? '' : 'hidden'}>
          ${ms
            .map(
              m =>
                `<label class="ds-check pop-row"><input type="checkbox" data-model="${esc(m)}" ${store.state.models.has(m) ? 'checked' : ''}/><span class="grow">${esc(m)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${store.modelTotal[m] ? usd(store.modelTotal[m]) : t('common.free')}</span></label>`,
            )
            .join('')}
        </div>
      </div>`;
    }).join('') || `<div class="empty-msg">${esc(t('sidebar.noModelFound'))}</div>`;
  list.querySelectorAll<HTMLInputElement>('[data-indet]').forEach(i => {
    i.indeterminate = true;
  });
}

export function renderPeriodMenu(): void {
  const s = store.state;
  document.querySelectorAll<HTMLButtonElement>('#periodPills [data-period-preset]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(s.periodPreset === btn.dataset.periodPreset));
  });

  const list = document.getElementById('periodList');
  if (!list) return;
  const checkedMonths = effectivePeriodMonths();

  list.innerHTML = store.allYears
    .map(year => {
      const ms = store.allMonths.filter(m => m.startsWith(year + '-')).reverse();
      if (!ms.length) return '';
      const allOn = ms.every(m => checkedMonths.has(m));
      const someOn = ms.some(m => checkedMonths.has(m));
      const yearSum = ms.reduce((acc, m) => acc + (store.monthTotal[m] || 0), 0);
      return `<div class="pop-group">
        <label class="ds-check pop-row is-head"><input type="checkbox" data-year="${esc(year)}" ${allOn ? 'checked' : ''} ${!allOn && someOn ? 'data-indet="1"' : ''}/><span class="grow">${esc(year)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${usd(yearSum, 0)}</span></label>
        ${ms
          .map(
            m =>
              `<label class="ds-check pop-row pop-row--indent"><input type="checkbox" data-month-chk="${esc(m)}" ${checkedMonths.has(m) ? 'checked' : ''}/><span class="grow">${esc(fmtMonth(m))}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${usd(store.monthTotal[m] || 0, 0)}</span></label>`,
          )
          .join('')}
      </div>`;
    })
    .join('');

  list.querySelectorAll<HTMLInputElement>('[data-indet]').forEach(i => {
    i.indeterminate = true;
  });
}

export function renderHarnessMenu(): void {
  const list = document.getElementById('harnessList');
  if (!list) return;
  list.innerHTML = store.allTools
    .map(
      tool =>
        `<label class="ds-check pop-row"><input type="checkbox" data-harness="${esc(tool)}" ${store.state.tools.has(tool) ? 'checked' : ''}/><span class="grow">${esc(tool)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${store.toolTotal[tool] ? usd(store.toolTotal[tool], 0) : t('common.free')}</span></label>`,
    )
    .join('');
}

export function renderLevelMenu(): void {
  const list = document.getElementById('levelList');
  if (!list) return;
  list.innerHTML = LEVEL_FILTER_KEYS.map(
    lvl =>
      `<label class="ds-check pop-row"><input type="checkbox" data-level="${esc(lvl)}" ${store.state.levels.has(lvl) ? 'checked' : ''}/><span class="grow">${esc(levelFilterLabel(lvl))}</span></label>`,
  ).join('');
}

export function renderBillingMenu(): void {
  const list = document.getElementById('billingList');
  if (!list) return;
  list.innerHTML = store.allBillings
    .map(
      b =>
        `<label class="ds-check pop-row"><input type="checkbox" data-billing="${esc(b)}" ${store.state.billings.has(b) ? 'checked' : ''}/><span class="grow">${esc(billingFilterLabel(b))}</span></label>`,
    )
    .join('');
}

function hermesAnchorYear(): string {
  return (store.hermesAnchorDate || store.hermesAllMonths[store.hermesAllMonths.length - 1] || '').slice(0, 4);
}

function effectiveHermesPeriodMonths(): Set<string> {
  const s = store.state;
  if (s.hermesPeriodPreset === 'all') return new Set(store.hermesAllMonths);
  if (s.hermesPeriodPreset === 'ytd') {
    const y = hermesAnchorYear();
    return new Set(store.hermesAllMonths.filter(m => m.startsWith(y + '-')));
  }
  if (
    s.hermesPeriodPreset === 'today' ||
    s.hermesPeriodPreset === '7d' ||
    s.hermesPeriodPreset === '30d' ||
    s.hermesPeriodPreset === '90d'
  ) {
    return new Set();
  }
  return new Set(s.hermesPeriodMonths);
}

export function renderHermesModelsMenu(): void {
  const list = document.getElementById('hermesModelsList');
  if (!list) return;
  list.innerHTML = store.hermesAllModels
    .map(
      m =>
        `<label class="ds-check pop-row"><input type="checkbox" data-hmodel="${esc(m)}" ${store.state.hermesModels.has(m) ? 'checked' : ''}/>${providerLogo(providerOf(m))}<span class="grow">${esc(m)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${usd(store.hermesModelTotal[m] || 0, 2)}</span></label>`,
    )
    .join('');
}

export function renderHermesPeriodMenu(): void {
  const s = store.state;
  document.querySelectorAll<HTMLButtonElement>('#hermesPeriodPills [data-hperiod-preset]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(s.hermesPeriodPreset === btn.dataset.hperiodPreset));
  });
  const list = document.getElementById('hermesPeriodList');
  if (!list) return;
  const checkedMonths = effectiveHermesPeriodMonths();
  list.innerHTML = store.hermesAllYears
    .map(year => {
      const ms = store.hermesAllMonths.filter(m => m.startsWith(year + '-')).reverse();
      if (!ms.length) return '';
      const allOn = ms.every(m => checkedMonths.has(m));
      const someOn = ms.some(m => checkedMonths.has(m));
      const yearSum = ms.reduce((acc, m) => acc + (store.hermesMonthTotal[m] || 0), 0);
      return `<div class="pop-group">
        <label class="ds-check pop-row is-head"><input type="checkbox" data-hyear="${esc(year)}" ${allOn ? 'checked' : ''} ${!allOn && someOn ? 'data-indet="1"' : ''}/><span class="grow">${esc(year)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${usd(yearSum, 2)}</span></label>
        ${ms
          .map(
            m =>
              `<label class="ds-check pop-row pop-row--indent"><input type="checkbox" data-hmonth-chk="${esc(m)}" ${checkedMonths.has(m) ? 'checked' : ''}/><span class="grow">${esc(fmtMonth(m))}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${usd(store.hermesMonthTotal[m] || 0, 2)}</span></label>`,
          )
          .join('')}
      </div>`;
    })
    .join('');
  list.querySelectorAll<HTMLInputElement>('[data-indet]').forEach(i => {
    i.indeterminate = true;
  });
}

export function renderHermesSourceMenu(): void {
  const list = document.getElementById('hermesSourceList');
  if (!list) return;
  list.innerHTML = store.hermesAllSources
    .map(
      src =>
        `<label class="ds-check pop-row"><input type="checkbox" data-hsource="${esc(src)}" ${store.state.hermesSources.has(src) ? 'checked' : ''}/><span class="grow">${esc(labelSource(src))}</span></label>`,
    )
    .join('');
}

export function renderHermesTaskMenu(): void {
  const list = document.getElementById('hermesTaskList');
  if (!list) return;
  list.innerHTML = store.hermesAllTasks
    .map(
      tk =>
        `<label class="ds-check pop-row"><input type="checkbox" data-htask="${esc(tk)}" ${store.state.hermesTasks.has(tk) ? 'checked' : ''}/><span class="grow">${esc(labelTask(tk))}</span></label>`,
    )
    .join('');
}

export function populateFilterOptions(): void {
  renderPicker();
  renderPeriodMenu();
  renderHarnessMenu();
  renderLevelMenu();
  renderBillingMenu();
  renderHermesModelsMenu();
  renderHermesPeriodMenu();
  renderHermesSourceMenu();
  renderHermesTaskMenu();
}

function applyModelPreset(v: string): void {
  if (v === 'all') store.state.models = new Set(store.allModels);
  else if (v === 'none') store.state.models = new Set();
  else if (v === 'top5') store.state.models = new Set(store.allModels.slice(0, 5));
  else if (v === 'noTop') store.state.models = new Set(store.allModels.slice(1));
  else if ((PROVIDERS as readonly string[]).includes(v)) {
    store.state.models = new Set(store.allModels.filter(m => providerOf(m) === v));
  }
}

function formatPeriodSummaryFor(
  preset: PeriodPreset | null,
  months: Set<string>,
  allMonths: string[],
  allYears: string[],
  yr: string,
): string {
  if (preset === 'all') return t('sidebar.periodAll');
  if (preset === 'today') return t('sidebar.periodToday');
  if (preset === '7d') return t('sidebar.periodLast7d');
  if (preset === 'ytd') {
    return yr ? t('sidebar.periodYtdYear', { year: yr }) : t('sidebar.periodYtd');
  }
  if (preset === '30d') return t('sidebar.periodLast30d');
  if (preset === '90d') return t('sidebar.periodLast90d');

  const ms = [...months].sort();
  if (ms.length === 0) return t('common.none');
  if (ms.length === 1) return fmtMonth(ms[0]);

  const matchedYears = allYears.filter(y => {
    const yMonths = allMonths.filter(m => m.startsWith(y + '-'));
    return yMonths.length > 0 && yMonths.every(m => months.has(m));
  });
  const matchedYearMonthCount = matchedYears.reduce(
    (sum, y) => sum + allMonths.filter(m => m.startsWith(y + '-')).length,
    0,
  );
  if (matchedYears.length > 0 && matchedYearMonthCount === ms.length) {
    return matchedYears.sort().join(', ');
  }

  if (ms.length === 2) return `${fmtMonth(ms[0])}, ${fmtMonth(ms[1])}`;
  return t('sidebar.nMonths', { n: ms.length });
}

export function formatPeriodSummary(): string {
  return formatPeriodSummaryFor(
    store.state.periodPreset,
    store.state.periodMonths,
    store.allMonths,
    store.allYears,
    anchorYear(),
  );
}

export function formatHermesPeriodSummary(): string {
  return formatPeriodSummaryFor(
    store.state.hermesPeriodPreset,
    store.state.hermesPeriodMonths,
    store.hermesAllMonths,
    store.hermesAllYears,
    hermesAnchorYear(),
  );
}

function formatMultiSummary(
  selected: Set<string>,
  universe: readonly string[],
  labelFn: (item: string) => string,
  allKey: 'common.all' | 'common.allFem' = 'common.all',
): string {
  const picked = universe.filter(x => selected.has(x));
  if (picked.length === universe.length) return t(allKey);
  if (picked.length === 0) return t('common.none');
  if (picked.length === 1) return labelFn(picked[0]);
  if (picked.length === 2) return `${labelFn(picked[0])}, ${labelFn(picked[1])}`;
  return t('sidebar.nOfTotal', { n: picked.length, total: universe.length });
}

export function resetFiltersWithUndo(scope: 'global' | 'hermes', onUpdate: () => void): boolean {
  const s = store.state;
  if (scope === 'hermes') {
    const dirty =
      s.hermesModels.size !== store.hermesAllModels.length ||
      s.hermesPeriodPreset !== 'all' ||
      s.hermesSources.size !== store.hermesAllSources.length ||
      s.hermesTasks.size !== store.hermesAllTasks.length ||
      s.hermesMinAmp > 0;
    if (!dirty) return false;
    const snap = {
      hermesModels: new Set(s.hermesModels),
      hermesPeriodPreset: s.hermesPeriodPreset,
      hermesPeriodMonths: new Set(s.hermesPeriodMonths),
      hermesSources: new Set(s.hermesSources),
      hermesTasks: new Set(s.hermesTasks),
      hermesMinAmp: s.hermesMinAmp,
    };
    s.hermesModels = new Set(store.hermesAllModels);
    s.hermesPeriodPreset = 'all';
    s.hermesPeriodMonths = new Set(store.hermesAllMonths);
    s.hermesSources = new Set(store.hermesAllSources);
    s.hermesTasks = new Set(store.hermesAllTasks);
    s.hermesMinAmp = 0;
    populateFilterOptions();
    store.syncUrlHash();
    onUpdate();
    showToast(t('toast.hermesFiltersCleared'), {
      actionLabel: t('common.undo'),
      durationMs: 4200,
      onAction: () => {
        s.hermesModels = new Set(snap.hermesModels);
        s.hermesPeriodPreset = snap.hermesPeriodPreset;
        s.hermesPeriodMonths = new Set(snap.hermesPeriodMonths);
        s.hermesSources = new Set(snap.hermesSources);
        s.hermesTasks = new Set(snap.hermesTasks);
        s.hermesMinAmp = snap.hermesMinAmp;
        populateFilterOptions();
        store.syncUrlHash();
        onUpdate();
        showToast(t('toast.filtersRestored'));
      },
    });
    return true;
  }

  const nModels = store.allModels.filter(m => s.models.has(m)).length;
  const dirty =
    nModels !== store.allModels.length ||
    s.periodPreset !== 'all' ||
    s.tools.size !== store.allTools.length ||
    s.levels.size !== LEVEL_FILTER_KEYS.length ||
    s.billings.size !== store.allBillings.length;
  if (!dirty) return false;

  const snap = {
    models: new Set(s.models),
    periodPreset: s.periodPreset,
    periodMonths: new Set(s.periodMonths),
    tools: new Set(s.tools),
    levels: new Set(s.levels),
    billings: new Set(s.billings),
  };
  s.models = new Set(store.allModels);
  s.periodPreset = 'all';
  s.periodMonths = new Set(store.allMonths);
  s.tools = new Set(store.allTools);
  s.levels = new Set(LEVEL_FILTER_KEYS);
  s.billings = new Set(store.allBillings);
  populateFilterOptions();
  store.syncUrlHash();
  onUpdate();
  showToast(t('toast.filtersCleared'), {
    actionLabel: t('common.undo'),
    durationMs: 4200,
    onAction: () => {
      s.models = new Set(snap.models);
      s.periodPreset = snap.periodPreset;
      s.periodMonths = new Set(snap.periodMonths);
      s.tools = new Set(snap.tools);
      s.levels = new Set(snap.levels);
      s.billings = new Set(snap.billings);
      populateFilterOptions();
      store.syncUrlHash();
      onUpdate();
      showToast(t('toast.filtersRestored'));
    },
  });
  return true;
}

export function renderActiveChips(): void {
  const bar = document.getElementById('activeChipsBar');
  if (!bar) return;
  const s = store.state;
  const isHermes = s.tab === 'hermes';
  const chips: { key: string; k: string; v: string }[] = [];

  if (isHermes) {
    const hModels = store.hermesAllModels.filter(m => s.hermesModels.has(m));
    if (hModels.length !== store.hermesAllModels.length) {
      const lbl =
        hModels.length === 0
          ? t('common.none')
          : hModels.length === 1
            ? hModels[0]
            : t('sidebar.nOfTotal', { n: hModels.length, total: store.hermesAllModels.length });
      chips.push({ key: 'hermesModels', k: t('sidebar.chipModels'), v: lbl });
    }
    if (s.hermesPeriodPreset !== 'all') {
      chips.push({ key: 'hermesPeriod', k: t('sidebar.chipPeriod'), v: formatHermesPeriodSummary() });
    }
    if (s.hermesSources.size !== store.hermesAllSources.length) {
      chips.push({
        key: 'hermesSources',
        k: t('sidebar.chipSource'),
        v: formatMultiSummary(s.hermesSources, store.hermesAllSources, labelSource, 'common.allFem'),
      });
    }
    if (s.hermesTasks.size !== store.hermesAllTasks.length) {
      chips.push({
        key: 'hermesTasks',
        k: t('sidebar.chipActivity'),
        v: formatMultiSummary(s.hermesTasks, store.hermesAllTasks, labelTask, 'common.allFem'),
      });
    }
    if (s.hermesMinAmp > 0) chips.push({ key: 'hermesMinAmp', k: t('sidebar.chipAmp'), v: `≥ ${s.hermesMinAmp}×` });
  } else {
    const selectedModels = store.allModels.filter(m => s.models.has(m));
    if (selectedModels.length !== store.allModels.length) {
      const lbl =
        selectedModels.length === 0
          ? t('common.none')
          : selectedModels.length === 1
            ? selectedModels[0]
            : t('sidebar.nOfTotal', { n: selectedModels.length, total: store.allModels.length });
      chips.push({ key: 'models', k: t('sidebar.chipModels'), v: lbl });
    }
    if (s.periodPreset !== 'all') {
      chips.push({ key: 'period', k: t('sidebar.chipPeriod'), v: formatPeriodSummary() });
    }
    if (s.tools.size !== store.allTools.length) {
      chips.push({
        key: 'harness',
        k: t('sidebar.chipTool'),
        v: formatMultiSummary(s.tools, store.allTools, x => x),
      });
    }
    if (s.levels.size !== LEVEL_FILTER_KEYS.length) {
      chips.push({
        key: 'level',
        k: t('sidebar.chipReasoning'),
        v: formatMultiSummary(s.levels, LEVEL_FILTER_KEYS, levelFilterLabel),
      });
    }
    if (s.billings.size !== store.allBillings.length) {
      chips.push({
        key: 'billing',
        k: t('sidebar.chipBilling'),
        v: formatMultiSummary(s.billings, store.allBillings, billingFilterLabel, 'common.allFem'),
      });
    }
  }

  if (!chips.length) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }

  bar.hidden = false;
  bar.innerHTML =
    chips
      .map(
        c => `<span class="filter-chip">
          <span class="filter-chip-k">${esc(c.k)}:</span>
          <span class="filter-chip-v">${esc(c.v)}</span>
          <button class="filter-chip-x" type="button" data-remove-chip="${esc(c.key)}" aria-label="${esc(t('sidebar.removeFilterAria', { label: c.k }))}">
            <svg class="ds-icon" style="width:11px;height:11px" aria-hidden="true"><use href="#ic-x"/></svg>
          </button>
        </span>`,
      )
      .join('') +
    (chips.length > 1
      ? `<button class="chips-clear-btn" type="button" data-clear-filters="1">${esc(t('common.clearAll'))}</button>`
      : '');
}

export function renderFilterMeta(): void {
  const s = store.state;
  const isHermes = s.tab === 'hermes';
  const gf = document.getElementById('globalFilters');
  const hf = document.getElementById('hermesFilters');
  if (gf) gf.hidden = isHermes;
  if (hf) hf.hidden = !isHermes;

  const sheetTitle = document.getElementById('sheetTitleMob');
  if (sheetTitle) sheetTitle.textContent = isHermes ? t('sidebar.filtersHermes') : t('sidebar.filters');

  const n = store.allModels.filter(m => s.models.has(m)).length;
  const pLbl = document.getElementById('pickerLabel');
  if (pLbl) {
    pLbl.textContent =
      n === store.allModels.length
        ? t('sidebar.allModels')
        : n === 0
          ? t('sidebar.noModel')
          : t('sidebar.nOfModels', { n, total: store.allModels.length });
  }

  const periodLbl = document.getElementById('periodLabel');
  if (periodLbl) periodLbl.textContent = formatPeriodSummary();

  const harnessLbl = document.getElementById('harnessLabel');
  if (harnessLbl) harnessLbl.textContent = formatMultiSummary(s.tools, store.allTools, x => x);

  const levelLbl = document.getElementById('levelLabel');
  if (levelLbl) levelLbl.textContent = formatMultiSummary(s.levels, LEVEL_FILTER_KEYS, levelFilterLabel);

  const billingLbl = document.getElementById('billingLabel');
  if (billingLbl) {
    billingLbl.textContent = formatMultiSummary(s.billings, store.allBillings, billingFilterLabel, 'common.allFem');
  }

  const globalDirty =
    (n !== store.allModels.length ? 1 : 0) +
    (s.periodPreset !== 'all' ? 1 : 0) +
    (s.tools.size !== store.allTools.length ? 1 : 0) +
    (s.levels.size !== LEVEL_FILTER_KEYS.length ? 1 : 0) +
    (s.billings.size !== store.allBillings.length ? 1 : 0);

  const hn = store.hermesAllModels.filter(m => s.hermesModels.has(m)).length;
  const hmLbl = document.getElementById('hermesModelsLabel');
  if (hmLbl) {
    hmLbl.textContent =
      hn === store.hermesAllModels.length
        ? t('sidebar.allModels')
        : hn === 0
          ? t('sidebar.noModel')
          : hn === 1
            ? store.hermesAllModels.find(m => s.hermesModels.has(m)) || ''
            : t('sidebar.nOfModels', { n: hn, total: store.hermesAllModels.length });
  }
  const hpLbl = document.getElementById('hermesPeriodLabel');
  if (hpLbl) hpLbl.textContent = formatHermesPeriodSummary();
  const hSrcLbl = document.getElementById('hermesSourceLabel');
  if (hSrcLbl) {
    hSrcLbl.textContent = formatMultiSummary(s.hermesSources, store.hermesAllSources, labelSource, 'common.allFem');
  }
  const hTaskLbl = document.getElementById('hermesTaskLabel');
  if (hTaskLbl) {
    hTaskLbl.textContent = formatMultiSummary(s.hermesTasks, store.hermesAllTasks, labelTask, 'common.allFem');
  }

  const hermesDirty =
    (hn !== store.hermesAllModels.length ? 1 : 0) +
    (s.hermesPeriodPreset !== 'all' ? 1 : 0) +
    (s.hermesSources.size !== store.hermesAllSources.length ? 1 : 0) +
    (s.hermesTasks.size !== store.hermesAllTasks.length ? 1 : 0) +
    (s.hermesMinAmp > 0 ? 1 : 0);

  const rBtn = document.getElementById('resetBtn');
  if (rBtn) rBtn.hidden = globalDirty === 0;
  const rhBtn = document.getElementById('resetHermesBtn');
  if (rhBtn) rhBtn.hidden = hermesDirty === 0;

  const ampSel = document.getElementById('hermesAmpSelect') as HTMLSelectElement | null;
  if (ampSel) ampSel.value = String(s.hermesMinAmp);
  const sessSortSel = document.getElementById('hermesSessSortSelect') as HTMLSelectElement | null;
  if (sessSortSel) sessSortSel.value = s.hermesSessSort;
  const toolSortSel = document.getElementById('hermesToolSortSelect') as HTMLSelectElement | null;
  if (toolSortSel) toolSortSel.value = s.hermesToolSort;

  const activeDirty = isHermes ? hermesDirty : globalDirty;
  const mobBadge = document.getElementById('activeFilterCountMob');
  if (mobBadge) {
    mobBadge.hidden = activeDirty === 0;
    mobBadge.textContent = String(activeDirty);
  }

  renderActiveChips();
}

export function initFilters(onUpdate: () => void): void {
  const trigger = () => {
    store.syncUrlHash();
    onUpdate();
  };

  document.getElementById('mobileFilterBtn')?.addEventListener('click', () => {
    const isOpen = document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ?? false;
    setBottomSheet(!isOpen);
  });
  document.getElementById('sheetCloseMob')?.addEventListener('click', () => setBottomSheet(false));
  document.getElementById('sheetDoneMob')?.addEventListener('click', () => setBottomSheet(false));
  document.getElementById('sidebarBackdrop')?.addEventListener('click', () => setBottomSheet(false));
  document.getElementById('filterSidebar')?.addEventListener('keydown', trapSheetFocus);

  attachDragToDismiss(
    document.getElementById('filterSheetHandle'),
    document.getElementById('filterSidebar'),
    () => setBottomSheet(false),
    {
      scrollEl: document.getElementById('filterSidebar'),
      backdropEl: document.getElementById('sidebarBackdrop'),
      extraHandles: [document.querySelector<HTMLElement>('.sheet-head-mob')],
      isEnabled: isPhoneLayout,
    },
  );

  const repositionActive = () => {
    if (activePopover) positionPopover(activePopover);
  };
  window.addEventListener('resize', () => {
    if (!isPhoneLayout()) setBottomSheet(false);
    syncScrollLock();
    repositionActive();
  });
  document.getElementById('sidebarPane')?.addEventListener('scroll', repositionActive, { passive: true });
  document.getElementById('pageScroll')?.addEventListener('scroll', repositionActive, { passive: true });

  // Bind all popover trigger buttons (sidebar + topbar settings gear)
  for (const def of POPOVERS) {
    document.getElementById(def.triggerId)?.addEventListener('click', e => {
      e.stopPropagation();
      togglePopover(def.menuId);
    });
  }

  // Models menu interactions
  document.getElementById('popSearch')?.addEventListener('input', e => {
    store.state.search = (e.target as HTMLInputElement).value;
    renderPicker();
  });
  document.getElementById('popList')?.addEventListener('click', e => {
    const toggleBtn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-prov-toggle]');
    if (!toggleBtn?.dataset.provToggle) return;
    e.stopPropagation();
    const prov = toggleBtn.dataset.provToggle;
    if (expandedProviders.has(prov)) expandedProviders.delete(prov);
    else expandedProviders.add(prov);
    renderPicker();
  });
  document.getElementById('popList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (i.dataset.model) {
      if (i.checked) store.state.models.add(i.dataset.model);
      else store.state.models.delete(i.dataset.model);
    }
    if (i.dataset.prov) {
      store.allModels
        .filter(m => providerOf(m) === i.dataset.prov)
        .forEach(m => (i.checked ? store.state.models.add(m) : store.state.models.delete(m)));
    }
    renderPicker();
    trigger();
  });
  document.getElementById('popPreset')?.addEventListener('change', e => {
    const sel = e.target as HTMLSelectElement;
    applyModelPreset(sel.value);
    sel.value = '';
    renderPicker();
    trigger();
  });
  document.getElementById('mobProvChips')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-preset]');
    if (!btn?.dataset.preset) return;
    applyModelPreset(btn.dataset.preset);
    renderPicker();
    trigger();
  });

  // Period menu interactions (quick pills + Year/Month multi-select)
  document.getElementById('periodPills')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-period-preset]');
    if (!btn?.dataset.periodPreset) return;
    const preset = btn.dataset.periodPreset as PeriodPreset;
    store.state.periodPreset = preset;
    if (preset === 'all') store.state.periodMonths = new Set(store.allMonths);
    renderPeriodMenu();
    trigger();
  });
  document.getElementById('periodList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    const current = effectivePeriodMonths();
    if (i.dataset.year) {
      const y = i.dataset.year;
      const yMonths = store.allMonths.filter(m => m.startsWith(y + '-'));
      const next = new Set(current);
      yMonths.forEach(m => (i.checked ? next.add(m) : next.delete(m)));
      store.state.periodMonths = next;
      store.state.periodPreset = next.size === store.allMonths.length ? 'all' : null;
      renderPeriodMenu();
      trigger();
    } else if (i.dataset.monthChk) {
      const m = i.dataset.monthChk;
      const next = new Set(current);
      if (i.checked) next.add(m);
      else next.delete(m);
      store.state.periodMonths = next;
      store.state.periodPreset = next.size === store.allMonths.length ? 'all' : null;
      renderPeriodMenu();
      trigger();
    }
  });

  // Harness / Reasoning / Billing multi-select interactions
  document.getElementById('harnessList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.harness) return;
    if (i.checked) store.state.tools.add(i.dataset.harness);
    else store.state.tools.delete(i.dataset.harness);
    renderHarnessMenu();
    trigger();
  });
  document.getElementById('levelList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.level) return;
    if (i.checked) store.state.levels.add(i.dataset.level);
    else store.state.levels.delete(i.dataset.level);
    renderLevelMenu();
    trigger();
  });
  document.getElementById('billingList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.billing) return;
    if (i.checked) store.state.billings.add(i.dataset.billing);
    else store.state.billings.delete(i.dataset.billing);
    renderBillingMenu();
    trigger();
  });

  // All / None quick action buttons inside compact multi-select popovers
  document.addEventListener('click', e => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-multi-act]');
    if (!btn?.dataset.multiAct) return;
    const [scope, action] = btn.dataset.multiAct.split(':');
    if (scope === 'harness') {
      store.state.tools = action === 'all' ? new Set(store.allTools) : new Set();
      renderHarnessMenu();
    } else if (scope === 'level') {
      store.state.levels = action === 'all' ? new Set(LEVEL_FILTER_KEYS) : new Set();
      renderLevelMenu();
    } else if (scope === 'billing') {
      store.state.billings = action === 'all' ? new Set(store.allBillings) : new Set();
      renderBillingMenu();
    } else if (scope === 'hermesModels') {
      store.state.hermesModels = action === 'all' ? new Set(store.hermesAllModels) : new Set();
      renderHermesModelsMenu();
    } else if (scope === 'hermesSources') {
      store.state.hermesSources = action === 'all' ? new Set(store.hermesAllSources) : new Set();
      renderHermesSourceMenu();
    } else if (scope === 'hermesTasks') {
      store.state.hermesTasks = action === 'all' ? new Set(store.hermesAllTasks) : new Set();
      renderHermesTaskMenu();
    }
    trigger();
  });

  // Hermes multi-select menu interactions
  document.getElementById('hermesModelsList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.hmodel) return;
    if (i.checked) store.state.hermesModels.add(i.dataset.hmodel);
    else store.state.hermesModels.delete(i.dataset.hmodel);
    renderHermesModelsMenu();
    trigger();
  });
  document.getElementById('hermesPeriodPills')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-hperiod-preset]');
    if (!btn?.dataset.hperiodPreset) return;
    const preset = btn.dataset.hperiodPreset as PeriodPreset;
    store.state.hermesPeriodPreset = preset;
    if (preset === 'all') store.state.hermesPeriodMonths = new Set(store.hermesAllMonths);
    renderHermesPeriodMenu();
    trigger();
  });
  document.getElementById('hermesPeriodList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    const current = effectiveHermesPeriodMonths();
    if (i.dataset.hyear) {
      const y = i.dataset.hyear;
      const yMonths = store.hermesAllMonths.filter(m => m.startsWith(y + '-'));
      const next = new Set(current);
      yMonths.forEach(m => (i.checked ? next.add(m) : next.delete(m)));
      store.state.hermesPeriodMonths = next;
      store.state.hermesPeriodPreset = next.size === store.hermesAllMonths.length ? 'all' : null;
      renderHermesPeriodMenu();
      trigger();
    } else if (i.dataset.hmonthChk) {
      const m = i.dataset.hmonthChk;
      const next = new Set(current);
      if (i.checked) next.add(m);
      else next.delete(m);
      store.state.hermesPeriodMonths = next;
      store.state.hermesPeriodPreset = next.size === store.hermesAllMonths.length ? 'all' : null;
      renderHermesPeriodMenu();
      trigger();
    }
  });
  document.getElementById('hermesSourceList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.hsource) return;
    if (i.checked) store.state.hermesSources.add(i.dataset.hsource);
    else store.state.hermesSources.delete(i.dataset.hsource);
    renderHermesSourceMenu();
    trigger();
  });
  document.getElementById('hermesTaskList')?.addEventListener('change', e => {
    const i = e.target as HTMLInputElement;
    if (!i.dataset.htask) return;
    if (i.checked) store.state.hermesTasks.add(i.dataset.htask);
    else store.state.hermesTasks.delete(i.dataset.htask);
    renderHermesTaskMenu();
    trigger();
  });

  document.getElementById('resetBtn')?.addEventListener('click', () => {
    resetFiltersWithUndo('global', onUpdate);
  });

  document.getElementById('hermesAmpSelect')?.addEventListener('change', e => {
    store.state.hermesMinAmp = Number((e.target as HTMLSelectElement).value);
    trigger();
  });
  document.getElementById('hermesSessSortSelect')?.addEventListener('change', e => {
    store.state.hermesSessSort = (e.target as HTMLSelectElement).value as typeof store.state.hermesSessSort;
    trigger();
  });
  document.getElementById('hermesToolSortSelect')?.addEventListener('change', e => {
    store.state.hermesToolSort = (e.target as HTMLSelectElement).value as typeof store.state.hermesToolSort;
    trigger();
  });
  document.getElementById('resetHermesBtn')?.addEventListener('click', () => {
    resetFiltersWithUndo('hermes', onUpdate);
  });

  document.getElementById('activeChipsBar')?.addEventListener('click', e => {
    const target = e.target as HTMLElement | null;
    const rem = target?.closest<HTMLElement>('[data-remove-chip]');
    if (rem) {
      const key = rem.dataset.removeChip;
      const chipEl = rem.closest<HTMLElement>('.filter-chip');
      const applyRemoval = () => {
        if (key === 'models') {
          store.state.models = new Set(store.allModels);
          renderPicker();
        } else if (key === 'period') {
          store.state.periodPreset = 'all';
          store.state.periodMonths = new Set(store.allMonths);
          renderPeriodMenu();
        } else if (key === 'harness') {
          store.state.tools = new Set(store.allTools);
          renderHarnessMenu();
        } else if (key === 'level') {
          store.state.levels = new Set(LEVEL_FILTER_KEYS);
          renderLevelMenu();
        } else if (key === 'billing') {
          store.state.billings = new Set(store.allBillings);
          renderBillingMenu();
        } else if (key === 'hermesModels') {
          store.state.hermesModels = new Set(store.hermesAllModels);
          renderHermesModelsMenu();
        } else if (key === 'hermesPeriod') {
          store.state.hermesPeriodPreset = 'all';
          store.state.hermesPeriodMonths = new Set(store.hermesAllMonths);
          renderHermesPeriodMenu();
        } else if (key === 'hermesSources') {
          store.state.hermesSources = new Set(store.hermesAllSources);
          renderHermesSourceMenu();
        } else if (key === 'hermesTasks') {
          store.state.hermesTasks = new Set(store.hermesAllTasks);
          renderHermesTaskMenu();
        } else if (key === 'hermesMinAmp') store.state.hermesMinAmp = 0;
        trigger();
      };
      if (chipEl && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        chipEl.classList.add('is-removing');
        window.setTimeout(applyRemoval, 120);
      } else {
        applyRemoval();
      }
      return;
    }
    if (target?.closest('[data-clear-filters]')) {
      resetFiltersWithUndo(store.state.tab === 'hermes' ? 'hermes' : 'global', onUpdate);
    }
  });
  syncFilterSheetInert();
}
