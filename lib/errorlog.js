// Error log: collects failures (translation, captions, lyrics matching, storage, uncaught
// exceptions) so they can be reviewed and fixed later. Entries with the same kind + video +
// target are merged and counted. Pure functions only; storage is handled by background.js.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.KLyricErrorLog = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  const MAX_ENTRIES = 500;
  const MAX_TARGET = 120;
  const MAX_DETAIL = 300;
  const MAX_TITLE = 80;

  // kind -> label shown in the UI, group used for the summary
  const KINDS = {
    translate_line_failed: { label: "行訳の失敗", group: "翻訳" },
    translate_line_empty: { label: "行訳が空", group: "翻訳" },
    translate_line_unchanged: { label: "行訳が原文のまま", group: "翻訳" },
    translate_word_failed: { label: "単語訳の失敗", group: "翻訳" },
    translate_word_empty: { label: "単語訳が空", group: "翻訳" },
    translate_word_unchanged: { label: "単語訳が原文のまま", group: "翻訳" },
    translate_rate_limited: { label: "翻訳の一時停止（Googleの利用制限）", group: "翻訳" },
    caption_not_found: { label: "字幕未検出", group: "字幕・歌詞" },
    lrclib_no_match: { label: "LRCLIB 不一致", group: "字幕・歌詞" },
    lrclib_suspect: { label: "LRCLIB 誤マッチ疑い", group: "字幕・歌詞" },
    lrclib_http: { label: "LRCLIB 通信失敗", group: "字幕・歌詞" },
    innertube_failed: { label: "InnerTube 取得失敗", group: "字幕・歌詞" },
    timedtext_failed: { label: "timedtext 取得失敗", group: "字幕・歌詞" },
    storage_write_failed: { label: "保存の失敗", group: "保存・動作" },
    script_exception: { label: "未捕捉の例外", group: "保存・動作" }
  };

  function kindInfo(kind) {
    return KINDS[kind] || { label: String(kind || "不明"), group: "その他" };
  }

  function clip(text, max) {
    const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  function normalizeLog(raw) {
    return Array.isArray(raw) ? raw.filter((e) => e && typeof e === "object" && e.kind) : [];
  }

  function keyOf(kind, videoId, target) {
    return `${kind}|${videoId || ""}|${target || ""}`;
  }

  // info: { kind, videoId, title, target, detail, site, version }
  function makeEntry(info, nowMs) {
    const now = Number(nowMs) || Date.now();
    const kind = String((info && info.kind) || "script_exception");
    const videoId = clip(info && info.videoId, 32);
    const target = clip(info && info.target, MAX_TARGET);
    return {
      key: keyOf(kind, videoId, target),
      kind,
      videoId,
      title: clip(info && info.title, MAX_TITLE),
      site: info && info.site === "music" ? "music" : "youtube",
      target,
      detail: clip(info && info.detail, MAX_DETAIL),
      version: String((info && info.version) || ""),
      firstAt: now,
      lastAt: now,
      count: 1
    };
  }

  // Merges entries into the list (same key => count++ and refreshed detail/time), then keeps
  // the newest MAX_ENTRIES by lastAt. Returns a new array.
  function addEntries(list, entries, nowMs) {
    const out = normalizeLog(list).slice();
    const index = new Map();
    out.forEach((e, i) => index.set(e.key || keyOf(e.kind, e.videoId, e.target), i));
    for (const raw of Array.isArray(entries) ? entries : []) {
      if (!raw || !raw.kind) continue;
      const e = raw.key && raw.firstAt ? raw : makeEntry(raw, nowMs);
      const at = index.get(e.key);
      if (at === undefined) {
        index.set(e.key, out.length);
        out.push(e);
      } else {
        const prev = out[at];
        out[at] = {
          ...prev,
          key: e.key,
          title: e.title || prev.title,
          detail: e.detail || prev.detail,
          version: e.version || prev.version,
          lastAt: Math.max(prev.lastAt || 0, e.lastAt || 0),
          count: (Number(prev.count) || 1) + (Number(e.count) || 1)
        };
      }
    }
    if (out.length <= MAX_ENTRIES) return out;
    return out
      .slice()
      .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
      .slice(0, MAX_ENTRIES);
  }

  function summarize(list) {
    const entries = normalizeLog(list);
    const byKind = {};
    let occurrences = 0;
    for (const e of entries) {
      const row = byKind[e.kind] || (byKind[e.kind] = { kind: e.kind, label: kindInfo(e.kind).label, group: kindInfo(e.kind).group, entries: 0, count: 0 });
      row.entries += 1;
      row.count += Number(e.count) || 1;
      occurrences += Number(e.count) || 1;
    }
    const kinds = Object.values(byKind).sort((a, b) => b.count - a.count);
    return { entries: entries.length, occurrences, kinds };
  }

  function sortEntries(list, order = "recent") {
    const arr = normalizeLog(list).slice();
    if (order === "count") arr.sort((a, b) => (b.count || 0) - (a.count || 0) || (b.lastAt || 0) - (a.lastAt || 0));
    else arr.sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    return arr;
  }

  function filterEntries(list, kind) {
    const arr = normalizeLog(list);
    return kind && kind !== "all" ? arr.filter((e) => e.kind === kind) : arr;
  }

  function iso(ms) {
    try {
      return new Date(ms).toISOString();
    } catch (_) {
      return "";
    }
  }

  // JSON written by the "export" button. Documented in the project notes so the log can be
  // read back later and the failures fixed.
  function exportPayload(list, version, nowMs) {
    const entries = sortEntries(list, "recent");
    return {
      app: "K-Lyric Studio",
      format: "kls-error-log/1",
      version: String(version || ""),
      exportedAt: iso(Number(nowMs) || Date.now()),
      summary: summarize(entries),
      entries: entries.map((e) => ({
        kind: e.kind,
        kindLabel: kindInfo(e.kind).label,
        count: e.count || 1,
        firstAt: iso(e.firstAt),
        lastAt: iso(e.lastAt),
        site: e.site,
        videoId: e.videoId,
        title: e.title,
        target: e.target,
        detail: e.detail,
        version: e.version
      }))
    };
  }

  // True when a translation came back unusable: empty, or identical to the source text.
  function translationProblem(source, translated) {
    const src = String(source || "").replace(/\s+/g, " ").trim();
    const tr = String(translated || "").replace(/\s+/g, " ").trim();
    if (!src) return "";
    if (!tr) return "empty";
    if (tr === src) return "unchanged";
    return "";
  }

  return {
    MAX_ENTRIES,
    KINDS,
    kindInfo,
    clip,
    normalizeLog,
    keyOf,
    makeEntry,
    addEntries,
    summarize,
    sortEntries,
    filterEntries,
    exportPayload,
    translationProblem
  };
});
