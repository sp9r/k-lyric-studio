importScripts("lib/errorlog.js", "lib/hangul.js", "lib/dictionary.js", "lib/tr_queue.js");

const lrcCache = new Map();
const trCache = new Map();
const CACHE_MAX = { lrc: 60, tr: 3000 };

function cacheSet(map, max, key, value) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
}

// ---- Error log -------------------------------------------------------------------------
// Failures from every tab arrive here and are merged into storage one batch at a time so
// parallel tabs never overwrite each other.
const ErrLog = self.KLyricErrorLog;
let errPending = [];
let errTimer = null;
let errChain = Promise.resolve();

function extVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch (_) {
    return "";
  }
}

function logError(info) {
  try {
    errPending.push(ErrLog.makeEntry({ version: extVersion(), ...info }));
    if (!errTimer) errTimer = setTimeout(flushErrors, 400);
  } catch (e) {
    console.warn("[K-Lyric] logError:", e && e.message);
  }
}

function flushErrors() {
  errTimer = null;
  const batch = errPending.splice(0);
  if (!batch.length) return;
  errChain = errChain
    .then(
      () =>
        new Promise((resolve) => {
          chrome.storage.local.get(["errorLog"], (cur) => {
            const next = ErrLog.addEntries(cur && cur.errorLog, batch);
            chrome.storage.local.set({ errorLog: next }, () => {
              if (chrome.runtime.lastError) console.warn("[K-Lyric] errorLog write:", chrome.runtime.lastError.message);
              resolve();
            });
          });
        })
    )
    .catch(() => {});
}
const TrQ = self.KLyricTrQueue;
const TR_ENDPOINT = "https://translate.googleapis.com/translate_a/single";

