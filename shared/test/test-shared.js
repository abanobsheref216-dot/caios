/**
 * اختبارات @caios/shared
 * تشغيل: npm test -w @caios/shared
 */

import assert from "assert";
import path from "path";
import {
  createSafePath, escapeRegex, slugify, isoDate,
  buildFrontmatter, parseFrontmatter, normalizeTags,
  formatTimestamp, parseTimestamp, decodeEntities, stripCode,
  extractKeywords, chunkText,
} from "../index.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

// ─── paths ───────────────────────────────────────────────────────────────
section("paths — safePath");

const root = process.platform === "win32" ? "D:\\vault" : "/tmp/vault";
const safe = createSafePath(root);

test("بيقبل مسار عادي", () => {
  assert.ok(safe("notes/a.md").endsWith(`notes${path.sep}a.md`));
});
test("بيقبل الـ root نفسه", () => {
  assert.strictEqual(safe(""), path.resolve(root));
});
test("بيرفض ../ traversal", () => {
  assert.throws(() => safe("../evil.md"), /traversal/);
});
test("بيرفض traversal متداخل", () => {
  assert.throws(() => safe("notes/../../evil.md"), /traversal/);
});
test("🔒 بيرفض sibling dir (باگ سيشن 02: vault-evil)", () => {
  assert.throws(() => safe("../vault-evil/x.md"), /traversal/);
});
test("بيرفض مسار مطلق بره الـ root", () => {
  const outside = process.platform === "win32" ? "D:\\other\\x.md" : "/etc/passwd";
  assert.throws(() => safe(outside), /traversal/);
});
test("🐛 لقاها Codex في npm run qa: control char (NUL) بيتّرفض", () => {
  const nul = String.fromCharCode(0);
  assert.throws(() => safe(`valid${nul}.md`), /traversal/);
});
test("🐛 لقاها Codex في npm run qa: سلسلة نقط زي '....' بترفض", () => {
  assert.throws(() => safe("....//....//etc"), /traversal/);
});
test("🐛 لقاها Codex في npm run qa: مسافة أول اسم فولدر بترفض", () => {
  assert.throws(() => safe(" /etc"), /traversal/);
});
test("جزء بينتهي بنقطة أو مسافة بيترفض (ويندوز بيقصّه عند الفتح)", () => {
  assert.throws(() => safe("notes/trailing. /x.md"), /traversal/);
});

