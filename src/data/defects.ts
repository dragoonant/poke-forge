/**
 * Known card defects gate (`card-games.md` §2 & §3).
 * Any card ID listed here is rejected by `validate-data.ts` if included in any playable deck.
 * Built on day one, empty and wired into `tools/gate.mjs`.
 */
export const CARD_DEFECTS: Record<string, string> = {};
