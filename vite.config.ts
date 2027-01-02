import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const coreSrc = path.resolve(__dirname, 'packages/core/src');
const isSingle = process.env.SINGLE_FILE === '1';

function inlineThemeBoot(): Plugin {
  return {
    name: 'inline-theme-boot',
    transformIndexHtml(html) {
      if (!isSingle) return html;
      const boot = readFileSync(path.resolve(__dirname, 'public/theme-boot.js'), 'utf8');
      return html.replace('<script src="./theme-boot.js"></script>', `<script>${boot}</script>`);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: isSingle ? [inlineThemeBoot(), viteSingleFile()] : [],
  resolve: {
    alias: [
      { find: '@token-goblin/core/types', replacement: path.join(coreSrc, 'types/payload.ts') },
      { find: '@token-goblin/core/format', replacement: path.join(coreSrc, 'format.ts') },
      { find: '@token-goblin/core/metrics', replacement: path.join(coreSrc, 'metrics.ts') },
      { find: '@token-goblin/core/temporal', replacement: path.join(coreSrc, 'temporal.ts') },
      { find: '@token-goblin/core/whats-new', replacement: path.join(coreSrc, 'whats-new.ts') },
      { find: '@token-goblin/core/analytics', replacement: path.join(coreSrc, 'analytics.ts') },
      { find: '@token-goblin/core/hermes-metrics', replacement: path.join(coreSrc, 'hermes-metrics.ts') },
      { find: '@token-goblin/core/i18n/en', replacement: path.join(coreSrc, 'i18n/locales/en.ts') },
      { find: '@token-goblin/core/i18n/pt-BR', replacement: path.join(coreSrc, 'i18n/locales/pt-BR.ts') },
      { find: '@token-goblin/core/i18n', replacement: path.join(coreSrc, 'i18n/index.ts') },
      { find: '@token-goblin/core/pricing', replacement: path.join(coreSrc, 'pricing.ts') },
      { find: '@token-goblin/core/importers', replacement: path.join(coreSrc, 'importers/index.ts') },
      { find: '@token-goblin/core/exporters', replacement: path.join(coreSrc, 'exporters/index.ts') },
      { find: '@token-goblin/core', replacement: path.join(coreSrc, 'index.ts') },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4173',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: !isSingle,
  },
});
