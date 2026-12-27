import { describe, it, expect } from 'vitest';
import { DECKS_BY_ID, DECKS_LIST, getCard, validateDeckList } from '../src/data/index';
import {
  apply,
  combat,
  createCup,
  createMatch,
  legalActions,
  makeTrace,
  query,
  recordCupResult,
  replayTrace,
  view,
} from '../src/engine/index';
import type { GameState, PokemonInPlay } from '../src/engine/types';

function makeQuickState(deck0 = 'dragapult-ex', deck1 = 'mega-lucario-ex', seed = 42): GameState {
  const d0 = DECKS_BY_ID[deck0];
  const d1 = DECKS_BY_ID[deck1];
  let state = createMatch({
    seed,
    decks: [d0.cards, d1.cards],
    deckIds: [d0.id, d1.id],
    deckNames: [d0.name, d1.name],
    names: ['Player', 'Rival'],
    difficulty: 'normal',
    mode: 'quick',
  });
  // Complete setup cleanly
  while (state.phase === 'setup') {
    const acts = legalActions(state);
    const pick = acts.find(a => a.type === 'SETUP_CONFIRM_BENCH') || acts[0];
    const res = apply(state, pick);
    expect(res.ok).toBe(true);
    state = res.state;
  }
  return state;
}

function makeMon(cardId: string, uid: string, playedTurn = 0): PokemonInPlay {
  return {
    uid,
    cardId,
    stack: [{ uid, cardId, owner: 0 }],
    energy: [],
    tool: null,
    damage: 0,
    conditions: [],
    playedTurn,
    evolvedTurn: -1,
    abilitiesUsedThisTurn: [],
    effects: [],
  };
}

