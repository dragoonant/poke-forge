#!/usr/bin/env node
/**
 * Prompt linter (`card-games.md` §7 + `rules.md` Rule 23).
 * Refuses to proceed if ANY card lacks a subject clause, exceeds 900 chars,
 * contains text-magnet nouns, negations, or banned style/franchise terms.
 */
import fs from 'node:fs';
import { ANIME_STYLES, AUDITION_STYLES, DEFAULT_STYLE_ID, SUBJECT_BY_NAME } from './subjects.mjs';

const cardsTs = fs.readFileSync('src/data/cards.generated.ts', 'utf8');
const jsonText = cardsTs.slice(cardsTs.indexOf('= [') + 2, cardsTs.lastIndexOf(']') + 1);
const cards = JSON.parse(jsonText);
const uniqueNames = [...new Set(cards.map(c => c.name))].sort();

// Text-magnet nouns & franchise/brand terms (never put in diffusion prompts)
const BANNED_PATTERNS = [
  { re: /\b(pokemon|pokémon|nintendo|game freak|creatures inc|tcg|trading card)\b/i, why: 'franchise/IP term' },
  { re: /\b(sign|banner|logo|emblem|book|magazine|text|letters|caption|watermark|title|signature)\b/i, why: 'text-magnet noun' },
  { re: /\b(no\s+[a-z]+|without\s+[a-z]+|not\s+[a-z]+)\b/i, why: 'negation (diffusion reads the noun)' },
  { re: /\b(studio ghibli|pixar|disney|sugimori|arita|5ban)\b/i, why: 'artist/studio name' },
];

const errors = [];

// 1. Check all audition styles (v1 + v2 anime)
for (const st of AUDITION_STYLES) {
  for (const b of BANNED_PATTERNS) {
    if (b.re.test(st.clause)) {
      errors.push(`Style ${st.id} (${st.name}) failed lint (${b.why}): matched ${b.re}`);
    }
  }
}
for (const st of ANIME_STYLES) {
  const combined = `${st.prefix}, ${st.suffix}`;
  for (const b of BANNED_PATTERNS) {
    if (b.re.test(combined)) {
      errors.push(`Anime Style ${st.id} (${st.name}) failed lint (${b.why}): matched ${b.re}`);
    }
  }
}

const activeStyle =
  ANIME_STYLES.find(s => s.id === DEFAULT_STYLE_ID) ||
  AUDITION_STYLES.find(s => s.id === DEFAULT_STYLE_ID);
if (!activeStyle) errors.push(`DEFAULT_STYLE_ID ${DEFAULT_STYLE_ID} not found`);

// 2. Check every card in the game has a clean subject clause
for (const name of uniqueNames) {
  const subj = SUBJECT_BY_NAME[name];
  if (!subj) {
    errors.push(`Missing visual subject clause for card: "${name}"`);
    continue;
  }
  const full =
    'prefix' in activeStyle
      ? `${activeStyle.prefix}, ${subj}, ${activeStyle.suffix}`
      : `${subj}, ${activeStyle.clause}`;
  if (full.length > 900) {
    errors.push(`Prompt for "${name}" exceeds 900 chars (${full.length})`);
  }
  for (const b of BANNED_PATTERNS) {
    if (b.re.test(full)) {
      errors.push(`Prompt for "${name}" failed lint (${b.why}): matched ${b.re}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`lint-prompts FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`lint-prompts OK: ${AUDITION_STYLES.length} audition styles + ${uniqueNames.length} unique card prompts verified (0 violations).`);
