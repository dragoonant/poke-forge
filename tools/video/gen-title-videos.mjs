#!/usr/bin/env node
/**
 * Gemini Omni 1.2 Flash Title-Screen Battle Video Generator for Poke Forge
 * - Uses the installed Gemini API plugin's generate_video.py (google-genai SDK, Interactions API)
 * - Runs all 3 battle video jobs in parallel (--batch --concurrency 3)
 * - Uses our Style #5 card illustrations as reference images so the monsters match Poke Forge's look
 * - Encodes web-ready, muted, fast-start 720p 24fps H.264 MP4s into public/video/battle-1..3.mp4
 * - Updates src/client/titleVideos.ts with content-hashed URLs
 *
 * Usage:
 *   node tools/video/gen-title-videos.mjs --dry-run
 *   node tools/video/gen-title-videos.mjs [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

// Load .env into process.env without ever printing or logging secrets
const envPath = path.resolve('.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');

const RAW_DIR = path.resolve('video/raw');
const OUT_DIR = path.resolve('public/video');
fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const PLUGIN_SCRIPT = path.join(
  os.homedir(),
  '.gemini',
  'config',
  'plugins',
  'gemini-api',
  'skills',
  'gemini-omni-flash-api',
  'scripts',
  'video',
  'generate_video.py'
);

const VIDEO_SPECS = [
  {
    id: 'battle-1',
    label: 'Dragapult ex vs Mega Lucario ex',
    leftCardId: 'TWM-130',
    rightCardId: 'MEG-77',
    refs: [
      path.resolve('public/art/cards/dragapult-ex.webp'),
      path.resolve('public/art/cards/mega-lucario-ex.webp'),
    ],
    duration: 10,
    resolution: '720p',
    prompt:
      'In a single continuous unbroken sweeping shot with no scene cuts, a high-budget glossy 2D Japanese anime battle inside a dramatic twilight championship stadium arena with glowing crimson and cobalt floodlights. On the left, the sleek translucent spectral stealth-dragon creature from the first reference image swoops dynamically through the air launching glowing phantom dragon-fire comets; on the right, the athletic blue-and-black aura jackal fighter with golden energy ribbons from the second reference image leaps forward unleashing a blazing cyan-and-gold aura shockwave. Their elemental attacks collide dead-center in a radiant shockwave of shimmering sparks, floating embers, and dynamic anime energy trails as the camera orbits smoothly around the clash. Use the reference images strictly as creature appearance and glossy anime art style references rather than starting frames. Vibrant anime cel-shading, dynamic lighting, crisp fluid animation, no text, no logos, no UI, no dialogue.',
  },
  {
    id: 'battle-2',
    label: 'Mega Rayquaza ex vs Mega Venusaur ex',
    leftCardId: 'DLR-84',
    rightCardId: 'MEG-3',
    refs: [
      path.resolve('public/art/cards/mega-rayquaza-ex.webp'),
      path.resolve('public/art/cards/mega-venusaur-ex.webp'),
    ],
    duration: 10,
    resolution: '720p',
    prompt:
      'In a single continuous unbroken dramatic low-angle tracking shot with no scene cuts, a glossy 2D Japanese anime championship stadium battle beneath swirling electric night clouds and soaring arena spotlights. Above on the left, the colossal emerald sky-serpent dragon with flowing golden energy streamers from the first reference image dives through swirling emerald wind currents firing a brilliant golden-green dragon beam; below on the right, the armored tropical beast with a giant blooming crimson jungle flower on its back from the second reference image plants its stance and fires a radiant emerald solar beam framed by whipping glowing vines and swirling luminous petals. The twin beams clash in an explosive burst of emerald light and floating sparks across the stadium floor. Use the reference images strictly as creature appearance and glossy anime art style references rather than starting frames. Rich anime animation, vivid colors, crisp clean linework, no text, no logos, no UI, no dialogue.',
  },
  {
    id: 'battle-3',
    label: "Cynthia's Garchomp ex vs Greninja ex",
    leftCardId: 'DRI-104',
    rightCardId: 'TWM-106',
    refs: [
      path.resolve('public/art/cards/cynthia-s-garchomp-ex.webp'),
      path.resolve('public/art/cards/greninja-ex.webp'),
    ],
    duration: 10,
    resolution: '720p',
    prompt:
      'In a single continuous unbroken high-speed anime camera orbit with no scene cuts, a glossy 2D Japanese anime battle inside a sleek illuminated championship arena bathed in electric blue and golden stadium lights. On the left, the fierce navy-blue and crimson finned land-shark dragon from the first reference image charges across the arena floor slashing with glowing violet-crimson dragon claws and kicking up luminous seismic shockwaves; on the right, the agile dark-blue ninja frog with a flowing pink scarf from the second reference image vaults gracefully across shimmering water rings hurling twin spinning translucent azure water shurikens. Water spray, glowing slashes, and sparkling stadium energy collide in midair with fluid high-frame-rate anime action. Use the reference images strictly as creature appearance and glossy anime art style references rather than starting frames. Vibrant glossy anime collector style, dramatic rim lighting, no text, no logos, no UI, no dialogue.',
  },
];

function transcodeWebMp4(inFile, outFile) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      inFile,
      '-an',
      '-vf',
      'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=24',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '25',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outFile,
    ],
    { stdio: 'inherit' }
  );
  return fs.statSync(outFile).size;
}

function updateManifest() {
  const entries = [];
  for (const spec of VIDEO_SPECS) {
    const outPath = path.join(OUT_DIR, `${spec.id}.mp4`);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 16384) {
      const hash = crypto.createHash('sha1').update(fs.readFileSync(outPath)).digest('hex').slice(0, 8);
      entries.push({
        id: spec.id,
        label: spec.label,
        leftCardId: spec.leftCardId,
        rightCardId: spec.rightCardId,
        src: `./video/${spec.id}.mp4?v=${hash}`,
      });
    }
  }
  const manifestPath = path.resolve('src/client/titleVideos.ts');
  const content = `export interface TitleVideoEntry {
  id: string;
  label: string;
  leftCardId: string;
  rightCardId: string;
  src: string;
}

/**
 * Title-screen Pokémon battle video manifest.
 * Populated automatically by tools/video/gen-title-videos.mjs with content-hashed URLs
 * once public/video/battle-1..3.mp4 are generated via Gemini Omni 1.2 Flash.
 */
