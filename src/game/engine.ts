/**
 * Pure UNO game engine.
 *
 * Every public mutating entry point returns a new state and never throws:
 * `applyAction` reports failures as `{ ok: false, code, error }`.
 */

import {
  COLORS,
  type ActionResult,
  type Card,
  type ClientGameState,
  type Color,
  type ErrorCode,
  type GameAction,
  type GameEvent,
  type GameOptions,
  type GameState,
  type LegalActions,
  type LogEntry,
  type PlayerConfig,
  type PlayerState,
  type PublicPlayer,
} from './types';
import { cardLabel, colorLabel, createDeck, scoreHand, shuffle } from './deck';
import { canPlay, hasColor } from './rules';

interface EngineConfig {
  rng: () => number;
  /** Test-only pre-ordered deck, consumed by the very first round only. */
  deck?: Card[];
}

const configs = new WeakMap<GameState, EngineConfig>();

let logSequence = 0;

class EngineError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

function registerConfig(state: GameState, config: EngineConfig): void {
  configs.set(state, config);
}

function configFor(state: GameState): EngineConfig {
  return configs.get(state) ?? { rng: Math.random };
}

function isColor(value: unknown): value is Color {
  return typeof value === 'string' && (COLORS as readonly string[]).includes(value);
}

function playerIndexById(state: GameState, playerId: string): number {
  return state.players.findIndex((player) => player.id === playerId);
}

function playerById(state: GameState, playerId: string): PlayerState | undefined {
  return state.players.find((player) => player.id === playerId);
}

function currentPlayer(state: GameState): PlayerState | undefined {
  return state.players[state.currentPlayerIndex];
}

function topDiscard(state: GameState): Card {
  const card = state.discardPile[state.discardPile.length - 1];
  if (!card) throw new EngineError('E_INVALID_PHASE', '場札がありません');
  return card;
}

/** Index `steps` positions away in the current direction, wrapping. */
function stepIndex(state: GameState, from: number, steps = 1): number {
  const n = state.players.length;
  if (n === 0) return 0;
  return ((from + state.direction * steps) % n + n) % n;
}

function addLog(state: GameState, text: string, playerId?: string): void {
  logSequence += 1;
  const entry: LogEntry = {
    id: `log-${Date.now().toString(36)}-${logSequence.toString(36)}`,
    at: Date.now(),
    text,
  };
  if (playerId !== undefined) entry.playerId = playerId;
  state.log.push(entry);
  if (state.log.length > 50) {
    state.log.splice(0, state.log.length - 50);
  }
  state.lastAction = text;
}

function scoresRecord(state: GameState): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const player of state.players) scores[player.id] = player.score;
  return scores;
}

function makeDeckForRound(state: GameState, config: EngineConfig): Card[] {
  if (state.roundNumber === 0 && config.deck) {
    return config.deck.slice();
  }
  return shuffle(createDeck(), config.rng);
}

/**
 * Draw `count` cards, reshuffling the discard pile (keeping the top card) when
 * the draw pile runs out. Emits pile-reshuffled / cards-drawn events when an
 * event sink is supplied. Returns the number of cards actually drawn.
 */
function drawCards(
  state: GameState,
  player: PlayerState,
  count: number,
  reason: Extract<GameEvent, { type: 'cards-drawn' }>['reason'],
  config: EngineConfig,
  events?: GameEvent[],
): number {
  let drawn = 0;

  for (let i = 0; i < count; i += 1) {
    if (state.drawPile.length === 0) {
      const top = state.discardPile[state.discardPile.length - 1];
      const rest = state.discardPile.slice(0, -1);
      if (!top || rest.length === 0) break;
      state.discardPile = [top];
      state.drawPile = shuffle(rest, config.rng);
      if (events) events.push({ type: 'pile-reshuffled' });
      addLog(state, '山札をシャッフルして補充しました');
    }

    const card = state.drawPile.shift();
    if (!card) break;
    player.hand.push(card);
    drawn += 1;
  }

  if (drawn > 0) {
    addLog(state, `${player.name} が ${drawn} 枚引きました`, player.id);
    if (events) {
      events.push({ type: 'cards-drawn', playerId: player.id, count: drawn, reason });
    }
  } else if (count > 0) {
    addLog(state, '山札が空のためカードを引けませんでした');
  }

  return drawn;
}

