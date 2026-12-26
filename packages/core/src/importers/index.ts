import type { ImportFormat, ImportResult } from '../types/payload';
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
        return normalizeTokenGoblinPayload(parsed);
      }
      if (isCcusagePayload(parsed)) {
        return parseCcusagePayload(parsed as Record<string, unknown>);
      }
      if (isTokscalePayload(parsed)) {
        return parseTokscalePayload(parsed as Record<string, unknown>);
      }
    } catch {
      // Could be newline-delimited JSONL
    }

    const jsonl = tryParseJsonlSession(trimmed, filename || 'session.jsonl');
    if (jsonl) return jsonl;
  }

  // 2. Try CSV billing / usage formats
  const csv = tryParseCsvUsage(trimmed);
  if (csv) return csv;

  throw new Error('Unsupported or invalid usage file format');
}

export { isCcusagePayload, parseCcusagePayload } from './ccusage';
export { parseCsvRows, tryParseCsvUsage } from './csv';
export { tryParseJsonlSession } from './jsonl';
export { isTokenGoblinPayload, normalizeTokenGoblinPayload } from './token-goblin';
export { isTokscalePayload, parseTokscalePayload } from './tokscale';
