import type {
  CatKey,
  CollapsedRow,
  EnrichedRecord,
  MetricKey,
  MonthMetricKey,
  PeriodPreset,
  TabId,
  TokenGoblinPayload,
} from '../types/payload';
import { LEVEL_FILTER_KEYS, collapseBy, extractCatalog, filterRecords, type PeriodContext } from '../core/metrics';
import { computeHermesView, extractHermesCatalog, type HermesComputedView } from '../core/hermes-metrics';

export const TAB_ORDER: TabId[] = ['overview', 'compare', 'sessions', 'hermes'];

export interface AppState {
  tab: TabId;
  theme: 'dark' | 'light';
  models: Set<string>;
  periodPreset: PeriodPreset | null;
  periodMonths: Set<string>;
  tools: Set<string>;
  levels: Set<string>;
  billings: Set<string>;
  monthMetric: MonthMetricKey;
  showTrendLine: boolean;
  metric: MetricKey;
  scale: 'abs' | 'pct';
  group: 'variant' | 'model';
  focus: CatKey | null;
  detail: string | null;
  rankShowAll: boolean;
  showZeroCols: boolean;
  subMonthlyUsd: number;
  vsMode: 'reasoning' | 'free';
  vsModel: string | null;
  vsA: string | null;
  vsB: string | null;
  vsLastTier: string | null;
  tSort: { key: string; dir: 1 | -1 };
  unit: 'cost' | 'tokens';
  search: string;
  hermesModels: Set<string>;
  hermesPeriodPreset: PeriodPreset | null;
  hermesPeriodMonths: Set<string>;
  hermesSources: Set<string>;
  hermesTasks: Set<string>;
  hermesMinAmp: number;
  hermesSessSort: 'cost' | 'amp' | 'cpt' | 'payload' | 'date';
  hermesToolSort: 'total' | 'avg' | 'err';
  hermesShowAll: boolean;
  hermesToolsShowAll: boolean;
}

class Store {
  payload!: TokenGoblinPayload;
  raw: EnrichedRecord[] = [];
  allMonths: string[] = [];
  allYears: string[] = [];
  allTools: string[] = [];
  allBillings: string[] = [];
  anchorDate: string | null = null;
  modelTotal: Record<string, number> = {};
  monthTotal: Record<string, number> = {};
  toolTotal: Record<string, number> = {};
  allModels: string[] = [];
  hermesAllModels: string[] = [];
  hermesModelTotal: Record<string, number> = {};
  hermesAllMonths: string[] = [];
  hermesAllYears: string[] = [];
  hermesMonthTotal: Record<string, number> = {};
  hermesAnchorDate: string | null = null;
  hermesAllSources: string[] = [];
  hermesAllTasks: string[] = [];
  apiAvailable = false;
  linkedFileAvailable = false;
  hasSavedLocalData = false;
  isDemo = false;
  private enrichedFor: TokenGoblinPayload | null = null;
  private filterKey = '';
  private filterRows: EnrichedRecord[] | null = null;
  private filterRowsIgnorePeriod: EnrichedRecord[] | null = null;

  state: AppState = {
    tab: 'overview',
    theme: 'dark',
    models: new Set(),
    periodPreset: 'all',
    periodMonths: new Set(),
    tools: new Set(),
    levels: new Set(LEVEL_FILTER_KEYS),
    billings: new Set(),
    monthMetric: 'cost',
    showTrendLine: true,
    metric: 'cost',
    scale: 'abs',
    group: 'variant',
    focus: null,
    detail: null,
    rankShowAll: false,
    showZeroCols: false,
    subMonthlyUsd: 20,
    vsMode: 'reasoning',
    vsModel: null,
    vsA: null,
    vsB: null,
    vsLastTier: null,
    tSort: { key: 'total', dir: -1 },
    unit: 'cost',
    search: '',
    hermesModels: new Set(),
    hermesPeriodPreset: 'all',
    hermesPeriodMonths: new Set(),
    hermesSources: new Set(),
    hermesTasks: new Set(),
    hermesMinAmp: 0,
    hermesSessSort: 'cost',
    hermesToolSort: 'total',
    hermesShowAll: false,
    hermesToolsShowAll: false,
  };

