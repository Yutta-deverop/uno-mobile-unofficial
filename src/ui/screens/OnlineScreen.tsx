import { CaretLeft, Copy, Crown, ShareNetwork, WifiHigh, WifiSlash } from '@phosphor-icons/react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useOnlineGame } from '@/session';
import { addMatch, newMatchId, type MatchRecord } from '@/storage/history';
import type { Settings } from '@/storage/settings';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { GameTable } from '../components/GameTable';
import { IconButton } from '../components/IconButton';
import { SegmentedControl } from '../components/SegmentedControl';
import { Toast, type ToastMessage } from '../components/Toast';
import { playSound } from '../sound';

export interface OnlineScreenProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  mode: 'online' | 'near';
  initialRoomCode?: string;
  onHome: () => void;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_HINT_KEY = 'uno:room:v1';

function normalizeCodeInput(value: string): string {
  return value
    .toUpperCase()
    .split('')
    .filter((char) => CODE_ALPHABET.includes(char))
    .join('')
    .slice(0, 4);
}

function readRoomHint(): { code: string; name: string } | null {
  try {
    const raw = sessionStorage.getItem(ROOM_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: unknown; name?: unknown };
    if (typeof parsed.code === 'string' && /^[A-Z0-9]{4}$/.test(parsed.code)) {
      return { code: parsed.code, name: typeof parsed.name === 'string' ? parsed.name : '' };
    }
  } catch {
    // ignore
  }
  return null;
}

function statusNote(status: string): string | null {
  if (status === 'connecting') return 'サーバーに接続しています…';
  if (status === 'reconnecting') return '再接続しています…';
  if (status === 'error') return '接続できません。サーバーが起動しているか確認してください。';
  return null;
}

