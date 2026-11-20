/// <reference path="../node_modules/pxt-core/built/pxtsim.d.ts"/>
/// <reference path="generated.ts"/>

// 中継サーバー (packages/bridge) との通信クライアント。
// PXT のシミュレーターは名前空間方式でビルドされ、import が使えないため、
// メッセージの型は packages/protocol の SimToBridge / BridgeToSim と同じ形をここに書き写している。
// 変更するときは両方をそろえること。
namespace pxsim {
  export type CommandResult = {
    statusCode: number;
    statusMessage?: string;
    body?: unknown;
  };

  type BridgeToSim =
    | { type: "commandResult"; id: string; result: CommandResult }
    | { type: "event"; eventName: string; body: unknown }
    | { type: "status"; minecraftConnected: boolean };

  const RECONNECT_MS = 2000;
  const failure = (statusMessage: string): CommandResult => ({
    statusCode: -1,
    statusMessage,
  });

  let socket: WebSocket | undefined;
  let nextId = 0;
  const pending: { [id: string]: (result: CommandResult) => void } = {};
  // biome-ignore lint/suspicious/noExplicitAny: イベントの body は JSON。ブロック側が body.message のように直接読めるよう any にしている
  let handlers: { eventName: string; handler: (body: any) => void }[] = [];
  let minecraftConnected = false;
  const statusListeners: ((connected: boolean) => void)[] = [];
  // 接続中 (CONNECTING) に呼ばれたコマンドは、接続が完了 (または失敗) するまで待たせる
  let waitingForOpen: (() => void)[] = [];
  function flushWaiting() {
    const waiting = waitingForOpen;
    waitingForOpen = [];
    for (const resume of waiting) resume();
  }

  function setMinecraftConnected(value: boolean) {
    minecraftConnected = value;
    for (const listener of statusListeners) listener(value);
  }

  function connect() {
    const ws = new WebSocket(`ws://127.0.0.1:${BRIDGE_PORT}/sim`);
    socket = ws;
    ws.onopen = flushWaiting;
    ws.onmessage = (e) => {
      const msg: BridgeToSim = JSON.parse(e.data);
      if (msg.type === "status") {
        setMinecraftConnected(msg.minecraftConnected);
      } else if (msg.type === "commandResult") {
        const resolve = pending[msg.id];
        delete pending[msg.id];
        if (resolve) resolve(msg.result);
      } else if (msg.type === "event") {
        for (const h of handlers.slice())
          if (h.eventName === msg.eventName) h.handler(msg.body);
      }
    };
    ws.onclose = () => {
      socket = undefined;
      flushWaiting();
      setMinecraftConnected(false);
      for (const id of Object.keys(pending)) {
        const resolve = pending[id];
        delete pending[id];
        if (resolve)
          resolve(failure("アプリの中継サーバーとつながっていません"));
      }
      setTimeout(connect, RECONNECT_MS);
    };
  }

  // シミュレーターが読み込まれている間、接続を保つ (停止・再起動では切らない)
  connect();

  /**
   * Minecraft のコマンドを実行する。例: runCommand("say こんにちは")
   * 未接続・切断・タイムアウトでも reject せず、statusCode が 0 以外の結果で解決する。
   */
  export function runCommand(commandLine: string): Promise<CommandResult> {
    if (socket && socket.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve) => {
        waitingForOpen.push(() => resolve(runCommand(commandLine)));
      });
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve(
        failure("アプリの中継サーバーとつながっていません"),
      );
    }
    const id = String(++nextId);
    return new Promise((resolve) => {
      pending[id] = resolve;
      (socket as WebSocket).send(
        JSON.stringify({ type: "command", id, commandLine }),
      );
    });
  }

  /** Minecraft のイベントを受け取る */
  export function onEvent(
    eventName: string,
    // biome-ignore lint/suspicious/noExplicitAny: 同上
    handler: (body: any) => void,
  ): void {
    handlers.push({ eventName, handler });
  }

  /** 登録済みのイベントハンドラーをすべて破棄 (実行の開始時と停止時に実行) */
  export function resetEventHandlers(): void {
    handlers = [];
  }

  export function isMinecraftConnected(): boolean {
    return minecraftConnected;
  }

  export function onStatusChange(listener: (connected: boolean) => void): void {
    statusListeners.push(listener);
  }
}
