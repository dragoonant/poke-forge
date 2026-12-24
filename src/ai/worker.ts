import { chooseAction } from './decider';
import type { Difficulty, GameState, Seat } from '../engine/types';

export interface WorkerRequest {
  id: number;
  state: GameState;
  seat: Seat;
  difficulty: Difficulty;
}

export interface WorkerResponse {
  id: number;
  action: ReturnType<typeof chooseAction>['action'];
  score: number;
  fallback: boolean;
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const { id, state, seat, difficulty } = ev.data;
  const result = chooseAction(state, seat, difficulty);
  const resp: WorkerResponse = {
    id,
    action: result.action,
    score: result.score,
    fallback: result.fallback,
  };
  self.postMessage(resp);
};
