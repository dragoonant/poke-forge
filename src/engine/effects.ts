import { getCard } from '../data/index';
import {
  applyAttackDamage,
  checkKnockOuts,
  collectPokemonCards,
  createPokemonInPlay,
  drawCards,
  emit,
  hasDigImmunity,
  hasRockyFightingEffectShield,
  healPokemon,
  inflictCondition,
  placeDamageCounters,
  refreshHiddenUids,
  removeFromHand,
  removePokemonFromBoard,
  shuffleDeck,
  switchActivePokemon,
} from './combat';
import {
  canEvolveTarget,
  countEnergyOfTypes,
  countTotalEnergyUnits,
  findPokemon,
  firstOpenBenchSlot,
  getAllPokemon,
  getBenchedPokemon,
  getStadiumEffectId,
  hasRuleBox,
  isAbilityActive,
  otherSeat,
} from './query';
import { flipCoin, shuffleInPlace } from './rng';
import type {
  AttackDef,
  CardDef,
  CardInstance,
  Continuation,
  GameState,
  PokemonInPlay,
  Seat,
} from './types';

function sortForDeckSearch(cards: CardInstance[]): CardInstance[] {
  return [...cards].sort((a, b) => {
    const da = getCard(a.cardId);
    const db = getCard(b.cardId);
    if (da.supertype !== db.supertype) return da.supertype.localeCompare(db.supertype);
    return da.name.localeCompare(db.name);
  });
}

function openDeckSearch(
  state: GameState,
  seat: Seat,
  sourceCardId: string,
  purpose: string,
  prompt: string,
  predicate: (def: CardDef) => boolean,
  max: number,
  continuation: Continuation
): void {
  const deck = state.players[seat].deck;
  const sorted = sortForDeckSearch(deck);
  const validUids = sorted.filter(c => predicate(getCard(c.cardId))).map(c => c.uid);
  state.pending = {
    kind: 'PICK_CARDS',
    seat,
    sourceCardId,
    purpose,
    prompt,
    zone: 'deck',
    cards: sorted,
    validUids,
    min: 0,
    max: Math.min(max, validUids.length),
    continuation,
  };
}

function takeFromDeckToHand(state: GameState, seat: Seat, uids: string[]): CardInstance[] {
  const p = state.players[seat];
  const taken: CardInstance[] = [];
  for (const uid of uids) {
    const idx = p.deck.findIndex(c => c.uid === uid);
    if (idx >= 0) {
      const card = p.deck.splice(idx, 1)[0];
      p.hand.push(card);
      taken.push(card);
    }
  }
  return taken;
}

function takeFromDeckToBench(state: GameState, seat: Seat, uids: string[]): PokemonInPlay[] {
  const p = state.players[seat];
  const placed: PokemonInPlay[] = [];
  for (const uid of uids) {
    const slot = firstOpenBenchSlot(state, seat);
    if (slot < 0) break;
    const idx = p.deck.findIndex(c => c.uid === uid);
    if (idx >= 0) {
      const card = p.deck.splice(idx, 1)[0];
      const mon = createPokemonInPlay(card, state.turn);
      p.bench[slot] = mon;
      placed.push(mon);
      emit(state, seat, 'PLAY_BASIC', `${p.name} put ${getCard(card.cardId).name} onto the Bench.`, {
        cardId: card.cardId,
        uid: mon.uid,
        slotIndex: slot,
      });
      applyRiskyRuinsIfTriggered(state, seat, mon);
    }
  }
  return placed;
}

export function applyRiskyRuinsIfTriggered(state: GameState, seat: Seat, mon: PokemonInPlay): void {
  if (getStadiumEffectId(state) !== 'risky-ruins') return;
  if (state.activeSeat !== seat) return;
  const def = getCard(mon.cardId);
  if (def.stage === 'Basic' && def.energyType !== 'Darkness') {
    placeDamageCounters(state, seat, seat, mon, 2, 'stadium');
  }
}

// ============================================================================
// TRAINER EXECUTION
// ============================================================================

