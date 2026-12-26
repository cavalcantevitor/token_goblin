import type { CollapsedRow, SessionItem, UsageRecord } from '../types/payload';
import { enrichRecords } from '../metrics';

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

export function serializeRowsToCSV(rows: CollapsedRow[]): string {
  const headers = [
    'model', 'reasoning_level', 'tools', 'calls', 'sessions',
    'input_usd', 'cache_hit_usd', 'cache_write_usd', 'reasoning_usd', 'answer_usd',
    'total_usd', 'total_tokens', 'cost_per_1m_usd',
  ];
  const lines = [headers.join(',')].concat(
    rows.map(r =>
      [
        csvCell(r.model),
        csvCell(r.level),
        `"${r.tools.join('+')}"`,
        r.calls,
        r.sessions,
        r.cost.input.toFixed(6),
        r.cost.cacheHit.toFixed(6),
        r.cost.cacheWrite.toFixed(6),
        r.cost.reasoning.toFixed(6),
        r.cost.answer.toFixed(6),
        r.cost.total.toFixed(6),
        r.tokens.total,
        (r.tokens.total ? r.cost.total / (r.tokens.total / 1e6) : 0).toFixed(4),
      ].join(','),
    ),
  );
  return lines.join('\n');
}

export function serializeRecordsToCSV(records: UsageRecord[]): string {
  const enriched = enrichRecords(records);
  const headers = [
    'date', 'month', 'tool', 'billing', 'model', 'reasoning_level',
    'calls', 'sessions',
    'input_tokens', 'cache_hit_tokens', 'cache_write_tokens', 'reasoning_tokens', 'answer_tokens',
    'total_tokens', 'total_usd', 'long_calls', 'long_extra_usd',
  ];
  const lines = [headers.join(',')].concat(
    enriched.map(r =>
      [
        csvCell(r.date || `${r.month}-01`),
        csvCell(r.month),
        csvCell(r.tool),
        csvCell(r.billing),
        csvCell(r.model),
        csvCell(r.level),
        r.calls,
        r.sessions,
        r.tokens.input,
        r.tokens.cacheHit,
        r.tokens.cacheWrite,
        r.tokens.reasoning,
        r.tokens.answer,
        r.tokens.total,
        r.cost.total.toFixed(6),
        r.longCalls,
        (r.longExtraCost || 0).toFixed(6),
      ].join(','),
    ),
  );
  return lines.join('\n');
}

export function serializeSessionsToCSV(sessions: SessionItem[]): string {
  const headers = [
    'id', 'date', 'tool', 'billing', 'project', 'title', 'model', 'reasoning_level',
    'calls', 'max_prompt', 'input_tokens', 'cache_hit_tokens', 'cache_write_tokens',
    'reasoning_tokens', 'answer_tokens', 'total_tokens', 'cost_usd',
  ];
  const lines = [headers.join(',')].concat(
    sessions.map(s =>
      [
        csvCell(s.id),
        csvCell(s.date),
        csvCell(s.tool),
        csvCell(s.billing),
        csvCell(s.project || ''),
        csvCell(s.title),
        csvCell(s.model),
        csvCell(s.level),
        s.calls,
        s.maxPrompt,
        s.input,
        s.cacheHit,
        s.cacheWrite ?? 0,
        s.reasoning,
        s.answer,
        s.tokens,
        s.cost.toFixed(6),
      ].join(','),
    ),
  );
  return lines.join('\n');
}
