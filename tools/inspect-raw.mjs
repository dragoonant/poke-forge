import fs from 'node:fs';
const raw = JSON.parse(fs.readFileSync('docs/sources/cards-raw.json', 'utf8'));

console.log('=== ENERGIES ===');
for (const c of raw.cards.filter(x => x.typeText.startsWith('Energy'))) {
  console.log(`${c.key} | ${c.name} | ${c.typeText} | ${c.sections.join(' // ')}`);
}
console.log('\n=== TRAINERS ===');
for (const c of raw.cards.filter(x => x.typeText.startsWith('Trainer'))) {
  // Filter out title/type duplicates in sections
  const body = c.sections.filter(s => !s.startsWith(c.name + ' -') && s !== c.typeText && !s.startsWith('You may play')).join(' // ');
  console.log(`${c.key} | ${c.name} | ${c.typeText} | ${body}`);
}
console.log('\n=== POKEMON ===');
for (const c of raw.cards.filter(x => x.typeText.startsWith('Pokémon'))) {
  const abs = c.abilities.map(a => `[AB:${a.name}] ${a.text}`).join(' | ');
  const atks = c.attacks.map(a => `[${a.cost.join('')}] ${a.name} (${a.damage}) ${a.text}`).join(' | ');
  const rule = c.sections.filter(s => /Rule|Tera|Mega|Prize/i.test(s) && !s.includes(c.typeText)).join(' | ');
  console.log(`${c.key} | ${c.name} | ${c.pokemonType} ${c.hp}HP | ${c.typeText} | ${c.wrrText} | ${rule} | ${abs} | ${atks}`);
}
