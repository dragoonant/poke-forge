import React from 'react';
import { getCard } from '../data/index';
import { getCardArtUrl } from './artManifest';
import { getTypePalette, SYMBOL_TO_TYPE } from './typeTheme';
import type { PokemonInPlay } from '../engine/types';

export interface CardFaceProps {
  cardId: string;
  pokemon?: PokemonInPlay;
  maxHp?: number;
  playable?: boolean;
  dimmed?: boolean;
  countBadge?: number;
  showZoomLens?: boolean;
  onZoom?: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay) => void;
  onHoverEnter?: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay) => void;
  onHoverLeave?: () => void;
  onClick?: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export const CardFace: React.FC<CardFaceProps> = ({
  cardId,
  pokemon,
  maxHp,
  playable,
  dimmed,
  countBadge,
  showZoomLens,
  onZoom,
  onHoverEnter,
  onHoverLeave,
  onClick,
  onPointerDown,
}) => {
  const def = getCard(cardId);
  const artUrl = getCardArtUrl(cardId);
  const palette = getTypePalette(
    def.supertype === 'Pokemon'
      ? def.energyType
      : def.supertype === 'Energy'
        ? def.provides
        : 'Colorless'
  );

  const effectiveMax = maxHp ?? def.hp ?? 0;
  const damage = pokemon?.damage ?? 0;
  const remHp = Math.max(0, effectiveMax - damage);
  const hpPct = effectiveMax > 0 ? Math.max(0, Math.min(100, (remHp / effectiveMax) * 100)) : 100;
  const hpColor = hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#eab308' : '#f43f5e';

  const cardClasses = [
    'pf-card',
    playable ? 'playable' : '',
    dimmed ? 'dimmed' : '',
    def.ruleBox === 'ex' ? 'ex-card' : '',
    def.ruleBox === 'mega-ex' ? 'mega-card' : '',
    def.tags.includes('ace-spec') ? 'ace-card' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const artBg =
    def.supertype === 'Trainer'
      ? def.trainerSubtype === 'Supporter'
        ? 'linear-gradient(145deg, #9a3412 0%, #431407 100%)'
        : def.trainerSubtype === 'Stadium'
          ? 'linear-gradient(145deg, #6b21a8 0%, #1e1b4b 100%)'
          : def.trainerSubtype === 'Tool'
            ? 'linear-gradient(145deg, #0f766e 0%, #042f2e 100%)'
            : 'linear-gradient(145deg, #0369a1 0%, #082f49 100%)'
      : `radial-gradient(circle at 50% 35%, ${palette.primary}66 0%, ${palette.dark} 75%)`;

  return (
    <div
      className={cardClasses}
      data-card-id={cardId}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onMouseEnter={e => {
        if (onHoverEnter) onHoverEnter(cardId, e.currentTarget.getBoundingClientRect(), pokemon);
      }}
      onMouseLeave={() => {
        if (onHoverLeave) onHoverLeave();
      }}
      onContextMenu={e => {
        e.preventDefault();
        if (onZoom) onZoom(cardId, e.currentTarget.getBoundingClientRect(), pokemon);
      }}
    >
      <div className="pf-card-head">
        <span className="pf-card-name">{def.name}</span>
        {def.supertype === 'Pokemon' && (
          <span className="pf-card-hp">{pokemon ? `${remHp}/${effectiveMax}` : `${effectiveMax}`}</span>
        )}
      </div>

      <div className="pf-card-art" style={{ background: artBg }}>
        {artUrl ? (
          <img src={artUrl} alt={def.name} loading="lazy" />
        ) : (
          <svg viewBox="0 0 120 90" width="100%" height="100%" style={{ opacity: 0.92 }}>
            <defs>
              <radialGradient id={`g-${cardId}`} cx="50%" cy="40%" r="60%">
                <stop offset="0%" stopColor={palette.accent} stopOpacity="0.85" />
                <stop offset="100%" stopColor={palette.dark} stopOpacity="0.1" />
              </radialGradient>
            </defs>
            <circle cx="60" cy="45" r="36" fill={`url(#g-${cardId})`} />
            <circle cx="60" cy="45" r="24" fill="none" stroke={palette.accent} strokeWidth="2" strokeOpacity="0.65" />
            <path d="M36 45h48" stroke={palette.accent} strokeWidth="1.5" strokeOpacity="0.45" />
            <circle cx="60" cy="45" r="8" fill={palette.primary} stroke="#fff" strokeWidth="1.5" />
            <text
              x="60"
              y="79"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="9"
              fontWeight="800"
              letterSpacing="1.2"
            >
              {def.supertype === 'Pokemon'
                ? (def.energyType || 'COLORLESS').toUpperCase()
                : def.supertype === 'Trainer'
                  ? (def.trainerSubtype || 'TRAINER').toUpperCase()
                  : (def.provides || 'ENERGY').toUpperCase()}
            </text>
          </svg>
        )}

        {(def.ruleBox === 'ex' || def.ruleBox === 'mega-ex' || def.tags.includes('ace-spec')) && (
          <div className="pf-card-foil" />
        )}

        <div className="pf-card-badges">
          {def.ruleBox === 'mega-ex' && <span className="pf-tag-pill mega">MEGA ex</span>}
          {def.ruleBox === 'ex' && <span className="pf-tag-pill">ex</span>}
          {def.tags.includes('tera') && <span className="pf-tag-pill tera">TERA</span>}
          {def.tags.includes('ace-spec') && <span className="pf-tag-pill ace">ACE</span>}
          {countBadge !== undefined && countBadge > 1 && <span className="pf-tag-pill">×{countBadge}</span>}
        </div>

        {showZoomLens && onZoom && (
          <button
            type="button"
            className="pf-zoom-lens"
            aria-label={`Inspect ${def.name}`}
            onClick={e => {
              e.stopPropagation();
              const cardEl = e.currentTarget.closest('.pf-card');
              const rect = (cardEl || e.currentTarget).getBoundingClientRect();
              onZoom(cardId, rect, pokemon);
            }}
          >
            ⌕
          </button>
        )}
      </div>

      {damage > 0 && <div className="pf-dmg-badge">-{damage}</div>}

      {pokemon && pokemon.conditions.length > 0 && (
        <div className="pf-status-row">
          {pokemon.conditions.map(c => (
            <span key={c} className="pf-status-chip">
              {c.slice(0, 3).toUpperCase()}
            </span>
          ))}
        </div>
      )}

      <div className="pf-card-foot">
        {pokemon && effectiveMax > 0 && (
          <div className="pf-hp-bar-track">
            <div className="pf-hp-bar-fill" style={{ width: `${hpPct}%`, background: hpColor }} />
          </div>
        )}
        {pokemon ? (
          <div className="pf-energy-row">
            {pokemon.energy.slice(0, 6).map(e => {
              const ed = getCard(e.cardId);
              const ep = getTypePalette(ed.provides);
              return (
                <span key={e.uid} className="pf-orb" style={{ background: ep.primary }}>
                  {ed.specialEnergyId === 'neo-upper-energy' ? '★' : ep.symbol}
                </span>
              );
            })}
            {pokemon.energy.length > 6 && <span style={{ fontSize: 9 }}>+{pokemon.energy.length - 6}</span>}
            {pokemon.tool && <span className="pf-tag-pill" style={{ marginLeft: 'auto' }}>TOOL</span>}
          </div>
        ) : def.supertype === 'Pokemon' ? (
          <div className="pf-energy-row" style={{ justifyContent: 'space-between' }}>
            <span style={{ color: '#94a3b8' }}>{def.stage}</span>
            <div style={{ display: 'flex', gap: 2 }}>
              {(def.attacks?.[def.attacks.length - 1]?.cost || []).slice(0, 4).map((sym, i) => {
                const tp = getTypePalette(SYMBOL_TO_TYPE[sym]);
                return (
                  <span key={i} className="pf-orb" style={{ background: tp.primary }}>
                    {sym}
                  </span>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {def.supertype === 'Trainer' ? def.trainerSubtype : def.energySubtype}
          </div>
        )}
      </div>
    </div>
  );
};