  periodCtx(): PeriodContext {
    return { allMonths: this.allMonths, anchorDate: this.anchorDate };
  }

  hermesPeriodCtx(): PeriodContext {
    return { allMonths: this.hermesAllMonths, anchorDate: this.hermesAnchorDate };
  }

  hermesView(): HermesComputedView | null {
    if (!this.payload?.hermes) return null;
    return computeHermesView(
      this.payload.hermes,
      {
        models: this.state.hermesModels,
        periodPreset: this.state.hermesPeriodPreset,
        periodMonths: this.state.hermesPeriodMonths,
        sources: this.state.hermesSources,
        tasks: this.state.hermesTasks,
        minAmp: this.state.hermesMinAmp,
      },
      this.hermesPeriodCtx(),
      {
        allModels: this.hermesAllModels,
        allSources: this.hermesAllSources,
        allTasks: this.hermesAllTasks,
      },
    );
  }

  singleSelectedMonth(): string | null {
    if (this.state.periodPreset !== null) return null;
    if (this.state.periodMonths.size !== 1) return null;
    return [...this.state.periodMonths][0];
  }

  periodKeyForExport(): string {
    if (this.state.periodPreset) return this.state.periodPreset;
    const ms = [...this.state.periodMonths].sort();
    return ms.length ? ms.join('_') : 'none';
  }

  setPayload(payload: TokenGoblinPayload, preserveSelection = false): void {
    this.payload = payload;
    const cat = payload === this.enrichedFor && this.raw.length
      ? {
          raw: this.raw,
          allMonths: this.allMonths,
          allYears: this.allYears,
          allTools: this.allTools,
          allBillings: this.allBillings,
          anchorDate: this.anchorDate,
          modelTotal: this.modelTotal,
          monthTotal: this.monthTotal,
          toolTotal: this.toolTotal,
          allModels: this.allModels,
        }
      : extractCatalog(payload);
    this.enrichedFor = payload;
    this.filterKey = '';
    this.filterRows = null;
    this.filterRowsIgnorePeriod = null;
    this.raw = cat.raw;
    this.allMonths = cat.allMonths;
    this.allYears = cat.allYears;
    this.allTools = cat.allTools;
    this.allBillings = cat.allBillings;
    this.anchorDate = cat.anchorDate;
    this.modelTotal = cat.modelTotal;
    this.monthTotal = cat.monthTotal;
    this.toolTotal = cat.toolTotal;
    this.allModels = cat.allModels;

    const hCat = extractHermesCatalog(payload.hermes);
    this.hermesAllModels = hCat.allModels;
    this.hermesModelTotal = hCat.modelTotal;
    this.hermesAllMonths = hCat.allMonths;
    this.hermesAllYears = hCat.allYears;
    this.hermesMonthTotal = hCat.monthTotal;
    this.hermesAnchorDate = hCat.anchorDate;
    this.hermesAllSources = hCat.allSources;
    this.hermesAllTasks = hCat.allTasks;

    if (!preserveSelection) {
      this.state.hermesModels = new Set(this.hermesAllModels);
      this.state.hermesPeriodPreset = 'all';
      this.state.hermesPeriodMonths = new Set(this.hermesAllMonths);
      this.state.hermesSources = new Set(this.hermesAllSources);
      this.state.hermesTasks = new Set(this.hermesAllTasks);
    } else {
      this.state.hermesModels = new Set([...this.state.hermesModels].filter(x => this.hermesAllModels.includes(x)));
      if (this.state.hermesModels.size === 0) this.state.hermesModels = new Set(this.hermesAllModels);
      this.state.hermesPeriodMonths = new Set([...this.state.hermesPeriodMonths].filter(x => this.hermesAllMonths.includes(x)));
      this.state.hermesSources = new Set([...this.state.hermesSources].filter(x => this.hermesAllSources.includes(x)));
      if (this.state.hermesSources.size === 0) this.state.hermesSources = new Set(this.hermesAllSources);
      this.state.hermesTasks = new Set([...this.state.hermesTasks].filter(x => this.hermesAllTasks.includes(x)));
      if (this.state.hermesTasks.size === 0) this.state.hermesTasks = new Set(this.hermesAllTasks);
    }

    if (!preserveSelection || this.state.models.size === 0) {
      this.state.models = new Set(this.allModels);
    } else {
      for (const m of this.allModels) {
        if (!this.state.models.has(m) && this.state.models.size === this.allModels.length - 1) {
          this.state.models.add(m);
        }
      }
    }

    if (!preserveSelection || this.state.tools.size === 0) {
      this.state.tools = new Set(this.allTools);
    } else {
      this.state.tools = new Set([...this.state.tools].filter(x => this.allTools.includes(x)));
      if (this.state.tools.size === 0) this.state.tools = new Set(this.allTools);
    }

    if (!preserveSelection || this.state.billings.size === 0) {
      this.state.billings = new Set(this.allBillings);
    } else {
      this.state.billings = new Set([...this.state.billings].filter(x => this.allBillings.includes(x)));
      if (this.state.billings.size === 0) this.state.billings = new Set(this.allBillings);
    }

    if (!preserveSelection) {
      this.state.periodPreset = 'all';
      this.state.periodMonths = new Set(this.allMonths);
      this.state.levels = new Set(LEVEL_FILTER_KEYS);
    } else {
      this.state.periodMonths = new Set([...this.state.periodMonths].filter(m => this.allMonths.includes(m)));
    }

    try {
      const savedSub = Number(localStorage.getItem('token-goblin-sub-usd'));
      if (Number.isFinite(savedSub) && savedSub >= 0) this.state.subMonthlyUsd = savedSub;
    } catch {
      // ignore
    }
  }

