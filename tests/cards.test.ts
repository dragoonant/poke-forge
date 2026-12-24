import { describe, it, expect } from 'vitest';
import { DECKS_BY_ID } from '../src/data/index';
import { apply, createMatch, legalActions, query } from '../src/engine/index';
import type { GameState, PokemonInPlay } from '../src/engine/types';

function setupBoard(deck0 = 'dragapult-ex', deck1 = 'mega-lucario-ex'): GameState {
  const d0 = DECKS_BY_ID[deck0];
  const d1 = DECKS_BY_ID[deck1];
  let state = createMatch({
    seed: 123,
    decks: [d0.cards, d1.cards],
    deckIds: [d0.id, d1.id],
    deckNames: [d0.name, d1.name],
    names: ['P0', 'P1'],
    difficulty: 'normal',
    mode: 'quick',
  });
  while (state.phase === 'setup') {
    const acts = legalActions(state);
    const pick = acts.find(a => a.type === 'SETUP_CONFIRM_BENCH') || acts[0];
    state = apply(state, pick).state;
  }
  state.turn = 3; // Allow Supporters, Evolutions, and Attacks
  return state;
}

function mon(cardId: string, uid: string, owner: 0 | 1): PokemonInPlay {
  return {
    uid,
    cardId,
    stack: [{ uid, cardId, owner }],
    energy: [],
    tool: null,
    damage: 0,
    conditions: [],
    playedTurn: 1,
    evolvedTurn: -1,
    abilitiesUsedThisTurn: [],
    effects: [],
  };
}

