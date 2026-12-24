import React from 'react';
import { SYMBOL_TO_TYPE } from './typeTheme';
import type { EnergySymbol, EnergyType } from '../engine/types';

export interface EnergyIconProps {
  type?: EnergyType | null;
  symbol?: EnergySymbol | null;
  specialId?: string | null;
  zero?: boolean;
  size?: number;
  className?: string;
}

const ORB_COLORS: Record<EnergyType, { hi: string; mid: string; lo: string; glyph: string }> = {
  Grass:     { hi: '#4ade80', mid: '#16a34a', lo: '#064e3b', glyph: '#052e16' },
  Fire:      { hi: '#fb923c', mid: '#ea580c', lo: '#7c2d12', glyph: '#fff7ed' },
  Water:     { hi: '#38bdf8', mid: '#0284c7', lo: '#0c4a6e', glyph: '#f0f9ff' },
  Lightning: { hi: '#fde047', mid: '#eab308', lo: '#713f12', glyph: '#422006' },
  Psychic:   { hi: '#c084fc', mid: '#9333ea', lo: '#4c1d95', glyph: '#faf5ff' },
  Fighting:  { hi: '#f97316', mid: '#c2410c', lo: '#6c2710', glyph: '#fff7ed' },
  Darkness:  { hi: '#6366f1', mid: '#312e81', lo: '#0f172a', glyph: '#e0e7ff' },
  Metal:     { hi: '#cbd5e1', mid: '#64748b', lo: '#1e293b', glyph: '#0f172a' },
  Dragon:    { hi: '#fbbf24', mid: '#b45309', lo: '#451a03', glyph: '#fef9c3' },
  Colorless: { hi: '#f8fafc', mid: '#cbd5e1', lo: '#64748b', glyph: '#1e293b' },
};

