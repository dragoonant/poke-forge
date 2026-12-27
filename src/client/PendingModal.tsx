import React, { useEffect, useState } from 'react';
import { getCard } from '../data/index';
import { CardFace } from './CardFace';
import type { ZoomSource } from './CardZoom';
import type { CardInstance, GameState, PendingDecision, PlayerAction, PokemonInPlay } from '../engine/types';
import { query } from '../engine/index';

interface PendingModalProps {
  state: GameState;
  pending: PendingDecision;
  onAction: (action: PlayerAction) => void;
  onHoverZoom: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, maxHp?: number, source?: ZoomSource) => void;
  onHoverLeave: () => void;
}

/**
 * Rule 33 + card-games.md §5:
 * - Every card/target pick shows visual card faces (never text lists)
 * - Every pick confirms with a named action button (never bare "OK")
 * - Includes "Hide — Check Board" peek button + floating restore pill
 */
export const PendingModal: React.FC<PendingModalProps> = ({ state, pending, onAction, onHoverZoom, onHoverLeave }) => {
  const [hidden, setHidden] = useState(false);
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [selectedPrizes, setSelectedPrizes] = useState<number[]>([]);
  const [allocations, setAllocations] = useState<Record<string, number>>({});

  // Reset local pick buffer whenever pending identity changes
  const pendKey = JSON.stringify({ kind: pending.kind, prompt: pending.prompt, seat: pending.seat });
  useEffect(() => {
    setHidden(false);
    setSelectedUids([]);
    setSelectedPrizes([]);
    setAllocations({});
  }, [pendKey]);

  if (hidden) {
    return (
      <button type="button" className="pf-peek-pill" onClick={() => setHidden(false)}>
        Return to Prompt: {pending.prompt.slice(0, 62)}
      </button>
    );
  }

  const s = pending.seat;
  const oppSeat = query.otherSeat(s);
  const oppName = state.players[oppSeat].name;

  const renderRevealedMulliganHands = (hands: CardInstance[][], ownerLabel: string) => {
    if (hands.length === 0) return null;
    return (
      <div className="pf-mulligan-list" data-testid="mulligan-revealed-hands">
        {hands.map((hand, handIdx) => (
          <div key={handIdx} className="pf-mulligan-hand" data-testid="mulligan-revealed-hand">
            <div className="pf-mulligan-hand-head">
              <span>
                {hands.length === 1
                  ? `${ownerLabel} Mulligan Hand`
                  : `${ownerLabel} Mulligan #${handIdx + 1}`}
              </span>
              <span className="pf-mulligan-badge">0 Basic Pokémon · {hand.length} Cards</span>
            </div>
            <div className="pf-mulligan-grid">
              {hand.map((c, cardIdx) => (
                <div key={`${handIdx}-${c.uid}-${cardIdx}`} className="pf-mulligan-card">
                  <CardFace
                    cardId={c.cardId}
                    onHoverEnter={(id, r, m, src) => onHoverZoom(id, r, m, undefined, src)}
                    onHoverLeave={onHoverLeave}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const toggleUid = (uid: string, max: number) => {
    setSelectedUids(prev => {
      if (prev.includes(uid)) return prev.filter(x => x !== uid);
      if (max === 1) return [uid];
      if (prev.length >= max) return prev;
      return [...prev, uid];
    });
  };

  // Render body & footer per pending kind
  let body: React.ReactNode = null;
  let confirmLabel = '';
  let canConfirm = false;
  let onConfirm = () => {};

  switch (pending.kind) {
    case 'SETUP_ACTIVE': {
      const hand = state.players[s].hand;
      body = (
        <div className="pf-card-grid">
          {hand
            .filter(c => pending.candidateUids.includes(c.uid))
            .map(c => (
              <div
                key={c.uid}
                className={`pf-grid-item ${selectedUids.includes(c.uid) ? 'selected' : ''}`}
                onClick={() => toggleUid(c.uid, 1)}
              >
                <CardFace
                  cardId={c.cardId}
                  onHoverEnter={(id, r, m, src) => onHoverZoom(id, r, m, undefined, src)}
                  onHoverLeave={onHoverLeave}
                />
              </div>
            ))}
        </div>
      );
      canConfirm = selectedUids.length === 1;
      const chosenCard = selectedUids[0] ? hand.find(c => c.uid === selectedUids[0]) : null;
      confirmLabel = chosenCard ? `Set ${getCard(chosenCard.cardId).name} as Active` : 'Choose Active Pokémon';
      onConfirm = () => onAction({ type: 'SETUP_SELECT_ACTIVE', seat: s, cardUid: selectedUids[0] });
      break;
    }

    case 'SETUP_BENCH': {
      const hand = state.players[s].hand;
      body = (
        <div className="pf-card-grid">
          {hand
            .filter(c => pending.candidateUids.includes(c.uid))
            .map(c => {
              const isSel = pending.selectedUids.includes(c.uid);
              return (
                <div
                  key={c.uid}
                  className={`pf-grid-item ${isSel ? 'selected' : ''}`}
                  onClick={() => onAction({ type: 'SETUP_TOGGLE_BENCH', seat: s, cardUid: c.uid })}
                >
                  <CardFace
                  cardId={c.cardId}
                  onHoverEnter={(id, r, m, src) => onHoverZoom(id, r, m, undefined, src)}
                  onHoverLeave={onHoverLeave}
                />
                </div>
              );
            })}
        </div>
      );
      canConfirm = true;
      confirmLabel =
        pending.selectedUids.length > 0
          ? `Confirm Bench (${pending.selectedUids.length} Pokémon)`
          : 'Confirm Empty Bench & Start';
      onConfirm = () => onAction({ type: 'SETUP_CONFIRM_BENCH', seat: s });
      break;
    }

    case 'MULLIGAN_REVEAL': {
      const isOwn = pending.revealedSeat === s;
      const revealedHands = pending.revealedHands ?? [];
      const ownerLabel = isOwn ? 'Your' : `${oppName}'s`;
      const netOppDraw = Math.max(0, pending.ownMulligans - pending.opponentMulligans);
      const summaryText = isOwn
        ? `Your opening hand had no Basic Pokémon, so it was revealed, shuffled back, and redrawn (${pending.ownMulligans} mulligan${pending.ownMulligans === 1 ? '' : 's'}). After setup, ${oppName} may draw up to ${pending.ownMulligans} extra card${pending.ownMulligans === 1 ? '' : 's'} (offset by any mulligans they take).`
        : pending.ownMulligans === pending.opponentMulligans
          ? `${oppName} took ${pending.opponentMulligans} mulligan${pending.opponentMulligans === 1 ? '' : 's'}, matching your ${pending.ownMulligans} — mulligans cancel out, so neither player draws extra cards. Inspect their revealed hand${revealedHands.length === 1 ? '' : 's'} below:`
          : `${oppName} took ${pending.opponentMulligans} mulligan${pending.opponentMulligans === 1 ? '' : 's'} vs. your ${pending.ownMulligans} — ${oppName} may draw up to ${netOppDraw} extra card${netOppDraw === 1 ? '' : 's'}. Inspect their revealed hand${revealedHands.length === 1 ? '' : 's'} below:`;

      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="pf-mulligan-note">{summaryText}</p>
          {renderRevealedMulliganHands(revealedHands, ownerLabel)}
        </div>
      );
      canConfirm = true;
      confirmLabel = isOwn ? 'Continue to Setup' : 'Continue to Match';
      onConfirm = () => onAction({ type: 'MULLIGAN_ACK', seat: s });
      break;
    }

    case 'MULLIGAN_DRAW': {
      const revealedHands = pending.revealedHands ?? [];
      const ownMulligans = pending.ownMulligans ?? 0;
      const oppMulligans = pending.opponentMulligans ?? pending.maxDraw;
      const summaryText =
        ownMulligans > 0
          ? `${oppName} took ${oppMulligans} mulligan${oppMulligans === 1 ? '' : 's'} vs. your ${ownMulligans}. Verify their revealed hand${revealedHands.length === 1 ? '' : 's'} below, then choose how many extra cards to draw (up to ${pending.maxDraw}):`
          : `${oppName} had no Basic Pokémon and took ${oppMulligans} mulligan${oppMulligans === 1 ? '' : 's'}. Verify their revealed hand${revealedHands.length === 1 ? '' : 's'} below, then choose how many extra cards to draw (up to ${pending.maxDraw}):`;

      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p className="pf-mulligan-note">{summaryText}</p>
          {renderRevealedMulliganHands(revealedHands, `${oppName}'s`)}
          <div className="pf-mulligan-actions">
            {Array.from({ length: pending.maxDraw + 1 }, (_, n) => (
              <button
                key={n}
                type="button"
                className={`pf-btn ${n === pending.maxDraw ? 'pf-btn-primary' : ''}`}
                onClick={() => onAction({ type: 'MULLIGAN_DRAW', seat: s, count: n })}
              >
                {n === 0 ? 'Draw 0 Extra Cards' : `Draw ${n} Extra Card${n === 1 ? '' : 's'}`}
              </button>
            ))}
          </div>
        </div>
      );
      break;
    }

    case 'PICK_CARDS': {
      body = (
        <>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 10 }}>
            Showing {pending.cards.length} card(s) ({pending.validUids.length} eligible). Select {pending.min === pending.max ? `exactly ${pending.min}` : `${pending.min} to ${pending.max}`}.
          </div>
          <div className="pf-card-grid">
            {pending.cards.map(c => {
              const isValid = pending.validUids.includes(c.uid);
              const isSel = selectedUids.includes(c.uid);
              return (
                <div
                  key={c.uid}
                  className={`pf-grid-item ${isSel ? 'selected' : ''} ${!isValid ? 'invalid' : ''}`}
                  onClick={() => isValid && toggleUid(c.uid, pending.max)}
                >
                  <CardFace
                  cardId={c.cardId}
                  onHoverEnter={(id, r, m, src) => onHoverZoom(id, r, m, undefined, src)}
                  onHoverLeave={onHoverLeave}
                />
                </div>
              );
            })}
          </div>
        </>
      );
      canConfirm = selectedUids.length >= pending.min && selectedUids.length <= pending.max;
      const isDiscardCost = pending.zone === 'hand';
      confirmLabel =
        selectedUids.length === 0
          ? 'Confirm Selection (0 Cards)'
          : `${isDiscardCost ? 'Discard' : 'Confirm'} ${selectedUids.length} Card${selectedUids.length === 1 ? '' : 's'}`;
      onConfirm = () => onAction({ type: 'CHOOSE_CARDS', seat: s, cardUids: selectedUids });
      break;
    }

    case 'PICK_POKEMON': {
      const mons = pending.validUids
        .map(uid => query.findPokemon(state, uid))
        .filter((x): x is NonNullable<typeof x> => x !== null);
      body = (
        <div className="pf-card-grid">
          {mons.map(loc => (
            <div
              key={loc.pokemon.uid}
              className={`pf-grid-item ${selectedUids.includes(loc.pokemon.uid) ? 'selected' : ''}`}
              onClick={() => toggleUid(loc.pokemon.uid, pending.max)}
            >
              <CardFace
                cardId={loc.pokemon.cardId}
                pokemon={loc.pokemon}
                maxHp={query.effectiveMaxHp(state, loc.seat, loc.pokemon)}
                onHoverEnter={(id, r, m, src) =>
                  onHoverZoom(id, r, m, query.effectiveMaxHp(state, loc.seat, loc.pokemon), src)
                }
                onHoverLeave={onHoverLeave}
              />
            </div>
          ))}
        </div>
      );
      canConfirm = selectedUids.length >= pending.min && selectedUids.length <= pending.max;
      const pickedName =
        selectedUids.length === 1
          ? (() => {
              const l = query.findPokemon(state, selectedUids[0]);
              return l ? getCard(l.pokemon.cardId).name : 'Target';
            })()
          : `${selectedUids.length} Pokémon`;
      confirmLabel = canConfirm ? `Confirm Target: ${pickedName}` : `Select ${pending.min} Pokémon`;
      onConfirm = () => onAction({ type: 'CHOOSE_TARGET', seat: s, targetUids: selectedUids });
      break;
    }

    case 'PICK_ENERGY': {
      const loc = query.findPokemon(state, pending.pokemonUid);
      const energies = (loc?.pokemon.energy || []).filter(e => pending.validEnergyUids.includes(e.uid));
      body = (
        <div className="pf-card-grid">
          {energies.map(e => (
            <div
              key={e.uid}
              className={`pf-grid-item ${selectedUids.includes(e.uid) ? 'selected' : ''}`}
              onClick={() => toggleUid(e.uid, pending.max)}
            >
              <CardFace
                cardId={e.cardId}
                onHoverEnter={(id, r, m, src) => onHoverZoom(id, r, m, undefined, src)}
                onHoverLeave={onHoverLeave}
              />
            </div>
          ))}
        </div>
      );
      canConfirm = selectedUids.length >= pending.min && selectedUids.length <= pending.max;
      confirmLabel = canConfirm
        ? `Confirm ${selectedUids.length} Energy`
        : `Select ${pending.min} Energy`;
      onConfirm = () => onAction({ type: 'CHOOSE_TARGET', seat: s, targetUids: selectedUids });
      break;
    }

    case 'PICK_OPTION': {
      body = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {pending.options.map(opt => (
            <button
              key={opt.id}
              type="button"
              className="pf-btn"
              style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '12px 16px', textTransform: 'none' }}
              onClick={() => onAction({ type: 'CHOOSE_OPTION', seat: s, optionId: opt.id })}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{opt.label}</div>
                {opt.detail && <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 400, marginTop: 2 }}>{opt.detail}</div>}
              </div>
            </button>
          ))}
        </div>
      );
      break;
    }

    case 'DISTRIBUTE_COUNTERS': {
      const used = Object.values(allocations).reduce((a, b) => a + b, 0);
      const rem = pending.totalCounters - used;
      const mons = pending.validTargetUids
        .map(uid => query.findPokemon(state, uid))
        .filter((x): x is NonNullable<typeof x> => x !== null);
      body = (
        <>
          <div style={{ marginBottom: 12, fontSize: 13, fontWeight: 700, color: '#fde68a' }}>
            Remaining damage counters to place: {rem} / {pending.totalCounters} ({rem * 10} damage)
          </div>
          <div className="pf-card-grid">
            {mons.map(loc => {
              const n = allocations[loc.pokemon.uid] || 0;
              return (
                <div key={loc.pokemon.uid} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className={`pf-grid-item ${n > 0 ? 'selected' : ''}`}>
                    <CardFace
                      cardId={loc.pokemon.cardId}
                      pokemon={loc.pokemon}
                      maxHp={query.effectiveMaxHp(state, loc.seat, loc.pokemon)}
                      onHoverEnter={(id, r, m, src) =>
                        onHoverZoom(id, r, m, query.effectiveMaxHp(state, loc.seat, loc.pokemon), src)
                      }
                      onHoverLeave={onHoverLeave}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="pf-btn pf-btn-sm"
                      disabled={n === 0}
                      onClick={() => setAllocations(prev => ({ ...prev, [loc.pokemon.uid]: Math.max(0, n - 1) }))}
                    >
                      −
                    </button>
                    <span style={{ fontWeight: 800, fontSize: 13, color: '#fb7185' }}>+{n * 10}</span>
                    <button
                      type="button"
                      className="pf-btn pf-btn-sm"
                      disabled={rem <= 0}
                      onClick={() => setAllocations(prev => ({ ...prev, [loc.pokemon.uid]: n + 1 }))}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      );
      canConfirm = pending.exact ? used === pending.totalCounters : used <= pending.totalCounters;
      confirmLabel = `Place ${used} Damage Counter${used === 1 ? '' : 's'} (${used * 10} dmg)`;
      onConfirm = () => onAction({ type: 'ALLOCATE_COUNTERS', seat: s, allocations });
      break;
    }

    case 'CHOOSE_PRIZE': {
      const togglePrize = (idx: number) => {
        setSelectedPrizes(prev => {
          if (prev.includes(idx)) return prev.filter(x => x !== idx);
          if (prev.length >= pending.count) return prev;
          return [...prev, idx];
        });
      };
      body = (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 108px)', gap: 12, justifyContent: 'center', padding: 8 }}>
          {[0, 1, 2, 3, 4, 5].map(idx => {
            const avail = pending.availableIndices.includes(idx);
            const isSel = selectedPrizes.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                disabled={!avail}
                onClick={() => togglePrize(idx)}
                style={{
                  height: 144,
                  borderRadius: 10,
                  border: isSel ? '3px solid #fbbf24' : '1.5px solid rgba(251,191,36,0.45)',
                  background: avail
                    ? 'radial-gradient(circle at 50% 50%, #38bdf8 0 12px, #0b1628 13px 20px, #f59e0b 21px 25px, transparent 26px), linear-gradient(145deg, #1e3a8a, #0b1628)'
                    : 'rgba(15,23,42,0.35)',
                  color: '#fef3c7',
                  fontWeight: 900,
                  fontSize: 13,
                  opacity: avail ? 1 : 0.25,
                  transform: isSel ? 'translateY(-4px)' : 'none',
                }}
              >
                {avail ? (isSel ? `PRIZE #${idx + 1} ✓` : `PRIZE #${idx + 1}`) : 'TAKEN'}
              </button>
            );
          })}
        </div>
      );
      canConfirm = selectedPrizes.length === pending.count;
      confirmLabel = `Claim ${selectedPrizes.length}/${pending.count} Prize Card${pending.count === 1 ? '' : 's'}`;
      onConfirm = () => onAction({ type: 'CHOOSE_PRIZE', seat: s, indices: selectedPrizes });
      break;
    }

    case 'CHOOSE_NEW_ACTIVE': {
      const bench = pending.validBenchUids
        .map(uid => query.findPokemon(state, uid))
        .filter((x): x is NonNullable<typeof x> => x !== null);
      body = (
        <div className="pf-card-grid">
          {bench.map(loc => (
            <div
              key={loc.pokemon.uid}
              className={`pf-grid-item ${selectedUids.includes(loc.pokemon.uid) ? 'selected' : ''}`}
              onClick={() => toggleUid(loc.pokemon.uid, 1)}
            >
              <CardFace
                cardId={loc.pokemon.cardId}
                pokemon={loc.pokemon}
                maxHp={query.effectiveMaxHp(state, loc.seat, loc.pokemon)}
                onHoverEnter={(id, r, m, src) =>
                  onHoverZoom(id, r, m, query.effectiveMaxHp(state, loc.seat, loc.pokemon), src)
                }
                onHoverLeave={onHoverLeave}
              />
            </div>
          ))}
        </div>
      );
      canConfirm = selectedUids.length === 1;
      const chosen = selectedUids[0] ? query.findPokemon(state, selectedUids[0]) : null;
      confirmLabel = chosen ? `Promote ${getCard(chosen.pokemon.cardId).name} to Active` : 'Choose New Active';
      onConfirm = () => onAction({ type: 'CHOOSE_TARGET', seat: s, targetUids: selectedUids });
      break;
    }
  }

  return (
    <div className="pf-modal-backdrop">
      <div className="pf-modal" data-testid="pending-modal">
        <div className="pf-modal-head">
          <h2>{pending.prompt}</h2>
          <button type="button" className="pf-btn pf-btn-sm" onClick={() => setHidden(true)}>
            Hide — Check Board
          </button>
        </div>
        <div className="pf-modal-body">{body}</div>
        {confirmLabel && (
          <div className="pf-modal-foot">
            <span style={{ fontSize: 12, color: '#94a3b8' }}>
              Hover (or tap &amp; hold on touch) any card to inspect full stats.
            </span>
            <button
              type="button"
              className="pf-btn pf-btn-gold"
              data-testid="pending-confirm-btn"
              disabled={!canConfirm}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
