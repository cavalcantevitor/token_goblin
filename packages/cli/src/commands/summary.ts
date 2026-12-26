import { computeOverviewPulse, computeToolsSummary } from '@token-goblin/core/analytics';
import { slicePayload } from '@token-goblin/core/exporters';
import { int, pct, tok, usd, usd2 } from '@token-goblin/core/format';
import { agg, collapseBy, extractCatalog } from '@token-goblin/core/metrics';
import type { PeriodPreset } from '@token-goblin/core/types';
import { loadPayload } from '../data/source';

export interface SummaryCommandOptions {
  period: PeriodPreset;
  tools?: string[];
  inputPath?: string;
  demo?: boolean;
  refresh?: boolean;
  noCache?: boolean;
  noColor?: boolean;
}

export function renderSummaryText(opts: SummaryCommandOptions): string {
  const { payload: raw } = loadPayload({
    inputPath: opts.inputPath,
    demo: opts.demo,
    refresh: opts.refresh,
    noCache: opts.noCache,
  });

  const fullCat = extractCatalog(raw);
  const pulse = computeOverviewPulse(fullCat.raw, fullCat.anchorDate);

  const sliced = slicePayload(raw, { period: opts.period, tools: opts.tools });
  const cat = extractCatalog(sliced);
  const totals = agg(cat.raw);
  const topModels = collapseBy(cat.raw, r => r.model, 'mod:', sliced.pricing)
    .sort((a, b) => b.cost.total - a.cost.total)
    .slice(0, 6);
  const tools = computeToolsSummary(cat.raw, sliced.sourcesStatus);

  const c = (code: string, text: string) => (opts.noColor ? text : `\x1b[${code}m${text}\x1b[0m`);
  const magenta = (s: string) => c('38;2;254;81;150;1', s);
  const teal = (s: string) => c('38;2;45;212;191', s);
  const dim = (s: string) => c('2', s);
  const bold = (s: string) => c('1', s);

  const lines: string[] = [];
  lines.push(`${magenta('token-goblin')} ${dim(`period=${opts.period}`)}  ${bold(usd2(totals.cost.total))}`);
  lines.push(
    `  Today: ${bold(usd2(pulse.todayCost))}   7d: ${bold(usd2(pulse.last7dCost))}   30d: ${bold(usd2(pulse.last30dCost))}   Cache hit: ${teal(pct(pulse.cacheHitRate, 1))}   Saved: ${bold(usd(pulse.cacheSaved, 2))}`,
  );
  lines.push(
    `  Tokens: ${tok(totals.tokens.total)}   Calls: ${int(totals.calls)}   Streak: ${pulse.streakDays}d`,
  );

  if (topModels.length) {
    lines.push('');
    lines.push(bold('Top Models'));
    for (const m of topModels) {
      const hr = m.tokens.input + m.tokens.cacheHit > 0 ? m.tokens.cacheHit / (m.tokens.input + m.tokens.cacheHit) : 0;
      const per1m = m.tokens.total > 0 ? m.cost.total / (m.tokens.total / 1e6) : 0;
      lines.push(
        `  ${m.model.padEnd(26)} ${usd2(m.cost.total).padStart(10)}  ${tok(m.tokens.total).padStart(9)}  ${pct(hr).padStart(5)} cache  ${usd2(per1m).padStart(8)}/1M`,
      );
    }
  }

  if (tools.length) {
    lines.push('');
    lines.push(bold('Tools'));
    for (const tl of tools) {
      lines.push(
        `  ${tl.tool.padEnd(16)} ${tl.billing.padEnd(13)} ${usd2(tl.cost).padStart(10)}  ${pct(tl.cacheHitRate).padStart(5)} cache`,
      );
    }
  }

  lines.push('');
  lines.push(dim('Tip: run `token-goblin export --format json` or `--format csv` to upload into the static web dashboard.'));
  return lines.join('\n');
}
