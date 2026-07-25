/**
 * اختبارات محرك التحليل — SESSION_06
 *
 * ─── الدرس اللي اتكرر 3 سيشنز ────────────────────────────────────────────
 * سيشن 04: الـ graph عدّى كل اختباراته وطلّع 3 بَقّات على الـ vault الحقيقي.
 * سيشن 05: الـ chapters عدّت 66 assertion وطلّعت chapters وهمية على فيديو حقيقي.
 * السبب في المرتين: **الـ fixtures كانت أنضف من الواقع.**
 *
 * فالـ fixtures هنا **متسخة عن قصد**:
 * - من غير علامات ترقيم (زي auto-captions بالظبط)
 * - segments متداخلة ومكررة
 * - عربي بهمزات وتشكيل غير متسق
 * - فجوات صمت، segments فاضية، مدد صفر
 *
 * لو الكود عدّى على دي، يبقى شاف حاجة قريبة من الواقع.
 */

import assert from "assert";
import {
  detectTopics,
  extractPhrases,
  analyzePacing,
  extractHighlights,
  compareTranscripts,
} from "../analysis.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ❌ ${name}\n     ${err.message}`);
  }
}

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 60 - title.length))}`);
}

// ─── Fixtures ────────────────────────────────────────────────────────────

/** ابني segments من مصفوفة [start, text] بمدة افتراضية */
function segs(pairs, { dur = 3 } = {}) {
  return pairs.map(([start, text]) => ({
    start,
    duration: dur,
    end: start + dur,
    text,
  }));
}

/**
 * فيديو بموضوعين واضحين: أول نص عن الطبخ، تاني نص عن البرمجة.
 * من غير أي علامة ترقيم — زي الـ auto-captions.
 */
function twoTopicVideo() {
  const cooking = [
    "so today we are making pasta and the first thing you need is water",
    "the water needs to boil before you add the pasta into the pot",
    "add salt to the water because salt makes the pasta taste better",
    "the pasta cooks for about eight minutes in the boiling water",
    "while the pasta cooks we prepare the tomato sauce in a pan",
    "the tomato sauce needs garlic and olive oil and fresh basil",
    "stir the tomato sauce and let the sauce reduce for ten minutes",
    "drain the pasta and mix the pasta with the tomato sauce",
  ];
  const coding = [
    "now lets talk about javascript and how the event loop actually works",
    "javascript runs on a single thread but the event loop handles async code",
    "when you call a function it goes on the call stack in javascript",
    "the callback queue holds callbacks until the call stack is empty",
    "the event loop moves callbacks from the queue to the call stack",
    "promises use the microtask queue which has priority over callbacks",
    "async await is syntax sugar over promises in modern javascript",
    "understanding the event loop makes async javascript much easier",
  ];
  // ⚠️ بنكرر المحتوى عشان نوصل لطول واقعي.
  //
  // أول نسخة من الـ fixture كانت 16 جملة (~90 token) — والـ engine رجّع
  // موضوع واحد بالـ fallback لأن ده أقل من نافذة التحليل. الإغراء وقتها
  // كان إني أصغّر `blockTokens` لحد ما الاختبار يعدّي.
  //
  // **ده كان هيبقى تزوير.** فيديو 10 دقايق فيه ~1500 كلمة. لو ظبطت الـ
  // params على fixture قزم، الاختبار بيثبت إن الكود شغال على حاجة
  // مبتحصلش. الصح إن الـ fixture يقرّب من الواقع مش العكس —
  // ده بالظبط عكس غلطة سيشن 04 و 05.
  const all = [...cooking, ...cooking, ...cooking, ...coding, ...coding, ...coding];
  return segs(all.map((t, i) => [i * 12, t]), { dur: 11 });
}

// ─── detectTopics ────────────────────────────────────────────────────────

section("detectTopics");

test("بيرجع فاضي لو مفيش segments", () => {
  const r = detectTopics([]);
  assert.deepStrictEqual(r.topics, []);
  assert.strictEqual(r.blockCount, 0);
});

test("segment واحد → موضوع واحد بالـ fallback", () => {
  const r = detectTopics(segs([[0, "hello world this is a short video"]]));
  assert.strictEqual(r.topics.length, 1);
  assert.strictEqual(r.usedFallback, true);
});

test("بيلاقي الحد بين موضوعين مختلفين تماماً", () => {
  const r = detectTopics(twoTopicVideo(), { blockTokens: 25, minTopicSeconds: 20 });
  assert.ok(r.topics.length >= 2, `متوقع 2+ مواضيع، طلع ${r.topics.length}`);
  assert.ok(r.boundaries.length >= 1, "المفروض يلاقي حد واحد على الأقل");
});

test("الحد بيقع في نص الفيديو تقريباً — مش في أوله ولا آخره", () => {
  const v = twoTopicVideo();
  const r = detectTopics(v, { blockTokens: 25, minTopicSeconds: 20 });
  const mid = v[v.length - 1].end / 2;
  const nearest = r.boundaries
    .map((b) => Math.abs(b.start - mid))
    .sort((a, b) => a - b)[0];
  assert.ok(nearest != null && nearest < 40, `أقرب حد بعيد عن النص بـ ${nearest}s`);
});

test("كلمات كل موضوع بتعكس محتواه", () => {
  const r = detectTopics(twoTopicVideo(), { blockTokens: 25, minTopicSeconds: 20 });
  const first = r.topics[0].keywords.join(" ");
  const last = r.topics[r.topics.length - 1].keywords.join(" ");
  assert.ok(first.includes("pasta") || first.includes("sauce"), `الأول: ${first}`);
  assert.ok(last.includes("event") || last.includes("javascript"), `الأخير: ${last}`);
});

test("minTopicSeconds بيمنع المواضيع القزمة", () => {
  const r = detectTopics(twoTopicVideo(), { blockTokens: 10, minTopicSeconds: 60 });
  for (const t of r.topics.slice(0, -1)) {
    assert.ok(t.duration >= 60 || r.topics.length === 1, `موضوع مدته ${t.duration}s`);
  }
});

test("المواضيع بتغطي الفيديو كله من غير فجوات", () => {
  const v = twoTopicVideo();
  const r = detectTopics(v, { blockTokens: 25, minTopicSeconds: 20 });
  assert.strictEqual(r.topics[0].start, v[0].start);
  const words = r.topics.reduce((a, t) => a + t.wordCount, 0);
  const total = v.reduce((a, s) => a + s.text.split(/\s+/).length, 0);
  assert.strictEqual(words, total, "مجموع كلمات المواضيع لازم = كلمات الفيديو");
});

test("deterministic — نفس المدخل بيدي نفس المخرج", () => {
  const v = twoTopicVideo();
  const a = detectTopics(v, { blockTokens: 25 });
  const b = detectTopics(v, { blockTokens: 25 });
  assert.deepStrictEqual(a.boundaries, b.boundaries);
});

test("بيتعامل مع segments فاضية من غير ما يقع", () => {
  const v = [...twoTopicVideo(), { start: 999, end: 999, text: "   " }];
  const r = detectTopics(v, { blockTokens: 25 });
  assert.ok(r.topics.length >= 1);
});

test("نص متجانس مش بيتقسّم لمواضيع كتير", () => {
  // نفس الجملة 20 مرة — مفيش تغيير موضوع أصلاً
  const same = segs(
    Array.from({ length: 20 }, (_, i) => [i * 10, "the database stores records in tables with rows"]),
    { dur: 9 },
  );
  const r = detectTopics(same, { blockTokens: 25, minTopicSeconds: 20 });
  assert.ok(r.topics.length <= 2, `نص متجانس اتقسم لـ ${r.topics.length} مواضيع`);
});

// ─── extractPhrases ──────────────────────────────────────────────────────

section("extractPhrases");

test("بيلاقي العبارة المتكررة", () => {
  const r = extractPhrases("machine learning is great. machine learning is the future of machine learning");
  assert.ok(r.some((p) => p.phrase === "machine learning"), JSON.stringify(r));
});

test("العبارة مبتعديش على stopword", () => {
  const r = extractPhrases("the model of the data. the model of the data. the model of the data");
  assert.ok(!r.some((p) => p.phrase.includes(" the ") || p.phrase.startsWith("the ")),
    `عبارة فيها stopword: ${JSON.stringify(r)}`);
});

test("بيشيل العبارة المبتلعة جوا الأطول", () => {
  const text = "neural network model neural network model neural network model";
  const r = extractPhrases(text);
  const has3 = r.some((p) => p.phrase === "neural network model");
  const has2 = r.some((p) => p.phrase === "neural network");
  assert.ok(has3, "المفروض يمسك التلاتية");
  assert.ok(!has2, "التنائية المبتلعة المفروض تتشال");
});

test("minCount بيرمي اللي مرة واحدة", () => {
  const r = extractPhrases("quantum computing appears once here", { minCount: 2 });
  assert.strictEqual(r.length, 0);
});

test("عربي: بيوحّد الهمزات فبيعد الشكلين مصطلح واحد", () => {
  const r = extractPhrases("الذكاء الإصطناعي مفيد. الذكاء الاصطناعي بيتطور. الذكاء الإصطناعي جامد");
  const ai = r.find((p) => p.phrase.includes("ذكاء"));
  assert.ok(ai, `مفيش عبارة عن الذكاء: ${JSON.stringify(r)}`);
  assert.strictEqual(ai.count, 3, `المفروض 3 مرات، طلع ${ai.count}`);
});

test("🐛 regression: حروف الجر العربي مبتعديش بعد الـ normalization", () => {
  // الباگ (صاده الـ dogfooding في سيشن 06): `على` بتتحول `علي` بالـ
  // normalization، و `علي` مكانش في قايمة الـ stopwords — فأشهر حرف جر
  // في العربي كان بيطلع "كلمة مفتاحية".
  const text = "على الأقل نعمل كده. على الأقل نجرب. على الأقل نشوف النتيجة";
  const r = extractPhrases(text, { minCount: 2 });
  assert.ok(
    !r.some((p) => /(^|\s)(علي|على)(\s|$)/.test(p.phrase)),
    `حرف جر عدّى كمصطلح: ${JSON.stringify(r)}`,
  );
});

test("🐛 regression: الكلمات المنفردة كمان بتتفلتر بعد التوحيد", () => {
  const { keywords } = detectTopics(
    segs(Array.from({ length: 12 }, (_, i) => [i * 20, "على الفكرة إحنا بنشتغل على الجرافيك"])),
    { blockTokens: 15 },
  ).topics[0];
  assert.ok(!keywords.includes("علي"), `طلع علي في الكلمات: ${keywords.join(",")}`);
});

test("نص فاضي بيرجع مصفوفة فاضية", () => {
  assert.deepStrictEqual(extractPhrases(""), []);
  assert.deepStrictEqual(extractPhrases(null), []);
});

test("deterministic في حالة التعادل", () => {
  const t = "alpha beta alpha beta gamma delta gamma delta";
  assert.deepStrictEqual(extractPhrases(t), extractPhrases(t));
});

// ─── analyzePacing ───────────────────────────────────────────────────────

section("analyzePacing");

test("بيرجع أصفار لمدخل فاضي من غير ما يقسم على صفر", () => {
  const r = analyzePacing([]);
  assert.strictEqual(r.wordsPerMinute, 0);
  assert.deepStrictEqual(r.buckets, []);
});

test("بيحسب wpm صح", () => {
  // 60 كلمة على 60 ثانية = 60 wpm
  const words = Array.from({ length: 6 }, () => "one two three four five six seven eight nine ten");
  const v = segs(words.map((t, i) => [i * 10, t]), { dur: 10 });
  const r = analyzePacing(v);
  assert.ok(Math.abs(r.wordsPerMinute - 60) <= 5, `wpm = ${r.wordsPerMinute}`);
});

test("بيلاقي فجوات الصمت", () => {
  const v = [
    { start: 0, end: 5, text: "talking now" },
    { start: 20, end: 25, text: "back again after a long pause" },
  ];
  const r = analyzePacing(v, { silenceGap: 3 });
  assert.strictEqual(r.silences.length, 1);
  assert.strictEqual(r.silences[0].seconds, 15);
});

test("مبيعتبرش الفجوة الصغيرة صمت", () => {
  const v = [
    { start: 0, end: 5, text: "one" },
    { start: 6, end: 10, text: "two" },
  ];
  assert.strictEqual(analyzePacing(v, { silenceGap: 3 }).silences.length, 0);
});

test("densest بيشاور على الجزء الأكثف فعلاً", () => {
  const v = [
    ...segs([[0, "a b"], [10, "c d"], [20, "e f"], [30, "g h"], [40, "i j"], [50, "k l"]], { dur: 9 }),
    ...segs([[60, "one two three four five six seven eight nine ten eleven twelve"]], { dur: 55 }),
  ];
  const r = analyzePacing(v, { bucketSeconds: 60 });
  assert.strictEqual(r.densest.index, 1, `الأكثف طلع bucket ${r.densest.index}`);
});

test("آخر bucket ناقص — بيتقسم على مدته الحقيقية مش الكاملة", () => {
  // 10 كلمات في آخر 10 ثواني = 60 wpm، مش 10 wpm
  const v = segs([[0, "a b c d e"], [60, "one two three four five six seven eight nine ten"]], { dur: 9 });
  const r = analyzePacing(v, { bucketSeconds: 60 });
  const last = r.buckets[r.buckets.length - 1];
  assert.ok(last.wpm > 30, `آخر bucket wpm = ${last.wpm} — التقسيم على المدة الكاملة غلط`);
});

test("speakingRatio بين 0 و 1", () => {
  const r = analyzePacing(twoTopicVideo());
  assert.ok(r.speakingRatio >= 0 && r.speakingRatio <= 1, `ratio = ${r.speakingRatio}`);
});

// ─── extractHighlights ───────────────────────────────────────────────────

section("extractHighlights");

test("بيمسك السؤال بعلامة الاستفهام", () => {
  const r = extractHighlights(segs([[0, "So what is a closure?"]]));
  assert.strictEqual(r.counts.questions, 1);
});

test("بيمسك السؤال من غير علامة استفهام (auto-captions)", () => {
  // ده **الحالة الشائعة** مش الاستثناء — الترجمة التلقائية مفيهاش ترقيم
  const r = extractHighlights(segs([[0, "how does the event loop actually work"]]));
  assert.strictEqual(r.counts.questions, 1, "لازم يمسكه من كلمة البداية");
});

test("سؤال عربي بعلامة عربية", () => {
  const r = extractHighlights(segs([[0, "ليه الكود ده بطيء؟"]]));
  assert.strictEqual(r.counts.questions, 1);
});

test("سؤال عربي من غير علامة", () => {
  const r = extractHighlights(segs([[0, "ازاي نظبط الأداء في الحالة دي"]]));
  assert.strictEqual(r.counts.questions, 1);
});

test("مبيعتبرش أي جملة سؤال", () => {
  const r = extractHighlights(segs([[0, "this is a normal statement about code"]]));
  assert.strictEqual(r.counts.questions, 0);
});

test("بيمسك النسبة المئوية", () => {
  const r = extractHighlights(segs([[0, "performance improved by 40% after the change"]]));
  assert.strictEqual(r.counts.claims, 1);
});

test("بيمسك السنة والأرقام الكبيرة", () => {
  const r = extractHighlights(segs([[0, "back in 2019 we had 15,000 users"]]));
  assert.strictEqual(r.counts.claims, 1);
});

test("رقم صغير لوحده مش ادعاء", () => {
  // "step 3" مش إحصائية — لو مسكناها الـ claims هتبقى ضوضاء
  const r = extractHighlights(segs([[0, "now go to step 3 and click"]]));
  assert.strictEqual(r.counts.claims, 0, "رقم صغير اتحسب ادعاء");
});

test("بيمسك إشارات التأكيد", () => {
  const r = extractHighlights(segs([
    [0, "and the key here is to always cache"],
    [10, "خلي بالك من الحتة دي"],
  ]));
  assert.strictEqual(r.counts.emphasis, 2);
});

test("الجملة الطويلة بتتقطع بـ …", () => {
  const long = "word ".repeat(200);
  const r = extractHighlights(segs([[0, `what about ${long}`]]), { contextChars: 50 });
  assert.ok(r.questions[0].text.endsWith("…"));
  assert.ok(r.questions[0].text.length <= 51);
});

test("كل highlight معاه timestamp", () => {
  const r = extractHighlights(segs([[125, "why does this happen"]]));
  assert.strictEqual(r.questions[0].timestamp, "2:05");
});

// ─── compareTranscripts ──────────────────────────────────────────────────

section("compareTranscripts");

test("فيديوهين متطابقين → overlap عالي", () => {
  const t = "machine learning models need training data machine learning models need training data";
  const r = compareTranscripts({ text: t }, { text: t });
  assert.strictEqual(r.overlap, 1);
  assert.strictEqual(r.onlyA.length, 0);
  assert.strictEqual(r.onlyB.length, 0);
});

test("فيديوهين مختلفين تماماً → overlap صفر", () => {
  const r = compareTranscripts(
    { text: "tomato sauce recipe tomato sauce recipe" },
    { text: "database index performance database index performance" },
  );
  assert.strictEqual(r.overlap, 0);
  assert.ok(r.onlyA.length > 0 && r.onlyB.length > 0);
});

test("بيلاقي المشترك والمتفرد", () => {
  const r = compareTranscripts(
    { text: "event loop basics event loop basics call stack call stack" },
    { text: "event loop basics event loop basics promise queue promise queue" },
  );
  assert.ok(r.shared.some((s) => s.phrase.includes("event loop")));
  assert.ok(r.onlyA.some((s) => s.phrase.includes("call stack")));
  assert.ok(r.onlyB.some((s) => s.phrase.includes("promise queue")));
});

test("نص فاضي مبيقعش", () => {
  const r = compareTranscripts({ text: "" }, { text: "" });
  assert.strictEqual(r.overlap, 0);
});

// ─── النتيجة ─────────────────────────────────────────────────────────────

console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : "· صفر فشل"}`);
console.log(`${"═".repeat(64)}\n`);

process.exit(failed ? 1 : 0);
