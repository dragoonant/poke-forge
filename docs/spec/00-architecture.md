# Poke Forge — Architecture & Frozen Contracts

## Core Design Principles
1. **Plain-JSON State:** `GameState` contains zero class instances, functions, Maps, or Sets. Every snapshot serializes directly to JSON for `localStorage` autosave (KB Rule 22), replay, and Web Worker AI cloning.
2. **One Pending Decision (`state.pending`):** Every choice (setup Active/Bench, mulligan redraw, card search, target pick, damage-counter allocation, discard cost, energy move, attack copy, new Active after KO, Prize selection) is represented as a typed `PendingDecision` on `state`. Every answer is a `PlayerAction` in `legalActions(state, seat)`.
3. **Never Empty, Never Throw:** `legalActions(state, seat)` is never empty while `state.winner === null` (at minimum `PASS_TURN` or a valid decision answer exists). `apply(state, action)` rejects illegal actions with `{ ok: false, reason }` and never throws.
4. **Hidden-Information Projection (`view(state, seat)`):** Both UI and AI receive `PlayerView`, where opponent hand cards, both decks' order, and face-down Prize cards are masked (only counts or sorted-deck lists for the owner's own deck viewer when allowed).
5. **One Door Per Rule (enforced by gate):**
   - `applyDamage` / `placeDamageCounters` (damage modifiers, Tera bench immunity, Flower Curtain, Battle Cage, Rocky Fighting Energy, Weakness ×2, Resistance -30, damage reduction, KO check)
   - `canPayEnergy` / `effectiveEnergyProvided` (Basic Energy, Neo Upper Energy on Stage 2, Wild Growth double Grass, special energies)
   - `query.*` (`effectiveMaxHp`, `effectiveRetreatCost`, `isAbilityActive`, `canPlayCard`, `canEvolve`, `whyNot`) — UI never computes rules math.
6. **Cards as Data + Registered Handlers:** Every card definition is structured JSON/TS data validated at startup (`tools/validate-data.ts`). Cards with `{ unimplemented: string }` are rejected from registered decks. `src/data/defects.ts` gates broken cards out of playable pools.
7. **Championship Cup Progression in Engine State:** Cup state (`CupState`: bracket rounds, player deck, opponent seeds, match results, current round) lives in pure serializable engine types (`src/engine/cup.ts`) alongside match state from M2.
