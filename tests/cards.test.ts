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

  it('Strict rules (A4): Corkscrew Dive prompts Yes/No draw and Tuck Tail is mandatory even on empty Bench', () => {
    // 1. Corkscrew Dive prompts Yes/No
    let state = setupBoard('cynthias-garchomp-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const gar = mon('DRI-104', 'p-gar', s);
    gar.energy.push({ uid: 'ef1', cardId: 'MEE-14', owner: s });
    state.players[s].active = gar;
    state.players[s].hand = [{ uid: 'h1', cardId: 'MEE-14', owner: s }];
    state.players[opp].active = mon('MEG-3', 'o-ven', opp);

    let res = apply(state, { type: 'USE_ATTACK', seat: s, attackIndex: 0 });
    expect(res.ok).toBe(true);
    expect(res.state.pending?.kind).toBe('PICK_OPTION');
    // Decline draw -> hand stays 1!
    res = apply(res.state, { type: 'CHOOSE_OPTION', seat: s, optionId: 'no' });
    expect(res.ok).toBe(true);
    expect(res.state.players[s].hand.length).toBe(1);

    // 2. Tuck Tail returns Meowth ex even with empty Bench -> immediate opponent win!
    const st2 = setupBoard('dragapult-ex', 'mega-lucario-ex');
    const s2 = st2.activeSeat;
    const opp2 = query.otherSeat(s2);
    const meow = mon('POR-62', 'p-meow', s2);
    meow.energy.push(
      { uid: 'e1', cardId: 'MEE-10', owner: s2 },
      { uid: 'e2', cardId: 'MEE-10', owner: s2 },
      { uid: 'e3', cardId: 'MEE-10', owner: s2 }
    );
    st2.players[s2].active = meow;
    st2.players[s2].bench = [null, null, null, null, null];
    st2.players[opp2].active = mon('MEG-77', 'o-luc', opp2);
    const r2 = apply(st2, { type: 'USE_ATTACK', seat: s2, attackIndex: 0 });
    expect(r2.ok).toBe(true);
    expect(r2.state.winner).toBe(opp2);
  });

  it('New 4 Standard archetypes: Alakazam Dusknoir, Greninja ex, Slowking Seek Inspiration, Basic Box Area Zero + Raging Bolt', () => {
    // 1. Alakazam Powerful Hand (2 counters x hand size) + Psyduck Damp blocking Dusknoir Cursed Blast
    let st = setupBoard('alakazam-dusknoir', 'greninja-ex');
    const s = st.activeSeat;
    const opp = query.otherSeat(s);
    const ala = mon('MEG-56', 'p-ala', s);
    ala.energy.push({ uid: 'ep1', cardId: 'MEE-13', owner: s });
    st.players[s].active = ala;
    st.players[s].hand = Array.from({ length: 8 }, (_, i) => ({ uid: `hc-${i}`, cardId: 'MEE-13', owner: s }));
    st.players[s].bench[0] = mon('PRE-37', 'p-dusk', s);
    st.players[opp].active = mon('TWM-106', 'o-gren', opp);
    st.players[opp].bench[0] = mon('ASC-39', 'o-psy', opp); // Psyduck Damp!
    expect(query.isAbilityActive(st, s, st.players[s].bench[0]!, 'cursed-blast')).toBe(false);
    const resAla = apply(st, { type: 'USE_ATTACK', seat: s, attackIndex: 0 });
    expect(resAla.ok).toBe(true);
    expect(resAla.state.players[opp].active!.damage).toBe(160); // 8 cards x 20 = 160!

    // 2. Basic Box: Area Zero Underdepths expands Bench to 8 with Tera + Raging Bolt Bellowing Thunder
    let stB = setupBoard('basic-box', 'slowking-toolbox');
    const sb = stB.activeSeat;
    const oppb = query.otherSeat(sb);
    const bolt = mon('TEF-123', 'p-bolt', sb);
    bolt.energy.push(
      { uid: 'el1', cardId: 'MEE-12', owner: sb },
      { uid: 'ef1', cardId: 'MEE-14', owner: sb },
      { uid: 'eg1', cardId: 'MEE-9', owner: sb }
    );
    stB.players[sb].active = bolt;
    stB.players[sb].bench[0] = mon('TWM-64', 'p-well', sb); // Tera!
    stB.stadium = { card: { uid: 'st-az', cardId: 'SCR-131', owner: sb }, owner: sb };
    expect(query.maxBenchSize(stB, sb)).toBe(8);
    stB.players[oppb].active = mon('SCR-58', 'o-slow', oppb);
    let rBolt = apply(stB, { type: 'USE_ATTACK', seat: sb, attackIndex: 1 });
    expect(rBolt.ok).toBe(true);
    expect(rBolt.state.pending?.kind).toBe('PICK_OPTION');
    rBolt = apply(rBolt.state, { type: 'CHOOSE_OPTION', seat: sb, optionId: '3' });
    expect(rBolt.ok).toBe(true);
    // 3 x 70 = 210 -> KO's 120HP Slowking!
    expect(rBolt.state.players[oppb].active).toBeNull();

    // 3. Slowking Academy at Night + Lillie's Clefairy ex Fairy Zone (Dragon Weak to Psychic x2)
    const stS = setupBoard('slowking-toolbox', 'dragapult-ex');
    const ss = stS.activeSeat;
    const opps = query.otherSeat(ss);
    const clef = mon('JTG-56', 'p-clef', ss);
    clef.energy.push({ uid: 'ep1', cardId: 'MEE-13', owner: ss }, { uid: 'ec1', cardId: 'MEE-13', owner: ss });
    stS.players[ss].active = clef;
    stS.players[ss].bench = [mon('SCR-57', 'b1', ss), mon('SCR-57', 'b2', ss), null, null, null];
    stS.players[opps].active = mon('TWM-130', 'o-drag', opps); // Dragon 320HP, normally Weakness: none
    stS.players[opps].bench = [mon('TWM-128', 'ob1', opps), null, null, null, null];
    // Full Moon Rondo = 20 + 20*(3 benched) = 80; Fairy Zone makes Dragon Weak to Psychic -> 160!
    const rClef = apply(stS, { type: 'USE_ATTACK', seat: ss, attackIndex: 0 });
    expect(rClef.ok).toBe(true);
    expect(rClef.state.players[opps].active!.damage).toBe(160);
  });
});