/**
 * UNO penalty check performed at the start of every progression action.
 * Any *other* player sitting on a single unannounced card draws two.
 */
function penalizeUncalledUno(
  state: GameState,
  actorId: string,
  config: EngineConfig,
  events: GameEvent[],
): void {
  for (const player of state.players) {
    if (player.id === actorId) continue;
    if (player.hand.length === 1 && !player.saidUno) {
      const drawn = drawCards(state, player, 2, 'uno-penalty', config, events);
      player.saidUno = true;
      events.push({ type: 'uno-penalty', playerId: player.id, count: drawn });
      addLog(state, `${player.name} に UNO ペナルティ（${drawn}枚）`, player.id);
    }
  }
}

function endTurn(state: GameState, events: GameEvent[], steps = 1): void {
  state.hasDrawnThisTurn = false;
  state.drawnCardId = null;
  state.currentPlayerIndex = stepIndex(state, state.currentPlayerIndex, steps);
  state.turnStartedAt = Date.now();
  const next = currentPlayer(state);
  if (next) events.push({ type: 'turn-changed', playerId: next.id });
}

function finishRound(state: GameState, winnerIndex: number, events: GameEvent[]): void {
  const winner = state.players[winnerIndex];
  if (!winner) return;

  let gained = 0;
  for (let i = 0; i < state.players.length; i += 1) {
    if (i === winnerIndex) continue;
    gained += scoreHand(state.players[i].hand);
  }

  winner.score += gained;
  state.roundWinnerId = winner.id;
  state.phase = 'round-over';
  state.hasDrawnThisTurn = false;
  state.drawnCardId = null;
  state.pendingWild4 = null;
  state.currentPlayerIndex = winnerIndex;
  state.turnStartedAt = Date.now();

  events.push({
    type: 'round-over',
    winnerId: winner.id,
    gained,
    scores: scoresRecord(state),
  });
  addLog(state, `${winner.name} がラウンド${state.roundNumber}を勝利、${gained}点獲得`, winner.id);

  const reached = state.players.filter((player) => player.score >= state.targetScore);
  if (reached.length === 1) {
    state.phase = 'game-over';
    state.winnerId = reached[0].id;
    events.push({ type: 'game-over', winnerId: reached[0].id });
    addLog(state, `${reached[0].name} がゲームに勝利しました`, reached[0].id);
  }
}

interface PlayContext {
  state: GameState;
  player: PlayerState;
  playerIndex: number;
  card: Card;
  declaredColor?: Color;
  callUno: boolean;
  config: EngineConfig;
  events: GameEvent[];
}

