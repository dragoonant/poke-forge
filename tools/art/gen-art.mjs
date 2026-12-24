#!/usr/bin/env node
/**
 * Local Flux Studio Card Art Generator (M5)
 * Supports:
 *   --dry-run   Print plan with zero network calls
 *   --audition  Generate 10-style audition on Dragapult ex + labeled contact sheet
 *   --sample N  Generate first N missing cards
 *   --only NAME Generate exact card name
 *   --force     Archive existing master before re-rolling
 *   --sheet     Rebuild 4x4 QC contact sheets from existing WebP renders
 *   --manifest  Rebuild src/client/artManifest.ts from existing WebP files
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { ANIME_STYLES, AUDITION_STYLES, DEFAULT_STYLE_ID, SUBJECT_BY_NAME } from './subjects.mjs';

const FLUX_URL = process.env.FLUX_URL || 'http://127.0.0.1:7880';
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const runAudition = args.includes('--audition');
const force = args.includes('--force');
const onlySheet = args.includes('--sheet');
const onlyManifest = args.includes('--manifest');
const sampleIdx = args.indexOf('--sample');
const limit = sampleIdx >= 0 ? Number(args[sampleIdx + 1]) : Infinity;
const onlyIdx = args.indexOf('--only');
const onlyName = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const styleIdx = args.indexOf('--style');
const styleId = styleIdx >= 0 ? args[styleIdx + 1] : DEFAULT_STYLE_ID;

const STYLE =
  ANIME_STYLES.find(s => s.id === styleId) ||
  AUDITION_STYLES.find(s => s.id === styleId);
if (!STYLE) throw new Error(`Unknown style id: ${styleId}`);

function buildPromptForCard(card, subj) {
  if ('prefix' in STYLE) {
    let prefix = STYLE.prefix;
    if (card.supertype === 'Pokemon') {
      prefix =
        'polished vibrant 2D Japanese anime collector illustration of a cute non-human fantasy monster creature, appealing expressive monster proportions, radiant jewel-like anime eyes';
    } else if (!(card.supertype === 'Trainer' && card.trainerSubtype === 'Supporter')) {
      prefix =
        'polished vibrant 2D Japanese anime collector illustration, iconic bright stylized anime item and scenery art';
    }
    return `${prefix}, ${subj}, ${STYLE.suffix}`;
  }
  return `${subj}, ${STYLE.clause}`;
}

const MASTERS_DIR = path.resolve('art/masters');
const AUDITION_DIR = path.resolve('art/audition');
const OUT_DIR = path.resolve('public/art/cards');
fs.mkdirSync(MASTERS_DIR, { recursive: true });
fs.mkdirSync(AUDITION_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

// Read cards cleanly from generated TS file
const cardsTs = fs.readFileSync('src/data/cards.generated.ts', 'utf8');
const cardPairs = JSON.parse(cardsTs.slice(cardsTs.indexOf('= [') + 2, cardsTs.lastIndexOf(']') + 1)).map(c => ({
  id: c.id,
  name: c.name,
  supertype: c.supertype,
  trainerSubtype: c.trainerSubtype || null,
}));

function slugOf(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const uniqueCards = [];
const seenSlugs = new Set();
for (const cp of cardPairs) {
  const slug = slugOf(cp.name);
  if (!seenSlugs.has(slug)) {
    seenSlugs.add(slug);
    uniqueCards.push({
      slug,
      name: cp.name,
      sampleId: cp.id,
      supertype: cp.supertype,
      trainerSubtype: cp.trainerSubtype,
    });
  }
}

function deterministicSeed(str, offset = 0) {
  const h = crypto.createHash('sha256').update(str).digest();
  return ((h.readUInt32BE(0) + offset * 9973) >>> 0) % 2_000_000_000;
}

async function setFreeAfter(flag) {
  await fetch(`${FLUX_URL}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ freeAfter: flag }),
  }).catch(() => {});
}

async function generateFluxImage(prompt, seed, aspect = '4:3') {
  const postRes = await fetch(`${FLUX_URL}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'klein',
      mode: 't2i',
      prompt,
      aspect,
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
    await new Promise(r => setTimeout(r, 1200));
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

/** Crop bottom 5% (strips stray model signatures per card-games.md §7) and encode 512x384 WebP. */
async function encodeCardWebp(pngBuf, outPath) {
  const meta = await sharp(pngBuf).metadata();
  const w = meta.width || 1024;
  const h = meta.height || 768;
  const cropH = Math.floor(h * 0.95);
  await sharp(pngBuf)
    .extract({ left: 0, top: 0, width: w, height: cropH })
    .resize(512, 384, { fit: 'cover', position: 'centre' })
    .webp({ quality: 84 })
    .toFile(outPath);
}

