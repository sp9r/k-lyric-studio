// "エラーログ" screen of the review studio: counts per kind, a filterable list, JSON export and
// clearing. Data comes from KLyricErrorLog (written by background.js into storage "errorLog").
(function () {
  const ErrLog = window.KLyricErrorLog;
  const view = { kind: "all", sort: "recent" };
  let current = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function fmtTime(ms) {
    const d = new Date(Number(ms) || 0);
    if (!Number.isFinite(d.getTime()) || !ms) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function videoUrl(e) {
    if (!e.videoId) return "";
    const host = e.site === "music" ? "music.youtube.com" : "www.youtube.com";
    return `https://${host}/watch?v=${encodeURIComponent(e.videoId)}`;
  }

  function tone(group) {
    if (group === "保存・動作") return "is-danger";
    if (group === "字幕・歌詞") return "is-warn";
    return "is-accent";
  }

  function render(entries) {
    current = ErrLog ? ErrLog.normalizeLog(entries) : [];
    const sum = ErrLog.summarize(current);
    const nav = document.getElementById("nav-errors-count");
    if (nav) nav.textContent = String(sum.entries);
    const summaryEl = document.getElementById("err-summary");
    if (!summaryEl) return;
    summaryEl.textContent = sum.entries
      ? `${sum.kinds.length}種類・${sum.entries}件（延べ ${sum.occurrences}回）。同じ動画・同じ対象は1件にまとめて回数を数えています。`
      : "失敗は自動で記録されます。今のところ記録はありません。";

    const kindsEl = document.getElementById("err-kinds");
    kindsEl.innerHTML = "";
    if (!sum.kinds.length) {
      kindsEl.innerHTML = `<div class="kls-word-empty">記録された失敗はありません。</div>`;
    } else {
      const max = Math.max(1, ...sum.kinds.map((k) => k.count));
      const all = document.createElement("button");
      all.type = "button";
      all.className = "kls-err-kind" + (view.kind === "all" ? " is-active" : "");
      all.dataset.kind = "all";
      all.innerHTML = `<span class="kls-err-kind-name">すべて</span><span></span><span class="kls-err-kind-n">${sum.entries}件・${sum.occurrences}回</span>`;
      kindsEl.appendChild(all);
      for (const k of sum.kinds) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "kls-err-kind" + (view.kind === k.kind ? " is-active" : "");
        b.dataset.kind = k.kind;
        b.innerHTML = `
          <span class="kls-err-kind-name"><span class="ui-status-dot ${tone(k.group)}">${esc(k.label)}</span></span>
          <span class="kls-freq-track"><span class="kls-freq-fill" style="width:${Math.max(6, Math.round((k.count / max) * 100))}%"></span></span>
          <span class="kls-err-kind-n">${k.entries}件・${k.count}回</span>`;
        kindsEl.appendChild(b);
      }
      kindsEl.querySelectorAll("[data-kind]").forEach((b) => {
        b.onclick = () => {
          view.kind = b.dataset.kind;
          const sel = document.getElementById("err-filter");
          if (sel) sel.value = view.kind;
          render(current);
        };
      });
    }

    const sel = document.getElementById("err-filter");
    if (sel) {
      const want = sum.kinds.map((k) => k.kind).join(",");
      if (sel.dataset.kinds !== want) {
        sel.innerHTML = `<option value="all">すべての種類</option>` + sum.kinds.map((k) => `<option value="${esc(k.kind)}">${esc(k.label)}</option>`).join("");
        sel.dataset.kinds = want;
      }
      if (!sum.kinds.some((k) => k.kind === view.kind)) view.kind = "all";
      sel.value = view.kind;
    }

    const listEl = document.getElementById("err-list");
    const rows = ErrLog.sortEntries(ErrLog.filterEntries(current, view.kind), view.sort).slice(0, 200);
    listEl.innerHTML = "";
    if (!rows.length) {
      listEl.innerHTML = `<div class="kls-word-empty">${current.length ? "この種類の記録はありません。" : "記録された失敗はありません。"}</div>`;
    }
    for (const e of rows) {
      const info = ErrLog.kindInfo(e.kind);
      const url = videoUrl(e);
      const row = document.createElement("div");
      row.className = "kls-word-item kls-err-item";
      row.innerHTML = `
        <div style="display:grid;gap:4px;flex:1;min-width:220px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="ui-status-dot ${tone(info.group)}"><strong>${esc(info.label)}</strong></span>
            ${(e.count || 1) > 1 ? `<span class="kls-badge is-accent">${e.count}回</span>` : ""}
            <span class="kls-muted">${esc(fmtTime(e.lastAt))}${e.version ? ` · v${esc(e.version)}` : ""}</span>
          </div>
          ${e.title ? `<div>${url ? `<a class="kls-occ-link" href="${esc(url)}" target="_blank" rel="noopener"><span class="kls-occ-title">${esc(e.title)}</span></a>` : esc(e.title)}<span class="kls-muted"> · ${e.site === "music" ? "YouTube Music" : "YouTube"}</span></div>` : ""}
          ${e.target ? `<div lang="ko" class="kls-err-target">${esc(e.target)}</div>` : ""}
          ${e.detail ? `<div class="kls-muted">${esc(e.detail)}</div>` : ""}
        </div>`;
      listEl.appendChild(row);
    }
    const more = document.getElementById("err-more");
    if (more) more.textContent = ErrLog.filterEntries(current, view.kind).length > rows.length ? `新しい順に ${rows.length}件を表示しています。全件は書き出しで確認できます。` : "";
  }

  function download(filename, content) {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function init(opts) {
    const get = () => current;
    const exp = document.getElementById("btn-err-export");
    if (exp) {
      exp.onclick = () => {
        const version = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "";
        const payload = ErrLog.exportPayload(get(), version);
        const d = new Date();
        const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
        download(`k-lyric-studio-error-log-${stamp}.json`, JSON.stringify(payload, null, 2));
      };
    }
    const clr = document.getElementById("btn-err-clear");
    if (clr) {
      clr.onclick = async () => {
        if (!current.length) return;
        if (!window.confirm(`エラーログ ${current.length}件をすべて消します。よろしいですか？`)) return;
        await opts.save([]);
        view.kind = "all";
        render([]);
      };
    }
    const sel = document.getElementById("err-filter");
    if (sel) {
      sel.onchange = () => {
        view.kind = sel.value;
        render(current);
      };
    }
    const sort = document.getElementById("err-sort");
    if (sort) {
      sort.onchange = () => {
        view.sort = sort.value;
        render(current);
      };
    }
  }

  window.KLSStudioErrors = { init, render };
})();
