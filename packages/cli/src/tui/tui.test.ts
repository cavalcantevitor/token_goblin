import { describe, expect, it } from 'bun:test';
import { createTestRenderer } from '@opentui/core/testing';
import { loadPayload } from '../data/source';
import { mountTokenGoblinTui } from './app';

describe('OpenTUI Token Goblin dashboard', () => {
  it('renders all 6 tabs, search, period cycling, grouping, export, and help overlay headlessly', async () => {
    const { payload } = loadPayload({ demo: true });
    const setup = await createTestRenderer({ width: 140, height: 40, kittyKeyboard: true });
    let exportedFmt: string | null = null;
    let quitCalled = false;

    const controller = mountTokenGoblinTui(setup.renderer, {
      payload,
      initialPeriod: '30d',
      skipWhatsNew: true,
      onExport: fmt => {
        exportedFmt = fmt;
        return `/tmp/mock.${fmt}`;
      },
      onQuit: () => {
        quitCalled = true;
      },
    });

    try {
      await setup.renderOnce();
      const overviewFrame = setup.captureCharFrame();
      expect(overviewFrame).toContain('token-goblin');
      expect(overviewFrame).toContain('[1] Overview');
      expect(overviewFrame).toContain('Token & Cost Breakdown');
      expect(overviewFrame).toContain('Activity Heatmap');
      expect(overviewFrame).toContain('14d Spend Pulse');

      // Switch to Models tab (key 2) + navigate down + toggle grouping
      setup.mockInput.pressKey('2');
      await setup.renderOnce();
      const modelsFrame = setup.captureCharFrame();
      expect(modelsFrame).toContain('Models & Reasoning Variants');
      expect(modelsFrame).toContain('Inspector:');

      setup.mockInput.pressKey('j');
      await setup.renderOnce();
      expect(controller.getState().selectedModelIdx).toBe(1);

      setup.mockInput.pressKey('g');
      await setup.renderOnce();
      expect(controller.getState().group).toBe('model');

      // Search mode
      setup.mockInput.pressKey('/');
      setup.mockInput.pressKey('g');
      setup.mockInput.pressKey('p');
      setup.mockInput.pressKey('t');
      setup.mockInput.pressEnter();
      await setup.renderOnce();
      expect(controller.getState().search).toBe('gpt');

      // Clear search via Esc
      setup.mockInput.pressEscape();
      await setup.renderOnce();
      expect(controller.getState().search).toBe('');

      // Switch to Daily tab (key 3) and test Hourly / Monthly toggles
      setup.mockInput.pressKey('3');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Daily Spend & Token Mix');

      setup.mockInput.pressKey('h');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('24-Hour Spend Pulse');

      setup.mockInput.pressKey('m');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Monthly Spend & Token Mix');

      // Tools tab (key 4)
      setup.mockInput.pressKey('4');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Harnesses & Billing Breakdown');

      // Sessions tab (key 5)
      setup.mockInput.pressKey('5');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Session Inspector');

      // Hermes tab (key 6) — present in demo dataset
      setup.mockInput.pressKey('6');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Hermes Model Behavior');

      // Period cycle + Export JSON + Help overlay + Quit
      setup.mockInput.pressKey('t');
      await setup.renderOnce();
      expect(controller.getState().period).toBe('90d');

      setup.mockInput.pressKey('e');
      await setup.renderOnce();
      expect(exportedFmt).toBe('json');
      expect(setup.captureCharFrame()).toContain('Exported -> /tmp/mock.json');

      setup.mockInput.pressKey('?');
      await setup.renderOnce();
      expect(setup.captureCharFrame()).toContain('Keyboard Shortcuts');

      setup.mockInput.pressEscape();
      await setup.renderOnce();
      expect(controller.getState().showHelp).toBe(false);

      setup.mockInput.pressKey('q');
      expect(quitCalled).toBe(true);
    } finally {
      controller.unmount();
      await setup.dispose();
    }
  });

  it("renders What's New overlay and dismisses it with Enter", async () => {
    const { payload } = loadPayload({ demo: true });
    const setup = await createTestRenderer({ width: 140, height: 40, kittyKeyboard: true });
    const controller = mountTokenGoblinTui(setup.renderer, {
      payload,
      initialPeriod: '30d',
      forceWhatsNew: true,
    });

    try {
      await setup.renderOnce();
      expect(controller.getState().showWhatsNew).toBe(true);
      expect(setup.captureCharFrame()).toContain("What's New");

      setup.mockInput.pressEnter();
      await setup.renderOnce();
      expect(controller.getState().showWhatsNew).toBe(false);
      expect(setup.captureCharFrame()).toContain('Token & Cost Breakdown');
    } finally {
      controller.unmount();
      await setup.dispose();
    }
  });
});
