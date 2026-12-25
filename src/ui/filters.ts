import { PROVIDERS, esc, fmtMonth, labelSource, providerLabel, providerLogo, providerOf, usd } from '../core/format';
import { t } from '../i18n';
import { store } from '../state/store';
import { attachDragToDismiss } from './drag-sheet';
import { showToast } from './toast';

const isMobileLayout = () => window.innerWidth <= 1100;

export function syncScrollLock(): void {
  const sheetOpen = document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ?? false;
  const modalOpen = document.getElementById('drawerBackdrop')?.classList.contains('is-open') ?? false;
  document.documentElement.classList.toggle('is-scroll-locked', (sheetOpen || modalOpen) && isMobileLayout());
}

export function syncFabVisibility(): void {
  const sheetOpen = document.getElementById('filterSidebar')?.classList.contains('is-sheet-open') ?? false;
  const modalOpen = document.getElementById('drawerBackdrop')?.classList.contains('is-open') ?? false;
  document.getElementById('mobileFilterBtn')?.classList.toggle('is-hidden', sheetOpen || modalOpen);
  syncScrollLock();
}

export function positionModelMenu(): void {
  const m = document.getElementById('modelMenu');
  const btn = document.getElementById('pickerBtn');
  if (!m || !btn) return;
  if (isMobileLayout()) {
    m.style.top = '';
    m.style.left = '';
    return;
  }
  const r = btn.getBoundingClientRect();
  const menuH = Math.min(370, window.innerHeight - 24);
  const top = r.bottom + 6 + menuH <= window.innerHeight - 8 ? r.bottom + 6 : Math.max(8, window.innerHeight - menuH - 8);
  const left = Math.min(r.left, window.innerWidth - 332);
  m.style.top = `${Math.round(top)}px`;
  m.style.left = `${Math.round(Math.max(8, left))}px`;
}

export function renderPicker(): void {
  const q = store.state.search.trim().toLowerCase();
  const list = document.getElementById('popList');
  if (!list) return;
  list.innerHTML =
    PROVIDERS.map(p => {
      const ms = store.allModels.filter(m => providerOf(m) === p && (!q || m.includes(q)));
      if (!ms.length) return '';
      const allOn = ms.every(m => store.state.models.has(m));
      const someOn = ms.some(m => store.state.models.has(m));
      return `<div class="pop-group">
        <label class="ds-check pop-row is-head"><input type="checkbox" data-prov="${p}" ${allOn ? 'checked' : ''} ${!allOn && someOn ? 'data-indet="1"' : ''}/>${providerLogo(p)}<span class="grow">${esc(providerLabel(p))}</span></label>
        ${ms
          .map(
            m =>
              `<label class="ds-check pop-row"><input type="checkbox" data-model="${esc(m)}" ${store.state.models.has(m) ? 'checked' : ''}/><span class="grow">${esc(m)}</span><span class="ds-mono" style="font-size:11px;color:var(--text-muted)">${store.modelTotal[m] ? usd(store.modelTotal[m]) : t('common.free')}</span></label>`,
          )
          .join('')}
      </div>`;
    }).join('') || `<div class="empty-msg">${esc(t('sidebar.noModelFound'))}</div>`;
  list.querySelectorAll<HTMLInputElement>('[data-indet]').forEach(i => {
    i.indeterminate = true;
  });
}

export function toggleMenu(open?: boolean): void {
  const m = document.getElementById('modelMenu');
  const b = document.getElementById('pickerBtn');
  if (!m || !b) return;
  const next = open != null ? open : !m.classList.contains('is-open');
  m.classList.toggle('is-open', next);
  b.setAttribute('aria-expanded', String(next));
  if (next) {
    renderPicker();
    positionModelMenu();
    document.getElementById('popSearch')?.focus({ preventScroll: true });
  }
}

