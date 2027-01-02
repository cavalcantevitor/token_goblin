import type {
  CatKey,
  CollapsedRow,
  EnrichedRecord,
  MetricKey,
  ModelPricing,
  PeriodPreset,
  TokenGoblinPayload,
  UsageRecord,
} from './types/payload';
import { CATS, LEVELS, providerOf } from './format';

const CLAUDE_NOTE_KEY = 'note.claudeAntigravity';
const OPENCODE_FREE_NOTE_KEY = 'note.opencodeFree';

export const LEVEL_FILTER_KEYS = ['low', 'medium', 'high', 'xhigh', 'other'] as const;
export const BILLING_FILTER_KEYS = ['api', 'subscription', 'free'] as const;

export interface PeriodContext {
  allMonths: string[];
  anchorDate: string | null;
}

export interface FilterCriteria {
  models: Set<string>;
  periodPreset: PeriodPreset | null;
  periodMonths: Set<string>;
  tools: Set<string>;
  levels: Set<string>;
  billings: Set<string>;
}

export function shiftDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function levelBucket(level: string): string {
  return ['low', 'medium', 'high', 'xhigh'].includes(level) ? level : 'other';
}

export function levelMatch(level: string, selectedLevels: Set<string>): boolean {
  return selectedLevels.has(levelBucket(level));
}

export function periodMatch(
  month: string,
  date: string | undefined,
  periodPreset: PeriodPreset | null,
  periodMonths: Set<string>,
  ctx: PeriodContext,
): boolean {
  if (periodPreset === 'all') return true;
  if (periodPreset === 'today') {
    if (date && ctx.anchorDate) {
      return date === ctx.anchorDate;
    }
    const latestMonth = ctx.allMonths[ctx.allMonths.length - 1];
    return latestMonth ? month === latestMonth : true;
  }
  if (periodPreset === '7d' || periodPreset === '30d' || periodPreset === '90d') {
    const days = periodPreset === '7d' ? 6 : periodPreset === '30d' ? 29 : 89;
    if (date && ctx.anchorDate) {
      const start = shiftDays(ctx.anchorDate, -days);
      return date >= start && date <= ctx.anchorDate;
    }
    const fallbackMonths = periodPreset === '90d' ? ctx.allMonths.slice(-3) : ctx.allMonths.slice(-1);
    return fallbackMonths.includes(month);
  }
  if (periodPreset === 'ytd') {
    const anchorYear = (ctx.anchorDate || ctx.allMonths[ctx.allMonths.length - 1] || '').slice(0, 4);
    return anchorYear ? month.startsWith(anchorYear + '-') : true;
  }
  return periodMonths.has(month);
}

export function enrichRecords(records: UsageRecord[]): EnrichedRecord[] {
  return records.map(r => {
    const cost = { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 };
    for (const c of CATS) {
      cost[c.key] = (r.tokens[c.key] * r.pricing[c.price]) / 1e6;
    }
    const baseTotal = CATS.reduce((s, c) => s + cost[c.key], 0);
    // Category amounts stay on base rates. The stored long-context extra is added only to the total.
    cost.total = baseTotal + (r.longExtraCost || 0);
    const totalTokens = CATS.reduce((s, c) => s + r.tokens[c.key], 0);
    const savings = (r.tokens.cacheHit * (r.pricing.input - r.pricing.cache_read)) / 1e6;
    return {
      ...r,
      provider: providerOf(r.model),
      tokens: { ...r.tokens, total: totalTokens },
      cost,
      savings,
      note: r.model.startsWith('claude-') ? CLAUDE_NOTE_KEY : r.billing === 'free' ? OPENCODE_FREE_NOTE_KEY : null,
    };
  });
}

export function filterRecords(
  raw: EnrichedRecord[],
  criteria: FilterCriteria,
  ctx: PeriodContext,
  ignorePeriod = false,
): EnrichedRecord[] {
  return raw.filter(
    r =>
      criteria.models.has(r.model) &&
      (ignorePeriod || periodMatch(r.month, r.date, criteria.periodPreset, criteria.periodMonths, ctx)) &&
      criteria.tools.has(r.tool) &&
      levelMatch(r.level, criteria.levels) &&
      criteria.billings.has(r.billing),
  );
}

export interface AggResult {
  tokens: { input: number; cacheHit: number; cacheWrite: number; reasoning: number; answer: number; total: number };
  cost: { input: number; cacheHit: number; cacheWrite: number; reasoning: number; answer: number; total: number };
  calls: number;
  sessions: number;
  savings: number;
  longCalls: number;
  longExtraCost: number;
  ctxBuckets: Record<string, number>;
}

