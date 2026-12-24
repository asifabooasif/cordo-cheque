import { build } from 'esbuild'; import fs from 'node:fs';
const r = await build({ entryPoints: ['public/app.js'], bundle: true, write: false, minify: true, format: 'iife', charset: 'utf8', plugins: [{ name: 'demo', setup(b) { b.onLoad({ filter: /public\/api\.js$/ }, () => ({ contents: fs.readFileSync('scripts/demo-api.js', 'utf8'), resolveDir: 'public', loader: 'js' })); } }] });
let h = fs.readFileSync('public/index.html', 'utf8').replace(/<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n/g, '').replace('<title>CORDO Cheque</title>', '<title>CORDO Cheque preview</title>\n<meta name="claude:search" content="Phone app preview for tracking bank cheques: received, given on and self-written, with due dates, a bank calendar, a scan step and alert settings. Sample data only. Light, rounded, indigo mobile layout.">')
  .replace('<link rel="stylesheet" href="/app.css">', () => `<style>${fs.readFileSync('public/app.css', 'utf8')}</style>`)
  .replace('<div id="app">', '<p style="margin:0;padding:10px 16px;text-align:center;font-size:14px;background:#fdf0d9;color:#6b3f00">Preview with made-up cheques. Nothing is saved.</p><div id="app">')
  .replace('<script type="module" src="/app.js"></script>', () => `<script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/index.html', h);
