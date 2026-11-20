import { randomUUID } from "node:crypto";
import type {
  CommandResponseBody,
  CommandResult,
  MinecraftMessage,
} from "@workspace/protocol";
import { SUBSCRIBED_EVENTS } from "@workspace/protocol";
import type { WebSocket } from "ws";
import { type CipherMode, Encryption } from "./crypto.ts";

export type MinecraftSessionOptions = {
  cipherMode: CipherMode;
  maxInFlight: number;
  commandTimeoutMs: number;
  handshakeTimeoutMs: number;
  onReady: () => void;
  onEvent: (eventName: string, body: unknown) => void;
  onClose: () => void;
  /** 受信したメッセージ (復号後) のログ用 */
  onReceive: (message: unknown) => void;
  onWarn: (text: string) => void;
};

type Pending = {
  commandLine: string;
  resolve: (r: CommandResult) => void;
  timer?: NodeJS.Timeout;
};

const fail = (statusMessage: string): CommandResult => ({
  statusCode: -1,
  statusMessage,
});

/** Minecraft 1 接続ぶんの状態。暗号化ハンドシェイク → 購読 → コマンド中継 */
export class MinecraftSession {
  ready = false;
  private encryption: Encryption | null = null;
  private handshakeId: string | null = null;
  private pendingHandshake: { enc: Encryption; timer: NodeJS.Timeout } | null =
    null;
  private readonly inFlight = new Map<string, Pending>();
  private readonly queue: { requestId: string; pending: Pending }[] = [];
  private closed = false;

  constructor(
    private readonly ws: WebSocket,
    private readonly opts: MinecraftSessionOptions,
  ) {
    ws.on("message", (data, isBinary) =>
      this.onMessage(data as Buffer, isBinary),
    );
    ws.on("close", () => this.shutdown());
    ws.on("error", () => this.shutdown());
    this.startHandshake();
  }

  close() {
    this.ws.close();
    this.shutdown();
  }

  /** 上限を超えた分はキューで待たせる。切断・タイムアウトでも reject せず statusCode !== 0 で返す */
  run(commandLine: string): Promise<CommandResult> {
    if (!this.ready || this.closed)
      return Promise.resolve(fail("Minecraft とつながっていません"));
    return new Promise((resolve) => {
      this.queue.push({
        requestId: randomUUID(),
        pending: { commandLine, resolve },
      });
      this.pump();
    });
  }

  private pump() {
    while (
      this.inFlight.size < this.opts.maxInFlight &&
      this.queue.length > 0
    ) {
      const next = this.queue.shift();
      if (!next) break;
      const { requestId, pending } = next;
      pending.timer = setTimeout(() => {
        this.inFlight.delete(requestId);
        pending.resolve(fail("Minecraft からの応答がありませんでした"));
        this.pump();
      }, this.opts.commandTimeoutMs);
      this.inFlight.set(requestId, pending);
      this.sendCommand(requestId, pending.commandLine);
    }
  }

  // ---- 送信 ----

  private send(message: object) {
    const text = JSON.stringify(message);
    this.ws.send(this.encryption ? this.encryption.encrypt(text) : text);
  }

  private sendCommand(requestId: string, commandLine: string) {
    this.send({
      header: { version: 1, requestId, messagePurpose: "commandRequest" },
      body: { version: 1, commandLine, origin: { type: "player" } },
    });
  }

  // ---- ハンドシェイク ----

  private startHandshake() {
    const enc = new Encryption();
    this.handshakeId = randomUUID();
    // 応答 (平文) が来るまで暗号は有効にしない。引数は mcpews と同じく JSON 文字列として引用する
    const commandLine = `enableencryption ${JSON.stringify(enc.publicKey)} ${JSON.stringify(enc.saltBase64)} ${this.opts.cipherMode}`;
    this.sendCommand(this.handshakeId, commandLine);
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
    for (const eventName of SUBSCRIBED_EVENTS) {
      this.send({
        header: {
          version: 1,
          requestId: randomUUID(),
          messagePurpose: "subscribe",
        },
        body: { eventName },
      });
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
    this.opts.onReceive(msg);
    const { messagePurpose, requestId, eventName } = msg.header;

    if (messagePurpose === "commandResponse") {
      const body = msg.body as CommandResponseBody;
      if (requestId === this.handshakeId) {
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
      const pending = this.inFlight.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.inFlight.delete(requestId);
      const { statusCode, statusMessage, ...rest } = body;
      pending.resolve({ statusCode, statusMessage, body: rest });
      this.pump();
    } else if (messagePurpose === "event" && eventName) {
      this.opts.onEvent(eventName, msg.body);
    }
  }

  private shutdown() {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    if (this.pendingHandshake) clearTimeout(this.pendingHandshake.timer);
    for (const p of this.inFlight.values()) {
      clearTimeout(p.timer);
      p.resolve(fail("Minecraft との接続が切れました"));
    }
    for (const { pending } of this.queue)
      pending.resolve(fail("Minecraft との接続が切れました"));
    this.inFlight.clear();
    this.queue.length = 0;
    this.opts.onClose();
  }
}