// The review studio embeds YouTube players inside an extension page. YouTube refuses embeds that
// carry no http(s) Referer (error 153), so requests for the embed frame made by this extension's own
// pages get a fixed Referer. Pages of other sites are not touched.
async function ensureEmbedRefererRule() {
  try {
    if (!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules) return;
    const host = new URL(chrome.runtime.getURL("")).hostname;
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [9001],
      addRules: [
        {
          id: 9001,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [{ header: "Referer", operation: "set", value: "https://github.com/sp9r/k-lyric-studio" }]
          },
          condition: {
            requestDomains: ["youtube-nocookie.com"],
            resourceTypes: ["sub_frame"],
            initiatorDomains: [host]
          }
        }
      ]
    });
  } catch (e) {
    console.warn("[K-Lyric] embed referer rule:", e && e.message);
  }
}
ensureEmbedRefererRule();
if (chrome.runtime && chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(ensureEmbedRefererRule);
if (chrome.runtime && chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(ensureEmbedRefererRule);

function hasHangul(s) {
  return /[\uAC00-\uD7A3]/.test(String(s || ""));
}

async function fetchLrclibLyrics(query, durationSec, artistHint, ctx) {
  const cleanQ = String(query || "").trim();
  if (!cleanQ) return { ok: false, error: "検索語が空です" };

  const normArtist = String(artistHint || "")
    .replace(/\s*-\s*Topic$/i, "")
    .trim()
    .toLowerCase();
  const cacheKey = `${cleanQ}|${Math.round(durationSec || 0)}|${normArtist}`;
  if (lrcCache.has(cacheKey)) {
    return lrcCache.get(cacheKey);
  }

  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(cleanQ)}`;
    const resp = await fetch(url, { headers: { Accept: "application/json" } });
    if (!resp.ok) {
      logError({ ...(ctx || {}), kind: "lrclib_http", target: cleanQ, detail: `LRCLIB HTTP ${resp.status}` });
      return { ok: false, error: `LRCLIB HTTP ${resp.status}` };
    }
    const list = await resp.json();
    if (!Array.isArray(list) || !list.length) {
      return { ok: false, error: "該当する同期歌詞が見つかりません" };
    }

    const targetDur = Number(durationSec) || 0;
    const scored = list
      .filter((item) => item && (item.syncedLyrics || item.plainLyrics))
      .map((item) => {
        let score = 0;
        if (item.syncedLyrics) score += 50;
        if (hasHangul(item.syncedLyrics || item.plainLyrics)) score += 40;
        const itemDur = Number(item.duration) || 0;
        if (itemDur > 0 && itemDur < 20 && (!targetDur || targetDur >= 40)) {
          score -= 100;
        } else if (targetDur >= 30 && itemDur > 0 && Math.abs(itemDur - targetDur) > 45) {
          score -= 80;
        } else if (targetDur && itemDur) {
          const diff = Math.abs(itemDur - targetDur);
          if (diff <= 5) score += 20;
          else if (diff <= 15) score += 10;
        }
        if (normArtist) {
          const itemArtist = String(item.artistName || "").toLowerCase();
          if (itemArtist && (itemArtist.includes(normArtist) || (normArtist.length >= 2 && normArtist.includes(itemArtist)))) {
            score += 15;
          }
        }
        const durDiff = targetDur && itemDur ? Math.abs(itemDur - targetDur) : 9999;
        return { item, score, durDiff };
      })
      .sort((a, b) => (b.score - a.score) || (a.durDiff - b.durDiff));

    if (!scored.length) {
      return { ok: false, error: "利用可能な歌詞データがありません" };
    }
    if (scored[0].score < 0) {
      return { ok: false, error: "条件に合う歌詞が見つかりません" };
    }

    const top = scored[0].item;
    const result = {
      ok: true,
      trackName: top.trackName || "",
      artistName: top.artistName || "",
      duration: top.duration || 0,
      syncedLyrics: top.syncedLyrics || "",
      plainLyrics: top.plainLyrics || ""
    };
    cacheSet(lrcCache, CACHE_MAX.lrc, cacheKey, result);
    return result;
  } catch (err) {
    logError({ ...(ctx || {}), kind: "lrclib_http", target: cleanQ, detail: String(err && err.message ? err.message : err) });
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

async function fetchCaptionJson3(baseUrl) {
  if (!baseUrl) return { ok: false, error: "URLが空です" };
  try {
    const u = new URL(baseUrl);
    u.searchParams.set("fmt", "json3");
    const resp = await fetch(u.toString());
    if (!resp.ok) return { ok: false, error: `Subtitle HTTP ${resp.status}` };
    const data = await resp.json();
    return { ok: true, json3: data };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

// ---- Translation throttle -----------------------------------------------------------------
// Google answers too many requests from one address with a redirect to google.com/sorry (a
// CAPTCHA page) or HTTP 429. fetch then failed with "Failed to fetch" (the redirect target is not
// in host_permissions) and every song kept sending more requests, which kept the block alive.
// Now: requests are spaced out, a block pauses all translation (30 min, doubling up to 6 h,
// reset by the first success), and the pause survives service-worker restarts.
const TR_MIN_GAP_MS = 350;
const TR_MAX_REQUESTS_PER_CALL = 24;
const TR_BLOCK_FIRST_MS = 30 * 60 * 1000;
const TR_BLOCK_MAX_MS = 6 * 60 * 60 * 1000;
let trQueue = Promise.resolve();
let trLastAt = 0;
let trBlock = null; // { until, ms } once loaded
let trBlockLoaded = null;

class TranslateBlockedError extends Error {
  constructor(until, reason) {
    super(`翻訳を一時停止中（Googleの利用制限: ${reason}）`);
    this.name = "TranslateBlockedError";
    this.until = until;
  }
}

function loadTrBlock() {
  if (!trBlockLoaded) {
    trBlockLoaded = new Promise((resolve) => {
      try {
        chrome.storage.local.get(["trBlock"], (s) => {
          const b = s && s.trBlock;
          trBlock = b && Number(b.until) ? { until: Number(b.until), ms: Number(b.ms) || TR_BLOCK_FIRST_MS } : { until: 0, ms: 0 };
          resolve(trBlock);
        });
      } catch (_) {
        trBlock = { until: 0, ms: 0 };
        resolve(trBlock);
      }
    });
  }
  return trBlockLoaded;
}

function setTrBlock(next) {
  trBlock = next;
  try {
    chrome.storage.local.set({ trBlock: next });
  } catch (_) {}
}

function noteTrBlocked(reason) {
  const ms = trBlock && trBlock.ms ? Math.min(TR_BLOCK_MAX_MS, trBlock.ms * 2) : TR_BLOCK_FIRST_MS;
  const until = Date.now() + ms;
  setTrBlock({ until, ms });
  logError({
    kind: "translate_rate_limited",
    target: "",
    videoId: "",
    detail: `${reason}。${new Date(until).toLocaleString("ja-JP")}まで翻訳を止める（${Math.round(ms / 60000)}分）`
  });
  return until;
}

// Stored translations: every line and word that was ever translated is kept under its own key
// ("tr:" + text) with no size limit, and Google is asked only for text that has no stored
// translation. Only the keys a request needs are read, so tabs and the worker stay light.
// (Before v1.8.4 words were capped at 6,000 in glossCache while the word log held ~30,000, so
// evicted words were sent again, and line translations were not stored at all.)
const TR_KEY_PREFIX = "tr:";
const TR_STORE_VERSION = 2;
let trMigrated = null;
let trPending = {};
let trPendingTimer = null;

function trKey(text) {
  return TR_KEY_PREFIX + text;
}

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (s) => resolve(s || {}));
    } catch (_) {
      resolve({});
    }
  });
}

function storageSetAsync(obj) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(obj, () => {
        if (chrome.runtime.lastError) logError({ kind: "storage_write_failed", target: "訳の保存", detail: chrome.runtime.lastError.message });
        resolve();
      });
    } catch (_) {
      resolve();
    }
  });
}

// One-time move of translations that already exist elsewhere into the per-key store:
// glossCache (word glosses), the v1.8.3 trCache object, and meanings in the word log.
function migrateTrStore() {
  if (!trMigrated) {
    trMigrated = (async () => {
      const s = await storageGet(["trStoreVersion", "glossCache", "trCache"]);
      if (Number(s.trStoreVersion) >= TR_STORE_VERSION) return;
      const add = {};
      const put = (text, value) => {
        const t = String(text || "").replace(/\s+/g, " ").trim();
        const v = String(value || "").trim();
        if (t && v) add[trKey(t)] = v;
      };
      for (const [k, v] of Object.entries(s.glossCache || {})) put(k, v);
      for (const [k, v] of Object.entries(s.trCache || {})) put(k, v);
      const vl = await storageGet(["vocabLog"]);
      const words = vl.vocabLog && vl.vocabLog.words ? vl.vocabLog.words : {};
      for (const [k, w] of Object.entries(words)) if (w && w.meaning) put(k, w.meaning);
      const existing = await storageGet(Object.keys(add));
      for (const k of Object.keys(existing)) delete add[k];
      if (Object.keys(add).length) await storageSetAsync(add);
      await storageSetAsync({ trStoreVersion: TR_STORE_VERSION });
      try {
        chrome.storage.local.remove(["trCache"]);
      } catch (_) {}
    })().catch((e) => console.warn("[K-Lyric] translation store migration:", e && e.message));
  }
  return trMigrated;
}

// Loads stored translations of the given texts into the in-memory cache.
async function lookupStored(texts) {
  await migrateTrStore();
  const need = [...new Set(texts.filter((t) => t && !trCache.has(t)))];
  if (!need.length) return;
  const found = await storageGet(need.map(trKey));
  for (const t of need) {
    const v = found[trKey(t)];
    if (v) cacheSet(trCache, CACHE_MAX.tr, t, v);
  }
}

function persistTranslations(pairs) {
  for (const [t, v] of pairs) if (t && v) trPending[trKey(t)] = v;
  if (trPendingTimer || !Object.keys(trPending).length) return;
  trPendingTimer = setTimeout(() => {
    trPendingTimer = null;
    const batch = trPending;
    trPending = {};
    storageSetAsync(batch);
  }, 800);
}

// One request at a time, at least TR_MIN_GAP_MS apart, across all tabs.
function gtxTranslate(text, sl = "ko", tl = "ja") {
  const run = trQueue.then(async () => {
    await loadTrBlock();
    if (trBlock.until > Date.now()) throw new TranslateBlockedError(trBlock.until, "停止期間中");
    const wait = trLastAt + TR_MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    trLastAt = Date.now();
    return gtxRequest(text, sl, tl);
  });
  trQueue = run.catch(() => {});
  return run;
}

async function gtxRequest(text, sl, tl) {
  const resp = await fetch(TR_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: `client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`,
    redirect: "manual"
  });
  if (resp.type === "opaqueredirect" || (resp.status >= 300 && resp.status < 400)) {
    throw new TranslateBlockedError(noteTrBlocked("google.com/sorry へのリダイレクト"), "リダイレクト");
  }
  if (resp.status === 429 || resp.status === 503) {
    throw new TranslateBlockedError(noteTrBlocked(`HTTP ${resp.status}`), `HTTP ${resp.status}`);
  }
  if (!resp.ok) throw new Error(`翻訳 HTTP ${resp.status}`);
  if (trBlock && trBlock.ms) setTrBlock({ until: 0, ms: 0 });
  const data = await resp.json();
  return (Array.isArray(data && data[0]) ? data[0] : [])
    .map((seg) => (seg && typeof seg[0] === "string" ? seg[0] : ""))
    .join("")
    .replace(/\n$/, "");
}

// Translates many lines with as few requests as possible; returns an array the same length.
// ctx = { videoId, title, site, scope: "line" | "word" } is only used for the error log.
async function translateLines(lines, ctx) {
  const src = (Array.isArray(lines) ? lines : []).map((l) => String(l || "").replace(/\s+/g, " ").trim());
  await lookupStored(src);
  await loadTrBlock();
  const out = src.map((l) => (trCache.has(l) ? trCache.get(l) : ""));
  if (trBlock.until > Date.now() && src.some((l) => l && !trCache.has(l))) {
    // Paused: answer from the cache only and do not log every line again.
    return { ok: false, lines: out, error: "translate_blocked", blockedUntil: trBlock.until };
  }
  const todo = src.map((l, i) => i).filter((i) => src[i] && !trCache.has(src[i]));
  const chunks = [];
  let cur = [];
  let len = 0;
  for (const i of todo) {
    if (cur.length && len + src[i].length > 1500) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(i);
    len += src[i].length + 1;
  }
  if (cur.length) chunks.push(cur);
  const isWord = Boolean(ctx && ctx.scope === "word");
  const base = {
    videoId: isWord ? "" : (ctx && ctx.videoId) || "",
    title: (ctx && ctx.title) || "",
    site: (ctx && ctx.site) || "youtube"
  };
  let error = "";
  let blockedUntil = 0;
  let budget = TR_MAX_REQUESTS_PER_CALL;
  // Translates a group of lines in one request. When Google merges line breaks the counts no
  // longer match; the group is then split in half and retried (not one request per line, which
  // sent up to 300 requests for one song and triggered Google's block).
  async function translateGroup(group) {
    if (!group.length) return;
    if (budget <= 0) throw new Error("1回の依頼で送れる翻訳要求の上限に達した");
    budget -= 1;
    const parts = (await gtxTranslate(group.map((i) => src[i]).join("\n"))).split("\n");
    if (parts.length === group.length) {
      group.forEach((i, k) => {
        const v = String(parts[k] || "").trim();
        out[i] = v;
        if (v) cacheSet(trCache, CACHE_MAX.tr, src[i], v);
      });
      return;
    }
    if (group.length === 1) {
      const v = parts.join(" ").trim();
      out[group[0]] = v;
      if (v) cacheSet(trCache, CACHE_MAX.tr, src[group[0]], v);
      return;
    }
    const mid = Math.ceil(group.length / 2);
    await translateGroup(group.slice(0, mid));
    await translateGroup(group.slice(mid));
  }
  try {
    for (const chunk of chunks) await translateGroup(chunk);
  } catch (err) {
    if (err && err.name === "TranslateBlockedError") blockedUntil = err.until;
    error = String(err && err.message ? err.message : err);
  }
  if (ctx && ctx.onlyUsable) {
    // Keep only translations worth storing (not empty, not the Korean source, not still Korean).
    for (const i of todo) {
      if (out[i] && !TrQ.isUsableTranslation(src[i], out[i])) {
        trCache.delete(src[i]);
        out[i] = "";
      }
    }
  }
  persistTranslations(todo.filter((i) => out[i]).map((i) => [src[i], out[i]]));
  if (blockedUntil) {
    // Already logged once as translate_rate_limited; the lines will be retried after the pause.
    return { ok: false, lines: out, error: "translate_blocked", blockedUntil };
  }
  // Report what could not be translated (capped so one bad request does not flood the log).
  let failed = 0;
  let bad = 0;
  for (const i of todo) {
    const problem = ErrLog.translationProblem(src[i], out[i]);
    if (!problem && out[i]) continue;
    if (error && !out[i]) {
      if (failed++ < 10) logError({ ...base, kind: isWord ? "translate_word_failed" : "translate_line_failed", target: src[i], detail: error });
    } else if (bad++ < 30) {
      const kind = `translate_${isWord ? "word" : "line"}_${problem || "empty"}`;
      logError({ ...base, kind, target: src[i], detail: problem === "unchanged" ? `訳: ${out[i]}` : "Google翻訳が空の結果を返した" });
    }
  }
  if (error) return { ok: false, lines: out, error };
  return { ok: true, lines: out };
}

// ---- Background queue for untranslated words ---------------------------------------------
// The word log records every word of every subtitle, but a translation is only fetched when a
// word is shown or the studio button is used, so most words stayed untranslated. This queue
// translates a few of the most frequent ones every few minutes through translateLines (same
// spacing, block detection and "tr:" storage). It only writes "tr:" keys; the studio copies
// them into the word log, so the 16 MB log is never written back from here.
const TR_QUEUE_ALARM = "kls-tr-queue";
const TR_QUEUE_PERIOD_MIN = 3;
const TR_QUEUE_BATCH = 40;
const TR_QUEUE_SCAN_MAX = 6000;
const TR_QUEUE_SCAN_CHUNK = 500;
const TR_QUEUE_SKIP_MAX = 3000;
const TR_QUEUE_IDLE_MS = 30 * 1000;
let lastTranslateRequestAt = 0;
let trQueueRunning = false;

async function runTrQueueOnce() {
  if (trQueueRunning) return { skipped: "running" };
  trQueueRunning = true;
  try {
    const cfg = await storageGet(["settings"]);
    if (cfg.settings && cfg.settings.autoTranslateVocab === false) return { skipped: "off" };
    await loadTrBlock();
    if (trBlock.until > Date.now()) return { skipped: "blocked" };
    if (Date.now() - lastTranslateRequestAt < TR_QUEUE_IDLE_MS) return { skipped: "recent" };
    await migrateTrStore();

    const st = await storageGet(["vocabLog", "trQueueSkip", "trQueueStats"]);
    const words = (st.vocabLog && st.vocabLog.words) || {};
    const skip = st.trQueueSkip && typeof st.trQueueSkip === "object" ? st.trQueueSkip : {};
    const prev = st.trQueueStats && typeof st.trQueueStats === "object" ? st.trQueueStats : {};
    const meaningOf = (k) => (words[k] && words[k].meaning) || "";
    const dictMeaning = (k) => (self.KLyricDict && self.KLyricDict.BASE_DICT[k] && self.KLyricDict.BASE_DICT[k].meaning) || "";
    const untranslatedTotal = TrQ.pickUntranslated(words, (k) => Boolean(meaningOf(k)), Infinity).length;
    const ranked = TrQ.pickUntranslated(words, (k) => Boolean(meaningOf(k)) || Boolean(skip[k]), TR_QUEUE_SCAN_MAX, (k) => meaningOf(k) || dictMeaning(k));

    // Words that already have a "tr:" translation (the studio copies those into the log later).
    const targets = [];
    let alreadyStored = 0;
    for (let i = 0; i < ranked.length && targets.length < TR_QUEUE_BATCH; i += TR_QUEUE_SCAN_CHUNK) {
      const chunk = ranked.slice(i, i + TR_QUEUE_SCAN_CHUNK);
      const found = await storageGet(chunk.map(trKey));
      for (const k of chunk) {
        if (found[trKey(k)]) alreadyStored += 1;
        else if (targets.length < TR_QUEUE_BATCH) targets.push(k);
      }
    }
    const stats = { translated: Number(prev.translated) || 0, lastRunAt: Date.now(), lastError: "", remainingEstimate: Math.max(0, untranslatedTotal - alreadyStored) };
    if (!targets.length) {
      stats.remainingEstimate = 0;
      await storageSetAsync({ trQueueStats: stats });
      return { skipped: "empty", stats };
    }

    const resp = await translateLines(targets, { scope: "word", onlyUsable: true });
    const lines = (resp && resp.lines) || [];
    let ok = 0;
    const failedNow = {};
    targets.forEach((k, i) => {
      if (lines[i]) ok += 1;
      else if (resp && resp.ok) failedNow[k] = Date.now();
    });
    stats.translated += ok;
    stats.remainingEstimate = Math.max(0, stats.remainingEstimate - ok);
    if (resp && !resp.ok) stats.lastError = resp.error || "error";
    const writes = { trQueueStats: stats };
    if (Object.keys(failedNow).length) {
      const merged = { ...skip, ...failedNow };
      const keys = Object.keys(merged);
      if (keys.length > TR_QUEUE_SKIP_MAX) {
        keys.sort((a, b) => merged[a] - merged[b]).slice(0, keys.length - TR_QUEUE_SKIP_MAX).forEach((k) => delete merged[k]);
      }
      writes.trQueueSkip = merged;
    }
    await storageSetAsync(writes);
    return { ran: true, requested: targets.length, translated: ok, stats };
  } catch (e) {
    try {
      const prevStats = (await storageGet(["trQueueStats"])).trQueueStats || {};
      await storageSetAsync({ trQueueStats: { ...prevStats, lastRunAt: Date.now(), lastError: String(e && e.message ? e.message : e) } });
    } catch (_) {}
    return { error: String(e && e.message ? e.message : e) };
  } finally {
    trQueueRunning = false;
  }
}

function setupTrQueueAlarm() {
  try {
    if (!chrome.alarms) return;
    chrome.alarms.get(TR_QUEUE_ALARM, (a) => {
      if (!a) chrome.alarms.create(TR_QUEUE_ALARM, { delayInMinutes: TR_QUEUE_PERIOD_MIN, periodInMinutes: TR_QUEUE_PERIOD_MIN });
    });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm && alarm.name === TR_QUEUE_ALARM) runTrQueueOnce();
    });
  } catch (e) {
    console.warn("[K-Lyric] translation queue alarm:", e && e.message);
  }
}
setupTrQueueAlarm();

async function callBridge(baseUrl, path, payload) {
  try {
    const endpoint = String(baseUrl || "http://127.0.0.1:8788").replace(/\/+$/, "") + path;
    const resp = await fetch(endpoint, {
      method: payload ? "POST" : "GET",
      headers: payload ? { "Content-Type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined
    });
    const data = await resp.json();
    return { ok: resp.ok, status: resp.status, data };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "kls:fetch-lrclib") {
    fetchLrclibLyrics(msg.query, msg.duration, msg.artist || "", msg.ctx).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:fetch-caption") {
    fetchCaptionJson3(msg.baseUrl).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:translate") {
    lastTranslateRequestAt = Date.now();
    translateLines(msg.lines, msg.ctx).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:log-error") {
    const list = Array.isArray(msg.entries) ? msg.entries : msg.entry ? [msg.entry] : [];
    list.slice(0, 20).forEach((e) => e && e.kind && logError(e));
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "kls:bridge-health") {
    callBridge(msg.bridgeUrl, "/api/health", null).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:bridge-explain") {
    callBridge(msg.bridgeUrl, "/api/explain", msg.payload).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:bridge-transcribe") {
    callBridge(msg.bridgeUrl, "/api/transcribe", msg.payload).then(sendResponse);
    return true;
  }

  if (msg.type === "kls:open-studio") {
    const tab = ["card", "cloze", "list", "freq", "study", "errors"].includes(msg.tab) ? `#${msg.tab}` : "";
    chrome.tabs.create({ url: chrome.runtime.getURL(`studio.html${tab}`) });
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === "kls:open-page") {
    const page = msg.page === "options" ? "options.html" : "studio.html";
    const hash = page === "studio.html" && ["card", "cloze", "list", "freq", "study", "errors"].includes(msg.tab) ? `#${msg.tab}` : "";
    chrome.tabs.create({ url: chrome.runtime.getURL(`${page}${hash}`) });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
