# Poke Forge — Status

**Updated:** 2026-12-24
**Current Milestone:** M10 Complete (Style #5 Glossy Anime Collector Splash 172-Card Art Redo + PTCGO/Hearthstone Championship Arena, 14 Live Standard Decks, 174 Cards, 35 Audio MP3s)
**Live URL:** https://dragoonant.github.io/poke-forge/
**Audio Audition:** https://dragoonant.github.io/poke-forge/sounds.html

## Milestone Checklist
- [x] M0: Repo, privacy hook, `tabletop-kb` submodule, authority docs, Vite/TS/Vitest/Playwright scaffold, `gh-pages` workflow
- [x] M1: Live Standard research (Limitless TCG + TCGdex API), `docs/spec/`, validated live 60-card Standard decks
- [x] M2: Core Standard engine, one-door-per-rule, headless invariant sim, hidden-info leak tests, printed-vs-data auditor
- [x] M3: Modern Championship Stadium UI (Rules 8, 21–34), Deck Builder, Cup Bracket, autosave/Continue, Playwright E2E, live Pages deploy
- [x] M3.5: Independent read-only rules/card audit (9 findings fixed + regression tests), live browser sweep
- [x] M4: AI Ladder (Easy / Normal / Hard in Web Worker), mirrored `ai-bench` (Normal vs Random ≥ 95%, Hard vs Easy ≥ 80%)
- [x] M5: Local Flux Studio 10-style audition, locked Style A, WebP card illustrations QC'd across contact sheets, `check-art.mjs`
- [x] M6: Audio pipeline — initially local Audio Studio, upgraded 2026-12-24 per owner request to **ElevenLabs** (`eleven_text_to_sound_v3` 30 multi-take SFX + `music_v2_5` 5 Stadium music tracks via `tools/audio/gen-elevenlabs.mjs`), FFmpeg loudness-levelled, wired to `sounds.html` (**owner-verified & approved by ear 2026-12-24**)
- [x] M7: Rule 21 `check-look.mjs`, full gate + Playwright E2E green, local studios stopped, `tabletop-kb` updated, `HANDOFF.md` written
- [x] M8: Owner morning-review expansion — strict `Corkscrew Dive` Yes/No prompt & mandatory `Tuck Tail`, plus 4 new Standard archetypes (`Alakazam Dusknoir`, `Greninja ex`, `Slowking Toolbox`, `Basic Box`) → **14 live Standard decks / 174 cards / 172 illustrations**
- [x] M9: Battlefield UI Overhaul (PTCGO / Live + Hearthstone inspired) — Flux-generated woven Championship Arena playmat (`public/art/playmat/stadium-mat.webp`), dynamic Stadium lighting atmospheres, Classic PTCGO 3-column layout (2×3 physical Prize Card stacks left, 3D stacked Deck & Discard right, dead-center Active clash with inline Attack/Retreat plaques & in-play Ability triggers), Hearthstone metallic End Turn orb (`jobs-done` emerald pulse), Trainer Medallions, gentle fanned hand, custom elemental SVG Energy icons (`EnergyIcon.tsx`), sculpted acrylic damage chips, Special Condition aura chips, and full kinetic combat FX (`BattleFxLayer.tsx`)
- [x] M10: Cute 2D Anime Card Art Redo — 10-style anime audition rendered on both Pokémon (`Bulbasaur`) and Trainer (`Lillie's Determination`); owner locked **Style #5 (`Glossy Anime Collector Splash`)**; all **172 unique cards** regenerated via local Flux Studio (using matching character/creature/item Style #5 prefixes), visually QC'd across all 11 contact sheets (158/172 passed first try, 14 humanized/off-subject cards re-rolled cleanly), all 174/174 card IDs re-hashed and deployed live
- [x] M11: Pokémon Championship Title Screen Overhaul & 3 Gemini Battle Videos — generated 3 10s 720p anime stadium battle loops via Gemini (`Dragapult ex vs Mega Lucario ex`, `Mega Venusaur ex vs Mega Rayquaza ex`, `Cynthia's Garchomp ex vs Greninja ex`), FFmpeg-encoded to muted fast-start web MP4s (`public/video/battle-1..3.mp4`), wired into a full-bleed cross-fading `<TitleScreen />` backdrop with golden-cobalt collector logo, Poké-Ball crest, 10-type Energy strip, synchronized flanking holo showcase cards, type-coded glass mode cards, and clip switcher pill
