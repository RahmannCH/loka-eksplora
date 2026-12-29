import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

// Strictly allowlist public deliverables; exclude docs/, supabase/, tests/, scripts/, local stores
const PUBLIC_ENTRIES = [
  'index.html',
  '404.html',
  'favicon.ico',
  'robots.txt',
  'manifest.json',
  'admin',
  'assets',
  'css',
  'js',
  'lib'
];

await rm(DIST, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
await mkdir(DIST, { recursive: true });

for (const entry of PUBLIC_ENTRIES) {
  const src = path.join(ROOT, entry);
  if (!existsSync(src)) {
    console.warn(`[build] skip missing entry: ${entry}`);
    continue;
  }
  await cp(src, path.join(DIST, entry), {
    recursive: true,
    filter: (itemPath) => !path.basename(itemPath).startsWith('.')
  });
}

// Copy only safe public JSON files (exclude .local-*-store.json!)
await mkdir(path.join(DIST, 'data'), { recursive: true });
for (const jsonFile of ['profil-kabinet.json', 'kalender-2027.json', 'organisasi-2027.json', 'proker-2027.json']) {
  const src = path.join(ROOT, 'data', jsonFile);
  if (existsSync(src)) {
    await cp(src, path.join(DIST, 'data', jsonFile));
  }
}

console.log('[build] Kabinet Loka Eksplora 2027 built cleanly into dist/.');
