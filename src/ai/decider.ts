import { getCard } from '../data/index';
import { apply, legalActions, query } from '../engine/index';
import type { Difficulty, GameState, PlayerAction, PokemonInPlay, Seat } from '../engine/types';

export interface AiDecisionResult {
  action: PlayerAction;
  score: number;
  fallback: boolean;
}

/**
 * Evaluate board state from `seat`'s perspective.
 * Used both for 1-ply Normal evaluation and CRN Hard rollout evaluation.
 */
export function evaluateState(state: GameState, seat: Seat): number {
  const opp = query.otherSeat(seat);
  if (state.winner === seat) return 100_000;
  if (state.winner === opp) return -100_000;
  if (state.winner === 'draw') return 0;

  const me = state.players[seat];
  const foe = state.players[opp];

  let score = 0;

  // 1. Prize advantage (biggest driver in Pokémon TCG: each Prize ~ 420 pts)
  const myPrizesLeft = me.prizes.filter(Boolean).length;
  const foePrizesLeft = foe.prizes.filter(Boolean).length;
  score += (6 - myPrizesLeft) * 440;
  score -= (6 - foePrizesLeft) * 440;

  // 2. Board presence: Active + Bench HP, stage, energy, attack readiness, damage
  const evalSide = (s: Seat): number => {
    const p = state.players[s];
    let v = 0;
    const mons = query.getAllPokemon(state, s);
    v += Math.min(mons.length, 4) * 38;
    if (mons.length === 1) v -= 85; // danger of losing by empty bench!

    for (const mon of mons) {
      const def = getCard(mon.cardId);
      const maxHp = query.effectiveMaxHp(state, s, mon);
      const remHp = Math.max(0, maxHp - mon.damage);
      const isAct = p.active?.uid === mon.uid;

      // Remaining HP value
      v += (remHp / 10) * (isAct ? 2.4 : 1.7);
      // Stage & evolution progress
      if (def.stage === 'Stage1') v += 42;
      if (def.stage === 'Stage2') v += 92;
      if (def.ruleBox === 'ex') v += 30;
      if (def.ruleBox === 'mega-ex') v += 48;

      // Attached energy value (diminishing returns past max attack cost)
      const units = query.countTotalEnergyUnits(state, s, mon);
      const maxCost = Math.max(1, ...(def.attacks || []).map(a => a.cost.length));
      v += Math.min(units, maxCost + 1) * (isAct ? 32 : 24);

      // Can pay best attack right now (huge priority for Active attacker!)
      let bestAtkDmg = 0;
      for (const atk of def.attacks || []) {
        if (query.canPayEnergyCost(state, s, mon, atk.cost)) {
          bestAtkDmg = Math.max(bestAtkDmg, atk.baseDamage || 60);
        }
      }
      if (bestAtkDmg > 0) {
        v += (isAct ? 95 : 22) + bestAtkDmg * 0.25;
      }

      // Tool attached
      if (mon.tool && query.isToolEffectActive(state)) v += 20;

      // Conditions penalty
      if (mon.conditions.includes('Asleep') || mon.conditions.includes('Paralyzed')) v -= 35;
      if (mon.conditions.includes('Confused')) v -= 18;
      if (mon.conditions.includes('Burned')) v -= 12;
      // Poisoned can be good with Binding Mochi!
      if (mon.conditions.includes('Poisoned')) {
        const hasMochi = query.getActiveToolId(state, mon) === 'binding-mochi';
        v += hasMochi ? 10 : -8;
      }
    }

    // Hand size (sweet spot ~5-7 cards)
    v += Math.min(p.hand.length, 7) * 14;
    // Deck health (avoid self deck-out)
    if (p.deck.length <= 4) v -= (5 - p.deck.length) * 140;

    return v;
  };

  score += evalSide(seat) - evalSide(opp);
  return score;
}

