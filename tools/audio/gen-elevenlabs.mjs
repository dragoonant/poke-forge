#!/usr/bin/env node
/**
 * ElevenLabs Audio Generator & Loudness Leveller for Poke Forge
 * Uses the official @elevenlabs/elevenlabs-js SDK:
 * - Sound Effects: client.textToSoundEffects.convert (modelId: "eleven_text_to_sound_v3")
 * - Music:         client.music.compose (modelId: "music_v2_5", forceInstrumental: true)
 * - Loads .env into process.env BEFORE importing @elevenlabs/elevenlabs-js
 * - IPv4-first DNS (KB gotcha: Node fetch can time out on IPv6 to api.elevenlabs.io)
 * - Levels audio via FFmpeg loudnorm (SFX -18 LUFS mono inside -af, Music -16 LUFS stereo)
 * - Auto-re-rolls near-silent takes (< -42 LUFS or peak < -25 dBFS)
 * - Updates src/audio/audio.ts AUDIO_MANIFEST with content-hashed URLs
 *
 * Usage:
 *   node tools/audio/gen-elevenlabs.mjs --dry-run
 *   node tools/audio/gen-elevenlabs.mjs --probe
 *   node tools/audio/gen-elevenlabs.mjs --force
 *   node tools/audio/gen-elevenlabs.mjs --kind sfx --only attack-hit --force
 */
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

dns.setDefaultResultOrder('ipv4first');

// Load .env into process.env BEFORE importing @elevenlabs/elevenlabs-js
const envPath = path.resolve('.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const probe = args.includes('--probe');
const force = args.includes('--force');

function getArgValue(flag, fallback = null) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return fallback;
}

const kindFilter = getArgValue('--kind', 'all'); // all | sfx | music
const onlyFilter = getArgValue('--only', null); // comma-separated ids
const budgetLimit = Number(getArgValue('--budget', '0')) || 0;
const sfxModelArg = getArgValue('--sfx-model', 'eleven_text_to_sound_v3');
const musicModelArg = getArgValue('--music-model', 'music_v2_5');

const RAW_DIR = path.resolve('audio/raw-elevenlabs');
const OUT_SFX = path.resolve('public/audio/sfx');
const OUT_MUSIC = path.resolve('public/audio/music');
fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(OUT_SFX, { recursive: true });
fs.mkdirSync(OUT_MUSIC, { recursive: true });

const SFX_SPEC = [
  {
    id: 'card-play',
    label: 'Card Play',
    takes: 3,
    seconds: 1.0,
    influence: 0.45,
    prompt: 'Single crisp sleeved trading card snapping sharply down onto a thick neoprene tabletop playmat, tactile card slap foley, close microphone, full volume, no music, no voices',
  },
  {
    id: 'card-draw',
    label: 'Card Draw',
    takes: 3,
    seconds: 0.8,
    influence: 0.45,
    prompt: 'Quick crisp friction whoosh of one plastic-sleeved playing card sliding swiftly off the top of a deck, clean tabletop card draw foley, close microphone, full volume, no music, no voices',
  },
  {
    id: 'energy-attach',
    label: 'Energy Attach',
    takes: 3,
    seconds: 1.4,
    influence: 0.5,
    prompt: 'Bright crystalline elemental energy lock-in chime with a snappy magnetic click and shimmering upward resonance, crisp modern card game UI sound effect, full volume, no voices',
  },
  {
    id: 'evolve',
    label: 'Evolution Chime',
    takes: 2,
    seconds: 2.2,
    influence: 0.5,
    prompt: 'Radiant ascending crystalline power-up harmonic cascade blossoming into a triumphant glowing glass chime chord, anime monster evolution transformation sound effect, crisp and full volume, no voices',
  },
  {
    id: 'attack-hit',
    label: 'Attack Impact',
    takes: 3,
    seconds: 1.2,
    influence: 0.5,
    prompt: 'Punchy kinetic elemental strike impact with a tight sub-bass thump, crisp crackle burst, and snappy energy discharge, modern competitive card game hit sound effect, loud, full volume, close microphone, no music, no voices',
  },
  {
    id: 'attack-super',
    label: 'Super Effective Hit',
    takes: 3,
    seconds: 1.8,
    influence: 0.5,
    prompt: 'Massive explosive super-effective elemental thunderbolt strike with a sharp crystalline shatter crack, surging electric shockwave, and deep stadium bass impact, loud, full volume, close microphone, no music, no voices',
  },
  {
    id: 'ko-shatter',
    label: 'Knock Out',
    takes: 2,
    seconds: 2.0,
    influence: 0.5,
    prompt: 'Dramatic glowing crystal shield shattering into sparkling shards followed by a heavy resonant tournament arena knockout boom, crisp modern game sound effect, loud, full volume, no voices',
  },
  {
    id: 'prize-claim',
    label: 'Prize Claim',
    takes: 2,
    seconds: 1.6,
    influence: 0.5,
    prompt: 'Bright rewarding golden bell arpeggio with sparkling metallic shimmer and triumphant crystalline flourish, championship prize card pickup sound effect, crisp and full volume, no voices',
  },
  {
    id: 'heal',
    label: 'Heal',
    takes: 2,
    seconds: 1.6,
    influence: 0.5,
    prompt: 'Sparkling water-drop chime melody rising gently with warm shimmering crystal bells, clean RPG restorative healing sound effect, clear and bright, no voices',
  },
  {
    id: 'shuffle',
    label: 'Deck Shuffle',
    takes: 2,
    seconds: 1.6,
    influence: 0.5,
    prompt: 'Brisk clean mash and riffle shuffle of plastic-sleeved trading cards on a tournament table, crisp card fluttering foley, close microphone, full volume, no music, no voices',
  },
  {
    id: 'coin-flip',
    label: 'Coin Flip',
    takes: 2,
    seconds: 1.4,
    influence: 0.5,
    prompt: 'Heavy shiny metallic tournament coin flicked upward with a bright high-pitched ringing spin and a crisp clink landing on a padded table, close microphone, full volume, no music, no voices',
  },
  {
    id: 'ui-click',
    label: 'UI Click',
    takes: 3,
    seconds: 0.6,
    influence: 0.5,
    prompt: 'Crisp tactile polished glass and titanium button click tick, clean modern esports game menu interface tap, close microphone, full volume, no music, no voices',
  },
];