function renderGlyph(type: EnergyType, color: string) {
  switch (type) {
    case 'Grass':
      return (
        <path
          d="M12 4.6C8.1 6.7 6.3 10.6 7.5 14.7c.7 2.2 2.5 3.8 4.5 4.2 2-.4 3.8-2 4.5-4.2 1.2-4.1-.6-8-4.5-10.1zm0 2.7v9.4m0-5.4-2.5-1.7m2.5 3.1 2.5-1.7"
          fill={color}
          stroke={color}
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'Fire':
      return (
        <path
          d="M12.6 4.2c.4 2.4-1.3 3.7-1.6 5.2-.2 1.1.5 1.9 1.2 1.9 1.1 0 1.9-1.2 2.1-2.5 1.8 1.5 2.7 3.7 2.4 6-.4 2.7-2.6 4.6-5.2 4.6-2.9 0-5.1-2.1-5.1-5.1 0-3.2 2.6-5.4 3.8-7.4.5-.9.9-1.8 2.4-2.7z"
          fill={color}
        />
      );
    case 'Water':
      return (
        <>
          <path
            d="M12 4.3C9.6 8 7.2 11.1 7.2 14.1a4.8 4.8 0 0 0 9.6 0c0-3-2.4-6.1-4.8-9.8z"
            fill={color}
          />
          <path
            d="M9.7 14.3a2.3 2.3 0 0 0 2.3 2.3"
            fill="none"
            stroke="#0284c7"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      );
    case 'Lightning':
      return <path d="M13.6 4.1 6.9 12.8h4.2l-1.5 7.1 7.5-9.2h-4.3l.8-6.6z" fill={color} />;
    case 'Psychic':
      return (
        <>
          <path
            d="M4.8 12c1.8-3.1 4.4-4.7 7.2-4.7s5.4 1.6 7.2 4.7c-1.8 3.1-4.4 4.7-7.2 4.7S6.6 15.1 4.8 12z"
            fill="none"
            stroke={color}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.7" fill={color} />
        </>
      );
    case 'Fighting':
      return (
        <path
          d="M7.5 10.2V7.8a1.2 1.2 0 0 1 2.4 0v1.6h.5V7a1.2 1.2 0 0 1 2.4 0v2.4h.5V7.7a1.2 1.2 0 0 1 2.4 0v2.6h.3a1.3 1.3 0 0 1 1.3 1.3v2.5c0 2.5-2 4.5-4.6 4.5h-1.6c-2.6 0-4.6-2-4.6-4.5v-2.6a1.3 1.3 0 0 1 1-1.3z"
          fill={color}
        />
      );
    case 'Darkness':
      return (
        <path
          d="M15.4 5.3a6.9 6.9 0 1 0 2.6 12.6 5.6 5.6 0 0 1-7.4-7.4 5.6 5.6 0 0 1 4.8-5.2z"
          fill={color}
        />
      );
    case 'Metal':
      return (
        <path
          d="M12 4.4 18 7.6v5.2c0 3.2-2.6 5.5-6 6.8-3.4-1.3-6-3.6-6-6.8V7.6l6-3.2zm0 2.8-3.5 1.9v3.6c0 1.9 1.4 3.4 3.5 4.3 2.1-.9 3.5-2.4 3.5-4.3V9.1L12 7.2z"
          fill={color}
        />
      );
    case 'Dragon':
      return (
        <path
          d="M6.2 7.4c2.1-.9 4.2-.2 5.8 1.5 1.6-1.7 3.7-2.4 5.8-1.5-1.1 2-1.1 3.7-.3 5.5l-5.5 5.9-5.5-5.9c.8-1.8.8-3.5-.3-5.5zm5.8 3.2-2.5 2.4 2.5 2.7 2.5-2.7-2.5-2.4z"
          fill={color}
        />
      );
    case 'Colorless':
    default:
      return (
        <path
          d="M12 4.4 13.9 9l4.9.5-3.7 3.3 1.1 4.9L12 15.1l-4.2 2.6 1.1-4.9-3.7-3.3 4.9-.5L12 4.4z"
          fill={color}
        />
      );
  }
}

export const EnergyIcon: React.FC<EnergyIconProps> = ({
  type,
  symbol,
  specialId,
  zero,
  size = 16,
  className = '',
}) => {
  if (zero) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={`pf-energy-svg ${className}`}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10.2" fill="#334155" stroke="#cbd5e1" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="5" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeDasharray="3 2" />
      </svg>
    );
  }

  if (specialId === 'neo-upper-energy') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={`pf-energy-svg ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="pf-neo-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ec4899" />
            <stop offset="50%" stopColor="#a855f7" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        <circle cx="12" cy="12" r="10.5" fill="url(#pf-neo-grad)" stroke="#fef08a" strokeWidth="1.6" />
        <ellipse cx="9.2" cy="7.2" rx="4.2" ry="2.2" fill="rgba(255,255,255,0.42)" />
        <path d="M12 4.5 14 9.2l5 .4-3.8 3.2 1.2 4.9-4.4-2.7-4.4 2.7 1.2-4.9L5 9.6l5-.4L12 4.5z" fill="#fff" />
      </svg>
    );
  }

  const resolvedType: EnergyType = type || (symbol ? SYMBOL_TO_TYPE[symbol] : 'Colorless') || 'Colorless';
  const c = ORB_COLORS[resolvedType] || ORB_COLORS.Colorless;
  const gradId = `pf-orb-${resolvedType}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`pf-energy-svg ${className}`}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={gradId} cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor={c.hi} />
          <stop offset="56%" stopColor={c.mid} />
          <stop offset="100%" stopColor={c.lo} />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill={`url(#${gradId})`} stroke="rgba(255,255,255,0.72)" strokeWidth="1.4" />
      <ellipse cx="9.4" cy="7.1" rx="4.5" ry="2.2" fill="rgba(255,255,255,0.34)" />
      {renderGlyph(resolvedType, c.glyph)}
    </svg>
  );
};

export interface StadiumAtmosphere {
  tint: string;
  ringColor: string;
  glow: string;
  accent: string;
}

