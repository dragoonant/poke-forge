import { getCard } from '../data/index';
import type {
  CardDef,
  CardInstance,
  EnergySymbol,
  EnergyType,
  GameState,
  PokemonInPlay,
  Seat,
} from './types';

export const TYPE_TO_SYMBOL: Record<EnergyType, EnergySymbol> = {
  Grass: 'G',
  Fire: 'R',
  Water: 'W',
  Lightning: 'L',
  Psychic: 'P',
  Fighting: 'F',
  Darkness: 'D',
  Metal: 'M',
  Dragon: 'N',
  Colorless: 'C',
};

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

export function getAllPokemon(state: GameState, seat: Seat): PokemonInPlay[] {
  const p = state.players[seat];
  const out: PokemonInPlay[] = [];
  if (p.active) out.push(p.active);
  for (const b of p.bench) {
    if (b) out.push(b);
  }
  return out;
}

export function getBenchedPokemon(state: GameState, seat: Seat): PokemonInPlay[] {
  return state.players[seat].bench.filter((b): b is PokemonInPlay => b !== null);
}

export function findPokemon(
  state: GameState,
  uid: string
): { seat: Seat; pokemon: PokemonInPlay; isActive: boolean; benchIndex: number } | null {
  for (const seat of [0, 1] as Seat[]) {
    const p = state.players[seat];
    if (p.active && p.active.uid === uid) {
      return { seat, pokemon: p.active, isActive: true, benchIndex: -1 };
    }
    for (let i = 0; i < p.bench.length; i++) {
      const b = p.bench[i];
      if (b && b.uid === uid) {
        return { seat, pokemon: b, isActive: false, benchIndex: i };
      }
    }
  }
  return null;
}

export function getStadiumEffectId(state: GameState): string | null {
  if (!state.stadium) return null;
  return getCard(state.stadium.card.cardId).trainerEffectId || null;
}

export function isToolEffectActive(state: GameState): boolean {
  return getStadiumEffectId(state) !== 'jamming-tower';
}

export function getActiveToolId(state: GameState, pokemon: PokemonInPlay): string | null {
  if (!pokemon.tool || !isToolEffectActive(state)) return null;
  return getCard(pokemon.tool.cardId).trainerEffectId || null;
}

export function hasRuleBox(card: CardDef): boolean {
  return card.ruleBox === 'ex' || card.ruleBox === 'mega-ex';
}

/**
 * One door for Ability suppression checks:
 * - Tera rule text is not suppressed by Ability locks.
 * - Team Rocket's Watchtower: Colorless Pokémon in play have no Abilities.
 * - Legendary Pyroduct: Evolution Pokémon (Stage1/Stage2) in play have no Abilities.
 * - Iron Thorns ex (in Active Spot): non-Future Rule-Box Pokémon in play have no Abilities.
 */
export function isAbilityActive(
  state: GameState,
  seat: Seat,
  pokemon: PokemonInPlay,
  abilityId: string
): boolean {
  if (abilityId === 'tera-bench') return true;
  const def = getCard(pokemon.cardId);
  const stadiumId = getStadiumEffectId(state);

  if (stadiumId === 'team-rockets-watchtower' && def.energyType === 'Colorless') {
    return false;
  }
  if (stadiumId === 'legendary-pyroduct' && (def.stage === 'Stage1' || def.stage === 'Stage2')) {
    return false;
  }

  // Psyduck Damp: blocks self-KO Abilities (Dusclops/Dusknoir Cursed Blast)
  if (abilityId === 'cursed-blast') {
    for (const s of [0, 1] as Seat[]) {
      for (const m of getAllPokemon(state, s)) {
        if (getCard(m.cardId).abilities?.some(a => a.id === 'damp') && isAbilityActive(state, s, m, 'damp')) {
          return false;
        }
      }
    }
  }

  // Iron Thorns ex: While Active, Rule-Box Pokémon (except Future) have no Abilities.
  if (hasRuleBox(def) && !def.tags.includes('future')) {
    for (const s of [0, 1] as Seat[]) {
      const act = state.players[s].active;
      if (act && getCard(act.cardId).abilities?.some(a => a.id === 'initialization')) {
        // Initialization itself is on a Future Pokémon, so it cannot be locked by another Iron Thorns ex,
        // nor by Watchtower (Lightning) or Pyroduct (Basic).
        return false;
      }
    }
  }
  // Silence unused param warning while keeping signature clean for future seat-scoped locks
  void seat;
  return true;
}

