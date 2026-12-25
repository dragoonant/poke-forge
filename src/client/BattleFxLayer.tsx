import React from 'react';
import { getTypePalette } from './typeTheme';
import { EnergyIcon } from './EnergyIcon';
import type { EnergyType, Seat } from '../engine/types';

export interface ActiveFxEvent {
  id: number;
  kind: 'attack' | 'damage' | 'heal' | 'evolve' | 'ko' | 'prize' | 'coin' | 'stadium' | 'trainer' | 'blocked' | 'turn-start';
  text: string;
  subtitle?: string;
  turnNumber?: number;
  energyType?: EnergyType;
  attackerUid?: string;
  targetUid?: string;
  seat?: Seat;
  amount?: number;
  coinHeads?: boolean;
  prizeCount?: number;
}

interface BattleFxLayerProps {
  fx: ActiveFxEvent | null;
  humanSeat: Seat;
}

export const BattleFxLayer: React.FC<BattleFxLayerProps> = ({ fx, humanSeat }) => {
  if (!fx) return null;

  const palette = getTypePalette(fx.energyType || 'Colorless');
  const isOpponentTarget = fx.seat === humanSeat;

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

  return (
    <div className="pf-fx-layer" key={fx.id} aria-live="polite">
      {/* Type-Coded Elemental Burst for Attacks & Direct Damage */}
      {(fx.kind === 'attack' || fx.kind === 'damage') && (
        <div
          className={`pf-fx-burst ${isOpponentTarget ? 'target-top' : 'target-bottom'}`}
          style={
            {
              '--fx-primary': palette.primary,
              '--fx-accent': palette.accent,
              '--fx-glow': palette.glow,
            } as React.CSSProperties
          }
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
        <div className={`pf-fx-burst ${fx.seat === humanSeat ? 'target-bottom' : 'target-top'}`}>
          <div className="pf-fx-heal-pop">+{fx.amount} HP</div>
        </div>
      )}

      {/* Evolution Radiant Light Pillar */}
      {fx.kind === 'evolve' && (
        <div className={`pf-fx-evo-pillar ${fx.seat === humanSeat ? 'bottom' : 'top'}`}>
          <div className="pf-fx-evo-beam" />
          <div className="pf-fx-evo-ring" />
        </div>
      )}

      {/* KO Shatter Burst */}
      {fx.kind === 'ko' && (
        <div className={`pf-fx-ko-burst ${fx.seat === humanSeat ? 'target-top' : 'target-bottom'}`}>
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
        className={`pf-fx-banner ${fx.kind}`}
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
