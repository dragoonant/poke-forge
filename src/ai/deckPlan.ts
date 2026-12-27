import { getCard } from '../data/index';
import { TYPE_TO_SYMBOL } from '../engine/query';
import type { AttackDef, CardDef, DeckEntry, EnergySymbol, GameState, Seat } from '../engine/types';

export type PokemonRole =
  | 'primary-carry'
  | 'carry-pre-evo'
  | 'secondary-attacker'
  | 'opener-pivot'
  | 'bench-engine'
  | 'combo-fodder';

export interface PokemonPlan {
  cardId: string;
  name: string;
  role: PokemonRole;
  /** 0..100 importance as an offensive carry (for itself or its final evolved form). */
  carryScore: number;
  /** Highest evolution cardId reachable from this Pokémon within this deck (or self). */
  finalCardId: string;
  /** Immediate next evolution cardId(s) in this deck. */
  nextEvoCardIds: string[];
  /** Basic ancestor name if this is an evolved card. */
  basicAncestorName: string;
  /** The signature/best payable attack of this Pokémon's final form in this deck. */
  targetAttack: AttackDef | null;
  /** Exact energy symbols needed by the target attack. */
  targetCost: EnergySymbol[];
  /** Optimal total energy units on this Pokémon (accounts for overcharge/scaling attacks). */
  idealEnergyUnits: number;
  /** Specific energy type needed purely for a bench ability (e.g. Munkidori -> 'D'). */
  abilityEnergyNeed: EnergySymbol | null;
  /** True if this Pokémon can legally pay for at least one real attack using energy in this deck. */
  canPayOwnAttack: boolean;
  /** True if this Pokémon has an activated/passive ability that wants it on the Bench, not Active. */
  prefersBench: boolean;
  /** True if this Pokémon has an ability that ONLY works while Active (Run Errand, Attract Customers). */
  prefersActiveEarly: boolean;
  /** True if this Pokémon should be held in hand during Setup so its on-bench-from-hand ability triggers on Turn 1. */
  holdInSetup: boolean;
  /** Ideal number of copies to have in play simultaneously. */
  idealBoardCopies: number;
}

export interface DeckCombos {
  hasNightJoker: boolean;
  hasSeekInspiration: boolean;
  hasHandSizeScaling: boolean;
  hasHungryJaws: boolean;
  hasBindingMochi: boolean;
  hasBuddyBlast: boolean;
  hasWildGrowth: boolean;
  hasSolarTransfer: boolean;
  hasMetalOverdrive: boolean;
  hasStormEmerald: boolean;
  hasAuraJab: boolean;
  hasCursedBlast: boolean;
  hasRoseradeBuff: boolean;
  hasAreaZero: boolean;
  hasForestOfVitality: boolean;
  hasGrandTree: boolean;
  hasIgnitionEnergy: boolean;
  hasTelepathicPsychic: boolean;
  hasBellowingThunder: boolean;
  hasPhantomDive: boolean;
  hasTealDance: boolean;
}

export interface DeckPlan {
  deckKey: string;
  deckId: string;
  /** Count of each EnergySymbol available in the deck (including special energy types). */
  energyCounts: Record<string, number>;
  hasAnyWildEnergy: boolean;
  hasBasicEnergyOfType: Record<string, boolean>;
  /** Plan per Pokémon cardId in this deck. */
  pokemon: Record<string, PokemonPlan>;
  /** CardIds of top primary carries (final forms). */
  primaryCarryIds: string[];
  /** CardIds of Seek Inspiration fodder (non-Rule-Box attackers we stack on top of deck). */
  seekFodderIds: string[];
  /** Evolution map: basic/stage1 name -> cardIds that evolve directly from it in this deck. */
  evolvesInto: Record<string, string[]>;
  combos: DeckCombos;
}

const PLAN_CACHE = new Map<string, DeckPlan>();

