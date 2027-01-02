import { describe, expect, it } from 'vitest';
import {
  LEVEL_FILTER_KEYS,
  agg,
  collapseBy,
  computeReasoningGroups,
  computeReasoningMatrix,
  enrichRecords,
  filterRecords,
  repriceTokens,
  resolveCtxBuckets,
} from '../../src/core/metrics';
import { ctxBucket } from '../../packages/core/src/pricing';
import type { ModelPricing, UsageRecord } from '../../src/types/payload';

const PRICING_GPT: ModelPricing = {
  input: 2.5,
  cache_read: 0.25,
  cache_write: 0,
  output: 15,
  long_threshold: 200_000,
};

const PRICING_FLASH: ModelPricing = {
  input: 0.5,
  cache_read: 0.05,
  cache_write: 0,
  output: 3,
  long_threshold: 200_000,
};

const SAMPLE_RECORDS: UsageRecord[] = [
  {
    tool: 'Codex',
    model: 'gpt-5.4',
    level: 'medium',
    date: '2026-11-10',
    month: '2026-11',
    billing: 'subscription',
    calls: 100,
    sessions: 10,
    tokens: {
      input: 1_000_000,
      cacheHit: 9_000_000,
      cacheWrite: 0,
      reasoning: 100_000,
      answer: 400_000,
    },
    pricing: PRICING_GPT,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 80, '50k-150k': 20, '150k-200k': 0, '>200k': 0 },
  },
  {
    tool: 'Codex',
    model: 'gpt-5.4',
    level: 'high',
    date: '2026-11-28',
    month: '2026-11',
    billing: 'subscription',
    calls: 50,
    sessions: 5,
    tokens: {
      input: 1_000_000,
      cacheHit: 4_000_000,
      cacheWrite: 0,
      reasoning: 400_000,
      answer: 200_000,
    },
    pricing: PRICING_GPT,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 40, '50k-150k': 10, '150k-200k': 0, '>200k': 0 },
  },
  {
    tool: 'Hermes',
    model: 'gemini-3-flash',
    level: 'default',
    date: '2026-12-18',
    month: '2026-12',
    billing: 'api',
    calls: 200,
    sessions: 20,
    tokens: {
      input: 2_000_000,
      cacheHit: 8_000_000,
      cacheWrite: 0,
      reasoning: 50_000,
      answer: 150_000,
    },
    pricing: PRICING_FLASH,
    longCalls: 0,
    longExtraCost: 0,
    ctxBuckets: { '<50k': 200, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
  },
];

