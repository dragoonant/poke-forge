import { getCard } from '../data/index';
import {
  advanceKoQueue,
  checkKnockOuts,
  checkWinConditions,
  clearSwitchableEffects,
  createPokemonInPlay,
  drawCards,
  emit,
  enforceBenchLimits,
  placeDamageCounters,
  removeFromHand,
  runPokemonCheckup,
  shuffleDeck,
  switchActivePokemon,
} from './combat';
import {
  applyRiskyRuinsIfTriggered,
  canActivateAbility,
  executeAttack,
  resolveContinuation,
  runActivatedAbility,
  runUseStadium,
  startTrainerEffect,
  triggerOnBenchFromHand,
  triggerOnEvolveFromHand,
} from './effects';
import {
  canEvolveTarget,
  canPlayTrainerNow,
  canUseStadium,
  countTotalEnergyUnits,
  effectiveRetreatCost,
  findPokemon,
  firstOpenBenchSlot,
  getActiveToolId,
  getAllPokemon,
  getBenchedPokemon,
  hasActiveAbilityOnBoard,
  hasOpenBenchSlot,
  maxBenchSize,
  otherSeat,
  whyNotAttack,
  whyNotRetreat,
} from './query';
import { flipCoin, shuffleInPlace } from './rng';
import type {
  ApplyResult,
  CardInstance,
  DeckEntry,
  GameState,
  MatchConfig,
  PlayerAction,
  PlayerState,
  PlayerView,
  Seat,
} from './types';

function makeDeckInstances(entries: DeckEntry[], owner: Seat, nextUidRef: { v: number }): CardInstance[] {
  const out: CardInstance[] = [];
  for (const e of entries) {
    for (let i = 0; i < e.count; i++) {
      out.push({ uid: `c-${nextUidRef.v++}`, cardId: e.cardId, owner });
    }
  }
  return out;
}

function createPlayerState(
  seat: Seat,
  name: string,
  deckId: string,
  entries: DeckEntry[],
  nextUidRef: { v: number }
): PlayerState {
  return {
    seat,
    name,
    deckId,
    deck: makeDeckInstances(entries, seat, nextUidRef),
    hand: [],
    discard: [],
    prizes: [null, null, null, null, null, null],
    active: null,
    bench: [null, null, null, null, null],
    mulligans: 0,
    mulliganHands: [],
    ownMulliganAck: true,
    oppMulliganAck: true,
    setupReady: false,
    koLastOpponentTurn: false,
    attachedEnergyThisTurn: false,
    playedSupporterThisTurn: false,
    playedStadiumThisTurn: false,
    usedStadiumThisTurn: false,
    retreatedThisTurn: false,
    usedGlobalAbilityTags: [],
    attackedCountThisTurn: 0,
  };
}

function dealOpeningHandWithMulligans(state: GameState, seat: Seat): void {
  const p = state.players[seat];
  for (let attempt = 0; attempt < 50; attempt++) {
    shuffleInPlace(state, p.deck);
    p.hand = p.deck.splice(0, 7);
    const hasBasic = p.hand.some(c => {
      const d = getCard(c.cardId);
      return d.supertype === 'Pokemon' && d.stage === 'Basic';
    });
    if (hasBasic) return;
    p.mulligans++;
    // Use display-only snapshot UIDs so revealed mulligan hands never leak live card UIDs after reshuffle
    p.mulliganHands.push(p.hand.map((c, idx) => ({ ...c, uid: `mull-${seat}-${p.mulligans}-${idx}` })));
    p.deck.push(...p.hand);
    p.hand = [];
  }
  // Safety fallback if a custom deck somehow didn't hit a Basic in 50 tries
  const bIdx = p.deck.findIndex(c => getCard(c.cardId).supertype === 'Pokemon' && getCard(c.cardId).stage === 'Basic');
  if (bIdx >= 0) {
    const basic = p.deck.splice(bIdx, 1)[0];
    p.hand = [basic, ...p.deck.splice(0, 6)];
  }
}

export function createMatch(config: MatchConfig): GameState {
  const nextUidRef = { v: 1 };
  const p0 = createPlayerState(0, config.names[0], config.deckIds[0], config.decks[0], nextUidRef);
  const p1 = createPlayerState(1, config.names[1], config.deckIds[1], config.decks[1], nextUidRef);

  const state: GameState = {
    version: 1,
    seed: config.seed,
    rngState: (config.seed ^ 0x9e3779b9) >>> 0,
    nextUid: nextUidRef.v,
    turn: 0,
    activeSeat: 0,
    startingSeat: 0,
    phase: 'setup',
    players: [p0, p1],
    stadium: null,
    turnEffects: [],
    pending: null,
    koQueue: [],
    afterPending: 'none',
    winner: null,
    winReason: null,
    log: [],
    actionHistory: [],
    config: structuredClone(config),
  };

  emit(state, 0, 'MATCH_START', `Match started: ${config.names[0]} (${config.deckNames[0]}) vs ${config.names[1]} (${config.deckNames[1]}).`, {
    deckIds: config.deckIds,
    seed: config.seed,
  });

  dealOpeningHandWithMulligans(state, 0);
  dealOpeningHandWithMulligans(state, 1);

  p0.ownMulliganAck = p0.mulligans === 0;
  p1.ownMulliganAck = p1.mulligans === 0;
  p0.oppMulliganAck = p1.mulligans === 0;
  p1.oppMulliganAck = p0.mulligans === 0;

  finishSetupIfReady(state);
  return state;
}

function openSetupActive(state: GameState, seat: Seat): void {
  const p = state.players[seat];
  const basics = p.hand.filter(c => {
    const d = getCard(c.cardId);
    return d.supertype === 'Pokemon' && d.stage === 'Basic';
  });
  state.pending = {
    kind: 'SETUP_ACTIVE',
    seat,
    prompt: `${p.name}: Choose 1 Basic Pokémon for your Active Spot.`,
    candidateUids: basics.map(c => c.uid),
  };
}

function emitMulliganRevealLogs(state: GameState): void {
  for (const s of [0, 1] as Seat[]) {
    const p = state.players[s];
    if (p.mulligans <= 0) continue;
    if (state.log.some(ev => ev.kind === 'MULLIGAN' && ev.seat === s)) continue;
    const hands = p.mulliganHands ?? [];
    const summary = hands
      .map((h, i) => {
        const names = h.map(c => getCard(c.cardId).name).join(', ');
        return hands.length > 1 ? `Hand #${i + 1}: ${names}` : names;
      })
      .join(' | ');
    emit(
      state,
      s,
      'MULLIGAN',
      summary
        ? `${p.name} took ${p.mulligans} mulligan${p.mulligans === 1 ? '' : 's'} (no Basic Pokémon). Revealed: ${summary}.`
        : `${p.name} took ${p.mulligans} mulligan${p.mulligans === 1 ? '' : 's'}.`,
      {
        count: p.mulligans,
        revealedHands: hands.map(h => h.map(c => c.cardId)),
      }
    );
  }
}