const STADIUM_THEMES: Record<string, StadiumAtmosphere> = {
  'MEG-117': {
    // Forest of Vitality
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(34, 197, 94, 0.24), rgba(6, 78, 59, 0.12) 60%, transparent 80%)',
    ringColor: 'rgba(74, 222, 128, 0.65)',
    glow: 'rgba(34, 197, 94, 0.4)',
    accent: '#4ade80',
  },
  'SCR-131': {
    // Area Zero Underdepths
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(168, 85, 247, 0.26), rgba(56, 189, 248, 0.14) 55%, transparent 80%)',
    ringColor: 'rgba(192, 132, 252, 0.7)',
    glow: 'rgba(168, 85, 247, 0.45)',
    accent: '#c084fc',
  },
  'DLR-94': {
    // Legendary Pyroduct
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(249, 115, 22, 0.28), rgba(220, 38, 38, 0.14) 55%, transparent 80%)',
    ringColor: 'rgba(251, 146, 60, 0.72)',
    glow: 'rgba(249, 115, 22, 0.48)',
    accent: '#fb923c',
  },
  'DLR-95': {
    // Legendary Pyroduct alt print
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(249, 115, 22, 0.28), rgba(220, 38, 38, 0.14) 55%, transparent 80%)',
    ringColor: 'rgba(251, 146, 60, 0.72)',
    glow: 'rgba(249, 115, 22, 0.48)',
    accent: '#fb923c',
  },
  'PFL-85': {
    // Battle Cage
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(245, 158, 11, 0.22), rgba(120, 53, 15, 0.12) 55%, transparent 80%)',
    ringColor: 'rgba(251, 191, 36, 0.68)',
    glow: 'rgba(245, 158, 11, 0.42)',
    accent: '#fbbf24',
  },
  'MEG-127': {
    // Risky Ruins
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(192, 38, 211, 0.24), rgba(88, 28, 135, 0.15) 55%, transparent 80%)',
    ringColor: 'rgba(232, 121, 249, 0.65)',
    glow: 'rgba(192, 38, 211, 0.42)',
    accent: '#e879f9',
  },
  'SCR-136': {
    // Grand Tree
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(16, 185, 129, 0.24), rgba(234, 179, 8, 0.12) 55%, transparent 80%)',
    ringColor: 'rgba(52, 211, 153, 0.68)',
    glow: 'rgba(16, 185, 129, 0.42)',
    accent: '#34d399',
  },
  'SFA-54': {
    // Academy at Night
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(99, 102, 241, 0.26), rgba(30, 27, 75, 0.2) 55%, transparent 80%)',
    ringColor: 'rgba(129, 140, 248, 0.68)',
    glow: 'rgba(99, 102, 241, 0.45)',
    accent: '#818cf8',
  },
  'SSP-177': {
    // Gravity Mountain
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(234, 88, 12, 0.22), rgba(124, 45, 18, 0.14) 55%, transparent 80%)',
    ringColor: 'rgba(251, 146, 60, 0.64)',
    glow: 'rgba(234, 88, 12, 0.4)',
    accent: '#f97316',
  },
  'TWM-153': {
    // Jamming Tower
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(244, 63, 94, 0.22), rgba(76, 5, 25, 0.15) 55%, transparent 80%)',
    ringColor: 'rgba(251, 113, 133, 0.64)',
    glow: 'rgba(244, 63, 94, 0.4)',
    accent: '#fb7185',
  },
  'DRI-180': {
    // Team Rocket's Watchtower
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(225, 29, 72, 0.22), rgba(30, 41, 59, 0.22) 55%, transparent 80%)',
    ringColor: 'rgba(244, 63, 94, 0.66)',
    glow: 'rgba(225, 29, 72, 0.42)',
    accent: '#f43f5e',
  },
  'JTG-152': {
    // N's Castle
    tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(99, 102, 241, 0.22), rgba(14, 165, 233, 0.14) 55%, transparent 80%)',
    ringColor: 'rgba(129, 140, 248, 0.66)',
    glow: 'rgba(99, 102, 241, 0.4)',
    accent: '#a5b4fc',
  },
};

export function getStadiumAtmosphere(cardId?: string | null): StadiumAtmosphere | null {
  if (!cardId) return null;
  return (
    STADIUM_THEMES[cardId] || {
      tint: 'radial-gradient(ellipse 90% 65% at 50% 50%, rgba(56, 189, 248, 0.2), transparent 75%)',
      ringColor: 'rgba(56, 189, 248, 0.6)',
      glow: 'rgba(56, 189, 248, 0.35)',
      accent: '#38bdf8',
    }
  );
}
