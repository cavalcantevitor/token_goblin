import { CATS, providerOf } from './format';
import {
  agg,
  levelMatch,
  periodMatch,
  shiftDays,
  type AggResult,
  type FilterCriteria,
  type PeriodContext,
} from './metrics';
import type { EnrichedRecord, HourlyBucket, PeriodPreset, TemporalMetricKey } from './types/payload';

export interface TemporalBreakdownEntry {
  model: string;
  provider: string;
  tool: string;
  value: number;
  share: number;
  cost: number;
  calls: number;
  tokens: number;
}

export interface TemporalCell {
  weekday: number; // 0 = Mon .. 6 = Sun
  hour: number; // 0..23
  cost: number;
  calls: number;
  tokens: number;
  value: number;
  level: 0 | 1 | 2 | 3 | 4;
  topBreakdown: TemporalBreakdownEntry[];
}

export interface TemporalBin {
  key: number;
  cost: number;
  calls: number;
  tokens: number;
  value: number;
  share: number;
}

export interface TemporalWindowSummary {
  value: number;
  cost: number;
  calls: number;
  tokens: number;
  share: number;
}

export interface TemporalSummary {
  metric: TemporalMetricKey;
  matrix: TemporalCell[][];
  maxCellValue: number;
  peakCell: TemporalCell | null;
  byHour: TemporalBin[];
  byDay: TemporalBin[];
  peakHour: TemporalBin | null;
  peakDay: TemporalBin | null;
  windows: {
    workday: TemporalWindowSummary;
    offHours: TemporalWindowSummary;
    weekend: TemporalWindowSummary;
  };
  totalCalls: number;
  totalCost: number;
  totalTokens: number;
  totalValue: number;
}

/** Parse YYYY-MM-DD into a Monday-first weekday index (0 = Mon .. 6 = Sun). */
export function weekdayIndexFromDate(ymd: string): number | null {
  if (!ymd || ymd.length < 10) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return (dt.getUTCDay() + 6) % 7;
}

export function hourlyBucketTokens(bucket: HourlyBucket): number {
  let sum = 0;
  for (const c of CATS) {
    sum += bucket.tokens?.[c.key] || 0;
  }
  return sum;
}

export function filterHourlyBuckets(
  buckets: HourlyBucket[] | undefined,
  criteria: FilterCriteria,
  ctx: PeriodContext,
): HourlyBucket[] {
  if (!buckets?.length) return [];
  return buckets.filter(b => {
    const month = b.date ? b.date.slice(0, 7) : '';
    return (
      criteria.models.has(b.model) &&
      periodMatch(month, b.date, criteria.periodPreset, criteria.periodMonths, ctx) &&
      criteria.tools.has(b.tool) &&
      levelMatch(b.level, criteria.levels) &&
      criteria.billings.has(b.billing)
    );
  });
}

function metricValue(cost: number, calls: number, tokens: number, metric: TemporalMetricKey): number {
  if (metric === 'calls') return calls;
  if (metric === 'tokens') return tokens;
  return cost;
}

interface RawBreakdown {
  model: string;
  tool: string;
  cost: number;
  calls: number;
  tokens: number;
}

interface RawCell {
  cost: number;
  calls: number;
  tokens: number;
  breakdown: Map<string, RawBreakdown>;
}

