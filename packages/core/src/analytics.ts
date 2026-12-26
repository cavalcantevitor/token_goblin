import type {
  CatKey,
  EnrichedRecord,
  PeriodPreset,
  SessionItem,
  SourceStatus,
  TokenBreakdown,
  TokenGoblinPayload,
} from './types/payload';
import { agg, periodMatch, shiftDays, type PeriodContext } from './metrics';

export interface DailyPoint {
  date: string;
  month: string;
  cost: Record<CatKey, number> & { total: number };
  tokens: TokenBreakdown & { total: number };
  calls: number;
  sessions: number;
  cacheHitRate: number;
  savings: number;
  topTool: string;
}

export interface HourlyPoint {
  hour: number;
  calls: number;
  tokens: TokenBreakdown & { total: number };
  cost: number;
  topTool: string;
}

export interface HeatmapCell {
  date: string;
  cost: number;
  tokens: number;
  calls: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HeatmapSummary {
  weeks: HeatmapCell[][];
  streakDays: number;
  activeDays: number;
  dailyAvg: number;
  peakDay: { date: string; cost: number } | null;
}

export interface ToolSummaryRow {
  tool: string;
  billing: string;
  cost: number;
  costShare: number;
  tokens: number;
  calls: number;
  sessions: number;
  cacheHitRate: number;
  savings: number;
  lastActivityAt: string | null;
  warnings: string[];
}

export interface OverviewPulse {
  anchorDate: string | null;
  todayCost: number;
  last7dCost: number;
  last30dCost: number;
  totalCost: number;
  dailyAvg30d: number;
  todayVsAvgPct: number | null;
  cacheHitRate: number;
  cacheSaved: number;
  totalCalls: number;
  totalTokens: number;
  streakDays: number;
}

export function computeCacheHitRate(input: number, cacheHit: number): number {
  const denom = input + cacheHit;
  return denom > 0 ? cacheHit / denom : 0;
}

export function computeDailySeries(rows: EnrichedRecord[]): DailyPoint[] {
  const byDay = new Map<string, EnrichedRecord[]>();
  for (const r of rows) {
    const day = r.date && r.date.length === 10 ? r.date : `${r.month}-01`;
    const list = byDay.get(day);
    if (list) list.push(r);
    else byDay.set(day, [r]);
  }
  const out: DailyPoint[] = [];
  for (const [date, list] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const a = agg(list);
    const byTool = new Map<string, number>();
    for (const r of list) {
      byTool.set(r.tool, (byTool.get(r.tool) || 0) + r.cost.total);
    }
    const topTool = [...byTool.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    out.push({
      date,
      month: date.slice(0, 7),
      cost: a.cost,
      tokens: a.tokens,
      calls: a.calls,
      sessions: a.sessions,
      cacheHitRate: computeCacheHitRate(a.tokens.input, a.tokens.cacheHit),
      savings: a.savings,
      topTool,
    });
  }
  return out;
}

export function computeHourlySeries(payload: TokenGoblinPayload, targetDate?: string | null): HourlyPoint[] {
  const slots: HourlyPoint[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    calls: 0,
    tokens: { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0, total: 0 },
    cost: 0,
    topTool: '',
  }));
  const toolCostByHour: Map<string, number>[] = Array.from({ length: 24 }, () => new Map());

  const buckets = payload.hourly || [];
  const filtered = targetDate ? buckets.filter(b => b.date === targetDate) : buckets;

