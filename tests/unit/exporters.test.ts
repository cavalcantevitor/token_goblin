import { describe, expect, it } from 'vitest';
import {
  anonymizePayload,
  serializePayloadToJSON,
  serializeRecordsToCSV,
  serializeRowsToCSV,
  serializeSessionsToCSV,
  slicePayload,
} from '@token-goblin/core/exporters';
import { collapseBy, enrichRecords } from '@token-goblin/core/metrics';
import { createEmptyHermesAudit, type TokenGoblinPayload } from '@token-goblin/core/types';

const SAMPLE_PAYLOAD: TokenGoblinPayload = {
  schemaVersion: 2,
  generatedAt: '2026-04-18 19:00 UTC',
  sourcesStatus: [],
  records: [
    {
      date: '2026-04-10',
      month: '2026-04',
      model: 'gpt-5.4',
      level: 'high',
      tool: 'Codex',
      billing: 'subscription',
      calls: 10,
      sessions: 1,
      longCalls: 0,
      longExtraCost: 0,
      ctxBuckets: { '<50k': 10, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
      tokens: { input: 100_000, cacheHit: 900_000, cacheWrite: 0, reasoning: 50_000, answer: 50_000 },
      pricing: { input: 2.5, output: 15, cache_read: 0.25, cache_write: 0, long_threshold: 200_000 },
    },
    {
      date: '2026-04-18',
      month: '2026-04',
      model: 'claude-sonnet-4-6',
      level: 'default',
      tool: 'Claude Code',
      billing: 'subscription',
      calls: 12,
      sessions: 1,
      longCalls: 0,
      longExtraCost: 0,
      ctxBuckets: { '<50k': 12, '50k-150k': 0, '150k-200k': 0, '>200k': 0 },
      tokens: { input: 200_000, cacheHit: 800_000, cacheWrite: 50_000, reasoning: 0, answer: 40_000 },
      pricing: { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75, long_threshold: 200_000 },
    },
  ],
  sessions: [
    {
      id: 'claude:secret',
      title: 'super-secret-client',
      project: 'secret-repo',
      date: '2026-04-18',
      month: '2026-04',
      hour: 18,
      tool: 'Claude Code',
      billing: 'subscription',
      model: 'claude-sonnet-4-6',
      level: 'default',
      calls: 12,
      maxPrompt: 45_000,
      tokens: 1_090_000,
      input: 200_000,
      cacheHit: 800_000,
      cacheWrite: 50_000,
      reasoning: 0,
      answer: 40_000,
      cost: 1.6275,
      longExtraCost: 0,
    },
  ],
  hermes: createEmptyHermesAudit(),
  pricing: {
    'gpt-5.4': { input: 2.5, output: 15, cache_read: 0.25, cache_write: 0, long_threshold: 200_000 },
    'claude-sonnet-4-6': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75, long_threshold: 200_000 },
  },
};

describe('core/exporters', () => {
  it('anonymizes session titles and project names without mutating input', () => {
    const anon = anonymizePayload(SAMPLE_PAYLOAD);
    expect(anon.sessions[0].title).toBe('Claude Code #01');
    expect(anon.sessions[0].project).toBe('project-01');
    expect(SAMPLE_PAYLOAD.sessions[0].title).toBe('super-secret-client');
  });

  it('slices payload by period and tool cleanly', () => {
    const today = slicePayload(SAMPLE_PAYLOAD, { period: 'today' });
    expect(today.records).toHaveLength(1);
    expect(today.records[0].date).toBe('2026-04-18');

    const codexOnly = slicePayload(SAMPLE_PAYLOAD, { tools: ['codex'] });
    expect(codexOnly.records).toHaveLength(1);
    expect(codexOnly.records[0].tool).toBe('Codex');
    expect(codexOnly.sessions).toHaveLength(0);
  });

  it('serializes JSON, records CSV, rows CSV, and sessions CSV purely without DOM', () => {
    const json = serializePayloadToJSON(SAMPLE_PAYLOAD, { pretty: false, anonymize: true });
    expect(json).not.toContain('super-secret-client');

    const recCsv = serializeRecordsToCSV(SAMPLE_PAYLOAD.records);
    expect(recCsv.split('\n')).toHaveLength(3);
    expect(recCsv).toContain('cache_write_tokens');

    const rows = collapseBy(enrichRecords(SAMPLE_PAYLOAD.records), r => `${r.model}|${r.level}`, 'var:', SAMPLE_PAYLOAD.pricing);
    const rowCsv = serializeRowsToCSV(rows);
    expect(rowCsv.split('\n')).toHaveLength(3);
    expect(rowCsv).toContain('cost_per_1m_usd');

    const sessCsv = serializeSessionsToCSV(SAMPLE_PAYLOAD.sessions);
    expect(sessCsv.split('\n')).toHaveLength(2);
    expect(sessCsv).toContain('secret-repo');
  });
});
