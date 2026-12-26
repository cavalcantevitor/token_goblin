#!/usr/bin/env bun
import type { PeriodPreset } from '@token-goblin/core/types';
import { runExportCommand, type ExportFormat } from './commands/export';
import { renderSummaryText } from './commands/summary';
import { launchTui } from './tui';

const VERSION = '0.3.0';

function parsePeriod(raw: string | undefined): PeriodPreset {
  if (raw === 'today' || raw === '7d' || raw === '30d' || raw === '90d' || raw === 'ytd' || raw === 'all') {
    return raw;
  }
  return 'all';
}

function parseFlags(argv: string[]) {
  const flags: Record<string, string | boolean | string[]> = {};
  const tools: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--demo') flags.demo = true;
    else if (a === '--refresh') flags.refresh = true;
    else if (a === '--no-cache') flags.noCache = true;
    else if (a === '--anonymize') flags.anonymize = true;
    else if (a === '--compact') flags.compact = true;
    else if (a === '--no-color') flags.noColor = true;
    else if (a === '--today') flags.period = 'today';
    else if (a === '--7d') flags.period = '7d';
    else if (a === '--30d') flags.period = '30d';
    else if (a === '--90d') flags.period = '90d';
    else if (a === '--ytd') flags.period = 'ytd';
    else if ((a === '--format' || a === '-f') && argv[i + 1]) flags.format = argv[++i];
    else if ((a === '--out' || a === '-o') && argv[i + 1]) flags.out = argv[++i];
    else if ((a === '--input' || a === '-i') && argv[i + 1]) flags.input = argv[++i];
    else if (a === '--period' && argv[i + 1]) flags.period = argv[++i];
    else if (a === '--since' && argv[i + 1]) flags.since = argv[++i];
    else if (a === '--until' && argv[i + 1]) flags.until = argv[++i];
    else if (a === '--tool' && argv[i + 1]) tools.push(argv[++i]);
  }
  if (tools.length) flags.tools = tools;
  return flags;
}

function printHelp(): void {
  console.log(`token-goblin v${VERSION} — Local-first AI token & cost analytics CLI

Usage:
  token-goblin [tui] [--period today|7d|30d|90d|ytd|all] [--demo] [--input FILE]
  token-goblin summary [--today|--7d|--30d|--period ...] [--tool NAME] [--demo] [--input FILE]
  token-goblin export [--format json|csv|rows-csv|sessions-csv] [--out PATH]
                      [--period ...] [--since YYYY-MM-DD] [--until YYYY-MM-DD]
                      [--tool NAME] [--anonymize] [--compact] [--demo] [--input FILE]
  token-goblin --version
`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--version') || argv.includes('-v')) {
    console.log(`token-goblin ${VERSION}`);
    return;
  }
  if (argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
    printHelp();
    return;
  }

  const first = argv[0];
  const isSub = first === 'export' || first === 'summary' || first === 'tui';
  const cmd = isSub ? first : 'tui';
  const flags = parseFlags(isSub ? argv.slice(1) : argv);

  const period = parsePeriod(typeof flags.period === 'string' ? flags.period : undefined);
  const tools = Array.isArray(flags.tools) ? flags.tools : undefined;
  const inputPath = typeof flags.input === 'string' ? flags.input : undefined;

  if (cmd === 'export') {
    const rawFmt = typeof flags.format === 'string' ? flags.format : 'json';
    const format: ExportFormat =
      rawFmt === 'csv' || rawFmt === 'rows-csv' || rawFmt === 'sessions-csv' ? rawFmt : 'json';
    const res = runExportCommand({
      format,
      outPath: typeof flags.out === 'string' ? flags.out : '',
      period,
      since: typeof flags.since === 'string' ? flags.since : undefined,
      until: typeof flags.until === 'string' ? flags.until : undefined,
      tools,
      anonymize: Boolean(flags.anonymize),
      compact: Boolean(flags.compact),
      inputPath,
      demo: Boolean(flags.demo),
      refresh: Boolean(flags.refresh),
      noCache: Boolean(flags.noCache),
    });
    console.log(`Exported ${format} (${res.recordCount} records) -> ${res.outPath}`);
    return;
  }

  if (cmd === 'summary') {
    console.log(
      renderSummaryText({
        period,
        tools,
        inputPath,
        demo: Boolean(flags.demo),
        refresh: Boolean(flags.refresh),
        noCache: Boolean(flags.noCache),
        noColor: Boolean(flags.noColor),
      }),
    );
    return;
  }

  await launchTui({
    period,
    inputPath,
    demo: Boolean(flags.demo),
    refresh: Boolean(flags.refresh),
    noCache: Boolean(flags.noCache),
  });
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
