import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket, type RawData } from 'ws';

import type { GameAction } from '../src/game/types';
import {
  applyAction,
  beginNextRound,
  createGame,
  startRound,
  toClientView,
} from '../src/game/index';
import type { ClientMessage, ServerMessage } from '../shared/protocol';
import {
  RoomStore,
  isValidClientId,
  type RoomEngine,
} from './rooms';

const HOST = process.env.HOST ?? '0.0.0.0';
const PORT = parsePort(process.env.PORT);
const MAX_MESSAGE_BYTES = 8 * 1024;
const HEARTBEAT_MS = 30_000;
const HTTPS = process.env.HTTPS === '1';
const CERT_DIR = './certs';

const DIST_ROOT = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

interface Connection {
  ws: WebSocket;
  playerId: string | null;
  missedPings: number;
}

const connections = new Set<Connection>();
const byPlayer = new Map<string, Connection>();

let store: RoomStore | null = null;
let shuttingDown = false;

function parsePort(value: string | undefined): number {
  const parsed = Number(value ?? 8787);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    console.warn(`[server] PORT="${value}" は無効です。8787 を使用します。`);
    return 8787;
  }
  return parsed;
}

function sendToPlayer(playerId: string, message: ServerMessage): void {
  const connection = byPlayer.get(playerId);
  if (!connection) return;
  if (connection.ws.readyState === WebSocket.OPEN) {
    try {
      connection.ws.send(JSON.stringify(message));
    } catch {
      // socket closing; close handler cleans up
    }
  }
}

function sendError(connection: Connection, code: string, message: string): void {
  if (connection.ws.readyState !== WebSocket.OPEN) return;
  try {
    connection.ws.send(JSON.stringify({ type: 'error', code, message } satisfies ServerMessage));
  } catch {
    // ignore
  }
}

// --------------------------------------------------------------------- HTTP

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendHtml(res: ServerResponse, status: number, html: string, cache = 'no-cache'): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  res.end(html);
}

function cacheControlFor(filePath: string, pathname: string): string {
  const base = path.basename(filePath).toLowerCase();
  if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (
    base === 'index.html' ||
    base === 'sw.js' ||
    base === 'manifest.webmanifest' ||
    base.startsWith('workbox-')
  ) {
    return 'no-cache';
  }
  return 'public, max-age=3600';
}

async function serveFile(res: ServerResponse, filePath: string, pathname: string, method: string): Promise<void> {
  const body = await readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': body.byteLength,
    'Cache-Control': cacheControlFor(filePath, pathname),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  res.end(method === 'HEAD' ? undefined : body);
}

function missingDistPage(): string {
  return `<!doctype html>
<html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>UNO server</title>
<style>body{font-family:system-ui,sans-serif;background:#0A1712;color:#eaf3ee;padding:2rem;line-height:1.7}code{background:#183027;padding:.15em .4em;border-radius:.3em}</style>
<h1>dist/ が見つかりません</h1>
<p>先に <code>npm run build</code> を実行してから、<code>npm start</code> で起動してください。</p>
<p>開発中は <code>npm run dev</code>（Vite + WS）を使えます。</p>
</html>`;
}

async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? 'GET';
  const rawUrl = req.url ?? '/';

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname);
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad-url' });
    return;
  }
  if (pathname.includes('\0')) {
    sendJson(res, 400, { ok: false, error: 'bad-path' });
    return;
  }

  if (pathname === '/healthz') {
    sendJson(res, 200, {
      ok: true,
      rooms: store ? store.roomCount() : 0,
      uptimeSec: Math.round(process.uptime()),
    });
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  const relative = pathname.replace(/^\/+/, '');
  const target = path.resolve(DIST_ROOT, relative || 'index.html');
  if (target !== DIST_ROOT && !target.startsWith(DIST_ROOT + path.sep)) {
    sendJson(res, 403, { ok: false, error: 'forbidden' });
    return;
  }

  let filePath = target;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    // fall through to SPA handling
  }

  const ext = path.extname(pathname).toLowerCase();
  const wantedHtml = ext === '' || ext === '.html';

  try {
    await serveFile(res, filePath, pathname, method);
    return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'EISDIR') throw error;
  }

  // Real asset requests should 404 instead of returning the SPA shell.
  if (pathname.startsWith('/assets/') || (ext !== '' && ext !== '.html')) {
    sendJson(res, 404, { ok: false, error: 'not-found' });
    return;
  }

  if (!wantedHtml) {
    sendJson(res, 404, { ok: false, error: 'not-found' });
    return;
  }

  try {
    await serveFile(res, path.join(DIST_ROOT, 'index.html'), '/index.html', method);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR') {
      sendHtml(res, 200, missingDistPage());
      return;
    }
    throw error;
  }
}

