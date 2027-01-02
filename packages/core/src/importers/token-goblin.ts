import {
  createEmptyHermesAudit,
  type ImportResult,
  type ModelPricing,
  type TokenGoblinPayload,
  type UsageRecord,
} from '../types/payload';
import { getBundledPricing, resolveModelPricing } from '../pricing';

export function isTokenGoblinPayload(obj: unknown): obj is TokenGoblinPayload {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return Array.isArray(o.records) && typeof o.pricing === 'object' && o.pricing !== null;
}

export function normalizeTokenGoblinPayload(raw: TokenGoblinPayload): ImportResult {
  const catalog = { ...getBundledPricing(), ...(raw.pricing || {}) };
  const records: UsageRecord[] = (raw.records || []).map(r => {
    const pricing: ModelPricing = r.pricing || resolveModelPricing(r.model, catalog);
    return {
      date: r.date,
      month: r.month || (r.date ? r.date.slice(0, 7) : '2026-01'),
      model: r.model || 'unknown',
      level: r.level || 'default',
      tool: r.tool || 'Imported',
      billing: r.billing || 'api',
      calls: Number(r.calls) || 0,
      sessions: Number(r.sessions) || 0,
      longCalls: Number(r.longCalls) || 0,
      longExtraCost: Number(r.longExtraCost) || 0,
      ctxBuckets: r.ctxBuckets || {
        '<50k': 0,
        '50k-150k': 0,
        '150k-200k': 0,
        '200k-300k': 0,
        '300k-500k': 0,
        '500k-1M': 0,
        '>1M': 0,
      },
      tokens: {
        input: Number(r.tokens?.input) || 0,
        cacheHit: Number(r.tokens?.cacheHit) || 0,
        cacheWrite: Number(r.tokens?.cacheWrite) || 0,
        reasoning: Number(r.tokens?.reasoning) || 0,
        answer: Number(r.tokens?.answer) || 0,
      },
      pricing,
    };
  });

  const payload: TokenGoblinPayload = {
    schemaVersion: raw.schemaVersion || 2,
    generatedAt: raw.generatedAt || new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    sourcesStatus: Array.isArray(raw.sourcesStatus) ? raw.sourcesStatus : [],
    records,
    sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
    hourly: Array.isArray(raw.hourly) ? raw.hourly : undefined,
    hermes: raw.hermes || createEmptyHermesAudit(),
    pricing: catalog,
  };

  return {
    payload,
    format: 'token-goblin',
    recordCount: records.length,
    warnings: [],
  };
}
