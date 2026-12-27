import { getCard } from '../data/index';
import * as query from '../engine/query';
import type {
  AttackDef,
  CardInstance,
  EnergySymbol,
  GameState,
  PokemonInPlay,
  Seat,
} from '../engine/types';
import { getDeckPlan, getPokemonPlan, type DeckPlan } from './deckPlan';

export interface AttackOutcome {
  attackIndex: number;
  attack: AttackDef;
  activeDamage: number;
  benchDamage: number;
  totalDamage: number;
  isActiveKO: boolean;
  prizesGained: number;
  winsGame: boolean;
  strategicBonus: number;
  score: number;
}

/**
 * Checks whether `seat` legally knows the top card of their own deck because they
 * stacked it via Academy at Night or Ciphermaniac's Codebreaking THIS turn with no
 * subsequent draw or deck shuffle.
 */
export function hasStackedTopDeckThisTurn(state: GameState, seat: Seat): boolean {
  const log = state.log;
  for (let i = log.length - 1; i >= 0; i--) {
    const ev = log[i];
    if (ev.turn < state.turn) break;
    if (ev.seat !== seat) continue;
    if (ev.kind === 'DRAW') return false;
    if (ev.kind === 'DECK_SHUFFLE') {
      if (
        ev.message.includes('placed 1 card on top of their deck via Academy at Night') ||
        ev.message.includes('Placed ') && ev.message.includes('on top of')
      ) {
        return true;
      }
      // Any other shuffle wiped top-deck knowledge
      return false;
    }
  }
  return false;
}

/**
 * Compute effective energy cost for an attack (accounts for Kyurem Plasma Bane).
 */
export function effectiveAttackCost(
  state: GameState,
  seat: Seat,
  mon: PokemonInPlay,
  atk: AttackDef
): EnergySymbol[] {
  const def = getCard(mon.cardId);
  if (
    atk.id === 'trifrost' &&
    def.abilities?.some(a => a.id === 'plasma-bane') &&
    query.isAbilityActive(state, seat, mon, 'plasma-bane') &&
    state.players[query.otherSeat(seat)].discard.some(c => getCard(c.cardId).name.includes('Colress'))
  ) {
    return ['C'];
  }
  return atk.cost;
}

/**
 * Pure (zero-mutation) calculation of active-target damage after all Standard modifiers
 * (turn effects, tools, Roserade/Victini, Weakness/Fairy Zone, Resistance, Protect Charge, Dig).
 */
export function computeModifiedActiveDamage(
  state: GameState,
  attackerSeat: Seat,
  attacker: PokemonInPlay,
  _defenderSeat: Seat,
  defender: PokemonInPlay,
  baseDamage: number,
  atk: AttackDef
): number {
  if (baseDamage <= 0) return 0;
  const atkDef = getCard(attacker.cardId);
  const defDef = getCard(defender.cardId);

  // Dig immunity
  if (
    !atk.ignoreDefenderEffects &&
    defender.effects.some(e => e.kind === 'PREVENT_ALL_DAMAGE_AND_EFFECTS' && e.expiresAfterTurn >= state.turn)
  ) {
    return 0;
  }

  let dmg = baseDamage;
  const defIsEx = query.hasRuleBox(defDef);

  // Turn effects
  for (const te of state.turnEffects) {
    if (te.seat !== attackerSeat || te.expiresAfterTurn < state.turn) continue;
    if (te.kind === 'BONUS_DAMAGE_VS_EX' && defIsEx) dmg += te.amount || 0;
    if (te.kind === 'BONUS_DAMAGE_FIGHTING' && atkDef.energyType === 'Fighting') dmg += te.amount || 0;
  }

  // Attacker tools
  const atkTool = query.getActiveToolId(state, attacker);
  if (atkTool === 'binding-mochi' && attacker.conditions.includes('Poisoned')) dmg += 40;
  if (atkTool === 'brave-bangle' && !query.hasRuleBox(atkDef) && defIsEx) dmg += 30;

  // Board aura abilities (Cynthia's Roserade +30, Victini +10)
  for (const ally of query.getAllPokemon(state, attackerSeat)) {
    const ad = getCard(ally.cardId);
    if (
      atkDef.tags.includes('cynthias') &&
      ad.abilities?.some(a => a.id === 'cheer-on-to-glory') &&
      query.isAbilityActive(state, attackerSeat, ally, 'cheer-on-to-glory')
    ) {
      dmg += 30;
    }
    if (
      atkDef.energyType === 'Fire' &&
      (atkDef.stage === 'Stage1' || atkDef.stage === 'Stage2') &&
      ad.abilities?.some(a => a.id === 'victory-cheer') &&
      query.isAbilityActive(state, attackerSeat, ally, 'victory-cheer')
    ) {
      dmg += 10;
    }
  }

  // Growl / deal-less-damage
  for (const eff of attacker.effects) {
    if (eff.kind === 'DEAL_LESS_DAMAGE' && eff.expiresAfterTurn >= state.turn) {
      dmg = Math.max(0, dmg - (eff.amount || 0));
    }
  }

  // Weakness (including Lillie's Clefairy ex Fairy Zone)
  let effWeakness = defDef.weakness;
  if (defDef.energyType === 'Dragon' && query.hasActiveAbilityOnBoard(state, attackerSeat, 'fairy-zone')) {
    effWeakness = 'Psychic';
  }
  if (!atk.ignoreWeakness && effWeakness && effWeakness === atkDef.energyType) {
    dmg *= 2;
  }
  if (!atk.ignoreResistance && defDef.resistance && defDef.resistance === atkDef.energyType) {
    dmg = Math.max(0, dmg - 30);
  }

  // Defender damage reduction (Protect Charge -30)
  if (!atk.ignoreDefenderEffects) {
    for (const eff of defender.effects) {
      if (eff.kind === 'TAKE_LESS_DAMAGE' && eff.expiresAfterTurn >= state.turn) {
        dmg = Math.max(0, dmg - (eff.amount || 0));
      }
    }
  }

  return Math.max(0, dmg);
}

export function isBenchProtectedFromDamage(
  state: GameState,
  defenderSeat: Seat,
  mon: PokemonInPlay
): boolean {
  const def = getCard(mon.cardId);
  if (def.tags.includes('tera')) return true;
  if (!query.hasRuleBox(def) && query.hasActiveAbilityOnBoard(state, defenderSeat, 'flower-curtain')) {
    return true;
  }
  return false;
}

export function isProtectedFromAttackEffects(state: GameState, mon: PokemonInPlay): boolean {
  const def = getCard(mon.cardId);
  if (
    def.energyType === 'Fighting' &&
    mon.energy.some(e => getCard(e.cardId).specialEnergyId === 'rocky-fighting-energy')
  ) {
    return true;
  }
  if (mon.effects.some(e => e.kind === 'PREVENT_ALL_DAMAGE_AND_EFFECTS' && e.expiresAfterTurn >= state.turn)) {
    return true;
  }
  return false;
}