  if (filtered.length > 0) {
    for (const b of filtered) {
      if (b.hour < 0 || b.hour > 23) continue;
      const slot = slots[b.hour];
      slot.calls += b.calls;
      slot.tokens.input += b.tokens.input;
      slot.tokens.cacheHit += b.tokens.cacheHit;
      slot.tokens.cacheWrite += b.tokens.cacheWrite;
      slot.tokens.reasoning += b.tokens.reasoning;
      slot.tokens.answer += b.tokens.answer;
      slot.tokens.total +=
        b.tokens.input + b.tokens.cacheHit + b.tokens.cacheWrite + b.tokens.reasoning + b.tokens.answer;
      slot.cost += b.cost;
      const tm = toolCostByHour[b.hour];
      tm.set(b.tool, (tm.get(b.tool) || 0) + b.cost);
    }
    for (let h = 0; h < 24; h++) {
      slots[h].topTool = [...toolCostByHour[h].entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }
    return slots;
  }

  // Fallback to Hermes hourly breakdown when global hourly buckets are absent
  if (!targetDate && payload.hermes?.hourly?.length) {
    for (const h of payload.hermes.hourly) {
      if (h.hour >= 0 && h.hour <= 23) {
        slots[h.hour].calls += h.sessions;
        slots[h.hour].cost += h.cost;
        if (h.cost > 0 || h.sessions > 0) slots[h.hour].topTool = 'Hermes';
      }
    }
  }
  return slots;
}

export function computeStreak(daily: DailyPoint[], anchorDate: string | null): number {
  if (!daily.length) return 0;
  const activeDates = new Set(daily.filter(d => d.cost.total > 0 || d.tokens.total > 0).map(d => d.date));
  const start = anchorDate || daily[daily.length - 1].date;
  let streak = 0;
  let cur = start;
  while (activeDates.has(cur)) {
    streak += 1;
    cur = shiftDays(cur, -1);
  }
  return streak;
}

export function computeHeatmap(
  rows: EnrichedRecord[],
  numWeeks = 20,
  anchorDate?: string | null,
): HeatmapSummary {
  const daily = computeDailySeries(rows);
  const byDate = new Map<string, DailyPoint>(daily.map(d => [d.date, d]));
  const endDate = anchorDate || (daily.length ? daily[daily.length - 1].date : new Date().toISOString().slice(0, 10));

  const endDt = new Date(`${endDate}T00:00:00Z`);
  // Align grid end to Sunday of the week containing endDate (Monday-first week columns)
  const isoDow = (endDt.getUTCDay() + 6) % 7; // 0 = Mon .. 6 = Sun
  const totalDays = numWeeks * 7;
  const gridEnd = shiftDays(endDate, 6 - isoDow);
  const gridStart = shiftDays(gridEnd, -(totalDays - 1));

  const positiveCosts = daily
    .filter(d => d.date >= gridStart && d.date <= endDate && d.cost.total > 0)
    .map(d => d.cost.total)
    .sort((a, b) => a - b);

  const q = (p: number) =>
    positiveCosts.length ? positiveCosts[Math.min(positiveCosts.length - 1, Math.floor(p * positiveCosts.length))] : 0;
  const t1 = q(0.25);
  const t2 = q(0.5);
  const t3 = q(0.75);

  const levelFor = (cost: number, tokens: number): 0 | 1 | 2 | 3 | 4 => {
    if (cost <= 0 && tokens <= 0) return 0;
    if (cost <= 0) return 1;
    if (cost >= t3 && t3 > 0) return 4;
    if (cost >= t2 && t2 > 0) return 3;
    if (cost >= t1 && t1 > 0) return 2;
    return 1;
  };

  const weeks: HeatmapCell[][] = [];
  let activeDays = 0;
  let totalCost = 0;
  let peakDay: { date: string; cost: number } | null = null;

  for (let w = 0; w < numWeeks; w++) {
    const col: HeatmapCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const date = shiftDays(gridStart, w * 7 + dow);
      const pt = byDate.get(date);
      const cost = pt ? pt.cost.total : 0;
      const tokens = pt ? pt.tokens.total : 0;
      const calls = pt ? pt.calls : 0;
      if (date <= endDate && (cost > 0 || tokens > 0)) {
        activeDays += 1;
        totalCost += cost;
        if (!peakDay || cost > peakDay.cost) {
          peakDay = { date, cost };
        }
      }
      col.push({
        date,
        cost,
        tokens,
        calls,
        level: date > endDate ? 0 : levelFor(cost, tokens),
      });
    }
    weeks.push(col);
  }

  return {
    weeks,
    streakDays: computeStreak(daily, endDate),
    activeDays,
    dailyAvg: activeDays > 0 ? totalCost / activeDays : 0,
    peakDay,
  };
}

