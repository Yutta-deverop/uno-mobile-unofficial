import type { ClientMessage, ServerMessage } from '../../shared/protocol';

/**
 * Transport state. The session layer maps this onto `SessionStatus`.
 * - `idle`   : never connected, or explicitly closed.
 * - `open`   : socket is open.
 * - `error`  : reconnect attempts exhausted, or socket was replaced.
 */
export type WsStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'error';

export interface WsClientOptions {
  clientId: string;
  /** Reconnect attempts before giving up (default 5). */
  maxAttempts?: number;
}

const MAX_QUEUE = 64;
const MAX_DELAY_MS = 8000;

/**
 * Browser-only reconnecting WebSocket client.
 *
 * - Queues messages until the socket opens.
 * - Reconnects with exponential backoff (1s, 2s, 4s, 8s, 8s).
 * - Replays the last `join-room` message after a reconnect. `rememberRejoin`
 *   lets the host reattach too (a host normally only sends `create-room`).
 */
export class WsClient {
  readonly clientId: string;

  private readonly maxAttempts: number;
  private ws: WebSocket | null = null;
  private url = '';
  private status: WsStatus = 'idle';
  private attempt = 0;
  private manualClose = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: ClientMessage[] = [];
  private rejoin: { code: string; name: string } | null = null;

  private readonly messageListeners = new Set<(message: ServerMessage) => void>();
  private readonly statusListeners = new Set<(status: WsStatus) => void>();

  constructor(options: WsClientOptions) {
    this.clientId = options.clientId;
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 5);
  }

  getStatus(): WsStatus {
    return this.status;
  }

  /** Subscribe to server messages. Returns an unsubscribe function. */
  onMessage(listener: (message: ServerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  /** Subscribe to status changes. Returns an unsubscribe function. */
  onStatus(listener: (status: WsStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  connect(url: string): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      // Reset an existing socket without triggering the reconnect loop.
      this.manualClose = true;
      this.disposeSocket();
    }
    this.url = url;
    this.manualClose = false;
    this.attempt = 0;
    this.openSocket();
  }

  send(message: ClientMessage): void {
    if (message.type === 'join-room') {
      this.rejoin = { code: message.code, name: message.name };
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.rawSend(message);
      return;
    }
    this.queue.push(message);
    if (this.queue.length > MAX_QUEUE) this.queue.shift();
  }

  /**
   * Remember a room so a reconnect can reattach the seat. Used after
   * `welcome` for hosts (who never sent `join-room` themselves).
   */
  rememberRejoin(code: string, name: string): void {
    this.rejoin = { code, name };
  }

  forgetRejoin(): void {
    this.rejoin = null;
  }

  close(): void {
    this.manualClose = true;
    this.clearReconnectTimer();
    this.queue = [];
    this.rejoin = null;
    this.disposeSocket();
    this.setStatus('idle');
  }

  private openSocket(): void {
    if (!this.url) return;
    this.setStatus(this.attempt > 0 ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.handleDisconnect(null);
      return;
    }
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.attempt = 0;
      this.setStatus('open');

      // Replay the room join first so the server reattaches the seat before
      // any queued gameplay messages arrive.
      if (this.rejoin) {
        this.rawSend({
          type: 'join-room',
          clientId: this.clientId,
          name: this.rejoin.name,
          code: this.rejoin.code,
        });
      }

      const pending = this.queue;
      this.queue = [];
      for (const message of pending) {
        if (
          this.rejoin &&
          message.type === 'join-room' &&
          message.code === this.rejoin.code
        ) {
          continue; // already replayed above
        }
        this.rawSend(message);
      }
    };

    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== 'string') return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isServerMessage(message)) return;
      for (const listener of [...this.messageListeners]) listener(message);
    };

    socket.onclose = (event: CloseEvent) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.handleDisconnect(event);
    };

    socket.onerror = () => {
      // `onclose` follows and drives reconnect.
    };
  }

  private handleDisconnect(event: CloseEvent | null): void {
    if (this.manualClose) {
      this.setStatus('idle');
      return;
    }

    // 4001 = another socket took over this clientId; do not fight it.
    // 1008 = policy violation (bad client identity / message shape).
    if (event && (event.code === 4001 || event.code === 1008)) {
      this.setStatus('error');
      return;
    }

    if (this.attempt >= this.maxAttempts) {
      this.setStatus('error');
      return;
    }

    this.attempt += 1;
    this.setStatus('reconnecting');
    const delay = Math.min(1000 * 2 ** (this.attempt - 1), MAX_DELAY_MS);
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private rawSend(message: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.queue.push(message);
      return;
    }
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // The close handler will schedule a reconnect.
    }
  }

  private disposeSocket(): void {
    const socket = this.ws;
    this.ws = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(1000, 'client closed');
    } catch {
      // ignore
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const listener of [...this.statusListeners]) listener(status);
  }
}

function isServerMessage(value: unknown): value is ServerMessage {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
}
