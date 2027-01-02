import {
  computeDailySeries,
  computeHeatmap,
  computeHourlySeries,
  computeOverviewPulse,
  computeToolsSummary,
  filterSessions,
} from '@token-goblin/core/analytics';
import { computeHermesView, extractHermesCatalog } from '@token-goblin/core/hermes-metrics';
import {
  LEVEL_FILTER_KEYS,
  agg,
  collapseBy,
  extractCatalog,
  filterRecords,
} from '@token-goblin/core/metrics';
import type { CollapsedRow, PeriodPreset, TokenGoblinPayload } from '@token-goblin/core/types';

export type TuiTab = 'overview' | 'models' | 'daily' | 'tools' | 'sessions' | 'hermes';
export type DailyGranularity = 'daily' | 'hourly' | 'monthly';
export type ModelSortKey = 'cost' | 'per1m' | 'calls' | 'tokens' | 'cache';
export type SessionSortKey = 'recent' | 'cost';

export const PERIOD_CYCLE: readonly PeriodPreset[] = ['today', '7d', '30d', '90d', 'ytd', 'all'];
export const MODEL_SORT_CYCLE: readonly ModelSortKey[] = ['cost', 'per1m', 'calls', 'tokens', 'cache'];

export interface TuiState {
  tab: TuiTab;
  theme: 'dark' | 'light';
  period: PeriodPreset;
  group: 'variant' | 'model';
  dailyGranularity: DailyGranularity;
  modelSort: ModelSortKey;
  sessionSort: SessionSortKey;
  toolFilter: string | null;
  search: string;
  searchActive: boolean;
  showHelp: boolean;
  showWhatsNew: boolean;
  statusMessage: string | null;
  selectedModelIdx: number;
  selectedDayIdx: number;
  selectedToolIdx: number;
  selectedSessionIdx: number;
  selectedHermesIdx: number;
}

export function createInitialTuiState(initialPeriod: PeriodPreset = '30d'): TuiState {
  return {
    tab: 'overview',
    theme: 'dark',
    period: initialPeriod,
    group: 'variant',
    dailyGranularity: 'daily',
    modelSort: 'cost',
    sessionSort: 'recent',
    toolFilter: null,
    search: '',
    searchActive: false,
    showHelp: false,
    showWhatsNew: false,
    statusMessage: null,
    selectedModelIdx: 0,
    selectedDayIdx: 0,
    selectedToolIdx: 0,
    selectedSessionIdx: 0,
    selectedHermesIdx: 0,
  };
}

export function availableTabs(payload: TokenGoblinPayload): TuiTab[] {
  const base: TuiTab[] = ['overview', 'models', 'daily', 'tools', 'sessions'];
  if ((payload.hermes?.sessions?.length || 0) > 0) {
    base.push('hermes');
  }
  return base;
}

