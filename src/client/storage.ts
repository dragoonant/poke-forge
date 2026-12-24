import type { CupState, DeckEntry, Difficulty, GameState } from '../engine/types';

export const SAVE_KEY = 'pf-save';
export const CUP_KEY = 'pf-cup';
export const CUSTOM_DECKS_KEY = 'pf-decks';
export const PREFS_KEY = 'pf-prefs';

export interface SaveEnvelope {
  version: 1;
  savedAt: string;
  state: GameState;
}

export interface CustomDeckRecord {
  id: string;
  name: string;
  cards: DeckEntry[];
  updatedAt: string;
}

export interface UserPrefs {
  speed: 'full' | 'quick' | 'instant';
  sfxEnabled: boolean;
  musicEnabled: boolean;
  volume: number;
  lastPlayerDeckId: string;
  lastOpponentDeckId: string;
  lastDifficulty: Difficulty;
}

export const DEFAULT_PREFS: UserPrefs = {
  speed: 'full',
  sfxEnabled: true,
  musicEnabled: true,
  volume: 0.7,
  lastPlayerDeckId: 'dragapult-ex',
  lastOpponentDeckId: 'mega-lucario-ex',
  lastDifficulty: 'normal',
};

export interface StorageResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

export function saveMatchSnapshot(state: GameState): StorageResult<void> {
  if (state.winner !== null) {
    clearMatchSave();
    return { ok: true };
  }
  try {
    const env: SaveEnvelope = {
      version: 1,
      savedAt: new Date().toISOString(),
      state,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(env));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: `Browser refused to save match progress (${err instanceof Error ? err.message : 'storage unavailable'}).`,
    };
  }
}

export function readMatchSave(): StorageResult<SaveEnvelope | null> {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { ok: true, value: null };
    const parsed = JSON.parse(raw) as SaveEnvelope;
    if (!parsed || parsed.version !== 1 || !parsed.state || !Array.isArray(parsed.state.players) || parsed.state.players.length !== 2) {
      return { ok: false, error: 'Saved match data is corrupted or incompatible with the current engine.' };
    }
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, error: 'Saved match data could not be parsed (unreadable JSON).' };
  }
}

export function clearMatchSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}

export function saveCupState(cup: CupState | null): StorageResult<void> {
  try {
    if (!cup) {
      localStorage.removeItem(CUP_KEY);
    } else {
      localStorage.setItem(CUP_KEY, JSON.stringify(cup));
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Could not save Cup progress (${String(err)}).` };
  }
}

export function readCupState(): CupState | null {
  try {
    const raw = localStorage.getItem(CUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CupState;
    if (!parsed || !Array.isArray(parsed.matches)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readCustomDecks(): CustomDeckRecord[] {
  try {
    const raw = localStorage.getItem(CUSTOM_DECKS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveCustomDecks(decks: CustomDeckRecord[]): StorageResult<void> {
  try {
    localStorage.setItem(CUSTOM_DECKS_KEY, JSON.stringify(decks));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Could not save custom decks (${String(err)}).` };
  }
}

export function readPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UserPrefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}
