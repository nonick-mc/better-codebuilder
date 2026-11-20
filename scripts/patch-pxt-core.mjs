// node_modules の pxt-core (built/web/main.js) の、困る箇所を書き換える。
// `pnpm install` のたびに元に戻るので、dev / build の前 (targets/editor の gen) で毎回実行する。何度実行しても同じ結果になる。
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const file = new URL(
  "../targets/editor/node_modules/pxt-core/built/web/main.js",
  import.meta.url,
);
if (!existsSync(file)) {
  console.warn(
    "patch-pxt-core: main.js が見つかりません。pnpm install を実行してください",
  );
  process.exit(0);
}

const patches = [
  {
    // スクリーンリーダー用の見出しに MakeCode の名前が入っているため、一般的な文言にする (翻訳は「ホーム」)
    from: 'lf("MakeCode Home")',
    to: 'lf("Home")',
  },
  {
    // docMenu を空配列にすると `0 && <DocsMenu/>` となり、画面に「0」が出てしまうため、真偽値にする
    from: 'E="editor"===u&&(null===(t=n.docMenu)||void 0===t?void 0:t.length),',
    to: 'E="editor"===u&&!!(null===(t=n.docMenu)||void 0===t?void 0:t.length),',
  },
];

let source = readFileSync(file, "utf8");
let changed = false;
for (const { from, to } of patches) {
  if (source.includes(from)) {
    source = source.replaceAll(from, to);
    changed = true;
  } else if (!source.includes(to)) {
    console.warn(
      `patch-pxt-core: 対象が見つかりません (PXT の更新で変わった可能性): ${from}`,
    );
  }
}
if (changed) {
  // pnpm のストアとファイルを共有している場合に備え、いったん消してから書き込む
  rmSync(file);
  writeFileSync(file, source);
}