function effectivePrizeValue(state: GameState, defender: PokemonInPlay): number {
  const def = getCard(defender.cardId);
  let prizes: number = def.prizes || 1;
  if (def.tags.includes('lillies') && query.getActiveToolId(state, defender) === 'lillies-pearl') {
    prizes = Math.max(0, prizes - 1);
  }
  return prizes;
}

/**
 * Pure, fast, accurate estimator for any attack (including copied attacks, dynamic scaling,
 * bench spread, snipes, and strategic side-effects).
 */
export function estimateAttackOutcome(
  state: GameState,
  seat: Seat,
  attacker: PokemonInPlay,
  defender: PokemonInPlay | null,
  atk: AttackDef,
  attackIndex: number,
  depth = 0
): AttackOutcome {
  const oppSeat = query.otherSeat(seat);
  const p = state.players[seat];
  const opp = state.players[oppSeat];
  const myPrizesLeft = p.prizes.filter(Boolean).length;
  const oppBench = query.getBenchedPokemon(state, oppSeat);
  const battleCage = query.getStadiumEffectId(state) === 'battle-cage';

  // Recursive copy attacks: Night Joker & Seek Inspiration
  if (atk.id === 'night-joker' && depth === 0) {
    const benchNs = query.getBenchedPokemon(state, seat).filter(b => getCard(b.cardId).tags.includes('ns'));
    let bestSub: AttackOutcome | null = null;
    for (const b of benchNs) {
      const bd = getCard(b.cardId);
      for (const ba of bd.attacks || []) {
        if (ba.id === 'night-joker') continue;
        const sub = estimateAttackOutcome(state, seat, attacker, defender, ba, attackIndex, 1);
        if (!bestSub || sub.score > bestSub.score) bestSub = sub;
      }
    }
    if (bestSub) return bestSub;
    return {
      attackIndex,
      attack: atk,
      activeDamage: 0,
      benchDamage: 0,
      totalDamage: 0,
      isActiveKO: false,
      prizesGained: 0,
      winsGame: false,
      strategicBonus: -50,
      score: -50,
    };
  }

  if (atk.id === 'seek-inspiration' && depth === 0) {
    if (p.deck.length === 0) {
      return {
        attackIndex,
        attack: atk,
        activeDamage: 0,
        benchDamage: 0,
        totalDamage: 0,
        isActiveKO: false,
        prizesGained: 0,
        winsGame: false,
        strategicBonus: -50,
        score: -50,
      };
    }
    // If we legally stacked the top card of our deck this turn, evaluate THAT exact card!
    if (hasStackedTopDeckThisTurn(state, seat)) {
      const topCard = p.deck[0];
      const td = getCard(topCard.cardId);
      if (td.supertype === 'Pokemon' && !query.hasRuleBox(td)) {
        let bestSub: AttackOutcome | null = null;
        for (const ba of td.attacks || []) {
          if (ba.id === 'seek-inspiration') continue;
          const sub = estimateAttackOutcome(state, seat, attacker, defender, ba, attackIndex, 1);
          if (!bestSub || sub.score > bestSub.score) bestSub = sub;
        }
        if (bestSub) return bestSub;
      }
    }
    // Blind Seek Inspiration: estimate expected value from remaining fodder density in deck (no peeking at deck[0]!)
    const plan = getDeckPlan(state, seat);
    const fodderInDeck = p.deck.filter(c => plan.seekFodderIds.includes(c.cardId)).length;
    const hitRate = fodderInDeck / Math.max(1, p.deck.length);
    const ev = Math.round(hitRate * 180);
    return {
      attackIndex,
      attack: atk,
      activeDamage: Math.round(ev * 0.5),
      benchDamage: Math.round(ev * 0.5),
      totalDamage: ev,
      isActiveKO: false,
      prizesGained: 0,
      winsGame: false,
      strategicBonus: hitRate < 0.15 ? -20 : 15,
      score: ev,
    };
  }

  const defRemHp = defender ? Math.max(0, query.effectiveMaxHp(state, oppSeat, defender) - defender.damage) : 9999;

  let activeDamage = 0;
  let benchDamage = 0;
  let extraPrizes = 0;
  let strategicBonus = 0;

  // Special non-standard attacks
  if (atk.id === 'powerful-hand') {
    const counters = 2 * p.hand.length;
    if (defender && !isProtectedFromAttackEffects(state, defender)) {
      activeDamage = counters * 10;
    }
  } else if (atk.id === 'mirage-barrage') {
    // 120 to up to 2 opponent Pokémon (respect Tera/Shaymin on Bench!)
    const targets: { mon: PokemonInPlay; isAct: boolean; dmg: number; remHp: number; prizes: number }[] = [];
    if (defender) {
      const d = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, 120, atk);
      targets.push({ mon: defender, isAct: true, dmg: d, remHp: defRemHp, prizes: effectivePrizeValue(state, defender) });
    }
    for (const b of oppBench) {
      if (isBenchProtectedFromDamage(state, oppSeat, b)) continue;
      const rem = Math.max(0, query.effectiveMaxHp(state, oppSeat, b) - b.damage);
      targets.push({ mon: b, isAct: false, dmg: 120, remHp: rem, prizes: effectivePrizeValue(state, b) });
    }
    targets.sort((a, b) => {
      const aKo = a.dmg >= a.remHp ? a.prizes * 500 : 0;
      const bKo = b.dmg >= b.remHp ? b.prizes * 500 : 0;
      return bKo + b.dmg - (aKo + a.dmg);
    });
    for (const t of targets.slice(0, 2)) {
      if (t.isAct) activeDamage += t.dmg;
      else {
        benchDamage += t.dmg;
        if (t.dmg >= t.remHp) extraPrizes += t.prizes;
      }
    }
    strategicBonus -= 18; // discards 2 energy
  } else if (atk.id === 'trifrost') {
    const targets: { mon: PokemonInPlay; isAct: boolean; dmg: number; remHp: number; prizes: number }[] = [];
    if (defender) {
      const d = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, 110, atk);
      targets.push({ mon: defender, isAct: true, dmg: d, remHp: defRemHp, prizes: effectivePrizeValue(state, defender) });
    }
    for (const b of oppBench) {
      if (isBenchProtectedFromDamage(state, oppSeat, b)) continue;
      const rem = Math.max(0, query.effectiveMaxHp(state, oppSeat, b) - b.damage);
      targets.push({ mon: b, isAct: false, dmg: 110, remHp: rem, prizes: effectivePrizeValue(state, b) });
    }
    targets.sort((a, b) => {
      const aKo = a.dmg >= a.remHp ? a.prizes * 500 : 0;
      const bKo = b.dmg >= b.remHp ? b.prizes * 500 : 0;
      return bKo + b.dmg - (aKo + a.dmg);
    });
    for (const t of targets.slice(0, 3)) {
      if (t.isAct) activeDamage += t.dmg;
      else {
        benchDamage += t.dmg;
        if (t.dmg >= t.remHp) extraPrizes += t.prizes;
      }
    }
    const hasBoomerang = attacker.energy.some(e => getCard(e.cardId).specialEnergyId === 'boomerang-energy');
    strategicBonus -= hasBoomerang ? 8 : 25;
  } else if (atk.id === 'thunder-raid') {
    const oppBenchEx = oppBench.filter(b => query.hasRuleBox(getCard(b.cardId)) && !isBenchProtectedFromDamage(state, oppSeat, b));
    let bestPrizes = 0;
    for (const b of oppBenchEx) {
      const rem = Math.max(0, query.effectiveMaxHp(state, oppSeat, b) - b.damage);
      benchDamage = 210;
      if (210 >= rem) bestPrizes = Math.max(bestPrizes, effectivePrizeValue(state, b));
    }
    extraPrizes += bestPrizes;
    if (oppBenchEx.length === 0) strategicBonus -= 100;
  } else if (atk.id === 'cruel-arrow') {
    let bestVal = 0;
    let bestIsAct = false;
    let bestPrizes = 0;
    if (defender) {
      const d = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, 100, atk);
      const ko = d >= defRemHp ? effectivePrizeValue(state, defender) : 0;
      bestVal = d + ko * 450;
      bestIsAct = true;
      bestPrizes = ko;
    }
    for (const b of oppBench) {
      if (isBenchProtectedFromDamage(state, oppSeat, b)) continue;
      const rem = Math.max(0, query.effectiveMaxHp(state, oppSeat, b) - b.damage);
      const ko = 100 >= rem ? effectivePrizeValue(state, b) : 0;
      const val = 100 + ko * 450;
      if (val > bestVal) {
        bestVal = val;
        bestIsAct = false;
        bestPrizes = ko;
      }
    }
    if (bestIsAct) activeDamage = defender ? computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, 100, atk) : 0;
    else {
      benchDamage = bestVal > 0 ? 100 : 0;
      extraPrizes += bestPrizes;
    }
  } else if (atk.id === 'bellowing-thunder') {
    // Discard minimum Basic Energy needed to KO defender, or up to all available for heavy hit
    let totalBasic = 0;
    for (const m of query.getAllPokemon(state, seat)) {
      for (const e of m.energy) {
        if (getCard(e.cardId).energySubtype === 'Basic') totalBasic++;
      }
    }
    const maxDisc = Math.min(totalBasic, 6);
    if (defender && maxDisc > 0) {
      // Find minimum n that KOs
      let chosenN = maxDisc;
      for (let n = 1; n <= maxDisc; n++) {
        const d = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, n * 70, atk);
        if (d >= defRemHp) {
          chosenN = n;
          break;
        }
      }
      activeDamage = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, chosenN * 70, atk);
      strategicBonus -= chosenN * 14;
    }
  } else {
    // Standard + dynamic base damage formulas
    let baseDmg = atk.baseDamage;
    switch (atk.id) {
      case 'tenacious-tail':
        baseDmg = 60 * query.getAllPokemon(state, oppSeat).filter(m => query.hasRuleBox(getCard(m.cardId))).length;
        break;
      case 'irritated-outburst':
        baseDmg = 60 * (6 - opp.prizes.filter(Boolean).length);
        break;
      case 'raging-curse': {
        const benchCynthias = query.getBenchedPokemon(state, seat).filter(m => getCard(m.cardId).tags.includes('cynthias'));
        baseDmg = 10 * benchCynthias.reduce((s, m) => s + Math.floor(m.damage / 10), 0);
        break;
      }
      case 'buddy-blast':
        baseDmg = 40 + 60 * p.discard.filter(c => getCard(c.cardId).name === "Ethan's Adventure").length;
        break;
      case 'cosmic-beam':
        baseDmg = query.getBenchedPokemon(state, seat).some(m => getCard(m.cardId).name === 'Lunatone') ? 70 : 0;
        break;
      case 'myriad-leaf-shower':
        baseDmg =
          30 +
          30 *
            (query.countTotalEnergyUnits(state, seat, attacker) +
              (defender ? query.countTotalEnergyUnits(state, oppSeat, defender) : 0));
        break;
      case 'jewel-breaker':
        if (defender && getCard(defender.cardId).tags.includes('tera')) baseDmg += 230;
        break;
      case 'tumbling-attack':
        baseDmg += 10; // expected +10 from 50% +20
        break;
      case 'do-the-wave':
        baseDmg = 20 * query.getBenchedPokemon(state, seat).length;
        break;
      case 'syrup-storm':
        baseDmg =
          30 +
          30 * query.getAllPokemon(state, seat).reduce((s, m) => s + query.countEnergyOfTypes(state, seat, m, ['G']), 0);
        break;
      case 'hungry-jaws':
        if (attacker.damage > 0) baseDmg += 150;
        break;
      case 'maximum-drilling':
        if (query.countTotalEnergyUnits(state, seat, attacker) >= atk.cost.length + 2) baseDmg += 130;
        break;
      case 'rapid-fire-combo':
        baseDmg += 50; // expected geometric mean of +50 per consecutive heads
        break;
      case 'storm-emerald':
        baseDmg =
          50 *
          query.getAllPokemon(state, seat).reduce((s, m) => s + query.countEnergyOfTypes(state, seat, m, ['R', 'L']), 0);
        break;
      case 'resentful-refrain':
        baseDmg = 50 * opp.hand.length;
        break;
      case 'full-moon-rondo':
        baseDmg = 20 + 20 * (query.getBenchedPokemon(state, seat).length + oppBench.length);
        break;
      case 'coordinated-throwing':
        baseDmg = 20 * query.getAllPokemon(state, seat).filter(m => getCard(m.cardId).stage === 'Basic').length;
        break;
      case 'metallic-hammer': {
        const canBoost = query.countEnergyOfTypes(state, seat, attacker, ['M']) >= 3;
        if (canBoost && defender) {
          const baseMod = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, 150, atk);
          if (baseMod < defRemHp) {
            baseDmg = 300;
            strategicBonus -= 35;
          }
        }
        break;
      }
      default:
        break;
    }

    if (defender && baseDmg > 0) {
      activeDamage = computeModifiedActiveDamage(state, seat, attacker, oppSeat, defender, baseDmg, atk);
    }
  }

  // Secondary attack effects
  switch (atk.id) {
    case 'phantom-dive': {
      if (!battleCage && oppBench.length > 0) {
        benchDamage += 60;
        // Estimate bench KOs from 6 counters
        let countersLeft = 6;
        const sortedBench = [...oppBench]
          .filter(b => !isProtectedFromAttackEffects(state, b))
          .map(b => ({ remCounters: Math.ceil(Math.max(10, query.effectiveMaxHp(state, oppSeat, b) - b.damage) / 10), prizes: effectivePrizeValue(state, b) }))
          .sort((a, b) => a.remCounters - b.remCounters);
        for (const item of sortedBench) {
          if (countersLeft >= item.remCounters) {
            countersLeft -= item.remCounters;
            extraPrizes += item.prizes;
          }
        }
      }
      break;
    }
    case 'jetting-blow': {
      const validBench = oppBench.filter(b => !isBenchProtectedFromDamage(state, oppSeat, b));
      if (validBench.length > 0) {
        benchDamage += 50;
        for (const b of validBench) {
          if (50 >= query.effectiveMaxHp(state, oppSeat, b) - b.damage) {
            extraPrizes += effectivePrizeValue(state, b);
            break;
          }
        }
      }
      break;
    }
    case 'ghostly-blow': {
      if (!battleCage && oppBench.length > 0) {
        benchDamage += 50;
        for (const b of oppBench) {
          if (!isProtectedFromAttackEffects(state, b) && 50 >= query.effectiveMaxHp(state, oppSeat, b) - b.damage) {
            extraPrizes += effectivePrizeValue(state, b);
            break;
          }
        }
      }
      break;
    }
    case 'torrential-pump': {
      const validBench = oppBench.filter(b => !isBenchProtectedFromDamage(state, oppSeat, b));
      if (validBench.length > 0 && attacker.energy.length >= 3) {
        const koTarget = validBench.find(b => 120 >= query.effectiveMaxHp(state, oppSeat, b) - b.damage);
        if (koTarget) {
          benchDamage += 120;
          extraPrizes += effectivePrizeValue(state, koTarget);
          strategicBonus -= 30;
        }
      }
      break;
    }
    case 'aura-jab': {
      const benchCount = query.getBenchedPokemon(state, seat).length;
      const fightDisc = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fighting').length;
      if (benchCount > 0 && fightDisc > 0) {
        strategicBonus += Math.min(3, fightDisc) * 45;
      }
      break;
    }
    case 'shinobi-blade':
      if (p.deck.length > 0) strategicBonus += 48;
      break;
    case 'talon-hunt':
      if (p.deck.length > 0) strategicBonus += 55;
      break;
    case 'corkscrew-dive':
      if (p.hand.length < 6 && p.deck.length > 3) strategicBonus += (6 - p.hand.length) * 14;
      break;
    case 'greedy-fang':
      if (p.deck.length > 3) strategicBonus += 32;
      break;
    case 'itchy-pollen':
      strategicBonus += state.turn <= 6 ? 55 : 22;
      break;
    case 'traverse-time':
      if (p.deck.length > 0) strategicBonus += state.turn <= 4 ? 75 : 35;
      break;
    case 'summoning-jutsu':
      if (p.deck.length > 0) strategicBonus += state.turn <= 4 ? 70 : 30;
      break;
    case 'call-for-family':
      if (query.hasOpenBenchSlot(state, seat)) strategicBonus += state.turn <= 4 ? 60 : 20;
      break;
    case 'collect':
      if (p.deck.length > 3) strategicBonus += 18;
      break;
    case 'jungle-dump':
      if (attacker.damage > 0) strategicBonus += Math.min(30, attacker.damage) * 0.4;
      break;
    case 'shining-feathers': {
      const totalHeal = query.getAllPokemon(state, seat).reduce((s, m) => s + Math.min(50, m.damage), 0);
      strategicBonus += totalHeal * 0.35;
      break;
    }
    case 'draconic-buster':
      strategicBonus -= attacker.energy.length * 18;
      break;
    case 'tuck-tail': {
      const myBenchCount = query.getBenchedPokemon(state, seat).length;
      if (myBenchCount === 0) {
        strategicBonus -= 100_000; // instant self-loss!
      } else {
        strategicBonus -= 40;
      }
      break;
    }
    case 'burst-roar':
      strategicBonus += p.hand.length <= 2 && p.deck.length >= 6 ? 45 : -25;
      break;
    case 'hazardous-tail':
      strategicBonus += 35; // Paralyzed + Poisoned!
      break;
    case 'absolute-snow':
    case 'mind-bend':
      strategicBonus += 18;
      break;
    case 'protect-charge':
      strategicBonus += 16;
      break;
    default:
      break;
  }

  const isActiveKO = Boolean(defender && activeDamage >= defRemHp && defRemHp > 0);
  const activePrizes = isActiveKO && defender ? effectivePrizeValue(state, defender) : 0;
  const prizesGained = Math.min(myPrizesLeft, activePrizes + extraPrizes);
  const oppWillHaveNoMon = isActiveKO && oppBench.length === 0;
  const winsGame = prizesGained >= myPrizesLeft || oppWillHaveNoMon;

  const totalDamage = activeDamage + benchDamage;
  let score =
    (winsGame ? 50_000 : 0) +
    prizesGained * 480 +
    Math.min(activeDamage, defRemHp) * 1.15 +
    benchDamage * 1.0 +
    strategicBonus;

  // Mild penalty for overkill waste when energy is discarded (e.g., Draconic Buster vs Corkscrew Dive when Corkscrew already KOs)
  if (isActiveKO && atk.id === 'draconic-buster') {
    score -= 25;
  }

  return {
    attackIndex,
    attack: atk,
    activeDamage,
    benchDamage,
    totalDamage,
    isActiveKO,
    prizesGained,
    winsGame,
    strategicBonus,
    score,
  };
}

