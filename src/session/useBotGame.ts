import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  applyAction,
  beginNextRound,
  chooseBotAction,
  createGame,
  startRound,
  toClientView,
} from '../game/index';
import type { GameAction, GameEvent, GameState, PlayerConfig } from '../game/types';
import type { BotGameOptions, BotGameSession } from './types';

const BOT_DELAY_MS = 700;
const UNO_WINDOW_MS = 1800;
const MAX_EVENTS = 20;

function roundStartedEvents(state: GameState): GameEvent[] {
  const dealer = state.players[state.dealerIndex] ?? state.players[0];
  return [
    {
      type: 'round-started',
      dealerId: dealer ? dealer.id : '',
      roundNumber: state.roundNumber,
    },
  ];
}

/**
 * Local bot match. Runs the same engine as the server, entirely in the browser.
 * Bot turns are scheduled with setTimeout and cancelled on unmount/restart.
 */
export function useBotGame(options: BotGameOptions): BotGameSession {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [game, setGame] = useState<GameState | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBotTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commit = useCallback((next: GameState, nextEvents: GameEvent[]) => {
    gameRef.current = next;
    setGame(next);
    setEvents(nextEvents.slice(-MAX_EVENTS));
    setError(null);
  }, []);

  const buildGame = useCallback((): GameState => {
    const current = optionsRef.current;
    const botCount = Math.min(3, Math.max(1, Math.floor(current.botCount) || 1));
    const players: PlayerConfig[] = [
      { id: 'you', name: current.playerName.trim() || 'あなた', isBot: false },
    ];
    for (let i = 1; i <= botCount; i += 1) {
      players.push({
        id: `cpu-${i}`,
        name: `CPU ${i}`,
        isBot: true,
        botLevel: current.botLevel,
      });
    }
    return startRound(
      createGame(players, {
        targetScore: current.targetScore,
      }),
    );
  }, []);

  const start = useCallback(() => {
    clearBotTimer();
    try {
      const state = buildGame();
      gameRef.current = state;
      setGame(state);
      setEvents(roundStartedEvents(state));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ゲームを開始できませんでした。');
    }
  }, [buildGame, clearBotTimer]);

  const nextRound = useCallback(() => {
    const state = gameRef.current;
    if (!state) return;
    if (state.phase !== 'round-over') {
      setError('次のラウンドに進めるのはラウンド終了後です。');
      return;
    }
    clearBotTimer();
    try {
      const next = beginNextRound(state);
      commit(next, roundStartedEvents(next));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '次のラウンドを開始できませんでした。');
    }
  }, [clearBotTimer, commit]);

  const send = useCallback(
    (action: GameAction) => {
      if (action.type === 'nextRound') {
        nextRound();
        return;
      }
      const state = gameRef.current;
      if (!state) {
        setError('ゲームが開始されていません。');
        return;
      }
      // Do not clear a pending bot timer here: on success the bot effect
      // cleanup does it, and on failure the bot must still take its turn.
      const safeAction = { ...action, playerId: 'you' } as GameAction;
      try {
        const result = applyAction(state, safeAction);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        commit(result.state, result.events);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '操作を適用できませんでした。');
      }
    },
    [clearBotTimer, commit, nextRound],
  );

  // Bot turn scheduler.
  useEffect(() => {
    if (!game) return;
    if (game.phase !== 'playing' && game.phase !== 'choosing-initial-color') return;
    const actor = game.players[game.currentPlayerIndex];
    if (!actor || !actor.isBot) return;

    // Give the human a real window to hit UNO after dropping to one card.
    const humanUnoPending = game.players.some(
      (player) => !player.isBot && player.hand.length === 1 && !player.saidUno,
    );
    const delay = humanUnoPending ? UNO_WINDOW_MS : BOT_DELAY_MS;

    clearBotTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const current = gameRef.current;
      if (!current) return;
      if (current.phase !== 'playing' && current.phase !== 'choosing-initial-color') return;
      const bot = current.players[current.currentPlayerIndex];
      if (!bot || !bot.isBot) return;

      try {
        const action = chooseBotAction(current, bot.id, bot.botLevel ?? 'normal');
        if (!action) {
          setError('ボットが操作を選べませんでした。');
          return;
        }
        const result = applyAction(current, action);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        commit(result.state, result.events);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'ボットの操作に失敗しました。');
      }
    }, delay);

    return clearBotTimer;
  }, [game, clearBotTimer, commit]);

  useEffect(() => () => clearBotTimer(), [clearBotTimer]);

  const view = useMemo(() => {
    if (!game) return null;
    try {
      return toClientView(game, 'you');
    } catch {
      return null;
    }
  }, [game]);

  return {
    view,
    events,
    error,
    start,
    send,
    nextRound,
    restart: start,
  };
}
