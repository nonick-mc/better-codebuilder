import { join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { Bridge } from "@workspace/bridge";
import { app, BrowserWindow, dialog, net, protocol, session } from "electron";
import config from "../../../../app.config.json";

const EDITOR_SCHEME = "app";
const EDITOR_ORIGIN = `${EDITOR_SCHEME}://editor`;
const DEV_EDITOR_URL = "http://localhost:3232/"; // pxt serve の既定

const editorUrl =
  process.env.EDITOR_URL ??
  (app.isPackaged ? `${EDITOR_ORIGIN}/` : DEV_EDITOR_URL);
const editorDir = app.isPackaged
  ? join(process.resourcesPath, "editor")
  : join(app.getAppPath(), "../../targets/editor/built/packaged");

// index.html が /main.js のような絶対パスを使うので、standard にしてルート直下で配信する
protocol.registerSchemesAsPrivileged([
  {
    scheme: EDITOR_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

const bridge = new Bridge({
  port: config.bridgePort,
  logFile: process.env.BRIDGE_LOG_FILE,
  allowedSimOrigins: [
    EDITOR_ORIGIN,
    new URL(editorUrl).origin,
    "http://localhost:3232",
    "http://127.0.0.1:3232",
  ],
  onLog: (text) => console.warn(`[bridge] ${text}`),
});

function serveEditorFiles() {
  protocol.handle(EDITOR_SCHEME, (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(
      pathname === "/" ? "/index.html" : pathname,
    );
    const file = normalize(join(editorDir, relative));
    if (!file.startsWith(editorDir + sep))
      return new Response("Forbidden", { status: 403 });
    return net
      .fetch(pathToFileURL(file).toString())
      .catch(() => new Response("Not Found", { status: 404 }));
  });
}

async function waitForUrl(url: string, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // サーバーがまだ起動していない
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`エディターの配信元 (${url}) に接続できませんでした`);
}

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
  const allowed = new URL(editorUrl).origin;
  // 外部サイトへの遷移と新しいウィンドウは禁止
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== allowed) event.preventDefault();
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
  serveEditorFiles();
  const win = createWindow();
  try {
    if (editorUrl.startsWith("http")) await waitForUrl(editorUrl);
    await win.loadURL(editorUrl);
  } catch (e) {
    dialog.showErrorBox(config.appName, String(e));
    app.quit();
  }
});

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  void bridge.stop();
});