export function startTrainerEffect(state: GameState, seat: Seat, card: CardInstance): void {
  const def = getCard(card.cardId);
  const p = state.players[seat];
  const oppSeat = otherSeat(seat);
  const opp = state.players[oppSeat];
  const eff = def.trainerEffectId!;

  switch (eff) {
    case 'lillies-determination': {
      p.deck.push(...p.hand);
      p.hand = [];
      shuffleDeck(state, seat);
      const prizesLeft = p.prizes.filter(Boolean).length;
      drawCards(state, seat, prizesLeft === 6 ? 8 : 6);
      break;
    }
    case 'judge': {
      for (const s of [seat, oppSeat] as Seat[]) {
        state.players[s].deck.push(...state.players[s].hand);
        state.players[s].hand = [];
        shuffleDeck(state, s);
      }
      drawCards(state, seat, 4);
      drawCards(state, oppSeat, 4);
      break;
    }
    case 'unfair-stamp': {
      for (const s of [seat, oppSeat] as Seat[]) {
        state.players[s].deck.push(...state.players[s].hand);
        state.players[s].hand = [];
        shuffleDeck(state, s);
      }
      drawCards(state, seat, 5);
      drawCards(state, oppSeat, 2);
      break;
    }
    case 'special-red-card': {
      if (opp.hand.length > 0) {
        const shuffled = shuffleInPlace(state, [...opp.hand]);
        opp.hand = [];
        opp.deck.push(...shuffled);
        emit(state, oppSeat, 'DECK_SHUFFLE', `${opp.name} put their hand on the bottom of their deck.`);
        drawCards(state, oppSeat, 3);
      }
      break;
    }
    case 'bosss-orders': {
      const oppBench = getBenchedPokemon(state, oppSeat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'boss-switch',
        prompt: "Boss's Orders: Choose 1 of opponent's Benched Pokémon to switch to Active.",
        targetSeat: oppSeat,
        validUids: oppBench.map(b => b.uid),
        min: 1,
        max: 1,
        continuation: { id: 'switch-seat-active', data: { targetSeat: oppSeat } },
      };
      break;
    }
    case 'switch': {
      const myBench = getBenchedPokemon(state, seat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'switch-self',
        prompt: 'Switch: Choose a Benched Pokémon to move to the Active Spot.',
        targetSeat: seat,
        validUids: myBench.map(b => b.uid),
        min: 1,
        max: 1,
        continuation: { id: 'switch-seat-active', data: { targetSeat: seat } },
      };
      break;
    }
    case 'kieran': {
      const options: { id: string; label: string; detail?: string }[] = [
        { id: 'kieran-dmg', label: '+30 Damage vs Pokémon ex', detail: "Your attacks deal +30 to opponent's Active Pokémon ex this turn." },
      ];
      if (getBenchedPokemon(state, seat).length > 0) {
        options.unshift({ id: 'kieran-switch', label: 'Switch Active Pokémon', detail: 'Switch your Active Pokémon with 1 of your Benched Pokémon.' });
      }
      state.pending = {
        kind: 'PICK_OPTION',
        seat,
        sourceCardId: card.cardId,
        purpose: 'kieran-mode',
        prompt: 'Kieran: Choose 1 effect.',
        options,
        continuation: { id: 'kieran-choice', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'black-belts-training': {
      state.turnEffects.push({
        kind: 'BONUS_DAMAGE_VS_EX',
        seat,
        amount: 40,
        expiresAfterTurn: state.turn,
      });
      break;
    }
    case 'premium-power-pro': {
      state.turnEffects.push({
        kind: 'BONUS_DAMAGE_FIGHTING',
        seat,
        amount: 30,
        expiresAfterTurn: state.turn,
      });
      break;
    }
    case 'buddy-buddy-poffin': {
      const slots = p.bench.filter(b => b === null).length;
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'poffin',
        'Buddy-Buddy Poffin: Search deck for up to 2 Basic Pokémon (70 HP or less) onto your Bench.',
        d => d.supertype === 'Pokemon' && d.stage === 'Basic' && (d.hp || 0) <= 70,
        Math.min(2, slots),
        { id: 'deck-to-bench-shuffle', data: {} }
      );
      break;
    }
    case 'precious-trolley': {
      const slots = p.bench.filter(b => b === null).length;
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'precious-trolley',
        'Precious Trolley: Search deck for any number of Basic Pokémon onto your Bench.',
        d => d.supertype === 'Pokemon' && d.stage === 'Basic',
        slots,
        { id: 'deck-to-bench-shuffle', data: {} }
      );
      break;
    }
    case 'poke-pad': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'poke-pad',
        'Poké Pad: Search deck for a non-Rule-Box Pokémon into your hand.',
        d => d.supertype === 'Pokemon' && !hasRuleBox(d),
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'tera-orb': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'tera-orb',
        'Tera Orb: Search deck for a Tera Pokémon into your hand.',
        d => d.supertype === 'Pokemon' && d.tags.includes('tera'),
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'cyrano': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'cyrano',
        'Cyrano: Search deck for up to 3 Pokémon ex into your hand.',
        d => d.supertype === 'Pokemon' && hasRuleBox(d),
        3,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'team-rockets-petrel': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'petrel',
        "Team Rocket's Petrel: Search deck for any Trainer card into your hand.",
        d => d.supertype === 'Trainer',
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'team-rockets-transceiver': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'transceiver',
        "Team Rocket's Transceiver: Search deck for a Team Rocket Supporter into your hand.",
        d => d.supertype === 'Trainer' && d.trainerSubtype === 'Supporter' && d.tags.includes('team-rocket'),
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'fighting-gong': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'fighting-gong',
        'Fighting Gong: Search deck for a Basic Fighting Pokémon or Basic Fighting Energy into your hand.',
        d =>
          (d.supertype === 'Pokemon' && d.stage === 'Basic' && d.energyType === 'Fighting') ||
          (d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Fighting'),
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'ethans-adventure': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'ethans-adventure',
        "Ethan's Adventure: Search deck for up to 3 in any mix of Ethan's Pokémon and Basic Fire Energy.",
        d =>
          (d.supertype === 'Pokemon' && d.tags.includes('ethans')) ||
          (d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Fire'),
        3,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'ultra-ball': {
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'ultra-ball-cost',
        prompt: 'Ultra Ball: Choose 2 cards from your hand to discard.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: p.hand.map(c => c.uid),
        min: 2,
        max: 2,
        continuation: { id: 'ultra-ball-search', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'secret-box': {
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'secret-box-cost',
        prompt: 'Secret Box: Choose 3 cards from your hand to discard.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: p.hand.map(c => c.uid),
        min: 3,
        max: 3,
        continuation: { id: 'secret-box-step', data: { sourceCardId: card.cardId, step: 0 } },
      };
      break;
    }
    case 'iriss-fighting-spirit': {
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'iris-cost',
        prompt: "Iris's Fighting Spirit: Choose 1 card from your hand to discard, then draw up to 6.",
        zone: 'hand',
        cards: [...p.hand],
        validUids: p.hand.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'iris-draw', data: {} },
      };
      break;
    }
    case 'hilda': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'hilda-evo',
        'Hilda (1/2): Search deck for up to 1 Evolution Pokémon into your hand.',
        d => d.supertype === 'Pokemon' && (d.stage === 'Stage1' || d.stage === 'Stage2'),
        1,
        { id: 'hilda-step-2', data: { sourceCardId: card.cardId } }
      );
      break;
    }
    case 'dawn': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'dawn-basic',
        'Dawn (1/3): Search deck for up to 1 Basic Pokémon.',
        d => d.supertype === 'Pokemon' && d.stage === 'Basic',
        1,
        { id: 'dawn-step', data: { sourceCardId: card.cardId, step: 1 } }
      );
      break;
    }
    case 'adventure-lantern': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'lantern-fire',
        'Adventure Lantern (1/2): Search deck for 1 Basic Fire Energy.',
        d => d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Fire',
        1,
        { id: 'lantern-step-2', data: { sourceCardId: card.cardId } }
      );
      break;
    }
    case 'brocks-scouting': {
      state.pending = {
        kind: 'PICK_OPTION',
        seat,
        sourceCardId: card.cardId,
        purpose: 'brock-mode',
        prompt: "Brock's Scouting: Choose what to search for.",
        options: [
          { id: 'brock-basic', label: 'Up to 2 Basic Pokémon', detail: 'Search deck for up to 2 Basic Pokémon into hand.' },
          { id: 'brock-evo', label: '1 Evolution Pokémon', detail: 'Search deck for 1 Stage 1 or Stage 2 Pokémon into hand.' },
        ],
        continuation: { id: 'brock-choice', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'crispin': {
      openDeckSearch(
        state,
        seat,
        card.cardId,
        'crispin-1',
        'Crispin (1/2): Choose 1st Basic Energy (goes to hand; 2nd attaches to a Pokémon).',
        d => d.supertype === 'Energy' && d.energySubtype === 'Basic',
        1,
        { id: 'crispin-step-2', data: { sourceCardId: card.cardId } }
      );
      break;
    }
    case 'night-stretcher': {
      const valid = p.discard.filter(c => {
        const d = getCard(c.cardId);
        return d.supertype === 'Pokemon' || (d.supertype === 'Energy' && d.energySubtype === 'Basic');
      });
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'night-stretcher',
        prompt: 'Night Stretcher: Choose 1 Pokémon or Basic Energy from discard to add to hand.',
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'discard-to-hand', data: {} },
      };
      break;
    }
    case 'lanas-aid': {
      const valid = p.discard.filter(c => {
        const d = getCard(c.cardId);
        return (d.supertype === 'Pokemon' && !hasRuleBox(d)) || (d.supertype === 'Energy' && d.energySubtype === 'Basic');
      });
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'lanas-aid',
        prompt: "Lana's Aid: Choose up to 3 non-Rule-Box Pokémon and/or Basic Energy from discard to hand.",
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: 1,
        max: Math.min(3, valid.length),
        continuation: { id: 'discard-to-hand', data: {} },
      };
      break;
    }
    case 'sacred-ash': {
      const valid = p.discard.filter(c => getCard(c.cardId).supertype === 'Pokemon');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'sacred-ash',
        prompt: 'Sacred Ash: Choose up to 5 Pokémon from discard to shuffle into your deck.',
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: Math.min(1, valid.length),
        max: Math.min(5, valid.length),
        continuation: { id: 'discard-to-deck-shuffle', data: {} },
      };
      break;
    }
    case 'energy-recycler': {
      const valid = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'energy-recycler',
        prompt: 'Energy Recycler: Choose up to 5 Basic Energy from discard to shuffle into your deck.',
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: Math.min(1, valid.length),
        max: Math.min(5, valid.length),
        continuation: { id: 'discard-to-deck-shuffle', data: {} },
      };
      break;
    }
    case 'rosas-encouragement': {
      const valid = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'rosa-energy',
        prompt: "Rosa's Encouragement: Choose up to 2 Basic Energy from discard to attach to a Stage 2 Pokémon.",
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: 1,
        max: Math.min(2, valid.length),
        continuation: { id: 'rosa-target', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'ns-pp-up': {
      const valid = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'ns-pp-up-energy',
        prompt: "N's PP Up: Choose 1 Basic Energy from discard to attach to a Benched N's Pokémon.",
        zone: 'discard',
        cards: [...p.discard],
        validUids: valid.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'ns-pp-up-target', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'crushing-hammer': {
      const heads = flipCoin(state);
      emit(state, seat, 'COIN_TOSS', `Crushing Hammer coin flip: ${heads ? 'Heads!' : 'Tails (no effect).'}`, { heads });
      if (heads) {
        const oppMons = getAllPokemon(state, oppSeat).filter(m => m.energy.length > 0);
        if (oppMons.length > 0) {
          state.pending = {
            kind: 'PICK_POKEMON',
            seat,
            sourceCardId: card.cardId,
            purpose: 'crushing-hammer-mon',
            prompt: "Crushing Hammer: Choose 1 of opponent's Pokémon to discard an Energy from.",
            targetSeat: oppSeat,
            validUids: oppMons.map(m => m.uid),
            min: 1,
            max: 1,
            continuation: { id: 'discard-energy-from-mon', data: { sourceCardId: card.cardId, targetSeat: oppSeat } },
          };
        }
      }
      break;
    }
    case 'rare-candy': {
      const stage2InHand = p.hand.filter(c => {
        const d = getCard(c.cardId);
        return d.supertype === 'Pokemon' && d.stage === 'Stage2' && getAllPokemon(state, seat).some(t => canEvolveTarget(state, seat, d, t, true).ok);
      });
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'rare-candy-evo',
        prompt: 'Rare Candy: Choose the Stage 2 Pokémon in your hand to evolve into.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: stage2InHand.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'rare-candy-target', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    case 'redeemable-ticket': {
      const remaining = p.prizes.filter((c): c is CardInstance => c !== null);
      const count = remaining.length;
      if (count > 0) {
        shuffleInPlace(state, remaining);
        p.deck.push(...remaining);
        p.prizes = [null, null, null, null, null, null];
        for (let i = 0; i < count && p.deck.length > 0; i++) {
          p.prizes[i] = p.deck.shift()!;
        }
        emit(state, seat, 'DECK_SHUFFLE', `${p.name} cycled ${count} Prize cards via Redeemable Ticket.`);
      }
      break;
    }
    case 'wallys-compassion': {
      const targets = getAllPokemon(state, seat).filter(m => getCard(m.cardId).ruleBox === 'mega-ex' && m.damage > 0);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'wally-heal',
        prompt: "Wally's Compassion: Choose a Mega Evolution Pokémon ex to fully heal (its Energy returns to hand).",
        targetSeat: seat,
        validUids: targets.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'wally-apply', data: {} },
      };
      break;
    }
    case 'scoop-up-cyclone': {
      const targets = getAllPokemon(state, seat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'scoop-up',
        prompt: 'Scoop Up Cyclone: Choose 1 of your Pokémon to return (with all attached cards) to your hand.',
        targetSeat: seat,
        validUids: targets.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'scoop-up-apply', data: {} },
      };
      break;
    }
    case 'energy-switch': {
      const sources = getAllPokemon(state, seat).filter(m => m.energy.some(e => getCard(e.cardId).energySubtype === 'Basic'));
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'energy-switch-from',
        prompt: 'Energy Switch: Choose the Pokémon to move a Basic Energy FROM.',
        targetSeat: seat,
        validUids: sources.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'move-energy-pick-card', data: { sourceCardId: card.cardId, basicOnly: true, grassOnly: false } },
      };
      break;
    }
    case 'bug-catching-set': {
      const top = p.deck.splice(0, Math.min(7, p.deck.length));
      const valid = top.filter(c => {
        const d = getCard(c.cardId);
        return (d.supertype === 'Pokemon' && d.energyType === 'Grass') || (d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Grass');
      });
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'bug-catching-set',
        prompt: 'Bug Catching Set: Take up to 2 Grass Pokémon / Basic Grass Energy from the top 7 cards.',
        zone: 'top-deck',
        cards: top,
        validUids: valid.map(c => c.uid),
        min: 0,
        max: Math.min(2, valid.length),
        continuation: { id: 'top-deck-pick-shuffle', data: { pool: top } },
      };
      break;
    }
    case 'pokegear-30': {
      const top = p.deck.splice(0, Math.min(7, p.deck.length));
      const valid = top.filter(c => getCard(c.cardId).trainerSubtype === 'Supporter');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'pokegear-30',
        prompt: 'Pokégear 3.0: Take up to 1 Supporter from the top 7 cards.',
        zone: 'top-deck',
        cards: top,
        validUids: valid.map(c => c.uid),
        min: 0,
        max: Math.min(1, valid.length),
        continuation: { id: 'top-deck-pick-shuffle', data: { pool: top } },
      };
      break;
    }
    case 'janines-secret-art': {
      const darkMons = getAllPokemon(state, seat).filter(m => getCard(m.cardId).energyType === 'Darkness');
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: card.cardId,
        purpose: 'janine-targets',
        prompt: "Janine's Secret Art: Choose up to 2 Darkness Pokémon to attach Basic Darkness Energy from deck (Active becomes Poisoned).",
        targetSeat: seat,
        validUids: darkMons.map(m => m.uid),
        min: 1,
        max: Math.min(2, darkMons.length),
        continuation: { id: 'janine-apply', data: {} },
      };
      break;
    }
    case 'blowtorch': {
      const fires = p.hand.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fire');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: card.cardId,
        purpose: 'blowtorch-cost',
        prompt: 'Blowtorch: Discard 1 Basic Fire Energy from your hand.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: fires.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'blowtorch-choose-target', data: { sourceCardId: card.cardId } },
      };
      break;
    }
    default:
      break;
  }
}

// ============================================================================
// ABILITY EXECUTION
// ============================================================================