  private currentFilterKey(ignorePeriod: boolean): string {
    const s = this.state;
    return [
      ignorePeriod ? '1' : '0',
      s.periodPreset || '',
      [...s.periodMonths].sort().join(','),
      [...s.models].sort().join(','),
      [...s.tools].sort().join(','),
      [...s.levels].sort().join(','),
      [...s.billings].sort().join(','),
    ].join('|');
  }

  filteredRaw(ignorePeriod = false): EnrichedRecord[] {
    const key = this.currentFilterKey(ignorePeriod);
    if (ignorePeriod && this.filterRowsIgnorePeriod && this.filterKey === this.currentFilterKey(false)) {
      return this.filterRowsIgnorePeriod;
    }
    if (!ignorePeriod && this.filterRows && this.filterKey === key) return this.filterRows;
    const rows = filterRecords(this.raw, this.state, this.periodCtx(), ignorePeriod);
    if (ignorePeriod) {
      this.filterRowsIgnorePeriod = rows;
      this.filterKey = this.currentFilterKey(false);
    } else {
      this.filterRows = rows;
      this.filterKey = key;
      this.filterRowsIgnorePeriod = null;
    }
    return rows;
  }

  collapsedVariants(rows = this.filteredRaw()): CollapsedRow[] {
    return collapseBy(rows, r => `${r.model}|${r.level}`, 'var:', this.payload.pricing);
  }

  collapsedModels(rows = this.filteredRaw()): CollapsedRow[] {
    return collapseBy(rows, r => r.model, 'mod:', this.payload.pricing);
  }

  viewRows(): CollapsedRow[] {
    return this.state.group === 'model' ? this.collapsedModels() : this.collapsedVariants();
  }

