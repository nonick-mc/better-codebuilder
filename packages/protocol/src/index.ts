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

export type CommandResponseBody = {
  statusCode: number;
  statusMessage?: string;
  // enableencryption の応答には Minecraft 側の公開鍵 (SPKI DER の Base64) が入る
  publicKey?: string;
  [key: string]: unknown;
};