export function setBottomSheet(open: boolean): void {
  const sb = document.getElementById('filterSidebar');
  const bd = document.getElementById('sidebarBackdrop');
  if (!sb || !bd) return;
  sb.classList.toggle('is-sheet-open', open);
  bd.classList.toggle('is-open', open);
  bd.setAttribute('aria-hidden', String(!open));
  document.getElementById('mobileFilterBtn')?.setAttribute('aria-expanded', String(open));
  if (!open) toggleMenu(false);
  syncFabVisibility();
}

export function populateFilterOptions(): void {
  const ps = document.getElementById('periodSelect') as HTMLSelectElement | null;
  if (ps) {
    const last3 = store.allMonths.slice(-3);
    const last3Lbl =
      last3.length >= 2
        ? t('sidebar.last3MonthsRange', { start: fmtMonth(last3[0]), end: fmtMonth(last3[last3.length - 1]) })
        : t('sidebar.last3Months');
    const opts = [
      { v: 'all', l: t('common.all') },
      { v: 'last3', l: last3Lbl },
      ...store.allMonths.map(m => ({ v: m, l: fmtMonth(m) })),
    ];
    ps.innerHTML = opts.map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join('');
  }

  const ts = document.getElementById('toolSelect') as HTMLSelectElement | null;
  if (ts) {
    const tools = Array.from(new Set(store.raw.map(r => r.tool))).sort((a, b) => a.localeCompare(b));
    if (store.state.tool !== 'all' && !tools.includes(store.state.tool)) {
      store.state.tool = 'all';
    }
    ts.innerHTML = [{ v: 'all', l: t('common.allFem') }, ...tools.map(tool => ({ v: tool, l: tool }))]
      .map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`)
      .join('');
  }

  const hs = document.getElementById('hermesSourceSelect') as HTMLSelectElement | null;
  if (hs) {
    const sources = (store.payload.hermes?.sources || []).map(s => s.source);
    hs.innerHTML = [{ v: 'all', l: t('common.allFem') }, ...sources.map(s => ({ v: s, l: labelSource(s) }))]
      .map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`)
      .join('');
  }
}

function applyModelPreset(v: string): void {
  if (v === 'all') store.state.models = new Set(store.allModels);
  else if (v === 'none') store.state.models = new Set();
  else if (v === 'top5') store.state.models = new Set(store.allModels.slice(0, 5));
  else if (v === 'no55') store.state.models = new Set(store.allModels.filter(m => m !== 'gpt-5.5'));
  else if ((PROVIDERS as readonly string[]).includes(v)) {
    store.state.models = new Set(store.allModels.filter(m => providerOf(m) === v));
  }
}

export function resetFiltersWithUndo(scope: 'global' | 'hermes', onUpdate: () => void): boolean {
  const s = store.state;
  if (scope === 'hermes') {
    const dirty = s.hermesSource !== 'all' || s.hermesMinAmp > 0 || s.hermesSessSort !== 'cost' || s.hermesToolSort !== 'total';
    if (!dirty) return false;
    const snap = {
      hermesSource: s.hermesSource,
      hermesMinAmp: s.hermesMinAmp,
      hermesSessSort: s.hermesSessSort,
      hermesToolSort: s.hermesToolSort,
    };
    s.hermesSource = 'all';
    s.hermesMinAmp = 0;
    s.hermesSessSort = 'cost';
    s.hermesToolSort = 'total';
    store.syncUrlHash();
    onUpdate();
    showToast(t('toast.hermesFiltersCleared'), {
      actionLabel: t('common.undo'),
      durationMs: 4200,
      onAction: () => {
        s.hermesSource = snap.hermesSource;
        s.hermesMinAmp = snap.hermesMinAmp;
        s.hermesSessSort = snap.hermesSessSort;
        s.hermesToolSort = snap.hermesToolSort;
        store.syncUrlHash();
        onUpdate();
        showToast(t('toast.filtersRestored'));
      },
    });
    return true;
  }

  const n = store.allModels.filter(m => s.models.has(m)).length;
  const dirty = n !== store.allModels.length || s.period !== 'all' || s.tool !== 'all' || s.level !== 'all' || s.billing !== 'all';
  if (!dirty) return false;
  const snap = {
    models: new Set(s.models),
    period: s.period,
    tool: s.tool,
    level: s.level,
    billing: s.billing,
  };
  s.models = new Set(store.allModels);
  s.period = 'all';
  s.tool = 'all';
  s.level = 'all';
  s.billing = 'all';
  renderPicker();
  store.syncUrlHash();
  onUpdate();
  showToast(t('toast.filtersCleared'), {
    actionLabel: t('common.undo'),
    durationMs: 4200,
    onAction: () => {
      s.models = new Set(snap.models);
      s.period = snap.period;
      s.tool = snap.tool;
      s.level = snap.level;
      s.billing = snap.billing;
      renderPicker();
      store.syncUrlHash();
      onUpdate();
      showToast(t('toast.filtersRestored'));
    },
  });
  return true;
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
  return billing;
}

