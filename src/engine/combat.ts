import { getCard } from '../data/index';
import {
  effectiveMaxHp,
  findPokemon,
  getActiveToolId,
  getAllPokemon,
  getBenchedPokemon,
  getStadiumEffectId,
  hasActiveAbilityOnBoard,
  hasRuleBox,
  isAbilityActive,
  maxBenchSize,
  otherSeat,
} from './query';
import { flipCoin, shuffleInPlace } from './rng';
import type {
  CardInstance,
  GameState,
  LogEvent,
  LogEventKind,
  PokemonInPlay,
  Seat,
  SpecialCondition,
} from './types';

export function emit(
  state: GameState,
  seat: Seat,
  kind: LogEventKind,
  message: string,
  data?: Record<string, unknown>
): LogEvent {
  const ev: LogEvent = {
    seq: state.log.length + 1,
    turn: state.turn,
    seat,
    kind,
    message,
    ...(data ? { data } : {}),
  };
  state.log.push(ev);
  return ev;
}

export function drawCards(state: GameState, seat: Seat, count: number): CardInstance[] {
  const p = state.players[seat];
  const drawn: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    if (p.deck.length === 0) break;
    const c = p.deck.shift()!;
    p.hand.push(c);
    drawn.push(c);
  }
  if (drawn.length > 0) {
    emit(state, seat, 'DRAW', `${p.name} drew ${drawn.length} card${drawn.length === 1 ? '' : 's'}.`, {
      count: drawn.length,
    });
  }
  return drawn;
}

export function shuffleDeck(state: GameState, seat: Seat): void {
  shuffleInPlace(state, state.players[seat].deck);
  emit(state, seat, 'DECK_SHUFFLE', `${state.players[seat].name} shuffled their deck.`);
}

export function removeFromHand(state: GameState, seat: Seat, cardUid: string): CardInstance | null {
  const hand = state.players[seat].hand;
  const idx = hand.findIndex(c => c.uid === cardUid);
  if (idx < 0) return null;
  return hand.splice(idx, 1)[0];
}

export function createPokemonInPlay(card: CardInstance, turn: number): PokemonInPlay {
  return {
    uid: card.uid,
    cardId: card.cardId,
    stack: [card],
    energy: [],
    tool: null,
    damage: 0,
    conditions: [],
    playedTurn: turn,
    evolvedTurn: -1,
    abilitiesUsedThisTurn: [],
    effects: [],
  };
}

export function clearSwitchableEffects(pokemon: PokemonInPlay): void {
  pokemon.conditions = [];
  pokemon.effects = [];
}

export function switchActivePokemon(
  state: GameState,
  seat: Seat,
  benchUid: string,
  kind: 'SWITCH' | 'RETREAT' = 'SWITCH'
): boolean {
  const p = state.players[seat];
  const bIdx = p.bench.findIndex(b => b && b.uid === benchUid);
  if (bIdx < 0) return false;
  const incoming = p.bench[bIdx]!;
  const outgoing = p.active;
  p.bench[bIdx] = outgoing;
  p.active = incoming;
  if (outgoing) clearSwitchableEffects(outgoing);
  emit(
    state,
    seat,
    kind,
    `${p.name} switched ${getCard(incoming.cardId).name} into the Active Spot.`,
    {
      incomingUid: incoming.uid,
      incomingCardId: incoming.cardId,
      outgoingUid: outgoing?.uid ?? null,
    }
  );
  return true;
}

export function removePokemonFromBoard(
  state: GameState,
  seat: Seat,
  pokemonUid: string
): PokemonInPlay | null {
  const p = state.players[seat];
  if (p.active && p.active.uid === pokemonUid) {
    const mon = p.active;
    p.active = null;
    return mon;
  }
  const idx = p.bench.findIndex(b => b && b.uid === pokemonUid);
  if (idx >= 0) {
    const mon = p.bench[idx]!;
    p.bench[idx] = null;
    return mon;
  }
  return null;
}

export function collectPokemonCards(pokemon: PokemonInPlay): CardInstance[] {
  const cards: CardInstance[] = [...pokemon.stack, ...pokemon.energy];
  if (pokemon.tool) cards.push(pokemon.tool);
  return cards;
}

/** Mint fresh UIDs when cards move from a public zone back to a hidden zone (hand/deck). */
export function refreshHiddenUids(state: GameState, cards: CardInstance[]): CardInstance[] {
  return cards.map(c => ({ ...c, uid: `c-${state.nextUid++}` }));
}

