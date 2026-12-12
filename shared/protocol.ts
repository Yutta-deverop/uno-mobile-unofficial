import type { ClientGameState, GameAction, GameEvent, GamePhase, Color } from '../src/game/types';

/** Client -> server messages. */
export type ClientMessage =
  | { type: 'create-room'; clientId: string; name: string; maxPlayers: number; targetScore: number }
  | { type: 'join-room'; clientId: string; name: string; code: string }
  | { type: 'leave-room' }
  | { type: 'set-ready'; ready: boolean }
  | { type: 'start-game' }
  | { type: 'action'; action: GameAction }
  | { type: 'next-round' }
  | { type: 'ping'; t: number };

export interface RoomMember {
  id: string;
  name: string;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface RoomView {
  code: string;
  maxPlayers: number;
  targetScore: number;
  phase: GamePhase;
  members: RoomMember[];
  hostId: string;
  createdAt: number;
}

/** Server -> client messages. */
export type ServerMessage =
  | { type: 'welcome'; code: string; playerId: string; isHost: boolean }
  | { type: 'room'; room: RoomView }
  | { type: 'state'; state: ClientGameState; events: GameEvent[] }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; t: number };

export interface RoomInfo {
  code: string;
  playerId: string;
  isHost: boolean;
  room: RoomView;
}

export type GameMode = 'bot' | 'online' | 'local';

export interface DeclaredColorPayload {
  color: Color;
}

export type { ClientGameState, GameAction, GameEvent, GamePhase };
