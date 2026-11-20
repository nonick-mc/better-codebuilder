/// <reference path="../node_modules/pxt-core/built/pxtsim.d.ts"/>
/// <reference path="bridge-client.ts"/>

// ブロックの実装。名前空間 pxsim.<名前空間> が libs/core/ns.ts のカテゴリに対応する。
// 注釈 (//% blockId=... block="...") からブロックが作られ、libs/core/sims.d.ts が自動生成される。
// Minecraft とのやり取りは runCommand / onEvent (sim/bridge-client.ts) を使う。

namespace pxsim.chat {
  /**
   * チャットに発言する
   * @param text 発言する内容, eg: "こんにちは"
   */
  //% blockId=chatSay block="チャットに %text と言う"
  export async function sayAsync(text: string): Promise<void> {
    await runCommand(`execute as @p run say ${text.replace(/[\r\n]+/g, " ")}`);
  }

  /**
   * チャットで指定の言葉が言われたときに実行する
   * @param message 反応する言葉, eg: "こんにちは"
   * @param handler 実行する内容
   */
  //% blockId=chatOnMessage block="チャットで %message と言われたとき"
  export function onMessage(message: string, handler: RefAction): void {
    onEvent("PlayerMessage", (body: { message: string; type: string }) => {
      // say は自分が送った発言の反響。反応すると無限ループになるので無視する
      if (body.type === "say" || body.message !== message) return;
      if (!runtime.dead) runtime.runFiberAsync(handler);
    });
  }
}
