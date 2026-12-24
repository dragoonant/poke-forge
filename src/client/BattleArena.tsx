import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DECKS_BY_ID, getCard } from '../data/index';
import { legalActions, makeTrace, query, view } from '../engine/index';
import { getCardArtUrl, STADIUM_ART_MANIFEST } from './artManifest';
import { BattleFxLayer, type ActiveFxEvent } from './BattleFxLayer';
import { CardFace, type CardAnimState } from './CardFace';
import { EnergyIcon, getStadiumAtmosphere } from './EnergyIcon';
import { PendingModal } from './PendingModal';
import { getTypePalette } from './typeTheme';
import type { GameState, LogEvent, PlayerAction, PokemonInPlay, Seat } from '../engine/types';
import type { UserPrefs } from './storage';

interface BattleArenaProps {
  state: GameState;
  humanSeat: Seat;
  aiBusy: boolean;
  activeFx: ActiveFxEvent | null;
  prefs: UserPrefs;
  autoPlay: boolean;
  storageError: string | null;
  onAction: (action: PlayerAction) => void;
  onUpdatePrefs: (patch: Partial<UserPrefs>) => void;
  onExitToMenu: () => void;
  onMatchFinishAction: () => void;
  onOpenHelp: () => void;
  onHoverZoom: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, maxHp?: number) => void;
  onHoverLeave: () => void;
  onPinnedZoom: (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, maxHp?: number) => void;
}

interface DragState {
  cardUid: string;
  cardId: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  pointerType: string;
}

function getDeckFeaturedArt(deckId: string): string | null {
  const d = DECKS_BY_ID[deckId];
  if (!d) return null;
  return getCardArtUrl(d.featuredCardId);
}

