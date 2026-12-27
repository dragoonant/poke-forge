import { DECKS_LIST } from '../src/data/index';
import { apply, createMatch, legalActions, makeTrace, replayTrace, view } from '../src/engine/index';
import type { GameState, PlayerAction, Seat } from '../src/engine/types';

const args = process.argv.slice(2);
const gamesIdx = args.indexOf('--games');
const numGames = gamesIdx >= 0 ? Number(args[gamesIdx + 1]) : 20;
const quiet = args.includes('--quiet');

function countTotalCards(state: GameState, seat: Seat): number {
  const p = state.players[seat];
  let n = p.deck.length + p.hand.length + p.discard.length + p.prizes.filter(Boolean).length;
  if (p.active) {
    n += p.active.stack.length + p.active.energy.length + (p.active.tool ? 1 : 0);
  }
  for (const b of p.bench) {
    if (b) n += b.stack.length + b.energy.length + (b.tool ? 1 : 0);
  }
  if (state.stadium && state.stadium.owner === seat) n += 1;
  // Also count cards temporarily held in pending continuations (top-deck pools, held energy)
  if (state.pending && 'continuation' in state.pending) {
    const data = state.pending.continuation.data;
    if (state.pending.seat === seat) {
      if (Array.isArray(data.pool)) n += data.pool.length;
      if (Array.isArray(data.cards)) n += data.cards.length;
      if (data.card) n += 1;
      if (data.current) n += 1;
      if (Array.isArray(data.rest)) n += data.rest.length;
    }
  }
  return n;
}

function checkInvariants(state: GameState, step: number): void {
  for (const s of [0, 1] as Seat[]) {
    const total = countTotalCards(state, s);
    if (total !== 60) {
      throw new Error(`Card conservation violated at step ${step} (turn ${state.turn}, seat ${s}): ${total} !== 60, pending=${state.pending?.kind}`);
    }
    const p = state.players[s];
    for (const m of [p.active, ...p.bench]) {
      if (!m) continue;
      if (Number.isNaN(m.damage) || m.damage < 0 || m.damage % 10 !== 0) {
        throw new Error(`Invalid damage ${m.damage} on ${m.cardId} at step ${step}`);
      }
    }

    // Hidden-info leak test: ensure view(state, s) never exposes opponent hand uids or prize uids
    const v = view(state, s);
    const vJson = JSON.stringify(v);
    const opp = state.players[s === 0 ? 1 : 0];
    for (const hc of opp.hand) {
      if (vJson.includes(`"${hc.uid}"`)) {
        throw new Error(`Hidden-info LEAK: opponent hand uid ${hc.uid} visible in view(seat ${s})`);
      }
    }
    for (const pr of p.prizes) {
      if (pr && vJson.includes(`"${pr.uid}"`)) {
        throw new Error(`Hidden-info LEAK: own face-down prize uid ${pr.uid} visible in view(seat ${s})`);
      }
    }
  }
}

function pickRandomAction(actions: PlayerAction[], rng: () => number): PlayerAction {
  // Slight preference for non-pass actions in sim so games actually progress quickly
  const nonPass = actions.filter(a => a.type !== 'PASS_TURN');
  const pool = nonPass.length > 0 && rng() < 0.85 ? nonPass : actions;
  return pool[Math.floor(rng() * pool.length)];
}

let finished = 0;
let capped = 0;
let totalActions = 0;
let totalTurns = 0;

for (let g = 0; g < numGames; g++) {
  const d0 = DECKS_LIST[g % DECKS_LIST.length];
  const d1 = DECKS_LIST[(g * 3 + 1) % DECKS_LIST.length];
  let seed = 1000 + g * 37;
  const rng = () => {
    seed = (Math.imul(seed + 0x6d2b79f5, 1664525) + 1013904223) | 0;
    return ((seed >>> 0) % 100000) / 100000;
  };

  let state = createMatch({
    seed: 5000 + g,
    decks: [d0.cards, d1.cards],
    deckIds: [d0.id, d1.id],
    deckNames: [d0.name, d1.name],
    names: [d0.name, d1.name],
    difficulty: 'normal',
    mode: 'quick',
  });

  const MAX_STEPS = 600;
  let steps = 0;
  while (state.winner === null && steps < MAX_STEPS) {
    checkInvariants(state, steps);
    const acts = legalActions(state);
    if (acts.length === 0) {
      throw new Error(`Empty legalActions at game ${g} step ${steps} (phase=${state.phase}, pending=${state.pending?.kind})`);
    }
    const chosen = pickRandomAction(acts, rng);
    const res = apply(state, chosen);
    if (!res.ok) {
      throw new Error(`Legal action rejected at game ${g} step ${steps}: ${JSON.stringify(chosen)} -> ${res.reason}`);
    }
    state = res.state;
    steps++;
    totalActions++;
  }

  checkInvariants(state, steps);
  if (state.winner !== null) finished++;
  else capped++;
  totalTurns += state.turn;

  // Replay & JSON snapshot round-trip check on first 3 games
  if (g < 3) {
    const snap = JSON.parse(JSON.stringify(state)) as GameState;
    if (snap.turn !== state.turn || snap.log.length !== state.log.length) {
      throw new Error(`Snapshot round-trip mismatch in game ${g}`);
    }
    const trace = makeTrace(state);
    const rep = replayTrace(trace);
    if (!rep.ok || rep.finalState.turn !== state.turn || rep.finalState.winner !== state.winner) {
      throw new Error(`Replay mismatch in game ${g}: ${rep.error}`);
    }
  }

  if (!quiet) {
    console.log(`Game ${g + 1}/${numGames}: ${d0.id} vs ${d1.id} -> winner=${state.winner ?? 'CAP'} turns=${state.turn} steps=${steps}`);
  }
}

console.log(`sim OK: ${numGames} games (${finished} finished, ${capped} capped), ${totalActions} actions, avg ${(totalTurns / numGames).toFixed(1)} turns, 0 invariant/leak errors.`);