function finishSetupIfReady(state: GameState): void {
  const p0 = state.players[0];
  const p1 = state.players[1];

  if (p0.ownMulliganAck === false && (p0.mulliganHands?.length ?? 0) > 0) {
    state.pending = {
      kind: 'MULLIGAN_REVEAL',
      seat: 0,
      revealedSeat: 0,
      prompt: `${p0.name}: No Basic Pokémon — ${p0.mulligans} Mulligan${p0.mulligans === 1 ? '' : 's'} Redrawn`,
      revealedHands: structuredClone(p0.mulliganHands),
      ownMulligans: p0.mulligans,
      opponentMulligans: 0,
    };
    return;
  }
  if (!p0.setupReady) {
    openSetupActive(state, 0);
    return;
  }
  if (p1.ownMulliganAck === false && (p1.mulliganHands?.length ?? 0) > 0) {
    state.pending = {
      kind: 'MULLIGAN_REVEAL',
      seat: 1,
      revealedSeat: 1,
      prompt: `${p1.name}: No Basic Pokémon — ${p1.mulligans} Mulligan${p1.mulligans === 1 ? '' : 's'} Redrawn`,
      revealedHands: structuredClone(p1.mulliganHands),
      ownMulligans: p1.mulligans,
      opponentMulligans: 0,
    };
    return;
  }
  if (!p1.setupReady) {
    openSetupActive(state, 1);
    return;
  }

  // Both players have set up their Active & Bench face-down.
  // Now reveal mulligan hands publicly and resolve net mulligan bonus draws.
  emitMulliganRevealLogs(state);

  const diff = p0.mulligans - p1.mulligans;
  if (diff < 0) {
    if (p1.oppMulliganAck === false && (p0.mulliganHands?.length ?? 0) > 0) {
      state.pending = {
        kind: 'MULLIGAN_REVEAL',
        seat: 1,
        revealedSeat: 0,
        prompt: `${p1.name}: ${p0.name}'s Revealed Mulligan Hand${p0.mulligans === 1 ? '' : 's'}`,
        revealedHands: structuredClone(p0.mulliganHands),
        ownMulligans: p1.mulligans,
        opponentMulligans: p0.mulligans,
      };
      return;
    }
    const maxDraw = Math.abs(diff);
    const ownMulligans = p0.mulligans;
    const opponentMulligans = p1.mulligans;
    p0.mulligans = 0;
    p1.mulligans = 0;
    p0.oppMulliganAck = true;
    state.pending = {
      kind: 'MULLIGAN_DRAW',
      seat: 0,
      prompt: `${p0.name}: ${p1.name} Mulliganed — Draw up to ${maxDraw} Extra Card${maxDraw === 1 ? '' : 's'}?`,
      maxDraw,
      revealedHands: structuredClone(p1.mulliganHands ?? []),
      ownMulligans,
      opponentMulligans,
    };
    return;
  }

  if (diff > 0) {
    if (p0.oppMulliganAck === false && (p1.mulliganHands?.length ?? 0) > 0) {
      state.pending = {
        kind: 'MULLIGAN_REVEAL',
        seat: 0,
        revealedSeat: 1,
        prompt: `${p0.name}: ${p1.name}'s Revealed Mulligan Hand${p1.mulligans === 1 ? '' : 's'}`,
        revealedHands: structuredClone(p1.mulliganHands),
        ownMulligans: p0.mulligans,
        opponentMulligans: p1.mulligans,
      };
      return;
    }
    const maxDraw = diff;
    const ownMulligans = p1.mulligans;
    const opponentMulligans = p0.mulligans;
    p0.mulligans = 0;
    p1.mulligans = 0;
    p1.oppMulliganAck = true;
    state.pending = {
      kind: 'MULLIGAN_DRAW',
      seat: 1,
      prompt: `${p1.name}: ${p0.name} Mulliganed — Draw up to ${maxDraw} Extra Card${maxDraw === 1 ? '' : 's'}?`,
      maxDraw,
      revealedHands: structuredClone(p0.mulliganHands ?? []),
      ownMulligans,
      opponentMulligans,
    };
    return;
  }

  // diff === 0: if both players took an equal number of mulligans (> 0), both still inspect each other's revealed hands
  if (p0.oppMulliganAck === false && (p1.mulliganHands?.length ?? 0) > 0) {
    state.pending = {
      kind: 'MULLIGAN_REVEAL',
      seat: 0,
      revealedSeat: 1,
      prompt: `${p0.name}: ${p1.name}'s Revealed Mulligan Hand${p1.mulligans === 1 ? '' : 's'}`,
      revealedHands: structuredClone(p1.mulliganHands),
      ownMulligans: p0.mulligans,
      opponentMulligans: p1.mulligans,
    };
    return;
  }
  if (p1.oppMulliganAck === false && (p0.mulliganHands?.length ?? 0) > 0) {
    state.pending = {
      kind: 'MULLIGAN_REVEAL',
      seat: 1,
      revealedSeat: 0,
      prompt: `${p1.name}: ${p0.name}'s Revealed Mulligan Hand${p0.mulligans === 1 ? '' : 's'}`,
      revealedHands: structuredClone(p0.mulliganHands),
      ownMulligans: p1.mulligans,
      opponentMulligans: p0.mulligans,
    };
    return;
  }
  p0.mulligans = 0;
  p1.mulligans = 0;

  // Set 6 Prize cards face down for each player
  for (const s of [0, 1] as Seat[]) {
    const p = state.players[s];
    for (let i = 0; i < 6; i++) {
      p.prizes[i] = p.deck.shift() ?? null;
    }
  }

  const startSeat: Seat = flipCoin(state) ? 0 : 1;
  state.startingSeat = startSeat;
  emit(state, startSeat, 'COIN_FLIP', `Coin flip: ${state.players[startSeat].name} goes first!`, {
    startingSeat: startSeat,
  });
  startTurn(state, startSeat);
}

