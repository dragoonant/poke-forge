# Poke Forge — Current Standard Rules Core (`10-rules-core.md`)

Reference: Official Pokémon TCG Standard Rules (Scarlet & Violet / Mega Evolution era, 2026).

## Deck Construction Rules
- Exactly **60 cards**.
- Maximum **4 copies** of any card with the same **name**, except **Basic Energy** (unlimited).
- Maximum **1 ACE SPEC** card total per deck.

## Match Setup
1. Shuffle both 60-card decks using deterministic PRNG.
2. Deal 7 cards to each player. If a player has no Basic Pokémon, reveal hand, shuffle back, draw 7 (repeat until at least 1 Basic Pokémon). Count mulligans; if one player took more mulligans, the opponent may draw up to `(diff)` extra cards after setup.
3. Each player chooses 1 Basic Pokémon for the Active Spot and 0–5 Basic Pokémon for the Bench (hidden until both confirm).
4. Place top 6 cards of each deck face-down as Prize cards.
5. Flip a coin to determine starting seat (Turn 1).

## Turn Structure
1. **Draw Step:** Draw 1 card from deck. If deck is empty at start of turn, that player loses immediately.
2. **Main Phase (any order, any number unless limited):**
   - Put Basic Pokémon from hand onto Bench (max 5 Bench slots).
   - Evolve Pokémon (not on Turn 1 for either player, not on a Pokémon put into play/evolved this turn — unless overridden by `Forest of Vitality` for Grass→Grass outside Turn 1). Evolving cures Special Conditions and clears attack effects on that Pokémon.
   - Attach **1 Energy card** from hand per turn (manual attachment).
   - Play **Item** cards (unlimited, unless blocked by `Budew`'s `Itchy Pollen` item lock).
   - Play **1 Supporter** card per turn (**not allowed on the very first turn of the game**, Turn 1).
   - Play **1 Stadium** card per turn (cannot play a Stadium with the same name as the current Stadium; discards previous Stadium).
   - Attach **Pokémon Tool** cards (1 Tool per Pokémon, unlimited plays per turn, separate from Items).
   - Retreat Active Pokémon **once per turn** by discarding Energy equal to effective Retreat Cost (cannot retreat if Asleep or Paralyzed, or blocked by `Bind Down`). Retreating cures Special Conditions and clears attack effects.
   - Use **Pokémon Abilities** (unless blocked by `Iron Thorns ex` Initialization, `Team Rocket's Watchtower`, `Legendary Pyroduct`, or `Psyduck` Damp).
3. **Attack Step (ends turn):**
   - **Cannot attack on Turn 1 of the game** (first player's first turn).
   - Check Confusion (flip coin: tails = 3 damage counters on self, attack fails), check attack restrictions (`can't attack` / `can't use <AttackName>`).
   - Verify Energy cost (`canPayEnergy`).
   - Damage calculation order (Standard exact order):
     1. Base damage (including variable `×` / `+` text).
     2. Effects on Attacking Pokémon (e.g., `Black Belt's Training`, `Binding Mochi`, `Premium Power Pro`, `Cynthia's Roserade`, `Victini`, `Brave Bangle`, `Kieran`, `Growl` -20).
     3. Weakness (`×2`, Active only — never on Bench, skipped if attack ignores Weakness).
     4. Resistance (`-30`, Active only — never on Bench, skipped if attack ignores Resistance).
     5. Effects on Defending Pokémon (e.g., `Protect Charge` -30, `Dig` immunity, Tera Bench damage immunity, `Shaymin` Flower Curtain non-Rule-Box Bench damage immunity — skipped if attack says "isn't affected by any effects on your opponent's Active Pokémon").
     6. Place damage (`damage / 10` counters). Note: "Place damage counters" is an **effect**, not attack damage (so it bypasses Weakness/Resistance/Tera Bench damage immunity, and IS blocked by `Battle Cage` and `Rocky Fighting Energy`!).
   - Run attack secondary effects (discard energy, bench damage counters, switch, heal, status, etc.).
   - Check Knock Outs & Prize taking!
4. **Pokémon Checkup (Between Turns):**
   - Order: **Poison** (1 counter) → **Burn** (2 counters, flip coin: heads cures Burn) → **Asleep** (flip coin: heads wakes) → **Paralyzed** (cures if Paralyzed during the turn that just ended).
   - Check Knock Outs & Prize taking!

## Knock Outs, Prizes & Win Conditions
- A Pokémon with `damage >= effectiveMaxHp` is Knocked Out (discard Pokémon + all attached cards + pre-evolutions). Note: `Gravity Mountain` (-30 HP on Stage 2) or losing `Hero's Cape`/`Cynthia's Power Weight` can cause immediate state-based KO!
- Prize value: Regular Pokémon = **1**, Pokémon ex = **2**, Mega Evolution Pokémon ex = **3**.
- Opponent picks that many face-down Prize cards into hand (up to remaining Prizes).
- Win conditions checked after KO/Prize resolution:
  1. Took all remaining Prize cards.
  2. Opponent has no Pokémon left in play (Active KO'd and Bench empty).
  3. Opponent had 0 cards in deck at the start of their turn.
  - Simultaneous double-win (both players meet a win condition on the same KO) → player meeting MORE win conditions wins; if tied, Sudden Death tiebreaker / draw recorded cleanly.