/** Abilities that ONLY trigger when played from hand onto Bench during a real turn (NOT during Setup). */
const HOLD_FOR_BENCH_TRIGGER = new Set([
  'last-ditch-catch',
  'rulers-roar',
  'rapid-vernier',
  'snow-sink',
]);

/** Bench-only utility Pokémon whose attacks should never make them primary carries. */
const UTILITY_ONLY_NAMES = new Set([
  'Meowth ex',
  'Fezandipiti ex',
  'Latias ex',
  'Munkidori',
  'Shaymin',
  'Psyduck',
  'Lunatone',
  'Victini',
  "Cynthia's Roserade",
  "Cynthia's Roselia",
  'Meganium',
  'Bayleef',
  'Chikorita',
  'Toxtricity',
  'Toxel',
  'Dusknoir',
  'Dusclops',
  'Duskull',
  'Genesect',
  'Genesect ex',
  'Chien-Pao',
]);

/** Dedicated openers / draw pivots for early turns. */
const OPENER_NAMES = new Set([
  'Budew',
  'Tatsugiri',
  'Dunsparce',
  'Dudunsparce',
  'Celebi',
  'Solrock',
]);

function canDeckPayCost(
  cost: EnergySymbol[],
  energyCounts: Record<string, number>,
  hasAnyWild: boolean,
  totalEnergyCards: number
): boolean {
  if (cost.length === 0) return true;
  if (totalEnergyCards === 0) return false;
  const typedNeeded: Record<string, number> = {};
  for (const sym of cost) {
    if (sym !== 'C') typedNeeded[sym] = (typedNeeded[sym] || 0) + 1;
  }
  for (const [sym, need] of Object.entries(typedNeeded)) {
    const have = energyCounts[sym] || 0;
    if (have === 0 && !hasAnyWild) return false;
    if (have < need && !hasAnyWild && have < 2) return false;
  }
  return true;
}

/**
 * Estimate the realistic ceiling damage/impact of an attack within a given deck context.
 * Used for role discovery (NOT live combat calc — see combatEval.ts for live state math).
 */
