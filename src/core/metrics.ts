import type {
  CatKey,
  CollapsedRow,
  EnrichedRecord,
  MetricKey,
  ModelPricing,
  TokenGoblinPayload,
  UsageRecord,
} from '../types/payload';
import { CATS, LEVELS, providerOf } from './format';

const CLAUDE_NOTE = 'Os logs locais do Antigravity não separam thinking da resposta neste modelo.';

export interface FilterCriteria {
  models: Set<string>;
  period: string;
  tool: string;
  level: string;
  billing: string;
}

export function enrichRecords(records: UsageRecord[]): EnrichedRecord[] {
  return records.map(r => {
    const cost = { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 };
    for (const c of CATS) {
      cost[c.key] = (r.tokens[c.key] * r.pricing[c.price]) / 1e6;
    }
    cost.total = CATS.reduce((s, c) => s + cost[c.key], 0);
    const totalTokens = CATS.reduce((s, c) => s + r.tokens[c.key], 0);
    const savings = (r.tokens.cacheHit * (r.pricing.input - r.pricing.cache_read)) / 1e6;
    return {
      ...r,
      provider: providerOf(r.model),
      tokens: { ...r.tokens, total: totalTokens },
      cost,
      savings,
      note: r.model.startsWith('claude-') ? CLAUDE_NOTE : r.billing === 'free' ? 'Modelo gratuito no OpenCode.' : null,
    };
  });
}

export function periodMatch(month: string, period: string, allMonths: string[]): boolean {
  if (period === 'all') return true;
  if (period === 'last3') return allMonths.slice(-3).includes(month);
  return month === period;
}

export function levelMatch(l: string, filterLevel: string): boolean {
  if (filterLevel === 'all') return true;
  if (filterLevel === 'other') return !['low', 'medium', 'high', 'xhigh'].includes(l);
  return l === filterLevel;
}

export function filterRecords(
  raw: EnrichedRecord[],
  criteria: FilterCriteria,
  allMonths: string[],
  ignorePeriod = false,
): EnrichedRecord[] {
  return raw.filter(
    r =>
      criteria.models.has(r.model) &&
      (ignorePeriod || periodMatch(r.month, criteria.period, allMonths)) &&
      (criteria.tool === 'all' || r.tool === criteria.tool) &&
      levelMatch(r.level, criteria.level) &&
      (criteria.billing === 'all' || r.billing === criteria.billing),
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

export function agg(rows: (EnrichedRecord | CollapsedRow)[]): AggResult {
  const a: AggResult = {
    tokens: { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 },
    cost: { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 },
    calls: 0,
    sessions: 0,
    savings: 0,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 0, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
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
      for (const k of Object.keys(a.ctxBuckets)) {
        a.ctxBuckets[k] += r.ctxBuckets[k] || 0;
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
      note: vs.find(v => v.note)?.note || null,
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

export function computeReasoningMatrix(variants: CollapsedRow[]): ReasoningJump[] {
  const byM = new Map<string, CollapsedRow[]>();
  for (const v of variants) {
    if (v.cost.total <= 0) continue;
    const list = byM.get(v.model);
    if (list) list.push(v);
    else byM.set(v.model, [v]);
  }
  const out: ReasoningJump[] = [];
  for (const [model, list] of byM.entries()) {
    if (list.length < 2) continue;
    const dotted = list.filter(v => (LEVELS[v.level]?.dots ?? null) !== null);
    const pool = dotted.length >= 2 ? dotted : list;
    const sorted = [...pool].sort((a, b) => (LEVELS[a.level]?.order ?? 9) - (LEVELS[b.level]?.order ?? 9));
    const base = sorted[0];
    const top = sorted[sorted.length - 1];
    const basePerCall = base.calls ? base.cost.total / base.calls : 0;
    const topPerCall = top.calls ? top.cost.total / top.calls : 0;
    const deltaPct = basePerCall > 0 ? topPerCall / basePerCall - 1 : 0;
    out.push({ model, base, top, basePerCall, topPerCall, deltaPct });
  }
  return out.sort((a, b) => (b.top.cost.total + b.base.cost.total) - (a.top.cost.total + a.base.cost.total));
}

export function extractCatalog(payload: TokenGoblinPayload) {
  const raw = enrichRecords(payload.records || []);
  const allMonths = [...new Set(raw.map(r => r.month))].sort();
  const modelTotal: Record<string, number> = {};
  for (const r of raw) {
    modelTotal[r.model] = (modelTotal[r.model] || 0) + r.cost.total;
  }
  const allModels = Object.keys(modelTotal).sort((a, b) => modelTotal[b] - modelTotal[a]);
  return { raw, allMonths, modelTotal, allModels };
}