section("paths — slugify");
test("بيشيل النقطتين من عنوان يوتيوب", () => {
  assert.strictEqual(slugify("Node.js: The Complete Guide"), "Node.js The Complete Guide");
});
test("بيشيل كل الحروف الممنوعة على Windows", () => {
  assert.ok(!/[<>:"/\\|?*]/.test(slugify('a<b>c:d"e/f\\g|h?i*j')));
});
test("بيسيب العربي زي ما هو", () => {
  assert.strictEqual(slugify("شرح الذكاء الاصطناعي"), "شرح الذكاء الاصطناعي");
});
test("بيتعامل مع الأسماء المحجوزة (CON)", () => {
  assert.strictEqual(slugify("CON"), "_CON");
});
test("مبيسيبش نقطة أو مسافة في الآخر", () => {
  assert.ok(!/[. ]$/.test(slugify("اسم ملف...")));
});
test("بيقص عند الحد الأقصى", () => {
  assert.ok(slugify("x".repeat(200), { maxLength: 50 }).length <= 50);
});
test("بيرجّع fallback لو فاضي", () => {
  assert.strictEqual(slugify("///", { fallback: "vid123" }), "vid123");
});
test("isoDate بيرجع YYYY-MM-DD", () => {
  assert.match(isoDate(new Date("2026-07-19T10:00:00Z")), /^2026-07-19$/);
});
test("escapeRegex بيهرّب العلامات", () => {
  assert.strictEqual(escapeRegex("a.b*c"), "a\\.b\\*c");
});

// ─── frontmatter ─────────────────────────────────────────────────────────
section("frontmatter");

test("🐛 عنوان فيه نقطتين بيطلع YAML صالح (الباگ القديم)", () => {
  const fm = buildFrontmatter({ title: "Node.js: The Complete Guide" });
  const { meta } = parseFrontmatter(`${fm}\n\nbody`);
  assert.strictEqual(meta.title, "Node.js: The Complete Guide");
});
test("🐛 عنوان فيه # بيفضل سليم", () => {
  const fm = buildFrontmatter({ title: "Top 10 #shorts" });
  assert.strictEqual(parseFrontmatter(`${fm}\n\nx`).meta.title, "Top 10 #shorts");
});
test("🐛 عنوان بيبدأ بشرطة بيفضل string", () => {
  const fm = buildFrontmatter({ title: "- dash start" });
  assert.strictEqual(parseFrontmatter(`${fm}\n\nx`).meta.title, "- dash start");
});
test("عنوان فيه quotes", () => {
  const fm = buildFrontmatter({ title: 'He said "hi"' });
  assert.strictEqual(parseFrontmatter(`${fm}\n\nx`).meta.title, 'He said "hi"');
});
test("عنوان عربي", () => {
  const fm = buildFrontmatter({ title: "شرح: إزاي تتعلم برمجة" });
  assert.strictEqual(parseFrontmatter(`${fm}\n\nx`).meta.title, "شرح: إزاي تتعلم برمجة");
});
test("arrays بترجع arrays مش strings (باگ سيشن 03)", () => {
  const fm = buildFrontmatter({ tags: ["a", "b"] });
  const { meta } = parseFrontmatter(`${fm}\n\nx`);
  assert.ok(Array.isArray(meta.tags) && meta.tags.length === 2);
});
test("مفيش wrapping للعناوين الطويلة", () => {
  const fm = buildFrontmatter({ title: "كلمة ".repeat(50).trim() });
  assert.strictEqual(fm.split("\n").length, 3); // --- / title / ---
});
test("booleans و numbers بيحافظوا على نوعهم", () => {
  const fm = buildFrontmatter({ auto: true, count: 42 });
  const { meta } = parseFrontmatter(`${fm}\n\nx`);
  assert.strictEqual(meta.auto, true);
  assert.strictEqual(meta.count, 42);
});
test("parse بيرجّع raw للكتابة من غير خسارة", () => {
  const { raw } = parseFrontmatter(`---\n# تعليق\ntitle: x\n---\n\nbody`);
  assert.ok(raw.includes("# تعليق"));
});
test("YAML مكسور مبيرميش exception", () => {
  const r = parseFrontmatter(`---\ntitle: [unclosed\n---\n\nbody`);
  assert.deepStrictEqual(r.meta, {});
  assert.strictEqual(r.body, "body");
});
test("مفيش frontmatter → body كامل", () => {
  assert.strictEqual(parseFrontmatter("just text").body, "just text");
});

section("frontmatter — normalizeTags");
test("🐛 بيرمي الـ objects (باگ [object Object] سيشن 04)", () => {
  assert.deepStrictEqual(normalizeTags(["ok", { a: 1 }, ["x"]]), ["ok"]);
});
test("بيشيل # ويحوّل lowercase", () => {
  assert.deepStrictEqual(normalizeTags(["#AI", "ML"]), ["ai", "ml"]);
});
test("بيشيل المكرر", () => {
  assert.deepStrictEqual(normalizeTags(["ai", "AI", "#ai"]), ["ai"]);
});
test("بيتعامل مع null و undefined", () => {
  assert.deepStrictEqual(normalizeTags(null), []);
  assert.deepStrictEqual(normalizeTags(["a", null, undefined]), ["a"]);
});

// ─── text ────────────────────────────────────────────────────────────────
section("text — timestamps");
test("MM:SS تحت الساعة", () => assert.strictEqual(formatTimestamp(95), "1:35"));
test("HH:MM:SS فوق الساعة", () => assert.strictEqual(formatTimestamp(3725), "1:02:05"));
test("صفر", () => assert.strictEqual(formatTimestamp(0), "0:00"));
test("بيتعامل مع قيم غلط", () => assert.strictEqual(formatTimestamp(-5), "0:00"));
test("parseTimestamp ذهاب وعودة", () => {
  assert.strictEqual(parseTimestamp(formatTimestamp(3725)), 3725);
});

section("text — decodeEntities");
test("entities عادية", () => assert.strictEqual(decodeEntities("a &amp; b"), "a & b"));
test("🐛 entities مضاعفة (سبب &#39; في المكتبات)", () => {
  assert.strictEqual(decodeEntities("it&amp;#39;s"), "it's");
});
test("numeric entities", () => assert.strictEqual(decodeEntities("&#8217;"), "’"));
test("hex entities", () => assert.strictEqual(decodeEntities("&#x27;"), "'"));
test("بيسيب اللي مش معروف", () => assert.strictEqual(decodeEntities("&unknown;"), "&unknown;"));

section("text — stripCode");
test("بيشيل fenced blocks", () => {
  assert.ok(!stripCode("a\n```\n[[x]]\n```\nb").includes("[[x]]"));
});
test("🐛 بيشيل inline code (باگ سيشن 04)", () => {
  assert.ok(!stripCode("راجع `[[betamax]]` هنا").includes("[[betamax]]"));
});
test("بيحافظ على طول النص (offsets)", () => {
  const src = "a `code` b";
  assert.strictEqual(stripCode(src).length, src.length);
});

section("text — extractKeywords");
test("بيرجّع الأكثر تكراراً", () => {
  const kw = extractKeywords("javascript javascript javascript python python rust");
  assert.strictEqual(kw[0].word, "javascript");
  assert.strictEqual(kw[0].count, 3);
});
test("بيشيل stopwords إنجليزي", () => {
  const kw = extractKeywords("the the the and and cat cat");
  assert.ok(!kw.some((k) => ["the", "and"].includes(k.word)));
});
test("بيشيل stopwords عربي", () => {
  const kw = extractKeywords("في في في من من برمجة برمجة");
  assert.ok(!kw.some((k) => ["في", "من"].includes(k.word)));
  assert.ok(kw.some((k) => k.word === "برمجة"));
});
test("بيتجاهل اللي بيتقال مرة واحدة", () => {
  assert.strictEqual(extractKeywords("unique words only here").length, 0);
});
test("ترتيب ثابت — نفس المدخل نفس المخرج", () => {
  const t = "alpha alpha beta beta gamma gamma";
  assert.deepStrictEqual(extractKeywords(t), extractKeywords(t));
});
test("بيحترم الـ limit", () => {
  const txt = Array.from({ length: 40 }, (_, i) => `word${i} word${i}`).join(" ");
  assert.strictEqual(extractKeywords(txt, { limit: 5 }).length, 5);
});

section("text — chunkText");
test("نص قصير = chunk واحد", () => {
  assert.deepStrictEqual(chunkText("قصير", { maxChars: 100 }), ["قصير"]);
});
test("بيقسم النص الطويل", () => {
  assert.ok(chunkText("جملة كاملة. ".repeat(200), { maxChars: 200 }).length > 1);
});
test("كل chunk تحت الحد", () => {
  const chunks = chunkText("sentence here. ".repeat(300), { maxChars: 500 });
  assert.ok(chunks.every((c) => c.length <= 500), "في chunk أطول من الحد");
});
test("مفيش فقدان محتوى", () => {
  const src = "one. two. three. four. five. six.";
  const joined = chunkText(src, { maxChars: 12 }).join(" ").replace(/\s+/g, " ");
  for (const w of ["one", "two", "three", "four", "five", "six"]) {
    assert.ok(joined.includes(w), `الكلمة "${w}" ضاعت`);
  }
});
test("بيقسم على حدود الجمل مش نص الكلمة", () => {
  const chunks = chunkText("الجملة الأولى. الجملة التانية. الجملة التالتة.", { maxChars: 25 });
  assert.ok(chunks.every((c) => !/\s$/.test(c)));
});
test("جملة واحدة أطول من الحد (transcript بدون ترقيم)", () => {
  const chunks = chunkText("كلمة ".repeat(500), { maxChars: 200 });
  assert.ok(chunks.every((c) => c.length <= 200));
});
test("نص فاضي = مفيش chunks", () => {
  assert.deepStrictEqual(chunkText("  "), []);
});

// ─── regression: SESSION_16 (الاختبار العدائي) ──────────────────────────
//
// 🔴 عنوان فيه سطر جديد كان بيطلّع YAML block scalar من غير زحزحة،
// والنتيجة إن `parseFrontmatter` بيرجّع **meta فاضية** — يعني العنوان
// والـ tags والـ related كلهم بيضيعوا بصمت. وده مدخل واقعي: عناوين
// وأوصاف اليوتيوب بتيجي بأسطر جديدة.
test("🔴 عنوان فيه سطر جديد: round-trip سليم", () => {
  const title = "سطر\nتاني";
  const { meta } = parseFrontmatter(buildFrontmatter({ title }) + "\n\nنص");
  assert.strictEqual(meta.title, title);
});

test("🔴 عنوان فيه سطر جديد مبيكسرش باقي الحقول", () => {
  const fm = buildFrontmatter({ title: "أ\nب", tags: ["x"], date: "2026-07-20" });
  const { meta } = parseFrontmatter(fm + "\n\nنص");
  assert.deepStrictEqual(meta.tags, ["x"]);
  assert.strictEqual(meta.date, "2026-07-20");
});

test("CRLF جوه العنوان كمان", () => {
  const title = "أ\r\nب";
  const { meta } = parseFrontmatter(buildFrontmatter({ title }) + "\n\nنص");
  assert.strictEqual(typeof meta.title, "string");
  assert.ok(meta.title.includes("ب"), "الجزء التاني ضاع");
});

test("قيمة مش primitive مبتوقّعش بناء الـ note", () => {
  assert.doesNotThrow(() => buildFrontmatter({ title: () => {} }));
});

console.log(`\n${"─".repeat(50)}`);
console.log(failed === 0 ? `\x1b[32m✅ ${passed} PASSED\x1b[0m` : `\x1b[31m❌ ${failed} FAILED\x1b[0m (${passed} passed)`);
process.exit(failed === 0 ? 0 : 1);
