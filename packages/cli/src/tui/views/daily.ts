import { BoxRenderable, TextRenderable, type CliRenderer, type TextChunk } from '@opentui/core';
import { CATS, fmtDayShort, fmtHour, fmtMonth, int, levelLabel, pct, tok, usd2 } from '@token-goblin/core/format';
import { sessionDisplayCost } from '@token-goblin/core/metrics';
import type { TuiState, TuiViewData } from '../state';
import {
  buildHorizontalBar,
  buildStackedBar,
  chunk,
  joinLines,
  padLeft,
  padRight,
  styled,
  type TuiPalette,
} from '../theme';

export function createDailyView(
  renderer: CliRenderer,
  data: TuiViewData,
  state: TuiState,
  palette: TuiPalette,
  termWidth: number,
  termHeight: number,
): BoxRenderable {
  const root = new BoxRenderable(renderer, {
    id: 'view-daily',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    gap: 1,
  });

  const { pulse, heatmap, dailyDesc, selectedDay, hourly, monthlyDesc, daySessions } = data;

  // 1. Summary Strip + granularity toggle
  const summaryBox = new BoxRenderable(renderer, {
    id: 'day-summary',
    width: '100%',
    height: 3,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingLeft: 1,
    paddingRight: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  });

  const peakLabel = heatmap.peakDay
    ? `${fmtDayShort(heatmap.peakDay.date)} (${usd2(heatmap.peakDay.cost)})`
    : '—';
  const leftSummary = styled(
    chunk('Daily Avg: ', { fg: palette.muted }),
    chunk(usd2(pulse.dailyAvg30d), { fg: palette.text, bold: true }),
    chunk('   Peak: ', { fg: palette.muted }),
    chunk(peakLabel, { fg: palette.text }),
    chunk('   Today: ', { fg: palette.muted }),
    chunk(usd2(pulse.todayCost), { fg: palette.accent, bold: true }),
    chunk('   Streak: ', { fg: palette.muted }),
    chunk(`${pulse.streakDays}d`, { fg: palette.ok, bold: true }),
  );

  const granChunks: TextChunk[] = [chunk('View: ', { fg: palette.muted })];
  for (const [k, label, g] of [
    ['d', 'Daily', 'daily'],
    ['h', 'Hourly', 'hourly'],
    ['m', 'Monthly', 'monthly'],
  ] as const) {
    const active = state.dailyGranularity === g;
    granChunks.push(
      chunk(active ? `[${k}] ${label}` : `${k} ${label}`, {
        fg: active ? palette.accent : palette.muted,
        bold: active,
      }),
    );
    granChunks.push(chunk('  '));
  }

  summaryBox.add(new TextRenderable(renderer, { id: 'day-sum-left', content: leftSummary }));
  summaryBox.add(new TextRenderable(renderer, { id: 'day-sum-right', content: styled(...granChunks) }));
  root.add(summaryBox);

  // 2. Main Chronological Bar Panel
  const mainTitle =
    state.dailyGranularity === 'hourly'
      ? ` 24-Hour Spend Pulse (${selectedDay ? fmtDayShort(selectedDay.date) : 'All'}) `
      : state.dailyGranularity === 'monthly'
        ? ' Monthly Spend & Token Mix '
        : ` Daily Spend & Token Mix (${dailyDesc.length} days) `;

  const mainBox = new BoxRenderable(renderer, {
    id: 'day-main',
    width: '100%',
    flexGrow: 2,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: mainTitle,
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const barMaxW = Math.max(16, termWidth - 68);
  const maxRows = Math.max(8, termHeight - 18);
  const lines: TextChunk[][] = [];

  if (state.dailyGranularity === 'hourly') {
    const activeHours = hourly.filter(h => h.cost > 0 || h.calls > 0);
    const list = activeHours.length ? hourly : hourly.slice(0, 12);
    const maxCost = Math.max(...list.map(h => h.cost), 0.0001);
    lines.push([
      chunk(padRight('Hour', 8), { fg: palette.muted, bold: true }),
      chunk(padRight('Spend Pulse', barMaxW + 2), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tokens', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 7), { fg: palette.muted, bold: true }),
      chunk('  Top Tool', { fg: palette.muted, bold: true }),
    ]);
    const step = list.length > maxRows ? Math.ceil(list.length / maxRows) : 1;
    for (let i = 0; i < list.length; i += step) {
      const h = list[i];
      const w = h.cost > 0 ? Math.max(1, Math.round((h.cost / maxCost) * barMaxW)) : 0;
      lines.push([
        chunk(padRight(fmtHour(h.hour), 8), { fg: h.cost > 0 ? palette.text : palette.muted }),
        ...buildHorizontalBar(h.cost / maxCost, Math.max(4, w || barMaxW), h.cost > 0 ? palette.accent : palette.border, palette.border),
        chunk(' '.repeat(Math.max(0, barMaxW - Math.max(4, w || barMaxW)) + 2)),
        chunk(padLeft(usd2(h.cost), 10), { fg: h.cost > 0 ? palette.text : palette.muted }),
        chunk(padLeft(tok(h.tokens.total), 9), { fg: palette.textSecondary }),
        chunk(padLeft(int(h.calls), 7), { fg: palette.textSecondary }),
        chunk(`  ${h.topTool || '—'}`, { fg: palette.muted }),
      ]);
    }
  } else if (state.dailyGranularity === 'monthly') {
    const maxCost = Math.max(...monthlyDesc.map(m => m.cost.total), 0.0001);
    lines.push([
      chunk(padRight('Month', 10), { fg: palette.muted, bold: true }),
      chunk(padRight('Token Mix / Burn', barMaxW + 2), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tokens', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 11), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 7), { fg: palette.muted, bold: true }),
      chunk('  Top Tool', { fg: palette.muted, bold: true }),
    ]);
    for (const m of monthlyDesc.slice(0, maxRows)) {
      const proportionalW = Math.max(4, Math.round((m.cost.total / maxCost) * barMaxW));
      const bar = buildStackedBar(
        CATS.map(c => ({ value: m.cost[c.key], color: palette.cats[c.key] })),
        proportionalW,
        palette.border,
      );
      const low = m.tokens.input + m.tokens.cacheHit > 0 && m.cacheHitRate < 0.7;
      lines.push([
        chunk(padRight(fmtMonth(m.month), 10), { fg: palette.text, bold: true }),
        ...bar,
        chunk(' '.repeat(Math.max(0, barMaxW - proportionalW) + 2)),
        chunk(padLeft(usd2(m.cost.total), 10), { fg: palette.text, bold: true }),
        chunk(padLeft(tok(m.tokens.total), 9), { fg: palette.textSecondary }),
        chunk(padLeft(low ? `${pct(m.cacheHitRate)} [LOW]` : pct(m.cacheHitRate), 11), {
          fg: low ? palette.warn : palette.ok,
        }),
        chunk(padLeft(int(m.calls), 7), { fg: palette.textSecondary }),
        chunk(`  ${m.topTool || '—'}`, { fg: palette.muted }),
      ]);
    }
  } else {
    const selIdx = Math.min(state.selectedDayIdx, Math.max(0, dailyDesc.length - 1));
    const startIdx = Math.max(0, Math.min(selIdx - Math.floor(maxRows / 2), dailyDesc.length - maxRows));
    const slice = dailyDesc.slice(startIdx, startIdx + maxRows);
    const maxCost = Math.max(...dailyDesc.map(d => d.cost.total), 0.0001);

    lines.push([
      chunk('  ' + padRight('Date', 15), { fg: palette.muted, bold: true }),
      chunk(padRight('Token Mix / Burn', barMaxW + 2), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
      chunk(padLeft('Tokens', 9), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cache%', 11), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 6), { fg: palette.muted, bold: true }),
      chunk('  Top Tool', { fg: palette.muted, bold: true }),
    ]);

    slice.forEach((d, idx) => {
      const absIdx = startIdx + idx;
      const isSel = absIdx === selIdx;
      const bgCol = isSel ? palette.selectionBg : undefined;
      const isAnchor = d.date === pulse.anchorDate;
      const dateLbl = isAnchor ? `${fmtDayShort(d.date)} (Today)` : fmtDayShort(d.date);
      const proportionalW = Math.max(3, Math.round((d.cost.total / maxCost) * barMaxW));
      const bar = buildStackedBar(
        CATS.map(c => ({ value: d.cost[c.key], color: palette.cats[c.key] })),
        proportionalW,
        palette.border,
      );
      const low = d.tokens.input + d.tokens.cacheHit > 0 && d.cacheHitRate < 0.7;
      lines.push([
        chunk(isSel ? '> ' : '  ', { fg: palette.accent, bg: bgCol, bold: isSel }),
        chunk(padRight(dateLbl, 15), { fg: isSel ? palette.accent : palette.text, bg: bgCol, bold: isSel }),
        ...bar,
        chunk(' '.repeat(Math.max(0, barMaxW - proportionalW) + 2), { bg: bgCol }),
        chunk(padLeft(usd2(d.cost.total), 10), { fg: palette.text, bg: bgCol, bold: isSel }),
        chunk(padLeft(tok(d.tokens.total), 9), { fg: palette.textSecondary, bg: bgCol }),
        chunk(padLeft(low ? `${pct(d.cacheHitRate)} [LOW]` : pct(d.cacheHitRate), 11), {
          fg: low ? palette.warn : palette.ok,
          bg: bgCol,
        }),
        chunk(padLeft(int(d.calls), 6), { fg: palette.textSecondary, bg: bgCol }),
        chunk(`  ${d.topTool || '—'}`, { fg: palette.muted, bg: bgCol }),
      ]);
    });
  }

  mainBox.add(new TextRenderable(renderer, { id: 'day-main-body', content: joinLines(lines) }));
  root.add(mainBox);

  // 3. Bottom Panel: Sessions on Selected Day
  const sessBox = new BoxRenderable(renderer, {
    id: 'day-sessions',
    width: '100%',
    height: 7,
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    title: selectedDay
      ? ` Sessions on Selected Day (${fmtDayShort(selectedDay.date)}) `
      : ' Sessions on Selected Day ',
    titleColor: palette.text,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const sessLines: TextChunk[][] = [
    [
      chunk(padRight('Time', 7), { fg: palette.muted, bold: true }),
      chunk(padRight('Project / Session', 24), { fg: palette.muted, bold: true }),
      chunk(padRight('Tool', 14), { fg: palette.muted, bold: true }),
      chunk(padRight('Model', 26), { fg: palette.muted, bold: true }),
      chunk(padLeft('Calls', 6), { fg: palette.muted, bold: true }),
      chunk(padLeft('Cost', 10), { fg: palette.muted, bold: true }),
    ],
  ];

  for (const s of daySessions.slice(0, 4)) {
    const modLbl =
      s.level && s.level !== 'default' ? `${s.model} (${levelLabel(s.level)})` : s.model;
    sessLines.push([
      chunk(padRight(s.hour != null ? fmtHour(s.hour) : '—', 7), { fg: palette.muted }),
      chunk(padRight(s.project || s.title, 24), { fg: palette.text }),
      chunk(padRight(s.tool, 14), { fg: palette.textSecondary }),
      chunk(padRight(modLbl, 26), { fg: palette.textSecondary }),
      chunk(padLeft(int(s.calls), 6), { fg: palette.textSecondary }),
      chunk(padLeft(usd2(sessionDisplayCost(s)), 10), { fg: palette.accent, bold: true }),
    ]);
  }
  if (!daySessions.length) {
    sessLines.push([chunk('No individual sessions recorded on this day.', { fg: palette.muted })]);
  }

  sessBox.add(new TextRenderable(renderer, { id: 'day-sessions-body', content: joinLines(sessLines) }));
  root.add(sessBox);

  return root;
}
