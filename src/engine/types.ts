export type EnergyType =
  | 'Grass'
  | 'Fire'
  | 'Water'
  | 'Lightning'
  | 'Psychic'
  | 'Fighting'
  | 'Darkness'
  | 'Metal'
  | 'Dragon'
  | 'Colorless';

export type EnergySymbol = 'G' | 'R' | 'W' | 'L' | 'P' | 'F' | 'D' | 'M' | 'N' | 'C';

export type CardSupertype = 'Pokemon' | 'Trainer' | 'Energy';
export type PokemonStage = 'Basic' | 'Stage1' | 'Stage2';
export type TrainerSubtype = 'Item' | 'Supporter' | 'Stadium' | 'Tool';
export type EnergySubtype = 'Basic' | 'Special';
export type RuleBox = 'none' | 'ex' | 'mega-ex';
export type SpecialCondition = 'Poisoned' | 'Burned' | 'Asleep' | 'Paralyzed' | 'Confused';
export type Seat = 0 | 1;
export type Difficulty = 'easy' | 'normal' | 'hard';

export type CardTag =
  | 'tera'
  | 'ace-spec'
  | 'future'
  | 'ns'
  | 'cynthias'
  | 'ethans'
  | 'lillies'
  | 'team-rocket';

export interface AbilityDef {
  id: string;
  name: string;
  trigger: 'activated' | 'passive' | 'on-bench-from-hand' | 'on-evolve-from-hand' | 'from-hand';
  /** Original concise summary of what this ability does (Mallet posture). */
  summary: string;
  /** Optional usage cap tag (e.g. 'flip-the-script', 'subjugating-chains', 'lunar-cycle', 'last-ditch', 'run-errand'). */
  oncePerTurnTag?: string;
  /** Unlimited uses per turn (e.g. Solar Transfer). */
  unlimited?: boolean;
}

export interface AttackDef {
  id: string;
  name: string;
  cost: EnergySymbol[];
  baseDamage: number;
  damageModifier?: '' | '+' | '×';
  /** Original concise summary of attack effect (Mallet posture). */
  summary: string;
  /** True if attack targets a chosen opponent Pokémon instead of automatically Active. */
  targetsAnyOpponent?: boolean;
  /** True if attack damage ignores Resistance. */
  ignoreResistance?: boolean;
  /** True if attack damage ignores Weakness. */
  ignoreWeakness?: boolean;
  /** True if attack damage ignores all effects on defending Pokémon (Shred / Destructive Drill). */
  ignoreDefenderEffects?: boolean;
}

export interface CardDef {
  id: string; // e.g. "TWM-130"
  set: string;
  number: string;
  name: string;
  supertype: CardSupertype;
  regulationMark?: string;
  source: string;
  tags: CardTag[];

  // Pokemon fields
  stage?: PokemonStage;
  evolvesFrom?: string;
  hp?: number;
  energyType?: EnergyType;
  weakness?: EnergyType | null;
  resistance?: EnergyType | null;
  retreatCost?: number;
  ruleBox?: RuleBox;
  prizes?: 1 | 2 | 3;
  abilities?: AbilityDef[];
  attacks?: AttackDef[];

  // Trainer fields
  trainerSubtype?: TrainerSubtype;
  trainerEffectId?: string;
  summary?: string;

  // Energy fields
  energySubtype?: EnergySubtype;
  provides?: EnergyType;
  specialEnergyId?: string;

  /** If set, validation refuses to include this card in any registered deck. */
  unimplemented?: string;
}

export interface DeckEntry {
  cardId: string;
  count: number;
}

export interface DeckDef {
  id: string;
  name: string;
  archetype: string;
  primaryType: EnergyType;
  featuredCardId: string;
  description: string;
  sourceUrl: string;
  fetchedDate: string;
  cards: DeckEntry[];
}

export interface CardInstance {
  uid: string;
  cardId: string;
  owner: Seat;
}