export function hasRockyFightingEffectShield(pokemon: PokemonInPlay): boolean {
  const def = getCard(pokemon.cardId);
  if (def.energyType !== 'Fighting') return false;
  return pokemon.energy.some(e => getCard(e.cardId).specialEnergyId === 'rocky-fighting-energy');
}

export function hasDigImmunity(state: GameState, pokemon: PokemonInPlay): boolean {
  return pokemon.effects.some(
    e => e.kind === 'PREVENT_ALL_DAMAGE_AND_EFFECTS' && e.expiresAfterTurn >= state.turn
  );
}

export interface DamageOptions {
  ignoreWeakness?: boolean;
  ignoreResistance?: boolean;
  ignoreDefenderEffects?: boolean;
  isSelfDamage?: boolean;
  attackName?: string;
}

/**
 * One door for attack damage calculation (Standard rules exact order):
 * 1. Base damage (if <= 0, no damage dealt; modifiers do not turn 0 into >0).
 * 2. Effects on Attacking Pokémon (Active target only for Active-scoped buffs).
 * 3. Weakness (x2, Active target only).
 * 4. Resistance (-30, Active target only).
 * 5. Effects on Defending Pokémon (Bench immunities, Dig, Protect Charge).
 */
export function applyAttackDamage(
  state: GameState,
  attackerSeat: Seat,
  attacker: PokemonInPlay,
  defenderSeat: Seat,
  defender: PokemonInPlay,
  baseDamage: number,
  opts: DamageOptions = {}
): number {
  if (baseDamage <= 0) return 0;

  const atkDef = getCard(attacker.cardId);
  const defDef = getCard(defender.cardId);
  const defLoc = findPokemon(state, defender.uid);
  const targetIsActive = defLoc ? defLoc.isActive : false;

  // Bench attack damage immunity checks (Tera & Shaymin Flower Curtain)
  if (!targetIsActive && !opts.isSelfDamage) {
    if (defDef.tags.includes('tera')) {
      emit(
        state,
        defenderSeat,
        'EFFECT_BLOCKED',
        `${defDef.name}'s Tera ability prevented attack damage on the Bench!`,
        { targetUid: defender.uid }
      );
      return 0;
    }
    if (
      !hasRuleBox(defDef) &&
      attackerSeat !== defenderSeat &&
      hasActiveAbilityOnBoard(state, defenderSeat, 'flower-curtain')
    ) {
      emit(
        state,
        defenderSeat,
        'EFFECT_BLOCKED',
        `Shaymin's Flower Curtain prevented attack damage to Benched ${defDef.name}!`,
        { targetUid: defender.uid }
      );
      return 0;
    }
  }

  // Dig immunity (unless attacker ignores defender effects)
  if (!opts.isSelfDamage && !opts.ignoreDefenderEffects && hasDigImmunity(state, defender)) {
    emit(state, defenderSeat, 'EFFECT_BLOCKED', `${defDef.name} prevented all damage from Dig!`, {
      targetUid: defender.uid,
    });
    return 0;
  }

  let dmg = baseDamage;

  // Step 2: Effects on Attacking Pokémon (only when attacking opponent's Active Pokémon)
  if (!opts.isSelfDamage && targetIsActive && attackerSeat !== defenderSeat) {
    const defIsEx = hasRuleBox(defDef);

    // Turn effects: Black Belt's Training (+40 vs ex), Kieran (+30 vs ex), Premium Power Pro (+30 Fighting)
    for (const te of state.turnEffects) {
      if (te.seat !== attackerSeat || te.expiresAfterTurn < state.turn) continue;
      if (te.kind === 'BONUS_DAMAGE_VS_EX' && defIsEx) {
        dmg += te.amount || 0;
      }
      if (te.kind === 'BONUS_DAMAGE_FIGHTING' && atkDef.energyType === 'Fighting') {
        dmg += te.amount || 0;
      }
    }

    // Tools on attacker: Binding Mochi (+40 if Poisoned), Brave Bangle (+30 if non-Rule-Box vs ex)
    const atkTool = getActiveToolId(state, attacker);
    if (atkTool === 'binding-mochi' && attacker.conditions.includes('Poisoned')) {
      dmg += 40;
    }
    if (atkTool === 'brave-bangle' && !hasRuleBox(atkDef) && defIsEx) {
      dmg += 30;
    }

    // Board Abilities on attacker's side: Cynthia's Roserade (+30 per active copy for Cynthia's), Victini (+10 per copy for Evo Fire)
    for (const ally of getAllPokemon(state, attackerSeat)) {
      const ad = getCard(ally.cardId);
      if (
        atkDef.tags.includes('cynthias') &&
        ad.abilities?.some(a => a.id === 'cheer-on-to-glory') &&
        isAbilityActive(state, attackerSeat, ally, 'cheer-on-to-glory')
      ) {
        dmg += 30;
      }
      if (
        atkDef.energyType === 'Fire' &&
        (atkDef.stage === 'Stage1' || atkDef.stage === 'Stage2') &&
        ad.abilities?.some(a => a.id === 'victory-cheer') &&
        isAbilityActive(state, attackerSeat, ally, 'victory-cheer')
      ) {
        dmg += 10;
      }
    }

    // Growl / damage reduction on attacker
    for (const eff of attacker.effects) {
      if (eff.kind === 'DEAL_LESS_DAMAGE' && eff.expiresAfterTurn >= state.turn) {
        dmg = Math.max(0, dmg - (eff.amount || 0));
      }
    }
  }

  // Step 3 & 4: Weakness & Resistance (Active target only, not self damage)
  // Lillie's Clefairy ex Fairy Zone: opponent's Dragon Pokémon become Weak to Psychic (x2)
  if (!opts.isSelfDamage && targetIsActive && attackerSeat !== defenderSeat) {
    let effWeakness = defDef.weakness;
    if (defDef.energyType === 'Dragon' && hasActiveAbilityOnBoard(state, attackerSeat, 'fairy-zone')) {
      effWeakness = 'Psychic';
    }
    if (!opts.ignoreWeakness && effWeakness && effWeakness === atkDef.energyType) {
      dmg *= 2;
    }
    if (!opts.ignoreResistance && defDef.resistance && defDef.resistance === atkDef.energyType) {
      dmg = Math.max(0, dmg - 30);
    }
  }

  // Step 5: Effects on Defending Pokémon (Protect Charge -30)
  if (!opts.isSelfDamage && !opts.ignoreDefenderEffects) {
    for (const eff of defender.effects) {
      if (eff.kind === 'TAKE_LESS_DAMAGE' && eff.expiresAfterTurn >= state.turn) {
        dmg = Math.max(0, dmg - (eff.amount || 0));
      }
    }
  }

  if (dmg <= 0) return 0;

  defender.damage += dmg;
  emit(
    state,
    attackerSeat,
    'DAMAGE',
    `${defDef.name} took ${dmg} damage${opts.attackName ? ` from ${opts.attackName}` : ''}.`,
    {
      attackerUid: attacker.uid,
      targetUid: defender.uid,
      targetSeat: defenderSeat,
      amount: dmg,
      totalDamage: defender.damage,
      maxHp: effectiveMaxHp(state, defenderSeat, defender),
    }
  );
  return dmg;
}

