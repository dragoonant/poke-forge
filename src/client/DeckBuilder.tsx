import React, { useMemo, useState } from 'react';
import { CARDS_LIST, DECKS_LIST, getCard, validateDeckList } from '../data/index';
import { CardFace } from './CardFace';
import type { ZoomSource } from './CardZoom';
import type { CustomDeckRecord } from './storage';
import type { CardSupertype, DeckEntry, EnergyType } from '../engine/types';

interface DeckBuilderProps {
  customDecks: CustomDeckRecord[];
  onSaveCustomDecks: (decks: CustomDeckRecord[]) => void;
  onBack: () => void;
  onHoverZoom: (cardId: string, rect: DOMRect, source?: ZoomSource) => void;
  onHoverLeave: () => void;
}

const ENERGY_FILTERS: ('All' | EnergyType)[] = [
  'All', 'Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Dragon', 'Colorless',
];

export const DeckBuilder: React.FC<DeckBuilderProps> = ({
  customDecks,
  onSaveCustomDecks,
  onBack,
  onHoverZoom,
  onHoverLeave,
}) => {
  const [deckName, setDeckName] = useState('My Championship Deck');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(DECKS_LIST[0].cards.map(c => [c.cardId, c.count]))
  );
  const [search, setSearch] = useState('');
  const [superFilter, setSuperFilter] = useState<'All' | CardSupertype>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | EnergyType>('All');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const entries: DeckEntry[] = useMemo(
    () =>
      Object.entries(counts)
        .filter(([, n]) => n > 0)
        .map(([cardId, count]) => ({ cardId, count })),
    [counts]
  );

  const validation = useMemo(() => validateDeckList(entries), [entries]);

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CARDS_LIST.filter(c => {
      if (superFilter !== 'All' && c.supertype !== superFilter) return false;
      if (typeFilter !== 'All') {
        const ct = c.supertype === 'Pokemon' ? c.energyType : c.supertype === 'Energy' ? c.provides : null;
        if (ct !== typeFilter) return false;
      }
      if (q && !c.name.toLowerCase().includes(q) && !(c.summary || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [search, superFilter, typeFilter]);

  const adjustCard = (cardId: string, delta: number) => {
    setSavedNotice(null);
    setCounts(prev => {
      const cur = prev[cardId] || 0;
      const next = Math.max(0, cur + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[cardId];
      else copy[cardId] = next;
      return copy;
    });
  };

  const loadTemplate = (cards: DeckEntry[], name: string, id: string | null = null) => {
    setCounts(Object.fromEntries(cards.map(e => [e.cardId, e.count])));
    setDeckName(name);
    setEditingId(id);
    setSavedNotice(null);
  };

  const handleSave = () => {
    if (!validation.valid) return;
    const id = editingId || `custom-${Date.now()}`;
    const rec: CustomDeckRecord = {
      id,
      name: deckName.trim() || 'Custom Standard Deck',
      cards: entries,
      updatedAt: new Date().toISOString(),
    };
    const next = customDecks.some(d => d.id === id)
      ? customDecks.map(d => (d.id === id ? rec : d))
      : [...customDecks, rec];
    onSaveCustomDecks(next);
    setEditingId(id);
    setSavedNotice(`Saved "${rec.name}" (${validation.totalCards} cards). Available in Quick Duel & Cup!`);
  };

  const handleDeleteCustom = (id: string) => {
    onSaveCustomDecks(customDecks.filter(d => d.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <div className="pf-screen">
      <div className="pf-screen-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 26, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Standard Deck Builder</h1>
            <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 13 }}>
              Build legal 60-card decks from all {CARDS_LIST.length} authored Standard cards (max 4 per name, max 1 ACE SPEC).
            </p>
          </div>
          <button type="button" className="pf-btn" onClick={onBack}>Back to Title</button>
        </div>

        {/* Top bar: Deck name, template loader, validation pill, save */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
            padding: 12,
            borderRadius: 12,
            background: 'rgba(17, 32, 56, 0.88)',
            border: '1px solid var(--pf-border)',
            marginBottom: 14,
          }}
        >
          <input
            type="text"
            value={deckName}
            onChange={e => setDeckName(e.target.value)}
            placeholder="Deck name"
            style={{
              padding: '7px 12px',
              borderRadius: 8,
              border: '1px solid var(--pf-border-hi)',
              background: '#07101f',
              color: '#f8fafc',
              fontSize: 14,
              fontWeight: 700,
              minWidth: 220,
            }}
          />
          <select
            aria-label="Load template deck"
            defaultValue=""
            onChange={e => {
              const id = e.target.value;
              if (!id) return;
              const meta = DECKS_LIST.find(d => d.id === id);
              if (meta) loadTemplate(meta.cards, `${meta.name} Remix`, null);
              const cust = customDecks.find(d => d.id === id);
              if (cust) loadTemplate(cust.cards, cust.name, cust.id);
              e.target.value = '';
            }}
            style={{
              padding: '7px 10px',
              borderRadius: 8,
              border: '1px solid var(--pf-border)',
              background: '#07101f',
              color: '#e2e8f0',
              fontSize: 13,
            }}
          >
            <option value="">Load Meta / Custom Template…</option>
            <optgroup label="Standard Meta Decks">
              {DECKS_LIST.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </optgroup>
            {customDecks.length > 0 && (
              <optgroup label="Your Custom Decks">
                {customDecks.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </optgroup>
            )}
          </select>

          <span
            style={{
              padding: '5px 10px',
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 800,
              background: validation.valid ? 'rgba(34,197,94,0.18)' : 'rgba(244,63,94,0.18)',
              border: `1px solid ${validation.valid ? '#22c55e' : '#f43f5e'}`,
              color: validation.valid ? '#86efac' : '#fda4af',
            }}
          >
            {validation.totalCards}/60 cards · {validation.basicPokemonCount} Basics · {validation.aceSpecCount}/1 ACE SPEC
          </span>

          <button type="button" className="pf-btn pf-btn-primary" disabled={!validation.valid} onClick={handleSave}>
            Save Deck
          </button>
          <button type="button" className="pf-btn pf-btn-sm" onClick={() => setCounts({})}>Clear</button>
          {editingId && (
            <button type="button" className="pf-btn pf-btn-danger pf-btn-sm" onClick={() => handleDeleteCustom(editingId)}>
              Delete Saved
            </button>
          )}
        </div>

        {!validation.valid && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(225,29,72,0.16)', border: '1px solid rgba(244,63,94,0.45)', fontSize: 12, color: '#fecdd3' }}>
            {validation.errors.join(' · ')}
          </div>
        )}
        {savedNotice && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.45)', fontSize: 12, color: '#bbf7d0' }}>
            {savedNotice}
          </div>
        )}

        {/* Current Deck visual grid (Rule 33: cards, never text lists!) */}
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc' }}>
            Current Deck ({entries.length} unique / {validation.totalCards} total)
          </h2>
          <div className="pf-card-grid">
            {entries.map(e => (
              <div key={e.cardId} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="pf-grid-item">
                  <CardFace
                    cardId={e.cardId}
                    countBadge={e.count}
                    onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                    onHoverLeave={onHoverLeave}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="pf-btn pf-btn-sm"
                    onClick={() => (e.count === 1 ? setConfirmRemoveId(e.cardId) : adjustCard(e.cardId, -1))}
                  >
                    −
                  </button>
                  <span style={{ fontSize: 12, fontWeight: 800, alignSelf: 'center' }}>×{e.count}</span>
                  <button type="button" className="pf-btn pf-btn-sm" onClick={() => adjustCard(e.cardId, 1)}>+</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Card Catalog Browser */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search cards by name or effect…"
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid var(--pf-border)',
              background: '#07101f',
              color: '#f8fafc',
              fontSize: 13,
              minWidth: 220,
            }}
          />
          {(['All', 'Pokemon', 'Trainer', 'Energy'] as const).map(sf => (
            <button
              key={sf}
              type="button"
              className={`pf-btn pf-btn-sm ${superFilter === sf ? 'pf-btn-primary' : ''}`}
              onClick={() => setSuperFilter(sf)}
            >
              {sf}
            </button>
          ))}
          <select
            aria-label="Filter by Energy Type"
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value as 'All' | EnergyType)}
            style={{ padding: '6px 10px', borderRadius: 8, background: '#07101f', color: '#e2e8f0', border: '1px solid var(--pf-border)', fontSize: 12 }}
          >
            {ENERGY_FILTERS.map(t => (
              <option key={t} value={t}>Type: {t}</option>
            ))}
          </select>
        </div>

        <div className="pf-card-grid">
          {filteredPool.map(card => {
            const cur = counts[card.id] || 0;
            return (
              <div key={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div className="pf-grid-item" onClick={() => adjustCard(card.id, 1)}>
                  <CardFace
                    cardId={card.id}
                    countBadge={cur > 0 ? cur : undefined}
                    onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                    onHoverLeave={onHoverLeave}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                  <button type="button" className="pf-btn pf-btn-sm" disabled={cur === 0} onClick={() => adjustCard(card.id, -1)}>−</button>
                  <span style={{ fontSize: 12, fontWeight: 800, alignSelf: 'center' }}>{cur}</span>
                  <button type="button" className="pf-btn pf-btn-sm" onClick={() => adjustCard(card.id, 1)}>+</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Rule 33: Confirm removing the last copy of a card on a large card view */}
      {confirmRemoveId && (
        <div className="pf-modal-backdrop" onClick={() => setConfirmRemoveId(null)}>
          <div className="pf-modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div className="pf-modal-head">
              <h2>Remove Card from Deck?</h2>
            </div>
            <div className="pf-modal-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 170, height: 238 }}>
                <CardFace
                  cardId={confirmRemoveId}
                  onHoverEnter={(id, r, _m, src) => onHoverZoom(id, r, src)}
                  onHoverLeave={onHoverLeave}
                />
              </div>
              <div style={{ fontSize: 13, color: '#cbd5e1', textAlign: 'center' }}>
                Remove {getCard(confirmRemoveId).name} from {deckName}?
              </div>
            </div>
            <div className="pf-modal-foot">
              <button type="button" className="pf-btn" onClick={() => setConfirmRemoveId(null)}>Keep Card</button>
              <button
                type="button"
                className="pf-btn pf-btn-danger"
                onClick={() => {
                  adjustCard(confirmRemoveId, -1);
                  setConfirmRemoveId(null);
                }}
              >
                Remove {getCard(confirmRemoveId).name}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
