import { describe, expect, it } from 'bun:test';
import { createTestRenderer } from '@opentui/core/testing';
import type { TokenGoblinPayload } from '@token-goblin/core/types';
import { mountTokenGoblinTui } from './app';

const PRICING_GPT = { input: 2.5, output: 15, cache_read: 0.25, cache_write: 0, long_threshold: 200_000 };
const PRICING_CLAUDE = { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75, long_threshold: 200_000 };

const TUI_FIXTURE: TokenGoblinPayload = {
  schemaVersion: 2,
  generatedAt: '2026-12-18 18:00 UTC',
  sourcesStatus: [
    { tool: 'Codex', billing: 'subscription', lastActivityAt: '2026-12-18', sessions: 1, calls: 10, warnings: [] },
    { tool: 'Claude Code', billing: 'api', lastActivityAt: '2026-12-17', sessions: 1, calls: 8, warnings: [] },
  ],
  records: [
    {
      date: '2026-12-18',
      month: '2026-12',
      model: 'gpt-5.4',
      level: 'high',
      tool: 'Codex',
      billing: 'subscription',
      calls: 10,
      sessions: 1,
      longCalls: 0,
      longExtraCost: 0,
      ctxBuckets: { '<50k': 10 },
      tokens: { input: 200_000, cacheHit: 1_000_000, cacheWrite: 0, reasoning: 50_000, answer: 50_000 },
      pricing: PRICING_GPT,
    },
    {
      date: '2026-12-17',
      month: '2026-12',
      model: 'gpt-5.4',
      level: 'medium',
      tool: 'Codex',
      billing: 'subscription',
      calls: 6,
      sessions: 1,
      longCalls: 0,
      longExtraCost: 0,
      ctxBuckets: { '<50k': 6 },
      tokens: { input: 100_000, cacheHit: 500_000, cacheWrite: 0, reasoning: 10_000, answer: 30_000 },
      pricing: PRICING_GPT,
    },
    {
      date: '2026-12-17',
      month: '2026-12',
      model: 'claude-sonnet-4-6',
      level: 'default',
      tool: 'Claude Code',
      billing: 'api',
      calls: 8,
      sessions: 1,
      longCalls: 0,
      longExtraCost: 0,
      ctxBuckets: { '<50k': 8 },
      tokens: { input: 150_000, cacheHit: 600_000, cacheWrite: 20_000, reasoning: 0, answer: 40_000 },
      pricing: PRICING_CLAUDE,
    },
  ],
  sessions: [
    {
      id: 'codex:s1',
      title: 'Optimize tests',
      project: 'token_goblin',
      date: '2026-12-18',
      month: '2026-12',
      hour: 14,
      tool: 'Codex',
      billing: 'subscription',
      model: 'gpt-5.4',
      level: 'high',
      calls: 10,
      maxPrompt: 45_000,
      tokens: 1_300_000,
      input: 200_000,
      cacheHit: 1_000_000,
      reasoning: 50_000,
      answer: 50_000,
      cost: 2.25,
      longExtraCost: 0,
    },
  ],
  hourly: [
    {
      date: '2026-12-18',
      hour: 14,
      tool: 'Codex',
      model: 'gpt-5.4',
      level: 'high',
      billing: 'subscription',
      calls: 10,
      tokens: { input: 200_000, cacheHit: 1_000_000, cacheWrite: 0, reasoning: 50_000, answer: 50_000 },
      cost: 2.25,
    },
  ],
  hermes: {
    totals: {
      chatCost: 1.2,
      backgroundCost: 0.2,
      totalCost: 1.4,
      sessions: 1,
      userTurns: 4,
      apiCalls: 12,
      toolCalls: 6,
      compactions: 0,
    },
    tasks: [{ task: 'chat', calls: 12, models: ['claude-sonnet-4-6'], cost: 1.2, share: 1 }],
    systemPrompt: { versions: 1, avgChars: 12000, minChars: 12000, maxChars: 12000, estAvgTokens: 3000, estMaxTokens: 3000 },
    sources: [],
    tools: [{ tool: 'terminal', calls: 6, totalChars: 12000, avgChars: 2000, maxChars: 4000, estTokens: 3000, estAvgTokens: 500, errorCount: 0, errorRate: 0 }],
    hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hour === 14 ? 1 : 0, cost: hour === 14 ? 1.4 : 0 })),
    sessions: [
      {
        id: 'hs1',
        title: 'Hermes check',
        date: '2026-12-18',
        month: '2026-12',
        hour: 14,
        durationSec: 180,
        source: 'local',
        endReason: 'completed',
        model: 'claude-sonnet-4-6',
        systemPromptTokens: 3000,
        userTurns: 4,
        apiCalls: 12,
        toolCalls: 6,
        amplification: 3,
        cacheHitRate: 0.85,
        costPerTurn: 0.35,
        cost: 1.4,
        toolPayloadChars: 12000,
        compactions: 0,
        topTools: [{ tool: 'terminal', calls: 6, chars: 12000, maxChars: 4000, errors: 0, errorRate: 0 }],
        tools: [{ tool: 'terminal', calls: 6, chars: 12000, maxChars: 4000, errors: 0, errorRate: 0 }],
        usageByModelTask: [
          { model: 'claude-sonnet-4-6', task: 'chat', calls: 12, input: 50_000, cacheHit: 300_000, cacheWrite: 0, reasoning: 0, answer: 20_000, cost: 1.4 },
        ],
        turnTimeline: [{ turn: 1, estTokens: 5000, toolChars: 2000 }],
      },
    ],
  },
  pricing: {
    'gpt-5.4': PRICING_GPT,
    'claude-sonnet-4-6': PRICING_CLAUDE,
  },
};

