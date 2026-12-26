import type { PeriodPreset, TokenGoblinPayload } from '../types/payload';
import { extractCatalog, periodMatch } from '../metrics';

function clonePayload(payload: TokenGoblinPayload): TokenGoblinPayload {
  return JSON.parse(JSON.stringify(payload)) as TokenGoblinPayload;
}

export function anonymizePayload(payload: TokenGoblinPayload): TokenGoblinPayload {
  const clone = clonePayload(payload);
  clone.sessions = (clone.sessions || []).map((s, idx) => ({
    ...s,
    title: `${s.tool} #${String(idx + 1).padStart(2, '0')}`,
    project: s.project ? `project-${String(idx + 1).padStart(2, '0')}` : undefined,
  }));
  if (clone.hermes?.sessions) {
    clone.hermes.sessions = clone.hermes.sessions.map((s, idx) => ({
      ...s,
      title: `Hermes #${String(idx + 1).padStart(2, '0')}`,
    }));
  }
  return clone;
}

export interface PayloadSliceOptions {
  period?: PeriodPreset;
  since?: string;
  until?: string;
  tools?: string[];
  anonymize?: boolean;
}

export function slicePayload(
  payload: TokenGoblinPayload,
  options: PayloadSliceOptions = {},
): TokenGoblinPayload {
  const base: TokenGoblinPayload = options.anonymize ? anonymizePayload(payload) : clonePayload(payload);
  const { allMonths, anchorDate } = extractCatalog(base);
  const ctx = { allMonths, anchorDate };
  const toolSet = options.tools?.length ? new Set(options.tools.map(x => x.toLowerCase())) : null;

  const matchesDate = (month: string, date?: string): boolean => {
    const d = date && date.length === 10 ? date : `${month}-01`;
    if (options.since && d < options.since) return false;
    if (options.until && d > options.until) return false;
    if (options.period && options.period !== 'all') {
      return periodMatch(month, date, options.period, new Set(allMonths), ctx);
    }
    return true;
  };

  const matchesTool = (tool: string): boolean => !toolSet || toolSet.has(tool.toLowerCase());

  base.records = (base.records || []).filter(r => matchesDate(r.month, r.date) && matchesTool(r.tool));
  base.sessions = (base.sessions || []).filter(s => matchesDate(s.month, s.date) && matchesTool(s.tool));
  if (base.hourly) {
    base.hourly = base.hourly.filter(h => matchesDate(h.date.slice(0, 7), h.date) && matchesTool(h.tool));
  }
  if (base.hermes?.sessions) {
    base.hermes.sessions = base.hermes.sessions.filter(
      s => matchesDate(s.month || s.date.slice(0, 7), s.date) && matchesTool('Hermes'),
    );
  }
  return base;
}

export function serializePayloadToJSON(
  payload: TokenGoblinPayload,
  options: { pretty?: boolean; anonymize?: boolean } = {},
): string {
  const target = options.anonymize ? anonymizePayload(payload) : payload;
  return JSON.stringify(target, null, options.pretty === false ? undefined : 2);
}