export function computeTemporalSummary(
  buckets: HourlyBucket[],
  metric: TemporalMetricKey = 'cost',
): TemporalSummary {
  const rawMatrix: RawCell[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => ({
      cost: 0,
      calls: 0,
      tokens: 0,
      breakdown: new Map<string, RawBreakdown>(),
    })),
  );

  const rawByHour = Array.from({ length: 24 }, () => ({ cost: 0, calls: 0, tokens: 0 }));
  const rawByDay = Array.from({ length: 7 }, () => ({ cost: 0, calls: 0, tokens: 0 }));

  const rawWindows = {
    workday: { cost: 0, calls: 0, tokens: 0 },
    offHours: { cost: 0, calls: 0, tokens: 0 },
    weekend: { cost: 0, calls: 0, tokens: 0 },
  };

  let totalCost = 0;
  let totalCalls = 0;
  let totalTokens = 0;

  for (const b of buckets) {
    const weekday = weekdayIndexFromDate(b.date);
    const hour = b.hour;
    if (weekday === null || !Number.isInteger(hour) || hour < 0 || hour > 23) continue;

    const cost = b.cost || 0;
    const calls = b.calls || 0;
    const tokens = hourlyBucketTokens(b);

    totalCost += cost;
    totalCalls += calls;
    totalTokens += tokens;

    const cell = rawMatrix[weekday][hour];
    cell.cost += cost;
    cell.calls += calls;
    cell.tokens += tokens;

    const bdKey = `${b.model}\0${b.tool}`;
    const existing = cell.breakdown.get(bdKey);
    if (existing) {
      existing.cost += cost;
      existing.calls += calls;
      existing.tokens += tokens;
    } else {
      cell.breakdown.set(bdKey, {
        model: b.model,
        tool: b.tool,
        cost,
        calls,
        tokens,
      });
    }

    rawByHour[hour].cost += cost;
    rawByHour[hour].calls += calls;
    rawByHour[hour].tokens += tokens;

    rawByDay[weekday].cost += cost;
    rawByDay[weekday].calls += calls;
    rawByDay[weekday].tokens += tokens;

    const win = weekday >= 5 ? rawWindows.weekend : hour >= 9 && hour <= 18 ? rawWindows.workday : rawWindows.offHours;
    win.cost += cost;
    win.calls += calls;
    win.tokens += tokens;
  }

  let maxCellValue = 0;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const c = rawMatrix[d][h];
      const v = metricValue(c.cost, c.calls, c.tokens, metric);
      if (v > maxCellValue) maxCellValue = v;
    }
  }

  let peakCell: TemporalCell | null = null;
  const matrix: TemporalCell[][] = Array.from({ length: 7 }, (_, weekday) =>
    Array.from({ length: 24 }, (_, hour) => {
      const raw = rawMatrix[weekday][hour];
      const value = metricValue(raw.cost, raw.calls, raw.tokens, metric);
      const level: 0 | 1 | 2 | 3 | 4 =
        value <= 0 || maxCellValue <= 0
          ? 0
          : (Math.min(4, Math.max(1, Math.ceil((value / maxCellValue) * 4))) as 1 | 2 | 3 | 4);

      const topBreakdown: TemporalBreakdownEntry[] = [...raw.breakdown.values()]
        .map(entry => {
          const ev = metricValue(entry.cost, entry.calls, entry.tokens, metric);
          return {
            model: entry.model,
            provider: providerOf(entry.model),
            tool: entry.tool,
            value: ev,
            share: value > 0 ? ev / value : 0,
            cost: entry.cost,
            calls: entry.calls,
            tokens: entry.tokens,
          };
        })
        .sort((a, b) => b.value - a.value || b.cost - a.cost || b.calls - a.calls || a.model.localeCompare(b.model))
        .slice(0, 3);

      const cell: TemporalCell = {
        weekday,
        hour,
        cost: raw.cost,
        calls: raw.calls,
        tokens: raw.tokens,
        value,
        level,
        topBreakdown,
      };

      if (
        value > 0 &&
        (!peakCell ||
          value > peakCell.value ||
          (value === peakCell.value && (raw.cost > peakCell.cost || (raw.cost === peakCell.cost && raw.calls > peakCell.calls))))
      ) {
        peakCell = cell;
      }

      return cell;
    }),
  );

  const totalValue = metricValue(totalCost, totalCalls, totalTokens, metric);

  const byHour: TemporalBin[] = rawByHour.map((r, hour) => {
    const value = metricValue(r.cost, r.calls, r.tokens, metric);
    return {
      key: hour,
      cost: r.cost,
      calls: r.calls,
      tokens: r.tokens,
      value,
      share: totalValue > 0 ? value / totalValue : 0,
    };
  });

  const byDay: TemporalBin[] = rawByDay.map((r, weekday) => {
    const value = metricValue(r.cost, r.calls, r.tokens, metric);
    return {
      key: weekday,
      cost: r.cost,
      calls: r.calls,
      tokens: r.tokens,
      value,
      share: totalValue > 0 ? value / totalValue : 0,
    };
  });

  const pickPeak = (bins: TemporalBin[]): TemporalBin | null => {
    let best: TemporalBin | null = null;
    for (const bin of bins) {
      if (
        bin.value > 0 &&
        (!best || bin.value > best.value || (bin.value === best.value && bin.calls > best.calls))
      ) {
        best = bin;
      }
    }
    return best;
  };

  const toWindow = (w: { cost: number; calls: number; tokens: number }): TemporalWindowSummary => {
    const value = metricValue(w.cost, w.calls, w.tokens, metric);
    return {
      value,
      cost: w.cost,
      calls: w.calls,
      tokens: w.tokens,
      share: totalValue > 0 ? value / totalValue : 0,
    };
  };

  return {
    metric,
    matrix,
    maxCellValue,
    peakCell,
    byHour,
    byDay,
    peakHour: pickPeak(byHour),
    peakDay: pickPeak(byDay),
    windows: {
      workday: toWindow(rawWindows.workday),
      offHours: toWindow(rawWindows.offHours),
      weekend: toWindow(rawWindows.weekend),
    },
    totalCalls,
    totalCost,
    totalTokens,
    totalValue,
  };
}

