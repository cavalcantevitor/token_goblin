import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isSingle = process.env.SINGLE_FILE === '1';

export default defineConfig({
  base: './',
  plugins: isSingle ? [viteSingleFile()] : [],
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
