import type {
  ActionResult,
  ClientGameState,
  GameAction,
  GameEvent,
  GamePhase,
  GameState,
  PlayerConfig,
} from '../src/game/types';
import type { RoomMember, RoomView, ServerMessage } from '../shared/protocol';

/** Only the engine surface the server needs. Injected so tests need no engine. */
export interface RoomEngine {
  createGame(players: PlayerConfig[], options?: { targetScore?: number; roomId?: string }): GameState;
  startRound(state: GameState): GameState;
  beginNextRound(state: GameState): GameState;
  applyAction(state: GameState, action: GameAction): ActionResult;
  toClientView(state: GameState, viewerId: string): ClientGameState;
}

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULT_GRACE_MS = 60_000;
export const DEFAULT_ROOM_TTL_MS = 10 * 60_000;
export const DEFAULT_CREATE_LIMIT = 5;
export const DEFAULT_CREATE_WINDOW_MS = 60_000;
export const DEFAULT_MAX_ROOMS = 500;

const VALID_TARGET_SCORES = [100, 300, 500] as const;
const TURN_ACTION_TYPES: ReadonlySet<GameAction['type']> = new Set([
  'play',
  'draw',
  'pass',
  'chooseColor',
  'challenge',
  'acceptWild4',
]);
const GAME_ACTION_TYPES: ReadonlySet<GameAction['type']> = new Set([
  'play',
  'draw',
  'pass',
  'chooseColor',
  'callUno',
  'challenge',
  'acceptWild4',
  'nextRound',
]);

export const ERROR_MESSAGES: Record<string, string> = {
  E_BAD_REQUEST: 'リクエストの形式が正しくありません。',
  E_CLIENT_ID_INVALID: '接続IDが不正です。',
  E_NAME_INVALID: '名前を1〜16文字で入力してください。',
  E_CODE_INVALID: 'ルームコードは4文字です。',
  E_ROOM_NOT_FOUND: 'そのルームは見つかりません。コードを確認してください。',
  E_ROOM_FULL: 'このルームは満員です。',
  E_GAME_IN_PROGRESS: 'このルームは対戦中です。参加できません。',
  E_ALREADY_IN_ROOM: 'すでに別のルームに参加しています。先に退出してください。',
  E_NOT_IN_ROOM: 'ルームに参加していません。',
  E_NOT_HOST: 'ホストだけが実行できます。',
  E_NOT_ENOUGH_PLAYERS: '開始するには2人以上必要です。',
  E_NOT_ALL_READY: '全員が準備完了になるまで開始できません。',
  E_ALREADY_STARTED: 'すでに対戦が始まっています。',
  E_INVALID_PHASE: '今はその操作ができません。',
  E_RATE_LIMIT: 'ルーム作成の回数が多すぎます。少し待ってからお試しください。',
  E_TOO_MANY_ROOMS: 'サーバーが混雑しています。しばらくしてからお試しください。',
  E_SERVER_ERROR: 'サーバーでエラーが発生しました。',
  E_NOT_YOUR_TURN: 'あなたの手番ではありません。',
  E_UNKNOWN_PLAYER: 'このルームのプレイヤーではありません。',
  E_CARD_NOT_IN_HAND: 'そのカードは手札にありません。',
  E_ILLEGAL_PLAY: 'そのカードは出せません。',
  E_WILD4_ILLEGAL: '同色のカードを持っているためワイルドドロー4は出せません。',
  E_CANNOT_DRAW: '今は山札から引けません。',
  E_CANNOT_PASS: '今はパスできません。',
  E_NO_CHALLENGE: '挑戦できる状況ではありません。',
  E_NO_UNO: 'UNOを宣言できません。',
  E_ILLEGAL_ACTION: '不正な操作です。',
  E_EMPTY_PILE: '山札が空で引けません。',
};

export interface RoomMemberState {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
}

