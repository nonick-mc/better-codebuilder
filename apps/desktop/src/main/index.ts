import { join } from "node:path";
import { Bridge } from "@workspace/bridge";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  type WebFrameMain,
} from "electron";
import config from "../../../../app.config.json";

const EDITOR_ORIGIN = "https://minecraft.makecode.com";
// 公式の Code Builder と同じく、ウィンドウに直接読み込む。iframe や ?controller=1 だとホーム画面が出ない。
// ipc=1 / inGame=1 は公式の queryVariants (sim を隠す、クラウド保存なし など)
const EDITOR_URL = `${EDITOR_ORIGIN}/?ipc=1&inGame=1`;

/** 公式 MakeCode のフレーム。最後に mc:send を送ってきたところへ返事を返す */
let relayFrame: WebFrameMain | null = null;

const bridge = new Bridge({
  port: config.bridgePort,
  logFile: process.env.BRIDGE_LOG_FILE,
  onLog: (text) => console.warn(`[bridge] ${text}`),
  onRelay: (message) => {
    if (relayFrame && !relayFrame.isDestroyed())
      relayFrame.send("mc:receive", JSON.stringify(message));
  },
});

// 公式 MakeCode の sim が window.ipcRenderer.sendToHost で渡すメッセージを Minecraft へ中継する
ipcMain.on("mc:send", (e, message) => {
  if (e.senderFrame?.origin !== EDITOR_ORIGIN) return;
  relayFrame = e.senderFrame;
  bridge.relay(message);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: config.appName,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // 外部サイトへの遷移と新しいウィンドウは禁止
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== EDITOR_ORIGIN) event.preventDefault();
  });
  // <title> でウィンドウタイトルが書き換わらないようにする
  win.on("page-title-updated", (event) => event.preventDefault());
  return win;
}

app.whenReady().then(async () => {
  try {
    await bridge.start();
  } catch (e) {
    dialog.showErrorBox(
      config.appName,
      `中継サーバーを起動できませんでした (ポート ${config.bridgePort})。\n他のアプリが同じポートを使っていないか確認してください。\n\n${String(e)}`,
    );
    app.quit();
    return;
  }
  session.defaultSession.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  const win = createWindow();
  try {
    await win.loadURL(EDITOR_URL);
  } catch (e) {
    dialog.showErrorBox(config.appName, String(e));
    app.quit();
  }
});

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  void bridge.stop();
});
