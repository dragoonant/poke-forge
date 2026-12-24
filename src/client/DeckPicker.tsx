import React, { useState } from 'react';
import { DECKS_LIST } from '../data/index';
import { CardFace } from './CardFace';
import type { ZoomSource } from './CardZoom';
import type { CustomDeckRecord } from './storage';
import type { DeckEntry, Difficulty } from '../engine/types';

export interface SelectedDeckInfo {
  id: string;
  name: string;
  cards: DeckEntry[];
  sourceUrl?: string;
  fetchedDate?: string;
}

interface DeckPickerProps {
  customDecks: CustomDeckRecord[];
  initialPlayerDeckId: string;
  initialOpponentDeckId: string;
  initialDifficulty: Difficulty;
  hasActiveSave: boolean;
  onStartDuel: (player: SelectedDeckInfo, opponent: SelectedDeckInfo, difficulty: Difficulty) => void;
  onBack: () => void;
  onHoverZoom: (cardId: string, rect: DOMRect, source?: ZoomSource) => void;
  onHoverLeave: () => void;
}

export const DeckPicker: React.FC<DeckPickerProps> = ({
  customDecks,
  initialPlayerDeckId,
  initialOpponentDeckId,
  initialDifficulty,
  hasActiveSave,
  onStartDuel,
  onBack,
  onHoverZoom,
  onHoverLeave,
}) => {
  const allDecks: SelectedDeckInfo[] = [
    ...DECKS_LIST.map(d => ({
      id: d.id,
      name: d.name,
      cards: d.cards,
      sourceUrl: d.sourceUrl,
      fetchedDate: d.fetchedDate,
    })),
    ...customDecks.map(cd => ({
      id: cd.id,
      name: `${cd.name} (Custom)`,
      cards: cd.cards,
    })),
  ];

  const [playerDeckId, setPlayerDeckId] = useState(
    allDecks.some(d => d.id === initialPlayerDeckId) ? initialPlayerDeckId : allDecks[0].id
  );
  const [oppDeckId, setOppDeckId] = useState(
    allDecks.some(d => d.id === initialOpponentDeckId) ? initialOpponentDeckId : allDecks[1].id
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(initialDifficulty);
  const [peekingDeck, setPeekingDeck] = useState<SelectedDeckInfo | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const playerDeck = allDecks.find(d => d.id === playerDeckId) || allDecks[0];
  const oppDeck = allDecks.find(d => d.id === oppDeckId) || allDecks[1];

  const handleSurprise = () => {
    const i = Math.floor(Math.random() * allDecks.length);
    let j = Math.floor(Math.random() * allDecks.length);
    if (j === i && allDecks.length > 1) j = (i + 1) % allDecks.length;
    setPlayerDeckId(allDecks[i].id);
    setOppDeckId(allDecks[j].id);
  };

  const handleLaunch = () => {
    if (hasActiveSave && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    onStartDuel(playerDeck, oppDeck, difficulty);
  };

  return (
    <div className="pf-screen">
      <div className="pf-screen-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 28, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Quick Duel Setup</h1>
            <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 13 }}>
              Choose your Standard 60-card deck, opponent archetype, and AI difficulty.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="pf-btn" onClick={handleSurprise}>Surprise Me</button>
            <button type="button" className="pf-btn" onClick={onBack}>Back to Title</button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#cbd5e1' }}>AI Difficulty:</span>
          {(['easy', 'normal', 'hard'] as Difficulty[]).map(diff => (
            <button
              key={diff}
              type="button"
              className={`pf-btn pf-btn-sm ${difficulty === diff ? 'pf-btn-primary' : ''}`}
              onClick={() => setDifficulty(diff)}
            >
              {diff}
            </button>
          ))}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            {confirmOverwrite ? (
              <>
                <span style={{ fontSize: 12, color: '#fde68a' }}>Starting a new duel replaces your saved match.</span>
                <button type="button" className="pf-btn pf-btn-gold" onClick={handleLaunch}>Confirm Start Match</button>
                <button type="button" className="pf-btn pf-btn-sm" onClick={() => setConfirmOverwrite(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" className="pf-btn pf-btn-primary" data-testid="start-duel-btn" onClick={handleLaunch}>
                Start Match ({playerDeck.name} vs {oppDeck.name})
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
          {[
            { label: 'Your Deck', selectedId: playerDeckId, onSelect: setPlayerDeckId },
            { label: 'Opponent Deck', selectedId: oppDeckId, onSelect: setOppDeckId },
          ].map(col => (
            <div key={col.label} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 15, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc' }}>
                {col.label}
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
                {allDecks.map(d => {
                  const meta = DECKS_LIST.find(x => x.id === d.id);
                  const featured = meta?.featuredCardId || d.cards[0]?.cardId || 'TWM-130';
                  const active = d.id === col.selectedId;
                  return (
                    <div
                      key={d.id}
                      onClick={() => col.onSelect(d.id)}
                      style={{
                        padding: 10,
                        borderRadius: 12,
                        cursor: 'pointer',
                        background: active ? 'rgba(14, 165, 233, 0.22)' : 'rgba(17, 32, 56, 0.85)',
                        border: active ? '1.5px solid #38bdf8' : '1px solid rgba(148,184,232,0.2)',
                        display: 'flex',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <div style={{ width: 66, height: 92, flexShrink: 0 }}>
                        <CardFace
                          cardId={featured}
                          onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                          onHoverLeave={onHoverLeave}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 14 }}>{d.name}</div>
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                          {meta ? `${meta.archetype} · ${meta.primaryType}` : 'Custom 60-card deck'}
                        </div>
                        <button
                          type="button"
                          className="pf-btn pf-btn-sm"
                          style={{ marginTop: 8 }}
                          onClick={e => {
                            e.stopPropagation();
                            setPeekingDeck(d);
                          }}
                        >
                          Peek 60 Cards
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {peekingDeck && (
        <div className="pf-modal-backdrop" onClick={() => setPeekingDeck(null)}>
          <div className="pf-modal" onClick={e => e.stopPropagation()}>
            <div className="pf-modal-head">
              <div>
                <h2>{peekingDeck.name} — Deck Contents (60 cards)</h2>
                {peekingDeck.sourceUrl && (
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    Tournament source: {peekingDeck.sourceUrl} (fetched {peekingDeck.fetchedDate})
                  </div>
                )}
              </div>
              <button type="button" className="pf-btn pf-btn-sm" onClick={() => setPeekingDeck(null)}>Close</button>
            </div>
            <div className="pf-modal-body">
              <div className="pf-card-grid">
                {peekingDeck.cards.map(entry => (
                  <div key={entry.cardId} className="pf-grid-item">
                    <CardFace
                      cardId={entry.cardId}
                      countBadge={entry.count}
                      onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                      onHoverLeave={onHoverLeave}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
