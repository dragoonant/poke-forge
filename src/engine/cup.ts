import { DECKS_LIST } from '../data/index';
import type { CupMatchup, CupState, DeckEntry, Difficulty } from './types';

const ROUND_NAMES = ['Quarterfinal', 'Semifinal', 'Championship Final'];
const ROUND_DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const RIVAL_NAMES = ['Stadium Challenger', 'Regional Finalist', 'Grand Champion'];

function seededPick<T>(items: T[], seed: number, count: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  let s = seed | 0;
  while (out.length < count && pool.length > 0) {
    s = (Math.imul(s + 0x6d2b79f5, 1664525) + 1013904223) | 0;
    const idx = Math.abs(s) % pool.length;
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

export function createCup(
  playerDeckId: string,
  playerDeckName: string,
  seed: number,
  customDeck?: DeckEntry[]
): CupState {
  const otherDecks = DECKS_LIST.filter(d => d.id !== playerDeckId);
  const opponents = seededPick(otherDecks.length >= 3 ? otherDecks : DECKS_LIST, seed, 3);
  const matches: CupMatchup[] = opponents.map((deck, i) => ({
    round: i,
    roundName: ROUND_NAMES[i],
    opponentDeckId: deck.id,
    opponentName: `${RIVAL_NAMES[i]} (${deck.name})`,
    difficulty: ROUND_DIFFS[i],
    result: 'pending',
  }));
  return {
    id: `cup-${seed}`,
    playerDeckId,
    playerDeckName,
    customDeck,
    seed,
    currentRound: 0,
    matches,
    status: 'active',
    startedAt: new Date().toISOString(),
  };
}

export function recordCupResult(cup: CupState, won: boolean): CupState {
  if (cup.status !== 'active') return cup;
  const nextMatches = cup.matches.map((m, idx) =>
    idx === cup.currentRound ? { ...m, result: (won ? 'won' : 'lost') as 'won' | 'lost' } : m
  );
  if (!won) {
    return {
      ...cup,
      matches: nextMatches,
      status: 'eliminated',
    };
  }
  const nextRound = cup.currentRound + 1;
  if (nextRound >= nextMatches.length) {
    return {
      ...cup,
      matches: nextMatches,
      currentRound: nextRound,
      status: 'champion',
    };
  }
  return {
    ...cup,
    matches: nextMatches,
    currentRound: nextRound,
    status: 'active',
  };
}