/**
 * Checks whether a Pokémon (Active OR Benched) could legally use attack `attackIndex` if it were Active right now.
 */
export function canPokemonUseAttackIfActive(
  state: GameState,
  seat: Seat,
  mon: PokemonInPlay,
  attackIndex: number
): boolean {
  if (mon.conditions.includes('Asleep') || mon.conditions.includes('Paralyzed')) return false;
  if (mon.effects.some(e => e.kind === 'CANT_ATTACK_NEXT_TURN' && e.expiresAfterTurn >= state.turn)) return false;
  const def = getCard(mon.cardId);
  const atk = def.attacks?.[attackIndex];
  if (!atk) return false;
  if (
    mon.effects.some(
      e => e.kind === 'CANT_USE_ATTACK_NEXT_TURN' && e.attackName === atk.name && e.expiresAfterTurn >= state.turn
    )
  ) {
    return false;
  }
  const cost = effectiveAttackCost(state, seat, mon, atk);
  if (!query.canPayEnergyCost(state, seat, mon, cost)) return false;
  if (atk.id === 'night-joker') {
    const hasCopyableBenchN = query.getAllPokemon(state, seat).some(m => {
      if (m.uid === mon.uid) return false;
      const d = getCard(m.cardId);
      return d.tags.includes('ns') && (d.attacks || []).some(a => a.id !== 'night-joker');
    });
    if (!hasCopyableBenchN) return false;
  }
  return true;
}

