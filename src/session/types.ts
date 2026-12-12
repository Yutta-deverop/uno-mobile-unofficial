import type { BotLevel, ClientGameState, GameAction, GameEvent } from '../game/types';
import type { RoomView } from '../../shared/protocol';

/** Connection state shown by the UI. */
export type SessionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface BotGameOptions {
  playerName: string;
  botCount: number; // 1..3
  botLevel: BotLevel;
  targetScore: number;
}

export interface BotGameSession {
  view: ClientGameState | null;
  events: GameEvent[];
  error: string | null;
  start: () => void;
  send: (action: GameAction) => void;
  nextRound: () => void;
  restart: () => void;
}

export interface OnlineGameSession {
  status: SessionStatus;
  view: ClientGameState | null;
  room: RoomView | null;
  youId: string | null;
  isHost: boolean;
  error: string | null;
  events: GameEvent[];
  createRoom: (name: string, maxPlayers: number, targetScore: number) => void;
  joinRoom: (code: string, name: string) => void;
  setReady: (ready: boolean) => void;
  startGame: () => void;
  send: (action: GameAction) => void;
  nextRound: () => void;
  leave: () => void;
}