function writeManifest() {
  const map = {};
  for (const cp of cardPairs) {
    const slug = slugOf(cp.name);
    const wp = path.join(OUT_DIR, `${slug}.webp`);
    if (fs.existsSync(wp)) {
      const hash = crypto.createHash('sha1').update(fs.readFileSync(wp)).digest('hex').slice(0, 8);
      map[cp.id] = `./art/cards/${slug}.webp?v=${hash}`;
    }
  }
  const stadiumMap = {};
  const matPath = path.resolve('public/art/playmat/stadium-mat.webp');
  if (fs.existsSync(matPath)) {
    const mHash = crypto.createHash('sha1').update(fs.readFileSync(matPath)).digest('hex').slice(0, 8);
    stadiumMap.default = `./art/playmat/stadium-mat.webp?v=${mHash}`;
  }
  const ts = `// Auto-generated by tools/art/gen-art.mjs — content-hashed WebP card art manifest.\nexport const CARD_ART_MANIFEST: Record<string, string> = ${JSON.stringify(map, null, 2)};\n\nexport const STADIUM_ART_MANIFEST: Record<string, string> = ${JSON.stringify(stadiumMap, null, 2)};\n\nexport function getCardArtUrl(cardId: string): string | null {\n  return CARD_ART_MANIFEST[cardId] || null;\n}\n`;
  fs.writeFileSync('src/client/artManifest.ts', ts, 'utf8');
  console.log(`Updated src/client/artManifest.ts (${Object.keys(map).length}/${cardPairs.length} card IDs wired).`);
}

async function buildContactSheets(items, outPrefix, cols = 4, rows = 4) {
  const tileW = 280;
  const tileH = 210;
  const labelH = 26;
  const cellH = tileH + labelH;
  const perSheet = cols * rows;

  const sheets = [];
  for (let s = 0; s < items.length; s += perSheet) {
    const slice = items.slice(s, s + perSheet);
    const actualRows = Math.ceil(slice.length / cols);
    const W = cols * tileW;
    const H = actualRows * cellH;
    const composites = [];

    for (let i = 0; i < slice.length; i++) {
      const it = slice[i];
      if (!fs.existsSync(it.file)) continue;
      const cx = (i % cols) * tileW;
      const cy = Math.floor(i / cols) * cellH;
      const thumb = await sharp(it.file).resize(tileW - 8, tileH - 8, { fit: 'cover' }).png().toBuffer();
      composites.push({ input: thumb, left: cx + 4, top: cy + 4 });
      const safeLabel = it.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 32);
      const svg = Buffer.from(
        `<svg width="${tileW}" height="${labelH}"><rect width="${tileW}" height="${labelH}" fill="#0b1628"/><text x="8" y="18" font-family="sans-serif" font-size="13" font-weight="bold" fill="#e2e8f0">${safeLabel}</text></svg>`
      );
      composites.push({ input: svg, left: cx, top: cy + tileH });
    }

    const sheetPath = path.join(AUDITION_DIR, `${outPrefix}-${Math.floor(s / perSheet) + 1}.png`);
    await sharp({
      create: { width: W, height: H, channels: 4, background: { r: 6, g: 13, b: 25, alpha: 1 } },
    })
      .composite(composites)
      .png()
      .toFile(sheetPath);
    sheets.push(sheetPath);
  }
  console.log(`Built ${sheets.length} contact sheet(s): ${sheets.map(p => path.basename(p)).join(', ')}`);
}

if (onlyManifest) {
  writeManifest();
  process.exit(0);
}