const MUSIC_SPEC = [
  {
    id: 'music-calm',
    label: 'Stadium Lobby / Early Match',
    durationSec: 45,
    prompt: 'Upbeat modern Japanese anime trading card championship tournament lobby instrumental, bright sparkling synth plucks, warm electric piano chords, crisp light groovy drums, cheerful inspiring stadium sports energy, polished game soundtrack mix, seamless loopable feel, strictly instrumental, no vocals',
  },
  {
    id: 'music-battle',
    label: 'Championship Battle',
    durationSec: 60,
    prompt: 'High-energy modern Japanese anime monster trading card championship battle theme instrumental, catchy heroic synth and brass lead melody, driving punchy bassline, tight energetic rock drums, sparkling electric guitar riffs, thrilling competitive tournament arena atmosphere, polished game OST mix, strictly instrumental, no vocals',
  },
  {
    id: 'music-tense',
    label: 'Final Prize Tension',
    durationSec: 50,
    prompt: 'Intense high-stakes final-turn anime championship showdown battle music instrumental, urgent rapid staccato strings, fast driving electronic percussion and rock drums, dramatic soaring brass and bright lead synth melody, climax tournament duel adrenaline, polished game OST mix, strictly instrumental, no vocals',
  },
  {
    id: 'music-victory',
    label: 'Champion Victory',
    durationSec: 18,
    prompt: 'Triumphant Japanese anime tournament championship victory fanfare instrumental, bright celebratory brass fanfare, sparkling orchestral chimes and bells, uplifting triumphant stadium synth and strings finale, joyful heroic resolution, strictly instrumental, no vocals',
  },
  {
    id: 'music-defeat',
    label: 'Match Defeat',
    durationSec: 16,
    prompt: 'Reflective bittersweet anime post-match instrumental, expressive gentle acoustic piano melody over warm soft ambient strings and synth pad, respectful sportsmanship closure and quiet resolve, strictly instrumental, no vocals',
  },
];

function estimateCredits(sfxList, musicList) {
  const sfxSecs = sfxList.reduce((sum, s) => sum + s.seconds * s.takes, 0);
  const musicSecs = musicList.reduce((sum, m) => sum + m.durationSec, 0);
  const sfxCredits = Math.ceil(sfxSecs * 10);
  const musicCredits = Math.ceil(musicSecs * 12.5);
  return { sfxSecs, musicSecs, sfxCredits, musicCredits, total: sfxCredits + musicCredits };
}

