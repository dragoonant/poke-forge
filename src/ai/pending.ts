import { getCard } from '../data/index';
import * as query from '../engine/query';
import type {
  CardInstance,
  Difficulty,
  GameState,
  PendingDecision,
  PlayerAction,
  Seat,
} from '../engine/types';
import {
  bestPayableAttack,
  computeEnergyDeficit,
  computeModifiedActiveDamage,
  estimateAttackOutcome,
  isBenchProtectedFromDamage,
  isProtectedFromAttackEffects,
  scoreEnergyAttachment,
} from './combatEval';
import { getDeckPlan, getPokemonPlan, type DeckPlan } from './deckPlan';

/**
 * Count how many Pokémon of a given evolution lineage (by basic ancestor name) are currently in play.
 */
function countLineOnBoard(state: GameState, seat: Seat, plan: DeckPlan, cardId: string): number {
  const targetAnc = getPokemonPlan(plan, cardId).basicAncestorName;
  let n = 0;
  for (const m of query.getAllPokemon(state, seat)) {
    if (getPokemonPlan(plan, m.cardId).basicAncestorName === targetAnc) n++;
  }
  return n;
}

/**
 * Find the single best Seek Inspiration fodder cardId from a list of candidate cards
 * given the current opponent board.
 */
export function pickBestSeekFodderCard(
  state: GameState,
  seat: Seat,
  candidates: CardInstance[]
): { card: CardInstance; score: number } | null {
  const oppSeat = query.otherSeat(seat);
  const oppActive = state.players[oppSeat].active;
  const attacker = state.players[seat].active;
  if (!attacker) return null;

  let best: { card: CardInstance; score: number } | null = null;
  for (const c of candidates) {
    const def = getCard(c.cardId);
    if (def.supertype !== 'Pokemon' || query.hasRuleBox(def) || def.name === 'Slowking') continue;
    for (const atk of def.attacks || []) {
      if (atk.id === 'seek-inspiration') continue;
      const out = estimateAttackOutcome(state, seat, attacker, oppActive, atk, 0, 1);
      if (!best || out.score > best.score) {
        best = { card: c, score: out.score };
      }
    }
  }
  return best;
}

/**
 * Score how much we want to ADD `card` to our hand (or bench) right now!
 */
