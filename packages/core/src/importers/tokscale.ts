import {
  createEmptyHermesAudit,
  type ImportResult,
  type ModelPricing,
  type TokenGoblinPayload,
  type UsageRecord,
} from '../types/payload';
import { getBundledPricing, normalizeModelId, resolveModelPricing, tsToMonthDateHour } from '../pricing';

interface TokscaleSourceEntry {
  source?: string;
  client?: string;
  modelId?: string;
  model?: string;
  tokens?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    reasoning?: number;
  };
  cost?: number;
  messages?: number;
}

interface TokscaleContribution {
  date?: string;
  totals?: {
    tokens?: number;
    cost?: number;
    messages?: number;
  };
  sources?: TokscaleSourceEntry[];
}

export function isTokscalePayload(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return Array.isArray(o.contributions) && o.contributions.length > 0;
}

function normalizeToolName(raw: string | undefined): string {
  const low = (raw || '').toLowerCase();
  if (low.includes('claude')) return 'Claude Code';
  if (low.includes('codex')) return 'Codex';
  if (low.includes('opencode')) return 'OpenCode';
  if (low.includes('cursor')) return 'Cursor';
  if (low.includes('gemini') || low.includes('antigravity')) return 'Antigravity';
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Tokscale';
}

export function parseTokscalePayload(raw: Record<string, unknown>): ImportResult {
  const catalog = getBundledPricing();
  const pricing: Record<string, ModelPricing> = { ...catalog };
  const recordMap = new Map<string, UsageRecord>();
  const contributions = (raw.contributions || []) as TokscaleContribution[];
  const toolLastDate = new Map<string, string>();
  const toolCalls = new Map<string, number>();

  for (const dayEntry of contributions) {
    if (!dayEntry.date) continue;
    const { month, date } = tsToMonthDateHour(dayEntry.date);
    const sources = Array.isArray(dayEntry.sources) ? dayEntry.sources : [];
    for (const src of sources) {
      const tok = src.tokens || {};
      const inp = Number(tok.input) || 0;
      const cr = Number(tok.cacheRead) || 0;
      const cw = Number(tok.cacheWrite) || 0;
      const reas = Number(tok.reasoning) || 0;
      const ans = Number(tok.output) || 0;
      if (inp + cr + cw + reas + ans <= 0) continue;

      const model = normalizeModelId(src.modelId || src.model || 'unknown');
      const tool = normalizeToolName(src.source || src.client);
      const p = resolveModelPricing(model, pricing);
      pricing[model] = p;
      const calls = Math.max(1, Number(src.messages) || 1);

      const key = `${date}|${month}|${model}|${tool}`;
      const existing = recordMap.get(key);
      if (existing) {
        existing.tokens.input += inp;
        existing.tokens.cacheHit += cr;
        existing.tokens.cacheWrite += cw;
        existing.tokens.reasoning += reas;
        existing.tokens.answer += ans;
        existing.calls += calls;
      } else {
        recordMap.set(key, {
          date,
          month,
          model,
          level: 'default',
          tool,
          billing: tool === 'OpenCode' && model === 'big-pickle' ? 'free' : 'subscription',
          calls,
          sessions: 1,
          longCalls: 0,
          longExtraCost: 0,
          ctxBuckets: { '<50k': calls, '50k-150k': 0, '150k-200k': 0, '200k-300k': 0, '300k-500k': 0, '500k-1M': 0, '>1M': 0 },
          tokens: { input: inp, cacheHit: cr, cacheWrite: cw, reasoning: reas, answer: ans },
          pricing: p,
        });
      }
      const prevD = toolLastDate.get(tool);
      if (!prevD || date > prevD) toolLastDate.set(tool, date);
      toolCalls.set(tool, (toolCalls.get(tool) || 0) + calls);
    }
  }

  const records = [...recordMap.values()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const sourcesStatus = [...toolCalls.entries()].map(([tool, calls]) => ({
    tool,
    billing: 'subscription',
    lastActivityAt: toolLastDate.get(tool) || null,
    sessions: records.filter(r => r.tool === tool).length,
    calls,
    warnings: [],
  }));

  const payload: TokenGoblinPayload = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    sourcesStatus,
    records,
    sessions: [],
    hermes: createEmptyHermesAudit(),
    pricing,
  };

  return {
    payload,
    format: 'tokscale',
    recordCount: records.length,
    warnings: [],
  };
}
