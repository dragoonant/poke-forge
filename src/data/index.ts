import { CARDS_LIST } from './cards.generated';
import { DECKS_LIST } from './decks.generated';
import { CARD_DEFECTS } from './defects';
import type { CardDef, DeckDef, DeckEntry } from '../engine/types';

export { CARDS_LIST, DECKS_LIST, CARD_DEFECTS };

export const CARDS_BY_ID: Record<string, CardDef> = Object.fromEntries(
  CARDS_LIST.map(c => [c.id, c])
);

export const DECKS_BY_ID: Record<string, DeckDef> = Object.fromEntries(
  DECKS_LIST.map(d => [d.id, d])
);

export function getCard(cardId: string): CardDef {
  const c = CARDS_BY_ID[cardId];
  if (!c) throw new Error(`Unknown cardId: ${cardId}`);
  return c;
}

export function getDeck(deckId: string): DeckDef {
  const d = DECKS_BY_ID[deckId];
  if (!d) throw new Error(`Unknown deckId: ${deckId}`);
  return d;
}

export interface DeckValidationResult {
  valid: boolean;
  totalCards: number;
  basicPokemonCount: number;
  aceSpecCount: number;
  errors: string[];
}

export function validateDeckList(entries: DeckEntry[]): DeckValidationResult {
  const errors: string[] = [];
  let totalCards = 0;
  let basicPokemonCount = 0;
  let aceSpecCount = 0;
  const byName = new Map<string, number>();

  for (const e of entries) {
    if (e.count <= 0 || !Number.isInteger(e.count)) {
      errors.push(`Invalid count ${e.count} for ${e.cardId}`);
      continue;
    }
    const card = CARDS_BY_ID[e.cardId];
    if (!card) {
      errors.push(`Unknown card ID: ${e.cardId}`);
      continue;
    }
    if (card.unimplemented) {
      errors.push(`Unimplemented card not allowed: ${card.name} (${card.unimplemented})`);
    }
    if (CARD_DEFECTS[card.id]) {
      errors.push(`Defective card blocked: ${card.name} (${CARD_DEFECTS[card.id]})`);
    }
    totalCards += e.count;
    if (card.supertype === 'Pokemon' && card.stage === 'Basic') {
      basicPokemonCount += e.count;
    }
    if (card.tags.includes('ace-spec')) {
      aceSpecCount += e.count;
    }
    if (!(card.supertype === 'Energy' && card.energySubtype === 'Basic')) {
      byName.set(card.name, (byName.get(card.name) || 0) + e.count);
    }
  }

  if (totalCards !== 60) {
    errors.push(`Deck must contain exactly 60 cards (currently ${totalCards}).`);
  }
  if (basicPokemonCount < 1) {
    errors.push('Deck must contain at least 1 Basic Pokémon.');
  }
  if (aceSpecCount > 1) {
    errors.push(`Deck may contain at most 1 ACE SPEC card (currently ${aceSpecCount}).`);
  }
  for (const [name, count] of byName.entries()) {
    if (count > 4) {
      errors.push(`Maximum 4 copies of "${name}" allowed (currently ${count}).`);
    }
  }

  return {
    valid: errors.length === 0,
    totalCards,
    basicPokemonCount,
    aceSpecCount,
    errors,
  };
}