export const TITLE_VIDEOS: TitleVideoEntry[] = ${JSON.stringify(entries, null, 2)};
`;
  fs.writeFileSync(manifestPath, content, 'utf8');
  console.log(`Updated src/client/titleVideos.ts (${entries.length} battle videos wired).`);
}

if (dryRun) {
  console.log('=== Gemini Omni 1.2 Flash Title Video Plan (DRY RUN) ===');
  console.log(`Plugin script: ${PLUGIN_SCRIPT} (exists: ${fs.existsSync(PLUGIN_SCRIPT)})`);
  for (const s of VIDEO_SPECS) {
    console.log(`- ${s.id}: ${s.label} (${s.duration}s @ ${s.resolution}, refs: ${s.refs.map(r => path.basename(r)).join(', ')})`);
  }
  process.exit(0);
}

if (!fs.existsSync(PLUGIN_SCRIPT)) {
  console.error(`Gemini Omni Flash plugin script not found at ${PLUGIN_SCRIPT}`);
  process.exit(1);
}

if (!process.env.GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY in environment or .env.');
  process.exit(1);
}

const jobs = [];
for (const spec of VIDEO_SPECS) {
  const rawOut = path.join(RAW_DIR, `${spec.id}.mp4`);
  const webOut = path.join(OUT_DIR, `${spec.id}.mp4`);
  if (!force && fs.existsSync(rawOut) && fs.statSync(rawOut).size > 50_000) {
    console.log(`[VIDEO cached] ${spec.id} -> re-encoding web MP4...`);
    const sz = transcodeWebMp4(rawOut, webOut);
    console.log(`  Encoded ${path.basename(webOut)} (${(sz / 1024 / 1024).toFixed(2)} MB)`);
    continue;
  }
  jobs.push({
    prompt: spec.prompt,
    image: spec.refs,
    duration: spec.duration,
    resolution: spec.resolution,
    aspect_ratio: '16:9',
    output: rawOut,
  });
}

if (jobs.length > 0) {
  const batchFile = path.join(RAW_DIR, 'jobs.json');
  fs.writeFileSync(batchFile, JSON.stringify(jobs, null, 2), 'utf8');
  console.log(`Launching ${jobs.length} Gemini Omni 1.2 Flash video jobs in parallel...`);
  const res = spawnSync(
    'python',
    [PLUGIN_SCRIPT, '--batch', batchFile, '--concurrency', String(jobs.length), '--timeout', '600'],
    { stdio: 'inherit', env: process.env }
  );
  if (res.status !== 0) {
    console.error(`generate_video.py exited with code ${res.status}`);
    process.exit(res.status || 1);
  }
  for (const spec of VIDEO_SPECS) {
    const rawOut = path.join(RAW_DIR, `${spec.id}.mp4`);
    const webOut = path.join(OUT_DIR, `${spec.id}.mp4`);
    if (fs.existsSync(rawOut) && fs.statSync(rawOut).size > 50_000) {
      const sz = transcodeWebMp4(rawOut, webOut);
      console.log(`[VIDEO ready] ${spec.id}.mp4 (${(sz / 1024 / 1024).toFixed(2)} MB)`);
    }
  }
}

updateManifest();