export interface PokemonInPlay {
  uid: string; // top card uid (changes on zone move; stays stable across evolution stack tracking)
  cardId: string;
  stack: CardInstance[]; // bottom-to-top evolution stack (top is current stage)
  energy: CardInstance[];
  tool: CardInstance | null;
  damage: number; // in HP units, always multiple of 10
  conditions: SpecialCondition[];
  playedTurn: number;
  evolvedTurn: number;
  /** Ability IDs used this turn on this specific Pokémon instance. */
  abilitiesUsedThisTurn: string[];
  /** Temporary effects lasting until end of next turn or cleared on bench/evolve. */
  effects: PokemonEffect[];
}

export interface PokemonEffect {
  kind:
    | 'CANT_ATTACK_NEXT_TURN'
    | 'CANT_USE_ATTACK_NEXT_TURN'
    | 'CANT_RETREAT_NEXT_TURN'
    | 'PREVENT_ALL_DAMAGE_AND_EFFECTS'
    | 'TAKE_LESS_DAMAGE'
    | 'DEAL_LESS_DAMAGE';
  attackName?: string;
  amount?: number;
  expiresAfterTurn: number; // turn number after which it clears
}

export interface TurnEffect {
  kind:
    | 'BONUS_DAMAGE_VS_EX'
    | 'BONUS_DAMAGE_FIGHTING'
    | 'ITEM_LOCK';
  seat: Seat; // affected seat (attacker for bonus, locked player for ITEM_LOCK)
  amount?: number;
  expiresAfterTurn: number;
}

export interface PlayerState {
  seat: Seat;
  name: string;
  deckId: string;
  deck: CardInstance[]; // index 0 is top of deck
  hand: CardInstance[];
  discard: CardInstance[];
  prizes: (CardInstance | null)[]; // length 6 initially; taken prizes become null or removed; we keep array of remaining CardInstances
  active: PokemonInPlay | null;
  bench: (PokemonInPlay | null)[]; // length 5 slots (supports drag to specific slot! Rule 31)
  mulligans: number;
  /** Opening 7-card hands revealed due to having no Basic Pokémon. */
  mulliganHands: CardInstance[][];
  /** Whether this seat has acknowledged its own mulligan hand(s) before setup. */
  ownMulliganAck: boolean;
  /** Whether this seat has inspected opponent's revealed mulligan hand(s) after setup. */
  oppMulliganAck: boolean;
  setupReady: boolean;
  koLastOpponentTurn: boolean;
  /** Per-turn flags reset on start of seat's turn */
  attachedEnergyThisTurn: boolean;
  playedSupporterThisTurn: boolean;
  playedStadiumThisTurn: boolean;
  usedStadiumThisTurn: boolean;
  retreatedThisTurn: boolean;
  usedGlobalAbilityTags: string[];
  /** Tracking Festival Lead double attack */
  attackedCountThisTurn: number;
}

