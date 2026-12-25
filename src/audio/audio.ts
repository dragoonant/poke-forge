import type { LogEvent } from '../engine/types';

export interface SoundEntry {
  id: string;
  label: string;
  category: 'sfx' | 'music';
  files: string[]; // multi-take variants for SFX (KB Rule 35)
}

/**
 * Audio manifest populated by M6 local Audio Studio pipeline.
 * Procedural Web Audio fallback provides crisp, quiet stadium feedback until M6 MP3/OGG takes are generated.
 */
export const AUDIO_MANIFEST: SoundEntry[] = [
  {
    "id": "card-play",
    "label": "Card Play",
    "category": "sfx",
    "files": [
      "./audio/sfx/card-play-1.mp3?v=77288070",
      "./audio/sfx/card-play-2.mp3?v=f2ee34e6",
      "./audio/sfx/card-play-3.mp3?v=ae5760d9"
    ]
  },
  {
    "id": "card-draw",
    "label": "Card Draw",
    "category": "sfx",
    "files": [
      "./audio/sfx/card-draw-1.mp3?v=71afb3a3",
      "./audio/sfx/card-draw-2.mp3?v=abe5a536",
      "./audio/sfx/card-draw-3.mp3?v=46a36d11"
    ]
  },
  {
    "id": "energy-attach",
    "label": "Energy Attach",
    "category": "sfx",
    "files": [
      "./audio/sfx/energy-attach-1.mp3?v=08e77d79",
      "./audio/sfx/energy-attach-2.mp3?v=2a68ac51",
      "./audio/sfx/energy-attach-3.mp3?v=bd707883"
    ]
  },
  {
    "id": "evolve",
    "label": "Evolution Chime",
    "category": "sfx",
    "files": [
      "./audio/sfx/evolve-1.mp3?v=a6dbcc86",
      "./audio/sfx/evolve-2.mp3?v=34f12174"
    ]
  },
  {
    "id": "attack-hit",
    "label": "Attack Impact",
    "category": "sfx",
    "files": [
      "./audio/sfx/attack-hit-1.mp3?v=b42adf5a",
      "./audio/sfx/attack-hit-2.mp3?v=5dd84232",
      "./audio/sfx/attack-hit-3.mp3?v=b7212e8c"
    ]
  },
  {
    "id": "attack-super",
    "label": "Super Effective Hit",
    "category": "sfx",
    "files": [
      "./audio/sfx/attack-super-1.mp3?v=13cbecb6",
      "./audio/sfx/attack-super-2.mp3?v=297362f5",
      "./audio/sfx/attack-super-3.mp3?v=6ef30cea"
    ]
  },
  {
    "id": "ko-shatter",
    "label": "Knock Out",
    "category": "sfx",
    "files": [
      "./audio/sfx/ko-shatter-1.mp3?v=db760f46",
      "./audio/sfx/ko-shatter-2.mp3?v=5fc3bc66"
    ]
  },
  {
    "id": "prize-claim",
    "label": "Prize Claim",
    "category": "sfx",
    "files": [
      "./audio/sfx/prize-claim-1.mp3?v=c9fe0838",
      "./audio/sfx/prize-claim-2.mp3?v=2d9d1569"
    ]
  },
  {
    "id": "heal",
    "label": "Heal",
    "category": "sfx",
    "files": [
      "./audio/sfx/heal-1.mp3?v=f69f0c6b",
      "./audio/sfx/heal-2.mp3?v=d0122895"
    ]
  },
  {
    "id": "shuffle",
    "label": "Deck Shuffle",
    "category": "sfx",
    "files": [
      "./audio/sfx/shuffle-1.mp3?v=98402860",
      "./audio/sfx/shuffle-2.mp3?v=d2845955"
    ]
  },
  {
    "id": "coin-flip",
    "label": "Coin Flip",
    "category": "sfx",
    "files": [
      "./audio/sfx/coin-flip-1.mp3?v=4a35e548",
      "./audio/sfx/coin-flip-2.mp3?v=e4ce684d"
    ]
  },
  {
    "id": "ui-click",
    "label": "UI Click",
    "category": "sfx",
    "files": [
      "./audio/sfx/ui-click-1.mp3?v=962790ba",
      "./audio/sfx/ui-click-2.mp3?v=d0d3685a",
      "./audio/sfx/ui-click-3.mp3?v=577a2976"
    ]
  },
  {
    "id": "music-calm",
    "label": "Stadium Lobby / Early Match",
    "category": "music",
    "files": [
      "./audio/music/music-calm.mp3?v=24186688"
    ]
  },
  {
    "id": "music-battle",
    "label": "Championship Battle",
    "category": "music",
    "files": [
      "./audio/music/music-battle.mp3?v=7a2f9d3d"
    ]
  },
  {
    "id": "music-tense",
    "label": "Final Prize Tension",
    "category": "music",
    "files": [
      "./audio/music/music-tense.mp3?v=478277ac"
    ]
  },
  {
    "id": "music-victory",
    "label": "Champion Victory",
    "category": "music",
    "files": [
      "./audio/music/music-victory.mp3?v=ca5aa72e"
    ]
  },
  {
    "id": "music-defeat",
    "label": "Match Defeat",
    "category": "music",
    "files": [
      "./audio/music/music-defeat.mp3?v=e8a6ee82"
    ]
  }
];

class StadiumAudioEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private rawCache = new Map<string, Promise<ArrayBuffer | null>>();
  private lastTake = new Map<string, number>();
  private lastPlayedAt = new Map<string, number>();
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private currentMusicId: string | null = null;
  private desiredMusicId: string | null = null;
  private unlocked = false;

  public sfxEnabled = true;
  public musicEnabled = true;
  public volume = 0.7;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlock = () => this.wake();
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('pointerup', unlock, { passive: true });
      window.addEventListener('touchend', unlock, { passive: true });
      window.addEventListener('click', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.wake();
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? this.volume * 0.35 : 0;
      this.musicGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public wake(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.unlocked = true;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (this.ctx && this.ctx.state === 'running') {
            this.syncDesiredMusic();
          }
        })
        .catch(() => {});
    } else if (ctx.state === 'running') {
      this.syncDesiredMusic();
    }
  }

  public setSettings(sfx: boolean, music: boolean, volume: number): void {
    this.sfxEnabled = sfx;
    this.musicEnabled = music;
    this.volume = volume;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(music ? volume * 0.35 : 0, this.ctx.currentTime, 0.08);
    }
    if (!music && this.musicSource) {
      try {
        this.musicSource.stop();
      } catch {
        // ignore
      }
      this.musicSource = null;
      this.currentMusicId = null;
    } else if (music && this.desiredMusicId) {
      this.syncDesiredMusic();
    }
  }

  private preloadRaw(url: string): Promise<ArrayBuffer | null> {
    if (this.rawCache.has(url)) return this.rawCache.get(url)!;
    const p = fetch(url)
      .then(res => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    this.rawCache.set(url, p);
    return p;
  }

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    if (this.buffers.has(url)) return this.buffers.get(url)!;
    try {
      const raw = await this.preloadRaw(url);
      if (!raw || !this.ctx) return null;
      // Slice so decodeAudioData never detaches a shared cached ArrayBuffer
      const buf = await this.ctx.decodeAudioData(raw.slice(0));
      this.buffers.set(url, buf);
      return buf;
    } catch {
      return null;
    }
  }

  /** Play SFX with multi-take rotation (never repeats same take twice in a row, Rule 35) and rate-limiting. */
  public playSfx(id: string): void {
    if (!this.sfxEnabled || !this.unlocked || !this.ctx) return;
    const now = performance.now();
    const prev = this.lastPlayedAt.get(id) || 0;
    if (now - prev < 75) return; // rate-limit rapid bursts
    this.lastPlayedAt.set(id, now);

    const entry = AUDIO_MANIFEST.find(e => e.id === id);
    if (entry && entry.files.length > 0) {
      let idx = Math.floor(Math.random() * entry.files.length);
      if (entry.files.length > 1 && idx === this.lastTake.get(id)) {
        idx = (idx + 1) % entry.files.length;
      }
      this.lastTake.set(id, idx);
      const url = entry.files[idx];
      this.loadBuffer(url).then(buf => {
        if (!buf || !this.ctx || !this.sfxEnabled) return;
        const src = this.ctx.createBufferSource();
        const gain = this.ctx.createGain();
        src.buffer = buf;
        gain.gain.value = this.volume * 0.7;
        src.connect(gain);
        gain.connect(this.ctx.destination);
        src.start();
      });
      return;
    }

    // Subtle Web Audio procedural floor when generated audio files aren't loaded yet
    this.playSynthCue(id);
  }

  private syncDesiredMusic(): void {
    const id = this.desiredMusicId;
    if (!id || !this.musicEnabled) return;
    if (this.currentMusicId === id && this.musicSource) return;
    const entry = AUDIO_MANIFEST.find(e => e.id === id && e.category === 'music');
    if (!entry || entry.files.length === 0) return;

    const url = entry.files[0];
    // Pre-fetch the audio bytes immediately even if the AudioContext is waiting on first gesture
    if (typeof fetch === 'function') {
      void this.preloadRaw(url);
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain) return;
    if (ctx.state === 'suspended') {
      // Attempt autoplay; if browser permits it (high engagement), start immediately without needing a click
      ctx
        .resume()
        .then(() => {
          if (this.ctx && this.ctx.state === 'running' && this.desiredMusicId === id) {
            this.unlocked = true;
            this.startMusicTrack(id, url);
          }
        })
        .catch(() => {});
      return;
    }
    if (ctx.state === 'running') {
      this.unlocked = true;
      this.startMusicTrack(id, url);
    }
  }

  private startMusicTrack(id: string, url: string): void {
    if (!this.ctx || !this.musicGain || !this.musicEnabled) return;
    if (this.currentMusicId === id && this.musicSource) return;
    this.currentMusicId = id;
    this.loadBuffer(url).then(buf => {
      if (!buf || !this.ctx || !this.musicGain || this.desiredMusicId !== id || this.currentMusicId !== id || !this.musicEnabled) {
        return;
      }
      if (this.musicSource) {
        try {
          this.musicSource.stop();
        } catch {
          // ignore
        }
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = id !== 'music-victory' && id !== 'music-defeat';
      src.connect(this.musicGain);
      src.start();
      this.musicSource = src;
    });
  }

  public playMusic(id: string): void {
    this.desiredMusicId = id;
    this.syncDesiredMusic();
  }

  public playForEvent(ev: LogEvent): void {
    switch (ev.kind) {
      case 'TURN_START':
        this.playTurnChime(ev.seat === 0);
        break;
      case 'DRAW':
        this.playSfx('card-draw');
        break;
      case 'PLAY_BASIC':
      case 'PLAY_TRAINER':
      case 'STADIUM_SET':
      case 'ATTACH_TOOL':
        this.playSfx('card-play');
        break;
      case 'ATTACH_ENERGY':
        this.playSfx('energy-attach');
        break;
      case 'EVOLVE':
        this.playSfx('evolve');
        break;
      case 'ATTACK':
      case 'DAMAGE':
      case 'COUNTERS': {
        const amt = Number(ev.data?.amount || 0);
        this.playSfx(amt >= 180 ? 'attack-super' : 'attack-hit');
        break;
      }
      case 'KO':
        this.playSfx('ko-shatter');
        break;
      case 'PRIZE_TAKE':
        this.playSfx('prize-claim');
        break;
      case 'HEAL':
        this.playSfx('heal');
        break;
      case 'DECK_SHUFFLE':
        this.playSfx('shuffle');
        break;
      case 'COIN_FLIP':
      case 'COIN_TOSS':
        this.playSfx('coin-flip');
        break;
      default:
        break;
    }
  }

  private playTurnChime(isHuman: boolean): void {
    if (!this.sfxEnabled) return;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = isHuman ? [523.25, 783.99] : [329.63, 246.94];
    const baseVol = this.volume * (isHuman ? 0.14 : 0.09);

    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isHuman ? 'triangle' : 'sine';
      const start = t + idx * 0.085;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(baseVol, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  private playSynthCue(id: string): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.connect(gain);
    gain.connect(this.ctx.destination);

    const v = this.volume * 0.12;
    if (id === 'attack-hit' || id === 'attack-super') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(id === 'attack-super' ? 240 : 170, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.16);
      gain.gain.setValueAtTime(v * 1.4, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      osc.start(t);
      osc.stop(t + 0.18);
    } else if (id === 'ko-shatter') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, t);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.34);
      gain.gain.setValueAtTime(v * 1.5, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.36);
    } else if (id === 'evolve' || id === 'prize-claim') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, t);
      osc.frequency.exponentialRampToValueAtTime(880, t + 0.22);
      gain.gain.setValueAtTime(v, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.start(t);
      osc.stop(t + 0.25);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(id === 'energy-attach' ? 640 : 420, t);
      osc.frequency.exponentialRampToValueAtTime(id === 'energy-attach' ? 820 : 300, t + 0.08);
      gain.gain.setValueAtTime(v * 0.8, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }
}

export const audioEngine = new StadiumAudioEngine();
