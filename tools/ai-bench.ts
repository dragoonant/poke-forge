import { DECKS_LIST } from '../src/data/index';
import { apply, createMatch, legalActions } from '../src/engine/index';
import { chooseAction } from '../src/ai/decider';
import type { Difficulty, PlayerAction, Seat } from '../src/engine/types';

type BotKind = Difficulty | 'random';

function pickAction(state: ReturnType<typeof createMatch>, seat: Seat, kind: BotKind, rng: () => number): PlayerAction {
  if (kind === 'random') {
    const acts = legalActions(state, seat);
    return acts[Math.floor(rng() * acts.length)];
  }
  return chooseAction(state, seat, kind).action;
}

function runBench(label: string, botA: BotKind, botB: BotKind, numGames: number) {
  let winsA = 0;
  let winsB = 0;
  let draws = 0;
  let capped = 0;
  let emptyTurnsA = 0;
  let totalTurnsA = 0;
  let attacksA = 0;
  let energiesA = 0;
  let evosA = 0;

  for (let g = 0; g < numGames; g++) {
    // True mirrored pairings: each deck pair is played in BOTH seats (`card-games.md` §4)
    const pairIdx = Math.floor(g / 2);
    const seatA: Seat = (g % 2) as Seat;
    const seatB: Seat = seatA === 0 ? 1 : 0;
    const d0 = DECKS_LIST[pairIdx % DECKS_LIST.length];
    const d1 = DECKS_LIST[(pairIdx + 3) % DECKS_LIST.length];

    let seed = 9001 + g * 53;
    const rng = () => {
      seed = (Math.imul(seed + 0x6d2b79f5, 1664525) + 1013904223) | 0;
      return ((seed >>> 0) % 100000) / 100000;
    };

    let state = createMatch({
      seed: 20000 + g,
      decks: [d0.cards, d1.cards],
      deckIds: [d0.id, d1.id],
      deckNames: [d0.name, d1.name],
      names: [d0.name, d1.name],
      difficulty: 'normal',
      mode: 'quick',
    });

    let steps = 0;
    let lastTurnCounted = -1;
    let actionsThisTurnA = 0;
    let hadNonPassThisTurnA = false;

    while (state.winner === null && steps < 500) {
      const actingSeat: Seat = state.pending ? state.pending.seat : state.activeSeat;
      const kind = actingSeat === seatA ? botA : botB;

      if (!state.pending && actingSeat === seatA && state.turn !== lastTurnCounted) {
        if (lastTurnCounted > 0 && actionsThisTurnA === 0 && hadNonPassThisTurnA) emptyTurnsA++;
        lastTurnCounted = state.turn;
        totalTurnsA++;
        actionsThisTurnA = 0;
        hadNonPassThisTurnA = legalActions(state, seatA).some(a => a.type !== 'PASS_TURN');
      }

      const act = pickAction(state, actingSeat, kind, rng);
      if (actingSeat === seatA && !state.pending && act.type !== 'PASS_TURN') {
        actionsThisTurnA++;
        if (act.type === 'USE_ATTACK') attacksA++;
        if (act.type === 'ATTACH_ENERGY') energiesA++;
        if (act.type === 'EVOLVE_POKEMON') evosA++;
      }

      const res = apply(state, act);
      if (!res.ok) throw new Error(`AI produced illegal action: ${JSON.stringify(act)} -> ${res.reason}`);
      state = res.state;
      steps++;
    }

    if (state.winner === seatA) winsA++;
    else if (state.winner === seatB) winsB++;
    else if (state.winner === 'draw') draws++;
    else capped++;
  }

  const pct = ((winsA / Math.max(1, winsA + winsB)) * 100).toFixed(1);
  const emptyPct = ((emptyTurnsA / Math.max(1, totalTurnsA)) * 100).toFixed(1);
  console.log(
    `${label}: ${winsA}W-${winsB}L-${draws}D (cap ${capped}) | win=${pct}% | A emptyTurns=${emptyPct}% | atk=${attacksA} eng=${energiesA} evo=${evosA}`
  );
  return { winsA, winsB, draws, capped, winPct: Number(pct) };
}

const r1 = runBench('Normal vs Random (20 games)', 'normal', 'random', 20);
const r2 = runBench('Hard vs Easy (20 games)', 'hard', 'easy', 20);
if (r1.winPct < 95) {
  console.error(`ai-bench FAILED: Normal vs Random win rate ${r1.winPct}% < 95% gate`);
  process.exit(1);
}
console.log(`ai-bench OK: Normal vs Random ${r1.winPct}% (>=95%), Hard vs Easy ${r2.winPct}%.`);