if (onlySheet) {
  const items = uniqueCards.map(u => ({
    label: u.name,
    file: path.join(OUT_DIR, `${u.slug}.webp`),
  }));
  await buildContactSheets(items, 'cards-sheet', 4, 4);
  process.exit(0);
}

if (runAudition) {
  const subjectName = 'Dragapult ex';
  const subjectClause = SUBJECT_BY_NAME[subjectName];
  console.log(`Running 10-style audition on "${subjectName}"...`);
  if (dryRun) {
    for (const st of AUDITION_STYLES) {
      console.log(`  [${st.id}] ${st.name}: ${subjectClause}, ${st.clause}`);
    }
    process.exit(0);
  }
  await setFreeAfter(false);
  const auditionItems = [];
  for (const st of AUDITION_STYLES) {
    const outPng = path.join(AUDITION_DIR, `style-${st.id}.png`);
    if (!fs.existsSync(outPng) || force) {
      const prompt = `${subjectClause}, ${st.clause}`;
      const seed = deterministicSeed(`audition-${st.id}`);
      const t0 = Date.now();
      const buf = await generateFluxImage(prompt, seed, '4:3');
      fs.writeFileSync(outPng, buf);
      console.log(`  [${st.id}] ${st.name} rendered in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    } else {
      console.log(`  [${st.id}] ${st.name} (cached)`);
    }
    auditionItems.push({ label: `${st.id}: ${st.name}`, file: outPng });
  }
  await setFreeAfter(true);
  await buildContactSheets(auditionItems, 'style-audition', 5, 2);
  process.exit(0);
}

// Main card batch generation
let queue = uniqueCards.filter(u => {
  if (onlyName && u.name.toLowerCase() !== onlyName.toLowerCase() && u.slug !== onlyName.toLowerCase()) return false;
  const outPath = path.join(OUT_DIR, `${u.slug}.webp`);
  if (!force && fs.existsSync(outPath)) return false;
  return true;
});

if (Number.isFinite(limit)) queue = queue.slice(0, limit);

console.log(`Art batch plan: style=${STYLE.id} (${STYLE.name}), ${queue.length} cards to render (${uniqueCards.length} total unique).`);
if (dryRun) {
  for (const u of queue.slice(0, 10)) {
    console.log(`  ${u.slug}: ${buildPromptForCard(u, SUBJECT_BY_NAME[u.name])}`);
  }
  if (queue.length > 10) console.log(`  ... and ${queue.length - 10} more`);
  process.exit(0);
}

if (queue.length === 0) {
  writeManifest();
  process.exit(0);
}

await setFreeAfter(false);
let done = 0;
try {
  for (const u of queue) {
    const subj = SUBJECT_BY_NAME[u.name];
    if (!subj) throw new Error(`Missing subject for ${u.name}`);
    const prompt = buildPromptForCard(u, subj);
    const seedOffset = force ? 500 : 0;
    const seed = deterministicSeed(`${u.slug}-style-${STYLE.id}`, seedOffset);
    const masterPath = path.join(MASTERS_DIR, `${u.slug}.png`);
    const outPath = path.join(OUT_DIR, `${u.slug}.webp`);

    if (force && fs.existsSync(masterPath)) {
      fs.renameSync(masterPath, path.join(MASTERS_DIR, `${u.slug}.prev-${Date.now()}.png`));
    }

    const t0 = Date.now();
    const pngBuf = await generateFluxImage(prompt, seed, '4:3');
    fs.writeFileSync(masterPath, pngBuf);
    await encodeCardWebp(pngBuf, outPath);
    done++;
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`[${done}/${queue.length}] ${u.name} -> ${u.slug}.webp (${sec}s)`);

    // Update manifest periodically so progress is never lost
    if (done % 15 === 0 || done === queue.length) {
      writeManifest();
    }
  }
} finally {
  await setFreeAfter(true);
}

const allItems = uniqueCards.map(u => ({ label: u.name, file: path.join(OUT_DIR, `${u.slug}.webp`) }));
await buildContactSheets(allItems, 'cards-sheet', 4, 4);
writeManifest();
