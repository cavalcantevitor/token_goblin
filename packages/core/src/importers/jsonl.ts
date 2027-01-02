import {
  createEmptyHermesAudit,
  type HourlyBucket,
  type ImportResult,
  type ModelPricing,
  type SessionItem,
  type TokenGoblinPayload,
  type UsageRecord,
} from '../types/payload';
import {
  INVALID_TIMESTAMP_DATE,
  callCost,
  ctxBucket,
  getBundledPricing,
  normalizeModelId,
  resolveModelPricing,
  tsToMonthDateHour,
} from '../pricing';

export function tryParseJsonlSession(text: string, filename = 'session.jsonl'): ImportResult | null {
  const rawLines = text.split(/\r?\n/);
  let invalidJsonl = 0;
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!trimmed.startsWith('{')) {
      invalidJsonl += 1;
      continue;
    }
    try {
      JSON.parse(trimmed);
    } catch {
      invalidJsonl += 1;
    }
  }
  const lines = rawLines.filter(l => l.trim().startsWith('{'));
  if (!lines.length) return null;

  const catalog = getBundledPricing();
  const pricing: Record<string, ModelPricing> = { ...catalog };
  const recordMap = new Map<string, UsageRecord>();
  const hourlyMap = new Map<string, HourlyBucket>();

  let detected: 'jsonl-claude' | 'jsonl-codex' | null = null;

  // Claude Code streaming dedup map
  const claudeDedup = new Map<
    string,
    { model: string; level: string; ts: unknown; inp: number; cr: number; cw: number; ans: number }
  >();

  // Codex state
  let curModel = 'unknown';
  let curEffort = 'default';
  let prevCodexTot: { input_tokens: number; cached_input_tokens: number; output_tokens: number; reasoning_output_tokens: number } | null = null;
  let codexNegativeDelta = false;
  const codexCalls: { model: string; level: string; ts: unknown; inp: number; cr: number; reas: number; ans: number }[] = [];
  let seq = 0;

  for (const line of lines) {
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (obj.type === 'assistant' && obj.message && typeof obj.message === 'object') {
      const msg = obj.message as Record<string, unknown>;
      const usage = msg.usage as Record<string, unknown> | undefined;
      if (usage && typeof usage === 'object') {
        const inp = Number(usage.input_tokens) || 0;
        const cr = Number(usage.cache_read_input_tokens) || 0;
        const cw = Number(usage.cache_creation_input_tokens) || 0;
        const ans = Number(usage.output_tokens) || 0;
        if (inp + cr + cw + ans > 0) {
          detected = 'jsonl-claude';
          const rawModel = String(msg.model || obj.model || 'unknown');
          if (rawModel === '<synthetic>') continue;
          const model = normalizeModelId(rawModel);
          const reqKey = String(obj.requestId || msg.id || `seq:${seq++}`);
          const content = msg.content;
          const hasThinking =
            Array.isArray(content) &&
            content.some(b => b && typeof b === 'object' && (b as Record<string, unknown>).type === 'thinking');
          const level = hasThinking ? 'high' : 'default';
          const prev = claudeDedup.get(reqKey);
          if (!prev || inp + cr + cw + ans >= prev.inp + prev.cr + prev.cw + prev.ans) {
            claudeDedup.set(reqKey, { model, level, ts: obj.timestamp, inp, cr, cw, ans });
          }
        }
      }
    } else if (obj.type === 'turn_context' && obj.payload && typeof obj.payload === 'object') {
      const p = obj.payload as Record<string, unknown>;
      if (typeof p.model === 'string') curModel = p.model;
      if (typeof p.effort === 'string') curEffort = p.effort;
      detected = detected || 'jsonl-codex';
    } else if (obj.type === 'event_msg' && obj.payload && typeof obj.payload === 'object') {
      const p = obj.payload as Record<string, unknown>;
      if (p.type === 'token_count' && p.info && typeof p.info === 'object') {
        const info = p.info as Record<string, unknown>;
        const tot = info.total_token_usage as Record<string, number> | undefined;
        if (!tot) continue;
        detected = 'jsonl-codex';
        const cur = {
          input_tokens: Number(tot.input_tokens) || 0,
          cached_input_tokens: Number(tot.cached_input_tokens) || 0,
          output_tokens: Number(tot.output_tokens) || 0,
          reasoning_output_tokens: Number(tot.reasoning_output_tokens) || 0,
        };
        if (
          prevCodexTot &&
          cur.input_tokens === prevCodexTot.input_tokens &&
          cur.output_tokens === prevCodexTot.output_tokens
        ) {
          continue;
        }
        const di = prevCodexTot ? cur.input_tokens - prevCodexTot.input_tokens : cur.input_tokens;
        const dc = prevCodexTot ? cur.cached_input_tokens - prevCodexTot.cached_input_tokens : cur.cached_input_tokens;
        const do_ = prevCodexTot ? cur.output_tokens - prevCodexTot.output_tokens : cur.output_tokens;
        const dr = prevCodexTot
          ? cur.reasoning_output_tokens - prevCodexTot.reasoning_output_tokens
          : cur.reasoning_output_tokens;
        prevCodexTot = cur;
        let useDi = di;
        let useDc = dc;
        let useDo = do_;
        let useDr = dr;
        if (di < 0 || do_ < 0) {
          const last = info.last_token_usage as Record<string, number> | undefined;
          if (!last) {
            codexNegativeDelta = true;
            continue;
          }
          useDi = Number(last.input_tokens) || 0;
          useDc = Number(last.cached_input_tokens) || 0;
          useDo = Number(last.output_tokens) || 0;
          useDr = Number(last.reasoning_output_tokens) || 0;
        }
        const model = curModel === 'codex-auto-review' ? 'gpt-5.4' : normalizeModelId(curModel);
        codexCalls.push({
          model,
          level: curEffort,
          ts: obj.timestamp,
          inp: Math.max(0, useDi - useDc),
          cr: Math.max(0, useDc),
          reas: Math.max(0, useDr),
          ans: Math.max(0, useDo - useDr),
        });
      }
    }
  }

  if (!detected) return null;

  const tool = detected === 'jsonl-claude' ? 'Claude Code' : 'Codex';
  const events =
    detected === 'jsonl-claude'
      ? [...claudeDedup.values()].map(v => ({ ...v, reas: 0 }))
      : codexCalls.map(v => ({ ...v, cw: 0 }));

  if (!events.length) return null;

  let sessCost = 0;
  let sessExtra = 0;
  let sessIn = 0;
  let sessCr = 0;
  let sessCw = 0;
  let sessRe = 0;
  let sessAn = 0;
  let sessMaxP = 0;
  let lastDate = '';
  let lastMonth = '';
  let lastHour: number | undefined;
  let domModel = events[0].model;
  let domLevel = events[0].level;

  for (const ev of events) {
    const { month, date, hour } = tsToMonthDateHour(ev.ts);
    if (!lastDate || date > lastDate) {
      lastDate = date;
      lastMonth = month;
      lastHour = hour;
    }
    const p = resolveModelPricing(ev.model, pricing);
    pricing[ev.model] = p;
    const { base, extra, isLong } = callCost(p, ev.inp, ev.cr, ev.cw, ev.reas, ev.ans);
    const prompt = ev.inp + ev.cr + ev.cw;
    const bucket = ctxBucket(prompt);

    const key = `${date}|${month}|${ev.model}|${ev.level}`;
    const existing = recordMap.get(key);
    if (existing) {
      existing.tokens.input += ev.inp;
      existing.tokens.cacheHit += ev.cr;
      existing.tokens.cacheWrite += ev.cw;
      existing.tokens.reasoning += ev.reas;
      existing.tokens.answer += ev.ans;
      existing.calls += 1;
      if (isLong) {
        existing.longCalls += 1;
        existing.longExtraCost += extra;
      }
      existing.ctxBuckets[bucket] = (existing.ctxBuckets[bucket] || 0) + 1;
    } else {
      const ctxBuckets: Record<string, number> = {
        '<50k': 0,
        '50k-150k': 0,
        '150k-200k': 0,
        '200k-300k': 0,
        '300k-500k': 0,
        '500k-1M': 0,
        '>1M': 0,
      };
      ctxBuckets[bucket] = 1;
      recordMap.set(key, {
        date,
        month,
        model: ev.model,
        level: ev.level,
        tool,
        billing: 'subscription',
        calls: 1,
        sessions: 1,
        longCalls: isLong ? 1 : 0,
        longExtraCost: extra,
        ctxBuckets,
        tokens: { input: ev.inp, cacheHit: ev.cr, cacheWrite: ev.cw, reasoning: ev.reas, answer: ev.ans },
        pricing: p,
      });
    }

    if (hour !== undefined) {
      const hk = `${date}|${hour}|${ev.model}|${ev.level}`;
      const hb = hourlyMap.get(hk);
      if (hb) {
        hb.calls += 1;
        hb.tokens.input += ev.inp;
        hb.tokens.cacheHit += ev.cr;
        hb.tokens.cacheWrite += ev.cw;
        hb.tokens.reasoning += ev.reas;
        hb.tokens.answer += ev.ans;
        hb.cost += base + extra;
      } else {
        hourlyMap.set(hk, {
          date,
          hour,
          tool,
          model: ev.model,
          level: ev.level,
          billing: 'subscription',
          calls: 1,
          tokens: { input: ev.inp, cacheHit: ev.cr, cacheWrite: ev.cw, reasoning: ev.reas, answer: ev.ans },
          cost: base + extra,
        });
      }
    }

    sessCost += base;
    sessExtra += extra;
    sessIn += ev.inp;
    sessCr += ev.cr;
    sessCw += ev.cw;
    sessRe += ev.reas;
    sessAn += ev.ans;
    sessMaxP = Math.max(sessMaxP, prompt);
    domModel = ev.model;
    domLevel = ev.level;
  }

  const title = filename.replace(/\.jsonl$/i, '');
  const session: SessionItem = {
    id: `${detected}:${title}`,
    title,
    date: lastDate,
    month: lastMonth,
    hour: lastHour,
    tool,
    billing: 'subscription',
    model: domModel,
    level: domLevel,
    calls: events.length,
    maxPrompt: sessMaxP,
    tokens: sessIn + sessCr + sessCw + sessRe + sessAn,
    input: sessIn,
    cacheHit: sessCr,
    cacheWrite: sessCw,
    reasoning: sessRe,
    answer: sessAn,
    cost: sessCost,
    longExtraCost: sessExtra,
  };

  const records = [...recordMap.values()];
  const warnings = records.some(r => r.date === INVALID_TIMESTAMP_DATE) ? ['invalid-timestamp'] : [];
  if (codexNegativeDelta) warnings.push('codex-negative-delta');
  if (invalidJsonl) warnings.push(`invalid-jsonl:${invalidJsonl}`);
  const payload: TokenGoblinPayload = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    sourcesStatus: [
      {
        tool,
        billing: 'subscription',
        lastActivityAt: lastDate,
        sessions: 1,
        calls: events.length,
        warnings,
      },
    ],
    records,
    sessions: [session],
    hourly: [...hourlyMap.values()],
    hermes: createEmptyHermesAudit(),
    pricing,
  };

  return {
    payload,
    format: detected,
    recordCount: records.length,
    warnings,
  };
}