export interface RoomStoreOptions {
  engine: RoomEngine;
  /** Called once per outgoing message, keyed by stable player id (clientId). */
  send: (playerId: string, message: ServerMessage) => void;
  rng?: () => number;
  now?: () => number;
  /** Lobby seat hold after a disconnect. */
  graceMs?: number;
  /** Room lifetime with zero connected sockets. */
  roomTtlMs?: number;
  maxRooms?: number;
  createLimit?: number;
  createWindowMs?: number;
}

export type StoreResult =
  | { ok: true; playerId: string; code: string; reattached: boolean }
  | { ok: false; code: string; message: string };

export class Room {
  readonly code: string;
  readonly maxPlayers: number;
  readonly targetScore: number;
  readonly createdAt: number;
  readonly members = new Map<string, RoomMemberState>();
  hostId: string;
  state: GameState | null = null;

  constructor(params: {
    code: string;
    maxPlayers: number;
    targetScore: number;
    createdAt: number;
    host: { id: string; name: string };
  }) {
    this.code = params.code;
    this.maxPlayers = params.maxPlayers;
    this.targetScore = params.targetScore;
    this.createdAt = params.createdAt;
    this.hostId = params.host.id;
    this.members.set(params.host.id, {
      id: params.host.id,
      name: params.host.name,
      ready: true,
      connected: true,
    });
  }

  get phase(): GamePhase {
    return this.state ? this.state.phase : 'lobby';
  }

  connectedCount(): number {
    let count = 0;
    for (const member of this.members.values()) {
      if (member.connected) count += 1;
    }
    return count;
  }

  promoteHost(): void {
    const all = [...this.members.values()];
    const next = all.find((member) => member.connected) ?? all[0];
    this.hostId = next ? next.id : '';
  }

  toView(): RoomView {
    const members: RoomMember[] = [...this.members.values()].map((member) => ({
      id: member.id,
      name: member.name,
      isBot: false,
      ready: member.ready,
      connected: member.connected,
      isHost: member.id === this.hostId,
    }));
    return {
      code: this.code,
      maxPlayers: this.maxPlayers,
      targetScore: this.targetScore,
      phase: this.phase,
      members,
      hostId: this.hostId,
      createdAt: this.createdAt,
    };
  }
}

/**
 * Authoritative room manager. It owns membership, turn validation and
 * per-player state fan-out; socket transport is injected through `send`.
 */
export class RoomStore {
  private readonly engine: RoomEngine;
  private readonly sendMessage: RoomStoreOptions['send'];
  private readonly rng: () => number;
  private readonly clock: () => number;
  private readonly graceMs: number;
  private readonly roomTtlMs: number;
  private readonly maxRooms: number;
  private readonly createLimit: number;
  private readonly createWindowMs: number;

  private readonly rooms = new Map<string, Room>();
  private readonly membership = new Map<string, string>();
  private readonly removalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly gcTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly createAttempts = new Map<string, number[]>();

  constructor(options: RoomStoreOptions) {
    this.engine = options.engine;
    this.sendMessage = options.send;
    this.rng = options.rng ?? Math.random;
    this.clock = options.now ?? Date.now;
    this.graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
    this.roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
    this.maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
    this.createLimit = options.createLimit ?? DEFAULT_CREATE_LIMIT;
    this.createWindowMs = options.createWindowMs ?? DEFAULT_CREATE_WINDOW_MS;
  }

