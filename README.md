# UNO — 公式ルールで遊ぶカードゲーム PWA

`uno.md`（UNO 公式完全ルールブック）に準拠した、スマートフォン向け UNO。
ボット対戦・オンライン対戦・同一 Wi-Fi での近距離対戦に対応し、PWA としてホーム画面にインストールできます。

## 特長

- **公式ルール** — 108 枚デッキ、500 点マルチラウンド、UNO 宣言ペナルティ、ワイルドドロー4 のチャレンジまで実装
- **3 つの対戦モード**
  - ボット対戦（オフライン・難易度 3 段階）
  - オンライン対戦（ルームコード / WebSocket）
  - 近距離対戦（同じ Wi-Fi + QR コード）
- **プレイヤーネーム設定**
- **プレイ履歴**（localStorage、最新 50 件）
- **PWA** — Android はインストールボタン、iOS は「ホーム画面に追加」
- モバイル最適化（375px〜）、セーフエリア対応、44px タップ領域、色覚多様性対応、`prefers-reduced-motion` 対応

## クイックスタート

```bash
npm install
npm run dev
```

- アプリ: http://localhost:5173
- WebSocket: ws://localhost:8787 (`/ws` は Vite がプロキシ)

### 本番ビルド

```bash
npm run build
npm start
```

http://localhost:8787 で静的ファイルと WebSocket を同一プロセスから配信します。

### LAN で近距離対戦

1. PC で `npm run build && npm start`
2. PC の LAN IP（例 `http://192.168.1.20:8787`）をスマホで開く
3. 「近距離対戦」→ ルーム作成 → 表示された QR を友人の端末で読み取る

> `localhost` で開いた場合、QR には localhost が入るため他端末からは開けません。必ず LAN IP でアクセスしてください（設定画面にヒントを表示します）。

## GitHub Pages で公開中

**https://yutta-deverop.github.io/uno-mobile-unofficial/**

- `main` への push で GitHub Actions（`.github/workflows/pages.yml`）が `npm run build:pages` を実行し、自動で再デプロイされます。
- GitHub Pages は信頼済み HTTPS 配信のため、Android は「アプリをインストール」、iOS Safari は「共有 → ホーム画面に追加」でそのまま PWA として使えます（自己署名証明書のような警告は出ません）。
- Pages は静的ホスティングのため、**ボット対戦とオフライン動作は完全に動きます**が、オンライン対戦の WebSocket サーバーは同梱されません。オンライン／近距離対戦は本プロジェクトのサーバー（`npm start`）を別途起動してアクセスしてください。

### ローカルで HTTPS（実機インストール確認用）

```bash
npm run gen-certs   # 自己署名証明書を certs/ に生成（localhost + LAN IP 対応）
npm run build && npm run start:https   # https://localhost:8787（LAN IP でも可）
```

自己署名証明書のためブラウザに警告が出ます。「詳細設定」→「安全でないページに移動する」で一度許可すれば、Service Worker とインストールが有効になります。開発用は `npm run dev:https`（https://localhost:5173）も使えます。

## コマンド

| コマンド | 内容 |
|----------|------|
| `npm run dev` | Vite + WebSocket サーバー同時起動 |
| `npm run dev:https` | HTTPS 版 dev（要 `gen-certs`） |
| `npm run build` | 型チェック + 本番ビルド |
| `npm run build:pages` | GitHub Pages 用ビルド（`/uno-mobile-unofficial/` 配下） |
| `npm start` | 本番サーバー（要 build） |
| `npm run start:https` | HTTPS 本番サーバー（要 build + `gen-certs`） |
| `npm run gen-certs` | 開発用自己署名証明書の生成 |
| `npm test` | エンジン / サーバーのユニットテスト |
| `npm run typecheck` | TypeScript 型チェック |
| `npm run icons` | PWA アイコン再生成（Windows） |

## 構成

```
src/game/      純粋 TypeScript の UNO エンジン（UI/Node 非依存）
src/session/   ローカル（ボット）/ オンラインのセッション抽象
src/net/       再接続対応 WebSocket クライアント
src/ui/        画面・コンポーネント・デザインシステム
server/        静的配信 + 権威 WebSocket サーバー
shared/        クライアント・サーバー共通プロトコル
docs/          要件定義・ルール仕様・アーキテクチャ・デザインシステム
```

詳細は `docs/` を参照してください。

## 実現できないこと（と代替策）

| 要望 | 判定 | 代替 |
|------|------|------|
| Bluetooth / NFC での端末間直接対戦 | 不可（iOS Safari が Web Bluetooth / Web NFC 非対応） | 同一 Wi-Fi + QR 参加 |
| サーバーなしのオンライン対戦 | 不可（NAT 越えにシグナリングが必要） | 同梱 WebSocket サーバー |
| iOS のプッシュ通知 | 不可（PWA 制約） | 対象外 |
| 音声での「UNO!」認識 | 非推奨（iOS で不安定） | UNO ボタン + 自動ペナルティ判定 |

## データとプライバシー

- プレイ履歴・設定・プレイヤー名は端末の localStorage にのみ保存されます。
- オンライン対戦では、サーバーはゲーム進行に必要な情報のみを扱い、他プレイヤーの手札は各クライアントに送信しません。
- アカウント登録・トラッキングはありません。

## ライセンス / 注意

UNO は Mattel の商標です。本プロジェクトは学習・個人利用目的の非公式実装であり、Mattel とは関係ありません。
