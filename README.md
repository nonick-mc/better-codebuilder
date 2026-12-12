# BetterCodeBuilder

[Microsoft MakeCode for Minecraft](https://minecraft.makecode.com/#editor) を単体で動かせる、非公式のデスクトップアプリケーション

<img width="1470" height="956" alt="BetterCodeBuilderのスクリーンショット" src="https://github.com/user-attachments/assets/32edec5a-7f57-4f71-b7ff-f161a46af4b0" />

> [!IMPORTANT]
> 本プロジェクトは非公式のものであり、Microsoft および Mojang Studios とは関係ありません。詳しくは[免責事項](#免責事項)をご確認ください。

## このプロジェクトについて

教育版Minecraftに内蔵されている [Microsoft MakeCode for Minecraft](https://minecraft.makecode.com/#editor)（以下、MakeCode）には、次のような問題があります。

* 一部の環境で描画が不安定になる
* 作成したプログラムが不定期に消えてしまう
* macOSでは、プロジェクトや拡張機能のインポート・エクスポートができない
* Minecraftと同じプロセスで動作しているため、プログラムの実行速度がワールドの負荷の影響を受けやすい

BetterCodeBuilderは、アプリ内でMakeCodeを開き、作成したプログラムを直接Minecraftで実行できるようにする、内蔵MakeCodeの代替アプリケーションです。
内蔵MakeCodeを経由しないことで上記の問題を回避しつつ、通常のMakeCodeと同等のプログラミング体験を提供します。

## 特徴

* ⚡ **安定した実行** … ワールドの負荷の影響を受けにくく、安定してプログラムを実行できます。
* 📁 **独立した保存場所** … 教育版Minecraftをアンインストールしても、BetterCodeBuilderで作成したプログラムは削除されません。
* 🔄 **macOSでのインポート・エクスポート** … macOSでも、プロジェクトや拡張機能のインポート・エクスポートができます。
* ⛏️ **統合版Minecraftに対応** … 教育版だけでなく統合版Minecraftでも、MakeCodeを使ったプログラミングができます。

## 使い方

BetterCodeBuilderは[Web版のMakeCode](https://minecraft.makecode.com/#editor)をそのまま読み込んでいるため、基本的な操作は通常のMakeCodeと同じです。
ただし、作成したプログラムを実行する前に、Minecraft内で次のコマンドを入力する必要があります。

```
/connect localhost:19144
```

「接続が確立されました」と表示されたら、BetterCodeBuilderの実行ボタンをクリックしてプログラムを実行できます。

> [!NOTE]
> `/connect` コマンドは、ワールドを切り替えるたびに入力し直す必要があります。

## 開発環境のセットアップ

ローカル環境でビルド・実行する手順です。

### 前提条件

* [Node.js](https://nodejs.org/)
* [pnpm](https://pnpm.io/)

### インストール

1. リポジトリをクローンする

   ```sh
   git clone https://github.com/nonick-mc/better-codebuilder.git
   cd better-codebuilder
   ```

2. 依存パッケージをインストールする

   ```sh
   pnpm install
   ```

3. 開発モードでアプリケーションを起動する

   ```sh
   pnpm dev
   ```

## 免責事項

**NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**

* 本プロジェクトは個人が開発した非公式のソフトウェアであり、Microsoft Corporation および Mojang Studios（Mojang AB）とは一切関係がなく、これらの企業による承認・支援を受けたものではありません。
* Minecraft、Microsoft MakeCode およびその他の製品名・サービス名は、各権利者の商標または登録商標です。
* 本アプリケーションは、Microsoftが提供するWeb版MakeCodeを読み込んで表示しています。MakeCodeの利用には、Microsoftの利用規約およびプライバシーに関する声明が適用されます。
* 本ソフトウェアは「現状のまま」提供され、明示・黙示を問わず、いかなる保証もありません。本ソフトウェアの使用によって生じた損害（作成したプログラムやワールドデータの消失などを含む）について、作者は一切の責任を負いません。大切なプログラムは、定期的にエクスポートしてバックアップすることをおすすめします。
* 学校などの教育機関で使用する場合は、事前に管理者へ確認し、所属機関のルールに従ってください。

## ライセンス

MITライセンスのもとで配布しています。詳細は [`LICENSE`](./LICENSE) をご確認ください。