export function estimateAttackCeiling(
  _def: CardDef,
  atk: AttackDef,
  deckCards: CardDef[]
): number {
  switch (atk.id) {
    case 'phantom-dive':
      return 265; // 200 active + 60 bench spread
    case 'night-joker': {
      let best = 0;
      for (const c of deckCards) {
        if (c.supertype === 'Pokemon' && c.tags.includes('ns')) {
          for (const a of c.attacks || []) {
            if (a.id !== 'night-joker') {
              best = Math.max(best, a.baseDamage || 0);
            }
          }
        }
      }
      return Math.max(best, 70);
    }
    case 'seek-inspiration': {
      let best = 0;
      for (const c of deckCards) {
        if (c.supertype === 'Pokemon' && c.ruleBox === 'none' && c.name !== 'Slowking') {
          for (const a of c.attacks || []) {
            if (a.id === 'trifrost') best = Math.max(best, 310);
            else if (a.id === 'thunder-raid') best = Math.max(best, 220);
            else if (a.id === 'ghostly-blow') best = Math.max(best, 165);
            else if (a.id === 'metallic-hammer') best = Math.max(best, 160);
            else if (a.id === 'hazardous-tail') best = Math.max(best, 150);
            else best = Math.max(best, a.baseDamage || 0);
          }
        }
      }
      return best;
    }
    case 'powerful-hand':
      return 250; // 10-15 card hand = 200-300 damage counters
    case 'buddy-blast': {
      const advCopies = deckCards.filter(c => c.name === "Ethan's Adventure").length;
      return 40 + 60 * Math.min(4, advCopies);
    }
    case 'hungry-jaws':
      return 275; // 270 with Sinister Surge / damage + 0 retreat
    case 'maximum-drilling':
      return 330; // 200 + 130 at 5 Metal Energy
    case 'draconic-buster': {
      const roserades = deckCards.filter(c => c.name === "Cynthia's Roserade").length;
      return 260 + 30 * Math.min(2, roserades);
    }
    case 'mega-brave':
      return 270;
    case 'aura-jab':
      return 190; // 130 + accelerates up to 3 Fighting Energy from discard
    case 'shinobi-blade':
      return 210; // 170 + tutor any card for 1W!
    case 'mirage-barrage':
      return 245; // 120 x 2 snipe
    case 'syrup-storm':
      return 310; // scales with board Grass energy (x2 with Meganium)
    case 'storm-emerald':
      return 310; // 50 x all Fire/Lightning energy in play
    case 'bellowing-thunder':
      return 290; // 70x discarded Basic Energy
    case 'jungle-dump':
      return 255; // 240 + heal 30
    case 'rapid-fire-combo':
      return 250; // 200 + 50 avg flips
    case 'myriad-leaf-shower':
      return 200;
    case 'full-moon-rondo':
      return 210;
    case 'resentful-refrain':
      return 225; // 50 x opp hand
    case 'nebula-beam':
      return 210;
    case 'jetting-blow':
      return 175; // 120 + 50 bench
    case 'metallic-hammer':
      return 260; // 150 or 300 with discard
    case 'prism-edge':
      return 180;
    case 'torrential-pump':
      return 215; // 100 + 120 snipe
    case 'talon-hunt':
      return 185; // 150 + tutor 2
    case 'wood-hammer':
      return 210;
    case 'jewel-breaker':
      return 190; // 330 vs Tera
    case 'shining-feathers':
      return 175; // 160 + heal 50 all
    case 'irritated-outburst':
      return 165; // late-game closer (weak early!)
    case 'tenacious-tail':
      return 160;
    case 'cruel-arrow':
      return 95; // utility snipe, never primary carry
    case 'tuck-tail':
      return 40; // bounces self to hand, never carry
    case 'itchy-pollen':
      return 65; // early item lock
    case 'cosmic-beam':
      return 85; // 70 for 1F early
    case 'traverse-time':
      return 70; // setup tutor
    case 'trifrost':
      return 300;
    case 'thunder-raid':
      return 210;
    default:
      return atk.baseDamage || 0;
  }
}

function buildDeckFingerprint(deckId: string, entries: DeckEntry[]): string {
  // Fast deterministic key covering both preset meta decks and custom Deck Builder decks
  let acc = deckId + '|';
  for (let i = 0; i < entries.length; i++) {
    acc += entries[i].cardId + ':' + entries[i].count + ',';
  }
  return acc;
}

export function getDeckPlan(state: GameState, seat: Seat): DeckPlan {
  const entries = state.config.decks[seat];
  const deckId = state.players[seat].deckId;
  const key = buildDeckFingerprint(deckId, entries);
  const cached = PLAN_CACHE.get(key);
  if (cached) return cached;

  const plan = analyzeDeck(deckId, key, entries);
  PLAN_CACHE.set(key, plan);
  return plan;
}

