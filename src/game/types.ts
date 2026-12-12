/**
 * UNO game domain types.
 *
 * This file is the contract between the game engine (src/game),
 * the UI (src/ui) and the multiplayer server (server).
 * Keep it framework-free and serialisable.
 */

export const COLORS = ['red', 'blue', 'yellow', 'green'] as const;
export type Color = (typeof COLORS)[number];
export type CardColor = Color | 'wild';

export type CardKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface Card {
  /** Unique id inside a deck, e.g. "r-7-a", "wild4-c". */
  id: string;
  color: CardColor;
  kind: CardKind;
  /** 0-9 for number cards, null otherwise. */
  value: number | null;
}

export type BotLevel = 'easy' | 'normal' | 'hard';

export interface PlayerConfig {
  id: string;
  name: string;
  isBot: boolean;
  botLevel?: BotLevel;
}

export interface PlayerState extends PlayerConfig {
  hand: Card[];
  score: number;
  connected: boolean;
  /** True once the player has correctly called UNO this round. */
  saidUno: boolean;
}

export type GamePhase = 'lobby' | 'choosing-initial-color' | 'playing' | 'round-over' | 'game-over';

export interface PendingWild4 {
  /** Player who played the wild draw four. */
  playerId: string;
  /** Color declared by that player. */
  declaredColor: Color;
  /** Active color before the wild4 was played (used for challenge judging). */
  previousColor: Color;
}

export interface LogEntry {
  id: string;
  at: number;
  text: string;
  playerId?: string;
}

export interface GameState {
  roomId: string;
  players: PlayerState[];
  drawPile: Card[];
  discardPile: Card[];
  /** Active color; wild cards do not overwrite the card's own color. */
  activeColor: Color;
  currentPlayerIndex: number;
  direction: 1 | -1;
  phase: GamePhase;
  hasDrawnThisTurn: boolean;
  /** Card drawn this turn that may still be played, or null. */
  drawnCardId: string | null;
  pendingWild4: PendingWild4 | null;
  roundNumber: number;
  targetScore: number;
  roundWinnerId: string | null;
  winnerId: string | null;
  dealerIndex: number;
  log: LogEntry[];
  lastAction: string;
  createdAt: number;
  turnStartedAt: number;
}

export interface ClientGameState {
  roomId: string;
  phase: GamePhase;
  players: PublicPlayer[];
  youId: string;
  yourHand: Card[];
  discardPile: Card[];
  drawPileCount: number;
  activeColor: Color;
  currentPlayerIndex: number;
  direction: 1 | -1;
  hasDrawnThisTurn: boolean;
  drawnCardId: string | null;
  pendingWild4: PendingWild4 | null;
  roundNumber: number;
  targetScore: number;
  roundWinnerId: string | null;
  winnerId: string | null;
  dealerIndex: number;
  log: LogEntry[];
  lastAction: string;
  turnStartedAt: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  isBot: boolean;
  connected: boolean;
  score: number;
  handCount: number;
  saidUno: boolean;
}

export interface LegalActions {
  isYourTurn: boolean;
  playableCardIds: string[];
  canDraw: boolean;
  canPass: boolean;
  canCallUno: boolean;
  canChallenge: boolean;
  canAcceptWild4: boolean;
  mustChooseColor: boolean;
}

export type GameAction =
  | { type: 'play'; playerId: string; cardId: string; declaredColor?: Color; callUno?: boolean }
  | { type: 'draw'; playerId: string }
  | { type: 'pass'; playerId: string }
  | { type: 'chooseColor'; playerId: string; color: Color }
  | { type: 'callUno'; playerId: string }
  | { type: 'challenge'; playerId: string }
  | { type: 'acceptWild4'; playerId: string }
  | { type: 'nextRound' };

export type GameEvent =
  | { type: 'round-started'; dealerId: string; roundNumber: number }
  | { type: 'card-played'; playerId: string; card: Card; declaredColor?: Color }
  | {
      type: 'cards-drawn';
      playerId: string;
      count: number;
      reason: 'turn' | 'draw2' | 'wild4' | 'challenge-win' | 'challenge-lose' | 'uno-penalty' | 'initial-draw2';
    }
  | { type: 'skipped'; playerId: string }
  | { type: 'reversed' }
  | { type: 'color-chosen'; playerId: string; color: Color }
  | { type: 'uno-called'; playerId: string }
  | { type: 'uno-penalty'; playerId: string; count: number }
  | { type: 'challenge'; challengerId: string; targetId: string; success: boolean }
  | { type: 'round-over'; winnerId: string; gained: number; scores: Record<string, number> }
  | { type: 'game-over'; winnerId: string }
  | { type: 'pile-reshuffled' }
  | { type: 'turn-changed'; playerId: string };

export type ErrorCode =
  | 'E_NOT_YOUR_TURN'
  | 'E_UNKNOWN_PLAYER'
  | 'E_CARD_NOT_IN_HAND'
  | 'E_ILLEGAL_PLAY'
  | 'E_WILD4_ILLEGAL'
  | 'E_INVALID_PHASE'
  | 'E_CANNOT_DRAW'
  | 'E_CANNOT_PASS'
  | 'E_NO_CHALLENGE'
  | 'E_NO_UNO'
  | 'E_ILLEGAL_ACTION'
  | 'E_EMPTY_PILE';

export type ActionResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; code: ErrorCode; error: string };

export interface GameOptions {
  targetScore?: number;
  /** Injectible RNG for deterministic tests. Must return [0, 1). */
  rng?: () => number;
  roomId?: string;
  /**
   * Test-only hook: pre-ordered deck. The first element is the first card dealt
   * (to the dealer's left), and the last element is the bottom of the draw pile.
   * When provided the deck is used as-is, without shuffling.
   */
  deck?: Card[];
}
