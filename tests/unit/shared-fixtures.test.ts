import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tryParseJsonlSession } from '@token-goblin/core/importers';
import { importUsageText } from '@token-goblin/core/importers';
import { callCost, tsToMonthDateHour, ZERO_PRICING } from '@token-goblin/core/pricing';
import type { ModelPricing, TokenBreakdown, UsageRecord } from '@token-goblin/core/types';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/shared');

function load<T>(rel: string): T {
  return JSON.parse(readFileSync(path.join(FIXTURES, rel), 'utf8')) as T;
}

function sumTokens(records: UsageRecord[]): TokenBreakdown {
  const out: TokenBreakdown = { input: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 0 };
  for (const rec of records) {
    out.input += rec.tokens.input;
    out.cacheHit += rec.tokens.cacheHit;
    out.cacheWrite += rec.tokens.cacheWrite;
    out.reasoning += rec.tokens.reasoning;
    out.answer += rec.tokens.answer;
  }
  return out;
}

describe('shared fixtures', () => {
  it('matches Claude streaming dedup expected tokens', () => {
    const expected = load<{
      calls: number;
      model: string;
      level: string;
      date: string;
      hour: number;
      tokens: TokenBreakdown;
    }>('claude/streaming-dedup.expected.json');
    const text = readFileSync(path.join(FIXTURES, 'claude/streaming-dedup.jsonl'), 'utf8');
    const parsed = tryParseJsonlSession(text, 'streaming-dedup.jsonl');
    expect(parsed).not.toBeNull();
    const records = parsed!.payload.records;
    expect(records.reduce((n, r) => n + r.calls, 0)).toBe(expected.calls);
    expect(records[0].model).toBe(expected.model);
    expect(records[0].level).toBe(expected.level);
    expect(records[0].date).toBe(expected.date);
    expect(parsed!.payload.hourly?.[0].hour).toBe(expected.hour);
    expect(sumTokens(records)).toEqual(expected.tokens);
  });

  it('matches Codex token delta expected tokens', () => {
    const expected = load<{
      calls: number;
      model: string;
      level: string;
      date: string;
      tokens: TokenBreakdown;
    }>('codex/token-deltas.expected.json');
    const text = readFileSync(path.join(FIXTURES, 'codex/token-deltas.jsonl'), 'utf8');
    const parsed = tryParseJsonlSession(text, 'token-deltas.jsonl');
    expect(parsed).not.toBeNull();
    const records = parsed!.payload.records;
    expect(records.reduce((n, r) => n + r.calls, 0)).toBe(expected.calls);
    expect(records[0].model).toBe(expected.model);
    expect(records[0].level).toBe(expected.level);
    expect(records[0].date).toBe(expected.date);
    expect(sumTokens(records)).toEqual(expected.tokens);
  });

  it('matches Codex negative delta via last_token_usage', () => {
    const expected = load<{
      calls: number;
      model: string;
      level: string;
      date: string;
      tokens: TokenBreakdown;
    }>('codex/negative-delta.expected.json');
    const text = readFileSync(path.join(FIXTURES, 'codex/negative-delta.jsonl'), 'utf8');
    const parsed = tryParseJsonlSession(text, 'negative-delta.jsonl');
    expect(parsed).not.toBeNull();
    const records = parsed!.payload.records;
    expect(records.reduce((n, r) => n + r.calls, 0)).toBe(expected.calls);
    expect(records[0].model).toBe(expected.model);
    expect(records[0].level).toBe(expected.level);
    expect(records[0].date).toBe(expected.date);
    expect(sumTokens(records)).toEqual(expected.tokens);
  });

  it('skips a Codex negative delta when last_token_usage is missing', () => {
    const expected = load<{ calls: number; warning: string; tokens: TokenBreakdown }>(
      'codex/negative-delta-missing.expected.json',
    );
    const text = readFileSync(path.join(FIXTURES, 'codex/negative-delta-missing.jsonl'), 'utf8');
    const parsed = tryParseJsonlSession(text, 'negative-delta-missing.jsonl');
    expect(parsed).not.toBeNull();
    expect(parsed!.payload.records.reduce((n, r) => n + r.calls, 0)).toBe(expected.calls);
    expect(sumTokens(parsed!.payload.records)).toEqual(expected.tokens);
    expect(parsed!.warnings).toContain(expected.warning);
  });

  it('matches long-context call cost expected values', () => {
    const catalog = load<Record<string, ModelPricing>>('pricing/catalog.min.json');
    const spec = load<{
      model: string;
      calls: { input: number; cacheHit: number; cacheWrite: number; reasoning: number; answer: number }[];
    }>('pricing/long-context.calls.json');
    const expected = load<{
      longCalls: number;
      baseCost: number;
      longExtraCost: number;
      hourlyCostIncludesExtra: boolean;
      hourlyCost: number;
    }>('pricing/long-context.expected.json');
    const pricing = catalog[spec.model];
    let baseTotal = 0;
    let extraTotal = 0;
    let longCalls = 0;
    for (const call of spec.calls) {
      const result = callCost(pricing, call.input, call.cacheHit, call.cacheWrite, call.reasoning, call.answer);
      baseTotal += result.base;
      extraTotal += result.extra;
      if (result.isLong) longCalls += 1;
    }
    expect(longCalls).toBe(expected.longCalls);
    expect(baseTotal).toBeCloseTo(expected.baseCost, 6);
    expect(extraTotal).toBeCloseTo(expected.longExtraCost, 6);
    expect(expected.hourlyCostIncludesExtra).toBe(true);
    expect(expected.hourlyCost).toBeCloseTo(expected.baseCost + expected.longExtraCost, 6);
  });

  it('warns when an imported model has no price', () => {
    const expected = load<{ model: string; warning: string }>('pricing/unpriced-model.expected.json');
    const line = JSON.stringify({
      type: 'assistant',
      requestId: 'req_unpriced',
      timestamp: '2026-04-18T18:00:00Z',
      message: { model: expected.model, usage: { input_tokens: 1000, output_tokens: 100 } },
    });
    const parsed = importUsageText(line, 'unpriced.jsonl');
    expect(parsed.warnings).toContain(expected.warning);
  });

  it('prices an unknown model at zero', () => {
    const catalog = load<Record<string, ModelPricing>>('pricing/catalog.min.json');
    const spec = load<{ model: string; input: number; cacheHit: number; cacheWrite: number; reasoning: number; answer: number }>(
      'pricing/unpriced-model.calls.json',
    );
    const expected = load<{ baseCost: number; extraCost: number }>('pricing/unpriced-model.expected.json');
    const pricing = catalog[spec.model] || ZERO_PRICING;
    const result = callCost(pricing, spec.input, spec.cacheHit, spec.cacheWrite, spec.reasoning, spec.answer);
    expect(result.base).toBeCloseTo(expected.baseCost, 6);
    expect(result.extra).toBeCloseTo(expected.extraCost, 6);
  });

  it('marks a Claude JSONL import with an invalid timestamp', () => {
    const line = JSON.stringify({
      type: 'assistant',
      requestId: 'req_bad_ts',
      timestamp: 'not-a-date',
      message: { model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 4 } },
    });
    const parsed = tryParseJsonlSession(line, 'bad-ts.jsonl');
    expect(parsed?.payload.records[0].date).toBe('1970-01-01');
    expect(parsed?.payload.sourcesStatus[0].warnings).toContain('invalid-timestamp');
    expect(parsed?.warnings).toContain('invalid-timestamp');
  });

  it('matches shared timestamp cases, including the invalid-timestamp sentinel', () => {
    const cases = load<{
      cases: {
        id: string;
        input: string | number;
        invalid: boolean;
        month?: string;
        date?: string;
        hour?: number | null;
        warning?: string;
      }[];
    }>('time/invalid-timestamp.cases.json').cases;
    for (const item of cases) {
      const parsed = tsToMonthDateHour(item.input);
      expect(parsed.month, item.id).toBe(item.month);
      expect(parsed.date, item.id).toBe(item.date);
      expect(parsed.hour ?? null, item.id).toBe(item.hour ?? null);
      if (item.invalid) expect(item.warning).toBe('invalid-timestamp');
    }
  });
});
