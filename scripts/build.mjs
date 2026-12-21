import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

// Only public files belong in the deployment. Keep source and project notes private.
const files = new Set();
const rootFile = /^(?:[^.][^/]*\.(?:html|css|js)|Krish-Mehta-CV\.pdf|robots\.txt|sitemap\.xml)$/;
const asset = /\.(?:avif|css|gif|ico|jpe?g|js|json|mp4|png|svg|webm|webp|woff2?|txt)$/i;

function collect(dir) {
  for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory() && (dir || path === 'assets')) collect(path);
    if (entry.isFile() && (dir ? asset : rootFile).test(entry.name)) files.add(path);
  }
}
collect('');
if (!files.has('index.html')) throw new Error('Missing index.html');

// Reject a broken page before it can replace the working deployment.
for (const path of files) {
  if (!/\.(html|css)$/.test(path)) continue;
  const references = path.endsWith('.css')
    ? /url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi
    : /\s(?:href|src|data-banner)\s*=\s*["']([^"']+)["']/gi;
  const base = new URL(path, 'https://krishvmehta.com/');
  for (const [, value] of readFileSync(path, 'utf8').matchAll(references)) {
    if (/^(?:#|\/\/|[a-z]+:)/i.test(value)) continue;
    const target = decodeURIComponent(new URL(value, base).pathname.slice(1)) || 'index.html';
    if (!files.has(target) && !files.has(target + '.html')) {
      throw new Error(path + ' links to a missing file: ' + value);
    }
  }
}

rmSync('dist', { recursive: true, force: true });
for (const path of files) {
  const output = 'dist/' + path;
  mkdirSync(dirname(output), { recursive: true });
  copyFileSync(path, output);
}
console.log('Prepared ' + files.size + ' public files in dist/');