/**
 * Returns the strongest currently payable attack for `mon` (even if `mon` is currently on the Bench!).
 */
export function bestPayableAttack(
  state: GameState,
  seat: Seat,
  mon: PokemonInPlay,
  defender: PokemonInPlay | null
): AttackOutcome | null {
  const def = getCard(mon.cardId);
  let best: AttackOutcome | null = null;
  (def.attacks || []).forEach((atk, idx) => {
    if (!canPokemonUseAttackIfActive(state, seat, mon, idx)) return;
    const out = estimateAttackOutcome(state, seat, mon, defender, atk, idx);
    if (!best || out.score > best.score) best = out;
  });
  return best;
}

export interface EnergyDeficit {
  missingTyped: Record<string, number>;
  missingTypedCount: number;
  missingForCost: number;
  missingToIdeal: number;
  currentUnits: number;
  isCostSatisfied: boolean;
}

/**
 * Computes exact energy deficit of `mon` toward `targetCost` and `idealUnits`.
 */
export function computeEnergyDeficit(
  state: GameState,
  seat: Seat,
  mon: PokemonInPlay,
  targetCost: EnergySymbol[],
  idealUnits: number
): EnergyDeficit {
  const units = query.getProvidedEnergyUnits(state, seat, mon);
  const avail: Record<string, number> = {};
  let wildcards = 0;
  for (const u of units) {
    if (u.symbol === 'ANY') wildcards++;
    else avail[u.symbol] = (avail[u.symbol] || 0) + 1;
  }

  const typedNeeded: Record<string, number> = {};
  for (const sym of targetCost) {
    if (sym !== 'C') typedNeeded[sym] = (typedNeeded[sym] || 0) + 1;
  }

  const missingTyped: Record<string, number> = {};
  let missingTypedCount = 0;
  for (const [sym, need] of Object.entries(typedNeeded)) {
    const have = avail[sym] || 0;
    if (have < need) {
      let def = need - have;
      const wildUse = Math.min(def, wildcards);
      wildcards -= wildUse;
      def -= wildUse;
      if (def > 0) {
        missingTyped[sym] = def;
        missingTypedCount += def;
      }
    }
  }

  const missingForCost = Math.max(missingTypedCount, Math.max(0, targetCost.length - units.length));
  const missingToIdeal = Math.max(missingTypedCount, Math.max(0, idealUnits - units.length));
  const isCostSatisfied = targetCost.length === 0 ? true : query.canPayEnergyCost(state, seat, mon, targetCost);

  return {
    missingTyped,
    missingTypedCount,
    missingForCost,
    missingToIdeal,
    currentUnits: units.length,
    isCostSatisfied,
  };
}