export function scoreCardNeed(
  state: GameState,
  seat: Seat,
  plan: DeckPlan,
  card: CardInstance,
  purpose: string,
  alreadyPickedIds: string[] = []
): number {
  const def = getCard(card.cardId);
  const p = state.players[seat];
  const oppSeat = query.otherSeat(seat);
  const myMons = query.getAllPokemon(state, seat);
  const handCardIds = new Set([...p.hand.map(c => c.cardId), ...alreadyPickedIds]);
  const handNames = new Set([...p.hand.map(c => getCard(c.cardId).name), ...alreadyPickedIds.map(id => getCard(id).name)]);
  const dupPicked = alreadyPickedIds.filter(id => getCard(id).name === def.name).length;
  const onBoardByName = (name: string) => myMons.filter(m => getCard(m.cardId).name === name).length;

  // --- POKEMON ---
  if (def.supertype === 'Pokemon') {
    const mp = getPokemonPlan(plan, card.cardId);

    // Seek Inspiration fodder: NEVER put on Bench; mildly useful in hand ONLY if we have Academy at Night
    if (mp.role === 'combo-fodder') {
      if (purpose === 'poffin' || purpose === 'precious-trolley' || purpose === 'call-for-family' || purpose === 'telepathic-psychic') {
        return -500;
      }
      const hasAcademy =
        query.getStadiumEffectId(state) === 'academy-at-night' ||
        p.hand.some(c => getCard(c.cardId).trainerEffectId === 'academy-at-night');
      const hasFodderInHand = p.hand.some(c => plan.seekFodderIds.includes(c.cardId));
      return hasAcademy && !hasFodderInHand ? 110 : -80;
    }

    // 1. Evolution Pokémon: HUGE priority if we have an eligible pre-evo on board!
    if (def.stage === 'Stage1' || def.stage === 'Stage2') {
      const canEvolveNow = myMons.some(t => query.canEvolveTarget(state, seat, def, t, false).ok);
      const hasPreOnBoard = myMons.some(t => getCard(t.cardId).name === def.evolvesFrom);
      const hasRareCandy = handNames.has('Rare Candy');
      const canRareCandyNow =
        def.stage === 'Stage2' &&
        hasRareCandy &&
        myMons.some(t => query.canEvolveTarget(state, seat, def, t, true).ok);
      const hasBasicForStage2 =
        def.stage === 'Stage2' &&
        myMons.some(t => query.isStage2OfBasic(def, getCard(t.cardId).name));

      let s = 20 + mp.carryScore * 0.6;
      if (canEvolveNow || canRareCandyNow) {
        s += mp.role === 'primary-carry' ? 235 : mp.role === 'carry-pre-evo' ? 185 : 155;
      } else if (hasPreOnBoard || (def.stage === 'Stage2' && hasBasicForStage2 && hasRareCandy)) {
        s += mp.role === 'primary-carry' ? 160 : 120;
      } else if (def.abilities?.some(a => a.id === 'excited-dive')) {
        // Talonflame ex drops straight onto Bench when Colorless Mega ex is in play!
        const hasColorlessMega = myMons.some(m => {
          const md = getCard(m.cardId);
          return md.ruleBox === 'mega-ex' && md.energyType === 'Colorless';
        });
        s += hasColorlessMega && onBoardByName('Talonflame ex') === 0 ? 155 : 25;
      } else {
        // Don't fetch a Stage 2 we can't evolve soon unless we have nothing better
        s -= 30;
      }

      // Specific high-value Stage 1/2 combo engines
      if (def.name === 'Metang' && onBoardByName('Beldum') > 0 && onBoardByName('Metang') < 3) s += 85;
      if (def.name === 'Drakloak' && onBoardByName('Dreepy') > 0 && onBoardByName('Drakloak') < 3) s += 65;
      if (def.name === "Cynthia's Gabite" && onBoardByName("Cynthia's Gible") > 0) s += 70;
      if (def.name === "Ethan's Quilava" && onBoardByName("Ethan's Cyndaquil") > 0) s += 75;
      if (def.name === 'Toxtricity' && onBoardByName('Toxel') > 0 && onBoardByName('Toxtricity') === 0) s += 110;
      if (def.name === "Cynthia's Roserade" && onBoardByName("Cynthia's Roselia") > 0 && onBoardByName("Cynthia's Roserade") < 2) s += 85;
      if (def.name === 'Meganium' && (onBoardByName('Bayleef') > 0 || (onBoardByName('Chikorita') > 0 && hasRareCandy))) s += 130;
      if (def.name === 'Bayleef' && onBoardByName('Chikorita') > 0 && onBoardByName('Meganium') === 0) s += 95;
      if (def.name === 'Kadabra' && onBoardByName('Abra') > 0) s += 80;
      if (def.name === 'Alakazam' && (onBoardByName('Kadabra') > 0 || (onBoardByName('Abra') > 0 && hasRareCandy))) s += 110;
      if (def.name === 'Dusclops' && onBoardByName('Duskull') > 0) s += 55;
      if (def.name === 'Dusknoir' && (onBoardByName('Dusclops') > 0 || (onBoardByName('Duskull') > 0 && hasRareCandy))) s += 75;
      if (def.name === 'Hariyama' && onBoardByName('Makuhita') > 0) s += 45;

      // Avoid grabbing redundant copies we already hold in hand
      if (handNames.has(def.name) && onBoardByName(def.evolvesFrom || '') <= 1) s -= 65;
      s -= dupPicked * 90;
      return s;
    }

    // 2. Basic Pokémon: prioritize establishing carry lines & mandatory combo partners!
    const lineCount = countLineOnBoard(state, seat, plan, card.cardId) + dupPicked;
    let s = 30;

    if (mp.role === 'primary-carry' || mp.role === 'carry-pre-evo') {
      if (lineCount === 0) s += 210 + mp.carryScore * 0.5;
      else if (lineCount < mp.idealBoardCopies) s += 140 + mp.carryScore * 0.35;
      else s += 25;
    } else if (mp.role === 'secondary-attacker') {
      if (lineCount === 0) s += 105 + mp.carryScore * 0.4;
      else if (lineCount < mp.idealBoardCopies) s += 55;
      else s += 10;
    } else if (mp.role === 'opener-pivot') {
      s += state.turn <= 2 && lineCount === 0 ? 95 : 15;
    } else {
      // Bench engines!
      s += lineCount === 0 ? 75 : 5;
    }

    // Mandatory combo partner overrides (0 copies on board -> MASSIVE boost!)
    if (def.name === "N's Zekrom" && plan.combos.hasNightJoker && onBoardByName("N's Zekrom") === 0 && !handNames.has("N's Zekrom")) {
      s += 205;
    }
    if (def.name === 'Toxel' && plan.combos.hasHungryJaws && lineCount === 0) s += 150;
    if (def.name === 'Beldum' && plan.combos.hasMetalOverdrive && lineCount < 3) s += 145 - lineCount * 20;
    if (def.name === 'Genesect ex' && plan.combos.hasMetalOverdrive && onBoardByName('Genesect ex') === 0) s += 170;
    if (def.name === 'Chikorita' && plan.combos.hasWildGrowth && lineCount === 0) s += 155;
    if (def.name === "Cynthia's Roselia" && plan.combos.hasRoseradeBuff && lineCount < 2) s += 120;
    if (def.name === 'Lunatone' && onBoardByName('Lunatone') === 0 && (onBoardByName('Solrock') > 0 || plan.combos.hasAuraJab)) s += 135;
    if (def.name === 'Solrock' && onBoardByName('Solrock') === 0 && onBoardByName('Lunatone') > 0) s += 125;
    if (def.name === 'Pecharunt ex' && plan.combos.hasBindingMochi && onBoardByName('Pecharunt ex') === 0) s += 125;
    if (def.name === 'Latias ex' && onBoardByName('Latias ex') === 0 && myMons.some(m => (getCard(m.cardId).retreatCost ?? 0) >= 2 && getCard(m.cardId).stage === 'Basic')) {
      s += 130;
    }
    if (def.name === 'Fezandipiti ex' && p.koLastOpponentTurn && onBoardByName('Fezandipiti ex') === 0 && !p.usedGlobalAbilityTags.includes('flip-the-script')) {
      s += 185; // Instant Draw 3!
    }
    if (
      def.name === 'Meowth ex' &&
      !p.playedSupporterThisTurn &&
      state.turn > 1 &&
      !p.hand.some(c => getCard(c.cardId).trainerSubtype === 'Supporter') &&
      !p.usedGlobalAbilityTags.includes('last-ditch') &&
      purpose !== 'poffin' &&
      purpose !== 'precious-trolley' &&
      purpose !== 'call-for-family'
    ) {
      s += 145; // Fetches Supporter when played from hand!
    }
    if (def.name === 'Munkidori' && onBoardByName('Munkidori') === 0 && (plan.combos.hasPhantomDive || plan.combos.hasHungryJaws)) {
      s += 70;
    }
    if (def.name === 'Teal Mask Ogerpon ex' && lineCount < 2 && (plan.combos.hasWildGrowth || plan.combos.hasSolarTransfer || plan.combos.hasAreaZero)) {
      s += 105;
    }
    if (def.name === "Ethan's Ho-Oh ex" && plan.combos.hasStormEmerald && lineCount < 2) {
      s += 110;
    }
    if (def.name === 'Duskull' && plan.combos.hasCursedBlast && lineCount < 2) {
      s += 75;
    }
    if (def.name === 'Victini' && plan.combos.hasBuddyBlast && lineCount < 2) {
      s += 75;
    }
    if (def.name === 'Dreepy' && plan.combos.hasBuddyBlast && lineCount < 2) {
      s += 70; // Drakloak draw engine in Ethan's Typhlosion
    }
    if (def.name === 'Regigigas' && query.getAllPokemon(state, oppSeat).some(m => getCard(m.cardId).tags.includes('tera')) && lineCount === 0) {
      s += 130;
    }
    if (def.name === "Lillie's Clefairy ex" && query.getAllPokemon(state, oppSeat).some(m => getCard(m.cardId).energyType === 'Dragon') && lineCount === 0) {
      s += 140;
    }

    // If we already hold this Basic in hand (and search is to hand, not bench), reduce priority
    if (
      handCardIds.has(card.cardId) &&
      purpose !== 'poffin' &&
      purpose !== 'precious-trolley' &&
      purpose !== 'call-for-family' &&
      purpose !== 'telepathic-psychic'
    ) {
      s -= 45;
    }
    if (lineCount >= mp.idealBoardCopies && mp.idealBoardCopies > 0) s -= 65;
    s -= dupPicked * 55;
    return s;
  }

  // --- ENERGY ---
  if (def.supertype === 'Energy') {
    // Score based on our best target Pokémon in play!
    let bestAttach = -50;
    for (const m of myMons) {
      const sc = scoreEnergyAttachment(state, seat, plan, card, m, p.active?.uid === m.uid);
      if (sc > bestAttach) bestAttach = sc;
    }
    // Check if we already have this energy type in hand
    const alreadyInHand = p.hand.filter(c => c.cardId === card.cardId).length;
    let s = 45 + bestAttach * 0.55 - alreadyInHand * 25 - dupPicked * 35;
    // Ignition Energy is awesome to fetch via Hilda / Colress when we have an evolved attacker!
    if (def.specialEnergyId === 'ignition-energy' && myMons.some(m => getCard(m.cardId).stage !== 'Basic')) {
      s += 75;
    }
    if (def.specialEnergyId === 'neo-upper-energy' && myMons.some(m => getCard(m.cardId).stage === 'Stage2')) {
      s += 95;
    }
    if (def.specialEnergyId === 'telepathic-psychic-energy' && query.hasOpenBenchSlot(state, seat)) {
      s += 80;
    }
    return s;
  }

  // --- TRAINERS ---
  const eff = def.trainerEffectId || '';
  let s = 40;
  if (eff === 'precious-trolley' && myMons.length <= 2) s += 210;
  else if (eff === 'buddy-buddy-poffin' && myMons.length <= 3) s += 145;
  else if (eff === 'rare-candy') {
    const canCandy = myMons.some(m => {
      const md = getCard(m.cardId);
      if (md.stage !== 'Basic' || m.playedTurn >= state.turn) return false;
      return p.hand.some(hc => {
        const hd = getCard(hc.cardId);
        return hd.stage === 'Stage2' && query.isStage2OfBasic(hd, md.name);
      });
    });
    s += canCandy ? 215 : 80;
  } else if (eff === 'ultra-ball' || eff === 'poke-pad' || eff === 'fighting-gong' || eff === 'tera-orb' || eff === 'bug-catching-set') {
    s += 110;
  } else if (eff === 'ethans-adventure') {
    s += 175; // Directly fuels Buddy Blast + fetches pieces!
  } else if (eff === 'lillies-determination') {
    s += p.hand.length <= 4 && p.deck.length >= 10 ? 155 : 55;
  } else if (eff === 'crispin' || eff === 'hilda' || eff === 'dawn' || eff === 'cyrano' || eff === 'brocks-scouting' || eff === 'team-rockets-petrel') {
    s += 130;
  } else if (eff === 'ciphermaniacs-codebreaking') {
    s += plan.combos.hasSeekInspiration ? 165 : 85;
  } else if (eff === 'bosss-orders' || eff === 'prime-catcher') {
    // Huge late-game finisher!
    const myPrizesLeft = p.prizes.filter(Boolean).length;
    s += myPrizesLeft <= 3 ? 165 : 95;
  } else if (eff === 'forest-of-vitality' && plan.combos.hasForestOfVitality) {
    s += query.getStadiumEffectId(state) !== 'forest-of-vitality' ? 165 : 20;
  } else if (eff === 'grand-tree' && plan.combos.hasGrandTree) {
    s += query.getStadiumEffectId(state) !== 'grand-tree' ? 175 : 20;
  } else if (eff === 'academy-at-night' && plan.combos.hasSeekInspiration) {
    s += query.getStadiumEffectId(state) !== 'academy-at-night' ? 170 : 20;
  } else if (eff === 'area-zero-underdepths' && plan.combos.hasAreaZero) {
    s += query.getStadiumEffectId(state) !== 'area-zero-underdepths' ? 150 : 20;
  } else if (eff === 'ns-castle' && plan.combos.hasNightJoker) {
    s += query.getStadiumEffectId(state) !== 'ns-castle' ? 140 : 20;
  } else if (eff === 'cynthias-power-weight' || eff === 'binding-mochi' || eff === 'brave-bangle' || eff === 'heros-cape' || eff === 'air-balloon' || eff === 'powerglass') {
    s += 110;
  } else if (eff === 'energy-switch' || eff === 'ns-pp-up' || eff === 'wondrous-patch' || eff === 'night-stretcher' || eff === 'switch') {
    s += 105;
  } else if (eff === 'secret-box' || eff === 'unfair-stamp') {
    s += 135;
  }

  if (handNames.has(def.name)) s -= 40;
  s -= dupPicked * 70;
  return s;
}

/**
 * Score how valuable it is to KEEP a card in hand (higher = DO NOT DISCARD!).
 * Used for Ultra Ball, Secret Box, Trade, Iris, Gwynn, Lunar Cycle discard costs.
 */
