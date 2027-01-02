import {
  createEmptyHermesAudit,
  type ImportResult,
  type ModelPricing,
  type SessionItem,
  type TokenGoblinPayload,
  type UsageRecord,
} from '../types/payload';
import { getBundledPricing, normalizeModelId, resolveModelPricing, tsToMonthDateHour } from '../pricing';

interface CcModelBreakdown {
  modelName?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
  cost?: number;
}

interface CcEntry {
  date?: string;
  month?: string;
  sessionId?: string;
  projectPath?: string;
  lastActivity?: string;
  firstActivity?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheCreationTokens?: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
  totalCost?: number;
  modelsUsed?: string[];
  modelBreakdowns?: CcModelBreakdown[];
}

export function isCcusagePayload(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  const list = o.daily ?? o.monthly ?? o.sessions ?? o.blocks;
  if (!Array.isArray(list) || list.length === 0) return false;
  const first = list[0] as Record<string, unknown>;
  return (
    typeof first === 'object' &&
    first !== null &&
    ('inputTokens' in first || 'modelBreakdowns' in first || 'totalCost' in first)
  );
}

export function parseCcusagePayload(raw: Record<string, unknown>): ImportResult {
  const catalog = getBundledPricing();
  const pricing: Record<string, ModelPricing> = { ...catalog };
  const recordMap = new Map<string, UsageRecord>();
  const sessions: SessionItem[] = [];
  const warnings: string[] = [];

  const entries: CcEntry[] = (
    (Array.isArray(raw.daily) ? raw.daily : null) ||
    (Array.isArray(raw.monthly) ? raw.monthly : null) ||
    (Array.isArray(raw.sessions) ? raw.sessions : null) ||
    (Array.isArray(raw.blocks) ? raw.blocks : null) ||
    []
  ) as CcEntry[];

  const isSessionMode = Array.isArray(raw.sessions) && !Array.isArray(raw.daily);

  const upsert = (
    date: string,
    month: string,
    rawModel: string,
    inp: number,
    cr: number,
    cw: number,
    reas: number,
    ans: number,
  ) => {
    const model = normalizeModelId(rawModel);
    const p = resolveModelPricing(model, pricing);
    pricing[model] = p;
    const key = `${date}|${month}|${model}`;
    const existing = recordMap.get(key);
    if (existing) {
      existing.tokens.input += inp;
      existing.tokens.cacheHit += cr;
      existing.tokens.cacheWrite += cw;
      existing.tokens.reasoning += reas;
      existing.tokens.answer += ans;
      existing.calls += 1;
      existing.sessions += 1;
    } else {
      recordMap.set(key, {
        date,
        month,
        model,
        level: 'default',
        tool: 'Claude Code',
        billing: 'subscription',
        calls: 1,
        sessions: 1,
        longCalls: 0,
        longExtraCost: 0,
        ctxBuckets: { '<50k': 1, '50k-150k': 0, '150k-200k': 0, '200k-300k': 0, '300k-500k': 0, '500k-1M': 0, '>1M': 0 },
        tokens: { input: inp, cacheHit: cr, cacheWrite: cw, reasoning: reas, answer: ans },
        pricing: p,
      });
    }
  };

  let lastDate: string | null = null;
  for (const e of entries) {
    const ts = e.date || e.month || e.lastActivity || e.firstActivity;
    const { month, date } = tsToMonthDateHour(ts);
    if (!lastDate || date > lastDate) lastDate = date;

    const breakdowns = Array.isArray(e.modelBreakdowns) && e.modelBreakdowns.length > 0 ? e.modelBreakdowns : null;
    if (breakdowns) {
      for (const b of breakdowns) {
        const inp = Number(b.inputTokens) || 0;
        const cr = Number(b.cacheReadTokens) || 0;
        const cw = Number(b.cacheCreationTokens) || 0;
        const reas = Number(b.reasoningTokens) || 0;
        const ans = Number(b.outputTokens) || 0;
        if (inp + cr + cw + reas + ans <= 0) continue;
        upsert(date, month, b.modelName || b.model || 'unknown', inp, cr, cw, reas, ans);
      }
    } else {
      const inp = Number(e.inputTokens) || 0;
      const cr = Number(e.cacheReadTokens) || 0;
      const cw = Number(e.cacheCreationTokens) || 0;
      const reas = Number(e.reasoningTokens) || 0;
      const ans = Number(e.outputTokens) || 0;
      if (inp + cr + cw + reas + ans > 0) {
        const model = e.modelsUsed?.[0] || 'claude-sonnet-4-5';
        upsert(date, month, model, inp, cr, cw, reas, ans);
      }
    }

    if (isSessionMode && e.sessionId) {
      const inp = Number(e.inputTokens) || 0;
      const cr = Number(e.cacheReadTokens) || 0;
      const cw = Number(e.cacheCreationTokens) || 0;
      const reas = Number(e.reasoningTokens) || 0;
      const ans = Number(e.outputTokens) || 0;
      const model = normalizeModelId(e.modelBreakdowns?.[0]?.modelName || e.modelsUsed?.[0] || 'unknown');
      const project = e.projectPath ? e.projectPath.split('/').filter(Boolean).pop() : undefined;
      sessions.push({
        id: `ccusage:${e.sessionId}`,
        title: project || e.sessionId.slice(0, 24),
        project,
        date,
        month,
        tool: 'Claude Code',
        billing: 'subscription',
        model,
        level: 'default',
        calls: Math.max(1, breakdowns?.length || 1),
        maxPrompt: inp + cr + cw,
        tokens: inp + cr + cw + reas + ans,
        input: inp,
        cacheHit: cr,
        cacheWrite: cw,
        reasoning: reas,
        answer: ans,
        cost: Number(e.totalCost) || 0,
        longExtraCost: 0,
      });
    }
  }

  const records = [...recordMap.values()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const payload: TokenGoblinPayload = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    sourcesStatus: [
      {
        tool: 'Claude Code',
        billing: 'subscription',
        lastActivityAt: lastDate,
        sessions: sessions.length || records.length,
        calls: records.reduce((s, r) => s + r.calls, 0),
        warnings,
      },
    ],
    records,
    sessions: sessions.sort((a, b) => b.cost - a.cost),
    hermes: createEmptyHermesAudit(),
    pricing,
  };

  return {
    payload,
    format: 'ccusage',
    recordCount: records.length,
    warnings,
  };
}