  findRow(id: string): CollapsedRow | null {
    const f = this.filteredRaw();
    if (id.startsWith('mod:')) {
      return this.collapsedModels(f.filter(r => r.model === id.slice(4)))[0] || null;
    }
    if (id.startsWith('var:')) {
      const [m, l] = id.slice(4).split('|');
      return this.collapsedVariants(f.filter(r => r.model === m && r.level === l))[0] || null;
    }
    return null;
  }

  syncUrlHash(push = false): void {
    try {
      const p = new URLSearchParams();
      if (this.state.periodPreset !== 'all') {
        if (this.state.periodPreset) {
          p.set('period', this.state.periodPreset);
        } else {
          const ms = [...this.state.periodMonths].sort();
          if (ms.length && ms.length < this.allMonths.length) p.set('period', ms.join(','));
          else if (ms.length === 0) p.set('period', 'none');
        }
      }
      if (this.state.tools.size < this.allTools.length) {
        p.set('harness', [...this.state.tools].sort().join(',') || 'none');
      }
      if (this.state.levels.size < LEVEL_FILTER_KEYS.length) {
        p.set('level', [...this.state.levels].sort().join(',') || 'none');
      }
      if (this.state.billings.size < this.allBillings.length) {
        p.set('billing', [...this.state.billings].sort().join(',') || 'none');
      }
      if (this.state.hermesModels.size < this.hermesAllModels.length) {
        p.set('hmod', [...this.state.hermesModels].sort().join(',') || 'none');
      }
      if (this.state.hermesPeriodPreset !== 'all') {
        if (this.state.hermesPeriodPreset) p.set('hperiod', this.state.hermesPeriodPreset);
        else {
          const hms = [...this.state.hermesPeriodMonths].sort();
          if (hms.length && hms.length < this.hermesAllMonths.length) p.set('hperiod', hms.join(','));
          else if (hms.length === 0) p.set('hperiod', 'none');
        }
      }
      if (this.state.hermesSources.size < this.hermesAllSources.length) {
        p.set('hsrc', [...this.state.hermesSources].sort().join(',') || 'none');
      }
      if (this.state.hermesTasks.size < this.hermesAllTasks.length) {
        p.set('htask', [...this.state.hermesTasks].sort().join(',') || 'none');
      }
      if (this.state.hermesMinAmp > 0) p.set('hamp', String(this.state.hermesMinAmp));
      const q = p.toString();
      const next = `#${this.state.tab}${q ? '?' + q : ''}`;
      if (location.hash !== next) {
        if (push) history.pushState(null, '', next);
        else history.replaceState(null, '', next);
      }
    } catch {
      // file:// or restricted iframe
    }
  }

  restoreFromUrlHash(resetMissing = false): void {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) {
      if (resetMissing) {
        this.state.tab = 'overview';
        this.state.periodPreset = 'all';
        this.state.periodMonths = new Set(this.allMonths);
        this.state.tools = new Set(this.allTools);
        this.state.levels = new Set(LEVEL_FILTER_KEYS);
        this.state.billings = new Set(this.allBillings);
        this.state.hermesModels = new Set(this.hermesAllModels);
        this.state.hermesPeriodPreset = 'all';
        this.state.hermesPeriodMonths = new Set(this.hermesAllMonths);
        this.state.hermesSources = new Set(this.hermesAllSources);
        this.state.hermesTasks = new Set(this.hermesAllTasks);
        this.state.hermesMinAmp = 0;
      }
      return;
    }
    const [tabPart, qPart] = raw.split('?');
    if (TAB_ORDER.includes(tabPart as TabId)) this.state.tab = tabPart as TabId;
    const p = new URLSearchParams(qPart || '');