export function analyzeDeck(deckId: string, deckKey: string, entries: DeckEntry[]): DeckPlan {
  const expandedCards: CardDef[] = [];
  const countByCardId: Record<string, number> = {};
  const energyCounts: Record<string, number> = {};
  const hasBasicEnergyOfType: Record<string, boolean> = {};
  let hasAnyWildEnergy = false;
  let totalEnergyCards = 0;

  for (const e of entries) {
    const def = getCard(e.cardId);
    countByCardId[e.cardId] = (countByCardId[e.cardId] || 0) + e.count;
    for (let i = 0; i < e.count; i++) expandedCards.push(def);

    if (def.supertype === 'Energy') {
      totalEnergyCards += e.count;
      if (def.specialEnergyId === 'neo-upper-energy') {
        hasAnyWildEnergy = true;
      } else if (def.specialEnergyId === 'rocky-fighting-energy') {
        energyCounts['F'] = (energyCounts['F'] || 0) + e.count;
      } else if (def.specialEnergyId === 'bubbly-water-energy') {
        energyCounts['W'] = (energyCounts['W'] || 0) + e.count;
      } else if (def.specialEnergyId === 'telepathic-psychic-energy') {
        energyCounts['P'] = (energyCounts['P'] || 0) + e.count;
      } else if (def.specialEnergyId === 'ignition-energy' || def.specialEnergyId === 'boomerang-energy') {
        energyCounts['C'] = (energyCounts['C'] || 0) + e.count;
      } else if (def.provides) {
        const sym = TYPE_TO_SYMBOL[def.provides];
        energyCounts[sym] = (energyCounts[sym] || 0) + e.count;
        if (def.energySubtype === 'Basic') {
          hasBasicEnergyOfType[sym] = true;
        }
      }
    }
  }

  const uniquePokemonIds = [...new Set(entries.map(e => e.cardId).filter(id => getCard(id).supertype === 'Pokemon'))];
  const uniqueDefs = uniquePokemonIds.map(id => getCard(id));
  const hasCardName = (name: string) => expandedCards.some(c => c.name === name);
  const hasTrainerEff = (eff: string) => expandedCards.some(c => c.trainerEffectId === eff);
  const hasAbilityId = (id: string) => uniqueDefs.some(d => d.abilities?.some(a => a.id === id));
  const hasAttackId = (id: string) => uniqueDefs.some(d => d.attacks?.some(a => a.id === id));
  const hasSpecialEnergy = (id: string) => expandedCards.some(c => c.specialEnergyId === id);

  const combos: DeckCombos = {
    hasNightJoker: hasAttackId('night-joker') && uniqueDefs.some(d => d.tags.includes('ns') && d.name !== "N's Zoroark ex"),
    hasSeekInspiration: hasAttackId('seek-inspiration'),
    hasHandSizeScaling: hasAttackId('powerful-hand'),
    hasHungryJaws: hasAttackId('hungry-jaws') && hasAbilityId('sinister-surge'),
    hasBindingMochi: hasTrainerEff('binding-mochi') && (hasAbilityId('subjugating-chains') || hasTrainerEff('janines-secret-art')),
    hasBuddyBlast: hasAttackId('buddy-blast') && hasCardName("Ethan's Adventure"),
    hasWildGrowth: hasAbilityId('wild-growth') && hasAttackId('syrup-storm'),
    hasSolarTransfer: hasAbilityId('solar-transfer'),
    hasMetalOverdrive: hasAbilityId('metal-maker') && (hasAttackId('maximum-drilling') || hasAttackId('metallic-hammer')),
    hasStormEmerald: hasAttackId('storm-emerald'),
    hasAuraJab: hasAttackId('aura-jab'),
    hasCursedBlast: hasAbilityId('cursed-blast'),
    hasRoseradeBuff: hasAbilityId('cheer-on-to-glory'),
    hasAreaZero: hasTrainerEff('area-zero-underdepths'),
    hasForestOfVitality: hasTrainerEff('forest-of-vitality'),
    hasGrandTree: hasTrainerEff('grand-tree'),
    hasIgnitionEnergy: hasSpecialEnergy('ignition-energy'),
    hasTelepathicPsychic: hasSpecialEnergy('telepathic-psychic-energy'),
    hasBellowingThunder: hasAttackId('bellowing-thunder'),
    hasPhantomDive: hasAttackId('phantom-dive'),
    hasTealDance: hasAbilityId('teal-dance'),
  };

  // Build evolution graph inside this deck
  const evolvesInto: Record<string, string[]> = {};
  const byName: Record<string, string[]> = {};
  for (const d of uniqueDefs) {
    if (!byName[d.name]) byName[d.name] = [];
    byName[d.name].push(d.id);
    if (d.evolvesFrom) {
      if (!evolvesInto[d.evolvesFrom]) evolvesInto[d.evolvesFrom] = [];
      evolvesInto[d.evolvesFrom].push(d.id);
    }
  }

  // Helper to resolve basic ancestor name
  const findBasicAncestor = (def: CardDef): string => {
    let cur = def;
    for (let i = 0; i < 3; i++) {
      if (cur.stage === 'Basic' || !cur.evolvesFrom) return cur.name;
      const parentIds = byName[cur.evolvesFrom];
      if (!parentIds || parentIds.length === 0) return cur.evolvesFrom;
      cur = getCard(parentIds[0]);
    }
    return cur.name;
  };

  // First pass: evaluate intrinsic attack power of every Pokémon (self only)
  const selfBestAtk: Record<string, { atk: AttackDef | null; ceiling: number; payable: boolean }> = {};
  for (const d of uniqueDefs) {
    let bestAtk: AttackDef | null = null;
    let bestCeil = 0;
    let anyPayable = false;

    for (const atk of d.attacks || []) {
      // Special check: Talonflame ex / Stage 2s with no basic pre-evo in deck unless Excited Dive
      const payable = canDeckPayCost(atk.cost, energyCounts, hasAnyWildEnergy, totalEnergyCards);
      if (!payable) continue;
      anyPayable = true;
      const ceil = estimateAttackCeiling(d, atk, expandedCards);
      if (ceil > bestCeil) {
        bestCeil = ceil;
        bestAtk = atk;
      }
    }
    selfBestAtk[d.id] = { atk: bestAtk, ceiling: bestCeil, payable: anyPayable };
  }

  // Detect un-evolvable Stage 1 / Stage 2 fodder (like Annihilape, Metagross, Drapion in Slowking Toolbox!)
  const isUnplayableEvo = (def: CardDef): boolean => {
    if (def.stage === 'Basic') return false;
    if (def.abilities?.some(a => a.id === 'excited-dive')) return false;
    // Check if evolvesFrom exists in deck
    if (!def.evolvesFrom) return false;
    const prevIds = byName[def.evolvesFrom];
    if (!prevIds || prevIds.length === 0) return true;
    // If Stage 2, also check if Basic exists (Rare Candy / Stage 1)
    const prevDef = getCard(prevIds[0]);
    if (prevDef.stage === 'Stage1' && prevDef.evolvesFrom && !(byName[prevDef.evolvesFrom]?.length)) {
      return true;
    }
    return false;
  };

  // Find final evolution reachable for each Pokémon in this deck
  const findFinalEvo = (cardId: string): string => {
    let curId = cardId;
    for (let depth = 0; depth < 3; depth++) {
      const curDef = getCard(curId);
      const nexts = evolvesInto[curDef.name] || [];
      if (nexts.length === 0) break;
      // Pick the highest-ceiling next evolution (e.g. Dudunsparce ex vs Dudunsparce)
      let bestNext = nexts[0];
      let bestScore = -1;
      for (const nid of nexts) {
        const nd = getCard(nid);
        // Check if nid evolves further
        const nNexts = evolvesInto[nd.name] || [];
        let sc = selfBestAtk[nid]?.ceiling || 0;
        if (nNexts.length > 0) {
          for (const nnid of nNexts) {
            sc = Math.max(sc, selfBestAtk[nnid]?.ceiling || 0);
          }
        }
        // Prefer Stage 2 carry over draw-only branch if both exist
        if (nd.ruleBox !== 'none') sc += 15;
        if (sc > bestScore) {
          bestScore = sc;
          bestNext = nid;
        }
      }
      curId = bestNext;
    }
    return curId;
  };

  // Identify top ceilings across all actually playable attackers in the deck
  const playableCeilings: { id: string; ceiling: number; def: CardDef }[] = [];
  for (const d of uniqueDefs) {
    if (isUnplayableEvo(d)) continue;
    if (UTILITY_ONLY_NAMES.has(d.name)) continue;
    const info = selfBestAtk[d.id];
    if (!info.payable || info.ceiling < 120) continue;
    // Skip non-final stage if its evolution is strictly stronger
    const finalId = findFinalEvo(d.id);
    if (finalId !== d.id && (selfBestAtk[finalId]?.ceiling || 0) > info.ceiling) continue;
    playableCeilings.push({ id: d.id, ceiling: info.ceiling, def: d });
  }
  playableCeilings.sort((a, b) => b.ceiling - a.ceiling);

  const topCeiling = playableCeilings[0]?.ceiling || 150;
  const primaryCarrySet = new Set<string>();
  for (const item of playableCeilings) {
    // Primary carries are attackers within ~80% of the deck's best ceiling (or >= 200)
    if (item.ceiling >= Math.max(180, topCeiling * 0.78)) {
      primaryCarrySet.add(item.id);
    }
  }
  // Always ensure at least the single strongest playable attacker is marked primary carry
  if (primaryCarrySet.size === 0 && playableCeilings.length > 0) {
    primaryCarrySet.add(playableCeilings[0].id);
  }

  // Second pass: build detailed PokemonPlan for every Pokémon in the deck
  const pokemonPlans: Record<string, PokemonPlan> = {};
  const seekFodderIds: string[] = [];

  for (const d of uniqueDefs) {
    const finalId = isUnplayableEvo(d) ? d.id : findFinalEvo(d.id);
    const finalDef = getCard(finalId);
    const selfInfo = selfBestAtk[d.id];
    const finalInfo = selfBestAtk[finalId];
    const nextEvoCardIds = evolvesInto[d.name] || [];
    const basicAncestorName = findBasicAncestor(d);

    const hasHoldAbility = Boolean(d.abilities?.some(a => HOLD_FOR_BENCH_TRIGGER.has(a.id)));
    const prefersActiveEarly =
      d.name === 'Budew' ||
      d.name === 'Tatsugiri' ||
      d.name === 'Mega Kangaskhan ex' ||
      d.name === 'Celebi' ||
      (d.name === 'Solrock' && hasCardName('Lunatone'));

    // Determine role
    let role: PokemonRole = 'bench-engine';
    let carryScore = 10;

    const hasUnpayableBigAttack = (d.attacks || []).some(
      a =>
        !canDeckPayCost(a.cost, energyCounts, hasAnyWildEnergy, totalEnergyCards) &&
        estimateAttackCeiling(d, a, expandedCards) >= 100
    );
    const isFodder =
      combos.hasSeekInspiration &&
      d.ruleBox === 'none' &&
      d.name !== 'Slowking' &&
      d.name !== 'Slowpoke' &&
      (isUnplayableEvo(d) || !selfInfo.payable || (hasUnpayableBigAttack && selfInfo.ceiling <= 40));

    if (isFodder) {
      role = 'combo-fodder';
      carryScore = 0;
      seekFodderIds.push(d.id);
    } else if (
      d.name === "N's Zekrom" &&
      combos.hasNightJoker &&
      (!energyCounts['R'] || !energyCounts['L'])
    ) {
      // N's Zekrom is a mandatory 0-energy bench engine for Night Joker!
      role = 'bench-engine';
      carryScore = 5;
    } else if (primaryCarrySet.has(d.id)) {
      role = 'primary-carry';
      carryScore = Math.min(100, Math.round(65 + ((selfInfo.ceiling / Math.max(1, topCeiling)) * 35)));
    } else if (finalId !== d.id && primaryCarrySet.has(finalId)) {
      role = 'carry-pre-evo';
      carryScore = Math.min(95, Math.round(55 + ((finalInfo.ceiling / Math.max(1, topCeiling)) * 30)));
    } else if (UTILITY_ONLY_NAMES.has(d.name)) {
      role = 'bench-engine';
      carryScore = 5;
    } else if (OPENER_NAMES.has(d.name)) {
      role = 'opener-pivot';
      carryScore = d.name === 'Solrock' ? 42 : 25;
    } else if (selfInfo.payable && selfInfo.ceiling >= 130 && !isUnplayableEvo(d)) {
      role = 'secondary-attacker';
      carryScore = Math.min(78, Math.round(40 + ((selfInfo.ceiling / Math.max(1, topCeiling)) * 32)));
    } else if (finalId !== d.id && finalInfo.payable && finalInfo.ceiling >= 130) {
      role = 'carry-pre-evo';
      carryScore = 48;
    } else {
      role = 'bench-engine';
      carryScore = 12;
    }

    // Special case: Metang in Mega Excadrill ex is BOTH a crucial bench engine AND evolves into Metagross!
    // Keep its role as bench-engine if Mega Excadrill ex is the primary carry so we don't starve Excadrill of energy.
    if (d.name === 'Metang' && combos.hasMetalOverdrive && primaryCarrySet.has('PBL-65')) {
      role = 'bench-engine';
      carryScore = 30;
    }
    if (d.name === 'Beldum' && combos.hasMetalOverdrive && primaryCarrySet.has('PBL-65')) {
      role = 'bench-engine';
      carryScore = 20;
    }
    // Special case: Pecharunt ex is a bench-engine early (Subjugating Chains) and secondary closer late
    if (d.name === 'Pecharunt ex') {
      role = 'bench-engine';
      carryScore = 35;
    }
    // Special case: Teal Mask Ogerpon ex in Venusaur / Hydrapple / Basic Box is a strong co-attacker + energy engine
    if (d.name === 'Teal Mask Ogerpon ex' && role !== 'primary-carry') {
      role = 'secondary-attacker';
      carryScore = 68;
    }
    // Special case: Ethan's Ho-Oh ex in Mega Rayquaza is an energy engine + secondary attacker
    if (d.name === "Ethan's Ho-Oh ex") {
      role = 'secondary-attacker';
      carryScore = 52;
    }
    // Special case: Dreepy/Drakloak in Ethan's Typhlosion (no Dragapult ex in deck!) is a pure draw bench-engine!
    if ((d.name === 'Dreepy' || d.name === 'Drakloak') && !hasCardName('Dragapult ex')) {
      role = 'bench-engine';
      carryScore = 8;
    }
    // Special case: Lillie's Clefairy ex in Basic Box or Slowking is a secondary/Dragon-killer attacker
    if (d.name === "Lillie's Clefairy ex") {
      role = combos.hasAreaZero ? 'primary-carry' : 'secondary-attacker';
      carryScore = combos.hasAreaZero ? 82 : 55;
    }

    // Determine target attack & ideal energy units
    const targetAtk =
      role === 'carry-pre-evo'
        ? finalInfo.atk || selfInfo.atk
        : role === 'primary-carry' || role === 'secondary-attacker' || role === 'opener-pivot'
          ? selfInfo.atk
          : null;

    const targetCost: EnergySymbol[] = targetAtk ? [...targetAtk.cost] : [];

    // Ideal energy units (including overcharge & scaling bonuses)
    let idealEnergyUnits = targetCost.length;
    if (finalDef.attacks?.some(a => a.id === 'maximum-drilling')) {
      idealEnergyUnits = 5; // +130 bonus at 5+ Energy!
    } else if (d.name === 'Teal Mask Ogerpon ex') {
      idealEnergyUnits = 4; // scales Myriad Leaf Shower & fuels Solar Transfer / Syrup Storm
    } else if (finalDef.attacks?.some(a => a.id === 'storm-emerald')) {
      idealEnergyUnits = 4; // RLC + extra scales Storm Emerald
    } else if (finalDef.attacks?.some(a => a.id === 'syrup-storm')) {
      idealEnergyUnits = 3; // CC + scales Syrup Storm
    } else if (finalDef.attacks?.some(a => a.id === 'bellowing-thunder')) {
      idealEnergyUnits = 3; // LF + extra fuel
    } else if (d.name === "Ethan's Ho-Oh ex") {
      idealEnergyUnits = 4; // Golden Flame target / Shining Feathers
    } else if (role === 'bench-engine' || role === 'combo-fodder' || d.name === 'Dunsparce' || d.name === 'Dudunsparce') {
      idealEnergyUnits = 0;
    }

    // Ability-only energy need (e.g., Munkidori needs 1 Darkness Energy for Adrena-Brain!)
    let abilityEnergyNeed: EnergySymbol | null = null;
    if (d.abilities?.some(a => a.id === 'adrena-brain') && (energyCounts['D'] || 0) > 0) {
      abilityEnergyNeed = 'D';
      idealEnergyUnits = Math.max(idealEnergyUnits, 1);
    }

    const prefersBench =
      role === 'bench-engine' ||
      role === 'combo-fodder' ||
      d.name === "N's Zekrom" ||
      d.name === 'Latias ex' ||
      d.name === 'Fezandipiti ex' ||
      d.name === 'Meowth ex';

    // Ideal board copies
    let idealBoardCopies = 1;
    if (role === 'primary-carry' || role === 'carry-pre-evo') idealBoardCopies = 2;
    if (d.name === 'Beldum' || d.name === 'Metang') idealBoardCopies = 3;
    if (d.name === 'Dreepy' || d.name === 'Drakloak') idealBoardCopies = 3;
    if (d.name === "Cynthia's Gible" || d.name === "Cynthia's Gabite") idealBoardCopies = 2;
    if (d.name === "Cynthia's Roselia" || d.name === "Cynthia's Roserade") idealBoardCopies = 2;
    if (d.name === "Ethan's Cyndaquil" || d.name === "Ethan's Quilava") idealBoardCopies = 3;
    if (d.name === 'Teal Mask Ogerpon ex') idealBoardCopies = 2;
    if (d.name === "Ethan's Ho-Oh ex") idealBoardCopies = 2;
    if (d.name === 'Duskull' || d.name === 'Dusclops' || d.name === 'Dusknoir') idealBoardCopies = 2;
    if (d.name === "N's Zekrom" || d.name === 'Latias ex' || d.name === 'Fezandipiti ex' || d.name === 'Meowth ex' || d.name === 'Pecharunt ex' || d.name === 'Shaymin' || d.name === 'Psyduck') {
      idealBoardCopies = 1;
    }
    if (role === 'combo-fodder') idealBoardCopies = 0;

    pokemonPlans[d.id] = {
      cardId: d.id,
      name: d.name,
      role,
      carryScore,
      finalCardId: finalId,
      nextEvoCardIds,
      basicAncestorName,
      targetAttack: targetAtk,
      targetCost,
      idealEnergyUnits,
      abilityEnergyNeed,
      canPayOwnAttack: selfInfo.payable,
      prefersBench,
      prefersActiveEarly,
      holdInSetup: hasHoldAbility,
      idealBoardCopies: Math.min(idealBoardCopies, countByCardId[d.id] || 1),
    };
  }

  return {
    deckKey,
    deckId,
    energyCounts,
    hasAnyWildEnergy,
    hasBasicEnergyOfType,
    pokemon: pokemonPlans,
    primaryCarryIds: [...primaryCarrySet],
    seekFodderIds,
    evolvesInto,
    combos,
  };
}

export function getPokemonPlan(plan: DeckPlan, cardId: string): PokemonPlan {
  const existing = plan.pokemon[cardId];
  if (existing) return existing;
  // Safe fallback for any card not in initial deck list (shouldn't happen in normal play)
  const d = getCard(cardId);
  const firstAtk = d.attacks?.[d.attacks.length - 1] || null;
  return {
    cardId,
    name: d.name,
    role: d.ruleBox !== 'none' ? 'secondary-attacker' : 'bench-engine',
    carryScore: d.ruleBox !== 'none' ? 50 : 15,
    finalCardId: cardId,
    nextEvoCardIds: [],
    basicAncestorName: d.name,
    targetAttack: firstAtk,
    targetCost: firstAtk ? [...firstAtk.cost] : [],
    idealEnergyUnits: firstAtk ? firstAtk.cost.length : 0,
    abilityEnergyNeed: null,
    canPayOwnAttack: Boolean(firstAtk),
    prefersBench: d.ruleBox === 'none',
    prefersActiveEarly: false,
    holdInSetup: false,
    idealBoardCopies: 1,
  };
}