function performPlay(context: PlayContext): void {
  const { state, player, playerIndex, card, declaredColor, callUno, config, events } = context;
  const previousColor = state.activeColor;

  state.hasDrawnThisTurn = false;
  state.drawnCardId = null;

  player.hand = player.hand.filter((handCard) => handCard.id !== card.id);
  state.discardPile.push(card);

  const wild = card.kind === 'wild' || card.kind === 'wild4';
  const chosenColor: Color = wild ? (declaredColor ?? COLORS[0]) : (card.color as Color);
  state.activeColor = chosenColor;

  if (player.hand.length === 1) {
    player.saidUno = callUno === true;
  } else {
    player.saidUno = false;
  }

  events.push({
    type: 'card-played',
    playerId: player.id,
    card,
    ...(wild ? { declaredColor: chosenColor } : {}),
  });

  if (wild) {
    events.push({ type: 'color-chosen', playerId: player.id, color: chosenColor });
  }

  addLog(
    state,
    wild
      ? `${player.name} が ${cardLabel(card)} を出し、${colorLabel(chosenColor)}を宣言しました`
      : `${player.name} が ${cardLabel(card)} を出しました`,
    player.id,
  );

  if (player.hand.length === 1 && player.saidUno) {
    events.push({ type: 'uno-called', playerId: player.id });
    addLog(state, `${player.name} が UNO を宣言しました`, player.id);
  }

  const n = state.players.length;

  switch (card.kind) {
    case 'skip': {
      const victimIndex = stepIndex(state, playerIndex, 1);
      const victim = state.players[victimIndex];
      state.currentPlayerIndex = stepIndex(state, playerIndex, 2);
      if (victim) {
        events.push({ type: 'skipped', playerId: victim.id });
        addLog(state, `${victim.name} はスキップされました`, victim.id);
      }
      break;
    }
    case 'reverse': {
      state.direction = state.direction === 1 ? -1 : 1;
      events.push({ type: 'reversed' });
      addLog(state, '順番が逆になりました');
      if (n === 2) {
        // Two players: reverse behaves like skip, the player goes again.
        state.currentPlayerIndex = playerIndex;
      } else {
        state.currentPlayerIndex = stepIndex(state, playerIndex, 1);
      }
      break;
    }
    case 'draw2': {
      const victimIndex = stepIndex(state, playerIndex, 1);
      const victim = state.players[victimIndex];
      if (victim) {
        drawCards(state, victim, 2, 'draw2', config, events);
        events.push({ type: 'skipped', playerId: victim.id });
        addLog(state, `${victim.name} は 2 枚引いてスキップされました`, victim.id);
      }
      state.currentPlayerIndex = stepIndex(state, playerIndex, 2);
      break;
    }
    case 'wild': {
      state.currentPlayerIndex = stepIndex(state, playerIndex, 1);
      break;
    }
    case 'wild4': {
      state.pendingWild4 = {
        playerId: player.id,
        declaredColor: chosenColor,
        previousColor,
      };
      state.currentPlayerIndex = stepIndex(state, playerIndex, 1);
      break;
    }
    case 'number':
    default: {
      state.currentPlayerIndex = stepIndex(state, playerIndex, 1);
      break;
    }
  }

  state.turnStartedAt = Date.now();

  if (player.hand.length === 0 && card.kind !== 'wild4') {
    finishRound(state, playerIndex, events);
    return;
  }

  const next = currentPlayer(state);
  if (next) events.push({ type: 'turn-changed', playerId: next.id });
}

