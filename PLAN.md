# Poke Forge — Master Plan

Single owner of project decisions. Every other doc points here instead of restating decisions.

## Decisions

| ID | Date | By | Decision |
|---|---|---|---|
| D1 | 2026-12-23 | owner | Working title **Poke Forge**, public GitHub repo `dragoonant/poke-forge`, public Pages `https://dragoonant.github.io/poke-forge/`, `localStorage` keys prefixed `pf-`. |
| D2 | 2026-12-23 | owner | **Current Standard** Pokémon TCG ruleset (60-card decks, 6 Prize cards, Pokémon ex, Tera, ACE SPEC, Pokémon Tools separate from Items, Abilities, Stadiums, Turn-1 no Supporter/Attack, Mulligans, Weakness/Resistance, Special Conditions, Damage vs Damage Counters, simultaneous KO/trigger ordering). |
| D3 | 2026-12-23 | owner | Initial pool of **8–10 competitive Standard tournament archetypes** sourced from live Limitless TCG / TCGdex / Pokémon TCG API data, plus a **full Deck Builder** over the authored card pool. |
| D4 | 2026-12-23 | owner | Presentation concept (KB rule 21): **Modern Championship Stadium** — sleek tournament arena playmat, crisp type-energy glow accents, metallic HUD gauges, subtle foil sheen on rare/ex cards. **Must NOT look like:** Magitek Wars (brass/clockwork/parchment), Annals of Scrivenearth (dark parchment/storybook), Xross Forge (dark neon VTuber broadcast), or Lorecannae (gold filigree storybook). |
| D5 | 2026-12-23 | owner | **Mallet posture + Public GitHub Pages** (`gh-pages` branch deploy): real Pokémon/card names, all rules prose and UI copy in original wording, original generated art (no publisher art, scans, or logos), unofficial non-commercial fan project notice (`NOTICE.md`, `docs/rights.md`, `docs/takedown.md`). |
| D6 | 2026-12-23 | owner | Card art pipeline: clean type-styled vector card faces through M3 playable, then **local Flux Studio** 10-style audition (1 iconic Pokémon) -> locked `STYLE` constant + character identity table + prompt lint -> full card art batch in M5. Because the owner left for the night, the session runs the 10-style audition, picks the strongest Championship-compatible style as default so M5 completes, and saves the full 10-style audition contact sheet for morning review. |
| D7 | 2026-12-23 | owner | Game modes wired into engine state from day one: **Quick Duel vs AI** (Easy / Normal / Hard), **Deck Builder**, and **Championship Cup Bracket** (multi-round tournament progression). |
| D8 | 2026-12-23 | default | Playable-first cadence: land M0–M3 playable on Pages with the first 2 Standard meta decks + Deck Builder + Cup scaffold, then immediately author the remaining 6–8 meta decks in M3.5, AI ladder in M4, Flux art in M5, Audio Studio SFX/music in M6, and polish + KB sync in M7. |
| D9 | 2026-12-23 | owner | Audio via **ElevenLabs** (`@elevenlabs/elevenlabs-js`: `eleven_text_to_sound_v3` SFX + `music_v2_5` instrumental music via `tools/audio/gen-elevenlabs.mjs`, updated 2026-12-24 after owner replaced local Audio Studio), loudness-levelled (`-18 LUFS` mono SFX / `-16 LUFS` stereo music), multi-take SFX (`rules.md` rule 35), auditioned on `sounds.html`, marked "not verified by ear" until the owner listens (rule 9). |
| D10 | 2026-12-23 | default | Standing KB rules (`docs/knowledge-base/rules.md` 1–35) apply without re-asking: full-window responsive frame (28), non-pixel UI (29), centred hand + opponent backs + clickable piles + log drawer (30), drag-to-play (31), in-place inspect + universal zoom lens (32), visual card-grid pickers with named confirm (33), log-driven FX (34), sound variety (35), autosave + Continue (22), no mobile long-press text selection (24), no native tooltips & open information (8), privacy & `evilgouki` credit (11), stop studio services when done (17). |

## Cut Order (Never Cut vs Deferrable)
- **Never cut:** per-card behaviour tests, printed-vs-data auditor, `data/defects.ts` gate, hidden-info `view(state, seat)` leak test, open-information pile viewers, clear prompts with `whyNot`, autosave + Continue, Rule 28–35 UX checks, `tools/gate.mjs`.
- **Deferrable if constrained:** extra cosmetic attack animations beyond core type FX, secondary Cup flavor copy, extra music intensity tiers beyond calm/battle/tense/victory/defeat.