export function canActivateAbility(
  state: GameState,
  seat: Seat,
  pokemon: PokemonInPlay,
  abilityIndex: number
): boolean {
  const def = getCard(pokemon.cardId);
  const ab = def.abilities?.[abilityIndex];
  if (!ab || ab.trigger !== 'activated') return false;
  if (!isAbilityActive(state, seat, pokemon, ab.id)) return false;

  const p = state.players[seat];
  if (!ab.unlimited && pokemon.abilitiesUsedThisTurn.includes(ab.id)) return false;
  if (ab.oncePerTurnTag && p.usedGlobalAbilityTags.includes(ab.oncePerTurnTag)) return false;

  switch (ab.id) {
    case 'recon-directive':
      return p.deck.length > 0;
    case 'adrena-brain': {
      const hasDark = pokemon.energy.some(e => getCard(e.cardId).provides === 'Darkness' || getCard(e.cardId).specialEnergyId === 'neo-upper-energy');
      const hasMyDamaged = getAllPokemon(state, seat).some(m => m.damage > 0);
      const hasOpp = getAllPokemon(state, otherSeat(seat)).length > 0;
      return hasDark && hasMyDamaged && hasOpp;
    }
    case 'run-away-draw':
      return p.deck.length > 0 && getAllPokemon(state, seat).length > 1;
    case 'flip-the-script':
      return p.koLastOpponentTurn && p.deck.length > 0;
    case 'trade':
      return p.hand.length >= 1 && p.deck.length > 0;
    case 'subjugating-chains':
      return getBenchedPokemon(state, seat).some(
        b => getCard(b.cardId).energyType === 'Darkness' && getCard(b.cardId).name !== 'Pecharunt ex'
      );
    case 'champions-call':
    case 'bonded-by-the-journey':
    case 'metallic-signal':
      return p.deck.length > 0;
    case 'lunar-cycle': {
      const hasSolrock = getAllPokemon(state, seat).some(m => getCard(m.cardId).name === 'Solrock');
      const hasFightInHand = p.hand.some(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fighting');
      return hasSolrock && hasFightInHand && p.deck.length > 0;
    }
    case 'teal-dance':
    case 'ripening-charge':
      return p.hand.some(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Grass');
    case 'solar-transfer': {
      const mons = getAllPokemon(state, seat);
      return mons.length >= 2 && mons.some(m => m.energy.some(e => getCard(e.cardId).energySubtype === 'Basic' && getCard(e.cardId).provides === 'Grass'));
    }
    case 'sinister-surge':
      return p.deck.length > 0 && getBenchedPokemon(state, seat).some(b => getCard(b.cardId).energyType === 'Darkness');
    case 'attract-customers':
      return p.active?.uid === pokemon.uid && p.deck.length > 0;
    case 'metal-maker':
      return p.deck.length > 0;
    case 'run-errand':
      return p.active?.uid === pokemon.uid && p.deck.length > 0;
    case 'golden-flame': {
      const hasFire = p.hand.some(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fire');
      const hasBenchEthan = getBenchedPokemon(state, seat).some(b => getCard(b.cardId).tags.includes('ethans'));
      return hasFire && hasBenchEthan;
    }
    default:
      return false;
  }
}

export function runActivatedAbility(
  state: GameState,
  seat: Seat,
  pokemon: PokemonInPlay,
  abilityIndex: number
): void {
  const def = getCard(pokemon.cardId);
  const ab = def.abilities![abilityIndex];
  const p = state.players[seat];
  const oppSeat = otherSeat(seat);

  if (!ab.unlimited) pokemon.abilitiesUsedThisTurn.push(ab.id);
  if (ab.oncePerTurnTag) p.usedGlobalAbilityTags.push(ab.oncePerTurnTag);

  emit(state, seat, 'ABILITY', `${p.name} used ${def.name}'s ${ab.name}.`, {
    pokemonUid: pokemon.uid,
    cardId: pokemon.cardId,
    abilityId: ab.id,
    abilityName: ab.name,
  });

  switch (ab.id) {
    case 'recon-directive': {
      const top = p.deck.splice(0, Math.min(2, p.deck.length));
      if (top.length === 1) {
        p.hand.push(top[0]);
      } else if (top.length === 2) {
        state.pending = {
          kind: 'PICK_CARDS',
          seat,
          sourceCardId: pokemon.cardId,
          purpose: 'recon-directive',
          prompt: 'Recon Directive: Choose 1 card to add to hand (the other goes to the bottom of your deck).',
          zone: 'top-deck',
          cards: top,
          validUids: top.map(c => c.uid),
          min: 1,
          max: 1,
          continuation: { id: 'recon-pick', data: { pool: top } },
        };
      }
      break;
    }
    case 'adrena-brain': {
      const myDamaged = getAllPokemon(state, seat).filter(m => m.damage > 0);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'adrena-source',
        prompt: 'Adrena-Brain: Choose 1 of your damaged Pokémon to move up to 3 damage counters FROM.',
        targetSeat: seat,
        validUids: myDamaged.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'adrena-pick-target', data: { sourceCardId: pokemon.cardId } },
      };
      break;
    }
    case 'run-away-draw': {
      const drawn = drawCards(state, seat, 3);
      if (drawn.length > 0) {
        const wasActive = p.active?.uid === pokemon.uid;
        removePokemonFromBoard(state, seat, pokemon.uid);
        p.deck.push(...refreshHiddenUids(state, collectPokemonCards(pokemon)));
        shuffleDeck(state, seat);
        if (wasActive) {
          const bench = getBenchedPokemon(state, seat);
          if (bench.length > 0) {
            state.pending = {
              kind: 'CHOOSE_NEW_ACTIVE',
              seat,
              prompt: 'Run Away Draw: Choose a new Active Pokémon from your Bench.',
              validBenchUids: bench.map(b => b.uid),
              afterStep: 'continue-main',
            };
          }
        }
      }
      break;
    }
    case 'flip-the-script': {
      drawCards(state, seat, 3);
      break;
    }
    case 'run-errand': {
      drawCards(state, seat, 2);
      break;
    }
    case 'trade': {
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'trade-cost',
        prompt: 'Trade: Discard 1 card from your hand to draw 2 cards.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: p.hand.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'discard-then-draw', data: { drawCount: 2 } },
      };
      break;
    }
    case 'lunar-cycle': {
      const fighting = p.hand.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fighting');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'lunar-cycle-cost',
        prompt: 'Lunar Cycle: Discard 1 Basic Fighting Energy from your hand to draw 3 cards.',
        zone: 'hand',
        cards: [...p.hand],
        validUids: fighting.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'discard-then-draw', data: { drawCount: 3 } },
      };
      break;
    }
    case 'subjugating-chains': {
      const darkBench = getBenchedPokemon(state, seat).filter(
        b => getCard(b.cardId).energyType === 'Darkness' && getCard(b.cardId).name !== 'Pecharunt ex'
      );
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'subjugating-chains',
        prompt: 'Subjugating Chains: Choose a Benched Darkness Pokémon to switch to Active (it becomes Poisoned).',
        targetSeat: seat,
        validUids: darkBench.map(b => b.uid),
        min: 1,
        max: 1,
        continuation: { id: 'subjugating-chains-apply', data: {} },
      };
      break;
    }
    case 'champions-call': {
      openDeckSearch(
        state,
        seat,
        pokemon.cardId,
        'champions-call',
        "Champion's Call: Search deck for a Cynthia's Pokémon into your hand.",
        d => d.supertype === 'Pokemon' && d.tags.includes('cynthias'),
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'bonded-by-the-journey': {
      openDeckSearch(
        state,
        seat,
        pokemon.cardId,
        'bonded-by-the-journey',
        "Bonded by the Journey: Search deck for an Ethan's Adventure into your hand.",
        d => d.name === "Ethan's Adventure",
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'metallic-signal': {
      openDeckSearch(
        state,
        seat,
        pokemon.cardId,
        'metallic-signal',
        'Metallic Signal: Search deck for up to 2 Evolution Metal Pokémon into your hand.',
        d => d.supertype === 'Pokemon' && d.energyType === 'Metal' && (d.stage === 'Stage1' || d.stage === 'Stage2'),
        2,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'teal-dance': {
      const grass = p.hand.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Grass');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'teal-dance',
        prompt: 'Teal Dance: Choose a Basic Grass Energy from hand to attach to Teal Mask Ogerpon ex (then draw 1).',
        zone: 'hand',
        cards: [...p.hand],
        validUids: grass.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'teal-dance-apply', data: { targetUid: pokemon.uid } },
      };
      break;
    }
    case 'ripening-charge': {
      const grass = p.hand.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Grass');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'ripening-charge-card',
        prompt: 'Ripening Charge: Choose a Basic Grass Energy from hand to attach (and heal 30).',
        zone: 'hand',
        cards: [...p.hand],
        validUids: grass.map(c => c.uid),
        min: 1,
        max: 1,
        continuation: { id: 'ripening-charge-target', data: { sourceCardId: pokemon.cardId } },
      };
      break;
    }
    case 'solar-transfer': {
      const sources = getAllPokemon(state, seat).filter(m =>
        m.energy.some(e => getCard(e.cardId).energySubtype === 'Basic' && getCard(e.cardId).provides === 'Grass')
      );
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'solar-transfer-from',
        prompt: 'Solar Transfer: Choose a Pokémon to move a Basic Grass Energy FROM.',
        targetSeat: seat,
        validUids: sources.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'move-energy-pick-card', data: { sourceCardId: pokemon.cardId, basicOnly: true, grassOnly: true } },
      };
      break;
    }
    case 'sinister-surge': {
      openDeckSearch(
        state,
        seat,
        pokemon.cardId,
        'sinister-surge-card',
        'Sinister Surge: Search deck for a Basic Darkness Energy to attach to a Benched Darkness Pokémon (+2 damage counters).',
        d => d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Darkness',
        1,
        { id: 'sinister-surge-target', data: { sourceCardId: pokemon.cardId } }
      );
      break;
    }
    case 'attract-customers': {
      const top = p.deck.splice(0, Math.min(6, p.deck.length));
      const valid = top.filter(c => getCard(c.cardId).trainerSubtype === 'Supporter');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'attract-customers',
        prompt: 'Attract Customers: Choose up to 1 Supporter from the top 6 cards of your deck.',
        zone: 'top-deck',
        cards: top,
        validUids: valid.map(c => c.uid),
        min: 0,
        max: Math.min(1, valid.length),
        continuation: { id: 'top-deck-pick-shuffle', data: { pool: top } },
      };
      break;
    }
    case 'metal-maker': {
      const top = p.deck.splice(0, Math.min(4, p.deck.length));
      const valid = top.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Metal');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'metal-maker',
        prompt: 'Metal Maker: Choose any Basic Metal Energy from the top 4 cards to attach to your Pokémon.',
        zone: 'top-deck',
        cards: top,
        validUids: valid.map(c => c.uid),
        min: 0,
        max: valid.length,
        continuation: { id: 'metal-maker-attach', data: { sourceCardId: pokemon.cardId, pool: top } },
      };
      break;
    }
    case 'golden-flame': {
      const fires = p.hand.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fire');
      state.pending = {
        kind: 'PICK_CARDS',
        seat,
        sourceCardId: pokemon.cardId,
        purpose: 'golden-flame-cards',
        prompt: "Golden Flame: Choose up to 2 Basic Fire Energy from hand to attach to a Benched Ethan's Pokémon.",
        zone: 'hand',
        cards: [...p.hand],
        validUids: fires.map(c => c.uid),
        min: 1,
        max: Math.min(2, fires.length),
        continuation: { id: 'golden-flame-target', data: { sourceCardId: pokemon.cardId } },
      };
      break;
    }
    default:
      void oppSeat;
      break;
  }
}

