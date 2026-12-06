// 学習アプリ(K-Lyric Learn)の同期サーバーへ単語帳を送るための部品。通信以外は保存領域に触らない。
// 送る中身: 単語帳(vocabLog)、保存済みカード(savedCards)。訳が空の語には、保存済みの訳("tr:"キーとglossCache)を入れて送る。
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.KLyricLearnSync = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  const HANGUL_RE = /[가-힣]/;

  // 設定のURLを「末尾が/の学習アプリの場所」にそろえる。http(s)以外・空はnull。
  function normalizeBase(url) {
    const s = String(url || "").trim();
    if (!/^https?:\/\//i.test(s)) return null;
    try {
      const u = new URL(s);
      u.hash = "";
      u.search = "";
      let p = u.pathname.replace(/\/index\.html$/, "");
      if (!p.endsWith("/")) p += "/";
      u.pathname = p;
      return u.toString();
    } catch (_) {
      return null;
    }
  }

  function usable(src, tr) {
    const t = String(tr || "").trim();
    return Boolean(t) && t !== String(src || "").trim() && !HANGUL_RE.test(t);
  }

  // all: chrome.storage.local.get(null) の結果。戻り: { payload, counts }
  function buildPayload(all) {
    const src = (all && all.vocabLog) || { version: 1, videos: {}, words: {} };
    const gloss = (all && all.glossCache) || {};
    const words = {};
    let filled = 0;
    for (const [key, w] of Object.entries(src.words || {})) {
      if (w && !w.meaning) {
        const tr = (all && all["tr:" + key]) || (typeof gloss[key] === "string" ? gloss[key] : gloss[key] && gloss[key].meaning) || "";
        if (usable(key, tr)) {
          words[key] = { ...w, meaning: String(tr).trim() };
          filled += 1;
          continue;
        }
      }
      words[key] = w;
    }
    const savedCards = Object.values((all && all.savedCards) || {}).filter((c) => c && typeof c.surface === "string");
    const vocabLog = { version: src.version || 1, videos: src.videos || {}, words };
    const withMeaning = Object.values(words).filter((w) => w && w.meaning).length;
    return {
      payload: { app: "k-lyric-studio", format: 1, exportedAt: new Date().toISOString(), vocabLog, savedCards },
      counts: { words: Object.keys(words).length, videos: Object.keys(vocabLog.videos).length, savedCards: savedCards.length, filled, withMeaning }
    };
  }

  async function gzipBody(text) {
    if (typeof CompressionStream === "undefined" || typeof Blob === "undefined") return null;
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Response(stream).blob();
  }

  // サーバーへ送る。大きい(数十MB)ので、使える環境ではgzipで送る。戻り: サーバーの単語帳情報
  async function send(base, payload, counts, opts = {}) {
    const f = opts.fetchImpl || fetch.bind(globalThis);
    const text = JSON.stringify(payload);
    const gz = opts.gzip === false ? null : await gzipBody(text);
    const headers = { "Content-Type": "application/json" };
    if (gz) headers["Content-Encoding"] = "gzip";
    const q = `?words=${counts.words}&videos=${counts.videos}`;
    const res = await f(base + "api/vocab" + q, { method: "POST", headers, body: gz || text });
    if (!res.ok) throw new Error(`サーバーが ${res.status} を返しました`);
    return res.json();
  }

  return { normalizeBase, buildPayload, send, usable };
});