export function hasActiveAbilityOnBoard(state: GameState, seat: Seat, abilityId: string): boolean {
  for (const mon of getAllPokemon(state, seat)) {
    const def = getCard(mon.cardId);
    if (def.abilities?.some(a => a.id === abilityId) && isAbilityActive(state, seat, mon, abilityId)) {
      return true;
    }
  }
  return false;
}

export function effectiveMaxHp(state: GameState, _seat: Seat, pokemon: PokemonInPlay): number {
  const def = getCard(pokemon.cardId);
  let hp = def.hp || 0;

  if (getStadiumEffectId(state) === 'gravity-mountain' && def.stage === 'Stage2') {
    hp -= 30;
  }
  const toolId = getActiveToolId(state, pokemon);
  if (toolId === 'cynthias-power-weight' && def.tags.includes('cynthias')) {
    hp += 70;
  }
  if (toolId === 'heros-cape') {
    hp += 100;
  }
  return Math.max(10, hp);
}

export function effectiveRetreatCost(state: GameState, seat: Seat, pokemon: PokemonInPlay): number {
  const def = getCard(pokemon.cardId);
  if (getStadiumEffectId(state) === 'ns-castle' && def.tags.includes('ns')) {
    return 0;
  }
  if (def.stage === 'Basic' && hasActiveAbilityOnBoard(state, seat, 'skyliner')) {
    return 0;
  }
  let cost = def.retreatCost ?? 0;
  const toolId = getActiveToolId(state, pokemon);
  if (toolId === 'air-balloon') {
    cost = Math.max(0, cost - 2);
  }
  return cost;
}

export interface EnergyUnit {
  cardUid: string;
  symbol: EnergySymbol | 'ANY';
}

/**
 * One door for energy provided by all attached Energy cards on a Pokémon:
 * - Basic Grass Energy provides 2 Grass when Meganium's Wild Growth is active (does not stack).
 * - Neo Upper Energy provides 2 ANY Energy on Stage 2 Pokémon, otherwise 1 Colorless.
 * - Rocky Fighting Energy provides 1 Fighting Energy.
 */
export function getProvidedEnergyUnits(state: GameState, seat: Seat, pokemon: PokemonInPlay): EnergyUnit[] {
  const def = getCard(pokemon.cardId);
  const wildGrowth = hasActiveAbilityOnBoard(state, seat, 'wild-growth');
  const units: EnergyUnit[] = [];

  for (const e of pokemon.energy) {
    const edef = getCard(e.cardId);
    if (edef.specialEnergyId === 'neo-upper-energy') {
      if (def.stage === 'Stage2') {
        units.push({ cardUid: e.uid, symbol: 'ANY' }, { cardUid: e.uid, symbol: 'ANY' });
      } else {
        units.push({ cardUid: e.uid, symbol: 'C' });
      }
    } else if (edef.specialEnergyId === 'ignition-energy') {
      if (def.stage === 'Stage1' || def.stage === 'Stage2') {
        units.push({ cardUid: e.uid, symbol: 'C' }, { cardUid: e.uid, symbol: 'C' }, { cardUid: e.uid, symbol: 'C' });
      } else {
        units.push({ cardUid: e.uid, symbol: 'C' });
      }
    } else if (edef.specialEnergyId === 'rocky-fighting-energy') {
      units.push({ cardUid: e.uid, symbol: 'F' });
    } else if (edef.specialEnergyId === 'bubbly-water-energy') {
      units.push({ cardUid: e.uid, symbol: 'W' });
    } else if (edef.specialEnergyId === 'telepathic-psychic-energy') {
      units.push({ cardUid: e.uid, symbol: 'P' });
    } else if (edef.specialEnergyId === 'boomerang-energy') {
      units.push({ cardUid: e.uid, symbol: 'C' });
    } else if (edef.provides) {
      const sym = TYPE_TO_SYMBOL[edef.provides];
      units.push({ cardUid: e.uid, symbol: sym });
      if (edef.energySubtype === 'Basic' && edef.provides === 'Grass' && wildGrowth) {
        units.push({ cardUid: e.uid, symbol: 'G' });
      }
    }
  }
  return units;
}

