#!/usr/bin/env node
/**
 * Plans the 3x3 4K Gemini Nano Banana 3 sheets for all 172 unique Poke Forge cards
 * (reusing the 3 single 2K samples + Sheet #0 9-card test grid already rendered).
 * Writes art/audition/gemini/sheets-plan.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SUBJECT_BY_NAME } from './subjects.mjs';

const cardsTs = fs.readFileSync('src/data/cards.generated.ts', 'utf8');
const rawCards = JSON.parse(cardsTs.slice(cardsTs.indexOf('= [') + 2, cardsTs.lastIndexOf(']') + 1));

function slugOf(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const unique = [];
const seen = new Set();
for (const c of rawCards) {
  const slug = slugOf(c.name);
  if (!seen.has(slug)) {
    seen.add(slug);
    const subj = SUBJECT_BY_NAME[c.name];
    if (!subj) throw new Error(`Missing subject for ${c.name}`);
    unique.push({
      slug,
      name: c.name,
      supertype: c.supertype,
      sub: c.trainerSubtype || '',
      subject: subj,
    });
  }
}

const bySlug = Object.fromEntries(unique.map(u => [u.slug, u]));

// Already rendered cleanly at 2K single:
const SINGLE_DONE = ['dragapult-ex', 'bulbasaur', 'lillie-s-determination'];

// Already rendered cleanly on Sheet #0 (test-grid-3x3-4k.png):
const SHEET_0_SLUGS = [
  'mega-lucario-ex',
  'mega-rayquaza-ex',
  'mega-venusaur-ex',
  'cynthia-s-garchomp-ex',
  'n-s-zoroark-ex',
  'ethan-s-typhlosion',
  'greninja-ex',
  'psyduck',
  'teal-mask-ogerpon-ex',
];

const doneSet = new Set([...SINGLE_DONE, ...SHEET_0_SLUGS]);

const remPokemon = unique.filter(u => !doneSet.has(u.slug) && u.supertype === 'Pokemon');
const remSupporters = unique.filter(u => !doneSet.has(u.slug) && u.supertype === 'Trainer' && u.sub === 'Supporter');
const remItemsTools = unique.filter(
  u => !doneSet.has(u.slug) && u.supertype === 'Trainer' && (u.sub === 'Item' || u.sub === 'Tool')
);
const remStadiums = unique.filter(u => !doneSet.has(u.slug) && u.supertype === 'Trainer' && u.sub === 'Stadium');
const remEnergies = unique.filter(u => !doneSet.has(u.slug) && u.supertype === 'Energy');

function chunk9(arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += 9) out.push(arr.slice(i, i + 9));
  return out;
}

const sheets = [];

// Sheet 0 (already generated)
sheets.push({
  id: 'sheet-00',
  file: 'art/audition/gemini/test-grid-3x3-4k.png',
  category: 'Pokemon (Hero ex)',
  cards: SHEET_0_SLUGS.map(s => bySlug[s]),
});

// Pack remaining cleanly into 18 sheets of 9 (last sheet has 7 + 2 blank):
const orderedRemaining = [
  ...remPokemon,
  ...remSupporters,
  ...remItemsTools,
  ...remStadiums,
  ...remEnergies,
];

const chunks = chunk9(orderedRemaining);
chunks.forEach((cards, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  const types = [...new Set(cards.map(c => (c.sub ? `${c.supertype}:${c.sub}` : c.supertype)))].join(', ');
  sheets.push({
    id: `sheet-${num}`,
    file: `art/audition/gemini/sheet-${num}.png`,
    category: types,
    cards,
  });
});

const outDir = path.resolve('art/audition/gemini');
fs.mkdirSync(outDir, { recursive: true });
const planPath = path.join(outDir, 'sheets-plan.json');
fs.writeFileSync(
  planPath,
  JSON.stringify(
    {
      totalUnique: unique.length,
      singles: SINGLE_DONE.map(s => ({
        ...bySlug[s],
        file: `art/audition/gemini/${s}.png`,
      })),
      sheets,
    },
    null,
    2
  ),
  'utf8'
);

console.log(`Planned ${SINGLE_DONE.length} singles + ${sheets.length} sheets (${sheets.length - 1} to generate) covering ${unique.length} unique cards.`);
for (const sh of sheets) {
  const exists = fs.existsSync(sh.file) ? 'CACHED' : 'TODO  ';
  console.log(`  [${exists}] ${sh.id} (${sh.cards.length} cards, ${sh.category}): ${sh.cards.map(c => c.name).join(' | ')}`);
}
