// "理解" analysis: which grammar patterns (endings, particles) and which words matter most for
// understanding the videos and songs that were actually collected. Pure functions over the
// vocab log; nothing here is textbook grammar, only what appeared in the collected lines.
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const vocabApi = isNode ? require("./vocab_log.js") : root.KLyricVocabLog;
  const dictApi = isNode ? require("./dictionary.js") : root.KLyricDict;
  const api = factory(vocabApi, dictApi);
  if (isNode) module.exports = api;
  root.KLyricUnderstand = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function (VocabLog, Dict) {
  const MILESTONES = [10, 20, 50, 100, 200, 300, 500, 1000, 2000, 5000];
  const REACH_TARGETS = [30, 40, 50, 60, 70];
  const GENERIC_ENDINGS = new Set(["活用形"]);
  const KEEP_PER_GROUP = 6;

  function kindOf(analysis) {
    return /助詞/.test(String(analysis.pos || "")) ? "particle" : "ending";
  }

  // Counts every grammar pattern that appears in the recorded occurrences. Each occurrence is
  // one spot (video + time) where a word was heard, so counts are "places", not raw tokens.
  // Returns rows sorted by count: { kind, label, meaning, count, guessCount (unsure matches, not in count), videoCount, wordCount,
  // words:[sample lemmas], examples:[occurrence with context, YouTube Music first] }.
  function rankGrammar(rawStore, opts = {}) {
    const store = VocabLog.normalizeStore(rawStore);
    const exLimit = Math.max(0, Number(opts.examples == null ? 3 : opts.examples));
    const groups = new Map();
    for (const [key, w] of Object.entries(store.words)) {
      const occs = Array.isArray(w.occurrences) ? w.occurrences : [];
      for (const raw of occs) {
        const surface = (raw && raw.surface) || w.surfaceSample;
        if (!surface) continue;
        const a = Dict.analyzeToken(surface);
        if (!a.endingLabel || GENERIC_ENDINGS.has(a.endingLabel)) continue;
        const kind = kindOf(a);
        const gk = `${kind}|${a.endingLabel}`;
        let g = groups.get(gk);
        if (!g) {
          g = { kind, label: a.endingLabel, meaning: a.endingMeaning || "", count: 0, guess: 0, vids: new Set(), words: new Map(), music: [], other: [] };
          groups.set(gk, g);
        }
        // Guesses on words missing from the dictionary (그리고, 아이고 ... look like -고) are only
        // counted separately so that the main count stays reliable.
        if (!a.matched) {
          g.guess += 1;
          continue;
        }
        g.count += 1;
        if (raw.videoId) g.vids.add(raw.videoId);
        g.words.set(key, (g.words.get(key) || 0) + 1);
        if (raw.context) {
          const vrec = store.videos[raw.videoId];
          const isMusic = raw.isMusic !== undefined ? Boolean(raw.isMusic) : Boolean(vrec && vrec.site === "music");
          const bucket = isMusic ? g.music : g.other;
          if (bucket.length < KEEP_PER_GROUP) bucket.push(raw);
        }
      }
    }
    const rows = [];
    for (const g of groups.values()) {
      if (!g.count) continue;
      const cands = g.music.concat(g.other).map((o) => VocabLog.hydrateOccurrence(o, store.videos));
      const examples = exLimit ? VocabLog.pickExamples(cands, exLimit).items : [];
      const words = Array.from(g.words.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map((e) => e[0]);
      rows.push({
        kind: g.kind,
        label: g.label,
        meaning: g.meaning,
        count: g.count,
        guessCount: g.guess,
        videoCount: g.vids.size,
        wordCount: g.words.size,
        words,
        examples
      });
    }
    rows.sort((a, b) => b.count - a.count || b.videoCount - a.videoCount);
    return rows;
  }

  function isSaved(savedCards, key, w) {
    const map = savedCards || {};
    return map[key] || map[(w && w.surfaceSample) || ""] || null;
  }

  // Words ranked by how often they were heard. coverage = cumulative share of all heard words
  // (by occurrence count) that the top N words account for.
  function rankVocabulary(rawStore, savedCards) {
    const store = VocabLog.normalizeStore(rawStore);
    const rows = Object.entries(store.words).map(([key, w]) => {
      const card = isSaved(savedCards, key, w);
      return {
        key,
        totalCount: Number(w.totalCount) || 0,
        videoCount: Number(w.videoCount) || 0,
        meaning: w.meaning || "",
        pos: w.pos || "",
        saved: Boolean(card),
        mastered: Boolean(card && card.mastered),
        entry: w
      };
    });
    rows.sort((a, b) => b.totalCount - a.totalCount || b.videoCount - a.videoCount || (a.key < b.key ? -1 : 1));
    const total = rows.reduce((s, r) => s + r.totalCount, 0) || 1;
    let cum = 0;
    rows.forEach((r, i) => {
      cum += r.totalCount;
      r.rank = i + 1;
      r.share = (r.totalCount / total) * 100;
      r.coverage = (cum / total) * 100;
    });
    return { rows, total, wordCount: rows.length, videoCount: Object.keys(store.videos).length };
  }

  function coverageSummary(ranked) {
    const rows = ranked.rows;
    const milestones = MILESTONES.filter((n) => n < rows.length).map((n) => ({ n, pct: rows[n - 1].coverage }));
    if (rows.length) milestones.push({ n: rows.length, pct: rows[rows.length - 1].coverage, all: true });
    const reach = REACH_TARGETS.map((target) => {
      const idx = rows.findIndex((r) => r.coverage >= target);
      return { target, n: idx < 0 ? null : idx + 1 };
    });
    let savedShare = 0;
    let masteredShare = 0;
    for (const r of rows) {
      if (r.mastered) masteredShare += r.share;
      if (r.saved) savedShare += r.share;
    }
    return { milestones, reach, savedPct: savedShare, masteredPct: masteredShare };
  }

  // The study list in order: words not yet in the learning list, optionally capped.
  function studyList(ranked, limit) {
    const list = ranked.rows.filter((r) => !r.saved);
    return Number.isFinite(limit) ? list.slice(0, Math.max(0, limit)) : list;
  }

  return { rankGrammar, rankVocabulary, coverageSummary, studyList, MILESTONES, REACH_TARGETS };
});
