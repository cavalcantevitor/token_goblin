import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { fmtDuration, int, labelSource, nf, pct, tok, usd2 } from '@token-goblin/core/format';
import type { TuiState, TuiViewData } from '../state';
import { chunk, joinLines, padLeft, padRight, type TuiPalette } from '../theme';

export function createHermesView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
  termHeight: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-hermes',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  const view = data.hermes;
  if (!view) {
    const empty = new BoxRenderable(renderer, {
      id: 'hermes-empty',
      width: '100%',
      flexGrow: 1,
      border: true,
      borderStyle: 'single',
      borderColor: palette.border,
      backgroundColor: palette.surface,
      padding: 1,
    });
    empty.add(
      new TextRenderable(renderer, {
        id: 'hermes-empty-text',
        content: joinLines([[chunk('No Hermes agent sessions found.', { fg: palette.muted })]]),
      }),
    );
    root.add(empty);
    return root;
  }

  const { totals, systemPrompt, chatCacheHitRate, cronCacheHitRate, models, filteredSessions } = view;
  const avgAmp = totals.userTurns > 0 ? totals.apiCalls / totals.userTurns : 0;

  // 1. KPI Row (4 cards)
  const kpiRow = new BoxRenderable(renderer, {
    id: 'hermes-kpis',
    width: '100%',
    height: 5,
    flexDirection: 'row',
    gap: 1,
  });

  const cards: [string, string, string, string][] = [
    [
      'Hermes API Spend',
      usd2(totals.totalCost),
      `Chat ${usd2(totals.chatCost)} | Bg ${usd2(totals.backgroundCost)}`,
      palette.text,
    ],
    [
      'Loop Amplification',
      `${nf(2).format(avgAmp)}×`,
      `${int(totals.apiCalls)} calls / ${int(totals.userTurns)} turns`,
      avgAmp >= 8 ? palette.crit : avgAmp >= 4 ? palette.warn : palette.ok,
    ],
    [
      'System Prompt',
      `~${tok(systemPrompt.avgTokens)} tok`,
      `Peak ${tok(systemPrompt.maxTokens)} (${systemPrompt.versions} versions)`,
      palette.text,
    ],
    [
      'Cache (Chat vs Cron)',
      `${pct(chatCacheHitRate)} vs ${pct(cronCacheHitRate)}`,
      `${int(totals.compactions)} compactions`,
      chatCacheHitRate < 0.7 ? palette.warn : palette.ok,
    ],
  ];

  cards.forEach(([label, val, sub, valCol], i) => {
    const box = new BoxRenderable(renderer, {
      id: `hkpi-${i}`,
      flexGrow: 1,
      height: 5,
      border: true,
      borderStyle: 'single',
      borderColor: palette.border,
      backgroundColor: palette.surface,
      paddingLeft: 1,
      paddingRight: 1,
    });
    box.add(
      new TextRenderable(renderer, {
        id: `hkpi-${i}-body`,
        content: joinLines([
          [chunk(label, { fg: palette.muted })],
          [chunk(val, { fg: valCol, bold: true })],
          [chunk(sub, { fg: palette.muted })],
        ]),
      }),
    );
    kpiRow.add(box);
  });
  root.add(kpiRow);

  // 2. Models behavior table
  const modBox = new BoxRenderable(renderer, {
    id: 'hermes-models',
    width: '100%',
    height: Math.min(9, models.length + 4),
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ' Hermes Model Behavior ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const mLines: TextChunk[][] = [
    [
      chunk(padRight('Model', 26), { fg: palette.muted, bold: true }),
      chunk(padLeft('Sess', 6), { fg: palette.muted, bold: true }),
      chunk(padLeft('Amp', 8), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tool Err', 10), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 8), { fg: palette.muted, bold: true }),
      chunk(padLeft('$/turn', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Total', 10), { fg: palette.muted, bold: true }),
    ],
  ];
  for (const m of models.slice(0, 5)) {
    const ampCol = m.amplification >= 8 ? palette.crit : m.amplification >= 4 ? palette.warn : palette.text;
    const errCol = m.toolErrorRate >= 0.15 ? palette.crit : m.toolErrorRate >= 0.05 ? palette.warn : palette.muted;
    mLines.push([
      chunk(padRight(m.model, 26), { fg: palette.text }),
      chunk(padLeft(int(m.sessions), 6), { fg: palette.textSecondary }),
      chunk(padLeft(`${nf(1).format(m.amplification)}×`, 8), { fg: ampCol, bold: m.amplification >= 4 }),
      chunk(padLeft(m.toolCalls ? pct(m.toolErrorRate, 1) : '—', 10), { fg: errCol, bold: m.toolErrorRate >= 0.05 }),
      chunk(padLeft(pct(m.cacheHitRate, 1), 8), { fg: m.cacheHitRate < 0.7 ? palette.warn : palette.ok }),
      chunk(padLeft(m.userTurns ? usd2(m.costPerTurn) : '—', 9), { fg: palette.textSecondary }),
      chunk(padLeft(usd2(m.totalCost), 10), { fg: palette.accent, bold: true }),
    ]);
  }
  modBox.add(new TextRenderable(renderer, { id: 'hermes-models-body', content: joinLines(mLines) }));
  root.add(modBox);

  // 3. Hermes Sessions List
  const sessBox = new BoxRenderable(renderer, {
    id: 'hermes-sessions',
    width: '100%',
    flexGrow: 1,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: ` Hermes Sessions (${filteredSessions.length}) `,
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const sorted = [...filteredSessions].sort((a, b) => b.cost - a.cost);
  const selIdx = Math.min(state.selectedHermesIdx, Math.max(0, sorted.length - 1));
  const maxRows = Math.max(4, termHeight - 22);
  const startIdx = Math.max(0, Math.min(selIdx - Math.floor(maxRows / 2), sorted.length - maxRows));
  const slice = sorted.slice(startIdx, startIdx + maxRows);
  const titleW = Math.max(18, termWidth - 76);

  const sLines: TextChunk[][] = [
    [
      chunk('  ' + padRight('Date', 11), { fg: palette.muted, bold: true }),
      chunk(padRight('Session', titleW), { fg: palette.muted, bold: true }),
      chunk(padRight('Source', 12), { fg: palette.muted, bold: true }),
      chunk(padLeft('Dur', 7), { fg: palette.muted, bold: true }),
      chunk(padLeft('Amp', 7), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 8), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
    ],
  ];

  slice.forEach((s, idx) => {
    const absIdx = startIdx + idx;
    const isSel = absIdx === selIdx;
    const bgCol = isSel ? palette.selectionBg : undefined;
    const ampCol = s.amplification >= 8 ? palette.crit : s.amplification >= 4 ? palette.warn : palette.textSecondary;
    sLines.push([
      chunk(isSel ? '> ' : '  ', { fg: palette.accent, bg: bgCol, bold: isSel }),
      chunk(padRight(s.date, 11), { fg: palette.muted, bg: bgCol }),
      chunk(padRight(s.title, titleW), { fg: isSel ? palette.accent : palette.text, bg: bgCol, bold: isSel }),
      chunk(padRight(labelSource(s.source), 12), { fg: palette.textSecondary, bg: bgCol }),
      chunk(padLeft(fmtDuration(s.durationSec || 0), 7), { fg: palette.muted, bg: bgCol }),
      chunk(padLeft(`${nf(1).format(s.amplification)}×`, 7), { fg: ampCol, bg: bgCol, bold: s.amplification >= 4 }),
      chunk(padLeft(pct(s.cacheHitRate), 8), { fg: s.cacheHitRate < 0.7 ? palette.warn : palette.ok, bg: bgCol }),
      chunk(padLeft(usd2(s.cost), 10), { fg: palette.text, bg: bgCol, bold: isSel }),
    ]);
  });

  sessBox.add(new TextRenderable(renderer, { id: 'hermes-sessions-body', content: joinLines(sLines) }));
  root.add(sessBox);

  return root;
}