// ----------------------------------------------------------------- WebSocket

function bindPlayer(connection: Connection, clientId: string): boolean {
  if (connection.playerId && connection.playerId !== clientId) {
    sendError(connection, 'E_BAD_REQUEST', '1つの接続で複数のIDは使えません。');
    return false;
  }

  const existing = byPlayer.get(clientId);
  if (existing && existing !== connection) {
    byPlayer.delete(clientId);
    try {
      existing.ws.close(4001, 'replaced by new connection');
    } catch {
      // ignore
    }
  }

  connection.playerId = clientId;
  byPlayer.set(clientId, connection);
  return true;
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function handleClientMessage(connection: Connection, message: ClientMessage): void {
  switch (message.type) {
    case 'create-room': {
      if (!isValidClientId(message.clientId)) {
        sendError(connection, 'E_CLIENT_ID_INVALID', '接続IDが不正です。');
        return;
      }
      if (!bindPlayer(connection, message.clientId)) return;
      store?.createRoom({
        clientId: message.clientId,
        name: message.name,
        maxPlayers: message.maxPlayers,
        targetScore: message.targetScore,
      });
      return;
    }
    case 'join-room': {
      if (!isValidClientId(message.clientId)) {
        sendError(connection, 'E_CLIENT_ID_INVALID', '接続IDが不正です。');
        return;
      }
      if (!bindPlayer(connection, message.clientId)) return;
      store?.joinRoom({
        clientId: message.clientId,
        name: message.name,
        code: message.code,
      });
      return;
    }
    case 'leave-room': {
      if (!connection.playerId) {
        sendError(connection, 'E_NOT_IN_ROOM', 'ルームに参加していません。');
        return;
      }
      store?.leaveRoom(connection.playerId);
      return;
    }
    case 'set-ready': {
      if (!connection.playerId) {
        sendError(connection, 'E_NOT_IN_ROOM', 'ルームに参加していません。');
        return;
      }
      if (typeof message.ready !== 'boolean') {
        sendError(connection, 'E_BAD_REQUEST', '準備状態の形式が正しくありません。');
        return;
      }
      store?.setReady(connection.playerId, message.ready);
      return;
    }
    case 'start-game': {
      if (!connection.playerId) {
        sendError(connection, 'E_NOT_IN_ROOM', 'ルームに参加していません。');
        return;
      }
      store?.startGame(connection.playerId);
      return;
    }
    case 'action': {
      if (!connection.playerId) {
        sendError(connection, 'E_NOT_IN_ROOM', 'ルームに参加していません。');
        return;
      }
      if (!isRecord(message.action) || typeof message.action.type !== 'string') {
        sendError(connection, 'E_BAD_REQUEST', 'アクションの形式が正しくありません。');
        return;
      }
      store?.applyAction(connection.playerId, message.action as unknown as GameAction);
      return;
    }
    case 'next-round': {
      if (!connection.playerId) {
        sendError(connection, 'E_NOT_IN_ROOM', 'ルームに参加していません。');
        return;
      }
      store?.nextRound(connection.playerId);
      return;
    }
    case 'ping': {
      const t = typeof message.t === 'number' ? message.t : Date.now();
      try {
        connection.ws.send(JSON.stringify({ type: 'pong', t } satisfies ServerMessage));
      } catch {
        // ignore
      }
      return;
    }
    default:
      // Unknown types are ignored by design.
      return;
  }
}

function attachSocket(ws: WebSocket): void {
  const connection: Connection = { ws, playerId: null, missedPings: 0 };
  connections.add(connection);

  ws.on('pong', () => {
    connection.missedPings = 0;
  });

  ws.on('message', (data: RawData, isBinary: boolean) => {
    if (isBinary) {
      ws.close(1003, 'text messages only');
      return;
    }
    const buffer = rawToBuffer(data);
    if (buffer.byteLength > MAX_MESSAGE_BYTES) {
      ws.close(1009, 'message too large');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(buffer.toString('utf8'));
    } catch {
      sendError(connection, 'E_BAD_REQUEST', 'メッセージを解析できませんでした。');
      return;
    }
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return;
    handleClientMessage(connection, parsed as unknown as ClientMessage);
  });

  ws.on('close', () => {
    connections.delete(connection);
    const playerId = connection.playerId;
    if (playerId && byPlayer.get(playerId) === connection) {
      byPlayer.delete(playerId);
      try {
        store?.disconnect(playerId);
      } catch (error) {
        console.error('[server] disconnect handler failed', error);
      }
    }
  });

  ws.on('error', () => {
    // close handler performs cleanup
  });
}

// ------------------------------------------------------------------- startup

const engine: RoomEngine = {
  createGame,
  startRound,
  beginNextRound,
  applyAction,
  toClientView,
};
store = new RoomStore({
  engine,
  send: sendToPlayer,
});

// HTTPS is used when HTTPS=1 and cert files exist (see `npm run gen-certs`).
// Otherwise plain HTTP is used. This matches the Vite dev proxy target.
const requestHandler = (req: IncomingMessage, res: ServerResponse): void => {
  void handleHttp(req, res).catch((error) => {
    console.error('[server] request failed', error);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: 'internal-error' });
    } else {
      res.end();
    }
  });
};