function startTurn(state: GameState, seat: Seat): void {
  state.turn += 1;
  state.activeSeat = seat;
  state.phase = 'main';
  state.afterPending = 'none';

  // Expire outdated turnEffects and pokemon effects
  state.turnEffects = state.turnEffects.filter(e => e.expiresAfterTurn >= state.turn);
  for (const s of [0, 1] as Seat[]) {
    for (const mon of getAllPokemon(state, s)) {
      mon.effects = mon.effects.filter(e => e.expiresAfterTurn >= state.turn);
      mon.abilitiesUsedThisTurn = [];
    }
  }

  const p = state.players[seat];
  p.attachedEnergyThisTurn = false;
  p.playedSupporterThisTurn = false;
  p.playedStadiumThisTurn = false;
  p.usedStadiumThisTurn = false;
  p.retreatedThisTurn = false;
  p.usedGlobalAbilityTags = [];
  p.attackedCountThisTurn = 0;

  emit(state, seat, 'TURN_START', `Turn ${state.turn} — ${p.name}'s turn.`, { turn: state.turn });

  // Draw Step: deck-out loses immediately
  if (p.deck.length === 0) {
    const opp = otherSeat(seat);
    state.winner = opp;
    state.winReason = `${p.name} had no cards left to draw at the start of their turn!`;
    state.phase = 'finished';
    emit(state, opp, 'WIN', state.winReason, { winner: opp });
    return;
  }
  drawCards(state, seat, 1);
}

function finishTurnAfterAttackOrPass(state: GameState): void {
  if (state.winner !== null) return;
  if (state.pending !== null) return;
  if (advanceKoQueue(state)) return;

  // Powerglass Tool: at end of turn after attacking, if Active has Powerglass, attach 1 Basic Energy from discard
  const curP = state.players[state.activeSeat];
  if (
    curP.attackedCountThisTurn > 0 &&
    curP.active &&
    getActiveToolId(state, curP.active) === 'powerglass'
  ) {
    const basicIdx = curP.discard.findIndex(c => getCard(c.cardId).energySubtype === 'Basic');
    if (basicIdx >= 0) {
      const e = curP.discard.splice(basicIdx, 1)[0];
      curP.active.energy.push(e);
      emit(state, state.activeSeat, 'ATTACH_ENERGY', `Powerglass attached ${getCard(e.cardId).name} from discard to ${getCard(curP.active.cardId).name}.`);
    }
  }

  // Ignition Energy: discard at end of your turn!
  for (const mon of getAllPokemon(state, state.activeSeat)) {
    const igns = mon.energy.filter(e => getCard(e.cardId).specialEnergyId === 'ignition-energy');
    if (igns.length > 0) {
      mon.energy = mon.energy.filter(e => getCard(e.cardId).specialEnergyId !== 'ignition-energy');
      curP.discard.push(...igns);
      emit(state, state.activeSeat, 'DISCARD', `Ignition Energy discarded from ${getCard(mon.cardId).name} at end of turn.`);
    }
  }

  // Clear current player's koLastOpponentTurn after their turn ends
  curP.koLastOpponentTurn = false;

  // Pokémon Checkup between turns
  if (runPokemonCheckup(state)) {
    state.afterPending = 'checkup';
    return;
  }
  if (checkWinConditions(state)) return;

  startTurn(state, otherSeat(state.activeSeat));
}

// ============================================================================
// LEGAL ACTIONS GENERATOR
// ============================================================================

function buildCardCombinations(validUids: string[], min: number, max: number, cap = 24): string[][] {
  const out: string[][] = [];
  const clampedMax = Math.min(max, validUids.length);
  const clampedMin = Math.min(min, clampedMax);

  if (clampedMin === 0) out.push([]);
  if (clampedMax === 0) return out;

  // Always include single picks when allowed
  if (clampedMin <= 1 && clampedMax >= 1) {
    for (const u of validUids) {
      out.push([u]);
      if (out.length >= cap) return out;
    }
  }

  // Include pairs / triples / max-size picks deterministically
  if (clampedMax >= 2) {
    // First-N pick
    for (let k = Math.max(2, clampedMin); k <= clampedMax; k++) {
      out.push(validUids.slice(0, k));
      if (out.length >= cap) return out;
    }
    // Diverse pairs
    if (clampedMin <= 2) {
      for (let i = 0; i < validUids.length && out.length < cap; i++) {
        for (let j = i + 1; j < validUids.length && out.length < cap; j++) {
          const pair = [validUids[i], validUids[j]];
          if (!out.some(x => x.length === 2 && x[0] === pair[0] && x[1] === pair[1])) {
            out.push(pair);
          }
        }
      }
    }
  }
  return out.length > 0 ? out : [validUids.slice(0, clampedMin)];
}

function buildCounterAllocations(
  state: GameState,
  _targetSeat: Seat,
  validTargetUids: string[],
  totalCounters: number,
  exact: boolean
): Record<string, number>[] {
  if (validTargetUids.length === 0) return [{}];
  const out: Record<string, number>[] = [];

  // Option 1: All counters on each single target
  for (const uid of validTargetUids) {
    out.push({ [uid]: totalCounters });
  }

  // Option 2: Even spread across targets
  if (validTargetUids.length > 1) {
    const spread: Record<string, number> = {};
    let rem = totalCounters;
    let i = 0;
    while (rem > 0) {
      const u = validTargetUids[i % validTargetUids.length];
      spread[u] = (spread[u] || 0) + 1;
      rem--;
      i++;
    }
    out.push(spread);

    // Option 3: Smart KO-focused allocation (finish off low-HP targets first)
    const sortedByRemHp = [...validTargetUids]
      .map(uid => {
        const loc = findPokemon(state, uid);
        const remHp = loc ? Math.max(10, (getCard(loc.pokemon.cardId).hp || 100) - loc.pokemon.damage) : 100;
        return { uid, countersNeeded: Math.ceil(remHp / 10) };
      })
      .sort((a, b) => a.countersNeeded - b.countersNeeded);

    const smart: Record<string, number> = {};
    let left = totalCounters;
    for (const item of sortedByRemHp) {
      if (left <= 0) break;
      const give = Math.min(left, item.countersNeeded);
      smart[item.uid] = give;
      left -= give;
    }
    if (left > 0) {
      const last = sortedByRemHp[sortedByRemHp.length - 1].uid;
      smart[last] = (smart[last] || 0) + left;
    }
    out.push(smart);
  }

  if (!exact) out.push({});
  return out;
}

