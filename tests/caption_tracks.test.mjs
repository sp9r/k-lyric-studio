import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const Tracks = require("../lib/caption_tracks.js");

const koAuto = { languageCode: "ko", kind: "asr", vssId: "a.ko" };
const koManual = { languageCode: "ko", kind: "", vssId: ".ko" };
const jaAuto = { languageCode: "ja", kind: "asr" };
const jaManual = { languageCode: "ja" };

test("auto-generated Korean captions are not used", () => {
  assert.equal(Tracks.pickKorean([koAuto]), undefined);
  assert.equal(Tracks.pickKorean([koAuto, jaManual]), undefined);
  assert.equal(Tracks.pickKorean([{ languageCode: "ko", vss_id: "a.ko" }]), undefined);
  assert.equal(Tracks.onlyAutoKorean([koAuto, jaManual]), true);
});

test("uploaded Korean captions are used even when an auto track comes first", () => {
  assert.equal(Tracks.pickKorean([koAuto, koManual]), koManual);
  assert.equal(Tracks.pickKorean([{ languageCode: "ko-KR" }]).languageCode, "ko-KR");
  assert.equal(Tracks.onlyAutoKorean([koAuto, koManual]), false);
});

test("no Korean track, empty and missing lists", () => {
  for (const t of [[], null, undefined, [jaManual]]) {
    assert.equal(Tracks.pickKorean(t), undefined);
    assert.equal(Tracks.onlyAutoKorean(t), false);
  }
});

test("Japanese prefers uploaded captions and still accepts auto ones", () => {
  assert.equal(Tracks.pickJapanese([jaAuto, jaManual]), jaManual);
  assert.equal(Tracks.pickJapanese([jaAuto]), jaAuto);
  assert.equal(Tracks.pickJapanese([koManual]), undefined);
});

test("both content script worlds load the helper before the code that uses it", () => {
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  for (const [script, user] of [[0, "page_hook.js"], [1, "content.js"]]) {
    const js = manifest.content_scripts[script].js;
    assert.ok(js.indexOf("lib/caption_tracks.js") >= 0 && js.indexOf("lib/caption_tracks.js") < js.indexOf(user));
  }
});
