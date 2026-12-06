// Translation throttle in background.js: batching, split-on-mismatch and pause on Google's block.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import vm from "vm";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeEnv(fetchImpl, initial = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  const calls = [];
  const env = { store, calls };
  const chrome = {
    runtime: {
      getManifest: () => ({ version: "test" }),
      getURL: () => "chrome-extension://x/",
      onMessage: { addListener: (f) => (env.listener = f) },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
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
        }
      }
    }
  };
  const ctx = {
    console, setTimeout, clearTimeout, URL, Date, Promise, Map, Set, Error, encodeURIComponent, chrome,
    fetch: async (_url, opt) => {
      const q = decodeURIComponent(opt.body.split("q=")[1]);
      calls.push(q);
      return fetchImpl(q);
    }
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.importScripts = (f) => vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx);
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(dir, "background.js"), "utf8"), ctx);
  env.send = (msg) => new Promise((r) => env.listener(msg, {}, r));
  return env;
}

const okResp = (q) => ({ ok: true, status: 200, type: "basic", json: async () => [[[q.split("\n").map((l) => "訳:" + l).join("\n"), q]]] });

test("lines are translated in one request", async () => {
  const e = makeEnv(async (q) => okResp(q));
  const r = await e.send({ type: "kls:translate", lines: ["가", "나", "다"] });
  assert.equal(r.ok, true);
  assert.deepEqual([...r.lines], ["訳:가", "訳:나", "訳:다"]);
  assert.equal(e.calls.length, 1);
});

test("merged line breaks split the group in halves, not one request per line", async () => {
  const e = makeEnv(async (q) =>
    q.includes("나") && q.includes("\n") ? { ok: true, status: 200, type: "basic", json: async () => [[["合体", q]]] } : okResp(q)
  );
  const words = Array.from({ length: 300 }, (_, i) => "단어" + i);
  words[150] = "나";
  const r = await e.send({ type: "kls:translate", lines: words, ctx: { scope: "word" } });
  assert.equal(r.ok, true);
  assert.equal(r.lines.filter(Boolean).length, 300);
  assert.ok(e.calls.length <= 24, `requests: ${e.calls.length}`);
});

test("a redirect to google.com/sorry pauses translation and is logged once", async () => {
  const e = makeEnv(async () => ({ ok: false, status: 0, type: "opaqueredirect" }));
  const r1 = await e.send({ type: "kls:translate", lines: ["라", "마"], ctx: { scope: "line", videoId: "v" } });
  const r2 = await e.send({ type: "kls:translate", lines: ["바"], ctx: { scope: "line", videoId: "v" } });
  await new Promise((res) => setTimeout(res, 600));
  assert.equal(r1.error, "translate_blocked");
  assert.equal(r2.error, "translate_blocked");
  assert.equal(e.calls.length, 1);
  assert.ok(e.store.trBlock.until - Date.now() > 25 * 60 * 1000);
  assert.deepEqual(e.store.errorLog.map((x) => x.kind), ["translate_rate_limited"]);
});

test("text with a stored translation is never sent again, even after a restart", async () => {
  const e1 = makeEnv(async (q) => okResp(q));
  await e1.send({ type: "kls:translate", lines: ["가", "나"] });
  await new Promise((res) => setTimeout(res, 1000));
  assert.equal(e1.store["tr:가"], "訳:가");
  // A new worker (empty memory) with the same storage: only the new line is sent.
  const e2 = makeEnv(async (q) => okResp(q), e1.store);
  const r = await e2.send({ type: "kls:translate", lines: ["가", "나", "다"] });
  assert.deepEqual([...r.lines], ["訳:가", "訳:나", "訳:다"]);
  assert.deepEqual(e2.calls, ["다"]);
});

test("existing glosses and word-log meanings are reused without sending", async () => {
  const e = makeEnv(async (q) => okResp(q), {
    glossCache: { 정말: "本当に" },
    trCache: { "사랑해 너를": "愛してる君を" },
    vocabLog: { words: { 노래: { meaning: "歌" }, 하늘: {} } }
  });
  const r = await e.send({ type: "kls:translate", lines: ["정말", "노래", "사랑해 너를", "하늘"] });
  assert.deepEqual([...r.lines], ["本当に", "歌", "愛してる君を", "訳:하늘"]);
  assert.deepEqual(e.calls, ["하늘"]);
  assert.equal(e.store.trStoreVersion, 2);
});
