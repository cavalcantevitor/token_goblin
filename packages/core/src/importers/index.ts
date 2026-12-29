import type { ImportFormat, ImportResult } from '../types/payload';
import { isUnpricedModel } from '../pricing';
import { isCcusagePayload, parseCcusagePayload } from './ccusage';
import { tryParseCsvUsage } from './csv';
import { tryParseJsonlSession } from './jsonl';
import { isTokenGoblinPayload, normalizeTokenGoblinPayload } from './token-goblin';
import { isTokscalePayload, parseTokscalePayload } from './tokscale';

export const IMPORT_FORMAT_LABELS: Record<ImportFormat, string> = {
  'token-goblin': 'Token Goblin JSON',
  ccusage: 'ccusage JSON',
  tokscale: 'Tokscale JSON',
  'csv-token-goblin': 'Token Goblin CSV',
  'csv-anthropic': 'Anthropic Console CSV',
  'csv-openai': 'OpenAI Usage CSV',
  'csv-openrouter': 'OpenRouter CSV',
  'csv-cursor': 'Cursor CSV',
  'jsonl-claude': 'Claude Code JSONL',
  'jsonl-codex': 'Codex JSONL',
};

function withUnpricedWarnings(result: ImportResult): ImportResult {
  const warnings = [...result.warnings];
  for (const record of result.payload.records) {
    const tokens = record.tokens.input + record.tokens.cacheHit + record.tokens.cacheWrite + record.tokens.reasoning + record.tokens.answer;
    if (record.billing === 'free' || tokens <= 0 || !isUnpricedModel(record.model, result.payload.pricing)) continue;
    const code = `unpriced-model:${record.model}`;
    if (!warnings.includes(code)) warnings.push(code);
    const status = result.payload.sourcesStatus.find(s => s.tool === record.tool);
    if (status && !status.warnings.includes(code)) status.warnings.push(code);
  }
  return { ...result, warnings };
}

export function importUsageText(text: string, filename = ''): ImportResult {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Empty file');
  }

  // 1. Try JSON object formats first
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (isTokenGoblinPayload(parsed)) {
        return withUnpricedWarnings(normalizeTokenGoblinPayload(parsed));
      }
      if (isCcusagePayload(parsed)) {
        return withUnpricedWarnings(parseCcusagePayload(parsed as Record<string, unknown>));
      }
      if (isTokscalePayload(parsed)) {
        return withUnpricedWarnings(parseTokscalePayload(parsed as Record<string, unknown>));
      }
    } catch {
      // Could be newline-delimited JSONL
    }

    const jsonl = tryParseJsonlSession(trimmed, filename || 'session.jsonl');
    if (jsonl) return withUnpricedWarnings(jsonl);
  }

  // 2. Try CSV billing / usage formats
  const csv = tryParseCsvUsage(trimmed);
  if (csv) return withUnpricedWarnings(csv);

  throw new Error('Unsupported or invalid usage file format');
}

export { isCcusagePayload, parseCcusagePayload } from './ccusage';
export { parseCsvRows, tryParseCsvUsage } from './csv';
export { tryParseJsonlSession } from './jsonl';
export { isTokenGoblinPayload, normalizeTokenGoblinPayload } from './token-goblin';
export { isTokscalePayload, parseTokscalePayload } from './tokscale';
