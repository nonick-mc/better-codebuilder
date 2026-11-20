// pxt staticpkg の出力から、このアプリで使わないものを取り除く。
// docs/ や docfiles/ には Microsoft・MakeCode のロゴ画像が含まれるため、配布物に入れない。
import { rmSync } from "node:fs";

const dir = new URL("../targets/editor/built/packaged/", import.meta.url);
const unused = [
  "docs",
  "docfiles",
  "docs.html",
  "kiosk",
  "kiosk.html",
  "skillmap",
  "skillmap.html",
  "teachertool",
  "teachertool.html",
  "tutorialtool",
  "tutorialtool.html",
  "multiplayer",
  "multiplayer.html",
  "asseteditor.html",
  "rendertest.html",
  "runnertest.html",
];
for (const name of unused)
  rmSync(new URL(name, dir), { recursive: true, force: true });
