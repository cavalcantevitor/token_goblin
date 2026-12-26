import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  serializePayloadToJSON,
  serializeRecordsToCSV,
  serializeRowsToCSV,
  serializeSessionsToCSV,
  slicePayload,
} from '@token-goblin/core/exporters';
import { collapseBy, enrichRecords } from '@token-goblin/core/metrics';
import type { PeriodPreset } from '@token-goblin/core/types';
import { loadPayload } from '../data/source';

export type ExportFormat = 'json' | 'csv' | 'rows-csv' | 'sessions-csv';

export interface ExportCommandOptions {
  format: ExportFormat;
  outPath: string;
  period: PeriodPreset;
  since?: string;
  until?: string;
  tools?: string[];
  anonymize?: boolean;
  compact?: boolean;
  inputPath?: string;
  demo?: boolean;
  refresh?: boolean;
  noCache?: boolean;
}

const DEFAULT_OUT: Record<ExportFormat, string> = {
  json: 'usage.v2.json',
  csv: 'token_goblin_usage.csv',
  'rows-csv': 'token_goblin_models.csv',
  'sessions-csv': 'token_goblin_sessions.csv',
};

export function runExportCommand(opts: ExportCommandOptions): { outPath: string; recordCount: number } {
  const { payload: raw } = loadPayload({
    inputPath: opts.inputPath,
    demo: opts.demo,
    refresh: opts.refresh ?? !opts.inputPath,
    noCache: opts.noCache,
  });

  const sliced = slicePayload(raw, {
    period: opts.period,
    since: opts.since,
    until: opts.until,
    tools: opts.tools,
    anonymize: opts.anonymize,
  });

  const targetPath = path.resolve(opts.outPath || DEFAULT_OUT[opts.format]);
  mkdirSync(path.dirname(targetPath), { recursive: true });

  let content: string;
  if (opts.format === 'json') {
    content = serializePayloadToJSON(sliced, { pretty: !opts.compact, anonymize: false });
  } else if (opts.format === 'csv') {
    content = serializeRecordsToCSV(sliced.records);
  } else if (opts.format === 'sessions-csv') {
    content = serializeSessionsToCSV(sliced.sessions);
  } else {
    const enriched = enrichRecords(sliced.records);
    const rows = collapseBy(enriched, r => `${r.model}|${r.level}`, 'var:', sliced.pricing);
    content = serializeRowsToCSV(rows);
  }

  writeFileSync(targetPath, content, 'utf-8');
  return { outPath: targetPath, recordCount: sliced.records.length };
}