/** Sum of the five base-rate category costs. Use this as the denominator for category shares. */
export function categoryCostBase(cost: Record<CatKey, number>): number {
  return CATS.reduce((sum, c) => sum + (cost[c.key] || 0), 0);
}

/** Session payloads store base cost. Display adds the long-context extra without rewriting the payload. */
export function sessionDisplayCost(session: { cost: number; longExtraCost?: number }): number {
  return session.cost + (session.longExtraCost || 0);
}

export interface CtxBucketDef {
  k: string;
  l: string;
  warn: boolean;
}

export const CTX_BUCKET_DEFS: CtxBucketDef[] = [
  { k: '<50k', l: '< 50k', warn: false },
  { k: '50k-150k', l: '50k–150k', warn: false },
  { k: '150k-200k', l: '150k–200k', warn: false },
  { k: '200k-300k', l: '200k–300k', warn: true },
  { k: '300k-500k', l: '300k–500k', warn: true },
  { k: '500k-1M', l: '500k–1M', warn: true },
  { k: '>1M', l: '> 1M', warn: true },
];

export function emptyCtxBuckets(): Record<string, number> {
  return {
    '<50k': 0,
    '50k-150k': 0,
    '150k-200k': 0,
    '200k-300k': 0,
    '300k-500k': 0,
    '500k-1M': 0,
    '>1M': 0,
  };
}

export function resolveCtxBuckets(ctxBuckets: Record<string, number>): {
  buckets: CtxBucketDef[];
  over200: number;
} {
  const newOver200 =
    (ctxBuckets['200k-300k'] || 0) +
    (ctxBuckets['300k-500k'] || 0) +
    (ctxBuckets['500k-1M'] || 0) +
    (ctxBuckets['>1M'] || 0);
  const legacyOver200 = ctxBuckets['>200k'] || 0;
  const over200 = newOver200 + legacyOver200;

  if (legacyOver200 > 0 && newOver200 === 0) {
    return {
      buckets: [
        { k: '<50k', l: '< 50k', warn: false },
        { k: '50k-150k', l: '50k–150k', warn: false },
        { k: '150k-200k', l: '150k–200k', warn: false },
        { k: '>200k', l: '> 200k', warn: true },
      ],
      over200,
    };
  }

  const buckets = CTX_BUCKET_DEFS.filter(b => b.k !== '>1M' || (ctxBuckets['>1M'] || 0) > 0);
  if (legacyOver200 > 0) {
    buckets.push({ k: '>200k', l: '> 200k', warn: true });
  }
  return { buckets, over200 };
}

export function agg(rows: (EnrichedRecord | CollapsedRow)[]): AggResult {
  const a: AggResult = {
    tokens: { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 },
    cost: { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 },
    calls: 0,
    sessions: 0,
    savings: 0,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { ...emptyCtxBuckets(), '>200k': 0 },
  };
  for (const r of rows) {
    for (const c of CATS) {
      a.tokens[c.key] += r.tokens[c.key];
      a.cost[c.key] += r.cost[c.key];
    }
    a.tokens.total += r.tokens.total;
    a.cost.total += r.cost.total;
    a.calls += r.calls;
    a.sessions += r.sessions;
    a.savings += r.savings;
    a.longCalls += r.longCalls || 0;
    a.longExtraCost += r.longExtraCost || 0;
    if (r.ctxBuckets) {
      for (const [k, v] of Object.entries(r.ctxBuckets)) {
        a.ctxBuckets[k] = (a.ctxBuckets[k] || 0) + (v || 0);
      }
    }
  }
  return a;
}

export function collapseBy(
  rows: EnrichedRecord[],
  keyFn: (r: EnrichedRecord) => string,
  idPrefix: string,
  pricingMap: Record<string, ModelPricing>,
): CollapsedRow[] {
  const map = new Map<string, EnrichedRecord[]>();
  for (const r of rows) {
    const k = keyFn(r);
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  }
  return [...map.entries()].map(([k, vs]) => {
    const a = agg(vs);
    const model = vs[0].model;
    const lvls = [...new Set(vs.map(v => v.level))];
    return {
      ...a,
      id: idPrefix + k,
      model,
      provider: providerOf(model),
      pricing: pricingMap[model] || vs[0].pricing,
      level: lvls.length > 1 ? 'mixed' : lvls[0],
      tools: [...new Set(vs.map(v => v.tool))],
      models: [...new Set(vs.map(v => v.model))],
      billings: [...new Set(vs.map(v => v.billing))],
      note: vs.find(v => v.note)?.note || null,
    };
  });
}

