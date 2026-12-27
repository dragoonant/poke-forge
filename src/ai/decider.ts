import { getCard } from '../data/index';
import { apply, legalActions, query } from '../engine/index';
import type { Difficulty, GameState, PlayerAction, PokemonInPlay, Seat } from '../engine/types';
import {
  bestPayableAttack,
  estimateAttackOutcome,
  evaluateBoardState,
  hasStackedTopDeckThisTurn,
  scoreEnergyAttachment,
} from './combatEval';
import { getDeckPlan, getPokemonPlan, type DeckPlan } from './deckPlan';
import { findBestEnergyTransfer, pickBestGustTarget, pickBestSeekFodderCard, solvePendingDecision } from './pending';

export interface AiDecisionResult {
  action: PlayerAction;
  score: number;
  fallback: boolean;
}

/**
 * Evaluate board state from `seat`'s perspective.
 * Exported for tests and external callers.
 */
export function evaluateState(state: GameState, seat: Seat): number {
  return evaluateBoardState(state, seat);
}

/**
 * Fast greedy completion of a single pending chain for simulation evaluation.
 */
function resolvePendingChainFast(state: GameState, maxSteps = 6): GameState {
  let st = state;
  let steps = 0;
  while (st.pending !== null && st.winner === null && steps < maxSteps) {
    const acts = legalActions(st, st.pending.seat);
    if (acts.length === 0) break;
    const pick = solvePendingDecision(st, st.pending.seat, acts, 'normal').action;
    const res = apply(st, pick);
    if (!res.ok) break;
    st = res.state;
    steps++;
  }
  return st;
}

/**
 * Evaluate opponent's best immediate counter-attack (1 reply ply for Hard AI).
 */
function estimateOpponentBestReply(state: GameState, mySeat: Seat): number {
  if (state.winner !== null) return evaluateBoardState(state, mySeat);
  const oppSeat = query.otherSeat(mySeat);
  if (state.activeSeat !== oppSeat || state.phase !== 'main') {
    return evaluateBoardState(state, mySeat);
  }
  const oppActs = legalActions(state, oppSeat).filter(a => a.type === 'USE_ATTACK');
  if (oppActs.length === 0) return evaluateBoardState(state, mySeat);

  let worstForMe = evaluateBoardState(state, mySeat);
  for (const a of oppActs) {
    const res = apply(state, a);
    if (!res.ok) continue;
    const resolved = resolvePendingChainFast(res.state, 4);
    const val = evaluateBoardState(resolved, mySeat);
    if (val < worstForMe) worstForMe = val;
  }
  return worstForMe;
}

/**
 * Count how many times an unlimited ability was already activated this turn by `seat`.
 */
function countUnlimitedAbilityUsesThisTurn(state: GameState, seat: Seat, abilityName: string): number {
  let count = 0;
  for (let i = state.log.length - 1; i >= 0; i--) {
    const ev = state.log[i];
    if (ev.turn < state.turn) break;
    if (ev.seat === seat && ev.kind === 'ABILITY' && ev.data?.abilityName === abilityName) {
      count++;
    }
  }
  return count;
}

/**
 * Checks whether a Pokémon in play currently has an unused beneficial activated ability
 * that we should trigger BEFORE evolving it (e.g. Drakloak Recon Directive, Gabite Champion's Call,
 * Quilava Bonded by the Journey, Metang Metal Maker).
 */
function hasUnusedPreEvoAbility(state: GameState, seat: Seat, mon: PokemonInPlay, setupActions: PlayerAction[]): boolean {
  const def = getCard(mon.cardId);
  if (!def.abilities || def.abilities.length === 0) return false;
  const preEvoIds = new Set(['recon-directive', 'champions-call', 'bonded-by-the-journey', 'metal-maker']);
  return setupActions.some(a => {
    if (a.type !== 'USE_ABILITY' || a.fromHandCardUid || a.pokemonUid !== mon.uid) return false;
    const ab = def.abilities?.[a.abilityIndex];
    if (!ab || !preEvoIds.has(ab.id)) return false;
    if (ab.id === 'recon-directive' && state.players[seat].deck.length <= 6) return false;
    return true;
  });
}

/**
 * Context about our current turn's attack & switching opportunities.
 */
interface TurnContext {
  plan: DeckPlan;
  curActiveOut: ReturnType<typeof bestPayableAttack>;
  bestBenchMon: PokemonInPlay | null;
  bestBenchOut: ReturnType<typeof bestPayableAttack>;
  topDeckLocked: boolean;
  hasHandRefreshSupporter: boolean;
  canSwitchThisTurn: boolean;
}

function buildTurnContext(state: GameState, seat: Seat, setupActions: PlayerAction[]): TurnContext {
  const plan = getDeckPlan(state, seat);
  const p = state.players[seat];
  const oppActive = state.players[query.otherSeat(seat)].active;

  const curActiveOut = p.active ? bestPayableAttack(state, seat, p.active, oppActive) : null;

  let bestBenchMon: PokemonInPlay | null = null;
  let bestBenchOut: ReturnType<typeof bestPayableAttack> = null;
  for (const b of query.getBenchedPokemon(state, seat)) {
    const out = bestPayableAttack(state, seat, b, oppActive);
    if (out && (!bestBenchOut || out.score > bestBenchOut.score)) {
      bestBenchOut = out;
      bestBenchMon = b;
    }
  }

  const topDeckLocked =
    plan.combos.hasSeekInspiration &&
    hasStackedTopDeckThisTurn(state, seat) &&
    p.deck.length > 0 &&
    plan.seekFodderIds.includes(p.deck[0].cardId);

  const hasHandRefreshSupporter = setupActions.some(a => {
    if (a.type !== 'PLAY_SUPPORTER') return false;
    const c = p.hand.find(x => x.uid === a.cardUid);
    const eff = c ? getCard(c.cardId).trainerEffectId : '';
    return eff === 'lillies-determination' || eff === 'judge';
  });

  const canSwitchThisTurn = setupActions.some(
    a =>
      a.type === 'RETREAT' ||
      (a.type === 'PLAY_ITEM' &&
        (() => {
          const c = p.hand.find(x => x.uid === a.cardUid);
          const eff = c ? getCard(c.cardId).trainerEffectId : '';
          return eff === 'switch' || eff === 'prime-catcher';
        })()) ||
      (a.type === 'USE_ABILITY' &&
        !a.fromHandCardUid &&
        (() => {
          const loc = query.findPokemon(state, a.pokemonUid);
          const ab = loc ? getCard(loc.pokemon.cardId).abilities?.[a.abilityIndex] : null;
          return ab?.id === 'subjugating-chains';
        })())
  );

  return {
    plan,
    curActiveOut,
    bestBenchMon,
    bestBenchOut,
    topDeckLocked,
    hasHandRefreshSupporter,
    canSwitchThisTurn,
  };
}

