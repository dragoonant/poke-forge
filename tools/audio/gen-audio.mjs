#!/usr/bin/env node
/**
 * Local Audio Studio Generator & Loudness Leveller (M6)
 * - Uses ACE-Step 1.5 (music) and Stable Audio Open 1.0 (multi-take SFX, Rule 35)
 * - Levels audio via FFmpeg loudnorm (SFX -18 LUFS, Music -16 LUFS) with mono pan INSIDE -af chain
 *   (avoiding the `-ac 1` post-chain trap documented in tabletop-kb/gotchas.md!)
 * - Rejects near-silent takes (< -42 LUFS) and re-rolls automatically.
 * - Updates src/audio/audio.ts manifest with content-hashed URLs.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const AUDIO_URL = process.env.AUDIO_URL || 'http://127.0.0.1:7890';
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');

const RAW_DIR = path.resolve('audio/raw');
const OUT_SFX = path.resolve('public/audio/sfx');
const OUT_MUSIC = path.resolve('public/audio/music');
fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(OUT_SFX, { recursive: true });
fs.mkdirSync(OUT_MUSIC, { recursive: true });

const SFX_SPEC = [
  { id: 'card-play', label: 'Card Play', takes: 3, seconds: 1.5, prompt: 'crisp trading card snapping sharply onto a padded tournament playmat, clean tabletop foley, close microphone, dry studio' },
  { id: 'card-draw', label: 'Card Draw', takes: 3, seconds: 1.2, prompt: 'quick crisp paper card sliding swiftly off a deck of sleeved cards, tactile foley, close mic' },
  { id: 'energy-attach', label: 'Energy Attach', takes: 3, seconds: 1.6, prompt: 'bright crystalline sci-fi energy charge chime locking into place with a clean metallic shimmer, modern game UI sound' },
  { id: 'evolve', label: 'Evolution Chime', takes: 2, seconds: 2.5, prompt: 'uplifting sparkling crystalline power-up chord ascending smoothly with radiant harmonic shimmer, triumphant transformation sound' },
  { id: 'attack-hit', label: 'Attack Impact', takes: 3, seconds: 1.5, prompt: 'punchy kinetic elemental energy impact burst with crisp bass thump and sparkling discharge, clean modern video game hit effect' },
  { id: 'attack-super', label: 'Super Effective Hit', takes: 3, seconds: 2.0, prompt: 'massive explosive elemental thunder strike impact with bright crystalline crack and deep stadium boom, full volume close mic' },
  { id: 'ko-shatter', label: 'Knock Out', takes: 2, seconds: 2.2, prompt: 'dramatic crystalline shield shatter followed by a deep stadium arena buzzer drop, crisp clean sound effect' },
  { id: 'prize-claim', label: 'Prize Claim', takes: 2, seconds: 1.8, prompt: 'bright celebratory golden chime arpeggio with sparkling metallic bell shimmer, rewarding achievement pickup sound' },
  { id: 'heal', label: 'Heal', takes: 2, seconds: 1.8, prompt: 'gentle sparkling water-bell restorative shimmer chime rising softly, clean RPG healing sound effect' },
  { id: 'shuffle', label: 'Deck Shuffle', takes: 2, seconds: 1.8, prompt: 'brisk riffle shuffle of plastic-sleeved trading cards on a tournament table, realistic close mic foley' },
  { id: 'coin-flip', label: 'Coin Flip', takes: 2, seconds: 1.5, prompt: 'metallic championship coin flicked into the air with high ringing spin and crisp table landing' },
  { id: 'ui-click', label: 'UI Click', takes: 3, seconds: 1.0, prompt: 'subtle clean tactile glass-and-titanium interface click tick, modern futuristic UI button press' },
];

const MUSIC_SPEC = [
  {
    id: 'music-calm',
    label: 'Stadium Lobby / Early Match',
    duration: 42,
    bpm: 112,
    key: 'C major',
    prompt: 'upbeat modern championship tournament lobby electronic orchestral instrumental, bright synth plucks, crisp light percussion, inspiring heroic sports arena energy, clean mix, loopable',
  },
  {
    id: 'music-battle',
    label: 'Championship Battle',
    duration: 48,
    bpm: 136,
    key: 'D minor',
    prompt: 'high-energy modern Japanese trading card championship battle theme instrumental, driving bassline, bright lead synth melody, punchy arena drums, heroic electric guitar accents, exciting competitive atmosphere',
  },
  {
    id: 'music-tense',
    label: 'Final Prize Tension',
    duration: 44,
    bpm: 148,
    key: 'E minor',
    prompt: 'intense final-round championship climax battle music instrumental, urgent rapid strings, driving electronic percussion, soaring heroic brass and synth lead, high stakes tournament showdown',
  },
  {
    id: 'music-victory',
    label: 'Champion Victory',
    duration: 20,
    bpm: 128,
    key: 'G major',
    prompt: 'triumphant championship victory fanfare instrumental, soaring brass and bright orchestral chimes, celebratory stadium synth harmony, uplifting finale',
  },
  {
    id: 'music-defeat',
    label: 'Match Defeat',
    duration: 18,
    bpm: 84,
    key: 'A minor',
    prompt: 'reflective bittersweet post-match instrumental piano and warm ambient synth pad, respectful sportsmanship closure, gentle resolution',
  },
];

function deterministicSeed(str, offset = 0) {
  const h = crypto.createHash('sha256').update(str).digest();
  return ((h.readUInt32BE(0) + offset * 7919) >>> 0) % 2_000_000_000;
}

async function runAudioJob(payload, attempt = 1) {
  const res = await fetch(`${AUDIO_URL}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Audio POST failed: HTTP ${res.status} ${await res.text()}`);
  const job = await res.json();
  const id = job.id;

  const deadline = Date.now() + 300_000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 1500));
    const stRes = await fetch(`${AUDIO_URL}/api/jobs/${id}`);
    const st = await stRes.json();
    const files = st.files || st.audios || st.outputs || [];
    if (st.status === 'done' && files.length > 0) {
      const bufs = [];
      for (const f of files) {
        const fname = typeof f === 'string' ? f : f.name || f.file;
        const fRes = await fetch(`${AUDIO_URL}/files/${id}/${fname}`);
        if (!fRes.ok) throw new Error(`Audio file fetch failed: ${fname} HTTP ${fRes.status}`);
        bufs.push({ name: fname, buf: Buffer.from(await fRes.arrayBuffer()) });
      }
      return bufs;
    }
    if (st.status === 'failed' || st.status === 'error' || st.status === 'cancelled') {
      const msg = st.error || JSON.stringify(st.log?.slice(-5));
      if (attempt < 3 && /EPERM|EBUSY|locked/i.test(msg)) {
        console.log(`  [retry ${attempt}/2] transient Windows lock on job ${id}, retrying...`);
        await new Promise(r => setTimeout(r, 2500));
        return runAudioJob({ ...payload, seed: (payload.seed || 1) + attempt * 13 }, attempt + 1);
      }
      throw new Error(`Audio job ${id} failed: ${msg}`);
    }
  }
  throw new Error(`Audio job ${id} timed out`);
}

function measureLufs(filePath) {
  const res = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', filePath, '-af', 'aresample=48000,ebur128=framelog=quiet', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const stderr = String(res.stderr || '');
  const matches = [...stderr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
  if (matches.length > 0) return Number(matches[matches.length - 1][1]);
  return -20;
}

function measureAndLevel(inFile, outMp3, kind) {
  const rawLufs = measureLufs(inFile);
  if (rawLufs < -45) {
    return { rawLufs, tooQuiet: true, bytes: 0 };
  }

  // Note: gotchas.md — put aresample=48000 and mono pan INSIDE -af before loudnorm/alimiter!
  const filter =
    kind === 'sfx'
      ? 'aresample=48000,pan=mono|c0=0.5*c0+0.5*c1,silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB,loudnorm=I=-18:TP=-1.5:LRA=7,alimiter=limit=0.95:level=false'
      : 'aresample=48000,loudnorm=I=-16:TP=-1.5:LRA=9,alimiter=limit=0.95:level=false';

  execFileSync(
    'ffmpeg',
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', inFile, '-af', filter, '-c:a', 'libmp3lame', '-b:a', kind === 'sfx' ? '96k' : '128k', outMp3],
    { stdio: 'inherit' }
  );

  const stat = fs.statSync(outMp3);
  const outLufs = measureLufs(outMp3);
  return { rawLufs, outLufs, tooQuiet: false, bytes: stat.size };
}

function updateAudioManifestTs() {
  const entries = [];
  for (const s of SFX_SPEC) {
    const files = [];
    for (let t = 1; t <= s.takes; t++) {
      const p = path.join(OUT_SFX, `${s.id}-${t}.mp3`);
      if (fs.existsSync(p) && fs.statSync(p).size > 512) {
        const hash = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
        files.push(`./audio/sfx/${s.id}-${t}.mp3?v=${hash}`);
      }
    }
    entries.push({ id: s.id, label: s.label, category: 'sfx', files });
  }
  for (const m of MUSIC_SPEC) {
    const p = path.join(OUT_MUSIC, `${m.id}.mp3`);
    const files = [];
    if (fs.existsSync(p) && fs.statSync(p).size > 2048) {
      const hash = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
      files.push(`./audio/music/${m.id}.mp3?v=${hash}`);
    }
    entries.push({ id: m.id, label: m.label, category: 'music', files });
  }

  const audioTsPath = path.resolve('src/audio/audio.ts');
  const src = fs.readFileSync(audioTsPath, 'utf8');
  const start = src.indexOf('export const AUDIO_MANIFEST: SoundEntry[] = [');
  const end = src.indexOf('];\n', start) + 2;
  if (start < 0 || end < 2) throw new Error('Could not locate AUDIO_MANIFEST in src/audio/audio.ts');
  const replacement = `export const AUDIO_MANIFEST: SoundEntry[] = ${JSON.stringify(entries, null, 2)};`;
  fs.writeFileSync(audioTsPath, src.slice(0, start) + replacement + src.slice(end), 'utf8');
  const totalFiles = entries.reduce((a, e) => a + e.files.length, 0);
  console.log(`Updated src/audio/audio.ts manifest (${totalFiles} generated MP3 files wired).`);
}

if (dryRun) {
  console.log(`Audio plan: ${SFX_SPEC.length} SFX families (${SFX_SPEC.reduce((a, s) => a + s.takes, 0)} takes) + ${MUSIC_SPEC.length} music tracks.`);
  process.exit(0);
}

// 1. Generate multi-take SFX via Stable Audio Open
for (const s of SFX_SPEC) {
  const existing = Array.from({ length: s.takes }, (_, i) => path.join(OUT_SFX, `${s.id}-${i + 1}.mp3`)).every(
    p => fs.existsSync(p) && fs.statSync(p).size > 512
  );
  if (existing && !force) {
    console.log(`[SFX cached] ${s.id} (${s.takes} takes)`);
    continue;
  }
  const t0 = Date.now();
  const seed = deterministicSeed(`sfx-${s.id}`);
  const files = await runAudioJob({
    mode: 'sfx',
    prompt: s.prompt,
    negative: 'music, melody, singing, speech, muffled, low quality',
    seconds: s.seconds,
    batch: s.takes,
    seed,
  });
  for (let i = 0; i < Math.min(files.length, s.takes); i++) {
    const ext = path.extname(files[i].name) || '.wav';
    const rawPath = path.join(RAW_DIR, `${s.id}-${i + 1}${ext}`);
    const outPath = path.join(OUT_SFX, `${s.id}-${i + 1}.mp3`);
    fs.writeFileSync(rawPath, files[i].buf);
    let m = measureAndLevel(rawPath, outPath, 'sfx');
    if (m.tooQuiet) {
      console.log(`  [re-roll] ${s.id}-${i + 1} too quiet (${m.rawLufs} LUFS), re-rolling with offset seed...`);
      const retry = await runAudioJob({
        mode: 'sfx',
        prompt: `${s.prompt}, loud, at full volume, close to the microphone`,
        negative: 'music, melody, singing, speech, silent, quiet',
        seconds: s.seconds,
        batch: 1,
        seed: deterministicSeed(`sfx-${s.id}-retry-${i}`, 7),
      });
      fs.writeFileSync(rawPath, retry[0].buf);
      m = measureAndLevel(rawPath, outPath, 'sfx');
    }
  }
  console.log(`[SFX done] ${s.id}: ${files.length} takes levelled & encoded (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

// 2. Generate escalating Championship Stadium music via ACE-Step 1.5
for (const m of MUSIC_SPEC) {
  const outPath = path.join(OUT_MUSIC, `${m.id}.mp3`);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2048 && !force) {
    console.log(`[MUSIC cached] ${m.id}`);
    continue;
  }
  const t0 = Date.now();
  const seed = deterministicSeed(`music-${m.id}`);
  const files = await runAudioJob({
    mode: 'music',
    prompt: m.prompt,
    lyrics: '[Instrumental]',
    duration: m.duration,
    bpm: m.bpm,
    key: m.key,
    batch: 1,
    seed,
  });
  const ext = path.extname(files[0].name) || '.wav';
  const rawPath = path.join(RAW_DIR, `${m.id}${ext}`);
  fs.writeFileSync(rawPath, files[0].buf);
  measureAndLevel(rawPath, outPath, 'music');
  console.log(`[MUSIC done] ${m.id} (${m.duration}s) levelled & encoded (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

updateAudioManifestTs();
