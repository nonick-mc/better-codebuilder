import { randomUUID } from "node:crypto";
import { createWriteStream, type WriteStream } from "node:fs";
import { type AddressInfo, connect } from "node:net";
import type { MinecraftMessage } from "@workspace/protocol";
import { type WebSocket, WebSocketServer } from "ws";
import type { CipherMode } from "./crypto.ts";
import { MinecraftSession } from "./minecraft-session.ts";

export type BridgeOptions = {
  /** 既定 19144。0 なら空いているポート */
  port?: number;
  handshakeTimeoutMs?: number;
  cipherMode?: CipherMode;
  logFile?: string;
  onLog?: (text: string) => void;
  /** relay() で送ったものへの返事と、relay() で購読したイベント (Minecraft の形式のまま) */
  onRelay?: (message: MinecraftMessage) => void;
};

/** 他のアプリがポートを待ち受けているかを検証 */
const isListening = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    const socket = connect({ host, port });
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    // Windows は空きポートへの接続失敗に時間がかかる
    socket.setTimeout(500, () => done(false));
  });

/**
 * Minecraft の `/connect` を受ける WebSocket サーバー。
 * 公式MakeCodeのsimが送るメッセージ(relay)をMinecraftへ中継し、返事をonRelayで返す。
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

  async start(): Promise<void> {
    const o = this.options;
    const port = o.port ?? 19144;
    const used = await Promise.all(
      ["127.0.0.1", "::1"].map((host) => port > 0 && isListening(host, port)),
    );
    if (used.includes(true)) throw new Error(`ポート ${port} は使用中です`);
    if (o.logFile) this.log = createWriteStream(o.logFile, { flags: "a" });
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({
        host: "127.0.0.1",
        port,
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
    this.minecraft?.close("アプリの終了で切断しました");
    const wss = this.wss;
    this.wss = null;
    if (wss) await new Promise<void>((r) => wss.close(() => r()));
    this.log?.end();
    this.log = null;
  }

  private warn(text: string) {
    this.options.onLog?.(text);
  }

  /** 公式MakeCodeのsim が送るMinecraft 形式のメッセージをMinecraftへ転送 */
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
    // Minecraft 宛てでないものは破棄
    if (purpose !== "commandRequest" && purpose !== "action:agent") return;
    // simは最初に旧形式(body.name/overload)を送り、errorが返るとcommandLine形式に切り替える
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
    this.minecraft?.close("新しい接続に置き換えました");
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