export function collapseByHarness(
  rows: EnrichedRecord[],
  pricingMap: Record<string, ModelPricing>,
): CollapsedRow[] {
  const map = new Map<string, EnrichedRecord[]>();
  for (const r of rows) {
    const list = map.get(r.tool);
    if (list) list.push(r);
    else map.set(r.tool, [r]);
  }
  return [...map.entries()].map(([tool, vs]) => {
    const a = agg(vs);
    const models = [...new Set(vs.map(v => v.model))];
    const billings = [...new Set(vs.map(v => v.billing))];
    return {
      ...a,
      id: 'tool:' + tool,
      model: tool,
      provider: tool,
      pricing: pricingMap[vs[0].model] || vs[0].pricing,
      level: 'default',
      tools: [tool],
      models,
      billings,
      note: null,
    };
  });
}

export function catVal(r: CollapsedRow, k: CatKey, metric: MetricKey): number {
  switch (metric) {
    case 'cost': return r.cost[k];
    case 'per1m': return r.tokens.total ? r.cost[k] / (r.tokens.total / 1e6) : 0;
    case 'perCall': return r.calls ? r.cost[k] / r.calls : 0;
    case 'perSess': return r.sessions ? r.cost[k] / r.sessions : 0;
    case 'tokens': return r.tokens[k];
  }
}

export function repriceTokens(
  tokens: { input: number; cacheHit: number; cacheWrite: number; reasoning: number; answer: number },
  pricing: ModelPricing,
): number {
  return CATS.reduce((s, c) => s + (tokens[c.key] * pricing[c.price]) / 1e6, 0);
}

export interface ReasoningJump {
  model: string;
  base: CollapsedRow;
  top: CollapsedRow;
  basePerCall: number;
  topPerCall: number;
  deltaPct: number;
}

export interface ReasoningModelGroup {
  model: string;
  provider: string;
  tiers: CollapsedRow[];
  totalCost: number;
}

export function computeReasoningGroups(variants: CollapsedRow[]): ReasoningModelGroup[] {
  const byM = new Map<string, CollapsedRow[]>();
  for (const v of variants) {
    if (v.cost.total <= 0) continue;
    const list = byM.get(v.model);
    if (list) list.push(v);
    else byM.set(v.model, [v]);
  }
  const out: ReasoningModelGroup[] = [];
  for (const [model, list] of byM.entries()) {
    if (list.length < 2) continue;
    const dotted = list.filter(v => (LEVELS[v.level]?.dots ?? null) !== null);
    const pool = dotted.length >= 2 ? dotted : list;
    const tiers = [...pool].sort((a, b) => (LEVELS[a.level]?.order ?? 9) - (LEVELS[b.level]?.order ?? 9));
    const totalCost = tiers.reduce((s, t) => s + t.cost.total, 0);
    out.push({ model, provider: tiers[0].provider, tiers, totalCost });
  }
  return out.sort((a, b) => b.totalCost - a.totalCost);
}

export function computeReasoningMatrix(variants: CollapsedRow[]): ReasoningJump[] {
  return computeReasoningGroups(variants).map(g => {
    const base = g.tiers[0];
    const top = g.tiers[g.tiers.length - 1];
    const basePerCall = base.calls ? base.cost.total / base.calls : 0;
    const topPerCall = top.calls ? top.cost.total / top.calls : 0;
    const deltaPct = basePerCall > 0 ? topPerCall / basePerCall - 1 : 0;
    return { model: g.model, base, top, basePerCall, topPerCall, deltaPct };
  });
}

export function extractCatalog(payload: TokenGoblinPayload) {
  const raw = enrichRecords(payload.records || []);
  const allMonths = [...new Set(raw.map(r => r.month))].sort();
  const allYears = [...new Set(allMonths.map(m => m.slice(0, 4)))].sort().reverse();
  const allTools = [...new Set(raw.map(r => r.tool))].sort((a, b) => a.localeCompare(b));
  const allBillings = [...new Set(raw.map(r => r.billing))].sort((a, b) => a.localeCompare(b));
  const dates = raw.map(r => r.date).filter((d): d is string => Boolean(d && d.length === 10)).sort();
  const anchorDate = dates.length ? dates[dates.length - 1] : null;
  const modelTotal: Record<string, number> = {};
  const monthTotal: Record<string, number> = {};
  const toolTotal: Record<string, number> = {};
  for (const r of raw) {
    modelTotal[r.model] = (modelTotal[r.model] || 0) + r.cost.total;
    monthTotal[r.month] = (monthTotal[r.month] || 0) + r.cost.total;
    toolTotal[r.tool] = (toolTotal[r.tool] || 0) + r.cost.total;
  }
  const allModels = Object.keys(modelTotal).sort((a, b) => modelTotal[b] - modelTotal[a]);
  return { raw, allMonths, allYears, allTools, allBillings, anchorDate, modelTotal, monthTotal, toolTotal, allModels };
}
