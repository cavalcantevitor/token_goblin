import { createCliRenderer } from '@opentui/core';
import type { PeriodPreset } from '@token-goblin/core/types';
import { runExportCommand } from '../commands/export';
import { loadPayload } from '../data/source';
import { mountTokenGoblinTui } from './app';
import { DARK_PALETTE } from './theme';

export interface TuiLaunchOptions {
  period: PeriodPreset;
  inputPath?: string;
  demo?: boolean;
  refresh?: boolean;
  noCache?: boolean;
}

export async function launchTui(opts: TuiLaunchOptions): Promise<void> {
  const { payload } = loadPayload({
    inputPath: opts.inputPath,
    demo: opts.demo,
    refresh: opts.refresh,
    noCache: opts.noCache,
  });

  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    screenMode: 'alternate-screen',
    backgroundColor: DARK_PALETTE.bg,
    useMouse: false,
  });

  const controller = mountTokenGoblinTui(renderer, {
    payload,
    initialPeriod: opts.period === 'all' ? '30d' : opts.period,
    version: '0.3.0',
    onRefresh: () =>
      loadPayload({
        inputPath: opts.inputPath,
        demo: opts.demo,
        refresh: !opts.demo && !opts.inputPath,
        noCache: opts.noCache,
      }).payload,
    onExport: (format, period, toolFilter) =>
      runExportCommand({
        format,
        outPath: format === 'json' ? 'usage.v2.json' : 'token_goblin_usage.csv',
        period,
        tools: toolFilter ? [toolFilter] : undefined,
        inputPath: opts.inputPath,
        demo: opts.demo,
        refresh: false,
      }).outPath,
    onQuit: () => {
      controller.unmount();
      renderer.destroy();
      process.exit(0);
    },
  });
}

export { mountTokenGoblinTui, type MountTuiOptions, type MountedTuiController } from './app';
export * from './state';
export * from './theme';