    const applyPeriodParam = (val: string | null) => {
      if (!val || val === 'all') {
        this.state.periodPreset = 'all';
        this.state.periodMonths = new Set(this.allMonths);
      } else if (val === 'last3') {
        this.state.periodPreset = '90d';
        this.state.periodMonths = new Set(this.allMonths);
      } else if (val === 'today' || val === '7d' || val === 'ytd' || val === '30d' || val === '90d') {
        this.state.periodPreset = val;
        this.state.periodMonths = new Set(this.allMonths);
      } else if (val === 'none') {
        this.state.periodPreset = null;
        this.state.periodMonths = new Set();
      } else {
        const items = val.split(',').filter(m => this.allMonths.includes(m));
        if (items.length === this.allMonths.length) {
          this.state.periodPreset = 'all';
          this.state.periodMonths = new Set(this.allMonths);
        } else if (items.length > 0) {
          this.state.periodPreset = null;
          this.state.periodMonths = new Set(items);
        }
      }
    };

    const applySetParam = (val: string | null, universe: readonly string[]): Set<string> => {
      if (!val || val === 'all') return new Set(universe);
      if (val === 'none') return new Set();
      const picked = val.split(',').filter(x => universe.includes(x));
      return picked.length ? new Set(picked) : new Set(universe);
    };

    const applyHermesPeriodParam = (val: string | null) => {
      if (!val || val === 'all') {
        this.state.hermesPeriodPreset = 'all';
        this.state.hermesPeriodMonths = new Set(this.hermesAllMonths);
      } else if (val === 'today' || val === '7d' || val === 'ytd' || val === '30d' || val === '90d') {
        this.state.hermesPeriodPreset = val;
        this.state.hermesPeriodMonths = new Set(this.hermesAllMonths);
      } else if (val === 'none') {
        this.state.hermesPeriodPreset = null;
        this.state.hermesPeriodMonths = new Set();
      } else {
        const items = val.split(',').filter(m => this.hermesAllMonths.includes(m));
        if (items.length === this.hermesAllMonths.length) {
          this.state.hermesPeriodPreset = 'all';
          this.state.hermesPeriodMonths = new Set(this.hermesAllMonths);
        } else if (items.length > 0) {
          this.state.hermesPeriodPreset = null;
          this.state.hermesPeriodMonths = new Set(items);
        }
      }
    };

    if (resetMissing) {
      applyPeriodParam(p.get('period'));
      this.state.tools = applySetParam(p.get('harness') || p.get('tool'), this.allTools);
      this.state.levels = applySetParam(p.get('level'), LEVEL_FILTER_KEYS);
      this.state.billings = applySetParam(p.get('billing'), this.allBillings);
      this.state.hermesModels = applySetParam(p.get('hmod'), this.hermesAllModels);
      applyHermesPeriodParam(p.get('hperiod'));
      this.state.hermesSources = applySetParam(p.get('hsrc'), this.hermesAllSources);
      this.state.hermesTasks = applySetParam(p.get('htask'), this.hermesAllTasks);
      this.state.hermesMinAmp = Number(p.get('hamp')) || 0;
    } else if (qPart) {
      if (p.has('period')) applyPeriodParam(p.get('period'));
      if (p.has('harness') || p.has('tool')) {
        this.state.tools = applySetParam(p.get('harness') || p.get('tool'), this.allTools);
      }
      if (p.has('level')) this.state.levels = applySetParam(p.get('level'), LEVEL_FILTER_KEYS);
      if (p.has('billing')) this.state.billings = applySetParam(p.get('billing'), this.allBillings);
      if (p.has('hmod')) this.state.hermesModels = applySetParam(p.get('hmod'), this.hermesAllModels);
      if (p.has('hperiod')) applyHermesPeriodParam(p.get('hperiod'));
      if (p.has('hsrc')) this.state.hermesSources = applySetParam(p.get('hsrc'), this.hermesAllSources);
      if (p.has('htask')) this.state.hermesTasks = applySetParam(p.get('htask'), this.hermesAllTasks);
      if (p.get('hamp')) this.state.hermesMinAmp = Number(p.get('hamp')) || 0;
    }
  }
}

export const store = new Store();
