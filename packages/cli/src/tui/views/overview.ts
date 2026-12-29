import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { CATS, int, levelLabel, pct, tok, usd, usd2 } from '@token-goblin/core/format';
import type { TuiState, TuiViewData } from '../state';
import {
  buildHorizontalBar,
  buildStackedBar,
  chunk,
  joinLines,
  padLeft,
  padRight,
  sparklineChar,
  styled,
  type TuiPalette,
} from '../theme';

function kpiCard(
  renderer: CliRenderer,
  id: string,
  label: string,
  value: string,
  sub: string,
  palette: TuiPalette,
  valueColor?: string,
  subColor?: string,
): BoxRenderable {
  const box = new BoxRenderable(renderer, {
    id,
    flexGrow: 1,
    height: 5,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingLeft: 1,
    paddingRight: 1,
    flexDirection: 'column',
  });
  box.add(
    new TextRenderable(renderer, {
      id: `${id}-body`,
      content: joinLines([
        [chunk(label, { fg: palette.muted })],
        [chunk(value, { fg: valueColor || palette.text, bold: true })],
        [chunk(sub, { fg: subColor || palette.muted })],
      ]),
    }),
  );
  return box;
}

export function createOverviewView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-overview',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  const { pulse, totals, heatmap, dailyAsc, models, tools } = data;
  const cacheHit = totals.tokens.input + totals.tokens.cacheHit > 0
    ? totals.tokens.cacheHit / (totals.tokens.input + totals.tokens.cacheHit)
    : 0;
  const lowCache = (totals.tokens.input + totals.tokens.cacheHit) > 0 && cacheHit < 0.7;

  // 1. KPI Strip (5 cards)
  const kpiRow = new BoxRenderable(renderer, {
    id: 'ov-kpis',
    width: '100%',
    height: 5,
    flexDirection: 'row',
    gap: 1,
  });

  const deltaStr =
    pulse.todayVsAvgPct != null
      ? `${pulse.todayVsAvgPct >= 0 ? '+' : ''}${Math.round(pulse.todayVsAvgPct * 100)}% vs 30d avg`
      : pulse.anchorDate || 'no data';

  kpiRow.add(
    kpiCard(
      renderer,
      'kpi-today',
      'Today',
      usd2(pulse.todayCost),
      deltaStr,
      palette,
      palette.text,
      pulse.todayVsAvgPct != null && pulse.todayVsAvgPct > 0.25 ? palette.warn : palette.ok,
    ),
  );
  kpiRow.add(
    kpiCard(renderer, 'kpi-7d', 'Last 7d', usd2(pulse.last7dCost), `${pulse.streakDays}d active streak`, palette),
  );
  kpiRow.add(
    kpiCard(
      renderer,
      'kpi-period',
      state.period === 'all' ? 'All-time Total' : `${state.period} Total`,
      usd2(totals.cost.total),
      `${tok(totals.tokens.total)} tokens`,
      palette,
    ),
  );
  kpiRow.add(
    kpiCard(
      renderer,
      'kpi-cache',
      'Cache Hit',
      pct(cacheHit, 1),
      lowCache ? 'LOW (<70%) — inspect models' : `${int(totals.calls)} calls`,
      palette,
      lowCache ? palette.warn : palette.ok,
      lowCache ? palette.warn : palette.muted,
    ),
  );
  kpiRow.add(
    kpiCard(renderer, 'kpi-saved', 'Cache Saved', usd(totals.savings, 2), 'estimated savings', palette, palette.text),
  );
  root.add(kpiRow);

  // 2. 5-Way Token & Cost Breakdown
  const hasCacheWrite = totals.tokens.cacheWrite > 0 || totals.cost.cacheWrite > 0;
  const visibleCats = CATS.filter(c => c.key !== 'cacheWrite' || hasCacheWrite);
  const barWidth = Math.max(24, termWidth - 8);

  const breakdownBox = new BoxRenderable(renderer, {
    id: 'ov-breakdown',
    width: '100%',
    height: 5,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Token & Cost Breakdown ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
    flexDirection: 'column',
  });

  const costBar = buildStackedBar(
    visibleCats.map(c => ({ value: totals.cost[c.key], color: palette.cats[c.key] })),
    barWidth,
    palette.border,
  );
  const legendChunks: TextChunk[] = [];
  for (const c of visibleCats) {
    const baseCostTotal = visibleCats.reduce((sum, cat) => sum + totals.cost[cat.key], 0);
    const share = baseCostTotal > 0 ? totals.cost[c.key] / baseCostTotal : 0;
    legendChunks.push(chunk('■ ', { fg: palette.cats[c.key] }));
    legendChunks.push(chunk(`${c.label} `, { fg: palette.textSecondary }));
    legendChunks.push(chunk(`${pct(share, 1)} (${usd2(totals.cost[c.key])})   `, { fg: palette.muted }));
  }

  breakdownBox.add(
    new TextRenderable(renderer, {
      id: 'ov-breakdown-body',
      content: joinLines([costBar, [], legendChunks]),
    }),
  );
  root.add(breakdownBox);

  // 3. Middle split: Activity Heatmap (20 weeks) + 14d Spend Pulse
  const midRow = new BoxRenderable(renderer, {
    id: 'ov-mid',
    width: '100%',
    height: 11,
    flexDirection: 'row',
    gap: 1,
  });

  const heatBox = new BoxRenderable(renderer, {
    id: 'ov-heatmap',
    flexGrow: 2,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ` Activity Heatmap (${heatmap.weeks.length} Weeks) `,
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const dayLabels = ['Mon', '   ', 'Wed', '   ', 'Fri', '   ', 'Sun'];
  const heatLines: TextChunk[][] = [];
  for (let dow = 0; dow < 7; dow++) {
    const rowChunks: TextChunk[] = [chunk(`${dayLabels[dow]} `, { fg: palette.muted })];
    for (let w = 0; w < heatmap.weeks.length; w++) {
      const cell = heatmap.weeks[w][dow];
      rowChunks.push(chunk('██', { fg: palette.heat[cell.level] }));
      rowChunks.push(chunk(' '));
    }
    heatLines.push(rowChunks);
  }
  const legendRow: TextChunk[] = [
    chunk(`Active: ${heatmap.activeDays}d   Avg: ${usd2(heatmap.dailyAvg)}/d   Less `, { fg: palette.muted }),
    ...palette.heat.flatMap(col => [chunk('■', { fg: col }), chunk(' ')]),
    chunk('More', { fg: palette.muted }),
  ];
  heatLines.push([]);
  heatLines.push(legendRow);

  heatBox.add(new TextRenderable(renderer, { id: 'ov-heatmap-body', content: joinLines(heatLines) }));
  midRow.add(heatBox);

  const pulseBox = new BoxRenderable(renderer, {
    id: 'ov-pulse',
    flexGrow: 1,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' 14d Spend Pulse ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const last14 = dailyAsc.slice(-14);
  const max14 = Math.max(...last14.map(d => d.cost.total), 0.0001);
  const pulseHeight = 6;
  const pulseLines: TextChunk[][] = [];
  for (let row = pulseHeight; row >= 1; row--) {
    const rowChunks: TextChunk[] = [];
    for (const d of last14) {
      const ratio = d.cost.total / max14;
      const cellVal = ratio * pulseHeight - (row - 1);
      if (cellVal >= 1) {
        rowChunks.push(chunk('██ ', { fg: palette.accent }));
      } else if (cellVal > 0) {
        rowChunks.push(chunk(sparklineChar(cellVal).repeat(2) + ' ', { fg: palette.accent }));
      } else {
        rowChunks.push(chunk('   '));
      }
    }
    pulseLines.push(rowChunks);
  }
  const peak14 = last14.reduce((m, d) => Math.max(m, d.cost.total), 0);
  const avg14 = last14.length ? last14.reduce((s, d) => s + d.cost.total, 0) / last14.length : 0;
  pulseLines.push([chunk('─'.repeat(Math.max(12, last14.length * 3)), { fg: palette.border })]);
  pulseLines.push([
    chunk(`peak ${usd2(peak14)}   avg ${usd2(avg14)}`, { fg: palette.muted }),
  ]);

  pulseBox.add(new TextRenderable(renderer, { id: 'ov-pulse-body', content: joinLines(pulseLines) }));
  midRow.add(pulseBox);
  root.add(midRow);

  // 4. Bottom split: Top Models + Tools
  const botRow = new BoxRenderable(renderer, {
    id: 'ov-bottom',
    width: '100%',
    flexGrow: 1,
    minHeight: 7,
    flexDirection: 'row',
    gap: 1,
  });

  const topModelsBox = new BoxRenderable(renderer, {
    id: 'ov-models',
    flexGrow: 1,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Top Models ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const topModels = models.slice(0, 5);
  const maxModCost = Math.max(...topModels.map(m => m.cost.total), 0.0001);
  const modelBarW = Math.max(10, Math.floor(termWidth / 2) - 42);
  const modelLines: TextChunk[][] = topModels.length
    ? topModels.map(m => {
        const name =
          state.group === 'variant' && m.level && m.level !== 'default' && m.level !== 'mixed'
            ? `${m.model} (${levelLabel(m.level)})`
            : m.model;
        return [
          chunk(padRight(name, 24), { fg: palette.text }),
          chunk(padLeft(usd2(m.cost.total), 10) + '  ', { fg: palette.textSecondary, bold: true }),
          ...buildHorizontalBar(m.cost.total / maxModCost, modelBarW, palette.accent, palette.border),
        ];
      })
    : [[chunk('No model records in this period.', { fg: palette.muted })]];
  topModelsBox.add(new TextRenderable(renderer, { id: 'ov-models-body', content: joinLines(modelLines) }));
  botRow.add(topModelsBox);

  const toolsBox = new BoxRenderable(renderer, {
    id: 'ov-tools',
    flexGrow: 1,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Tools ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const toolLines: TextChunk[][] = tools.slice(0, 5).map(tl => {
    const low = tl.tokens > 0 && tl.cacheHitRate < 0.7;
    const billLabel = tl.billing === 'subscription' ? 'Sub equiv.' : tl.billing === 'free' ? 'Free' : 'Direct API';
    return [
      chunk(padRight(tl.tool, 15), { fg: palette.text, bold: true }),
      chunk(padRight(billLabel, 12), { fg: palette.muted }),
      chunk(padLeft(usd2(tl.cost), 10) + '   ', { fg: palette.textSecondary }),
      chunk(`${pct(tl.cacheHitRate)} cache`, { fg: low ? palette.warn : palette.ok }),
    ];
  });
  if (!toolLines.length) {
    toolLines.push([chunk('No tools detected in this selection.', { fg: palette.muted })]);
  }
  toolsBox.add(new TextRenderable(renderer, { id: 'ov-tools-body', content: joinLines(toolLines) }));
  botRow.add(toolsBox);
  root.add(botRow);

  return root;
}
