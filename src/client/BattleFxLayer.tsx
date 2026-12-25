import React, { useLayoutEffect, useRef, useState } from 'react';
import { getCard } from '../data/index';
import { getCardArtUrl } from './artManifest';
import { EnergyIcon } from './EnergyIcon';
import { getTypePalette } from './typeTheme';
import type { EnergyType, GameState, LogEvent, Seat } from '../engine/types';

export type FxKind =
  | 'turn-start'
  | 'trainer'
  | 'stadium'
  | 'play-basic'
  | 'attach-energy'
  | 'attach-tool'
  | 'evolve-telegraph'
  | 'evolve'
  | 'ability'
  | 'attack-telegraph'
  | 'attack'
  | 'damage'
  | 'heal'
  | 'status'
  | 'switch'
  | 'ko'
  | 'prize'
  | 'coin'
  | 'blocked'
  | 'discard';

export interface ActiveFxEvent {
  id: number;
  kind: FxKind;
  text: string;
  subtitle?: string;
  badge?: string;
  effectText?: string;
  cardId?: string;
  turnNumber?: number;
  energyType?: EnergyType;
  sourceUid?: string;
  attackerUid?: string;
  targetUid?: string;
  seat?: Seat;
  amount?: number;
  coinHeads?: boolean;
  prizeCount?: number;
  condition?: string;
  durationMs?: number;
  boardState?: GameState;
  soundEvents?: LogEvent[];
}

interface BattleFxLayerProps {
  fx: ActiveFxEvent | null;
  humanSeat: Seat;
  onSkip?: () => void;
}

interface BoxMetrics {
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

function measurePokemonBox(uid?: string): BoxMetrics | null {
  if (!uid || typeof document === 'undefined') return null;
  const el = document.querySelector(`[data-pokemon-uid="${uid}"]`) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    cx: r.left + r.width / 2,
    cy: r.top + r.height / 2,
  };
}

function measureStadiumBox(): BoxMetrics | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector('.pf-stadium-pedestal') as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    cx: r.left + r.width / 2,
    cy: r.top + r.height / 2,
  };
}

const SPOTLIGHT_KINDS = new Set<FxKind>([
  'trainer',
  'stadium',
  'play-basic',
  'attach-energy',
  'attach-tool',
  'evolve-telegraph',
  'ability',
  'attack-telegraph',
  'switch',
]);