  roomCount(): number {
    return this.rooms.size;
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  getRoomView(code: string): RoomView | undefined {
    return this.getRoom(code)?.toView();
  }

  isMember(playerId: string, code?: string): boolean {
    const found = this.membership.get(playerId);
    return Boolean(found && (code === undefined || found === code.toUpperCase()));
  }

  createRoom(input: {
    clientId: string;
    name: string;
    maxPlayers: number;
    targetScore: number;
  }): StoreResult {
    const clientId = input.clientId;
    if (!isValidClientId(clientId)) return this.fail(clientId, 'E_CLIENT_ID_INVALID');

    const name = normalizeName(input.name);
    if (!name) return this.fail(clientId, 'E_NAME_INVALID');
    if (!Number.isInteger(input.maxPlayers) || input.maxPlayers < 2 || input.maxPlayers > 4) {
      return this.fail(clientId, 'E_BAD_REQUEST', '人数は2〜4人で指定してください。');
    }
    if (!(VALID_TARGET_SCORES as readonly number[]).includes(input.targetScore)) {
      return this.fail(clientId, 'E_BAD_REQUEST', '目標点は100 / 300 / 500のいずれかです。');
    }
    if (this.membership.has(clientId)) return this.fail(clientId, 'E_ALREADY_IN_ROOM');
    if (!this.allowCreate(clientId)) return this.fail(clientId, 'E_RATE_LIMIT');
    if (this.rooms.size >= this.maxRooms) return this.fail(clientId, 'E_TOO_MANY_ROOMS');

    const code = this.generateCode();
    if (!code) return this.fail(clientId, 'E_TOO_MANY_ROOMS');

    const room = new Room({
      code,
      maxPlayers: input.maxPlayers,
      targetScore: input.targetScore,
      createdAt: this.clock(),
      host: { id: clientId, name },
    });
    this.rooms.set(code, room);
    this.membership.set(clientId, code);
    this.cancelGc(code);

    this.sendMessage(clientId, {
      type: 'welcome',
      code,
      playerId: clientId,
      isHost: true,
    });
    this.broadcastRoom(room);

    return { ok: true, playerId: clientId, code, reattached: false };
  }

  joinRoom(input: { clientId: string; name: string; code: string }): StoreResult {
    const clientId = input.clientId;
    if (!isValidClientId(clientId)) return this.fail(clientId, 'E_CLIENT_ID_INVALID');

    const code = normalizeCode(input.code);
    if (!code) return this.fail(clientId, 'E_CODE_INVALID');

    const room = this.rooms.get(code);
    if (!room) return this.fail(clientId, 'E_ROOM_NOT_FOUND');

    const existing = room.members.get(clientId);
    if (existing) {
      // Reattach: same clientId keeps the seat, ready flag and score.
      const previousCode = this.membership.get(clientId);
      if (previousCode && previousCode !== code) {
        return this.fail(clientId, 'E_ALREADY_IN_ROOM');
      }
      this.membership.set(clientId, code);
      this.cancelRemoval(code, clientId);
      this.cancelGc(code);
      existing.connected = true;

      this.sendMessage(clientId, {
        type: 'welcome',
        code,
        playerId: clientId,
        isHost: room.hostId === clientId,
      });
      this.sendMessage(clientId, { type: 'room', room: room.toView() });
      this.broadcastRoom(room, clientId);
      this.sendStateTo(room, clientId, []);
      return { ok: true, playerId: clientId, code, reattached: true };
    }

    if (this.membership.has(clientId)) return this.fail(clientId, 'E_ALREADY_IN_ROOM');

    const name = normalizeName(input.name);
    if (!name) return this.fail(clientId, 'E_NAME_INVALID');
    if (room.state || room.phase !== 'lobby') return this.fail(clientId, 'E_GAME_IN_PROGRESS');
    if (room.members.size >= room.maxPlayers) return this.fail(clientId, 'E_ROOM_FULL');

    room.members.set(clientId, { id: clientId, name, ready: false, connected: true });
    this.membership.set(clientId, code);
    this.cancelGc(code);
    if (!room.hostId) room.hostId = clientId;

    this.sendMessage(clientId, {
      type: 'welcome',
      code,
      playerId: clientId,
      isHost: room.hostId === clientId,
    });
    this.broadcastRoom(room);

    return { ok: true, playerId: clientId, code, reattached: false };
  }

  setReady(playerId: string, ready: boolean): void {
    const room = this.roomOf(playerId);
    if (!room) return this.failSilently(playerId, 'E_NOT_IN_ROOM');
    const member = room.members.get(playerId);
    if (!member) return this.failSilently(playerId, 'E_NOT_IN_ROOM');
    if (room.phase !== 'lobby') {
      return this.failSilently(playerId, 'E_INVALID_PHASE', '対戦中は準備状態を変更できません。');
    }
    member.ready = Boolean(ready);
    this.broadcastRoom(room);
  }

  startGame(playerId: string): void {
    const room = this.roomOf(playerId);
    if (!room) return this.failSilently(playerId, 'E_NOT_IN_ROOM');
    if (room.hostId !== playerId) return this.failSilently(playerId, 'E_NOT_HOST');
    if (room.state && room.phase !== 'lobby') return this.failSilently(playerId, 'E_ALREADY_STARTED');
    if (room.members.size < 2) return this.failSilently(playerId, 'E_NOT_ENOUGH_PLAYERS');
    if (room.members.size > room.maxPlayers) return this.failSilently(playerId, 'E_ROOM_FULL');

    for (const member of room.members.values()) {
      if (member.id !== room.hostId && (!member.ready || !member.connected)) {
        return this.failSilently(playerId, 'E_NOT_ALL_READY');
      }
    }

    try {
      const players: PlayerConfig[] = [...room.members.values()].map((member) => ({
        id: member.id,
        name: member.name,
        isBot: false,
      }));
      const created = this.engine.createGame(players, {
        targetScore: room.targetScore,
        roomId: room.code,
      });
      room.state = this.engine.startRound(created);
      for (const member of room.members.values()) member.ready = false;
    } catch (error) {
      console.error('[rooms] startGame failed', error);
      return this.failSilently(playerId, 'E_SERVER_ERROR');
    }

    this.broadcastRoom(room);
    this.broadcastState(room, roundStartedEvents(room.state));
  }

  /**
   * Apply a client action with the authoritative playerId. Returns the engine
   * result for tests; transport errors are reported through `send`.
   */
  applyAction(playerId: string, action: GameAction): ActionResult | null {
    const room = this.roomOf(playerId);
    if (!room) {
      this.failSilently(playerId, 'E_NOT_IN_ROOM');
      return null;
    }
    const state = room.state;
    if (!state) {
      this.failSilently(playerId, 'E_INVALID_PHASE', 'まだ対戦が始まっていません。');
      return null;
    }
    if (state.phase !== 'playing' && state.phase !== 'choosing-initial-color') {
      this.failSilently(playerId, 'E_INVALID_PHASE');
      return null;
    }
    if (!action || typeof action !== 'object' || !GAME_ACTION_TYPES.has(action.type)) {
      this.failSilently(playerId, 'E_ILLEGAL_ACTION');
      return null;
    }
    if (action.type === 'nextRound') {
      this.failSilently(playerId, 'E_ILLEGAL_ACTION', 'next-round メッセージを使用してください。');
      return null;
    }

    if (TURN_ACTION_TYPES.has(action.type)) {
      const current = state.players[state.currentPlayerIndex];
      if (!current || current.id !== playerId) {
        this.failSilently(playerId, 'E_NOT_YOUR_TURN');
        return null;
      }
    }

    const previousPhase = state.phase;
    const safeAction = { ...action, playerId } as GameAction;
    let result: ActionResult;
    try {
      result = this.engine.applyAction(state, safeAction);
    } catch (error) {
      console.error('[rooms] applyAction failed', error);
      this.failSilently(playerId, 'E_SERVER_ERROR');
      return null;
    }

    if (!result.ok) {
      const message = ERROR_MESSAGES[result.code] ?? result.error ?? ERROR_MESSAGES.E_SERVER_ERROR;
      this.sendMessage(playerId, { type: 'error', code: result.code, message });
      return result;
    }

    room.state = result.state;
    if (room.phase !== previousPhase) this.broadcastRoom(room);
    this.broadcastState(room, result.events);
    return result;
  }

  nextRound(playerId: string): void {
    const room = this.roomOf(playerId);
    if (!room) return this.failSilently(playerId, 'E_NOT_IN_ROOM');
    if (room.hostId !== playerId) return this.failSilently(playerId, 'E_NOT_HOST');
    const state = room.state;
    if (!state) return this.failSilently(playerId, 'E_INVALID_PHASE');
    if (state.phase !== 'round-over') {
      return this.failSilently(playerId, 'E_INVALID_PHASE', 'ラウンド終了後にだけ次へ進めます。');
    }

    let next: GameState;
    try {
      next = this.engine.beginNextRound(state);
    } catch (error) {
      console.error('[rooms] beginNextRound failed', error);
      return this.failSilently(playerId, 'E_SERVER_ERROR');
    }

    room.state = next;
    for (const member of room.members.values()) member.ready = false;
    this.broadcastRoom(room);
    this.broadcastState(room, roundStartedEvents(next));
  }

  leaveRoom(playerId: string): void {
    const room = this.roomOf(playerId);
    if (!room) return this.failSilently(playerId, 'E_NOT_IN_ROOM');

    // Mid-game: keep the seat so the client can rejoin, but mark it away.
    // Membership is released so the player may create/join another room.
    if (room.state) {
      const member = room.members.get(playerId);
      if (member) member.connected = false;
      if (this.membership.get(playerId) === room.code) this.membership.delete(playerId);
      this.broadcastRoom(room);
      if (room.connectedCount() === 0) this.scheduleGc(room.code);
      return;
    }

    this.cancelRemoval(room.code, playerId);
    this.removeMember(room, playerId);
    this.broadcastRoom(room);
    if (room.members.size === 0) {
      this.deleteRoom(room.code);
    } else if (!room.members.has(room.hostId)) {
      room.promoteHost();
      this.broadcastRoom(room);
    }
  }

  /** Called when a transport socket closes. */
  disconnect(playerId: string): void {
    const room = this.roomOf(playerId);
    if (!room) return;
    const member = room.members.get(playerId);
    if (!member || !member.connected) {
      if (room.connectedCount() === 0) this.scheduleGc(room.code);
      return;
    }

    member.connected = false;
    this.broadcastRoom(room);
    if (room.connectedCount() === 0) this.scheduleGc(room.code);

    if (!room.state) {
      this.scheduleLobbyRemoval(room.code, playerId);
    }
  }

  destroy(): void {
    for (const timer of this.removalTimers.values()) clearTimeout(timer);
    for (const timer of this.gcTimers.values()) clearTimeout(timer);
    this.removalTimers.clear();
    this.gcTimers.clear();
    this.rooms.clear();
    this.membership.clear();
    this.createAttempts.clear();
  }

  // ---------------------------------------------------------------- internals

  private roomOf(playerId: string): Room | undefined {
    const code = this.membership.get(playerId);
    if (!code) return undefined;
    const room = this.rooms.get(code);
    if (!room) {
      this.membership.delete(playerId);
      return undefined;
    }
    return room;
  }

  private fail(playerId: string, code: string, message?: string): StoreResult {
    const text = message ?? ERROR_MESSAGES[code] ?? ERROR_MESSAGES.E_SERVER_ERROR;
    this.sendMessage(playerId, { type: 'error', code, message: text });
    return { ok: false, code, message: text };
  }

  private failSilently(playerId: string, code: string, message?: string): void {
    this.sendMessage(playerId, {
      type: 'error',
      code,
      message: message ?? ERROR_MESSAGES[code] ?? ERROR_MESSAGES.E_SERVER_ERROR,
    });
  }

  private allowCreate(clientId: string): boolean {
    const now = this.clock();
    const recent = (this.createAttempts.get(clientId) ?? []).filter(
      (at) => now - at < this.createWindowMs,
    );
    if (recent.length >= this.createLimit) {
      this.createAttempts.set(clientId, recent);
      return false;
    }
    recent.push(now);
    this.createAttempts.set(clientId, recent);
    return true;
  }

  private generateCode(): string | null {
    for (let i = 0; i < 2000; i += 1) {
      let code = '';
      for (let n = 0; n < 4; n += 1) {
        const index = Math.floor(this.rng() * ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[Math.min(ROOM_CODE_ALPHABET.length - 1, Math.max(0, index))];
      }
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  private broadcastRoom(room: Room, exceptPlayerId?: string): void {
    const message: ServerMessage = { type: 'room', room: room.toView() };
    for (const member of room.members.values()) {
      if (!member.connected) continue;
      if (exceptPlayerId && member.id === exceptPlayerId) continue;
      this.sendMessage(member.id, message);
    }
  }

  private broadcastState(room: Room, events: GameEvent[]): void {
    if (!room.state) return;
    for (const member of room.members.values()) {
      if (!member.connected) continue;
      this.sendStateTo(room, member.id, events);
    }
  }

  private sendStateTo(room: Room, playerId: string, events: GameEvent[]): void {
    if (!room.state) return;
    try {
      const view = this.engine.toClientView(room.state, playerId);
      this.sendMessage(playerId, { type: 'state', state: view, events });
    } catch (error) {
      console.error('[rooms] toClientView failed', error);
      this.failSilently(playerId, 'E_SERVER_ERROR');
    }
  }

  private scheduleLobbyRemoval(code: string, playerId: string): void {
    const key = `${code}:${playerId}`;
    if (this.removalTimers.has(key)) return;
    const timer = setTimeout(() => {
      this.removalTimers.delete(key);
      const room = this.rooms.get(code);
      if (!room || room.state) return;
      const member = room.members.get(playerId);
      if (!member || member.connected) return;

      this.removeMember(room, playerId);
      if (room.members.size === 0) {
        this.deleteRoom(code);
        return;
      }
      if (!room.members.has(room.hostId)) room.promoteHost();
      this.broadcastRoom(room);
    }, this.graceMs);
    unrefTimer(timer);
    this.removalTimers.set(key, timer);
  }

  private cancelRemoval(code: string, playerId: string): void {
    const key = `${code}:${playerId}`;
    const timer = this.removalTimers.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.removalTimers.delete(key);
    }
  }

  private removeMember(room: Room, playerId: string): void {
    this.cancelRemoval(room.code, playerId);
    room.members.delete(playerId);
    if (this.membership.get(playerId) === room.code) this.membership.delete(playerId);
    if (room.hostId === playerId) room.promoteHost();
  }

  private scheduleGc(code: string): void {
    if (this.gcTimers.has(code)) return;
    const timer = setTimeout(() => {
      this.gcTimers.delete(code);
      const room = this.rooms.get(code);
      if (!room) return;
      if (room.connectedCount() > 0) return;
      this.deleteRoom(code);
    }, this.roomTtlMs);
    unrefTimer(timer);
    this.gcTimers.set(code, timer);
  }

  private cancelGc(code: string): void {
    const timer = this.gcTimers.get(code);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.gcTimers.delete(code);
    }
  }

  private deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const member of room.members.values()) {
      this.cancelRemoval(code, member.id);
      if (this.membership.get(member.id) === code) this.membership.delete(member.id);
    }
    this.cancelGc(code);
    this.rooms.delete(code);
  }
}

export function createRoomStore(options: RoomStoreOptions): RoomStore {
  return new RoomStore(options);
}

// ------------------------------------------------------------------- helpers

export function isValidClientId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

export function normalizeName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.replace(/\s+/g, ' ').trim();
  if (!name || name.length > 16) return '';
  return name;
}

export function normalizeCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  const code = value.trim().toUpperCase();
  if (code.length !== 4) return '';
  for (const char of code) {
    if (!ROOM_CODE_ALPHABET.includes(char)) return '';
  }
  return code;
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  const maybe = timer as unknown as { unref?: () => void };
  maybe.unref?.();
}

function roundStartedEvents(state: GameState | null): GameEvent[] {
  if (!state) return [];
  const dealer = state.players[state.dealerIndex] ?? state.players[0];
  return [
    {
      type: 'round-started',
      dealerId: dealer ? dealer.id : '',
      roundNumber: state.roundNumber,
    },
  ];
}