export type PendingDecision =
  | {
      kind: 'SETUP_ACTIVE';
      seat: Seat;
      prompt: string;
      candidateUids: string[];
    }
  | {
      kind: 'SETUP_BENCH';
      seat: Seat;
      prompt: string;
      selectedUids: string[];
      candidateUids: string[];
      maxCount: number;
    }
  | {
      kind: 'MULLIGAN_REVEAL';
      seat: Seat;
      /** Whose Basic-less mulligan hands are being shown (same as seat for own mulligan, otherSeat for opponent's). */
      revealedSeat: Seat;
      prompt: string;
      revealedHands: CardInstance[][];
      ownMulligans: number;
      opponentMulligans: number;
    }
  | {
      kind: 'MULLIGAN_DRAW';
      seat: Seat;
      prompt: string;
      maxDraw: number;
      /** Opponent's revealed Basic-less mulligan hand(s) for verification. */
      revealedHands: CardInstance[][];
      ownMulligans: number;
      opponentMulligans: number;
    }
  | {
      kind: 'PICK_CARDS';
      seat: Seat;
      sourceCardId: string;
      purpose: string;
      prompt: string;
      zone: 'deck' | 'hand' | 'discard' | 'top-deck';
      cards: CardInstance[]; // visible cards in this picker (all cards in zone for open info; valid ones marked in validUids)
      validUids: string[];
      min: number;
      max: number;
      /** Optional constraint for multi-category picks (e.g. Dawn, Secret Box, Crispin, Hilda, Adventure Lantern). */
      filterTag?: string;
      continuation: Continuation;
    }
  | {
      kind: 'PICK_POKEMON';
      seat: Seat;
      sourceCardId: string;
      purpose: string;
      prompt: string;
      targetSeat: Seat | 'both';
      validUids: string[];
      min: number;
      max: number;
      continuation: Continuation;
    }
  | {
      kind: 'PICK_ENERGY';
      seat: Seat;
      sourceCardId: string;
      purpose: string;
      prompt: string;
      pokemonUid: string;
      pokemonSeat: Seat;
      validEnergyUids: string[];
      min: number;
      max: number;
      continuation: Continuation;
    }
  | {
      kind: 'PICK_OPTION';
      seat: Seat;
      sourceCardId: string;
      purpose: string;
      prompt: string;
      options: { id: string; label: string; detail?: string }[];
      continuation: Continuation;
    }
  | {
      kind: 'DISTRIBUTE_COUNTERS';
      seat: Seat;
      sourceCardId: string;
      purpose: string;
      prompt: string;
      targetSeat: Seat;
      validTargetUids: string[];
      totalCounters: number;
      exact: boolean; // true for Phantom Dive (must place all 6 if targets exist), false for Adrena-Brain (up to max)
      continuation: Continuation;
    }
  | {
      kind: 'CHOOSE_PRIZE';
      seat: Seat;
      prompt: string;
      count: number;
      availableIndices: number[];
    }
  | {
      kind: 'CHOOSE_NEW_ACTIVE';
      seat: Seat;
      prompt: string;
      validBenchUids: string[];
      /** If true, resume pending post-KO sequence (e.g. opponent choosing new Active too or ending turn). */
      afterStep: 'end-turn' | 'continue-main' | 'continue-attack' | 'checkup';
    };

export interface Continuation {
  id: string;
  data: Record<string, unknown>;
}

export type LogEventKind =
  | 'MATCH_START'
  | 'MULLIGAN'
  | 'COIN_FLIP'
  | 'TURN_START'
  | 'DRAW'
  | 'PLAY_BASIC'
  | 'EVOLVE'
  | 'ATTACH_ENERGY'
  | 'PLAY_TRAINER'
  | 'STADIUM_SET'
  | 'ATTACH_TOOL'
  | 'ABILITY'
  | 'RETREAT'
  | 'SWITCH'
  | 'ATTACK'
  | 'DAMAGE'
  | 'COUNTERS'
  | 'HEAL'
  | 'STATUS'
  | 'KO'
  | 'PRIZE_TAKE'
  | 'DECK_SHUFFLE'
  | 'DISCARD'
  | 'EFFECT_BLOCKED'
  | 'COIN_TOSS'
  | 'CHECKUP'
  | 'WIN';

export interface LogEvent {
  seq: number;
  turn: number;
  seat: Seat;
  kind: LogEventKind;
  message: string;
  data?: Record<string, unknown>;
}