export const BattleFxLayer: React.FC<BattleFxLayerProps> = ({ fx, humanSeat, onSkip }) => {
  const spotlightRef = useRef<HTMLDivElement | null>(null);
  const [targetBox, setTargetBox] = useState<BoxMetrics | null>(null);
  const [sourceBox, setSourceBox] = useState<BoxMetrics | null>(null);
  const [spotlightBox, setSpotlightBox] = useState<BoxMetrics | null>(null);

  useLayoutEffect(() => {
    if (!fx) {
      setTargetBox(null);
      setSourceBox(null);
      setSpotlightBox(null);
      return;
    }

    const measure = () => {
      const tBox =
        fx.kind === 'stadium'
          ? measureStadiumBox()
          : measurePokemonBox(fx.targetUid);
      const sBox = measurePokemonBox(fx.sourceUid || fx.attackerUid);
      setTargetBox(tBox);
      setSourceBox(sBox);

      const spEl = spotlightRef.current;
      if (spEl) {
        const sr = spEl.getBoundingClientRect();
        if (sr.width > 0 && sr.height > 0) {
          setSpotlightBox({
            left: sr.left,
            top: sr.top,
            width: sr.width,
            height: sr.height,
            cx: sr.left + sr.width / 2,
            cy: sr.top + sr.height / 2,
          });
        } else {
          setSpotlightBox(null);
        }
      } else {
        setSpotlightBox(null);
      }
    };

    measure();
    const raf = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(raf);
  }, [fx?.id, fx?.targetUid, fx?.sourceUid, fx?.attackerUid, fx?.kind]);

  if (!fx) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  // Full-width Turn Transition Sweep
  if (fx.kind === 'turn-start') {
    const isMyTurn = fx.seat === humanSeat;
    return (
      <div className="pf-fx-layer" key={fx.id} aria-live="assertive">
        <div
          className={`pf-fx-turn-sweep ${isMyTurn ? 'is-me' : 'is-opp'}`}
          data-testid="turn-start-banner"
        >
          <div className="pf-fx-turn-beam" />
          <div className="pf-fx-turn-card">
            <span className="pf-fx-turn-kicker">
              {fx.turnNumber ? `TURN ${fx.turnNumber}` : 'NEW TURN'}
            </span>
            <strong className="pf-fx-turn-title">{fx.text}</strong>
            {fx.subtitle && <span className="pf-fx-turn-sub">{fx.subtitle}</span>}
          </div>
        </div>
      </div>
    );
  }

  const cardDef = fx.cardId ? getCard(fx.cardId) : null;
  const cardArtUrl = fx.cardId ? getCardArtUrl(fx.cardId) : null;
  const resolvedType: EnergyType =
    fx.energyType ||
    (cardDef?.supertype === 'Pokemon'
      ? cardDef.energyType
      : cardDef?.supertype === 'Energy'
        ? cardDef.provides
        : 'Colorless') ||
    'Colorless';
  const palette = getTypePalette(resolvedType);

  const isOpponentAction = fx.seat !== undefined && fx.seat !== humanSeat;
  const isOpponentTarget = fx.seat === humanSeat;
  const showSpotlight = SPOTLIGHT_KINDS.has(fx.kind) && Boolean(cardDef);

  // Pick spotlight side so it never covers the targeted Pokémon
  const spotlightSide: 'left' | 'right' =
    targetBox && targetBox.cx < vw * 0.45 ? 'right' : 'left';

  // Pick accent color for spotlight & beam
  const beamColor =
    fx.kind === 'attach-tool'
      ? '#2dd4bf'
      : fx.kind === 'ability'
        ? '#fb7185'
        : fx.kind === 'evolve-telegraph' || fx.kind === 'evolve'
          ? '#fde047'
          : fx.kind === 'switch'
            ? '#38bdf8'
            : fx.kind === 'heal'
              ? '#4ade80'
              : fx.kind === 'trainer'
                ? cardDef?.trainerSubtype === 'Supporter'
                  ? '#fb923c'
                  : '#38bdf8'
                : fx.kind === 'stadium'
                  ? '#c084fc'
                  : fx.kind === 'attack-telegraph' || fx.kind === 'attack'
                    ? palette.accent
                    : isOpponentAction
                      ? '#fb7185'
                      : palette.accent;

  // Compute SVG beam origin -> target
  let beamOrigin: { x: number; y: number } | null = null;
  if (targetBox) {
    if (sourceBox && (fx.kind === 'attack-telegraph' || fx.kind === 'attack' || fx.kind === 'switch')) {
      beamOrigin = { x: sourceBox.cx, y: sourceBox.cy };
    } else if (showSpotlight && spotlightBox) {
      beamOrigin = {
        x: spotlightSide === 'left' ? spotlightBox.left + spotlightBox.width : spotlightBox.left,
        y: spotlightBox.cy,
      };
    } else if (sourceBox) {
      beamOrigin = { x: sourceBox.cx, y: sourceBox.cy };
    }
  }

  let beamPath = '';
  if (beamOrigin && targetBox) {
    const dx = targetBox.cx - beamOrigin.x;
    const dy = targetBox.cy - beamOrigin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 18) {
      const mx = (beamOrigin.x + targetBox.cx) / 2;
      const my = (beamOrigin.y + targetBox.cy) / 2;
      const curve = Math.min(48, dist * 0.16);
      const nx = -dy / dist;
      const ny = dx / dist;
      const cpx = mx + nx * curve;
      const cpy = my + ny * curve;
      beamPath = `M ${beamOrigin.x.toFixed(1)} ${beamOrigin.y.toFixed(1)} Q ${cpx.toFixed(1)} ${cpy.toFixed(1)} ${targetBox.cx.toFixed(1)} ${targetBox.cy.toFixed(1)}`;
    }
  }

  const showTargetReticle =
    Boolean(targetBox) &&
    (fx.kind === 'attach-energy' ||
      fx.kind === 'attach-tool' ||
      fx.kind === 'evolve-telegraph' ||
      fx.kind === 'ability' ||
      fx.kind === 'attack-telegraph' ||
      fx.kind === 'switch' ||
      fx.kind === 'play-basic' ||
      fx.kind === 'stadium' ||
      fx.kind === 'damage' ||
      fx.kind === 'heal' ||
      fx.kind === 'status');

  const showSourceReticle =
    Boolean(sourceBox) &&
    sourceBox !== targetBox &&
    (fx.kind === 'attack-telegraph' || fx.kind === 'switch');

  const burstStyle: React.CSSProperties = targetBox
    ? {
        left: targetBox.cx,
        top: targetBox.cy,
        '--fx-primary': palette.primary,
        '--fx-accent': palette.accent,
        '--fx-glow': palette.glow,
      } as React.CSSProperties
    : {
        '--fx-primary': palette.primary,
        '--fx-accent': palette.accent,
        '--fx-glow': palette.glow,
      } as React.CSSProperties;

  const badgeLabel =
    fx.badge ||
    (isOpponentAction ? 'OPPONENT' : 'YOU');

  return (
    <div
      className={`pf-fx-layer ${showSpotlight ? 'has-spotlight' : ''}`}
      key={fx.id}
      aria-live="polite"
    >
      {/* Animated SVG Targeting Beam connecting Spotlight / Source Pokémon -> Target Pokémon */}
      {beamPath && targetBox && (
        <svg
          className="pf-fx-beam-svg"
          viewBox={`0 0 ${vw} ${vh}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          data-testid="fx-target-beam"
        >
          <defs>
            <filter id={`pf-glow-${fx.id}`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <path
            d={beamPath}
            fill="none"
            stroke={beamColor}
            strokeWidth="7"
            strokeLinecap="round"
            opacity="0.38"
            filter={`url(#pf-glow-${fx.id})`}
          />
          <path
            d={beamPath}
            className="pf-fx-beam-flow"
            fill="none"
            stroke={beamColor}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d={beamPath}
            className="pf-fx-beam-core"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle
            cx={targetBox.cx}
            cy={targetBox.cy}
            r="9"
            fill={beamColor}
            opacity="0.88"
            className="pf-fx-beam-tip"
          />
          <circle cx={targetBox.cx} cy={targetBox.cy} r="4" fill="#ffffff" />
        </svg>
      )}

      {/* Source Highlight Ring (for Attackers & Swapping Out Pokémon) */}
      {showSourceReticle && sourceBox && (
        <div
          className="pf-fx-source-ring"
          style={{
            left: sourceBox.left - 5,
            top: sourceBox.top - 5,
            width: sourceBox.width + 10,
            height: sourceBox.height + 10,
            borderColor: isOpponentAction ? '#fb7185' : '#38bdf8',
          }}
        />
      )}

      {/* Pulsing Target Reticle directly over the targeted Pokémon / Stadium */}
      {showTargetReticle && targetBox && (
        <div
          className={`pf-fx-target-reticle kind-${fx.kind}`}
          data-testid="fx-target-reticle"
          style={
            {
              left: targetBox.left - 6,
              top: targetBox.top - 6,
              width: targetBox.width + 12,
              height: targetBox.height + 12,
              '--reticle-color': beamColor,
            } as React.CSSProperties
          }
        >
          <span className="pf-reticle-corner tl" />
          <span className="pf-reticle-corner tr" />
          <span className="pf-reticle-corner bl" />
          <span className="pf-reticle-corner br" />
          <span className="pf-reticle-tag">
            {fx.kind === 'attack-telegraph'
              ? 'TARGET'
              : fx.kind === 'attach-energy'
                ? '+ ENERGY'
                : fx.kind === 'attach-tool'
                  ? '+ TOOL'
                  : fx.kind === 'evolve-telegraph'
                    ? 'EVOLVING'
                    : fx.kind === 'ability'
                      ? 'ABILITY'
                      : fx.kind === 'switch'
                        ? 'SWITCH IN'
                        : fx.kind === 'play-basic'
                          ? 'BENCHED'
                          : fx.kind === 'heal'
                            ? 'HEAL'
                            : fx.kind === 'status'
                              ? (fx.condition || 'STATUS').toUpperCase()
                              : fx.kind === 'stadium'
                                ? 'STADIUM'
                                : 'TARGET'}
          </span>
        </div>
      )}

      {/* Card Spotlight — shows played card artwork, who played it, and its effect before resolving */}
      {showSpotlight && cardDef && (
        <div
          ref={spotlightRef}
          className={`pf-fx-spotlight side-${spotlightSide} ${isOpponentAction ? 'from-opp' : 'from-me'} kind-${fx.kind}`}
          data-testid="card-spotlight"
          style={
            {
              '--spot-color': beamColor,
              '--spot-glow': palette.glow,
            } as React.CSSProperties
          }
          onClick={onSkip}
        >
          <div className="pf-fx-spot-actor">
            <span className="pf-fx-spot-dot" />
            <span>{badgeLabel}</span>
          </div>
          <div
            className="pf-fx-spot-art"
            style={{
              background: `radial-gradient(circle at 50% 35%, ${palette.primary}88 0%, ${palette.dark} 82%)`,
            }}
          >
            {cardArtUrl ? (
              <img src={cardArtUrl} alt={cardDef.name} />
            ) : (
              <div className="pf-fx-spot-art-fallback">
                <EnergyIcon type={resolvedType} size={42} />
              </div>
            )}
            <div className="pf-fx-spot-sheen" />
          </div>
          <div className="pf-fx-spot-body">
            <div className="pf-fx-spot-head">
              {(cardDef.supertype === 'Pokemon' || cardDef.supertype === 'Energy') && (
                <EnergyIcon type={resolvedType} specialId={cardDef.specialEnergyId} size={17} />
              )}
              <div className="pf-fx-spot-titles">
                <div className="pf-fx-spot-name">{cardDef.name}</div>
                <div className="pf-fx-spot-sub">
                  {fx.subtitle ||
                    (cardDef.supertype === 'Trainer'
                      ? `Trainer · ${cardDef.trainerSubtype}`
                      : cardDef.supertype === 'Energy'
                        ? `${cardDef.energySubtype} Energy`
                        : `${cardDef.stage} · ${cardDef.energyType}`)}
                </div>
              </div>
            </div>
            {(fx.effectText || cardDef.summary) && (
              <div className="pf-fx-spot-effect">{fx.effectText || cardDef.summary}</div>
            )}
            {onSkip && <div className="pf-fx-spot-skip">Tap to continue</div>}
          </div>
        </div>
      )}

      {/* Type-Coded Elemental Burst for Attacks & Direct Damage */}
      {(fx.kind === 'attack' || fx.kind === 'damage') && (
        <div
          className={`pf-fx-burst ${targetBox ? 'anchored' : isOpponentTarget ? 'target-top' : 'target-bottom'}`}
          style={burstStyle}
        >
          <div className="pf-fx-shockwave" />
          <div className="pf-fx-shockwave delay" />
          <svg viewBox="0 0 200 200" className="pf-fx-burst-svg" aria-hidden="true">
            <g stroke={palette.accent} strokeWidth="3.5" strokeLinecap="round" fill="none">
              <path d="M100 18 L100 52" />
              <path d="M100 148 L100 182" />
              <path d="M18 100 L52 100" />
              <path d="M148 100 L182 100" />
              <path d="M40 40 L66 66" />
              <path d="M134 134 L160 160" />
              <path d="M160 40 L134 66" />
              <path d="M66 134 L40 160" />
            </g>
            <circle cx="100" cy="100" r="34" fill={palette.primary} opacity="0.45" />
            <circle cx="100" cy="100" r="20" fill="#ffffff" opacity="0.72" />
          </svg>
          {fx.amount && fx.amount > 0 && (
            <div className="pf-fx-dmg-pop">-{fx.amount}</div>
          )}
        </div>
      )}

      {/* Heal Shimmer Pop */}
      {fx.kind === 'heal' && fx.amount && (
        <div
          className={`pf-fx-burst ${targetBox ? 'anchored' : fx.seat === humanSeat ? 'target-bottom' : 'target-top'}`}
          style={targetBox ? { left: targetBox.cx, top: targetBox.cy } : undefined}
        >
          <div className="pf-fx-heal-pop">+{fx.amount} HP</div>
        </div>
      )}

      {/* Status Condition Pop */}
      {fx.kind === 'status' && fx.condition && (
        <div
          className={`pf-fx-burst ${targetBox ? 'anchored' : isOpponentTarget ? 'target-top' : 'target-bottom'}`}
          style={targetBox ? { left: targetBox.cx, top: targetBox.cy } : undefined}
        >
          <div className="pf-fx-status-pop">{fx.condition.toUpperCase()}!</div>
        </div>
      )}

      {/* Evolution Radiant Light Pillar */}
      {fx.kind === 'evolve' && (
        <div
          className={`pf-fx-evo-pillar ${targetBox ? 'anchored' : fx.seat === humanSeat ? 'bottom' : 'top'}`}
          style={targetBox ? { left: targetBox.cx, top: targetBox.cy } : undefined}
        >
          <div className="pf-fx-evo-beam" />
          <div className="pf-fx-evo-ring" />
        </div>
      )}

      {/* KO Shatter Burst */}
      {fx.kind === 'ko' && (
        <div
          className={`pf-fx-ko-burst ${targetBox ? 'anchored' : fx.seat === humanSeat ? 'target-top' : 'target-bottom'}`}
          style={targetBox ? { left: targetBox.cx, top: targetBox.cy } : undefined}
        >
          <div className="pf-fx-ko-flash" />
          <div className="pf-fx-ko-label">KNOCK OUT!</div>
        </div>
      )}

      {/* Animated 3D Spinning Championship Coin */}
      {fx.kind === 'coin' && (
        <div className="pf-fx-coin-stage">
          <div className={`pf-fx-coin ${fx.coinHeads ? 'heads' : 'tails'}`}>
            <div className="pf-fx-coin-face">
              <span className="pf-fx-coin-star">{fx.coinHeads ? '★' : '◆'}</span>
              <span className="pf-fx-coin-word">{fx.coinHeads ? 'HEADS' : 'TAILS'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Flying Golden Prize Card from Left 2x3 Rack */}
      {fx.kind === 'prize' && (
        <div className={`pf-fx-prize-fly ${fx.seat === humanSeat ? 'to-me' : 'to-opp'}`}>
          <div className="pf-fx-prize-card">
            <span className="pf-fx-prize-emblem">★</span>
          </div>
        </div>
      )}

      {/* Sleek Kinetic Callout Ribbon */}
      <div
        className={`pf-fx-banner ${fx.kind} ${isOpponentAction ? 'opp-banner' : ''}`}
        style={
          fx.energyType
            ? ({ '--fx-primary': palette.primary, '--fx-accent': palette.accent } as React.CSSProperties)
            : undefined
        }
      >
        {fx.energyType && <EnergyIcon type={fx.energyType} size={18} />}
        <span>{fx.text}</span>
      </div>
    </div>
  );
};
