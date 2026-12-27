import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/ai/decider';
import { analyzeDeck } from '../src/ai/deckPlan';
import { DECKS_BY_ID, DECKS_LIST } from '../src/data/index';
import { apply, createMatch, legalActions, query } from '../src/engine/index';
import type { GameState, PokemonInPlay, Seat } from '../src/engine/types';

function setupBoard(deck0 = 'dragapult-ex', deck1 = 'mega-lucario-ex', seed = 123): GameState {
  const d0 = DECKS_BY_ID[deck0];
  const d1 = DECKS_BY_ID[deck1];
  let state = createMatch({
    seed,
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
  state.turn = 3;
  return state;
}

function mon(cardId: string, uid: string, owner: Seat): PokemonInPlay {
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

describe('AI Deck Plan & Role Discovery', () => {
  it('identifies primary carries and marks utility/fodder Pokémon accurately across all 14 meta decks', () => {
    for (const d of DECKS_LIST) {
      const plan = analyzeDeck(d.id, d.id, d.cards);
      expect(plan.primaryCarryIds.length).toBeGreaterThanOrEqual(1);

      // Meowth ex, Fezandipiti ex, Latias ex should NEVER be classified as primary-carry
      for (const utilId of ['POR-62', 'ASC-142', 'SSP-76']) {
        if (plan.pokemon[utilId]) {
          expect(plan.pokemon[utilId].role).toBe('bench-engine');
          expect(plan.pokemon[utilId].idealEnergyUnits).toBe(0);
        }
      }
    }

    // Specific critical combo classifications
    const zoroPlan = analyzeDeck('ns-zoroark-ex', 'ns-zoroark-ex', DECKS_BY_ID['ns-zoroark-ex'].cards);
    expect(zoroPlan.pokemon['JTG-98'].role).toBe('primary-carry'); // N's Zoroark ex
    expect(zoroPlan.pokemon['ASC-155'].role).toBe('bench-engine'); // N's Zekrom (0 energy!)
    expect(zoroPlan.pokemon['ASC-155'].idealEnergyUnits).toBe(0);

    const slowPlan = analyzeDeck('slowking-toolbox', 'slowking-toolbox', DECKS_BY_ID['slowking-toolbox'].cards);
    expect(slowPlan.pokemon['SCR-58'].role).toBe('primary-carry'); // Slowking
    for (const fodderId of ['SFA-47', 'PBL-41', 'CRI-61', 'POR-52', 'DRI-78']) {
      expect(slowPlan.pokemon[fodderId].role).toBe('combo-fodder');
    }

    const excaPlan = analyzeDeck('mega-excadrill-ex', 'mega-excadrill-ex', DECKS_BY_ID['mega-excadrill-ex'].cards);
    expect(excaPlan.pokemon['PBL-65'].idealEnergyUnits).toBe(5); // 5 Metal for 330 Maximum Drilling
  });
});

describe('AI Energy Targeting & Active Positioning', () => {
  it('Dragapult ex attaches Fire/Psychic to Dreepy/Drakloak and Darkness to Munkidori, never Meowth ex', () => {
    const state = setupBoard('dragapult-ex', 'mega-lucario-ex');
    const s = state.activeSeat;
    state.players[s].active = mon('POR-62', 'p-meowth', s); // Active Meowth ex
    state.players[s].bench = [mon('TWM-128', 'p-dreepy', s), mon('TWM-95', 'p-munki', s), null, null, null];

    // With Fire Energy in hand -> MUST attach to Benched Dreepy, NOT Active Meowth ex or Munkidori!
    state.players[s].hand = [{ uid: 'h-fire', cardId: 'MEE-10', owner: s }];
    const firePick = chooseAction(state, s, 'normal').action;
    expect(firePick).toMatchObject({ type: 'ATTACH_ENERGY', targetUid: 'p-dreepy' });

    // With Darkness Energy in hand -> MUST attach to Benched Munkidori (for Adrena-Brain!), NOT Meowth ex!
    state.players[s].hand = [{ uid: 'h-dark', cardId: 'MEE-15', owner: s }];
    const darkPick = chooseAction(state, s, 'normal').action;
    expect(darkPick).toMatchObject({ type: 'ATTACH_ENERGY', targetUid: 'p-munki' });
  });

  it('Hydrapple ex attaches Grass Energy to Applin/Hydrapple, never to Active Meowth ex', () => {
    const state = setupBoard('hydrapple-ex', 'dragapult-ex');
    const s = state.activeSeat;
    state.players[s].active = mon('POR-62', 'p-meowth', s);
    state.players[s].bench = [mon('TWM-17', 'p-applin', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'h-g', cardId: 'MEE-9', owner: s }];

    const pick = chooseAction(state, s, 'normal').action;
    expect(pick).toMatchObject({ type: 'ATTACH_ENERGY', targetUid: 'p-applin' });
  });

  it('Mega Excadrill ex loads Metal Energy up to 5 units for 330-dmg Maximum Drilling, ignoring Fezandipiti ex', () => {
    let state = setupBoard('mega-excadrill-ex', 'dragapult-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const exca = mon('PBL-65', 'p-exca', s);
    exca.energy.push(
      { uid: 'm1', cardId: 'MEE-16', owner: s },
      { uid: 'm2', cardId: 'MEE-16', owner: s },
      { uid: 'm3', cardId: 'MEE-16', owner: s },
      { uid: 'm4', cardId: 'MEE-16', owner: s }
    );
    state.players[s].active = exca;
    state.players[s].bench = [mon('ASC-142', 'p-fez', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'm5', cardId: 'MEE-16', owner: s }];
    // Opponent has 320 HP Dragapult ex Active + Bench so 200 dmg does NOT KO, but 5-energy 330 dmg 1HKOs!
    state.players[opp].active = mon('TWM-130', 'o-drag', opp);
    state.players[opp].bench = [mon('TWM-128', 'o-dreepy', opp), null, null, null, null];

    const pick = chooseAction(state, s, 'normal').action;
    expect(pick).toMatchObject({ type: 'ATTACH_ENERGY', targetUid: 'p-exca' });
    state = apply(state, pick).state;

    // Next action must fire 330-dmg Maximum Drilling to 1HKO Dragapult ex!
    const atkPick = chooseAction(state, s, 'normal').action;
    expect(atkPick).toMatchObject({ type: 'USE_ATTACK', attackIndex: 1 });
  });

  it('Greninja ex does NOT waste Ignition Energy on Turn 1 or on a Basic Pokémon', () => {
    const state = setupBoard('greninja-ex', 'dragapult-ex');
    const s = state.activeSeat;
    state.turn = 1;
    state.players[s].active = mon('CRI-20', 'p-froakie', s);
    state.players[s].bench = [mon('POR-20', 'p-staryu', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'h-ign', cardId: 'WHT-86', owner: s }];

    const pick = chooseAction(state, s, 'normal').action;
    expect(pick.type).not.toBe('ATTACH_ENERGY');
  });

  it('retreats a weak 0-retreat opener (Budew) to bring in a charged Dragapult ex for Phantom Dive', () => {
    const state = setupBoard('dragapult-ex', 'mega-lucario-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    state.players[s].active = mon('ASC-16', 'p-budew', s);
    const drag = mon('TWM-130', 'p-drag', s);
    drag.energy.push({ uid: 'e1', cardId: 'MEE-10', owner: s }, { uid: 'e2', cardId: 'MEE-13', owner: s });
    state.players[s].bench = [drag, null, null, null, null];
    state.players[s].hand = [];
    state.players[opp].active = mon('MEG-77', 'o-luc', opp);

    const pick = chooseAction(state, s, 'normal').action;
    expect(pick).toMatchObject({ type: 'RETREAT', benchUid: 'p-drag' });
  });

  it('Setup Bench holds Meowth ex in hand so Last-Ditch Catch triggers on Turn 1', () => {
    const d0 = DECKS_BY_ID['dragapult-ex'];
    const d1 = DECKS_BY_ID['mega-lucario-ex'];
    const state = createMatch({
      seed: 99,
      decks: [d0.cards, d1.cards],
      deckIds: [d0.id, d1.id],
      deckNames: [d0.name, d1.name],
      names: ['P0', 'P1'],
      difficulty: 'normal',
      mode: 'quick',
    });
    // Force SETUP_BENCH with Budew Active and Dreepy + Meowth ex in hand
    state.players[0].active = mon('ASC-16', 's-budew', 0);
    state.players[0].hand = [
      { uid: 'h-dreepy', cardId: 'TWM-128', owner: 0 },
      { uid: 'h-meowth', cardId: 'POR-62', owner: 0 },
    ];
    state.pending = {
      kind: 'SETUP_BENCH',
      seat: 0,
      prompt: 'Choose Bench',
      selectedUids: [],
      candidateUids: ['h-dreepy', 'h-meowth'],
      maxCount: 5,
    };

    const first = chooseAction(state, 0, 'normal').action;
    expect(first).toEqual({ type: 'SETUP_TOGGLE_BENCH', seat: 0, cardUid: 'h-dreepy' });

    const nextState = apply(state, first).state;
    const second = chooseAction(nextState, 0, 'normal').action;
    expect(second).toEqual({ type: 'SETUP_CONFIRM_BENCH', seat: 0 });
  });
});

describe('AI Meta Combo Execution', () => {
  it("N's Zoroark ex benches N's Zekrom and copies Rampaging Thunder (250) via Night Joker", () => {
    let state = setupBoard('ns-zoroark-ex', 'mega-venusaur-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const zoro = mon('JTG-98', 'p-zoro', s);
    zoro.energy.push({ uid: 'd1', cardId: 'MEE-15', owner: s }, { uid: 'd2', cardId: 'MEE-15', owner: s });
    state.players[s].active = zoro;
    state.players[s].bench = [null, null, null, null, null];
    state.players[s].hand = [{ uid: 'h-zek', cardId: 'ASC-155', owner: s }];
    state.players[opp].active = mon('MEG-3', 'o-ven', opp);

    // Step 1: Must bench N's Zekrom first!
    const a1 = chooseAction(state, s, 'normal').action;
    expect(a1).toMatchObject({ type: 'PLAY_BASIC', cardUid: 'h-zek' });
    state = apply(state, a1).state;

    // Step 2: Must attack with Night Joker!
    const a2 = chooseAction(state, s, 'normal').action;
    expect(a2).toMatchObject({ type: 'USE_ATTACK', attackIndex: 0 });
    state = apply(state, a2).state;
    expect(state.pending?.kind).toBe('PICK_OPTION');

    // Step 3: Must pick Rampaging Thunder (250), NOT Shred (70)!
    const a3 = chooseAction(state, s, 'normal').action;
    expect(a3).toMatchObject({ type: 'CHOOSE_OPTION', optionId: 'h-zek::1' });
    state = apply(state, a3).state;
    expect(state.players[opp].active!.damage).toBe(250);
  });

  it('Slowking Toolbox uses Academy at Night to stack Kyurem, preserves top-deck, and fires Trifrost via Seek Inspiration', () => {
    let state = setupBoard('slowking-toolbox', 'dragapult-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const slowking = mon('SCR-58', 'p-slow', s);
    slowking.energy.push({ uid: 'e1', cardId: 'MEE-13', owner: s }, { uid: 'e2', cardId: 'TWM-166', owner: s });
    state.players[s].active = slowking;
    state.players[s].bench = [mon('SSP-76', 'p-latias', s), null, null, null, null];
    state.stadium = { card: { uid: 'st-acad', cardId: 'SFA-54', owner: s }, owner: s };
    state.players[s].hand = [
      { uid: 'h-kyurem', cardId: 'SFA-47', owner: s },
      { uid: 'h-ub', cardId: 'MEG-131', owner: s },
      { uid: 'h-e1', cardId: 'MEE-13', owner: s },
      { uid: 'h-e2', cardId: 'MEE-15', owner: s },
    ];
    state.players[opp].active = mon('TWM-128', 'o-d1', opp);
    state.players[opp].bench = [mon('TWM-128', 'o-d2', opp), mon('TWM-128', 'o-d3', opp), null, null, null];

    // Step 1: Must NOT bench Kyurem! (Play Academy at Night or non-destructive setup, then Seek Inspiration)
    let usedAcademy = false;
    let usedSeek = false;
    let usedTrifrost = false;
    for (let step = 0; step < 10 && state.activeSeat === s && state.winner === null; step++) {
      const act = chooseAction(state, s, 'normal').action;
      // Never bench Kyurem
      if (act.type === 'PLAY_BASIC') expect(act.cardUid).not.toBe('h-kyurem');
      const res = apply(state, act);
      expect(res.ok).toBe(true);
      for (const ev of res.events) {
        if (ev.message.includes('Academy at Night')) usedAcademy = true;
        if (ev.kind === 'ATTACK' && ev.data?.attackName === 'Seek Inspiration') usedSeek = true;
        if (ev.kind === 'ATTACK' && ev.data?.attackName === 'Trifrost') usedTrifrost = true;
      }
      state = res.state;
    }

    expect(usedAcademy).toBe(true);
    expect(usedSeek).toBe(true);
    expect(usedTrifrost).toBe(true);
  });

  it('Mega Sharpedo ex uses Toxtricity Sinister Surge on undamaged Mega Sharpedo ex to activate 270 Hungry Jaws', () => {
    let state = setupBoard('mega-sharpedo-ex', 'mega-lucario-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const sharp = mon('PFL-61', 'p-sharp', s);
    sharp.energy.push({ uid: 'd1', cardId: 'MEE-15', owner: s });
    const tox = mon('PFL-68', 'p-tox', s);
    const munki = mon('TWM-95', 'p-munki', s);
    state.players[s].active = mon('TWM-131', 'p-tatsu', s);
    state.players[s].bench = [sharp, tox, munki, null, null];
    state.players[s].hand = [];
    state.players[opp].active = mon('MEG-77', 'o-luc', opp);

    // Step 1: Use Toxtricity Sinister Surge
    const a1 = chooseAction(state, s, 'normal').action;
    expect(a1).toMatchObject({ type: 'USE_ABILITY', pokemonUid: 'p-tox' });
    state = apply(state, a1).state;

    // Step 2: Pick Basic Darkness Energy from deck
    const a2 = chooseAction(state, s, 'normal').action;
    expect(a2.type).toBe('CHOOSE_CARDS');
    state = apply(state, a2).state;

    // Step 3: Must target Benched Mega Sharpedo ex (NOT Toxtricity/Munkidori) to load 2nd Darkness + 20 damage!
    const a3 = chooseAction(state, s, 'normal').action;
    expect(a3).toMatchObject({ type: 'CHOOSE_TARGET', targetUids: ['p-sharp'] });
    state = apply(state, a3).state;
    expect(state.players[s].bench[0]!.damage).toBe(20);
    expect(state.players[s].bench[0]!.energy.length).toBe(2);
  });

  it('uses pre-evolution ability (Drakloak Recon Directive) BEFORE evolving into Dragapult ex', () => {
    const state = setupBoard('dragapult-ex', 'mega-lucario-ex');
    const s = state.activeSeat;
    state.players[s].active = mon('TWM-129', 'p-drak', s);
    state.players[s].bench = [mon('ASC-16', 'p-budew', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'h-drag', cardId: 'TWM-130', owner: s }];

    const a1 = chooseAction(state, s, 'normal').action;
    expect(a1).toMatchObject({ type: 'USE_ABILITY', pokemonUid: 'p-drak' });
  });

  it('uses Boss Orders to gust a 2-prize KO target instead of hitting a tanky Active', () => {
    let state = setupBoard('dragapult-ex', 'mega-lucario-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const drag = mon('TWM-130', 'p-drag', s);
    drag.energy.push({ uid: 'e1', cardId: 'MEE-10', owner: s }, { uid: 'e2', cardId: 'MEE-13', owner: s });
    state.players[s].active = drag;
    state.players[s].bench = [mon('TWM-128', 'p-dreepy', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'h-boss', cardId: 'MEG-114', owner: s }];

    // Opponent has full-HP 340 HP Mega Lucario ex Active and 170 HP Meowth ex on Bench!
    state.players[opp].active = mon('MEG-77', 'o-luc', opp);
    state.players[opp].bench = [mon('POR-62', 'o-meowth', opp), null, null, null, null];

    const a1 = chooseAction(state, s, 'normal').action;
    expect(a1).toMatchObject({ type: 'PLAY_SUPPORTER', cardUid: 'h-boss' });
    state = apply(state, a1).state;

    const a2 = chooseAction(state, s, 'normal').action;
    expect(a2).toMatchObject({ type: 'CHOOSE_TARGET', targetUids: ['o-meowth'] });
  });

  it('Dusknoir Cursed Blast does NOT hand opponent their final Prize, and DOES fire for lethal when safe', () => {
    const state = setupBoard('alakazam-dusknoir', 'dragapult-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const ala = mon('MEG-56', 'p-ala', s);
    ala.energy.push({ uid: 'p1', cardId: 'MEE-13', owner: s });
    state.players[s].active = ala;
    state.players[s].bench = [mon('PRE-37', 'p-dusknoir', s), null, null, null, null];
    state.players[s].hand = [{ uid: 'h1', cardId: 'MEE-13', owner: s }];
    state.players[opp].active = mon('TWM-130', 'o-drag', opp);
    state.players[opp].bench = [mon('TWM-129', 'o-drak', opp), null, null, null, null]; // 90 HP -> Cursed Blast KO

    // Case 1: Opponent has 1 Prize left -> MUST NOT self-KO Dusknoir!
    state.players[opp].prizes = [state.players[opp].prizes[0], null, null, null, null, null];
    const safeAct = chooseAction(state, s, 'normal').action;
    expect(safeAct.type).not.toBe('USE_ABILITY');

    // Case 2: Opponent has 3 Prizes left and we have 1 Prize left -> MUST fire Cursed Blast on Drakloak to win immediately!
    state.players[opp].prizes = [
      state.players[opp].prizes[0],
      { uid: 'op2', cardId: 'MEE-10', owner: opp },
      { uid: 'op3', cardId: 'MEE-10', owner: opp },
      null,
      null,
      null,
    ];
    state.players[s].prizes = [state.players[s].prizes[0], null, null, null, null, null];
    const winAct = chooseAction(state, s, 'normal').action;
    expect(winAct).toMatchObject({ type: 'USE_ABILITY', pokemonUid: 'p-dusknoir' });
  });

  it('Alakazam Dusknoir preserves a large hand for Powerful Hand instead of shrinking it with Lillie/Judge', () => {
    const state = setupBoard('alakazam-dusknoir', 'mega-lucario-ex');
    const s = state.activeSeat;
    const opp = query.otherSeat(s);
    const ala = mon('MEG-56', 'p-ala', s);
    ala.energy.push({ uid: 'p1', cardId: 'MEE-13', owner: s });
    state.players[s].active = ala;
    state.players[s].bench = [mon('MEG-54', 'p-abra', s), null, null, null, null];
    state.players[opp].active = mon('MEG-77', 'o-luc', opp); // 340 HP
    // 10-card hand (Powerful Hand = 200 damage!) including a Judge/Lillie card
    state.players[s].hand = [
      { uid: 'h-j', cardId: 'POR-76', owner: s }, // Judge (would shrink hand to 4!)
      ...Array.from({ length: 9 }, (_, i) => ({ uid: `h-pad-${i}`, cardId: 'MEE-13', owner: s })),
    ];
    state.players[s].attachedEnergyThisTurn = true;

    const act = chooseAction(state, s, 'normal').action;
    expect(act).toMatchObject({ type: 'USE_ATTACK', attackIndex: 0 });
  });
});
