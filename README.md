# ブロックプログラミングアプリ (ベース実装)

小中学生向けに、Minecraft Education と連携するブロックプログラミング用のデスクトップアプリです。
エディターは [PXT](https://github.com/microsoft/pxt) (MIT) で作り、Electron で包んでいます。
Minecraft とは、Minecraft の `/connect` (WebSocket) を使うコマンド方式でつなぎます。

> Minecraft 公式の製品ではありません。Mojang および Microsoft が承認・関与するものではありません。

## 構成

```
app.config.json         アプリ名・ポートなどの設定 (ここだけ書き換えれば反映される)
apps/desktop/           Electron アプリ (electron-vite)
  src/main/             メインプロセス: エディターの配信、中継サーバーの起動
  src/preload/          preload (現在は公開する API なし)
targets/editor/         PXT ターゲット (pxt-sample をもとにしたもの)
  libs/core/            ブロックのカテゴリ定義 (ns.ts)
  sim/                  ブロックの実装とシミュレーター、中継サーバーへの接続クライアント
  translations/ja.official.json        MakeCode の公式の日本語訳 (scripts/fetch-translations.mjs で取得)
  translations/ja.overrides.json       公式に無い文言と、ブランド名を消すための置き換え (自前)
  theme/color-themes/app-dark.json     配色 (ダークテーマ)
  theme/app.less                       形・ベタ塗りなど、見た目の上書き
packages/protocol/      型だけ: Minecraft のメッセージ、sim ⇔ 中継サーバーのメッセージ、イベントの body
packages/bridge/        中継サーバー本体 (Electron 非依存): 暗号化、送信キュー、イベント購読
packages/typescript-config/
scripts/                pxtarget.json の生成、PXT 本体の書き換え、配布物の後処理
```

## 起動方法

必要なもの: Node.js 24 以上、pnpm 11 (macOS / Apple Silicon で確認)。

```sh
pnpm install
pnpm dev        # PXT の開発サーバー (http://localhost:3232) と Electron が起動する
```

そのほかのコマンド:

```sh
pnpm lint        # Biome
pnpm typecheck   # 各パッケージの型検査
pnpm test        # 暗号化・中継サーバーのテスト
```

### Minecraft 側の手順

1. チートを有効にしたワールドを開く。
2. このアプリを起動しておく。
3. Minecraft のチャットで次を入力する。

   ```
   /connect 127.0.0.1:3000
   ```

4. アプリでプログラムを組み、右下の **実行ボタン** を押す。

補足:

- **コードを変更しても自動では動きません。** 実行ボタンを押したときだけ動きます。
- 画面左のプレビュー (シミュレーター) は表示しません (`pxtarget.json` の `simulator.headless`)。
  ブロックの実行は見えないシミュレーターの中で行われ、Minecraft との接続状態の表示 (`sim/simulator.ts`) も
  そこにあるため、**いまは画面に出ません** (中継サーバーのログ `[bridge] ...` で確認できます)。
- 暗号化は接続直後に自動で行います。Minecraft 側で暗号化を無効にしていても、`enableencryption` が失敗した場合は暗号化なしで続けます (ログに警告が出ます)。
- ポートを変えるときは `app.config.json` の `bridgePort` を書き換えます。

## ブロックを追加するとき

触るファイルは 2 つだけです。

1. `targets/editor/libs/core/ns.ts` — カテゴリ (名前空間) を足すときだけ。
2. `targets/editor/sim/api.ts` — ブロックの実装。`namespace pxsim.<カテゴリ名>` の中に関数を書き、注釈でブロックにします。

```ts
namespace pxsim.chat {
  //% blockId=chatSay block="チャットに %text と言う"
  export async function sayAsync(text: string): Promise<void> {
    await runCommand(`say ${text}`);
  }

  //% blockId=chatOnMessage block="チャットで %message と言われたとき"
  export function onMessage(message: string, handler: RefAction): void {
    onEvent("PlayerMessage", (body) => {
      if (body.type === "say" || body.message !== message) return; // 自分の発言には反応しない
      if (!runtime.dead) runtime.runFiberAsync(handler);
    });
  }
}
```

- ブロックの文言は `//% block="..."` に日本語で直接書きます。
- `libs/core/sims.d.ts` は PXT がビルド時に自動生成します (編集しない)。
- **`sim/` は PXT 内蔵の古い TypeScript でも読まれます。** `?.` や `unknown` などの新しい構文はビルドログに `error TS…` を出します (ビルド自体は通ります)。`sim/` には書かないでください。

### `runCommand` / `onEvent`

`sim/bridge-client.ts` にあります (`pxsim` 名前空間から直接呼べます)。

```ts
runCommand(commandLine: string): Promise<CommandResult>
onEvent(eventName: string, handler: (body: any) => void): void
```

- `runCommand("say こんにちは")` — Minecraft にコマンドを送り、`commandResponse` を返します。
  `CommandResult` は `{ statusCode, statusMessage?, body? }` で、`statusCode === 0` が成功です。
  **未接続・切断・タイムアウトでも reject せず**、`statusCode !== 0` の結果で解決します。
- `onEvent("PlayerMessage", handler)` — イベントを受け取ります。購読できるのは
  `BlockPlaced` / `BlockBroken` / `PlayerMessage` / `ItemInteracted` です。
  body の型は `packages/protocol` の `EventBodies` を参照してください。
  - ハンドラーはシミュレーターの停止・再起動で自動的に破棄されます (解除の処理は不要)。
  - `PlayerMessage` では、自分が `say` で送った発言も `type: "say"` で返ってきます。
    ブロックを作るときは `type === "say"` を無視しないと無限ループします。

## 配布用のビルド

```sh
pnpm build                                  # pxt staticpkg + electron-vite build
pnpm --filter @workspace/desktop dist       # apps/desktop/dist/mac-arm64/BlockEditor.app
```

- `pxt staticpkg` の出力 (`targets/editor/built/packaged`) をアプリの `Resources/editor` に同梱し、
  独自プロトコル `app://editor/` で配信します。Microsoft のロゴ画像を含む `docs/` などは
  `scripts/prune-packaged.mjs` が取り除きます。
- 署名 (証明書)・公証・自動更新・インストーラーはありません。Apple Silicon で起動できるよう、
  ad-hoc 署名だけ行っています。
- `.app` の名前 (`apps/desktop/electron-builder.yml` の `productName`) は ASCII にしてください。
  日本語にすると Electron 45 が起動時にクラッシュしました。

## 仕組みの要点

- 中継サーバー (`packages/bridge`) は `127.0.0.1` だけで待ち受けます。
  `/sim` はシミュレーター、それ以外のパスは Minecraft です。
- ブラウザ (Origin ヘッダーのある接続) は、`/sim` かつ許可した Origin (`app://editor` と PXT の開発サーバー) からだけ受け付けます。
- Minecraft へ同時に送る未完了コマンドは 10 件までです (超えた分は待たせます)。
- 受信メッセージのデバッグログ (JSONL) は、環境変数 `BRIDGE_LOG_FILE=/path/to/log.jsonl` を付けて起動したときだけ出力します。
- Electron は **エディターからの外部ネットワーク通信をすべて遮断**します (`localhost` / `127.0.0.1` / `app://` 以外)。
  PXT に組み込まれている Microsoft のテレメトリやクラウド連携が動かないようにするためです。
- 暗号化は ECDH (secp384r1) → `SHA-256(salt + 共有の秘密)` を AES-256 の鍵 (IV は鍵の先頭 16 バイト) → AES-256-CFB8。
  Electron の `crypto` には `aes-256-cfb8` がないため、AES-ECB を使った CFB8 を自前で実装しています (`packages/bridge/src/crypto.ts`)。
  Node 標準の `aes-256-cfb8` と出力が一致することをテストしています。

## 見た目 (UI) について

Minecraft 向け MakeCode の画面に近づけるため、レイアウト・配色・操作感 (ダーク基調のバー、カテゴリごとの色付きバー、
右下の大きな緑の実行ボタン、角ばったタブなど) を独自に作っています。

- 形・枠・配色の値は、MakeCode for Minecraft のエディターの CSS を調べて、その値を参考にしています
  (ツールボックスの枠の明暗、タブの浮き出し、ボタンの色、検索欄の枠など)。
  **ただし、画像・テクスチャ・アイコン・フォントなど `url(...)` で読み込むものは一切持ち込んでいません。**
  Minecraft のロゴやドット絵のフォント、背景テクスチャは使わず、単色と枠だけで表現しています。
  配色は `theme/color-themes/app-dark.json`、形は `theme/app.less` です。
  調べるために取得した元の CSS は、リポジトリには入れていません。
- フォントは Roboto です (`@fontsource/roboto` から `sim/public/fonts/roboto` へ、`scripts/gen-target.mjs` がコピーします。
  外部のフォント配信には接続しません)。Roboto に無い日本語の文字は、OS の日本語フォントで表示されます。
- 画面の日本語は、**MakeCode の公式の日本語訳** (`translations/ja.official.json`) の上に、自前の訳
  (`translations/ja.overrides.json`) を重ねて作ります。ビルド時 (`scripts/gen-target.mjs`) に合成されて
  `sim/public/locales/ja/strings.json` に出力されます (このファイルは生成物)。
  - 公式の訳の更新: `node scripts/fetch-translations.mjs` (ネットワークが必要。取得元は PXT のエディターが使っている API で、
    公開された仕様はありません)。結果をコミットしておけば、ビルドはオフラインで動きます。
    「MakeCode」「Microsoft」「Minecraft」を含む訳は、画面に出さない方針なので取得時に除外します。
  - 足りない文言・直したい文言は `ja.overrides.json` に、**英語の原文をキーにして**追加します
    (カテゴリ名は `"{id:category}Loops": "ループ"` の形)。自前の訳が公式より優先されます。
- PXT 本体の固定コードのうち困る箇所は、`scripts/patch-pxt-core.mjs` が `node_modules` 内の `main.js` を
  書き換えて直しています (`pnpm install` で元に戻るため、dev / build の前に毎回実行されます)。

## 既知の制限

- 英語のまま残るのは、スクリーンリーダー用のラベルなど、ごく一部です。
- 使用している PXT は `pxt-core 13.3.2` です。