/**
 * One door for placing damage counters (effects of attacks, Abilities, Stadiums, Checkup).
 * Respects Battle Cage (blocks opponent attack/ability counters on Bench)
 * and Rocky Fighting Energy (blocks opponent attack effects on Fighting Pokémon).
 */
export function placeDamageCounters(
  state: GameState,
  sourceSeat: Seat,
  targetSeat: Seat,
  target: PokemonInPlay,
  counters: number,
  sourceKind: 'attack' | 'ability' | 'stadium' | 'checkup'
): number {
  if (counters <= 0) return 0;
  const defDef = getCard(target.cardId);
  const loc = findPokemon(state, target.uid);
  const isBench = loc ? !loc.isActive : false;

  if (sourceSeat !== targetSeat) {
    if (
      (sourceKind === 'attack' || sourceKind === 'ability') &&
      isBench &&
      getStadiumEffectId(state) === 'battle-cage'
    ) {
      emit(
        state,
        targetSeat,
        'EFFECT_BLOCKED',
        `Battle Cage prevented ${counters} damage counter(s) on Benched ${defDef.name}.`,
        { targetUid: target.uid }
      );
      return 0;
    }
    if (sourceKind === 'attack' && hasRockyFightingEffectShield(target)) {
      emit(
        state,
        targetSeat,
        'EFFECT_BLOCKED',
        `Rocky Fighting Energy prevented attack effect on ${defDef.name}.`,
        { targetUid: target.uid }
      );
      return 0;
    }
    if (sourceKind === 'attack' && hasDigImmunity(state, target)) {
      emit(state, targetSeat, 'EFFECT_BLOCKED', `${defDef.name} prevented attack effect from Dig.`, {
        targetUid: target.uid,
      });
      return 0;
    }
  }

  target.damage += counters * 10;
  emit(
    state,
    sourceSeat,
    'COUNTERS',
    `Placed ${counters} damage counter${counters === 1 ? '' : 's'} (${counters * 10}) on ${defDef.name}.`,
    {
      targetUid: target.uid,
      targetSeat,
      counters,
      amount: counters * 10,
      totalDamage: target.damage,
      maxHp: effectiveMaxHp(state, targetSeat, target),
    }
  );
  return counters;
}

