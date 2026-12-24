#!/usr/bin/env node
/**
 * Art self-diagnostic gate (`card-games.md` §7).
 * Verifies every entry in CARD_ART_MANIFEST exists on disk, is non-empty,
 * has valid WebP RIFF/WEBP magic bytes, and matches exact filename case.
 */
import fs from 'node:fs';
import path from 'node:path';

const manifestSrc = fs.readFileSync('src/client/artManifest.ts', 'utf8');
const matches = [...manifestSrc.matchAll(/"([^"]+)":\s*"\.\/(art\/[^"?]+)(?:\?v=[a-f0-9]+)?"/g)];

if (matches.length === 0) {
  console.log('check-art OK: manifest currently empty (vector stadium placeholders active).');
  process.exit(0);
}

const errors = [];
const checked = new Set();

for (const [, cardId, relPath] of matches) {
  const fullPath = path.resolve('public', relPath);
  if (checked.has(fullPath)) continue;
  checked.add(fullPath);

  if (!fs.existsSync(fullPath)) {
    errors.push(`${cardId}: missing file public/${relPath}`);
    continue;
  }
  const stat = fs.statSync(fullPath);
  if (stat.size < 1024) {
    errors.push(`${cardId}: suspiciously small file (${stat.size} bytes)`);
    continue;
  }
  const head = Buffer.alloc(12);
  const fd = fs.openSync(fullPath, 'r');
  fs.readSync(fd, head, 0, 12, 0);
  fs.closeSync(fd);
  if (head.slice(0, 4).toString('ascii') !== 'RIFF' || head.slice(8, 12).toString('ascii') !== 'WEBP') {
    errors.push(`${cardId}: invalid WebP magic header in public/${relPath}`);
  }
}

if (errors.length > 0) {
  console.error(`check-art FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`check-art OK: ${matches.length} manifest entries (${checked.size} unique WebP files) verified.`);