export function legalActions(state: GameState, seat?: Seat): PlayerAction[] {
  if (state.winner !== null) return [];

  if (state.pending !== null) {
    const pend = state.pending;
    if (seat !== undefined && seat !== pend.seat) return [];
    const s = pend.seat;

    switch (pend.kind) {
      case 'SETUP_ACTIVE':
        return pend.candidateUids.map(cardUid => ({ type: 'SETUP_SELECT_ACTIVE', seat: s, cardUid }));
      case 'SETUP_BENCH': {
        const acts: PlayerAction[] = [{ type: 'SETUP_CONFIRM_BENCH', seat: s }];
        for (const cardUid of pend.candidateUids) {
          if (pend.selectedUids.includes(cardUid) || pend.selectedUids.length < pend.maxCount) {
            acts.push({ type: 'SETUP_TOGGLE_BENCH', seat: s, cardUid });
          }
        }
        return acts;
      }
      case 'MULLIGAN_REVEAL':
        return [{ type: 'MULLIGAN_ACK', seat: s }];
      case 'MULLIGAN_DRAW': {
        const acts: PlayerAction[] = [];
        for (let count = 0; count <= pend.maxDraw; count++) {
          acts.push({ type: 'MULLIGAN_DRAW', seat: s, count });
        }
        return acts;
      }
      case 'PICK_CARDS': {
        const combos = buildCardCombinations(pend.validUids, pend.min, pend.max);
        return combos.map(cardUids => ({ type: 'CHOOSE_CARDS', seat: s, cardUids }));
      }
      case 'PICK_POKEMON': {
        const combos = buildCardCombinations(pend.validUids, pend.min, pend.max);
        return combos.map(targetUids => ({ type: 'CHOOSE_TARGET', seat: s, targetUids }));
      }
      case 'PICK_ENERGY': {
        const combos = buildCardCombinations(pend.validEnergyUids, pend.min, pend.max);
        return combos.map(targetUids => ({ type: 'CHOOSE_TARGET', seat: s, targetUids }));
      }
      case 'PICK_OPTION':
        return pend.options.map(o => ({ type: 'CHOOSE_OPTION', seat: s, optionId: o.id }));
      case 'DISTRIBUTE_COUNTERS': {
        const allocs = buildCounterAllocations(state, pend.targetSeat, pend.validTargetUids, pend.totalCounters, pend.exact);
        return allocs.map(allocations => ({ type: 'ALLOCATE_COUNTERS', seat: s, allocations }));
      }
      case 'CHOOSE_PRIZE': {
        // Generate valid index picks of exact length pend.count (first-N plus shifted options)
        const avail = pend.availableIndices;
        const c = Math.min(pend.count, avail.length);
        const picks: number[][] = [avail.slice(0, c)];
        if (c === 1) {
          for (let i = 1; i < avail.length; i++) picks.push([avail[i]]);
        } else if (avail.length > c) {
          picks.push(avail.slice(avail.length - c));
        }
        return picks.map(indices => ({ type: 'CHOOSE_PRIZE', seat: s, indices }));
      }
      case 'CHOOSE_NEW_ACTIVE':
        return pend.validBenchUids.map(uid => ({ type: 'CHOOSE_TARGET', seat: s, targetUids: [uid] }));
    }
  }

  // Main phase
  if (state.phase !== 'main') return [];
  const s = state.activeSeat;
  if (seat !== undefined && seat !== s) return [];

  const p = state.players[s];
  const actions: PlayerAction[] = [];
  const allMyMons = getAllPokemon(state, s);

  // Hand actions
  for (const card of p.hand) {
    const def = getCard(card.cardId);
    if (def.supertype === 'Pokemon') {
      if (def.stage === 'Basic') {
        const openSlot = firstOpenBenchSlot(state, s);
        if (openSlot >= 0) {
          actions.push({ type: 'PLAY_BASIC', seat: s, cardUid: card.uid, slotIndex: openSlot });
        }
      } else {
        // Evolution targets
        for (const t of allMyMons) {
          if (canEvolveTarget(state, s, def, t, false).ok) {
            actions.push({ type: 'EVOLVE_POKEMON', seat: s, cardUid: card.uid, targetUid: t.uid });
          }
        }
        // Excited Dive (Talonflame ex from hand onto Bench!)
        const diveIdx = def.abilities?.findIndex(a => a.id === 'excited-dive') ?? -1;
        if (diveIdx >= 0 && hasOpenBenchSlot(state, s)) {
          const hasColorlessMega = allMyMons.some(m => {
            const md = getCard(m.cardId);
            return md.ruleBox === 'mega-ex' && md.energyType === 'Colorless';
          });
          if (hasColorlessMega) {
            actions.push({ type: 'USE_ABILITY', seat: s, pokemonUid: card.uid, abilityIndex: diveIdx, fromHandCardUid: card.uid });
          }
        }
      }
    } else if (def.supertype === 'Energy') {
      if (!p.attachedEnergyThisTurn && !(def.tags.includes('ace-spec') && !canPlayTrainerNow(state, s, card).ok)) {
        for (const t of allMyMons) {
          actions.push({ type: 'ATTACH_ENERGY', seat: s, cardUid: card.uid, targetUid: t.uid });
        }
      }
    } else if (def.supertype === 'Trainer') {
      if (canPlayTrainerNow(state, s, card).ok) {
        if (def.trainerSubtype === 'Item') {
          actions.push({ type: 'PLAY_ITEM', seat: s, cardUid: card.uid });
        } else if (def.trainerSubtype === 'Supporter') {
          actions.push({ type: 'PLAY_SUPPORTER', seat: s, cardUid: card.uid });
        } else if (def.trainerSubtype === 'Stadium') {
          actions.push({ type: 'PLAY_STADIUM', seat: s, cardUid: card.uid });
        } else if (def.trainerSubtype === 'Tool') {
          for (const t of allMyMons) {
            if (t.tool === null) {
              actions.push({ type: 'ATTACH_TOOL', seat: s, cardUid: card.uid, targetUid: t.uid });
            }
          }
        }
      }
    }
  }

  // Board Abilities
  for (const mon of allMyMons) {
    const def = getCard(mon.cardId);
    (def.abilities || []).forEach((ab, idx) => {
      if (ab.trigger === 'activated' && canActivateAbility(state, s, mon, idx)) {
        actions.push({ type: 'USE_ABILITY', seat: s, pokemonUid: mon.uid, abilityIndex: idx });
      }
    });
  }

  // Activated Stadium (Grand Tree, Academy at Night)
  if (canUseStadium(state, s)) {
    actions.push({ type: 'USE_STADIUM', seat: s });
  }

  // Retreat
  if (whyNotRetreat(state, s) === null) {
    for (const b of getBenchedPokemon(state, s)) {
      actions.push({ type: 'RETREAT', seat: s, benchUid: b.uid });
    }
  }

  // Attacks
  if (p.active) {
    const def = getCard(p.active.cardId);
    (def.attacks || []).forEach((_, idx) => {
      if (whyNotAttack(state, s, idx) === null) {
        actions.push({ type: 'USE_ATTACK', seat: s, attackIndex: idx });
      }
    });
  }

  // Pass turn is always legal in main phase
  actions.push({ type: 'PASS_TURN', seat: s });
  return actions;
}

// ============================================================================
// REDUCER (APPLY)
// ============================================================================