/**
 * Zero-clone domain tactical score for a Main-Phase setup action.
 * Used both to prune dominated/bad setup plays (like attaching energy to Meowth ex / Fezandipiti ex)
 * and to guide sequencing (abilities before evolving, Forest before evolving, setup before hand-refresh,
 * never shuffling away a stacked Seek Inspiration top-deck, switching carries Active, etc.).
 */
function scoreSetupActionTactical(
  state: GameState,
  seat: Seat,
  ctx: TurnContext,
  action: PlayerAction,
  allSetup: PlayerAction[],
  hasAttacks: boolean
): number {
  const { plan, curActiveOut, bestBenchMon, bestBenchOut, topDeckLocked } = ctx;
  const p = state.players[seat];
  const oppSeat = query.otherSeat(seat);
  const opp = state.players[oppSeat];
  const oppActive = opp.active;
  const myMons = query.getAllPokemon(state, seat);

  // --- TOP-DECK LOCK GUARD (Slowking Seek Inspiration!) ---
  // Once we stacked Kyurem/Annihilape/Zeraora on top of deck this turn, DO NOT draw or shuffle!
  if (topDeckLocked) {
    const canSlowkingAttackNow = Boolean(
      p.active &&
        getCard(p.active.cardId).name === 'Slowking' &&
        curActiveOut !== null &&
        state.turn > 1
    );
    const slowkingOnBenchReady = Boolean(
      bestBenchMon && getCard(bestBenchMon.cardId).name === 'Slowking' && bestBenchOut !== null && state.turn > 1
    );
    if (canSlowkingAttackNow || slowkingOnBenchReady) {
      if (action.type === 'ATTACH_ENERGY') {
        const card = p.hand.find(c => c.uid === action.cardUid);
        // Telepathic Psychic Energy shuffles the deck! Don't play it after stacking!
        if (card && getCard(card.cardId).specialEnergyId === 'telepathic-psychic-energy') return -500;
      } else if (action.type === 'RETREAT' || action.type === 'ATTACH_TOOL') {
        // Allowed (switching Slowking in or attaching Powerglass doesn't touch deck!)
      } else if (action.type === 'PLAY_ITEM' || action.type === 'PLAY_SUPPORTER') {
        const card = p.hand.find(c => c.uid === action.cardUid);
        const eff = card ? getCard(card.cardId).trainerEffectId : '';
        const safeNoDeck = eff === 'switch' || eff === 'bosss-orders' || eff === 'prime-catcher' || eff === 'wondrous-patch' || eff === 'night-stretcher';
        if (!safeNoDeck) return -500;
      } else if (action.type === 'USE_ABILITY') {
        return -500;
      } else if (action.type === 'USE_STADIUM') {
        return -500;
      }
    }
  }

  // --- 1. PLAY STADIUM ---
  if (action.type === 'PLAY_STADIUM') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    if (!card) return -100;
    const eff = getCard(card.cardId).trainerEffectId || '';
    const curStId = query.getStadiumEffectId(state);
    const oppOwnsStadium = Boolean(state.stadium && state.stadium.owner !== seat);

    // Don't overwrite our OWN useful stadium unless upgrading!
    if (state.stadium && state.stadium.owner === seat && curStId !== 'risky-ruins') {
      return -120;
    }

    let sc = oppOwnsStadium ? 85 : 40;
    if (eff === 'forest-of-vitality') {
      // Play BEFORE evolving Grass Pokémon!
      sc += 165;
    } else if (eff === 'grand-tree') {
      const canUse = state.turn > 2 && myMons.some(m => getCard(m.cardId).stage === 'Basic' && m.playedTurn < state.turn);
      sc += canUse ? 155 : 20;
    } else if (eff === 'area-zero-underdepths') {
      sc += query.hasTeraInPlay(state, seat) ? 140 : 40;
    } else if (eff === 'ns-castle') {
      sc += plan.combos.hasNightJoker ? 120 : 25;
    } else if (eff === 'academy-at-night') {
      sc += plan.combos.hasSeekInspiration ? 135 : -20;
    } else if (eff === 'gravity-mountain') {
      const oppHasStage2 = query.getAllPokemon(state, oppSeat).some(m => getCard(m.cardId).stage === 'Stage2');
      const iHaveStage2 = myMons.some(m => getCard(m.cardId).stage === 'Stage2');
      sc += oppHasStage2 ? 125 : iHaveStage2 ? -80 : 10;
    } else if (eff === 'team-rockets-watchtower') {
      const oppHasColorlessAb = query.getAllPokemon(state, oppSeat).some(
        m => getCard(m.cardId).energyType === 'Colorless' && (getCard(m.cardId).abilities?.length || 0) > 0
      );
      sc += oppHasColorlessAb ? 110 : oppOwnsStadium ? 70 : -15;
    } else if (eff === 'jamming-tower') {
      const oppHasTool = query.getAllPokemon(state, oppSeat).some(m => m.tool !== null);
      const iHaveTool = myMons.some(m => m.tool !== null);
      sc += oppHasTool && !iHaveTool ? 115 : oppOwnsStadium ? 65 : -20;
    } else if (eff === 'legendary-pyroduct') {
      const oppHasEvoAb = query.getAllPokemon(state, oppSeat).some(
        m => (getCard(m.cardId).stage === 'Stage1' || getCard(m.cardId).stage === 'Stage2') && (getCard(m.cardId).abilities?.length || 0) > 0
      );
      sc += oppHasEvoAb ? 110 : oppOwnsStadium ? 60 : -10;
    } else if (eff === 'battle-cage') {
      const oppSpreads = query.getAllPokemon(state, oppSeat).some(m => {
        const d = getCard(m.cardId);
        return d.attacks?.some(a => a.id === 'phantom-dive') || d.abilities?.some(a => a.id === 'cursed-blast' || a.id === 'adrena-brain');
      });
      sc += oppSpreads ? 125 : oppOwnsStadium ? 65 : 20;
    } else if (eff === 'risky-ruins') {
      // Risky Ruins puts 2 counters on non-Darkness Basics benched — great with Munkidori!
      sc += myMons.some(m => getCard(m.cardId).name === 'Munkidori') || oppOwnsStadium ? 70 : 15;
    }
    return sc;
  }

  // --- 2. EVOLVE POKEMON ---
  if (action.type === 'EVOLVE_POKEMON') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    const loc = query.findPokemon(state, action.targetUid);
    if (!card || !loc) return -100;
    const def = getCard(card.cardId);
    const mp = getPokemonPlan(plan, card.cardId);

    // PRO SEQUENCING: Use pre-evolution's activated ability (Drakloak/Gabite/Quilava/Metang) BEFORE evolving it!
    if (hasUnusedPreEvoAbility(state, seat, loc.pokemon, allSetup)) {
      return -160;
    }

    // In Mega Excadrill ex, keep at least 2 Metangs on Bench for Metal Maker before evolving into Metagross!
    if (def.name === 'Metagross' && plan.combos.hasMetalOverdrive) {
      const metangs = myMons.filter(m => getCard(m.cardId).name === 'Metang').length;
      const excadrills = myMons.filter(m => getCard(m.cardId).name === 'Mega Excadrill ex').length;
      if (metangs <= 2 && excadrills > 0) return 20; // prefer keeping Metang engine unless needed
    }

    let sc = 140 + mp.carryScore * 0.9;
    if (mp.role === 'primary-carry') sc += 95;
    if (def.stage === 'Stage2') sc += 45;
    if (loc.isActive) sc += 30;
    sc += query.countTotalEnergyUnits(state, seat, loc.pokemon) * 20;

    // Bonus for on-evolve draw (Kadabra / Alakazam Psychic Draw)
    if (def.abilities?.some(a => a.id === 'psychic-draw') && p.deck.length >= 6) sc += 85;
    // Bonus for key engine evolutions (Drakloak, Gabite, Quilava, Metang, Toxtricity, Roserade, Meganium)
    if (
      def.name === 'Drakloak' ||
      def.name === "Cynthia's Gabite" ||
      def.name === "Ethan's Quilava" ||
      def.name === 'Metang' ||
      def.name === 'Toxtricity' ||
      def.name === "Cynthia's Roserade" ||
      def.name === 'Meganium'
    ) {
      sc += 85;
    }
    return sc;
  }

  // --- 3. PLAY BASIC ---
  if (action.type === 'PLAY_BASIC') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    if (!card) return -100;
    const def = getCard(card.cardId);
    const mp = getPokemonPlan(plan, card.cardId);

    // NEVER bench Seek Inspiration fodder!
    if (mp.role === 'combo-fodder') return -400;

    // Empty-bench safety override!
    if (myMons.length === 1) return 260;

    const sameLine = myMons.filter(m => getPokemonPlan(plan, m.cardId).basicAncestorName === mp.basicAncestorName).length;
    const sameName = myMons.filter(m => getCard(m.cardId).name === def.name).length;

    // Meowth ex (Last-Ditch Catch): ONLY bench when we can use it to fetch a Supporter we want (not Turn 1, and haven't played Supporter yet!)
    if (def.name === 'Meowth ex') {
      const canUse =
        state.turn > 1 &&
        !p.playedSupporterThisTurn &&
        !p.usedGlobalAbilityTags.includes('last-ditch') &&
        p.deck.length > 0;
      const alreadyHasGoodSupporter = p.hand.some(c => {
        const d = getCard(c.cardId);
        return d.trainerSubtype === 'Supporter' && d.trainerEffectId !== 'bosss-orders';
      });
      if (canUse && !alreadyHasGoodSupporter) return 155;
      return -80; // Hold Meowth ex in hand until we actually need its Supporter tutor!
    }

    // Fezandipiti ex: ONLY bench when Flip the Script is active (`koLastOpponentTurn`) or bench is tiny!
    if (def.name === 'Fezandipiti ex') {
      if (p.koLastOpponentTurn && sameName === 0 && !p.usedGlobalAbilityTags.includes('flip-the-script') && p.deck.length >= 6) {
        return 190;
      }
      return -75; // Don't hand opponent an easy 2-prize Boss target!
    }

    // Iron Leaves ex (Rapid Vernier): bench when we can pull energy & swing for 180!
    if (def.name === 'Iron Leaves ex') {
      const totalE = myMons.reduce((s, m) => s + m.energy.length, 0);
      return state.turn > 1 && totalE >= 3 && (!curActiveOut || curActiveOut.score < 220) ? 145 : -40;
    }

    // Chien-Pao (Snow Sink): only bench if opponent's Stadium is up!
    if (def.name === 'Chien-Pao') {
      return state.stadium && state.stadium.owner !== seat ? 115 : -60;
    }

    let sc = 55;
    if (mp.role === 'primary-carry' || mp.role === 'carry-pre-evo') {
      sc += sameLine === 0 ? 185 : sameLine < mp.idealBoardCopies ? 125 : -10;
    } else if (def.name === "N's Zekrom" && plan.combos.hasNightJoker) {
      sc += sameName === 0 ? 220 : -80;
    } else if (def.name === 'Mega Rayquaza ex') {
      sc += sameName < 2 ? 195 : 20; // Ruler's Roar triggers!
    } else if (
      def.name === 'Toxel' ||
      def.name === 'Beldum' ||
      def.name === 'Genesect ex' ||
      def.name === 'Chikorita' ||
      def.name === "Cynthia's Roselia" ||
      def.name === 'Lunatone' ||
      def.name === 'Latias ex' ||
      def.name === 'Pecharunt ex' ||
      def.name === 'Teal Mask Ogerpon ex' ||
      def.name === "Ethan's Ho-Oh ex"
    ) {
      sc += sameLine < Math.max(1, mp.idealBoardCopies) ? 155 : -25;
    } else if (mp.role === 'secondary-attacker') {
      sc += sameLine === 0 ? 115 : -15;
    } else if (def.name === 'Munkidori' || def.name === 'Duskull' || def.name === 'Victini' || def.name === 'Shaymin' || def.name === 'Psyduck') {
      sc += sameLine < Math.max(1, mp.idealBoardCopies) ? 100 : -35;
    } else if (mp.role === 'opener-pivot') {
      sc += state.turn <= 2 && sameLine === 0 ? 60 : -30;
    }

    // Area Zero Underdepths loves filling the Bench!
    if (plan.combos.hasAreaZero && query.maxBenchSize(state, seat) > 5 && sc > -50) {
      sc += 45;
    }

    return sc;
  }

  // --- 4. ATTACH ENERGY ---
  if (action.type === 'ATTACH_ENERGY') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    const loc = query.findPokemon(state, action.targetUid);
    if (!card || !loc) return -200;

    // Play search/draw/evo BEFORE attaching energy if we haven't evolved yet, UNLESS energy unlocks an immediate attack or Telepathic Psychic!
    const fit = scoreEnergyAttachment(state, seat, plan, card, loc.pokemon, loc.isActive);
    return fit;
  }

  // --- 5. ATTACH TOOL ---
  if (action.type === 'ATTACH_TOOL') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    const loc = query.findPokemon(state, action.targetUid);
    if (!card || !loc) return -100;
    const toolEff = getCard(card.cardId).trainerEffectId || '';
    const tDef = getCard(loc.pokemon.cardId);
    const mp = getPokemonPlan(plan, loc.pokemon.cardId);

    if (toolEff === 'cynthias-power-weight') {
      if (!tDef.tags.includes('cynthias')) return -300;
      return mp.role === 'primary-carry' ? 190 : mp.role === 'carry-pre-evo' ? 140 : 40;
    }
    if (toolEff === 'binding-mochi') {
      if (tDef.energyType !== 'Darkness') return -300;
      return mp.role === 'primary-carry' ? 180 : mp.role === 'carry-pre-evo' ? 130 : tDef.name === 'Pecharunt ex' ? 60 : -120;
    }
    if (toolEff === 'brave-bangle') {
      if (query.hasRuleBox(tDef)) return -300;
      return mp.role === 'primary-carry' ? 175 : mp.role === 'carry-pre-evo' ? 130 : -100;
    }
    if (toolEff === 'lillies-pearl') {
      if (!tDef.tags.includes('lillies')) return -300;
      return 165;
    }
    if (toolEff === 'heros-cape') {
      return mp.role === 'primary-carry' ? 185 : mp.role === 'secondary-attacker' ? 105 : -120;
    }
    if (toolEff === 'air-balloon') {
      const rc = query.effectiveRetreatCost(state, seat, loc.pokemon);
      if (rc === 0) return -250;
      // HUGE priority: if Active is trapped/weak and a stronger Bench carry is ready to swing, put Air Balloon on Active!
      if (
        loc.isActive &&
        rc <= 2 &&
        bestBenchOut &&
        (!curActiveOut || bestBenchOut.score > curActiveOut.score + 55)
      ) {
        return 295;
      }
      return (loc.isActive ? 145 : 80) + rc * 22 + (mp.role === 'primary-carry' || mp.role === 'bench-engine' ? 30 : 0);
    }
    if (toolEff === 'powerglass') {
      return mp.role === 'primary-carry' ? 160 : mp.role === 'carry-pre-evo' ? 120 : -120;
    }
    return 40;
  }

  // --- 6. USE ABILITY ---
  if (action.type === 'USE_ABILITY') {
    // Excited Dive (Talonflame ex from hand directly onto Bench!)
    if (action.fromHandCardUid) {
      return 185;
    }
    const loc = query.findPokemon(state, action.pokemonUid);
    if (!loc) return -100;
    const def = getCard(loc.pokemon.cardId);
    const ab = def.abilities?.[action.abilityIndex];
    if (!ab) return -100;

    // Unlimited ability: Solar Transfer (Mega Venusaur ex)
    if (ab.id === 'solar-transfer') {
      const used = countUnlimitedAbilityUsesThisTurn(state, seat, ab.name);
      if (used >= 4) return -500;
      const transfer = findBestEnergyTransfer(state, seat, true);
      return transfer ? 170 : -300;
    }

    // Draw / Tutor / Energy Accel Abilities (HIGH PRIORITY!)
    switch (ab.id) {
      case 'champions-call':
      case 'bonded-by-the-journey':
      case 'metallic-signal':
        return p.deck.length <= 4 ? -180 : 220; // Always trigger BEFORE evolving! (guard deck-out!)
      case 'metal-maker':
        return 215; // Free Metal Energy from top 4!
      case 'recon-directive':
        return p.deck.length <= 6 ? -180 : 210; // Trigger BEFORE evolving Drakloak!
      case 'flip-the-script':
        return p.deck.length <= 6 ? -180 : 205;
      case 'run-errand':
        return p.deck.length <= 6 ? -180 : 195;
      case 'attract-customers':
        return !p.playedSupporterThisTurn ? 185 : 95;
      case 'lunar-cycle':
        return p.deck.length <= 7 ? -180 : 190;
      case 'trade':
        return p.deck.length <= 7 ? -180 : p.hand.length >= 2 ? 175 : 65;
      case 'teal-dance':
        return p.deck.length <= 4 ? 70 : 195;
      case 'ripening-charge':
        return 190;
      case 'sinister-surge':
        return 210; // Accelerates Darkness + activates Mega Sharpedo ex Hungry Jaws!
      case 'golden-flame':
        return 195; // Accelerates 2 Fire Energy onto Benched Ethan's Ho-Oh ex!
      case 'run-away-draw':
        return p.deck.length <= 7 ? -180 : 165;
      case 'adrena-brain': {
        // Don't move damage off Mega Sharpedo ex if it's our only damaged mon and has <= 20 damage!
        const nonSharpedoDamaged = myMons.some(m => m.damage > 0 && (getCard(m.cardId).name !== 'Mega Sharpedo ex' || m.damage >= 30));
        return nonSharpedoDamaged ? 145 : -60;
      }
      case 'subjugating-chains': {
        // Pecharunt ex switches a Benched Darkness Pokémon into Active & Poisons it!
        const darkBench = query
          .getBenchedPokemon(state, seat)
          .filter(b => getCard(b.cardId).energyType === 'Darkness' && getCard(b.cardId).name !== 'Pecharunt ex');
        let bestDarkScore = -Infinity;
        let bestDarkHasMochi = false;
        for (const b of darkBench) {
          const out = bestPayableAttack(state, seat, b, oppActive);
          const mochi = query.getActiveToolId(state, b) === 'binding-mochi';
          const sc = (out ? out.score : 0) + (mochi && out && out.activeDamage > 0 ? 110 : 0);
          if (sc > bestDarkScore) {
            bestDarkScore = sc;
            bestDarkHasMochi = mochi;
          }
        }
        const curScore = curActiveOut ? curActiveOut.score : 0;
        const activeLocked = Boolean(
          p.active?.effects.some(e => e.kind === 'CANT_ATTACK_NEXT_TURN' && e.expiresAfterTurn >= state.turn)
        );
        if (state.turn === 1) return -80;
        if (activeLocked && bestDarkScore > 30) return 225;
        if (bestDarkScore > curScore + 55 || (bestDarkHasMochi && bestDarkScore > curScore + 15)) {
          return 215;
        }
        return -110;
      }
      case 'cursed-blast': {
        // Dusclops (50) / Dusknoir (130) self-KO bomb!
        const oppPrizesLeft = opp.prizes.filter(Boolean).length;
        const myPrizesLeft = p.prizes.filter(Boolean).length;
        const dmg = def.name === 'Dusknoir' ? 130 : 50;
        const oppMons = query.getAllPokemon(state, oppSeat);
        const battleCage = query.getStadiumEffectId(state) === 'battle-cage';

        // Never hand opponent their last prize unless we also win? Even simultaneous win is a DRAW!
        if (oppPrizesLeft <= 1) return -5000;

        // Check if Cursed Blast takes an immediate high-value KO OR wins the game!
        let bestBlastVal = -140;
        for (const om of oppMons) {
          const isOppBench = opp.active?.uid !== om.uid;
          if (isOppBench && battleCage) continue;
          const remHp = Math.max(10, query.effectiveMaxHp(state, oppSeat, om) - om.damage);
          const prizes = getCard(om.cardId).prizes || 1;

          if (dmg >= remHp) {
            if (prizes >= myPrizesLeft) return 1500; // WINS THE GAME RIGHT NOW!
            if (prizes >= 2) bestBlastVal = Math.max(bestBlastVal, 290); // Trade 1 prize for 2-3 prizes!
            else if (myPrizesLeft <= 2) bestBlastVal = Math.max(bestBlastVal, 180);
          } else if (!isOppBench && curActiveOut && curActiveOut.activeDamage > 0) {
            // Does Cursed Blast put opponent's Active into exact 1HKO range for our Active attack?!
            if (curActiveOut.activeDamage < remHp && curActiveOut.activeDamage >= remHp - dmg) {
              if (prizes >= myPrizesLeft) return 900; // Sets up lethal attack!
              if (prizes >= 2) bestBlastVal = Math.max(bestBlastVal, 250);
            }
          }
        }
        return bestBlastVal;
      }
      case 'teleporter': {
        // TWM-80 Abra: shuffle self into deck and promote a Bench Pokémon!
        if (bestBenchOut && (!curActiveOut || bestBenchOut.score > curActiveOut.score + 40)) return 165;
        return -60;
      }
      case 'memory-helix':
        // Ends turn like an attack — let attack comparison / simulation decide!
        return -10;
      default:
        return 80;
    }
  }

  // --- 7. USE STADIUM (Grand Tree, Academy at Night) ---
  if (action.type === 'USE_STADIUM') {
    const stId = query.getStadiumEffectId(state);
    if (stId === 'grand-tree') {
      // Verify we have a Basic on board with a Stage 1 in deck!
      const hasValidChain = myMons.some(m => {
        const md = getCard(m.cardId);
        return (
          md.stage === 'Basic' &&
          m.playedTurn < state.turn &&
          p.deck.some(c => getCard(c.cardId).stage === 'Stage1' && getCard(c.cardId).evolvesFrom === md.name)
        );
      });
      return hasValidChain ? 235 : -150;
    }
    if (stId === 'academy-at-night') {
      // ONLY use Academy at Night when we have Slowking ready to Seek Inspiration THIS turn AND fodder in hand!
      // And run it AFTER draw/search items so we don't shuffle it away!
      if (!plan.combos.hasSeekInspiration || state.turn === 1) return -200;
      const fodder = pickBestSeekFodderCard(state, seat, p.hand);
      if (!fodder) return -200;
      const slowkingReady =
        (p.active && getCard(p.active.cardId).name === 'Slowking' && query.canPayEnergyCost(state, seat, p.active, ['P', 'C'])) ||
        (bestBenchMon && getCard(bestBenchMon.cardId).name === 'Slowking' && ctx.canSwitchThisTurn);
      if (!slowkingReady) return -180;
      // Delay slightly behind non-shuffling setup (low priority ~65 so draws/evos happen first, then Academy stacks top, then Attack!)
      return 68;
    }
    return 40;
  }

  // --- 8. PLAY ITEM & PLAY SUPPORTER ---
  if (action.type === 'PLAY_ITEM' || action.type === 'PLAY_SUPPORTER') {
    const card = p.hand.find(c => c.uid === action.cardUid);
    if (!card) return -100;
    const def = getCard(card.cardId);
    const eff = def.trainerEffectId || '';
    const lowDeck = p.deck.length <= 8;
    const dangerDeck = p.deck.length <= 5;

    switch (eff) {
      // High-value board setup & tutoring (play BEFORE hand-refresh Supporters!)
      case 'precious-trolley':
        return dangerDeck ? -220 : myMons.length <= 4 ? 235 : 40;
      case 'buddy-buddy-poffin':
        return dangerDeck ? -220 : myMons.length <= 4 ? 205 : 25;
      case 'rare-candy':
        return 225;
      case 'ethans-adventure':
        return p.deck.length <= 4 ? -220 : 215; // Always play to load discard pile & fetch Cyndaquil/Quilava/Typhlosion/Fire!
      case 'fighting-gong':
      case 'poke-pad':
      case 'tera-orb':
      case 'bug-catching-set':
      case 'adventure-lantern':
      case 'team-rockets-transceiver':
      case 'pokegear-30':
        return dangerDeck ? -200 : 175;
      case 'ultra-ball':
        // Ultra Ball costs 2 discards — huge when we need an evolution or missing carry/Zekrom!
        return dangerDeck ? -200 : p.hand.length >= 3 ? 160 : -40;
      case 'secret-box':
        return p.deck.length <= 6 ? -240 : p.hand.length >= 4 ? 185 : -40;
      case 'crispin':
        return dangerDeck ? -200 : 185;
      case 'hilda':
      case 'dawn':
      case 'cyrano':
      case 'brocks-scouting':
      case 'team-rockets-petrel':
      case 'colresss-tenacity':
      case 'salvatore':
        return dangerDeck ? -200 : 170;
      case 'ns-pp-up':
      case 'wondrous-patch':
      case 'glass-trumpet':
      case 'rosas-encouragement':
      case 'janines-secret-art':
        return 185;
      case 'night-stretcher':
      case 'lanas-aid':
        return 145;
      case 'crushing-hammer':
        return 135;
      case 'blowtorch': {
        const oppHasTarget =
          (state.stadium && state.stadium.owner !== seat) ||
          query.getAllPokemon(state, oppSeat).some(m => m.tool !== null || m.energy.some(e => getCard(e.cardId).energySubtype === 'Special'));
        return oppHasTarget ? 120 : -90;
      }
      case 'energy-switch': {
        const transfer = findBestEnergyTransfer(state, seat, false);
        return transfer ? 165 : -140;
      }
      case 'ciphermaniacs-codebreaking': {
        if (plan.combos.hasSeekInspiration && state.turn > 1) {
          const slowkingReady =
            (p.active && getCard(p.active.cardId).name === 'Slowking' && query.canPayEnergyCost(state, seat, p.active, ['P', 'C'])) ||
            (bestBenchMon && getCard(bestBenchMon.cardId).name === 'Slowking' && ctx.canSwitchThisTurn);
          if (slowkingReady) return 72; // Stack top-deck AFTER other searches/draws, right before Attack!
        }
        return 95;
      }
      case 'lillies-determination': {
        if (lowDeck) return -250;
        if (plan.combos.hasHandSizeScaling && p.hand.length >= 6) return -180;
        // Play AFTER items/basics/energies (score ~90 so 140-230 setup actions run first!)
        const prizesLeft = p.prizes.filter(Boolean).length;
        const drawN = prizesLeft === 6 ? 8 : 6;
        if (p.hand.length <= drawN - 2) return 95;
        return -85;
      }
      case 'judge': {
        if (lowDeck) return -250;
        if (plan.combos.hasHandSizeScaling && p.hand.length >= 5) return -180;
        if (p.hand.length <= 3 || opp.hand.length >= 7) return 85;
        return -75;
      }
      case 'unfair-stamp': {
        if (lowDeck) return -250;
        if (opp.hand.length >= 4 || p.hand.length <= 4) return 115;
        return -40;
      }
      case 'special-red-card': {
        return opp.hand.length >= 4 ? 130 : -45;
      }
      case 'iriss-fighting-spirit': {
        if (lowDeck) return -250;
        return p.hand.length <= 5 ? 95 : -60;
      }
      case 'gwynn': {
        if (lowDeck) return -250;
        return plan.combos.hasHandSizeScaling ? 185 : 115;
      }
      case 'bosss-orders': {
        if (state.turn === 1) return -250;
        if (!hasAttacks && !bestBenchOut) return -180;
        const oppBench = query.getBenchedPokemon(state, oppSeat);
        if (oppBench.length === 0) return -200;
        const gust = pickBestGustTarget(state, seat, oppBench.map(b => b.uid));
        const curScore = Math.max(curActiveOut?.score || 0, bestBenchOut?.score || 0);
        const curKO = Boolean(curActiveOut?.isActiveKO || bestBenchOut?.isActiveKO);
        const curPrizes = Math.max(curActiveOut?.prizesGained || 0, bestBenchOut?.prizesGained || 0);
        if (gust.canKO && (!curKO || gust.prizes > curPrizes)) {
          return 175 + gust.prizes * 80;
        }
        if (gust.score > curScore + 180) return 110;
        return -130; // Save Boss's Orders for a real KO gust!
      }
      case 'prime-catcher': {
        if (state.turn === 1) return -150;
        const oppBench = query.getBenchedPokemon(state, oppSeat);
        const gust = oppBench.length > 0 ? pickBestGustTarget(state, seat, oppBench.map(b => b.uid)) : null;
        const needSelfSwitch = Boolean(bestBenchOut && (!curActiveOut || bestBenchOut.score > curActiveOut.score + 65));
        if (gust?.canKO || needSelfSwitch) return 185;
        return -110;
      }
      case 'switch': {
        if (bestBenchOut && (!curActiveOut || bestBenchOut.score > curActiveOut.score + 65)) {
          return 175;
        }
        const activeLocked = Boolean(
          p.active?.effects.some(e => (e.kind === 'CANT_ATTACK_NEXT_TURN' || e.kind === 'CANT_USE_ATTACK_NEXT_TURN') && e.expiresAfterTurn >= state.turn)
        );
        if (activeLocked && bestBenchOut) return 185;
        return -120;
      }
      case 'azs-tranquility': {
        const activeDamagedEx = Boolean(p.active && query.hasRuleBox(getCard(p.active.cardId)) && p.active.damage >= 100);
        if (activeDamagedEx || (bestBenchOut && (!curActiveOut || bestBenchOut.score > curActiveOut.score + 65))) {
          return 165;
        }
        return -110;
      }
      case 'kieran': {
        if (bestBenchOut && (!curActiveOut || bestBenchOut.score > curActiveOut.score + 75)) return 165;
        if (hasAttacks && oppActive && query.hasRuleBox(getCard(oppActive.cardId)) && curActiveOut && !curActiveOut.isActiveKO) {
          return 125;
        }
        return -90;
      }
      case 'black-belts-training': {
        if (hasAttacks && oppActive && query.hasRuleBox(getCard(oppActive.cardId)) && curActiveOut && !curActiveOut.isActiveKO) {
          return 135;
        }
        return -110;
      }
      case 'premium-power-pro': {
        const isFightingAttacker =
          (p.active && getCard(p.active.cardId).energyType === 'Fighting' && hasAttacks) ||
          (bestBenchMon && getCard(bestBenchMon.cardId).energyType === 'Fighting' && ctx.canSwitchThisTurn);
        if (isFightingAttacker && (!curActiveOut || !curActiveOut.isActiveKO)) {
          return 130;
        }
        return -110;
      }
      case 'wallys-compassion': {
        const heavyDmgMega = myMons.some(m => getCard(m.cardId).ruleBox === 'mega-ex' && m.damage >= 180);
        return heavyDmgMega ? 150 : -110;
      }
      case 'scoop-up-cyclone': {
        const endangered = myMons.some(m => {
          const maxHp = query.effectiveMaxHp(state, seat, m);
          return m.damage >= maxHp * 0.65 && (getCard(m.cardId).prizes || 1) >= 2;
        });
        return endangered ? 140 : -140;
      }
      case 'strange-timepiece': {
        // In Alakazam Dusknoir: devolve a Benched Alakazam/Kadabra so we can re-evolve it next turn for Psychic Draw!
        const hasBenchEvoPsy = query
          .getBenchedPokemon(state, seat)
          .some(m => getCard(m.cardId).energyType === 'Psychic' && m.stack.length > 1 && m.evolvedTurn < state.turn);
        return hasBenchEvoPsy && p.deck.length >= 8 ? 115 : -130;
      }
      case 'sacred-ash': {
        const discMons = p.discard.filter(c => getCard(c.cardId).supertype === 'Pokemon').length;
        if (p.deck.length <= 6 && discMons >= 1) return 280; // Emergency deck-out prevention!
        return discMons >= 3 ? 105 : -40;
      }
      case 'energy-recycler': {
        const discE = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic').length;
        if (p.deck.length <= 6 && discE >= 1) return 280; // Emergency deck-out prevention!
        return discE >= 3 ? 115 : -40;
      }
      case 'redeemable-ticket':
        return -30;
      default:
        return 40;
    }
  }

  // --- 9. RETREAT ---
  if (action.type === 'RETREAT') {
    const benchLoc = query.findPokemon(state, action.benchUid);
    if (!benchLoc || !p.active) return -200;
    const incoming = benchLoc.pokemon;
    const outgoing = p.active;
    const rc = query.effectiveRetreatCost(state, seat, outgoing);
    const inPlan = getPokemonPlan(plan, incoming.cardId);
    const outPlan = getPokemonPlan(plan, outgoing.cardId);

    const inAtk = bestPayableAttack(state, seat, incoming, oppActive);
    const outScore = curActiveOut ? curActiveOut.score : 0;
    const inScore = inAtk ? inAtk.score : 0;

    // 9a. Bringing in a MUCH stronger attacker (or KO!)
    if (state.turn > 1 && inAtk) {
      if (inAtk.winsGame) return 1200;
      if (inAtk.isActiveKO && !curActiveOut?.isActiveKO) return 260 - rc * 25;
      if (inScore > outScore + 65) return 195 + Math.min(120, (inScore - outScore) * 0.4) - rc * 28;
    }

    // 9b. Active is attack-locked (Rampaging Thunder / Mega Brave / Prism Edge) and we have another attacker or free retreat
    const outLocked = outgoing.effects.some(
      e => (e.kind === 'CANT_ATTACK_NEXT_TURN' || e.kind === 'CANT_USE_ATTACK_NEXT_TURN') && e.expiresAfterTurn >= state.turn
    );
    if (outLocked && inScore > 30) return 190 - rc * 25;

    // 9c. Free retreat (cost 0!) into an active draw engine (Mega Kangaskhan Run Errand, Tatsugiri Attract Customers) or Budew opener!
    if (rc === 0) {
      const inDef = getCard(incoming.cardId);
      if (inDef.name === 'Mega Kangaskhan ex' && !incoming.abilitiesUsedThisTurn.includes('run-errand') && p.deck.length >= 6 && outScore < 100) {
        return 175;
      }
      if (inDef.name === 'Tatsugiri' && !incoming.abilitiesUsedThisTurn.includes('attract-customers') && !p.playedSupporterThisTurn && outScore < 100) {
        return 160;
      }
      // On Turn 1 (or no attack yet), retreat a trapped bench-engine or carry-pre-evo into a dedicated opener (Budew / Kangaskhan / Tatsugiri)!
      if (outScore < 35 && inPlan.prefersActiveEarly && !outPlan.prefersActiveEarly) {
        return 140;
      }
      // Also retreat a trapped bench-engine into a primary carry we are about to attach energy to!
      if (outPlan.role === 'bench-engine' && inPlan.role === 'primary-carry' && outScore < 35) {
        return 115;
      }
    }

    // Otherwise don't waste energy / retreat away from a working Active!
    return -150;
  }

  return 0;
}

