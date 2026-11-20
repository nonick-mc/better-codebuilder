// ---- シミュレーター ⇔ 中継サーバー ----

/** Minecraft の commandResponse の body。未接続・切断・タイムアウト時は statusCode !== 0 で返す */
export type CommandResult = {
  statusCode: number;
  statusMessage?: string;
  body?: unknown;
};

export type SimToBridge = { type: "command"; id: string; commandLine: string };

export type BridgeToSim =
  | { type: "commandResult"; id: string; result: CommandResult }
  | { type: "event"; eventName: string; body: unknown }
  /** sim 接続直後に現在値が送られ、その後は変化のたびに送られる */
  | { type: "status"; minecraftConnected: boolean };

/** 中継サーバーが購読する Minecraft のイベント */
export const SUBSCRIBED_EVENTS = [
  "BlockPlaced",
  "BlockBroken",
  "PlayerMessage",
  "ItemInteracted",
] as const;
export type SubscribedEventName = (typeof SUBSCRIBED_EVENTS)[number];

// ---- Minecraft の WebSocket メッセージ ----

export type MinecraftHeader = {
  version: number;
  requestId: string;
  messagePurpose: string;
  messageType?: string;
  eventName?: string;
};

export type MinecraftMessage<TBody = unknown> = {
  header: MinecraftHeader;
  body: TBody;
};

export type CommandRequestBody = {
  version: number;
  commandLine: string;
  origin?: { type: string };
};

export type CommandResponseBody = {
  statusCode: number;
  statusMessage?: string;
  // enableencryption の応答には Minecraft 側の公開鍵 (SPKI DER の Base64) が入る
  publicKey?: string;
  [key: string]: unknown;
};

export type SubscribeRequestBody = { eventName: string };

// ---- イベントの body ----

export type PlayerMessageBody = {
  message: string;
  sender: string;
  /** "chat" | "say" | "tell" | "me" | "title" など。say は自分が送った発言の反響 */
  type: string;
  receiver?: string;
};

export type BlockPlacedBody = {
  block: { id: string; namespace?: string; aux?: number };
  player: { position?: Position; name?: string; id?: number | string };
  [key: string]: unknown;
};

export type BlockBrokenBody = BlockPlacedBody;

export type ItemInteractedBody = {
  item: { id: string; namespace?: string; aux?: number };
  player: { position?: Position; name?: string; id?: number | string };
  [key: string]: unknown;
};

export type Position = { x: number; y: number; z: number };

export type EventBodies = {
  PlayerMessage: PlayerMessageBody;
  BlockPlaced: BlockPlacedBody;
  BlockBroken: BlockBrokenBody;
  ItemInteracted: ItemInteractedBody;
};