export function countEnergyOfTypes(
  state: GameState,
  seat: Seat,
  pokemon: PokemonInPlay,
  symbols: EnergySymbol[]
): number {
  const units = getProvidedEnergyUnits(state, seat, pokemon);
  let count = 0;
  for (const u of units) {
    if (u.symbol === 'ANY' || symbols.includes(u.symbol)) count++;
  }
  return count;
}

export function countTotalEnergyUnits(state: GameState, seat: Seat, pokemon: PokemonInPlay): number {
  return getProvidedEnergyUnits(state, seat, pokemon).length;
}

export function canPayEnergyCost(
  state: GameState,
  seat: Seat,
  pokemon: PokemonInPlay,
  cost: EnergySymbol[]
): boolean {
  if (cost.length === 0) return true;
  const units = getProvidedEnergyUnits(state, seat, pokemon);
  if (units.length < cost.length) return false;

  const typedNeeded: Record<string, number> = {};
  let colorlessNeeded = 0;
  for (const sym of cost) {
    if (sym === 'C') colorlessNeeded++;
    else typedNeeded[sym] = (typedNeeded[sym] || 0) + 1;
  }

  let wildcards = 0;
  const avail: Record<string, number> = {};
  for (const u of units) {
    if (u.symbol === 'ANY') wildcards++;
    else avail[u.symbol] = (avail[u.symbol] || 0) + 1;
  }

  let usedUnits = 0;
  for (const [sym, need] of Object.entries(typedNeeded)) {
    const have = avail[sym] || 0;
    if (have >= need) {
      avail[sym] = have - need;
      usedUnits += need;
    } else {
      const deficit = need - have;
      if (wildcards < deficit) return false;
      wildcards -= deficit;
      avail[sym] = 0;
      usedUnits += need;
    }
  }

  const remaining = units.length - usedUnits;
  return remaining >= colorlessNeeded;
}

export function isItemLocked(state: GameState, seat: Seat): boolean {
  return state.turnEffects.some(
    e => e.kind === 'ITEM_LOCK' && e.seat === seat && e.expiresAfterTurn >= state.turn
  );
}

export function isAceSpecBlocked(state: GameState, seat: Seat): boolean {
  const opp = otherSeat(seat);
  for (const mon of getAllPokemon(state, opp)) {
    const def = getCard(mon.cardId);
    if (
      def.abilities?.some(a => a.id === 'ace-nullifier') &&
      mon.tool !== null &&
      isAbilityActive(state, opp, mon, 'ace-nullifier')
    ) {
      return true;
    }
  }
  return false;
}

export function hasTeraInPlay(state: GameState, seat: Seat): boolean {
  return getAllPokemon(state, seat).some(m => getCard(m.cardId).tags.includes('tera'));
}

export function maxBenchSize(state: GameState, seat: Seat): number {
  if (getStadiumEffectId(state) === 'area-zero-underdepths' && hasTeraInPlay(state, seat)) {
    return 8;
  }
  return 5;
}

export function hasOpenBenchSlot(state: GameState, seat: Seat): boolean {
  const limit = maxBenchSize(state, seat);
  const bench = state.players[seat].bench;
  for (let i = 0; i < limit; i++) {
    if (!bench[i]) return true;
  }
  return false;
}

export function firstOpenBenchSlot(state: GameState, seat: Seat): number {
  const limit = maxBenchSize(state, seat);
  const bench = state.players[seat].bench;
  for (let i = 0; i < limit; i++) {
    if (!bench[i]) return i;
  }
  return -1;
}

