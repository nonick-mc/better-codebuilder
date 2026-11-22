import { contextBridge, ipcRenderer } from "electron";

if (location.origin === "https://minecraft.makecode.com") {
  // 公式アプリ (codeBuilderHostedEditor.js) の window.ipcRenderer と同じ形。
  // これがあると、公式 MakeCode は sim の Minecraft 向けメッセージを sendToHost で渡し、返事を responseFromApp で受ける
  type Listener = (event: string, message: string) => void;
  const listeners: Listener[] = [];
  ipcRenderer.on("mc:receive", (_e, message: string) => {
    for (const cb of listeners) cb("responseFromApp", message);
  });
  contextBridge.exposeInMainWorld("ipcRenderer", {
    sendToHost: (_channel: string, data: unknown) =>
      ipcRenderer.send("mc:send", data),
    on: (event: string, cb: Listener) => {
      if (event === "responseFromApp") listeners.push(cb);
    },
  });
}
