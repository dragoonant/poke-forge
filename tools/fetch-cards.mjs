import fs from 'node:fs';
import path from 'node:path';

const SELECTED_FILES = [
  'deck-284.html', // 1. Dragapult ex
  'deck-345.html', // 2. Mega Lucario ex (Lucario Hariyama)
  'deck-320.html', // 3. N's Zoroark ex
  'deck-332.html', // 4. Cynthia's Garchomp ex
  'deck-333.html', // 5. Ethan's Typhlosion
  'deck-346.html', // 6. Mega Venusaur ex
  'deck-377.html', // 7. Mega Rayquaza ex
  'deck-354.html', // 8. Mega Sharpedo ex (Sharpedo Toxtricity)
  'deck-352.html', // 9. Hydrapple ex
  'deck-376.html', // 10. Mega Excadrill ex
  'deck-350.html', // 11. Alakazam Dusknoir
  'deck-287.html', // 12. Greninja ex
  'deck-322.html', // 13. Slowking
  'deck-339.html', // 14. Basic Box
];

const parsed = JSON.parse(fs.readFileSync('docs/sources/parsed-decks.json', 'utf8'));
const decks = parsed.decks.filter(d => SELECTED_FILES.includes(d.file));

// Deduplicate by set-number
const uniqueMap = new Map();
for (const d of decks) {
  for (const e of d.entries) {
    if (!uniqueMap.has(e.key)) {
      uniqueMap.set(e.key, { set: e.set, number: e.number, name: e.name, key: e.key });
    }
  }
}
const items = [...uniqueMap.values()];
console.log(`Fetching ${items.length} unique printings across ${decks.length} decks...`);

function decodeHtml(s) {
  return s
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLimitlessCard(html, meta) {
  // Extract card-text-section blocks
  const titleLine = html.match(/<p class="card-text-title">([\s\S]*?)<\/p>/);
  const typeLine = html.match(/<p class="card-text-type">([\s\S]*?)<\/p>/);
  const titleText = titleLine ? decodeHtml(titleLine[1]) : meta.name;
  const typeText = typeLine ? decodeHtml(typeLine[1]) : '';

  // Parse HP and Energy Type from titleLine: "Dragapult ex - Dragon - 320 HP"
  let hp = null;
  let pokemonType = null;
  const hpMatch = titleText.match(/(\d+)\s*HP/i);
  if (hpMatch) hp = Number(hpMatch[1]);
  const titleParts = titleText.split(' - ').map(s => s.trim());
  if (titleParts.length >= 2 && hp !== null) {
    pokemonType = titleParts[1];
  }

  // Abilities
  const abilities = [];
  const abRe = /<div class="card-text-ability">([\s\S]*?)<\/div>/g;
  let am;
  while ((am = abRe.exec(html)) !== null) {
    const block = am[1];
    const nameM = block.match(/<p class="card-text-ability-info">([\s\S]*?)<\/p>/);
    const effM = block.match(/<p class="card-text-ability-effect">([\s\S]*?)<\/p>/);
    abilities.push({
      name: nameM ? decodeHtml(nameM[1]).replace(/^Ability:\s*/i, '').trim() : '',
      text: effM ? decodeHtml(effM[1]) : '',
    });
  }

  // Attacks
  const attacks = [];
  const atkRe = /<div class="card-text-attack">([\s\S]*?)<\/div>/g;
  let km;
  while ((km = atkRe.exec(html)) !== null) {
    const block = km[1];
    const infoM = block.match(/<p class="card-text-attack-info">([\s\S]*?)<\/p>/);
    const effM = block.match(/<p class="card-text-attack-effect">([\s\S]*?)<\/p>/);
    const costSymbols = [];
    if (infoM) {
      const symRe = /<span class="ptcg-symbol">([^<]+)<\/span>/g;
      let sm;
      while ((sm = symRe.exec(infoM[1])) !== null) costSymbols.push(sm[1].trim());
    }
    const infoClean = infoM ? decodeHtml(infoM[1].replace(/<span class="ptcg-symbol">[^<]+<\/span>/g, '')) : '';
    const dmgMatch = infoClean.match(/(\d+[+x×-]?)$/);
    const damage = dmgMatch ? dmgMatch[1] : '';
    const name = dmgMatch ? infoClean.slice(0, infoClean.length - dmgMatch[0].length).trim() : infoClean;
    attacks.push({
      cost: costSymbols,
      name,
      damage,
      text: effM ? decodeHtml(effM[1]) : '',
    });
  }

  // Weakness, Resistance, Retreat
  const wrrM = html.match(/<p class="card-text-wrr">([\s\S]*?)<\/p>/);
  const wrrText = wrrM ? decodeHtml(wrrM[1]) : '';

  // Extra text (Trainer effect, Rule box, Special Energy)
  const sections = [];
  const secRe = /<div class="card-text-section">([\s\S]*?)<\/div>/g;
  let sm2;
  while ((sm2 = secRe.exec(html)) !== null) {
    const txt = decodeHtml(sm2[1]);
    if (txt) sections.push(txt);
  }

  // Regulation mark
  const regM = html.match(/Regulation Mark\s*([A-Z])/i) || html.match(/([G-Z])\s+Regulation Mark/i);
  const regulationMark = regM ? regM[1] : null;

  return {
    key: meta.key,
    set: meta.set,
    number: meta.number,
    name: meta.name,
    titleText,
    typeText,
    hp,
    pokemonType,
    abilities,
    attacks,
    wrrText,
    sections,
    regulationMark,
    sourceUrl: `https://limitlesstcg.com/cards/${meta.set}/${meta.number}`,
  };
}

async function fetchOne(item) {
  const url = `https://limitlesstcg.com/cards/${item.set}/${item.number}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  const html = await res.text();
  return parseLimitlessCard(html, item);
}

const results = [];
const CONCURRENCY = 8;
for (let i = 0; i < items.length; i += CONCURRENCY) {
  const batch = items.slice(i, i + CONCURRENCY);
  const out = await Promise.all(batch.map(it => fetchOne(it).catch(err => ({ key: it.key, name: it.name, error: String(err) }))));
  results.push(...out);
}

const errors = results.filter(r => r.error);
fs.writeFileSync('docs/sources/cards-raw.json', JSON.stringify({ decks, cards: results }, null, 2));
console.log(`Fetched ${results.length} cards, errors: ${errors.length}`);
if (errors.length) console.log('Errors:', errors);

// Print summary by category
const cats = { pokemon: 0, trainer: 0, energy: 0, other: 0 };
for (const c of results) {
  if (c.error) continue;
  if (c.typeText.startsWith('Pokémon')) cats.pokemon++;
  else if (c.typeText.startsWith('Trainer')) cats.trainer++;
  else if (c.typeText.startsWith('Energy')) cats.energy++;
  else cats.other++;
}
console.log('Categories:', cats);
