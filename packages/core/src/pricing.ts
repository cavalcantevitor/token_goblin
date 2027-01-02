import rawFallback from '../../../collector/pricing_fallback.json';
import type { ModelPricing } from './types/payload';

export const ZERO_PRICING: ModelPricing = {
  input: 0,
  output: 0,
  cache_read: 0,
  cache_write: 0,
  long_threshold: 0,
  long_input: 0,
  long_output: 0,
  long_cache_read: 0,
  long_cache_write: 0,
};

function normalizeEntry(entry: Partial<ModelPricing> | undefined): ModelPricing {
  return {
    input: Number(entry?.input) || 0,
    output: Number(entry?.output) || 0,
    cache_read: Number(entry?.cache_read) || 0,
    cache_write: Number(entry?.cache_write) || 0,
    long_threshold: Math.trunc(Number(entry?.long_threshold) || 0),
    long_input: Number(entry?.long_input) || 0,
    long_output: Number(entry?.long_output) || 0,
    long_cache_read: Number(entry?.long_cache_read) || 0,
    long_cache_write: Number(entry?.long_cache_write) || 0,
  };
}

export function getBundledPricing(): Record<string, ModelPricing> {
  const out: Record<string, ModelPricing> = {};
  for (const [alias, entry] of Object.entries(rawFallback as Record<string, Partial<ModelPricing>>)) {
    if (entry && typeof entry === 'object') {
      out[alias] = normalizeEntry(entry);
    }
  }
  if (!out['big-pickle']) {
    out['big-pickle'] = { ...ZERO_PRICING };
  }
  return out;
}

export function normalizeModelId(raw: string | null | undefined): string {
  let s = (raw || '').trim();
  if (s.includes('/')) {
    s = s.slice(s.lastIndexOf('/') + 1);
  }
  s = s.replace(/-\d{8}$/, '');
  s = s.replace(/-latest$/, '');
  return s || 'unknown';
}

export function resolveModelPricing(
  model: string,
  catalog: Record<string, ModelPricing> = getBundledPricing(),
): ModelPricing {
  if (catalog[model]) return catalog[model];
  const norm = normalizeModelId(model);
  if (catalog[norm]) return catalog[norm];
  const low = norm.toLowerCase();
  for (const [k, v] of Object.entries(catalog)) {
    if (low.startsWith(k.toLowerCase())) return v;
  }
  return { ...ZERO_PRICING };
}

/** True when the model is absent from the catalog and is not the intentional free OpenCode id. */
export function isUnpricedModel(model: string, catalog: Record<string, ModelPricing> = getBundledPricing()): boolean {
  if (!model || model === 'big-pickle') return false;
  const resolved = resolveModelPricing(model, catalog);
  return resolved.input === 0 && resolved.output === 0 && resolved.cache_read === 0 && resolved.cache_write === 0;
}

export function callCost(
  pricing: ModelPricing,
  inp: number,
  cr: number,
  cw: number,
  reas: number,
  ans: number,
): { base: number; extra: number; isLong: boolean } {
  const prompt = inp + cr + cw;
  const base =
    (inp * pricing.input +
      cr * pricing.cache_read +
      cw * pricing.cache_write +
      (reas + ans) * pricing.output) /
    1e6;
  const thr = pricing.long_threshold || 0;
  if (thr > 0 && prompt > thr) {
    const longCost =
      (inp * (pricing.long_input ?? pricing.input) +
        cr * (pricing.long_cache_read ?? pricing.cache_read) +
        cw * (pricing.long_cache_write ?? pricing.cache_write) +
        (reas + ans) * (pricing.long_output ?? pricing.output)) /
      1e6;
    return { base, extra: Math.max(0, longCost - base), isLong: true };
  }
  return { base, extra: 0, isLong: false };
}

export type CtxBucketKey =
  | '<50k'
  | '50k-150k'
  | '150k-200k'
  | '200k-300k'
  | '300k-500k'
  | '500k-1M'
  | '>1M';

export function ctxBucket(promptTokens: number): CtxBucketKey {
  if (promptTokens < 50_000) return '<50k';
  if (promptTokens < 150_000) return '50k-150k';
  if (promptTokens < 200_000) return '150k-200k';
  if (promptTokens < 300_000) return '200k-300k';
  if (promptTokens < 500_000) return '300k-500k';
  if (promptTokens < 1_000_000) return '500k-1M';
  return '>1M';
}

export const INVALID_TIMESTAMP_MONTH = '1970-01';
export const INVALID_TIMESTAMP_DATE = '1970-01-01';

function invalidTimestamp(): { month: string; date: string; hour: number | undefined } {
  return { month: INVALID_TIMESTAMP_MONTH, date: INVALID_TIMESTAMP_DATE, hour: undefined };
}

export function tsToMonthDateHour(ts: unknown): { month: string; date: string; hour: number | undefined } {
  if (ts == null || ts === '') {
    return invalidTimestamp();
  }
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    const ms = ts > 1e12 ? ts : ts * 1000;
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime())) {
      const iso = dt.toISOString();
      return { month: iso.slice(0, 7), date: iso.slice(0, 10), hour: dt.getUTCHours() };
    }
    return invalidTimestamp();
  }
  const s = String(ts).trim();
  const full = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}))?/.exec(s);
  if (full) {
    const date = full[1];
    const hour = full[2] != null ? Math.min(23, Math.max(0, Number(full[2]))) : undefined;
    return { month: date.slice(0, 7), date, hour };
  }
  const ym = /^(\d{4}-\d{2})$/.exec(s);
  if (ym) {
    return { month: ym[1], date: `${ym[1]}-01`, hour: undefined };
  }
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    const iso = dt.toISOString();
    return { month: iso.slice(0, 7), date: iso.slice(0, 10), hour: dt.getUTCHours() };
  }
  return invalidTimestamp();
}
