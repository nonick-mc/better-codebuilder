// app.config.json から、PXT ターゲットの設定 (pxtarget.json) とシミュレーター用の定数を生成する
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

const root = new URL("../", import.meta.url);
const config = JSON.parse(
  readFileSync(new URL("app.config.json", root), "utf8"),
);
const target = new URL("targets/editor/", root);

const replacements = {
  __TARGET_ID__: config.targetId,
  __APP_NAME__: config.appName,
  __DISCLAIMER__: config.disclaimer,
};
let json = readFileSync(new URL("pxtarget.template.json", target), "utf8");
for (const [key, value] of Object.entries(replacements)) {
  json = json.replaceAll(key, JSON.stringify(value).slice(1, -1));
}
writeFileSync(new URL("pxtarget.json", target), json);

writeFileSync(
  new URL("sim/generated.ts", target),
  `// scripts/gen-target.mjs が app.config.json から生成する。編集しない\nnamespace pxsim {\n  export const BRIDGE_PORT = ${Number(config.bridgePort)};\n}\n`,
);

// Roboto を配布物に含める (外部のフォント配信には接続しないため)。
// 日本語の文字は Roboto に無いので、テーマ側で OS の日本語フォントに fallback させている。
const fontSource = new URL("node_modules/@fontsource/roboto/", target);
const fontDest = new URL("sim/public/fonts/roboto/", target);
mkdirSync(fontDest, { recursive: true });
for (const weight of [400, 500, 700]) {
  const name = `roboto-latin-${weight}-normal.woff2`;
  copyFileSync(new URL(`files/${name}`, fontSource), new URL(name, fontDest));
}
if (existsSync(new URL("LICENSE", fontSource))) {
  copyFileSync(new URL("LICENSE", fontSource), new URL("LICENSE", fontDest));
}

// 日本語の訳を合成して、PXT が読む場所 (sim/public/locales/ja/strings.json) に出力する。
// 公式の訳 (scripts/fetch-translations.mjs で取得) の上に、自前の訳 (ja.overrides.json) を重ねる。
const readJson = (name) => {
  const file = new URL(`translations/${name}`, target);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
};
const strings = {
  ...readJson("ja.official.json"),
  ...readJson("ja.overrides.json"),
};
mkdirSync(new URL("sim/public/locales/ja/", target), { recursive: true });
writeFileSync(
  new URL("sim/public/locales/ja/strings.json", target),
  `${JSON.stringify(strings, null, 2)}\n`,
);