/** Internal round setup; assumes `state` is already a private copy. */
function startRoundInternal(state: GameState, config: EngineConfig): GameState {
  const n = state.players.length;
  if (n === 0) return state;

  // Resolve the deck before incrementing: roundNumber 0 means the very first
  // round, where a test-supplied deck hook is allowed.
  const deck = makeDeckForRound(state, config);

  state.roundNumber += 1;
  state.phase = 'playing';
  state.roundWinnerId = null;
  state.direction = 1;
  state.hasDrawnThisTurn = false;
  state.drawnCardId = null;
  state.pendingWild4 = null;
  state.turnStartedAt = Date.now();

  const firstPlayerIndex = (state.dealerIndex + 1) % n;

  for (const player of state.players) {
    player.hand = [];
    player.saidUno = false;
  }

  // Deal seven cards each, round-robin starting at the dealer's left.
  for (let round = 0; round < 7; round += 1) {
    for (let offset = 0; offset < n; offset += 1) {
      const player = state.players[(state.dealerIndex + 1 + offset) % n];
      const card = deck.shift();
      if (card) player.hand.push(card);
    }
  }

  // Flip the initial card. Wild draw four is returned and the pile reshuffled.
  let initial: Card | undefined = deck.shift();
  let guard = 0;
  while (initial && initial.kind === 'wild4' && guard < 1000) {
    guard += 1;
    deck.push(initial);
    const reshuffled = shuffle(deck, config.rng);
    deck.length = 0;
    deck.push(...reshuffled);
    initial = deck.shift();
  }

  state.drawPile = deck;
  state.discardPile = initial ? [initial] : [];
  state.activeColor = initial && initial.color !== 'wild' ? initial.color : COLORS[0];
  state.currentPlayerIndex = firstPlayerIndex;

  addLog(state, `ラウンド${state.roundNumber}開始`);
  if (initial) {
    addLog(state, `場札は ${cardLabel(initial)} です`);
  }

  if (!initial) return state;

  switch (initial.kind) {
    case 'number': {
      state.currentPlayerIndex = firstPlayerIndex;
      break;
    }
    case 'draw2': {
      const victim = state.players[firstPlayerIndex];
      if (victim) drawCards(state, victim, 2, 'initial-draw2', config);
      state.currentPlayerIndex = (firstPlayerIndex + 1) % n;
      addLog(
        state,
        `${victim?.name ?? 'プレイヤー'} は初期ドロー2で 2 枚引いてスキップされました`,
        victim?.id,
      );
      break;
    }
    case 'reverse': {
      state.direction = -1;
      state.currentPlayerIndex = state.dealerIndex % n;
      addLog(state, '初期リバースで順番が逆になりました');
      break;
    }
    case 'skip': {
      const skipped = state.players[firstPlayerIndex];
      state.currentPlayerIndex = (firstPlayerIndex + 1) % n;
      if (skipped) {
        addLog(state, `${skipped.name} は初期スキップされました`, skipped.id);
      }
      break;
    }
    case 'wild': {
      state.phase = 'choosing-initial-color';
      state.currentPlayerIndex = firstPlayerIndex;
      addLog(state, '初期ワイルドの色を選択してください');
      break;
    }
    case 'wild4': {
      // Guarded above; fall through just in case.
      state.phase = 'choosing-initial-color';
      state.currentPlayerIndex = firstPlayerIndex;
      break;
    }
    default:
      break;
  }

  state.turnStartedAt = Date.now();
  return state;
}

/** Create a lobby state. No cards are dealt until `startRound`. */
export function createGame(players: PlayerConfig[], options: GameOptions = {}): GameState {
  const now = Date.now();
  const state: GameState = {
    roomId: options.roomId ?? 'local',
    players: players.map((player) => ({
      ...player,
      hand: [],
      score: 0,
      connected: true,
      saidUno: false,
    })),
    drawPile: [],
    discardPile: [],
    activeColor: COLORS[0],
    currentPlayerIndex: 0,
    direction: 1,
    phase: 'lobby',
    hasDrawnThisTurn: false,
    drawnCardId: null,
    pendingWild4: null,
    roundNumber: 0,
    targetScore: options.targetScore ?? 500,
    roundWinnerId: null,
    winnerId: null,
    dealerIndex: 0,
    log: [],
    lastAction: '',
    createdAt: now,
    turnStartedAt: now,
  };

  registerConfig(state, { rng: options.rng ?? Math.random, deck: options.deck });
  return state;
}

/** Deal a new round using the state's current dealer. */
export function startRound(state: GameState): GameState {
  const config = configFor(state);
  const next = structuredClone(state);
  registerConfig(next, config);

  if (next.phase !== 'lobby' && next.phase !== 'round-over') {
    return next;
  }
  return startRoundInternal(next, config);
}

/** Advance the dealer and deal the next round. Only valid after round-over. */
export function beginNextRound(state: GameState): GameState {
  const config = configFor(state);
  const next = structuredClone(state);
  registerConfig(next, config);

  if (next.phase !== 'round-over') return next;

  const n = next.players.length;
  if (n > 0) next.dealerIndex = (next.dealerIndex + 1) % n;
  return startRoundInternal(next, config);
}

