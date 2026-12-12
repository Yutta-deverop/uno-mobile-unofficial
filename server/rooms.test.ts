import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ActionResult,
  ClientGameState,
  GameAction,
  GameState,
  PlayerConfig,
} from '../src/game/types';
import type { ServerMessage } from '../shared/protocol';
import {
  RoomStore,
  type RoomEngine,
  type RoomStoreOptions,
  type StoreResult,
} from './rooms';

const A = 'alice-0001';
const B = 'bob-000002';
const C = 'carol-0003';
const D = 'dave-00004';
const E = 'erin-00005';

interface SentMessage {
  playerId: string;
  message: ServerMessage;
}

interface EngineBundle {
  engine: RoomEngine;
  calls: GameAction[];
  viewers: string[];
}

function makeRng(): () => number {
  let seed = 1234567;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function makeState(players: PlayerConfig[], targetScore: number, roomId: string): GameState {
  return {
    roomId,
    players: players.map((player) => ({
      ...player,
      hand: [],
      score: 0,
      connected: true,
      saidUno: false,
    })),
    drawPile: [],
    discardPile: [],
    activeColor: 'red',
    currentPlayerIndex: 0,
    direction: 1,
    phase: 'lobby',
    hasDrawnThisTurn: false,
    drawnCardId: null,
    pendingWild4: null,
    roundNumber: 0,
    targetScore,
    roundWinnerId: null,
    winnerId: null,
    dealerIndex: 0,
    log: [],
    lastAction: '',
    createdAt: 0,
    turnStartedAt: 0,
  };
}

function makeView(state: GameState, viewerId: string): ClientGameState {
  return {
    roomId: state.roomId,
    phase: state.phase,
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      isBot: player.isBot,
      connected: player.connected,
      score: player.score,
      handCount: player.hand.length,
      saidUno: player.saidUno,
    })),
    youId: viewerId,
    yourHand: state.players.find((player) => player.id === viewerId)?.hand ?? [],
    discardPile: state.discardPile,
    drawPileCount: state.drawPile.length,
    activeColor: state.activeColor,
    currentPlayerIndex: state.currentPlayerIndex,
    direction: state.direction,
    hasDrawnThisTurn: state.hasDrawnThisTurn,
    drawnCardId: state.drawnCardId,
    pendingWild4: state.pendingWild4,
    roundNumber: state.roundNumber,
    targetScore: state.targetScore,
    roundWinnerId: state.roundWinnerId,
    winnerId: state.winnerId,
    dealerIndex: state.dealerIndex,
    log: state.log,
    lastAction: state.lastAction,
    turnStartedAt: state.turnStartedAt,
  };
}

function makeEngine(): EngineBundle {
  const calls: GameAction[] = [];
  const viewers: string[] = [];
  const engine: RoomEngine = {
    createGame(players, options = {}) {
      return makeState(players, options.targetScore ?? 500, options.roomId ?? 'room');
    },
    startRound(state) {
      return { ...state, phase: 'playing', roundNumber: 1, currentPlayerIndex: 0 };
    },
    beginNextRound(state) {
      return { ...state, phase: 'playing', roundNumber: state.roundNumber + 1 };
    },
    applyAction(state, action): ActionResult {
      calls.push(action);
      return {
        ok: true,
        state: { ...state, lastAction: action.type },
        events: [
          {
            type: 'turn-changed',
            playerId: 'playerId' in action ? action.playerId : '',
          },
        ],
      };
    },
    toClientView(state, viewerId) {
      viewers.push(viewerId);
      return makeView(state, viewerId);
    },
  };
  return { engine, calls, viewers };
}

function setup(overrides: Partial<RoomStoreOptions> = {}) {
  const bundle = makeEngine();
  const sent: SentMessage[] = [];
  const store = new RoomStore({
    engine: bundle.engine,
    send: (playerId, message) => sent.push({ playerId, message }),
    rng: makeRng(),
    ...overrides,
  });
  return { store, sent, ...bundle };
}

function expectOk(result: StoreResult): Extract<StoreResult, { ok: true }> {
  expect(result.ok, JSON.stringify(result)).toBe(true);
  if (!result.ok) throw new Error(result.message);
  return result;
}

function messagesTo(sent: SentMessage[], playerId: string): ServerMessage[] {
  return sent.filter((entry) => entry.playerId === playerId).map((entry) => entry.message);
}

function lastError(sent: SentMessage[], playerId: string): string | null {
  const messages = messagesTo(sent, playerId).filter((message) => message.type === 'error');
  const last = messages[messages.length - 1];
  return last && last.type === 'error' ? last.code : null;
}

