// Pure helpers for the "translate untranslated words later" queue: which words to send, how to
// guess a meaning from a stem when there is no translation yet, and which translations to keep.
// No storage or network access here; background.js and studio.js do the I/O.
(function (root, factory) {
  const dictApi =
    typeof module === "object" && module.exports
      ? require("./dictionary.js")
      : root.KLyricDict;
  const api = factory(dictApi);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.KLyricTrQueue = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function (Dict) {
  const HANGUL_RE = /[가-힣]/;
  const PLURAL = { suffix: "들", meaning: "〜たち（複数）" };

  const byLength = (list) => list.slice().sort((a, b) => b.suffix.length - a.suffix.length);
  const PARTICLES = byLength((Dict && Dict.PARTICLES) || []);
  const ENDINGS = byLength((Dict && Dict.ENDINGS) || []);

  function hasHangul(s) {
    return HANGUL_RE.test(String(s || ""));
  }

  // A translation is only worth keeping when it is not empty, not the source itself and not
  // still Korean (Google returns the input for slang it does not know).
  function isUsableTranslation(src, tr) {
    const t = String(tr || "").trim();
    if (!t) return false;
    if (t === String(src || "").trim()) return false;
    if (hasHangul(t)) return false;
    return true;
  }

  // Every stem a word could have after removing a particle, the plural -들 or a verb ending.
  // Each item: { stem, suffix, suffixMeaning, kind }. Particles are tried longest first.
  function stemCandidates(word) {
    const w = String(word || "").trim();
    const out = [];
    if (!w) return out;
    const seen = new Set();
    const add = (stem, suffix, suffixMeaning, kind) => {
      if (!stem || stem === w || !hasHangul(stem)) return;
      const k = kind + "|" + stem + "|" + suffix;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ stem, suffix, suffixMeaning, kind });
    };
    for (const p of PARTICLES) {
      if (w.length > p.suffix.length && w.endsWith(p.suffix)) {
        const stem = w.slice(0, w.length - p.suffix.length);
        add(stem, "-" + p.suffix, p.meaning, "particle");
        // plural + particle, e.g. 친구들이 -> 친구들 -> 친구
        if (stem.length > 1 && stem.endsWith(PLURAL.suffix)) {
          add(stem.slice(0, -1), "-들" + p.suffix, PLURAL.meaning + " + " + p.meaning, "plural");
        }
      }
    }
    if (w.length > 1 && w.endsWith(PLURAL.suffix)) {
      add(w.slice(0, -1), "-" + PLURAL.suffix, PLURAL.meaning, "plural");
    }
    for (const e of ENDINGS) {
      if (w.length > e.suffix.length && w.endsWith(e.suffix)) {
        add(w.slice(0, w.length - e.suffix.length), e.label || "-" + e.suffix, e.meaning, "ending");
      }
    }
    return out;
  }

  // Guess a meaning of an untranslated word from its stem. lookup(key) returns a translation or "".
  const ADNOMINAL = {
    "-는": "連体形（〜する〜・〜している〜）",
    "-은": "連体形（〜な〜・〜した〜）"
  };

  function lemmaFallback(word, lookup) {
    if (typeof lookup !== "function") return null;
    for (const c of stemCandidates(word)) {
      const hit = lookup(c.stem);
      if (hit) {
        return { stem: c.stem, meaning: String(hit), suffix: c.suffix, suffixMeaning: c.suffixMeaning, estimated: true };
      }
      // A particle never follows a verb stem, so "stem + 다" is tried only for endings, and for
      // -는/-은, which after a verb or adjective stem are the adnominal ending (있는 = 있다 + -는).
      const verb = lookup(c.stem + "다");
      if (!verb) continue;
      if (c.kind === "ending") {
        return { stem: c.stem + "다", meaning: String(verb), suffix: c.suffix, suffixMeaning: c.suffixMeaning, estimated: true };
      }
      if (c.kind === "particle" && ADNOMINAL[c.suffix]) {
        return { stem: c.stem + "다", meaning: String(verb), suffix: c.suffix, suffixMeaning: ADNOMINAL[c.suffix], estimated: true };
      }
    }
    return null;
  }

  // Untranslated Korean words, most frequent first. Words whose meaning can be guessed from a
  // stem (when lookup is given) go after the others. words = vocabLog.words.
  function pickUntranslated(words, hasTranslation, limit, lookup) {
    const max = Math.max(0, Number(limit) || 0);
    const rows = [];
    for (const [key, w] of Object.entries(words || {})) {
      if (!hasHangul(key)) continue;
      if (typeof hasTranslation === "function" && hasTranslation(key)) continue;
      rows.push({ key, count: Number(w && w.totalCount) || 0 });
    }
    rows.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    if (typeof lookup !== "function") return rows.slice(0, max).map((r) => r.key);
    const first = [];
    const later = [];
    for (const r of rows) {
      (lemmaFallback(r.key, lookup) ? later : first).push(r.key);
    }
    return first.concat(later).slice(0, max);
  }

  return { isUsableTranslation, stemCandidates, lemmaFallback, pickUntranslated, hasHangul };
});
