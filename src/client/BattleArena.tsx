import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getCard } from '../data/index';
import { legalActions, makeTrace, query, view } from '../engine/index';
import { CardFace } from './CardFace';
import { PendingModal } from './PendingModal';
import type { GameState, LogEvent, PlayerAction, PokemonInPlay, Seat } from '../engine/types';
import type { UserPrefs } from './storage';

interface BattleArenaProps {
  state: GameState;
  humanSeat: Seat;
  aiBusy: boolean;
  fxBanner: { text: string; tone: 'info' | 'attack' | 'ko' | 'prize' } | null;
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

export const BattleArena: React.FC<BattleArenaProps> = ({
  state,
  humanSeat,
  aiBusy,
  fxBanner,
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

  // Clear arming when turn/pending changes
  useEffect(() => {
    setArmedCardUid(null);
    setRetreatArmed(false);
  }, [state.turn, state.activeSeat, state.pending?.kind, state.log.length]);

  // Keyboard shortcut 'L' for log drawer (Rule 30)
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

  const inputLocked = aiBusy || fxBanner !== null || autoPlay || state.winner !== null;
  const isMyMain = !inputLocked && state.phase === 'main' && state.activeSeat === humanSeat && state.pending === null;

  // Map playable card UIDs directly from `legalActions` (Rule 31: drag and click derive from same set)
  const playableHandUids = useMemo(() => {
    const s = new Set<string>();
    for (const a of myActions) {
      if ('cardUid' in a && a.cardUid) s.add(a.cardUid);
      if (a.type === 'USE_ABILITY' && a.fromHandCardUid) s.add(a.fromHandCardUid);
    }
    return s;
  }, [myActions]);

  // Determine legal target Pokémon UIDs or open bench slots for armed / dragged card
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
        // Check drop target under pointer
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
          // Dropped anywhere on board for Trainer / Basic fallback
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

    // Rule 32: 400ms touch hold inspects in place without acting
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

    // Direct play for non-targeted Trainers (Item, Supporter, Stadium) or Excited Dive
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
    // Toggle arming for Basic / Evolution / Energy / Tool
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

  // Board-level Activated Abilities on player's side
  const usableBoardAbilities = useMemo(() => {
    return myActions.filter((a): a is Extract<PlayerAction, { type: 'USE_ABILITY' }> => a.type === 'USE_ABILITY' && !a.fromHandCardUid);
  }, [myActions]);

  const myActiveDef = pv.me.active ? getCard(pv.me.active.cardId) : null;
  const retreatReason = query.whyNotRetreat(state, humanSeat);

  // Hand overlap scales smoothly with hand size so hand stays centred and never overflows
  const handOverlap = pv.me.hand.length > 9 ? -34 : pv.me.hand.length > 6 ? -22 : -10;

  return (
    <div className="pf-arena" data-testid="battle-arena">
      {/* 1. TOP OPPONENT BAR (Rule 30: opponent card backs countable, clickable Discard, Prizes) */}
      <div className="pf-opp-bar">
        <div className="pf-side-meta">
          <strong style={{ fontSize: 13, color: '#fed7aa' }}>{pv.opponent.name}</strong>
          <div className="pf-prize-rack" aria-label={`Opponent Prizes: ${pv.opponent.prizesRemaining}`}>
            {pv.opponent.prizeSlots.map((has, i) => (
              <span key={i} className={`pf-prize-pip ${has ? '' : 'taken'}`} />
            ))}
            <span style={{ fontSize: 11, fontWeight: 800, color: '#fde68a', marginLeft: 4 }}>
              {pv.opponent.prizesRemaining}
            </span>
          </div>
        </div>

        <div className="pf-opp-hand" aria-label={`Opponent hand: ${pv.opponent.handCount} cards`}>
          {Array.from({ length: Math.min(pv.opponent.handCount, 14) }, (_, i) => (
            <div key={i} className="pf-card-back-mini" />
          ))}
          <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 800, color: '#cbd5e1' }}>
            {pv.opponent.handCount} in hand
          </span>
        </div>

        <div className="pf-side-meta right">
          <div className="pf-pile-chip">Deck: {pv.opponent.deckCount}</div>
          <button
            type="button"
            className="pf-pile-chip clickable"
            onClick={() =>
              setPileModal({
                title: `${pv.opponent.name}'s Discard Pile (${pv.opponent.discard.length})`,
                subtitle: 'Cards shown in order played/discarded (open information).',
                cardIds: pv.opponent.discard.map(c => c.cardId),
              })
            }
          >
            Discard: {pv.opponent.discard.length}
          </button>
        </div>
      </div>

      {/* 2. OPPONENT BOARD HALF (Bench + Active) */}
      <div className="pf-board-half">
        <div className="pf-bench-row">
          {pv.opponent.bench.map((mon, idx) => (
            <div key={idx} className="pf-slot">
              {mon ? (
                <CardFace
                  cardId={mon.cardId}
                  pokemon={mon}
                  maxHp={query.effectiveMaxHp(state, pv.opponent.seat, mon)}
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

        <div className="pf-active-wrap">
          <div className="pf-slot active-slot opp-active">
            {pv.opponent.active ? (
              <CardFace
                cardId={pv.opponent.active.cardId}
                pokemon={pv.opponent.active}
                maxHp={query.effectiveMaxHp(state, pv.opponent.seat, pv.opponent.active)}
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

        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
          {pv.stadium ? (
            <div
              className="pf-stadium-slot"
              style={{ cursor: 'pointer' }}
              onMouseEnter={e => onHoverZoom(pv.stadium!.card.cardId, e.currentTarget.getBoundingClientRect())}
              onMouseLeave={onHoverLeave}
              onClick={e => onPinnedZoom(pv.stadium!.card.cardId, e.currentTarget.getBoundingClientRect())}
            >
              <span>🏟️ {getCard(pv.stadium.card.cardId).name}</span>
            </div>
          ) : (
            <div className="pf-pile-chip" style={{ opacity: 0.55 }}>No Stadium</div>
          )}
        </div>
      </div>

      {/* 3. CENTER CHAMPIONSHIP SCOREBOARD & ACTION STRIP */}
      <div className="pf-center-strip">
        <div className="pf-scoreboard">
          <span className={`pf-turn-badge ${state.activeSeat !== humanSeat ? 'opp' : ''}`} data-testid="turn-badge">
            Turn {state.turn} · {state.activeSeat === humanSeat ? 'Your Turn' : `${pv.opponent.name}'s Turn`}
          </span>

          <div className="pf-status-pills">
            <span className={`pf-led ${!pv.me.attachedEnergyThisTurn ? 'ready' : 'used'}`}>Energy</span>
            <span className={`pf-led ${state.turn > 1 && !pv.me.playedSupporterThisTurn ? 'ready' : 'used'}`}>Supporter</span>
            <span className={`pf-led ${!pv.me.retreatedThisTurn ? 'ready' : 'used'}`}>Retreat</span>
          </div>

          <div className="pf-prize-rack" aria-label={`Your Prizes: ${pv.me.prizesRemaining}`}>
            {pv.me.prizeSlots.map((has, i) => (
              <span key={i} className={`pf-prize-pip ${has ? '' : 'taken'}`} />
            ))}
            <span style={{ fontSize: 11, fontWeight: 800, color: '#fde68a', marginLeft: 4 }}>
              Prizes: {pv.me.prizesRemaining}
            </span>
          </div>
        </div>

        <div className="pf-action-cluster">
          {/* Active Pokémon Attacks */}
          {myActiveDef &&
            (myActiveDef.attacks || []).map((atk, idx) => {
              const why = query.whyNotAttack(state, humanSeat, idx);
              const canUse = isMyMain && why === null;
              return (
                <button
                  key={atk.id}
                  type="button"
                  className={`pf-btn pf-btn-sm ${canUse ? 'pf-btn-gold' : ''}`}
                  disabled={!canUse}
                  onClick={() => {
                    if (canUse) onAction({ type: 'USE_ATTACK', seat: humanSeat, attackIndex: idx });
                    else if (why) showToast(why);
                  }}
                >
                  ⚔ {atk.name} {atk.baseDamage > 0 ? `(${atk.baseDamage}${atk.damageModifier || ''})` : ''}
                </button>
              );
            })}

          {/* Activated Stadium button (Grand Tree, Academy at Night) */}
          {myActions.some(a => a.type === 'USE_STADIUM') && pv.stadium && (
            <button
              type="button"
              className="pf-btn pf-btn-sm pf-btn-primary"
              disabled={!isMyMain}
              onClick={() => onAction({ type: 'USE_STADIUM', seat: humanSeat })}
            >
              🏟️ Use {getCard(pv.stadium.card.cardId).name}
            </button>
          )}

          {/* Activated Abilities quick buttons */}
          {usableBoardAbilities.map((abAct, idx) => {
            const loc = query.findPokemon(state, abAct.pokemonUid);
            const ab = loc ? getCard(loc.pokemon.cardId).abilities?.[abAct.abilityIndex] : null;
            if (!ab || !loc) return null;
            return (
              <button
                key={`${abAct.pokemonUid}-${abAct.abilityIndex}-${idx}`}
                type="button"
                className="pf-btn pf-btn-sm pf-btn-primary"
                disabled={!isMyMain}
                onClick={() => onAction(abAct)}
              >
                ✦ {ab.name}
              </button>
            );
          })}

          <button
            type="button"
            className={`pf-btn pf-btn-sm ${retreatArmed ? 'pf-btn-gold' : ''}`}
            disabled={!isMyMain || retreatReason !== null}
            onClick={() => {
              if (retreatReason) showToast(retreatReason);
              else {
                setArmedCardUid(null);
                setRetreatArmed(r => !r);
              }
            }}
          >
            {retreatArmed ? 'Select Bench to Retreat' : 'Retreat'}
          </button>

          <button
            type="button"
            className="pf-btn pf-btn-sm"
            data-testid="pass-turn-btn"
            disabled={!isMyMain}
            onClick={() => onAction({ type: 'PASS_TURN', seat: humanSeat })}
          >
            End Turn
          </button>

          <button type="button" className="pf-btn pf-btn-sm" data-testid="log-drawer-btn" onClick={() => setLogOpen(o => !o)}>
            Log ({pv.log.length})
          </button>

          <button
            type="button"
            className="pf-btn pf-btn-sm"
            onClick={() =>
              onUpdatePrefs({
                speed: prefs.speed === 'full' ? 'quick' : prefs.speed === 'quick' ? 'instant' : 'full',
              })
            }
          >
            Speed: {prefs.speed}
          </button>

          <button type="button" className="pf-btn pf-btn-sm" onClick={handleExportBugReport}>
            Bug Report
          </button>
          <button type="button" className="pf-btn pf-btn-sm" onClick={onOpenHelp}>Rules</button>
          <button type="button" className="pf-btn pf-btn-sm" onClick={onExitToMenu}>Menu</button>
        </div>
      </div>

      {/* 4. PLAYER BOARD HALF (Bench Left + Active CENTERED facing Opponent Active + Status Right) */}
      <div className="pf-board-half">
        <div className="pf-bench-row">
          {pv.me.bench.map((mon, idx) => {
            const isTarget = mon !== null && targetableMyPokemonUids.has(mon.uid);
            const isOpenDrop = mon === null && canDropToBenchSlot;
            return (
              <div
                key={idx}
                className={`pf-slot ${isTarget ? 'target-legal' : ''} ${isOpenDrop ? 'drop-legal' : ''}`}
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
                    onHoverEnter={(id, r, m) => onHoverZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, mon))}
                    onHoverLeave={onHoverLeave}
                    onZoom={(id, r, m) => onPinnedZoom(id, r, m, query.effectiveMaxHp(state, humanSeat, mon))}
                  />
                ) : (
                  <span className="pf-slot-label">{isOpenDrop ? 'Drop Basic' : `Bench ${idx + 1}`}</span>
                )}
              </div>
            );
          })}
        </div>

        <div className="pf-active-wrap">
          <div
            className={`pf-slot active-slot ${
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
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, fontSize: 11, color: '#94a3b8' }}>
          {armedCardUid && (
            <div style={{ color: '#fde68a', fontWeight: 700 }}>
              Armed: {getCard(pv.me.hand.find(c => c.uid === armedCardUid)?.cardId || 'TWM-130').name} — click a glowing target
            </div>
          )}
          {storageError && <div style={{ color: '#fda4af', fontWeight: 700 }}>{storageError}</div>}
        </div>
      </div>

      {/* 5. BOTTOM PLAYER BAR (Rule 30: Draw Pile Left | CENTRED Hand | Discard Pile Right) */}
      <div className="pf-player-bar">
        <div className="pf-pile-stack">
          <button
            type="button"
            className="pf-pile-box"
            data-testid="my-deck-pile"
            onClick={() =>
              setPileModal({
                title: `Your Draw Pile (${pv.me.deckCount} cards remaining)`,
                subtitle: 'Sorted alphabetically so draw order remains hidden.',
                cardIds: pv.me.deckSortedCardIds,
              })
            }
          >
            <span className="pf-pile-count">{pv.me.deckCount}</span>
            <span className="pf-pile-name">Deck</span>
          </button>
        </div>

        <div className="pf-hand-center" data-testid="player-hand">
          {pv.me.hand.map(card => {
            const isPlayable = isMyMain && playableHandUids.has(card.uid);
            const isArmed = armedCardUid === card.uid;
            const isBeingDragged = drag?.active && drag.cardUid === card.uid;
            return (
              <div
                key={card.uid}
                className={`pf-hand-card-wrap ${isArmed ? 'armed' : ''}`}
                style={
                  {
                    '--hand-overlap': `${handOverlap}px`,
                    opacity: isBeingDragged ? 0.25 : 1,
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

        <div className="pf-pile-stack">
          <button
            type="button"
            className="pf-pile-box"
            data-testid="my-discard-pile"
            onClick={() =>
              setPileModal({
                title: `Your Discard Pile (${pv.me.discard.length} cards)`,
                subtitle: 'Cards shown in the order they were played or discarded.',
                cardIds: pv.me.discard.map(c => c.cardId),
              })
            }
          >
            <span className="pf-pile-count">{pv.me.discard.length}</span>
            <span className="pf-pile-name">Discard</span>
          </button>
        </div>
      </div>

      {/* DRAG GHOST (Rule 31) */}
      {drag?.active && (
        <div className="pf-drag-ghost" style={{ left: drag.x, top: drag.y }}>
          <CardFace cardId={drag.cardId} playable />
        </div>
      )}

      {/* LOG-DRIVEN VISUAL FX LAYER (Rule 34) */}
      {fxBanner && (
        <div className="pf-fx-layer">
          <div className={`pf-fx-banner ${fxBanner.tone}`}>{fxBanner.text}</div>
        </div>
      )}

      {toast && <div className="pf-toast">{toast}</div>}

      {/* SLIDE-OVER BATTLE LOG DRAWER (Rule 30) */}
      {logOpen && (
        <div className="pf-drawer" data-testid="log-drawer">
          <div className="pf-drawer-head">
            <strong style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Battle Log ({pv.log.length})
            </strong>
            <button type="button" className="pf-btn pf-btn-sm" onClick={() => setLogOpen(false)}>Close (L)</button>
          </div>
          <div className="pf-drawer-list">
            {[...pv.log].reverse().map((ev: LogEvent) => (
              <div
                key={ev.seq}
                className={`pf-log-item ${
                  ev.kind === 'KO' ? 'ko' : ev.kind === 'ATTACK' || ev.kind === 'DAMAGE' ? 'attack' : ev.kind === 'PRIZE_TAKE' ? 'prize' : ''
                }`}
              >
                <span style={{ color: '#64748b', marginRight: 6 }}>T{ev.turn}</span>
                {ev.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CLICKABLE PILE VIEWER MODAL (Rules 30, 32, 33 — cards, never text lists) */}
      {pileModal && (
        <div className="pf-modal-backdrop" onClick={() => setPileModal(null)}>
          <div className="pf-modal" onClick={e => e.stopPropagation()}>
            <div className="pf-modal-head">
              <div>
                <h2>{pileModal.title}</h2>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{pileModal.subtitle}</div>
              </div>
              <button type="button" className="pf-btn pf-btn-sm" onClick={() => setPileModal(null)}>Close</button>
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
              <button type="button" className="pf-btn" onClick={handleExportBugReport}>Export Match Replay</button>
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
