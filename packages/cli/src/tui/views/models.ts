import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { CATS, int, levelLabel, pct, tok, usd, usd2 } from '@token-goblin/core/format';
import type { TuiState, TuiViewData } from '../state';
import {
  buildHorizontalBar,
  chunk,
  joinLines,
  padLeft,
  padRight,
  styled,
  type TuiPalette,
} from '../theme';

export function createModelsView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
  termHeight: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-models',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  // Filter / Sort bar
  const filterBar = new BoxRenderable(renderer, {
    id: 'mod-filter-bar',
    width: '100%',
    height: 3,
    border: true,
    borderStyle: 'single',
    borderColor: state.searchActive ? palette.accent : palette.border,
    backgroundColor: palette.surface,
    paddingLeft: 1,
    paddingRight: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  });

  const filterText = state.searchActive
    ? styled(chunk('> Filter: ', { fg: palette.accent, bold: true }), chunk(`${state.search}█`, { fg: palette.text }))
    : styled(
        chunk('> Filter: ', { fg: palette.muted }),
        chunk(state.search || '(press / to search)', { fg: state.search ? palette.text : palette.muted }),
      );
  const sortLabel: Record<string, string> = {
    cost: 'Cost ▼',
    per1m: '$/1M ▼',
    calls: 'Calls ▼',
    tokens: 'Tokens ▼',
    cache: 'Lowest Cache% ▲',
  };
  const rightMeta = styled(
    chunk(`Sort: ${sortLabel[state.modelSort] || state.modelSort}`, { fg: palette.textSecondary }),
    chunk(`   Tools: ${state.toolFilter || `All (${data.catalog.allTools.length})`}`, { fg: palette.muted }),
  );
  filterBar.add(new TextRenderable(renderer, { id: 'mod-filter-left', content: filterText }));
  filterBar.add(new TextRenderable(renderer, { id: 'mod-filter-right', content: rightMeta }));
  root.add(filterBar);

  // Split pane: Left Table (62%) | Right Inspector (38%)
  const split = new BoxRenderable(renderer, {
    id: 'mod-split',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'row',
    gap: 1,
  });

  const tableBox = new BoxRenderable(renderer, {
    id: 'mod-table-box',
    flexGrow: 62,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: state.group === 'model' ? ' Models (Grouped) ' : ' Models & Reasoning Variants ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const rows = data.models;
  const selIdx = Math.min(state.selectedModelIdx, Math.max(0, rows.length - 1));
  const selected = rows[selIdx] || null;

  const visibleCount = Math.max(6, termHeight - 13);
  const startIdx = Math.max(0, Math.min(selIdx - Math.floor(visibleCount / 2), rows.length - visibleCount));
  const slice = rows.slice(startIdx, startIdx + visibleCount);

  const nameW = Math.max(18, Math.floor(termWidth * 0.62) - 47);
  const lines: TextChunk[][] = [
    [
      chunk('  ' + padRight('Model / Variant', nameW), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 7), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tokens', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 12), { fg: palette.muted, bold: true }),
      chunk(padLeft('$/1M', 8), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
    ],
    [chunk('─'.repeat(Math.max(40, nameW + 46)), { fg: palette.border })],
  ];

  slice.forEach((r, localIdx) => {
    const absIdx = startIdx + localIdx;
    const isSel = absIdx === selIdx;
    const bgCol = isSel ? palette.selectionBg : undefined;
    const label =
      state.group === 'variant' && r.level && r.level !== 'default' && r.level !== 'mixed'
        ? `${r.model} (${levelLabel(r.level)})`
        : r.model;
    const hr = r.tokens.input + r.tokens.cacheHit > 0 ? r.tokens.cacheHit / (r.tokens.input + r.tokens.cacheHit) : 0;
    const lowCache = r.tokens.input + r.tokens.cacheHit > 10_000 && hr < 0.7;
    const per1m = r.tokens.total > 0 ? r.cost.total / (r.tokens.total / 1e6) : 0;
    const cacheStr = lowCache ? `${pct(hr)} [LOW]` : pct(hr);

    lines.push([
      chunk(isSel ? '> ' : '  ', { fg: palette.accent, bg: bgCol, bold: isSel }),
      chunk(padRight(label, nameW), { fg: isSel ? palette.accent : palette.text, bg: bgCol, bold: isSel }),
      chunk(padLeft(int(r.calls), 7), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(tok(r.tokens.total), 9), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(cacheStr, 12), { fg: lowCache ? palette.warn : palette.ok, bg: bgCol, bold: lowCache }),
      chunk(padLeft(usd2(per1m), 8), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(usd2(r.cost.total), 10), { fg: palette.text, bg: bgCol, bold: isSel }),
    ]);
  });

  if (!slice.length) {
    lines.push([chunk('  No models match the active filters.', { fg: palette.muted })]);
  }

  tableBox.add(new TextRenderable(renderer, { id: 'mod-table-body', content: joinLines(lines) }));
  split.add(tableBox);

  // Right Inspector Panel
  const inspTitle = selected
    ? ` Inspector: ${selected.model}${selected.level !== 'default' && selected.level !== 'mixed' ? ` (${levelLabel(selected.level)})` : ''} `
    : ' Inspector ';

  const inspBox = new BoxRenderable(renderer, {
    id: 'mod-inspector-box',
    flexGrow: 38,
    border: true,
    borderStyle: 'single',
    borderColor: selected ? palette.border : palette.border,
    backgroundColor: palette.surface,
    title: inspTitle,
    titleColor: palette.accent,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const inspLines: TextChunk[][] = [];
  if (selected) {
    const barW = Math.max(10, Math.floor(termWidth * 0.36) - 30);
    inspLines.push([
      chunk('Tools: ', { fg: palette.muted }),
      chunk(selected.tools.join(', ') || '—', { fg: palette.text }),
    ]);
    inspLines.push([
      chunk('Provider: ', { fg: palette.muted }),
      chunk(`${selected.provider}   `, { fg: palette.text }),
      chunk(`Sessions: ${int(selected.sessions)}`, { fg: palette.textSecondary }),
    ]);
    inspLines.push([]);
    inspLines.push([chunk('Cost Breakdown', { fg: palette.text, bold: true })]);

    const hasCw = selected.tokens.cacheWrite > 0 || selected.cost.cacheWrite > 0;
    const cats = CATS.filter(c => c.key !== 'cacheWrite' || hasCw);
    for (const c of cats) {
      const val = selected.cost[c.key];
      const baseCostTotal = CATS.reduce((sum, cat) => sum + selected.cost[cat.key], 0);
      const share = baseCostTotal > 0 ? val / baseCostTotal : 0;
      inspLines.push([
        chunk(padRight(c.label, 12), { fg: palette.textSecondary }),
        ...buildHorizontalBar(share, barW, palette.cats[c.key], palette.border),
        chunk(` ${padLeft(usd2(val), 8)} (${pct(share)})`, { fg: palette.text }),
      ]);
    }

    inspLines.push([]);
    inspLines.push([chunk('Context Window Buckets', { fg: palette.text, bold: true })]);
    const buckets = [
      { k: '<50k', label: '< 50k', warn: false },
      { k: '50k-150k', label: '50k–150k', warn: false },
      { k: '150k-200k', label: '150k–200k', warn: false },
      { k: '>200k', label: '> 200k', warn: true },
    ];
    const maxB = Math.max(...buckets.map(b => selected.ctxBuckets[b.k] || 0), 1);
    for (const b of buckets) {
      const count = selected.ctxBuckets[b.k] || 0;
      const suffix =
        b.warn && selected.longExtraCost > 0
          ? ` (+${usd2(selected.longExtraCost)})`
          : '';
      inspLines.push([
        chunk(padRight(b.label, 12), { fg: b.warn && count > 0 ? palette.warn : palette.textSecondary }),
        ...buildHorizontalBar(count / maxB, barW, b.warn ? palette.warn : palette.cats.input, palette.border),
        chunk(` ${padLeft(int(count), 5)} calls`, { fg: palette.textSecondary }),
        ...(suffix ? [chunk(suffix, { fg: palette.warn, bold: true })] : []),
      ]);
    }

    inspLines.push([]);
    inspLines.push([
      chunk('Cache saved: ', { fg: palette.muted }),
      chunk(usd(selected.savings, 2), { fg: palette.ok, bold: true }),
    ]);
  } else {
    inspLines.push([chunk('Select a model to inspect breakdown.', { fg: palette.muted })]);
  }

  inspBox.add(new TextRenderable(renderer, { id: 'mod-inspector-body', content: joinLines(inspLines) }));
  split.add(inspBox);
  root.add(split);

  return root;
}
