import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BoxRenderable, type CliRenderer, type KeyEvent } from '@opentui/core';
import { toggleLocale } from '@token-goblin/core/i18n';
import { WHATS_NEW_VERSION } from '@token-goblin/core/whats-new';
import type { PeriodPreset, TokenGoblinPayload } from '@token-goblin/core/types';
import { runExportCommand } from '../commands/export';
import { createFooterBar, createHeaderBar, createHelpOverlay, createWhatsNewOverlay } from './chrome';
import {
  MODEL_SORT_CYCLE,
  PERIOD_CYCLE,
  availableTabs,
  computeTuiViewData,
  createInitialTuiState,
  type TuiState,
} from './state';
import { getPalette } from './theme';
import { createDailyView } from './views/daily';
import { createHermesView } from './views/hermes';
import { createModelsView } from './views/models';
import { createOverviewView } from './views/overview';
import { createSessionsView } from './views/sessions';
import { createToolsView } from './views/tools';

export interface MountTuiOptions {
  payload: TokenGoblinPayload;
  initialPeriod?: PeriodPreset;
  version?: string;
  skipWhatsNew?: boolean;
  forceWhatsNew?: boolean;
  onRefresh?: () => TokenGoblinPayload;
  onExport?: (format: 'json' | 'csv', period: PeriodPreset, toolFilter: string | null) => string;
  onQuit?: () => void;
}

function tuiStateFilePath(): string {
  return path.join(os.homedir(), '.cache', 'token-goblin', 'state.json');
}

function shouldShowTuiWhatsNew(): boolean {
  try {
    const raw = fs.readFileSync(tuiStateFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as { lastSeenVersion?: string };
    return parsed.lastSeenVersion !== WHATS_NEW_VERSION;
  } catch {
    return true;
  }
}

function markTuiWhatsNewSeen(): void {
  try {
    const fp = tuiStateFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(fs.readFileSync(fp, 'utf8')) as Record<string, unknown>;
    } catch {
      // fresh state file
    }
    existing.lastSeenVersion = WHATS_NEW_VERSION;
    fs.writeFileSync(fp, JSON.stringify(existing, null, 2), 'utf8');
  } catch {
    // ignore cache write failure
  }
}

export interface MountedTuiController {
  getState: () => TuiState;
  setPayload: (next: TokenGoblinPayload) => void;
  rerender: () => void;
  unmount: () => void;
}

