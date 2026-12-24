import type { EnergySymbol, EnergyType } from '../engine/types';

export interface TypePalette {
  primary: string;
  accent: string;
  dark: string;
  glow: string;
  symbol: EnergySymbol;
  short: string;
}

export const TYPE_THEME: Record<EnergyType, TypePalette> = {
  Grass:     { primary: '#22c55e', accent: '#86efac', dark: '#064e3b', glow: 'rgba(34,197,94,0.45)',  symbol: 'G', short: 'GR' },
  Fire:      { primary: '#f97316', accent: '#fdba74', dark: '#7c2d12', glow: 'rgba(249,115,22,0.5)',  symbol: 'R', short: 'FI' },
  Water:     { primary: '#0ea5e9', accent: '#7dd3fc', dark: '#0c4a6e', glow: 'rgba(14,165,233,0.45)', symbol: 'W', short: 'WA' },
  Lightning: { primary: '#eab308', accent: '#fef08a', dark: '#713f12', glow: 'rgba(234,179,8,0.5)',   symbol: 'L', short: 'LT' },
  Psychic:   { primary: '#a855f7', accent: '#d8b4fe', dark: '#4c1d95', glow: 'rgba(168,85,247,0.45)', symbol: 'P', short: 'PS' },
  Fighting:  { primary: '#ea580c', accent: '#fed7aa', dark: '#6c2710', glow: 'rgba(234,88,12,0.45)',  symbol: 'F', short: 'FT' },
  Darkness:  { primary: '#6366f1', accent: '#c7d2fe', dark: '#1e1b4b', glow: 'rgba(99,102,241,0.45)', symbol: 'D', short: 'DK' },
  Metal:     { primary: '#94a3b8', accent: '#e2e8f0', dark: '#1e293b', glow: 'rgba(148,163,184,0.45)',symbol: 'M', short: 'MT' },
  Dragon:    { primary: '#f59e0b', accent: '#fde68a', dark: '#78350f', glow: 'rgba(245,158,11,0.5)',  symbol: 'N', short: 'DR' },
  Colorless: { primary: '#cbd5e1', accent: '#f8fafc', dark: '#334155', glow: 'rgba(203,213,225,0.4)', symbol: 'C', short: 'CL' },
};

export const SYMBOL_TO_TYPE: Record<EnergySymbol, EnergyType> = {
  G: 'Grass',
  R: 'Fire',
  W: 'Water',
  L: 'Lightning',
  P: 'Psychic',
  F: 'Fighting',
  D: 'Darkness',
  M: 'Metal',
  N: 'Dragon',
  C: 'Colorless',
};

export function getTypePalette(type?: EnergyType | null): TypePalette {
  return TYPE_THEME[type || 'Colorless'] || TYPE_THEME.Colorless;
}
