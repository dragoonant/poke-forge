import React from 'react';
import { getCard } from '../data/index';
import { getCardArtUrl } from './artManifest';
import { getTypePalette, SYMBOL_TO_TYPE } from './typeTheme';
import type { PokemonInPlay } from '../engine/types';

export interface ZoomState {
  cardId: string;
  rect: DOMRect;
  pokemon?: PokemonInPlay;
  maxHp?: number;
  pinned?: boolean;
}

interface CardZoomProps {
  zoom: ZoomState | null;
  onClose?: () => void;
}

/**
 * Rule 32: Enlarges card IN PLACE right where it sits (clamped to viewport,
 * hand cards grow upward), never pinned to a fixed side panel.
 */
export const CardZoom: React.FC<CardZoomProps> = ({ zoom, onClose }) => {
  if (!zoom) return null;
  const def = getCard(zoom.cardId);
  const artUrl = getCardArtUrl(zoom.cardId);
  const palette = getTypePalette(
    def.supertype === 'Pokemon' ? def.energyType : def.supertype === 'Energy' ? def.provides : 'Colorless'
  );

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const W = 280;
  const estH = 385;

  // Position anchored directly to card center, growing upward if near bottom (hand cards!)
  let left = zoom.rect.left + zoom.rect.width / 2 - W / 2;
  let top = zoom.rect.top > vh * 0.52 ? zoom.rect.bottom - estH : zoom.rect.top;

  left = Math.max(10, Math.min(vw - W - 10, left));
  top = Math.max(10, Math.min(vh - estH - 10, top));

  return (
    <div
      className={`pf-zoom-layer${zoom.pinned ? ' interactive' : ''}`}
      style={{ left, top }}
      data-testid="card-zoom"
      onClick={zoom.pinned ? onClose : undefined}
    >
      <div
        className="pf-zoom-art"
        style={{
          background: `radial-gradient(circle at 50% 35%, ${palette.primary}88 0%, ${palette.dark} 80%)`,
        }}
      >
        {artUrl ? (
          <img src={artUrl} alt={def.name} />
        ) : (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              fontWeight: 800,
              letterSpacing: '0.1em',
              color: palette.accent,
            }}
          >
            {(def.energyType || def.trainerSubtype || def.provides || 'CARD').toUpperCase()}
          </div>
        )}
        {zoom.pinned && onClose && (
          <button
            type="button"
            className="pf-zoom-lens"
            style={{ width: 26, height: 26, top: 8, right: 8 }}
            onClick={e => {
              e.stopPropagation();
              onClose();
            }}
          >
            ✕
          </button>
        )}
      </div>

      <div className="pf-zoom-body">
        <div className="pf-zoom-header">
          <div>
            <div className="pf-zoom-title">{def.name}</div>
            <div className="pf-zoom-sub">
              {def.supertype === 'Pokemon'
                ? `${def.stage}${def.evolvesFrom ? ` · Evolves from ${def.evolvesFrom}` : ''} · ${def.energyType}`
                : def.supertype === 'Trainer'
                  ? `Trainer · ${def.trainerSubtype}`
                  : `${def.energySubtype} Energy`}
              {def.ruleBox === 'mega-ex' ? ' · Gives 3 Prizes' : def.ruleBox === 'ex' ? ' · Gives 2 Prizes' : ''}
            </div>
          </div>
          {def.supertype === 'Pokemon' && (
            <div style={{ fontWeight: 900, color: '#fde047', fontSize: 15 }}>
              {zoom.pokemon
                ? `${Math.max(0, (zoom.maxHp ?? def.hp ?? 0) - zoom.pokemon.damage)}/${zoom.maxHp ?? def.hp} HP`
                : `${def.hp} HP`}
            </div>
          )}
        </div>

        {zoom.pokemon && (
          <div className="pf-zoom-section" style={{ fontSize: 11 }}>
            <strong>In Play:</strong> {zoom.pokemon.damage} dmg · {zoom.pokemon.energy.length} Energy
            {zoom.pokemon.tool ? ` · Tool: ${getCard(zoom.pokemon.tool.cardId).name}` : ''}
            {zoom.pokemon.conditions.length > 0 ? ` · ${zoom.pokemon.conditions.join(', ')}` : ''}
          </div>
        )}

        {def.abilities && def.abilities.length > 0 && (
          <div className="pf-zoom-section">
            {def.abilities.map(ab => (
              <div key={ab.id} style={{ marginBottom: 4 }}>
                <span style={{ color: '#fb7185', fontWeight: 800 }}>Ability — {ab.name}: </span>
                <span>{ab.summary}</span>
              </div>
            ))}
          </div>
        )}

        {def.attacks && def.attacks.length > 0 && (
          <div className="pf-zoom-section">
            {def.attacks.map(atk => (
              <div key={atk.id} style={{ marginBottom: 5 }}>
                <div className="pf-zoom-atk-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {atk.cost.length === 0 ? (
                      <span className="pf-orb" style={{ background: '#cbd5e1' }}>0</span>
                    ) : (
                      atk.cost.map((sym, i) => (
                        <span key={i} className="pf-orb" style={{ background: getTypePalette(SYMBOL_TO_TYPE[sym]).primary }}>
                          {sym}
                        </span>
                      ))
                    )}
                    <span>{atk.name}</span>
                  </span>
                  <span style={{ color: '#38bdf8' }}>
                    {atk.baseDamage > 0 ? `${atk.baseDamage}${atk.damageModifier || ''}` : ''}
                  </span>
                </div>
                <div style={{ color: '#cbd5e1', fontSize: 11, marginTop: 2 }}>{atk.summary}</div>
              </div>
            ))}
          </div>
        )}

        {def.summary && <div className="pf-zoom-section">{def.summary}</div>}

        {def.supertype === 'Pokemon' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94a3b8' }}>
            <span>Weak: {def.weakness ? `${def.weakness} ×2` : 'None'}</span>
            <span>Res: {def.resistance ? `${def.resistance} -30` : 'None'}</span>
            <span>Retreat: {def.retreatCost ?? 0}</span>
          </div>
        )}
      </div>
    </div>
  );
};
