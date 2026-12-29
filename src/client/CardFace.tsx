import React, { useEffect, useRef } from 'react';
import { getCard } from '../data/index';
import { getCardArtUrl } from './artManifest';
import { recordZoomPointer, type ZoomSource } from './CardZoom';
import { EnergyIcon } from './EnergyIcon';
import { getTypePalette } from './typeTheme';
import type { PokemonInPlay } from '../engine/types';

export type CardAnimState = 'lunge-up' | 'lunge-down' | 'hit' | 'evolve' | 'ko' | 'targeted' | 'source' | 'enter' | null;

const TOUCH_HOLD_MS = 380;
const TOUCH_MOVE_CANCEL_PX = 10;

export interface CardFaceProps {
  cardId: string;
  pokemon?: PokemonInPlay;
  maxHp?: number;
  playable?: boolean;
  dimmed?: boolean;
  countBadge?: number;
  compact?: boolean;
  animState?: CardAnimState;
  abilityBadge?: { name: string; onUse: () => void } | null;
  disableZoom?: boolean;
  onHoverEnter?: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, source?: ZoomSource) => void;
  onHoverLeave?: () => void;
  onClick?: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}

const CONDITION_META: Record<string, { label: string; cls: string; glyph: string }> = {
  Poisoned:  { label: 'PSN', cls: 'poison', glyph: '☠' },
  Burned:    { label: 'BRN', cls: 'burn', glyph: '🔥' },
  Asleep:    { label: 'SLP', cls: 'asleep', glyph: 'Z' },
  Paralyzed: { label: 'PAR', cls: 'paralyzed', glyph: '⚡' },
  Confused:  { label: 'CNF', cls: 'confused', glyph: '★' },
};