function createRoom(
  store: RoomStore,
  clientId: string,
  overrides: Partial<{ name: string; maxPlayers: number; targetScore: number }> = {},
): Extract<StoreResult, { ok: true }> {
  return expectOk(
    store.createRoom({
      clientId,
      name: overrides.name ?? clientId,
      maxPlayers: overrides.maxPlayers ?? 4,
      targetScore: overrides.targetScore ?? 300,
    }),
  );
}

function startTwoPlayerGame(store: RoomStore): string {
  const created = createRoom(store, A);
  const code = created.code;
  expectOk(store.joinRoom({ clientId: B, name: 'Bob', code }));
  store.setReady(B, true);
  store.startGame(A);
  return code;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('room creation', () => {
  it('creates a room with a 4-character unambiguous code and welcomes the host', () => {
    const { store, sent } = setup();
    const created = createRoom(store, A, { name: 'Alice' });

    expect(created.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    expect(store.roomCount()).toBe(1);

    const welcome = messagesTo(sent, A).find((message) => message.type === 'welcome');
    expect(welcome).toMatchObject({
      type: 'welcome',
      code: created.code,
      playerId: A,
      isHost: true,
    });

    const room = store.getRoomView(created.code);
    expect(room?.members).toHaveLength(1);
    expect(room?.members[0]).toMatchObject({ id: A, name: 'Alice', isHost: true, connected: true });
    expect(room?.hostId).toBe(A);
    expect(room?.phase).toBe('lobby');
  });

  it('generates unique codes across rooms', () => {
    const { store } = setup();
    const ids = [A, B, C, D, E, 'frank-0006', 'grace-0007', 'heidi-0008'];
    const codes = new Set<string>();
    for (const id of ids) codes.add(createRoom(store, id).code);
    expect(codes.size).toBe(ids.length);
  });

  it('validates maxPlayers, targetScore, name and clientId', () => {
    const { store, sent } = setup();

    expect(store.createRoom({ clientId: 'short', name: 'A', maxPlayers: 4, targetScore: 300 })).toMatchObject({
      ok: false,
      code: 'E_CLIENT_ID_INVALID',
    });
    expect(store.createRoom({ clientId: A, name: '   ', maxPlayers: 4, targetScore: 300 })).toMatchObject({
      ok: false,
      code: 'E_NAME_INVALID',
    });
    expect(store.createRoom({ clientId: A, name: 'Alice', maxPlayers: 1, targetScore: 300 })).toMatchObject({
      ok: false,
      code: 'E_BAD_REQUEST',
    });
    expect(store.createRoom({ clientId: A, name: 'Alice', maxPlayers: 5, targetScore: 300 })).toMatchObject({
      ok: false,
      code: 'E_BAD_REQUEST',
    });
    expect(store.createRoom({ clientId: A, name: 'Alice', maxPlayers: 4, targetScore: 200 })).toMatchObject({
      ok: false,
      code: 'E_BAD_REQUEST',
    });
    expect(lastError(sent, A)).toBe('E_BAD_REQUEST');
    expect(store.roomCount()).toBe(0);
  });

  it('rate-limits room creation to five per minute per client', () => {
    const { store, sent } = setup();
    for (let i = 0; i < 5; i += 1) {
      createRoom(store, A);
      store.leaveRoom(A);
    }
    const sixth = store.createRoom({ clientId: A, name: 'Alice', maxPlayers: 4, targetScore: 300 });
    expect(sixth).toMatchObject({ ok: false, code: 'E_RATE_LIMIT' });
    expect(lastError(sent, A)).toBe('E_RATE_LIMIT');
  });

  it('caps the total number of rooms', () => {
    const { store } = setup({ maxRooms: 2 });
    createRoom(store, A);
    createRoom(store, B);
    expect(store.createRoom({ clientId: C, name: 'Carol', maxPlayers: 4, targetScore: 300 })).toMatchObject({
      ok: false,
      code: 'E_TOO_MANY_ROOMS',
    });
  });
});

describe('joining rooms', () => {
  it('joins, enforces capacity and rejects unknown codes', () => {
    const { store, sent } = setup();
    const created = createRoom(store, A, { maxPlayers: 2 });

    expect(store.joinRoom({ clientId: B, name: 'Bob', code: 'ZZZZ' })).toMatchObject({
      ok: false,
      code: 'E_ROOM_NOT_FOUND',
    });

    expectOk(store.joinRoom({ clientId: B, name: 'Bob', code: created.code }));
    expect(store.getRoomView(created.code)?.members).toHaveLength(2);

    expect(store.joinRoom({ clientId: C, name: 'Carol', code: created.code })).toMatchObject({
      ok: false,
      code: 'E_ROOM_FULL',
    });
    expect(lastError(sent, C)).toBe('E_ROOM_FULL');
  });

  it('reattaches a duplicate clientId instead of duplicating the seat', () => {
    vi.useFakeTimers();
    const { store, sent } = setup();
    const created = createRoom(store, A);
    expectOk(store.joinRoom({ clientId: B, name: 'Bob', code: created.code }));

    store.disconnect(B);
    vi.advanceTimersByTime(30_000);

    const again = store.joinRoom({ clientId: B, name: 'Bob', code: created.code });
    expect(again).toMatchObject({ ok: true, reattached: true });
    expect(store.getRoomView(created.code)?.members).toHaveLength(2);
    expect(store.getRoomView(created.code)?.members.find((member) => member.id === B)?.connected).toBe(true);

    // Rejoin is ordered welcome -> room -> state (state is absent in lobby).
    const types = messagesTo(sent, B)
      .slice(-2)
      .map((message) => message.type);
    expect(types).toEqual(['welcome', 'room']);
  });

  it('rejects joining a room whose game has started', () => {
    const { store } = setup();
    const code = startTwoPlayerGame(store);
    expect(store.joinRoom({ clientId: C, name: 'Carol', code })).toMatchObject({
      ok: false,
      code: 'E_GAME_IN_PROGRESS',
    });
  });

  it('rejects a client that is already in another room', () => {
    const { store } = setup();
    createRoom(store, A);
    const second = createRoom(store, B);
    expect(store.joinRoom({ clientId: A, name: 'Alice', code: second.code })).toMatchObject({
      ok: false,
      code: 'E_ALREADY_IN_ROOM',
    });
  });
});

describe('lobby readiness and start', () => {
  it('requires the host, two players and all non-host members ready', () => {
    const { store, sent } = setup();
    const created = createRoom(store, A);

    store.startGame(A);
    expect(lastError(sent, A)).toBe('E_NOT_ENOUGH_PLAYERS');

    expectOk(store.joinRoom({ clientId: B, name: 'Bob', code: created.code }));

    store.startGame(B);
    expect(lastError(sent, B)).toBe('E_NOT_HOST');

    store.startGame(A);
    expect(lastError(sent, A)).toBe('E_NOT_ALL_READY');
    expect(store.getRoomView(created.code)?.phase).toBe('lobby');

    store.setReady(B, true);
    expect(store.getRoomView(created.code)?.members.find((member) => member.id === B)?.ready).toBe(true);

    store.startGame(A);
    const room = store.getRoomView(created.code);
    expect(room?.phase).toBe('playing');
    expect(store.getRoom(created.code)?.state).not.toBeNull();

    const stateMessages = sent.filter((entry) => entry.message.type === 'state');
    expect(stateMessages.map((entry) => entry.playerId).sort()).toEqual([A, B]);
    expect(stateMessages.every((entry) => entry.message.type === 'state' && entry.message.state.youId === entry.playerId)).toBe(true);
  });
});

describe('authoritative actions', () => {
  it('rejects wrong players and unknown players, and overrides action.playerId', () => {
    const { store, sent, calls } = setup();
    const code = startTwoPlayerGame(store);

    const wrongTurn = store.applyAction(B, { type: 'play', playerId: B, cardId: 'r-7-a' });
    expect(wrongTurn).toBeNull();
    expect(calls).toHaveLength(0);
    expect(lastError(sent, B)).toBe('E_NOT_YOUR_TURN');

    const forged = store.applyAction(A, { type: 'play', playerId: B, cardId: 'r-7-a' });
    expect(forged?.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ type: 'play', playerId: A });

    const unknown = store.applyAction(C, { type: 'draw', playerId: C });
    expect(unknown).toBeNull();
    expect(lastError(sent, C)).toBe('E_NOT_IN_ROOM');

    expect(code).toHaveLength(4);
  });

  it('lets a non-current player call UNO (turn check is skipped for callUno)', () => {
    const { store, calls } = setup();
    startTwoPlayerGame(store);
    store.applyAction(B, { type: 'callUno', playerId: B });
    expect(calls.at(-1)).toMatchObject({ type: 'callUno', playerId: B });
  });

  it('sends per-player state views and never uses another viewer id', () => {
    const { store, viewers } = setup();
    startTwoPlayerGame(store);
    expect(viewers).toEqual(expect.arrayContaining([A, B]));
    expect(new Set(viewers)).toEqual(new Set([A, B]));
  });

  it('rejects next-round outside round-over and allows only the host', () => {
    const { store, sent } = setup();
    const code = startTwoPlayerGame(store);

    store.nextRound(A);
    expect(lastError(sent, A)).toBe('E_INVALID_PHASE');

    const room = store.getRoom(code);
    expect(room?.state).not.toBeNull();
    if (!room?.state) return;
    room.state = { ...room.state, phase: 'round-over' };
    room.members.get(B)!.ready = true;

    store.nextRound(B);
    expect(lastError(sent, B)).toBe('E_NOT_HOST');

    store.nextRound(A);
    expect(store.getRoomView(code)?.phase).toBe('playing');
    expect(store.getRoom(code)?.state?.roundNumber).toBe(2);
    expect(store.getRoom(code)?.members.get(B)?.ready).toBe(false);
  });
});

describe('disconnect, reconnect and garbage collection', () => {
  it('removes a disconnected lobby member after 60s and promotes a new host', () => {
    vi.useFakeTimers();
    const { store } = setup();
    const created = createRoom(store, A);
    expectOk(store.joinRoom({ clientId: B, name: 'Bob', code: created.code }));

    store.disconnect(A);
    let room = store.getRoomView(created.code);
    expect(room?.members).toHaveLength(2);
    expect(room?.members.find((member) => member.id === A)?.connected).toBe(false);
    expect(room?.hostId).toBe(A);

    vi.advanceTimersByTime(59_999);
    expect(store.getRoomView(created.code)?.members).toHaveLength(2);

    vi.advanceTimersByTime(1);
    room = store.getRoomView(created.code);
    expect(room?.members.map((member) => member.id)).toEqual([B]);
    expect(room?.hostId).toBe(B);

    store.disconnect(B);
    vi.advanceTimersByTime(60_000);
    expect(store.roomCount()).toBe(0);
  });

  it('keeps an in-game seat after disconnect and reattaches with welcome/room/state', () => {
    vi.useFakeTimers();
    const { store, sent } = setup();
    const code = startTwoPlayerGame(store);

    store.disconnect(B);
    let room = store.getRoomView(code);
    expect(room?.members).toHaveLength(2);
    expect(room?.members.find((member) => member.id === B)?.connected).toBe(false);

    vi.advanceTimersByTime(60_000);
    room = store.getRoomView(code);
    expect(room?.members).toHaveLength(2);
    expect(room?.phase).toBe('playing');

    const before = sent.length;
    const rejoin = store.joinRoom({ clientId: B, name: 'Bob', code });
    expect(rejoin).toMatchObject({ ok: true, reattached: true });

    const received = sent.slice(before).filter((entry) => entry.playerId === B);
    const types = received.map((entry) => entry.message.type);
    expect(types).toEqual(['welcome', 'room', 'state']);
    const stateMessage = received[2].message;
    expect(stateMessage.type).toBe('state');
    if (stateMessage.type === 'state') {
      expect(stateMessage.state.youId).toBe(B);
    }
    expect(store.getRoomView(code)?.members.find((member) => member.id === B)?.connected).toBe(true);
  });

  it('releases membership when leaving mid-game but keeps the seat for rejoin', () => {
    const { store } = setup();
    const code = startTwoPlayerGame(store);

    store.leaveRoom(B);
    expect(store.isMember(B)).toBe(false);
    expect(store.getRoomView(code)?.members.find((member) => member.id === B)?.connected).toBe(false);

    expectOk(store.joinRoom({ clientId: B, name: 'Bob', code }));
    expect(store.isMember(B, code)).toBe(true);
    expect(store.getRoomView(code)?.members.find((member) => member.id === B)?.connected).toBe(true);
  });

  it('collects a room after 10 minutes with no connected sockets', () => {
    vi.useFakeTimers();
    const { store } = setup();
    const code = startTwoPlayerGame(store);

    store.disconnect(A);
    store.disconnect(B);
    vi.advanceTimersByTime(9 * 60_000);
    expect(store.roomCount()).toBe(1);
    expect(store.getRoomView(code)?.phase).toBe('playing');

    vi.advanceTimersByTime(60_000);
    expect(store.roomCount()).toBe(0);
    expect(store.getRoomView(code)).toBeUndefined();
  });

  it('cancels GC when a player reconnects', () => {
    vi.useFakeTimers();
    const { store } = setup();
    const code = startTwoPlayerGame(store);

    store.disconnect(A);
    store.disconnect(B);
    vi.advanceTimersByTime(5 * 60_000);
    expectOk(store.joinRoom({ clientId: A, name: 'Alice', code }));

    vi.advanceTimersByTime(10 * 60_000);
    expect(store.roomCount()).toBe(1);
    expect(store.getRoomView(code)?.members).toHaveLength(2);
  });
});