export function mountTokenGoblinTui(
  renderer: CliRenderer,
  options: MountTuiOptions,
): MountedTuiController {
  let payload = options.payload;
  const version = options.version || WHATS_NEW_VERSION;
  const state: TuiState = createInitialTuiState(options.initialPeriod || '30d');
  const isInteractiveTty = (process as { stdout?: { isTTY?: boolean } }).stdout?.isTTY === true;
  if (options.forceWhatsNew || (!options.skipWhatsNew && isInteractiveTty && shouldShowTuiWhatsNew())) {
    state.showWhatsNew = true;
  }
  let shell: BoxRenderable | null = null;

  const rerender = () => {
    const palette = getPalette(state.theme);
    const termW = Math.max(80, renderer.width || 120);
    const termH = Math.max(24, renderer.height || 36);
    const data = computeTuiViewData(payload, state);

    // Keep selection indices within bounds
    state.selectedModelIdx = Math.max(0, Math.min(state.selectedModelIdx, Math.max(0, data.models.length - 1)));
    state.selectedDayIdx = Math.max(0, Math.min(state.selectedDayIdx, Math.max(0, data.dailyDesc.length - 1)));
    state.selectedToolIdx = Math.max(0, Math.min(state.selectedToolIdx, Math.max(0, data.tools.length - 1)));
    state.selectedSessionIdx = Math.max(0, Math.min(state.selectedSessionIdx, Math.max(0, data.sessions.length - 1)));
    const hLen = data.hermes?.filteredSessions.length || 0;
    state.selectedHermesIdx = Math.max(0, Math.min(state.selectedHermesIdx, Math.max(0, hLen - 1)));

    if (shell) {
      renderer.root.remove(shell);
      shell.destroyRecursively();
    }

    shell = new BoxRenderable(renderer, {
      id: 'tg-shell',
      width: '100%',
      height: '100%',
      flexDirection: 'column',
      backgroundColor: palette.bg,
      gap: 0,
    });

    shell.add(createHeaderBar(renderer, payload, state, data.totals.cost.total, palette, version));

    if (state.showWhatsNew) {
      shell.add(createWhatsNewOverlay(renderer, palette, WHATS_NEW_VERSION));
    } else if (state.showHelp) {
      shell.add(createHelpOverlay(renderer, palette));
    } else if (state.tab === 'overview') {
      shell.add(createOverviewView(renderer, data, state, palette, termW));
    } else if (state.tab === 'models') {
      shell.add(createModelsView(renderer, data, state, palette, termW, termH));
    } else if (state.tab === 'daily') {
      shell.add(createDailyView(renderer, data, state, palette, termW, termH));
    } else if (state.tab === 'tools') {
      shell.add(createToolsView(renderer, data, state, palette, termW));
    } else if (state.tab === 'sessions') {
      shell.add(createSessionsView(renderer, data, state, palette, termW, termH));
    } else {
      shell.add(createHermesView(renderer, data, state, palette, termW, termH));
    }

    shell.add(createFooterBar(renderer, state, palette));
    renderer.root.add(shell);
    renderer.requestRender();
  };

  const stepSelected = (delta: number) => {
    if (state.tab === 'models') state.selectedModelIdx = Math.max(0, state.selectedModelIdx + delta);
    else if (state.tab === 'daily') state.selectedDayIdx = Math.max(0, state.selectedDayIdx + delta);
    else if (state.tab === 'tools') state.selectedToolIdx = Math.max(0, state.selectedToolIdx + delta);
    else if (state.tab === 'sessions') state.selectedSessionIdx = Math.max(0, state.selectedSessionIdx + delta);
    else if (state.tab === 'hermes') state.selectedHermesIdx = Math.max(0, state.selectedHermesIdx + delta);
  };

  const handleKeypress = (ev: KeyEvent) => {
    if (ev.ctrl && ev.name === 'c') {
      options.onQuit?.();
      return;
    }

    const isEsc = ev.name === 'escape' || ev.sequence === '\x1b';

    // Search input mode
    if (state.searchActive) {
      if (isEsc) {
        state.searchActive = false;
        state.search = '';
        state.selectedModelIdx = 0;
        state.selectedSessionIdx = 0;
        rerender();
        return;
      }
      if (ev.name === 'return' || ev.name === 'enter') {
        state.searchActive = false;
        rerender();
        return;
      }
      if (ev.name === 'backspace') {
        state.search = state.search.slice(0, -1);
        state.selectedModelIdx = 0;
        state.selectedSessionIdx = 0;
        rerender();
        return;
      }
      if (ev.sequence && ev.sequence.length === 1 && ev.sequence >= ' ' && !ev.ctrl && !ev.meta) {
        state.search += ev.sequence;
        state.selectedModelIdx = 0;
        state.selectedSessionIdx = 0;
        rerender();
      }
      return;
    }

    // What's New overlay active
    if (state.showWhatsNew) {
      if (isEsc || ev.name === 'return' || ev.name === 'enter' || ev.sequence === ' ') {
        state.showWhatsNew = false;
        markTuiWhatsNewSeen();
        rerender();
      } else if (ev.name === 'q') {
        markTuiWhatsNewSeen();
        options.onQuit?.();
      }
      return;
    }

    // Help modal active
    if (state.showHelp) {
      if (isEsc || ev.sequence === '?' || ev.name === 'q') {
        state.showHelp = false;
        rerender();
      }
      return;
    }

    state.statusMessage = null;
    const tabs = availableTabs(payload);

    if (ev.name === 'q') {
      options.onQuit?.();
      return;
    }
    if (ev.sequence === '?') {
      state.showHelp = true;
      rerender();
      return;
    }
    if (isEsc) {
      if (state.search || state.toolFilter) {
        state.search = '';
        state.toolFilter = null;
        state.statusMessage = 'Filters cleared';
        rerender();
      }
      return;
    }

    // Number tab shortcuts 1..6
    if (ev.sequence >= '1' && ev.sequence <= '6') {
      const idx = Number(ev.sequence) - 1;
      if (tabs[idx]) {
        state.tab = tabs[idx];
        rerender();
      }
      return;
    }

    if (ev.name === 'tab') {
      const curIdx = tabs.indexOf(state.tab);
      const step = ev.shift ? -1 : 1;
      state.tab = tabs[(curIdx + step + tabs.length) % tabs.length];
      rerender();
      return;
    }

    if (ev.name === 'up' || ev.name === 'k') {
      stepSelected(-1);
      rerender();
      return;
    }
    if (ev.name === 'down' || ev.name === 'j') {
      stepSelected(1);
      rerender();
      return;
    }

    if (ev.sequence === '/') {
      if (state.tab !== 'models' && state.tab !== 'sessions') {
        state.tab = 'models';
      }
      state.searchActive = true;
      rerender();
      return;
    }

    if (ev.sequence === 't') {
      const idx = PERIOD_CYCLE.indexOf(state.period);
      state.period = PERIOD_CYCLE[(idx + 1) % PERIOD_CYCLE.length];
      state.selectedDayIdx = 0;
      state.statusMessage = `Period: ${state.period}`;
      rerender();
      return;
    }

    if (ev.sequence === 'T') {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      state.statusMessage = `Theme: ${state.theme}`;
      rerender();
      return;
    }

    if (ev.sequence === 'L') {
      const next = toggleLocale();
      state.statusMessage = `Language: ${next}`;
      rerender();
      return;
    }

    if (ev.sequence === 'g' || ev.sequence === 'G') {
      state.group = state.group === 'variant' ? 'model' : 'variant';
      state.selectedModelIdx = 0;
      state.statusMessage = state.group === 'model' ? 'Grouped by Models' : 'Grouped by Variants';
      rerender();
      return;
    }

    if (ev.sequence === 'f' || ev.sequence === 'F') {
      const allTools = computeTuiViewData(payload, { ...state, toolFilter: null }).catalog.allTools;
      if (!allTools.length) return;
      if (!state.toolFilter) {
        state.toolFilter = allTools[0];
      } else {
        const idx = allTools.indexOf(state.toolFilter);
        state.toolFilter = idx >= 0 && idx + 1 < allTools.length ? allTools[idx + 1] : null;
      }
      state.selectedModelIdx = 0;
      state.selectedDayIdx = 0;
      state.selectedSessionIdx = 0;
      state.statusMessage = state.toolFilter ? `Tool: ${state.toolFilter}` : 'Tools: All';
      rerender();
      return;
    }

    if ((ev.name === 'return' || ev.name === 'enter') && state.tab === 'tools') {
      const data = computeTuiViewData(payload, state);
      const sel = data.tools[state.selectedToolIdx];
      if (sel) {
        state.toolFilter = state.toolFilter === sel.tool ? null : sel.tool;
        state.statusMessage = state.toolFilter ? `Isolated: ${state.toolFilter}` : 'Tools: All';
        rerender();
      }
      return;
    }

    if (ev.sequence === 's' || ev.sequence === 'S') {
      if (state.tab === 'models') {
        const idx = MODEL_SORT_CYCLE.indexOf(state.modelSort);
        state.modelSort = MODEL_SORT_CYCLE[(idx + 1) % MODEL_SORT_CYCLE.length];
        state.selectedModelIdx = 0;
        state.statusMessage = `Sort: ${state.modelSort}`;
        rerender();
      } else if (state.tab === 'sessions') {
        state.sessionSort = state.sessionSort === 'recent' ? 'cost' : 'recent';
        state.selectedSessionIdx = 0;
        state.statusMessage = `Sessions: ${state.sessionSort}`;
        rerender();
      }
      return;
    }

    if (state.tab === 'daily') {
      if (ev.sequence === 'd') {
        state.dailyGranularity = 'daily';
        rerender();
        return;
      }
      if (ev.sequence === 'h') {
        state.dailyGranularity = 'hourly';
        rerender();
        return;
      }
      if (ev.sequence === 'm') {
        state.dailyGranularity = 'monthly';
        rerender();
        return;
      }
    }

    if (ev.sequence === 'r' || ev.sequence === 'R') {
      if (options.onRefresh) {
        try {
          payload = options.onRefresh();
          state.statusMessage = `Refreshed (${payload.records.length} records)`;
        } catch {
          state.statusMessage = 'Refresh failed';
        }
        rerender();
      }
      return;
    }

    if (ev.sequence === 'e' || ev.sequence === 'c') {
      const fmt: 'json' | 'csv' = ev.sequence === 'c' ? 'csv' : 'json';
      try {
        const outFile = options.onExport
          ? options.onExport(fmt, state.period, state.toolFilter)
          : runExportCommand({
              format: fmt,
              outPath: fmt === 'json' ? 'usage.v2.json' : 'token_goblin_usage.csv',
              period: state.period,
              tools: state.toolFilter ? [state.toolFilter] : undefined,
              refresh: false,
            }).outPath;
        state.statusMessage = `Exported -> ${outFile}`;
      } catch {
        state.statusMessage = `Export (${fmt}) failed`;
      }
      rerender();
    }
  };

  const handleResize = () => rerender();

  renderer.keyInput.on('keypress', handleKeypress);
  renderer.on('resize', handleResize);
  rerender();

  return {
    getState: () => state,
    setPayload: (next: TokenGoblinPayload) => {
      payload = next;
      rerender();
    },
    rerender,
    unmount: () => {
      renderer.keyInput.off('keypress', handleKeypress);
      renderer.off('resize', handleResize);
      if (shell) {
        renderer.root.remove(shell);
        shell.destroyRecursively();
        shell = null;
      }
    },
  };
}
