import { describe, expect, it } from 'vitest';
import {
  computeDailySeries,
  computeHeatmap,
  computeHourlySeries,
  computeOverviewPulse,
  computeToolsSummary,
  filterSessions,
} from '@token-goblin/core/analytics';
import { enrichRecords, periodMatch } from '@token-goblin/core/metrics';
import {
  createEmptyHermesAudit,
  type ModelPricing,
  type SessionItem,
  type TokenGoblinPayload,
  type UsageRecord,
} from '@token-goblin/core/types';

const PRICING: ModelPricing = {
  input: 3,
  cache_read: 0.3,
  cache_write: 3.75,
  output: 15,
  long_threshold: 200_000,
};

const RECORDS: UsageRecord[] = [
  {
    date: '2026-04-16',
    month: '2026-04',
    model: 'claude-sonnet-4-6',
    level: 'default',
    tool: 'Claude Code',
    billing: 'subscription',
    calls: 20,
    sessions: 2,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 20, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
    tokens: { input: 500_000, cacheHit: 4_500_000, cacheWrite: 0, reasoning: 0, answer: 100_000 },
    pricing: PRICING,
  },
  {
    date: '2026-04-17',
    month: '2026-04',
    model: 'gpt-5.4',
    level: 'high',
    tool: 'Codex',
    billing: 'subscription',
    calls: 15,
    sessions: 1,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 15, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
    tokens: { input: 1_000_000, cacheHit: 4_000_000, cacheWrite: 0, reasoning: 200_000, answer: 100_000 },
    pricing: PRICING,
  },
  {
    date: '2026-04-18',
    month: '2026-04',
    model: 'claude-sonnet-4-6',
    level: 'default',
    tool: 'Claude Code',
    billing: 'subscription',
    calls: 30,
    sessions: 3,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 30, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
    tokens: { input: 2_000_000, cacheHit: 8_000_000, cacheWrite: 0, reasoning: 0, answer: 200_000 },
    pricing: PRICING,
  },
];

describe('core/analytics', () => {
  it('supports today and 7d period presets accurately', () => {
    const ctx = { allMonths: ['2026-04'], anchorDate: '2026-04-18' };
    expect(periodMatch('2026-04', '2026-04-18', 'today', new Set(), ctx)).toBe(true);
    expect(periodMatch('2026-04', '2026-04-17', 'today', new Set(), ctx)).toBe(false);
    expect(periodMatch('2026-04', '2026-04-12', '7d', new Set(), ctx)).toBe(true);
    expect(periodMatch('2026-04', '2026-04-11', '7d', new Set(), ctx)).toBe(false);
  });

  it('computes daily series, streak, heatmap, overview pulse, and tools summary', () => {
    const rows = enrichRecords(RECORDS);
    const daily = computeDailySeries(rows);
    expect(daily).toHaveLength(3);
    expect(daily[2].date).toBe('2026-04-18');
    expect(daily[2].topTool).toBe('Claude Code');

    const pulse = computeOverviewPulse(rows, '2026-04-18');
    expect(pulse.streakDays).toBe(3);
    expect(pulse.todayCost).toBeCloseTo(daily[2].cost.total, 6);
    expect(pulse.last7dCost).toBeCloseTo(pulse.totalCost, 6);
    expect(pulse.cacheHitRate).toBeGreaterThan(0.8);

    const hm = computeHeatmap(rows, 4, '2026-04-18');
    expect(hm.weeks).toHaveLength(4);
    expect(hm.activeDays).toBe(3);
    expect(hm.streakDays).toBe(3);
    expect(hm.peakDay?.date).toBe('2026-04-18');

    const tools = computeToolsSummary(rows, []);
    expect(tools.map(t => t.tool)).toEqual(['Claude Code', 'Codex']);
    expect(tools[0].costShare + tools[1].costShare).toBeCloseTo(1, 6);
  });

  it('computes 24h hourly series from payload.hourly buckets', () => {
    const payload: TokenGoblinPayload = {
      schemaVersion: 2,
      generatedAt: '2026-04-18 20:00 UTC',
      sourcesStatus: [],
      records: RECORDS,
      sessions: [],
      hourly: [
        {
          date: '2026-04-18',
          hour: 14,
          tool: 'Claude Code',
          model: 'claude-sonnet-4-6',
          level: 'default',
          billing: 'subscription',
          calls: 12,
          tokens: { input: 100_000, cacheHit: 900_000, cacheWrite: 0, reasoning: 0, answer: 20_000 },
          cost: 2.5,
        },
      ],
      hermes: createEmptyHermesAudit(),
      pricing: { 'claude-sonnet-4-6': PRICING },
    };
    const slots = computeHourlySeries(payload, '2026-04-18');
    expect(slots).toHaveLength(24);
    expect(slots[14].calls).toBe(12);
    expect(slots[14].topTool).toBe('Claude Code');
    expect(slots[14].cost).toBeCloseTo(2.5, 6);
  });

  it('filters and sorts sessions by date, search query, and recency', () => {
    const sessions: SessionItem[] = [
      {
        id: 's1',
        title: 'old-expensive',
        project: 'legacy',
        date: '2026-04-10',
        month: '2026-04',
        hour: 9,
        tool: 'Codex',
        billing: 'subscription',
        model: 'gpt-5.4',
        level: 'high',
        calls: 50,
        maxPrompt: 120_000,
        tokens: 2_000_000,
        input: 500_000,
        cacheHit: 1_400_000,
        reasoning: 50_000,
        answer: 50_000,
        cost: 25,
        longExtraCost: 0,
      },
      {
        id: 's2',
        title: 'token_goblin',
        project: 'token_goblin',
        date: '2026-04-18',
        month: '2026-04',
        hour: 19,
        tool: 'Claude Code',
        billing: 'subscription',
        model: 'claude-sonnet-4-6',
        level: 'default',
        calls: 12,
        maxPrompt: 80_000,
        tokens: 500_000,
        input: 100_000,
        cacheHit: 380_000,
        reasoning: 0,
        answer: 20_000,
        cost: 3.2,
        longExtraCost: 0,
      },
    ];

    const recent = filterSessions(sessions, { sort: 'recent' });
    expect(recent[0].id).toBe('s2');
    const byProject = filterSessions(sessions, { search: 'goblin' });
    expect(byProject).toHaveLength(1);
    expect(byProject[0].id).toBe('s2');
  });
});