function scoreKeepInHand(state: GameState, seat: Seat, plan: DeckPlan, card: CardInstance): number {
  const def = getCard(card.cardId);
  const p = state.players[seat];
  const myMons = query.getAllPokemon(state, seat);
  const dupCount = p.hand.filter(c => getCard(c.cardId).name === def.name).length;

  if (def.supertype === 'Pokemon') {
    const mp = getPokemonPlan(plan, card.cardId);
    if (mp.role === 'combo-fodder') {
      // Keep 1 fodder in hand if we have Academy at Night; duplicates are safe to discard
      const hasAcademy =
        query.getStadiumEffectId(state) === 'academy-at-night' ||
        p.hand.some(c => getCard(c.cardId).trainerEffectId === 'academy-at-night');
      const fodderInHand = p.hand.filter(c => plan.seekFodderIds.includes(c.cardId)).length;
      return hasAcademy && fodderInHand === 1 ? 120 : 15;
    }
    if (mp.role === 'primary-carry') {
      const canEvolveSoon =
        def.stage === 'Basic' ||
        myMons.some(m => getCard(m.cardId).name === def.evolvesFrom || (def.stage === 'Stage2' && query.isStage2OfBasic(def, getCard(m.cardId).name)));
      return (canEvolveSoon ? 185 : 115) - (dupCount > 1 ? 45 : 0);
    }
    if (mp.role === 'carry-pre-evo') {
      const lineCount = countLineOnBoard(state, seat, plan, card.cardId);
      if (def.stage === 'Stage1' && myMons.some(m => getCard(m.cardId).name === def.evolvesFrom)) return 165;
      if (def.stage === 'Basic' && lineCount >= mp.idealBoardCopies) return 22;
      return 115 - (dupCount > 1 ? 35 : 0);
    }
    if (mp.role === 'opener-pivot') {
      return state.turn <= 2 ? 75 : 18;
    }
    // Bench engines: discardable if we already have enough in play!
    const onBoard = myMons.filter(m => getCard(m.cardId).name === def.name).length;
    if (def.name === "N's Zekrom" && plan.combos.hasNightJoker && onBoard === 0 && dupCount === 1) return 195;
    if (onBoard >= mp.idealBoardCopies) return 15;
    return 65 - (dupCount > 1 ? 30 : 0);
  }

  if (def.supertype === 'Energy') {
    // In N's Zoroark ex, discarding 1 Darkness Energy fuels N's PP Up!
    if (plan.combos.hasNightJoker && def.energySubtype === 'Basic' && def.provides === 'Darkness') {
      const hasPpUp = p.hand.some(c => getCard(c.cardId).trainerEffectId === 'ns-pp-up');
      const discDark = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Darkness').length;
      if (hasPpUp && discDark === 0) return 10; // WANT 1 Darkness in discard!
    }
    // In Mega Lucario ex, discarding 1 Fighting Energy fuels Aura Jab!
    if (plan.combos.hasAuraJab && def.energySubtype === 'Basic' && def.provides === 'Fighting') {
      const discFight = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fighting').length;
      if (discFight < 2 && dupCount >= 2) return 18;
    }
    // In Slowking Toolbox, discarding 1 Basic Psychic fuels Wondrous Patch!
    if (def.energySubtype === 'Basic' && def.provides === 'Psychic' && p.hand.some(c => getCard(c.cardId).trainerEffectId === 'wondrous-patch')) {
      const discPsy = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Psychic').length;
      if (discPsy === 0 && dupCount >= 2) return 15;
    }
    if (def.specialEnergyId === 'neo-upper-energy' || def.specialEnergyId === 'boomerang-energy' || def.specialEnergyId === 'telepathic-psychic-energy') {
      return 145;
    }
    // Keep energy we actually need to attach this turn!
    const energyInHand = p.hand.filter(c => getCard(c.cardId).supertype === 'Energy').length;
    if (!p.attachedEnergyThisTurn && energyInHand === 1) return 130;
    return Math.max(25, 95 - energyInHand * 20);
  }

  // Trainers
  const eff = def.trainerEffectId || '';
  if (eff === 'ethans-adventure' && plan.combos.hasBuddyBlast) {
    // Discarding Ethan's Adventure boosts Buddy Blast by +60! Cheap to discard if we already played Supporter or have 2+
    if (p.playedSupporterThisTurn || dupCount >= 2) return 12;
    return 150;
  }
  if (eff === 'rare-candy') return 160 - (dupCount > 1 ? 45 : 0);
  if (eff === 'bosss-orders' || eff === 'prime-catcher') return 135 - (dupCount > 1 ? 45 : 0);
  if (eff === 'lillies-determination' || eff === 'crispin' || eff === 'hilda' || eff === 'dawn' || eff === 'ciphermaniacs-codebreaking') {
    return (p.playedSupporterThisTurn ? 85 : 130) - (dupCount > 1 ? 50 : 0);
  }
  if (eff === 'buddy-buddy-poffin' && myMons.length >= 4) return 15;
  if (eff === 'precious-trolley' && myMons.length >= 4) return 15;
  if (def.trainerSubtype === 'Stadium' && query.getStadiumEffectId(state) === eff) return 12;
  if (def.trainerSubtype === 'Supporter' && p.playedSupporterThisTurn) return 55 - (dupCount > 1 ? 30 : 0);

  return 75 - (dupCount > 1 ? 30 : 0);
}

/**
 * Evaluate which opponent Benched Pokémon is the best gust target for Boss's Orders / Prime Catcher / Hariyama!
 */
export function pickBestGustTarget(
  state: GameState,
  seat: Seat,
  validUids: string[]
): { uid: string; score: number; canKO: boolean; prizes: number } {
  const oppSeat = query.otherSeat(seat);
  const p = state.players[seat];
  const myMons = query.getAllPokemon(state, seat);

  // Determine our best attacker this turn (Active, or ready Bench carry if we can switch)
  const attacker = p.active;
  let best = { uid: validUids[0], score: -Infinity, canKO: false, prizes: 0 };

  for (const uid of validUids) {
    const loc = query.findPokemon(state, uid);
    if (!loc) continue;
    const target = loc.pokemon;
    const tDef = getCard(target.cardId);
    const tPlan = getPokemonPlan(getDeckPlan(state, oppSeat), target.cardId);

    // Check attack outcome from our Active (or best ready Pokémon if Active has no attack)
    let atkOut = attacker ? bestPayableAttack(state, seat, attacker, target) : null;
    if (!atkOut || atkOut.totalDamage < 60) {
      for (const m of myMons) {
        const sub = bestPayableAttack(state, seat, m, target);
        if (sub && (!atkOut || sub.score > atkOut.score)) atkOut = sub;
      }
    }

    let sc = 0;
    let canKO = false;
    let prizes = 0;
    if (atkOut) {
      sc += atkOut.score;
      canKO = atkOut.isActiveKO;
      prizes = atkOut.prizesGained;
    }

    // Bonus for eliminating opponent's charged primary carry or bench engine!
    const energyUnits = query.countTotalEnergyUnits(state, oppSeat, target);
    if (canKO) {
      sc += 300 + (tPlan.role === 'primary-carry' ? 140 : 0) + energyUnits * 45;
    } else {
      // If we can't KO, favor targeting a key charged carry to soften it, OR trapping a high-retreat 0-energy bench-engine
      if (tPlan.role === 'primary-carry' && energyUnits > 0) sc += 80 + energyUnits * 25;
      else if (energyUnits === 0 && query.effectiveRetreatCost(state, oppSeat, target) >= 2 && tPlan.role === 'bench-engine') {
        sc += 65;
      }
    }
    if (tDef.ruleBox === 'mega-ex' && canKO) sc += 200;
    else if (tDef.ruleBox === 'ex' && canKO) sc += 100;

    if (sc > best.score) {
      best = { uid, score: sc, canKO, prizes };
    }
  }
  return best;
}

/**
 * Find the single best beneficial Basic Energy transfer `(fromUid, energyUid, toUid)` for
 * `Energy Switch` or `Solar Transfer`. Returns null if no transfer strictly improves our target carry!
 * Shared by both `decider.ts` (whether to activate/play) and `pending.ts` (picking donor/card/recipient)
 * so the AI NEVER ping-pongs energy between two Pokémon.
 */
export function findBestEnergyTransfer(
  state: GameState,
  seat: Seat,
  grassOnly: boolean
): { fromUid: string; energyUid: string; toUid: string; score: number } | null {
  const plan = getDeckPlan(state, seat);
  const p = state.players[seat];
  const oppActive = state.players[query.otherSeat(seat)].active;
  const myMons = query.getAllPokemon(state, seat);
  if (myMons.length < 2) return null;

  // Step 1: Identify our single best RECIPIENT carry that genuinely needs energy!
  let bestPair: { fromUid: string; energyUid: string; toUid: string; score: number } | null = null;

  for (const donor of myMons) {
    const donorIsAct = p.active?.uid === donor.uid;
    const donorPlan = getPokemonPlan(plan, donor.cardId);
    const donorDeficit = computeEnergyDeficit(state, seat, donor, donorPlan.targetCost, donorPlan.idealEnergyUnits);
    const donorCanAtkNow = bestPayableAttack(state, seat, donor, oppActive) !== null;

    // Filter eligible Basic Energy cards on donor
    const movable = donor.energy.filter(e => {
      const ed = getCard(e.cardId);
      if (ed.energySubtype !== 'Basic') return false;
      if (grassOnly && ed.provides !== 'Grass') return false;
      return true;
    });
    if (movable.length === 0) continue;

    // Never strip needed energy from an Active carry that is already ready to swing (unless it has excess past its cost)
    const donorExcess = donorDeficit.currentUnits - donorPlan.targetCost.length;
    if (donorIsAct && donorCanAtkNow && donorExcess <= 0) continue;

    for (const eCard of movable) {
      for (const recipient of myMons) {
        if (recipient.uid === donor.uid) continue;
        const recIsAct = p.active?.uid === recipient.uid;
        const recPlan = getPokemonPlan(plan, recipient.cardId);

        // Only transfer TO a real carry / secondary attacker (never onto bench-engines / fodder!)
        if (recPlan.role !== 'primary-carry' && recPlan.role !== 'carry-pre-evo' && recPlan.role !== 'secondary-attacker') {
          continue;
        }
        const recDeficit = computeEnergyDeficit(state, seat, recipient, recPlan.targetCost, recPlan.idealEnergyUnits);
        // Recipient must actually NEED energy toward its attack cost (or overcharge threshold like 5M Excadrill / 4G Venusaur)
        if (recDeficit.missingForCost <= 0 && recDeficit.missingToIdeal <= 0) continue;

        // Avoid ping-pong: never pull from a higher-or-equal priority carry that ALSO needs energy,
        // UNLESS recipient is Active (or strictly closer to attacking this turn) and donor is on Bench!
        const donorNeedsEnergy =
          (donorPlan.role === 'primary-carry' || donorPlan.role === 'carry-pre-evo') &&
          donorDeficit.missingForCost > 0;
        if (donorNeedsEnergy) {
          // Only allow pulling from a needy Benched carry if recipient is Active and this completes/fuels Active's attack!
          const recBecomesReady = recDeficit.missingForCost <= 1;
          if (!recIsAct || !recBecomesReady) continue;
        }

        const recScore = scoreEnergyAttachment(state, seat, plan, eCard, recipient, recIsAct);
        if (recScore < 70) continue;

        let pairScore = recScore;
        if (recIsAct) pairScore += 85; // Charging the Active attacker right now is #1!
        if (!donorIsAct) pairScore += 45;
        if (donorPlan.role === 'bench-engine' || donorPlan.role === 'opener-pivot') pairScore += 75;
        if (getCard(donor.cardId).name === "Ethan's Ho-Oh ex" && !donorIsAct) pairScore += 90;
        if (getCard(donor.cardId).name === 'Teal Mask Ogerpon ex' && !donorIsAct && grassOnly) pairScore += 85;
        if (donorExcess > 0) pairScore += donorExcess * 35;
        // Don't pull from Mega Venusaur ex onto a Benched mon; DO pull onto Active or Mega Venusaur ex!
        if (getCard(donor.cardId).name === 'Mega Venusaur ex' && !recIsAct) pairScore -= 180;
        if (getCard(recipient.cardId).name === 'Mega Venusaur ex') pairScore += 55;

        if (!bestPair || pairScore > bestPair.score) {
          bestPair = { fromUid: donor.uid, energyUid: eCard.uid, toUid: recipient.uid, score: pairScore };
        }
      }
    }
  }

  return bestPair && bestPair.score >= 120 ? bestPair : null;
}

