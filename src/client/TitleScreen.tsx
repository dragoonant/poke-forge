import React, { useEffect, useRef, useState } from 'react';
import { STADIUM_ART_MANIFEST } from './artManifest';
import { CardFace } from './CardFace';
import { EnergyIcon } from './EnergyIcon';
import { TITLE_VIDEOS } from './titleVideos';
import { RELEASE } from '../release';
import type { ZoomSource } from './CardZoom';
import type { CupState, EnergyType, PokemonInPlay } from '../engine/types';
import type { SaveEnvelope, UserPrefs } from './storage';

const ALL_ENERGY_TYPES: EnergyType[] = [
  'Grass',
  'Fire',
  'Water',
  'Lightning',
  'Psychic',
  'Fighting',
  'Darkness',
  'Metal',
  'Dragon',
  'Colorless',
];

const SHOWCASE_MATCHUPS = [
  { leftCardId: 'TWM-130', rightCardId: 'MEG-77', label: 'Dragapult ex vs Mega Lucario ex' },
  { leftCardId: 'MEG-3', rightCardId: 'DLR-84', label: 'Mega Venusaur ex vs Mega Rayquaza ex' },
  { leftCardId: 'DRI-104', rightCardId: 'TWM-106', label: "Cynthia's Garchomp ex vs Greninja ex" },
];

export interface TitleScreenProps {
  saveInfo: { envelope: SaveEnvelope | null; error: string | null };
  cup: CupState | null;
  customDecksCount: number;
  prefs: UserPrefs;
  confirmDiscardSave: boolean;
  onSetConfirmDiscardSave: (v: boolean) => void;
  onContinueSave: () => void;
  onDiscardSave: () => void;
  onOpenQuickDuel: () => void;
  onOpenCup: () => void;
  onOpenDeckBuilder: () => void;
  onOpenHelp: () => void;
  onToggleAudio: () => void;
  onHoverZoom: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, maxHp?: number, source?: ZoomSource) => void;
  onHoverLeave: () => void;
}

