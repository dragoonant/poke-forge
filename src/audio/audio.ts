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
      "./audio/sfx/card-play-1.mp3?v=cf492976",
      "./audio/sfx/card-play-2.mp3?v=04370df7",
      "./audio/sfx/card-play-3.mp3?v=8aad1ce7"
    ]
  },
  {
    "id": "card-draw",
    "label": "Card Draw",
    "category": "sfx",
    "files": [
      "./audio/sfx/card-draw-1.mp3?v=6d99a4bb",
      "./audio/sfx/card-draw-2.mp3?v=aba44d1d",
      "./audio/sfx/card-draw-3.mp3?v=002ab8b9"
    ]
  },
  {
    "id": "energy-attach",
    "label": "Energy Attach",
    "category": "sfx",
    "files": [
      "./audio/sfx/energy-attach-1.mp3?v=64fc13cb",
      "./audio/sfx/energy-attach-2.mp3?v=8c7e3372",
      "./audio/sfx/energy-attach-3.mp3?v=a3ef36a9"
    ]
  },
  {
    "id": "evolve",
    "label": "Evolution Chime",
    "category": "sfx",
    "files": [
      "./audio/sfx/evolve-1.mp3?v=7dd3a38d",
      "./audio/sfx/evolve-2.mp3?v=02214c11"
    ]
  },
  {
    "id": "attack-hit",
    "label": "Attack Impact",
    "category": "sfx",
    "files": [
      "./audio/sfx/attack-hit-1.mp3?v=759c4966",
      "./audio/sfx/attack-hit-2.mp3?v=580a4ef0",
      "./audio/sfx/attack-hit-3.mp3?v=262ce1bb"
    ]
  },
  {
    "id": "attack-super",
    "label": "Super Effective Hit",
    "category": "sfx",
    "files": [
      "./audio/sfx/attack-super-1.mp3?v=240f9aed",
      "./audio/sfx/attack-super-2.mp3?v=b6acfd1e",
      "./audio/sfx/attack-super-3.mp3?v=6fa1f92c"
    ]
  },
  {
    "id": "ko-shatter",
    "label": "Knock Out",
    "category": "sfx",
    "files": [
      "./audio/sfx/ko-shatter-1.mp3?v=380c8dc7",
      "./audio/sfx/ko-shatter-2.mp3?v=10f947d6"
    ]
  },
  {
    "id": "prize-claim",
    "label": "Prize Claim",
    "category": "sfx",
    "files": [
      "./audio/sfx/prize-claim-1.mp3?v=a54b5f8f",
      "./audio/sfx/prize-claim-2.mp3?v=439d6586"
    ]
  },
  {
    "id": "heal",
    "label": "Heal",
    "category": "sfx",
    "files": [
      "./audio/sfx/heal-1.mp3?v=1a85b4b4",
      "./audio/sfx/heal-2.mp3?v=d0f8dff8"
    ]
  },
  {
    "id": "shuffle",
    "label": "Deck Shuffle",
    "category": "sfx",
    "files": [
      "./audio/sfx/shuffle-1.mp3?v=a5c9290a",
      "./audio/sfx/shuffle-2.mp3?v=bfcb7f97"
    ]
  },
  {
    "id": "coin-flip",
    "label": "Coin Flip",
    "category": "sfx",
    "files": [
      "./audio/sfx/coin-flip-1.mp3?v=610a8f6c",
      "./audio/sfx/coin-flip-2.mp3?v=1b4b94c1"
    ]
  },
  {
    "id": "ui-click",
    "label": "UI Click",
    "category": "sfx",
    "files": [
      "./audio/sfx/ui-click-1.mp3?v=12bff547",
      "./audio/sfx/ui-click-2.mp3?v=a487fa23",
      "./audio/sfx/ui-click-3.mp3?v=96932d1f"
    ]
  },
  {
    "id": "music-calm",
    "label": "Stadium Lobby / Early Match",
    "category": "music",
    "files": [
      "./audio/music/music-calm.mp3?v=10d7a168"
    ]
  },
  {
    "id": "music-battle",
    "label": "Championship Battle",
    "category": "music",
    "files": [
      "./audio/music/music-battle.mp3?v=bd82837f"
    ]
  },
  {
    "id": "music-tense",
    "label": "Final Prize Tension",
    "category": "music",
    "files": [
      "./audio/music/music-tense.mp3?v=1baa0046"
    ]
  },
  {
    "id": "music-victory",
    "label": "Champion Victory",
    "category": "music",
    "files": [
      "./audio/music/music-victory.mp3?v=4b2dd95e"
    ]
  },
  {
    "id": "music-defeat",
    "label": "Match Defeat",
    "category": "music",
    "files": [
      "./audio/music/music-defeat.mp3?v=212961c0"
    ]
  }
];

class StadiumAudioEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private lastTake = new Map<string, number>();
  private lastPlayedAt = new Map<string, number>();
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private currentMusicId: string | null = null;
  private unlocked = false;

  public sfxEnabled = true;
  public musicEnabled = true;
  public volume = 0.7;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlock = () => this.wake();
      window.addEventListener('pointerup', unlock, { passive: true });
      window.addEventListener('touchend', unlock, { passive: true });
      window.addEventListener('click', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) this.wake();
      });
    }
  }

  public wake(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? this.volume * 0.35 : 0;
      this.musicGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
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
    }
  }

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    if (this.buffers.has(url)) return this.buffers.get(url)!;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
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

  public playMusic(id: string): void {
    if (!this.musicEnabled || !this.unlocked || !this.ctx || !this.musicGain) return;
    if (this.currentMusicId === id) return;
    const entry = AUDIO_MANIFEST.find(e => e.id === id && e.category === 'music');
    if (!entry || entry.files.length === 0) return;

    this.currentMusicId = id;
    const url = entry.files[0];
    this.loadBuffer(url).then(buf => {
      if (!buf || !this.ctx || !this.musicGain || this.currentMusicId !== id || !this.musicEnabled) return;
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

  public playForEvent(ev: LogEvent): void {
    switch (ev.kind) {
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
