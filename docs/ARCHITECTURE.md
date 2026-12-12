# アーキテクチャ / ファイル所有権

## 1. レイヤー

```
┌──────────────────────────────────────────────┐
│ UI (React, src/ui, src/App.tsx)              │  import のみ
├──────────────────────────────────────────────┤
│ Session (src/session)  ローカル/オンライン抽象 │
├───────────────────────┬──────────────────────┤
│ Game engine (src/game) │ Net client (src/net) │  純粋TS / WebSocket
└───────────────────────┴──────────────────────┘
              │                    │
              │           Server (server/)  ── 同じ engine を実行
              │                    │
        localStorage         shared/protocol.ts
```

- **エンジンは React にも DOM にも依存しない**。サーバーとブラウザの両方で同じコードが動く。
- **サーバーが正**（オンライン時）。クライアントは受信した `ClientGameState` を描画するだけ。手札は本人分しか送られない。
- **ローカル対戦（ボット / パス&プレイ）** はブラウザ内で同じエンジンを実行する。

## 2. ディレクトリと所有権

| パス | 内容 | 担当 |
|------|------|------|
| `src/game/types.ts` | ドメイン型（確定済み・変更禁止） | lead |
| `src/game/deck.ts` | デッキ生成・シャッフル・点数 | engine agent |
| `src/game/rules.ts` | 合法手判定・色一致・得点 | engine agent |
| `src/game/engine.ts` | 状態遷移・アクション適用 | engine agent |
| `src/game/bot.ts` | ボット AI | engine agent |
| `src/game/index.ts` | 公開 API の re-export | engine agent |
| `src/game/*.test.ts` | Vitest | engine agent |
| `shared/protocol.ts` | WS メッセージ型（確定済み） | lead |
| `server/index.ts` | HTTP + WS サーバー、静的配信 | net agent |
| `server/rooms.ts` | ルーム管理・再接続・ブロードキャスト | net agent |
| `src/net/wsClient.ts` | 再接続付き WebSocket クライアント | net agent |
| `src/session/*` | ローカル/オンラインのセッション抽象 | net agent |
| `src/ui/**` | 画面・コンポーネント・CSS | ui agent |
| `src/storage/*` | 履歴・設定の localStorage | ui agent |
| `src/App.tsx`, `src/main.tsx` | ルーティング（自前）・起動 | ui agent |
| `src/styles/tokens.css` | デザイントークン（確定済み・変更禁止） | lead |
| `public/icons/*` | PWA アイコン | lead |
| `docs/*` | 仕様 | lead |
| `scripts/*` | 検証・アイコン生成 | lead / QA |

**他レイヤーのファイルを編集しないこと。** 型の不足を見つけたら、リードに報告する（勝手に `types.ts` を変えない）。

## 3. エンジン公開 API（`src/game/index.ts`）

```ts
export function createGame(players: PlayerConfig[], options?: GameOptions): GameState;
export function startRound(state: GameState): GameState;          // 配牌して round 開始（dealer は state のまま）
export function beginNextRound(state: GameState): GameState;      // dealer を進めて startRound
export function applyAction(state: GameState, action: GameAction): ActionResult;
export function getLegalActions(state: GameState, playerId: string): LegalActions;
export function toClientView(state: GameState, viewerId: string): ClientGameState;
export function chooseBotAction(state: GameState, playerId: string, level: BotLevel): GameAction | null;
export function scoreHand(hand: Card[]): number;
export function cardLabel(card: Card): string;                    // "赤の7" / "青のドロー2"
export function canPlay(card: Card, activeColor: Color, topCard: Card, hand: Card[]): boolean;
```

- `createGame` は `phase: 'lobby'`。`startRound` で配牌。
- `applyAction` は**状態を破壊しない**（内部でコピー）。
- `nextRound` アクションは `beginNextRound` を呼ぶ。
- エラーは例外ではなく `{ ok:false, code, error }`。

### 3.1 サーバーが playerId を上書きする

クライアントから届いた `action.playerId` は無視し、セッションの playerId を設定してから `applyAction` を呼ぶ。

## 4. セッション抽象（`src/session`）

UI はこのフックだけを知る:

```ts
export type SessionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export interface SessionSnapshot {
  status: SessionStatus;
  view: ClientGameState | null;
  error: string | null;
  room: RoomView | null;
  youId: string | null;
  events: GameEvent[];       // 直近アクションのイベント（アニメーション/トースト用）
  send: (action: GameAction) => void;
}
export function useLocalGame(players: PlayerConfig[], options: { targetScore: number }): LocalSession;
export function useOnlineGame(): OnlineSession; // create/join/ready/start も公開
```

- ローカル: `useReducer` で `GameState` を保持し、`applyAction` → `toClientView`。
- ボット: 手番がボットなら `useEffect` + `setTimeout`(700ms) で `chooseBotAction` を適用。
- オンライン: `wsClient` の状態を購読。

## 5. WS プロトコル

`shared/protocol.ts` が正。接続先:
- 開発: `ws://<host>:5173/ws`（Vite プロキシ → 8787）
- 本番: `wss://<host>/ws`（同一オリジン、サーバーが dist を配信）

`clientId` は `localStorage['uno:client-id:v1']`。再接続時は `join-room` を同じ `clientId` で送る。サーバーは 60 秒席を保持。

## 6. サーバー

- `HTTP`: `dist/` を静的配信。`/healthz` は `{ok:true}`。`/ws` で upgrade。
- `PORT`（既定 8787）、`HOST`（既定 0.0.0.0）。
- ルームコード: 英数字 4 文字（紛らわしい 0/O/1/I を除外）。
- 1 接続あたりメッセージ 8KB 上限、心拍 30 秒。
- ルームは最終接続切断から 10 分で破棄。
- 参加者 2〜4 人。ホストのみ開始。
- オンラインにボットは入れない（シンプル化）。

## 7. ローカルストレージ

| キー | 内容 |
|------|------|
| `uno:settings:v1` | `{ name, sound, haptics, reduceMotion, botLevel, botCount, targetScore, installedHintDismissed }` |
| `uno:history:v1` | `MatchRecord[]`（最大 50） |
| `uno:client-id:v1` | オンライン用の安定 ID |
| `uno:room:v1` | 再接続用 `{ code, name }`（sessionStorage 推奨） |

`MatchRecord`:
```ts
{ id, playedAt, mode: 'bot'|'online'|'local', playerName, opponents: {name,isBot}[],
  rounds, finalScores: {name,score}[], winnerName, durationSec, reachedTarget: boolean }
```

## 8. ルーティング

React Router は使わず、`App` 内の `screen` ステート + `history.pushState` で軽量に。
画面: `home | setup | lobby | table | result | history | settings | install-help`。
`?room=CODE` があれば起動時に参加フローへ。

## 9. コマンド

```bash
npm run dev        # vite + ws 同時起動
npm run build      # tsc --noEmit && vite build
npm start          # 本番: dist 配信 + ws（要 build）
npm test           # vitest
```

## 10. 完了条件

- `npm run build` / `npm test` / `npm run typecheck` が成功。
- 他レイヤーのファイルを変更していない（git がないため、担当外ファイルの mtime で確認）。
- UI は `docs/DESIGN-SYSTEM.md` のトークンのみ使用（直書き hex はカード 4 色と白/黒のみ許可）。