export function apply(prevState: GameState, action: PlayerAction): ApplyResult {
  if (prevState.winner !== null) {
    return { ok: false, state: prevState, events: [], reason: 'Match has already finished.' };
  }

  const state = structuredClone(prevState);
  const logStart = state.log.length;

  const fail = (reason: string): ApplyResult => ({
    ok: false,
    state: prevState,
    events: [],
    reason,
  });

  // Handle pending decisions first
  if (state.pending !== null) {
    const pend = state.pending;
    if (action.seat !== pend.seat) return fail(`Waiting for ${state.players[pend.seat].name}.`);
    const s = pend.seat;
    const p = state.players[s];

    switch (pend.kind) {
      case 'SETUP_ACTIVE': {
        if (action.type !== 'SETUP_SELECT_ACTIVE') return fail('Must select an Active Pokémon.');
        if (!pend.candidateUids.includes(action.cardUid)) return fail('Invalid Active Pokémon choice.');
        const card = removeFromHand(state, s, action.cardUid);
        if (!card) return fail('Card not found in hand.');
        p.active = createPokemonInPlay(card, 0);
        const remainingBasics = p.hand.filter(c => {
          const d = getCard(c.cardId);
          return d.supertype === 'Pokemon' && d.stage === 'Basic';
        });
        if (remainingBasics.length > 0) {
          state.pending = {
            kind: 'SETUP_BENCH',
            seat: s,
            prompt: `${p.name}: Optionally choose Basic Pokémon for your Bench, then confirm.`,
            selectedUids: [],
            candidateUids: remainingBasics.map(c => c.uid),
            maxCount: 5,
          };
        } else {
          p.setupReady = true;
          state.pending = null;
          finishSetupIfReady(state);
        }
        break;
      }
      case 'SETUP_BENCH': {
        if (action.type === 'SETUP_TOGGLE_BENCH') {
          if (!pend.candidateUids.includes(action.cardUid)) return fail('Invalid Bench Basic card.');
          if (pend.selectedUids.includes(action.cardUid)) {
            pend.selectedUids = pend.selectedUids.filter(u => u !== action.cardUid);
          } else {
            if (pend.selectedUids.length >= pend.maxCount) return fail('Bench is full (max 5).');
            pend.selectedUids.push(action.cardUid);
          }
        } else if (action.type === 'SETUP_CONFIRM_BENCH') {
          let slot = 0;
          for (const uid of pend.selectedUids) {
            const card = removeFromHand(state, s, uid);
            if (card && slot < 5) {
              p.bench[slot++] = createPokemonInPlay(card, 0);
            }
          }
          p.setupReady = true;
          state.pending = null;
          finishSetupIfReady(state);
        } else {
          return fail('Must toggle Bench Pokémon or confirm Bench.');
        }
        break;
      }
      case 'MULLIGAN_REVEAL': {
        if (action.type !== 'MULLIGAN_ACK') return fail('Must acknowledge revealed mulligan hand.');
        if (pend.revealedSeat === s) {
          state.players[s].ownMulliganAck = true;
        } else {
          state.players[s].oppMulliganAck = true;
        }
        state.pending = null;
        finishSetupIfReady(state);
        break;
      }
      case 'MULLIGAN_DRAW': {
        if (action.type !== 'MULLIGAN_DRAW') return fail('Must choose mulligan draw count.');
        if (action.count < 0 || action.count > pend.maxDraw) return fail('Invalid mulligan draw count.');
        if (action.count > 0) {
          drawCards(state, s, action.count);
        } else {
          emit(state, s, 'DRAW', `${state.players[s].name} chose to draw 0 extra cards from mulligan.`, { count: 0 });
        }
        state.pending = null;
        finishSetupIfReady(state);
        break;
      }
      case 'PICK_CARDS': {
        if (action.type !== 'CHOOSE_CARDS') return fail('Must choose cards.');
        const uids = [...new Set(action.cardUids)];
        if (uids.length < pend.min || uids.length > pend.max) {
          return fail(`Choose between ${pend.min} and ${pend.max} card(s).`);
        }
        for (const u of uids) {
          if (!pend.validUids.includes(u)) return fail('Selected card is not a valid choice.');
        }
        const cont = pend.continuation;
        state.pending = null;
        resolveContinuation(state, s, cont, { cardUids: uids });
        break;
      }
      case 'PICK_POKEMON': {
        if (action.type !== 'CHOOSE_TARGET') return fail('Must choose target Pokémon.');
        const uids = [...new Set(action.targetUids)];
        if (uids.length < pend.min || uids.length > pend.max) {
          return fail(`Choose between ${pend.min} and ${pend.max} Pokémon.`);
        }
        for (const u of uids) {
          if (!pend.validUids.includes(u)) return fail('Invalid Pokémon target.');
        }
        const cont = pend.continuation;
        state.pending = null;
        resolveContinuation(state, s, cont, { targetUids: uids });
        break;
      }
      case 'PICK_ENERGY': {
        if (action.type !== 'CHOOSE_TARGET') return fail('Must choose Energy.');
        const uids = [...new Set(action.targetUids)];
        if (uids.length < pend.min || uids.length > pend.max) {
          return fail(`Choose between ${pend.min} and ${pend.max} Energy.`);
        }
        for (const u of uids) {
          if (!pend.validEnergyUids.includes(u)) return fail('Invalid Energy choice.');
        }
        const cont = pend.continuation;
        state.pending = null;
        resolveContinuation(state, s, cont, { targetUids: uids });
        break;
      }
      case 'PICK_OPTION': {
        if (action.type !== 'CHOOSE_OPTION') return fail('Must choose an option.');
        if (!pend.options.some(o => o.id === action.optionId)) return fail('Invalid option.');
        const cont = pend.continuation;
        state.pending = null;
        resolveContinuation(state, s, cont, { optionId: action.optionId });
        break;
      }
      case 'DISTRIBUTE_COUNTERS': {
        if (action.type !== 'ALLOCATE_COUNTERS') return fail('Must allocate damage counters.');
        let total = 0;
        for (const [uid, count] of Object.entries(action.allocations)) {
          if (count < 0 || !Number.isInteger(count)) return fail('Invalid counter count.');
          if (count > 0 && !pend.validTargetUids.includes(uid)) return fail('Invalid target for damage counters.');
          total += count;
        }
        if (pend.exact && pend.validTargetUids.length > 0 && total !== pend.totalCounters) {
          return fail(`Must place exactly ${pend.totalCounters} damage counters.`);
        }
        if (total > pend.totalCounters) return fail(`Cannot place more than ${pend.totalCounters} counters.`);
        const cont = pend.continuation;
        state.pending = null;
        resolveContinuation(state, s, cont, { allocations: action.allocations });
        break;
      }
      case 'CHOOSE_PRIZE': {
        if (action.type !== 'CHOOSE_PRIZE') return fail('Must choose Prize cards.');
        const uniq = [...new Set(action.indices)];
        const need = Math.min(pend.count, pend.availableIndices.length);
        if (uniq.length !== need) return fail(`Must choose exactly ${need} Prize card(s).`);
        for (const idx of uniq) {
          if (!pend.availableIndices.includes(idx)) return fail('Invalid Prize card index.');
        }
        for (const idx of uniq) {
          const card = p.prizes[idx];
          if (card) {
            p.prizes[idx] = null;
            p.hand.push(card);
          }
        }
        emit(state, s, 'PRIZE_TAKE', `${p.name} took ${uniq.length} Prize card${uniq.length === 1 ? '' : 's'} (${p.prizes.filter(Boolean).length} left).`, {
          count: uniq.length,
          remaining: p.prizes.filter(Boolean).length,
        });
        state.pending = null;
        // Defer win check until all simultaneous prize-taking items in koQueue finish (Sudden Death rule!)
        const morePrizesPending = state.koQueue.some(q => q.prizeSeat !== undefined && (q.prizesToTake || 0) > 0);
        if (!morePrizesPending && checkWinConditions(state)) break;
        advanceKoQueue(state);
        break;
      }
      case 'CHOOSE_NEW_ACTIVE': {
        if (action.type !== 'CHOOSE_TARGET' || action.targetUids.length !== 1) return fail('Choose 1 Benched Pokémon.');
        const uid = action.targetUids[0];
        if (!pend.validBenchUids.includes(uid)) return fail('Invalid Bench Pokémon.');
        const bIdx = p.bench.findIndex(b => b && b.uid === uid);
        if (bIdx < 0) return fail('Bench Pokémon not found.');
        p.active = p.bench[bIdx];
        p.bench[bIdx] = null;
        emit(state, s, 'SWITCH', `${p.name} promoted ${getCard(p.active!.cardId).name} to the Active Spot.`, {
          incomingUid: p.active!.uid,
          incomingCardId: p.active!.cardId,
        });
        state.pending = null;
        advanceKoQueue(state);
        break;
      }
    }

    // After any pending resolves, check if KO / end-of-turn / checkup needs to resume
    if (state.pending === null && state.winner === null) {
      if (state.koQueue.length > 0) {
        advanceKoQueue(state);
      }
      if (state.pending === null && state.winner === null) {
        if (state.afterPending === 'end-turn') {
          state.afterPending = 'none';
          if (!checkKnockOuts(state, 'end-turn')) {
            finishTurnAfterAttackOrPass(state);
          } else if (state.pending !== null) {
            state.afterPending = 'end-turn';
          }
        } else if (state.afterPending === 'checkup') {
          state.afterPending = 'none';
          if (!checkWinConditions(state)) {
            startTurn(state, otherSeat(state.activeSeat));
          }
        }
      }
    }

    state.actionHistory.push(action);
    return { ok: true, state, events: state.log.slice(logStart) };
  }

  // Main Phase actions
  if (state.phase !== 'main') return fail('Not in Main Phase.');
  if (action.seat !== state.activeSeat) return fail('Not your turn.');
  const s = state.activeSeat;
  const p = state.players[s];

  switch (action.type) {
    case 'PLAY_BASIC': {
      const card = p.hand.find(c => c.uid === action.cardUid);
      if (!card) return fail('Card not in hand.');
      const def = getCard(card.cardId);
      if (def.supertype !== 'Pokemon' || def.stage !== 'Basic') return fail('Not a Basic Pokémon.');
      const limit = maxBenchSize(state, s);
      let slot = action.slotIndex !== undefined ? action.slotIndex : firstOpenBenchSlot(state, s);
      if (slot < 0 || slot >= limit || p.bench[slot] !== null) {
        slot = firstOpenBenchSlot(state, s);
      }
      if (slot < 0) return fail('Your Bench is full.');
      while (p.bench.length < limit) p.bench.push(null);
      removeFromHand(state, s, card.uid);
      const mon = createPokemonInPlay(card, state.turn);
      p.bench[slot] = mon;
      enforceBenchLimits(state);
      emit(state, s, 'PLAY_BASIC', `${p.name} played ${def.name} onto the Bench.`, {
        cardId: card.cardId,
        uid: mon.uid,
        slotIndex: slot,
      });
      applyRiskyRuinsIfTriggered(state, s, mon);
      if (!checkKnockOuts(state, 'continue-main')) {
        triggerOnBenchFromHand(state, s, mon);
      }
      break;
    }
    case 'EVOLVE_POKEMON': {
      const card = p.hand.find(c => c.uid === action.cardUid);
      const loc = findPokemon(state, action.targetUid);
      if (!card || !loc || loc.seat !== s) return fail('Invalid evolution target.');
      const def = getCard(card.cardId);
      const check = canEvolveTarget(state, s, def, loc.pokemon, false);
      if (!check.ok) return fail(check.reason || 'Cannot evolve.');
      removeFromHand(state, s, card.uid);
      const oldName = getCard(loc.pokemon.cardId).name;
      loc.pokemon.stack.push(card);
      loc.pokemon.cardId = card.cardId;
      loc.pokemon.evolvedTurn = state.turn;
      clearSwitchableEffects(loc.pokemon);
      emit(state, s, 'EVOLVE', `${p.name} evolved ${oldName} into ${def.name}!`, {
        pokemonUid: loc.pokemon.uid,
        cardId: card.cardId,
      });
      if (!checkKnockOuts(state, 'continue-main')) {
        triggerOnEvolveFromHand(state, s, loc.pokemon);
      }
      break;
    }
    case 'ATTACH_ENERGY': {
      if (p.attachedEnergyThisTurn) return fail('Already attached Energy this turn.');
      const card = p.hand.find(c => c.uid === action.cardUid);
      const loc = findPokemon(state, action.targetUid);
      if (!card || !loc || loc.seat !== s) return fail('Invalid Energy attachment.');
      const def = getCard(card.cardId);
      if (def.supertype !== 'Energy') return fail('Not an Energy card.');
      if (def.tags.includes('ace-spec')) {
        const chk = canPlayTrainerNow(state, s, card);
        if (!chk.ok) return fail(chk.reason || 'ACE SPEC blocked.');
      }
      removeFromHand(state, s, card.uid);
      loc.pokemon.energy.push(card);
      p.attachedEnergyThisTurn = true;
      emit(state, s, 'ATTACH_ENERGY', `${p.name} attached ${def.name} to ${getCard(loc.pokemon.cardId).name}.`, {
        cardId: card.cardId,
        targetUid: loc.pokemon.uid,
      });
      // Bubbly Water Energy cures all Special Conditions on Water Pokémon
      if (def.specialEnergyId === 'bubbly-water-energy' && getCard(loc.pokemon.cardId).energyType === 'Water') {
        loc.pokemon.conditions = [];
      }
      // Telepathic Psychic Energy: when attached from hand to a Psychic Pokémon, bench up to 2 Basic Psychic from deck
      if (
        def.specialEnergyId === 'telepathic-psychic-energy' &&
        getCard(loc.pokemon.cardId).energyType === 'Psychic' &&
        hasOpenBenchSlot(state, s) &&
        p.deck.length > 0
      ) {
        const sorted = [...p.deck].sort((a, b) => getCard(a.cardId).name.localeCompare(getCard(b.cardId).name));
        const validUids = sorted
          .filter(c => {
            const d = getCard(c.cardId);
            return d.supertype === 'Pokemon' && d.stage === 'Basic' && d.energyType === 'Psychic';
          })
          .map(c => c.uid);
        const openSlots = maxBenchSize(state, s) - getBenchedPokemon(state, s).length;
        state.pending = {
          kind: 'PICK_CARDS',
          seat: s,
          sourceCardId: card.cardId,
          purpose: 'telepathic-psychic',
          prompt: 'Telepathic Psychic Energy: Search deck for up to 2 Basic Psychic Pokémon onto your Bench.',
          zone: 'deck',
          cards: sorted,
          validUids,
          min: 0,
          max: Math.min(2, openSlots, validUids.length),
          continuation: { id: 'telepathic-psychic-bench', data: {} },
        };
      }
      break;
    }
    case 'ATTACH_TOOL': {
      const card = p.hand.find(c => c.uid === action.cardUid);
      const loc = findPokemon(state, action.targetUid);
      if (!card || !loc || loc.seat !== s) return fail('Invalid Tool target.');
      const def = getCard(card.cardId);
      if (def.supertype !== 'Trainer' || def.trainerSubtype !== 'Tool') return fail('Not a Tool card.');
      if (loc.pokemon.tool !== null) return fail('That Pokémon already has a Tool attached.');
      const chk = canPlayTrainerNow(state, s, card);
      if (!chk.ok) return fail(chk.reason || 'Cannot attach Tool.');
      removeFromHand(state, s, card.uid);
      loc.pokemon.tool = card;
      emit(state, s, 'ATTACH_TOOL', `${p.name} attached ${def.name} to ${getCard(loc.pokemon.cardId).name}.`, {
        cardId: card.cardId,
        targetUid: loc.pokemon.uid,
      });
      break;
    }
    case 'PLAY_ITEM':
    case 'PLAY_SUPPORTER': {
      const card = p.hand.find(c => c.uid === action.cardUid);
      if (!card) return fail('Card not in hand.');
      const def = getCard(card.cardId);
      if (action.type === 'PLAY_ITEM' && def.trainerSubtype !== 'Item') return fail('Not an Item.');
      if (action.type === 'PLAY_SUPPORTER' && def.trainerSubtype !== 'Supporter') return fail('Not a Supporter.');
      const chk = canPlayTrainerNow(state, s, card);
      if (!chk.ok) return fail(chk.reason || 'Cannot play Trainer.');
      removeFromHand(state, s, card.uid);
      if (def.trainerSubtype === 'Supporter') p.playedSupporterThisTurn = true;
      p.discard.push(card);
      emit(state, s, 'PLAY_TRAINER', `${p.name} played ${def.name}.`, {
        cardId: card.cardId,
        subtype: def.trainerSubtype,
      });
      startTrainerEffect(state, s, card);
      if (state.pending === null) checkKnockOuts(state, 'continue-main');
      break;
    }
    case 'PLAY_STADIUM': {
      const card = p.hand.find(c => c.uid === action.cardUid);
      if (!card) return fail('Card not in hand.');
      const def = getCard(card.cardId);
      if (def.trainerSubtype !== 'Stadium') return fail('Not a Stadium.');
      const chk = canPlayTrainerNow(state, s, card);
      if (!chk.ok) return fail(chk.reason || 'Cannot play Stadium.');
      removeFromHand(state, s, card.uid);
      if (state.stadium) {
        state.players[state.stadium.owner].discard.push(state.stadium.card);
      }
      state.stadium = { card, owner: s };
      p.playedStadiumThisTurn = true;
      emit(state, s, 'STADIUM_SET', `${p.name} played Stadium: ${def.name}.`, { cardId: card.cardId });
      enforceBenchLimits(state);
      // Gravity Mountain / Jamming Tower can cause immediate state-based KO!
      checkKnockOuts(state, 'continue-main');
      break;
    }
    case 'USE_STADIUM': {
      if (!canUseStadium(state, s)) return fail('Stadium cannot be used right now.');
      runUseStadium(state, s);
      break;
    }
    case 'USE_ABILITY': {
      // Handle Excited Dive (from hand)
      if (action.fromHandCardUid) {
        const card = p.hand.find(c => c.uid === action.fromHandCardUid);
        if (!card) return fail('Card not in hand.');
        const def = getCard(card.cardId);
        const ab = def.abilities?.[action.abilityIndex];
        if (!ab || ab.id !== 'excited-dive') return fail('Invalid hand ability.');
        const slot = firstOpenBenchSlot(state, s);
        if (slot < 0) return fail('Bench is full.');
        const hasColorlessMega = getAllPokemon(state, s).some(m => {
          const md = getCard(m.cardId);
          return md.ruleBox === 'mega-ex' && md.energyType === 'Colorless';
        });
        if (!hasColorlessMega) return fail('Need a Colorless Mega Evolution Pokémon ex in play.');
        removeFromHand(state, s, card.uid);
        const mon = createPokemonInPlay(card, state.turn);
        p.bench[slot] = mon;
        emit(state, s, 'ABILITY', `${p.name} used ${def.name}'s Excited Dive to bench it directly from hand!`, {
          cardId: card.cardId,
          uid: mon.uid,
          slotIndex: slot,
        });
        break;
      }

      const loc = findPokemon(state, action.pokemonUid);
      if (!loc || loc.seat !== s) return fail('Pokémon not found.');
      if (!canActivateAbility(state, s, loc.pokemon, action.abilityIndex)) return fail('Ability cannot be used now.');
      runActivatedAbility(state, s, loc.pokemon, action.abilityIndex);
      if (state.pending === null && state.afterPending === 'end-turn') {
        state.afterPending = 'none';
        if (!checkKnockOuts(state, 'end-turn')) {
          finishTurnAfterAttackOrPass(state);
        } else if (state.pending !== null) {
          state.afterPending = 'end-turn';
        }
      } else if (state.pending === null) {
        checkKnockOuts(state, 'continue-main');
      }
      break;
    }
    case 'RETREAT': {
      const reason = whyNotRetreat(state, s);
      if (reason) return fail(reason);
      const act = p.active!;
      const benchLoc = findPokemon(state, action.benchUid);
      if (!benchLoc || benchLoc.seat !== s || benchLoc.isActive) return fail('Invalid Bench Pokémon.');
      const cost = effectiveRetreatCost(state, s, act);
      const totalUnits = countTotalEnergyUnits(state, s, act);
      if (cost === 0) {
        p.retreatedThisTurn = true;
        switchActivePokemon(state, s, action.benchUid, 'RETREAT');
      } else if (totalUnits <= cost) {
        p.discard.push(...act.energy);
        act.energy = [];
        p.retreatedThisTurn = true;
        switchActivePokemon(state, s, action.benchUid, 'RETREAT');
      } else {
        // Determine exact minimum cards needed when multi-unit Energy (Wild Growth / Neo Upper) is attached
        const perCardUnits = act.energy.map(e => {
          const ed = getCard(e.cardId);
          if (ed.specialEnergyId === 'neo-upper-energy' && getCard(act.cardId).stage === 'Stage2') return 2;
          if (ed.energySubtype === 'Basic' && ed.provides === 'Grass' && hasActiveAbilityOnBoard(state, s, 'wild-growth')) return 2;
          return 1;
        });
        const sortedDesc = [...perCardUnits].sort((a, b) => b - a);
        let acc = 0;
        let minCards = 0;
        for (const u of sortedDesc) {
          acc += u;
          minCards++;
          if (acc >= cost) break;
        }
        state.pending = {
          kind: 'PICK_ENERGY',
          seat: s,
          sourceCardId: act.cardId,
          purpose: 'retreat-cost',
          prompt: `Retreat ${getCard(act.cardId).name}: Choose ${minCards === cost ? `${cost} Energy` : `${minCards}–${cost} Energy cards providing ${cost} Energy`} to discard.`,
          pokemonUid: act.uid,
          pokemonSeat: s,
          validEnergyUids: act.energy.map(e => e.uid),
          min: minCards,
          max: Math.min(cost, act.energy.length),
          continuation: { id: 'retreat-discard', data: { benchUid: action.benchUid } },
        };
      }
      break;
    }
    case 'USE_ATTACK': {
      const reason = whyNotAttack(state, s, action.attackIndex);
      if (reason) return fail(reason);
      const act = p.active!;
      const atk = getCard(act.cardId).attacks![action.attackIndex];
      state.phase = 'attack';
      p.attackedCountThisTurn += 1;

      // Confusion check before attack
      if (act.conditions.includes('Confused')) {
        const heads = flipCoin(state);
        emit(state, s, 'COIN_TOSS', `${getCard(act.cardId).name} Confusion flip: ${heads ? 'Heads (attacks!)' : 'Tails (3 damage counters to self!)'}`, {
          heads,
        });
        if (!heads) {
          placeDamageCounters(state, s, s, act, 3, 'checkup');
          if (!checkKnockOuts(state, 'end-turn')) {
            finishTurnAfterAttackOrPass(state);
          } else if (state.pending !== null) {
            state.afterPending = 'end-turn';
          }
          break;
        }
      }

      executeAttack(state, s, act, atk);

      if (state.pending !== null) {
        state.afterPending = 'end-turn';
      } else {
        if (!checkKnockOuts(state, 'end-turn')) {
          finishTurnAfterAttackOrPass(state);
        } else if (state.pending !== null) {
          state.afterPending = 'end-turn';
        }
      }
      break;
    }
    case 'PASS_TURN': {
      finishTurnAfterAttackOrPass(state);
      break;
    }
    default:
      return fail(`Action ${action.type} is not valid in Main Phase.`);
  }

  state.actionHistory.push(action);
  return { ok: true, state, events: state.log.slice(logStart) };
}

