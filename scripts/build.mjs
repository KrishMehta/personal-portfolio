import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));

// Only public files belong in the deployment. Keep source and project notes private.
const files = new Set();
const games = new Set(['the-parapet', 'the-challenges', 'the-gauntlet', 'squad-battle', 'war-games']);
const rootFile = /^(?:[^.][^/]*\.(?:html|css|js)|Krish-Mehta-CV\.pdf)$/;
const asset = /\.(?:avif|css|gif|ico|jpe?g|js|json|mp4|png|svg|webm|webp|woff2?|txt)$/i;

function collect(dir) {
  for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (!dir && entry.name.endsWith('.html') && games.has(entry.name.slice(0, -5))) {
      throw new Error('Reserved page: ' + entry.name);
    }
    if (dir === 'assets' && games.has(entry.name)) throw new Error('Reserved asset directory');
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory() && (dir || path === 'assets')) collect(path);
    if (entry.isFile() && (dir ? asset : rootFile).test(entry.name)) files.add(path);
  }
}

collect('');
for (const file of ['index.html', 'credits.html', 'sibbork.html', 'Krish-Mehta-CV.pdf']) {
  if (!files.has(file)) throw new Error('Missing ' + file);
}

// Reject a broken page before it can replace the working deployment.
for (const path of files) {
  // All scripts here are classic browser scripts. Parse them without running
  // DOM code or instantiating WebGL on the build server.
  if (path.endsWith('.js')) new Script(readFileSync(path, 'utf8'), { filename: path });
  if (!/\.(html|css)$/.test(path)) continue;
  const references = path.endsWith('.css')
    ? /url\(\s*['"]?([^'")\s]+)['"]?\s*\)/gi
    : /\s(?:href|src|data-banner|data-records|property="og:image"\s+content)\s*=\s*["']([^"']+)["']/gi;
  const base = new URL(path, 'https://krishvmehta.com/');
  for (const [reference, value] of readFileSync(path, 'utf8').matchAll(references)) {
    if (value.startsWith('#')) continue;
    const resolved = new URL(value, base);
    if (resolved.origin !== base.origin) continue;
    const target = decodeURIComponent(resolved.pathname.slice(1)) || 'index.html';
    // Each game has its own deployment, including when the portfolio is previewed locally.
    if (
      path === 'index.html' &&
      /^\shref\s*=/i.test(reference) &&
      games.has(target) &&
      value === base.origin + '/' + target
    ) {
      continue;
    }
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
