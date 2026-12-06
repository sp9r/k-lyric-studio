import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const LS = require("../lib/learn_sync.js");

test("同期URLの正規化", () => {
  assert.equal(LS.normalizeBase("https://raspberrypi.tail026ab1.ts.net/klearn"), "https://raspberrypi.tail026ab1.ts.net/klearn/");
  assert.equal(LS.normalizeBase("  "), null);
  assert.equal(LS.normalizeBase("javascript:alert(1)"), null);
});

test("訳が空の語にtr:とglossCacheの訳を入れ、使えない訳は入れない", () => {
  const all = {
    vocabLog: { version: 1, videos: { v: { title: "t" } }, words: {
      가게: { key: "가게", meaning: "", totalCount: 3 },
      친구: { key: "친구", meaning: "友達" },
      걍: { key: "걍", meaning: "" },
      사랑: { key: "사랑", meaning: "" },
      없음: { key: "없음", meaning: "" }
    } },
    "tr:가게": "店",
    "tr:걍": "걍",
    glossCache: { 사랑: "愛" },
    savedCards: { 가게: { surface: "가게", reps: 2 }, bad: 5 }
  };
  const { payload, counts } = LS.buildPayload(all);
  assert.equal(payload.vocabLog.words["가게"].meaning, "店");
  assert.equal(payload.vocabLog.words["친구"].meaning, "友達");
  assert.equal(payload.vocabLog.words["걍"].meaning, "");
  assert.equal(payload.vocabLog.words["사랑"].meaning, "愛");
  assert.equal(all.vocabLog.words["가게"].meaning, "", "元データは書き換えない");
  assert.deepEqual([counts.words, counts.videos, counts.savedCards, counts.filled, counts.withMeaning], [5, 1, 1, 2, 3]);
  assert.equal(payload.savedCards.length, 1);
});

test("送信: URL・件数・ヘッダ。失敗は例外", async () => {
  let seen;
  const f = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ rev: 3 }) }; };
  const r = await LS.send("https://h/klearn/", { a: 1 }, { words: 5, videos: 1 }, { fetchImpl: f, gzip: false });
  assert.equal(r.rev, 3);
  assert.equal(seen.url, "https://h/klearn/api/vocab?words=5&videos=1");
  assert.equal(seen.init.headers["Content-Type"], "application/json");
  assert.equal(seen.init.body, '{"a":1}');
  await assert.rejects(LS.send("https://h/", {}, { words: 0, videos: 0 }, { fetchImpl: async () => ({ ok: false, status: 502 }), gzip: false }), /502/);
});
