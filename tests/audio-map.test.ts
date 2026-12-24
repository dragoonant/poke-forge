import { describe, it, expect } from 'vitest';
import { AUDIO_MANIFEST, audioEngine } from '../src/audio/audio';
import type { LogEventKind } from '../src/engine/types';

describe('Audio Map & Multi-Take Manifest (Rule 35)', () => {
  it('defines all expected SFX and Music IDs uniquely', () => {
    const ids = AUDIO_MANIFEST.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const req of [
      'card-play',
      'card-draw',
      'energy-attach',
      'evolve',
      'attack-hit',
      'attack-super',
      'ko-shatter',
      'prize-claim',
      'heal',
      'shuffle',
      'coin-flip',
      'music-calm',
      'music-battle',
      'music-tense',
      'music-victory',
      'music-defeat',
    ]) {
      expect(ids).toContain(req);
    }
  });

  it('handles every LogEventKind cleanly without throwing', () => {
    const kinds: LogEventKind[] = [
      'MATCH_START', 'MULLIGAN', 'COIN_FLIP', 'TURN_START', 'DRAW', 'PLAY_BASIC',
      'EVOLVE', 'ATTACH_ENERGY', 'PLAY_TRAINER', 'STADIUM_SET', 'ATTACH_TOOL',
      'ABILITY', 'RETREAT', 'SWITCH', 'ATTACK', 'DAMAGE', 'COUNTERS', 'HEAL',
      'STATUS', 'KO', 'PRIZE_TAKE', 'DECK_SHUFFLE', 'DISCARD', 'EFFECT_BLOCKED',
      'COIN_TOSS', 'CHECKUP', 'WIN',
    ];
    for (const kind of kinds) {
      expect(() =>
        audioEngine.playForEvent({ seq: 1, turn: 1, seat: 0, kind, message: 'test' })
      ).not.toThrow();
    }
  });
});
