# Poke Forge — Frozen Engine API (`ENGINE-API.md`)

This contract separates `src/engine/` from `src/client/` and `src/ai/`.

## Exports (`src/engine/index.ts`)
- `createMatch(config: MatchConfig): GameState`
  - `config`: `{ seed: number, decks: [DeckList, DeckList], names: [string, string], mode?: 'quick' | 'cup', cupRound?: number }`
  - Runs opening deal (7 cards), automatic mulligan loop (recording opponent bonus draws as a real optional draw decision `MULLIGAN_DRAW` up to mulligan count), and opens `SETUP_ACTIVE` + `SETUP_BENCH` decisions for both seats (simultaneous setup resolved Seat 0 -> Seat 1, then 6 Prizes placed face-down, coin flip chooses who goes first -> Seat 0 or Seat 1 starts Turn 1!).
- `legalActions(state: GameState, seat?: Seat): PlayerAction[]`
- `apply(state: GameState, action: PlayerAction): ApplyResult`
  - Returns `{ ok: true, state: GameState, events: LogEvent[] }` or `{ ok: false, reason: string }`.
- `view(state: GameState, seat: Seat): PlayerView`
  - Strips hidden info: opponent hand replaced with opaque backs (`{ count }`), deck order hidden (own deck viewer provides sorted card IDs only), face-down Prizes masked as `{ index, faceUp: false }`.
- `query`:
  - `effectiveMaxHp(state, seat, pokemonUid): number`
  - `effectiveRetreatCost(state, seat, pokemonUid): number`
  - `isAbilityActive(state, seat, pokemonUid, abilityIndex): boolean`
  - `canPayAttack(state, seat, pokemonUid, attackIndex): { ok: boolean, reason?: string }`
  - `whyNotCard(state, seat, cardUid): string | null`
  - `whyNotAttack(state, seat, pokemonUid, attackIndex): string | null`
  - `whyNotRetreat(state, seat): string | null`
  - `getBoardSummary(state): { turn, activeSeat, prizes: [number, number], winner }`
- `makeTrace(state): ReplayTrace` / `replayTrace(trace): ReplayResult`

## Action Union (`PlayerAction`)
- `SETUP_SELECT_ACTIVE { cardUid }`
- `SETUP_TOGGLE_BENCH { cardUid }` / `SETUP_CONFIRM_BENCH`
- `MULLIGAN_DRAW { count }` (0..mulligans)
- `PLAY_BASIC { cardUid, slotIndex? }` (Bench slot 0..4)
- `EVOLVE_POKEMON { cardUid, targetUid }`
- `ATTACH_ENERGY { cardUid, targetUid }`
- `PLAY_ITEM { cardUid }`
- `PLAY_SUPPORTER { cardUid }`
- `PLAY_STADIUM { cardUid }`
- `ATTACH_TOOL { cardUid, targetUid }`
- `USE_ABILITY { pokemonUid, abilityIndex, fromHandCardUid? }`
- `RETREAT { benchUid }` (followed by energy discard choice if retreat cost > 0)
- `USE_ATTACK { attackIndex }`
- `PASS_TURN`
- `CHOOSE_CARDS { cardUids: string[] }` (answers `PICK_CARDS`: deck search, discard pick, hand discard, top-N look, etc.)
- `CHOOSE_TARGET { targetUids: string[] }` (answers `PICK_POKEMON` / `PICK_ENERGY` / `PICK_PRIZE` / `CHOOSE_NEW_ACTIVE`)
- `CHOOSE_OPTION { optionId: string }` (answers `PICK_OPTION`: modal choices like Kieran, Blowtorch mode, Night Joker attack pick, coin/confirm)
- `ALLOCATE_COUNTERS { allocations: Record<string, number> }` (answers `DISTRIBUTE_COUNTERS` e.g. Phantom Dive 6 counters, Adrena-Brain up to 3 counters)

## Structured Log Events (`LogEvent`)
Every `LogEvent` has `{ seq, turn, seat, kind, message, data }` where `kind` drives both the UI log drawer, battle FX (`src/client/fx.ts`), and audio (`src/audio/audio.ts`).
Kinds: `MATCH_START`, `MULLIGAN`, `COIN_FLIP`, `TURN_START`, `DRAW`, `PLAY_BASIC`, `EVOLVE`, `ATTACH_ENERGY`, `PLAY_TRAINER`, `STADIUM_SET`, `ATTACH_TOOL`, `ABILITY`, `RETREAT`, `SWITCH`, `ATTACK`, `DAMAGE`, `COUNTERS`, `HEAL`, `STATUS`, `KO`, `PRIZE_TAKE`, `DECK_SHUFFLE`, `DISCARD`, `EFFECT_BLOCKED`, `COIN_TOSS`, `CHECKUP`, `WIN`.
