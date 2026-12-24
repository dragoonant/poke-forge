/**
 * Card art manifest — populated by M5 Flux Studio pipeline.
 * Empty initially; CardFace renders crisp vector stadium art when absent,
 * and loads verified WebP files once M5 generates and registers them.
 */
export const CARD_ART_MANIFEST: Record<string, string> = {};

export const STADIUM_ART_MANIFEST: Record<string, string> = {};

export function getCardArtUrl(cardId: string): string | null {
  return CARD_ART_MANIFEST[cardId] || null;
}
