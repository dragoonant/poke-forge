#!/usr/bin/env node
/**
 * Rule 21 + Rule 8 + Rule 24 automated look & UI hygiene check (per shadowforge `check-look.mjs`).
 * Ensures Poke Forge does NOT reuse sibling skins (Lorecannae, Magitek Wars, Xross Forge)
 * and contains zero native tooltips or pixel-look fonts.
 */
import fs from 'node:fs';
import path from 'node:path';

const errors = [];

// 1. Check CSS against banned sibling tokens (Rule 21 & Rule 29)
const css = fs.readFileSync('src/client/styles.css', 'utf8');
const bannedCss = [
  { pattern: /Cinzel|Alegreya|Press Start 2P|Silkscreen|VT323/i, why: 'Sibling/pixel typeface not allowed in Championship Stadium UI' },
  { pattern: /image-rendering:\s*pixelated/i, why: 'Rule 29: never pixel-look interface' },
  { pattern: /filigree|parchment|clockface|rec-ticker/i, why: 'Rule 21: must not look like Lorecannae / Magitek Wars / Xross Forge' },
];
for (const b of bannedCss) {
  if (b.pattern.test(css)) errors.push(`styles.css matched ${b.pattern}: ${b.why}`);
}
if (!css.includes('user-select: none') || !css.includes('-webkit-touch-callout: none')) {
  errors.push('styles.css missing Rule 24 mobile no-select block');
}

// 2. Check all TSX files for native tooltips (Rule 8: no title="..." or <title>)
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else if (ent.name.endsWith('.tsx')) {
      const txt = fs.readFileSync(p, 'utf8');
      if (/\btitle\s*=\s*["'{]/.test(txt)) {
        errors.push(`${p}: contains native title= tooltip attribute (Rule 8 violation)`);
      }
      if (/<title[\s>]/.test(txt)) {
        errors.push(`${p}: contains SVG/HTML <title> tooltip tag (Rule 8 violation)`);
      }
    }
  }
}
walk('src');

if (errors.length > 0) {
  console.error(`check-look FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log('check-look OK: Championship Stadium skin unique (Rule 21), zero native tooltips (Rule 8), Rule 24/29 verified.');