export type PlayerAction =
  | { type: 'SETUP_SELECT_ACTIVE'; seat: Seat; cardUid: string }
  | { type: 'SETUP_TOGGLE_BENCH'; seat: Seat; cardUid: string }
  | { type: 'SETUP_CONFIRM_BENCH'; seat: Seat }
  | { type: 'MULLIGAN_ACK'; seat: Seat }
  | { type: 'MULLIGAN_DRAW'; seat: Seat; count: number }
  | { type: 'PLAY_BASIC'; seat: Seat; cardUid: string; slotIndex?: number }
  | { type: 'EVOLVE_POKEMON'; seat: Seat; cardUid: string; targetUid: string }
  | { type: 'ATTACH_ENERGY'; seat: Seat; cardUid: string; targetUid: string }
  | { type: 'PLAY_ITEM'; seat: Seat; cardUid: string }
  | { type: 'PLAY_SUPPORTER'; seat: Seat; cardUid: string }
  | { type: 'PLAY_STADIUM'; seat: Seat; cardUid: string }
  | { type: 'USE_STADIUM'; seat: Seat }
  | { type: 'ATTACH_TOOL'; seat: Seat; cardUid: string; targetUid: string }
  | { type: 'USE_ABILITY'; seat: Seat; pokemonUid: string; abilityIndex: number; fromHandCardUid?: string }
  | { type: 'RETREAT'; seat: Seat; benchUid: string }
  | { type: 'USE_ATTACK'; seat: Seat; attackIndex: number }
  | { type: 'PASS_TURN'; seat: Seat }
  | { type: 'CHOOSE_CARDS'; seat: Seat; cardUids: string[] }
  | { type: 'CHOOSE_TARGET'; seat: Seat; targetUids: string[] }
  | { type: 'CHOOSE_OPTION'; seat: Seat; optionId: string }
  | { type: 'ALLOCATE_COUNTERS'; seat: Seat; allocations: Record<string, number> }
  | { type: 'CHOOSE_PRIZE'; seat: Seat; indices: number[] };

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  nextUid: number;
  turn: number; // 0 during setup; 1 = first player's first turn
  activeSeat: Seat;
  startingSeat: Seat;
  phase: 'setup' | 'main' | 'attack' | 'checkup' | 'finished';
  players: [PlayerState, PlayerState];
  stadium: { card: CardInstance; owner: Seat } | null;
  turnEffects: TurnEffect[];
  pending: PendingDecision | null;
  /** Queue of post-KO resolutions (prizes + new active selections). */
  koQueue: {
    prizeSeat?: Seat;
    prizesToTake?: number;
    newActiveSeat?: Seat;
    afterStep: 'end-turn' | 'continue-main' | 'continue-attack' | 'checkup';
  }[];
  /** Deferred end-of-attack / turn continuation when attack triggers a choice. */
  afterPending: 'none' | 'end-turn' | 'festival-second-attack' | 'checkup';
  winner: Seat | 'draw' | null;
  winReason: string | null;
  log: LogEvent[];
  actionHistory: PlayerAction[];
  /** Setup metadata for trace & save display. */
  config: MatchConfig;
}

export interface MatchConfig {
  seed: number;
  decks: [DeckEntry[], DeckEntry[]];
  deckIds: [string, string];
  deckNames: [string, string];
  names: [string, string];
  difficulty: Difficulty;
  mode: 'quick' | 'cup';
  cupRound?: number;
}

export interface ApplyResult {
  ok: boolean;
  state: GameState;
  events: LogEvent[];
  reason?: string;
}

/** Masked view for seat (hidden-info projection). */
export interface PlayerView {
  seat: Seat;
  turn: number;
  activeSeat: Seat;
  startingSeat: Seat;
  phase: GameState['phase'];
  stadium: GameState['stadium'];
  turnEffects: TurnEffect[];
  pending: PendingDecision | null; // null if pending belongs to opponent (except safe waiting label)
  waitingForOpponent: boolean;
  winner: GameState['winner'];
  winReason: GameState['winReason'];
  log: LogEvent[];
  me: {
    seat: Seat;
    name: string;
    deckId: string;
    deckCount: number;
    /** Sorted cardIds only — never deck order! (Rule 30) */
    deckSortedCardIds: string[];
    hand: CardInstance[];
    discard: CardInstance[];
    prizesRemaining: number;
    prizeSlots: boolean[]; // true if face-down prize remains at slot
    active: PokemonInPlay | null;
    bench: (PokemonInPlay | null)[];
    attachedEnergyThisTurn: boolean;
    playedSupporterThisTurn: boolean;
    playedStadiumThisTurn: boolean;
    retreatedThisTurn: boolean;
  };
  opponent: {
    seat: Seat;
    name: string;
    deckId: string;
    deckCount: number;
    handCount: number;
    discard: CardInstance[];
    prizesRemaining: number;
    prizeSlots: boolean[];
    active: PokemonInPlay | null;
    bench: (PokemonInPlay | null)[];
  };
}

/** Championship Cup progression state (wired in engine from day one, PLAN D7). */
export interface CupMatchup {
  round: number; // 0 = Quarterfinal, 1 = Semifinal, 2 = Final
  roundName: string;
  opponentDeckId: string;
  opponentName: string;
  difficulty: Difficulty;
  result: 'pending' | 'won' | 'lost';
}

export interface CupState {
  id: string;
  playerDeckId: string;
  playerDeckName: string;
  customDeck?: DeckEntry[];
  seed: number;
  currentRound: number;
  matches: CupMatchup[];
  status: 'active' | 'champion' | 'eliminated';
  startedAt: string;
}