export const BattleArena: React.FC<BattleArenaProps> = ({
  state,
  humanSeat,
  aiBusy,
  activeFx,
  prefs,
  autoPlay,
  storageError,
  onAction,
  onUpdatePrefs,
  onExitToMenu,
  onMatchFinishAction,
  onOpenHelp,
  onHoverZoom,
  onHoverLeave,
  onPinnedZoom,
}) => {
  const pv = useMemo(() => view(state, humanSeat), [state, humanSeat]);
  const myActions = useMemo(() => legalActions(state, humanSeat), [state, humanSeat]);

  const [armedCardUid, setArmedCardUid] = useState<string | null>(null);
  const [retreatArmed, setRetreatArmed] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [pileModal, setPileModal] = useState<{ title: string; subtitle: string; cardIds: string[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const holdTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(0);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(cur => (cur === msg ? null : cur)), 2400);
  };

  useEffect(() => {
    setArmedCardUid(null);
    setRetreatArmed(false);
  }, [state.turn, state.activeSeat, state.pending?.kind, state.log.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'l' || e.key === 'L') setLogOpen(o => !o);
      if (e.key === 'Escape') {
        setArmedCardUid(null);
        setRetreatArmed(false);
        setPileModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const inputLocked = aiBusy || activeFx !== null || autoPlay || state.winner !== null;
  const isMyMain = !inputLocked && state.phase === 'main' && state.activeSeat === humanSeat && state.pending === null;

  // Detect if Hearthstone-style End Turn should glow emerald ("Job's Done!" — no non-pass actions left)
  const hasNonPassAction = useMemo(
    () => isMyMain && myActions.some(a => a.type !== 'PASS_TURN'),
    [isMyMain, myActions]
  );

  // Map playable card UIDs directly from `legalActions` (Rule 31)
  const playableHandUids = useMemo(() => {
    const s = new Set<string>();
    for (const a of myActions) {
      if ('cardUid' in a && a.cardUid) s.add(a.cardUid);
      if (a.type === 'USE_ABILITY' && a.fromHandCardUid) s.add(a.fromHandCardUid);
    }
    return s;
  }, [myActions]);

  const activeHandUid = drag?.active ? drag.cardUid : armedCardUid;
  const targetableMyPokemonUids = useMemo(() => {
    const set = new Set<string>();
    if (retreatArmed) {
      for (const a of myActions) {
        if (a.type === 'RETREAT') set.add(a.benchUid);
      }
      return set;
    }
    if (!activeHandUid) return set;
    for (const a of myActions) {
      if ((a.type === 'EVOLVE_POKEMON' || a.type === 'ATTACH_ENERGY' || a.type === 'ATTACH_TOOL') && a.cardUid === activeHandUid) {
        set.add(a.targetUid);
      }
    }
    return set;
  }, [activeHandUid, myActions, retreatArmed]);

  const canDropToBenchSlot = useMemo(() => {
    if (!activeHandUid) return false;
    return myActions.some(
      a =>
        (a.type === 'PLAY_BASIC' && a.cardUid === activeHandUid) ||
        (a.type === 'USE_ABILITY' && a.fromHandCardUid === activeHandUid)
    );
  }, [activeHandUid, myActions]);

  const isBoardPlayableCard = (cardUid: string): boolean => {
    return myActions.some(
      a => (a.type === 'PLAY_ITEM' || a.type === 'PLAY_SUPPORTER' || a.type === 'PLAY_STADIUM') && a.cardUid === cardUid
    );
  };

  // Drag listeners (Rule 31: distance 6px mouse / 10px touch, never time!)
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const dist = Math.hypot(dx, dy);
      const thresh = drag.pointerType === 'touch' ? 10 : 6;
      if (!drag.active && dist >= thresh) {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        onHoverLeave();
        setDrag(prev => (prev ? { ...prev, active: true, x: e.clientX, y: e.clientY } : null));
      } else if (drag.active) {
        setDrag(prev => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
      }
    };

    const onUp = (e: PointerEvent) => {
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (drag.active) {
        suppressNextClickRef.current = performance.now();
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const inHand = Boolean(el?.closest('.pf-player-bar'));
        if (!inHand) {
          const monSlot = el?.closest('[data-pokemon-uid]') as HTMLElement | null;
          const benchSlot = el?.closest('[data-bench-slot]') as HTMLElement | null;
          const uid = drag.cardUid;

          if (monSlot) {
            const targetUid = monSlot.dataset.pokemonUid!;
            const match = myActions.find(
              a =>
                (a.type === 'EVOLVE_POKEMON' || a.type === 'ATTACH_ENERGY' || a.type === 'ATTACH_TOOL') &&
                a.cardUid === uid &&
                a.targetUid === targetUid
            );
            if (match) {
              onAction(match);
              setDrag(null);
              return;
            }
          }
          if (benchSlot) {
            const slotIndex = Number(benchSlot.dataset.benchSlot);
            const basicAct = myActions.find(a => a.type === 'PLAY_BASIC' && a.cardUid === uid);
            if (basicAct && basicAct.type === 'PLAY_BASIC') {
              onAction({ ...basicAct, slotIndex });
              setDrag(null);
              return;
            }
            const diveAct = myActions.find(a => a.type === 'USE_ABILITY' && a.fromHandCardUid === uid);
            if (diveAct) {
              onAction(diveAct);
              setDrag(null);
              return;
            }
          }
          const trainerAct = myActions.find(
            a => (a.type === 'PLAY_ITEM' || a.type === 'PLAY_SUPPORTER' || a.type === 'PLAY_STADIUM') && a.cardUid === uid
          );
          if (trainerAct) {
            onAction(trainerAct);
            setDrag(null);
            return;
          }
          const basicFallback = myActions.find(a => a.type === 'PLAY_BASIC' && a.cardUid === uid);
          if (basicFallback) {
            onAction(basicFallback);
            setDrag(null);
            return;
          }
          const diveFallback = myActions.find(a => a.type === 'USE_ABILITY' && a.fromHandCardUid === uid);
          if (diveFallback) {
            onAction(diveFallback);
            setDrag(null);
            return;
          }
          showToast('Drop onto a highlighted legal Pokémon or open Bench slot.');
        }
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag, myActions, onAction, onHoverLeave]);

  const handleHandCardPointerDown = (e: React.PointerEvent, cardUid: string, cardId: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();

    if (e.pointerType === 'touch') {
      holdTimerRef.current = window.setTimeout(() => {
        onHoverZoom(cardId, rect);
        suppressNextClickRef.current = performance.now();
      }, 400);
    }

    if (!isMyMain) return;
    if (!playableHandUids.has(cardUid)) {
      const reason = query.whyNotCard(state, humanSeat, cardUid);
      if (reason && e.pointerType === 'mouse') showToast(reason);
      return;
    }

    setDrag({
      cardUid,
      cardId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
      pointerType: e.pointerType,
    });
  };

  const handleHandCardClick = (cardUid: string) => {
    if (performance.now() - suppressNextClickRef.current < 260) return;
    if (!isMyMain) return;
    if (!playableHandUids.has(cardUid)) {
      const reason = query.whyNotCard(state, humanSeat, cardUid);
      showToast(reason || 'Cannot play this card right now.');
      return;
    }

    if (isBoardPlayableCard(cardUid)) {
      const act = myActions.find(
        a => (a.type === 'PLAY_ITEM' || a.type === 'PLAY_SUPPORTER' || a.type === 'PLAY_STADIUM') && a.cardUid === cardUid
      );
      if (act) {
        onAction(act);
        setArmedCardUid(null);
        return;
      }
    }
    const dive = myActions.find(a => a.type === 'USE_ABILITY' && a.fromHandCardUid === cardUid);
    if (dive) {
      onAction(dive);
      setArmedCardUid(null);
      return;
    }
    setRetreatArmed(false);
    setArmedCardUid(prev => (prev === cardUid ? null : cardUid));
  };

  const handleMyPokemonClick = (mon: PokemonInPlay) => {
    if (!isMyMain) return;
    if (retreatArmed) {
      const rAct = myActions.find(a => a.type === 'RETREAT' && a.benchUid === mon.uid);
      if (rAct) {
        onAction(rAct);
        setRetreatArmed(false);
        return;
      }
    }
    if (armedCardUid) {
      const act = myActions.find(
        a =>
          (a.type === 'EVOLVE_POKEMON' || a.type === 'ATTACH_ENERGY' || a.type === 'ATTACH_TOOL') &&
          a.cardUid === armedCardUid &&
          a.targetUid === mon.uid
      );
      if (act) {
        onAction(act);
        setArmedCardUid(null);
        return;
      }
      showToast('That card cannot be played onto this Pokémon.');
    }
  };

  const handleBenchEmptyClick = (slotIndex: number) => {
    if (!isMyMain || !armedCardUid) return;
    const basicAct = myActions.find(a => a.type === 'PLAY_BASIC' && a.cardUid === armedCardUid);
    if (basicAct && basicAct.type === 'PLAY_BASIC') {
      onAction({ ...basicAct, slotIndex });
      setArmedCardUid(null);
    }
  };

  const handleExportBugReport = () => {
    const trace = makeTrace(state, `Flagged on Turn ${state.turn}`);
    const blob = new Blob([JSON.stringify(trace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poke-forge-bug-turn${state.turn}-seed${state.seed}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Saved deterministic bug report trace JSON.');
  };

  // Board-level Activated Abilities indexed by Pokémon UID
  const abilityByPokemonUid = useMemo(() => {
    const map = new Map<string, Extract<PlayerAction, { type: 'USE_ABILITY' }>[]>();
    if (!isMyMain) return map;
    for (const a of myActions) {
      if (a.type === 'USE_ABILITY' && !a.fromHandCardUid) {
        const list = map.get(a.pokemonUid) || [];
        list.push(a);
        map.set(a.pokemonUid, list);
      }
    }
    return map;
  }, [myActions, isMyMain]);

  // Kinetic animation state per Pokémon UID
  const getAnimState = (mon: PokemonInPlay | null, isMe: boolean): CardAnimState => {
    if (!mon || !activeFx) return null;
    if (activeFx.kind === 'attack') {
      if (activeFx.attackerUid === mon.uid) return isMe ? 'lunge-up' : 'lunge-down';
      if (activeFx.targetUid === mon.uid) return 'hit';
    }
    if (activeFx.kind === 'damage' && activeFx.targetUid === mon.uid) return 'hit';
    if (activeFx.kind === 'evolve' && activeFx.targetUid === mon.uid) return 'evolve';
    if (activeFx.kind === 'ko' && activeFx.targetUid === mon.uid) return 'ko';
    return null;
  };

  const myActiveDef = pv.me.active ? getCard(pv.me.active.cardId) : null;
  const myActivePalette = getTypePalette(myActiveDef?.energyType);
  const retreatReason = query.whyNotRetreat(state, humanSeat);
  const canUseStadium = isMyMain && myActions.some(a => a.type === 'USE_STADIUM');

  const stadiumAtmos = getStadiumAtmosphere(pv.stadium?.card.cardId);
  const playmatUrl = STADIUM_ART_MANIFEST.default || null;

  const oppArt = getDeckFeaturedArt(pv.opponent.deckId);
  const myArt = getDeckFeaturedArt(pv.me.deckId);
  const oppTopDiscard = pv.opponent.discard.length > 0 ? pv.opponent.discard[pv.opponent.discard.length - 1] : null;
  const myTopDiscard = pv.me.discard.length > 0 ? pv.me.discard[pv.me.discard.length - 1] : null;

  const isMyTurnActive = state.activeSeat === humanSeat;
  const oppBenchWide = pv.opponent.bench.length > 5;
  const myBenchWide = pv.me.bench.length > 5;

  // Dynamic overlap so hand never overflows horizontally
  const handCount = pv.me.hand.length;
  const handOverlap = handCount > 11 ? -40 : handCount > 8 ? -30 : handCount > 6 ? -20 : -10;

  return (
    <div
      className={`pf-arena ${isMyTurnActive ? 'turn-me' : 'turn-opp'}`}
      data-testid="battle-arena"
      style={
        stadiumAtmos
          ? ({
              '--stadium-ring': stadiumAtmos.ringColor,
              '--stadium-glow': stadiumAtmos.glow,
              '--stadium-accent': stadiumAtmos.accent,
            } as React.CSSProperties)
          : undefined
      }
    >
      {/* LAYER 0: Woven Championship Arena Playmat + Dynamic Stadium Lighting */}
      {playmatUrl ? (
        <div
          className="pf-playmat-bg"
          style={{ backgroundImage: `url(${playmatUrl})` }}
          aria-hidden="true"
        />
      ) : (
        <div className="pf-court-overlay" aria-hidden="true">
          <div className="pf-court-horizon" />
          <div className="pf-court-ring" />
        </div>
      )}
      {stadiumAtmos && (
        <div
          className="pf-stadium-atmos"
          style={{ background: stadiumAtmos.tint }}
          aria-hidden="true"
        />
      )}

      {/* 1. TOP FLOATING OPPONENT & UTILITY HUD */}
      <header className="pf-top-hud">
        <div className="pf-trainer-medallion opp">
          <div className={`pf-medallion-avatar ${!isMyTurnActive ? 'active-turn' : ''}`}>
            {oppArt ? <img src={oppArt} alt={pv.opponent.name} /> : <span>VS</span>}
          </div>
          <div className="pf-medallion-text">
            <span className="pf-medallion-name">{pv.opponent.name}</span>
            <span className="pf-medallion-sub">
              Prizes {pv.opponent.prizesRemaining} · Deck {pv.opponent.deckCount}
            </span>
          </div>
        </div>

        {/* Countable Arched Opponent Hand Fan (Rule 30) */}
        <div className="pf-opp-hand" aria-label={`Opponent hand: ${pv.opponent.handCount} cards`}>
          {Array.from({ length: Math.min(pv.opponent.handCount, 12) }, (_, i) => {
            const count = Math.min(pv.opponent.handCount, 12);
            const mid = (count - 1) / 2;
            const rot = (i - mid) * -2.2;
            const lift = Math.abs(i - mid) * 1.4;
            return (
              <div
                key={i}
                className="pf-card-back-mini"
                style={{ transform: `translateY(${-lift}px) rotate(${rot}deg)` }}
              />
            );
          })}
          <span className="pf-opp-hand-count">{pv.opponent.handCount}</span>
        </div>

        {/* Sleek Utility Dock */}
        <div className="pf-util-dock">
          <button type="button" className="pf-util-btn" data-testid="log-drawer-btn" onClick={() => setLogOpen(o => !o)}>
            Log ({pv.log.length})
          </button>
          <button
            type="button"
            className="pf-util-btn"
            onClick={() =>
              onUpdatePrefs({
                speed: prefs.speed === 'full' ? 'quick' : prefs.speed === 'quick' ? 'instant' : 'full',
              })
            }
          >
            {prefs.speed === 'full' ? '1×' : prefs.speed === 'quick' ? '2×' : '⚡'}
          </button>
          <button type="button" className="pf-util-btn hide-xs" onClick={handleExportBugReport}>
            Bug
          </button>
          <button type="button" className="pf-util-btn" onClick={onOpenHelp}>
            Rules
          </button>
          <button type="button" className="pf-util-btn" onClick={onExitToMenu}>
            Menu
          </button>
        </div>
      </header>

      {/* 2. CLASSIC PTCGO / LIVE 3-COLUMN TABLETOP */}
      <main className="pf-table-main">
        {/* LEFT RAIL: Opponent 2x3 Prizes | Stadium Pedestal | Player 2x3 Prizes */}
        <aside className="pf-rail pf-rail-left">
          <div className="pf-prize-zone opp" aria-label={`Opponent Prizes: ${pv.opponent.prizesRemaining}`}>
            <div className="pf-prize-zone-head">
              <span>OPP PRIZES</span>
              <span className="pf-prize-jewel opp">{pv.opponent.prizesRemaining}</span>
            </div>
            <div className="pf-prize-grid-2x3">
              {pv.opponent.prizeSlots.map((has, i) => (
                <div key={i} className={`pf-prize-card-slot ${has ? 'has-card opp' : 'taken'}`}>
                  {has && <span className="pf-prize-card-crest" />}
                </div>
              ))}
            </div>
          </div>

          {/* Dedicated Stadium Pedestal */}
          <div className={`pf-stadium-pedestal ${pv.stadium ? 'occupied' : ''} ${canUseStadium ? 'can-use' : ''}`}>
            {pv.stadium ? (
              <div className="pf-stadium-card-wrap">
                <CardFace
                  cardId={pv.stadium.card.cardId}
                  compact
                  playable={canUseStadium}
                  onHoverEnter={(id, r) => onHoverZoom(id, r)}
                  onHoverLeave={onHoverLeave}
                  onZoom={(id, r) => onPinnedZoom(id, r)}
                  onClick={e => {
                    if (canUseStadium) {
                      onAction({ type: 'USE_STADIUM', seat: humanSeat });
                    } else {
                      onPinnedZoom(pv.stadium!.card.cardId, e.currentTarget.getBoundingClientRect());
                    }
                  }}
                />
                {canUseStadium && (
                  <button
                    type="button"
                    className="pf-stadium-use-pill"
                    onClick={() => onAction({ type: 'USE_STADIUM', seat: humanSeat })}
                  >
                    ✦ Use Stadium
                  </button>
                )}
              </div>
            ) : (
              <div className="pf-stadium-empty">
                <span className="pf-stadium-empty-icon">◈</span>
                <span className="pf-stadium-empty-lbl">Stadium</span>
              </div>
            )}
          </div>

          <div className="pf-prize-zone me" aria-label={`Your Prizes: ${pv.me.prizesRemaining}`}>
            <div className="pf-prize-grid-2x3">
              {pv.me.prizeSlots.map((has, i) => (
                <div key={i} className={`pf-prize-card-slot ${has ? 'has-card me' : 'taken'}`}>
                  {has && <span className="pf-prize-card-crest" />}
                </div>
              ))}
            </div>
            <div className="pf-prize-zone-head">
              <span>YOUR PRIZES</span>
              <span className="pf-prize-jewel me">{pv.me.prizesRemaining}</span>
            </div>
          </div>
        </aside>

        {/* CENTER COURT: Opponent Bench -> Opponent Active VS Player Active (+ Inline Attack Plaques) -> Player Bench */}
        <section className="pf-center-court">
          {/* Opponent Bench */}
          <div className={`pf-bench-row opp ${oppBenchWide ? 'wide-8' : ''}`}>
            {pv.opponent.bench.map((mon, idx) => (
              <div key={idx} className="pf-slot bench-slot opp">
                {mon ? (
                  <CardFace
                    cardId={mon.cardId}
                    pokemon={mon}
                    maxHp={query.effectiveMaxHp(state, pv.opponent.seat, mon)}
                    animState={getAnimState(mon, false)}
                    onHoverEnter={(id, r, m) => onHoverZoom(id, r, m, query.effectiveMaxHp(state, pv.opponent.seat, mon))}
                    onHoverLeave={onHoverLeave}
                    onZoom={(id, r, m) => onPinnedZoom(id, r, m, query.effectiveMaxHp(state, pv.opponent.seat, mon))}
                  />
                ) : (
                  <span className="pf-slot-label">Bench</span>
                )}
              </div>
            ))}
          </div>

          {/* Head-to-Head Active Clash Stage */}
          <div className="pf-active-stage">
            {/* Opponent Active */}
            <div className="pf-active-row opp">
              <div className="pf-slot active-slot opp-active">
                {pv.opponent.active ? (
                  <CardFace
                    cardId={pv.opponent.active.cardId}
                    pokemon={pv.opponent.active}
                    maxHp={query.effectiveMaxHp(state, pv.opponent.seat, pv.opponent.active)}
                    animState={getAnimState(pv.opponent.active, false)}
                    onHoverEnter={(id, r, m) =>
                      onHoverZoom(id, r, m, query.effectiveMaxHp(state, pv.opponent.seat, pv.opponent.active!))
                    }
                    onHoverLeave={onHoverLeave}
                    onZoom={(id, r, m) =>
                      onPinnedZoom(id, r, m, query.effectiveMaxHp(state, pv.opponent.seat, pv.opponent.active!))
                    }
                  />
                ) : (
                  <span className="pf-slot-label">Opp Active</span>
                )}
              </div>
            </div>

            {/* Player Active + Inline PTCGO Attack & Retreat Plaques */}
            <div className="pf-active-row me">
              <div className="pf-active-spacer" aria-hidden="true" />
              <div
                className={`pf-slot active-slot my-active ${
                  pv.me.active && targetableMyPokemonUids.has(pv.me.active.uid) ? 'target-legal' : ''
                }`}
                data-pokemon-uid={pv.me.active?.uid || ''}
                onClick={() => pv.me.active && handleMyPokemonClick(pv.me.active)}
              >
                {pv.me.active ? (
                  <CardFace
                    cardId={pv.me.active.cardId}
                    pokemon={pv.me.active}
                    maxHp={query.effectiveMaxHp(state, humanSeat, pv.me.active)}
                    playable={targetableMyPokemonUids.has(pv.me.active.uid)}
                    animState={getAnimState(pv.me.active, true)}
                    abilityBadge={(() => {
                      const abs = abilityByPokemonUid.get(pv.me.active!.uid);
                      if (!abs || abs.length === 0) return null;
                      const first = abs[0];
                      const abDef = getCard(pv.me.active!.cardId).abilities?.[first.abilityIndex];
                      return abDef ? { name: abDef.name, onUse: () => onAction(first) } : null;
                    })()}
                    onHoverEnter={(id, r, m) =>
                      onHoverZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, pv.me.active!))
                    }
                    onHoverLeave={onHoverLeave}
                    onZoom={(id, r, m) =>
                      onPinnedZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, pv.me.active!))
                    }
                  />
                ) : (
                  <span className="pf-slot-label">Your Active</span>
                )}
              </div>

              {/* Inline Pokémon Attack & Retreat Plaques right beside Player Active */}
              <div
                className="pf-attack-plaque-panel"
                style={{ '--atk-accent': myActivePalette.primary, '--atk-glow': myActivePalette.glow } as React.CSSProperties}
              >
                {myActiveDef && (myActiveDef.attacks || []).length > 0 && (
                  <div className="pf-attack-list">
                    {(myActiveDef.attacks || []).map((atk, idx) => {
                      const why = query.whyNotAttack(state, humanSeat, idx);
                      const canUse = isMyMain && why === null;
                      return (
                        <button
                          key={atk.id}
                          type="button"
                          className={`pf-attack-plaque ${canUse ? 'ready' : 'locked'}`}
                          onClick={() => {
                            if (canUse) onAction({ type: 'USE_ATTACK', seat: humanSeat, attackIndex: idx });
                            else if (why) showToast(why);
                            else if (!isMyMain) showToast('Wait for your Main Phase to attack.');
                          }}
                        >
                          <span className="pf-attack-costs">
                            {atk.cost.length === 0 ? (
                              <EnergyIcon zero size={15} />
                            ) : (
                              atk.cost.slice(0, 4).map((sym, i) => <EnergyIcon key={i} symbol={sym} size={15} />)
                            )}
                          </span>
                          <span className="pf-attack-name">{atk.name}</span>
                          {atk.baseDamage > 0 && (
                            <span className="pf-attack-dmg">
                              {atk.baseDamage}
                              {atk.damageModifier || ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="pf-active-sub-actions">
                  <button
                    type="button"
                    className={`pf-retreat-pill ${retreatArmed ? 'armed' : ''} ${
                      isMyMain && retreatReason === null ? 'ready' : ''
                    }`}
                    onClick={() => {
                      if (!isMyMain) showToast('Wait for your Main Phase to retreat.');
                      else if (retreatReason) showToast(retreatReason);
                      else {
                        setArmedCardUid(null);
                        setRetreatArmed(r => !r);
                      }
                    }}
                  >
                    <span>{retreatArmed ? 'Pick Bench…' : '⇄ Retreat'}</span>
                    {!retreatArmed && myActiveDef && (
                      <span className="pf-retreat-cost-dots">
                        {(myActiveDef.retreatCost ?? 0) === 0
                          ? 'Free'
                          : Array.from({ length: Math.min(myActiveDef.retreatCost ?? 0, 4) }, (_, i) => (
                              <EnergyIcon key={i} type="Colorless" size={11} />
                            ))}
                      </span>
                    )}
                  </button>
                </div>

                {armedCardUid && (
                  <div className="pf-armed-callout">
                    Target glowing Pokémon or Bench slot
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Player Bench */}
          <div className={`pf-bench-row me ${myBenchWide ? 'wide-8' : ''}`}>
            {pv.me.bench.map((mon, idx) => {
              const isTarget = mon !== null && targetableMyPokemonUids.has(mon.uid);
              const isOpenDrop = mon === null && canDropToBenchSlot;
              const abs = mon ? abilityByPokemonUid.get(mon.uid) : undefined;
              const abBadge =
                mon && abs && abs.length > 0
                  ? (() => {
                      const first = abs[0];
                      const abDef = getCard(mon.cardId).abilities?.[first.abilityIndex];
                      return abDef ? { name: abDef.name, onUse: () => onAction(first) } : null;
                    })()
                  : null;
              return (
                <div
                  key={idx}
                  className={`pf-slot bench-slot me ${isTarget ? 'target-legal' : ''} ${isOpenDrop ? 'drop-legal' : ''}`}
                  data-bench-slot={idx}
                  data-pokemon-uid={mon?.uid || ''}
                  onClick={() => (mon ? handleMyPokemonClick(mon) : handleBenchEmptyClick(idx))}
                >
                  {mon ? (
                    <CardFace
                      cardId={mon.cardId}
                      pokemon={mon}
                      maxHp={query.effectiveMaxHp(state, humanSeat, mon)}
                      playable={isTarget}
                      animState={getAnimState(mon, true)}
                      abilityBadge={abBadge}
                      onHoverEnter={(id, r, m) => onHoverZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, mon))}
                      onHoverLeave={onHoverLeave}
                      onZoom={(id, r, m) => onPinnedZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, mon))}
                    />
                  ) : (
                    <span className="pf-slot-label">{isOpenDrop ? '+ Drop' : `Bench ${idx + 1}`}</span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT RAIL: Opponent 3D Deck/Discard | Hearthstone End Turn Lever | Player 3D Deck/Discard */}
        <aside className="pf-rail pf-rail-right">
          {/* Opponent 3D Deck + Discard */}
          <div className="pf-pile-pair opp">
            <div className="pf-pile-3d deck opp" aria-label={`Opponent Deck: ${pv.opponent.deckCount}`}>
              <div className="pf-pile-card-face deck-back opp">
                <span className="pf-deck-crest" />
              </div>
              <span className="pf-pile-badge">{pv.opponent.deckCount}</span>
              <span className="pf-pile-lbl">Deck</span>
            </div>

            <button
              type="button"
              className="pf-pile-3d discard clickable"
              onClick={() =>
                setPileModal({
                  title: `${pv.opponent.name}'s Discard Pile (${pv.opponent.discard.length})`,
                  subtitle: 'Cards shown in order played/discarded (open information).',
                  cardIds: pv.opponent.discard.map(c => c.cardId),
                })
              }
            >
              <div className="pf-pile-card-face discard-top">
                {oppTopDiscard ? (
                  <img
                    src={getCardArtUrl(oppTopDiscard.cardId) || ''}
                    alt={getCard(oppTopDiscard.cardId).name}
                  />
                ) : (
                  <span className="pf-empty-pile-x">∅</span>
                )}
              </div>
              <span className="pf-pile-badge">{pv.opponent.discard.length}</span>
              <span className="pf-pile-lbl">Discard</span>
            </button>
          </div>

          {/* Hearthstone-Style Turn Hub & Physical End Turn Lever */}
          <div className="pf-turn-hub">
            <div
              className={`pf-turn-badge ${!isMyTurnActive ? 'opp' : ''}`}
              data-testid="turn-badge"
            >
              Turn {state.turn} · {isMyTurnActive ? 'Your Turn' : 'Opp Turn'}
            </div>

            <button
              type="button"
              className={`pf-end-turn-orb ${
                !isMyTurnActive
                  ? 'opp-turn'
                  : !hasNonPassAction && isMyMain
                    ? 'jobs-done'
                    : isMyMain
                      ? 'my-turn'
                      : 'busy'
              }`}
              data-testid="pass-turn-btn"
              disabled={!isMyMain}
              onClick={() => onAction({ type: 'PASS_TURN', seat: humanSeat })}
            >
              <span className="pf-end-turn-bezel">
                <span className="pf-end-turn-cap">
                  {!isMyTurnActive ? 'OPP TURN' : aiBusy ? 'WAIT…' : 'END TURN'}
                </span>
              </span>
            </button>

            <div className="pf-resource-jewels">
              <span className={`pf-jewel ${!pv.me.attachedEnergyThisTurn ? 'ready' : 'used'}`}>
                ⚡ Energy
              </span>
              <span className={`pf-jewel ${state.turn > 1 && !pv.me.playedSupporterThisTurn ? 'ready' : 'used'}`}>
                ★ Supp
              </span>
              <span className={`pf-jewel ${!pv.me.retreatedThisTurn ? 'ready' : 'used'}`}>
                ⇄ Retr
              </span>
            </div>
          </div>

          {/* Player 3D Deck + Discard (Rule 30 clickable card-grid viewers!) */}
          <div className="pf-pile-pair me">
            <button
              type="button"
              className="pf-pile-3d deck me clickable"
              data-testid="my-deck-pile"
              onClick={() =>
                setPileModal({
                  title: `Your Draw Pile (${pv.me.deckCount} cards remaining)`,
                  subtitle: 'Sorted alphabetically so draw order remains hidden.',
                  cardIds: pv.me.deckSortedCardIds,
                })
              }
            >
              <div className="pf-pile-card-face deck-back me">
                <span className="pf-deck-crest" />
              </div>
              <span className="pf-pile-badge">{pv.me.deckCount}</span>
              <span className="pf-pile-lbl">Deck</span>
            </button>

            <button
              type="button"
              className="pf-pile-3d discard me clickable"
              data-testid="my-discard-pile"
              onClick={() =>
                setPileModal({
                  title: `Your Discard Pile (${pv.me.discard.length} cards)`,
                  subtitle: 'Cards shown in the order they were played or discarded.',
                  cardIds: pv.me.discard.map(c => c.cardId),
                })
              }
            >
              <div className="pf-pile-card-face discard-top">
                {myTopDiscard ? (
                  <img
                    src={getCardArtUrl(myTopDiscard.cardId) || ''}
                    alt={getCard(myTopDiscard.cardId).name}
                  />
                ) : (
                  <span className="pf-empty-pile-x">∅</span>
                )}
              </div>
              <span className="pf-pile-badge">{pv.me.discard.length}</span>
              <span className="pf-pile-lbl">Discard</span>
            </button>
          </div>
        </aside>
      </main>

      {/* 3. BOTTOM CENTRED FANNED HAND DOCK (Rule 30) */}
      <footer className="pf-player-bar">
        <div className="pf-trainer-medallion me">
          <div className={`pf-medallion-avatar ${isMyTurnActive ? 'active-turn me' : ''}`}>
            {myArt ? <img src={myArt} alt={pv.me.name} /> : <span>YOU</span>}
          </div>
          <div className="pf-medallion-text">
            <span className="pf-medallion-name">{state.config.deckNames[humanSeat]}</span>
            <span className="pf-medallion-sub">
              Hand {pv.me.hand.length} · Prizes {pv.me.prizesRemaining}
            </span>
          </div>
        </div>

        <div className="pf-hand-center" data-testid="player-hand">
          {pv.me.hand.map((card, i) => {
            const isPlayable = isMyMain && playableHandUids.has(card.uid);
            const isArmed = armedCardUid === card.uid;
            const isBeingDragged = drag?.active && drag.cardUid === card.uid;
            const mid = (handCount - 1) / 2;
            const offset = i - mid;
            const fanRot = Math.max(-10, Math.min(10, offset * (handCount > 8 ? 1.5 : 2.3)));
            const fanY = Math.min(14, Math.abs(offset) * (handCount > 8 ? 1.2 : 2));
            return (
              <div
                key={card.uid}
                className={`pf-hand-card-wrap ${isArmed ? 'armed' : ''}`}
                style={
                  {
                    '--hand-overlap': `${handOverlap}px`,
                    '--fan-rot': `${fanRot}deg`,
                    '--fan-y': `${fanY}px`,
                    opacity: isBeingDragged ? 0.22 : 1,
                  } as React.CSSProperties
                }
              >
                <CardFace
                  cardId={card.cardId}
                  playable={isPlayable}
                  dimmed={isMyMain && !isPlayable}
                  onPointerDown={e => handleHandCardPointerDown(e, card.uid, card.cardId)}
                  onClick={() => handleHandCardClick(card.uid)}
                  onHoverEnter={(id, r) => !drag?.active && onHoverZoom(id, r)}
                  onHoverLeave={onHoverLeave}
                  onZoom={(id, r) => onPinnedZoom(id, r)}
                />
              </div>
            );
          })}
        </div>

        <div className="pf-hand-right-meta">
          {storageError && <div className="pf-storage-warn">{storageError}</div>}
        </div>
      </footer>

      {/* DRAG GHOST (Rule 31) */}
      {drag?.active && (
        <div className="pf-drag-ghost" style={{ left: drag.x, top: drag.y }}>
          <CardFace cardId={drag.cardId} playable />
        </div>
      )}

      {/* KINETIC COMBAT & TABLETOP FX LAYER (Rule 34) */}
      <BattleFxLayer fx={activeFx} humanSeat={humanSeat} />

      {toast && <div className="pf-toast">{toast}</div>}

      {/* SLIDE-OVER BATTLE LOG DRAWER (Rule 30) */}
      {logOpen && (
        <div className="pf-drawer" data-testid="log-drawer">
          <div className="pf-drawer-head">
            <strong style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Battle Log ({pv.log.length})
            </strong>
            <button type="button" className="pf-btn pf-btn-sm" onClick={() => setLogOpen(false)}>
              Close (L)
            </button>
          </div>
          <div className="pf-drawer-list">
            {[...pv.log].reverse().map((ev: LogEvent) => (
              <div
                key={ev.seq}
                className={`pf-log-item ${
                  ev.kind === 'KO'
                    ? 'ko'
                    : ev.kind === 'ATTACK' || ev.kind === 'DAMAGE'
                      ? 'attack'
                      : ev.kind === 'PRIZE_TAKE'
                        ? 'prize'
                        : ''
                }`}
              >
                <span style={{ color: '#64748b', marginRight: 6 }}>T{ev.turn}</span>
                {ev.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CLICKABLE PILE VIEWER MODAL (Rules 30, 32, 33) */}
      {pileModal && (
        <div className="pf-modal-backdrop" onClick={() => setPileModal(null)}>
          <div className="pf-modal" onClick={e => e.stopPropagation()}>
            <div className="pf-modal-head">
              <div>
                <h2>{pileModal.title}</h2>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{pileModal.subtitle}</div>
              </div>
              <button type="button" className="pf-btn pf-btn-sm" onClick={() => setPileModal(null)}>
                Close
              </button>
            </div>
            <div className="pf-modal-body">
              {pileModal.cardIds.length === 0 ? (
                <div style={{ color: '#94a3b8', textAlign: 'center', padding: 32 }}>This pile is currently empty.</div>
              ) : (
                <div className="pf-card-grid">
                  {pileModal.cardIds.map((cid, i) => (
                    <div key={`${cid}-${i}`} className="pf-grid-item">
                      <CardFace cardId={cid} showZoomLens onZoom={(id, r) => onPinnedZoom(id, r)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PENDING CHOICE MODAL FOR HUMAN PLAYER */}
      {pv.pending && !autoPlay && state.winner === null && (
        <PendingModal
          state={state}
          pending={pv.pending}
          onAction={onAction}
          onZoom={(id, r, m) => onPinnedZoom(id, r, m)}
        />
      )}

      {/* MATCH FINISHED OVERLAY */}
      {state.winner !== null && (
        <div className="pf-modal-backdrop">
          <div className="pf-modal" style={{ maxWidth: 480 }} data-testid="match-end-modal">
            <div className="pf-modal-head">
              <h2>
                {state.winner === humanSeat
                  ? '🏆 Championship Victory!'
                  : state.winner === 'draw'
                    ? 'Sudden Death Draw'
                    : 'Match Defeat'}
              </h2>
            </div>
            <div className="pf-modal-body" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#e2e8f0' }}>{state.winReason}</p>
              <div style={{ fontSize: 13, color: '#94a3b8' }}>
                Finished on Turn {state.turn} · Prizes remaining: You {pv.me.prizesRemaining} — Opponent {pv.opponent.prizesRemaining}
              </div>
            </div>
            <div className="pf-modal-foot" style={{ justifyContent: 'center', gap: 12 }}>
              <button type="button" className="pf-btn" onClick={handleExportBugReport}>
                Export Match Replay
              </button>
              <button type="button" className="pf-btn pf-btn-primary" onClick={onMatchFinishAction}>
                {state.config.mode === 'cup' ? 'Return to Cup Bracket' : 'Return to Title'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