export interface DailyTrendPoint {
  date: string;
  dayNum: number;
  isFuture: boolean;
  a: AggResult;
  per1m: number;
}

export interface DailyTrendSeries {
  points: DailyTrendPoint[];
  windowKind: 'month' | 'today' | '7d' | '30d';
  targetMonth?: string;
  peakDay: DailyTrendPoint | null;
  dailyAvgCost: number;
  remainingDays: number;
}

export interface MonthlyPace {
  projected: number;
  elapsedDays: number;
  daysInMonth: number;
  month: string;
}

function daysInUtcMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function computeDailyTrendSeries(
  rows: EnrichedRecord[],
  opts: {
    singleMonth: string | null;
    periodPreset: PeriodPreset | null;
    anchorDate: string | null;
    nowDate?: string;
  },
): DailyTrendSeries {
  const byDate = new Map<string, EnrichedRecord[]>();
  for (const r of rows) {
    if (!r.date) continue;
    const list = byDate.get(r.date);
    if (list) list.push(r);
    else byDate.set(r.date, [r]);
  }

  let dates: string[] = [];
  let windowKind: DailyTrendSeries['windowKind'] = '30d';
  let targetMonth: string | undefined;
  let remainingDays = 0;
  const refDate = opts.nowDate || opts.anchorDate || '';

  if (opts.singleMonth) {
    windowKind = 'month';
    targetMonth = opts.singleMonth;
    const totalDays = daysInUtcMonth(opts.singleMonth);
    dates = Array.from({ length: totalDays }, (_, i) => `${opts.singleMonth}-${String(i + 1).padStart(2, '0')}`);
    if (refDate && refDate.slice(0, 7) === opts.singleMonth) {
      const refDay = Number(refDate.slice(8, 10)) || totalDays;
      remainingDays = Math.max(0, totalDays - refDay);
    }
  } else if (opts.anchorDate) {
    const span =
      opts.periodPreset === 'today' ? 1 : opts.periodPreset === '7d' ? 7 : 30;
    windowKind = opts.periodPreset === 'today' ? 'today' : opts.periodPreset === '7d' ? '7d' : '30d';
    dates = Array.from({ length: span }, (_, i) => shiftDays(opts.anchorDate!, -(span - 1 - i)));
  }

  const points: DailyTrendPoint[] = dates.map(date => {
    const isFuture = Boolean(targetMonth && refDate && refDate.slice(0, 7) === targetMonth && date > refDate);
    const a = agg(byDate.get(date) || []);
    const per1m = a.tokens.total ? a.cost.total / (a.tokens.total / 1e6) : 0;
    return {
      date,
      dayNum: Number(date.slice(8, 10)) || 0,
      isFuture,
      a,
      per1m,
    };
  });

  let peakDay: DailyTrendPoint | null = null;
  let elapsedCost = 0;
  let elapsedCount = 0;
  for (const pt of points) {
    if (!pt.isFuture) {
      elapsedCost += pt.a.cost.total;
      elapsedCount += 1;
    }
    if (pt.a.cost.total > 0 && (!peakDay || pt.a.cost.total > peakDay.a.cost.total)) {
      peakDay = pt;
    }
  }

  return {
    points,
    windowKind,
    targetMonth,
    peakDay,
    dailyAvgCost: elapsedCount > 0 ? elapsedCost / elapsedCount : 0,
    remainingDays,
  };
}

export function computeMonthlyPace(
  totalSpend: number,
  singleMonth: string | null,
  periodPreset: PeriodPreset | null,
  nowDate: string,
): MonthlyPace | null {
  if (!(totalSpend > 0) || !nowDate || nowDate.length < 10) return null;
  const nowMonth = nowDate.slice(0, 7);
  if (periodPreset !== null || singleMonth !== nowMonth) return null;
  const elapsedDays = Number(nowDate.slice(8, 10));
  const daysInMonth = daysInUtcMonth(nowMonth);
  if (!Number.isInteger(elapsedDays) || elapsedDays < 2 || elapsedDays >= daysInMonth) return null;
  return {
    projected: (totalSpend / elapsedDays) * daysInMonth,
    elapsedDays,
    daysInMonth,
    month: nowMonth,
  };
}