export function canEvolveTarget(
  state: GameState,
  seat: Seat,
  evoDef: CardDef,
  target: PokemonInPlay,
  viaRareCandy = false
): { ok: boolean; reason?: string } {
  const targetDef = getCard(target.cardId);
  if (evoDef.supertype !== 'Pokemon' || evoDef.stage === 'Basic') {
    return { ok: false, reason: 'Not an Evolution Pokémon.' };
  }
  if (state.turn <= 1) {
    return { ok: false, reason: 'Cannot evolve on Turn 1 of the game.' };
  }
  // Forest of Vitality allows Grass Pokémon to evolve into Grass Pokémon on the turn played (except player's first turn)
  const isPlayerFirstTurn = state.turn === 1 || (state.turn === 2 && state.startingSeat !== seat);
  const forestActive =
    getStadiumEffectId(state) === 'forest-of-vitality' &&
    !isPlayerFirstTurn &&
    targetDef.energyType === 'Grass' &&
    evoDef.energyType === 'Grass';

  if (isPlayerFirstTurn && !viaRareCandy) {
    return { ok: false, reason: 'Cannot evolve on your first turn.' };
  }
  if (isPlayerFirstTurn && viaRareCandy) {
    return { ok: false, reason: 'Cannot use Rare Candy on your first turn.' };
  }
  if (!forestActive || viaRareCandy) {
    if (target.playedTurn === state.turn) {
      return { ok: false, reason: `${targetDef.name} was put into play this turn.` };
    }
    if (target.evolvedTurn === state.turn) {
      return { ok: false, reason: `${targetDef.name} already evolved this turn.` };
    }
  }

  if (viaRareCandy) {
    if (targetDef.stage !== 'Basic' || evoDef.stage !== 'Stage2') {
      return { ok: false, reason: 'Rare Candy evolves a Basic directly into a matching Stage 2.' };
    }
    // Check 2-step lineage: Basic -> Stage1 -> Stage2
    const matches = isStage2OfBasic(evoDef, targetDef.name);
    if (!matches) {
      return { ok: false, reason: `${evoDef.name} does not evolve from ${targetDef.name}.` };
    }
    return { ok: true };
  }

  if (evoDef.evolvesFrom !== targetDef.name) {
    return { ok: false, reason: `${evoDef.name} evolves from ${evoDef.evolvesFrom}, not ${targetDef.name}.` };
  }
  return { ok: true };
}

/** Lineages for Rare Candy lookup across the Standard card pool. */
const STAGE2_TO_BASIC: Record<string, string> = {
  'Dragapult ex': 'Dreepy',
  "Cynthia's Garchomp ex": "Cynthia's Gible",
  "Ethan's Typhlosion": "Ethan's Cyndaquil",
  'Mega Venusaur ex': 'Bulbasaur',
  'Hydrapple ex': 'Applin',
  'Meganium': 'Chikorita',
  'Metagross': 'Beldum',
  'Talonflame ex': 'Fletchling',
  'Greninja ex': 'Froakie',
  'Dusknoir': 'Duskull',
  'Alakazam': 'Abra',
  'Annihilape': 'Mankey',
};

export function isStage2OfBasic(stage2Def: CardDef, basicName: string): boolean {
  return STAGE2_TO_BASIC[stage2Def.name] === basicName;
}

