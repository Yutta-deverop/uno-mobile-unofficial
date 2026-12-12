/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional WebSocket endpoint override, e.g. wss://uno-ws.onrender.com/ws */
  readonly VITE_WS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