function nextRoundInternal(state: GameState, config: EngineConfig, events: GameEvent[]): void {
  if (state.phase !== 'round-over') {
    throw new EngineError('E_INVALID_PHASE', 'ラウンド終了状態ではありません');
  }

  const n = state.players.length;
  if (n > 0) state.dealerIndex = (state.dealerIndex + 1) % n;
  startRoundInternal(state, config);

  const dealer = state.players[state.dealerIndex];
  if (dealer) {
    events.push({
      type: 'round-started',
      dealerId: dealer.id,
      roundNumber: state.roundNumber,
    });
  }
}

/** Apply one action. Always returns a new value and never throws. */
export function applyAction(state: GameState, action: GameAction): ActionResult {
  const config = configFor(state);
  const next = structuredClone(state);
  registerConfig(next, config);
  const events: GameEvent[] = [];

  try {
    applyActionInternal(next, action, config, events);
    return { ok: true, state: next, events };
  } catch (error) {
    if (error instanceof EngineError) {
      return { ok: false, code: error.code, error: error.message };
    }
    return {
      ok: false,
      code: 'E_ILLEGAL_ACTION',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function applyActionInternal(
  state: GameState,
  action: GameAction,
  config: EngineConfig,
  events: GameEvent[],
): void {
  if (action.type === 'nextRound') {
    nextRoundInternal(state, config, events);
    return;
  }

  const index = playerIndexById(state, action.playerId);
  if (index < 0) {
    throw new EngineError('E_UNKNOWN_PLAYER', 'プレイヤーが見つかりません');
  }
  const player = state.players[index];
  const isTurn = index === state.currentPlayerIndex;

  switch (action.type) {
    case 'play': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      if (state.pendingWild4) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドドロー4の解決待ちです');
      }

      const card = player.hand.find((handCard) => handCard.id === action.cardId);
      if (!card) {
        throw new EngineError('E_CARD_NOT_IN_HAND', 'そのカードは手札にありません');
      }

      if (state.hasDrawnThisTurn && state.drawnCardId !== card.id) {
        throw new EngineError('E_ILLEGAL_PLAY', 'このターンに引いたカード以外は出せません');
      }

      const wild = card.kind === 'wild' || card.kind === 'wild4';
      if (wild && !isColor(action.declaredColor)) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドには色の宣言が必要です');
      }

      if (!canPlay(card, state.activeColor, topDiscard(state), player.hand)) {
        throw new EngineError('E_ILLEGAL_PLAY', 'そのカードは出せません');
      }

      penalizeUncalledUno(state, player.id, config, events);
      performPlay({
        state,
        player,
        playerIndex: index,
        card,
        declaredColor: action.declaredColor,
        callUno: action.callUno === true,
        config,
        events,
      });
      return;
    }

    case 'draw': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      if (state.pendingWild4) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドドロー4の解決待ちです');
      }
      if (state.hasDrawnThisTurn) {
        throw new EngineError('E_CANNOT_DRAW', 'このターンはすでに引いています');
      }

      penalizeUncalledUno(state, player.id, config, events);

      const drawn = drawCards(state, player, 1, 'turn', config, events);
      if (drawn === 0) {
        endTurn(state, events);
        return;
      }

      const card = player.hand[player.hand.length - 1];
      if (card && canPlay(card, state.activeColor, topDiscard(state), player.hand)) {
        state.hasDrawnThisTurn = true;
        state.drawnCardId = card.id;
        state.turnStartedAt = Date.now();
        events.push({ type: 'turn-changed', playerId: player.id });
      } else {
        addLog(state, `${player.name} は引いたカードを出せずパスしました`, player.id);
        endTurn(state, events);
      }
      return;
    }

    case 'pass': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      if (state.pendingWild4) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドドロー4の解決待ちです');
      }
      if (!state.hasDrawnThisTurn) {
        throw new EngineError('E_CANNOT_PASS', 'ドローするまでパスできません');
      }

      penalizeUncalledUno(state, player.id, config, events);
      addLog(state, `${player.name} がパスしました`, player.id);
      endTurn(state, events);
      return;
    }

    case 'callUno': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (state.pendingWild4) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドドロー4の解決待ちです');
      }
      if (player.hand.length !== 1 || player.saidUno) {
        throw new EngineError('E_NO_UNO', 'UNO を宣言できません');
      }
      player.saidUno = true;
      events.push({ type: 'uno-called', playerId: player.id });
      addLog(state, `${player.name} が UNO を宣言しました`, player.id);
      return;
    }

    case 'chooseColor': {
      if (state.phase !== 'choosing-initial-color') {
        throw new EngineError('E_INVALID_PHASE', '色選択のフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      if (!isColor(action.color)) {
        throw new EngineError('E_ILLEGAL_ACTION', '不正な色です');
      }

      penalizeUncalledUno(state, player.id, config, events);

      state.activeColor = action.color;
      state.phase = 'playing';
      state.hasDrawnThisTurn = false;
      state.drawnCardId = null;
      state.turnStartedAt = Date.now();
      events.push({ type: 'color-chosen', playerId: player.id, color: action.color });
      addLog(state, `${player.name} が ${colorLabel(action.color)} を宣言しました`, player.id);
      events.push({ type: 'turn-changed', playerId: player.id });
      return;
    }

    case 'acceptWild4': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      const pending = state.pendingWild4;
      if (!pending) {
        throw new EngineError('E_ILLEGAL_ACTION', 'ワイルドドロー4の解決待ちではありません');
      }

      penalizeUncalledUno(state, player.id, config, events);
      state.pendingWild4 = null;

      drawCards(state, player, 4, 'wild4', config, events);
      player.saidUno = false;
      addLog(state, `${player.name} はワイルドドロー4を受け入れました`, player.id);

      events.push({ type: 'skipped', playerId: player.id });
      state.hasDrawnThisTurn = false;
      state.drawnCardId = null;
      state.currentPlayerIndex = stepIndex(state, index, 1);
      state.turnStartedAt = Date.now();

      const targetIndex = playerIndexById(state, pending.playerId);
      const target = targetIndex >= 0 ? state.players[targetIndex] : undefined;
      if (target && target.hand.length === 0) {
        finishRound(state, targetIndex, events);
        return;
      }

      const next = currentPlayer(state);
      if (next) events.push({ type: 'turn-changed', playerId: next.id });
      return;
    }

    case 'challenge': {
      if (state.phase !== 'playing') {
        throw new EngineError('E_INVALID_PHASE', 'プレイできるフェーズではありません');
      }
      if (!isTurn) throw new EngineError('E_NOT_YOUR_TURN', 'あなたの手番ではありません');
      const pending = state.pendingWild4;
      if (!pending) {
        throw new EngineError('E_NO_CHALLENGE', '挑戦できるワイルドドロー4がありません');
      }

      penalizeUncalledUno(state, player.id, config, events);
      state.pendingWild4 = null;

      const targetIndex = playerIndexById(state, pending.playerId);
      const target = targetIndex >= 0 ? state.players[targetIndex] : undefined;
      if (!target) {
        throw new EngineError('E_UNKNOWN_PLAYER', 'ワイルドドロー4のプレイヤーが見つかりません');
      }

      const success = hasColor(target.hand, pending.previousColor);
      events.push({
        type: 'challenge',
        challengerId: player.id,
        targetId: target.id,
        success,
      });

      if (success) {
        addLog(
          state,
          `${player.name} の挑戦が成功しました。${target.name} は 4 枚引きます`,
          player.id,
        );
        drawCards(state, target, 4, 'challenge-win', config, events);
        target.saidUno = false;

        // Challenger continues, no draw.
        state.hasDrawnThisTurn = false;
        state.drawnCardId = null;
        state.currentPlayerIndex = index;
        state.turnStartedAt = Date.now();
        events.push({ type: 'turn-changed', playerId: player.id });
      } else {
        addLog(
          state,
          `${player.name} の挑戦は失敗しました。${player.name} は 6 枚引きます`,
          player.id,
        );
        drawCards(state, player, 6, 'challenge-lose', config, events);
        player.saidUno = false;

        events.push({ type: 'skipped', playerId: player.id });
        state.hasDrawnThisTurn = false;
        state.drawnCardId = null;
        state.currentPlayerIndex = stepIndex(state, index, 1);
        state.turnStartedAt = Date.now();

        if (target.hand.length === 0) {
          finishRound(state, targetIndex, events);
          return;
        }

        const next = currentPlayer(state);
        if (next) events.push({ type: 'turn-changed', playerId: next.id });
      }
      return;
    }

    default: {
      throw new EngineError('E_ILLEGAL_ACTION', '不明なアクションです');
    }
  }
}

