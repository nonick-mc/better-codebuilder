// MakeCode (PXT) の公式の日本語訳を取得して targets/editor/translations/ja.official.json に保存する。
// ネットワークが必要なので、ビルドの一部ではなく手動で実行する (保存した結果はコミットしておく)。
//   使い方: node scripts/fetch-translations.mjs
//
// 取得元は PXT のエディターが実行時に使っている API。公開された仕様のある API ではないため、変わる可能性がある。
// ブランド名 (MakeCode / Microsoft / Minecraft / Code Builder) を含む訳は、画面に出さない方針なので除く。
import { writeFileSync } from "node:fs";

const lang = "ja";
const url = `https://makecode.com/api/translations?lang=${lang}&filename=strings.json&approved=true`;
const brand = /makecode|microsoft|minecraft|code ?builder/i;

const res = await fetch(url);
if (!res.ok) throw new Error(`取得に失敗しました: HTTP ${res.status}`);
const all = await res.json();

const kept = {};
const dropped = [];
for (const [key, value] of Object.entries(all)) {
  if (typeof value !== "string" || !value.trim()) continue;
  if (brand.test(key) || brand.test(value)) dropped.push(key);
  else kept[key] = value;
}

const sorted = Object.fromEntries(
  Object.entries(kept).sort(([a], [b]) => a.localeCompare(b)),
);
writeFileSync(
  new URL("../targets/editor/translations/ja.official.json", import.meta.url),
  `${JSON.stringify(sorted, null, 2)}\n`,
);
console.log(
  `保存: ${Object.keys(sorted).length} 件 / ブランド名を含むため除外: ${dropped.length} 件`,
);
for (const key of dropped) console.log(`  除外: ${key}`);