/**
 * Evaluate the best Active Pokémon among a set of our Benched Pokémon (`validUids`).
 */
export function pickBestSelfSwitchTarget(
  state: GameState,
  seat: Seat,
  validUids: string[],
  opts: { isPoisoningSwitch?: boolean; isAfterKO?: boolean } = {}
): { uid: string; score: number } {
  const plan = getDeckPlan(state, seat);
  const oppSeat = query.otherSeat(seat);
  const oppActive = state.players[oppSeat].active;
  const p = state.players[seat];

  let bestUid = validUids[0];
  let bestScore = -Infinity;

  for (const uid of validUids) {
    const loc = query.findPokemon(state, uid);
    if (!loc) continue;
    const mon = loc.pokemon;
    const def = getCard(mon.cardId);
    const mp = getPokemonPlan(plan, mon.cardId);

    let sc = 0;

    // 1. Can this Pokémon attack strongly RIGHT NOW?
    const atkOut = bestPayableAttack(state, seat, mon, oppActive);
    if (atkOut && atkOut.score > 20) {
      sc += 180 + atkOut.score * 0.9;
      // Binding Mochi synergy with Pecharunt ex Subjugating Chains!
      if (opts.isPoisoningSwitch && query.getActiveToolId(state, mon) === 'binding-mochi' && atkOut.activeDamage > 0) {
        sc += 110;
      }
    }

    // 2. Can this Pokémon become ready to attack with 1 hand energy attachment (if we haven't attached yet and it's our turn)?
    const isOurTurnOrAboutToBe = opts.isAfterKO || state.activeSeat === seat;
    if (!atkOut && isOurTurnOrAboutToBe && (!p.attachedEnergyThisTurn || opts.isAfterKO)) {
      const defc = computeEnergyDeficit(state, seat, mon, mp.targetCost, mp.idealEnergyUnits);
      if (defc.missingForCost === 1 && mp.role === 'primary-carry') {
        const hasMatchingHandEnergy = p.hand.some(c => {
          const ed = getCard(c.cardId);
          if (ed.supertype !== 'Energy') return false;
          return scoreEnergyAttachment(state, seat, plan, c, mon, true) > 100;
        });
        if (hasMatchingHandEnergy) sc += 140 + mp.carryScore;
      }
    }

    // 3. Active-only draw/opener abilities (Mega Kangaskhan Run Errand, Tatsugiri Attract Customers, Budew)
    if (mp.prefersActiveEarly && !atkOut) {
      sc += 95;
      if (def.name === 'Mega Kangaskhan ex' && !mon.abilitiesUsedThisTurn.includes('run-errand') && p.deck.length >= 6) {
        sc += 75;
      }
      if (def.name === 'Tatsugiri' && !mon.abilitiesUsedThisTurn.includes('attract-customers') && !p.playedSupporterThisTurn) {
        sc += 65;
      }
    }

    // 4. Retreat mobility (huge when promoting a temporary pivot after KO!)
    const rc = query.effectiveRetreatCost(state, seat, mon);
    sc -= rc * 24;
    if (rc === 0 && !atkOut) sc += 75;

    // 5. Avoid trapping bench-engines or combo-fodder Active!
    if (mp.role === 'combo-fodder') sc -= 250;
    if (mp.role === 'bench-engine' && (!atkOut || atkOut.totalDamage < 120)) {
      sc -= 120;
      // Don't feed a 2-prize bench engine (Fezandipiti, Meowth, Latias) if we have a 1-prize pivot!
      if (query.hasRuleBox(def)) sc -= 65;
    }

    // 6. Avoid feeding an unready carry-pre-evo with energy into a lethal opponent if we have a pivot!
    if (mp.role === 'carry-pre-evo' && !atkOut) {
      const units = query.countTotalEnergyUnits(state, seat, mon);
      sc -= 35 + units * 25;
    }

    // 7. Remaining HP survivability
    const remHp = Math.max(0, query.effectiveMaxHp(state, seat, mon) - mon.damage);
    sc += remHp * 0.15;

    if (sc > bestScore) {
      bestScore = sc;
      bestUid = uid;
    }
  }
  return { uid: bestUid, score: bestScore };
}

/**
 * Main goal-driven pending decision solver!
 * Constructs exact optimal legal actions directly from `state.pending` (NOT truncated by legalActions' 24-combo cap!).
 */
