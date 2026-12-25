import type {
  CatKey,
  CollapsedRow,
  EnrichedRecord,
  MetricKey,
  MonthMetricKey,
  TabId,
  TokenGoblinPayload,
} from '../types/payload';
import { collapseBy, extractCatalog, filterRecords } from '../core/metrics';

export const TAB_ORDER: TabId[] = ['overview', 'compare', 'sessions', 'hermes'];

export interface AppState {
  tab: TabId;
  theme: 'dark' | 'light';
  models: Set<string>;
  period: string;
  tool: string;
  level: string;
  billing: string;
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
  vsA: string | null;
  vsB: string | null;
  simMode: 'all' | 'mix';
  sim: string;
  mixSec: string;
  mixPct: number;
  tSort: { key: string; dir: 1 | -1 };
  unit: 'cost' | 'tokens';
  search: string;
  hermesSource: string;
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
  modelTotal: Record<string, number> = {};
  allModels: string[] = [];
  apiAvailable = false;
  isDemo = false;

  state: AppState = {
    tab: 'overview',
    theme: 'dark',
    models: new Set(),
    period: 'all',
    tool: 'all',
    level: 'all',
    billing: 'all',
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
    vsA: null,
    vsB: null,
    simMode: 'all',
    sim: 'selection',
    mixSec: 'gemini-3.8-flash',
    mixPct: 70,
    tSort: { key: 'total', dir: -1 },
    unit: 'cost',
    search: '',
    hermesSource: 'all',
    hermesMinAmp: 0,
    hermesSessSort: 'cost',
    hermesToolSort: 'total',
    hermesShowAll: false,
    hermesToolsShowAll: false,
  };

  setPayload(payload: TokenGoblinPayload, preserveSelection = false): void {
    this.payload = payload;
    const cat = extractCatalog(payload);
    this.raw = cat.raw;
    this.allMonths = cat.allMonths;
    this.modelTotal = cat.modelTotal;
    this.allModels = cat.allModels;
    if (!preserveSelection || this.state.models.size === 0) {
      this.state.models = new Set(this.allModels);
    } else {
      for (const m of this.allModels) {
        if (!this.state.models.has(m) && this.state.models.size === this.allModels.length - 1) {
          this.state.models.add(m);
        }
      }
    }
    try {
      const savedSub = Number(localStorage.getItem('token-goblin-sub-usd'));
      if (Number.isFinite(savedSub) && savedSub >= 0) this.state.subMonthlyUsd = savedSub;
    } catch {
      // ignore
    }
  }

  filteredRaw(ignorePeriod = false): EnrichedRecord[] {
    return filterRecords(this.raw, this.state, this.allMonths, ignorePeriod);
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
      if (this.state.period !== 'all') p.set('period', this.state.period);
      if (this.state.tool !== 'all') p.set('tool', this.state.tool);
      if (this.state.level !== 'all') p.set('level', this.state.level);
      if (this.state.billing !== 'all') p.set('billing', this.state.billing);
      if (this.state.hermesSource !== 'all') p.set('hsrc', this.state.hermesSource);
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
        this.state.period = 'all';
        this.state.tool = 'all';
        this.state.level = 'all';
        this.state.billing = 'all';
        this.state.hermesSource = 'all';
        this.state.hermesMinAmp = 0;
      }
      return;
    }
    const [tabPart, qPart] = raw.split('?');
    if (TAB_ORDER.includes(tabPart as TabId)) this.state.tab = tabPart as TabId;
    const p = new URLSearchParams(qPart || '');
    if (resetMissing) {
      this.state.period = p.get('period') || 'all';
      this.state.tool = p.get('tool') || 'all';
      this.state.level = p.get('level') || 'all';
      this.state.billing = p.get('billing') || 'all';
      this.state.hermesSource = p.get('hsrc') || 'all';
      this.state.hermesMinAmp = Number(p.get('hamp')) || 0;
    } else if (qPart) {
      if (p.get('period')) this.state.period = p.get('period')!;
      if (p.get('tool')) this.state.tool = p.get('tool')!;
      if (p.get('level')) this.state.level = p.get('level')!;
      if (p.get('billing')) this.state.billing = p.get('billing')!;
      if (p.get('hsrc')) this.state.hermesSource = p.get('hsrc')!;
      if (p.get('hamp')) this.state.hermesMinAmp = Number(p.get('hamp')) || 0;
    }
  }
}

export const store = new Store();
