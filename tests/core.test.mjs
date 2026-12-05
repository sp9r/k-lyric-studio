import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Hangul = require("../lib/hangul.js");
const Dict = require("../lib/dictionary.js");
const SRS = require("../lib/srs.js");

test("applies 7 Korean phonological rules accurately", () => {
  const palatal = Hangul.phoneticizeHangul("같이");
  assert.equal(palatal.pronouncedHangul, "가치");
  assert.ok(palatal.appliedRules.includes("口蓋音化"));

  const hWeak = Hangul.phoneticizeHangul("좋아해");
  assert.equal(hWeak.pronouncedHangul, "조아해");
  assert.ok(hWeak.appliedRules.includes("ㅎ弱化"));

  const aspir = Hangul.phoneticizeHangul("어떡해");
  assert.equal(aspir.pronouncedHangul, "어떠캐");
  assert.ok(aspir.appliedRules.includes("激音化"));

  const nasal = Hangul.phoneticizeHangul("없는");
  assert.equal(nasal.pronouncedHangul, "엄는");
  assert.ok(nasal.appliedRules.includes("鼻音化"));

  const liquid = Hangul.phoneticizeHangul("설날");
  assert.equal(liquid.pronouncedHangul, "설랄");
  assert.ok(liquid.appliedRules.includes("流音化"));

  const tense = Hangul.phoneticizeHangul("학교");
  assert.equal(tense.pronouncedHangul, "학꾜");
  assert.ok(tense.appliedRules.includes("濃音化"));

  const liaison = Hangul.phoneticizeHangul("있으면");
  assert.equal(liaison.pronouncedHangul, "이쓰면");
  assert.ok(liaison.appliedRules.includes("連音化"));
});

test("formats katakana + romanized hybrid readings and 5 display modes", () => {
  const p = Hangul.phoneticizeHangul("설레잖아");
  assert.equal(p.pronouncedHangul, "설레자나");
  assert.equal(p.romanized, "seol-le-ja-na");
  assert.equal(p.katakana, "ソルレジャナ");

  assert.equal(Hangul.formatReading(p, "hybrid"), "ソルレジャナ · seol-le-ja-na");
  assert.equal(Hangul.formatReading(p, "katakana"), "ソルレジャナ");
  assert.equal(Hangul.formatReading(p, "roman"), "seol-le-ja-na");
  assert.equal(Hangul.formatReading(p, "hangul"), "[설레자나]");
  assert.equal(Hangul.formatReading(p, "off"), "");
});

test("parses LRC, YouTube JSON3, merges dual subtitles, and applies offset", () => {
  const lrc = "[00:38.00] 이번엔 정말 좋아해\n[00:42.50] 내 맘이 너한테 설레잖아";
  const cues = Hangul.parseLrc(lrc);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 38);
  assert.equal(cues[1].start, 42.5);

  const shifted = Hangul.applyOffset(cues, 1.5);
  assert.equal(shifted[0].start, 39.5);

  const koJson = {
    events: [{ tStartMs: 10000, dDurationMs: 3000, segs: [{ utf8: "우리 같이 가자" }] }]
  };
  const jaJson = {
    events: [{ tStartMs: 10200, dDurationMs: 2800, segs: [{ utf8: "私たち一緒に行こう" }] }]
  };
  const ko = Hangul.parseYouTubeJson3(koJson);
  const ja = Hangul.parseYouTubeJson3(jaJson);
  const merged = Hangul.mergeDualSubtitles(ko, ja);
  assert.equal(merged[0].ko, "우리 같이 가자");
  assert.equal(merged[0].ja, "私たち一緒に行こう");

  assert.equal(Hangul.cleanTrackQuery("ILLIT (아일릿) 'Magnetic' Official MV", "HYBE LABELS"), "HYBE LABELS ILLIT Magnetic");
  assert.equal(Hangul.cleanTrackQuery("I'm Unhappy", "aespa - Topic"), "aespa I'm Unhappy");
  assert.equal(Hangul.cleanTrackQuery("You’re Under Arrest", "ILLIT"), "ILLIT You're Under Arrest");
});

test("analyzes Korean inflections, irregular stems, particles, and coverage stats", () => {
  const a1 = Dict.analyzeToken("설레잖아");
  assert.equal(a1.matched, true);
  assert.equal(a1.lemma, "설레다");
  assert.equal(a1.endingLabel, "-잖아");

  const a2 = Dict.analyzeToken("힘들었어");
  assert.equal(a2.matched, true);
  assert.equal(a2.lemma, "힘들다");
  assert.equal(a2.endingLabel, "-었어");

  const a3 = Dict.analyzeToken("고마워");
  assert.equal(a3.matched, true);
  assert.equal(a3.lemma, "고맙다");

  const a4 = Dict.analyzeToken("마음이");
  assert.equal(a4.matched, true);
  assert.equal(a4.lemma, "마음");
  assert.equal(a4.endingLabel, "-이");

  const cues = [{ ko: "설레잖아 같이 고마워" }];
  const saved = {
    "설레잖아": { surface: "설레잖아", mastered: true },
    "같이": { surface: "같이", mastered: false }
  };
  const cov = Dict.computeVocabularyStats(cues, saved);
  assert.equal(cov.total, 3);
  assert.equal(cov.known, 1);
  assert.equal(cov.learning, 1);
  assert.equal(cov.unseen, 1);
});

