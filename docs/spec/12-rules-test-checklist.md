# Poke Forge — Rules Test Checklist (`12-rules-test-checklist.md`)

Stable IDs referenced in Vitest test names (`tests/rules.test.ts` and `tests/cards.test.ts`).

- `R-DECK-01`: 60-card exact size, max 4 per name (except Basic Energy), max 1 ACE SPEC.
- `R-SETUP-01`: Opening hand mulligan loop guarantees Basic Pokémon and grants opponent optional bonus draws.
- `R-SETUP-02`: 6 Prize cards placed face-down; coin flip determines starting seat.
- `R-TURN-01`: Turn 1 player cannot play a Supporter and cannot attack.
- `R-TURN-02`: Deck-out at start-of-turn Draw Step immediately loses the match.
- `R-EVOLVE-01`: Cannot evolve on Turn 1 or on a Pokémon played/evolved this turn; evolving clears Special Conditions and attack effects.
- `R-EVOLVE-02`: Rare Candy skips Stage 1 (Basic -> Stage 2) respecting Turn-1 and played-this-turn limits.
- `R-EVOLVE-03`: Forest of Vitality lets Grass Pokémon evolve into Grass Pokémon on the turn played (except Turn 1).
- `R-ENERGY-01`: 1 manual Energy attachment per turn; Neo Upper Energy gives 2 of any type on Stage 2 (1 Colorless otherwise); Wild Growth doubles Basic Grass Energy without stacking.
- `R-DMG-01`: Damage pipeline applies attacker buffs -> Weakness ×2 -> Resistance -30 -> defender reductions in exact order.
- `R-DMG-02`: Tera Bench immunity blocks attack damage on Bench but NOT damage counters (Phantom Dive); Battle Cage blocks opponent damage counters on Bench but NOT attack damage (Cruel Arrow).
- `R-DMG-03`: Shred / Destructive Drill ignore defender effects (Protect Charge / Dig).
- `R-DMG-04`: Rocky Fighting Energy prevents opponent attack effects (e.g., Confused, Bind Down, Phantom Dive counters) on attached Fighting Pokémon, not damage.
- `R-LOCK-01`: Budew Itchy Pollen blocks opponent Item cards on their next turn; Genesect ACE Nullifier blocks opponent ACE SPEC while equipped with a Tool.
- `R-LOCK-02`: Iron Thorns ex (Active) suppresses Rule Box Abilities (except Future); Team Rocket's Watchtower suppresses Colorless Abilities; Legendary Pyroduct suppresses Evolution Abilities; Jamming Tower suppresses Tools.
- `R-KO-01`: Prize counts: 1 for regular, 2 for ex, 3 for Mega Evolution ex.
- `R-KO-02`: State-based KO from Gravity Mountain (-30 HP) or Jamming Tower removing Hero's Cape / Cynthia's Power Weight.
- `R-CHECKUP-01`: Poison (10), Burn (20 + coin), Confusion (coin before attack -> 30 self on tails).
- `R-HIDDEN-01`: `view(state, seat)` never leaks opponent hand cards, deck order, or face-down Prize card IDs.
- `R-SAVE-01`: Snapshot JSON round-trip preserves exact state, legal actions, and replay integrity.
- `R-CUP-01`: Championship Cup bracket advances rounds, saves progress, and crowns champion after Final.