export const CardFace: React.FC<CardFaceProps> = ({
  cardId,
  pokemon,
  maxHp,
  playable,
  dimmed,
  countBadge,
  compact,
  animState,
  abilityBadge,
  disableZoom,
  onHoverEnter,
  onHoverLeave,
  onClick,
  onPointerDown,
}) => {
  const holdTimerRef = useRef<number | null>(null);
  const holdActiveRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const onHoverLeaveRef = useRef(onHoverLeave);
  onHoverLeaveRef.current = onHoverLeave;

  const cancelTouchHold = (dismissZoom: boolean) => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    if (dismissZoom && holdActiveRef.current) {
      holdActiveRef.current = false;
      onHoverLeaveRef.current?.();
    } else {
      holdActiveRef.current = false;
    }
  };

  useEffect(() => {
    return () => {
      cancelTouchHold(true);
    };
  }, []);

  const def = getCard(cardId);
  const artUrl = getCardArtUrl(cardId);
  const resolvedType =
    def.supertype === 'Pokemon'
      ? def.energyType
      : def.supertype === 'Energy'
        ? def.provides
        : 'Colorless';
  const palette = getTypePalette(resolvedType);

  const effectiveMax = maxHp ?? def.hp ?? 0;
  const damage = pokemon?.damage ?? 0;
  const remHp = Math.max(0, effectiveMax - damage);
  const hpPct = effectiveMax > 0 ? Math.max(0, Math.min(100, (remHp / effectiveMax) * 100)) : 100;
  const hpColor = hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#eab308' : '#f43f5e';

  const cardClasses = [
    'pf-card',
    playable ? 'playable' : '',
    dimmed ? 'dimmed' : '',
    compact ? 'compact' : '',
    def.ruleBox === 'ex' ? 'ex-card' : '',
    def.ruleBox === 'mega-ex' ? 'mega-card' : '',
    def.tags.includes('tera') ? 'tera-card' : '',
    def.tags.includes('ace-spec') ? 'ace-card' : '',
    def.supertype === 'Trainer' ? `trainer-${(def.trainerSubtype || 'item').toLowerCase()}` : '',
    animState ? `pf-anim-${animState}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const artBg =
    def.supertype === 'Trainer'
      ? def.trainerSubtype === 'Supporter'
        ? 'linear-gradient(145deg, #c2410c 0%, #431407 100%)'
        : def.trainerSubtype === 'Stadium'
          ? 'linear-gradient(145deg, #7e22ce 0%, #1e1b4b 100%)'
          : def.trainerSubtype === 'Tool'
            ? 'linear-gradient(145deg, #0f766e 0%, #042f2e 100%)'
            : 'linear-gradient(145deg, #0284c7 0%, #082f49 100%)'
      : `radial-gradient(circle at 50% 35%, ${palette.primary}66 0%, ${palette.dark} 78%)`;

  return (
    <div
      className={cardClasses}
      style={{ '--card-type-color': palette.primary, '--card-type-glow': palette.glow } as React.CSSProperties}
      data-card-id={cardId}
      onClick={e => {
        if (performance.now() < suppressClickUntilRef.current) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      onPointerDown={e => {
        onPointerDown?.(e);
        if (e.pointerType !== 'mouse' && onHoverEnter && !disableZoom) {
          cancelTouchHold(true);
          const pointerId = e.pointerId;
          const startX = e.clientX;
          const startY = e.clientY;
          const targetEl = e.currentTarget;

          const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) >= TOUCH_MOVE_CANCEL_PX) {
              cancelTouchHold(true);
            }
          };

          const onEnd = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (holdActiveRef.current) {
              suppressClickUntilRef.current = performance.now() + 450;
            }
            cancelTouchHold(true);
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onEnd);
          window.addEventListener('pointercancel', onEnd);
          cleanupListenersRef.current = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
          };

          holdTimerRef.current = window.setTimeout(() => {
            holdTimerRef.current = null;
            holdActiveRef.current = true;
            recordZoomPointer(startX, startY);
            onHoverEnter(cardId, targetEl.getBoundingClientRect(), pokemon, 'touch-hold');
          }, TOUCH_HOLD_MS);
        }
      }}
      onPointerEnter={e => {
        if (e.pointerType === 'mouse' && onHoverEnter && !disableZoom) {
          recordZoomPointer(e.clientX, e.clientY);
          onHoverEnter(cardId, e.currentTarget.getBoundingClientRect(), pokemon, 'hover');
        }
      }}
      onPointerLeave={e => {
        if (e.pointerType === 'mouse' && onHoverLeave) {
          onHoverLeave();
        }
      }}
      onContextMenu={e => {
        e.preventDefault();
      }}
    >
      {/* Type-tinted top frame bar */}
      <div className="pf-card-head">
        <span className="pf-card-name-wrap">
          {def.supertype === 'Pokemon' && <EnergyIcon type={def.energyType} size={13} />}
          {def.supertype === 'Energy' && (
            <EnergyIcon type={def.provides} specialId={def.specialEnergyId} size={13} />
          )}
          <span className="pf-card-name">{def.name}</span>
        </span>
        {def.supertype === 'Pokemon' && (
          <span className="pf-card-hp">
            {pokemon ? (
              <>
                <span className="pf-hp-num">{remHp}</span>
                <span className="pf-hp-max">/{effectiveMax}</span>
              </>
            ) : (
              <span className="pf-hp-num">{effectiveMax}</span>
            )}
          </span>
        )}
      </div>

      {/* Main Card Artwork Frame */}
      <div className="pf-card-art" style={{ background: artBg }}>
        {artUrl ? (
          <img src={artUrl} alt={def.name} loading="lazy" />
        ) : (
          <div className="pf-card-art-fallback">
            <EnergyIcon type={resolvedType} size={32} />
          </div>
        )}

        {(def.ruleBox === 'ex' || def.ruleBox === 'mega-ex' || def.tags.includes('ace-spec') || def.tags.includes('tera')) && (
          <div className="pf-card-foil" />
        )}

        {/* Rule Box / Count Badges */}
        <div className="pf-card-badges">
          {def.ruleBox === 'mega-ex' && <span className="pf-tag-pill mega">MEGA ex</span>}
          {def.ruleBox === 'ex' && <span className="pf-tag-pill ex">ex</span>}
          {def.tags.includes('tera') && <span className="pf-tag-pill tera">TERA</span>}
          {def.tags.includes('ace-spec') && <span className="pf-tag-pill ace">ACE</span>}
          {countBadge !== undefined && countBadge > 1 && <span className="pf-tag-pill">×{countBadge}</span>}
        </div>

        {/* Attached Tool Side Ribbon */}
        {pokemon?.tool && (
          <div className="pf-tool-ribbon">
            <span>⚙ {getCard(pokemon.tool.cardId).name}</span>
          </div>
        )}

        {/* In-Play Ability Quick-Trigger Pill */}
        {abilityBadge && (
          <button
            type="button"
            className="pf-ability-pill"
            onClick={e => {
              e.stopPropagation();
              abilityBadge.onUse();
            }}
          >
            ✦ {abilityBadge.name}
          </button>
        )}

        {/* Animated Special Condition Visual Aura */}
        {pokemon && pokemon.conditions.length > 0 && (
          <div className="pf-cond-aura-layer">
            {pokemon.conditions.map(c => {
              const meta = CONDITION_META[c] || { label: c.slice(0, 3).toUpperCase(), cls: 'poison', glyph: '●' };
              return (
                <span key={c} className={`pf-status-chip ${meta.cls}`}>
                  <span>{meta.glyph}</span>
                  <span>{meta.label}</span>
                </span>
              );
            })}
          </div>
        )}

      </div>

      {/* Sculpted Crimson Acrylic Damage Counter Chip */}
      {damage > 0 && (
        <div className="pf-dmg-chip">
          <span className="pf-dmg-chip-val">{damage}</span>
        </div>
      )}

      {/* Card Footer: HP Bar + PTCGO Attached Energy Stack / Attack Cost Preview */}
      <div className="pf-card-foot">
        {pokemon && effectiveMax > 0 && (
          <div className="pf-hp-bar-track">
            <div className="pf-hp-bar-fill" style={{ width: `${hpPct}%`, background: hpColor }} />
          </div>
        )}
        {pokemon ? (
          <div className="pf-energy-row">
            {pokemon.energy.slice(0, 7).map(e => {
              const ed = getCard(e.cardId);
              return (
                <EnergyIcon
                  key={e.uid}
                  type={ed.provides}
                  specialId={ed.specialEnergyId}
                  size={15}
                  className="pf-attached-orb"
                />
              );
            })}
            {pokemon.energy.length > 7 && (
              <span className="pf-energy-extra">+{pokemon.energy.length - 7}</span>
            )}
            {pokemon.energy.length === 0 && (
              <span className="pf-stage-hint">{def.stage}</span>
            )}
          </div>
        ) : def.supertype === 'Pokemon' ? (
          <div className="pf-energy-row" style={{ justifyContent: 'space-between' }}>
            <span className="pf-stage-hint">{def.stage}</span>
            <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
              {(def.attacks?.[def.attacks.length - 1]?.cost || []).slice(0, 4).map((sym, i) => (
                <EnergyIcon key={i} symbol={sym} size={13} />
              ))}
            </div>
          </div>
        ) : (
          <div className="pf-trainer-sub-label">
            {def.supertype === 'Trainer' ? def.trainerSubtype : `${def.energySubtype} Energy`}
          </div>
        )}
      </div>
    </div>
  );
};
