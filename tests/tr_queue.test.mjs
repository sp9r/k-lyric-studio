// Untranslated-word queue: pure helpers (lib/tr_queue.js) and the background job (background.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import vm from "vm";
import path from "path";
import { createRequire } from "node:module";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const TrQ = require("../lib/tr_queue.js");
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("isUsableTranslation rejects empty, identical and Korean translations", () => {
  assert.equal(TrQ.isUsableTranslation("걍", "걍"), false);
  assert.equal(TrQ.isUsableTranslation("걍", ""), false);
  assert.equal(TrQ.isUsableTranslation("걍", "  "), false);
  assert.equal(TrQ.isUsableTranslation("가게", "가게 (카페)"), false);
  assert.equal(TrQ.isUsableTranslation("가게", "店"), true);
  assert.equal(TrQ.isUsableTranslation("hello", "こんにちは"), true);
});

test("lemmaFallback strips particles, plural and endings", () => {
  const tr = { 가게: "店", 친구: "友達", 사랑하다: "愛する", 먹다: "食べる" };
  const lookup = (k) => tr[k] || "";
  const a = TrQ.lemmaFallback("가게가", lookup);
  assert.equal(a.stem, "가게");
  assert.equal(a.meaning, "店");
  assert.equal(a.suffix, "-가");
  assert.equal(a.estimated, true);
  assert.ok(a.suffixMeaning.includes("が"));
  assert.equal(TrQ.lemmaFallback("친구들", lookup).stem, "친구");
  assert.equal(TrQ.lemmaFallback("친구들이", lookup).stem, "친구");
  assert.equal(TrQ.lemmaFallback("친구들이", lookup).meaning, "友達");
  const v = TrQ.lemmaFallback("사랑하잖아", lookup);
  assert.equal(v.stem, "사랑하다");
  assert.equal(v.meaning, "愛する");
  assert.equal(TrQ.lemmaFallback("먹으니까", lookup).stem, "먹다");
  assert.equal(TrQ.lemmaFallback("모르는단어", lookup), null);
  assert.equal(TrQ.lemmaFallback("가게가", () => ""), null);
});

test("lemmaFallback prefers the longest particle", () => {
  const lookup = (k) => ({ 학교: "学校", 학: "学" })[k] || "";
  assert.equal(TrQ.lemmaFallback("학교에서", lookup).suffix, "-에서");
});

test("pickUntranslated returns untranslated Hangul words by count and pushes guessable ones back", () => {
  const words = {
    가게가: { totalCount: 50 },
    가게: { totalCount: 5 },
    새단어: { totalCount: 30 },
    다른말: { totalCount: 10 },
    hello: { totalCount: 999 },
    "?": { totalCount: 999 },
    걍: { totalCount: 20 },
    번역됨: { totalCount: 100 }
  };
  const has = (k) => k === "번역됨" || k === "가게";
  assert.deepEqual(TrQ.pickUntranslated(words, has, 10), ["가게가", "새단어", "걍", "다른말"]);
  const lookup = (k) => (k === "가게" ? "店" : "");
  assert.deepEqual(TrQ.pickUntranslated(words, has, 10, lookup), ["새단어", "걍", "다른말", "가게가"]);
  assert.deepEqual(TrQ.pickUntranslated(words, has, 2, lookup), ["새단어", "걍"]);
  assert.deepEqual(TrQ.pickUntranslated(words, has, 0), []);
});

// Fake translation without Hangul (a real one is Japanese, and Korean left in it makes it unusable).
const fakeJa = (l) => "訳" + [...l].map((c) => c.charCodeAt(0).toString(16)).join("");