/** Compute the legal action surface for one player. */
export function getLegalActions(state: GameState, playerId: string): LegalActions {
  const index = playerIndexById(state, playerId);
  const player = index >= 0 ? state.players[index] : undefined;
  const turnPhase = state.phase === 'playing' || state.phase === 'choosing-initial-color';
  const isYourTurn = player !== undefined && index === state.currentPlayerIndex && turnPhase;

  const actions: LegalActions = {
    isYourTurn,
    playableCardIds: [],
    canDraw: false,
    canPass: false,
    canCallUno: false,
    canChallenge: false,
    canAcceptWild4: false,
    mustChooseColor: false,
  };

  if (!player) return actions;

  if (state.phase === 'choosing-initial-color') {
    actions.mustChooseColor = isYourTurn;
    return actions;
  }

  if (state.phase !== 'playing') return actions;

  if (isYourTurn && !state.pendingWild4) {
    if (!state.hasDrawnThisTurn) {
      actions.playableCardIds = player.hand
        .filter((card) => canPlay(card, state.activeColor, topDiscard(state), player.hand))
        .map((card) => card.id);
      actions.canDraw = true;
    } else if (state.drawnCardId) {
      const drawn = player.hand.find((card) => card.id === state.drawnCardId);
      if (drawn && canPlay(drawn, state.activeColor, topDiscard(state), player.hand)) {
        actions.playableCardIds = [drawn.id];
      }
      actions.canPass = true;
    }
  }

  if (isYourTurn && state.pendingWild4) {
    actions.canChallenge = true;
    actions.canAcceptWild4 = true;
  }

  actions.canCallUno =
    player.hand.length === 1 && !player.saidUno && !state.pendingWild4;

  return actions;
}

