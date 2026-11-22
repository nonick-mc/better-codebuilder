import { randomUUID } from "node:crypto";
import { createWriteStream, type WriteStream } from "node:fs";
import type { AddressInfo } from "node:net";
import type { MinecraftMessage } from "@workspace/protocol";
import { type WebSocket, WebSocketServer } from "ws";
import type { CipherMode } from "./crypto.ts";
import { MinecraftSession } from "./minecraft-session.ts";

export type BridgeOptions = {
  /** 既定 3000。0 なら空いているポート */
  port?: number;
  /** enableencryption の応答待ち。既定 5000 */
  handshakeTimeoutMs?: number;
  cipherMode?: CipherMode;
  /** 送受信メッセージの JSONL ログの出力先。未指定ならログしない */
  logFile?: string;
  onLog?: (text: string) => void;
  /** relay() で送ったものへの返事と、relay() で購読したイベント (Minecraft の形式のまま) */
  onRelay?: (message: MinecraftMessage) => void;
};

/**
 * Minecraft の `/connect` を受ける WebSocket サーバー。
 * 公式 MakeCode の sim が送るメッセージ (relay) を Minecraft へ中継し、返事を onRelay で返す。
 */
export class Bridge {
  private wss: WebSocketServer | null = null;
  private minecraft: MinecraftSession | null = null;
  private log: WriteStream | null = null;
  /** relay() で購読されたイベント。Minecraft がつなぎ直したら購読し直す */
  private readonly relayEvents = new Set<string>();

  constructor(private readonly options: BridgeOptions = {}) {}

  get port(): number {
    if (!this.wss) throw new Error("開始していません");
    return (this.wss.address() as AddressInfo).port;
  }

  start(): Promise<void> {
    const o = this.options;
    if (o.logFile) this.log = createWriteStream(o.logFile, { flags: "a" });
    return new Promise((resolve, reject) => {
      // 127.0.0.1 のみで待ち受ける (ほかの PC から接続させない)
      const wss = new WebSocketServer({
        host: "127.0.0.1",
        port: o.port ?? 3000,
        // ブラウザ (Origin ヘッダーのある接続) の任意のページから叩かれないようにする。Minecraft は Origin を送らない
        verifyClient: ({ origin }: { origin: string }) => !origin,
      });
      this.wss = wss;
      wss.once("error", reject);
      wss.once("listening", () => {
        wss.off("error", reject);
        resolve();
      });
      wss.on("connection", (ws, req) => {
        this.warn(`Minecraft が接続しました (パス: ${req.url})`);
        this.onMinecraft(ws);
      });
    });
  }

  async stop(): Promise<void> {
    this.minecraft?.close();
    const wss = this.wss;
    this.wss = null;
    if (wss) await new Promise<void>((r) => wss.close(() => r()));
    this.log?.end();
    this.log = null;
  }

  private warn(text: string) {
    this.options.onLog?.(text);
  }

  /**
   * 公式 MakeCode の sim が送る Minecraft 形式のメッセージを、そのまま Minecraft へ流す。
   * requestId は sim が振る ("0", "1", ...)。こちらの UUID とは重ならないので付け替えない。
   */
  relay(message: MinecraftMessage): void {
    this.record("relay", message);
    const purpose = message?.header?.messagePurpose;
    if (purpose === "subscribe") {
      const eventName = (message.body as { eventName?: unknown })?.eventName;
      if (typeof eventName !== "string") return;
      this.relayEvents.add(eventName);
      this.minecraft?.sendRaw(message);
      return;
    }
    // data:telemetry など、Minecraft 宛てでないものは捨てる
    if (purpose !== "commandRequest" && purpose !== "action:agent") return;
    // sim は最初に旧形式 (body.name/overload) を送り、error が返ると commandLine 形式に切り替える
    const hasCommandLine =
      typeof (message.body as { commandLine?: unknown })?.commandLine ===
      "string";
    const reason = !hasCommandLine
      ? "commandLine の無い旧形式には対応していません"
      : this.minecraft?.sendRaw(message)
        ? null
        : "Minecraft とつながっていません";
    if (reason === null) return;
    this.options.onRelay?.({
      header: {
        version: 1,
        requestId: message.header.requestId,
        messagePurpose: "error",
      },
      body: { statusCode: -1, statusMessage: reason },
    });
  }

  private record(peer: "minecraft" | "relay", message: unknown) {
    this.log?.write(
      `${JSON.stringify({ t: new Date().toISOString(), peer, message })}\n`,
    );
  }

  private onMinecraft(ws: WebSocket) {
    // 古い接続が残っていたら新しい接続に置き換える
    this.minecraft?.close();
    const o = this.options;
    const session: MinecraftSession = new MinecraftSession(ws, {
      cipherMode: o.cipherMode ?? "cfb8",
      handshakeTimeoutMs: o.handshakeTimeoutMs ?? 5_000,
      onReady: () => {
        for (const eventName of this.relayEvents)
          session.sendRaw({
            header: {
              version: 1,
              requestId: randomUUID(),
              messagePurpose: "subscribe",
            },
            body: { eventName },
          });
      },
      onMessage: (message) => {
        this.record("minecraft", message);
        const { messagePurpose, eventName } = message.header ?? {};
        // イベントは sim が購読したものだけ返す。それ以外 (commandResponse、error、action:agent など) はすべて返す
        if (
          messagePurpose === "event" &&
          !this.relayEvents.has(eventName ?? "")
        )
          return;
        o.onRelay?.(message);
      },
      onClose: () => {
        if (this.minecraft === session) this.minecraft = null;
      },
      onWarn: (t) => this.warn(t),
    });
    this.minecraft = session;
  }
}