export function solvePendingDecision(
  state: GameState,
  seat: Seat,
  actions: PlayerAction[],
  difficulty: Difficulty
): { action: PlayerAction; score: number; fallback: boolean } {
  const pend: PendingDecision = state.pending!;
  const plan = getDeckPlan(state, seat);
  const p = state.players[seat];
  const oppSeat = query.otherSeat(seat);

  // Easy difficulty: still avoid illegal moves, use simplified choices
  if (difficulty === 'easy') {
    if (pend.kind === 'MULLIGAN_REVEAL') return { action: actions[0], score: 0, fallback: false };
    if (pend.kind === 'CHOOSE_PRIZE') return { action: actions[0], score: 0, fallback: false };
    if (pend.kind === 'SETUP_BENCH') {
      const toggle = actions.find(a => a.type === 'SETUP_TOGGLE_BENCH' && !pend.selectedUids.includes(a.cardUid));
      if (toggle && pend.selectedUids.length < 3) return { action: toggle, score: 5, fallback: false };
      return { action: actions.find(a => a.type === 'SETUP_CONFIRM_BENCH') || actions[0], score: 0, fallback: false };
    }
    const idx = Math.abs(state.seed + state.turn * 17 + state.actionHistory.length * 7) % actions.length;
    return { action: actions[idx], score: 0, fallback: false };
  }

  // --- 1. SETUP ACTIVE ---
  if (pend.kind === 'SETUP_ACTIVE') {
    const hasLunatone = p.hand.some(c => getCard(c.cardId).name === 'Lunatone');
    let bestUid = pend.candidateUids[0];
    let bestVal = -Infinity;

    for (const uid of pend.candidateUids) {
      const card = p.hand.find(c => c.uid === uid);
      if (!card) continue;
      const def = getCard(card.cardId);
      const mp = getPokemonPlan(plan, card.cardId);
      let v = 0;

      if (mp.role === 'combo-fodder') v -= 300;
      else if (mp.prefersActiveEarly) {
        v += 160;
        if (def.name === 'Budew' || def.name === 'Mega Kangaskhan ex' || def.name === 'Tatsugiri') v += 45;
        if (def.name === 'Solrock' && hasLunatone) v += 55;
      } else if (mp.role === 'opener-pivot') {
        v += 110;
      } else if (mp.role === 'primary-carry') {
        // Basic primary carry (e.g. Raging Bolt, Teal Mask Ogerpon, Mega Rayquaza)
        v += mp.holdInSetup ? 40 : 85;
      } else if (mp.role === 'carry-pre-evo') {
        // Prefer starting a 1-prize carry pre-evo over a 2-prize bench engine,
        // slightly behind dedicated openers so carries can charge safely on bench
        v += 60;
      } else if (mp.role === 'secondary-attacker') {
        v += mp.holdInSetup ? 20 : 50;
      } else {
        // Bench engines (Meowth ex, Fezandipiti ex, Latias ex, N's Zekrom, Duskull, Roselia, etc.)
        v -= query.hasRuleBox(def) ? 130 : 40;
        if (def.name === "N's Zekrom") v -= 110;
        if (mp.holdInSetup) v -= 80;
      }

      v += (def.hp || 60) * 0.12 - (def.retreatCost ?? 1) * 18;
      if (v > bestVal) {
        bestVal = v;
        bestUid = uid;
      }
    }
    return { action: { type: 'SETUP_SELECT_ACTIVE', seat, cardUid: bestUid }, score: bestVal, fallback: false };
  }

  // --- 2. SETUP BENCH ---
  if (pend.kind === 'SETUP_BENCH') {
    // Bench useful Basics, but HOLD `holdInSetup` cards (Meowth ex, Mega Rayquaza ex, Iron Leaves ex, Chien-Pao)
    // and NEVER bench `combo-fodder` (Kyurem, Zeraora)!
    if (pend.selectedUids.length < pend.maxCount) {
      const selectedNames = pend.selectedUids
        .map(uid => p.hand.find(c => c.uid === uid))
        .filter((c): c is CardInstance => Boolean(c))
        .map(c => getCard(c.cardId).name);
      const activeName = p.active ? getCard(p.active.cardId).name : '';

      let bestToggle: string | null = null;
      let bestVal = 0;

      for (const uid of pend.candidateUids) {
        if (pend.selectedUids.includes(uid)) continue;
        const card = p.hand.find(c => c.uid === uid);
        if (!card) continue;
        const def = getCard(card.cardId);
        const mp = getPokemonPlan(plan, card.cardId);

        if (mp.role === 'combo-fodder') continue;
        if (mp.holdInSetup) continue; // Keep in hand so Turn 1 on-bench-from-hand ability fires!

        const alreadyOut = (activeName === def.name ? 1 : 0) + selectedNames.filter(n => n === def.name).length;
        if (alreadyOut >= Math.max(1, mp.idealBoardCopies) && pend.selectedUids.length >= 2) continue;
        // Don't bench Fezandipiti ex on Turn 0 (gives opponent an easy 2-prize Boss target before any KO!)
        if (def.name === 'Fezandipiti ex' && pend.selectedUids.length >= 1) continue;

        let v = 30;
        if (mp.role === 'carry-pre-evo' || mp.role === 'primary-carry') v += 100;
        else if (def.name === "N's Zekrom" && plan.combos.hasNightJoker) v += 130;
        else if (def.name === 'Beldum' || def.name === 'Toxel' || def.name === 'Chikorita' || def.name === "Cynthia's Roselia" || def.name === 'Lunatone' || def.name === 'Latias ex' || def.name === 'Genesect ex') {
          v += 95;
        } else if (mp.role === 'secondary-attacker') v += 70;
        else if (mp.role === 'bench-engine') v += 45;

        if (v > bestVal) {
          bestVal = v;
          bestToggle = uid;
        }
      }

      if (bestToggle) {
        return { action: { type: 'SETUP_TOGGLE_BENCH', seat, cardUid: bestToggle }, score: bestVal, fallback: false };
      }
    }
    return { action: { type: 'SETUP_CONFIRM_BENCH', seat }, score: 0, fallback: false };
  }

  // --- 3. MULLIGAN & PRIZES ---
  if (pend.kind === 'MULLIGAN_REVEAL') {
    return { action: { type: 'MULLIGAN_ACK', seat }, score: 0, fallback: false };
  }
  if (pend.kind === 'MULLIGAN_DRAW') {
    const cap = plan.combos.hasHandSizeScaling ? pend.maxDraw : Math.min(pend.maxDraw, 4);
    return { action: { type: 'MULLIGAN_DRAW', seat, count: cap }, score: 20, fallback: false };
  }
  if (pend.kind === 'CHOOSE_PRIZE') {
    const count = Math.min(pend.count, pend.availableIndices.length);
    return {
      action: { type: 'CHOOSE_PRIZE', seat, indices: pend.availableIndices.slice(0, count) },
      score: 0,
      fallback: false,
    };
  }

  // --- 4. CHOOSE NEW ACTIVE ---
  if (pend.kind === 'CHOOSE_NEW_ACTIVE') {
    const pick = pickBestSelfSwitchTarget(state, seat, pend.validBenchUids, { isAfterKO: true });
    return {
      action: { type: 'CHOOSE_TARGET', seat, targetUids: [pick.uid] },
      score: pick.score,
      fallback: false,
    };
  }

  // --- 5. DISTRIBUTE COUNTERS (Phantom Dive 6 damage counters!) ---
  if (pend.kind === 'DISTRIBUTE_COUNTERS') {
    const tSeat = pend.targetSeat;
    const targets = pend.validTargetUids
      .map(uid => {
        const loc = query.findPokemon(state, uid);
        if (!loc) return null;
        const mon = loc.pokemon;
        const def = getCard(mon.cardId);
        const remHp = Math.max(10, query.effectiveMaxHp(state, tSeat, mon) - mon.damage);
        const countersToKO = Math.ceil(remHp / 10);
        const prizes = def.prizes || 1;
        const tPlan = getPokemonPlan(getDeckPlan(state, tSeat), mon.cardId);
        const blocked = isProtectedFromAttackEffects(state, mon);
        return { uid, mon, remHp, countersToKO, prizes, carryScore: tPlan.carryScore, blocked };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const allocations: Record<string, number> = {};
    let left = pend.totalCounters;

    // Step A: Take as many Prize-efficient KOs as possible!
    const koCandidates = targets
      .filter(t => !t.blocked && t.countersToKO <= left)
      .sort((a, b) => b.prizes / b.countersToKO - a.prizes / a.countersToKO || a.countersToKO - b.countersToKO);

    for (const t of koCandidates) {
      if (left >= t.countersToKO) {
        allocations[t.uid] = t.countersToKO;
        left -= t.countersToKO;
      }
    }

    // Step B: Put remaining counters on the highest-priority un-KO'd target (put carries/ex into next-turn KO range!)
    if (left > 0) {
      const remaining = targets
        .filter(t => !allocations[t.uid])
        .sort((a, b) => {
          if (a.blocked !== b.blocked) return a.blocked ? 1 : -1;
          const aVal = a.prizes * 80 + a.carryScore - a.countersToKO * 4;
          const bVal = b.prizes * 80 + b.carryScore - b.countersToKO * 4;
          return bVal - aVal;
        });
      const sink = remaining[0] || targets[0];
      if (sink) {
        allocations[sink.uid] = (allocations[sink.uid] || 0) + left;
        left = 0;
      }
    }

    return {
      action: { type: 'ALLOCATE_COUNTERS', seat, allocations },
      score: 100,
      fallback: false,
    };
  }

  // --- 6. PICK CARDS (Searches, Discards, Top-Deck Stacking, Energy Selection) ---
  if (pend.kind === 'PICK_CARDS') {
    const validCards = pend.validUids
      .map(uid => pend.cards.find(c => c.uid === uid))
      .filter((c): c is CardInstance => Boolean(c));

    if (validCards.length === 0 || pend.max === 0) {
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: [] }, score: 0, fallback: false };
    }

    // 6a. Academy at Night: place best Seek Inspiration fodder on top of deck!
    if (pend.purpose === 'academy-top-deck') {
      if (plan.combos.hasSeekInspiration) {
        const fodderPick = pickBestSeekFodderCard(state, seat, validCards);
        if (fodderPick) {
          return { action: { type: 'CHOOSE_CARDS', seat, cardUids: [fodderPick.card.uid] }, score: fodderPick.score, fallback: false };
        }
      }
      // Fallback: place least-needed card on top
      const sorted = [...validCards].sort((a, b) => scoreKeepInHand(state, seat, plan, a) - scoreKeepInHand(state, seat, plan, b));
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: [sorted[0].uid] }, score: 0, fallback: false };
    }

    // 6b. Ciphermaniac's Codebreaking: stack top 2 cards of deck!
    if (pend.purpose === 'cipher-pick') {
      const picked: CardInstance[] = [];
      // If Slowking Seek Inspiration is playable, slot #0 MUST be our best Seek Inspiration fodder!
      if (plan.combos.hasSeekInspiration) {
        const hasSlowking = query.getAllPokemon(state, seat).some(m => getCard(m.cardId).name === 'Slowking');
        if (hasSlowking) {
          const fodderPick = pickBestSeekFodderCard(state, seat, validCards);
          if (fodderPick) picked.push(fodderPick.card);
        }
      }
      while (picked.length < Math.min(pend.max, validCards.length)) {
        const pickedUids = new Set(picked.map(c => c.uid));
        const pickedIds = picked.map(c => c.cardId);
        let bestCard: CardInstance | null = null;
        let bestSc = -Infinity;
        for (const c of validCards) {
          if (pickedUids.has(c.uid)) continue;
          const sc = scoreCardNeed(state, seat, plan, c, 'cipher', pickedIds);
          if (sc > bestSc) {
            bestSc = sc;
            bestCard = c;
          }
        }
        if (!bestCard) break;
        picked.push(bestCard);
      }
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: picked.map(c => c.uid) }, score: 150, fallback: false };
    }

    // 6c. Crispin step 1 & step 2: pick exact 2 missing energy types for our top carry!
    if (pend.purpose === 'crispin-1' || pend.purpose === 'crispin-2') {
      const myMons = query.getAllPokemon(state, seat);
      // Find our top priority multi-type carry in play (Dragapult ex, Mega Rayquaza ex, Raging Bolt ex, etc.)
      let bestCard = validCards[0];
      let bestSc = -Infinity;
      for (const c of validCards) {
        let topMonSc = -Infinity;
        for (const m of myMons) {
          const sc = scoreEnergyAttachment(state, seat, plan, c, m, p.active?.uid === m.uid);
          if (sc > topMonSc) topMonSc = sc;
        }
        // On crispin-1 (goes to hand), slightly prefer a type we do NOT already hold in hand if 2 types are needed
        const ed = getCard(c.cardId);
        const alreadyInHand = p.hand.some(hc => hc.cardId === c.cardId);
        let sc = topMonSc;
        if (pend.purpose === 'crispin-1' && alreadyInHand) sc -= 35;
        if (pend.purpose === 'crispin-1' && !p.attachedEnergyThisTurn && !alreadyInHand) sc += 20;
        // Ensure a second distinct Basic Energy type exists in deck when picking crispin-1!
        if (pend.purpose === 'crispin-1' && ed.provides) {
          const hasOtherType = validCards.some(vc => getCard(vc.cardId).provides !== ed.provides);
          if (hasOtherType) sc += 15;
        }
        if (sc > bestSc) {
          bestSc = sc;
          bestCard = c;
        }
      }
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: [bestCard.uid] }, score: bestSc, fallback: false };
    }

    // 6d. Hand discard costs (Ultra Ball, Secret Box, Trade, Iris, Gwynn, Blowtorch, Lunar Cycle)
    if (
      pend.zone === 'hand' &&
      (pend.purpose.endsWith('-cost') || pend.purpose === 'gwynn-discard')
    ) {
      const sorted = [...validCards].sort(
        (a, b) => scoreKeepInHand(state, seat, plan, a) - scoreKeepInHand(state, seat, plan, b)
      );
      let count = pend.min;
      // For Gwynn (discard 1-2 non-ex Pokemon, draw 3 each): discard 2 if deck is healthy & 2nd card is cheap!
      if (pend.purpose === 'gwynn-discard' && pend.max >= 2 && p.deck.length >= 10) {
        if (scoreKeepInHand(state, seat, plan, sorted[1]) <= 95) count = 2;
      }
      const chosen = sorted.slice(0, Math.min(count, sorted.length));
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: chosen.map(c => c.uid) }, score: 10, fallback: false };
    }

    // 6e. Rare Candy Stage 2 selection from hand
    if (pend.purpose === 'rare-candy-evo') {
      let bestCard = validCards[0];
      let bestSc = -Infinity;
      for (const c of validCards) {
        const mp = getPokemonPlan(plan, c.cardId);
        let sc = mp.carryScore * 2 + (mp.role === 'primary-carry' ? 120 : 0);
        // Check if we have a Basic in play with energy already attached for this Stage 2
        const def = getCard(c.cardId);
        const matchingBasic = query.getAllPokemon(state, seat).find(
          m => query.canEvolveTarget(state, seat, def, m, true).ok
        );
        if (matchingBasic) sc += query.countTotalEnergyUnits(state, seat, matchingBasic) * 35;
        if (sc > bestSc) {
          bestSc = sc;
          bestCard = c;
        }
      }
      return { action: { type: 'CHOOSE_CARDS', seat, cardUids: [bestCard.uid] }, score: bestSc, fallback: false };
    }

    // 6f. Hand/Discard Energy Attachment picks (Teal Dance, Ripening Charge, Golden Flame, Aura Jab, Rosa, N's PP Up, Wondrous Patch, Glass Trumpet, Metal Maker)
    if (
      pend.purpose === 'teal-dance' ||
      pend.purpose === 'ripening-charge-card' ||
      pend.purpose === 'golden-flame-cards' ||
      pend.purpose === 'aura-jab' ||
      pend.purpose === 'rosa-energy' ||
      pend.purpose === 'ns-pp-up-energy' ||
      pend.purpose === 'wondrous-patch-e' ||
      pend.purpose === 'glass-trumpet-e' ||
      pend.purpose === 'metal-maker' ||
      pend.purpose === 'sinister-surge-card' ||
      pend.purpose === 'rulers-roar'
    ) {
      // Always take up to max energy cards, prioritizing the types most needed by our carries!
      const myMons = query.getAllPokemon(state, seat);
      const ranked = [...validCards].sort((a, b) => {
        const sa = Math.max(...myMons.map(m => scoreEnergyAttachment(state, seat, plan, a, m, p.active?.uid === m.uid)));
        const sb = Math.max(...myMons.map(m => scoreEnergyAttachment(state, seat, plan, b, m, p.active?.uid === m.uid)));
        return sb - sa;
      });
      const takeCount = Math.min(pend.max, ranked.length);
      return {
        action: { type: 'CHOOSE_CARDS', seat, cardUids: ranked.slice(0, takeCount).map(c => c.uid) },
        score: 90,
        fallback: false,
      };
    }

    // 6g. General Deck / Top-Deck / Discard Search (greedily pick up to `pend.max` best needed cards!)
    const picked: CardInstance[] = [];
    const pickedUids = new Set<string>();
    const myPrizesLeft = p.prizes.filter(Boolean).length;
    const minSafeDeck = Math.min(3, myPrizesLeft);
    // Avoid self-deck-out on optional deck searches (keep at least `minSafeDeck` cards in deck!)
    let targetCount = Math.min(pend.max, validCards.length);
    if (pend.zone === 'deck' && pend.min === 0 && p.deck.length <= minSafeDeck + targetCount) {
      targetCount = Math.max(0, Math.min(targetCount, p.deck.length - minSafeDeck));
    }

    for (let k = 0; k < targetCount; k++) {
      const pickedIds = picked.map(c => c.cardId);
      let bestCard: CardInstance | null = null;
      let bestSc = -Infinity;
      for (const c of validCards) {
        if (pickedUids.has(c.uid)) continue;
        const sc = scoreCardNeed(state, seat, plan, c, pend.purpose, pickedIds);
        if (sc > bestSc) {
          bestSc = sc;
          bestCard = c;
        }
      }
      if (!bestCard) break;
      // Stop adding optional cards (`k >= pend.min`) if the remaining cards are actively bad (like benching combo-fodder!)
      if (k >= pend.min && bestSc < -10) break;
      picked.push(bestCard);
      pickedUids.add(bestCard.uid);
    }

    return {
      action: { type: 'CHOOSE_CARDS', seat, cardUids: picked.map(c => c.uid) },
      score: 80,
      fallback: false,
    };
  }

  // --- 7. PICK POKEMON ---
  if (pend.kind === 'PICK_POKEMON') {
    const purpose = pend.purpose;

    // 7a. Gust opponent's Benched Pokémon (Boss's Orders, Prime Catcher, Hariyama Heave-Ho Catcher)
    if (purpose === 'boss-switch' || purpose === 'prime-catcher-opp' || purpose === 'heave-ho-target') {
      const pick = pickBestGustTarget(state, seat, pend.validUids);
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [pick.uid] }, score: pick.score, fallback: false };
    }

    // 7b. Switch OUR Active Pokémon (Switch, Kieran, AZ's Tranquility, Prime Catcher 2/2, Pecharunt Subjugating Chains, Teleport, Opp Forced Switch)
    if (
      purpose === 'switch-self' ||
      purpose === 'kieran-switch-target' ||
      purpose === 'az-switch' ||
      purpose === 'prime-catcher-self' ||
      purpose === 'subjugating-chains' ||
      purpose === 'teleport-switch' ||
      purpose === 'opp-forced-switch'
    ) {
      const pick = pickBestSelfSwitchTarget(state, seat, pend.validUids, {
        isPoisoningSwitch: purpose === 'subjugating-chains',
      });
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [pick.uid] }, score: pick.score, fallback: false };
    }

    // 7c. Energy attachment target (Crispin, Rosa, N's PP Up, Ripening Charge, Sinister Surge, Metal Maker, Aura Jab, Golden Flame, Wondrous Patch, Janine, Energy Switch / Solar Transfer dest)
    if (
      purpose === 'crispin-target' ||
      purpose === 'rosa-mon' ||
      purpose === 'ns-pp-up-mon' ||
      purpose === 'ripening-charge-mon' ||
      purpose === 'sinister-surge-mon' ||
      purpose === 'metal-maker-target' ||
      purpose === 'aura-jab-target' ||
      purpose === 'attach-queue-next' ||
      purpose === 'golden-flame-mon' ||
      purpose === 'wondrous-patch-mon' ||
      purpose === 'move-energy-dest' ||
      purpose === 'janine-targets'
    ) {
      // Determine representative energy card being attached
      let sampleCard: CardInstance | null = null;
      const cData = pend.continuation.data;
      if (Array.isArray(cData.cards) && cData.cards[0]) sampleCard = cData.cards[0] as CardInstance;
      else if (cData.current) sampleCard = cData.current as CardInstance;
      else if (cData.energyUid && cData.fromUid) {
        const fl = query.findPokemon(state, String(cData.fromUid));
        sampleCard = fl?.pokemon.energy.find(e => e.uid === String(cData.energyUid)) || null;
      }

      const scoredTargets = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const def = getCard(mon.cardId);
          const mp = getPokemonPlan(plan, mon.cardId);
          let sc = 0;

          if (sampleCard) {
            sc = scoreEnergyAttachment(state, seat, plan, sampleCard, mon, loc.isActive);
          } else {
            // Janine's Secret Art (attaches Darkness from deck)
            const fakeDark: CardInstance = { uid: 'tmp', cardId: 'MEE-15', owner: seat };
            sc = scoreEnergyAttachment(state, seat, plan, fakeDark, mon, loc.isActive);
            // Janine Poisons Active -> HUGE bonus if Active has Binding Mochi!
            if (loc.isActive && query.getActiveToolId(state, mon) === 'binding-mochi') sc += 95;
          }

          // Sinister Surge (Toxtricity): MASSIVE bonus for Mega Sharpedo ex / Carvanha with 0 damage (activates 270 Hungry Jaws!)
          if (purpose === 'sinister-surge-mon') {
            if (def.name === 'Mega Sharpedo ex' || def.name === 'Carvanha') {
              sc += mon.damage === 0 ? 320 : 140;
            }
            // Don't KO a 20-HP Pokémon with Sinister Surge!
            if (query.effectiveMaxHp(state, seat, mon) - mon.damage <= 20) sc -= 500;
          }

          // N's PP Up: NEVER attach to N's Zekrom! Always N's Zoroark ex / N's Zorua!
          if (purpose === 'ns-pp-up-mon' && def.name === "N's Zekrom") sc -= 400;

          // Ripening Charge: bonus for healing damaged Pokémon too
          if (purpose === 'ripening-charge-mon' && mon.damage > 0) sc += 25;

          // Golden Flame: prefer Benched Ethan's Ho-Oh ex (fuels Storm Emerald / Energy Switch)
          if (purpose === 'golden-flame-mon' && def.name === "Ethan's Ho-Oh ex") sc += 60;

          if (purpose === 'move-energy-dest' && pend.continuation.data.fromUid && pend.continuation.data.energyUid) {
            const grassOnly = getCard(pend.sourceCardId).name === 'Mega Venusaur ex';
            const planned = findBestEnergyTransfer(state, seat, grassOnly);
            if (planned && planned.toUid === uid) sc += 250;
          }

          // Bonus for carries when scoring tiebreak
          sc += mp.carryScore * 0.25;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);

      const takeCount = Math.min(pend.max, scoredTargets.length);
      const chosen = scoredTargets
        .filter((t, idx) => idx < pend.min || (idx < takeCount && t.sc > 0))
        .slice(0, takeCount)
        .map(t => t.uid);

      return {
        action: { type: 'CHOOSE_TARGET', seat, targetUids: chosen.length >= pend.min ? chosen : scoredTargets.slice(0, pend.min).map(t => t.uid) },
        score: scoredTargets[0]?.sc || 0,
        fallback: false,
      };
    }

    // 7d. Move energy FROM (Energy Switch, Solar Transfer)
    if (purpose === 'energy-switch-from' || purpose === 'solar-transfer-from') {
      const grassOnly = purpose === 'solar-transfer-from';
      const planned = findBestEnergyTransfer(state, seat, grassOnly);
      if (planned && pend.validUids.includes(planned.fromUid)) {
        return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [planned.fromUid] }, score: planned.score, fallback: false };
      }
      const oppActive = state.players[oppSeat].active;
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const mp = getPokemonPlan(plan, mon.cardId);
          const defc = computeEnergyDeficit(state, seat, mon, mp.targetCost, mp.idealEnergyUnits);
          let sc = 0;

          if (!loc.isActive) sc += 80;
          if (mp.role === 'bench-engine' || mp.role === 'opener-pivot') sc += 110;
          const excess = defc.currentUnits - mp.targetCost.length;
          if (excess > 0) sc += excess * 45;
          if (loc.isActive && bestPayableAttack(state, seat, mon, oppActive) !== null) sc -= 180;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);

      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }

    // 7e. Opponent snipe / multi-snipe / damage-counter attacks & abilities
    if (
      purpose === 'mirage-barrage' ||
      purpose === 'trifrost' ||
      purpose === 'thunder-raid' ||
      purpose === 'cruel-arrow' ||
      purpose === 'jetting-blow-bench' ||
      purpose === 'ghostly-blow-bench' ||
      purpose === 'cursed-blast-target' ||
      purpose === 'adrena-dest' ||
      purpose === 'torrential-pump-bench'
    ) {
      const isCounterEffect = purpose === 'ghostly-blow-bench' || purpose === 'cursed-blast-target' || purpose === 'adrena-dest';
      const battleCage = query.getStadiumEffectId(state) === 'battle-cage';
      const dmgAmt =
        purpose === 'mirage-barrage'
          ? 120
          : purpose === 'trifrost'
            ? 110
            : purpose === 'thunder-raid'
              ? 210
              : purpose === 'cruel-arrow'
                ? 100
                : purpose === 'torrential-pump-bench'
                  ? 120
                  : purpose === 'cursed-blast-target'
                    ? Number(pend.continuation.data.counters || 5) * 10
                    : purpose === 'adrena-dest'
                      ? Number(pend.continuation.data.maxMove || 3) * 10
                      : 50;

      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const def = getCard(mon.cardId);
          const tPlan = getPokemonPlan(getDeckPlan(state, oppSeat), mon.cardId);
          const remHp = Math.max(10, query.effectiveMaxHp(state, oppSeat, mon) - mon.damage);
          const prizes = def.prizes || 1;

          // Check immunities!
          if (!isCounterEffect && !loc.isActive && isBenchProtectedFromDamage(state, oppSeat, mon)) {
            return { uid, sc: -500 }; // Tera / Shaymin completely blocks attack damage on Bench!
          }
          if (isCounterEffect && !loc.isActive && battleCage) {
            return { uid, sc: -500 }; // Battle Cage blocks counters on Bench!
          }
          if (isCounterEffect && purpose !== 'adrena-dest' && purpose !== 'cursed-blast-target' && isProtectedFromAttackEffects(state, mon)) {
            return { uid, sc: -400 };
          }

          let sc = dmgAmt;
          if (dmgAmt >= remHp) {
            sc += 500 * prizes + tPlan.carryScore * 2 + query.countTotalEnergyUnits(state, oppSeat, mon) * 40;
          } else {
            // For Cursed Blast / Adrena-Brain: huge bonus if it puts opponent's Active into our Active's 1HKO range!
            if (loc.isActive && p.active) {
              const myAtk = bestPayableAttack(state, seat, p.active, mon);
              if (myAtk && myAtk.activeDamage < remHp && myAtk.activeDamage >= remHp - dmgAmt) {
                sc += 380 * prizes;
              }
            }
            sc += prizes * 60 + tPlan.carryScore + query.countTotalEnergyUnits(state, oppSeat, mon) * 25;
          }
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);

      const count = Math.min(pend.max, ranked.length);
      return {
        action: { type: 'CHOOSE_TARGET', seat, targetUids: ranked.slice(0, count).map(r => r.uid) },
        score: ranked[0]?.sc || 0,
        fallback: false,
      };
    }

    // 7f. Grand Tree / Rare Candy / Salvatore evolution target!
    if (purpose === 'grand-tree-basic' || purpose === 'rare-candy-mon' || purpose === 'salvatore-mon') {
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const def = getCard(mon.cardId);
          const mp = getPokemonPlan(plan, mon.cardId);
          let sc = mp.carryScore * 2 + query.countTotalEnergyUnits(state, seat, mon) * 45 + (loc.isActive ? 25 : 0);
          if (purpose === 'grand-tree-basic') {
            // Verify deck actually has a Stage 1 evolving from this Basic (and bonus if Stage 2 too!)
            const s1 = p.deck.find(c => {
              const cd = getCard(c.cardId);
              return cd.stage === 'Stage1' && cd.evolvesFrom === def.name;
            });
            if (!s1) sc -= 400;
            else {
              const s1Name = getCard(s1.cardId).name;
              const s2 = p.deck.find(c => {
                const cd = getCard(c.cardId);
                return cd.stage === 'Stage2' && cd.evolvesFrom === s1Name;
              });
              if (s2) sc += 150 + getPokemonPlan(plan, s2.cardId).carryScore;
            }
          }
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);

      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }

    // 7g. Adrena-Brain source (our damaged Pokémon to heal/move counters FROM)
    if (purpose === 'adrena-source') {
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const def = getCard(mon.cardId);
          let sc = Math.min(30, mon.damage) * 3;
          // CRITICAL Mega Sharpedo ex rule: don't strip the last 10-20 damage off Mega Sharpedo ex if it turns off Hungry Jaws!
          if (def.name === 'Mega Sharpedo ex' && mon.damage <= 20) sc -= 120;
          if (loc.isActive) sc += 25;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }

    // 7h. Crushing Hammer target (opponent Pokémon to discard energy from)
    if (purpose === 'crushing-hammer-mon') {
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const tPlan = getPokemonPlan(getDeckPlan(state, oppSeat), mon.cardId);
          let sc = (loc.isActive ? 100 : 40) + tPlan.carryScore + mon.energy.length * 20;
          if (mon.energy.some(e => getCard(e.cardId).energySubtype === 'Special')) sc += 50;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }

    // 7i. Wally / Scoop Up / Strange Timepiece
    if (purpose === 'wally-heal' || purpose === 'scoop-up') {
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const mon = loc.pokemon;
          const def = getCard(mon.cardId);
          const sc = mon.damage * 2 + (def.prizes || 1) * 60;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }
    if (purpose === 'timepiece-target') {
      // Devolve a Benched Alakazam/Kadabra (NEVER devolve our Active attacker unless no other choice!)
      const ranked = pend.validUids
        .map(uid => {
          const loc = query.findPokemon(state, uid);
          if (!loc) return { uid, sc: -999 };
          const def = getCard(loc.pokemon.cardId);
          let sc = loc.isActive ? -150 : 100;
          if (def.name === 'Alakazam') sc += 60; // re-evolving Alakazam next turn draws 3!
          else if (def.name === 'Kadabra') sc += 30;
          return { uid, sc };
        })
        .sort((a, b) => b.sc - a.sc);
      return { action: { type: 'CHOOSE_TARGET', seat, targetUids: [ranked[0].uid] }, score: ranked[0].sc, fallback: false };
    }

    return { action: { type: 'CHOOSE_TARGET', seat, targetUids: pend.validUids.slice(0, pend.min) }, score: 0, fallback: false };
  }

  // --- 8. PICK ENERGY ---
  if (pend.kind === 'PICK_ENERGY') {
    const loc = query.findPokemon(state, pend.pokemonUid);
    const mon = loc?.pokemon;
    const isOppTarget = pend.pokemonSeat !== seat;

    const scored = pend.validEnergyUids
      .map(euid => {
        const eCard = mon?.energy.find(e => e.uid === euid);
        const ed = eCard ? getCard(eCard.cardId) : null;
        let val = 10;
        if (ed?.specialEnergyId === 'neo-upper-energy') val = 90;
        else if (ed?.specialEnergyId === 'boomerang-energy' || ed?.specialEnergyId === 'rocky-fighting-energy' || ed?.specialEnergyId === 'bubbly-water-energy') {
          val = 75;
        } else if (ed?.energySubtype === 'Special') val = 60;
        else val = 20;
        return { euid, val };
      })
      .sort((a, b) => (isOppTarget ? b.val - a.val : a.val - b.val));

    // If moving energy TO our carry (`move-energy-card` / `volt-cyclone-energy`), pick the type our carry needs most!
    if (pend.purpose === 'move-energy-card' || pend.purpose === 'volt-cyclone-energy') {
      const myMons = query.getAllPokemon(state, seat).filter(m => m.uid !== pend.pokemonUid);
      scored.sort((a, b) => {
        const ca = mon?.energy.find(e => e.uid === a.euid);
        const cb = mon?.energy.find(e => e.uid === b.euid);
        const sa = ca && myMons.length ? Math.max(...myMons.map(m => scoreEnergyAttachment(state, seat, plan, ca, m, p.active?.uid === m.uid))) : 0;
        const sb = cb && myMons.length ? Math.max(...myMons.map(m => scoreEnergyAttachment(state, seat, plan, cb, m, p.active?.uid === m.uid))) : 0;
        return sb - sa;
      });
    }

    const take = Math.min(pend.min, scored.length);
    return {
      action: { type: 'CHOOSE_TARGET', seat, targetUids: scored.slice(0, take).map(s => s.euid) },
      score: 10,
      fallback: false,
    };
  }

  // --- 9. PICK OPTION ---
  if (pend.kind === 'PICK_OPTION') {
    const purpose = pend.purpose;
    const oppActive = state.players[oppSeat].active;

    // 9a. Night Joker / Seek Inspiration / Memory Helix: evaluate every copied attack!
    if (purpose === 'night-joker' || purpose === 'seek-inspiration' || purpose === 'memory-helix') {
      const atkLoc = query.findPokemon(state, String(pend.continuation.data.attackerUid));
      let bestOpt = pend.options[0].id;
      let bestSc = -Infinity;

      for (const opt of pend.options) {
        const [ref, idxStr] = opt.id.split('::');
        let copiedAtk = null;
        if (purpose === 'seek-inspiration') {
          copiedAtk = getCard(ref).attacks?.[Number(idxStr)] || null;
        } else {
          const bLoc = query.findPokemon(state, ref);
          copiedAtk = bLoc ? getCard(bLoc.pokemon.cardId).attacks?.[Number(idxStr)] || null : null;
        }
        if (atkLoc && copiedAtk) {
          const out = estimateAttackOutcome(state, seat, atkLoc.pokemon, oppActive, copiedAtk, 0, 1);
          if (out.score > bestSc) {
            bestSc = out.score;
            bestOpt = opt.id;
          }
        }
      }
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: bestOpt }, score: bestSc, fallback: false };
    }

    // 9b. Bellowing Thunder: discard exact minimum Basic Energy to KO opponent's Active!
    if (purpose === 'bellowing-thunder') {
      const atkLoc = query.findPokemon(state, String(pend.continuation.data.attackerUid));
      if (atkLoc && oppActive) {
        const defRemHp = Math.max(10, query.effectiveMaxHp(state, oppSeat, oppActive) - oppActive.damage);
        const atk = getCard(atkLoc.pokemon.cardId).attacks?.find(a => a.id === 'bellowing-thunder')!;
        let chosen = pend.options[pend.options.length - 1].id;
        for (const opt of pend.options) {
          const n = Number(opt.id);
          if (n <= 0) continue;
          const dmg = computeModifiedActiveDamage(state, seat, atkLoc.pokemon, oppSeat, oppActive, n * 70, atk);
          if (dmg >= defRemHp) {
            chosen = opt.id;
            break;
          }
        }
        return { action: { type: 'CHOOSE_OPTION', seat, optionId: chosen }, score: 100, fallback: false };
      }
    }

    // 9c. Metallic Hammer: boost to 300 if 150 doesn't KO!
    if (purpose === 'metallic-hammer-opt') {
      const atkLoc = query.findPokemon(state, String(pend.continuation.data.attackerUid));
      if (atkLoc && oppActive) {
        const defRemHp = Math.max(10, query.effectiveMaxHp(state, oppSeat, oppActive) - oppActive.damage);
        const atk = getCard(atkLoc.pokemon.cardId).attacks?.find(a => a.id === 'metallic-hammer')!;
        const baseDmg = computeModifiedActiveDamage(state, seat, atkLoc.pokemon, oppSeat, oppActive, 150, atk);
        const boostDmg = computeModifiedActiveDamage(state, seat, atkLoc.pokemon, oppSeat, oppActive, 300, atk);
        const pick = baseDmg >= defRemHp ? 'base' : boostDmg >= defRemHp || defRemHp >= 220 ? 'boost' : 'base';
        return { action: { type: 'CHOOSE_OPTION', seat, optionId: pick }, score: 80, fallback: false };
      }
    }

    // 9d. Kieran: switch if a Benched carry is better than Active, otherwise +30 vs ex!
    if (purpose === 'kieran-mode') {
      const hasSwitch = pend.options.some(o => o.id === 'kieran-switch');
      if (hasSwitch && p.active) {
        const actOut = bestPayableAttack(state, seat, p.active, oppActive);
        const benchBest = query
          .getBenchedPokemon(state, seat)
          .map(b => bestPayableAttack(state, seat, b, oppActive))
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .sort((a, b) => b.score - a.score)[0];
        if (benchBest && (!actOut || benchBest.score > actOut.score + 80)) {
          return { action: { type: 'CHOOSE_OPTION', seat, optionId: 'kieran-switch' }, score: 100, fallback: false };
        }
      }
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: 'kieran-dmg' }, score: 60, fallback: false };
    }

    // 9e. Brock's Scouting: Evo if we have Basics ready to evolve, else Basics!
    if (purpose === 'brock-mode') {
      const myMons = query.getAllPokemon(state, seat);
      const readyToEvolve = myMons.some(m => {
        const mp = getPokemonPlan(plan, m.cardId);
        return mp.nextEvoCardIds.length > 0 && (state.turn > 1 && m.playedTurn < state.turn) && !p.hand.some(hc => mp.nextEvoCardIds.includes(hc.cardId));
      });
      const pick = readyToEvolve && myMons.length >= 2 ? 'brock-evo' : 'brock-basic';
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: pick }, score: 60, fallback: false };
    }

    // 9f. Torrential Pump: snipe 120 if it KOs or hits a non-protected high-value Bench Pokémon!
    if (purpose === 'torrential-pump-opt') {
      const validOppBench = query.getBenchedPokemon(state, oppSeat).filter(b => !isBenchProtectedFromDamage(state, oppSeat, b));
      const goodSnipe = validOppBench.some(b => {
        const rem = query.effectiveMaxHp(state, oppSeat, b) - b.damage;
        return rem <= 120 || query.hasRuleBox(getCard(b.cardId));
      });
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: goodSnipe ? 'yes' : 'no' }, score: 50, fallback: false };
    }

    // 9g. Draw confirms (Corkscrew Dive, Psychic Draw): YES unless near deck-out!
    if (purpose === 'corkscrew-dive-draw' || purpose === 'psychic-draw-confirm') {
      const safe = p.deck.length >= 4;
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: safe ? 'yes' : 'no' }, score: 40, fallback: false };
    }

    // 9h. Always-beneficial triggers (Last-Ditch Catch, Ruler's Roar)
    if (purpose === 'last-ditch-confirm' || purpose === 'rulers-roar-confirm') {
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: 'yes' }, score: 80, fallback: false };
    }

    // 9i. Iron Leaves ex Rapid Vernier: YES if we have >= 2 energy on board & switching gives a better attack!
    if (purpose === 'rapid-vernier-confirm') {
      const totalE = query.getAllPokemon(state, seat).reduce((s, m) => s + m.energy.length, 0);
      const actOut = p.active ? bestPayableAttack(state, seat, p.active, oppActive) : null;
      const useIt = state.turn > 1 && totalE >= 3 && (!actOut || actOut.score < 220);
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: useIt ? 'yes' : 'no' }, score: 50, fallback: false };
    }

    // 9j. Hariyama Heave-Ho Catcher: YES if gusting a Benched Pokémon beats attacking opponent's Active!
    if (purpose === 'heave-ho-confirm') {
      const oppBench = query.getBenchedPokemon(state, oppSeat);
      if (oppBench.length > 0 && p.active) {
        const curOut = bestPayableAttack(state, seat, p.active, oppActive);
        const gust = pickBestGustTarget(state, seat, oppBench.map(b => b.uid));
        const worthIt = gust.canKO && (!curOut?.isActiveKO || gust.prizes > curOut.prizesGained);
        return { action: { type: 'CHOOSE_OPTION', seat, optionId: worthIt ? 'yes' : 'no' }, score: 50, fallback: false };
      }
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: 'no' }, score: 0, fallback: false };
    }

    // 9k. Chien-Pao Snow Sink: discard Stadium ONLY if it belongs to opponent (don't blow up our own Area Zero!)
    if (purpose === 'snow-sink-confirm') {
      const discard = Boolean(state.stadium && state.stadium.owner !== seat);
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: discard ? 'yes' : 'no' }, score: 30, fallback: false };
    }

    // 9l. Adrena-Brain counter amount: move max EXCEPT leave >= 10 damage on Mega Sharpedo ex!
    if (purpose === 'adrena-amount') {
      const fromLoc = query.findPokemon(state, String(pend.continuation.data.fromUid));
      let pick = pend.options[pend.options.length - 1].id;
      if (fromLoc && getCard(fromLoc.pokemon.cardId).name === 'Mega Sharpedo ex') {
        const maxKeep10 = Math.max(1, Math.floor((fromLoc.pokemon.damage - 10) / 10));
        const safeOpt = pend.options.filter(o => Number(o.id) <= maxKeep10).pop();
        if (safeOpt) pick = safeOpt.id;
      }
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: pick }, score: 40, fallback: false };
    }

    // 9m. Blowtorch target: prefer opponent Special Energy > opponent Tool > opponent Stadium
    if (purpose === 'blowtorch-target') {
      const best =
        pend.options.find(o => o.id.startsWith('spec::')) ||
        pend.options.find(o => o.id.startsWith('tool::')) ||
        pend.options[0];
      return { action: { type: 'CHOOSE_OPTION', seat, optionId: best.id }, score: 40, fallback: false };
    }

    return { action: { type: 'CHOOSE_OPTION', seat, optionId: pend.options[0].id }, score: 0, fallback: false };
  }

  return { action: actions[0], score: 0, fallback: false };
}