export function healPokemon(
  state: GameState,
  seat: Seat,
  target: PokemonInPlay,
  amount: number
): number {
  const healed = Math.min(target.damage, amount);
  if (healed <= 0) return 0;
  target.damage -= healed;
  emit(state, seat, 'HEAL', `Healed ${healed} damage from ${getCard(target.cardId).name}.`, {
    targetUid: target.uid,
    targetSeat: seat,
    amount: healed,
  });
  return healed;
}

export function hasBubblyWaterShield(pokemon: PokemonInPlay): boolean {
  const def = getCard(pokemon.cardId);
  if (def.energyType !== 'Water') return false;
  return pokemon.energy.some(e => getCard(e.cardId).specialEnergyId === 'bubbly-water-energy');
}

export function inflictCondition(
  state: GameState,
  sourceSeat: Seat,
  targetSeat: Seat,
  target: PokemonInPlay,
  condition: SpecialCondition,
  viaAttack = false
): boolean {
  const def = getCard(target.cardId);
  if (hasBubblyWaterShield(target)) {
    emit(state, targetSeat, 'EFFECT_BLOCKED', `Bubbly Water Energy prevented ${condition} on ${def.name}.`, {
      targetUid: target.uid,
    });
    return false;
  }
  if (viaAttack && sourceSeat !== targetSeat) {
    if (hasRockyFightingEffectShield(target)) {
      emit(state, targetSeat, 'EFFECT_BLOCKED', `Rocky Fighting Energy prevented ${condition} on ${def.name}.`, {
        targetUid: target.uid,
      });
      return false;
    }
    if (hasDigImmunity(state, target)) {
      emit(state, targetSeat, 'EFFECT_BLOCKED', `${def.name} prevented ${condition} from Dig.`, {
        targetUid: target.uid,
      });
      return false;
    }
  }
  // Mutually exclusive rotation conditions: Asleep, Paralyzed, Confused
  const rotation: SpecialCondition[] = ['Asleep', 'Paralyzed', 'Confused'];
  if (rotation.includes(condition)) {
    target.conditions = target.conditions.filter(c => !rotation.includes(c));
  }
  if (!target.conditions.includes(condition)) {
    target.conditions.push(condition);
  }
  emit(state, sourceSeat, 'STATUS', `${def.name} is now ${condition}.`, {
    targetUid: target.uid,
    targetSeat,
    condition,
  });
  return true;
}

export function checkWinConditions(state: GameState): boolean {
  if (state.winner !== null) return true;
  const wins: [number, number] = [0, 0];
  const reasons: [string[], string[]] = [[], []];

  for (const s of [0, 1] as Seat[]) {
    const opp = otherSeat(s);
    const myPrizesLeft = state.players[s].prizes.filter(Boolean).length;
    if (myPrizesLeft === 0) {
      wins[s]++;
      reasons[s].push(`${state.players[s].name} took all 6 Prize cards!`);
    }
    const oppHasPokemon = getAllPokemon(state, opp).length > 0;
    if (!oppHasPokemon && state.phase !== 'setup') {
      wins[s]++;
      reasons[s].push(`${state.players[opp].name} has no Pokémon left in play!`);
    }
  }

  if (wins[0] === 0 && wins[1] === 0) return false;

  if (wins[0] > wins[1]) {
    state.winner = 0;
    state.winReason = reasons[0][0];
  } else if (wins[1] > wins[0]) {
    state.winner = 1;
    state.winReason = reasons[1][0];
  } else {
    state.winner = 'draw';
    state.winReason = 'Both players met equal win conditions simultaneously (Sudden Death draw).';
  }
  state.phase = 'finished';
  state.pending = null;
  state.koQueue = [];
  emit(
    state,
    state.winner === 'draw' ? state.activeSeat : state.winner,
    'WIN',
    state.winReason,
    { winner: state.winner }
  );
  return true;
}

