/**
 * اختبارات youtube-mcp — كلها offline
 *
 * الـ network محقون من بره (fetchPage / fetchTimedText) فالاختبارات
 * بتشتغل من غير إنترنت وبنفس النتيجة كل مرة. الـ fixtures مبنية على
 * الشكل الحقيقي للـ ytInitialPlayerResponse والـ timedtext.
 *
 * ⚠️ لكن: الاختبارات دي بتثبت إن الـ parsing صح — **مش** إن يوتيوب لسه
 * بيرجّع الشكل ده. الدرس بتاع سيشن 04. التحقق الحقيقي في dogfood.js.
 */

import assert from "assert";
import {
  extractVideoId, extractPlayerResponse, extractVideoInfo, extractCaptionTracks,
  pickTrack, parseTimedTextXml, parseTimedTextJson3, segmentsToText,
  parseChapters, segmentsByChapter, createTranscriptClient, TranscriptError,
} from "../transcript.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
async function testAsync(name, fn) {
  try { await fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

// ─── Fixtures ────────────────────────────────────────────────────────────

const PLAYER = {
  videoDetails: {
    videoId: "dQw4w9WgXcQ",
    title: "Node.js: The Complete Guide",
    author: "Test Channel",
    channelId: "UC123",
    lengthSeconds: "3725",
    viewCount: "1234567",
    shortDescription:
      "شرح كامل\n\n00:00 المقدمة\n01:30 التنصيب\n05:00 أول برنامج\n10:15 الخلاصة\n\nرابط: https://x.com",
    keywords: ["node", "javascript"],
  },
  microformat: { playerMicroformatRenderer: { publishDate: "2026-01-15", ownerChannelName: "Test Channel" } },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        { languageCode: "en", name: { simpleText: "English" }, baseUrl: "https://t/en" },
        { languageCode: "ar", name: { simpleText: "Arabic (auto)" }, kind: "asr", baseUrl: "https://t/ar" },
        { languageCode: "en-GB", name: { simpleText: "English (UK)" }, baseUrl: "https://t/engb" },
      ],
    },
  },
  playabilityStatus: { status: "OK" },
};

const html = (obj) => `<html><script>var ytInitialPlayerResponse = ${JSON.stringify(obj)};var x=1;</script></html>`;

const XML = `<?xml version="1.0"?><transcript>
<text start="0" dur="2.5">Hello it&amp;#39;s me</text>
<text start="2.5" dur="3">this is a &amp;quot;test&amp;quot;</text>
<text start="5.5" dur="2">this is a &amp;quot;test&amp;quot;</text>
<text start="7.5" dur="2"></text>
<text start="9.5" dur="2">أهلاً بيك</text>
</transcript>`;

const JSON3 = JSON.stringify({
  events: [
    { tStartMs: 0, dDurationMs: 2500, segs: [{ utf8: "Hello " }, { utf8: "world" }] },
    { tStartMs: 2500, dDurationMs: 3000, segs: [{ utf8: "second line" }] },
    { tStartMs: 5500, dDurationMs: 100 },
  ],
});

// ─── extractVideoId ──────────────────────────────────────────────────────
section("extractVideoId");