/**
 * Main AI decision entry point.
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
    return solvePendingDecision(state, seat, actions, difficulty);
  }

  const baseEval = evaluateBoardState(state, seat);
  const passAction = actions.find(a => a.type === 'PASS_TURN')!;
  const nonPass = actions.filter(a => a.type !== 'PASS_TURN');
  if (nonPass.length === 0) {
    return { action: passAction, score: baseEval, fallback: true };
  }

  const setupActions = nonPass.filter(a => a.type !== 'USE_ATTACK');
  const attackActions = nonPass.filter(a => a.type === 'USE_ATTACK');

  // --- EASY MODE ---
  if (difficulty === 'easy') {
    const hash = Math.abs(state.seed * 7 + state.turn * 31 + state.actionHistory.length * 13);
    if (attackActions.length > 0 && (setupActions.length === 0 || hash % 3 === 0)) {
      return { action: attackActions[hash % attackActions.length], score: baseEval, fallback: false };
    }
    const easySetup = setupActions.filter(a => a.type !== 'RETREAT');
    if (easySetup.length > 0 && hash % 4 !== 0) {
      return { action: easySetup[hash % easySetup.length], score: baseEval, fallback: false };
    }
    if (attackActions.length > 0) {
      return { action: attackActions[0], score: baseEval, fallback: false };
    }
    return { action: passAction, score: baseEval, fallback: true };
  }

  const ctx = buildTurnContext(state, seat, setupActions);

  // --- IMMEDIATE LETHAL CHECK ---
  // If an immediate legal attack WINS THE GAME right now, execute it immediately!
  if (attackActions.length > 0 && state.players[seat].active) {
    const actMon = state.players[seat].active!;
    const actDef = getCard(actMon.cardId);
    const oppActive = state.players[query.otherSeat(seat)].active;
    for (const a of attackActions) {
      if (a.type !== 'USE_ATTACK') continue;
      const atk = actDef.attacks?.[a.attackIndex];
      if (!atk) continue;
      const est = estimateAttackOutcome(state, seat, actMon, oppActive, atk, a.attackIndex);
      if (est.winsGame) {
        const res = apply(state, a);
        if (res.ok) {
          const after = resolvePendingChainFast(res.state, 6);
          if (after.winner === seat) {
            return { action: a, score: 100_000, fallback: false };
          }
        }
      }
    }
  }

  // --- SCORE & RANK SETUP ACTIONS ---
  // 1. Fast zero-clone tactical pre-scoring over ALL legal setup actions
  const scoredSetup = setupActions
    .map(a => ({
      action: a,
      tactical: scoreSetupActionTactical(state, seat, ctx, a, setupActions, attackActions.length > 0),
    }))
    .filter(item => item.tactical > -20)
    .sort((a, b) => b.tactical - a.tactical);

  // 2. Simulate the top-K setup candidates to verify exact board delta (fast & accurate!)
  const simCap = difficulty === 'hard' ? 8 : 5;
  const topCandidates = scoredSetup.slice(0, simCap);

  let bestSetup: PlayerAction | null = null;
  let bestSetupScore = 0;

  // Baseline attack value (for Hard 2-ply combo delta comparison)
  let currentBestAtkVal = baseEval;
  if (difficulty === 'hard' && attackActions.length > 0) {
    for (const aa of attackActions) {
      const r = apply(state, aa);
      if (!r.ok) continue;
      const af = resolvePendingChainFast(r.state, 5);
      const v = 0.72 * evaluateBoardState(af, seat) + 0.28 * estimateOpponentBestReply(af, seat);
      if (v > currentBestAtkVal) currentBestAtkVal = v;
    }
  }

  for (const cand of topCandidates) {
    const res = apply(state, cand.action);
    if (!res.ok) continue;
    const after = resolvePendingChainFast(res.state, 5);
    if (after.winner === seat) {
      return { action: cand.action, score: 100_000, fallback: false };
    }
    if (after.winner === query.otherSeat(seat)) continue;

    const evalDelta = evaluateBoardState(after, seat) - baseEval;
    let totalScore = evalDelta + cand.tactical;

    // Hard AI: 2-ply combo lookahead — check if this setup action unlocks a significantly stronger attack!
    if (difficulty === 'hard' && after.winner === null && after.activeSeat === seat && after.phase === 'main') {
      const followAtks = legalActions(after, seat).filter(x => x.type === 'USE_ATTACK');
      let bestFollow = -Infinity;
      for (const fa of followAtks) {
        const fRes = apply(after, fa);
        if (!fRes.ok) continue;
        const fAfter = resolvePendingChainFast(fRes.state, 5);
        const fVal = 0.72 * evaluateBoardState(fAfter, seat) + 0.28 * estimateOpponentBestReply(fAfter, seat);
        if (fVal > bestFollow) bestFollow = fVal;
      }
      if (bestFollow > currentBestAtkVal) {
        totalScore += (bestFollow - currentBestAtkVal) * 0.45;
      }
    }

    if (totalScore > bestSetupScore) {
      bestSetupScore = totalScore;
      bestSetup = cand.action;
    }
  }

  // Execute strong positive setup play before attacking!
  if (bestSetup !== null && bestSetupScore > 15) {
    return { action: bestSetup, score: baseEval + bestSetupScore, fallback: false };
  }

  // --- EVALUATE ATTACKS ---
  if (attackActions.length > 0) {
    const actMon = state.players[seat].active!;
    const actDef = getCard(actMon.cardId);
    const oppActive = state.players[query.otherSeat(seat)].active;

    let bestAtk = attackActions[0];
    let bestAtkScore = -Infinity;

    for (const a of attackActions) {
      if (a.type !== 'USE_ATTACK') continue;
      const atk = actDef.attacks?.[a.attackIndex];
      const est = atk ? estimateAttackOutcome(state, seat, actMon, oppActive, atk, a.attackIndex) : null;

      const res = apply(state, a);
      if (!res.ok) continue;
      const after = resolvePendingChainFast(res.state, 6);
      if (after.winner === seat) {
        return { action: a, score: 100_000, fallback: false };
      }

      const simVal =
        difficulty === 'hard'
          ? 0.72 * evaluateBoardState(after, seat) + 0.28 * estimateOpponentBestReply(after, seat)
          : evaluateBoardState(after, seat);

      // Blend exact simulation with domain outcome estimate (prevents coin-flip noise or missed utility effects)
      const val = simVal + (est ? est.strategicBonus * 0.65 + (est.isActiveKO ? 85 : 0) : 0);
      if (val > bestAtkScore) {
        bestAtkScore = val;
        bestAtk = a;
      }
    }
    return { action: bestAtk, score: bestAtkScore, fallback: false };
  }

  // No attack available — take any remaining mildly helpful setup action before falling back to PASS_TURN
  if (bestSetup !== null && bestSetupScore > 0) {
    return { action: bestSetup, score: baseEval + bestSetupScore, fallback: false };
  }

  return { action: passAction, score: baseEval, fallback: true };
}
