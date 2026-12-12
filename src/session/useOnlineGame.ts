import { useCallback, useEffect, useRef, useState } from 'react';

import type { ClientGameState, GameAction, GameEvent } from '../game/types';
import type { RoomView, ServerMessage } from '../../shared/protocol';
import { WsClient, type WsStatus } from '../net/wsClient';
import type { OnlineGameSession, SessionStatus } from './types';

const CLIENT_ID_KEY = 'uno:client-id:v1';
const ROOM_KEY = 'uno:room:v1';
const MAX_EVENTS = 5;

function isValidClientId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

function generateClientId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  let fallback = '';
  for (let i = 0; i < 24; i += 1) {
    fallback += Math.floor(Math.random() * 36).toString(36);
  }
  return fallback;
}

function getOrCreateClientId(): string {
  try {
    const stored = localStorage.getItem(CLIENT_ID_KEY);
    if (stored && isValidClientId(stored)) return stored;
  } catch {
    // storage unavailable (private mode / SSR)
  }
  const id = generateClientId();
  try {
    localStorage.setItem(CLIENT_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}

function wsUrl(): string {
  // When deployed on a static host (e.g. GitHub Pages), the WebSocket server
  // lives on a different origin. VITE_WS_URL (set via GitHub Actions variable
  // or .env) points to it, e.g. "wss://uno-ws.onrender.com/ws". A bare origin
  // ("https://uno-ws.onrender.com") is also accepted and normalised.
  const configured = import.meta.env.VITE_WS_URL?.trim();
  if (configured) {
    const base = configured
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/\/$/, '');
    return base.endsWith('/ws') ? base : `${base}/ws`;
  }
  const location = globalThis.location;
  if (!location) return 'ws://localhost:8787/ws';
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws`;
}

function mapStatus(status: WsStatus): SessionStatus {
  switch (status) {
    case 'open':
      return 'connected';
    case 'connecting':
      return 'connecting';
    case 'reconnecting':
      return 'reconnecting';
    case 'error':
      return 'error';
    case 'idle':
    default:
      return 'idle';
  }
}

function saveRoomHint(code: string, name: string): void {
  try {
    sessionStorage.setItem(ROOM_KEY, JSON.stringify({ code, name }));
  } catch {
    // ignore
  }
}

function clearRoomHint(): void {
  try {
    sessionStorage.removeItem(ROOM_KEY);
  } catch {
    // ignore
  }
}

/**
 * Online session backed by the authoritative WebSocket server.
 * The server sends `state` per player, so `view` never contains other hands.
 */
export function useOnlineGame(): OnlineGameSession {
  const clientIdRef = useRef<string>('');
  if (!clientIdRef.current) clientIdRef.current = getOrCreateClientId();

  const clientRef = useRef<WsClient | null>(null);
  const youIdRef = useRef<string | null>(null);
  const nameRef = useRef<string>('');

  const [status, setStatus] = useState<SessionStatus>('idle');
  const [view, setView] = useState<ClientGameState | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [youId, setYouId] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);

  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'welcome': {
        youIdRef.current = message.playerId;
        setYouId(message.playerId);
        setIsHost(message.isHost);
        setError(null);
        const name = nameRef.current;
        clientRef.current?.rememberRejoin(message.code, name);
        saveRoomHint(message.code, name);
        return;
      }
      case 'room': {
        setRoom(message.room);
        setError(null);
        const self = message.room.members.find((member) => member.id === youIdRef.current);
        if (self) {
          nameRef.current = self.name;
          clientRef.current?.rememberRejoin(message.room.code, self.name);
          saveRoomHint(message.room.code, self.name);
        }
        setIsHost(Boolean(youIdRef.current && message.room.hostId === youIdRef.current));
        return;
      }
      case 'state': {
        setView(message.state);
        setEvents(message.events.slice(-MAX_EVENTS));
        setError(null);
        return;
      }
      case 'error': {
        setError(message.message);
        return;
      }
      case 'pong':
      default:
        return;
    }
  }, []);

  useEffect(() => {
    const client = new WsClient({ clientId: clientIdRef.current });
    clientRef.current = client;

    const unsubscribeStatus = client.onStatus((next) => setStatus(mapStatus(next)));
    const unsubscribeMessages = client.onMessage(handleMessage);

    setStatus('connecting');
    client.connect(wsUrl());

    return () => {
      unsubscribeStatus();
      unsubscribeMessages();
      client.close();
      if (clientRef.current === client) clientRef.current = null;
    };
  }, [handleMessage]);

  const ensureConnection = useCallback(() => {
    const client = clientRef.current;
    if (!client) return;
    const current = client.getStatus();
    if (current === 'idle' || current === 'error') {
      client.connect(wsUrl());
    }
  }, []);

  const createRoom = useCallback(
    (name: string, maxPlayers: number, targetScore: number) => {
      const trimmed = name.trim().slice(0, 16) || 'プレイヤー';
      nameRef.current = trimmed;
      ensureConnection();
      setError(null);
      setView(null);
      setEvents([]);
      setRoom(null);
      setYouId(null);
      youIdRef.current = null;
      setIsHost(false);
      clientRef.current?.send({
        type: 'create-room',
        clientId: clientIdRef.current,
        name: trimmed,
        maxPlayers,
        targetScore,
      });
    },
    [ensureConnection],
  );

  const joinRoom = useCallback(
    (code: string, name: string) => {
      const normalized = code.trim().toUpperCase();
      if (normalized.length !== 4) {
        setError('ルームコードは4文字で入力してください。');
        return;
      }
      const trimmed = name.trim().slice(0, 16) || 'プレイヤー';
      nameRef.current = trimmed;
      ensureConnection();
      setError(null);
      setView(null);
      setEvents([]);
      setRoom(null);
      setYouId(null);
      youIdRef.current = null;
      setIsHost(false);
      clientRef.current?.send({
        type: 'join-room',
        clientId: clientIdRef.current,
        name: trimmed,
        code: normalized,
      });
    },
    [ensureConnection],
  );

  const setReady = useCallback(
    (ready: boolean) => {
      ensureConnection();
      clientRef.current?.send({ type: 'set-ready', ready });
    },
    [ensureConnection],
  );

  const startGame = useCallback(() => {
    ensureConnection();
    clientRef.current?.send({ type: 'start-game' });
  }, [ensureConnection]);

  const send = useCallback(
    (action: GameAction) => {
      ensureConnection();
      clientRef.current?.send({ type: 'action', action });
    },
    [ensureConnection],
  );

  const nextRound = useCallback(() => {
    ensureConnection();
    clientRef.current?.send({ type: 'next-round' });
  }, [ensureConnection]);

  const leave = useCallback(() => {
    const client = clientRef.current;
    // Only tell the server if the socket is open; queuing a leave across a
    // reconnect would produce a confusing "not in room" error.
    if (client && client.getStatus() === 'open') {
      client.send({ type: 'leave-room' });
    }
    client?.forgetRejoin();
    clearRoomHint();
    setRoom(null);
    setView(null);
    setYouId(null);
    youIdRef.current = null;
    setIsHost(false);
    setEvents([]);
    setError(null);
  }, []);

  const host = room ? Boolean(youId && room.hostId === youId) : isHost;

  return {
    status,
    view,
    room,
    youId,
    isHost: host,
    error,
    events,
    createRoom,
    joinRoom,
    setReady,
    startGame,
    send,
    nextRound,
    leave,
  };
}