// ---- background job -------------------------------------------------------------------
function makeEnv(initial = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  const calls = [];
  const alarms = [];
  const env = { store, calls, alarms };
  const chrome = {
    runtime: {
      getManifest: () => ({ version: "test" }),
      getURL: () => "chrome-extension://x/",
      onMessage: { addListener: (f) => (env.listener = f) },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    },
    alarms: {
      get: (_n, cb) => cb(undefined),
      create: (name, info) => alarms.push({ name, info }),
      onAlarm: { addListener: (f) => (env.onAlarm = f) }
    },
    storage: {
      local: {
        get(keys, cb) {
          const o = {};
          for (const k of keys) if (k in store) o[k] = JSON.parse(JSON.stringify(store[k]));
          cb(o);
        },
        set(o, cb) {
          Object.assign(store, JSON.parse(JSON.stringify(o)));
          if (cb) cb();
        },
        remove() {}
      }
    }
  };
  const ctx = {
    console, setTimeout, clearTimeout, URL, Date, Promise, Map, Set, Error, encodeURIComponent, Infinity, chrome,
    fetch: async (_url, opt) => {
      const q = decodeURIComponent(opt.body.split("q=")[1]);
      calls.push(q);
      // Korean slang the service cannot translate comes back unchanged.
      const lines = q.split("\n").map((l) => (l === "걍" ? l : fakeJa(l)));
      return { ok: true, status: 200, type: "basic", json: async () => [[[lines.join("\n"), q]]] };
    }
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, "background.js"), "utf8"), ctx);
  env.run = () => ctx.runTrQueueOnce();
  env.send = (msg) => new Promise((r) => env.listener(msg, {}, r));
  return env;
}

function wordsLog(n) {
  const words = {};
  for (let i = 0; i < n; i++) words["단어" + String.fromCharCode(0xac00 + i)] = { totalCount: 1000 - i };
  return { words, videos: {} };
}

test("queue registers a 3-minute alarm", () => {
  const e = makeEnv();
  assert.equal(e.alarms.length, 1);
  assert.equal(e.alarms[0].info.periodInMinutes, 3);
});

test("queue translates at most 40 untranslated words, most frequent first, and stores only usable ones", async () => {
  const log = wordsLog(60);
  log.words["걍"] = { totalCount: 5000 };
  log.words["번역됨"] = { totalCount: 9000, meaning: "訳済み" };
  const e = makeEnv({ vocabLog: log, "tr:단어가": "既にある" });
  const r = await e.run();
  assert.equal(r.ran, true);
  const sent = e.calls.join("\n").split("\n");
  assert.equal(sent.length, 40);
  assert.equal(sent[0], "걍");
  assert.ok(!sent.includes("번역됨"));
  assert.ok(!sent.includes("단어가"), "words with a stored translation are not sent again");
  await new Promise((res) => setTimeout(res, 1000));
  assert.equal(e.store["tr:걍"], undefined, "an unchanged translation is not stored");
  assert.equal(e.store["tr:단어각"], fakeJa("단어각"));
  assert.deepEqual(Object.keys(e.store.vocabLog.words).length, 62);
  assert.equal(e.store.trQueueStats.translated, 39);
  assert.ok(e.store.trQueueStats.lastRunAt > 0);
  assert.ok(e.store.trQueueSkip["걍"]);
  // The next run does not send 걍 again.
  const before = e.calls.length;
  await e.run();
  assert.ok(!e.calls.slice(before).join("\n").split("\n").includes("걍"));
});

test("queue does nothing when the setting is off", async () => {
  const e = makeEnv({ vocabLog: wordsLog(5), settings: { autoTranslateVocab: false } });
  assert.equal((await e.run()).skipped, "off");
  assert.equal(e.calls.length, 0);
});

test("queue does nothing while Google's block is active", async () => {
  const e = makeEnv({ vocabLog: wordsLog(5), trBlock: { until: Date.now() + 600000, ms: 1800000 } });
  assert.equal((await e.run()).skipped, "blocked");
  assert.equal(e.calls.length, 0);
});

test("queue skips its turn right after a normal translation request", async () => {
  const e = makeEnv({ vocabLog: wordsLog(5) });
  await e.send({ type: "kls:translate", lines: ["가"] });
  const before = e.calls.length;
  assert.equal((await e.run()).skipped, "recent");
  assert.equal(e.calls.length, before);
});

test("lemmaFallback: particle is not attached to a verb stem; -는 after a verb is adnominal", () => {
  const dict = { "있다": "ある、いる", "가게": "店" };
  const lookup = (k) => dict[k] || "";
  const a = TrQ.lemmaFallback("있는", lookup);
  assert.equal(a.stem, "있다");
  assert.match(a.suffixMeaning, /連体形/);
  const b = TrQ.lemmaFallback("가게가", lookup);
  assert.equal(b.stem, "가게");
  assert.equal(TrQ.lemmaFallback("있가", lookup), null);
});
