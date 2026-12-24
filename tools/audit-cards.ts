import fs from 'node:fs';
import { CARDS_LIST } from '../src/data/index';

const errors: string[] = [];

// 1. Offline structural audit of every authored card
for (const c of CARDS_LIST) {
  if (c.supertype === 'Pokemon') {
    if (!c.hp || !c.attacks || c.attacks.length === 0) {
      errors.push(`${c.id} (${c.name}): missing HP or attacks`);
    }
    if (c.name.startsWith('Mega ') && c.name.endsWith(' ex') && c.prizes !== 3) {
      errors.push(`${c.id} (${c.name}): Mega Evolution ex must give 3 Prizes (got ${c.prizes})`);
    } else if (!c.name.startsWith('Mega ') && c.name.endsWith(' ex') && c.prizes !== 2) {
      errors.push(`${c.id} (${c.name}): Pokémon ex must give 2 Prizes (got ${c.prizes})`);
    } else if (!c.name.endsWith(' ex') && c.prizes !== 1) {
      errors.push(`${c.id} (${c.name}): Regular Pokémon must give 1 Prize (got ${c.prizes})`);
    }
  }
}

// 2. Printed-vs-Data cross-check against gitignored docs/sources/cards-raw.json (when present locally)
let rawChecked = 0;
if (fs.existsSync('docs/sources/cards-raw.json')) {
  const raw = JSON.parse(fs.readFileSync('docs/sources/cards-raw.json', 'utf8'));
  const rawByKey = new Map<string, any>(raw.cards.map((r: any) => [r.key, r]));

  for (const c of CARDS_LIST) {
    const r = rawByKey.get(c.id);
    if (!r) {
      errors.push(`${c.id}: missing from docs/sources/cards-raw.json`);
      continue;
    }
    rawChecked++;
    if (r.name !== c.name) errors.push(`${c.id}: name mismatch (${c.name} vs ${r.name})`);
    if (c.supertype === 'Pokemon') {
      if (r.hp !== c.hp) errors.push(`${c.id} (${c.name}): HP mismatch (${c.hp} vs printed ${r.hp})`);
      if (r.pokemonType !== c.energyType) {
        errors.push(`${c.id} (${c.name}): type mismatch (${c.energyType} vs printed ${r.pokemonType})`);
      }
      if ((r.attacks || []).length !== (c.attacks || []).length) {
        errors.push(`${c.id} (${c.name}): attack count mismatch`);
      } else {
        for (let i = 0; i < r.attacks.length; i++) {
          const ra = r.attacks[i];
          const ca = c.attacks![i];
          const rDmg = parseInt(ra.damage || '0', 10) || 0;
          if (rDmg !== ca.baseDamage) {
            errors.push(`${c.id} ${ca.name}: baseDamage mismatch (${ca.baseDamage} vs printed ${rDmg})`);
          }
          const rSymbols = (ra.cost || []).flatMap((x: string) => [...x]).filter((x: string) => x !== '0');
          if (rSymbols.length !== ca.cost.length || rSymbols.some((sym: string, idx: number) => ca.cost[idx] !== sym)) {
            errors.push(`${c.id} ${ca.name}: energy cost mismatch (${ca.cost.join('')} vs printed ${rSymbols.join('')})`);
          }
        }
      }
      if ((r.abilities || []).length !== (c.abilities || []).length) {
        errors.push(`${c.id} (${c.name}): ability count mismatch`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`audit-cards FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`audit-cards OK: ${CARDS_LIST.length} authored cards verified (${rawChecked} cross-checked against printed raw JSON), 0 FAILs.`);
