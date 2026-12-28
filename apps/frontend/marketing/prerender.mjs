// The last step of the build: writes each page's words into its HTML file. Without this a visitor's
// browser still draws the page, but search engines and AI tools that don't run scripts see an empty one.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pageMeta } from './src/data/page-meta.js';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }; // Node has none to use here
const dist = new URL('./dist/', import.meta.url);
const server = new URL('./node_modules/.prerender/', import.meta.url);
const { render } = await import(new URL('entry-server.js', server));

const EMPTY = '<div id="root"></div>';
for (const path of [...Object.keys(pageMeta), '/404']) {
  const file = new URL(path === '/' ? 'index.html' : `${path.slice(1)}.html`, dist);
  const shell = readFileSync(file, 'utf8');
  const html = await render(path);
  if (!shell.includes(EMPTY)) throw new Error(`${file.pathname} has no empty root`);
  if (!/<h1[\s>]/.test(html)) throw new Error(`${path} was written without a heading`);
  writeFileSync(file, shell.replace(EMPTY, () => `<div id="root">${html}</div>`));
  console.log(`${path.padEnd(34)} ${(html.length / 1024).toFixed(0)} kB of page`);
}
rmSync(server, { recursive: true, force: true });
