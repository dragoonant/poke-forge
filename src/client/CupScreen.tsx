import React, { useState } from 'react';
import { DECKS_BY_ID, DECKS_LIST } from '../data/index';
import { createCup } from '../engine/cup';
import { CardFace } from './CardFace';
import type { ZoomSource } from './CardZoom';
import type { CustomDeckRecord } from './storage';
import type { CupState } from '../engine/types';

interface CupScreenProps {
  cup: CupState | null;
  customDecks: CustomDeckRecord[];
  onStartNewCup: (cup: CupState) => void;
  onPlayCurrentRound: (cup: CupState) => void;
  onAbandonCup: () => void;
  onBack: () => void;
  onHoverZoom: (cardId: string, rect: DOMRect, source?: ZoomSource) => void;
  onHoverLeave: () => void;
}

export const CupScreen: React.FC<CupScreenProps> = ({
  cup,
  customDecks,
  onStartNewCup,
  onPlayCurrentRound,
  onAbandonCup,
  onBack,
  onHoverZoom,
  onHoverLeave,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState(DECKS_LIST[0].id);

  const handleEnterCup = () => {
    const meta = DECKS_BY_ID[selectedDeckId];
    const cust = customDecks.find(d => d.id === selectedDeckId);
    const seed = Math.floor(Date.now() % 100000);
    const nextCup = meta
      ? createCup(meta.id, meta.name, seed)
      : createCup(cust!.id, cust!.name, seed, cust!.cards);
    onStartNewCup(nextCup);
  };

  return (
    <div className="pf-screen">
      <div className="pf-screen-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 28, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Championship Cup</h1>
            <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 13 }}>
              3-round Standard Stadium bracket: Quarterfinal (Easy) → Semifinal (Normal) → Championship Final (Hard).
            </p>
          </div>
          <button type="button" className="pf-btn" onClick={onBack}>Back to Title</button>
        </div>

        {!cup ? (
          <div>
            <h2 style={{ fontSize: 15, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc', marginBottom: 12 }}>
              Select Your Entry Deck
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, marginBottom: 20 }}>
              {DECKS_LIST.map(d => {
                const active = selectedDeckId === d.id;
                return (
                  <div
                    key={d.id}
                    onClick={() => setSelectedDeckId(d.id)}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      cursor: 'pointer',
                      background: active ? 'rgba(245, 158, 11, 0.2)' : 'rgba(17, 32, 56, 0.85)',
                      border: active ? '1.5px solid #fbbf24' : '1px solid var(--pf-border)',
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ width: 64, height: 90, flexShrink: 0 }}>
                      <CardFace
                        cardId={d.featuredCardId}
                        onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                        onHoverLeave={onHoverLeave}
                      />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{d.name}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{d.archetype}</div>
                    </div>
                  </div>
                );
              })}
              {customDecks.map(cd => {
                const active = selectedDeckId === cd.id;
                return (
                  <div
                    key={cd.id}
                    onClick={() => setSelectedDeckId(cd.id)}
                    style={{
                      padding: 10,
                      borderRadius: 12,
                      cursor: 'pointer',
                      background: active ? 'rgba(245, 158, 11, 0.2)' : 'rgba(17, 32, 56, 0.85)',
                      border: active ? '1.5px solid #fbbf24' : '1px solid var(--pf-border)',
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ width: 64, height: 90, flexShrink: 0 }}>
                      <CardFace
                        cardId={cd.cards[0]?.cardId || 'TWM-130'}
                        onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                        onHoverLeave={onHoverLeave}
                      />
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{cd.name}</div>
                      <div style={{ fontSize: 11, color: '#38bdf8', marginTop: 2 }}>Custom 60-card deck</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <button type="button" className="pf-btn pf-btn-gold" onClick={handleEnterCup}>
              Enter Championship Cup Bracket
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                padding: 18,
                borderRadius: 14,
                background:
                  cup.status === 'champion'
                    ? 'linear-gradient(135deg, rgba(245,158,11,0.28), rgba(17,32,56,0.92))'
                    : 'rgba(17, 32, 56, 0.9)',
                border: `1.5px solid ${cup.status === 'champion' ? '#fbbf24' : '#38bdf8'}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#7dd3fc', fontWeight: 800 }}>
                  {cup.status === 'champion'
                    ? '🏆 STADIUM CHAMPION!'
                    : cup.status === 'eliminated'
                      ? 'Eliminated from Bracket'
                      : `Active Cup · Entry: ${cup.playerDeckName}`}
                </div>
                <h2 style={{ margin: '4px 0 0', fontSize: 22 }}>
                  {cup.status === 'champion'
                    ? `${cup.playerDeckName} won the Championship Cup!`
                    : cup.status === 'eliminated'
                      ? 'Better luck in the next bracket.'
                      : `Next Up: ${cup.matches[cup.currentRound].roundName} vs ${cup.matches[cup.currentRound].opponentName}`}
                </h2>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {cup.status === 'active' && (
                  <button type="button" className="pf-btn pf-btn-gold" onClick={() => onPlayCurrentRound(cup)}>
                    Play {cup.matches[cup.currentRound].roundName}
                  </button>
                )}
                <button type="button" className="pf-btn pf-btn-danger" onClick={onAbandonCup}>
                  {cup.status === 'active' ? 'Reset Bracket' : 'Start New Cup'}
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
              {cup.matches.map((m, i) => {
                const oppDeck = DECKS_BY_ID[m.opponentDeckId];
                const isCurrent = cup.status === 'active' && i === cup.currentRound;
                return (
                  <div
                    key={m.round}
                    style={{
                      padding: 16,
                      borderRadius: 14,
                      background: isCurrent ? 'rgba(14, 165, 233, 0.16)' : 'rgba(12, 24, 43, 0.85)',
                      border: isCurrent ? '1.5px solid #38bdf8' : '1px solid var(--pf-border)',
                      display: 'flex',
                      gap: 12,
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ width: 72, height: 100, flexShrink: 0 }}>
                      <CardFace
                        cardId={oppDeck?.featuredCardId || 'TWM-130'}
                        onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                        onHoverLeave={onHoverLeave}
                      />
                    </div>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', color: '#7dd3fc' }}>
                        Round {i + 1} · {m.roundName}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{m.opponentName}</div>
                      <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
                        AI Tier: <strong style={{ textTransform: 'uppercase', color: '#e2e8f0' }}>{m.difficulty}</strong>
                      </div>
                      <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: m.result === 'won' ? '#4ade80' : m.result === 'lost' ? '#fb7185' : '#fbbf24' }}>
                        {m.result === 'won' ? 'VICTORY' : m.result === 'lost' ? 'DEFEAT' : isCurrent ? 'READY TO PLAY' : 'LOCKED'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