function sessSortLabel(sort: string): string {
  if (sort === 'amp') return t('sidebar.sortAmp');
  if (sort === 'cpt') return t('sidebar.sortCpt');
  if (sort === 'payload') return t('sidebar.sortPayload');
  if (sort === 'date') return t('sidebar.sortDate');
  return sort;
}

function toolSortLabel(sort: string): string {
  if (sort === 'avg') return t('sidebar.toolSortAvg');
  if (sort === 'err') return t('sidebar.toolSortErr');
  return sort;
}

export function renderActiveChips(): void {
  const bar = document.getElementById('activeChipsBar');
  if (!bar) return;
  const s = store.state;
  const isHermes = s.tab === 'hermes';
  const chips: { key: string; k: string; v: string }[] = [];

  if (isHermes) {
    if (s.hermesSource !== 'all') chips.push({ key: 'hermesSource', k: t('sidebar.chipSource'), v: labelSource(s.hermesSource) });
    if (s.hermesMinAmp > 0) chips.push({ key: 'hermesMinAmp', k: t('sidebar.chipAmp'), v: `≥ ${s.hermesMinAmp}×` });
    if (s.hermesSessSort !== 'cost') chips.push({ key: 'hermesSessSort', k: t('sidebar.chipSessions'), v: sessSortLabel(s.hermesSessSort) });
    if (s.hermesToolSort !== 'total') chips.push({ key: 'hermesToolSort', k: t('sidebar.chipTools'), v: toolSortLabel(s.hermesToolSort) });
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
    if (s.period !== 'all') {
      chips.push({ key: 'period', k: t('sidebar.chipPeriod'), v: s.period === 'last3' ? t('sidebar.last3Months') : fmtMonth(s.period) });
    }
    if (s.tool !== 'all') chips.push({ key: 'tool', k: t('sidebar.chipTool'), v: s.tool });
    if (s.level !== 'all') chips.push({ key: 'level', k: t('sidebar.chipReasoning'), v: levelFilterLabel(s.level) });
    if (s.billing !== 'all') chips.push({ key: 'billing', k: t('sidebar.chipBilling'), v: billingFilterLabel(s.billing) });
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

  (document.getElementById('periodSelect') as HTMLSelectElement).value = s.period;
  (document.getElementById('toolSelect') as HTMLSelectElement).value = s.tool;
  (document.getElementById('levelSelect') as HTMLSelectElement).value = s.level;
  (document.getElementById('billingSelect') as HTMLSelectElement).value = s.billing;

  const globalDirty =
    (n !== store.allModels.length ? 1 : 0) +
    (s.period !== 'all' ? 1 : 0) +
    (s.tool !== 'all' ? 1 : 0) +
    (s.level !== 'all' ? 1 : 0) +
    (s.billing !== 'all' ? 1 : 0);

  const hermesDirty =
    (s.hermesSource !== 'all' ? 1 : 0) +
    (s.hermesMinAmp > 0 ? 1 : 0) +
    (s.hermesSessSort !== 'cost' ? 1 : 0) +
    (s.hermesToolSort !== 'total' ? 1 : 0);

  const rBtn = document.getElementById('resetBtn');
  if (rBtn) rBtn.hidden = globalDirty === 0;
  const rhBtn = document.getElementById('resetHermesBtn');
  if (rhBtn) rhBtn.hidden = hermesDirty === 0;

  (document.getElementById('hermesSourceSelect') as HTMLSelectElement).value = s.hermesSource;
  (document.getElementById('hermesAmpSelect') as HTMLSelectElement).value = String(s.hermesMinAmp);
  (document.getElementById('hermesSessSortSelect') as HTMLSelectElement).value = s.hermesSessSort;
  (document.getElementById('hermesToolSortSelect') as HTMLSelectElement).value = s.hermesToolSort;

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

  attachDragToDismiss(
    document.getElementById('filterSheetHandle'),
    document.getElementById('filterSidebar'),
    () => setBottomSheet(false),
    {
      scrollEl: document.getElementById('filterSidebar'),
      backdropEl: document.getElementById('sidebarBackdrop'),
      extraHandles: [document.querySelector<HTMLElement>('.sheet-head-mob')],
    },
  );

  window.addEventListener('resize', () => {
    if (!isMobileLayout()) setBottomSheet(false);
    syncScrollLock();
    if (document.getElementById('modelMenu')?.classList.contains('is-open')) positionModelMenu();
  });
  document.getElementById('sidebarPane')?.addEventListener('scroll', () => {
    if (document.getElementById('modelMenu')?.classList.contains('is-open')) positionModelMenu();
  });
  document.getElementById('pageScroll')?.addEventListener('scroll', () => {
    if (document.getElementById('modelMenu')?.classList.contains('is-open')) positionModelMenu();
  });

  document.getElementById('periodSelect')?.addEventListener('change', e => {
    store.state.period = (e.target as HTMLSelectElement).value;
    trigger();
  });
  document.getElementById('toolSelect')?.addEventListener('change', e => {
    store.state.tool = (e.target as HTMLSelectElement).value;
    trigger();
  });
  document.getElementById('levelSelect')?.addEventListener('change', e => {
    store.state.level = (e.target as HTMLSelectElement).value;
    trigger();
  });
  document.getElementById('billingSelect')?.addEventListener('change', e => {
    store.state.billing = (e.target as HTMLSelectElement).value;
    trigger();
  });
  document.getElementById('resetBtn')?.addEventListener('click', () => {
    resetFiltersWithUndo('global', onUpdate);
  });

  document.getElementById('hermesSourceSelect')?.addEventListener('change', e => {
    store.state.hermesSource = (e.target as HTMLSelectElement).value;
    trigger();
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
      if (key === 'models') {
        store.state.models = new Set(store.allModels);
        renderPicker();
      } else if (key === 'period') store.state.period = 'all';
      else if (key === 'tool') store.state.tool = 'all';
      else if (key === 'level') store.state.level = 'all';
      else if (key === 'billing') store.state.billing = 'all';
      else if (key === 'hermesSource') store.state.hermesSource = 'all';
      else if (key === 'hermesMinAmp') store.state.hermesMinAmp = 0;
      else if (key === 'hermesSessSort') store.state.hermesSessSort = 'cost';
      else if (key === 'hermesToolSort') store.state.hermesToolSort = 'total';
      trigger();
      return;
    }
    if (target?.closest('[data-clear-filters]')) {
      resetFiltersWithUndo(store.state.tab === 'hermes' ? 'hermes' : 'global', onUpdate);
    }
  });

  document.getElementById('pickerBtn')?.addEventListener('click', e => {
    e.stopPropagation();
    toggleMenu();
  });
  document.getElementById('popSearch')?.addEventListener('input', e => {
    store.state.search = (e.target as HTMLInputElement).value;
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
}
