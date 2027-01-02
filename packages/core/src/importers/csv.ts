import {
  createEmptyHermesAudit,
  type ImportFormat,
  type ImportResult,
  type ModelPricing,
  type TokenGoblinPayload,
  type UsageRecord,
} from '../types/payload';
import { getBundledPricing, normalizeModelId, resolveModelPricing, tsToMonthDateHour } from '../pricing';

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some(c => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(c => c.length > 0)) rows.push(row);
  return rows;
}

function num(v: string | undefined): number {
  if (!v) return 0;
  const cleaned = v.replace(/[$,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function detectCsvFormat(headers: string[]): ImportFormat | null {
  const h = new Set(headers.map(x => x.toLowerCase()));
  if (h.has('cache_hit_tokens') && h.has('reasoning_tokens') && h.has('model')) {
    return 'csv-token-goblin';
  }
  if (h.has('reasoning_level') && h.has('input_usd') && h.has('total_tokens')) {
    return 'csv-token-goblin';
  }
  if (h.has('input (w/ cache write)') || h.has('input (w/o cache write)') || (h.has('kind') && h.has('cache read'))) {
    return 'csv-cursor';
  }
  if (h.has('tokens_prompt') && h.has('tokens_completion')) {
    return 'csv-openrouter';
  }
  if (h.has('cache_read_input_tokens') || h.has('cache_creation_input_tokens')) {
    return 'csv-anthropic';
  }
  if (h.has('n_context_tokens_total') || h.has('n_generated_tokens_total') || (h.has('input_tokens') && h.has('output_tokens'))) {
    return 'csv-openai';
  }
  return null;
}

export function tryParseCsvUsage(text: string): ImportResult | null {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return null;
  const rawHeaders = rows[0];
  const format = detectCsvFormat(rawHeaders);
  if (!format) return null;

  const idx = new Map<string, number>();
  rawHeaders.forEach((h, i) => idx.set(h.toLowerCase(), i));
  const col = (r: string[], ...names: string[]): string => {
    for (const n of names) {
      const pos = idx.get(n.toLowerCase());
      if (pos !== undefined && r[pos] !== undefined) return r[pos];
    }
    return '';
  };

  const catalog = getBundledPricing();
  const pricing: Record<string, ModelPricing> = { ...catalog };
  const recordMap = new Map<string, UsageRecord>();
  const toolLastDate = new Map<string, string>();
  const toolCalls = new Map<string, number>();
  const warnings: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length < 2) continue;

    let dateStr = col(r, 'date', 'created_at', 'timestamp', 'usage_date', 'day', 'month');
    const { month, date } = tsToMonthDateHour(dateStr || undefined);
    const rawModel = col(r, 'model', 'model_id', 'model_permaslug', 'snapshot_id') || 'unknown';
    const model = normalizeModelId(rawModel);
    const p = resolveModelPricing(model, pricing);
    pricing[model] = p;

    let tool = 'Imported CSV';
    let billing: string = 'api';
    let level = col(r, 'reasoning_level', 'level') || 'default';
    let calls = Math.max(1, Math.round(num(col(r, 'calls', 'n_requests', 'requests'))));
    let sessions = Math.max(1, Math.round(num(col(r, 'sessions'))));
    let inp = 0;
    let cr = 0;
    let cw = 0;
    let reas = 0;
    let ans = 0;

    if (format === 'csv-token-goblin') {
      tool = col(r, 'tool', 'tools').split('+')[0] || 'Token Goblin';
      billing = col(r, 'billing') || 'api';
      if (idx.has('input_tokens')) {
        inp = num(col(r, 'input_tokens'));
        cr = num(col(r, 'cache_hit_tokens'));
        cw = num(col(r, 'cache_write_tokens'));
        reas = num(col(r, 'reasoning_tokens'));
        ans = num(col(r, 'answer_tokens'));
      } else {
        // Exported Breakdown summary CSV (has USD breakdown + total_tokens)
        const totalTok = num(col(r, 'total_tokens'));
        const inUsd = num(col(r, 'input_usd'));
        const crUsd = num(col(r, 'cache_hit_usd'));
        const cwUsd = num(col(r, 'cache_write_usd'));
        const reUsd = num(col(r, 'reasoning_usd'));
        const anUsd = num(col(r, 'answer_usd'));
        inp = p.input > 0 ? Math.round((inUsd / p.input) * 1e6) : Math.round(totalTok * 0.2);
        cr = p.cache_read > 0 ? Math.round((crUsd / p.cache_read) * 1e6) : 0;
        cw = p.cache_write > 0 ? Math.round((cwUsd / p.cache_write) * 1e6) : 0;
        reas = p.output > 0 ? Math.round((reUsd / p.output) * 1e6) : 0;
        ans = p.output > 0 ? Math.round((anUsd / p.output) * 1e6) : Math.max(0, totalTok - inp - cr - cw - reas);
      }
    } else if (format === 'csv-cursor') {
      tool = 'Cursor';
      billing = 'subscription';
      cw = num(col(r, 'input (w/ cache write)'));
      inp = num(col(r, 'input (w/o cache write)'));
      cr = num(col(r, 'cache read'));
      ans = num(col(r, 'output tokens'));
    } else if (format === 'csv-openrouter') {
      tool = 'OpenRouter';
      billing = 'api';
      inp = num(col(r, 'tokens_prompt', 'prompt_tokens'));
      cr = num(col(r, 'tokens_cached', 'cached_tokens'));
      reas = num(col(r, 'tokens_reasoning', 'reasoning_tokens'));
      ans = Math.max(0, num(col(r, 'tokens_completion', 'completion_tokens')) - reas);
      if (cr > 0 && inp >= cr) inp -= cr;
    } else if (format === 'csv-anthropic') {
      tool = 'Anthropic API';
      billing = 'api';
      inp = num(col(r, 'input_tokens', 'uncached_input_tokens'));
      cr = num(col(r, 'cache_read_input_tokens'));
      cw = num(col(r, 'cache_creation_input_tokens'));
      ans = num(col(r, 'output_tokens'));
    } else if (format === 'csv-openai') {
      tool = 'OpenAI API';
      billing = 'api';
      inp = num(col(r, 'n_context_tokens_total', 'input_tokens', 'prompt_tokens'));
      cr = num(col(r, 'n_cached_context_tokens_total', 'cached_tokens', 'cache_read_tokens'));
      reas = num(col(r, 'reasoning_tokens'));
      ans = Math.max(0, num(col(r, 'n_generated_tokens_total', 'output_tokens', 'completion_tokens')) - reas);
      if (cr > 0 && inp >= cr) inp -= cr;
    }

    if (inp + cr + cw + reas + ans <= 0) continue;

    const key = `${date}|${month}|${model}|${level}|${tool}|${billing}`;
    const existing = recordMap.get(key);
    if (existing) {
      existing.tokens.input += inp;
      existing.tokens.cacheHit += cr;
      existing.tokens.cacheWrite += cw;
      existing.tokens.reasoning += reas;
      existing.tokens.answer += ans;
      existing.calls += calls;
      existing.sessions += sessions;
    } else {
      recordMap.set(key, {
        date,
        month,
        model,
        level,
        tool,
        billing,
        calls,
        sessions,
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

  const records = [...recordMap.values()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (!records.length) return null;

  const sourcesStatus = [...toolCalls.entries()].map(([tool, calls]) => ({
    tool,
    billing: records.find(r => r.tool === tool)?.billing || 'api',
    lastActivityAt: toolLastDate.get(tool) || null,
    sessions: records.filter(r => r.tool === tool).reduce((s, r) => s + r.sessions, 0),
    calls,
    warnings,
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
    format,
    recordCount: records.length,
    warnings,
  };
}