/** Redacted view for a single client. Never leaks other players' hands. */
export function toClientView(state: GameState, viewerId: string): ClientGameState {
  const viewer = playerById(state, viewerId);
  const players: PublicPlayer[] = state.players.map((player) => ({
    id: player.id,
    name: player.name,
    isBot: player.isBot,
    connected: player.connected,
    score: player.score,
    handCount: player.hand.length,
    saidUno: player.saidUno,
  }));

  return {
    roomId: state.roomId,
    phase: state.phase,
    players,
    youId: viewerId,
    yourHand: viewer ? viewer.hand.map((card) => ({ ...card })) : [],
    discardPile: state.discardPile.map((card) => ({ ...card })),
    drawPileCount: state.drawPile.length,
    activeColor: state.activeColor,
    currentPlayerIndex: state.currentPlayerIndex,
    direction: state.direction,
    hasDrawnThisTurn: state.hasDrawnThisTurn,
    drawnCardId: state.drawnCardId,
    pendingWild4: state.pendingWild4 ? { ...state.pendingWild4 } : null,
    roundNumber: state.roundNumber,
    targetScore: state.targetScore,
    roundWinnerId: state.roundWinnerId,
    winnerId: state.winnerId,
    dealerIndex: state.dealerIndex,
    log: state.log.map((entry) => ({ ...entry })),
    lastAction: state.lastAction,
    turnStartedAt: state.turnStartedAt,
  };
}