test("watch?v=", () => assert.strictEqual(extractVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("youtu.be", () => assert.strictEqual(extractVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("shorts", () => assert.strictEqual(extractVideoId("https://youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("embed", () => assert.strictEqual(extractVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("live", () => assert.strictEqual(extractVideoId("https://www.youtube.com/live/dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("ID خام", () => assert.strictEqual(extractVideoId("dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("m. mobile", () => assert.strictEqual(extractVideoId("https://m.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("nocookie", () => assert.strictEqual(extractVideoId("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("مع timestamp و playlist", () => {
  assert.strictEqual(extractVideoId("https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL1"), "dQw4w9WgXcQ");
});
test("من غير https", () => assert.strictEqual(extractVideoId("youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ"));
test("🔒 بيرفض دومين تاني", () => {
  assert.throws(() => extractVideoId("https://evil.com/watch?v=dQw4w9WgXcQ"), /مش يوتيوب/);
});
test("🔒 بيرفض ID بطول غلط", () => {
  assert.throws(() => extractVideoId("https://youtube.com/watch?v=short"), TranscriptError);
});
test("بيرفض نص فاضي", () => assert.throws(() => extractVideoId(""), /مفيش رابط/));
test("بيرفض هري", () => assert.throws(() => extractVideoId("مش لينك خالص"), TranscriptError));

// ─── extractPlayerResponse ───────────────────────────────────────────────
section("extractPlayerResponse — عدّ الأقواس");

test("بيطلّع JSON صحيح", () => {
  assert.strictEqual(extractPlayerResponse(html(PLAYER)).videoDetails.videoId, "dQw4w9WgXcQ");
});
test("🐛 أقواس جوا strings مبتلخبطوش العدّاد", () => {
  const p = extractPlayerResponse(html({ videoDetails: { title: "a } b { c", videoId: "x" } }));
  assert.strictEqual(p.videoDetails.title, "a } b { c");
});
test("🐛 escaped quotes جوا strings", () => {
  const p = extractPlayerResponse(html({ videoDetails: { title: 'say \\"hi\\" }' } }));
  assert.ok(p !== null);
});
test("بيرجّع null لو مفيش marker (صفحة bot-protection)", () => {
  assert.strictEqual(extractPlayerResponse("<html>Verify you are human</html>"), null);
});
test("بيرجّع null لو الـ JSON ناقص", () => {
  assert.strictEqual(extractPlayerResponse("ytInitialPlayerResponse = {\"a\": "), null);
});

// ─── info + tracks ───────────────────────────────────────────────────────
section("extractVideoInfo");

test("بيطلّع الحقول الأساسية", () => {
  const i = extractVideoInfo(PLAYER);
  assert.strictEqual(i.title, "Node.js: The Complete Guide");
  assert.strictEqual(i.channel, "Test Channel");
  assert.strictEqual(i.durationSeconds, 3725);
  assert.strictEqual(i.duration, "1:02:05");
  assert.strictEqual(i.viewCount, 1234567);
});
test("بيتعامل مع player فاضي", () => {
  const i = extractVideoInfo({});
  assert.strictEqual(i.title, null);
  assert.strictEqual(i.duration, "0:00");
});

section("captionTracks + pickTrack");

test("بيقرا كل الـ tracks", () => assert.strictEqual(extractCaptionTracks(PLAYER).length, 3));
test("بيعلّم على الـ auto-generated", () => {
  const t = extractCaptionTracks(PLAYER);
  assert.strictEqual(t.find((x) => x.languageCode === "ar").isAutoGenerated, true);
  assert.strictEqual(t.find((x) => x.languageCode === "en").isAutoGenerated, false);
});
test("بيرجّع [] لو مفيش captions", () => assert.deepStrictEqual(extractCaptionTracks({}), []));

const tracks = extractCaptionTracks(PLAYER);
test("بيفضّل العربي حسب preferred", () => {
  assert.strictEqual(pickTrack(tracks, { preferred: ["ar", "en"] }).languageCode, "ar");
});
test("🎯 بيفضّل اليدوي على التلقائي في نفس اللغة", () => {
  const both = [
    { languageCode: "en", isAutoGenerated: true, baseUrl: "a" },
    { languageCode: "en", isAutoGenerated: false, baseUrl: "b" },
  ];
  assert.strictEqual(pickTrack(both, { preferred: ["en"] }).baseUrl, "b");
});
test("بيطابق اللهجة (en-GB لطلب en)", () => {
  const only = [{ languageCode: "en-GB", isAutoGenerated: false }];
  assert.strictEqual(pickTrack(only, { language: "en" }).languageCode, "en-GB");
});
test("🎯 بيرجّع null للغة مش موجودة (مش لغة تانية بالغلط)", () => {
  assert.strictEqual(pickTrack(tracks, { language: "fr" }), null);
});
test("بيرجّع null لقايمة فاضية", () => assert.strictEqual(pickTrack([]), null));

// ─── parsing ─────────────────────────────────────────────────────────────
section("parseTimedTextXml");

const segs = parseTimedTextXml(XML);
test("بيقرا الـ segments", () => assert.strictEqual(segs.length, 4)); // الفاضي اتشال
test("🐛 بيفك الـ entities المضاعفة", () => assert.strictEqual(segs[0].text, "Hello it's me"));
test("بيفك quot", () => assert.ok(segs[1].text.includes('"test"')));
test("بيشيل الـ segments الفاضية", () => assert.ok(segs.every((s) => s.text.length > 0)));
test("بيحسب end", () => assert.strictEqual(segs[0].end, 2.5));
test("بيتعامل مع العربي", () => assert.strictEqual(segs[3].text, "أهلاً بيك"));
test("XML فاضي = []", () => assert.deepStrictEqual(parseTimedTextXml(""), []));

section("parseTimedTextJson3");
const j3 = parseTimedTextJson3(JSON3);
test("بيجمّع الـ segs", () => assert.strictEqual(j3[0].text, "Hello world"));
test("بيحوّل ms لثواني", () => assert.strictEqual(j3[1].start, 2.5));
test("بيتخطى events من غير segs", () => assert.strictEqual(j3.length, 2));

section("segmentsToText");
test("🐛 بيشيل التكرار المتتالي (auto-captions)", () => {
  const text = segmentsToText(segs);
  assert.strictEqual(text.split('"test"').length - 1, 1, "التكرار مااتشالش");
});
test("بيحط timestamps لما نطلبها", () => {
  assert.ok(segmentsToText(segs, { withTimestamps: true }).includes("[0:00]"));
});
test("من غير timestamps افتراضياً", () => assert.ok(!segmentsToText(segs).includes("[0:00]")));
test("segments فاضية = نص فاضي", () => assert.strictEqual(segmentsToText([]), ""));

// ─── chapters ────────────────────────────────────────────────────────────
section("parseChapters");

const chapters = parseChapters(PLAYER.videoDetails.shortDescription, 3725);
test("بيقرا الـ 4 chapters", () => assert.strictEqual(chapters.length, 4));
test("أول واحد من 00:00", () => assert.strictEqual(chapters[0].start, 0));
test("بيقرا العنوان العربي", () => assert.strictEqual(chapters[0].title, "المقدمة"));
test("بيحوّل MM:SS لثواني", () => assert.strictEqual(chapters[1].start, 90));
test("🎯 بيرفض لو أقل من 3 (قاعدة يوتيوب)", () => {
  assert.deepStrictEqual(parseChapters("00:00 بداية\n01:00 نهاية"), []);
});
test("🎯 بيرفض لو مبيبدأش من 00:00 (قاعدة يوتيوب)", () => {
  assert.deepStrictEqual(parseChapters("01:00 a\n02:00 b\n03:00 c"), []);
});
test("🎯 بيرفض التوقيتات غير التصاعدية", () => {
  assert.deepStrictEqual(parseChapters("00:00 a\n05:00 b\n02:00 c"), []);
});
test("بيرفض اللي بعد نهاية الفيديو", () => {
  assert.deepStrictEqual(parseChapters("00:00 a\n01:00 b\n99:00 c", 120), []);
});
test("بيقبل HH:MM:SS", () => {
  const c = parseChapters("00:00 a\n01:00:00 b\n02:00:00 c");
  assert.strictEqual(c[1].start, 3600);
});
test("بيقبل الأشكال المزخرفة (- • النقطتين)", () => {
  const c = parseChapters("- 00:00 - a\n- 01:00 - b\n- 02:00 - c");
  assert.strictEqual(c.length, 3);
});
test("وصف من غير chapters = []", () => {
  assert.deepStrictEqual(parseChapters("مفيش توقيتات هنا خالص"), []);
});

// ─── الشرط التالت: 10 ثواني على الأقل ───────────────────────────────────
// اتنسي في أول نسخة، والـ dogfooding كشفه على "Me at the zoo" (19 ثانية)
test("🐛 بيرفض فاصل أقل من 10 ثواني (باگ الـ dogfooding)", () => {
  // ده وصف "Me at the zoo" بالحرف — 00:00→00:05 = 5 ثواني بس
  assert.deepStrictEqual(parseChapters("00:00 Intro\n00:05 The cool thing\n00:17 End", 19), []);
});
test("🐛 بيرفض لو آخر chapter أقصر من 10 ثواني", () => {
  assert.deepStrictEqual(parseChapters("00:00 a\n00:30 b\n01:00 c", 65), []);
});
test("بيقبل الفواصل الكبيرة", () => {
  assert.strictEqual(parseChapters("00:00 a\n00:30 b\n01:00 c", 3600).length, 3);
});
test("بيقبل فاصل 10 ثواني بالظبط (الحد مش أقل منه)", () => {
  assert.strictEqual(parseChapters("00:00 a\n00:10 b\n00:20 c", 600).length, 3);
});
test("مدة مجهولة → مبنرفضش الأخير", () => {
  assert.strictEqual(parseChapters("00:00 a\n00:30 b\n01:00 c").length, 3);
});

section("segmentsByChapter");
test("بيوزّع الـ segments صح", () => {
  const s = [
    { start: 0, text: "intro" }, { start: 50, text: "still intro" },
    { start: 95, text: "install" }, { start: 310, text: "code" },
  ];
  const ch = segmentsByChapter(s, chapters);
  assert.strictEqual(ch[0].segmentCount, 2);
  assert.strictEqual(ch[1].segmentCount, 1);
  assert.ok(ch[0].text.includes("intro"));
});
test("مفيش chapters = []", () => assert.deepStrictEqual(segmentsByChapter([{ start: 0, text: "x" }], []), []));

// ─── الـ client بالكامل (بشبكة وهمية) ────────────────────────────────────
section("createTranscriptClient — end to end");

const client = createTranscriptClient({
  fetchPage: async () => html(PLAYER),
  fetchTimedText: async (url) => (url.includes("fmt=json3") ? JSON3 : XML),
});

await testAsync("getTranscript بيرجّع كل حاجة", async () => {
  const t = await client.getTranscript("https://youtu.be/dQw4w9WgXcQ");
  assert.strictEqual(t.title, "Node.js: The Complete Guide");
  assert.strictEqual(t.videoId, "dQw4w9WgXcQ");
  assert.ok(t.text.length > 0);
  assert.strictEqual(t.chapters.length, 4);
  assert.ok(t.wordCount > 0);
});

await testAsync("بيفضّل json3", async () => {
  const t = await client.getTranscript("dQw4w9WgXcQ");
  assert.ok(t.text.includes("Hello world"), "مااستخدمش json3");
});

await testAsync("بيرجع للـ XML لو json3 فشل", async () => {
  const c = createTranscriptClient({
    fetchPage: async () => html(PLAYER),
    fetchTimedText: async (url) => {
      if (url.includes("json3")) throw new Error("500");
      return XML;
    },
  });
  assert.ok((await c.getTranscript("dQw4w9WgXcQ")).text.includes("Hello it's me"));
});

await testAsync("🎯 NO_PLAYER_RESPONSE لصفحة الـ bot-protection", async () => {
  const c = createTranscriptClient({ fetchPage: async () => "<html>Verify you're human</html>" });
  await assert.rejects(() => c.getTranscript("dQw4w9WgXcQ"), (e) => {
    assert.strictEqual(e.code, "NO_PLAYER_RESPONSE");
    assert.ok(e.hint.includes("bot protection"), "الـ hint مش بيوضّح السبب");
    return true;
  });
});

await testAsync("🎯 NO_CAPTIONS مختلف عن NO_PLAYER_RESPONSE", async () => {
  const c = createTranscriptClient({
    fetchPage: async () => html({ ...PLAYER, captions: undefined }),
  });
  await assert.rejects(() => c.getTranscript("dQw4w9WgXcQ"), (e) => e.code === "NO_CAPTIONS");
});

await testAsync("NOT_PLAYABLE للفيديو الخاص", async () => {
  const c = createTranscriptClient({
    fetchPage: async () =>
      html({ ...PLAYER, playabilityStatus: { status: "LOGIN_REQUIRED", reason: "فيديو خاص" } }),
  });
  await assert.rejects(() => c.getTranscript("dQw4w9WgXcQ"), (e) => e.code === "NOT_PLAYABLE");
});

await testAsync("LANGUAGE_NOT_AVAILABLE بيقول المتاح إيه", async () => {
  await assert.rejects(() => client.getTranscript("dQw4w9WgXcQ", { language: "fr" }), (e) => {
    assert.strictEqual(e.code, "LANGUAGE_NOT_AVAILABLE");
    assert.ok(e.hint.includes("en"), "الـ hint مش فيه اللغات المتاحة");
    return true;
  });
});

await testAsync("EMPTY_TRANSCRIPT لو الـ track رجع فاضي", async () => {
  const c = createTranscriptClient({
    fetchPage: async () => html(PLAYER),
    fetchTimedText: async () => "<transcript></transcript>",
  });
  await assert.rejects(() => c.getTranscript("dQw4w9WgXcQ"), (e) => e.code === "EMPTY_TRANSCRIPT");
});

await testAsync("بيختار اللغة المطلوبة", async () => {
  assert.strictEqual((await client.getTranscript("dQw4w9WgXcQ", { language: "en" })).language, "en");
});

await testAsync("بيعلّم على الـ auto-captions", async () => {
  assert.strictEqual((await client.getTranscript("dQw4w9WgXcQ", { language: "ar" })).isAutoGenerated, true);
});

console.log(`\n${"─".repeat(50)}`);
console.log(failed === 0 ? `\x1b[32m✅ ${passed} PASSED\x1b[0m` : `\x1b[31m❌ ${failed} FAILED\x1b[0m (${passed} passed)`);
process.exit(failed === 0 ? 0 : 1);
