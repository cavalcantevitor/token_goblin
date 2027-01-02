import { BoxRenderable, TextRenderable, type CliRenderer } from '@opentui/core';
import { usd2 } from '@token-goblin/core/format';
import { availableTabs, type TuiState, type TuiTab } from './state';
import { chunk, joinLines, styled, type TuiPalette } from './theme';
import { getLocale } from '@token-goblin/core/i18n';
import { WHATS_NEW_RELEASE_URL, WHATS_NEW_VERSION, getWhatsNewItems } from '@token-goblin/core/whats-new';
import type { TokenGoblinPayload } from '@token-goblin/core/types';

const TAB_LABELS: Record<TuiTab, string> = {
  overview: 'Overview',
  models: 'Models',
  daily: 'Daily',
  tools: 'Tools',
  sessions: 'Sessions',
  hermes: 'Hermes',
};

export function createHeaderBar(
  renderer: CliRenderer,
  payload: TokenGoblinPayload,
  state: TuiState,
  totalCost: number,
  palette: TuiPalette,
  version: string,
): BoxRenderable {
  const bar = new BoxRenderable(renderer, {
    id: 'tg-header',
    width: '100%',
    height: 3,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    border: true,
    borderStyle: 'single',
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const tabs = availableTabs(payload);
  const leftChunks = [chunk(`token-goblin v${version}`, { fg: palette.accent, bold: true }), chunk('  ')];
  tabs.forEach((tabId, idx) => {
    const label = `[${idx + 1}] ${TAB_LABELS[tabId]}`;
    if (tabId === state.tab) {
      leftChunks.push(chunk(` ${label} `, { fg: palette.accentText, bg: palette.accentBg, bold: true }));
    } else {
      leftChunks.push(chunk(` ${label} `, { fg: palette.muted }));
    }
    leftChunks.push(chunk(' '));
  });

  const rightChunks = [];
  if (state.toolFilter) {
    rightChunks.push(chunk(`Tool: ${state.toolFilter}`, { fg: palette.ok, bold: true }));
    rightChunks.push(chunk('  │  ', { fg: palette.border }));
  }
  if (state.tab === 'models') {
    rightChunks.push(chunk(`Group: ${state.group === 'model' ? 'Models' : 'Variants'}`, { fg: palette.textSecondary }));
    rightChunks.push(chunk('  │  ', { fg: palette.border }));
  }
  rightChunks.push(chunk(`Period: ${state.period}`, { fg: palette.textSecondary }));
  rightChunks.push(chunk('  │  ', { fg: palette.border }));
  rightChunks.push(chunk(usd2(totalCost), { fg: palette.text, bold: true }));

  bar.add(new TextRenderable(renderer, { id: 'tg-header-left', content: styled(...leftChunks) }));
  bar.add(new TextRenderable(renderer, { id: 'tg-header-right', content: styled(...rightChunks) }));
  return bar;
}

export function createFooterBar(
  renderer: CliRenderer,
  state: TuiState,
  palette: TuiPalette,
): BoxRenderable {
  const bar = new BoxRenderable(renderer, {
    id: 'tg-footer',
    width: '100%',
    height: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: palette.bg,
    paddingLeft: 1,
    paddingRight: 1,
  });

  const pairs: [string, string][] =
    state.searchActive
      ? [
          ['type', 'filter'],
          ['Enter', 'apply'],
          ['Esc', 'clear'],
        ]
      : state.tab === 'models'
        ? [
            ['↑/↓', 'select'],
            ['g', 'variants/models'],
            ['s', 'sort'],
            ['/', 'search'],
            ['t', 'period'],
            ['f', 'tool'],
            ['e', 'export json'],
            ['?', 'help'],
            ['q', 'quit'],
          ]
        : state.tab === 'daily'
          ? [
              ['↑/↓', 'select day'],
              ['d/h/m', 'daily/hourly/monthly'],
              ['t', 'period'],
              ['f', 'tool'],
              ['r', 'refresh'],
              ['e', 'export json'],
              ['q', 'quit'],
            ]
          : state.tab === 'sessions'
            ? [
                ['↑/↓', 'select'],
                ['s', 'recent/cost'],
                ['/', 'search'],
                ['f', 'tool'],
                ['t', 'period'],
                ['e', 'export json'],
                ['q', 'quit'],
              ]
            : [
                ['1-6', 'tabs'],
                ['t', 'period'],
                ['f', 'tool'],
                ['g', 'group'],
                ['r', 'refresh'],
                ['e', 'export json'],
                ['T', 'theme'],
                ['?', 'help'],
                ['q', 'quit'],
              ];

  const leftChunks = [];
  for (const [k, label] of pairs) {
    leftChunks.push(chunk(k, { fg: palette.accent, bold: true }));
    leftChunks.push(chunk(` ${label}   `, { fg: palette.muted }));
  }

  bar.add(new TextRenderable(renderer, { id: 'tg-footer-keys', content: styled(...leftChunks) }));
  if (state.statusMessage) {
    bar.add(
      new TextRenderable(renderer, {
        id: 'tg-footer-status',
        content: styled(chunk(state.statusMessage, { fg: palette.ok, bold: true })),
      }),
    );
  }
  return bar;
}

export function createHelpOverlay(renderer: CliRenderer, palette: TuiPalette): BoxRenderable {
  const modal = new BoxRenderable(renderer, {
    id: 'tg-help-overlay',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: palette.bg,
  });

  const card = new BoxRenderable(renderer, {
    id: 'tg-help-card',
    width: 68,
    border: true,
    borderStyle: 'single',
    borderColor: palette.accent,
    backgroundColor: palette.surface,
    title: ' Keyboard Shortcuts — Token Goblin TUI ',
    titleColor: palette.accent,
    padding: 1,
    flexDirection: 'column',
  });

  const shortcuts: [string, string][] = [
    ['1 – 6 / Tab', 'Switch tabs (Overview, Models, Daily, Tools, Sessions, Hermes)'],
    ['↑ / ↓ or j / k', 'Navigate rows in active table'],
    ['t', 'Cycle period (today → 7d → 30d → 90d → ytd → all)'],
    ['f', 'Cycle harness/tool filter (All → Claude Code → Codex → ...)'],
    ['g', 'Toggle Variants vs Grouped Models'],
    ['s', 'Cycle sort column (Models / Sessions)'],
    ['d / h / m', 'Switch Daily / Hourly (24h) / Monthly on Daily tab'],
    ['/', 'Search models or sessions (Enter apply, Esc clear)'],
    ['e', 'Export usage.v2.json (ready to drop in static Web App)'],
    ['c', 'Export records CSV (ready for Web App or spreadsheets)'],
    ['r', 'Refresh local logs (incremental mtime cache)'],
    ['T / L', 'Toggle Dark/Light theme  |  Switch EN / PT-BR'],
    ['? / Esc / q', 'Toggle help  |  Clear search  |  Quit'],
  ];

  const lines = shortcuts.map(([k, desc]) => [
    chunk(k.padEnd(18), { fg: palette.accent, bold: true }),
    chunk(desc, { fg: palette.text }),
  ]);
  lines.push([]);
  lines.push([chunk('Press ? or Esc to close', { fg: palette.muted, dim: true })]);

  card.add(new TextRenderable(renderer, { id: 'tg-help-body', content: joinLines(lines) }));
  modal.add(card);
  return modal;
}

export function createWhatsNewOverlay(
  renderer: CliRenderer,
  palette: TuiPalette,
  version = WHATS_NEW_VERSION,
): BoxRenderable {
  const modal = new BoxRenderable(renderer, {
    id: 'tg-whatsnew-overlay',
    width: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: palette.bg,
  });

  const card = new BoxRenderable(renderer, {
    id: 'tg-whatsnew-card',
    width: 72,
    border: true,
    borderStyle: 'single',
    borderColor: palette.accent,
    backgroundColor: palette.surface,
    title: ` What's New — v${version} `,
    titleColor: palette.accent,
    padding: 1,
    flexDirection: 'column',
  });

  const items = getWhatsNewItems(getLocale());
  const lines = items.map(item => [
    chunk('• ', { fg: palette.accent, bold: true }),
    chunk(`${item.title} — `, { fg: palette.text, bold: true }),
    chunk(item.desc, { fg: palette.muted }),
  ]);
  lines.push([]);
  lines.push([chunk(`Release notes: ${WHATS_NEW_RELEASE_URL}`, { fg: palette.muted, dim: true })]);
  lines.push([
    chunk('[Enter / Esc]', { fg: palette.accent, bold: true }),
    chunk(' Dismiss   ', { fg: palette.muted }),
    chunk('[q]', { fg: palette.accent, bold: true }),
    chunk(' Quit', { fg: palette.muted }),
  ]);

  card.add(new TextRenderable(renderer, { id: 'tg-whatsnew-body', content: joinLines(lines) }));
  modal.add(card);
  return modal;
}
