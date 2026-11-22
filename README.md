# ブロックプログラミングアプリ (ベース実装)

小中学生向けに、Minecraft Education と連携するブロックプログラミング用のデスクトップアプリです。
公式の [Microsoft MakeCode for Minecraft](https://minecraft.makecode.com) を Electron で表示し、
Minecraft とは `/connect` (WebSocket) でつなぎます。

> Minecraft 公式の製品ではありません。Mojang および Microsoft が承認・関与するものではありません。

## 構成

```
app.config.json         アプリ名・ポートの設定
apps/desktop/           Electron アプリ (electron-vite)
  src/main/             メインプロセス: 公式 MakeCode の表示、中継サーバーの起動
  src/preload/          公式 MakeCode に window.ipcRenderer (公式 Code Builder 互換) を用意する
packages/protocol/      型だけ: Minecraft の WebSocket メッセージ
packages/bridge/        中継サーバー本体 (Electron 非依存): 暗号化、公式 MakeCode ⇔ Minecraft の中継
packages/typescript-config/
```

## 起動方法

必要なもの: Node.js 24 以上、pnpm 11 (macOS / Apple Silicon で確認)、インターネット接続。

```sh
pnpm install
pnpm dev        # Electron が起動する
```

そのほかのコマンド:

```sh
pnpm lint        # Biome
pnpm typecheck   # 各パッケージの型検査
pnpm test        # 中継サーバーのテスト
```

### Minecraft 側の手順

1. チートを有効にしたワールドを開く。
2. このアプリを起動しておく (同じ PC で)。
3. Minecraft のチャットで次を入力する。

   ```
   /connect 127.0.0.1:3000
   ```

4. アプリでプロジェクトを開いてプログラムを組み、**実行ボタン** を押す。

補足:

- 暗号化は接続直後に自動で行います。`enableencryption` が失敗した場合は暗号化なしで続けます (ログに警告が出ます)。
- ポートを変えるときは `app.config.json` の `bridgePort` を書き換えます (`/connect` の番号も変わります)。

## 仕組みの要点

- 公式エディターは `https://minecraft.makecode.com/?ipc=1&inGame=1` をウィンドウに直接読み込みます。
  `ipc=1` / `inGame=1` は公式の設定 (`queryVariants`) で、シミュレーターを隠す、クラウド保存を無くす、などが効きます。
  iframe に入れたり `?controller=1` を付けたりすると、公式エディターはホーム画面を出しません。
- プロジェクトは公式エディター自身が、アプリのプロファイルの IndexedDB に保存します。ログインは不要です。
- 公式 MakeCode のプログラムは、エディターの中の見えないシミュレーター (sim) で動きます。
  preload が公式の Code Builder (Minecraft Education 内蔵) と同じ形の `window.ipcRenderer` を用意すると、
  sim は Minecraft の WebSocket と同じ形式のメッセージ (`commandRequest` / `subscribe`) を `sendToHost` で渡し、
  返事を `responseFromApp` で受けます。
  - main プロセスがそれを中継サーバーの `Bridge.relay` に渡し、中継サーバーが `/connect` の Minecraft へそのまま送ります。
    `requestId` は sim が振るので付け替えません。
  - Minecraft からの返事 (`commandResponse` / `error` / `action:agent` など) と、sim が購読したイベントを sim へ返します。
  - sim は最初に旧形式 (`body.name` / `overload`) のコマンドを送り、`error` が返ると `commandLine` 形式に切り替えます。
    中継サーバーは旧形式には Minecraft へ送らずに `error` を返します。
- 中継サーバー (`packages/bridge`) は `127.0.0.1` だけで待ち受け、ブラウザ (Origin ヘッダーのある接続) は受け付けません。
- 送受信メッセージのデバッグログ (JSONL) は、環境変数 `BRIDGE_LOG_FILE=/path/to/log.jsonl` を付けて起動したときだけ出力します。
- 暗号化は ECDH (secp384r1) → `SHA-256(salt + 共有の秘密)` を AES-256 の鍵 (IV は鍵の先頭 16 バイト) → AES-256-CFB8。
  Electron の `crypto` には `aes-256-cfb8` がないため、AES-ECB を使った CFB8 を自前で実装しています (`packages/bridge/src/crypto.ts`)。

## 配布用のビルド

```sh
pnpm build                                  # electron-vite build
pnpm --filter @workspace/desktop dist       # macOS: apps/desktop/dist/mac-arm64/BetterCodeBuilder.app
pnpm --filter @workspace/desktop dist:win   # Windows: apps/desktop/dist/BetterCodeBuilder Setup 0.0.0.exe
```

- 署名 (証明書)・公証・自動更新はありません。macOS は Apple Silicon で起動できるよう、ad-hoc 署名だけ行っています。
- Windows 版は NSIS のインストーラーです (インストール先を選べます)。Windows の PC か、GitHub Actions で
  ビルドしてください (macOS からのビルドは試していません)。
  GitHub Actions では、Actions タブの「Build Windows」→「Run workflow」(または `v` から始まるタグの push) で
  ビルドされ、実行結果の Artifacts に `BetterCodeBuilder-windows` として .exe が保存されます
  (`.github/workflows/build-windows.yml`)。
  署名が無いので、初回起動時に SmartScreen の警告が出ます。
- `.app` の名前 (`apps/desktop/electron-builder.yml` の `productName`) は ASCII にしてください。
  日本語にすると Electron 45 が起動時にクラッシュしました。

## 注意

- 公式エディターの画面・ロゴ・名前を書き換えないでください (CSS の注入なども不可)。
- 公式 MakeCode の内部の仕組み (`window.ipcRenderer`、sim の通信) に依存しています。公式サイトの更新で動かなくなることがあります。
- 公式サイトとアプリのテレメトリが Microsoft に送られます。
- オフラインでは動きません。
