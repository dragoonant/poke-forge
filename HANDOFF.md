# Poke Forge — Handoff & Review Status

## Summary (Owner)

- **Live Play URL:** https://dragoonant.github.io/poke-forge/ *(pending owner playtest)*
- **Audio Audition URL:** https://dragoonant.github.io/poke-forge/sounds.html *(verified & approved by ear 2026-12-24 — KB Rule 9)*
- **Repository:** https://github.com/dragoonant/poke-forge (public, `gh-pages` branch auto-deploy)
- **Art Review Sheets:** `art/audition/anime-audition-pokemon.png`, `art/audition/anime-audition-trainer.png` (10 anime styles), & `art/audition/cards-sheet-1.png` through `cards-sheet-11.png` (owner-approved **Style #5 — Glossy Anime Collector Splash**)

### What Shipped (M0 → M10)
1. **Current Standard 2026 Engine (`src/engine/`):** 1:1 60-card / 6-Prize ruleset including Mega Evolution Pokémon ex (**3 Prizes**), Pokémon ex (**2 Prizes**), Tera Bench damage immunity, ACE SPEC (max 1/deck + Genesect *ACE Nullifier* + *Grand Tree* + *Prime Catcher*), Tools separate from Items + *Jamming Tower* + *Lillie's Pearl* + *Powerglass*, *Area Zero Underdepths* (8-slot Bench with Tera), activated Stadiums (*Grand Tree*, *Academy at Night*), Turn-1 no Supporter/Attack, Mulligans, Weakness ×2 / Resistance -30 (*Lillie's Clefairy ex* *Fairy Zone*), Damage vs Damage Counters (*Battle Cage* / *Rocky Fighting Energy*), Ability locks (*Iron Thorns ex*, *Team Rocket's Watchtower*, *Legendary Pyroduct*, *Psyduck* *Damp* vs *Cursed Blast*), *Rare Candy*, *Forest of Vitality*, *Strange Timepiece* devolution, Special Conditions + Checkup + *Bubbly Water* / *Ignition* / *Telepathic Psychic* / *Boomerang* Special Energies, strict *Corkscrew Dive* Yes/No prompt & mandatory *Tuck Tail*, simultaneous KO Prize/Sudden-Death handling, hidden-info `view(state, seat)` projection, deterministic replay trace, and Championship Cup 3-round bracket state.
2. **14 Live 2026 Standard Tournament Decks & 174 Unique Cards (`src/data/`):** `Dragapult ex`, `Mega Lucario ex`, `N's Zoroark ex`, `Cynthia's Garchomp ex`, `Ethan's Typhlosion`, `Mega Venusaur ex`, `Mega Rayquaza ex`, `Mega Sharpedo ex`, `Hydrapple ex`, `Mega Excadrill ex`, `Alakazam Dusknoir`, `Greninja ex`, `Slowking Toolbox`, `Basic Box` — 0 defects, 174/174 audited against raw Limitless/TCGdex data.
3. **AI Ladder (`src/ai/`):** Easy / Normal / Hard in a Web Worker. Mirrored 14-deck `ai-bench`: **Normal vs Random 19W–1L (95%)**, **Hard vs Easy 18W–2L (90%)**, 0 capped.
4. **PTCGO / Live + Hearthstone Championship Arena UI (`src/client/`):** Full-window responsive Championship Arena featuring a Flux-generated woven crimson/cobalt split-court playmat (`public/art/playmat/stadium-mat.webp`) with dynamic Stadium lighting atmospheres, Classic PTCGO 3-column tabletop (2×3 physical Prize Card racks + Stadium pedestal on the left, dead-center Active clash with inline Attack/Retreat plaques & in-play Ability triggers, 3D thickness-stacked Deck & Discard piles + Hearthstone metallic End Turn lever/orb on the right), Trainer Medallions, arched opponent card backs, gentle fanned player hand, custom elemental SVG Energy icons (`EnergyIcon.tsx`), sculpted acrylic damage chips, Special Condition overlays, and full kinetic combat FX (`BattleFxLayer.tsx`: card lunges, hit-stop recoil, elemental bursts, spinning 3D coin flips, evolution light pillars, KO shatter, flying Prize cards). Playwright-verified 0 overflow & 0 console errors across all 5 viewports + all 14 decks swept via `?auto&fast`.
5. **172 Original Style #5 (Glossy Anime Collector Splash) Card Illustrations + 1 Woven Playmat (`public/art/`):** Owner-approved cute 2D Japanese anime style across all 172 unique cards (QC'd across 11 contact sheets; 14 humanized/off-subject cards re-rolled cleanly) + default arena playmat (`175` manifest entries / `173` unique WebP files verified by `check-art`).
6. **35 Original ElevenLabs Audio Files (`public/audio/`):** 30 multi-take SFX (`eleven_text_to_sound_v3`, `-18 LUFS` mono) + 5 escalating Stadium music tracks (`music_v2_5` instrumental, `-16 LUFS` stereo), generated via `tools/audio/gen-elevenlabs.mjs` (**approved by ear 2026-12-24**).
7. **Pokémon Championship Title Screen & 3 Gemini Battle Background Videos (`public/video/`, `src/client/TitleScreen.tsx`):** Three 10s 720p 24fps anime stadium clash loops generated via Gemini (`Dragapult ex vs Mega Lucario ex`, `Mega Venusaur ex vs Mega Rayquaza ex`, `Cynthia's Garchomp ex vs Greninja ex`) cross-fading full-bleed behind a vibrant Pokémon-styled title screen with Poké-Ball crest, golden-cobalt logo lockup, 10-type Energy strip, synchronized flanking holo showcase cards, type-coded frosted glass mode cards, and a scene switcher pill.

## Pending Owner Reviews
1. **Human Playtest:** Play on https://dragoonant.github.io/poke-forge/ whenever ready. *(Audio Ear Check on `sounds.html` approved 2026-12-24.)*

## Verification Commands
```bash
npm run gate      # typecheck, vitest (23 tests), validate-data, audit-cards, sim (20 games), check-look, check-art, build
npm run e2e       # Playwright real-browser tests (5 viewports, autosave reload, all 14 decks live sweep)
npm run ai:bench  # Mirrored AI benchmark across all 14 decks
```
