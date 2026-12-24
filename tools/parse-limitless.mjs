import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('docs/sources');
const files = fs.readdirSync(dir).filter(f => f.startsWith('deck-') && f.endsWith('.html')).sort();

const decks = [];
const allCards = new Map();

for (const file of files) {
  const html = fs.readFileSync(path.join(dir, file), 'utf8');
  const titleMatch = html.match(/<title>([^<]+)<\/title>/);
  const title = (titleMatch ? titleMatch[1] : file).replace(/&#039;/g, "'").replace(/ – Limitless$/, '');
  const listUrlMatch = html.match(/rel="canonical" href="([^"]+)"/);
  const sourceUrl = listUrlMatch ? listUrlMatch[1] : '';

  // Parse decklist-card divs
  const entries = [];
  const regex = /<div class="decklist-card"[^>]*data-set="([^"]*)"[^>]*data-number="([^"]*)"[^>]*>[\s\S]*?<span class="card-count">(\d+)<\/span>[\s\S]*?<span class="card-name">([^<]+)<\/span>/g;
  let m;
  while ((m = regex.exec(html)) !== null) {
    const [, set, number, countStr, rawName] = m;
    const count = Number(countStr);
    const name = rawName.replace(/&#039;/g, "'").replace(/&amp;/g, '&').trim();
    const key = `${set}-${number}`;
    entries.push({ set, number, count, name, key });
    const prev = allCards.get(key) || { set, number, name, decks: 0, totalCount: 0 };
    prev.decks += 1;
    prev.totalCount += count;
    allCards.set(key, prev);
  }
  const total = entries.reduce((s, e) => s + e.count, 0);
  decks.push({ file, title, sourceUrl, total, unique: entries.length, entries });
}

fs.writeFileSync(path.join(dir, 'parsed-decks.json'), JSON.stringify({ decks, uniqueCount: allCards.size }, null, 2));

for (const d of decks) {
  console.log(`${d.file}: ${d.title} | total=${d.total} | unique=${d.unique}`);
}
console.log(`\nTotal unique printings across ${decks.length} decks: ${allCards.size}`);
const byName = new Map();
for (const c of allCards.values()) {
  byName.set(c.name, (byName.get(c.name) || 0) + c.decks);
}
console.log(`Total unique card names: ${byName.size}`);
console.log('\nMost shared cards:');
[...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).forEach(([n, c]) => console.log(`  ${c}x decks: ${n}`));
