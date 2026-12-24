#!/usr/bin/env node
/**
 * Local Flux Studio Playmat Generator (M9 — Championship Arena Stadium Mat)
 * Generates a 16:9 top-down woven tabletop playmat texture, crops bottom 4%,
 * encodes 1280x720 WebP to public/art/playmat/stadium-mat.webp, and wires
 * STADIUM_ART_MANIFEST in src/client/artManifest.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const FLUX_URL = process.env.FLUX_URL || 'http://127.0.0.1:7880';
const args = process.argv.slice(2);
const force = args.includes('--force');
const seedIdx = args.indexOf('--seed');
const seed = seedIdx >= 0 ? Number(args[seedIdx + 1]) : 90427181;

const MASTER_PATH = path.resolve('art/masters/stadium-mat.png');
const OUT_DIR = path.resolve('public/art/playmat');
const OUT_PATH = path.join(OUT_DIR, 'stadium-mat.webp');
fs.mkdirSync(path.dirname(MASTER_PATH), { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const PROMPT = [
  'Seamless full-bleed overhead background surface texture of a championship tournament arena battle mat filling 100 percent of the frame with no outer table or margins,',
  'rich deep ruby-crimson upper half transitioning into vibrant sapphire-cobalt lower half across a sleek luminous cyan-white horizontal center horizon line,',
  'subtle woven neoprene fabric micro-grain and faint futuristic geometric hexagonal arena pattern under dramatic stadium floodlight glow,',
  'centered glowing circular energy arena ring dead-center on the horizontal horizon line, symmetrical left-to-right,',
  'clean atmospheric dark outer corners for contrast behind trading cards, no vertical center line, no side hoops, no frames, no borders, no objects,',
  'completely wordless and untitled, zero letters, zero numbers, zero text, zero watermarks, zero creatures, edge-to-edge full-bleed.',
].join(' ');

async function generateFluxPlaymat(prompt, useSeed) {
  console.log(`Submitting Flux playmat job (seed=${useSeed}, 16:9, 2 MP)...`);
  const postRes = await fetch(`${FLUX_URL}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'klein',
      mode: 't2i',
      prompt,
      aspect: '16:9',
      megapixels: 2,
      batch: 1,
      seed: useSeed,
    }),
  });
  if (!postRes.ok) {
    throw new Error(`Flux POST failed: HTTP ${postRes.status} ${await postRes.text()}`);
  }
  const job = await postRes.json();
  const id = job.id;

  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 1500));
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

function updateManifestWithPlaymat() {
  const manifestPath = path.resolve('src/client/artManifest.ts');
  let src = fs.readFileSync(manifestPath, 'utf8');
  const hash = crypto.createHash('sha1').update(fs.readFileSync(OUT_PATH)).digest('hex').slice(0, 8);
  const stadiumBlock = `export const STADIUM_ART_MANIFEST: Record<string, string> = {\n  "default": "./art/playmat/stadium-mat.webp?v=${hash}"\n};`;
  src = src.replace(/export const STADIUM_ART_MANIFEST: Record<string, string> = \{[\s\S]*?\};/, stadiumBlock);
  fs.writeFileSync(manifestPath, src, 'utf8');
  console.log(`Wired STADIUM_ART_MANIFEST.default -> ./art/playmat/stadium-mat.webp?v=${hash}`);
}

async function main() {
  if (!force && fs.existsSync(OUT_PATH) && fs.statSync(OUT_PATH).size > 10_000) {
    console.log(`Playmat already exists at ${OUT_PATH} (pass --force to re-roll).`);
    updateManifestWithPlaymat();
    return;
  }

  const pngBuf = await generateFluxPlaymat(PROMPT, seed);
  fs.writeFileSync(MASTER_PATH, pngBuf);

  const meta = await sharp(pngBuf).metadata();
  const w = meta.width || 1920;
  const h = meta.height || 1080;
  const cropH = Math.floor(h * 0.96);

  await sharp(pngBuf)
    .extract({ left: 0, top: 0, width: w, height: cropH })
    .resize(1280, 720, { fit: 'cover', position: 'centre' })
    .webp({ quality: 85 })
    .toFile(OUT_PATH);

  const sz = fs.statSync(OUT_PATH).size;
  console.log(`Encoded ${OUT_PATH} (${(sz / 1024).toFixed(1)} KB, 1280x720 WebP).`);
  updateManifestWithPlaymat();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
