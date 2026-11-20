import { createWriteStream, type WriteStream } from "node:fs";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { BridgeToSim, SimToBridge } from "@workspace/protocol";
import { WebSocket, WebSocketServer } from "ws";
import type { CipherMode } from "./crypto.ts";
import { MinecraftSession } from "./minecraft-session.ts";

export type BridgeOptions = {
  /** 既定 3000。0 なら空いているポート */
  port?: number;
  /** 同時に Minecraft へ送る未完了コマンド数の上限。既定 10 */
  maxInFlight?: number;
  /** 既定 30000 */
  commandTimeoutMs?: number;
  /** enableencryption の応答待ち。既定 5000 */
  handshakeTimeoutMs?: number;
  cipherMode?: CipherMode;
  /** /sim に接続を許可する Origin。Origin の無い接続 (Node 製クライアントなど) は常に許可 */
  allowedSimOrigins?: string[];
  /** 受信メッセージの JSONL ログの出力先。未指定ならログしない */
  logFile?: string;
  onLog?: (text: string) => void;
};

const SIM_PATH = "/sim";

export class Bridge {
  private wss: WebSocketServer | null = null;
  private readonly sims = new Set<WebSocket>();
  private minecraft: MinecraftSession | null = null;
  private log: WriteStream | null = null;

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
        verifyClient: ({
          req,
          origin,
        }: {
          req: IncomingMessage;
          origin: string;
        }) => {
          const isSim = this.pathOf(req.url) === SIM_PATH;
          // ブラウザの任意のページから Minecraft 用の入口を叩かれないようにする
          if (!origin) return true;
          return isSim && (o.allowedSimOrigins ?? []).includes(origin);
        },
      });
      this.wss = wss;
      wss.once("error", reject);
      wss.once("listening", () => {
        wss.off("error", reject);
        resolve();
      });
      wss.on("connection", (ws, req) => {
        if (this.pathOf(req.url) === SIM_PATH) this.onSim(ws);
        else {
          this.warn(`Minecraft が接続しました (パス: ${req.url})`);
          this.onMinecraft(ws);
        }
      });
    });
  }

  async stop(): Promise<void> {
    this.minecraft?.close();
    for (const s of this.sims) s.close();
    const wss = this.wss;
    this.wss = null;
    if (wss) await new Promise<void>((r) => wss.close(() => r()));
    this.log?.end();
    this.log = null;
  }

  /** クエリを除いたパス。URL としては解析しない (Minecraft は "//" のような変わったパスで接続してくることがあり、解析すると例外になる) */
  private pathOf(url: string | undefined) {
    return (url ?? "/").split(/[?#]/, 1)[0] ?? "/";
  }

  private warn(text: string) {
    this.options.onLog?.(text);
  }

  private record(peer: "minecraft" | "sim", message: unknown) {
    this.log?.write(
      `${JSON.stringify({ t: new Date().toISOString(), peer, message })}\n`,
    );
  }

  private broadcast(message: BridgeToSim) {
    const text = JSON.stringify(message);
    for (const s of this.sims)
      if (s.readyState === WebSocket.OPEN) s.send(text);
  }

  private onMinecraft(ws: WebSocket) {
    // 古い接続が残っていたら新しい接続に置き換える
    this.minecraft?.close();
    const o = this.options;
    const session: MinecraftSession = new MinecraftSession(ws, {
      cipherMode: o.cipherMode ?? "cfb8",
      maxInFlight: o.maxInFlight ?? 10,
      commandTimeoutMs: o.commandTimeoutMs ?? 30_000,
      handshakeTimeoutMs: o.handshakeTimeoutMs ?? 5_000,
      onReady: () =>
        this.broadcast({ type: "status", minecraftConnected: true }),
      onEvent: (eventName, body) =>
        this.broadcast({ type: "event", eventName, body }),
      onClose: () => {
        if (this.minecraft === session) {
          this.minecraft = null;
          this.broadcast({ type: "status", minecraftConnected: false });
        }
      },
      onReceive: (m) => this.record("minecraft", m),
      onWarn: (t) => this.warn(t),
    });
    this.minecraft = session;
  }

  private onSim(ws: WebSocket) {
    this.sims.add(ws);
    ws.on("close", () => this.sims.delete(ws));
    ws.on("error", () => this.sims.delete(ws));
    ws.send(
      JSON.stringify({
        type: "status",
        minecraftConnected: this.minecraft?.ready ?? false,
      } satisfies BridgeToSim),
    );
    ws.on("message", async (data) => {
      let msg: SimToBridge;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      this.record("sim", msg);
      if (msg.type !== "command" || typeof msg.commandLine !== "string") return;
      const result = this.minecraft
        ? await this.minecraft.run(msg.commandLine)
        : { statusCode: -1, statusMessage: "Minecraft とつながっていません" };
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "commandResult",
            id: msg.id,
            result,
          } satisfies BridgeToSim),
        );
      }
    });
  }
}
