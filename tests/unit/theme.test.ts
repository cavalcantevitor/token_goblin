import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  readSavedTheme,
  readThemeParam,
  resolveTheme,
  themeChrome,
} from '../../src/state/theme-resolve';

describe('theme resolution', () => {
  it('lets a URL theme win without treating it as a saved choice', () => {
    expect(resolveTheme({ paramTheme: 'light', savedTheme: 'dark', prefersDark: true })).toEqual({
      theme: 'light',
      followSystem: false,
    });
  });

  it('keeps a saved choice even when the system preference differs', () => {
    expect(resolveTheme({ paramTheme: null, savedTheme: 'light', prefersDark: true })).toEqual({
      theme: 'light',
      followSystem: false,
    });
    expect(resolveTheme({ paramTheme: null, savedTheme: 'dark', prefersDark: false })).toEqual({
      theme: 'dark',
      followSystem: false,
    });
  });

  it('follows the system only when nothing is saved', () => {
    expect(resolveTheme({ paramTheme: null, savedTheme: null, prefersDark: true })).toEqual({
      theme: 'dark',
      followSystem: true,
    });
    expect(resolveTheme({ paramTheme: null, savedTheme: null, prefersDark: false })).toEqual({
      theme: 'light',
      followSystem: true,
    });
  });

  it('reads the current and legacy storage keys', () => {
    const storage = {
      getItem(key: string) {
        if (key === 'llm-cost-v4-theme') return 'light';
        return null;
      },
    };
    expect(readSavedTheme(storage)).toBe('light');
    expect(readSavedTheme({ getItem: () => 'nope' })).toBeNull();
  });

  it('reads theme from the query string or the hash query', () => {
    expect(readThemeParam('?theme=light', '')).toBe('light');
    expect(readThemeParam('', '#tab?theme=dark')).toBe('dark');
    expect(readThemeParam('?theme=sepia', '')).toBeNull();
  });

  it('opts the light theme out of forced dark and keeps dark as dark', () => {
    expect(themeChrome('light')).toEqual({ colorScheme: 'only light', themeColor: '#efeff3' });
    expect(themeChrome('dark')).toEqual({ colorScheme: 'dark', themeColor: '#08080b' });
  });

  it('applies the same first-paint theme from theme-boot.js', () => {
    const source = readFileSync(path.resolve('public/theme-boot.js'), 'utf8');
    const attrs: Record<string, string> = {};
    const metas: Record<string, { content: string; setAttribute(name: string, value: string): void }> = {
      'color-scheme': {
        content: 'dark',
        setAttribute(_name, value) {
          this.content = value;
        },
      },
      'theme-color': {
        content: '#08080b',
        setAttribute(_name, value) {
          this.content = value;
        },
      },
    };
    const context = {
      location: { search: '', hash: '' },
      localStorage: { getItem: () => null },
      window: { matchMedia: () => ({ matches: false }) },
      document: {
        documentElement: {
          setAttribute(name: string, value: string) {
            attrs[name] = value;
          },
        },
        querySelector(selector: string) {
          if (selector.includes('color-scheme')) return metas['color-scheme'];
          if (selector.includes('theme-color')) return metas['theme-color'];
          return null;
        },
      },
      URLSearchParams,
    };
    vm.runInNewContext(source, context);
    expect(attrs['data-theme']).toBe('light');
    expect(metas['color-scheme'].content).toBe('only light');
    expect(metas['theme-color'].content).toBe('#efeff3');
  });
});
