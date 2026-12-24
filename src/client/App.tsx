import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DECKS_BY_ID, DECKS_LIST } from '../data/index';
import { apply, createMatch, recordCupResult } from '../engine/index';
import { chooseAction } from '../ai/decider';
import { audioEngine } from '../audio/audio';
import { BattleArena } from './BattleArena';
import type { ActiveFxEvent } from './BattleFxLayer';
import { CardZoom, type ZoomSource, type ZoomState } from './CardZoom';
import { CupScreen } from './CupScreen';
import { DeckBuilder } from './DeckBuilder';
import { DeckPicker, type SelectedDeckInfo } from './DeckPicker';
import { HowToPlayModal } from './HowToPlayModal';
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

  const pumpFx = useCallback(() => {
    if (fxTimerRef.current !== null) return;
    const next = fxQueueRef.current.shift();
    if (!next) {
      setActiveFx(null);
      return;
    }
    setActiveFx(next);
    const baseDur =
      next.kind === 'ko' || next.kind === 'coin'
        ? 780
        : next.kind === 'attack' || next.kind === 'prize'
          ? 640
          : 480;
    const dur = fastMode || prefs.speed === 'instant' ? 10 : prefs.speed === 'quick' ? Math.round(baseDur * 0.45) : baseDur;
    fxTimerRef.current = window.setTimeout(() => {
      fxTimerRef.current = null;
      pumpFx();
    }, dur);
  }, [fastMode, prefs.speed]);

  const enqueueEventsFx = useCallback(
    (events: LogEvent[]) => {
      for (const ev of events) {
        audioEngine.playForEvent(ev);
        if (fastMode || prefs.speed === 'instant') continue;
        const d = ev.data || {};
        if (ev.kind === 'ATTACK') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'attack',
            text: ev.message,
            energyType: d.energyType as ActiveFxEvent['energyType'],
            attackerUid: typeof d.attackerUid === 'string' ? d.attackerUid : undefined,
            targetUid: typeof d.defenderUid === 'string' ? d.defenderUid : undefined,
            seat: ev.seat,
          });
        } else if (ev.kind === 'DAMAGE' || ev.kind === 'COUNTERS') {
          // Merge damage amount into a queued ATTACK if immediately following, else push kinetic hit!
          const prev = fxQueueRef.current[fxQueueRef.current.length - 1];
          const amt = typeof d.amount === 'number' ? d.amount : undefined;
          const tUid = typeof d.targetUid === 'string' ? d.targetUid : undefined;
          if (prev && prev.kind === 'attack' && !prev.amount && amt) {
            prev.amount = amt;
            if (tUid) prev.targetUid = tUid;
          } else if (amt && amt > 0) {
            fxQueueRef.current.push({
              id: fxSeqRef.current++,
              kind: 'damage',
              text: ev.message,
              targetUid: tUid,
              seat: ev.seat,
              amount: amt,
            });
          }
        } else if (ev.kind === 'HEAL') {
          const amt = typeof d.amount === 'number' ? d.amount : undefined;
          if (amt && amt > 0) {
            fxQueueRef.current.push({
              id: fxSeqRef.current++,
              kind: 'heal',
              text: ev.message,
              targetUid: typeof d.targetUid === 'string' ? d.targetUid : undefined,
              seat: ev.seat,
              amount: amt,
            });
          }
        } else if (ev.kind === 'KO') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'ko',
            text: ev.message,
            targetUid: typeof d.koUid === 'string' ? d.koUid : undefined,
            seat: ev.seat,
          });
        } else if (ev.kind === 'PRIZE_TAKE') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'prize',
            text: ev.message,
            seat: ev.seat,
          });
        } else if (ev.kind === 'COIN_TOSS' || ev.kind === 'COIN_FLIP') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'coin',
            text: ev.message,
            seat: ev.seat,
            coinHeads: typeof d.heads === 'boolean' ? d.heads : true,
          });
        } else if (ev.kind === 'EVOLVE') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'evolve',
            text: ev.message,
            targetUid: typeof d.pokemonUid === 'string' ? d.pokemonUid : undefined,
            seat: ev.seat,
          });
        } else if (ev.kind === 'STADIUM_SET') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'stadium',
            text: ev.message,
            seat: ev.seat,
          });
        } else if (ev.kind === 'PLAY_TRAINER') {
          fxQueueRef.current.push({
            id: fxSeqRef.current++,
            kind: 'trainer',
            text: ev.message,
            seat: ev.seat,
          });
        }
      }
      if (fxQueueRef.current.length > 0) pumpFx();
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
      setMatchState(prev => {
        if (!prev) return prev;
        const res = apply(prev, action);
        if (!res.ok) return prev;
        enqueueEventsFx(res.events);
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
        return res.state;
      });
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
      setMatchState(st);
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
    [updatePrefs]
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
    setMatchState(saveInfo.envelope.state);
    setScreen('battle');
  };

  const handleDiscardSave = () => {
    clearMatchSave();
    setSaveInfo({ envelope: null, error: null });
    setConfirmDiscardSave(false);
  };

  const handleExitBattle = () => {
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
        <div className="pf-screen" data-testid="title-screen">
          <div className="pf-screen-inner">
            <div className="pf-hero">
              <div className="pf-stadium-crest">Standard 2026 Championship Arena · 14 Meta Decks · 174 Cards</div>
              <h1 className="pf-title-wordmark">POKE FORGE</h1>
              <p className="pf-subtitle">
                Full Current Standard 60-card, 6-Prize Pokémon TCG arena featuring Mega Evolution ex, Tera, ACE SPEC,
                live tournament archetypes, Deck Builder, and a 3-round Championship Cup against AI.
              </p>

              {/* Rule 22: Continue card naming both sides, turn, whose turn, prizes, and saved time */}
              {saveInfo.envelope && (
                <div className="pf-continue-card" data-testid="continue-card">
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
                    <button type="button" className="pf-btn pf-btn-primary" data-testid="continue-btn" onClick={handleContinueSave}>
                      Continue Match
                    </button>
                    {confirmDiscardSave ? (
                      <>
                        <button type="button" className="pf-btn pf-btn-danger pf-btn-sm" onClick={handleDiscardSave}>
                          Confirm Discard
                        </button>
                        <button type="button" className="pf-btn pf-btn-sm" onClick={() => setConfirmDiscardSave(false)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" className="pf-btn pf-btn-sm" onClick={() => setConfirmDiscardSave(true)}>
                        Discard Save
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Rule 22: Never silent on corrupt save */}
              {saveInfo.error && (
                <div className="pf-continue-card" style={{ borderColor: '#f43f5e' }} data-testid="corrupt-save-notice">
                  <div className="pf-continue-info">
                    <h3 style={{ color: '#fda4af' }}>Saved Match Could Not Be Loaded</h3>
                    <div className="pf-continue-meta">{saveInfo.error}</div>
                  </div>
                  <button type="button" className="pf-btn pf-btn-danger pf-btn-sm" onClick={handleDiscardSave}>
                    Discard Corrupt Save
                  </button>
                </div>
              )}

              <div className="pf-mode-grid">
                <div className="pf-mode-card">
                  <h3>Quick Duel</h3>
                  <p>
                    Pick from 14 live Standard tournament archetypes or your own custom builds and duel Easy, Normal, or Hard AI.
                  </p>
                  <button type="button" className="pf-btn pf-btn-primary" data-testid="open-quick-duel" onClick={() => setScreen('quick-setup')}>
                    Play Quick Duel
                  </button>
                </div>

                <div className="pf-mode-card">
                  <h3>Championship Cup</h3>
                  <p>
                    Enter a 3-round Stadium bracket (Quarterfinal → Semifinal → Final) with persistent tournament progress.
                  </p>
                  <button type="button" className="pf-btn pf-btn-gold" data-testid="open-cup" onClick={() => setScreen('cup')}>
                    {cup && cup.status === 'active' ? `Resume Cup (Round ${cup.currentRound + 1}/3)` : 'Enter Cup Bracket'}
                  </button>
                </div>

                <div className="pf-mode-card">
                  <h3>Deck Builder</h3>
                  <p>
                    Browse all 174 Standard cards, remix any meta list, enforce 60-card &amp; ACE SPEC rules, and save custom decks.
                  </p>
                  <button type="button" className="pf-btn" data-testid="open-deck-builder" onClick={() => setScreen('deck-builder')}>
                    Open Deck Builder ({customDecks.length} saved)
                  </button>
                </div>

                <div className="pf-mode-card">
                  <h3>Rules &amp; Audio</h3>
                  <p>
                    Review Current Standard rules, drag/zoom controls, or test SFX and stadium music on the audio audition page.
                  </p>
                  <div className="pf-mode-card-actions">
                    <button type="button" className="pf-btn pf-btn-sm" onClick={() => setHelpOpen(true)}>How to Play</button>
                    <button
                      type="button"
                      className="pf-btn pf-btn-sm"
                      onClick={() => updatePrefs({ sfxEnabled: !prefs.sfxEnabled, musicEnabled: !prefs.musicEnabled })}
                    >
                      Audio: {prefs.sfxEnabled ? 'On' : 'Muted'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="pf-footer-notice">
                Unofficial, non-commercial fan project by <strong>evilgouki</strong>. Not affiliated with or endorsed by
                The Pokémon Company, Nintendo, Creatures Inc., or GAME FREAK inc. All card text summaries, UI, audio, and
                artwork are original fan-created or locally generated assets.
              </div>
            </div>
          </div>
        </div>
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
          state={matchState}
          humanSeat={0}
          aiBusy={aiBusy}
          activeFx={activeFx}
          prefs={prefs}
          autoPlay={autoMode}
          storageError={storageError}
          onAction={dispatchAction}
          onUpdatePrefs={updatePrefs}
          onExitToMenu={handleExitBattle}
          onMatchFinishAction={() => {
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