export function canPlayTrainerNow(state: GameState, seat: Seat, card: CardInstance): { ok: boolean; reason?: string } {
  const def = getCard(card.cardId);
  const p = state.players[seat];
  const opp = state.players[otherSeat(seat)];

  if (def.tags.includes('ace-spec') && isAceSpecBlocked(state, seat)) {
    return { ok: false, reason: "Blocked by opponent's Genesect (ACE Nullifier)." };
  }

  if (def.trainerSubtype === 'Item') {
    if (isItemLocked(state, seat)) {
      return { ok: false, reason: "Blocked by Budew's Itchy Pollen (no Items this turn)." };
    }
  } else if (def.trainerSubtype === 'Supporter') {
    if (state.turn === 1) {
      return { ok: false, reason: 'Cannot play a Supporter on Turn 1 of the game.' };
    }
    if (p.playedSupporterThisTurn) {
      return { ok: false, reason: 'Already played a Supporter this turn.' };
    }
  } else if (def.trainerSubtype === 'Stadium') {
    if (p.playedStadiumThisTurn) {
      return { ok: false, reason: 'Already played a Stadium this turn.' };
    }
    if (state.stadium && getCard(state.stadium.card.cardId).name === def.name) {
      return { ok: false, reason: `${def.name} is already in play.` };
    }
  } else if (def.trainerSubtype === 'Tool') {
    const anyTarget = getAllPokemon(state, seat).some(m => m.tool === null);
    if (!anyTarget) return { ok: false, reason: 'All your Pokémon already have a Tool attached.' };
    return { ok: true };
  }

  const otherHandCount = p.hand.filter(c => c.uid !== card.uid).length;
  const eff = def.trainerEffectId;

  switch (eff) {
    case 'bosss-orders':
      if (getBenchedPokemon(state, otherSeat(seat)).length === 0) {
        return { ok: false, reason: 'Opponent has no Benched Pokémon.' };
      }
      break;
    case 'switch':
      if (getBenchedPokemon(state, seat).length === 0) {
        return { ok: false, reason: 'You have no Benched Pokémon to switch to.' };
      }
      break;
    case 'ultra-ball':
      if (otherHandCount < 2) return { ok: false, reason: 'Need 2 other cards in hand to discard.' };
      break;
    case 'secret-box':
      if (otherHandCount < 3) return { ok: false, reason: 'Need 3 other cards in hand to discard.' };
      break;
    case 'iriss-fighting-spirit':
      if (otherHandCount < 1) return { ok: false, reason: 'Need 1 other card in hand to discard.' };
      if (otherHandCount >= 7) return { ok: false, reason: 'Hand would not draw any cards.' };
      break;
    case 'unfair-stamp':
      if (!p.koLastOpponentTurn) {
        return { ok: false, reason: "Can only be played if your Pokémon was Knocked Out on opponent's last turn." };
      }
      break;
    case 'special-red-card':
      if (opp.prizes.filter(Boolean).length > 3) {
        return { ok: false, reason: 'Opponent must have 3 or fewer Prize cards remaining.' };
      }
      if (opp.hand.length === 0) {
        return { ok: false, reason: 'Opponent has no cards in hand.' };
      }
      break;
    case 'rosas-encouragement': {
      const myPrizes = p.prizes.filter(Boolean).length;
      const oppPrizes = opp.prizes.filter(Boolean).length;
      if (myPrizes <= oppPrizes) {
        return { ok: false, reason: 'Requires more Prize cards remaining than your opponent.' };
      }
      const hasStage2 = getAllPokemon(state, seat).some(m => getCard(m.cardId).stage === 'Stage2');
      const hasBasicE = p.discard.some(c => {
        const d = getCard(c.cardId);
        return d.supertype === 'Energy' && d.energySubtype === 'Basic';
      });
      if (!hasStage2) return { ok: false, reason: 'You have no Stage 2 Pokémon in play.' };
      if (!hasBasicE) return { ok: false, reason: 'No Basic Energy in your discard pile.' };
      break;
    }
    case 'night-stretcher': {
      const valid = p.discard.some(c => {
        const d = getCard(c.cardId);
        return d.supertype === 'Pokemon' || (d.supertype === 'Energy' && d.energySubtype === 'Basic');
      });
      if (!valid) return { ok: false, reason: 'No Pokémon or Basic Energy in discard pile.' };
      break;
    }
    case 'lanas-aid': {
      const valid = p.discard.some(c => {
        const d = getCard(c.cardId);
        return (d.supertype === 'Pokemon' && !hasRuleBox(d)) || (d.supertype === 'Energy' && d.energySubtype === 'Basic');
      });
      if (!valid) return { ok: false, reason: 'No non-Rule-Box Pokémon or Basic Energy in discard pile.' };
      break;
    }
    case 'ns-pp-up': {
      const hasBenchN = getBenchedPokemon(state, seat).some(m => getCard(m.cardId).tags.includes('ns'));
      const hasBasicE = p.discard.some(c => getCard(c.cardId).energySubtype === 'Basic');
      if (!hasBenchN) return { ok: false, reason: "No Benched N's Pokémon." };
      if (!hasBasicE) return { ok: false, reason: 'No Basic Energy in discard pile.' };
      break;
    }
    case 'crushing-hammer': {
      const anyOppE = getAllPokemon(state, otherSeat(seat)).some(m => m.energy.length > 0);
      if (!anyOppE) return { ok: false, reason: 'Opponent has no Energy attached.' };
      break;
    }
    case 'buddy-buddy-poffin':
    case 'precious-trolley':
      if (!hasOpenBenchSlot(state, seat)) return { ok: false, reason: 'Your Bench is full.' };
      if (p.deck.length === 0) return { ok: false, reason: 'Your deck is empty.' };
      break;
    case 'rare-candy': {
      const hasCombo = p.hand.some(hc => {
        if (hc.uid === card.uid) return false;
        const hdef = getCard(hc.cardId);
        if (hdef.supertype !== 'Pokemon' || hdef.stage !== 'Stage2') return false;
        return getAllPokemon(state, seat).some(t => canEvolveTarget(state, seat, hdef, t, true).ok);
      });
      if (!hasCombo) return { ok: false, reason: 'No legal Basic + matching Stage 2 pair for Rare Candy.' };
      break;
    }
    case 'sacred-ash': {
      const hasMon = p.discard.some(c => getCard(c.cardId).supertype === 'Pokemon');
      if (!hasMon) return { ok: false, reason: 'No Pokémon in your discard pile.' };
      break;
    }
    case 'energy-recycler': {
      const hasE = p.discard.some(c => getCard(c.cardId).energySubtype === 'Basic');
      if (!hasE) return { ok: false, reason: 'No Basic Energy in your discard pile.' };
      break;
    }
    case 'wallys-compassion': {
      const hasDamagedMega = getAllPokemon(state, seat).some(
        m => getCard(m.cardId).ruleBox === 'mega-ex' && m.damage > 0
      );
      if (!hasDamagedMega) return { ok: false, reason: 'No damaged Mega Evolution Pokémon ex in play.' };
      break;
    }
    case 'scoop-up-cyclone':
      if (getAllPokemon(state, seat).length <= 1) {
        return { ok: false, reason: 'Cannot scoop up your only Pokémon in play.' };
      }
      break;
    case 'energy-switch': {
      const mons = getAllPokemon(state, seat);
      const hasSource = mons.some(m => m.energy.some(e => getCard(e.cardId).energySubtype === 'Basic'));
      if (mons.length < 2 || !hasSource) {
        return { ok: false, reason: 'Need at least 2 Pokémon and a Basic Energy to move.' };
      }
      break;
    }
    case 'blowtorch': {
      const hasFireInHand = p.hand.some(
        c => c.uid !== card.uid && getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fire'
      );
      if (!hasFireInHand) return { ok: false, reason: 'Need a Basic Fire Energy in hand to discard.' };
      const hasTarget =
        state.stadium !== null ||
        getAllPokemon(state, otherSeat(seat)).some(
          m => m.tool !== null || m.energy.some(e => getCard(e.cardId).energySubtype === 'Special')
        );
      if (!hasTarget) return { ok: false, reason: 'No Tool, Special Energy, or Stadium to discard.' };
      break;
    }
    case 'janines-secret-art': {
      const hasDark = getAllPokemon(state, seat).some(m => getCard(m.cardId).energyType === 'Darkness');
      if (!hasDark) return { ok: false, reason: 'You have no Darkness Pokémon in play.' };
      break;
    }
    case 'redeemable-ticket':
      if (p.prizes.filter(Boolean).length === 0) return { ok: false, reason: 'No Prize cards remaining.' };
      break;
    case 'pokegear-30':
    case 'bug-catching-set':
    case 'colresss-tenacity':
    case 'ciphermaniacs-codebreaking':
      if (p.deck.length === 0) return { ok: false, reason: 'Your deck is empty.' };
      break;
    case 'azs-tranquility':
      if (getBenchedPokemon(state, seat).length === 0) {
        return { ok: false, reason: 'You have no Benched Pokémon to switch to.' };
      }
      break;
    case 'prime-catcher':
      if (getBenchedPokemon(state, otherSeat(seat)).length === 0) {
        return { ok: false, reason: 'Opponent has no Benched Pokémon.' };
      }
      break;
    case 'wondrous-patch': {
      const hasPsyBench = getBenchedPokemon(state, seat).some(m => getCard(m.cardId).energyType === 'Psychic');
      const hasPsyDisc = p.discard.some(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Psychic');
      if (!hasPsyBench) return { ok: false, reason: 'No Benched Psychic Pokémon.' };
      if (!hasPsyDisc) return { ok: false, reason: 'No Basic Psychic Energy in discard.' };
      break;
    }
    case 'glass-trumpet': {
      if (!hasTeraInPlay(state, seat)) return { ok: false, reason: 'Requires a Tera Pokémon in play.' };
      const hasColBench = getBenchedPokemon(state, seat).some(m => getCard(m.cardId).energyType === 'Colorless');
      const hasBasicE = p.discard.some(c => getCard(c.cardId).energySubtype === 'Basic');
      if (!hasColBench) return { ok: false, reason: 'No Benched Colorless Pokémon.' };
      if (!hasBasicE) return { ok: false, reason: 'No Basic Energy in discard.' };
      break;
    }
    case 'gwynn': {
      const hasNonRule = p.hand.some(c => {
        if (c.uid === card.uid) return false;
        const d = getCard(c.cardId);
        return d.supertype === 'Pokemon' && !hasRuleBox(d);
      });
      if (!hasNonRule) return { ok: false, reason: 'Need at least 1 non-Rule-Box Pokémon in hand to discard.' };
      break;
    }
    case 'strange-timepiece': {
      const hasEvoPsy = getAllPokemon(state, seat).some(
        m => getCard(m.cardId).energyType === 'Psychic' && m.stack.length > 1
      );
      if (!hasEvoPsy) return { ok: false, reason: 'No evolved Psychic Pokémon in play to devolve.' };
      break;
    }
    case 'salvatore': {
      if (p.deck.length === 0) return { ok: false, reason: 'Your deck is empty.' };
      break;
    }
    default:
      break;
  }

  return { ok: true };
}

export function whyNotCard(state: GameState, seat: Seat, cardUid: string): string | null {
  if (state.winner !== null) return 'Match has ended.';
  if (state.pending !== null) return 'Resolve the active prompt first.';
  if (state.activeSeat !== seat) return 'Wait for your turn.';

  const p = state.players[seat];
  const card = p.hand.find(c => c.uid === cardUid);
  if (!card) return 'Card is not in your hand.';
  const def = getCard(card.cardId);

  if (def.supertype === 'Energy') {
    if (p.attachedEnergyThisTurn) return 'Already attached Energy this turn.';
    if (def.tags.includes('ace-spec') && isAceSpecBlocked(state, seat)) {
      return "Blocked by opponent's Genesect (ACE Nullifier).";
    }
    return null;
  }
  if (def.supertype === 'Pokemon') {
    if (def.stage === 'Basic') {
      if (!hasOpenBenchSlot(state, seat)) return 'Your Bench is full (max 5).';
      return null;
    }
    // Check Excited Dive (Talonflame ex from hand!)
    if (def.abilities?.some(a => a.id === 'excited-dive')) {
      const hasColorlessMega = getAllPokemon(state, seat).some(m => {
        const md = getCard(m.cardId);
        return md.ruleBox === 'mega-ex' && md.energyType === 'Colorless';
      });
      if (hasColorlessMega && hasOpenBenchSlot(state, seat)) return null;
    }
    const anyTarget = getAllPokemon(state, seat).some(t => canEvolveTarget(state, seat, def, t, false).ok);
    if (!anyTarget) {
      if (state.turn <= 1) return 'Cannot evolve on Turn 1.';
      return `No eligible ${def.evolvesFrom || 'pre-evolution'} ready to evolve.`;
    }
    return null;
  }
  const tCheck = canPlayTrainerNow(state, seat, card);
  return tCheck.ok ? null : tCheck.reason || 'Cannot play this card right now.';
}

export function whyNotRetreat(state: GameState, seat: Seat): string | null {
  if (state.winner !== null) return 'Match has ended.';
  if (state.pending !== null) return 'Resolve the active prompt first.';
  if (state.activeSeat !== seat) return 'Wait for your turn.';
  const p = state.players[seat];
  if (!p.active) return 'No Active Pokémon.';
  if (p.retreatedThisTurn) return 'Already retreated this turn.';
  if (getBenchedPokemon(state, seat).length === 0) return 'No Benched Pokémon to switch to.';
  if (p.active.conditions.includes('Asleep')) return 'Asleep Pokémon cannot retreat.';
  if (p.active.conditions.includes('Paralyzed')) return 'Paralyzed Pokémon cannot retreat.';
  if (p.active.effects.some(e => e.kind === 'CANT_RETREAT_NEXT_TURN' && e.expiresAfterTurn >= state.turn)) {
    return 'Active Pokémon cannot retreat this turn.';
  }
  const cost = effectiveRetreatCost(state, seat, p.active);
  if (p.active.energy.length < cost && countTotalEnergyUnits(state, seat, p.active) < cost) {
    return `Needs ${cost} Energy to retreat.`;
  }
  return null;
}

export function canUseStadium(state: GameState, seat: Seat): boolean {
  if (state.winner !== null || state.pending !== null || state.phase !== 'main' || state.activeSeat !== seat) {
    return false;
  }
  const p = state.players[seat];
  if (p.usedStadiumThisTurn) return false;
  const stId = getStadiumEffectId(state);
  if (stId === 'academy-at-night') {
    return p.hand.length > 0;
  }
  if (stId === 'grand-tree') {
    if (p.deck.length === 0) return false;
    const isPlayerFirstTurn = state.turn === 1 || (state.turn === 2 && state.startingSeat !== seat);
    if (isPlayerFirstTurn) return false;
    return getAllPokemon(state, seat).some(
      m => getCard(m.cardId).stage === 'Basic' && m.playedTurn < state.turn
    );
  }
  return false;
}

export function whyNotAttack(
  state: GameState,
  seat: Seat,
  attackIndex: number
): string | null {
  if (state.winner !== null) return 'Match has ended.';
  if (state.pending !== null) return 'Resolve the active prompt first.';
  if (state.activeSeat !== seat) return 'Wait for your turn.';
  if (state.turn === 1) return 'Cannot attack on Turn 1 of the game.';
  const p = state.players[seat];
  if (!p.active) return 'No Active Pokémon.';
  if (p.active.conditions.includes('Asleep')) return 'Asleep Pokémon cannot attack.';
  if (p.active.conditions.includes('Paralyzed')) return 'Paralyzed Pokémon cannot attack.';
  if (p.active.effects.some(e => e.kind === 'CANT_ATTACK_NEXT_TURN' && e.expiresAfterTurn >= state.turn)) {
    return 'This Pokémon cannot attack this turn.';
  }
  const def = getCard(p.active.cardId);
  const atk = def.attacks?.[attackIndex];
  if (!atk) return 'Attack not found.';
  if (
    p.active.effects.some(
      e => e.kind === 'CANT_USE_ATTACK_NEXT_TURN' && e.attackName === atk.name && e.expiresAfterTurn >= state.turn
    )
  ) {
    return `Cannot use ${atk.name} this turn.`;
  }
  // Kyurem Plasma Bane: Trifrost costs [C] if opponent has any Colress card in discard
  let effectiveCost = atk.cost;
  if (
    atk.id === 'trifrost' &&
    def.abilities?.some(a => a.id === 'plasma-bane') &&
    isAbilityActive(state, seat, p.active, 'plasma-bane') &&
    state.players[otherSeat(seat)].discard.some(c => getCard(c.cardId).name.includes('Colress'))
  ) {
    effectiveCost = ['C'];
  }
  if (!canPayEnergyCost(state, seat, p.active, effectiveCost)) {
    return `Needs ${effectiveCost.join(' ')} Energy.`;
  }
  if (atk.id === 'night-joker') {
    const hasCopyableBenchN = getBenchedPokemon(state, seat).some(m => {
      const d = getCard(m.cardId);
      return d.tags.includes('ns') && (d.attacks || []).some(a => a.id !== 'night-joker');
    });
    if (!hasCopyableBenchN) return "Need a Benched N's Pokémon with a copyable attack.";
  }
  return null;
}