export function OnlineScreen({
  settings,
  onSettingsChange,
  mode,
  initialRoomCode = '',
  onHome,
}: OnlineScreenProps) {
  const {
    status,
    view,
    room,
    youId,
    isHost,
    error,
    events,
    createRoom,
    joinRoom,
    setReady,
    startGame,
    send,
    nextRound,
    leave,
  } = useOnlineGame();

  const [tab, setTab] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [targetScore, setTargetScore] = useState(settings.targetScore);
  const [joinCode, setJoinCode] = useState(normalizeCodeInput(initialRoomCode));
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resumeHint, setResumeHint] = useState(readRoomHint);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [historySaved, setHistorySaved] = useState(false);

  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const startTimeRef = useRef(Date.now());
  const savedGameRef = useRef('');
  const showHint = Boolean(resumeHint && !room && !view);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'default') => {
    setToast({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, tone });
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  const roomUrl = room
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/?room=${room.code}`
    : '';
  const isLocalhost =
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1', '[::1]', '::1'].includes(window.location.hostname);

  // Reset per-room bookkeeping.
  useEffect(() => {
    setHistorySaved(false);
    savedGameRef.current = '';
    if (room?.code) startTimeRef.current = Date.now();
  }, [room?.code]);

  // Generate the invite QR whenever the code changes.
  useEffect(() => {
    const canvas = qrCanvasRef.current;
    if (!canvas || !room?.code) return;
    let dark = '#08130e';
    let light = '#f4f7f2';
    try {
      const styles = window.getComputedStyle(document.documentElement);
      dark = styles.getPropertyValue('--bg-base').trim() || dark;
      light = styles.getPropertyValue('--text-primary').trim() || light;
    } catch {
      // fall back to the token values above
    }
    QRCode.toCanvas(canvas, roomUrl, {
      width: 168,
      margin: 1,
      color: { dark, light },
    }).catch(() => {
      // Canvas rendering can fail on very old browsers; the code is still shown.
    });
  }, [room?.code, roomUrl]);

  useEffect(() => {
    if (room || error) setBusy(false);
  }, [room, error]);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setBusy(false), 10000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  // Save online matches once per game.
  useEffect(() => {
    if (!room || !view || view.phase !== 'game-over') return;
    const key = `${room.code}:${view.roundNumber}:${view.winnerId ?? ''}`;
    if (savedGameRef.current === key) return;
    savedGameRef.current = key;

    const you = view.players.find((player) => player.id === view.youId);
    const winner = view.players.find((player) => player.id === view.winnerId);
    const record: MatchRecord = {
      id: newMatchId(),
      playedAt: Date.now(),
      mode: 'online',
      playerName: you?.name ?? settings.name,
      opponents: view.players
        .filter((player) => player.id !== view.youId)
        .map((player) => ({ name: player.name, isBot: player.isBot })),
      rounds: view.roundNumber,
      finalScores: view.players.map((player) => ({
        name: player.name,
        score: player.score,
        playerId: player.id,
      })),
      winnerName: winner?.name ?? '勝者',
      playerId: you?.id,
      winnerId: view.winnerId ?? undefined,
      durationSec: Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000)),
      reachedTarget: Boolean(winner && winner.score >= view.targetScore),
    };
    addMatch(record);
    setHistorySaved(true);
  }, [room, view, settings.name]);

  // A rematch starts after a previous game-over: clear the saved marker so the
  // next finished game is recorded too, and start timing from the new game.
  useEffect(() => {
    if (!view || view.phase === 'game-over') return;
    if (!savedGameRef.current) return;
    savedGameRef.current = '';
    setHistorySaved(false);
    startTimeRef.current = Date.now();
  }, [view]);

  const submitCreate = () => {
    if (busy) return;
    setBusy(true);
    setLocalError(null);
    playSound('click');
    createRoom(settings.name, maxPlayers, targetScore);
  };

  const submitJoin = () => {
    const code = normalizeCodeInput(joinCode);
    if (code.length !== 4) {
      setLocalError('ルームコードは4文字で入力してください。');
      return;
    }
    if (busy) return;
    setBusy(true);
    setLocalError(null);
    playSound('click');
    joinRoom(code, settings.name);
  };

  const copyRoomUrl = async () => {
    if (!roomUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = roomUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      pushToast('参加リンクをコピーしました', 'success');
    } catch {
      pushToast('コピーできませんでした。コードを共有してください。', 'warning');
    }
  };

  const shareRoom = async () => {
    if (!room) return;
    const data = { title: 'UNO', text: `ルーム ${room.code} で UNO を遊ぼう`, url: roomUrl };
    const nav = navigator as Navigator & {
      share?: (payload: { title?: string; text?: string; url?: string }) => Promise<void>;
    };
    if (nav.share) {
      try {
        await nav.share(data);
        return;
      } catch {
        return; // user cancelled
      }
    }
    await copyRoomUrl();
  };

  const exitToHome = () => {
    leave();
    onHome();
  };

  const startMatch = () => {
    playSound('click');
    startGame();
  };

  const toggleReady = () => {
    if (!room || !youId) return;
    const self = room.members.find((member) => member.id === youId);
    if (!self) return;
    setReady(!self.ready);
  };

  const toggleAudio = (partial: Partial<Settings>) => onSettingsChange(partial);

  const toastNode = <Toast message={toast} onDone={clearToast} />;

  // ---------------------------------------------------------------- table
  if (view) {
    const note =
      status === 'reconnecting'
        ? '再接続しています…'
        : status === 'error'
          ? '接続が切れました。ホームから再接続してください。'
          : null;
    return (
      <GameTable
        mode="online"
        view={view}
        events={events}
        error={error}
        settings={settings}
        onSettingsChange={toggleAudio}
        onSend={send}
        onLeave={exitToHome}
        onHome={exitToHome}
        onNextRound={nextRound}
        canNextRound={isHost}
        waitingForHost={!isHost}
        historySaved={historySaved}
        connectionNote={note}
      />
    );
  }

  // ---------------------------------------------------------------- starting
  if (room && room.phase !== 'lobby') {
    return (
      <div className="screen center-screen">
        <p className="center-screen__text">対戦を開始しています…</p>
      </div>
    );
  }

  // ---------------------------------------------------------------- lobby
  if (room) {
    const members = room.members;
    const self = members.find((member) => member.id === youId);
    const others = members.filter((member) => member.id !== room.hostId);
    const allReady = others.length > 0 && others.every((member) => member.ready && member.connected);
    const canStart = isHost && members.length >= 2 && allReady;
    const emptySeats = Math.max(0, room.maxPlayers - members.length);

    return (
      <div className="screen lobby">
        {toastNode}
        <header className="screen-head">
          <IconButton label="ロビーを退出する" onClick={exitToHome}>
            <CaretLeft size={22} weight="bold" aria-hidden="true" />
          </IconButton>
          <h1 className="screen-head__title">{mode === 'near' ? '近距離対戦' : 'オンライン対戦'}</h1>
          <span className="lobby__count">
            {members.length}/{room.maxPlayers}人
          </span>
        </header>

        {status !== 'connected' ? (
          <div className="conn-banner" role="status" aria-live="polite">
            <WifiSlash size={16} weight="bold" aria-hidden="true" />
            <span>{statusNote(status) ?? '接続を確認しています…'}</span>
          </div>
        ) : null}

        <div className="room-share">
          <div className="room-share__head">
            <span className="room-share__label">ルームコード</span>
            <span className="room-share__meta">
              目標 {room.targetScore}点 · 最大 {room.maxPlayers}人
            </span>
          </div>
          <div className="room-share__code" aria-label={`ルームコード ${room.code}`}>
            {room.code}
          </div>
          <div className="room-share__main">
            <canvas
              ref={qrCanvasRef}
              className="room-share__qr"
              width={168}
              height={168}
              role="img"
              aria-label="参加用QRコード"
            />
            <div className="room-share__side">
              <Button icon={<Copy size={18} weight="bold" aria-hidden="true" />} onClick={copyRoomUrl}>
                コピー
              </Button>
              <Button
                icon={<ShareNetwork size={18} weight="bold" aria-hidden="true" />}
                onClick={shareRoom}
              >
                共有
              </Button>
              <p className="room-share__hint">QRを読み取るか、コードを入力して参加します。</p>
            </div>
          </div>
          {isLocalhost ? (
            <p className="conn-warning">
              localhost で開いています。他の端末から参加させるには、PC の LAN IP（例:
              http://192.168.x.x:8787）で開き直してください。
            </p>
          ) : null}
        </div>

        <section className="members" aria-labelledby="members-title">
          <h2 id="members-title" className="field__label">
            参加者
          </h2>
          <ul className="member-list">
            {members.map((member) => {
              const isYou = member.id === youId;
              const ready = member.isHost ? true : member.ready;
              return (
                <li
                  key={member.id}
                  className={`member ${member.connected ? '' : 'member--offline'}`.trim()}
                >
                  <Avatar name={member.name} size="md" muted={!member.connected} />
                  <div className="member__body">
                    <span className="member__name">
                      {member.name}
                      {isYou ? <span className="tag">あなた</span> : null}
                    </span>
                    <span className="member__meta">
                      {member.isHost ? 'ホスト' : ready ? '準備OK' : '準備中'}
                      {member.connected ? '' : ' · 切断'}
                    </span>
                  </div>
                  {member.isHost ? (
                    <span className="member__badge member__badge--host">
                      <Crown size={14} weight="fill" aria-hidden="true" /> ホスト
                    </span>
                  ) : (
                    <span
                      className={`member__badge ${ready ? 'member__badge--ready' : 'member__badge--waiting'}`}
                    >
                      {ready ? '準備OK' : '待機中'}
                    </span>
                  )}
                </li>
              );
            })}
            {Array.from({ length: emptySeats }, (_, index) => (
              <li key={`empty-${index}`} className="member member--empty">
                <span className="member__empty-avatar" aria-hidden="true" />
                <span className="member__meta">空き席 — 友だちを待っています</span>
              </li>
            ))}
          </ul>
        </section>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="lobby__actions">
          {isHost ? (
            <>
              <Button variant="primary" size="lg" full onClick={startMatch} disabled={!canStart}>
                ゲーム開始
              </Button>
              <p className="field__hint" role="status">
                {members.length < 2
                  ? '2人以上で開始できます。'
                  : !allReady
                    ? '全員の準備完了を待っています。'
                    : '準備ができました。開始できます。'}
              </p>
            </>
          ) : (
            <>
              <Button
                variant={self?.ready ? 'secondary' : 'primary'}
                size="lg"
                full
                onClick={toggleReady}
                disabled={!self || !self.connected}
              >
                {self?.ready ? '準備を取消す' : '準備完了にする'}
              </Button>
              <p className="field__hint" role="status">
                ホストが開始するのを待っています。
              </p>
            </>
          )}
          <Button variant="ghost" full onClick={exitToHome}>
            退出する
          </Button>
        </div>

        {mode === 'near' ? (
          <p className="near-note">
            <WifiHigh size={16} weight="bold" aria-hidden="true" />
            同じWi-Fiにつながった端末同士で遊べます。
          </p>
        ) : null}
      </div>
    );
  }

  // ---------------------------------------------------------------- form
  const formError = localError ?? error;

  return (
    <div className="screen online">
      {toastNode}
      <header className="screen-head">
        <IconButton label="ホームに戻る" onClick={onHome}>
          <CaretLeft size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <h1 className="screen-head__title">{mode === 'near' ? '近距離対戦' : 'オンライン対戦'}</h1>
      </header>

      {mode === 'near' ? (
        <div className="near-note near-note--panel">
          <WifiHigh size={20} weight="bold" aria-hidden="true" />
          <div>
            <strong>同じWi-Fiで集まろう</strong>
            <p>ホストがルームを作り、表示されたQRコードを友だちが読み取ります。</p>
          </div>
        </div>
      ) : null}

      {showHint && resumeHint ? (
        <div className="resume-banner" role="status">
          <span className="resume-banner__text">
            前回のルーム <strong>{resumeHint.code}</strong>
          </span>
          <div className="resume-banner__actions">
            <Button
              variant="secondary"
              onClick={() => {
                setTab('join');
                setJoinCode(normalizeCodeInput(resumeHint.code));
                setResumeHint(null);
              }}
            >
              再開
            </Button>
            <Button variant="ghost" onClick={() => setResumeHint(null)}>
              閉じる
            </Button>
          </div>
        </div>
      ) : null}

      {statusNote(status) ? (
        <div className={`conn-banner ${status === 'error' ? 'conn-banner--error' : ''}`} role="status">
          <WifiSlash size={16} weight="bold" aria-hidden="true" />
          <span>{statusNote(status)}</span>
        </div>
      ) : null}

      <SegmentedControl
        label="参加方法"
        options={[
          { value: 'create', label: 'ルームを作る' },
          { value: 'join', label: 'コードで参加' },
        ]}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setLocalError(null);
        }}
        className="online__tabs"
      />

      <div className="player-strip">
        <Avatar name={settings.name} size="sm" />
        <span className="player-strip__label">プレイヤー名</span>
        <strong className="player-strip__name">{settings.name}</strong>
      </div>

      {tab === 'create' ? (
        <section className="online__panel" aria-labelledby="create-title">
          <h2 id="create-title" className="field__label">
            ルーム設定
          </h2>
          <div className="field">
            <span className="field__label field__label--sub">最大人数</span>
            <SegmentedControl
              label="最大人数"
              options={[
                { value: 2, label: '2人' },
                { value: 3, label: '3人' },
                { value: 4, label: '4人' },
              ]}
              value={maxPlayers}
              onChange={setMaxPlayers}
            />
          </div>
          <div className="field">
            <span className="field__label field__label--sub">目標点</span>
            <SegmentedControl
              label="目標点"
              options={[
                { value: 100, label: '100点' },
                { value: 300, label: '300点' },
                { value: 500, label: '500点' },
              ]}
              value={targetScore}
              onChange={setTargetScore}
            />
          </div>

          {mode === 'near' && isLocalhost ? (
            <p className="conn-warning">
              近距離対戦では、PC の LAN IP でこのページを開いてください（localhost の QR
              は他の端末から開けません）。
            </p>
          ) : null}

          {formError ? (
            <p className="form-error" role="alert">
              {formError}
            </p>
          ) : null}

          <Button variant="primary" size="lg" full loading={busy} onClick={submitCreate}>
            ルームを作成する
          </Button>
          <p className="field__hint">
            作成すると4文字のコードとQRが表示されます。友だちに共有してください。
          </p>
        </section>
      ) : (
        <section className="online__panel" aria-labelledby="join-title">
          <h2 id="join-title" className="field__label">
            ルームコード
          </h2>
          <label className="join-code">
            <span className="sr-only">4文字のルームコード</span>
            <input
              className="join-code__input"
              value={joinCode}
              maxLength={4}
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="ABCD"
              aria-describedby="join-help"
              onChange={(event) => {
                setJoinCode(normalizeCodeInput(event.target.value));
                setLocalError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitJoin();
              }}
            />
          </label>
          <p id="join-help" className="field__hint">
            4文字のコード。0/O・1/I は使われません。
          </p>

          {formError ? (
            <p className="form-error" role="alert">
              {formError}
            </p>
          ) : null}

          <Button
            variant="primary"
            size="lg"
            full
            loading={busy}
            disabled={joinCode.length !== 4}
            onClick={submitJoin}
          >
            参加する
          </Button>
          <p className="field__hint">
            ホストから共有されたコード、またはQRを読み取って参加します。
          </p>
        </section>
      )}

      <p className="near-note near-note--quiet">
        オンライン対戦には通信が必要です。ボット対戦はオフラインでも遊べます。
      </p>
    </div>
  );
}