describe('core/metrics', () => {
  it('enriches records with exact cost breakdown and cache savings', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const r0 = rows[0];
    // input: 1M * 2.5 = 2.5
    // cacheHit: 9M * 0.25 = 2.25
    // reasoning: 0.1M * 15 = 1.5
    // answer: 0.4M * 15 = 6.0
    // total = 12.25
    expect(r0.cost.input).toBeCloseTo(2.5, 6);
    expect(r0.cost.cacheHit).toBeCloseTo(2.25, 6);
    expect(r0.cost.reasoning).toBeCloseTo(1.5, 6);
    expect(r0.cost.answer).toBeCloseTo(6.0, 6);
    expect(r0.cost.total).toBeCloseTo(12.25, 6);
    // cache savings: 9M * (2.5 - 0.25) = 20.25
    expect(r0.savings).toBeCloseTo(20.25, 6);
    expect(r0.tokens.total).toBe(10_500_000);
  });

  it('filters records by multi-select harness, period presets (30d/90d/ytd), months, levels, and billing', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const allModels = new Set(['gpt-5.4', 'gemini-3-flash']);
    const allTools = new Set(['Codex', 'Hermes']);
    const allLevels = new Set<string>(LEVEL_FILTER_KEYS);
    const allBillings = new Set(['subscription', 'api']);
    const ctx = { allMonths: ['2026-11', '2026-12'], anchorDate: '2026-12-18' };

    // Exact month + harness + billing
    const filtered = filterRecords(
      rows,
      {
        models: allModels,
        periodPreset: null,
        periodMonths: new Set(['2026-11']),
        tools: new Set(['Codex']),
        levels: allLevels,
        billings: new Set(['subscription']),
      },
      ctx,
    );
    expect(filtered).toHaveLength(2);

    // Rolling 30 days from 2026-12-18 includes 2026-11-28 and 2026-12-18, excludes 2026-11-10!
    const last30 = filterRecords(
      rows,
      {
        models: allModels,
        periodPreset: '30d',
        periodMonths: new Set(),
        tools: allTools,
        levels: allLevels,
        billings: allBillings,
      },
      ctx,
    );
    expect(last30).toHaveLength(2);
    expect(last30.map(r => r.date)).toEqual(['2026-11-28', '2026-12-18']);

    // Multi-select levels (high + other)
    const multiLevel = filterRecords(
      rows,
      {
        models: allModels,
        periodPreset: 'all',
        periodMonths: new Set(),
        tools: allTools,
        levels: new Set(['high', 'other']),
        billings: allBillings,
      },
      ctx,
    );
    expect(multiLevel).toHaveLength(2);

    // Direct API only
    const apiOnly = filterRecords(
      rows,
      {
        models: allModels,
        periodPreset: 'all',
        periodMonths: new Set(),
        tools: allTools,
        levels: allLevels,
        billings: new Set(['api']),
      },
      ctx,
    );
    expect(apiOnly).toHaveLength(1);
    expect(apiOnly[0].tool).toBe('Hermes');
  });

  it('adds stored long-context extra to the total without changing category costs', () => {
    const record: UsageRecord = {
      ...SAMPLE_RECORDS[0],
      longCalls: 1,
      longExtraCost: 1.25,
    };
    const [row] = enrichRecords([record]);
    const base =
      (record.tokens.input * record.pricing.input +
        record.tokens.cacheHit * record.pricing.cache_read +
        record.tokens.cacheWrite * record.pricing.cache_write +
        (record.tokens.reasoning + record.tokens.answer) * record.pricing.output) /
      1e6;
    expect(row.cost.input).toBeCloseTo((record.tokens.input * record.pricing.input) / 1e6, 6);
    expect(row.cost.total).toBeCloseTo(base + 1.25, 6);
    expect(agg([row]).cost.total).toBeCloseTo(base + 1.25, 6);
    expect(agg([row]).longExtraCost).toBeCloseTo(1.25, 6);
  });

  it('aggregates totals and collapses by key accurately without double counting', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const pricingMap = { 'gpt-5.4': PRICING_GPT, 'gemini-3-flash': PRICING_FLASH };
    const totals = agg(rows);
    const collapsed = collapseBy(rows, r => r.model, 'm:', pricingMap);
    expect(collapsed).toHaveLength(2);
    const sumCollapsed = collapsed.reduce((s, r) => s + r.cost.total, 0);
    expect(sumCollapsed).toBeCloseTo(totals.cost.total, 6);
    expect(totals.calls).toBe(350);
  });

  it('reprices tokens onto a target model pricing', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const repriced = repriceTokens(rows[0].tokens, PRICING_FLASH);
    // 1M*0.5 + 9M*0.05 + 0.5M*3 = 0.5 + 0.45 + 1.5 = 2.45
    expect(repriced).toBeCloseTo(2.45, 6);
  });

  it('computes reasoning escalation matrix pairs and ordered tier groups for multi-level models', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const pricingMap = { 'gpt-5.4': PRICING_GPT, 'gemini-3-flash': PRICING_FLASH };
    const variants = collapseBy(rows, r => `${r.model}|${r.level}`, 'v:', pricingMap);
    const groups = computeReasoningGroups(variants);
    expect(groups).toHaveLength(1);
    expect(groups[0].model).toBe('gpt-5.4');
    expect(groups[0].tiers.map(x => x.level)).toEqual(['medium', 'high']);

    const matrix = computeReasoningMatrix(variants);
    expect(matrix).toHaveLength(1);
    expect(matrix[0].model).toBe('gpt-5.4');
    expect(matrix[0].base.level).toBe('medium');
    expect(matrix[0].top.level).toBe('high');
    expect(matrix[0].topPerCall).toBeGreaterThan(matrix[0].basePerCall);
    expect(matrix[0].deltaPct).toBeGreaterThan(0);
  });

  it('classifies prompt sizes into granular >200k context buckets and resolves adaptive/legacy views', () => {
    expect(ctxBucket(49_999)).toBe('<50k');
    expect(ctxBucket(149_999)).toBe('50k-150k');
    expect(ctxBucket(199_999)).toBe('150k-200k');
    expect(ctxBucket(250_000)).toBe('200k-300k');
    expect(ctxBucket(450_000)).toBe('300k-500k');
    expect(ctxBucket(850_000)).toBe('500k-1M');
    expect(ctxBucket(1_050_000)).toBe('>1M');

    const withoutOver1M = resolveCtxBuckets({
      '<50k': 10,
      '50k-150k': 20,
      '150k-200k': 5,
      '200k-300k': 12,
      '300k-500k': 4,
      '500k-1M': 2,
      '>1M': 0,
    });
    expect(withoutOver1M.buckets.map(b => b.k)).toEqual([
      '<50k',
      '50k-150k',
      '150k-200k',
      '200k-300k',
      '300k-500k',
      '500k-1M',
    ]);
    expect(withoutOver1M.over200).toBe(18);

    const withOver1M = resolveCtxBuckets({
      '<50k': 10,
      '50k-150k': 20,
      '150k-200k': 5,
      '200k-300k': 12,
      '300k-500k': 4,
      '500k-1M': 2,
      '>1M': 3,
    });
    expect(withOver1M.buckets.map(b => b.k)).toContain('>1M');
    expect(withOver1M.over200).toBe(21);

    const legacy = resolveCtxBuckets({
      '<50k': 10,
      '50k-150k': 20,
      '150k-200k': 5,
      '>200k': 9,
    });
    expect(legacy.buckets.map(b => b.k)).toEqual(['<50k', '50k-150k', '150k-200k', '>200k']);
    expect(legacy.over200).toBe(9);
  });
});
