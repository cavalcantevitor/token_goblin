import { describe, expect, it } from 'vitest';
import {
  computeDailyTrendSeries,
  computeMonthlyPace,
  computeTemporalSummary,
  filterHourlyBuckets,
  weekdayIndexFromDate,
} from '../../packages/core/src/temporal';
import { collapseByHarness, enrichRecords } from '../../packages/core/src/metrics';
import type { HourlyBucket, UsageRecord } from '../../packages/core/src/types/payload';
import type { FilterCriteria, PeriodContext } from '../../packages/core/src/metrics';

function makeBucket(overrides: Partial<HourlyBucket> = {}): HourlyBucket {
  return {
    date: '2026-12-16', // Wednesday -> weekday 2
    hour: 14,
    tool: 'Claude Code',
    model: 'claude-opus-4-6',
    level: 'high',
    billing: 'api',
    calls: 5,
    tokens: {
      input: 1000,
      cacheHit: 5000,
      cacheWrite: 0,
      reasoning: 500,
      answer: 500,
    },
    cost: 2.5,
    ...overrides,
  };
}

describe('temporal analytics', () => {
  it('maps YYYY-MM-DD dates to Monday-first weekday indices', () => {
    expect(weekdayIndexFromDate('2026-12-14')).toBe(0); // Mon
    expect(weekdayIndexFromDate('2026-12-16')).toBe(2); // Wed
    expect(weekdayIndexFromDate('2026-12-19')).toBe(5); // Sat
    expect(weekdayIndexFromDate('2026-12-20')).toBe(6); // Sun
    expect(weekdayIndexFromDate('2026-02-30')).toBeNull();
    expect(weekdayIndexFromDate('invalid')).toBeNull();
  });

  it('filters hourly buckets using global sidebar criteria', () => {
    const buckets: HourlyBucket[] = [
      makeBucket({ date: '2026-12-16', model: 'claude-opus-4-6', tool: 'Claude Code', level: 'high', billing: 'api' }),
      makeBucket({ date: '2026-11-10', model: 'gpt-5.4', tool: 'Codex', level: 'low', billing: 'subscription' }),
      makeBucket({ date: '2026-12-18', model: 'gemini-3.8-flash', tool: 'Antigravity', level: 'default', billing: 'subscription' }),
    ];
    const ctx: PeriodContext = { allMonths: ['2026-11', '2026-12'], anchorDate: '2026-12-18' };
    const criteria: FilterCriteria = {
      models: new Set(['claude-opus-4-6', 'gemini-3.8-flash']),
      periodPreset: '7d',
      periodMonths: new Set(['2026-11', '2026-12']),
      tools: new Set(['Claude Code', 'Antigravity']),
      levels: new Set(['high', 'other']),
      billings: new Set(['api', 'subscription']),
    };

    const out = filterHourlyBuckets(buckets, criteria, ctx);
    expect(out).toHaveLength(2);
    expect(out.map(b => b.model)).toEqual(['claude-opus-4-6', 'gemini-3.8-flash']);
  });

  it('computes 7x24 matrix, top breakdown, peak cell, and work windows', () => {
    const buckets: HourlyBucket[] = [
      // Wed 14h (workday) — 2 entries in same cell
      makeBucket({ date: '2026-12-16', hour: 14, model: 'claude-opus-4-6', tool: 'Claude Code', cost: 10, calls: 20 }),
      makeBucket({ date: '2026-12-16', hour: 14, model: 'gpt-5.4', tool: 'Codex', cost: 5, calls: 10 }),
      // Wed 21h (off-hours) — single peak cell
      makeBucket({ date: '2026-12-16', hour: 21, model: 'gemini-4-neon', tool: 'Antigravity', cost: 25, calls: 40 }),
      // Sat 11h (weekend)
      makeBucket({ date: '2026-12-19', hour: 11, model: 'gpt-5.4', tool: 'Codex', cost: 10, calls: 15 }),
    ];

    const summary = computeTemporalSummary(buckets, 'cost');
    expect(summary.totalCost).toBeCloseTo(50, 6);
    expect(summary.totalCalls).toBe(85);
    expect(summary.peakCell?.weekday).toBe(2);
    expect(summary.peakCell?.hour).toBe(21);
    expect(summary.peakCell?.value).toBeCloseTo(25, 6);
    expect(summary.peakCell?.level).toBe(4);

    const wed14 = summary.matrix[2][14];
    expect(wed14.cost).toBeCloseTo(15, 6);
    expect(wed14.calls).toBe(30);
    expect(wed14.topBreakdown).toHaveLength(2);
    expect(wed14.topBreakdown[0].model).toBe('claude-opus-4-6');
    expect(wed14.topBreakdown[0].provider).toBe('Anthropic');
    expect(wed14.topBreakdown[0].share).toBeCloseTo(10 / 15, 5);

    expect(summary.peakHour?.key).toBe(21);
    expect(summary.peakDay?.key).toBe(2); // Wed has 40 vs Sat 10

    expect(summary.windows.workday.cost).toBeCloseTo(15, 6);
    expect(summary.windows.workday.share).toBeCloseTo(15 / 50, 5);
    expect(summary.windows.offHours.cost).toBeCloseTo(25, 6);
    expect(summary.windows.offHours.share).toBeCloseTo(25 / 50, 5);
    expect(summary.windows.weekend.cost).toBeCloseTo(10, 6);
    expect(summary.windows.weekend.share).toBeCloseTo(10 / 50, 5);
  });

  it('switches metric cleanly between cost, calls, and tokens and handles empty buckets', () => {
    const empty = computeTemporalSummary([], 'calls');
    expect(empty.peakCell).toBeNull();
    expect(empty.peakHour).toBeNull();
    expect(empty.peakDay).toBeNull();
    expect(empty.totalCalls).toBe(0);

    const buckets: HourlyBucket[] = [
      makeBucket({ date: '2026-12-14', hour: 10, cost: 1, calls: 50, tokens: { input: 100, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 100 } }),
      makeBucket({ date: '2026-12-15', hour: 16, cost: 20, calls: 2, tokens: { input: 10000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 5000 } }),
    ];

    const byCalls = computeTemporalSummary(buckets, 'calls');
    expect(byCalls.peakCell?.weekday).toBe(0);
    expect(byCalls.peakCell?.hour).toBe(10);
    expect(byCalls.peakCell?.value).toBe(50);

    const byTokens = computeTemporalSummary(buckets, 'tokens');
    expect(byTokens.peakCell?.weekday).toBe(1);
    expect(byTokens.peakCell?.hour).toBe(16);
    expect(byTokens.peakCell?.value).toBe(15000);
  });

  it('computes daily trend series for a single month with future placeholders and 7d/30d windows', () => {
    const pricing = { input: 2, output: 10, cache_read: 0.2, cache_write: 2, long_threshold: 0 };
    const raw: UsageRecord[] = [
      {
        date: '2026-12-05',
        month: '2026-12',
        model: 'gpt-5.4',
        level: 'high',
        tool: 'Codex',
        billing: 'api',
        calls: 4,
        sessions: 1,
        longCalls: 0,
        longExtraCost: 0,
        ctxBuckets: {},
        tokens: { input: 500_000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 100_000 },
        pricing,
      },
      {
        date: '2026-12-10',
        month: '2026-12',
        model: 'gpt-5.4',
        level: 'high',
        tool: 'Codex',
        billing: 'api',
        calls: 8,
        sessions: 2,
        longCalls: 0,
        longExtraCost: 0,
        ctxBuckets: {},
        tokens: { input: 1_000_000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 200_000 },
        pricing,
      },
    ];
    const enriched = enrichRecords(raw);
    const monthSeries = computeDailyTrendSeries(enriched, {
      singleMonth: '2026-12',
      periodPreset: null,
      anchorDate: '2026-12-10',
      nowDate: '2026-12-10',
    });
    expect(monthSeries.points).toHaveLength(31);
    expect(monthSeries.remainingDays).toBe(21);
    expect(monthSeries.points[9].isFuture).toBe(false);
    expect(monthSeries.points[10].isFuture).toBe(true);
    expect(monthSeries.peakDay?.date).toBe('2026-12-10');

    const weekSeries = computeDailyTrendSeries(enriched, {
      singleMonth: null,
      periodPreset: '7d',
      anchorDate: '2026-12-10',
      nowDate: '2026-12-10',
    });
    expect(weekSeries.points).toHaveLength(7);
    expect(weekSeries.points[0].date).toBe('2026-12-04');
    expect(weekSeries.points[6].date).toBe('2026-12-10');
  });

  it('computes monthly pace strictly for the current in-progress calendar month', () => {
    const pace = computeMonthlyPace(100, '2027-01', null, '2027-01-10');
    expect(pace).not.toBeNull();
    expect(pace?.projected).toBeCloseTo(310, 5);
    expect(pace?.elapsedDays).toBe(10);
    expect(pace?.daysInMonth).toBe(31);

    // Day 1 -> suppressed
    expect(computeMonthlyPace(100, '2027-01', null, '2027-01-01')).toBeNull();
    // Last day of month -> suppressed
    expect(computeMonthlyPace(100, '2027-01', null, '2027-01-31')).toBeNull();
    // Closed past month -> suppressed
    expect(computeMonthlyPace(100, '2026-12', null, '2027-01-10')).toBeNull();
    // All periods preset -> suppressed
    expect(computeMonthlyPace(100, null, 'all', '2027-01-10')).toBeNull();
  });

  it('collapses records by harness with models and billings metadata', () => {
    const pricing = { input: 2, output: 10, cache_read: 0.2, cache_write: 2, long_threshold: 0 };
    const enriched = enrichRecords([
      {
        date: '2026-12-10',
        month: '2026-12',
        model: 'claude-opus-4-6',
        level: 'high',
        tool: 'Claude Code',
        billing: 'subscription',
        calls: 3,
        sessions: 2,
        longCalls: 0,
        longExtraCost: 0,
        ctxBuckets: {},
        tokens: { input: 100_000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 50_000 },
        pricing,
      },
      {
        date: '2026-12-11',
        month: '2026-12',
        model: 'claude-sonnet-4-6',
        level: 'default',
        tool: 'Claude Code',
        billing: 'subscription',
        calls: 2,
        sessions: 1,
        longCalls: 0,
        longExtraCost: 0,
        ctxBuckets: {},
        tokens: { input: 100_000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 50_000 },
        pricing,
      },
    ]);
    const rows = collapseByHarness(enriched, { 'claude-opus-4-6': pricing });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('tool:Claude Code');
    expect(rows[0].models).toEqual(['claude-opus-4-6', 'claude-sonnet-4-6']);
    expect(rows[0].billings).toEqual(['subscription']);
    expect(rows[0].sessions).toBe(3);
  });
});
