import { describe, expect, it } from 'vitest';
import { computeHermesView, extractHermesCatalog } from '../../src/core/hermes-metrics';
import type { HermesAuditV2 } from '../../src/types/payload';

const SAMPLE_HERMES: HermesAuditV2 = {
  totals: {
    chatCost: 3.0,
    backgroundCost: 0.5,
    totalCost: 3.5,
    sessions: 2,
    userTurns: 15,
    apiCalls: 50,
    toolCalls: 30,
    compactions: 1,
  },
  tasks: [],
  systemPrompt: { versions: 4, avgChars: 16000, minChars: 12000, maxChars: 20000, estAvgTokens: 4000, estMaxTokens: 5000 },
  sources: [],
  tools: [],
  hourly: [],
  sessions: [
    {
      id: 's1',
      title: 'Auth refactor',
      date: '2026-12-18',
      month: '2026-12',
      hour: 14,
      durationSec: 1200,
      source: 'local',
      endReason: 'cli_close',
      model: 'claude-sonnet-5-6',
      systemPromptTokens: 4500,
      userTurns: 10,
      apiCalls: 40,
      toolCalls: 20,
      amplification: 4.0,
      cacheHitRate: 0.9,
      costPerTurn: 0.2,
      cost: 2.0,
      toolPayloadChars: 80000,
      compactions: 1,
      topTools: [],
      tools: [
        { tool: 'terminal', calls: 15, chars: 60000, maxChars: 10000, errors: 1, errorRate: 1 / 15 },
        { tool: 'read_file', calls: 5, chars: 20000, maxChars: 6000, errors: 0, errorRate: 0 },
      ],
      usageByModelTask: [
        { model: 'claude-sonnet-5-6', task: 'chat', calls: 40, input: 100000, cacheHit: 900000, cacheWrite: 0, reasoning: 10000, answer: 20000, cost: 2.0 },
        { model: 'gemini-helium', task: 'background_review', calls: 8, input: 20000, cacheHit: 40000, cacheWrite: 0, reasoning: 1000, answer: 4000, cost: 0.3 },
      ],
      turnTimeline: [],
    },
    {
      id: 's2',
      title: 'Nightly scan',
      date: '2026-10-10',
      month: '2026-10',
      hour: 23,
      durationSec: 120,
      source: 'cron',
      endReason: 'completed',
      model: 'gemini-helium',
      systemPromptTokens: 3500,
      userTurns: 5,
      apiCalls: 10,
      toolCalls: 10,
      amplification: 2.0,
      cacheHitRate: 0.2,
      costPerTurn: 0.2,
      cost: 1.0,
      toolPayloadChars: 20000,
      compactions: 0,
      topTools: [],
      tools: [
        { tool: 'terminal', calls: 10, chars: 20000, maxChars: 5000, errors: 2, errorRate: 0.2 },
      ],
      usageByModelTask: [
        { model: 'gemini-helium', task: 'chat', calls: 10, input: 80000, cacheHit: 20000, cacheWrite: 0, reasoning: 2000, answer: 8000, cost: 1.0 },
        { model: 'gemini-helium', task: 'approval', calls: 2, input: 10000, cacheHit: 0, cacheWrite: 0, reasoning: 0, answer: 2000, cost: 0.2 },
      ],
      turnTimeline: [],
    },
  ],
};

describe('core/hermes-metrics', () => {
  it('extracts multi-model catalog and computes reactive model, task, source, and tool stats', () => {
    const cat = extractHermesCatalog(SAMPLE_HERMES);
    expect(cat.allModels).toEqual(['claude-sonnet-5-6', 'gemini-helium']);
    expect(cat.allMonths).toEqual(['2026-10', '2026-12']);
    expect(cat.anchorDate).toBe('2026-12-18');
    expect(cat.allTasks).toEqual(['chat', 'background_review', 'approval']);

    const full = computeHermesView(
      SAMPLE_HERMES,
      {
        models: new Set(cat.allModels),
        periodPreset: 'all',
        periodMonths: new Set(cat.allMonths),
        sources: new Set(cat.allSources),
        tasks: new Set(cat.allTasks),
        minAmp: 0,
      },
      { allMonths: cat.allMonths, anchorDate: cat.anchorDate },
      cat,
    );
    expect(full.isFiltered).toBe(false);
    expect(full.totals.totalCost).toBeCloseTo(3.5, 6);
    expect(full.totals.chatCost).toBeCloseTo(3.0, 6);
    expect(full.totals.backgroundCost).toBeCloseTo(0.5, 6);
    expect(full.models).toHaveLength(2);
    expect(full.models[0].model).toBe('claude-sonnet-5-6');
    expect(full.models[0].amplification).toBeCloseTo(4.0, 6);
    expect(full.models[1].toolErrorRate).toBeCloseTo(0.2, 6);
    expect(full.sources.find(s => s.source === 'local')?.avgDurationSec).toBe(1200);
  });

  it('recomputes all Hermes metrics reactively when filtered by model and 30d window', () => {
    const cat = extractHermesCatalog(SAMPLE_HERMES);
    const filtered = computeHermesView(
      SAMPLE_HERMES,
      {
        models: new Set(['claude-sonnet-5-6']),
        periodPreset: '30d',
        periodMonths: new Set(),
        sources: new Set(cat.allSources),
        tasks: new Set(cat.allTasks),
        minAmp: 0,
      },
      { allMonths: cat.allMonths, anchorDate: cat.anchorDate },
      cat,
    );
    expect(filtered.isFiltered).toBe(true);
    expect(filtered.filteredSessions).toHaveLength(1);
    expect(filtered.totals.totalCost).toBeCloseTo(2.0, 6);
    expect(filtered.totals.backgroundCost).toBeCloseTo(0.0, 6);
    expect(filtered.tools).toHaveLength(2);
    expect(filtered.tools.find(x => x.tool === 'terminal')?.calls).toBe(15);
    expect(filtered.systemPrompt.avgTokens).toBe(4500);
  });
});
