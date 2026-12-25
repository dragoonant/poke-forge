#!/usr/bin/env node
/**
 * Smart 3x3 Grid Auto-Slicer for Gemini Nano Banana 3 Card Sheets.
 * Detects exact black divider bands on each 4K 3x3 sheet, trims safely inside
 * every cell to eliminate hairline borders, writes high-res PNG masters to
 * art/masters/<slug>.png and 512x384 WebP card textures to public/art/cards/<slug>.webp.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const PLAN_PATH = path.resolve('art/audition/gemini/sheets-plan.json');
const MASTERS_DIR = path.resolve('art/masters');
const OUT_DIR = path.resolve('public/art/cards');
fs.mkdirSync(MASTERS_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const onlyId = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const skipSingles = args.includes('--skip-singles');

/**
 * Find a dark divider band along an axis near [searchStart, searchEnd].
 * Returns [bandStart, bandEnd] (inclusive).
 */
function findDividerBand(means, searchStart, searchEnd, fallbackCenter) {
  let minVal = Infinity;
  let minIdx = fallbackCenter;
  for (let i = searchStart; i <= searchEnd; i++) {
    if (means[i] < minVal) {
      minVal = means[i];
      minIdx = i;
    }
  }
  // If we found a clear dark line (< 25 avg luma), expand tightly (max +/-10px) so dark art backgrounds never widen the cut
  if (minVal < 25) {
    let lo = minIdx;
    let hi = minIdx;
    const maxLo = Math.max(searchStart, minIdx - 10);
    const maxHi = Math.min(searchEnd, minIdx + 10);
    while (lo > maxLo && means[lo - 1] < 25) lo--;
    while (hi < maxHi && means[hi + 1] < 25) hi++;
    return { lo, hi, minVal, found: true };
  }
  return { lo: fallbackCenter - 2, hi: fallbackCenter + 2, minVal, found: false };
}

function findOuterTrim(means, fromStart, maxScan) {
  const n = means.length;
  if (fromStart) {
    let i = 0;
    while (i < maxScan && means[i] < 28) i++;
    return i;
  } else {
    let i = n - 1;
    while (i > n - 1 - maxScan && means[i] < 28) i--;
    return i + 1;
  }
}

async function detectGridBounds(filePath) {
  const { data, info } = await sharp(filePath)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const W = info.width;
  const H = info.height;

  const colMeans = new Float64Array(W);
  const rowMeans = new Float64Array(H);

  for (let y = 0; y < H; y++) {
    let rSum = 0;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const v = data[rowOff + x];
      rSum += v;
      colMeans[x] += v;
    }
    rowMeans[y] = rSum / W;
  }
  for (let x = 0; x < W; x++) colMeans[x] /= H;

  const x0 = findOuterTrim(colMeans, true, Math.floor(W * 0.03));
  const x3 = findOuterTrim(colMeans, false, Math.floor(W * 0.03));
  const y0 = findOuterTrim(rowMeans, true, Math.floor(H * 0.03));
  const y3 = findOuterTrim(rowMeans, false, Math.floor(H * 0.03));

  const effW = x3 - x0;
  const effH = y3 - y0;

  const v1 = findDividerBand(
    colMeans,
    x0 + Math.floor(effW * 0.29),
    x0 + Math.floor(effW * 0.375),
    x0 + Math.round(effW / 3)
  );
  const v2 = findDividerBand(
    colMeans,
    x0 + Math.floor(effW * 0.625),
    x0 + Math.floor(effW * 0.71),
    x0 + Math.round((effW * 2) / 3)
  );
  const h1 = findDividerBand(
    rowMeans,
    y0 + Math.floor(effH * 0.29),
    y0 + Math.floor(effH * 0.375),
    y0 + Math.round(effH / 3)
  );
  const h2 = findDividerBand(
    rowMeans,
    y0 + Math.floor(effH * 0.625),
    y0 + Math.floor(effH * 0.71),
    y0 + Math.round((effH * 2) / 3)
  );

  const inset = Math.max(8, Math.round(W * 0.0025)); // ~12px on 4672px sheet
  const colRanges = [
    [x0 + inset, v1.lo - inset],
    [v1.hi + inset, v2.lo - inset],
    [v2.hi + inset, x3 - inset],
  ];
  const rowRanges = [
    [y0 + inset, h1.lo - inset],
    [h1.hi + inset, h2.lo - inset],
    [h2.hi + inset, y3 - inset],
  ];

  return { W, H, colRanges, rowRanges, dividers: { v1, v2, h1, h2 } };
}

async function encodeWebp(srcPathOrBuf, outPath) {
  await sharp(srcPathOrBuf)
    .resize(512, 384, { fit: 'cover', position: 'centre' })
    .webp({ quality: 86 })
    .toFile(outPath);
}

async function main() {
  const plan = JSON.parse(fs.readFileSync(PLAN_PATH, 'utf8'));
  let sliced = 0;

  if (!onlyId && !skipSingles) {
    for (const s of plan.singles) {
      const src = path.resolve(s.file);
      if (!fs.existsSync(src)) throw new Error(`Missing single file: ${src}`);
      const masterPath = path.join(MASTERS_DIR, `${s.slug}.png`);
      const webpPath = path.join(OUT_DIR, `${s.slug}.webp`);
      fs.copyFileSync(src, masterPath);
      await encodeWebp(src, webpPath);
      sliced++;
      console.log(`[SINGLE] ${s.name} -> ${s.slug}.webp`);
    }
  }

  for (const sh of plan.sheets) {
    if (onlyId && sh.id !== onlyId) continue;
    const sheetPath = path.resolve(sh.file);
    if (!fs.existsSync(sheetPath)) {
      console.warn(`[SKIP] Missing sheet: ${sh.id} (${sheetPath})`);
      continue;
    }

    const { W, H, colRanges, rowRanges, dividers } = await detectGridBounds(sheetPath);
    const dOk = dividers.v1.found && dividers.v2.found && dividers.h1.found && dividers.h2.found;
    console.log(
      `[${sh.id}] ${W}x${H} dividers=${dOk ? 'EXACT' : 'FALLBACK'} ` +
        `v=[${dividers.v1.lo}-${dividers.v1.hi}, ${dividers.v2.lo}-${dividers.v2.hi}] ` +
        `h=[${dividers.h1.lo}-${dividers.h1.hi}, ${dividers.h2.lo}-${dividers.h2.hi}]`
    );

    const sheetBuf = fs.readFileSync(sheetPath);
    for (let idx = 0; idx < sh.cards.length; idx++) {
      const card = sh.cards[idx];
      const r = Math.floor(idx / 3);
      const c = idx % 3;
      const [left, right] = colRanges[c];
      const [top, bottom] = rowRanges[r];
      const width = right - left;
      const height = bottom - top;
      if (width < 200 || height < 150) {
        throw new Error(`Invalid crop for ${sh.id} cell ${idx} (${card.name}): ${width}x${height}`);
      }

      const masterPath = path.join(MASTERS_DIR, `${card.slug}.png`);
      const webpPath = path.join(OUT_DIR, `${card.slug}.webp`);

      const cellBuf = await sharp(sheetBuf)
        .extract({ left, top, width, height })
        .png()
        .toBuffer();

      fs.writeFileSync(masterPath, cellBuf);
      await encodeWebp(cellBuf, webpPath);
      sliced++;
    }
  }

  console.log(`Done! Sliced and encoded ${sliced} cards.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
