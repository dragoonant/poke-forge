#!/usr/bin/env node
/**
 * 10-Style Cute Anime Audition Runner (M10)
 * Renders all 10 ANIME_STYLES on BOTH an iconic cute Pokémon ("Bulbasaur")
 * AND an iconic Trainer ("Lillie's Determination") via local Flux Studio,
 * and builds two crisp labeled 5x2 contact sheets:
 *   - art/audition/anime-audition-pokemon.png
 *   - art/audition/anime-audition-trainer.png
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { ANIME_STYLES, SUBJECT_BY_NAME } from './subjects.mjs';

const FLUX_URL = process.env.FLUX_URL || 'http://127.0.0.1:7880';
const args = process.argv.slice(2);
const force = args.includes('--force');

const OUT_DIR = path.resolve('art/audition/anime');
const SHEET_DIR = path.resolve('art/audition');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(SHEET_DIR, { recursive: true });

function deterministicSeed(str) {
  const h = crypto.createHash('sha256').update(str).digest();
  return (h.readUInt32BE(0) >>> 0) % 2_000_000_000;
}

async function setFreeAfter(flag) {
  await fetch(`${FLUX_URL}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freeAfter: flag }),
  }).catch(() => {});
}

async function generateFluxImage(prompt, seed) {
  const postRes = await fetch(`${FLUX_URL}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'klein',
      mode: 't2i',
      prompt,
      aspect: '4:3',
      megapixels: 1,
      batch: 1,
      seed,
    }),
  });
  if (!postRes.ok) {
    throw new Error(`Flux POST failed: HTTP ${postRes.status} ${await postRes.text()}`);
  }
  const job = await postRes.json();
  const id = job.id;

  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 1100));
    const stRes = await fetch(`${FLUX_URL}/api/jobs/${id}`);
    const st = await stRes.json();
    if (st.status === 'done' && st.images && st.images.length > 0) {
      const imgRes = await fetch(`${FLUX_URL}/files/${id}/${st.images[0]}`);
      if (!imgRes.ok) throw new Error(`Image fetch failed: HTTP ${imgRes.status}`);
      return Buffer.from(await imgRes.arrayBuffer());
    }
    if (st.status === 'error' || st.status === 'failed' || st.status === 'cancelled') {
      throw new Error(`Flux job ${id} failed: ${JSON.stringify(st.log?.slice(-5) || st)}`);
    }
  }
  throw new Error(`Flux job ${id} timed out`);
}

async function buildSheet(items, outPath, title) {
  const cols = 5;
  const rows = 2;
  const tileW = 320;
  const tileH = 240;
  const labelH = 30;
  const headerH = 44;
  const cellH = tileH + labelH;
  const W = cols * tileW;
  const H = headerH + rows * cellH;
  const composites = [];

  const headSvg = Buffer.from(
    `<svg width="${W}" height="${headerH}"><rect width="${W}" height="${headerH}" fill="#081224"/><text x="16" y="29" font-family="sans-serif" font-size="20" font-weight="bold" fill="#7dd3fc">${title.replace(/&/g, '&amp;')}</text></svg>`
  );
  composites.push({ input: headSvg, left: 0, top: 0 });

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const cx = (i % cols) * tileW;
    const cy = headerH + Math.floor(i / cols) * cellH;
    const thumb = await sharp(it.file).resize(tileW - 10, tileH - 10, { fit: 'cover' }).png().toBuffer();
    composites.push({ input: thumb, left: cx + 5, top: cy + 5 });
    const safeLabel = it.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 36);
    const svg = Buffer.from(
      `<svg width="${tileW}" height="${labelH}"><rect width="${tileW}" height="${labelH}" fill="#0b1628"/><text x="8" y="20" font-family="sans-serif" font-size="13" font-weight="bold" fill="#f8fafc">${safeLabel}</text></svg>`
    );
    composites.push({ input: svg, left: cx, top: cy + tileH });
  }

  await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 6, g: 13, b: 25, alpha: 1 } },
  })
    .composite(composites)
    .png()
    .toFile(outPath);
  console.log(`Built contact sheet: ${outPath}`);
}

const SUBJECTS = [
  { key: 'pokemon', cardName: 'Bulbasaur', sheetTitle: 'POKE FORGE — 10 Cute Anime Styles (Pokemon: Bulbasaur)' },
  { key: 'trainer', cardName: "Lillie's Determination", sheetTitle: "POKE FORGE — 10 Cute Anime Styles (Trainer: Lillie's Determination)" },
];

async function main() {
  await setFreeAfter(false);
  try {
    for (const target of SUBJECTS) {
      const subj = SUBJECT_BY_NAME[target.cardName];
      if (!subj) throw new Error(`Missing subject for ${target.cardName}`);
      const items = [];
      for (const st of ANIME_STYLES) {
        const outPng = path.join(OUT_DIR, `${target.key}-style-${st.id}.png`);
        if (force || !fs.existsSync(outPng)) {
          const prompt = `${st.prefix}, ${subj}, ${st.suffix}`;
          const seed = deterministicSeed(`anime-audition-${target.key}-${st.id}`);
          const t0 = Date.now();
          const buf = await generateFluxImage(prompt, seed);
          fs.writeFileSync(outPng, buf);
          console.log(`[${target.key} #${st.id}] ${st.name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
        } else {
          console.log(`[${target.key} #${st.id}] ${st.name} (cached)`);
        }
        items.push({ label: `#${st.id}: ${st.name}`, file: outPng });
      }
      await buildSheet(items, path.join(SHEET_DIR, `anime-audition-${target.key}.png`), target.sheetTitle);
    }
  } finally {
    await setFreeAfter(true);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