/**
 * Checks all Pokémon in play for damage >= effectiveMaxHp.
 * Discards KO'd Pokémon, queues Prize selections and new Active selections,
 * and opens the next pending decision if needed.
 * Returns true if a pending KO decision was opened or match ended.
 */
export function checkKnockOuts(
  state: GameState,
  afterStep: 'end-turn' | 'continue-main' | 'continue-attack' | 'checkup'
): boolean {
  if (state.winner !== null) return true;

  const prizesEarned: [number, number] = [0, 0];
  const needsNewActive: [boolean, boolean] = [false, false];

  for (const seat of [0, 1] as Seat[]) {
    const opp = otherSeat(seat);
    const p = state.players[seat];
    const mons = getAllPokemon(state, seat);
    for (const mon of mons) {
      const maxHp = effectiveMaxHp(state, seat, mon);
      if (mon.damage >= maxHp) {
        const def = getCard(mon.cardId);
        // Annihilape Durable Body: if KO'd by attack damage, flip coin -> heads survives at 10 HP!
        if (
          afterStep === 'end-turn' &&
          seat !== state.activeSeat &&
          def.abilities?.some(a => a.id === 'durable-body') &&
          isAbilityActive(state, seat, mon, 'durable-body')
        ) {
          const heads = flipCoin(state);
          emit(state, seat, 'COIN_TOSS', `${def.name} Durable Body flip: ${heads ? 'Heads (survives with 10 HP!)' : 'Tails (Knocked Out)'}.`, { heads });
          if (heads) {
            mon.damage = Math.max(0, maxHp - 10);
            continue;
          }
        }

        const wasActive = p.active?.uid === mon.uid;
        removePokemonFromBoard(state, seat, mon.uid);
        const cards = collectPokemonCards(mon);
        p.discard.push(...cards);
        let prizeValue: number = def.prizes || 1;
        // Lillie's Pearl: if Lillie's Pokémon KO'd by opponent attack damage, opponent takes 1 fewer Prize!
        if (
          afterStep === 'end-turn' &&
          seat !== state.activeSeat &&
          def.tags.includes('lillies') &&
          getActiveToolId(state, mon) === 'lillies-pearl'
        ) {
          prizeValue = Math.max(0, prizeValue - 1);
          emit(state, seat, 'EFFECT_BLOCKED', `Lillie's Pearl reduced Prizes taken for ${def.name} by 1!`);
        }
        prizesEarned[opp] += prizeValue;
        // Standard rule: Checkup KOs occur between turns, NOT "during your opponent's last turn"
        if (seat !== state.activeSeat && afterStep !== 'checkup') {
          p.koLastOpponentTurn = true;
        }
        emit(
          state,
          opp,
          'KO',
          `${def.name} was Knocked Out! ${state.players[opp].name} takes ${prizeValue} Prize card${prizeValue === 1 ? '' : 's'}.`,
          {
            koUid: mon.uid,
            koCardId: mon.cardId,
            koSeat: seat,
            prizeSeat: opp,
            prizes: prizeValue,
          }
        );
        if (wasActive) needsNewActive[seat] = true;
      }
    }
  }

  // Enforce Area Zero Underdepths bench limit if a Tera Pokémon left play
  enforceBenchLimits(state);

  // Queue prizes (active player first, then opponent)
  const order: Seat[] = [state.activeSeat, otherSeat(state.activeSeat)];
  for (const s of order) {
    const avail = state.players[s].prizes.filter(Boolean).length;
    const toTake = Math.min(avail, prizesEarned[s]);
    if (toTake > 0) {
      state.koQueue.push({ prizeSeat: s, prizesToTake: toTake, afterStep });
    }
  }

  // If a player has 0 Pokémon left right now AND the other still has Pokémon, we still let Prizes finish
  // OR if a player takes their last prize immediately, checkWinConditions fires right after prize take!
  for (const s of order) {
    if (needsNewActive[s] && state.players[s].active === null && getBenchedPokemon(state, s).length > 0) {
      state.koQueue.push({ newActiveSeat: s, afterStep });
    }
  }

  // If no prizes queued and someone has no Pokémon left, check win immediately
  if (state.koQueue.length === 0) {
    return checkWinConditions(state);
  }

  return advanceKoQueue(state);
}

