import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DECKS_BY_ID, DECKS_LIST, getCard } from '../data/index';
import { apply, createMatch, query, recordCupResult } from '../engine/index';
import { chooseAction } from '../ai/decider';
import { audioEngine } from '../audio/audio';
import { BattleArena } from './BattleArena';
import type { ActiveFxEvent } from './BattleFxLayer';
import { CardZoom, type ZoomSource, type ZoomState } from './CardZoom';
import { CupScreen } from './CupScreen';
import { DeckBuilder } from './DeckBuilder';
import { DeckPicker, type SelectedDeckInfo } from './DeckPicker';
import { HowToPlayModal } from './HowToPlayModal';
import { TitleScreen } from './TitleScreen';
import {
  clearMatchSave,
  readCupState,
  readCustomDecks,
  readMatchSave,
  readPrefs,
  saveCupState,
  saveCustomDecks,
  saveMatchSnapshot,
  savePrefs,
  type CustomDeckRecord,
  type SaveEnvelope,
  type UserPrefs,
} from './storage';
import type { CupState, Difficulty, GameState, LogEvent, PlayerAction, PokemonInPlay, Seat } from '../engine/types';

type Screen = 'title' | 'quick-setup' | 'deck-builder' | 'cup' | 'battle';

export const App: React.FC = () => {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const autoMode = params.has('auto');
  const fastMode = params.has('fast');

  const [screen, setScreen] = useState<Screen>('title');
  const [matchState, setMatchState] = useState<GameState | null>(null);
  const [displayState, setDisplayState] = useState<GameState | null>(null);
  const [cup, setCup] = useState<CupState | null>(() => readCupState());
  const [customDecks, setCustomDecks] = useState<CustomDeckRecord[]>(() => readCustomDecks());
  const [prefs, setPrefs] = useState<UserPrefs>(() => readPrefs());
  const [saveInfo, setSaveInfo] = useState<{ envelope: SaveEnvelope | null; error: string | null }>(() => {
    const r = readMatchSave();
    return { envelope: r.ok ? r.value ?? null : null, error: r.ok ? null : r.error ?? 'Unreadable save' };
  });
  const [storageError, setStorageError] = useState<string | null>(null);
  const [confirmDiscardSave, setConfirmDiscardSave] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [zoom, setZoom] = useState<ZoomState | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [activeFx, setActiveFx] = useState<ActiveFxEvent | null>(null);

  const matchStateRef = useRef<GameState | null>(null);
  matchStateRef.current = matchState;
  const fxQueueRef = useRef<ActiveFxEvent[]>([]);
  const fxTimerRef = useRef<number | null>(null);
  const fxSeqRef = useRef(1);
  const workerRef = useRef<Worker | null>(null);
  const aiReqIdRef = useRef(0);

  // Rule 24 fallback listeners: block selectstart/contextmenu outside inputs
  useEffect(() => {
    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLElement && el.isContentEditable);

    const onSelect = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const onContext = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    document.addEventListener('selectstart', onSelect);
    document.addEventListener('contextmenu', onContext);
    return () => {
      document.removeEventListener('selectstart', onSelect);
      document.removeEventListener('contextmenu', onContext);
    };
  }, []);

  // Dismiss card zoom on Escape or window blur so it can never linger
  useEffect(() => {
    const clearZoom = () => setZoom(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoom(null);
    };
    window.addEventListener('blur', clearZoom);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('blur', clearZoom);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Dismiss any active card zoom whenever screen or pending modal changes
  useEffect(() => {
    setZoom(null);
  }, [screen, matchState?.pending?.kind, matchState?.pending?.prompt]);
  // Sync audio settings
  useEffect(() => {
    audioEngine.setSettings(prefs.sfxEnabled, prefs.musicEnabled, prefs.volume);
  }, [prefs.sfxEnabled, prefs.musicEnabled, prefs.volume]);

  // Spawn Web Worker for AI (`recipe.md` step 6)
  useEffect(() => {
    try {
      const w = new Worker(new URL('../ai/worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = w;
      return () => {
        w.terminate();
        workerRef.current = null;
      };
    } catch {
      workerRef.current = null;
      return undefined;
    }
  }, []);

  const updatePrefs = useCallback((patch: Partial<UserPrefs>) => {
    setPrefs(prev => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const clearFxQueue = useCallback((syncState: GameState | null) => {
    if (fxTimerRef.current !== null) {
      window.clearTimeout(fxTimerRef.current);
      fxTimerRef.current = null;
    }
    fxQueueRef.current = [];
    setActiveFx(null);
    setDisplayState(syncState);
  }, []);

  const pumpFx = useCallback(() => {
    if (fxTimerRef.current !== null) return;
    const next = fxQueueRef.current.shift();
    if (!next) {
      setActiveFx(null);
      setDisplayState(matchStateRef.current);
      return;
    }
    if (next.boardState) {
      setDisplayState(next.boardState);
    }
    if (next.soundEvents) {
      for (const sev of next.soundEvents) audioEngine.playForEvent(sev);
    }
    setActiveFx(next);
    const baseDur =
      next.durationMs ??
      (next.kind === 'turn-start'
        ? 920
        : next.kind === 'ko' || next.kind === 'coin'
          ? 780
          : next.kind === 'attack' || next.kind === 'prize'
            ? 680
            : 600);
    const dur =
      fastMode || prefs.speed === 'instant'
        ? 10
        : prefs.speed === 'quick'
          ? Math.round(baseDur * 0.45)
          : baseDur;
    fxTimerRef.current = window.setTimeout(() => {
      fxTimerRef.current = null;
      pumpFx();
    }, dur);
  }, [fastMode, prefs.speed]);

  const skipActiveFx = useCallback(() => {
    if (fxTimerRef.current !== null) {
      window.clearTimeout(fxTimerRef.current);
      fxTimerRef.current = null;
      pumpFx();
    }
  }, [pumpFx]);

  const enqueueEventsFx = useCallback(
    (prevState: GameState, nextState: GameState, events: LogEvent[]) => {
      if (fastMode || prefs.speed === 'instant') {
        for (const ev of events) audioEngine.playForEvent(ev);
        setDisplayState(nextState);
        return;
      }

      const queued: ActiveFxEvent[] = [];
      const playedAudio = new Set<LogEvent>();
      const pushBeat = (beat: Omit<ActiveFxEvent, 'id'>, audioEv?: LogEvent) => {
        if (audioEv) playedAudio.add(audioEv);
        queued.push({
          ...beat,
          id: fxSeqRef.current++,
          soundEvents: audioEv ? [audioEv] : undefined,
        });
      };

      const opensHumanModal = nextState.pending !== null && nextState.pending.seat === 0;
      const getMonName = (st: GameState, uid?: string) => {
        if (!uid) return null;
        const loc = query.findPokemon(st, uid);
        return loc ? getCard(loc.pokemon.cardId).name : null;
      };

      for (const ev of events) {
        const d = ev.data || {};
        const isHuman = ev.seat === 0;
        const who = isHuman ? 'YOU' : 'OPPONENT';

        if (ev.kind === 'TURN_START') {
          pushBeat(
            {
              kind: 'turn-start',
              text: isHuman ? 'YOUR TURN' : "OPPONENT'S TURN",
              subtitle: isHuman ? 'Draw 1 card · Your move' : ev.message.replace(/^Turn \d+\s*[—-]\s*/, ''),
              turnNumber: typeof d.turn === 'number' ? d.turn : ev.turn,
              seat: ev.seat,
              durationMs: 920,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'PLAY_TRAINER') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const def = cardId ? getCard(cardId) : null;
          const subtype = typeof d.subtype === 'string' ? d.subtype.toUpperCase() : 'TRAINER';
          pushBeat(
            {
              kind: 'trainer',
              text: ev.message,
              badge: `${who} PLAYED · ${subtype}`,
              cardId,
              effectText: def?.summary,
              seat: ev.seat,
              durationMs: isHuman && opensHumanModal ? 540 : isHuman ? 920 : 1150,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'STADIUM_SET') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const def = cardId ? getCard(cardId) : null;
          pushBeat(
            {
              kind: 'stadium',
              text: ev.message,
              badge: `${who} PLAYED · STADIUM`,
              cardId,
              effectText: def?.summary,
              seat: ev.seat,
              durationMs: isHuman ? 850 : 1100,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'PLAY_BASIC') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const uid = typeof d.uid === 'string' ? d.uid : undefined;
          const def = cardId ? getCard(cardId) : null;
          pushBeat(
            {
              kind: 'play-basic',
              text: ev.message,
              badge: `${who} BENCHED`,
              cardId,
              targetUid: uid,
              effectText: def?.abilities?.[0]
                ? `✦ ${def.abilities[0].name}: ${def.abilities[0].summary}`
                : 'Placed onto the Bench.',
              seat: ev.seat,
              durationMs: isHuman ? 540 : 940,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'ATTACH_ENERGY') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const targetUid = typeof d.targetUid === 'string' ? d.targetUid : undefined;
          const def = cardId ? getCard(cardId) : null;
          const targetName = getMonName(prevState, targetUid) || getMonName(nextState, targetUid);
          pushBeat(
            {
              kind: 'attach-energy',
              text: ev.message,
              badge: `${who} · ENERGY ATTACH`,
              cardId,
              targetUid,
              energyType: def?.supertype === 'Energy' ? def.provides : undefined,
              effectText:
                def?.summary || (targetName ? `Attaching to ${targetName}.` : 'Attaching Energy.'),
              seat: ev.seat,
              durationMs: isHuman ? 820 : 1020,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'ATTACH_TOOL') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const targetUid = typeof d.targetUid === 'string' ? d.targetUid : undefined;
          const def = cardId ? getCard(cardId) : null;
          pushBeat(
            {
              kind: 'attach-tool',
              text: ev.message,
              badge: `${who} · POKÉMON TOOL`,
              cardId,
              targetUid,
              effectText: def?.summary || 'Equipping Pokémon Tool.',
              seat: ev.seat,
              durationMs: isHuman ? 850 : 1050,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'EVOLVE') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const targetUid = typeof d.pokemonUid === 'string' ? d.pokemonUid : undefined;
          const def = cardId ? getCard(cardId) : null;
          const targetName = getMonName(prevState, targetUid);
          pushBeat({
            kind: 'evolve-telegraph',
            text: ev.message,
            badge: `${who} · EVOLUTION`,
            cardId,
            targetUid,
            effectText: targetName
              ? `Evolving ${targetName} into ${def?.name || 'next stage'}!`
              : 'Evolving Pokémon!',
            seat: ev.seat,
            durationMs: isHuman ? 780 : 980,
            boardState: prevState,
          });
          pushBeat(
            {
              kind: 'evolve',
              text: ev.message,
              targetUid,
              seat: ev.seat,
              durationMs: 560,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'ABILITY') {
          const cardId = typeof d.cardId === 'string' ? d.cardId : undefined;
          const pokemonUid =
            typeof d.pokemonUid === 'string'
              ? d.pokemonUid
              : typeof d.uid === 'string'
                ? d.uid
                : undefined;
          const abilityName = typeof d.abilityName === 'string' ? d.abilityName : undefined;
          const def = cardId ? getCard(cardId) : null;
          const abDef =
            def?.abilities?.find(a => a.id === d.abilityId || a.name === abilityName) ||
            def?.abilities?.[0];
          pushBeat(
            {
              kind: 'ability',
              text: ev.message,
              badge: `${who} · ABILITY`,
              subtitle: abilityName ? `✦ ${abilityName}` : def?.supertype === 'Trainer' ? 'Stadium Effect' : 'Ability',
              cardId,
              targetUid: pokemonUid,
              effectText: abDef?.summary || def?.summary || ev.message,
              seat: ev.seat,
              durationMs: isHuman && opensHumanModal ? 600 : isHuman ? 860 : 1080,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'SWITCH' || ev.kind === 'RETREAT') {
          const incomingUid = typeof d.incomingUid === 'string' ? d.incomingUid : undefined;
          const outgoingUid = typeof d.outgoingUid === 'string' ? d.outgoingUid : undefined;
          const incomingCardId = typeof d.incomingCardId === 'string' ? d.incomingCardId : undefined;
          pushBeat(
            {
              kind: 'switch',
              text: ev.message,
              badge: ev.kind === 'RETREAT' ? `${who} · RETREAT` : `${who} · SWITCH`,
              cardId: incomingCardId,
              targetUid: incomingUid,
              sourceUid: outgoingUid,
              effectText:
                ev.kind === 'RETREAT'
                  ? 'Retreating Active and promoting from Bench.'
                  : 'Moving to the Active Spot.',
              seat: ev.seat,
              durationMs: isHuman ? 700 : 960,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'ATTACK') {
          const attackerUid = typeof d.attackerUid === 'string' ? d.attackerUid : undefined;
          const defenderUid = typeof d.defenderUid === 'string' ? d.defenderUid : undefined;
          const attackerCardId = typeof d.attackerCardId === 'string' ? d.attackerCardId : undefined;
          const attackName = typeof d.attackName === 'string' ? d.attackName : 'Attack';
          const def = attackerCardId ? getCard(attackerCardId) : null;
          const atkDef = def?.attacks?.find(a => a.id === d.attackId || a.name === attackName);
          const energyType = d.energyType as ActiveFxEvent['energyType'];

          // Beat 1: Pre-resolution telegraph with card spotlight, attack beam & defender reticle
          pushBeat({
            kind: 'attack-telegraph',
            text: ev.message,
            badge: `${who} · ATTACK`,
            subtitle: atkDef
              ? `${atkDef.name}${atkDef.baseDamage > 0 ? ` (${atkDef.baseDamage}${atkDef.damageModifier || ''})` : ''}`
              : attackName,
            cardId: attackerCardId,
            effectText: atkDef?.summary || ev.message,
            energyType,
            sourceUid: attackerUid,
            attackerUid,
            targetUid: defenderUid,
            seat: ev.seat,
            durationMs: isHuman ? 760 : 1020,
            boardState: prevState,
          });
          // Beat 2: Kinetic attack lunge + impact burst (damage amount merges into this beat)
          pushBeat(
            {
              kind: 'attack',
              text: ev.message,
              energyType,
              attackerUid,
              targetUid: defenderUid,
              seat: ev.seat,
              durationMs: 680,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'DAMAGE' || ev.kind === 'COUNTERS') {
          const prev = queued[queued.length - 1];
          const amt = typeof d.amount === 'number' ? d.amount : undefined;
          const tUid = typeof d.targetUid === 'string' ? d.targetUid : undefined;
          if (prev && prev.kind === 'attack' && !prev.amount && amt && (!tUid || !prev.targetUid || prev.targetUid === tUid)) {
            prev.amount = amt;
            if (tUid) prev.targetUid = tUid;
            prev.soundEvents = [...(prev.soundEvents || []), ev];
            playedAudio.add(ev);
          } else if (amt && amt > 0) {
            pushBeat(
              {
                kind: 'damage',
                text: ev.message,
                targetUid: tUid,
                seat: ev.seat,
                amount: amt,
                durationMs: 760,
                boardState: nextState,
              },
              ev
            );
          }
        } else if (ev.kind === 'HEAL') {
          const amt = typeof d.amount === 'number' ? d.amount : undefined;
          if (amt && amt > 0) {
            pushBeat(
              {
                kind: 'heal',
                text: ev.message,
                targetUid: typeof d.targetUid === 'string' ? d.targetUid : undefined,
                seat: ev.seat,
                amount: amt,
                durationMs: 720,
                boardState: nextState,
              },
              ev
            );
          }
        } else if (ev.kind === 'STATUS') {
          const cond = typeof d.condition === 'string' ? d.condition : 'Status';
          pushBeat(
            {
              kind: 'status',
              text: ev.message,
              targetUid: typeof d.targetUid === 'string' ? d.targetUid : undefined,
              condition: cond,
              seat: ev.seat,
              durationMs: 760,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'KO') {
          pushBeat(
            {
              kind: 'ko',
              text: ev.message,
              targetUid: typeof d.koUid === 'string' ? d.koUid : undefined,
              seat: ev.seat,
              durationMs: 820,
              boardState: prevState,
            },
            ev
          );
        } else if (ev.kind === 'PRIZE_TAKE') {
          pushBeat(
            {
              kind: 'prize',
              text: ev.message,
              seat: ev.seat,
              durationMs: 720,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'COIN_TOSS' || ev.kind === 'COIN_FLIP') {
          pushBeat(
            {
              kind: 'coin',
              text: ev.message,
              seat: ev.seat,
              coinHeads: typeof d.heads === 'boolean' ? d.heads : true,
              durationMs: 820,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'EFFECT_BLOCKED') {
          pushBeat(
            {
              kind: 'blocked',
              text: ev.message,
              seat: ev.seat,
              durationMs: 880,
              boardState: nextState,
            },
            ev
          );
        } else if (ev.kind === 'DISCARD' && !isHuman) {
          pushBeat(
            {
              kind: 'discard',
              text: ev.message,
              seat: ev.seat,
              durationMs: 720,
              boardState: nextState,
            },
            ev
          );
        }
      }

      // Play non-visual audio events (e.g., DRAW, DECK_SHUFFLE) immediately
      for (const ev of events) {
        if (!playedAudio.has(ev)) audioEngine.playForEvent(ev);
      }

      if (queued.length > 0) {
        fxQueueRef.current.push(...queued);
        pumpFx();
      } else {
        setDisplayState(nextState);
      }
    },
    [fastMode, prefs.speed, pumpFx]
  );

  // Music tier director
  useEffect(() => {
    if (screen !== 'battle' || !matchState) {
      audioEngine.playMusic('music-calm');
      return;
    }
    if (matchState.winner !== null) {
      audioEngine.playMusic(matchState.winner === 0 ? 'music-victory' : 'music-defeat');
      return;
    }
    const minPrizes = Math.min(
      matchState.players[0].prizes.filter(Boolean).length,
      matchState.players[1].prizes.filter(Boolean).length
    );
    audioEngine.playMusic(minPrizes <= 2 ? 'music-tense' : 'music-battle');
  }, [screen, matchState]);

  const dispatchAction = useCallback(
    (action: PlayerAction) => {
      setZoom(null);
      const prev = matchStateRef.current;
      if (!prev) return;
      const res = apply(prev, action);
      if (!res.ok) return;

      matchStateRef.current = res.state;
      setMatchState(res.state);
      enqueueEventsFx(prev, res.state, res.events);

      const saved = saveMatchSnapshot(res.state);
      if (!saved.ok) setStorageError(saved.error || 'Could not save match.');
      else setStorageError(null);

      if (res.state.winner !== null) {
        setSaveInfo({ envelope: null, error: null });
        if (res.state.config.mode === 'cup') {
          setCup(cur => {
            if (!cur) return cur;
            const nextCup = recordCupResult(cur, res.state.winner === 0);
            saveCupState(nextCup);
            return nextCup;
          });
        }
      }
    },
    [enqueueEventsFx]
  );

  // AI turn / pending driver (waits for FX to finish! Rule 34 & gotchas.md)
  useEffect(() => {
    if (screen !== 'battle' || !matchState || matchState.winner !== null) return;
    if (activeFx !== null) return;

    const actingSeat: Seat = matchState.pending ? matchState.pending.seat : matchState.activeSeat;
    const isAiTurn = autoMode || actingSeat === 1;
    if (!isAiTurn) return;

    setAiBusy(true);
    const delay = fastMode ? 8 : prefs.speed === 'instant' ? 25 : prefs.speed === 'quick' ? 180 : 380;
    const reqId = ++aiReqIdRef.current;

    const timer = window.setTimeout(() => {
      const diff: Difficulty = matchState.config.difficulty || 'normal';
      const worker = workerRef.current;
      if (worker && !fastMode) {
        const onMsg = (ev: MessageEvent) => {
          if (ev.data?.id !== reqId) return;
          worker.removeEventListener('message', onMsg);
          setAiBusy(false);
          dispatchAction(ev.data.action);
        };
        worker.addEventListener('message', onMsg);
        worker.postMessage({ id: reqId, state: matchState, seat: actingSeat, difficulty: diff });
      } else {
        const res = chooseAction(matchState, actingSeat, diff);
        setAiBusy(false);
        dispatchAction(res.action);
      }
    }, delay);

    return () => {
      clearTimeout(timer);
      setAiBusy(false);
    };
  }, [screen, matchState, activeFx, autoMode, fastMode, prefs.speed, dispatchAction]);

  const startNewMatch = useCallback(
    (player: SelectedDeckInfo, opponent: SelectedDeckInfo, difficulty: Difficulty, mode: 'quick' | 'cup' = 'quick', cupRound?: number) => {
      const st = createMatch({
        seed: Math.floor(Date.now() % 1000000),
        decks: [player.cards, opponent.cards],
        deckIds: [player.id, opponent.id],
        deckNames: [player.name, opponent.name],
        names: ['You', opponent.name],
        difficulty,
        mode,
        cupRound,
      });
      matchStateRef.current = st;
      setMatchState(st);
      clearFxQueue(st);
      const saved = saveMatchSnapshot(st);
      if (!saved.ok) setStorageError(saved.error || 'Storage unavailable.');
      else {
        setStorageError(null);
        const r = readMatchSave();
        setSaveInfo({ envelope: r.ok ? r.value ?? null : null, error: null });
      }
      if (mode === 'quick') {
        updatePrefs({ lastPlayerDeckId: player.id, lastOpponentDeckId: opponent.id, lastDifficulty: difficulty });
      }
      setScreen('battle');
    },
    [clearFxQueue, updatePrefs]
  );

  // ?auto&fast read-only hook for automated all-deck Playwright sweep (`gotchas.md`)
  useEffect(() => {
    if (!autoMode) return;
    const d0Idx = Number(params.get('d0') || 0) % DECKS_LIST.length;
    const d1Idx = Number(params.get('d1') || 1) % DECKS_LIST.length;
    const d0 = DECKS_LIST[d0Idx];
    const d1 = DECKS_LIST[d1Idx];
    startNewMatch(
      { id: d0.id, name: d0.name, cards: d0.cards },
      { id: d1.id, name: d1.name, cards: d1.cards },
      'normal',
      'quick'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Expose minimal read-only inspection hook for Playwright persistence & auto tests
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__pokeForge = {
      getStateSummary: () =>
        matchState
          ? {
              turn: matchState.turn,
              phase: matchState.phase,
              activeSeat: matchState.activeSeat,
              logLength: matchState.log.length,
              actionCount: matchState.actionHistory.length,
              handCount: matchState.players[0].hand.length,
              winner: matchState.winner,
            }
          : null,
    };
  }, [matchState]);

  const handleContinueSave = () => {
    if (!saveInfo.envelope) return;
    matchStateRef.current = saveInfo.envelope.state;
    setMatchState(saveInfo.envelope.state);
    clearFxQueue(saveInfo.envelope.state);
    setScreen('battle');
  };

  const handleDiscardSave = () => {
    clearMatchSave();
    setSaveInfo({ envelope: null, error: null });
    setConfirmDiscardSave(false);
  };

  const handleExitBattle = () => {
    clearFxQueue(null);
    const r = readMatchSave();
    setSaveInfo({ envelope: r.ok ? r.value ?? null : null, error: r.ok ? null : r.error ?? null });
    setScreen('title');
  };

  const handlePlayCupRound = (activeCup: CupState) => {
    const match = activeCup.matches[activeCup.currentRound];
    const oppDeck = DECKS_BY_ID[match.opponentDeckId] || DECKS_LIST[0];
    const myCards = activeCup.customDeck || DECKS_BY_ID[activeCup.playerDeckId]?.cards || DECKS_LIST[0].cards;
    startNewMatch(
      { id: activeCup.playerDeckId, name: activeCup.playerDeckName, cards: myCards },
      { id: oppDeck.id, name: match.opponentName, cards: oppDeck.cards },
      match.difficulty,
      'cup',
      activeCup.currentRound
    );
  };

  const handleHoverZoom = useCallback(
    (cardId: string, rect: DOMRect, pokemon?: PokemonInPlay, maxHp?: number, source: ZoomSource = 'hover') => {
      setZoom({ cardId, rect, pokemon, maxHp, source });
    },
    []
  );

  const handleHoverLeave = useCallback(() => {
    setZoom(null);
  }, []);

  return (
    <>
      {screen === 'title' && (
        <TitleScreen
          saveInfo={saveInfo}
          cup={cup}
          customDecksCount={customDecks.length}
          prefs={prefs}
          confirmDiscardSave={confirmDiscardSave}
          onSetConfirmDiscardSave={setConfirmDiscardSave}
          onContinueSave={handleContinueSave}
          onDiscardSave={handleDiscardSave}
          onOpenQuickDuel={() => setScreen('quick-setup')}
          onOpenCup={() => setScreen('cup')}
          onOpenDeckBuilder={() => setScreen('deck-builder')}
          onOpenHelp={() => setHelpOpen(true)}
          onToggleAudio={() => updatePrefs({ sfxEnabled: !prefs.sfxEnabled, musicEnabled: !prefs.musicEnabled })}
          onHoverZoom={handleHoverZoom}
          onHoverLeave={handleHoverLeave}
        />
      )}

      {screen === 'quick-setup' && (
        <DeckPicker
          customDecks={customDecks}
          initialPlayerDeckId={prefs.lastPlayerDeckId}
          initialOpponentDeckId={prefs.lastOpponentDeckId}
          initialDifficulty={prefs.lastDifficulty}
          hasActiveSave={saveInfo.envelope !== null}
          onStartDuel={(p, o, diff) => startNewMatch(p, o, diff, 'quick')}
          onBack={() => setScreen('title')}
          onHoverZoom={(id, r, src) => handleHoverZoom(id, r, undefined, undefined, src)}
          onHoverLeave={handleHoverLeave}
        />
      )}

      {screen === 'deck-builder' && (
        <DeckBuilder
          customDecks={customDecks}
          onSaveCustomDecks={next => {
            setCustomDecks(next);
            saveCustomDecks(next);
          }}
          onBack={() => setScreen('title')}
          onHoverZoom={(id, r, src) => handleHoverZoom(id, r, undefined, undefined, src)}
          onHoverLeave={handleHoverLeave}
        />
      )}

      {screen === 'cup' && (
        <CupScreen
          cup={cup}
          customDecks={customDecks}
          onStartNewCup={next => {
            setCup(next);
            saveCupState(next);
          }}
          onPlayCurrentRound={handlePlayCupRound}
          onAbandonCup={() => {
            setCup(null);
            saveCupState(null);
          }}
          onBack={() => setScreen('title')}
          onHoverZoom={(id, r, src) => handleHoverZoom(id, r, undefined, undefined, src)}
          onHoverLeave={handleHoverLeave}
        />
      )}

      {screen === 'battle' && matchState && (
        <BattleArena
          state={activeFx?.boardState ?? displayState ?? matchState}
          humanSeat={0}
          aiBusy={aiBusy}
          activeFx={activeFx}
          prefs={prefs}
          autoPlay={autoMode}
          storageError={storageError}
          onAction={dispatchAction}
          onSkipFx={skipActiveFx}
          onUpdatePrefs={updatePrefs}
          onExitToMenu={handleExitBattle}
          onMatchFinishAction={() => {
            clearFxQueue(null);
            if (matchState.config.mode === 'cup') setScreen('cup');
            else setScreen('title');
          }}
          onOpenHelp={() => setHelpOpen(true)}
          onHoverZoom={handleHoverZoom}
          onHoverLeave={handleHoverLeave}
        />
      )}

      {helpOpen && <HowToPlayModal onClose={() => setHelpOpen(false)} />}
      <CardZoom zoom={zoom} />
    </>
  );
};