function pokemonPriorityScore(state: GameState, seat: Seat, mon: PokemonInPlay): number {
  const def = getCard(mon.cardId);
  const maxHp = query.effectiveMaxHp(state, seat, mon);
  const remHp = maxHp - mon.damage;
  let v = remHp * 0.4;
  if (def.stage === 'Stage2') v += 90;
  else if (def.stage === 'Stage1') v += 45;
  if (def.ruleBox === 'mega-ex') v += 60;
  else if (def.ruleBox === 'ex') v += 40;
  v += query.countTotalEnergyUnits(state, seat, mon) * 35;
  return v;
}

/**
 * Resolve any non-main-phase pending decision using fast domain heuristics + 1-ply evaluation.
 */
function choosePendingAction(
  state: GameState,
  seat: Seat,
  actions: PlayerAction[],
  difficulty: Difficulty
): AiDecisionResult {
  const pend = state.pending!;

  // Setup: pick best Active (prefer non-ex utility/evolver or sturdy Basic), bench useful Basics
  if (pend.kind === 'SETUP_ACTIVE') {
    let best = actions[0];
    let bestVal = -Infinity;
    for (const a of actions) {
      if (a.type !== 'SETUP_SELECT_ACTIVE') continue;
      const card = state.players[seat].hand.find(c => c.uid === a.cardUid);
      const def = card ? getCard(card.cardId) : null;
      let v = 0;
      if (def) {
        // Prefer low retreat cost / utility starters (Budew, Tatsugiri, Solrock) or solid Basics
        if (def.name === 'Budew' || def.name === 'Tatsugiri' || def.name === 'Mega Kangaskhan ex') v += 50;
        if (def.ruleBox === 'none') v += 15;
        v += (def.hp || 60) * 0.15 - (def.retreatCost ?? 1) * 12;
      }
      if (v > bestVal) {
        bestVal = v;
        best = a;
      }
    }
    return { action: best, score: bestVal, fallback: false };
  }

  if (pend.kind === 'SETUP_BENCH') {
    // Bench remaining Basics up to 3-4 for healthy setup
    const toggle = actions.find(a => a.type === 'SETUP_TOGGLE_BENCH' && !pend.selectedUids.includes(a.cardUid));
    if (toggle && pend.selectedUids.length < 4) {
      return { action: toggle, score: 10, fallback: false };
    }
    const confirm = actions.find(a => a.type === 'SETUP_CONFIRM_BENCH') || actions[0];
    return { action: confirm, score: 0, fallback: false };
  }

  if (pend.kind === 'MULLIGAN_DRAW') {
    // Draw max (up to 3) extra cards on mulligan!
    const best = actions.reduce((acc, a) => {
      if (a.type === 'MULLIGAN_DRAW' && acc.type === 'MULLIGAN_DRAW') {
        return Math.min(a.count, 3) > Math.min(acc.count, 3) ? a : acc;
      }
      return acc;
    }, actions[0]);
    return { action: best, score: 20, fallback: false };
  }

  if (pend.kind === 'CHOOSE_PRIZE') {
    return { action: actions[0], score: 0, fallback: false };
  }

  if (pend.kind === 'CHOOSE_NEW_ACTIVE') {
    let best = actions[0];
    let bestVal = -Infinity;
    for (const a of actions) {
      if (a.type !== 'CHOOSE_TARGET') continue;
      const loc = query.findPokemon(state, a.targetUids[0]);
      if (!loc) continue;
      let v = pokemonPriorityScore(state, seat, loc.pokemon);
      // Prefer a Pokémon that can attack next turn or has low retreat cost
      const def = getCard(loc.pokemon.cardId);
      const canAtk = (def.attacks || []).some(atk => query.canPayEnergyCost(state, seat, loc.pokemon, atk.cost));
      if (canAtk) v += 140;
      v -= query.effectiveRetreatCost(state, seat, loc.pokemon) * 18;
      if (v > bestVal) {
        bestVal = v;
        best = a;
      }
    }
    return { action: best, score: bestVal, fallback: false };
  }

  // Generic 1-ply simulation over all candidate pending answers!
  let best = actions[0];
  let bestScore = -Infinity;
  const maxEval = difficulty === 'easy' ? 8 : 24;
  const step = Math.max(1, Math.floor(actions.length / maxEval));

  for (let i = 0; i < actions.length; i += step) {
    const a = actions[i];
    const res = apply(state, a);
    if (!res.ok) continue;
    let sc = evaluateState(res.state, seat);
    // Prefer picking more cards on beneficial searches (not discard costs)
    if (a.type === 'CHOOSE_CARDS' && pend.kind === 'PICK_CARDS' && pend.zone !== 'hand') {
      sc += a.cardUids.length * 18;
      for (const uid of a.cardUids) {
        const c = pend.cards.find(x => x.uid === uid);
        if (c) {
          const d = getCard(c.cardId);
          if (d.stage === 'Stage2' || d.ruleBox === 'mega-ex') sc += 22;
          else if (d.stage === 'Stage1' || d.ruleBox === 'ex') sc += 14;
          else if (d.trainerSubtype === 'Supporter') sc += 12;
        }
      }
    }
    if (sc > bestScore) {
      bestScore = sc;
      best = a;
    }
  }
  return { action: best, score: bestScore, fallback: false };
}