export function enforceBenchLimits(state: GameState): void {
  for (const seat of [0, 1] as Seat[]) {
    const p = state.players[seat];
    const limit = maxBenchSize(state, seat);
    if (p.bench.length < limit) {
      while (p.bench.length < limit) p.bench.push(null);
    } else if (p.bench.length > limit) {
      // Compact non-null bench Pokémon and discard overflow past limit (Area Zero Underdepths)
      const present = p.bench.filter((b): b is PokemonInPlay => b !== null);
      const keep = present.slice(0, limit);
      const overflow = present.slice(limit);
      for (const dropped of overflow) {
        p.discard.push(...collectPokemonCards(dropped));
        emit(state, seat, 'DISCARD', `Bench limit dropped to ${limit}: discarded ${getCard(dropped.cardId).name} from Bench.`);
      }
      p.bench = Array.from({ length: limit }, (_, i) => keep[i] ?? null);
    }
  }
}

export function advanceKoQueue(state: GameState): boolean {
  if (state.winner !== null) return true;
  if (state.pending !== null) return true;

  while (state.koQueue.length > 0) {
    const item = state.koQueue.shift()!;
    if (item.prizeSeat !== undefined && item.prizesToTake && item.prizesToTake > 0) {
      const p = state.players[item.prizeSeat];
      const availableIndices: number[] = [];
      p.prizes.forEach((c, idx) => {
        if (c !== null) availableIndices.push(idx);
      });
      const count = Math.min(item.prizesToTake, availableIndices.length);
      if (count > 0) {
        state.pending = {
          kind: 'CHOOSE_PRIZE',
          seat: item.prizeSeat,
          prompt: `Choose ${count} Prize card${count === 1 ? '' : 's'} to add to your hand.`,
          count,
          availableIndices,
        };
        return true;
      }
    }
    if (item.newActiveSeat !== undefined) {
      if (checkWinConditions(state)) return true;
      const p = state.players[item.newActiveSeat];
      if (p.active === null) {
        const bench = getBenchedPokemon(state, item.newActiveSeat);
        if (bench.length > 0) {
          state.pending = {
            kind: 'CHOOSE_NEW_ACTIVE',
            seat: item.newActiveSeat,
            prompt: `${p.name}: Choose a Benched Pokémon to promote to the Active Spot.`,
            validBenchUids: bench.map(b => b.uid),
            afterStep: item.afterStep,
          };
          return true;
        }
      }
    }
  }

  return checkWinConditions(state);
}

export function runPokemonCheckup(state: GameState): boolean {
  if (state.winner !== null) return true;
  state.phase = 'checkup';
  let anyCheck = false;

  for (const seat of [state.activeSeat, otherSeat(state.activeSeat)] as Seat[]) {
    const act = state.players[seat].active;
    if (!act) continue;
    const name = getCard(act.cardId).name;

    if (act.conditions.includes('Poisoned')) {
      anyCheck = true;
      placeDamageCounters(state, otherSeat(seat), seat, act, 1, 'checkup');
    }
    if (act.conditions.includes('Burned')) {
      anyCheck = true;
      placeDamageCounters(state, otherSeat(seat), seat, act, 2, 'checkup');
      const heads = flipCoin(state);
      emit(state, seat, 'COIN_TOSS', `${name} Burn checkup: ${heads ? 'Heads (cured)' : 'Tails (stays Burned)'}.`, {
        heads,
      });
      if (heads) {
        act.conditions = act.conditions.filter(c => c !== 'Burned');
      }
    }
    if (act.conditions.includes('Asleep')) {
      anyCheck = true;
      const heads = flipCoin(state);
      emit(state, seat, 'COIN_TOSS', `${name} Sleep checkup: ${heads ? 'Heads (woke up)' : 'Tails (still Asleep)'}.`, {
        heads,
      });
      if (heads) {
        act.conditions = act.conditions.filter(c => c !== 'Asleep');
      }
    }
    if (act.conditions.includes('Paralyzed') && seat === state.activeSeat) {
      anyCheck = true;
      act.conditions = act.conditions.filter(c => c !== 'Paralyzed');
      emit(state, seat, 'CHECKUP', `${name} recovered from Paralysis.`);
    }
  }

  if (anyCheck) {
    return checkKnockOuts(state, 'checkup');
  }
  return false;
}