export function triggerOnBenchFromHand(state: GameState, seat: Seat, mon: PokemonInPlay): void {
  const def = getCard(mon.cardId);
  const p = state.players[seat];

  if (
    def.abilities?.some(a => a.id === 'last-ditch-catch') &&
    isAbilityActive(state, seat, mon, 'last-ditch-catch') &&
    !p.usedGlobalAbilityTags.includes('last-ditch') &&
    p.deck.length > 0
  ) {
    state.pending = {
      kind: 'PICK_OPTION',
      seat,
      sourceCardId: mon.cardId,
      purpose: 'last-ditch-confirm',
      prompt: 'Meowth ex — Last-Ditch Catch: Search your deck for a Supporter card?',
      options: [
        { id: 'yes', label: 'Use Last-Ditch Catch', detail: 'Search deck for 1 Supporter into hand.' },
        { id: 'no', label: 'Decline', detail: 'Do not use the Ability.' },
      ],
      continuation: { id: 'last-ditch-choice', data: { sourceCardId: mon.cardId } },
    };
    return;
  }

  if (
    def.abilities?.some(a => a.id === 'rulers-roar') &&
    isAbilityActive(state, seat, mon, 'rulers-roar') &&
    p.deck.length > 0
  ) {
    state.pending = {
      kind: 'PICK_OPTION',
      seat,
      sourceCardId: mon.cardId,
      purpose: 'rulers-roar-confirm',
      prompt: "Mega Rayquaza ex — Ruler's Roar: Look at top 4 cards and attach 1 Basic Energy to Mega Rayquaza ex?",
      options: [
        { id: 'yes', label: "Use Ruler's Roar", detail: 'Look at top 4 cards and attach 1 Basic Energy found.' },
        { id: 'no', label: 'Decline', detail: 'Do not use the Ability.' },
      ],
      continuation: { id: 'rulers-roar-choice', data: { sourceCardId: mon.cardId, targetUid: mon.uid } },
    };
  }
}

export function triggerOnEvolveFromHand(state: GameState, seat: Seat, mon: PokemonInPlay): void {
  const def = getCard(mon.cardId);
  const oppSeat = otherSeat(seat);
  const oppBench = getBenchedPokemon(state, oppSeat);

  if (
    def.abilities?.some(a => a.id === 'heave-ho-catcher') &&
    isAbilityActive(state, seat, mon, 'heave-ho-catcher') &&
    oppBench.length > 0
  ) {
    state.pending = {
      kind: 'PICK_OPTION',
      seat,
      sourceCardId: mon.cardId,
      purpose: 'heave-ho-confirm',
      prompt: "Hariyama — Heave-Ho Catcher: Switch 1 of opponent's Benched Pokémon to Active?",
      options: [
        { id: 'yes', label: 'Use Heave-Ho Catcher', detail: "Choose an opponent's Benched Pokémon to bring Active." },
        { id: 'no', label: 'Decline', detail: 'Keep opponent Active as-is.' },
      ],
      continuation: { id: 'heave-ho-choice', data: { sourceCardId: mon.cardId } },
    };
  }
}

// ============================================================================
// ATTACK EXECUTION
// ============================================================================

