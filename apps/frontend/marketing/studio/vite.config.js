// The studio by itself: node ../../../../node_modules/vite/bin/vite.js --config vite.config.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export default {
  root: here,
  cacheDir: path.join(here, '../../../../node_modules/.vite-studio'),
  optimizeDeps: { entries: ['index.html', 'figures.html', 'pack.html', 'live.html'] },
  server: { port: 5374, strictPort: true, fs: { allow: [path.join(here, '../../../..')] } },
  build: { target: 'esnext' },
  css: { postcss: {} },
};
