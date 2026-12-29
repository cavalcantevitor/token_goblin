import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { serializeRecordsToCSV } from '@token-goblin/core/exporters';
import { importUsageText } from '@token-goblin/core/importers';
import type { TokenGoblinPayload } from '@token-goblin/core/types';

describe('core/importers', () => {
  it('imports ccusage daily JSON seamlessly', () => {
    const ccusage = JSON.stringify({
      daily: [
        {
          date: '2026-04-18',
          inputTokens: 100_000,
          outputTokens: 20_000,
          cacheCreationTokens: 50_000,
          cacheReadTokens: 800_000,
          totalCost: 1.95,
          modelBreakdowns: [
            {
              modelName: 'claude-sonnet-4-5-20250929',
              inputTokens: 100_000,
              outputTokens: 20_000,
              cacheCreationTokens: 50_000,
              cacheReadTokens: 800_000,
              cost: 1.95,
            },
          ],
        },
      ],
    });
    const res = importUsageText(ccusage, 'ccusage.json');
    expect(res.format).toBe('ccusage');
    expect(res.recordCount).toBe(1);
    expect(res.payload.records[0].model).toBe('claude-sonnet-4-5');
    expect(res.payload.records[0].tokens.cacheHit).toBe(800_000);
    expect(res.payload.records[0].tokens.cacheWrite).toBe(50_000);
  });

  it('imports tokscale graph JSON', () => {
    const tokscale = JSON.stringify({
      contributions: [
        {
          date: '2026-04-17',
          sources: [
            {
              source: 'codex',
              modelId: 'gpt-5.4',
              messages: 14,
              tokens: { input: 200_000, cacheRead: 1_800_000, cacheWrite: 0, reasoning: 40_000, output: 60_000 },
            },
          ],
        },
      ],
    });
    const res = importUsageText(tokscale, 'usage.json');
    expect(res.format).toBe('tokscale');
    expect(res.payload.records[0].tool).toBe('Codex');
    expect(res.payload.records[0].tokens.reasoning).toBe(40_000);
  });

  it('imports Anthropic, OpenRouter, Cursor, and round-trip Token Goblin CSVs', () => {
    const anthropicCsv = [
      'date,model,input_tokens,output_tokens,cache_read_input_tokens,cache_creation_input_tokens',
      '2026-04-15,claude-opus-4-6,150000,30000,900000,100000',
    ].join('\n');
    const a = importUsageText(anthropicCsv, 'anthropic.csv');
    expect(a.format).toBe('csv-anthropic');
    expect(a.payload.records[0].tool).toBe('Anthropic API');
    expect(a.payload.records[0].tokens.cacheHit).toBe(900_000);

    const openRouterCsv = [
      'created_at,model,tokens_prompt,tokens_completion,tokens_cached,tokens_reasoning',
      '2026-04-16T12:00:00Z,google/gemini-2.5-pro,500000,50000,300000,10000',
    ].join('\n');
    const o = importUsageText(openRouterCsv, 'openrouter.csv');
    expect(o.format).toBe('csv-openrouter');
    expect(o.payload.records[0].model).toBe('gemini-2.5-pro');
    expect(o.payload.records[0].tokens.input).toBe(200_000);
    expect(o.payload.records[0].tokens.answer).toBe(40_000);

    const cursorCsv = [
      'Date,Kind,Model,Input (w/ Cache Write),Input (w/o Cache Write),Cache Read,Output Tokens,Cost',
      '2026-04-18,Included,claude-sonnet-4-6,40000,10000,250000,15000,$0.85',
    ].join('\n');
    const c = importUsageText(cursorCsv, 'cursor.csv');
    expect(c.format).toBe('csv-cursor');
    expect(c.payload.records[0].tool).toBe('Cursor');
    expect(c.payload.records[0].tokens.cacheWrite).toBe(40_000);

    // Round-trip Token Goblin records CSV
    const tgCsv = serializeRecordsToCSV(a.payload.records);
    const rt = importUsageText(tgCsv, 'token_goblin_usage.csv');
    expect(rt.format).toBe('csv-token-goblin');
    expect(rt.payload.records[0].tokens.cacheHit).toBe(900_000);
  });

  it('imports raw Claude Code JSONL with streaming chunk deduplication', () => {
    const jsonl = [
      JSON.stringify({
        type: 'assistant',
        requestId: 'req_1',
        timestamp: '2026-04-18T14:20:00Z',
        message: {
          model: 'claude-sonnet-4-5-20250929',
          usage: { input_tokens: 1000, cache_read_input_tokens: 50000, cache_creation_input_tokens: 10000, output_tokens: 10 },
        },
      }),
      JSON.stringify({
        type: 'assistant',
        requestId: 'req_1',
        timestamp: '2026-04-18T14:20:03Z',
        message: {
          model: 'claude-sonnet-4-5-20250929',
          usage: { input_tokens: 1000, cache_read_input_tokens: 50000, cache_creation_input_tokens: 10000, output_tokens: 450 },
        },
      }),
    ].join('\n');
    const res = importUsageText(jsonl, 'session-1.jsonl');
    expect(res.format).toBe('jsonl-claude');
    expect(res.payload.records[0].calls).toBe(1);
    expect(res.payload.records[0].tokens.answer).toBe(450);
    expect(res.payload.hourly?.[0].hour).toBe(14);
  });

  it('keeps the demo payload internally consistent', () => {
    const demo = JSON.parse(
      readFileSync(path.resolve('public/data/demo.v2.json'), 'utf8'),
    ) as TokenGoblinPayload;
    expect(demo.hourly?.length).toBeGreaterThan(0);
    for (const status of demo.sourcesStatus) {
      const listed = demo.sessions.filter(session => session.tool === status.tool).length;
      expect(listed).toBe(status.sessions);
    }
    const claudeReasoning = demo.records
      .filter(record => record.model.startsWith('claude'))
      .reduce((sum, record) => sum + record.tokens.reasoning, 0);
    expect(claudeReasoning).toBe(0);
  });

  it('counts invalid JSONL lines in the import warnings', () => {
    const jsonl = [
      '{"type":"assistant","requestId":"req_1","timestamp":"2026-04-18T14:20:03Z","message":{"model":"claude-sonnet-4-5-20250929","usage":{"input_tokens":10,"output_tokens":4}}}',
      'not-json',
    ].join('\n');
    const res = importUsageText(jsonl, 'session-1.jsonl');
    expect(res.warnings).toContain('invalid-jsonl:1');
  });
});
