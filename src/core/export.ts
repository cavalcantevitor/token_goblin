import type { CollapsedRow } from '../types/payload';

export function exportRowsToCSV(rows: CollapsedRow[], period: string): void {
  const headers = [
    'model', 'reasoning_level', 'tools', 'calls', 'sessions',
    'input_usd', 'cache_hit_usd', 'cache_write_usd', 'reasoning_usd', 'answer_usd',
    'total_usd', 'total_tokens', 'cost_per_1m_usd',
  ];
  const lines = [headers.join(',')].concat(
    rows.map(r =>
      [
        r.model,
        r.level,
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
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `token_goblin_${period}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