const PokeBallCrest: React.FC<{ size?: number; className?: string }> = ({ size = 22, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <defs>
      <linearGradient id="pf-pb-red" x1="4" y1="2" x2="28" y2="16" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ff4d5a" />
        <stop offset="100%" stopColor="#dc2626" />
      </linearGradient>
      <linearGradient id="pf-pb-white" x1="4" y1="16" x2="28" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="100%" stopColor="#cbd5e1" />
      </linearGradient>
    </defs>
    <path d="M16 2a14 14 0 0 1 13.85 12H2.15A14 14 0 0 1 16 2Z" fill="url(#pf-pb-red)" />
    <path d="M2.15 18h27.7a14 14 0 0 1-27.7 0Z" fill="url(#pf-pb-white)" />
    <rect x="2" y="14" width="28" height="4" fill="#0f172a" />
    <circle cx="16" cy="16" r="14" stroke="#0f172a" strokeWidth="2" />
    <circle cx="16" cy="16" r="5.4" fill="#0f172a" />
    <circle cx="16" cy="16" r="3.4" fill="#ffffff" />
    <circle cx="16" cy="16" r="1.8" fill="#38bdf8" />
  </svg>
);

export const TitleScreen: React.FC<TitleScreenProps> = ({
  saveInfo,
  cup,
  customDecksCount,
  prefs,
  confirmDiscardSave,
  onSetConfirmDiscardSave,
  onContinueSave,
  onDiscardSave,
  onOpenQuickDuel,
  onOpenCup,
  onOpenDeckBuilder,
  onOpenHelp,
  onToggleAudio,
  onHoverZoom,
  onHoverLeave,
}) => {
  const hasVideos = TITLE_VIDEOS.length > 0;
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [readyMap, setReadyMap] = useState<Record<number, boolean>>({});
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  // Rotate featured matchup every 10s when videos are absent, or sync with active video
  useEffect(() => {
    if (hasVideos || paused) return undefined;
    const id = window.setInterval(() => {
      setActiveIdx(cur => (cur + 1) % SHOWCASE_MATCHUPS.length);
    }, 9000);
    return () => window.clearInterval(id);
  }, [hasVideos, paused]);

  // Play active video and pause inactive videos cleanly
  useEffect(() => {
    if (!hasVideos) return;
    videoRefs.current.forEach((v, idx) => {
      if (!v) return;
      if (idx === activeIdx && !paused) {
        if (v.ended || v.currentTime > (v.duration || 10) - 0.25) {
          v.currentTime = 0;
        }
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    });
  }, [activeIdx, paused, hasVideos]);

  // Safety fallback timer so cross-fade still advances if a browser pauses ended events
  useEffect(() => {
    if (!hasVideos || paused || TITLE_VIDEOS.length <= 1) return undefined;
    const id = window.setInterval(() => {
      setActiveIdx(cur => (cur + 1) % TITLE_VIDEOS.length);
    }, 10500);
    return () => window.clearInterval(id);
  }, [hasVideos, paused, activeIdx]);

  const activeMatchup = hasVideos
    ? TITLE_VIDEOS[activeIdx % TITLE_VIDEOS.length]
    : SHOWCASE_MATCHUPS[activeIdx % SHOWCASE_MATCHUPS.length];

  const anyVideoReady = hasVideos && Object.values(readyMap).some(Boolean);

  return (
    <div className="pf-screen pf-title-screen" data-testid="title-screen">
      {/* Full-bleed cross-fading Pokémon battle video layer + stadium fallback */}
      <div className="pf-title-backdrop" aria-hidden="true">
        <div
          className={`pf-title-fallback-bg ${anyVideoReady ? 'dimmed' : ''}`}
          style={{
            backgroundImage: `radial-gradient(ellipse 65% 55% at 18% 35%, rgba(239, 68, 68, 0.32), transparent 65%), radial-gradient(ellipse 65% 55% at 82% 35%, rgba(14, 165, 233, 0.36), transparent 65%), radial-gradient(ellipse 55% 45% at 50% 85%, rgba(250, 204, 21, 0.16), transparent 60%), url("${STADIUM_ART_MANIFEST.default}")`,
          }}
        />
        {hasVideos &&
          TITLE_VIDEOS.map((vid, idx) => (
            <video
              key={vid.id}
              ref={el => {
                videoRefs.current[idx] = el;
              }}
              className={`pf-title-video ${idx === activeIdx ? 'active' : ''} ${readyMap[idx] ? 'loaded' : ''}`}
              src={vid.src}
              muted
              playsInline
              autoPlay={idx === activeIdx}
              preload="auto"
              onLoadedData={() => setReadyMap(prev => (prev[idx] ? prev : { ...prev, [idx]: true }))}
              onEnded={() => {
                if (idx === activeIdx && !paused && TITLE_VIDEOS.length > 1) {
                  setActiveIdx(cur => (cur + 1) % TITLE_VIDEOS.length);
                }
              }}
            />
          ))}
        <div className="pf-title-scrim" />
        <div className="pf-title-stadium-beams" />
      </div>

      <div className="pf-screen-inner pf-title-inner">
        <div className="pf-hero pf-title-hero">
          <div className="pf-title-banner-row">
            {/* Left Featured Holo Card (hover/hold to inspect, Rule 32) */}
            <div className="pf-title-showcase-card left" aria-label={activeMatchup.label}>
              <CardFace
                cardId={activeMatchup.leftCardId}
                compact
                onHoverEnter={(id, r, p, src) => onHoverZoom(id, r, p, undefined, src)}
                onHoverLeave={onHoverLeave}
              />
            </div>

            <div className="pf-title-center-brand">
              <div className="pf-stadium-crest pf-poke-crest">
                <PokeBallCrest size={18} />
                <span>Standard 2026 Championship Arena · 14 Meta Decks · 174 Cards</span>
              </div>

              <div className="pf-logo-lockup">
                <h1 className="pf-title-wordmark pf-poke-wordmark" data-text="POKE FORGE">
                  POKE FORGE
                </h1>
                <div className="pf-logo-meta-row">
                  <div className="pf-logo-tagline">POKÉMON TCG CHAMPIONSHIP SIMULATOR</div>
                  <div className="pf-release-badge" data-testid="release-version-badge">
                    <span className="pf-release-ver">v{RELEASE.version}</span>
                    <span className="pf-release-sep" aria-hidden="true">·</span>
                    <span className="pf-release-title">{RELEASE.title}</span>
                  </div>
                </div>
              </div>

              <div className="pf-energy-strip" aria-hidden="true">
                {ALL_ENERGY_TYPES.map(t => (
                  <span key={t} className="pf-energy-strip-orb">
                    <EnergyIcon type={t} size={18} />
                  </span>
                ))}
              </div>

              <p className="pf-subtitle pf-title-subtitle">
                60-card, 6-Prize Current Standard arena with Mega Evolution ex, Tera, ACE SPEC,
                live tournament decks, Deck Builder, and a 3-round Championship Cup.
              </p>
            </div>

            {/* Right Featured Holo Card */}
            <div className="pf-title-showcase-card right" aria-label={activeMatchup.label}>
              <CardFace
                cardId={activeMatchup.rightCardId}
                compact
                onHoverEnter={(id, r, p, src) => onHoverZoom(id, r, p, undefined, src)}
                onHoverLeave={onHoverLeave}
              />
            </div>
          </div>

          {/* Rule 22: Continue card naming both sides, turn, whose turn, prizes, and saved time */}
          {saveInfo.envelope && (
            <div className="pf-continue-card pf-title-continue" data-testid="continue-card">
              <div className="pf-continue-info">
                <h3>
                  Continue Match: {saveInfo.envelope.state.config.deckNames[0]} vs{' '}
                  {saveInfo.envelope.state.config.deckNames[1]}
                </h3>
                <div className="pf-continue-meta">
                  Turn {saveInfo.envelope.state.turn} ·{' '}
                  {saveInfo.envelope.state.activeSeat === 0 ? 'Your turn' : "Opponent's turn"} · Prizes:{' '}
                  {saveInfo.envelope.state.players[0].prizes.filter(Boolean).length}–
                  {saveInfo.envelope.state.players[1].prizes.filter(Boolean).length} · Saved{' '}
                  {new Date(saveInfo.envelope.savedAt).toLocaleString()}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="pf-btn pf-btn-primary" data-testid="continue-btn" onClick={onContinueSave}>
                  Continue Match
                </button>
                {confirmDiscardSave ? (
                  <>
                    <button type="button" className="pf-btn pf-btn-danger pf-btn-sm" onClick={onDiscardSave}>
                      Confirm Discard
                    </button>
                    <button type="button" className="pf-btn pf-btn-sm" onClick={() => onSetConfirmDiscardSave(false)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" className="pf-btn pf-btn-sm" onClick={() => onSetConfirmDiscardSave(true)}>
                    Discard Save
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Rule 22: Never silent on corrupt save */}
          {saveInfo.error && (
            <div className="pf-continue-card pf-title-continue" style={{ borderColor: '#f43f5e' }} data-testid="corrupt-save-notice">
              <div className="pf-continue-info">
                <h3 style={{ color: '#fda4af' }}>Saved Match Could Not Be Loaded</h3>
                <div className="pf-continue-meta">{saveInfo.error}</div>
              </div>
              <button type="button" className="pf-btn pf-btn-danger pf-btn-sm" onClick={onDiscardSave}>
                Discard Corrupt Save
              </button>
            </div>
          )}

          <div className="pf-mode-grid pf-title-mode-grid">
            <div className="pf-mode-card pf-mode-fire">
              <div className="pf-mode-card-head">
                <EnergyIcon type="Fire" size={22} />
                <h3>Quick Duel</h3>
              </div>
              <p>
                Pick from 14 live Standard tournament archetypes or custom builds and battle Easy, Normal, or Hard AI.
              </p>
              <button type="button" className="pf-btn pf-btn-crimson" data-testid="open-quick-duel" onClick={onOpenQuickDuel}>
                Play Quick Duel
              </button>
            </div>

            <div className="pf-mode-card pf-mode-lightning">
              <div className="pf-mode-card-head">
                <EnergyIcon type="Lightning" size={22} />
                <h3>Championship Cup</h3>
              </div>
              <p>
                Enter a 3-round Stadium bracket (Quarterfinal → Semifinal → Final) with persistent tournament progress.
              </p>
              <button type="button" className="pf-btn pf-btn-gold" data-testid="open-cup" onClick={onOpenCup}>
                {cup && cup.status === 'active' ? `Resume Cup (Round ${cup.currentRound + 1}/3)` : 'Enter Cup Bracket'}
              </button>
            </div>

            <div className="pf-mode-card pf-mode-water">
              <div className="pf-mode-card-head">
                <EnergyIcon type="Water" size={22} />
                <h3>Deck Builder</h3>
              </div>
              <p>
                Browse all 174 Standard cards, remix any meta list, enforce 60-card &amp; ACE SPEC rules, and save decks.
              </p>
              <button type="button" className="pf-btn pf-btn-primary" data-testid="open-deck-builder" onClick={onOpenDeckBuilder}>
                Deck Builder ({customDecksCount})
              </button>
            </div>

            <div className="pf-mode-card pf-mode-psychic">
              <div className="pf-mode-card-head">
                <EnergyIcon type="Psychic" size={22} />
                <h3>Rules &amp; Audio</h3>
              </div>
              <p>
                Review Current Standard rules, drag/zoom controls, or tune stadium music &amp; ElevenLabs sound effects.
              </p>
              <div className="pf-mode-card-actions">
                <button type="button" className="pf-btn pf-btn-sm" onClick={onOpenHelp}>How to Play</button>
                <button type="button" className="pf-btn pf-btn-sm" onClick={onToggleAudio}>
                  Audio: {prefs.sfxEnabled ? 'On' : 'Muted'}
                </button>
              </div>
            </div>
          </div>

          <div className="pf-title-bottom-bar">
            <div className="pf-footer-notice">
              Unofficial, non-commercial fan project by <strong>evilgouki</strong>. Not affiliated with or endorsed by
              The Pokémon Company, Nintendo, Creatures Inc., or GAME FREAK inc. All card text summaries, UI, audio, and
              artwork are original fan-created or AI-generated assets.
            </div>

            {hasVideos && (
              <div className="pf-video-switcher" data-testid="title-video-switcher">
                <span className="pf-video-live-dot" />
                <span className="pf-video-label">{activeMatchup.label}</span>
                <div className="pf-video-dots">
                  {TITLE_VIDEOS.map((v, idx) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`pf-video-dot-btn ${idx === activeIdx ? 'active' : ''}`}
                      aria-label={`Play arena clip ${idx + 1}: ${v.label}`}
                      onClick={() => {
                        setActiveIdx(idx);
                        setPaused(false);
                      }}
                    >
                      {idx + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="pf-video-dot-btn"
                    aria-label={paused ? 'Resume background video' : 'Pause background video'}
                    onClick={() => setPaused(p => !p)}
                  >
                    {paused ? '▶' : '❚❚'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