// ============================================================================
// HIDDEN-INFORMATION VIEW PROJECTION
// ============================================================================

export function view(state: GameState, seat: Seat): PlayerView {
  const me = state.players[seat];
  const opp = state.players[otherSeat(seat)];
  const myPending = state.pending && state.pending.seat === seat ? structuredClone(state.pending) : null;

  return {
    seat,
    turn: state.turn,
    activeSeat: state.activeSeat,
    startingSeat: state.startingSeat,
    phase: state.phase,
    stadium: state.stadium ? structuredClone(state.stadium) : null,
    turnEffects: structuredClone(state.turnEffects),
    pending: myPending,
    waitingForOpponent: state.pending !== null && state.pending.seat !== seat,
    winner: state.winner,
    winReason: state.winReason,
    log: structuredClone(state.log),
    me: {
      seat,
      name: me.name,
      deckId: me.deckId,
      deckCount: me.deck.length,
      deckSortedCardIds: me.deck.map(c => c.cardId).sort(),
      hand: structuredClone(me.hand),
      discard: structuredClone(me.discard),
      prizesRemaining: me.prizes.filter(Boolean).length,
      prizeSlots: me.prizes.map(c => c !== null),
      active: me.active ? structuredClone(me.active) : null,
      bench: me.bench.map(b => (b ? structuredClone(b) : null)),
      attachedEnergyThisTurn: me.attachedEnergyThisTurn,
      playedSupporterThisTurn: me.playedSupporterThisTurn,
      playedStadiumThisTurn: me.playedStadiumThisTurn,
      retreatedThisTurn: me.retreatedThisTurn,
    },
    opponent: {
      seat: opp.seat,
      name: opp.name,
      deckId: opp.deckId,
      deckCount: opp.deck.length,
      handCount: opp.hand.length,
      discard: structuredClone(opp.discard),
      prizesRemaining: opp.prizes.filter(Boolean).length,
      prizeSlots: opp.prizes.map(c => c !== null),
      active: opp.active ? structuredClone(opp.active) : null,
      bench: opp.bench.map(b => (b ? structuredClone(b) : null)),
    },
  };
}

// ============================================================================
// BLACK-BOX TRACE & REPLAY
// ============================================================================

export interface ReplayTrace {
  version: number;
  config: MatchConfig;
  actions: PlayerAction[];
  flaggedActionIndex?: number;
  note?: string;
}

export interface ReplayResult {
  ok: boolean;
  finalState: GameState;
  failedAt?: number;
  error?: string;
}

export function makeTrace(state: GameState, note?: string): ReplayTrace {
  return {
    version: state.version,
    config: structuredClone(state.config),
    actions: structuredClone(state.actionHistory),
    flaggedActionIndex: state.actionHistory.length,
    note,
  };
}

export function replayTrace(trace: ReplayTrace): ReplayResult {
  let st = createMatch(trace.config);
  for (let i = 0; i < trace.actions.length; i++) {
    const res = apply(st, trace.actions[i]);
    if (!res.ok) {
      return { ok: false, finalState: st, failedAt: i, error: res.reason || 'ILLEGAL' };
    }
    st = res.state;
  }
  return { ok: true, finalState: st };
}

export { shuffleDeck };