/**
 * Fast greedy completion of a single pending chain for rollout evaluation.
 */
function resolvePendingChainFast(state: GameState, seat: Seat, maxSteps = 5): GameState {
  let st = state;
  let steps = 0;
  while (st.pending !== null && st.winner === null && steps < maxSteps) {
    const acts = legalActions(st, st.pending.seat);
    if (acts.length === 0) break;
    const pick = choosePendingAction(st, st.pending.seat, acts, 'normal').action;
    const res = apply(st, pick);
    if (!res.ok) break;
    st = res.state;
    steps++;
  }
  void seat;
  return st;
}

/**
 * Evaluate opponent's best immediate counter-attack (1 reply ply for Hard AI with CRN).
 */
function estimateOpponentBestReply(state: GameState, mySeat: Seat): number {
  if (state.winner !== null) return evaluateState(state, mySeat);
  const oppSeat = query.otherSeat(mySeat);
  if (state.activeSeat !== oppSeat || state.phase !== 'main') {
    return evaluateState(state, mySeat);
  }
  const oppActs = legalActions(state, oppSeat).filter(a => a.type === 'USE_ATTACK');
  if (oppActs.length === 0) return evaluateState(state, mySeat);

  let worstForMe = evaluateState(state, mySeat);
  for (const a of oppActs) {
    const res = apply(state, a);
    if (!res.ok) continue;
    const resolved = resolvePendingChainFast(res.state, oppSeat, 4);
    const val = evaluateState(resolved, mySeat);
    if (val < worstForMe) worstForMe = val;
  }
  return worstForMe;
}

/**
 * Main AI decision entry point.
 * Follows KB `card-games.md` §4:
 * - Never treats `PASS_TURN` as an equal candidate against attack/setup actions; `PASS_TURN` is fallback only.
 * - Deterministic given state & seed.
 */
