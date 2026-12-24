import { CARDS_LIST, DECKS_LIST, CARD_DEFECTS, validateDeckList } from '../src/data/index';

const errors: string[] = [];
const seenIds = new Set<string>();

for (const c of CARDS_LIST) {
  if (seenIds.has(c.id)) errors.push(`Duplicate card ID: ${c.id}`);
  seenIds.add(c.id);
  if (!c.source) errors.push(`Card ${c.id} missing source URL`);
  if (c.unimplemented) errors.push(`Card ${c.id} (${c.name}) marked unimplemented: ${c.unimplemented}`);
  if (CARD_DEFECTS[c.id]) errors.push(`Card ${c.id} (${c.name}) listed in CARD_DEFECTS`);

  if (c.supertype === 'Pokemon') {
    if (!c.hp || c.hp <= 0 || c.hp % 10 !== 0) errors.push(`Invalid HP on ${c.id}: ${c.hp}`);
    if (!c.energyType) errors.push(`Missing energyType on ${c.id}`);
    if (!c.stage) errors.push(`Missing stage on ${c.id}`);
    if (c.stage !== 'Basic' && !c.evolvesFrom) errors.push(`Missing evolvesFrom on ${c.id}`);
    if (!c.attacks || c.attacks.length === 0) errors.push(`No attacks on ${c.id}`);
    if (c.retreatCost === undefined || c.retreatCost < 0) errors.push(`Invalid retreatCost on ${c.id}`);
  } else if (c.supertype === 'Trainer') {
    if (!c.trainerSubtype) errors.push(`Missing trainerSubtype on ${c.id}`);
    if (!c.trainerEffectId) errors.push(`Missing trainerEffectId on ${c.id}`);
    if (!c.summary) errors.push(`Missing summary on ${c.id}`);
  } else if (c.supertype === 'Energy') {
    if (!c.energySubtype) errors.push(`Missing energySubtype on ${c.id}`);
    if (!c.provides) errors.push(`Missing provides on ${c.id}`);
  }
}

for (const d of DECKS_LIST) {
  const res = validateDeckList(d.cards);
  if (!res.valid) {
    errors.push(`Deck ${d.id} invalid: ${res.errors.join('; ')}`);
  }
  if (!seenIds.has(d.featuredCardId)) {
    errors.push(`Deck ${d.id} featuredCardId ${d.featuredCardId} not found`);
  }
}

if (errors.length > 0) {
  console.error(`validate-data FAILED (${errors.length} errors):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log(`validate-data OK: ${CARDS_LIST.length} cards, ${DECKS_LIST.length} legal 60-card Standard decks, 0 defects.`);