function selectTargets() {
  const onlySet = onlyFilter
    ? new Set(onlyFilter.split(',').map(s => s.trim()).filter(Boolean))
    : null;

  const sfx = (kindFilter === 'all' || kindFilter === 'sfx')
    ? SFX_SPEC.filter(s => !onlySet || onlySet.has(s.id))
    : [];
  const music = (kindFilter === 'all' || kindFilter === 'music')
    ? MUSIC_SPEC.filter(m => !onlySet || onlySet.has(m.id))
    : [];
  return { sfx, music };
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function measureAudio(filePath) {
  const lufsRes = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', filePath, '-af', 'aresample=48000,ebur128=framelog=quiet', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const lufsStderr = String(lufsRes.stderr || '');
  const lufsMatches = [...lufsStderr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
  const lufs = lufsMatches.length > 0 ? Number(lufsMatches[lufsMatches.length - 1][1]) : -70;

  const volRes = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', filePath, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const volStderr = String(volRes.stderr || '');
  const peakMatch = volStderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  const peakDb = peakMatch ? Number(peakMatch[1]) : -90;
  return { lufs, peakDb };
}

function levelAudio(inFile, outMp3, kind) {
  const raw = measureAudio(inFile);
  if (raw.lufs < -42 || raw.peakDb < -25) {
    return { ...raw, tooQuiet: true, outLufs: raw.lufs, bytes: 0 };
  }

  // KB gotchas.md: aresample=48000 and mono pan INSIDE -af before loudnorm/alimiter (never -ac 1)
  const filter =
    kind === 'sfx'
      ? 'aresample=48000,pan=mono|c0=0.5*c0+0.5*c1,silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB,loudnorm=I=-18:TP=-1.5:LRA=7,alimiter=limit=0.95:level=false'
      : 'aresample=48000,loudnorm=I=-16:TP=-1.5:LRA=9,alimiter=limit=0.95:level=false';

  const tmpOut = `${outMp3}.tmp.mp3`;
  execFileSync(
    'ffmpeg',
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', inFile, '-af', filter, '-c:a', 'libmp3lame', '-b:a', kind === 'sfx' ? '96k' : '128k', tmpOut],
    { stdio: 'inherit' }
  );

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmpOut, outMp3);
      break;
    } catch (e) {
      if (attempt === 4) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }

  const stat = fs.statSync(outMp3);
  const out = measureAudio(outMp3);
  return { ...raw, outLufs: out.lufs, outPeakDb: out.peakDb, tooQuiet: false, bytes: stat.size };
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
  console.log(`Updated src/audio/audio.ts manifest (${totalFiles} MP3 files wired).`);
}

const { sfx: targetSfx, music: targetMusic } = selectTargets();
const est = estimateCredits(targetSfx, targetMusic);

if (dryRun) {
  console.log('=== ElevenLabs Audio Plan (DRY RUN) ===');
  console.log(`SFX families:  ${targetSfx.length} (${targetSfx.reduce((a, s) => a + s.takes, 0)} takes, ${est.sfxSecs.toFixed(1)}s total -> est. ~${est.sfxCredits} credits)`);
  console.log(`Music tracks:  ${targetMusic.length} (${est.musicSecs.toFixed(1)}s total -> est. ~${est.musicCredits} credits)`);
  console.log(`Estimated sum: ~${est.total} credits (SFX ~10 cr/s, Music ~12.5 cr/s)`);
  console.log(`Models:        sfx=${sfxModelArg}, music=${musicModelArg}`);
  if (budgetLimit > 0) console.log(`Budget cap:    ${budgetLimit} credits`);
  process.exit(0);
}

if (!process.env.ELEVENLABS_API_KEY) {
  console.error('Missing ELEVENLABS_API_KEY in environment or .env. Run `npx -y @elevenlabs/cli@latest onboard init`.');
  process.exit(1);
}

const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');
const client = new ElevenLabsClient();

async function generateSfx(params) {
  const tryModels = [sfxModelArg, 'eleven_text_to_sound_v2'].filter((v, i, a) => v && a.indexOf(v) === i);
  let lastErr = null;
  for (const modelId of tryModels) {
    try {
      const audioStream = await client.textToSoundEffects.convert({
        text: params.text,
        modelId,
        durationSeconds: params.durationSeconds,
        promptInfluence: params.promptInfluence,
        outputFormat: 'mp3_44100_128',
      });
      const buf = await streamToBuffer(audioStream);
      return { buf, modelUsed: modelId };
    } catch (err) {
      lastErr = err;
      const status = err?.statusCode ?? err?.status;
      if (status !== 400 && status !== 422) throw err;
    }
  }
  throw lastErr;
}

async function generateMusic(params) {
  const tryModels = [musicModelArg, 'music_v2', 'music_v1'].filter((v, i, a) => v && a.indexOf(v) === i);
  let lastErr = null;
  for (const modelId of tryModels) {
    try {
      const audioStream = await client.music.compose({
        prompt: params.prompt,
        musicLengthMs: params.musicLengthMs,
        forceInstrumental: true,
        modelId,
        outputFormat: 'auto',
      });
      const buf = await streamToBuffer(audioStream);
      return { buf, modelUsed: modelId };
    } catch (err) {
      lastErr = err;
      const status = err?.statusCode ?? err?.status;
      if (status !== 400 && status !== 422) throw err;
    }
  }
  throw lastErr;
}