const keyPath = process.env.HTTPS_KEY ?? path.join(CERT_DIR, 'key.pem');
const certPath = process.env.HTTPS_CERT ?? path.join(CERT_DIR, 'cert.pem');
const useHttps = HTTPS && existsSync(keyPath) && existsSync(certPath);
if (HTTPS && !useHttps) {
  console.error(`[server] HTTPS enabled but cert files not found: ${keyPath} / ${certPath}`);
  console.error(`[server] Run 'npm run gen-certs' first. Falling back to HTTP.`);
}

const server: ReturnType<typeof createHttpServer> = useHttps
  ? (createHttpsServer(
      { key: readFileSync(keyPath), cert: readFileSync(certPath) },
      requestHandler,
    ) as unknown as ReturnType<typeof createHttpServer>)
  : createHttpServer(requestHandler);

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

server.on('upgrade', (req, socket, head) => {
  let pathname: string;
  try {
    pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  attachSocket(ws);
});

const heartbeat = setInterval(() => {
  for (const connection of connections) {
    if (connection.missedPings >= 2) {
      connection.ws.terminate();
      continue;
    }
    connection.missedPings += 1;
    try {
      connection.ws.ping();
    } catch {
      connection.ws.terminate();
    }
  }
}, HEARTBEAT_MS);
heartbeat.unref();

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `[server] ポート ${PORT} は既に使用されています。別の PORT を指定してください（例: PORT=8788 npm start）。`,
    );
  } else {
    console.error('[server] サーバーエラー', error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const proto = useHttps ? 'https' : 'http';
  console.log(`[server] UNO listening on ${proto}://localhost:${PORT}  (ws: /ws, host: ${HOST})`);
  console.log(`[server] static root: ${DIST_ROOT}`);
});

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down…`);
  clearInterval(heartbeat);
  try {
    store?.destroy();
  } catch {
    // ignore
  }
  for (const client of wss.clients) {
    try {
      client.terminate();
    } catch {
      // ignore
    }
  }
  wss.close();
  const force = setTimeout(() => process.exit(0), 3000);
  force.unref();
  server.close(() => {
    clearTimeout(force);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
