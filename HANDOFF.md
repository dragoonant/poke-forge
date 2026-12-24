# Poke Forge — Handoff & Morning Review

## Morning Summary (Owner)

- **Live Play URL:** https://dragoonant.github.io/poke-forge/
- **Audio Audition URL:** https://dragoonant.github.io/poke-forge/sounds.html *(not yet verified by ear by the owner — KB Rule 9)*
- **Repository:** https://github.com/dragoonant/poke-forge (public, `gh-pages` branch auto-deploy)
- **Play-verification status:** Automated gates + Playwright E2E (all 10 decks via `?auto&fast`, 5 viewports, persistent autosave round-trip) all passed; **not yet play-verified by the owner**.

### What Shipped (M0 → M7)
1. **Current Standard 2026 Engine (`src/engine/`):** 1:1 60-card / 6-Prize ruleset including Mega Evolution Pokémon ex (**3 Prizes**), Pokémon ex (**2 Prizes**), Tera Bench damage immunity, ACE SPEC (max 1/deck + Genesect ACE Nullifier), Pokémon Tools separate from Items + Jamming Tower, Turn-1 no Supporter/Attack, Mulligans, Weakness ×2 / Resistance -30, Damage vs Damage Counters (Battle Cage / Rocky Fighting Energy), Ability locks (Iron Thorns ex, Team Rocket's Watchtower, Legendary Pyroduct), Rare Candy, Forest of Vitality, Special Conditions + Checkup, simultaneous KO Prize/Sudden-Death handling, hidden-info `view(state, seat)` projection, deterministic replay trace, and Championship Cup 3-round bracket state.
2. **10 Live 2026 Standard Tournament Decks & 128 Unique Cards (`src/data/`):** Sourced from Limitless TCG + TCGdex on 2026-12-23 (`Dragapult ex`, `Mega Lucario ex`, `N's Zoroark ex`, `Cynthia's Garchomp ex`, `Ethan's Typhlosion`, `Mega Venusaur ex`, `Mega Rayquaza ex`, `Mega Sharpedo ex`, `Hydrapple ex`, `Mega Excadrill ex`), 0 defects, 128/128 cross-checked by `tools/audit-cards.ts`.
3. **Independent Rules & Card Audit (M3.5):** A separate read-only reviewer audited all 128 cards and engine files and caught 9 bugs (including multi-symbol attack costs like `[RP]`/`[GGGG]`, simultaneous KO prize timing, Battle Cage + Adrena-Brain heal, Checkup KO vs Flip the Script, multi-unit Retreat, Rare Candy + Forest of Vitality, Sacred Ash min=5) — all 9 fixed and regression-tested.
4. **AI Ladder (`src/ai/`):** Easy / Normal / Hard (Web Worker + 2-ply combo lookahead + opponent reply estimation on Hard). Mirrored `ai-bench` results: **Normal vs Random 19W–1L (95%)**, **Hard vs Easy 19W–1L (95%)**, 0 capped games.
5. **Modern Championship Stadium UI (`src/client/`):** Full-window responsive layout (verified 0 overflow at `1280×720`, `1920×1080`, `2560×1080`, `390×844`, `844×390`), Rule 24 mobile no-select, centred hand + opponent card backs + clickable Deck (sorted) & Discard viewers + slide-over Log Drawer (`L`), drag-to-play onto any open Bench slot / Pokémon + click fallback, in-place hover/long-press card zoom + universal zoom lens, visual card-grid pickers with named confirmation and "Hide — Check Board" peek, log-driven FX, full **Deck Builder**, **Championship Cup Bracket**, and `pf-save` autosave + `Continue`.
6. **127 Original Card Illustrations (M5 — Local Flux Studio, FLUX.2 klein):** 10-style audition rendered on `Dragapult ex`; **Style A (`Modern Championship Painted Cel`)** locked as overnight default; all 127 unique cards rendered, bottom-cropped 5%, encoded to 512×384 WebP (`public/art/cards/`), visually QC'd across 8 contact sheets (3 re-rolled: `Redeemable Ticket`, `Chikorita`, `Latias ex`), wired with content hashes.
7. **35 Original Audio Files (M6 — Local Audio Studio, Stable Audio Open + ACE-Step 1.5):** 12 multi-take SFX families (30 takes, `-18 LUFS`) + 5 escalating Championship Stadium music tracks (`calm`, `battle`, `tense`, `victory`, `defeat`, `-16 LUFS`), wired to `sounds.html` and the live battle log. All local AI studios stopped cleanly after rendering (Rule 17).

---

### Numbered Owner Review & Approval Requests (Priority Order)

1. **Card Art Style Approval (`art/audition/style-audition-1.png` + `art/audition/cards-sheet-1..8.png`):**
   - Overnight default used **Style A (`Modern Championship Painted Cel`)** after the 10-style audition and 3-card sample QC (Style D had distracting radial speed-lines on calm items).
   - **Action:** Glance at `art/audition/style-audition-1.png` and `cards-sheet-1..8.png`. Reply **"Approve Style A"** to keep, or name another letter (`B`–`J`) / specific card names to re-roll.
2. **Audio Ear Verification (`https://dragoonant.github.io/poke-forge/sounds.html`):**
   - All 30 SFX takes and 5 music tracks are generated and loudness-levelled, but **not verified by ear** (KB Rule 9).
   - **Action:** Listen on `sounds.html` and flag any SFX take or music track you want re-rolled or adjusted.
3. **First Human Playtest & Feel Check (`https://dragoonant.github.io/poke-forge/`):**
   - Test a Quick Duel (drag-to-play, in-place card zoom, visual search pickers, Deck Builder, Cup Bracket, and `Continue` after tab reload).
   - **Action:** Report any UX friction, animation pacing preference, or card interaction edge case (use the in-game **Bug Report** button to save a deterministic replay JSON).
4. **Optional Mechanics Confirmation (`DEVIATIONS.md` / Minor Fidelity Notes):**
   - Two optional/edge behaviors noted by the independent reviewer:
     - `Cynthia's Garchomp ex` *Corkscrew Dive* currently auto-draws up to 6 instead of prompting "Draw up to 6? Yes/No".
     - `Meowth ex` *Tuck Tail* currently keeps Meowth ex in play if your Bench is empty rather than forcing an immediate self-loss.
   - **Action:** Tell me if you want either changed to strict prompt/self-loss behavior.
5. **Deck Pool Expansion (Optional next pass):**
   - All 10 Standard archetypes are playable now. Let me know if you want to add any favorite archetypes (e.g. `Alakazam Dusknoir`, `Greninja ex`, `Charizard ex`, `Gholdengo ex`) in a follow-up batch.

---

## Verification & Gates

Run everything in one command:
```bash
npm run gate          # typecheck, vitest (21 tests), validate-data, audit-cards, sim (20 games), check-look, check-art, build
npm run e2e           # Playwright real-browser tests (5 viewports, autosave reload, 10-deck live sweep)
npm run ai:bench      # Mirrored AI benchmark (Normal vs Random >= 95%, Hard vs Easy)
```

## Storage Keys (`localStorage`)
- `pf-save` — Active match snapshot + replay trace envelope (Rule 22)
- `pf-cup` — Championship Cup 3-round bracket state
- `pf-decks` — Custom Deck Builder lists
- `pf-prefs` — Speed, audio toggles, volume, last selected decks/difficulty