/**
 * What EnergySymbol(s) does attaching `energyCard` provide on `targetMon`?
 */
export function energyCardProvidedInfo(
  state: GameState,
  seat: Seat,
  energyCard: CardInstance,
  targetMon: PokemonInPlay
): { symbol: EnergySymbol | 'ANY'; units: number; specialId: string | undefined } {
  const edef = getCard(energyCard.cardId);
  const tdef = getCard(targetMon.cardId);
  const wildGrowth = query.hasActiveAbilityOnBoard(state, seat, 'wild-growth');

  if (edef.specialEnergyId === 'neo-upper-energy') {
    return tdef.stage === 'Stage2'
      ? { symbol: 'ANY', units: 2, specialId: edef.specialEnergyId }
      : { symbol: 'C', units: 1, specialId: edef.specialEnergyId };
  }
  if (edef.specialEnergyId === 'ignition-energy') {
    return tdef.stage === 'Stage1' || tdef.stage === 'Stage2'
      ? { symbol: 'C', units: 3, specialId: edef.specialEnergyId }
      : { symbol: 'C', units: 1, specialId: edef.specialEnergyId };
  }
  if (edef.specialEnergyId === 'rocky-fighting-energy') return { symbol: 'F', units: 1, specialId: edef.specialEnergyId };
  if (edef.specialEnergyId === 'bubbly-water-energy') return { symbol: 'W', units: 1, specialId: edef.specialEnergyId };
  if (edef.specialEnergyId === 'telepathic-psychic-energy') return { symbol: 'P', units: 1, specialId: edef.specialEnergyId };
  if (edef.specialEnergyId === 'boomerang-energy') return { symbol: 'C', units: 1, specialId: edef.specialEnergyId };
  const sym = edef.provides ? query.TYPE_TO_SYMBOL[edef.provides] : 'C';
  const units = edef.energySubtype === 'Basic' && edef.provides === 'Grass' && wildGrowth ? 2 : 1;
  return { symbol: sym, units, specialId: undefined };
}

/**
 * Core energy-target scoring function!
 * Decides WHICH Pokémon in play should receive a given Energy card so the AI always
 * builds its deck's central carries and combo enablers — NEVER dumping energy on Meowth ex / Fezandipiti ex / Zekrom / fodder!
 */