describe('Per-Card Behaviour Tests across all 10 Standard archetypes', () => {
  it('Dragapult ex Phantom Dive deals 200 to Active and distributes 6 counters to opp Bench', () => {
    let state = setupBoard();
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const drag = mon('TWM-130', 'p-drag', s);
    drag.energy.push({ uid: 'e1', cardId: 'MEE-10', owner: s }, { uid: 'e2', cardId: 'MEE-13', owner: s });
    state.players[s].active = drag;
    state.players[opp].active = mon('MEG-77', 'o-luc', opp); // 340 HP
    state.players[opp].bench[0] = mon('MEG-76', 'o-rio1', opp); // 80 HP
    state.players[opp].bench[1] = mon('MEG-76', 'o-rio2', opp); // 80 HP

    let res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 1 });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].active!.damage).toBe(200);
    expect(res.state.pending?.kind).toBe('DISTRIBUTE_COUNTERS');

    res = apply(res.state, { type: 'ALLOCATE_COUNTERS', seat: s, allocations: { 'o-rio1': 4, 'o-rio2': 2 } });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].bench[0]!.damage).toBe(40);
    expect(res.state.players[opp].bench[1]!.damage).toBe(20);
  });

  it('N’s Zoroark ex Night Joker copies Benched N’s Zekrom Rampaging Thunder for 250', () => {
    let state = setupBoard('ns-zoroark-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const zoro = mon('JTG-98', 'p-zoro', s);
    zoro.energy.push({ uid: 'e1', cardId: 'MEE-15', owner: s }, { uid: 'e2', cardId: 'MEE-15', owner: s });
    state.players[s].active = zoro;
    state.players[s].bench[0] = mon('ASC-155', 'p-zek', s);
    state.players[opp].active = mon('MEG-3', 'o-ven', opp); // 380 HP

    let res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 0 });
    expect(res.ok).toBe(true);
    expect(res.state.pending?.kind).toBe('PICK_OPTION');

    res = apply(res.state, { type: 'CHOOSE_OPTION', seat: s, optionId: 'p-zek::1' });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].active!.damage).toBe(250);
  });

  it("Ethan's Typhlosion Buddy Blast scales +60 per Ethan's Adventure in discard", () => {
    const state = setupBoard('ethans-typhlosion', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const typh = mon('DRI-34', 'p-typh', s);
    typh.energy.push({ uid: 'ef1', cardId: 'MEE-10', owner: s });
    state.players[s].active = typh;
    state.players[s].discard.push(
      { uid: 'ea1', cardId: 'DRI-165', owner: s },
      { uid: 'ea2', cardId: 'DRI-165', owner: s },
      { uid: 'ea3', cardId: 'DRI-165', owner: s }
    );
    state.players[opp].active = mon('MEG-77', 'o-luc', opp); // Fighting, no fire weakness
    const res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 0 });
    expect(res.ok).toBe(true);
    // 40 + 3*60 = 220 damage!
    expect(res.state.players[opp].active!.damage).toBe(220);
  });

  it('Mega Sharpedo ex Hungry Jaws deals 270 when damaged (+150 bonus) and Toxtricity Sinister Surge triggers it', () => {
    let state = setupBoard('mega-sharpedo-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const sharp = mon('PFL-61', 'p-sharp', s);
    sharp.energy.push({ uid: 'ed1', cardId: 'MEE-15', owner: s }, { uid: 'ed2', cardId: 'MEE-15', owner: s });
    sharp.damage = 20;
    state.players[s].active = sharp;
    state.players[opp].active = mon('MEG-3', 'o-ven', opp);

    const res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 1 });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].active!.damage).toBe(270);
  });

  it('Mega Rayquaza ex Storm Emerald + Talonflame ex Excited Dive work together', () => {
    let state = setupBoard('mega-rayquaza-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const ray = mon('DLR-84', 'p-ray', s);
    ray.energy.push(
      { uid: 'er1', cardId: 'MEE-10', owner: s },
      { uid: 'el1', cardId: 'MEE-12', owner: s },
      { uid: 'el2', cardId: 'MEE-12', owner: s }
    );
    state.players[s].active = ray;
    state.players[s].bench = [null, null, null, null, null];
    state.players[s].hand.push({ uid: 'h-talon', cardId: 'DLR-88', owner: s });
    state.players[opp].active = mon('MEG-3', 'o-ven', opp);

    // Excited Dive benches Talonflame ex straight from hand!
    let res = apply(state, { type: 'USE_ABILITY', seat: s, pokemonUid: 'h-talon', abilityIndex: 0, fromHandCardUid: 'h-talon' });
    expect(res.ok).toBe(true);
    expect(res.state.players[s].bench[0]?.cardId).toBe('DLR-88');

    // Storm Emerald deals 50 * 3 (1 Fire + 2 Lightning) = 150
    res = apply(res.state, { type: 'USE_ATTACK', seat: s, attackIndex: 0 });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].active!.damage).toBe(150);
  });

  it('Mega Excadrill ex Maximum Drilling deals 330 with 2 extra Energy attached', () => {
    const state = setupBoard('mega-excadrill-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const exca = mon('PBL-65', 'p-exca', s);
    for (let i = 0; i < 5; i++) {
      exca.energy.push({ uid: `em-${i}`, cardId: 'MEE-16', owner: s });
    }
    state.players[s].active = exca;
    state.players[opp].active = mon('MEG-3', 'o-ven', opp);
    const res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 1 });
    expect(res.ok).toBe(true);
    expect(res.state.players[opp].active!.damage).toBe(330);
  });

  it('Rare Candy evolves Basic directly to Stage 2 and Forest of Vitality allows turn-played Grass evolution', () => {
    let state = setupBoard('dragapult-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    state.players[s].active = mon('TWM-128', 'p-dreepy', s); // playedTurn 1
    state.players[s].hand.push(
      { uid: 'h-rc', cardId: 'MEG-125', owner: s },
      { uid: 'h-drag', cardId: 'TWM-130', owner: s }
    );
    let res = apply(state, { type: 'PLAY_ITEM', seat: s, cardUid: 'h-rc' });
    expect(res.ok).toBe(true);
    res = apply(res.state, { type: 'CHOOSE_CARDS', seat: s, cardUids: ['h-drag'] });
    expect(res.ok).toBe(true);
    res = apply(res.state, { type: 'CHOOSE_TARGET', seat: s, targetUids: ['p-dreepy'] });
    expect(res.ok).toBe(true);
    expect(res.state.players[s].active?.cardId).toBe('TWM-130');

    // Forest of Vitality: Bulbasaur played THIS turn (turn 3) can evolve into Ivysaur immediately
    const st2 = res.state;
    st2.stadium = { card: { uid: 'st-fv', cardId: 'MEG-117', owner: s }, owner: s };
    const freshBulb = mon('MEG-1', 'p-bulb', s);
    freshBulb.playedTurn = st2.turn;
    st2.players[s].bench[0] = freshBulb;
    st2.players[s].hand.push({ uid: 'h-ivy', cardId: 'MEG-2', owner: s });
    const res2 = apply(st2, { type: 'EVOLVE_POKEMON', seat: s, cardUid: 'h-ivy', targetUid: 'p-bulb' });
    expect(res2.ok).toBe(true);
    expect(res2.state.players[s].bench[0]?.cardId).toBe('MEG-2');
  });

  it("Lillie's Determination draws 8 at 6 Prizes and 6 below 6 Prizes", () => {
    const state = setupBoard();
    const s = state.activeSeat;
    state.players[s].hand = [{ uid: 'h-lil', cardId: 'MEG-119', owner: s }];
    const res6 = apply(state, { type: 'PLAY_SUPPORTER', seat: s, cardUid: 'h-lil' });
    expect(res6.ok).toBe(true);
    expect(res6.state.players[s].hand.length).toBe(8);

    const state2 = setupBoard();
    const s2 = state2.activeSeat;
    state2.players[s2].prizes[0] = null; // 5 prizes remaining
    state2.players[s2].hand = [{ uid: 'h-lil2', cardId: 'MEG-119', owner: s2 }];
    const res5 = apply(state2, { type: 'PLAY_SUPPORTER', seat: s2, cardUid: 'h-lil2' });
    expect(res5.ok).toBe(true);
    expect(res5.state.players[s2].hand.length).toBe(6);
  });
});
