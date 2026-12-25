import { describe, expect, it } from 'vitest';
import {
  agg,
  collapseBy,
  computeReasoningMatrix,
  enrichRecords,
  filterRecords,
  repriceTokens,
} from '../../src/core/metrics';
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

  it('filters records by tool, period, level, billing, and models without mutation', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const allModels = new Set(['gpt-5.4', 'gemini-3-flash']);
    const allMonths = ['2026-11', '2026-12'];

    const filtered = filterRecords(
      rows,
      { models: allModels, period: '2026-11', tool: 'Codex', level: 'all', billing: 'subscription' },
      allMonths,
    );
    expect(filtered).toHaveLength(2);

    const apiOnly = filterRecords(
      rows,
      { models: allModels, period: 'all', tool: 'all', level: 'all', billing: 'api' },
      allMonths,
    );
    expect(apiOnly).toHaveLength(1);
    expect(apiOnly[0].tool).toBe('Hermes');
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

  it('computes reasoning escalation matrix pairs for models with multiple reasoning levels', () => {
    const rows = enrichRecords(SAMPLE_RECORDS);
    const pricingMap = { 'gpt-5.4': PRICING_GPT, 'gemini-3-flash': PRICING_FLASH };
    const variants = collapseBy(rows, r => `${r.model}|${r.level}`, 'v:', pricingMap);
    const matrix = computeReasoningMatrix(variants);
    expect(matrix).toHaveLength(1);
    expect(matrix[0].model).toBe('gpt-5.4');
    expect(matrix[0].base.level).toBe('medium');
    expect(matrix[0].top.level).toBe('high');
    expect(matrix[0].topPerCall).toBeGreaterThan(matrix[0].basePerCall);
    expect(matrix[0].deltaPct).toBeGreaterThan(0);
  });
});