export function scoreEnergyAttachment(
  state: GameState,
  seat: Seat,
  plan: DeckPlan,
  energyCard: CardInstance,
  targetMon: PokemonInPlay,
  isTargetActive: boolean
): number {
  const tdef = getCard(targetMon.cardId);
  const mp = getPokemonPlan(plan, targetMon.cardId);
  const info = energyCardProvidedInfo(state, seat, energyCard, targetMon);
  const oppActive = state.players[query.otherSeat(seat)].active;
  const p = state.players[seat];

  // --- SPECIAL ENERGY HARD RULES ---
  if (info.specialId === 'ignition-energy') {
    // Ignition Energy discards itself at end of turn!
    // ONLY attach to an evolved Stage1/Stage2 Pokémon that can attack THIS turn (not Turn 1!)
    // and whose attack actually needs Colorless units (e.g. Greninja ex Mirage Barrage, Mega Starmie ex, Mega Froslass ex).
    if (state.turn === 1) return -400;
    if (tdef.stage === 'Basic') return -350;
    const canAttackAfter = (tdef.attacks || []).some(atk => {
      const hasColorlessNeed = atk.cost.filter(c => c === 'C').length >= 2;
      if (!hasColorlessNeed) return false;
      // Would Ignition Energy unlock an attack we couldn't already pay?
      if (query.canPayEnergyCost(state, seat, targetMon, atk.cost)) return false;
      // Check typed requirement already satisfied
      const typedNeeded: Record<string, number> = {};
      for (const s of atk.cost) if (s !== 'C') typedNeeded[s] = (typedNeeded[s] || 0) + 1;
      for (const [s, need] of Object.entries(typedNeeded)) {
        if (query.countEnergyOfTypes(state, seat, targetMon, [s as EnergySymbol]) < need) return false;
      }
      return true;
    });
    if (!canAttackAfter) return -280;
    // Must be Active OR we must have a way to switch it Active this turn
    const canSwitchIn =
      isTargetActive ||
      (!p.retreatedThisTurn && query.whyNotRetreat(state, seat) === null) ||
      p.hand.some(c => {
        const d = getCard(c.cardId);
        return d.trainerEffectId === 'switch' || d.trainerEffectId === 'prime-catcher' || d.trainerEffectId === 'azs-tranquility';
      });
    return canSwitchIn ? (isTargetActive ? 260 : 185) : -260;
  }

  if (info.specialId === 'neo-upper-energy') {
    // Neo Upper provides 2 ANY ONLY on Stage 2!
    if (tdef.stage === 'Stage2' && mp.role === 'primary-carry') {
      const defc = computeEnergyDeficit(state, seat, targetMon, mp.targetCost, mp.idealEnergyUnits);
      return defc.missingForCost >= 1 ? 260 : 40;
    }
    // Check if target can evolve into Stage 2 right now (Stage 1 or Basic+Rare Candy in hand)
    const hasStage2InHand = p.hand.some(c => {
      const d = getCard(c.cardId);
      return d.stage === 'Stage2' && (d.evolvesFrom === tdef.name || query.isStage2OfBasic(d, tdef.name));
    });
    if (hasStage2InHand && mp.role === 'carry-pre-evo') return 155;
    return -180; // save Neo Upper Energy for our Stage 2 carry!
  }

  // --- COMBO FODDER & BENCH ENGINES ---
  if (mp.role === 'combo-fodder') return -300;

  // Munkidori Adrena-Brain: wants EXACTLY 1 Darkness Energy!
  if (mp.abilityEnergyNeed) {
    const haveNeed = query.countEnergyOfTypes(state, seat, targetMon, [mp.abilityEnergyNeed]);
    if (haveNeed === 0 && (info.symbol === mp.abilityEnergyNeed || info.symbol === 'ANY')) {
      // High value — especially if we have damaged Pokémon or Risky Ruins / Toxtricity / Dragapult!
      const anyDamaged = query.getAllPokemon(state, seat).some(m => m.damage > 0);
      return anyDamaged ? 165 : 125;
    }
    // Already has its 1 Darkness Energy, or wrong color energy!
    return -140;
  }

  if (mp.role === 'bench-engine') {
    // Special case: Pecharunt ex becomes a real finisher when opponent has taken >= 3 prizes!
    if (tdef.name === 'Pecharunt ex') {
      const oppPrizesTaken = 6 - state.players[query.otherSeat(seat)].prizes.filter(Boolean).length;
      if (oppPrizesTaken >= 3 && (info.symbol === 'D' || info.symbol === 'ANY')) {
        const units = query.countTotalEnergyUnits(state, seat, targetMon);
        if (units < 2) return 115 + (isTargetActive ? 25 : 0);
      }
    }
    // Telepathic Psychic Energy on a Psychic Pokémon still triggers the 2-Basic bench search!
    if (
      info.specialId === 'telepathic-psychic-energy' &&
      tdef.energyType === 'Psychic' &&
      query.hasOpenBenchSlot(state, seat) &&
      p.deck.some(c => {
        const d = getCard(c.cardId);
        return d.supertype === 'Pokemon' && d.stage === 'Basic' && d.energyType === 'Psychic';
      })
    ) {
      return 65; // fallback if no Slowpoke/Abra/Alakazam is in play
    }
    // Allow retreating a trapped Active bench-engine ONLY if it has no other escape and a ready carry is on bench
    if (isTargetActive && !p.retreatedThisTurn) {
      const rc = query.effectiveRetreatCost(state, seat, targetMon);
      const curU = query.countTotalEnergyUnits(state, seat, targetMon);
      if (rc > 0 && curU + info.units >= rc && curU < rc) {
        const benchReadyCarry = query.getBenchedPokemon(state, seat).some(b => {
          const bp = getPokemonPlan(plan, b.cardId);
          return (bp.role === 'primary-carry' || bp.role === 'secondary-attacker') && bestPayableAttack(state, seat, b, oppActive) !== null;
        });
        if (benchReadyCarry) return 75;
      }
    }
    return -150;
  }

  // --- CARRIES, CARRY PRE-EVOS, SECONDARY ATTACKERS, OPENERS ---
  const deficit = computeEnergyDeficit(state, seat, targetMon, mp.targetCost, mp.idealEnergyUnits);
  let score = 0;

  // Base role priority (primary carry & its pre-evo ALWAYS dominate!)
  if (mp.role === 'primary-carry') score += 95 + mp.carryScore * 0.6;
  else if (mp.role === 'carry-pre-evo') score += 80 + mp.carryScore * 0.55;
  else if (mp.role === 'secondary-attacker') score += 48 + mp.carryScore * 0.45;
  else if (mp.role === 'opener-pivot') {
    // Openers (Solrock, Celebi) only want 1 energy early; never over-invest past 1!
    score += state.turn <= 4 && deficit.currentUnits === 0 ? 55 : -40;
  }

  // Exact typed energy match vs wasted off-type energy!
  const needsThisType = info.symbol === 'ANY' || (deficit.missingTyped[info.symbol] || 0) > 0;
  const hasColorlessSlot = mp.targetCost.includes('C') || mp.idealEnergyUnits > mp.targetCost.length;

  if (needsThisType) {
    score += 120; // EXACT typed match toward target attack!
  } else if (!deficit.isCostSatisfied && hasColorlessSlot && deficit.missingForCost > deficit.missingTypedCount) {
    // Helps fill a Colorless slot of the attack cost
    score += 80;
  } else if (deficit.missingToIdeal > 0) {
    // Overcharge / scaling bonus (e.g. Mega Excadrill 4th & 5th Metal, Hydrapple Grass, Rayquaza Fire/Lightning, Ogerpon Grass)
    const scalesWithType =
      (tdef.name === 'Mega Excadrill ex' && info.symbol === 'M') ||
      ((tdef.name === 'Hydrapple ex' || tdef.name === 'Teal Mask Ogerpon ex') && info.symbol === 'G') ||
      ((tdef.name === 'Mega Rayquaza ex' || tdef.name === "Ethan's Ho-Oh ex") && (info.symbol === 'R' || info.symbol === 'L')) ||
      tdef.name === 'Raging Bolt ex';
    score += scalesWithType ? 78 : 32;
  } else if (!deficit.isCostSatisfied) {
    // Off-type energy that doesn't help typed deficit (e.g. Darkness on Dragapult ex!)
    score -= 110;
  } else {
    // Target is ALREADY fully powered to idealEnergyUnits!
    // Only slightly useful if board-wide scaling (Syrup Storm / Storm Emerald / Bellowing Thunder)
    if (
      (plan.combos.hasWildGrowth && info.symbol === 'G') ||
      (plan.combos.hasStormEmerald && (info.symbol === 'R' || info.symbol === 'L')) ||
      plan.combos.hasBellowingThunder
    ) {
      score += 22;
    } else {
      score -= 85; // prefer charging a SECOND carry on Bench instead of over-stacking!
    }
  }

  // Huge bonus for COMPLETING the attack cost right now!
  if (!deficit.isCostSatisfied && deficit.missingForCost <= info.units && (needsThisType || deficit.missingTypedCount === 0)) {
    score += 75;
    if (isTargetActive && state.turn > 1) score += 55; // READY TO SWING THIS TURN!
  }

  // Bonus for special energy synergy
  if (info.specialId === 'telepathic-psychic-energy' && tdef.energyType === 'Psychic' && query.hasOpenBenchSlot(state, seat)) {
    const basicPsyInDeck = p.deck.filter(c => {
      const d = getCard(c.cardId);
      return d.supertype === 'Pokemon' && d.stage === 'Basic' && d.energyType === 'Psychic';
    }).length;
    if (basicPsyInDeck > 0) score += 85;
  }
  if (info.specialId === 'boomerang-energy' && (tdef.name === 'Slowking' || tdef.name === 'Slowpoke')) {
    score += 75;
  }
  if (info.specialId === 'rocky-fighting-energy' && tdef.energyType === 'Fighting') {
    score += 30;
  }
  if (info.specialId === 'bubbly-water-energy' && tdef.energyType === 'Water') {
    score += 25;
  }

  // Prefer charging an already-evolved carry or one that already has partial energy (don't spread 1+1 across 2 copies when 2 on 1 lets it attack!)
  if (tdef.stage === 'Stage2') score += 35;
  else if (tdef.stage === 'Stage1') score += 20;
  if (deficit.currentUnits > 0 && !deficit.isCostSatisfied) score += 25;

  // Prefer Active slightly ONLY when it's actually a carry/attacker needing energy
  if (isTargetActive && deficit.missingToIdeal > 0) score += 18;

  // Penalize investing energy into a Pokémon that is about to get KO'd immediately unless it attacks right now
  const maxHp = query.effectiveMaxHp(state, seat, targetMon);
  const remHp = maxHp - targetMon.damage;
  if (isTargetActive && remHp <= 60 && deficit.missingForCost > info.units) {
    score -= 45;
  }

  // Bonus if target is Grass in Mega Venusaur ex (Teal Mask Ogerpon ex / Mega Venusaur ex)
  if (plan.combos.hasSolarTransfer && info.symbol === 'G' && (tdef.name === 'Mega Venusaur ex' || tdef.name === 'Teal Mask Ogerpon ex')) {
    score += 20;
  }

  // Bonus for Lillie's Clefairy ex when opponent has a Dragon Pokémon (Fairy Zone x2 weakness!)
  if (
    tdef.name === "Lillie's Clefairy ex" &&
    query.getAllPokemon(state, query.otherSeat(seat)).some(m => getCard(m.cardId).energyType === 'Dragon')
  ) {
    score += 65;
  }

  // Bonus for Regigigas when opponent has a Tera Pokémon (330 damage Jewel Breaker!)
  if (
    tdef.name === 'Regigigas' &&
    query.getAllPokemon(state, query.otherSeat(seat)).some(m => getCard(m.cardId).tags.includes('tera'))
  ) {
    score += 65;
  }

  return score;
}

