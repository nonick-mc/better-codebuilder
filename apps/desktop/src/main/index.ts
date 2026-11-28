import { join } from "node:path";
import { Bridge } from "@workspace/bridge";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
  shell,
  type WebFrameMain,
} from "electron";
import config from "../../../../app.config.json";

const EditorOrigin = "https://minecraft.makecode.com";
const EditorURL = `${EditorOrigin}/?ipc=1`;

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
  if (e.senderFrame?.origin !== EditorOrigin) return;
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
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).protocol === "https:") void shell.openExternal(url);
    return { action: "deny" };
  });
  // 外部サイトへの遷移は禁止
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== EditorOrigin) event.preventDefault();
  });
  // <title> でウィンドウタイトルが書き換わらないようにする
  win.on("page-title-updated", (event) => event.preventDefault());
  return win;
}

const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  if (!isFirstInstance) return;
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
  Menu.setApplicationMenu(
    process.platform === "darwin"
      ? Menu.buildFromTemplate([
          { role: "appMenu" },
          { role: "editMenu" },
          { role: "windowMenu" },
        ])
      : null,
  );
  const win = createWindow();
  try {
    await win.loadURL(EditorURL);
  } catch (e) {
    dialog.showErrorBox(config.appName, String(e));
    app.quit();
  }
});

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  void bridge.stop();
});