export function computeToolsSummary(
  rows: EnrichedRecord[],
  sourcesStatus: SourceStatus[] = [],
): ToolSummaryRow[] {
  const statusMap = new Map(sourcesStatus.map(s => [s.tool, s]));
  const byTool = new Map<string, EnrichedRecord[]>();
  for (const r of rows) {
    const list = byTool.get(r.tool);
    if (list) list.push(r);
    else byTool.set(r.tool, [r]);
  }
  const grandCost = rows.reduce((s, r) => s + r.cost.total, 0);
  const allTools = new Set<string>([...byTool.keys(), ...sourcesStatus.filter(s => s.calls > 0 || s.sessions > 0).map(s => s.tool)]);

  const out: ToolSummaryRow[] = [];
  for (const tool of allTools) {
    const list = byTool.get(tool) || [];
    const a = agg(list);
    const st = statusMap.get(tool);
    const dates = list.map(r => r.date).filter((d): d is string => Boolean(d)).sort();
    out.push({
      tool,
      billing: list[0]?.billing || st?.billing || 'api',
      cost: a.cost.total,
      costShare: grandCost > 0 ? a.cost.total / grandCost : 0,
      tokens: a.tokens.total,
      calls: a.calls,
      sessions: a.sessions,
      cacheHitRate: computeCacheHitRate(a.tokens.input, a.tokens.cacheHit),
      savings: a.savings,
      lastActivityAt: dates[dates.length - 1] || st?.lastActivityAt || null,
      warnings: st?.warnings || [],
    });
  }
  return out.sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.tool.localeCompare(b.tool));
}

export function computeOverviewPulse(rows: EnrichedRecord[], anchorDate: string | null): OverviewPulse {
  const daily = computeDailySeries(rows);
  const effectiveAnchor = anchorDate || (daily.length ? daily[daily.length - 1].date : null);
  const totals = agg(rows);
  const start7d = effectiveAnchor ? shiftDays(effectiveAnchor, -6) : null;
  const start30d = effectiveAnchor ? shiftDays(effectiveAnchor, -29) : null;

  let todayCost = 0;
  let last7dCost = 0;
  let last30dCost = 0;
  let activeDays30d = 0;

  for (const d of daily) {
    if (effectiveAnchor && d.date === effectiveAnchor) todayCost += d.cost.total;
    if (start7d && effectiveAnchor && d.date >= start7d && d.date <= effectiveAnchor) last7dCost += d.cost.total;
    if (start30d && effectiveAnchor && d.date >= start30d && d.date <= effectiveAnchor) {
      last30dCost += d.cost.total;
      if (d.cost.total > 0 || d.tokens.total > 0) activeDays30d += 1;
    }
  }

  const dailyAvg30d = activeDays30d > 0 ? last30dCost / activeDays30d : 0;
  const todayVsAvgPct = dailyAvg30d > 0 ? (todayCost - dailyAvg30d) / dailyAvg30d : null;

  return {
    anchorDate: effectiveAnchor,
    todayCost,
    last7dCost,
    last30dCost,
    totalCost: totals.cost.total,
    dailyAvg30d,
    todayVsAvgPct,
    cacheHitRate: computeCacheHitRate(totals.tokens.input, totals.tokens.cacheHit),
    cacheSaved: totals.savings,
    totalCalls: totals.calls,
    totalTokens: totals.tokens.total,
    streakDays: computeStreak(daily, effectiveAnchor),
  };
}

export interface SessionFilterOptions {
  date?: string | null;
  periodPreset?: PeriodPreset | null;
  periodMonths?: Set<string>;
  periodCtx?: PeriodContext;
  tools?: Set<string>;
  search?: string;
  sort?: 'recent' | 'cost';
}

export function filterSessions(sessions: SessionItem[], opts: SessionFilterOptions = {}): SessionItem[] {
  const q = (opts.search || '').trim().toLowerCase();
  const filtered = sessions.filter(s => {
    if (opts.date && s.date !== opts.date) return false;
    if (opts.periodPreset !== undefined && opts.periodCtx) {
      const ok = periodMatch(
        s.month,
        s.date,
        opts.periodPreset,
        opts.periodMonths || new Set(),
        opts.periodCtx,
      );
      if (!ok) return false;
    }
    if (opts.tools && opts.tools.size > 0 && !opts.tools.has(s.tool)) return false;
    if (q) {
      const hay = `${s.title} ${s.project || ''} ${s.model} ${s.tool}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (opts.sort === 'recent') {
    return [...filtered].sort((a, b) => {
      const dc = b.date.localeCompare(a.date);
      if (dc !== 0) return dc;
      const hc = (b.hour ?? -1) - (a.hour ?? -1);
      if (hc !== 0) return hc;
      return b.cost - a.cost;
    });
  }
  return [...filtered].sort((a, b) => b.cost - a.cost || b.date.localeCompare(a.date));
}
