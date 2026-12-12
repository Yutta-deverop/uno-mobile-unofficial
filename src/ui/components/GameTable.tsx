import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretLeft,
  GearSix,
  ListDashes,
  WifiSlash,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import {
  canPlay,
  COLORS,
  type Card,
  type ClientGameState,
  type Color,
  type GameAction,
  type GameEvent,
} from '@/game';
import type { Settings } from '@/storage/settings';
import { cardLabel } from '@/game';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { IconButton } from './IconButton';
import { Modal } from './Modal';
import { ResultOverlay } from './ResultOverlay';
import { Sheet } from './Sheet';
import { Toast, type ToastMessage } from './Toast';
import { Toggle } from './Toggle';
import { TurnBanner } from './TurnBanner';
import { UnoCard } from './UnoCard';
import { playSound, vibrate, type SoundName } from '../sound';
import { COLOR_LABELS } from '../version';

export interface GameTableProps {
  view: ClientGameState;
  events: GameEvent[];
  error?: string | null;
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  onSend: (action: GameAction) => void;
  onLeave: () => void;
  onHome?: () => void;
  onNextRound?: () => void;
  canNextRound?: boolean;
  waitingForHost?: boolean;
  onRestart?: () => void;
  historySaved?: boolean;
  mode: 'bot' | 'online';
  connectionNote?: string | null;
}

type ColorTarget = { mode: 'play'; cardId: string } | { mode: 'initial' };

const COLOR_OPTIONS: readonly Color[] = COLORS;