describe('OpenTUI Token Goblin dashboard', () => {
  it('renders What\'s New, all 6 tabs, search, period cycling, grouping, export, and help overlay headlessly', async () => {
    const setup = await createTestRenderer({ width: 140, height: 40, kittyKeyboard: true });
    let exportedFmt: string | null = null;
    let quitCalled = false;

    const controller = mountTokenGoblinTui(setup.renderer, {
      payload: TUI_FIXTURE,
      initialPeriod: '30d',
      forceWhatsNew: true,
      onExport: fmt => {
        exportedFmt = fmt;
        return `/tmp/mock.${fmt}`;
      },
      onQuit: () => {
        quitCalled = true;
      },
    });

    try {
      // What's New overlay renders and dismisses cleanly with Enter
      await setup.renderOnce();
      expect(controller.getState().showWhatsNew).toBe(true);
      expect(setup.captureCharFrame()).toContain("What's New");

      setup.mockInput.pressEnter();
      await setup.renderOnce();
      expect(controller.getState().showWhatsNew).toBe(false);

      const overviewFrame = setup.captureCharFrame();
      expect(overviewFrame).toContain('token-goblin');
      expect(overviewFrame).toContain('[1] Overview');
      expect(overviewFrame).toContain('Token & Cost Breakdown');
      expect(overviewFrame).toContain('Activity Heatmap');
      expect(overviewFrame).toContain('14d Spend Pulse');

      // Switch to Models tab (key 2) + navigate down + toggle grouping
      setup.mockInput.pressKey('2');
      await setup.renderOnce();
      const modelsFrame = setup.captureCharFrame();
      expect(modelsFrame).toContain('Models & Reasoning Variants');
      expect(modelsFrame).toContain('Inspector:');

      setup.mockInput.pressKey('j');
      expect(controller.getState().selectedModelIdx).toBe(1);

      setup.mockInput.pressKey('g');
      expect(controller.getState().group).toBe('model');

      // Search mode
      setup.mockInput.pressKey('/');
      setup.mockInput.pressKey('g');
      setup.mockInput.pressKey('p');
      setup.mockInput.pressKey('t');
      setup.mockInput.pressEnter();
      expect(controller.getState().search).toBe('gpt');

      // Clear search via Esc
      setup.mockInput.pressEscape();
      expect(controller.getState().search).toBe('');

      // Switch to Daily tab (key 3) and test Hourly / Monthly toggles
      setup.mockInput.pressKey('3');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Daily Spend & Token Mix');

      setup.mockInput.pressKey('h');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('24-Hour Spend Pulse');

      setup.mockInput.pressKey('m');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Monthly Spend & Token Mix');

      // Tools tab (key 4)
      setup.mockInput.pressKey('4');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Harnesses & Billing Breakdown');

      // Sessions tab (key 5)
      setup.mockInput.pressKey('5');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Session Inspector');

      // Hermes tab (key 6)
      setup.mockInput.pressKey('6');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Hermes Model Behavior');

      // Period cycle + Export JSON + Help overlay + Quit
      setup.mockInput.pressKey('t');
      expect(controller.getState().period).toBe('90d');

      setup.mockInput.pressKey('e');
      await setup.renderOnce();
      expect(exportedFmt).toBe('json');
      expect(setup.captureCharFrame()).toContain('Exported -> /tmp/mock.json');

      setup.mockInput.pressKey('?');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Keyboard Shortcuts');

      setup.mockInput.pressEscape();
      expect(controller.getState().showHelp).toBe(false);

      setup.mockInput.pressKey('q');
      expect(quitCalled).toBe(true);
    } finally {
      controller.unmount();
      await setup.dispose();
    }
  });
});