export function computeTuiViewData(payload: TokenGoblinPayload, state: TuiState) {
  const catalog = extractCatalog(payload);
  const periodCtx = { allMonths: catalog.allMonths, anchorDate: catalog.anchorDate };
  const toolsSet = state.toolFilter ? new Set([state.toolFilter]) : new Set(catalog.allTools);

  const filtered = filterRecords(
    catalog.raw,
    {
      models: new Set(catalog.allModels),
      periodPreset: state.period,
      periodMonths: new Set(catalog.allMonths),
      tools: toolsSet,
      levels: new Set(LEVEL_FILTER_KEYS),
      billings: new Set(catalog.allBillings),
    },
    periodCtx,
  );

  // Unfiltered by period (but respecting toolFilter) for overview pulse & 20-week heatmap
  const allPeriodToolRows = state.toolFilter
    ? catalog.raw.filter(r => r.tool === state.toolFilter)
    : catalog.raw;

  const totals = agg(filtered);
  const pulse = computeOverviewPulse(allPeriodToolRows, catalog.anchorDate);
  const heatmap = computeHeatmap(allPeriodToolRows, 20, catalog.anchorDate);

  // Models / variants
  const rawCollapsed =
    state.group === 'model'
      ? collapseBy(filtered, r => r.model, 'mod:', payload.pricing)
      : collapseBy(filtered, r => `${r.model}|${r.level}`, 'var:', payload.pricing);

  const q = state.search.trim().toLowerCase();
  const searchedModels = q
    ? rawCollapsed.filter(r => `${r.model} ${r.level} ${r.provider} ${r.tools.join(' ')}`.toLowerCase().includes(q))
    : rawCollapsed;

  const cacheRate = (r: CollapsedRow) =>
    r.tokens.input + r.tokens.cacheHit > 0 ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0;
  const per1m = (r: CollapsedRow) => (r.tokens.total > 0 ? r.cost.total / (r.tokens.total / 1e6) : 0);

  const models = [...searchedModels].sort((a, b) => {
    switch (state.modelSort) {
      case 'per1m': return per1m(b) - per1m(a);
      case 'calls': return b.calls - a.calls;
      case 'tokens': return b.tokens.total - a.tokens.total;
      case 'cache': return cacheRate(a) - cacheRate(b); // lowest cache first to spotlight signals
      default: return b.cost.total - a.cost.total || b.tokens.total - a.tokens.total;
    }
  });

  // Daily / Monthly / Hourly
  const dailyAsc = computeDailySeries(filtered);
  const dailyDesc = [...dailyAsc].reverse();
  const selectedDay = dailyDesc[Math.min(state.selectedDayIdx, Math.max(0, dailyDesc.length - 1))] || null;
  const hourly = computeHourlySeries(payload, selectedDay?.date || catalog.anchorDate);

  // Monthly breakdown
  const monthlyMap = new Map<string, typeof filtered>();
  for (const r of allPeriodToolRows) {
    const list = monthlyMap.get(r.month);
    if (list) list.push(r);
    else monthlyMap.set(r.month, [r]);
  }
  const monthlyDesc = [...monthlyMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, rows]) => {
      const a = agg(rows);
      const topTool = computeToolsSummary(rows, [])[0]?.tool || '';
      return {
        month,
        cost: a.cost,
        tokens: a.tokens,
        calls: a.calls,
        cacheHitRate: a.tokens.input + a.tokens.cacheHit > 0 ? a.tokens.cacheHit / (a.tokens.input + a.tokens.cacheHit) : 0,
        topTool,
      };
    });

  const tools = computeToolsSummary(filtered, payload.sourcesStatus);

  const sessions = filterSessions(payload.sessions || [], {
    periodPreset: state.period,
    periodMonths: new Set(catalog.allMonths),
    periodCtx,
    tools: state.toolFilter ? new Set([state.toolFilter]) : undefined,
    search: state.tab === 'sessions' ? state.search : '',
    sort: state.sessionSort,
  });

  const daySessions = selectedDay
    ? filterSessions(payload.sessions || [], {
        date: selectedDay.date,
        tools: state.toolFilter ? new Set([state.toolFilter]) : undefined,
        sort: 'cost',
      })
    : [];

  const hCat = extractHermesCatalog(payload.hermes);
  const hermes =
    (payload.hermes?.sessions?.length || 0) > 0
      ? computeHermesView(
          payload.hermes,
          {
            models: new Set(hCat.allModels),
            periodPreset: state.period,
            periodMonths: new Set(hCat.allMonths),
            sources: new Set(hCat.allSources),
            tasks: new Set(hCat.allTasks),
            minAmp: 0,
          },
          { allMonths: hCat.allMonths, anchorDate: hCat.anchorDate },
          { allModels: hCat.allModels, allSources: hCat.allSources, allTasks: hCat.allTasks },
        )
      : null;

  return {
    catalog,
    filtered,
    totals,
    pulse,
    heatmap,
    models,
    dailyAsc,
    dailyDesc,
    selectedDay,
    hourly,
    monthlyDesc,
    tools,
    sessions,
    daySessions,
    hermes,
  };
}

export type TuiViewData = ReturnType<typeof computeTuiViewData>;
