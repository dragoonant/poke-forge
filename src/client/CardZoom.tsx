import React from 'react';
import { getCard } from '../data/index';
import { getCardArtUrl } from './artManifest';
import { EnergyIcon } from './EnergyIcon';
import { getTypePalette } from './typeTheme';
import type { PokemonInPlay } from '../engine/types';

export type ZoomSource = 'hover' | 'touch-hold';

export interface ZoomState {
  cardId: string;
  rect: DOMRect;
  pointerX?: number;
  pointerY?: number;
  pokemon?: PokemonInPlay;
  maxHp?: number;
  source?: ZoomSource;
}

let lastZoomPointer: { x: number; y: number; ts: number } | null = null;
export function recordZoomPointer(x: number, y: number): void {
  lastZoomPointer = { x, y, ts: Date.now() };
}

interface CardZoomProps {
  zoom: ZoomState | null;
}

/**
 * Rule 32: Enlarges card IN PLACE right where it sits (clamped to viewport,
 * hand cards grow upward), never pinned to a fixed side panel.
 * On touch tap-and-hold, offsets away from the held card when space permits
 * so the player's finger does not obscure the card text.
 */
export const CardZoom: React.FC<CardZoomProps> = ({ zoom }) => {
  if (!zoom) return null;
  const def = getCard(zoom.cardId);
  const artUrl = getCardArtUrl(zoom.cardId);
  const resolvedType =
    def.supertype === 'Pokemon' ? def.energyType : def.supertype === 'Energy' ? def.provides : 'Colorless';
  const palette = getTypePalette(resolvedType);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
  const W = Math.min(290, vw - 20);
  const estH = Math.min(398, vh - 20);

  // Rule 43: ALWAYS place zoomed card AWAY from the mouse cursor or finger so pointer NEVER blocks card text!
  const recentPtr = lastZoomPointer && Date.now() - lastZoomPointer.ts < 2000 ? lastZoomPointer : null;
  const px = zoom.pointerX ?? recentPtr?.x ?? (zoom.rect.left + zoom.rect.width / 2);
  const py = zoom.pointerY ?? recentPtr?.y ?? (zoom.rect.top + zoom.rect.height / 2);
  const pad = 10;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  let left = pad;
  let top = pad;

  if (zoom.source === 'touch-hold') {
    const aboveTop = Math.min(zoom.rect.top, py - 42) - estH - 14;
    const belowTop = Math.max(zoom.rect.bottom, py + 48) + 14;
    if (aboveTop >= pad) {
      top = aboveTop;
      left = clamp(zoom.rect.left + zoom.rect.width / 2 - W / 2, pad, vw - W - pad);
    } else if (belowTop + estH + pad <= vh) {
      top = belowTop;
      left = clamp(zoom.rect.left + zoom.rect.width / 2 - W / 2, pad, vw - W - pad);
    } else {
      left = px < vw / 2 ? vw - W - pad : pad;
      top = clamp(vh / 2 - estH / 2, pad, vh - estH - pad);
    }
  } else {
    const gutter = 22;
    const rightLeft = Math.max(zoom.rect.right + gutter, px + 26);
    const leftLeft = Math.min(zoom.rect.left - gutter, px - 26) - W;
    const aboveTop = Math.min(zoom.rect.top - 16, py - 26) - estH;
    const belowTop = Math.max(zoom.rect.bottom + 16, py + 26);
    const centeredTop = clamp(zoom.rect.top + zoom.rect.height / 2 - estH / 2, pad, vh - estH - pad);

    if (zoom.rect.top > vh * 0.65 && aboveTop >= pad) {
      top = aboveTop;
      left = clamp(zoom.rect.left + zoom.rect.width / 2 - W / 2, pad, vw - W - pad);
    } else if (px < vw / 2 && rightLeft + W + pad <= vw) {
      left = rightLeft;
      top = centeredTop;
    } else if (px >= vw / 2 && leftLeft >= pad) {
      left = leftLeft;
      top = centeredTop;
    } else if (rightLeft + W + pad <= vw) {
      left = rightLeft;
      top = centeredTop;
    } else if (leftLeft >= pad) {
      left = leftLeft;
      top = centeredTop;
    } else if (aboveTop >= pad) {
      top = aboveTop;
      left = clamp(zoom.rect.left + zoom.rect.width / 2 - W / 2, pad, vw - W - pad);
    } else if (belowTop + estH + pad <= vh) {
      top = belowTop;
      left = clamp(zoom.rect.left + zoom.rect.width / 2 - W / 2, pad, vw - W - pad);
    } else {
      left = px < vw / 2 ? vw - W - pad : pad;
      top = py < vh / 2 ? vh - estH - pad : pad;
    }
  }

  left = clamp(left, pad, Math.max(pad, vw - W - pad));
  top = clamp(top, pad, Math.max(pad, vh - estH - pad));

  // Hard Rule 43 guarantee: never let pointer fall inside zoom box when viewport has room on opposite side
  if (px >= left - 8 && px <= left + W + 8 && py >= top - 8 && py <= top + estH + 8) {
    left = vw - W - pad - px > px - pad ? Math.max(pad, vw - W - pad) : pad;
    if (px >= left - 8 && px <= left + W + 8 && py >= top - 8 && py <= top + estH + 8) {
      top = py < vh / 2 ? Math.max(pad, vh - estH - pad) : pad;
    }
  }

  return (
    <div
      className="pf-zoom-layer"
      style={
        {
          left,
          top,
          borderColor: palette.primary,
          boxShadow: `0 22px 60px rgba(0,0,0,0.82), 0 0 32px ${palette.glow}`,
        } as React.CSSProperties
      }
      data-testid="card-zoom"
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
            }}
          >
            <EnergyIcon type={resolvedType} size={48} />
          </div>
        )}
      </div>

      <div className="pf-zoom-body">
        <div className="pf-zoom-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {(def.supertype === 'Pokemon' || def.supertype === 'Energy') && (
              <EnergyIcon type={resolvedType} specialId={def.specialEnergyId} size={20} />
            )}
            <div>
              <div className="pf-zoom-title">{def.name}</div>
              <div className="pf-zoom-sub">
                {def.supertype === 'Pokemon'
                  ? `${def.stage}${def.evolvesFrom ? ` · from ${def.evolvesFrom}` : ''} · ${def.energyType}`
                  : def.supertype === 'Trainer'
                    ? `Trainer · ${def.trainerSubtype}`
                    : `${def.energySubtype} Energy`}
                {def.ruleBox === 'mega-ex' ? ' · 3 Prizes' : def.ruleBox === 'ex' ? ' · 2 Prizes' : ''}
              </div>
            </div>
          </div>
          {def.supertype === 'Pokemon' && (
            <div style={{ fontWeight: 900, color: '#fde047', fontSize: 15, whiteSpace: 'nowrap' }}>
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
                <span style={{ color: '#fb7185', fontWeight: 800 }}>✦ Ability — {ab.name}: </span>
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
                      <EnergyIcon zero size={16} />
                    ) : (
                      atk.cost.map((sym, i) => <EnergyIcon key={i} symbol={sym} size={16} />)
                    )}
                    <span>{atk.name}</span>
                  </span>
                  <span style={{ color: '#38bdf8', fontWeight: 900 }}>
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
          <div className="pf-zoom-meta-row">
            <span className="pf-zoom-meta-item">
              <span>Weak:</span>
              {def.weakness ? (
                <>
                  <EnergyIcon type={def.weakness} size={13} />
                  <span>×2</span>
                </>
              ) : (
                <span>—</span>
              )}
            </span>
            <span className="pf-zoom-meta-item">
              <span>Res:</span>
              {def.resistance ? (
                <>
                  <EnergyIcon type={def.resistance} size={13} />
                  <span>-30</span>
                </>
              ) : (
                <span>—</span>
              )}
            </span>
            <span className="pf-zoom-meta-item">
              <span>Retreat:</span>
              {def.retreatCost ? (
                Array.from({ length: Math.min(def.retreatCost, 4) }, (_, i) => (
                  <EnergyIcon key={i} type="Colorless" size={12} />
                ))
              ) : (
                <span>Free</span>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