/**
 * Deck-plan-aware, combo-aware board state evaluation from `seat`'s perspective.
 */
export function evaluateBoardState(state: GameState, seat: Seat): number {
  const opp = query.otherSeat(seat);
  if (state.winner === seat) return 100_000;
  if (state.winner === opp) return -100_000;
  if (state.winner === 'draw') return 0;

  const me = state.players[seat];
  const foe = state.players[opp];

  let score = 0;

  // 1. Prize advantage (escalates near victory so closing out 1-2 prizes left is paramount!)
  const myPrizesLeft = me.prizes.filter(Boolean).length;
  const foePrizesLeft = foe.prizes.filter(Boolean).length;
  score += (6 - myPrizesLeft) * 520;
  score -= (6 - foePrizesLeft) * 520;
  if (myPrizesLeft <= 2) score += (3 - myPrizesLeft) * 90;
  if (foePrizesLeft <= 2) score -= (3 - foePrizesLeft) * 90;

  const evalSide = (s: Seat): number => {
    const p = state.players[s];
    const other = query.otherSeat(s);
    const otherActive = state.players[other].active;
    const plan = getDeckPlan(state, s);
    let v = 0;

    const mons = query.getAllPokemon(state, s);
    const benchLimit = query.maxBenchSize(state, s);
    const targetMons = plan.combos.hasAreaZero && benchLimit > 5 ? 7 : 5;
    v += Math.min(mons.length, targetMons) * 34;
    if (mons.length === 1) v -= 120; // empty-bench loss hazard!

    // Track key combo pieces in play
    let hasZekromOnBench = false;
    let hasMeganium = false;
    let hasToxtricity = false;
    let hasLatias = false;
    let hasLunatone = false;
    let hasSolrock = false;
    let hasPecharunt = false;
    let roseradeCount = 0;
    let metangCount = 0;
    let drawEngines = 0;

    let bestActiveAtkScore = 0;
    let bestBenchAtkScore = 0;

    for (const mon of mons) {
      const def = getCard(mon.cardId);
      const mp = getPokemonPlan(plan, mon.cardId);
      const maxHp = query.effectiveMaxHp(state, s, mon);
      const remHp = Math.max(0, maxHp - mon.damage);
      const isAct = p.active?.uid === mon.uid;

      // Track combo enablers
      if (def.name === "N's Zekrom" && !isAct) hasZekromOnBench = true;
      if (def.name === 'Meganium') hasMeganium = true;
      if (def.name === 'Toxtricity') hasToxtricity = true;
      if (def.name === 'Latias ex') hasLatias = true;
      if (def.name === 'Lunatone') hasLunatone = true;
      if (def.name === 'Solrock') hasSolrock = true;
      if (def.name === 'Pecharunt ex') hasPecharunt = true;
      if (def.name === "Cynthia's Roserade") roseradeCount++;
      if (def.name === 'Metang') metangCount++;
      if (def.name === 'Drakloak' || def.name === "Cynthia's Gabite" || def.name === "Ethan's Quilava") drawEngines++;

      // Remaining HP value (weighted higher for carries & Active)
      const hpWeight = mp.role === 'primary-carry' ? 2.5 : isAct ? 2.1 : 1.4;
      v += (remHp / 10) * hpWeight;

      // Evolution & role development value
      if (mp.role === 'primary-carry') {
        v += 110;
        if (def.stage === 'Stage2') v += 75;
        else if (def.stage === 'Stage1') v += 45;
      } else if (mp.role === 'carry-pre-evo') {
        v += def.stage === 'Stage1' ? 68 : 35;
      } else if (mp.role === 'secondary-attacker') {
        v += 45;
      } else if (mp.role === 'combo-fodder') {
        v -= 55; // NEVER want Seek Inspiration fodder sitting in play!
      }

      // Hungry Jaws synergy: Mega Sharpedo ex with 10-80 damage is ACTIVATED (+150 dmg!)
      if (def.name === 'Mega Sharpedo ex' && mon.damage > 0 && mon.damage <= 120) {
        v += 95;
      }

      // Energy progress (typed accuracy matters!)
      const units = query.countTotalEnergyUnits(state, s, mon);
      if (mp.role === 'primary-carry' || mp.role === 'carry-pre-evo' || mp.role === 'secondary-attacker') {
        const defc = computeEnergyDeficit(state, s, mon, mp.targetCost, mp.idealEnergyUnits);
        const usefulUnits = Math.max(0, mp.idealEnergyUnits - defc.missingToIdeal);
        const roleMult = mp.role === 'primary-carry' ? 46 : mp.role === 'carry-pre-evo' ? 38 : 28;
        v += usefulUnits * roleMult;
        if (defc.isCostSatisfied && mp.targetCost.length > 0) {
          v += mp.role === 'primary-carry' ? 75 : 42;
        }
        // Over-attached / off-type wasted energy gets minimal credit
        const extra = Math.max(0, units - usefulUnits);
        v += extra * 4;
      } else if (mp.abilityEnergyNeed) {
        // Munkidori Adrena-Brain: 1 Darkness = great, extra = wasted
        const hasNeed = query.countEnergyOfTypes(state, s, mon, [mp.abilityEnergyNeed]) > 0;
        if (hasNeed) v += 68;
        if (units > 1) v -= (units - 1) * 20;
      } else if (mp.role === 'opener-pivot') {
        v += Math.min(units, mp.idealEnergyUnits) * 20;
        if (units > mp.idealEnergyUnits) v -= (units - mp.idealEnergyUnits) * 18;
      } else {
        // Bench-engine / combo-fodder with wasted energy!
        if (units > 0 && def.name !== 'Pecharunt ex') {
          v -= units * 22;
        }
      }

      // Real attack readiness (using exact combat math!)
      const bestAtk = bestPayableAttack(state, s, mon, otherActive);
      const atkVal = bestAtk ? Math.min(bestAtk.score, 900) : 0;
      if (isAct) {
        bestActiveAtkScore = Math.max(bestActiveAtkScore, atkVal);
        if (bestAtk && bestAtk.totalDamage > 0) {
          v += 45 + Math.min(bestAtk.totalDamage, 350) * 0.48;
          if (bestAtk.isActiveKO) v += 130 + bestAtk.prizesGained * 65;
        }
      } else {
        bestBenchAtkScore = Math.max(bestBenchAtkScore, atkVal);
        if (bestAtk && bestAtk.totalDamage > 0) {
          v += 15 + Math.min(bestAtk.totalDamage, 350) * 0.14;
        }
      }

      // Active-slot positioning quality
      if (isAct) {
        if (mp.prefersActiveEarly && state.turn <= 5) v += 38;
        if (mp.role === 'bench-engine' && (!bestAtk || bestAtk.totalDamage < 120)) {
          // Trapped bench engine Active (Fezandipiti, Meowth, Zekrom, Roserade, Dusknoir, Metang, etc.)!
          v -= 55 + query.effectiveRetreatCost(state, s, mon) * 16;
        }
        if (mp.role === 'combo-fodder') v -= 90;
        // Penalty if Active has CANT_ATTACK_NEXT_TURN lock
        if (mon.effects.some(e => e.kind === 'CANT_ATTACK_NEXT_TURN' && e.expiresAfterTurn >= state.turn)) {
          v -= 95;
        }
      }

      // Tools (synergy-aware!)
      const toolId = query.getActiveToolId(state, mon);
      if (toolId) {
        if (toolId === 'cynthias-power-weight' && def.tags.includes('cynthias')) v += 55;
        else if (toolId === 'binding-mochi' && def.energyType === 'Darkness') v += 45;
        else if (toolId === 'brave-bangle' && !query.hasRuleBox(def)) v += 40;
        else if (toolId === 'heros-cape') v += 55;
        else if (toolId === 'air-balloon' && (def.retreatCost ?? 0) >= 2) v += 38;
        else if (toolId === 'powerglass' && (mp.role === 'primary-carry' || mp.role === 'carry-pre-evo')) v += 35;
        else if (toolId === 'lillies-pearl' && def.tags.includes('lillies')) v += 35;
        else v += 10;
      }

      // Special conditions
      if (mon.conditions.includes('Asleep') || mon.conditions.includes('Paralyzed')) v -= 45;
      if (mon.conditions.includes('Confused')) v -= 22;
      if (mon.conditions.includes('Burned')) v -= 14;
      if (mon.conditions.includes('Poisoned')) {
        v += toolId === 'binding-mochi' && isAct ? 30 : -10;
      }
    }

    // Active vs Bench mismatch penalty: if a Benched carry hits MUCH harder than Active, strongly reward switching!
    if (bestBenchAtkScore > bestActiveAtkScore + 80) {
      v -= Math.min(140, (bestBenchAtkScore - bestActiveAtkScore) * 0.25);
    }

    // Combo online bonuses!
    if (plan.combos.hasNightJoker && hasZekromOnBench) v += 145;
    if (plan.combos.hasWildGrowth && hasMeganium) v += 140;
    if (plan.combos.hasHungryJaws && hasToxtricity) v += 85;
    if (plan.combos.hasRoseradeBuff) v += Math.min(2, roseradeCount) * 70;
    if (plan.combos.hasMetalOverdrive) v += Math.min(3, metangCount) * 65;
    if (hasLatias) v += 45;
    if (hasLunatone && hasSolrock) v += 60;
    if (plan.combos.hasBindingMochi && hasPecharunt) v += 50;
    v += Math.min(3, drawEngines) * 48;

    // Ethan's Adventure in discard fuels Buddy Blast (+60 each!)
    if (plan.combos.hasBuddyBlast) {
      const advDisc = p.discard.filter(c => getCard(c.cardId).name === "Ethan's Adventure").length;
      v += advDisc * 85;
    }

    // Board-wide energy scaling bonuses
    if (plan.combos.hasWildGrowth) {
      const totalG = mons.reduce((acc, m) => acc + query.countEnergyOfTypes(state, s, m, ['G']), 0);
      v += Math.min(totalG, 14) * 16;
    }
    if (plan.combos.hasStormEmerald) {
      const totalRL = mons.reduce((acc, m) => acc + query.countEnergyOfTypes(state, s, m, ['R', 'L']), 0);
      v += Math.min(totalRL, 10) * 18;
    }

    // Stacked Slowking Seek Inspiration top-deck bonus!
    if (plan.combos.hasSeekInspiration && hasStackedTopDeckThisTurn(state, s) && p.deck.length > 0) {
      if (plan.seekFodderIds.includes(p.deck[0].cardId)) {
        v += 165;
      }
    }

    // Hand size (UNCAPPED for Alakazam Powerful Hand!)
    if (plan.combos.hasHandSizeScaling) {
      v += Math.min(p.hand.length, 18) * 24;
    } else {
      v += Math.min(p.hand.length, 7) * 14;
    }

    // Deck-out safety
    if (p.deck.length <= 4) v -= (5 - p.deck.length) * 160;

    return v;
  };

  score += evalSide(seat) - evalSide(opp);
  return score;
}
