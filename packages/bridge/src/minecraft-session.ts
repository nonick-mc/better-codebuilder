import { randomUUID } from "node:crypto";
import type {
  CommandResponseBody,
  MinecraftMessage,
} from "@workspace/protocol";
import type { WebSocket } from "ws";
import { type CipherMode, Encryption } from "./crypto.ts";

export type MinecraftSessionOptions = {
  cipherMode: CipherMode;
  handshakeTimeoutMs: number;
  onReady: () => void;
  /** 暗号化ハンドシェイクの応答以外の、受信したすべてのメッセージ (復号後) */
  onMessage: (message: MinecraftMessage) => void;
  onClose: () => void;
  onWarn: (text: string) => void;
};

/** Minecraft 1 接続分のセッション。暗号化ハンドシェイク → メッセージの送受信 */
export class MinecraftSession {
  ready = false;
  private encryption: Encryption | null = null;
  private handshakeId: string | null = null;
  private pendingHandshake: { enc: Encryption; timer: NodeJS.Timeout } | null =
    null;
  private closed = false;
  private readonly startedAt = Date.now();

  constructor(
    private readonly ws: WebSocket,
    private readonly opts: MinecraftSessionOptions,
  ) {
    ws.on("message", (data, isBinary) =>
      this.onMessage(data as Buffer, isBinary),
    );
    // 切断の原因を追えるよう、クローズコードと理由をログに出す
    ws.on("close", (code, reason) =>
      this.shutdown(
        `Minecraft 側から切断されました (code: ${code}${reason.length ? `, 理由: ${reason.toString()}` : ""})`,
      ),
    );
    ws.on("error", (e) =>
      this.shutdown(`通信エラーで切断しました: ${e.message}`),
    );
    this.startHandshake();
  }

  close(reason: string) {
    this.shutdown(reason);
    this.ws.close();
  }

  /** メッセージをそのまま送る。requestId・待ち合わせ・タイムアウトは送り手 (公式 MakeCode の sim) が管理する */
  sendRaw(message: MinecraftMessage): boolean {
    if (!this.ready || this.closed) return false;
    this.send(message);
    return true;
  }

  private send(message: object) {
    const text = JSON.stringify(message);
    this.ws.send(this.encryption ? this.encryption.encrypt(text) : text);
  }

  // ---- ハンドシェイク ----

  private startHandshake() {
    const enc = new Encryption();
    this.handshakeId = randomUUID();
    // 応答 (平文) が来るまで暗号は有効にしない。引数は mcpews と同じく JSON 文字列として引用する
    const commandLine = `enableencryption ${JSON.stringify(enc.publicKey)} ${JSON.stringify(enc.saltBase64)} ${this.opts.cipherMode}`;
    this.send({
      header: {
        version: 1,
        requestId: this.handshakeId,
        messagePurpose: "commandRequest",
      },
      body: { version: 1, commandLine, origin: { type: "player" } },
    });
    const timer = setTimeout(() => {
      if (this.handshakeId) {
        this.opts.onWarn(
          "暗号化の応答がありませんでした。暗号化なしで続けます",
        );
        this.finishHandshake(null);
      }
    }, this.opts.handshakeTimeoutMs);
    this.pendingHandshake = { enc, timer };
  }

  private finishHandshake(publicKey: string | null) {
    const hs = this.pendingHandshake;
    if (!hs) return;
    clearTimeout(hs.timer);
    this.pendingHandshake = null;
    this.handshakeId = null;
    if (publicKey) {
      hs.enc.complete(this.opts.cipherMode, publicKey);
      this.encryption = hs.enc; // この時点から送受信とも暗号化
    }
    this.ready = true;
    this.opts.onReady();
  }

  // ---- 受信 ----

  private onMessage(data: Buffer, isBinary: boolean) {
    let text: string;
    try {
      text =
        this.encryption && isBinary
          ? this.encryption.decrypt(data)
          : data.toString("utf8");
    } catch (e) {
      this.opts.onWarn(`受信の復号に失敗しました: ${String(e)}`);
      return;
    }
    let msg: MinecraftMessage;
    try {
      msg = JSON.parse(text);
    } catch {
      this.opts.onWarn("JSON として読めないメッセージを受信しました");
      return;
    }
    if (
      msg.header?.messagePurpose === "commandResponse" &&
      msg.header.requestId === this.handshakeId
    ) {
      const body = msg.body as CommandResponseBody;
      // publicKey があれば成功とみなす
      if (typeof body.publicKey === "string" && body.publicKey) {
        this.finishHandshake(body.publicKey);
      } else {
        const shown = JSON.stringify(body, (_k, v) =>
          typeof v === "string" && v.length > 60 ? `${v.slice(0, 60)}…` : v,
        );
        this.opts.onWarn(`enableencryption が失敗しました。応答: ${shown}`);
        this.finishHandshake(null);
      }
      return;
    }
    this.opts.onMessage(msg);
  }

  private shutdown(reason: string) {
    if (this.closed) return;
    this.closed = true;
    const seconds = Math.round((Date.now() - this.startedAt) / 1000);
    this.opts.onWarn(`${reason} (接続していた時間: ${seconds} 秒)`);
    this.ready = false;
    if (this.pendingHandshake) clearTimeout(this.pendingHandshake.timer);
    this.opts.onClose();
  }
}