function formatLogTime(at: number): string {
  try {
    return new Date(at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/** Shared game table used by both the bot match and the online match. */
export function GameTable({
  view,
  events,
  error = null,
  settings,
  onSettingsChange,
  onSend,
  onLeave,
  onHome,
  onNextRound,
  canNextRound = false,
  waitingForHost = false,
  onRestart,
  historySaved = false,
  mode,
  connectionNote = null,
}: GameTableProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [colorTarget, setColorTarget] = useState<ColorTarget | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [roundResult, setRoundResult] = useState<{ winnerId: string; gained: number } | null>(null);
  const [unoPending, setUnoPending] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [challengeSeconds, setChallengeSeconds] = useState(7);

  const lastEventsRef = useRef<GameEvent[] | null>(null);
  const lastErrorRef = useRef<string | null>(null);
  const challengeSentRef = useRef(false);
  const celebrateTimer = useRef<number | null>(null);

  const topCard = view.discardPile[view.discardPile.length - 1];
  const me = view.players.find((player) => player.id === view.youId);
  const currentPlayer = view.players[view.currentPlayerIndex];
  const opponents = view.players.filter((player) => player.id !== view.youId);
  const isMyTurn = currentPlayer?.id === view.youId;
  const pending = view.pendingWild4;
  const mustChooseInitial = view.phase === 'choosing-initial-color' && isMyTurn;
  const challengeOpen = Boolean(
    view.phase === 'playing' &&
      pending &&
      currentPlayer?.id === view.youId &&
      pending.playerId !== view.youId,
  );
  const canDrawNow =
    isMyTurn && view.phase === 'playing' && !pending && !view.hasDrawnThisTurn;
  const canPassNow =
    isMyTurn && view.phase === 'playing' && !pending && view.hasDrawnThisTurn;
  const canCallUno = Boolean(
    view.phase === 'playing' &&
      !pending &&
      view.yourHand.length === 1 &&
      me &&
      !me.saidUno,
  );

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'default') => {
    setToast({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, tone });
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  const nameOf = useCallback(
    (playerId: string | undefined) =>
      view.players.find((player) => player.id === playerId)?.name ?? 'プレイヤー',
    [view.players],
  );

  const evaluate = useCallback(
    (card: Card): { playable: boolean; reason: string } => {
      if (view.phase !== 'playing') return { playable: false, reason: '今は場に出せません' };
      if (!topCard) return { playable: false, reason: '場札がありません' };
      if (!isMyTurn) return { playable: false, reason: `${currentPlayer?.name ?? '相手'} の番です` };
      if (pending) return { playable: false, reason: 'ワイルドドロー4の解決待ちです' };
      if (view.hasDrawnThisTurn && view.drawnCardId !== card.id) {
        return { playable: false, reason: '引いたカード以外は出せません' };
      }
      if (!canPlay(card, view.activeColor, topCard, view.yourHand)) {
        return { playable: false, reason: '色か数字が合いません' };
      }
      return { playable: true, reason: '' };
    },
    [view.phase, view.hasDrawnThisTurn, view.drawnCardId, view.activeColor, view.yourHand, topCard, isMyTurn, currentPlayer?.name, pending],
  );

  const selectedCard = useMemo(
    () => view.yourHand.find((card) => card.id === selectedCardId) ?? null,
    [view.yourHand, selectedCardId],
  );
  const selectedPlayable = selectedCard ? evaluate(selectedCard).playable : false;

  const playCard = useCallback(
    (card: Card, declaredColor?: Color) => {
      const action: GameAction = declaredColor
        ? { type: 'play', playerId: view.youId, cardId: card.id, declaredColor }
        : { type: 'play', playerId: view.youId, cardId: card.id };
      playSound('play');
      vibrate(8);
      onSend(action);
      setSelectedCardId(null);
      setColorTarget(null);
    },
    [onSend, view.youId],
  );

  const activateCard = (card: Card) => {
    const { playable, reason } = evaluate(card);
    if (!playable) {
      pushToast(reason, 'warning');
      return;
    }
    if (selectedCardId === card.id) {
      if (card.kind === 'wild' || card.kind === 'wild4') {
        setColorTarget({ mode: 'play', cardId: card.id });
      } else {
        playCard(card);
      }
      return;
    }
    playSound('click');
    vibrate(6);
    setSelectedCardId(card.id);
    if (card.kind === 'wild' || card.kind === 'wild4') {
      setColorTarget({ mode: 'play', cardId: card.id });
    }
  };

  /** Swipe-up-to-play: play immediately when legal, otherwise explain why not. */
  const swipePlayCard = (card: Card) => {
    const { playable, reason } = evaluate(card);
    if (!playable) {
      pushToast(reason, 'warning');
      return;
    }
    playSound('play');
    vibrate(10);
    if (card.kind === 'wild' || card.kind === 'wild4') {
      setSelectedCardId(card.id);
      setColorTarget({ mode: 'play', cardId: card.id });
      return;
    }
    playCard(card);
  };

  const playSelected = () => {
    if (!selectedCard || !selectedPlayable) return;
    if (selectedCard.kind === 'wild' || selectedCard.kind === 'wild4') {
      setColorTarget({ mode: 'play', cardId: selectedCard.id });
      return;
    }
    playCard(selectedCard);
  };

  const chooseColor = (color: Color) => {
    if (!colorTarget) return;
    if (colorTarget.mode === 'initial') {
      playSound('click');
      onSend({ type: 'chooseColor', playerId: view.youId, color });
      setColorTarget(null);
      return;
    }
    const card = view.yourHand.find((item) => item.id === colorTarget.cardId);
    if (card) playCard(card, color);
  };

  const drawCard = () => {
    if (!canDrawNow) return;
    playSound('draw');
    vibrate(8);
    onSend({ type: 'draw', playerId: view.youId });
  };

  const passTurn = () => {
    if (!canPassNow) return;
    playSound('click');
    onSend({ type: 'pass', playerId: view.youId });
  };

  const callUno = () => {
    if (!canCallUno || unoPending) return;
    setUnoPending(true);
    playSound('uno');
    vibrate(15);
    onSend({ type: 'callUno', playerId: view.youId });
    setCelebrate(true);
    if (celebrateTimer.current !== null) window.clearTimeout(celebrateTimer.current);
    celebrateTimer.current = window.setTimeout(() => setCelebrate(false), 2600);
  };

  const sendChallenge = (type: 'challenge' | 'acceptWild4') => {
    if (challengeSentRef.current) return;
    challengeSentRef.current = true;
    playSound('click');
    onSend({ type, playerId: view.youId });
  };

  // Latest event batch → toast + sound. The array identity prevents replays.
  useEffect(() => {
    if (lastEventsRef.current === events) return;
    lastEventsRef.current = events;
    if (events.length === 0) return;

    const roundEvent = events.find(
      (event): event is Extract<GameEvent, { type: 'round-over' }> => event.type === 'round-over',
    );
    const gameEvent = events.find(
      (event): event is Extract<GameEvent, { type: 'game-over' }> => event.type === 'game-over',
    );
    if (roundEvent) {
      setRoundResult({ winnerId: roundEvent.winnerId, gained: roundEvent.gained });
    }
    if (roundEvent || gameEvent) {
      playSound('win');
      return;
    }

    let bestPriority = -1;
    let message = '';
    let tone: ToastMessage['tone'] = 'default';
    let sound: SoundName | null = null;
    let soundPriority = -1;

    const consider = (priority: number, text: string, nextTone: ToastMessage['tone'] = 'default') => {
      if (priority >= bestPriority) {
        bestPriority = priority;
        message = text;
        tone = nextTone;
      }
    };
    const setSound = (priority: number, nextSound: SoundName) => {
      if (priority >= soundPriority) {
        soundPriority = priority;
        sound = nextSound;
      }
    };

    for (const event of events) {
      switch (event.type) {
        case 'round-started':
          consider(5, `ラウンド ${event.roundNumber} 開始`);
          break;
        case 'card-played':
          consider(
            30,
            event.declaredColor
              ? `${nameOf(event.playerId)} が ${cardLabel(event.card)} を出し、${COLOR_LABELS[event.declaredColor]}を宣言`
              : `${nameOf(event.playerId)} が ${cardLabel(event.card)} を出しました`,
          );
          setSound(20, 'play');
          break;
        case 'cards-drawn': {
          const reason =
            event.reason === 'wild4' || event.reason === 'challenge-lose'
              ? '（ドロー4）'
              : event.reason === 'uno-penalty'
                ? '（UNOペナルティ）'
                : '';
          consider(25, `${nameOf(event.playerId)} が ${event.count} 枚引きました${reason}`);
          setSound(10, 'draw');
          break;
        }
        case 'skipped':
          consider(20, `${nameOf(event.playerId)} はスキップされました`);
          break;
        case 'reversed':
          consider(20, '順番が逆になりました');
          break;
        case 'color-chosen':
          consider(20, `${nameOf(event.playerId)} が ${COLOR_LABELS[event.color]} を宣言`);
          break;
        case 'uno-called':
          consider(40, `${nameOf(event.playerId)}「UNO!」`, 'success');
          setSound(30, 'uno');
          break;
        case 'uno-penalty':
          consider(50, `${nameOf(event.playerId)} に UNO ペナルティ（+${event.count}枚）`, 'warning');
          setSound(30, 'uno');
          break;
        case 'challenge':
          consider(
            60,
            event.success
              ? `${nameOf(event.challengerId)} の挑戦成功。${nameOf(event.targetId)} が 4 枚引きます`
              : `${nameOf(event.challengerId)} の挑戦は失敗。6 枚引きます`,
            event.success ? 'success' : 'warning',
          );
          setSound(25, 'draw');
          break;
        case 'pile-reshuffled':
          consider(10, '山札を補充しました');
          break;
        case 'turn-changed':
          if (event.playerId === view.youId) {
            consider(15, 'あなたの番です', 'success');
            vibrate(12);
          }
          break;
        default:
          break;
      }
    }

    if (message) pushToast(message, tone);
    if (sound) playSound(sound);
  }, [events, nameOf, pushToast, view.youId]);

  // Surface session errors as a warning toast.
  useEffect(() => {
    if (error && error !== lastErrorRef.current) {
      lastErrorRef.current = error;
      pushToast(error, 'warning');
      playSound('click');
    }
    if (!error) lastErrorRef.current = null;
  }, [error, pushToast]);

  // Reset transient UI when the phase or turn changes.
  useEffect(() => {
    if (view.phase === 'playing') setRoundResult(null);
    if (view.phase !== 'playing' && colorTarget?.mode === 'play') setColorTarget(null);
  }, [view.phase, colorTarget]);

  useEffect(() => {
    if (!isMyTurn || pending) setSelectedCardId(null);
  }, [isMyTurn, pending]);

  useEffect(() => {
    if (view.drawnCardId && isMyTurn && !pending && view.phase === 'playing') {
      const card = view.yourHand.find((item) => item.id === view.drawnCardId);
      if (card) setSelectedCardId(card.id);
    }
  }, [view.drawnCardId, view.yourHand, isMyTurn, pending, view.phase]);

  useEffect(() => {
    if (selectedCardId && !view.yourHand.some((card) => card.id === selectedCardId)) {
      setSelectedCardId(null);
    }
  }, [view.yourHand, selectedCardId]);

  useEffect(() => {
    if (mustChooseInitial) setColorTarget({ mode: 'initial' });
  }, [mustChooseInitial]);

  useEffect(() => {
    if (!canCallUno) setUnoPending(false);
  }, [canCallUno]);

  useEffect(() => {
    if (error) challengeSentRef.current = false;
  }, [error]);

  // Wild4 challenge decision window: 7 seconds, then auto-accept.
  useEffect(() => {
    if (!challengeOpen) {
      challengeSentRef.current = false;
      return;
    }
    setChallengeSeconds(7);
    const startedAt = Date.now();
    const tick = () => {
      const left = Math.max(0, 7 - Math.floor((Date.now() - startedAt) / 1000));
      setChallengeSeconds(left);
      if (left <= 0 && !challengeSentRef.current) {
        challengeSentRef.current = true;
        onSend({ type: 'acceptWild4', playerId: view.youId });
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [challengeOpen, onSend, view.youId]);

  useEffect(
    () => () => {
      if (celebrateTimer.current !== null) window.clearTimeout(celebrateTimer.current);
    },
    [],
  );

  let turnText = `${currentPlayer?.name ?? '相手'} の番です`;
  let turnTone: 'you' | 'opponent' | 'waiting' | 'result' = 'opponent';
  if (view.phase === 'round-over' || view.phase === 'game-over') {
    turnText = view.phase === 'game-over' ? 'ゲーム終了' : 'ラウンド終了';
    turnTone = 'result';
  } else if (pending) {
    if (challengeOpen) {
      turnText = 'チャレンジを選んでください';
      turnTone = 'you';
    } else if (pending.playerId === view.youId) {
      turnText = '相手の選択待ちです';
      turnTone = 'waiting';
    } else {
      turnText = `${nameOf(pending.playerId)} のワイルドドロー4`;
      turnTone = 'waiting';
    }
  } else if (mustChooseInitial) {
    turnText = '色を選んでください';
    turnTone = 'you';
  } else if (view.phase === 'choosing-initial-color') {
    turnText = `${currentPlayer?.name ?? '相手'} が色を選んでいます`;
    turnTone = 'waiting';
  } else if (isMyTurn) {
    turnText = 'あなたの番です';
    turnTone = 'you';
  }

  const leaveToHome = () => {
    if (onHome) onHome();
    else onLeave();
  };

  const actionDisabled = Boolean(pending) || view.phase !== 'playing';

  return (
    <div className="table">
      <Toast message={toast} onDone={clearToast} />
      {celebrate ? <ConfettiBurst /> : null}
      {connectionNote ? (
        <div className="conn-banner conn-banner--table" role="status" aria-live="polite">
          <WifiSlash size={16} weight="bold" aria-hidden="true" />
          <span>{connectionNote}</span>
        </div>
      ) : null}

      <header className="table__hud">
        <IconButton label="対戦を離れる" onClick={() => setLeaveOpen(true)}>
          <CaretLeft size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <div className="table__title" aria-label={`ラウンド ${view.roundNumber}、目標 ${view.targetScore}点`}>
          <span>ラウンド {view.roundNumber}</span>
          <span className="table__sep" aria-hidden="true" />
          <span>目標 {view.targetScore}</span>
        </div>
        <IconButton label="プレイログを開く" onClick={() => setLogOpen(true)}>
          <ListDashes size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <IconButton label="クイック設定を開く" onClick={() => setSettingsOpen(true)}>
          <GearSix size={22} weight="bold" aria-hidden="true" />
        </IconButton>
      </header>

      <div className="opponents" aria-label="対戦相手">
        {opponents.map((player) => {
          const active = currentPlayer?.id === player.id;
          const uno = player.saidUno && player.handCount === 1;
          return (
            <div
              key={player.id}
              className={`opponent ${active ? 'opponent--active' : ''} ${
                player.connected ? '' : 'opponent--offline'
              }`.trim()}
            >
              <span className="opponent__avatar">
                <Avatar name={player.name} size="md" muted={!player.connected} />
                {uno ? <span className="opponent__uno">UNO</span> : null}
              </span>
              <span className="opponent__name">{player.name}</span>
              <span className="opponent__hand" aria-label={`残り${player.handCount}枚`}>
                <span className="mini-stack" aria-hidden="true">
                  <span className="card-back card-back--mini" />
                  <span className="card-back card-back--mini" />
                </span>
                <span className="opponent__count">{player.handCount}</span>
              </span>
              {player.connected ? (
                <span className="opponent__score">{player.score}点</span>
              ) : (
                <span className="opponent__offline">
                  <WifiSlash size={12} weight="bold" aria-hidden="true" /> 切断
                </span>
              )}
            </div>
          );
        })}
      </div>

      <main className="table__center">
        <div className="piles">
          <div className="pile">
            <button
              type="button"
              className="draw-pile"
              onClick={drawCard}
              disabled={!canDrawNow}
              aria-label={`山札から引く。残り${view.drawPileCount}枚${
                canDrawNow ? '' : '。今は引けません'
              }`}
            >
              <span className="card-back card-back--stack card-back--stack-1" aria-hidden="true" />
              <span className="card-back card-back--stack card-back--stack-2" aria-hidden="true" />
              <span className="card-back card-back--stack card-back--stack-3" aria-hidden="true">
                <span className="card-back__mark">UNO</span>
              </span>
            </button>
            <span className="pile__label">
              山札 <strong>{view.drawPileCount}</strong>
            </span>
          </div>

          <div className="pile">
            <div
              className="discard-wrap"
              style={{ '--aura-color': `var(--uno-${view.activeColor})` } as CSSProperties}
            >
              {topCard ? (
                <UnoCard key={topCard.id} card={topCard} size="lg" labelSuffix="場札" />
              ) : (
                <span className="discard-empty">場札</span>
              )}
            </div>
            <span className="pile__label">場札</span>
          </div>
        </div>

        <div className="table__meta">
          <span className="color-chip">
            <span className={`color-dot color-dot--${view.activeColor}`} aria-hidden="true" />
            現在の色: {COLOR_LABELS[view.activeColor]}
          </span>
          <span className="direction-chip">
            {view.direction === 1 ? (
              <ArrowClockwise size={15} weight="bold" aria-hidden="true" />
            ) : (
              <ArrowCounterClockwise size={15} weight="bold" aria-hidden="true" />
            )}
            {view.direction === 1 ? '時計回り' : '反時計回り'}
          </span>
        </div>
      </main>

      <div className="table__turn">
        <TurnBanner tone={turnTone}>{turnText}</TurnBanner>
      </div>

      <div
        className="hand"
        role="group"
        aria-label={`あなたの手札、${view.yourHand.length}枚`}
      >
        {view.yourHand.length === 0 ? (
          <p className="hand__empty">手札がありません</p>
        ) : (
          view.yourHand.map((card, index) => {
            const { playable, reason } = evaluate(card);
            const state =
              selectedCardId === card.id
                ? 'selected'
                : !playable
                  ? 'disabled'
                  : view.drawnCardId === card.id
                    ? 'drawn'
                    : 'playable';
            return (
              <div
                className={`hand__item ${selectedCardId === card.id ? 'hand__item--selected' : ''}`.trim()}
                key={card.id}
                style={{
                  '--tilt': `${(index - (view.yourHand.length - 1) / 2) * 1.4}deg`,
                } as CSSProperties}
              >
                <UnoCard
                  card={card}
                  size="md"
                  state={state}
                  disabled={!playable}
                  onSelect={() => activateCard(card)}
                  onSwipeUp={() => swipePlayCard(card)}
                  labelSuffix={playable ? undefined : reason}
                />
              </div>
            );
          })
        )}
      </div>

      <div className="table__actions">
        {canCallUno ? (
          <button
            type="button"
            className="uno-call"
            onClick={callUno}
            disabled={unoPending}
            aria-label="UNO を宣言する"
          >
            UNO!
          </button>
        ) : null}

        {pending ? (
          <p className="action-hint" role="status">
            {challengeOpen
              ? 'チャレンジするか、4枚引いて受け入れてください。'
              : 'ワイルドドロー4の解決を待っています。'}
          </p>
        ) : (
          <div className="action-row">
            {canPassNow ? (
              <>
                <Button
                  variant="primary"
                  onClick={playSelected}
                  disabled={!selectedPlayable || actionDisabled}
                >
                  このカードを出す
                </Button>
                <Button variant="ghost" onClick={passTurn} disabled={!canPassNow}>
                  パス
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  onClick={drawCard}
                  disabled={!canDrawNow || actionDisabled}
                >
                  山札を引く
                </Button>
                <Button
                  variant="primary"
                  onClick={playSelected}
                  disabled={!selectedPlayable || actionDisabled}
                >
                  このカードを出す
                </Button>
              </>
            )}
          </div>
        )}
        {isMyTurn && view.phase === 'playing' && !pending ? (
          <p className="hand-hint">タップで選ぶか、上にスワイプしてもカードを出せます</p>
        ) : null}
      </div>

      <Sheet
        open={colorTarget !== null}
        onClose={() => setColorTarget(null)}
        dismissible={colorTarget?.mode !== 'initial'}
        title={colorTarget?.mode === 'initial' ? '最初の色を選んでください' : '色を宣言'}
        description={
          colorTarget?.mode === 'initial'
            ? '場札がワイルドです。続ける色を選びます。'
            : 'ワイルドを出したあとの色を選びます。'
        }
      >
        <div className="color-grid">
          {COLOR_OPTIONS.map((color) => (
            <button
              key={color}
              type="button"
              className={`color-option color-option--${color}`}
              onClick={() => chooseColor(color)}
            >
              <span className={`color-dot color-dot--${color} color-dot--lg`} aria-hidden="true" />
              <span>{COLOR_LABELS[color]}</span>
            </button>
          ))}
        </div>
        <p className="sheet__note">
          色の名前と色見本を併記しています。色だけに頼らず選べます。
        </p>
      </Sheet>

      <ModalChallenge
        open={challengeOpen}
        seconds={challengeSeconds}
        attackerName={pending ? nameOf(pending.playerId) : ''}
        onChallenge={() => sendChallenge('challenge')}
        onAccept={() => sendChallenge('acceptWild4')}
      />

      <Sheet open={logOpen} onClose={() => setLogOpen(false)} title="プレイログ" description="新しい順">
        {view.log.length === 0 ? (
          <p className="sheet__note">まだログがありません。</p>
        ) : (
          <ol className="log-list">
            {[...view.log].reverse().map((entry) => (
              <li key={entry.id} className="log-list__item">
                <span className="log-list__time">{formatLogTime(entry.at)}</span>
                <span className="log-list__text">{entry.text}</span>
              </li>
            ))}
          </ol>
        )}
      </Sheet>

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="クイック設定">
        <div className="settings-stack">
          <Toggle
            label="効果音"
            description="操作音と勝利音"
            checked={settings.sound}
            onChange={(value) => onSettingsChange({ sound: value })}
          />
          <Toggle
            label="振動"
            description="対応端末のみ"
            checked={settings.haptics}
            onChange={(value) => onSettingsChange({ haptics: value })}
          />
          <Toggle
            label="アニメーション低減"
            description="動きを少なくします"
            checked={settings.reduceMotion}
            onChange={(value) => onSettingsChange({ reduceMotion: value })}
          />
          <p className="sheet__note">
            {mode === 'bot' ? 'ボット対戦はオフラインでも続けられます。' : 'オンライン対戦は通信が必要です。'}
          </p>
        </div>
      </Sheet>

      <ConfirmDialog
        open={leaveOpen}
        title={view.phase === 'game-over' ? 'ホームに戻りますか？' : '対戦を離れますか？'}
        description={
          view.phase === 'game-over'
            ? '結果はプレイ履歴に保存されています。'
            : '進行中のラウンドは中断されます。よろしいですか？'
        }
        confirmLabel="離れる"
        danger
        onCancel={() => setLeaveOpen(false)}
        onConfirm={() => {
          setLeaveOpen(false);
          onLeave();
        }}
      />

      {(view.phase === 'round-over' || view.phase === 'game-over') && (
        <ResultOverlay
          view={view}
          gained={roundResult?.gained ?? null}
          historySaved={historySaved}
          canNextRound={canNextRound}
          onNextRound={onNextRound}
          onRestart={onRestart}
          onHome={leaveToHome}
          waitingForHost={waitingForHost}
        />
      )}
    </div>
  );
}

function ModalChallenge({
  open,
  seconds,
  attackerName,
  onChallenge,
  onAccept,
}: {
  open: boolean;
  seconds: number;
  attackerName: string;
  onChallenge: () => void;
  onAccept: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={() => {}}
      closable={false}
      title="チャレンジしますか？"
      description={`${attackerName} がワイルドドロー4を出しました。チャレンジに成功すると相手が4枚、失敗するとあなたが6枚引きます。`}
      footer={
        <div className="modal__actions">
          <Button variant="secondary" onClick={onAccept}>
            4枚引いて受け入れる
          </Button>
          <Button variant="primary" onClick={onChallenge}>
            チャレンジする
          </Button>
        </div>
      }
    >
      <div className="challenge">
        <span className="challenge__eyebrow">ワイルドドロー4</span>
        <div className="challenge__timer" aria-hidden="true">
          <span className="challenge__number">{seconds}</span>
          <span className="challenge__unit">秒</span>
        </div>
        <p className="challenge__auto">
          あと {seconds} 秒で自動的に受け入れます。
        </p>
      </div>
    </Modal>
  );
}

function ConfettiBurst() {
  const pieces = Array.from({ length: 16 }, (_, index) => {
    const style = {
      '--x': `${(index * 41 + 9) % 100}%`,
      '--delay': `${(index % 6) * 60}ms`,
      '--duration': `${1600 + (index % 4) * 120}ms`,
      '--drift': `${((index % 5) - 2) * 18}px`,
      '--rot': `${(index * 61) % 360}deg`,
      '--piece-color': `var(--uno-${['red', 'blue', 'yellow', 'green'][index % 4]})`,
      '--piece-w': index % 3 === 0 ? '6px' : '4px',
      '--piece-h': index % 4 === 0 ? '9px' : '12px',
    } as CSSProperties;
    return <span key={index} className="confetti__piece confetti__piece--burst" style={style} />;
  });
  return (
    <div className="confetti confetti--burst" aria-hidden="true">
      {pieces}
    </div>
  );
}