test("handles SM-2 SRS grading, cloze quiz, answer matching, and TSV roundtrip", () => {
  const deck = Dict.buildStarterDeck();
  assert.ok(deck.length >= 20);

  let card = { ...deck[0] };
  card = SRS.gradeCard(card, 3, 1000);
  assert.equal(card.intervalDays, 1);
  assert.equal(card.mastered, false);

  card = SRS.gradeCard(card, 3, 2000);
  assert.equal(card.intervalDays, 4);
  card = SRS.gradeCard(card, 4, 3000);
  assert.equal(card.mastered, true);

  const cloze = SRS.buildClozeQuestion(deck[0], deck, 1);
  assert.ok(cloze.promptLine.includes("(　　　)"));
  assert.equal(cloze.choices.length, 4);
  assert.ok(cloze.choices.includes(deck[0].surface));

  assert.equal(SRS.checkStudyAnswer("seol-le-ja-na", deck[0]).correct, true);
  assert.equal(SRS.checkStudyAnswer("ソルレジャナ", deck[0]).correct, true);

  const tsv = SRS.exportCardsToTsv(deck.slice(0, 3));
  const parsed = SRS.parseImportText(tsv);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].surface, deck[0].surface);
});

test("aligns readings 1:1 with each hangul syllable and leaves non-hangul runs blank", () => {
  require("../lib/aligned.js");
  const Aligned = globalThis.KLyricAligned;
  const tokens = Hangul.alignReading("같이 lub-dub 뭐지?");
  assert.equal(tokens.length, 3);
  assert.deepEqual(
    tokens[0].units.map((u) => [u.surface, u.pron, u.kana, u.roman]),
    [["같", "가", "カ", "ga"], ["이", "치", "チ", "chi"]]
  );
  assert.equal(tokens[1].hasHangul, false);
  assert.equal(tokens[1].units[0].kana, "");
  assert.deepEqual(tokens[2].units.map((u) => u.surface), ["뭐", "지", "?"]);
  // Joined per-syllable readings must equal the whole-word readings.
  const p = Hangul.phoneticizeHangul("설레잖아");
  const units = Hangul.alignReading("설레잖아")[0].units;
  assert.equal(units.map((u) => u.kana).join(""), p.katakana);
  assert.equal(units.map((u) => u.roman).join("-"), p.romanized);
  assert.deepEqual(Aligned.rowsForMode("hybrid"), ["kana", "roman"]);
  assert.deepEqual(Aligned.rowsForMode("off"), []);
  const html = Aligned.renderLine("같이", "hangul");
  assert.match(html, /kls-al-pron is-changed" lang="ko">치</);
});

const Act = require("../lib/activation.js");

test("activation: YouTube shows only on allowed channels / keywords", () => {
  const act = Act.normalize(null);
  const illit = { isMusic: false, videoId: "a1", title: "ILLIT (아일릿) 'SUPER ILLIT' EP.1", author: "ILLIT", channelId: "UCEpFoWeCMCo5z3EvWaz6hQQ" };
  const other = { isMusic: false, videoId: "b2", title: "料理動画", author: "誰か", channelId: "UCxxx" };
  const hybe = { isMusic: false, videoId: "c3", title: "ILLIT (아일릿) 'Magnetic' Official MV", author: "HYBE LABELS", channelId: "UC3IZKseVpdzPSBaWxBxundA" };
  assert.equal(Act.evaluate(act, illit).active, true);
  assert.equal(Act.evaluate(act, other).active, false);
  assert.equal(Act.evaluate(act, hybe).active, true, "keyword ILLIT in the title");
});

test("activation: YouTube Music shows everywhere except blocked", () => {
  const song = { isMusic: true, videoId: "m1", title: "Some song", author: "Some artist" };
  let act = Act.normalize(null);
  assert.equal(Act.evaluate(act, song).active, true);
  act = Act.blockHere(act, song, "video");
  assert.equal(Act.evaluate(act, song).active, false);
  act = Act.allowHere(act, song, "video");
  assert.equal(Act.evaluate(act, song).active, true, "allowing again removes the block");
});

test("activation: allow / block this channel on YouTube", () => {
  const vid = { isMusic: false, videoId: "z9", title: "vlog", author: "NewJeans", channelId: "UCnj" };
  let act = Act.normalize(null);
  act = Act.allowHere(act, vid, "channel");
  assert.equal(Act.evaluate(act, vid).active, true);
  assert.equal(Act.evaluate(act, { ...vid, videoId: "z10" }).active, true, "other video, same channel");
  act = Act.blockHere(act, vid, "video");
  assert.equal(Act.evaluate(act, vid).active, false, "block beats allow");
  assert.equal(Act.evaluate(act, { ...vid, videoId: "z10" }).active, true);
  act = Act.removeRule(act, "youtube", "block", 0);
  assert.equal(Act.evaluate(act, vid).active, true);
});

test("hanja: kanji come from the Japanese translation and must match the readings", () => {
  require("../lib/hanja_readings.js");
  const Hanja = require("../lib/hanja.js");
  const kanjiOf = (ko, ja) => {
    const tokens = Hangul.alignReading(ko);
    Hanja.annotate(tokens, ja);
    return tokens.map((t) => t.units.map((u) => u.hanja || "・").join(""));
  };
  // 運命 = 운명, 瞬間 = 순간, particles stay without kanji
  assert.deepEqual(kanjiOf("운명처럼 이 순간을", "運命のようにこの瞬間を"), ["運命・・", "・", "瞬間・"]);
  // Word-initial sound change: 恋 is 련, read 연 at the start of a word; 練 련 -> 연습
  assert.deepEqual(kanjiOf("연애 연습", "恋愛の練習"), ["恋愛", "練習"]);
  // 来日 (내일 = 래일) and 理由 (이유 = 리유)
  assert.deepEqual(kanjiOf("내일 이유", "明日の理由"), ["・・", "理由"]);
  // Native words get nothing even if a rare hanja word exists for them (사랑 / 舍廊)
  assert.deepEqual(kanjiOf("사랑해 우리", "愛してる私たち"), ["・・・", "・・"]);
  // 해 of 직진해 is 하다, not 海, even when the translation says 直進海
  assert.deepEqual(kanjiOf("직진해", "直進海"), ["直進・"]);
  // No translation, no kanji; a kanji word read differently is not used
  assert.deepEqual(kanjiOf("시간", ""), ["・・"]);
  assert.deepEqual(kanjiOf("시간", "時刻"), ["・・"]);
});

test("aligned: a line with kanji gets a kanji row in every column", () => {
  require("../lib/hanja_readings.js");
  require("../lib/hanja.js");
  delete require.cache[require.resolve("../lib/aligned.js")];
  const Aligned = require("../lib/aligned.js");
  const html = Aligned.renderLine("세상 너와 나", "hybrid", { ja: "世界と君と私", hanja: true });
  // 세상 is 世上 in Korean; the translation says 世界, so no kanji and no kanji row
  assert.ok(!html.includes("kls-al-hanja"));
  const html2 = Aligned.renderLine("기억 속의 너", "hybrid", { ja: "記憶の中の君", hanja: true });
  assert.equal((html2.match(/kls-al-hanja/g) || []).length, 5, "every syllable column has the row");
  assert.ok(html2.includes(">記<") && html2.includes(">憶<"));
  const off = Aligned.renderLine("기억 속의 너", "hybrid", { ja: "記憶の中の君", hanja: false });
  assert.ok(!off.includes("kls-al-hanja"));
});

test("aligned: language attributes and optional word glosses", () => {
  const Aligned = require("../lib/aligned.js");
  const plain = Aligned.renderLine("사랑해 baby", "hybrid");
  assert.ok(plain.includes('class="kls-al-ko" lang="ko"'));
  assert.ok(plain.includes('class="kls-al-kana" lang="ja"'));
  assert.ok(!plain.includes("kls-al-gloss"));
  const glossed = Aligned.renderLine("사랑해 baby", "hybrid", { gloss: (t) => (t.surface === "사랑해" ? "愛してる" : "") });
  assert.ok(glossed.includes('<span class="kls-al-gloss" lang="ja" title="愛してる">愛してる</span>'));
  // Words without hangul get no gloss row.
  assert.equal((glossed.match(/class="kls-al-gloss"/g) || []).length, 1);
  const empty = Aligned.renderLine("나", "hybrid", { gloss: () => "" });
  assert.ok(empty.includes('<span class="kls-al-gloss" lang="ja">&nbsp;</span>'));
});

const VocabLog = require("../lib/vocab_log.js");

test("vocab_log: records Korean words once per videoId, ignores English-only and inactive YouTube, preserves multi-video timestamps", () => {
  let store = VocabLog.normalizeStore(null);

  // YouTube without active/subtitles is rejected
  assert.equal(
    VocabLog.shouldRecord(
      { active: false },
      { enabled: true },
      { isMusic: false, videoId: "yt0", title: "No sub" },
      [{ start: 1, ko: "사랑해 정말 좋아해" }]
    ),
    false
  );

  // YouTube with overlay/subtitles OFF is rejected even when channel is active
  assert.equal(
    VocabLog.shouldRecord(
      { active: true },
      { enabled: true, showOverlay: false },
      { isMusic: false, videoId: "yt_off", title: "ILLIT Vlog" },
      [{ start: 1, ko: "사랑해 정말 좋아해" }]
    ),
    false
  );

  // YouTube Music with overlay OFF still records non-blacklisted Korean songs
  assert.equal(
    VocabLog.shouldRecord(
      { active: true },
      { enabled: true, showOverlay: false },
      { isMusic: true, videoId: "mus_ok", title: "Korean Song" },
      [{ start: 1, ko: "사랑해 정말 좋아해" }]
    ),
    true
  );

  // YouTube Music non-blacklisted with English-only or Japanese-only lyrics is filtered out
  assert.equal(
    VocabLog.shouldRecord(
      { active: true },
      { enabled: true },
      { isMusic: true, videoId: "en1", title: "English Song" },
      [{ start: 5, ko: "I really love you tonight baby" }]
    ),
    false
  );
  assert.equal(
    VocabLog.shouldRecord(
      { active: true },
      { enabled: true },
      { isMusic: true, videoId: "ja1", title: "Japanese Song" },
      [{ start: 5, ko: "君のことが本当に好きだよ 今日もありがとう" }]
    ),
    false
  );

  // Active YouTube video with Korean subtitles records properly
  const cues1 = [
    { start: 12, ko: "오늘 정말 설레잖아", ja: "今日すごくときめくじゃない" },
    { start: 45, ko: "설레고 기분 좋아", ja: "ときめいて気分いい" }
  ];
  const meta1 = { isMusic: false, videoId: "vid1", title: "ILLIT Vlog EP.1", author: "ILLIT" };
  assert.equal(VocabLog.shouldRecord({ active: true }, { enabled: true }, meta1, cues1), true);
  const r1 = VocabLog.recordVideo(store, meta1, cues1, 1000);
  assert.equal(r1.added, true);
  store = r1.store;
  assert.equal(store.words["설레다"].videoCount, 1);
  assert.equal(store.words["설레다"].totalCount, 2);
  assert.equal(store.words["설레다"].occurrences.length, 2);
  assert.equal(store.words["설레다"].occurrences[0].url, "https://www.youtube.com/watch?v=vid1&t=12s");
  assert.equal(store.words["설레다"].occurrences[0].title, "ILLIT Vlog EP.1");

  // Rewatching the same videoId MUST NOT double-count
  const rDup = VocabLog.recordVideo(store, meta1, cues1, 2000);
  assert.equal(rDup.added, false);
  assert.equal(rDup.reason, "already_recorded");
  store = rDup.store;
  assert.equal(store.words["설레다"].videoCount, 1);
  assert.equal(store.words["설레다"].totalCount, 2);

  // Watching a second video (YT Music) adds another occurrence with music URL and increments videoCount
  const meta2 = { isMusic: true, videoId: "mus2", title: "ILLIT - Magnetic", author: "ILLIT" };
  const r2 = VocabLog.recordVideo(store, meta2, [{ start: 38, ko: "내 맘이 설레잖아", ja: "心がときめく" }], 3000);
  assert.equal(r2.added, true);
  store = r2.store;
  assert.equal(store.words["설레다"].videoCount, 2);
  assert.equal(store.words["설레다"].totalCount, 3);
  assert.equal(store.words["설레다"].occurrences.length, 3);
  assert.equal(store.words["설레다"].occurrences[2].url, "https://music.youtube.com/watch?v=mus2&t=38s");
  assert.equal(store.words["설레다"].occurrences[2].title, "ILLIT - Magnetic");

  // Ranking and SRS card conversion keep all occurrences
  const ranked = VocabLog.rankWords(store, {}, { sort: "videos", filter: "unlearned" });
  assert.equal(ranked[0].key, "설레다");
  const card = VocabLog.toStudyCard(ranked[0]);
  assert.equal(card.occurrences.length, 3);
  assert.equal(card.sourceTitle, "ILLIT Vlog EP.1");

  // Removing one video decrements counts cleanly
  const rm = VocabLog.removeVideo(store, "vid1");
  assert.equal(rm.removed, true);
  assert.equal(rm.store.words["설레다"].videoCount, 1);
  assert.equal(rm.store.words["설레다"].occurrences.length, 1);
  assert.equal(rm.store.words["오늘"], undefined);
});

test("computeVocabularyStats distinguishes known, learning, seen (vocabLog), and unseen", () => {
  const cues = [
    { ko: "설레잖아 같이 오늘 처음단어" }
  ];
  const saved = {
    "설레잖아": { surface: "설레잖아", mastered: true },
    "같이": { surface: "같이", mastered: false }
  };
  const vocabLog = {
    version: 1,
    videos: {
      "prev_vid": { videoId: "prev_vid", wordCounts: { "오늘": 1 } },
      "cur_vid": { videoId: "cur_vid", wordCounts: { "오늘": 1, "처음단어": 1 } }
    },
    words: {
      "오늘": { key: "오늘", videoCount: 2, totalCount: 2 },
      "처음단어": { key: "처음단어", videoCount: 1, totalCount: 1 }
    }
  };

  // First watch (excluding current video's own just-recorded contribution):
  // 오늘 appeared in prev_vid too -> seen; 처음단어 appeared only in cur_vid -> unseen
  const firstWatch = Dict.computeVocabularyStats(cues, saved, vocabLog, { excludeVideoId: "cur_vid" });
  assert.equal(firstWatch.total, 4);
  assert.equal(firstWatch.known, 1);
  assert.equal(firstWatch.learning, 1);
  assert.equal(firstWatch.seen, 1);
  assert.equal(firstWatch.unseen, 1);
  assert.equal(firstWatch.knownPct + firstWatch.learningPct + firstWatch.seenPct + firstWatch.unseenPct, 100);

  // Rewatch (no exclusion): both 오늘 and 처음단어 are in vocabLog -> seen = 2, unseen = 0
  const rewatch = Dict.computeVocabularyStats(cues, saved, vocabLog);
  assert.equal(rewatch.known, 1);
  assert.equal(rewatch.learning, 1);
  assert.equal(rewatch.seen, 2);
  assert.equal(rewatch.unseen, 0);
  assert.equal(rewatch.seenPct, 50);
});

test("getWordMarker and aligned renderLine mark known/learning/seen (with intensity) and leave unseen plain", () => {
  const saved = {
    "설레잖아": { surface: "설레잖아", mastered: true },
    "같이": { surface: "같이", mastered: false }
  };
  const vocabLog = {
    version: 1,
    videos: {
      "cur": { videoId: "cur", wordCounts: { "오늘": 1, "만나": 1 } }
    },
    words: {
      "오늘": { key: "오늘", videoCount: 2 },
      "연습": { key: "연습", videoCount: 4 },
      "정말": { key: "정말", videoCount: 10 },
      "만나": { key: "만나", videoCount: 1 }
    }
  };

  assert.equal(Dict.getWordMarker("설레잖아", saved, vocabLog, "cur").status, "known");
  assert.equal(Dict.getWordMarker("같이", saved, vocabLog, "cur").status, "learning");
  const m1 = Dict.getWordMarker("오늘", saved, vocabLog, "cur");
  const m4 = Dict.getWordMarker("연습", saved, vocabLog, "cur");
  const m10 = Dict.getWordMarker("정말", saved, vocabLog, "cur");
  assert.equal(m1.status, "seen");
  assert.equal(m1.otherVideos, 1);
  assert.equal(m4.status, "seen");
  assert.equal(m4.otherVideos, 4);
  assert.equal(m10.status, "seen");
  assert.equal(m10.otherVideos, 10);
  assert.ok(m1.intensity < m4.intensity && m4.intensity < m10.intensity && m10.intensity === 1);
  // Words appearing ONLY in currentVideoId stay unseen (not marked as seen from other videos)
  assert.equal(Dict.getWordMarker("만나", saved, vocabLog, "cur").status, "unseen");
  assert.equal(Dict.getWordMarker("처음보는말", saved, vocabLog, "cur").status, "unseen");

  const Aligned = require("../lib/aligned.js");
  const html = Aligned.renderLine("연습 처음보는말", "hybrid", {
    mark: (t) => (t.surface === "연습" ? { cls: "is-seen", style: `--kls-seen-t:${m4.intensity}`, title: "既出（他の4動画）" } : null)
  });
  assert.ok(html.includes('class="kls-al-word is-seen"'));
  assert.ok(html.includes(`--kls-seen-t:${m4.intensity}`));
  assert.ok(html.includes('class="kls-al-word" data-word="처음보는말"'));
});

test("vocab_log: compactForStorage strips redundant metadata and normalizeStore/hydrateOccurrence restores it", () => {
  let store = VocabLog.normalizeStore(null);
  const cues1 = [
    { start: 12, ko: "오늘 정말 설레잖아 우리 같이 가자", ja: "今日すごくときめくじゃない" },
    { start: 45, ko: "설레고 기분 좋아 내일도 보자", ja: "ときめいて気分いい" }
  ];
  const cues2 = [
    { start: 38, ko: "내 맘이 너한테 설레잖아", ja: "心が君にときめく" }
  ];
  store = VocabLog.recordVideo(store, { isMusic: false, videoId: "vidA", title: "Vlog Title A", author: "ILLIT" }, cues1, 1000).store;
  store = VocabLog.recordVideo(store, { isMusic: true, videoId: "musB", title: "Music Track B", author: "aespa" }, cues2, 2000).store;

  const fullBytes = JSON.stringify(store).length;
  const compacted = VocabLog.compactForStorage(store);
  const compactBytes = JSON.stringify(compacted).length;

  assert.ok(compactBytes < fullBytes, `expected compactBytes (${compactBytes}) < fullBytes (${fullBytes})`);
  assert.equal(compacted.videos.vidA.wordKeys, undefined);
  assert.equal(compacted.words["설레다"].occurrences[0].title, undefined);
  assert.equal(compacted.words["설레다"].occurrences[0].url, undefined);

  const hydrated = VocabLog.normalizeStore(compacted);
  assert.equal(hydrated.words["설레다"].occurrences.length, 3);
  assert.equal(hydrated.words["설레다"].occurrences[0].title, "Vlog Title A");
  assert.equal(hydrated.words["설레다"].occurrences[0].url, "https://www.youtube.com/watch?v=vidA&t=12s");
  assert.equal(hydrated.words["설레다"].occurrences[0].isMusic, false);
  assert.equal(hydrated.words["설레다"].occurrences[2].title, "Music Track B");
  assert.equal(hydrated.words["설레다"].occurrences[2].url, "https://music.youtube.com/watch?v=musB&t=38s");
  assert.equal(hydrated.words["설레다"].occurrences[2].isMusic, true);

  const hLegacy = VocabLog.hydrateOccurrence({ videoId: "vidA", title: "Custom", url: "https://www.youtube.com/watch?v=vidA&t=5s", sec: 5 }, hydrated.videos);
  assert.equal(hLegacy.title, "Custom");
  assert.equal(hLegacy.url, "https://www.youtube.com/watch?v=vidA&t=5s");
});

test("vocab_log: rankWords defaults to totalCount descending", () => {
  const store = {
    version: 1,
    videos: {
      v1: { videoId: "v1", title: "V1", site: "music" },
      v2: { videoId: "v2", title: "V2", site: "music" }
    },
    words: {
      "자주": { key: "자주", videoCount: 2, totalCount: 3, lastSeenAt: 2000, occurrences: [] },
      "정말": { key: "정말", videoCount: 1, totalCount: 15, lastSeenAt: 1000, occurrences: [] }
    }
  };
  const rankedDefault = VocabLog.rankWords(store, {});
  assert.equal(rankedDefault[0].key, "정말");
  const rankedByVideos = VocabLog.rankWords(store, {}, { sort: "videos" });
  assert.equal(rankedByVideos[0].key, "자주");
});

test("srs: gradeCard caps intervalDays at MAX_INTERVAL_DAYS, demotes forgotten mastered cards, and buildStudyQueue orders roughly by totalCount + interleaves mastered reviews", () => {
  const now = 10_000_000_000;
  const DAY = 24 * 60 * 60 * 1000;
  let c = { surface: "설레잖아", reps: 0, intervalDays: 0, ease: 2.5, lapses: 0, streak: 0, mastered: false, dueAt: 0 };
  for (let i = 0; i < 6; i++) {
    c = SRS.gradeCard(c, 4, now + i * DAY);
  }
  assert.equal(c.mastered, true);
  assert.equal(c.intervalDays, SRS.MAX_INTERVAL_DAYS);

  const forgotten = SRS.gradeCard(c, 2, now + 10 * DAY);
  assert.equal(forgotten.mastered, false);
  const lapsedCard = SRS.gradeCard(c, 1, now + 10 * DAY);
  assert.equal(lapsedCard.mastered, false);
  assert.equal(lapsedCard.lapses, 1);

  const savedCards = {
    "기억": { surface: "기억", lemma: "기억", reps: 4, intervalDays: 10, streak: 4, mastered: true, dueAt: now - 1000, lastReviewedAt: now - 10 * DAY },
    "사랑": { surface: "사랑", lemma: "사랑", reps: 4, intervalDays: 20, streak: 4, mastered: true, dueAt: now + 10 * DAY, lastReviewedAt: now - 3 * DAY },
    "낮은": { surface: "낮은", lemma: "낮은", reps: 1, intervalDays: 1, streak: 1, mastered: false, lapses: 0, dueAt: now - 1000 },
    "실수": { surface: "실수", lemma: "실수", reps: 0, intervalDays: 0, streak: 0, mastered: false, lapses: 1, dueAt: now - 1000 }
  };
  const vocabLog = {
    version: 1,
    videos: { v1: { videoId: "v1", title: "Song 1", site: "music" } },
    words: {
      "가장많음": { key: "가장많음", lemma: "가장많음", totalCount: 40, videoCount: 2, lastSeenAt: now, occurrences: [{ videoId: "v1", sec: 10, context: "가장많음" }] },
      "실수": { key: "실수", lemma: "실수", totalCount: 10, videoCount: 1, lastSeenAt: now, occurrences: [{ videoId: "v1", sec: 20, context: "실수" }] },
      "보통": { key: "보통", lemma: "보통", totalCount: 9, videoCount: 1, lastSeenAt: now, occurrences: [{ videoId: "v1", sec: 25, context: "보통" }] },
      "추가후보": { key: "추가후보", lemma: "추가후보", totalCount: 8, videoCount: 1, lastSeenAt: now, occurrences: [{ videoId: "v1", sec: 30, context: "추가후보" }] },
      "낮은": { key: "낮은", lemma: "낮은", totalCount: 2, videoCount: 1, lastSeenAt: now, occurrences: [{ videoId: "v1", sec: 40, context: "낮은" }] }
    }
  };

  const q = SRS.buildStudyQueue(savedCards, vocabLog, { nowMs: now, interleaveEvery: 2, vocabLogApi: VocabLog });
  const order = q.map((x) => x.surface);
  // 40-count unlearned comes first, then 10-count lapsed, then interleaved due_mastered '기억', then 9/8, then refresher '사랑', then 2-count '낮은'
  assert.equal(order[0], "가장많음");
  assert.equal(order[1], "실수");
  assert.equal(order[2], "기억");
  assert.equal(q[2]._reviewKind, "due_mastered");
  assert.ok(order.indexOf("가장많음") < order.indexOf("낮은"));
  assert.ok(order.indexOf("실수") < order.indexOf("낮은"));
  assert.ok(order.includes("사랑"));
  const ref = q.find((x) => x.surface === "사랑");
  assert.equal(ref._reviewKind, "refresher");
});

test("vocab_log: pickExamples puts YouTube Music lines first, dedupes, limits, and parseVideoId/buildEmbedUrl build inline-player URLs", () => {
  const occs = [
    { videoId: "a", sec: 1, isMusic: false, context: "오늘 정말 설레잖아" },
    { videoId: "b", sec: 2, isMusic: true, context: "설레고 있어 너 때문에" },
    { videoId: "c", sec: 3, isMusic: false, context: "오늘 정말  설레잖아" },
    { videoId: "d", sec: 4, isMusic: true, context: "" },
    { videoId: "e", sec: 5, isMusic: false, context: "English only line" },
    { videoId: "f", sec: 6, isMusic: true, context: "설레는 밤이야" },
    { videoId: "g", sec: 7, isMusic: false, context: "나도 설레" }
  ];
  const ex = VocabLog.pickExamples(occs, 3);
  assert.deepEqual(ex.items.map((o) => o.videoId), ["b", "f", "a"]);
  assert.equal(ex.total, 4);
  assert.equal(ex.more, 1);
  assert.equal(VocabLog.pickExamples([{ videoId: "x", sec: 0 }], 3).items.length, 0);
  assert.equal(VocabLog.pickExamples(null, 3).total, 0);

  assert.equal(VocabLog.parseVideoId("https://music.youtube.com/watch?v=abc123XYZ_-&t=65s"), "abc123XYZ_-");
  assert.equal(VocabLog.parseVideoId("https://youtu.be/abc123XYZ_-?t=5"), "abc123XYZ_-");
  assert.equal(VocabLog.parseVideoId("not a url"), "");
  assert.equal(
    VocabLog.buildEmbedUrl("abc123XYZ_-", 65.9),
    "https://www.youtube-nocookie.com/embed/abc123XYZ_-?start=65&autoplay=1&rel=0&playsinline=1"
  );
  assert.equal(VocabLog.buildEmbedUrl("", 5), "");
});

test("vocab_log: lines are stored clipped to 120 chars and compaction keeps text only for the top examples per word", () => {
  const long = `설레잖아 ${"가".repeat(200)}`;
  let store = VocabLog.normalizeStore(null);
  // 8 videos each containing the word -> 8 candidate lines (4 music, 4 youtube)
  for (let i = 0; i < 8; i += 1) {
    const cues = [{ start: 10, ko: i === 0 ? long : `오늘 정말 설레잖아 ${i}`, ja: "訳" }];
    store = VocabLog.recordVideo(store, { isMusic: i % 2 === 0, videoId: `vid${i}`, title: `T${i}`, author: "x" }, cues, 1000 + i).store;
  }
  const occs = store.words["설레다"].occurrences;
  assert.equal(occs.length, 8);
  assert.ok(occs.every((o) => o.context.length <= VocabLog.clipContext(o.context).length && o.context.length <= 120));
  const compacted = VocabLog.compactForStorage(store);
  const withText = compacted.words["설레다"].occurrences.filter((o) => o.context);
  assert.equal(withText.length, VocabLog.MAX_EXAMPLES_PER_WORD);
  const restored = VocabLog.normalizeStore(compacted);
  const ex = VocabLog.pickExamples(restored.words["설레다"].occurrences, 3);
  assert.equal(ex.items.length, 3);
  assert.ok(ex.items.every((o) => o.isMusic), "music lines stay first after a compaction round trip");
  // Old data without line text is not an error
  const legacy = VocabLog.normalizeStore({ videos: {}, words: { 단어: { key: "단어", occurrences: [{ videoId: "z", sec: 3 }] } } });
  assert.equal(VocabLog.pickExamples(legacy.words["단어"].occurrences, 3).items.length, 0);
});

const ErrLog = require("../lib/errorlog.js");

test("error log: merges same kind/video/target, caps at 500, summarizes and exports", () => {
  const e1 = ErrLog.makeEntry({ kind: "translate_line_failed", videoId: "v1", title: "T", target: "안녕", detail: "x", version: "1.8.0" }, 1000);
  const e2 = ErrLog.makeEntry({ kind: "translate_line_failed", videoId: "v1", title: "T", target: "안녕", detail: "y" }, 2000);
  const e3 = ErrLog.makeEntry({ kind: "caption_not_found", videoId: "v2", site: "music" }, 3000);
  let log = ErrLog.addEntries([], [e1, e2, e3]);
  assert.equal(log.length, 2);
  const merged = log.find((e) => e.kind === "translate_line_failed");
  assert.equal(merged.count, 2);
  assert.equal(merged.lastAt, 2000);
  assert.equal(merged.firstAt, 1000);
  assert.equal(merged.detail, "y");

  const sum = ErrLog.summarize(log);
  assert.equal(sum.entries, 2);
  assert.equal(sum.occurrences, 3);
  assert.equal(sum.kinds[0].kind, "translate_line_failed");

  const many = Array.from({ length: 620 }, (_, i) => ({ kind: "translate_word_failed", videoId: "", target: "w" + i }));
  const capped = ErrLog.addEntries([], many.map((m, i) => ErrLog.makeEntry(m, 10000 + i)));
  assert.equal(capped.length, ErrLog.MAX_ENTRIES);
  assert.ok(capped.some((e) => e.target === "w619"));
  assert.ok(!capped.some((e) => e.target === "w0"));

  assert.equal(ErrLog.makeEntry({ kind: "x", target: "가".repeat(500) }).target.length, 120);
  assert.equal(ErrLog.translationProblem("안녕", ""), "empty");
  assert.equal(ErrLog.translationProblem("안녕", "안녕"), "unchanged");
  assert.equal(ErrLog.translationProblem("안녕", "こんにちは"), "");
  assert.equal(ErrLog.translationProblem("", ""), "");

  const payload = ErrLog.exportPayload(log, "1.8.0", Date.UTC(2026, 11, 6));
  assert.equal(payload.format, "kls-error-log/1");
  assert.equal(payload.exportedAt, "2026-12-06T00:00:00.000Z");
  assert.equal(payload.entries.length, 2);
  assert.equal(payload.entries[0].kindLabel.length > 0, true);
  assert.equal(ErrLog.filterEntries(log, "caption_not_found").length, 1);
  assert.equal(ErrLog.sortEntries(log, "count")[0].kind, "translate_line_failed");
});

test("vocab index: slim index gives the same markers and stats as the full log", () => {
  const VL = require("../lib/vocab_log.js");
  const full = {
    version: 1,
    videos: {
      v1: { videoId: "v1", title: "A", wordCounts: { "설레다": 2, "기분": 1 } },
      v2: { videoId: "v2", title: "B", wordCounts: { "설레다": 1 } }
    },
    words: {
      "설레다": { key: "설레다", videoCount: 2, totalCount: 3, occurrences: [{ videoId: "v1", sec: 3, context: "x".repeat(50) }] },
      "기분": { key: "기분", videoCount: 1, totalCount: 1, occurrences: [] }
    }
  };
  const idx = VL.buildIndex(full);
  assert.deepEqual(idx.counts, { words: 2, videos: 2 });
  assert.equal(idx.words["설레다"], 2);
  assert.equal(idx.words["설레다"].occurrences, undefined);
  assert.ok(JSON.stringify(idx).length < JSON.stringify(full).length);
  assert.deepEqual(VL.normalizeIndex(null).counts, { words: 0, videos: 0 });
  const payload = VL.storagePayload(full);
  assert.deepEqual(payload.vocabIndex.counts, { words: 2, videos: 2 });
  assert.ok(payload.vocabLog.words["설레다"]);

  for (const [word, vid] of [["설레다", "v1"], ["설레다", "other"], ["기분", "v1"], ["기분", ""], ["없는말", "v1"]]) {
    assert.deepEqual(Dict.getWordMarker(word, {}, idx, vid), Dict.getWordMarker(word, {}, full, vid), `${word}/${vid}`);
  }
  const cues = [{ ko: "설레다 기분 없는말" }];
  assert.deepEqual(Dict.computeVocabularyStats(cues, {}, idx, { excludeVideoId: "v1" }), Dict.computeVocabularyStats(cues, {}, full, { excludeVideoId: "v1" }));
});

const Understand = require("../lib/understand.js");

test("understand: grammar ranking counts dictionary-matched patterns, coverage and study list are ordered", () => {
  const store = {
    version: 1,
    videos: { v1: { videoId: "v1", title: "A", site: "youtube" }, v2: { videoId: "v2", title: "B", site: "music" } },
    words: {
      "설레다": { key: "설레다", surfaceSample: "설레잖아", videoCount: 2, totalCount: 6, occurrences: [
        { videoId: "v1", sec: 1, surface: "설레잖아", context: "정말 설레잖아" },
        { videoId: "v2", sec: 2, surface: "설레잖아", context: "너무 설레잖아" }
      ] },
      "마음": { key: "마음", surfaceSample: "마음이", videoCount: 1, totalCount: 3, occurrences: [{ videoId: "v1", sec: 5, surface: "마음이", context: "내 마음이 뛰어" }] },
      "나": { key: "나", surfaceSample: "나", videoCount: 1, totalCount: 1, occurrences: [] }
    }
  };
  const g = Understand.rankGrammar(store, { examples: 2 });
  const jan = g.find((r) => r.label === "-잖아");
  assert.ok(jan);
  assert.equal(jan.count, 2);
  assert.equal(jan.videoCount, 2);
  assert.equal(jan.kind, "ending");
  assert.equal(jan.examples[0].isMusic, true, "YouTube Music line comes first");
  const part = g.find((r) => r.label === "-이");
  assert.equal(part.kind, "particle");
  assert.ok(g[0].count >= g[g.length - 1].count);

  const ranked = Understand.rankVocabulary(store, { "설레잖아": { surface: "설레잖아" } });
  assert.deepEqual(ranked.rows.map((r) => r.key), ["설레다", "마음", "나"]);
  assert.equal(Math.round(ranked.rows[2].coverage), 100);
  assert.equal(ranked.rows[0].saved, true);
  assert.deepEqual(Understand.studyList(ranked).map((r) => r.key), ["마음", "나"]);
  assert.equal(Understand.studyList(ranked, 1).length, 1);
  const sum = Understand.coverageSummary(ranked);
  assert.equal(sum.milestones[sum.milestones.length - 1].all, true);
  assert.equal(sum.reach.find((r) => r.target === 50).n, 1);
  assert.ok(sum.savedPct > 55 && sum.savedPct < 65);
});