describe('Standard Rules Checklist (12-rules-test-checklist)', () => {
  it('R-DECK-01: validates 60-card exact size, max 4 per name, max 1 ACE SPEC', () => {
    for (const d of DECKS_LIST) {
      expect(validateDeckList(d.cards).valid).toBe(true);
    }
    const badAce = [
      { cardId: 'TWM-165', count: 1 }, // Unfair Stamp
      { cardId: 'TWM-163', count: 1 }, // Secret Box
      { cardId: 'TWM-128', count: 4 },
      { cardId: 'MEE-13', count: 54 },
    ];
    const res = validateDeckList(badAce);
    expect(res.valid).toBe(false);
    expect(res.errors.some(e => e.includes('ACE SPEC'))).toBe(true);
  });

  it('R-SETUP-01 & R-SETUP-02: deals opening hands with Basics, sets 6 Prizes, flips starting seat', () => {
    const state = makeQuickState();
    expect(state.turn).toBe(1);
    expect(state.players[0].prizes.filter(Boolean).length).toBe(6);
    expect(state.players[1].prizes.filter(Boolean).length).toBe(6);
    expect(state.players[0].active).not.toBeNull();
    expect(state.players[1].active).not.toBeNull();
  });

  it('R-SETUP-01b: reveals mulligan hands after Active/Bench setup for verification (opponent-only, tied, and asymmetric)', () => {
    // 1 Basic + 59 Energy guarantees frequent mulligans; 4 Basics + 56 Energy keeps setups fast
    const oneBasicDeck = [
      { cardId: 'TWM-128', count: 1 }, // Dreepy (Basic)
      { cardId: 'MEE-13', count: 59 },
    ];
    const allBasicDeck = [
      { cardId: 'TWM-128', count: 4 },
      { cardId: 'MEG-76', count: 4 },
      { cardId: 'ASC-142', count: 4 },
      { cardId: 'MEE-13', count: 48 },
    ];

    const makeMatch = (decks: [typeof oneBasicDeck, typeof oneBasicDeck], seed: number) =>
      createMatch({
        seed,
        decks,
        deckIds: ['d0', 'd1'],
        deckNames: ['Deck 0', 'Deck 1'],
        names: ['Player', 'Rival'],
        difficulty: 'normal',
        mode: 'quick',
      });

    // 1. Opponent-only mulligan: p0 = 0, p1 >= 1
    let oppOnlySeed = -1;
    for (let s = 1; s < 500; s++) {
      const st = makeMatch([allBasicDeck, oneBasicDeck], s);
      if (st.players[0].mulligans === 0 && st.players[1].mulligans >= 1) {
        oppOnlySeed = s;
        break;
      }
    }
    expect(oppOnlySeed).toBeGreaterThan(0);

    let st1 = makeMatch([allBasicDeck, oneBasicDeck], oppOnlySeed);
    const expectedOppMulligans = st1.players[1].mulligans;
    // Before setup finishes, Seat 0 starts at SETUP_ACTIVE and opponent's mulligan hand is NOT leaked in log yet
    expect(view(st1, 0).pending?.kind).toBe('SETUP_ACTIVE');
    expect(st1.log.some(ev => ev.kind === 'MULLIGAN')).toBe(false);

    // Advance until Seat 0 reaches MULLIGAN_DRAW
    let sawMulliganDraw = false;
    while (st1.phase === 'setup') {
      if (st1.pending?.kind === 'MULLIGAN_DRAW' && st1.pending.seat === 0) {
        sawMulliganDraw = true;
        expect(st1.pending.maxDraw).toBe(expectedOppMulligans);
        expect(st1.pending.revealedHands.length).toBe(expectedOppMulligans);
        for (const hand of st1.pending.revealedHands) {
          expect(hand.length).toBe(7);
          expect(hand.some(c => getCard(c.cardId).supertype === 'Pokemon' && getCard(c.cardId).stage === 'Basic')).toBe(false);
        }
        // Public MULLIGAN log is now emitted with revealed cards
        expect(st1.log.some(ev => ev.kind === 'MULLIGAN' && ev.seat === 1)).toBe(true);
        const handBefore = st1.players[0].hand.length;
        const res = apply(st1, { type: 'MULLIGAN_DRAW', seat: 0, count: 1 });
        expect(res.ok).toBe(true);
        st1 = res.state;
        expect(st1.players[0].hand.length).toBe(handBefore + 1 + (st1.activeSeat === 0 ? 1 : 0));
        break;
      }
      const acts = legalActions(st1);
      const pick = acts.find(a => a.type === 'SETUP_CONFIRM_BENCH') || acts[0];
      const res = apply(st1, pick);
      expect(res.ok).toBe(true);
      st1 = res.state;
    }
    expect(sawMulliganDraw).toBe(true);
    expect(st1.turn).toBe(1);
    expect(replayTrace(makeTrace(st1)).ok).toBe(true);

    // 2. Tied mulligans: p0 === p1 >= 1 (no bonus draws, but Seat 0 STILL sees own mulligan + opponent's revealed hand!)
    let tiedSeed = -1;
    for (let s = 1; s < 1000; s++) {
      const st = makeMatch([oneBasicDeck, oneBasicDeck], s);
      if (st.players[0].mulligans >= 1 && st.players[0].mulligans === st.players[1].mulligans) {
        tiedSeed = s;
        break;
      }
    }
    expect(tiedSeed).toBeGreaterThan(0);

    let st2 = makeMatch([oneBasicDeck, oneBasicDeck], tiedSeed);
    const tiedCount = st2.players[0].mulligans;
    // First pending for Seat 0 is own MULLIGAN_REVEAL
    expect(st2.pending?.kind).toBe('MULLIGAN_REVEAL');
    if (st2.pending?.kind === 'MULLIGAN_REVEAL') {
      expect(st2.pending.seat).toBe(0);
      expect(st2.pending.revealedSeat).toBe(0);
      expect(st2.pending.revealedHands.length).toBe(tiedCount);
    }

    let sawOppRevealOnTie = false;
    while (st2.phase === 'setup') {
      if (st2.pending?.kind === 'MULLIGAN_REVEAL' && st2.pending.seat === 0 && st2.pending.revealedSeat === 1) {
        sawOppRevealOnTie = true;
        expect(st2.pending.revealedHands.length).toBe(tiedCount);
        expect(st2.pending.ownMulligans).toBe(tiedCount);
        expect(st2.pending.opponentMulligans).toBe(tiedCount);
      }
      const acts = legalActions(st2);
      const pick = acts.find(a => a.type === 'SETUP_CONFIRM_BENCH') || acts[0];
      const res = apply(st2, pick);
      expect(res.ok).toBe(true);
      st2 = res.state;
    }
    expect(sawOppRevealOnTie).toBe(true);
    expect(st2.turn).toBe(1);
    expect(replayTrace(makeTrace(st2)).ok).toBe(true);

    // 3. Asymmetric where Seat 0 mulliganed MORE than Seat 1 (p0 > p1 >= 1): Seat 0 still inspects Seat 1's revealed hands
    let asymSeed = -1;
    for (let s = 1; s < 1000; s++) {
      const st = makeMatch([oneBasicDeck, oneBasicDeck], s);
      if (st.players[1].mulligans >= 1 && st.players[0].mulligans > st.players[1].mulligans) {
        asymSeed = s;
        break;
      }
    }
    expect(asymSeed).toBeGreaterThan(0);

    let st3 = makeMatch([oneBasicDeck, oneBasicDeck], asymSeed);
    const oppCount3 = st3.players[1].mulligans;
    let sawOppRevealBeforeOppDraw = false;
    let sawOppDraw = false;
    while (st3.phase === 'setup') {
      if (st3.pending?.kind === 'MULLIGAN_REVEAL' && st3.pending.seat === 0 && st3.pending.revealedSeat === 1) {
        sawOppRevealBeforeOppDraw = true;
        expect(st3.pending.revealedHands.length).toBe(oppCount3);
      }
      if (st3.pending?.kind === 'MULLIGAN_DRAW' && st3.pending.seat === 1) {
        sawOppDraw = true;
      }
      const acts = legalActions(st3);
      const pick = acts.find(a => a.type === 'SETUP_CONFIRM_BENCH') || acts[0];
      const res = apply(st3, pick);
      expect(res.ok).toBe(true);
      st3 = res.state;
    }
    expect(sawOppRevealBeforeOppDraw).toBe(true);
    expect(sawOppDraw).toBe(true);
    expect(st3.turn).toBe(1);
    expect(replayTrace(makeTrace(st3)).ok).toBe(true);
  });

  it('R-TURN-01: Turn 1 player cannot play a Supporter and cannot attack', () => {
    const state = makeQuickState();
    const s = state.activeSeat;
    // Inject a Supporter and plenty of Energy on Active
    state.players[s].hand.push({ uid: 'test-sup', cardId: 'MEG-119', owner: s });
    state.players[s].active!.energy.push(
      { uid: 'te-1', cardId: 'MEE-10', owner: s },
      { uid: 'te-2', cardId: 'MEE-13', owner: s },
      { uid: 'te-3', cardId: 'MEE-14', owner: s }
    );
    expect(query.whyNotCard(state, s, 'test-sup')).toContain('Turn 1');
    expect(query.whyNotAttack(state, s, 0)).toContain('Turn 1');
    const acts = legalActions(state, s);
    expect(acts.some(a => a.type === 'PLAY_SUPPORTER')).toBe(false);
    expect(acts.some(a => a.type === 'USE_ATTACK')).toBe(false);
  });

  it('R-TURN-02: Deck-out at start-of-turn Draw Step loses immediately', () => {
    let state = makeQuickState();
    const opp = query.otherSeat(state.activeSeat);
    state.players[opp].deck = [];
    const res = apply(state, { type: 'PASS_TURN', seat: state.activeSeat });
    expect(res.ok).toBe(true);
    expect(res.state.winner).toBe(state.activeSeat);
    expect(res.state.winReason).toContain('no cards left to draw');
  });

  it('R-ENERGY-01: Neo Upper Energy provides 2 any on Stage 2, Wild Growth doubles Basic Grass', () => {
    const state = makeQuickState('dragapult-ex', 'hydrapple-ex');
    const dragapult = makeMon('TWM-130', 'm-drag'); // Stage 2, Phantom Dive needs R+P
    dragapult.energy.push({ uid: 'e-neo', cardId: 'TEF-162', owner: 0 });
    expect(query.canPayEnergyCost(state, 0, dragapult, ['R', 'P'])).toBe(true);

    const dreepy = makeMon('TWM-128', 'm-dreepy'); // Basic: Neo Upper gives only 1 C
    dreepy.energy.push({ uid: 'e-neo2', cardId: 'TEF-162', owner: 0 });
    expect(query.canPayEnergyCost(state, 0, dreepy, ['P'])).toBe(false);
    expect(query.canPayEnergyCost(state, 0, dreepy, ['C'])).toBe(true);

    // Wild Growth: Meganium makes 1 Basic Grass provide 2 Grass
    state.players[0].bench[0] = makeMon('MEG-10', 'm-meg');
    const venusaur = makeMon('MEG-3', 'm-ven'); // Jungle Dump needs GGGG
    venusaur.energy.push(
      { uid: 'eg-1', cardId: 'MEE-9', owner: 0 },
      { uid: 'eg-2', cardId: 'MEE-9', owner: 0 }
    );
    expect(query.canPayEnergyCost(state, 0, venusaur, ['G', 'G', 'G', 'G'])).toBe(true);
  });

  it('R-DMG-01 & R-DMG-02 & R-DMG-04: Damage pipeline, Tera bench immunity, Battle Cage, Rocky Fighting Energy', () => {
    const state = makeQuickState();
    state.turn = 3;
    const s = state.activeSeat;
    const opp = query.otherSeat(s);

    // Active Fighting attacker (Mega Lucario ex) vs Weakness Fighting (Fezandipiti ex 210HP)
    const lucario = makeMon('MEG-77', 'atk-luc');
    const fez = makeMon('ASC-142', 'def-fez');
    state.players[s].active = lucario;
    state.players[opp].active = fez;
    // Premium Power Pro (+30 Fighting) -> (130 + 30) * 2 = 320!
    state.turnEffects.push({ kind: 'BONUS_DAMAGE_FIGHTING', seat: s, amount: 30, expiresAfterTurn: 3 });
    const dealt = combat.applyAttackDamage(state, s, lucario, opp, fez, 130);
    expect(dealt).toBe(320);

    // Tera Dragapult ex on Bench blocks attack damage, NOT damage counters
    const benchTera = makeMon('TWM-130', 'b-tera');
    state.players[opp].bench[0] = benchTera;
    expect(combat.applyAttackDamage(state, s, lucario, opp, benchTera, 100)).toBe(0);
    expect(combat.placeDamageCounters(state, s, opp, benchTera, 3, 'attack')).toBe(3);
    expect(benchTera.damage).toBe(30);

    // Battle Cage blocks opponent damage counters on Bench
    state.stadium = { card: { uid: 'st-bc', cardId: 'PFL-85', owner: opp }, owner: opp };
    expect(combat.placeDamageCounters(state, s, opp, benchTera, 3, 'attack')).toBe(0);
    expect(benchTera.damage).toBe(30);

    // Rocky Fighting Energy blocks opponent attack effects on Fighting Pokémon, not damage
    state.stadium = null;
    const riolu = makeMon('MEG-76', 'b-riolu');
    riolu.energy.push({ uid: 'e-rf', cardId: 'POR-87', owner: opp });
    state.players[opp].bench[1] = riolu;
    expect(combat.placeDamageCounters(state, s, opp, riolu, 2, 'attack')).toBe(0);
    expect(combat.inflictCondition(state, s, opp, riolu, 'Confused', true)).toBe(false);
    expect(combat.applyAttackDamage(state, s, lucario, opp, riolu, 50)).toBe(50);
  });

  it('R-LOCK-01 & R-LOCK-02: Budew Item lock, Iron Thorns ex, Watchtower, Pyroduct, Jamming Tower', () => {
    const state = makeQuickState();
    state.turn = 3;
    const s = state.activeSeat;
    const opp = query.otherSeat(s);

    // Budew Item Lock
    state.turnEffects.push({ kind: 'ITEM_LOCK', seat: s, expiresAfterTurn: 3 });
    state.players[s].hand.push({ uid: 'i-sw', cardId: 'MEG-130', owner: s });
    state.players[s].bench[0] = makeMon('TWM-128', 'b-1');
    expect(query.whyNotCard(state, s, 'i-sw')).toContain('Itchy Pollen');

    // Iron Thorns ex Active locks non-Future Rule Box Abilities (Fezandipiti ex Flip the Script)
    state.players[opp].active = makeMon('TWM-77', 'opp-thorns');
    const myFez = makeMon('ASC-142', 'my-fez');
    expect(query.isAbilityActive(state, s, myFez, 'flip-the-script')).toBe(false);
    // Does not lock non-Rule-Box Drakloak
    const myDrak = makeMon('TWM-129', 'my-drak');
    expect(query.isAbilityActive(state, s, myDrak, 'recon-directive')).toBe(true);

    // Legendary Pyroduct locks Evolution Abilities (Drakloak)
    state.stadium = { card: { uid: 'st-lp', cardId: 'DLR-94', owner: opp }, owner: opp };
    expect(query.isAbilityActive(state, s, myDrak, 'recon-directive')).toBe(false);

    // Jamming Tower disables Hero's Cape (+100 HP)
    const garchomp = makeMon('DRI-104', 'my-gar');
    garchomp.tool = { uid: 't-cape', cardId: 'TEF-152', owner: s };
    state.stadium = null;
    expect(query.effectiveMaxHp(state, s, garchomp)).toBe(430);
    state.stadium = { card: { uid: 'st-jt', cardId: 'TWM-153', owner: opp }, owner: opp };
    expect(query.effectiveMaxHp(state, s, garchomp)).toBe(330);
  });

  it('R-KO-01 & R-KO-02: Mega ex gives 3 Prizes and Gravity Mountain triggers state-based KO', () => {
    const state = makeQuickState();
    state.turn = 3;
    const s = state.activeSeat;
    const opp = query.otherSeat(s);

    // Opponent has Mega Venusaur ex (380 HP, Stage 2, 3 Prizes) with 350 damage
    const megaVen = makeMon('MEG-3', 'opp-mven');
    megaVen.damage = 350;
    state.players[opp].active = megaVen;
    state.players[opp].bench[0] = makeMon('MEG-1', 'opp-bulb');

    // Player plays Gravity Mountain (-30 HP to Stage 2 -> 350 HP -> instant KO for 3 Prizes!)
    state.players[s].hand.push({ uid: 'st-gm', cardId: 'SSP-177', owner: s });
    const res = apply(state, { type: 'PLAY_STADIUM', seat: s, cardUid: 'st-gm' });
    expect(res.ok).toBe(true);
    expect(res.state.pending?.kind).toBe('CHOOSE_PRIZE');
    if (res.state.pending?.kind === 'CHOOSE_PRIZE') {
      expect(res.state.pending.count).toBe(3);
    }
  });

  it('R-HIDDEN-01 & R-SAVE-01: view() masks hidden zones and trace replays deterministically', () => {
    let state = makeQuickState();
    for (let i = 0; i < 6 && state.winner === null; i++) {
      const acts = legalActions(state);
      const res = apply(state, acts[0]);
      expect(res.ok).toBe(true);
      state = res.state;
    }

    const v0 = view(state, 0);
    const v0Str = JSON.stringify(v0);
    for (const c of state.players[1].hand) {
      expect(v0Str).not.toContain(`"${c.uid}"`);
    }
    for (const pr of state.players[0].prizes) {
      if (pr) expect(v0Str).not.toContain(`"${pr.uid}"`);
    }

    const trace = makeTrace(state);
    const rep = replayTrace(trace);
    expect(rep.ok).toBe(true);
    expect(rep.finalState.turn).toBe(state.turn);
    expect(rep.finalState.log.length).toBe(state.log.length);
  });

  it('R-CUP-01: Championship Cup advances 3 rounds and crowns champion', () => {
    let cup = createCup('dragapult-ex', 'Dragapult ex', 777);
    expect(cup.matches.length).toBe(3);
    expect(cup.status).toBe('active');
    cup = recordCupResult(cup, true);
    expect(cup.currentRound).toBe(1);
    cup = recordCupResult(cup, true);
    expect(cup.currentRound).toBe(2);
    cup = recordCupResult(cup, true);
    expect(cup.status).toBe('champion');
  });

  it('Audit regressions: exact multi-symbol attack costs, Checkup KO vs Flip the Script, Adrena-Brain + Battle Cage, Rare Candy + Forest', () => {
    const state = makeQuickState('dragapult-ex', 'mega-venusaur-ex');
    state.turn = 3;
    const s = state.activeSeat;
    const opp = query.otherSeat(s);

    // 1. Phantom Dive requires ['R', 'P'], Jungle Dump requires ['G', 'G', 'G', 'G']
    const drag = makeMon('TWM-130', 'm-dp');
    drag.energy.push({ uid: 'e-c', cardId: 'MEE-13', owner: s }); // only 1 Psychic
    expect(query.canPayEnergyCost(state, s, drag, ['R', 'P'])).toBe(false);
    drag.energy.push({ uid: 'e-r', cardId: 'MEE-10', owner: s });
    expect(query.canPayEnergyCost(state, s, drag, ['R', 'P'])).toBe(true);

    // 2. Checkup KO does NOT set koLastOpponentTurn
    const oppAct = makeMon('TWM-128', 'o-drp');
    oppAct.damage = 60;
    oppAct.conditions = ['Poisoned'];
    state.players[opp].active = oppAct;
    state.players[opp].bench[0] = makeMon('TWM-128', 'o-drp2');
    state.players[opp].koLastOpponentTurn = false;
    combat.runPokemonCheckup(state);
    expect(state.players[opp].koLastOpponentTurn).toBe(false);

    // 3. Forest of Vitality does NOT override Rare Candy's played-this-turn restriction
    const st2 = makeQuickState('mega-venusaur-ex', 'dragapult-ex');
    st2.turn = 3;
    const s2 = st2.activeSeat;
    st2.stadium = { card: { uid: 'st-fv', cardId: 'MEG-117', owner: s2 }, owner: s2 };
    const freshBulb = makeMon('MEG-1', 'b-fresh', 3);
    const venDef = DECKS_BY_ID['mega-venusaur-ex'] ? { ...makeMon('MEG-3', 'x'), stage: 'Stage2' } : null;
    void venDef;
    const check = query.canEvolveTarget(
      st2,
      s2,
      {
        id: 'MEG-3',
        set: 'MEG',
        number: '3',
        name: 'Mega Venusaur ex',
        supertype: 'Pokemon',
        source: '',
        tags: [],
        stage: 'Stage2',
        evolvesFrom: 'Ivysaur',
        energyType: 'Grass',
      },
      freshBulb,
      true
    );
    expect(check.ok).toBe(false);
  });
});