export function executeAttack(
  state: GameState,
  seat: Seat,
  attacker: PokemonInPlay,
  atk: AttackDef,
  copiedFromCardId?: string
): void {
  const oppSeat = otherSeat(seat);
  const p = state.players[seat];
  const opp = state.players[oppSeat];
  const defender = opp.active;
  if (!defender) return;

  const atkDef = getCard(attacker.cardId);
  emit(
    state,
    seat,
    'ATTACK',
    `${atkDef.name} used ${atk.name}${copiedFromCardId ? ` (copied from ${getCard(copiedFromCardId).name})` : ''}!`,
    {
      attackerUid: attacker.uid,
      attackerCardId: attacker.cardId,
      defenderUid: defender.uid,
      attackId: atk.id,
      attackName: atk.name,
      energyType: atkDef.energyType,
    }
  );

  // Night Joker: pick an attack from a Benched N's Pokémon
  if (atk.id === 'night-joker') {
    const benchNs = getBenchedPokemon(state, seat).filter(b => getCard(b.cardId).tags.includes('ns'));
    const options: { id: string; label: string; detail?: string }[] = [];
    for (const b of benchNs) {
      const bd = getCard(b.cardId);
      (bd.attacks || []).forEach((ba, idx) => {
        if (ba.id === 'night-joker') return;
        options.push({
          id: `${b.uid}::${idx}`,
          label: `${bd.name}: ${ba.name} (${ba.baseDamage}${ba.damageModifier || ''})`,
          detail: ba.summary,
        });
      });
    }
    if (options.length > 0) {
      state.pending = {
        kind: 'PICK_OPTION',
        seat,
        sourceCardId: attacker.cardId,
        purpose: 'night-joker',
        prompt: "Night Joker: Choose an attack from 1 of your Benched N's Pokémon to use.",
        options,
        continuation: { id: 'night-joker-exec', data: { attackerUid: attacker.uid } },
      };
      return;
    }
    return;
  }

  // Cruel Arrow: choose ANY opponent Pokémon for 100 damage
  if (atk.id === 'cruel-arrow') {
    const oppMons = getAllPokemon(state, oppSeat);
    state.pending = {
      kind: 'PICK_POKEMON',
      seat,
      sourceCardId: attacker.cardId,
      purpose: 'cruel-arrow',
      prompt: "Cruel Arrow: Choose 1 of opponent's Pokémon to deal 100 damage to.",
      targetSeat: oppSeat,
      validUids: oppMons.map(m => m.uid),
      min: 1,
      max: 1,
      continuation: { id: 'cruel-arrow-apply', data: { attackerUid: attacker.uid, attackName: atk.name } },
    };
    return;
  }

  // Metallic Hammer: optional discard 3 Metal Energy for +150 damage
  if (atk.id === 'metallic-hammer') {
    const metalCards = attacker.energy.filter(e => {
      const ed = getCard(e.cardId);
      return ed.provides === 'Metal' || (ed.specialEnergyId === 'neo-upper-energy' && atkDef.stage === 'Stage2');
    });
    if (metalCards.length >= 3) {
      state.pending = {
        kind: 'PICK_OPTION',
        seat,
        sourceCardId: attacker.cardId,
        purpose: 'metallic-hammer-opt',
        prompt: 'Metallic Hammer: Discard 3 Metal Energy from Metagross to deal 300 damage instead of 150?',
        options: [
          { id: 'boost', label: 'Discard 3 Metal Energy (300 damage)', detail: 'Discards 3 Metal Energy for +150 damage.' },
          { id: 'base', label: 'Keep Energy (150 damage)', detail: 'Deal base 150 damage without discarding.' },
        ],
        continuation: { id: 'metallic-hammer-exec', data: { attackerUid: attacker.uid } },
      };
      return;
    }
  }

  // Compute dynamic base damage
  let baseDmg = atk.baseDamage;
  switch (atk.id) {
    case 'tenacious-tail': {
      const oppExCount = getAllPokemon(state, oppSeat).filter(m => hasRuleBox(getCard(m.cardId))).length;
      baseDmg = 60 * oppExCount;
      break;
    }
    case 'irritated-outburst': {
      const oppPrizesTaken = 6 - opp.prizes.filter(Boolean).length;
      baseDmg = 60 * oppPrizesTaken;
      break;
    }
    case 'raging-curse': {
      const benchCynthias = getBenchedPokemon(state, seat).filter(m => getCard(m.cardId).tags.includes('cynthias'));
      const totalCounters = benchCynthias.reduce((s, m) => s + Math.floor(m.damage / 10), 0);
      baseDmg = 10 * totalCounters;
      break;
    }
    case 'buddy-blast': {
      const advCount = p.discard.filter(c => getCard(c.cardId).name === "Ethan's Adventure").length;
      baseDmg = 40 + 60 * advCount;
      break;
    }
    case 'cosmic-beam': {
      const hasLunatone = getBenchedPokemon(state, seat).some(m => getCard(m.cardId).name === 'Lunatone');
      if (!hasLunatone) {
        emit(state, seat, 'EFFECT_BLOCKED', 'Cosmic Beam did nothing without Lunatone on the Bench.');
        baseDmg = 0;
      }
      break;
    }
    case 'myriad-leaf-shower': {
      const count = countTotalEnergyUnits(state, seat, attacker) + countTotalEnergyUnits(state, oppSeat, defender);
      baseDmg = 30 + 30 * count;
      break;
    }
    case 'jewel-breaker': {
      if (getCard(defender.cardId).tags.includes('tera')) baseDmg += 230;
      break;
    }
    case 'tumbling-attack': {
      const heads = flipCoin(state);
      emit(state, seat, 'COIN_TOSS', `Tumbling Attack flip: ${heads ? 'Heads (+20)' : 'Tails'}.`, { heads });
      if (heads) baseDmg += 20;
      break;
    }
    case 'do-the-wave': {
      baseDmg = 20 * getBenchedPokemon(state, seat).length;
      break;
    }
    case 'syrup-storm': {
      const gCount = getAllPokemon(state, seat).reduce((s, m) => s + countEnergyOfTypes(state, seat, m, ['G']), 0);
      baseDmg = 30 + 30 * gCount;
      break;
    }
    case 'hungry-jaws': {
      if (attacker.damage > 0) baseDmg += 150;
      break;
    }
    case 'maximum-drilling': {
      const totalUnits = countTotalEnergyUnits(state, seat, attacker);
      if (totalUnits >= atk.cost.length + 2) baseDmg += 130;
      break;
    }
    case 'rapid-fire-combo': {
      let headsCount = 0;
      while (flipCoin(state) && headsCount < 12) {
        headsCount++;
      }
      emit(state, seat, 'COIN_TOSS', `Rapid-Fire Combo flipped ${headsCount} heads (+${headsCount * 50}).`, {
        headsCount,
      });
      baseDmg += 50 * headsCount;
      break;
    }
    case 'storm-emerald': {
      const rlCount = getAllPokemon(state, seat).reduce((s, m) => s + countEnergyOfTypes(state, seat, m, ['R', 'L']), 0);
      baseDmg = 50 * rlCount;
      break;
    }
    default:
      break;
  }

  // Apply primary attack damage to Active defender
  if (baseDmg > 0) {
    applyAttackDamage(state, seat, attacker, oppSeat, defender, baseDmg, {
      ignoreWeakness: atk.ignoreWeakness,
      ignoreResistance: atk.ignoreResistance,
      ignoreDefenderEffects: atk.ignoreDefenderEffects,
      attackName: atk.name,
    });
  }

  // Secondary attack effects
  switch (atk.id) {
    case 'phantom-dive': {
      const oppBench = getBenchedPokemon(state, oppSeat);
      if (oppBench.length > 0) {
        state.pending = {
          kind: 'DISTRIBUTE_COUNTERS',
          seat,
          sourceCardId: attacker.cardId,
          purpose: 'phantom-dive',
          prompt: "Phantom Dive: Distribute 6 damage counters across opponent's Benched Pokémon.",
          targetSeat: oppSeat,
          validTargetUids: oppBench.map(b => b.uid),
          totalCounters: 6,
          exact: true,
          continuation: { id: 'apply-distributed-counters', data: { sourceKind: 'attack', targetSeat: oppSeat } },
        };
        return;
      }
      break;
    }
    case 'itchy-pollen': {
      state.turnEffects.push({
        kind: 'ITEM_LOCK',
        seat: oppSeat,
        expiresAfterTurn: state.turn + 1,
      });
      emit(state, seat, 'STATUS', `${opp.name} cannot play Item cards on their next turn.`);
      break;
    }
    case 'mind-bend': {
      inflictCondition(state, seat, oppSeat, defender, 'Confused', true);
      break;
    }
    case 'dig': {
      const heads = flipCoin(state);
      emit(state, seat, 'COIN_TOSS', `Dig flip: ${heads ? 'Heads (protected next turn!)' : 'Tails'}.`, { heads });
      if (heads) {
        attacker.effects.push({ kind: 'PREVENT_ALL_DAMAGE_AND_EFFECTS', expiresAfterTurn: state.turn + 1 });
      }
      break;
    }
    case 'tuck-tail': {
      if (getBenchedPokemon(state, seat).length > 0) {
        removePokemonFromBoard(state, seat, attacker.uid);
        p.hand.push(...refreshHiddenUids(state, collectPokemonCards(attacker)));
        emit(state, seat, 'SWITCH', `${atkDef.name} and all attached cards returned to ${p.name}'s hand.`);
        state.koQueue.push({ newActiveSeat: seat, afterStep: 'end-turn' });
      }
      break;
    }
    case 'rampaging-thunder':
    case 'eon-blade': {
      attacker.effects.push({ kind: 'CANT_ATTACK_NEXT_TURN', expiresAfterTurn: state.turn + 2 });
      break;
    }
    case 'accelerating-stab':
    case 'mega-brave': {
      attacker.effects.push({
        kind: 'CANT_USE_ATTACK_NEXT_TURN',
        attackName: atk.name,
        expiresAfterTurn: state.turn + 2,
      });
      break;
    }
    case 'corkscrew-dive': {
      if (p.hand.length < 6 && p.deck.length > 0) {
        drawCards(state, seat, 6 - p.hand.length);
      }
      break;
    }
    case 'draconic-buster': {
      p.discard.push(...attacker.energy);
      attacker.energy = [];
      emit(state, seat, 'DISCARD', `Discarded all Energy from ${atkDef.name}.`);
      break;
    }
    case 'ember': {
      if (attacker.energy.length === 1) {
        p.discard.push(attacker.energy.pop()!);
      } else if (attacker.energy.length > 1) {
        state.pending = {
          kind: 'PICK_ENERGY',
          seat,
          sourceCardId: attacker.cardId,
          purpose: 'ember-discard',
          prompt: 'Ember: Choose 1 Energy to discard from this Pokémon.',
          pokemonUid: attacker.uid,
          pokemonSeat: seat,
          validEnergyUids: attacker.energy.map(e => e.uid),
          min: 1,
          max: 1,
          continuation: { id: 'discard-picked-energy', data: { pokemonUid: attacker.uid, pokemonSeat: seat } },
        };
        return;
      }
      break;
    }
    case 'aura-jab': {
      const bench = getBenchedPokemon(state, seat);
      const fightDisc = p.discard.filter(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Fighting');
      if (bench.length > 0 && fightDisc.length > 0) {
        state.pending = {
          kind: 'PICK_CARDS',
          seat,
          sourceCardId: attacker.cardId,
          purpose: 'aura-jab',
          prompt: 'Aura Jab: Choose up to 3 Basic Fighting Energy from discard to attach to your Benched Pokémon.',
          zone: 'discard',
          cards: [...p.discard],
          validUids: fightDisc.map(c => c.uid),
          min: 0,
          max: Math.min(3, fightDisc.length),
          continuation: { id: 'attach-discard-energy-to-bench-loop', data: { sourceCardId: attacker.cardId } },
        };
        return;
      }
      break;
    }
    case 'wild-press': {
      applyAttackDamage(state, seat, attacker, seat, attacker, 70, { isSelfDamage: true, attackName: atk.name });
      break;
    }
    case 'wood-hammer': {
      applyAttackDamage(state, seat, attacker, seat, attacker, 30, { isSelfDamage: true, attackName: atk.name });
      break;
    }
    case 'reckless-charge':
    case 'iron-tackle': {
      applyAttackDamage(state, seat, attacker, seat, attacker, 10, { isSelfDamage: true, attackName: atk.name });
      break;
    }
    case 'bind-down': {
      if (!hasRockyFightingEffectShield(defender) && !hasDigImmunity(state, defender)) {
        defender.effects.push({ kind: 'CANT_RETREAT_NEXT_TURN', expiresAfterTurn: state.turn + 1 });
      }
      break;
    }
    case 'jungle-dump': {
      healPokemon(state, seat, attacker, 30);
      break;
    }
    case 'shining-feathers': {
      for (const mon of getAllPokemon(state, seat)) {
        healPokemon(state, seat, mon, 50);
      }
      break;
    }
    case 'traverse-time': {
      if (p.deck.length > 0) {
        openDeckSearch(
          state,
          seat,
          attacker.cardId,
          'traverse-time',
          'Traverse Time: Search deck for up to 3 Grass Pokémon and/or Stadium cards into hand.',
          d => (d.supertype === 'Pokemon' && d.energyType === 'Grass') || d.trainerSubtype === 'Stadium',
          3,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
        return;
      }
      break;
    }
    case 'call-for-family': {
      const slots = p.bench.filter(b => b === null).length;
      if (slots > 0 && p.deck.length > 0) {
        openDeckSearch(
          state,
          seat,
          attacker.cardId,
          'call-for-family',
          'Call for Family: Search deck for up to 2 Basic Pokémon onto your Bench.',
          d => d.supertype === 'Pokemon' && d.stage === 'Basic',
          Math.min(2, slots),
          { id: 'deck-to-bench-shuffle', data: {} }
        );
        return;
      }
      break;
    }
    case 'growl': {
      if (!hasRockyFightingEffectShield(defender) && !hasDigImmunity(state, defender)) {
        defender.effects.push({ kind: 'DEAL_LESS_DAMAGE', amount: 20, expiresAfterTurn: state.turn + 1 });
      }
      break;
    }
    case 'push-down':
    case 'bounce-back': {
      const oppBench = getBenchedPokemon(state, oppSeat);
      if (oppBench.length > 0 && !hasRockyFightingEffectShield(defender) && !hasDigImmunity(state, defender)) {
        state.pending = {
          kind: 'PICK_POKEMON',
          seat: oppSeat,
          sourceCardId: attacker.cardId,
          purpose: 'opp-forced-switch',
          prompt: `${atk.name}: Choose a Benched Pokémon to switch into your Active Spot.`,
          targetSeat: oppSeat,
          validUids: oppBench.map(b => b.uid),
          min: 1,
          max: 1,
          continuation: { id: 'switch-seat-active', data: { targetSeat: oppSeat } },
        };
        return;
      }
      break;
    }
    case 'greedy-fang': {
      drawCards(state, seat, 2);
      break;
    }
    case 'undermine': {
      const milled = opp.deck.splice(0, Math.min(2, opp.deck.length));
      opp.discard.push(...milled);
      if (milled.length > 0) {
        emit(state, seat, 'DISCARD', `Undermine discarded ${milled.length} card(s) from ${opp.name}'s deck.`);
      }
      break;
    }
    case 'protect-charge': {
      attacker.effects.push({ kind: 'TAKE_LESS_DAMAGE', amount: 30, expiresAfterTurn: state.turn + 1 });
      break;
    }
    case 'talon-hunt': {
      if (p.deck.length > 0) {
        openDeckSearch(
          state,
          seat,
          attacker.cardId,
          'talon-hunt',
          'Talon Hunt: Search deck for up to 2 cards into your hand.',
          () => true,
          2,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
        return;
      }
      break;
    }
    case 'volt-cyclone': {
      const myBench = getBenchedPokemon(state, seat);
      if (myBench.length > 0 && attacker.energy.length > 0) {
        state.pending = {
          kind: 'PICK_ENERGY',
          seat,
          sourceCardId: attacker.cardId,
          purpose: 'volt-cyclone-energy',
          prompt: 'Volt Cyclone: Choose 1 Energy from Iron Thorns ex to move to a Benched Pokémon.',
          pokemonUid: attacker.uid,
          pokemonSeat: seat,
          validEnergyUids: attacker.energy.map(e => e.uid),
          min: 1,
          max: 1,
          continuation: { id: 'move-energy-pick-dest', data: { sourceCardId: attacker.cardId, fromUid: attacker.uid, benchOnly: true } },
        };
        return;
      }
      break;
    }
    default:
      break;
  }
}

// ============================================================================
// CONTINUATION DISPATCHER
// ============================================================================

export function resolveContinuation(
  state: GameState,
  seat: Seat,
  cont: Continuation,
  payload: { cardUids?: string[]; targetUids?: string[]; optionId?: string; allocations?: Record<string, number> }
): void {
  const p = state.players[seat];
  const oppSeat = otherSeat(seat);

  switch (cont.id) {
    case 'switch-seat-active': {
      const tSeat = cont.data.targetSeat as Seat;
      const uid = payload.targetUids?.[0];
      if (uid) switchActivePokemon(state, tSeat, uid, 'SWITCH');
      break;
    }
    case 'retreat-discard': {
      const benchUid = cont.data.benchUid as string;
      const act = p.active;
      if (act && payload.targetUids) {
        for (const euid of payload.targetUids) {
          const idx = act.energy.findIndex(e => e.uid === euid);
          if (idx >= 0) p.discard.push(act.energy.splice(idx, 1)[0]);
        }
        p.retreatedThisTurn = true;
        switchActivePokemon(state, seat, benchUid, 'RETREAT');
      }
      break;
    }
    case 'deck-to-hand-shuffle': {
      takeFromDeckToHand(state, seat, payload.cardUids || []);
      shuffleDeck(state, seat);
      break;
    }
    case 'deck-to-bench-shuffle': {
      takeFromDeckToBench(state, seat, payload.cardUids || []);
      shuffleDeck(state, seat);
      checkKnockOuts(state, 'continue-main');
      break;
    }
    case 'discard-to-hand': {
      for (const uid of payload.cardUids || []) {
        const idx = p.discard.findIndex(c => c.uid === uid);
        if (idx >= 0) p.hand.push(...refreshHiddenUids(state, [p.discard.splice(idx, 1)[0]]));
      }
      break;
    }
    case 'discard-to-deck-shuffle': {
      for (const uid of payload.cardUids || []) {
        const idx = p.discard.findIndex(c => c.uid === uid);
        if (idx >= 0) p.deck.push(...refreshHiddenUids(state, [p.discard.splice(idx, 1)[0]]));
      }
      shuffleDeck(state, seat);
      break;
    }
    case 'discard-then-draw': {
      for (const uid of payload.cardUids || []) {
        const c = removeFromHand(state, seat, uid);
        if (c) p.discard.push(c);
      }
      drawCards(state, seat, Number(cont.data.drawCount || 0));
      break;
    }
    case 'iris-draw': {
      for (const uid of payload.cardUids || []) {
        const c = removeFromHand(state, seat, uid);
        if (c) p.discard.push(c);
      }
      if (p.hand.length < 6) drawCards(state, seat, 6 - p.hand.length);
      break;
    }
    case 'ultra-ball-search': {
      for (const uid of payload.cardUids || []) {
        const c = removeFromHand(state, seat, uid);
        if (c) p.discard.push(c);
      }
      openDeckSearch(
        state,
        seat,
        String(cont.data.sourceCardId),
        'ultra-ball',
        'Ultra Ball: Search your deck for any Pokémon into your hand.',
        d => d.supertype === 'Pokemon',
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'secret-box-step': {
      const step = Number(cont.data.step);
      const sourceCardId = String(cont.data.sourceCardId);
      if (step === 0) {
        for (const uid of payload.cardUids || []) {
          const c = removeFromHand(state, seat, uid);
          if (c) p.discard.push(c);
        }
      } else {
        takeFromDeckToHand(state, seat, payload.cardUids || []);
      }
      const subtypes = ['Item', 'Tool', 'Supporter', 'Stadium'] as const;
      if (step < subtypes.length) {
        const st = subtypes[step];
        openDeckSearch(
          state,
          seat,
          sourceCardId,
          `secret-box-${st}`,
          `Secret Box (${step + 1}/4): Search deck for up to 1 ${st} card.`,
          d => d.supertype === 'Trainer' && d.trainerSubtype === st,
          1,
          { id: 'secret-box-step', data: { sourceCardId, step: step + 1 } }
        );
      } else {
        shuffleDeck(state, seat);
      }
      break;
    }
    case 'hilda-step-2': {
      takeFromDeckToHand(state, seat, payload.cardUids || []);
      openDeckSearch(
        state,
        seat,
        String(cont.data.sourceCardId),
        'hilda-energy',
        'Hilda (2/2): Search deck for up to 1 Energy card into your hand.',
        d => d.supertype === 'Energy',
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'dawn-step': {
      takeFromDeckToHand(state, seat, payload.cardUids || []);
      const step = Number(cont.data.step);
      const sourceCardId = String(cont.data.sourceCardId);
      if (step === 1) {
        openDeckSearch(
          state,
          seat,
          sourceCardId,
          'dawn-s1',
          'Dawn (2/3): Search deck for up to 1 Stage 1 Pokémon.',
          d => d.supertype === 'Pokemon' && d.stage === 'Stage1',
          1,
          { id: 'dawn-step', data: { sourceCardId, step: 2 } }
        );
      } else if (step === 2) {
        openDeckSearch(
          state,
          seat,
          sourceCardId,
          'dawn-s2',
          'Dawn (3/3): Search deck for up to 1 Stage 2 Pokémon.',
          d => d.supertype === 'Pokemon' && d.stage === 'Stage2',
          1,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
      }
      break;
    }
    case 'lantern-step-2': {
      takeFromDeckToHand(state, seat, payload.cardUids || []);
      openDeckSearch(
        state,
        seat,
        String(cont.data.sourceCardId),
        'lantern-lightning',
        'Adventure Lantern (2/2): Search deck for 1 Basic Lightning Energy.',
        d => d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides === 'Lightning',
        1,
        { id: 'deck-to-hand-shuffle', data: {} }
      );
      break;
    }
    case 'brock-choice': {
      const sourceCardId = String(cont.data.sourceCardId);
      if (payload.optionId === 'brock-basic') {
        openDeckSearch(
          state,
          seat,
          sourceCardId,
          'brock-basic',
          "Brock's Scouting: Search deck for up to 2 Basic Pokémon.",
          d => d.supertype === 'Pokemon' && d.stage === 'Basic',
          2,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
      } else {
        openDeckSearch(
          state,
          seat,
          sourceCardId,
          'brock-evo',
          "Brock's Scouting: Search deck for 1 Evolution Pokémon.",
          d => d.supertype === 'Pokemon' && (d.stage === 'Stage1' || d.stage === 'Stage2'),
          1,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
      }
      break;
    }
    case 'kieran-choice': {
      if (payload.optionId === 'kieran-switch') {
        const myBench = getBenchedPokemon(state, seat);
        state.pending = {
          kind: 'PICK_POKEMON',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'kieran-switch-target',
          prompt: 'Kieran: Choose a Benched Pokémon to switch into Active.',
          targetSeat: seat,
          validUids: myBench.map(b => b.uid),
          min: 1,
          max: 1,
          continuation: { id: 'switch-seat-active', data: { targetSeat: seat } },
        };
      } else {
        state.turnEffects.push({
          kind: 'BONUS_DAMAGE_VS_EX',
          seat,
          amount: 30,
          expiresAfterTurn: state.turn,
        });
      }
      break;
    }
    case 'crispin-step-2': {
      const first = takeFromDeckToHand(state, seat, payload.cardUids || []);
      const firstType = first[0] ? getCard(first[0].cardId).provides : null;
      if (!firstType) {
        shuffleDeck(state, seat);
        return;
      }
      openDeckSearch(
        state,
        seat,
        String(cont.data.sourceCardId),
        'crispin-2',
        `Crispin (2/2): Choose 1 Basic Energy of a different type (not ${firstType}) to attach to a Pokémon.`,
        d => d.supertype === 'Energy' && d.energySubtype === 'Basic' && d.provides !== firstType,
        1,
        { id: 'crispin-attach', data: { sourceCardId: cont.data.sourceCardId } }
      );
      break;
    }
    case 'crispin-attach': {
      const uid = payload.cardUids?.[0];
      if (!uid) {
        shuffleDeck(state, seat);
        return;
      }
      const idx = p.deck.findIndex(c => c.uid === uid);
      if (idx < 0) {
        shuffleDeck(state, seat);
        return;
      }
      const energyCard = p.deck.splice(idx, 1)[0];
      shuffleDeck(state, seat);
      const mons = getAllPokemon(state, seat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'crispin-target',
        prompt: `Crispin: Choose a Pokémon to attach ${getCard(energyCard.cardId).name} to.`,
        targetSeat: seat,
        validUids: mons.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: [energyCard] } },
      };
      break;
    }
    case 'attach-held-energy': {
      const tUid = payload.targetUids?.[0];
      const cards = (cont.data.cards as CardInstance[]) || [];
      const loc = tUid ? findPokemon(state, tUid) : null;
      if (loc) {
        loc.pokemon.energy.push(...cards);
        for (const c of cards) {
          emit(state, seat, 'ATTACH_ENERGY', `Attached ${getCard(c.cardId).name} to ${getCard(loc.pokemon.cardId).name}.`, {
            cardId: c.cardId,
            targetUid: loc.pokemon.uid,
          });
        }
        if (cont.data.heal30) {
          healPokemon(state, seat, loc.pokemon, 30);
        }
        if (cont.data.damage2Counters) {
          placeDamageCounters(state, seat, seat, loc.pokemon, 2, 'ability');
          checkKnockOuts(state, 'continue-main');
        }
      }
      break;
    }
    case 'rosa-target': {
      const picked: CardInstance[] = [];
      for (const uid of payload.cardUids || []) {
        const idx = p.discard.findIndex(c => c.uid === uid);
        if (idx >= 0) picked.push(p.discard.splice(idx, 1)[0]);
      }
      const stage2s = getAllPokemon(state, seat).filter(m => getCard(m.cardId).stage === 'Stage2');
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'rosa-mon',
        prompt: "Rosa's Encouragement: Choose a Stage 2 Pokémon to attach the chosen Energy to.",
        targetSeat: seat,
        validUids: stage2s.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: picked } },
      };
      break;
    }
    case 'ns-pp-up-target': {
      const picked: CardInstance[] = [];
      for (const uid of payload.cardUids || []) {
        const idx = p.discard.findIndex(c => c.uid === uid);
        if (idx >= 0) picked.push(p.discard.splice(idx, 1)[0]);
      }
      const nBench = getBenchedPokemon(state, seat).filter(m => getCard(m.cardId).tags.includes('ns'));
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'ns-pp-up-mon',
        prompt: "N's PP Up: Choose a Benched N's Pokémon to attach the Energy to.",
        targetSeat: seat,
        validUids: nBench.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: picked } },
      };
      break;
    }
    case 'discard-energy-from-mon': {
      const monUid = payload.targetUids?.[0];
      const tSeat = cont.data.targetSeat as Seat;
      const loc = monUid ? findPokemon(state, monUid) : null;
      if (loc && loc.pokemon.energy.length > 0) {
        state.pending = {
          kind: 'PICK_ENERGY',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'discard-energy',
          prompt: `Choose 1 Energy on ${getCard(loc.pokemon.cardId).name} to discard.`,
          pokemonUid: loc.pokemon.uid,
          pokemonSeat: tSeat,
          validEnergyUids: loc.pokemon.energy.map(e => e.uid),
          min: 1,
          max: 1,
          continuation: { id: 'discard-picked-energy', data: { pokemonUid: loc.pokemon.uid, pokemonSeat: tSeat } },
        };
      }
      break;
    }
    case 'discard-picked-energy': {
      const monUid = String(cont.data.pokemonUid);
      const pSeat = cont.data.pokemonSeat as Seat;
      const loc = findPokemon(state, monUid);
      if (loc && payload.targetUids) {
        for (const euid of payload.targetUids) {
          const idx = loc.pokemon.energy.findIndex(e => e.uid === euid);
          if (idx >= 0) {
            const disc = loc.pokemon.energy.splice(idx, 1)[0];
            state.players[pSeat].discard.push(disc);
            emit(state, seat, 'DISCARD', `Discarded ${getCard(disc.cardId).name} from ${getCard(loc.pokemon.cardId).name}.`);
          }
        }
      }
      break;
    }
    case 'rare-candy-target': {
      const evoUid = payload.cardUids?.[0];
      const evoCard = p.hand.find(c => c.uid === evoUid);
      if (!evoCard) return;
      const evoDef = getCard(evoCard.cardId);
      const validTargets = getAllPokemon(state, seat).filter(t => canEvolveTarget(state, seat, evoDef, t, true).ok);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'rare-candy-mon',
        prompt: `Rare Candy: Choose which ${evoDef.evolvesFrom ? 'Basic Pokémon' : 'Pokémon'} to evolve into ${evoDef.name}.`,
        targetSeat: seat,
        validUids: validTargets.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'rare-candy-apply', data: { evoUid } },
      };
      break;
    }
    case 'rare-candy-apply': {
      const evoUid = String(cont.data.evoUid);
      const targetUid = payload.targetUids?.[0];
      const evoCard = removeFromHand(state, seat, evoUid);
      const loc = targetUid ? findPokemon(state, targetUid) : null;
      if (evoCard && loc) {
        const oldName = getCard(loc.pokemon.cardId).name;
        loc.pokemon.stack.push(evoCard);
        loc.pokemon.cardId = evoCard.cardId;
        loc.pokemon.evolvedTurn = state.turn;
        loc.pokemon.conditions = [];
        loc.pokemon.effects = [];
        emit(state, seat, 'EVOLVE', `${p.name} used Rare Candy to evolve ${oldName} into ${getCard(evoCard.cardId).name}!`, {
          pokemonUid: loc.pokemon.uid,
          cardId: evoCard.cardId,
        });
        checkKnockOuts(state, 'continue-main');
      }
      break;
    }
    case 'wally-apply': {
      const uid = payload.targetUids?.[0];
      const loc = uid ? findPokemon(state, uid) : null;
      if (loc && loc.pokemon.damage > 0) {
        healPokemon(state, seat, loc.pokemon, loc.pokemon.damage);
        p.hand.push(...refreshHiddenUids(state, loc.pokemon.energy));
        loc.pokemon.energy = [];
        emit(state, seat, 'HEAL', `Returned all Energy from ${getCard(loc.pokemon.cardId).name} to hand.`);
      }
      break;
    }
    case 'scoop-up-apply': {
      const uid = payload.targetUids?.[0];
      if (!uid) return;
      const wasActive = p.active?.uid === uid;
      const mon = removePokemonFromBoard(state, seat, uid);
      if (mon) {
        p.hand.push(...refreshHiddenUids(state, collectPokemonCards(mon)));
        emit(state, seat, 'SWITCH', `Scoop Up Cyclone returned ${getCard(mon.cardId).name} and all attached cards to hand.`);
        if (wasActive) {
          const bench = getBenchedPokemon(state, seat);
          if (bench.length > 0) {
            state.pending = {
              kind: 'CHOOSE_NEW_ACTIVE',
              seat,
              prompt: 'Scoop Up Cyclone: Choose a new Active Pokémon from your Bench.',
              validBenchUids: bench.map(b => b.uid),
              afterStep: 'continue-main',
            };
          }
        }
      }
      break;
    }
    case 'move-energy-pick-card': {
      const fromUid = payload.targetUids?.[0];
      const loc = fromUid ? findPokemon(state, fromUid) : null;
      if (!loc) return;
      const basicOnly = Boolean(cont.data.basicOnly);
      const grassOnly = Boolean(cont.data.grassOnly);
      const valid = loc.pokemon.energy.filter(e => {
        const d = getCard(e.cardId);
        if (basicOnly && d.energySubtype !== 'Basic') return false;
        if (grassOnly && d.provides !== 'Grass') return false;
        return true;
      });
      state.pending = {
        kind: 'PICK_ENERGY',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'move-energy-card',
        prompt: `Choose 1 Energy on ${getCard(loc.pokemon.cardId).name} to move.`,
        pokemonUid: loc.pokemon.uid,
        pokemonSeat: seat,
        validEnergyUids: valid.map(e => e.uid),
        min: 1,
        max: 1,
        continuation: { id: 'move-energy-pick-dest', data: { sourceCardId: cont.data.sourceCardId, fromUid: loc.pokemon.uid, benchOnly: false } },
      };
      break;
    }
    case 'move-energy-pick-dest': {
      const energyUid = payload.targetUids?.[0];
      const fromUid = String(cont.data.fromUid);
      const benchOnly = Boolean(cont.data.benchOnly);
      const targets = (benchOnly ? getBenchedPokemon(state, seat) : getAllPokemon(state, seat)).filter(
        m => m.uid !== fromUid
      );
      if (!energyUid || targets.length === 0) return;
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'move-energy-dest',
        prompt: 'Choose the Pokémon to move that Energy TO.',
        targetSeat: seat,
        validUids: targets.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'move-energy-apply', data: { fromUid, energyUid } },
      };
      break;
    }
    case 'move-energy-apply': {
      const fromLoc = findPokemon(state, String(cont.data.fromUid));
      const toLoc = payload.targetUids?.[0] ? findPokemon(state, payload.targetUids[0]) : null;
      const eUid = String(cont.data.energyUid);
      if (fromLoc && toLoc) {
        const idx = fromLoc.pokemon.energy.findIndex(e => e.uid === eUid);
        if (idx >= 0) {
          const moved = fromLoc.pokemon.energy.splice(idx, 1)[0];
          toLoc.pokemon.energy.push(moved);
          emit(
            state,
            seat,
            'ATTACH_ENERGY',
            `Moved ${getCard(moved.cardId).name} from ${getCard(fromLoc.pokemon.cardId).name} to ${getCard(toLoc.pokemon.cardId).name}.`,
            { cardId: moved.cardId, targetUid: toLoc.pokemon.uid }
          );
        }
      }
      break;
    }
    case 'top-deck-pick-shuffle': {
      const pool = (cont.data.pool as CardInstance[]) || [];
      const chosenSet = new Set(payload.cardUids || []);
      for (const c of pool) {
        if (chosenSet.has(c.uid)) p.hand.push(c);
        else p.deck.push(c);
      }
      shuffleDeck(state, seat);
      break;
    }
    case 'recon-pick': {
      const pool = (cont.data.pool as CardInstance[]) || [];
      const chosen = payload.cardUids?.[0];
      for (const c of pool) {
        if (c.uid === chosen) p.hand.push(c);
        else p.deck.push(c); // bottom of deck
      }
      break;
    }
    case 'janine-apply': {
      const targets = payload.targetUids || [];
      for (const uid of targets) {
        const loc = findPokemon(state, uid);
        const dIdx = p.deck.findIndex(c => getCard(c.cardId).energySubtype === 'Basic' && getCard(c.cardId).provides === 'Darkness');
        if (loc && dIdx >= 0) {
          const e = p.deck.splice(dIdx, 1)[0];
          loc.pokemon.energy.push(e);
          emit(state, seat, 'ATTACH_ENERGY', `Janine's Secret Art attached Darkness Energy to ${getCard(loc.pokemon.cardId).name}.`, {
            cardId: e.cardId,
            targetUid: loc.pokemon.uid,
          });
          if (loc.isActive) {
            inflictCondition(state, seat, seat, loc.pokemon, 'Poisoned', false);
          }
        }
      }
      shuffleDeck(state, seat);
      break;
    }
    case 'blowtorch-choose-target': {
      for (const uid of payload.cardUids || []) {
        const c = removeFromHand(state, seat, uid);
        if (c) p.discard.push(c);
      }
      const options: { id: string; label: string; detail?: string }[] = [];
      if (state.stadium) {
        options.push({
          id: 'stadium',
          label: `Discard Stadium: ${getCard(state.stadium.card.cardId).name}`,
        });
      }
      for (const m of getAllPokemon(state, oppSeat)) {
        if (m.tool) {
          options.push({
            id: `tool::${m.uid}`,
            label: `Discard Tool: ${getCard(m.tool.cardId).name} on ${getCard(m.cardId).name}`,
          });
        }
        for (const e of m.energy) {
          if (getCard(e.cardId).energySubtype === 'Special') {
            options.push({
              id: `spec::${m.uid}::${e.uid}`,
              label: `Discard Special Energy: ${getCard(e.cardId).name} on ${getCard(m.cardId).name}`,
            });
          }
        }
      }
      if (options.length > 0) {
        state.pending = {
          kind: 'PICK_OPTION',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'blowtorch-target',
          prompt: 'Blowtorch: Choose a Stadium, opponent Tool, or opponent Special Energy to discard.',
          options,
          continuation: { id: 'blowtorch-apply', data: {} },
        };
      }
      break;
    }
    case 'blowtorch-apply': {
      const opt = payload.optionId || '';
      if (opt === 'stadium' && state.stadium) {
        const st = state.stadium;
        state.players[st.owner].discard.push(st.card);
        state.stadium = null;
        emit(state, seat, 'DISCARD', `Blowtorch discarded Stadium ${getCard(st.card.cardId).name}.`);
        checkKnockOuts(state, 'continue-main');
      } else if (opt.startsWith('tool::')) {
        const monUid = opt.slice(6);
        const loc = findPokemon(state, monUid);
        if (loc && loc.pokemon.tool) {
          const t = loc.pokemon.tool;
          loc.pokemon.tool = null;
          state.players[loc.seat].discard.push(t);
          emit(state, seat, 'DISCARD', `Blowtorch discarded ${getCard(t.cardId).name}.`);
          checkKnockOuts(state, 'continue-main');
        }
      } else if (opt.startsWith('spec::')) {
        const [, monUid, eUid] = opt.split('::');
        const loc = findPokemon(state, monUid);
        if (loc) {
          const idx = loc.pokemon.energy.findIndex(e => e.uid === eUid);
          if (idx >= 0) {
            const e = loc.pokemon.energy.splice(idx, 1)[0];
            state.players[loc.seat].discard.push(e);
            emit(state, seat, 'DISCARD', `Blowtorch discarded ${getCard(e.cardId).name}.`);
          }
        }
      }
      break;
    }
    case 'adrena-pick-target': {
      const fromUid = payload.targetUids?.[0];
      const fromLoc = fromUid ? findPokemon(state, fromUid) : null;
      if (!fromLoc) return;
      const maxMove = Math.min(3, Math.floor(fromLoc.pokemon.damage / 10));
      const oppMons = getAllPokemon(state, oppSeat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'adrena-dest',
        prompt: `Adrena-Brain: Choose opponent's Pokémon to receive up to ${maxMove} damage counter(s).`,
        targetSeat: oppSeat,
        validUids: oppMons.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'adrena-pick-amount', data: { sourceCardId: cont.data.sourceCardId, fromUid, maxMove } },
      };
      break;
    }
    case 'adrena-pick-amount': {
      const toUid = payload.targetUids?.[0];
      const fromUid = String(cont.data.fromUid);
      const maxMove = Number(cont.data.maxMove || 1);
      const options = [];
      for (let i = 1; i <= maxMove; i++) {
        options.push({ id: String(i), label: `Move ${i} counter${i === 1 ? '' : 's'} (${i * 10} damage)` });
      }
      state.pending = {
        kind: 'PICK_OPTION',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'adrena-amount',
        prompt: 'Adrena-Brain: How many damage counters to move?',
        options,
        continuation: { id: 'adrena-apply', data: { fromUid, toUid } },
      };
      break;
    }
    case 'adrena-apply': {
      const count = Number(payload.optionId || 1);
      const fromLoc = findPokemon(state, String(cont.data.fromUid));
      const toLoc = findPokemon(state, String(cont.data.toUid));
      if (fromLoc && toLoc) {
        const actual = Math.min(count, Math.floor(fromLoc.pokemon.damage / 10));
        if (actual > 0) {
          fromLoc.pokemon.damage -= actual * 10;
          placeDamageCounters(state, seat, toLoc.seat, toLoc.pokemon, actual, 'ability');
          checkKnockOuts(state, 'continue-main');
        }
      }
      break;
    }
    case 'subjugating-chains-apply': {
      const uid = payload.targetUids?.[0];
      if (uid && switchActivePokemon(state, seat, uid, 'SWITCH')) {
        if (p.active) inflictCondition(state, seat, seat, p.active, 'Poisoned', false);
      }
      break;
    }
    case 'teal-dance-apply': {
      const eUid = payload.cardUids?.[0];
      const tLoc = findPokemon(state, String(cont.data.targetUid));
      if (eUid && tLoc) {
        const card = removeFromHand(state, seat, eUid);
        if (card) {
          tLoc.pokemon.energy.push(card);
          emit(state, seat, 'ATTACH_ENERGY', `Teal Dance attached ${getCard(card.cardId).name} to ${getCard(tLoc.pokemon.cardId).name}.`, {
            cardId: card.cardId,
            targetUid: tLoc.pokemon.uid,
          });
          drawCards(state, seat, 1);
        }
      }
      break;
    }
    case 'ripening-charge-target': {
      const eUid = payload.cardUids?.[0];
      const card = eUid ? removeFromHand(state, seat, eUid) : null;
      if (!card) return;
      const mons = getAllPokemon(state, seat);
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'ripening-charge-mon',
        prompt: 'Ripening Charge: Choose a Pokémon to attach Grass Energy to (and heal 30).',
        targetSeat: seat,
        validUids: mons.map(m => m.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: [card], heal30: true } },
      };
      break;
    }
    case 'sinister-surge-target': {
      const uid = payload.cardUids?.[0];
      if (!uid) {
        shuffleDeck(state, seat);
        return;
      }
      const idx = p.deck.findIndex(c => c.uid === uid);
      if (idx < 0) {
        shuffleDeck(state, seat);
        return;
      }
      const card = p.deck.splice(idx, 1)[0];
      shuffleDeck(state, seat);
      const darkBench = getBenchedPokemon(state, seat).filter(b => getCard(b.cardId).energyType === 'Darkness');
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'sinister-surge-mon',
        prompt: 'Sinister Surge: Choose a Benched Darkness Pokémon to attach Darkness Energy (+2 damage counters).',
        targetSeat: seat,
        validUids: darkBench.map(b => b.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: [card], damage2Counters: true } },
      };
      break;
    }
    case 'metal-maker-attach': {
      const pool = (cont.data.pool as CardInstance[]) || [];
      const chosenSet = new Set(payload.cardUids || []);
      const toAttach: CardInstance[] = [];
      const rest: CardInstance[] = [];
      for (const c of pool) {
        if (chosenSet.has(c.uid)) toAttach.push(c);
        else rest.push(c);
      }
      shuffleInPlace(state, rest);
      p.deck.push(...rest); // bottom of deck
      if (toAttach.length > 0) {
        const first = toAttach.shift()!;
        const mons = getAllPokemon(state, seat);
        state.pending = {
          kind: 'PICK_POKEMON',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'metal-maker-target',
          prompt: `Metal Maker: Choose a Pokémon to attach ${getCard(first.cardId).name} to (${toAttach.length + 1} left).`,
          targetSeat: seat,
          validUids: mons.map(m => m.uid),
          min: 1,
          max: 1,
          continuation: { id: 'attach-queue-loop', data: { sourceCardId: cont.data.sourceCardId, current: first, rest: toAttach, benchOnly: false } },
        };
      }
      break;
    }
    case 'attach-discard-energy-to-bench-loop': {
      const toAttach: CardInstance[] = [];
      for (const uid of payload.cardUids || []) {
        const idx = p.discard.findIndex(c => c.uid === uid);
        if (idx >= 0) toAttach.push(p.discard.splice(idx, 1)[0]);
      }
      if (toAttach.length > 0) {
        const first = toAttach.shift()!;
        const bench = getBenchedPokemon(state, seat);
        state.pending = {
          kind: 'PICK_POKEMON',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'aura-jab-target',
          prompt: `Aura Jab: Choose a Benched Pokémon to attach ${getCard(first.cardId).name} (${toAttach.length + 1} left).`,
          targetSeat: seat,
          validUids: bench.map(m => m.uid),
          min: 1,
          max: 1,
          continuation: { id: 'attach-queue-loop', data: { sourceCardId: cont.data.sourceCardId, current: first, rest: toAttach, benchOnly: true } },
        };
      }
      break;
    }
    case 'attach-queue-loop': {
      const tUid = payload.targetUids?.[0];
      const current = cont.data.current as CardInstance;
      const rest = (cont.data.rest as CardInstance[]) || [];
      const benchOnly = Boolean(cont.data.benchOnly);
      const loc = tUid ? findPokemon(state, tUid) : null;
      if (loc && current) {
        loc.pokemon.energy.push(current);
        emit(state, seat, 'ATTACH_ENERGY', `Attached ${getCard(current.cardId).name} to ${getCard(loc.pokemon.cardId).name}.`, {
          cardId: current.cardId,
          targetUid: loc.pokemon.uid,
        });
      }
      if (rest.length > 0) {
        const next = rest.shift()!;
        const mons = benchOnly ? getBenchedPokemon(state, seat) : getAllPokemon(state, seat);
        state.pending = {
          kind: 'PICK_POKEMON',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'attach-queue-next',
          prompt: `Choose a Pokémon to attach ${getCard(next.cardId).name} (${rest.length + 1} left).`,
          targetSeat: seat,
          validUids: mons.map(m => m.uid),
          min: 1,
          max: 1,
          continuation: { id: 'attach-queue-loop', data: { sourceCardId: cont.data.sourceCardId, current: next, rest, benchOnly } },
        };
      }
      break;
    }
    case 'golden-flame-target': {
      const picked: CardInstance[] = [];
      for (const uid of payload.cardUids || []) {
        const c = removeFromHand(state, seat, uid);
        if (c) picked.push(c);
      }
      const ethanBench = getBenchedPokemon(state, seat).filter(b => getCard(b.cardId).tags.includes('ethans'));
      state.pending = {
        kind: 'PICK_POKEMON',
        seat,
        sourceCardId: String(cont.data.sourceCardId),
        purpose: 'golden-flame-mon',
        prompt: "Golden Flame: Choose 1 Benched Ethan's Pokémon to attach the Fire Energy to.",
        targetSeat: seat,
        validUids: ethanBench.map(b => b.uid),
        min: 1,
        max: 1,
        continuation: { id: 'attach-held-energy', data: { cards: picked } },
      };
      break;
    }
    case 'last-ditch-choice': {
      if (payload.optionId === 'yes') {
        p.usedGlobalAbilityTags.push('last-ditch');
        openDeckSearch(
          state,
          seat,
          String(cont.data.sourceCardId),
          'last-ditch-catch',
          'Last-Ditch Catch: Search your deck for 1 Supporter card into your hand.',
          d => d.trainerSubtype === 'Supporter',
          1,
          { id: 'deck-to-hand-shuffle', data: {} }
        );
      }
      break;
    }
    case 'rulers-roar-choice': {
      if (payload.optionId === 'yes') {
        const top = p.deck.splice(0, Math.min(4, p.deck.length));
        const valid = top.filter(c => getCard(c.cardId).energySubtype === 'Basic');
        state.pending = {
          kind: 'PICK_CARDS',
          seat,
          sourceCardId: String(cont.data.sourceCardId),
          purpose: 'rulers-roar',
          prompt: "Ruler's Roar: Attach up to 1 Basic Energy from top 4 cards to Mega Rayquaza ex.",
          zone: 'top-deck',
          cards: top,
          validUids: valid.map(c => c.uid),
          min: 0,
          max: Math.min(1, valid.length),
          continuation: { id: 'rulers-roar-apply', data: { pool: top, targetUid: cont.data.targetUid } },
        };
      }
      break;
    }
    case 'rulers-roar-apply': {
      const pool = (cont.data.pool as CardInstance[]) || [];
      const chosen = payload.cardUids?.[0];
      const loc = findPokemon(state, String(cont.data.targetUid));
      const rest: CardInstance[] = [];
      for (const c of pool) {
        if (c.uid === chosen && loc) {
          loc.pokemon.energy.push(c);
          emit(state, seat, 'ATTACH_ENERGY', `Ruler's Roar attached ${getCard(c.cardId).name} to Mega Rayquaza ex.`, {
            cardId: c.cardId,
            targetUid: loc.pokemon.uid,
          });
        } else {
          rest.push(c);
        }
      }
      shuffleInPlace(state, rest);
      p.deck.push(...rest);
      break;
    }
    case 'heave-ho-choice': {
      if (payload.optionId === 'yes') {
        const oppBench = getBenchedPokemon(state, oppSeat);
        if (oppBench.length > 0) {
          state.pending = {
            kind: 'PICK_POKEMON',
            seat,
            sourceCardId: String(cont.data.sourceCardId),
            purpose: 'heave-ho-target',
            prompt: "Heave-Ho Catcher: Choose 1 of opponent's Benched Pokémon to switch to Active.",
            targetSeat: oppSeat,
            validUids: oppBench.map(b => b.uid),
            min: 1,
            max: 1,
            continuation: { id: 'switch-seat-active', data: { targetSeat: oppSeat } },
          };
        }
      }
      break;
    }
    case 'apply-distributed-counters': {
      const alloc = payload.allocations || {};
      const tSeat = cont.data.targetSeat as Seat;
      const sourceKind = cont.data.sourceKind as 'attack' | 'ability';
      for (const [uid, count] of Object.entries(alloc)) {
        if (count <= 0) continue;
        const loc = findPokemon(state, uid);
        if (loc && loc.seat === tSeat) {
          placeDamageCounters(state, seat, tSeat, loc.pokemon, count, sourceKind);
        }
      }
      break;
    }
    case 'cruel-arrow-apply': {
      const tUid = payload.targetUids?.[0];
      const atkLoc = findPokemon(state, String(cont.data.attackerUid));
      const defLoc = tUid ? findPokemon(state, tUid) : null;
      if (atkLoc && defLoc) {
        applyAttackDamage(state, seat, atkLoc.pokemon, defLoc.seat, defLoc.pokemon, 100, {
          attackName: String(cont.data.attackName || 'Cruel Arrow'),
        });
      }
      break;
    }
    case 'night-joker-exec': {
      const [benchUid, idxStr] = (payload.optionId || '').split('::');
      const atkLoc = findPokemon(state, String(cont.data.attackerUid));
      const benchLoc = findPokemon(state, benchUid);
      if (atkLoc && benchLoc) {
        const bDef = getCard(benchLoc.pokemon.cardId);
        const copiedAtk = bDef.attacks?.[Number(idxStr)];
        if (copiedAtk) {
          executeAttack(state, seat, atkLoc.pokemon, copiedAtk, benchLoc.pokemon.cardId);
        }
      }
      break;
    }
    case 'metallic-hammer-exec': {
      const atkLoc = findPokemon(state, String(cont.data.attackerUid));
      const defender = state.players[oppSeat].active;
      if (!atkLoc || !defender) return;
      let dmg = 150;
      if (payload.optionId === 'boost') {
        let rem = 3;
        const keep: CardInstance[] = [];
        for (const e of atkLoc.pokemon.energy) {
          const ed = getCard(e.cardId);
          if (rem > 0 && (ed.provides === 'Metal' || ed.specialEnergyId === 'neo-upper-energy')) {
            p.discard.push(e);
            rem--;
          } else {
            keep.push(e);
          }
        }
        atkLoc.pokemon.energy = keep;
        dmg = 300;
        emit(state, seat, 'DISCARD', 'Discarded 3 Metal Energy to boost Metallic Hammer to 300 damage!');
      }
      applyAttackDamage(state, seat, atkLoc.pokemon, oppSeat, defender, dmg, {
        attackName: 'Metallic Hammer',
      });
      break;
    }
    default:
      break;
  }
}
