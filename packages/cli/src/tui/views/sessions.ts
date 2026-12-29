import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { fmtDayShort, fmtHour, int, levelLabel, pct, tok, usd2 } from '@token-goblin/core/format';
import { sessionDisplayCost } from '@token-goblin/core/metrics';
import type { TuiState, TuiViewData } from '../state';
import { buildStackedBar, chunk, joinLines, padLeft, padRight, styled, type TuiPalette } from '../theme';

export function createSessionsView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
  termHeight: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-sessions',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  // Search / Sort bar
  const bar = new BoxRenderable(renderer, {
    id: 'sess-filter-bar',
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

  bar.add(
    new TextRenderable(renderer, {
      id: 'sess-filter-left',
      content: state.searchActive
        ? styled(chunk('> Search: ', { fg: palette.accent, bold: true }), chunk(`${state.search}█`, { fg: palette.text }))
        : styled(
            chunk('> Search: ', { fg: palette.muted }),
            chunk(state.search || '(press / to filter by project, session, model)', {
              fg: state.search ? palette.text : palette.muted,
            }),
          ),
    }),
  );
  bar.add(
    new TextRenderable(renderer, {
      id: 'sess-filter-right',
      content: styled(
        chunk(`Sort: ${state.sessionSort === 'recent' ? 'Most recent ▼' : 'Highest cost ▼'}`, {
          fg: palette.textSecondary,
        }),
        chunk(`   Count: ${data.sessions.length}`, { fg: palette.muted }),
      ),
    }),
  );
  root.add(bar);

  const sessions = data.sessions;
  const selIdx = Math.min(state.selectedSessionIdx, Math.max(0, sessions.length - 1));
  const selected = sessions[selIdx] || null;
  const maxRows = Math.max(6, termHeight - 19);
  const startIdx = Math.max(0, Math.min(selIdx - Math.floor(maxRows / 2), sessions.length - maxRows));
  const slice = sessions.slice(startIdx, startIdx + maxRows);

  const tableBox = new BoxRenderable(renderer, {
    id: 'sess-table',
    width: '100%',
    flexGrow: 2,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Sessions ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const titleW = Math.max(18, termWidth - 76);
  const lines: TextChunk[][] = [
    [
      chunk('  ' + padRight('Date', 11), { fg: palette.muted, bold: true }),
      chunk(padRight('Session / Project', titleW), { fg: palette.muted, bold: true }),
      chunk(padRight('Tool', 13), { fg: palette.muted, bold: true }),
      chunk(padRight('Model', 22), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 6), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 8), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
    ],
    [chunk('─'.repeat(Math.max(60, termWidth - 6)), { fg: palette.border })],
  ];

  slice.forEach((s, idx) => {
    const absIdx = startIdx + idx;
    const isSel = absIdx === selIdx;
    const bgCol = isSel ? palette.selectionBg : undefined;
    const hr = s.input + s.cacheHit > 0 ? s.cacheHit / (s.input + s.cacheHit) : 0;
    const low = s.input + s.cacheHit > 10_000 && hr < 0.7;
    const dateLbl = s.hour != null ? `${fmtDayShort(s.date)} ${String(s.hour).padStart(2, '0')}h` : fmtDayShort(s.date);
    const modLbl = s.level && s.level !== 'default' ? `${s.model} (${levelLabel(s.level)})` : s.model;
    lines.push([
      chunk(isSel ? '> ' : '  ', { fg: palette.accent, bg: bgCol, bold: isSel }),
      chunk(padRight(dateLbl, 11), { fg: palette.muted, bg: bgCol }),
      chunk(padRight(s.title, titleW), { fg: isSel ? palette.accent : palette.text, bg: bgCol, bold: isSel }),
      chunk(padRight(s.tool, 13), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padRight(modLbl, 22), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(int(s.calls), 6), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(pct(hr), 8), { fg: low ? palette.warn : palette.ok, bg: bgCol }),
      chunk(padLeft(usd2(sessionDisplayCost(s)), 10), { fg: palette.text, bg: bgCol, bold: isSel }),
    ]);
  });

  if (!slice.length) {
    lines.push([chunk('  No sessions match the active filters.', { fg: palette.muted })]);
  }

  tableBox.add(new TextRenderable(renderer, { id: 'sess-table-body', content: joinLines(lines) }));
  root.add(tableBox);

  // Selected Session Inspector
  const inspBox = new BoxRenderable(renderer, {
    id: 'sess-inspector',
    width: '100%',
    height: 7,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: selected ? ` Session Inspector: ${selected.title} ` : ' Session Inspector ',
    titleColor: palette.accent,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const inspLines: TextChunk[][] = [];
  if (selected) {
    const barW = Math.max(20, termWidth - 10);
    const stack = buildStackedBar(
      [
        { value: selected.cacheHit, color: palette.cats.cacheHit },
        { value: selected.input, color: palette.cats.input },
        { value: selected.cacheWrite || 0, color: palette.cats.cacheWrite },
        { value: selected.reasoning, color: palette.cats.reasoning },
        { value: selected.answer, color: palette.cats.answer },
      ],
      barW,
      palette.border,
    );
    inspLines.push([
      chunk(`Date: ${selected.date}`, { fg: palette.textSecondary }),
      chunk(selected.hour != null ? ` ${fmtHour(selected.hour)}   ` : '   ', { fg: palette.muted }),
      chunk(`Peak prompt: ${tok(selected.maxPrompt)}   `, {
        fg: selected.maxPrompt > 200_000 ? palette.warn : palette.text,
      }),
      chunk(`Total tokens: ${tok(selected.tokens)}   `, { fg: palette.text }),
      chunk(`Cost: ${usd2(sessionDisplayCost(selected))}`, { fg: palette.accent, bold: true }),
      ...(selected.longExtraCost > 0
        ? [chunk(`  (long context ${usd2(selected.longExtraCost)})`, { fg: palette.warn, bold: true })]
        : []),
    ]);
    inspLines.push(stack);
    inspLines.push([
      chunk(`Cache hit ${tok(selected.cacheHit)}   `, { fg: palette.cats.cacheHit }),
      chunk(`Input ${tok(selected.input)}   `, { fg: palette.cats.input }),
      ...((selected.cacheWrite || 0) > 0
        ? [chunk(`Cache write ${tok(selected.cacheWrite || 0)}   `, { fg: palette.cats.cacheWrite })]
        : []),
      chunk(`Reasoning ${tok(selected.reasoning)}   `, { fg: palette.cats.reasoning }),
      chunk(`Answer ${tok(selected.answer)}`, { fg: palette.cats.answer }),
    ]);
  } else {
    inspLines.push([chunk('Select a session to inspect token mix and peak context.', { fg: palette.muted })]);
  }

  inspBox.add(new TextRenderable(renderer, { id: 'sess-inspector-body', content: joinLines(inspLines) }));
  root.add(inspBox);

  return root;
}
