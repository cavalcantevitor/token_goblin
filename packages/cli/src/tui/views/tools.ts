import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { int, pct, tok, usd, usd2 } from '@token-goblin/core/format';
import type { TuiState, TuiViewData } from '../state';
import { buildHorizontalBar, chunk, joinLines, padLeft, padRight, type TuiPalette } from '../theme';

export function createToolsView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-tools',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  const tools = data.tools;
  const selIdx = Math.min(state.selectedToolIdx, Math.max(0, tools.length - 1));
  const selected = tools[selIdx] || null;

  const tableBox = new BoxRenderable(renderer, {
    id: 'tools-table',
    width: '100%',
    flexGrow: 2,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Harnesses & Billing Breakdown (Enter to isolate tool) ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const barW = Math.max(12, termWidth - 84);
  const lines: TextChunk[][] = [
    [
      chunk('  ' + padRight('Tool', 16), { fg: palette.muted, bold: true }),
      chunk(padRight('Billing', 13), { fg: palette.muted, bold: true }),
      chunk(padRight('Cost Share', barW + 2), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tokens', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 7), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 11), { fg: palette.muted, bold: true }),
      chunk('  Last Active', { fg: palette.muted, bold: true }),
    ],
    [chunk('─'.repeat(Math.max(60, termWidth - 6)), { fg: palette.border })],
  ];

  tools.forEach((tl, idx) => {
    const isSel = idx === selIdx;
    const bgCol = isSel ? palette.selectionBg : undefined;
    const bill = tl.billing === 'subscription' ? 'Sub equiv.' : tl.billing === 'free' ? 'Free' : 'Direct API';
    const low = tl.tokens > 0 && tl.cacheHitRate < 0.7;
    const cacheStr = low ? `${pct(tl.cacheHitRate)} [LOW]` : pct(tl.cacheHitRate);
    lines.push([
      chunk(isSel ? '> ' : '  ', { fg: palette.accent, bg: bgCol, bold: isSel }),
      chunk(padRight(tl.tool, 16), { fg: isSel ? palette.accent : palette.text, bg: bgCol, bold: isSel }),
      chunk(padRight(bill, 13), { fg: palette.muted, bg: bgCol }),
      ...buildHorizontalBar(tl.costShare, barW, palette.accent, palette.border),
      chunk('  ', { bg: bgCol }),
      chunk(padLeft(usd2(tl.cost), 10), { fg: palette.text, bg: bgCol, bold: isSel }),
      chunk(padLeft(tok(tl.tokens), 9), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(int(tl.calls), 7), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(cacheStr, 11), { fg: low ? palette.warn : palette.ok, bg: bgCol }),
      chunk(`  ${tl.lastActivityAt || '—'}`, { fg: palette.muted, bg: bgCol }),
    ]);
  });

  if (!tools.length) {
    lines.push([chunk('  No tools found in this period.', { fg: palette.muted })]);
  }

  tableBox.add(new TextRenderable(renderer, { id: 'tools-table-body', content: joinLines(lines) }));
  root.add(tableBox);

  // Selected Tool Health & Details
  const detailBox = new BoxRenderable(renderer, {
    id: 'tools-detail',
    width: '100%',
    height: 7,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: selected ? ` Source Health: ${selected.tool} ` : ' Source Health ',
    titleColor: palette.accent,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const detailLines: TextChunk[][] = [];
  if (selected) {
    detailLines.push([
      chunk('Sessions: ', { fg: palette.muted }),
      chunk(`${int(selected.sessions)}   `, { fg: palette.text, bold: true }),
      chunk('Cache saved: ', { fg: palette.muted }),
      chunk(`${usd(selected.savings, 2)}   `, { fg: palette.ok, bold: true }),
      chunk('Share of spend: ', { fg: palette.muted }),
      chunk(pct(selected.costShare, 1), { fg: palette.accent, bold: true }),
    ]);
    detailLines.push([
      chunk('Collector status: ', { fg: palette.muted }),
      selected.warnings.length
        ? chunk(selected.warnings.join(' | '), { fg: palette.warn })
        : chunk('Healthy — no parsing warnings', { fg: palette.ok }),
    ]);
    detailLines.push([]);
    detailLines.push([
      chunk(
        state.toolFilter === selected.tool
          ? 'Currently isolated. Press Enter or f to restore all tools.'
          : 'Press Enter to filter all tabs to this tool.',
        { fg: palette.muted },
      ),
    ]);
  } else {
    detailLines.push([chunk('Select a tool row to inspect health and savings.', { fg: palette.muted })]);
  }

  detailBox.add(new TextRenderable(renderer, { id: 'tools-detail-body', content: joinLines(detailLines) }));
  root.add(detailBox);

  return root;
}