const subBefore = await client.user.subscription.get();
const remainingBefore = (subBefore.characterLimit ?? 0) - (subBefore.characterCount ?? 0);
console.log(`ElevenLabs tier: ${subBefore.tier || 'unknown'} | used: ${subBefore.characterCount}/${subBefore.characterLimit} | remaining: ${remainingBefore} credits`);

if (probe) {
  console.log('Running 1-SFX probe (ui-click, 0.6s)...');
  const res = await generateSfx({
    text: SFX_SPEC.find(s => s.id === 'ui-click').prompt,
    durationSeconds: 0.6,
    promptInfluence: 0.5,
  });
  console.log(`Probe OK! model=${res.modelUsed}, bytes=${res.buf.length}`);
  process.exit(0);
}

let spentEst = 0;
function checkBudget(nextEst) {
  if (budgetLimit > 0 && spentEst + nextEst > budgetLimit) {
    throw new Error(`Budget limit reached (${spentEst} est + ${nextEst} next > ${budgetLimit} cap). Stopping cleanly.`);
  }
}

// 1. Generate multi-take SFX via ElevenLabs SFX v3
for (const s of targetSfx) {
  for (let t = 1; t <= s.takes; t++) {
    const outPath = path.join(OUT_SFX, `${s.id}-${t}.mp3`);
    const rawPath = path.join(RAW_DIR, `${s.id}-${t}.mp3`);
    if (!force && fs.existsSync(rawPath) && fs.existsSync(outPath) && fs.statSync(outPath).size > 512) {
      console.log(`[SFX cached] ${s.id}-${t}`);
      continue;
    }
    const estCost = Math.ceil(s.seconds * 10);
    checkBudget(estCost);
    const t0 = Date.now();
    const influence = Math.min(0.85, Math.max(0.25, s.influence + (t - 2) * 0.08));
    let res = await generateSfx({
      text: s.prompt,
      durationSeconds: s.seconds,
      promptInfluence: influence,
    });
    spentEst += estCost;
    fs.writeFileSync(rawPath, res.buf);
    let m = levelAudio(rawPath, outPath, 'sfx');

    if (m.tooQuiet) {
      console.log(`  [re-roll] ${s.id}-${t} near-silent (LUFS=${m.lufs.toFixed(1)}, peak=${m.peakDb.toFixed(1)}dB), re-rolling...`);
      checkBudget(estCost);
      res = await generateSfx({
        text: `${s.prompt}, loud, strong transient, full volume, close to the microphone`,
        durationSeconds: s.seconds,
        promptInfluence: 0.55,
      });
      spentEst += estCost;
      fs.writeFileSync(rawPath, res.buf);
      m = levelAudio(rawPath, outPath, 'sfx');
    }

    console.log(
      `[SFX done] ${s.id}-${t} (${res.modelUsed}): raw=${m.lufs.toFixed(1)}LUFS/${m.peakDb.toFixed(1)}dB -> out=${m.outLufs.toFixed(1)}LUFS, ${((Date.now() - t0) / 1000).toFixed(1)}s`
    );
  }
}

// 2. Generate escalating Championship Stadium music via ElevenLabs Music v2.5
for (const mSpec of targetMusic) {
  const outPath = path.join(OUT_MUSIC, `${mSpec.id}.mp3`);
  const rawPath = path.join(RAW_DIR, `${mSpec.id}.mp3`);
  if (!force && fs.existsSync(rawPath) && fs.existsSync(outPath) && fs.statSync(outPath).size > 2048) {
    console.log(`[MUSIC cached] ${mSpec.id}`);
    continue;
  }
  const estCost = Math.ceil(mSpec.durationSec * 12.5);
  checkBudget(estCost);
  const t0 = Date.now();
  const res = await generateMusic({
    prompt: mSpec.prompt,
    musicLengthMs: mSpec.durationSec * 1000,
  });
  spentEst += estCost;
  fs.writeFileSync(rawPath, res.buf);
  const lvl = levelAudio(rawPath, outPath, 'music');
  console.log(
    `[MUSIC done] ${mSpec.id} (${res.modelUsed}, ${mSpec.durationSec}s): raw=${lvl.lufs.toFixed(1)}LUFS -> out=${lvl.outLufs.toFixed(1)}LUFS, ${(lvl.bytes / 1024).toFixed(0)}KB, ${((Date.now() - t0) / 1000).toFixed(1)}s`
  );
}

updateAudioManifestTs();
const subAfter = await client.user.subscription.get();
console.log(`Done! Subscription counter: ${subBefore.characterCount} -> ${subAfter.characterCount} (delta: ${(subAfter.characterCount ?? 0) - (subBefore.characterCount ?? 0)}, est: ~${spentEst})`);