export function chooseAction(
  state: GameState,
  seat: Seat,
  difficulty: Difficulty = 'normal'
): AiDecisionResult {
  const actions = legalActions(state, seat);
  if (actions.length === 0) {
    throw new Error(`AI called with 0 legalActions for seat ${seat}`);
  }
  if (actions.length === 1) {
    return { action: actions[0], score: 0, fallback: false };
  }

  if (state.pending !== null) {
    return choosePendingAction(state, seat, actions, difficulty);
  }

  const baseEval = evaluateState(state, seat);
  const passAction = actions.find(a => a.type === 'PASS_TURN')!;
  const nonPass = actions.filter(a => a.type !== 'PASS_TURN');
  if (nonPass.length === 0) {
    return { action: passAction, score: baseEval, fallback: true };
  }

  // Separate main-phase setup actions from turn-ending attacks
  const setupActions = nonPass.filter(a => a.type !== 'USE_ATTACK');
  const attackActions = nonPass.filter(a => a.type === 'USE_ATTACK');

  // Avoid infinite Solar Transfer loops: skip unlimited ability if AI already used it twice this turn
  const filteredSetup = setupActions.filter(a => {
    if (a.type === 'USE_ABILITY' && !a.fromHandCardUid) {
      const loc = query.findPokemon(state, a.pokemonUid);
      const ab = loc ? getCard(loc.pokemon.cardId).abilities?.[a.abilityIndex] : null;
      if (ab?.unlimited) {
        const recentMoves = state.actionHistory
          .slice(-4)
          .filter(h => h.seat === seat && h.type === 'USE_ABILITY' && h.pokemonUid === a.pokemonUid).length;
        if (recentMoves >= 1) return false;
      }
    }
    return true;
  });

  // Easy mode: simplified 1-step choices with deterministic 20% suboptimal picks (still active & fun)
  if (difficulty === 'easy') {
    const hash = Math.abs(state.seed * 7 + state.turn * 31 + state.actionHistory.length * 13);
    if (attackActions.length > 0 && (setupActions.length === 0 || hash % 3 === 0)) {
      return { action: attackActions[hash % attackActions.length], score: baseEval, fallback: false };
    }
    const easySetup = filteredSetup.filter(a => a.type !== 'RETREAT');
    if (easySetup.length > 0 && hash % 4 !== 0) {
      return { action: easySetup[hash % easySetup.length], score: baseEval, fallback: false };
    }
    if (attackActions.length > 0) {
      return { action: attackActions[0], score: baseEval, fallback: false };
    }
    return { action: passAction, score: baseEval, fallback: true };
  }

  // Score all setup actions (non-attack) by 1-ply delta (Normal) or 2-ply combo lookahead (Hard)
  let bestSetup: PlayerAction | null = null;
  let bestSetupGain = 0;

  for (const a of filteredSetup) {
    let priorBonus = 0;
    if (a.type === 'EVOLVE_POKEMON') priorBonus += 45;
    if (a.type === 'ATTACH_ENERGY') {
      const loc = query.findPokemon(state, a.targetUid);
      if (loc) {
        const def = getCard(loc.pokemon.cardId);
        const maxCost = Math.max(1, ...(def.attacks || []).map(x => x.cost.length));
        const units = query.countTotalEnergyUnits(state, seat, loc.pokemon);
        const isBigAttacker = def.ruleBox !== 'none' || def.stage === 'Stage2' || (def.attacks || []).some(x => x.baseDamage >= 100 || x.id === 'powerful-hand' || x.id === 'night-joker' || x.id === 'seek-inspiration');
        if (units < maxCost) priorBonus += isBigAttacker ? 55 : 22;
        if (loc.isActive && isBigAttacker) priorBonus += 25;
      }
    }
    if (a.type === 'PLAY_BASIC') priorBonus += 20;
    if (a.type === 'ATTACH_TOOL') priorBonus += 18;
    if (a.type === 'USE_STADIUM') priorBonus += 35;
    if (a.type === 'USE_ABILITY') {
      const loc = a.fromHandCardUid ? null : query.findPokemon(state, a.pokemonUid);
      const ab = loc ? getCard(loc.pokemon.cardId).abilities?.[a.abilityIndex] : null;
      if (ab?.id === 'cursed-blast' || ab?.id === 'teleporter' || ab?.id === 'memory-helix') {
        priorBonus += 0; // let exact evaluateState delta decide self-KO / attack abilities
      } else if (
        state.players[seat].deck.length <= 7 &&
        (ab?.id === 'trade' || ab?.id === 'flip-the-script' || ab?.id === 'run-errand' || ab?.id === 'lunar-cycle' || ab?.id === 'recon-directive')
      ) {
        priorBonus -= 90; // never deck yourself out with optional draw abilities
      } else {
        priorBonus += 25;
      }
    }
    if (a.type === 'PLAY_ITEM' || a.type === 'PLAY_SUPPORTER') {
      const c = state.players[seat].hand.find(x => x.uid === a.cardUid);
      const eff = c ? getCard(c.cardId).trainerEffectId : '';
      if (eff === 'buddy-buddy-poffin' || eff === 'precious-trolley' || eff === 'rare-candy') priorBonus += 45;
      const lowDeck = state.players[seat].deck.length <= 9;
      if (eff === 'lillies-determination') priorBonus += lowDeck ? -60 : state.players[seat].hand.length <= 4 ? 35 : -25;
      if (eff === 'judge') priorBonus += lowDeck ? -60 : state.players[seat].hand.length >= 5 ? -20 : 10;
      if (eff === 'gwynn' || eff === 'iriss-fighting-spirit') priorBonus += lowDeck ? -60 : 20;
      if (eff === 'scoop-up-cyclone') priorBonus -= 35;
      if (eff === 'switch') priorBonus -= 12;
      if (eff === 'bosss-orders' && attackActions.length === 0) priorBonus -= 35;
    }
    if (a.type === 'RETREAT') {
      const benchLoc = query.findPokemon(state, a.benchUid);
      const benchCanAtk = benchLoc
        ? (getCard(benchLoc.pokemon.cardId).attacks || []).some(atk => query.canPayEnergyCost(state, seat, benchLoc.pokemon, atk.cost))
        : false;
      priorBonus += attackActions.length === 0 && benchCanAtk ? 65 : -18;
    }

    const res = apply(state, a);
    if (!res.ok) continue;
    const after = resolvePendingChainFast(res.state, seat, 4);
    let gain = evaluateState(after, seat) - baseEval + priorBonus;

    // Hard AI: 2-ply combo lookahead — check if this setup action enables a much stronger attack!
    if (difficulty === 'hard' && after.winner === null && after.activeSeat === seat && after.phase === 'main') {
      const followAtks = legalActions(after, seat).filter(x => x.type === 'USE_ATTACK');
      let bestFollow = -Infinity;
      for (const fa of followAtks) {
        const fRes = apply(after, fa);
        if (!fRes.ok) continue;
        const fAfter = resolvePendingChainFast(fRes.state, seat, 4);
        const fVal = 0.7 * evaluateState(fAfter, seat) + 0.3 * estimateOpponentBestReply(fAfter, seat);
        if (fVal > bestFollow) bestFollow = fVal;
      }
      if (bestFollow > -Infinity) {
        // Compare against best immediate attack without this setup action
        const comboBonus = Math.max(0, (bestFollow - baseEval) * 0.25);
        gain += comboBonus;
      }
    }

    if (gain > bestSetupGain) {
      bestSetupGain = gain;
      bestSetup = a;
    }
  }

  // If there is a strong positive setup play (evolve, attach energy, draw, bench), do it BEFORE attacking!
  if (bestSetup !== null && bestSetupGain > 6) {
    return { action: bestSetup, score: baseEval + bestSetupGain, fallback: false };
  }

  // Otherwise, evaluate all legal ATTACKS (always prefer a positive attack over passing!)
  if (attackActions.length > 0) {
    let bestAtk = attackActions[0];
    let bestAtkScore = -Infinity;

    for (const a of attackActions) {
      const res = apply(state, a);
      if (!res.ok) continue;
      const after = resolvePendingChainFast(res.state, seat, 5);
      const val =
        difficulty === 'hard'
          ? 0.7 * evaluateState(after, seat) + 0.3 * estimateOpponentBestReply(after, seat)
          : evaluateState(after, seat);
      if (val > bestAtkScore) {
        bestAtkScore = val;
        bestAtk = a;
      }
    }
    return { action: bestAtk, score: bestAtkScore, fallback: false };
  }

  // If no attack is available, still take any mildly helpful setup action before falling back to PASS_TURN
  if (bestSetup !== null && bestSetupGain > 0) {
    return { action: bestSetup, score: baseEval + bestSetupGain, fallback: false };
  }

  return { action: passAction, score: baseEval, fallback: true };
}
