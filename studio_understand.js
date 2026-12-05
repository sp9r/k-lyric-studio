// "理解" screen of the review studio: which words and grammar patterns to learn first to follow
// the collected videos and songs. Analysis lives in lib/understand.js; this file only draws it.
(function () {
  const U = window.KLyricUnderstand;
  const PLUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`;
  const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  const SPEAK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
  const ADD_STEP = 20;
  let api = {};
  let grammarCache = { ref: null, rows: [] };
  let grammarLimit = 12;
  let current = { ranked: null, store: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function pct(v) {
    return v >= 10 ? `${Math.round(v)}%` : `${v.toFixed(1)}%`;
  }

  function grammarRows(store) {
    if (grammarCache.ref !== store) grammarCache = { ref: store, rows: U.rankGrammar(store, { examples: 2 }) };
    return grammarCache.rows;
  }

  function renderCoverage(ranked, sum) {
    const wrap = document.getElementById("ud-coverage");
    wrap.innerHTML = "";
    if (!ranked.wordCount) {
      wrap.innerHTML = `<div class="kls-word-empty">まだ動画からの記録がありません。YouTube（字幕ON）または YouTube Music で韓国語の動画・曲を扱うと、ここに溜まります。</div>`;
      return;
    }
    for (const m of sum.milestones) {
      const row = document.createElement("div");
      row.className = "kls-ud-row";
      row.innerHTML = `
        <span class="kls-ud-n">${m.all ? "全" : "上位"}${m.n}語</span>
        <span class="kls-freq-track kls-ud-track"><span class="kls-freq-fill" style="width:${Math.max(2, Math.round(m.pct))}%"></span></span>
        <span class="kls-ud-pct">${pct(m.pct)}</span>`;
      wrap.appendChild(row);
    }
  }

  function renderReach(ranked, sum) {
    const el = document.getElementById("ud-reach");
    if (!ranked.wordCount) {
      el.textContent = "";
      return;
    }
    const parts = sum.reach.filter((r) => r.n).map((r) => `${r.target}%に ${r.n}語`);
    el.textContent = `集めた字幕の単語（のべ ${ranked.total.toLocaleString("ja-JP")}回）のうち、分かる割合が ${parts.join("・")} で届きます。` +
      (sum.savedPct > 0 ? ` 覚えるリスト登録済みの単語で、いま約${pct(sum.savedPct)}をカバーしています。` : "");
  }

  function renderGrammar(store) {
    const listEl = document.getElementById("ud-grammar");
    const kind = document.getElementById("ud-grammar-kind").value;
    const all = grammarRows(store);
    const rows = kind === "all" ? all : all.filter((r) => r.kind === kind);
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    listEl.innerHTML = "";
    if (!rows.length) {
      listEl.innerHTML = `<div class="kls-word-empty">解析できた語尾・助詞がまだありません。</div>`;
    }
    for (const r of rows.slice(0, grammarLimit)) {
      const row = document.createElement("div");
      row.className = "kls-word-item";
      const ex = (r.examples || []).map((o) => api.exampleHtml(o, r.words)).join("");
      row.innerHTML = `
        <div style="display:grid;gap:5px;flex:1;min-width:220px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:15px;" lang="ko">${esc(r.label)}</strong>
            <span class="kls-badge${r.kind === "particle" ? "" : " is-accent"}">${r.kind === "particle" ? "助詞" : "語尾"}</span>
            <span class="kls-freq-meter" title="動画と時間で数えた出現箇所">
              <span class="kls-freq-track"><span class="kls-freq-fill" style="width:${Math.max(6, Math.round((r.count / maxCount) * 100))}%"></span></span>
              <span>${r.count}箇所 · ${r.videoCount}動画</span>
            </span>
          </div>
          <div>${esc(r.meaning)}</div>
          <div class="kls-muted">よく出る語：<span lang="ko">${r.words.map(esc).join("・")}</span></div>
          ${ex ? `<ul class="kls-ex-list">${ex}</ul>` : ""}
        </div>`;
      listEl.appendChild(row);
    }
    const more = document.getElementById("ud-grammar-more");
    if (rows.length > grammarLimit) {
      more.classList.remove("kls-hidden");
      more.querySelector("span").textContent = `残り${rows.length - grammarLimit}件を表示`;
    } else {
      more.classList.add("kls-hidden");
    }
  }

  function renderWords(ranked) {
    const listEl = document.getElementById("ud-words");
    const showSaved = document.getElementById("ud-words-filter").value === "all";
    const limit = Number(document.getElementById("ud-words-limit").value) || 30;
    const rows = (showSaved ? ranked.rows : U.studyList(ranked)).slice(0, limit);
    listEl.innerHTML = "";
    if (!rows.length) {
      listEl.innerHTML = `<div class="kls-word-empty">${ranked.wordCount ? "未登録の単語はありません。" : "まだ動画からの記録がありません。"}</div>`;
      return;
    }
    for (const w of rows) {
      const row = document.createElement("div");
      row.className = "kls-word-item";
      const occs = w.entry.occurrences || [];
      row.innerHTML = `
        <div style="display:grid;gap:4px;flex:1;min-width:220px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="kls-badge">${w.rank}位</span>
            <strong style="font-size:15px;" lang="ko">${esc(w.key)}</strong>
            ${w.mastered ? `<span class="ui-status-dot is-success">習得済み</span>` : w.saved ? `<span class="ui-status-dot is-accent">学習中</span>` : ""}
            <span class="kls-muted">${w.totalCount}回 · ${w.videoCount}動画 · 累計 ${pct(w.coverage)}</span>
          </div>
          <div>${w.meaning ? esc(w.meaning) : `<span class="kls-muted">意味未登録</span>`}</div>
          ${api.examplesHtml(occs, 1)}
        </div>
        <div class="kls-seg">
          <button type="button" class="kls-btn" data-udspeak="${esc(w.key)}">${SPEAK}<span>発音</span></button>
          <button type="button" class="kls-btn${w.saved ? " is-active" : ""}" data-udadd="${esc(w.key)}" ${w.saved ? "disabled" : ""}>${w.saved ? CHECK : PLUS}<span>${w.saved ? "登録済み" : "追加"}</span></button>
        </div>`;
      row.querySelector("[data-udspeak]").onclick = () => api.speak(w.key);
      const add = row.querySelector("[data-udadd]");
      if (!w.saved) add.onclick = () => api.addWords([w]);
      listEl.appendChild(row);
    }
  }

  function render(store, savedCards, message) {
    if (!U) return;
    const ranked = U.rankVocabulary(store, savedCards);
    const sum = U.coverageSummary(ranked);
    current = { ranked, store };
    document.getElementById("ud-summary").textContent = ranked.wordCount
      ? `記録した ${ranked.videoCount}本の動画・曲から、覚える効果が高い順に並べています。教科書の文法ではなく、実際に出てきたものだけです。`
      : "まだ動画からの記録がありません。";
    document.getElementById("ud-status").textContent = message || "";
    const next = U.studyList(ranked, ADD_STEP);
    const btn = document.getElementById("btn-ud-add");
    btn.disabled = !next.length;
    btn.querySelector("span").textContent = next.length ? `次の${next.length}語を覚えるリストへ追加` : "追加できる単語がありません";
    renderReach(ranked, sum);
    renderCoverage(ranked, sum);
    renderGrammar(store);
    renderWords(ranked);
  }

  // opts: { exampleHtml(o, words), examplesHtml(occs, n), speak(text), addWords(rows), rerender() }
  function init(opts) {
    api = opts;
    document.getElementById("btn-ud-add").onclick = () => {
      if (current.ranked) api.addWords(U.studyList(current.ranked, ADD_STEP));
    };
    document.getElementById("ud-grammar-kind").onchange = () => {
      grammarLimit = 12;
      if (current.store) renderGrammar(current.store);
    };
    document.getElementById("ud-grammar-more").onclick = () => {
      grammarLimit += 12;
      if (current.store) renderGrammar(current.store);
    };
    document.getElementById("ud-words-filter").onchange = () => current.ranked && renderWords(current.ranked);
    document.getElementById("ud-words-limit").onchange = () => current.ranked && renderWords(current.ranked);
  }

  window.KLSStudioUnderstand = { init, render, ADD_STEP };
})();
