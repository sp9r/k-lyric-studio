// Which caption track to use. Auto-generated Korean captions are never used: they mishear words,
// so the readings, translations and vocabulary built from them would be wrong.
// Loaded in both the page (page_hook.js) and the extension (content.js).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.KLyricTracks = api;
  }
})(typeof self !== "undefined" ? self : globalThis, function () {
  const list = (tracks) => (Array.isArray(tracks) ? tracks.filter(Boolean) : []);
  const isLang = (t, lang) => String(t.languageCode || "").split("-")[0] === lang;
  // vssId is ".ko" for uploaded captions and "a.ko" for auto-generated ones.
  const isAuto = (t) => t.kind === "asr" || String(t.vssId || t.vss_id || "").startsWith("a.");

  function pickKorean(tracks) {
    return list(tracks).find((t) => isLang(t, "ko") && !isAuto(t));
  }

  function pickJapanese(tracks) {
    const ja = list(tracks).filter((t) => isLang(t, "ja"));
    return ja.find((t) => !isAuto(t)) || ja[0];
  }

  function onlyAutoKorean(tracks) {
    return !pickKorean(tracks) && list(tracks).some((t) => isLang(t, "ko"));
  }

  return { isAuto, pickKorean, pickJapanese, onlyAutoKorean };
});
