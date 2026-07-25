/**
 * اختبارات بناء الـ note والعرض — SESSION_07
 *
 * الدرس من سيشن 05: `buildFrontmatter` كان بيكتب النصوص خام، وعاش سليم
 * لحد ما دخلت عناوين يوتيوب فيها نقطتين. الـ queries بتاعت البحث فيها
 * نفس الخطر بالظبط — والزيادة إن المستخدم بيكتبها بإيده، يعني ممكن تحتوي
 * على أي حاجة: نقطتين، هاشتاج، كوتيشن، أقواس مربعة، إيموجي، سطر جديد.
 *
 * فالـ fixtures هنا **متسخة عن قصد** زي fixtures سيشن 06.
 */

import assert from "assert";
import { parseFrontmatter } from "@caios/shared";
import { buildSearchNote, searchNoteFilename, suggestTags, groupBySource } from "../note.js";
import { renderResults, searchOptions } from "../render.js";
import { makeResult } from "../providers/index.js";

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

const results = [
  makeResult({
    title: "Model Context Protocol: An Introduction",
    url: "https://modelcontextprotocol.io/intro",
    snippet: "MCP هو بروتوكول مفتوح بيوحّد إزاي التطبيقات بتدي context للنماذج.",
    date: "2024-11-25",
    provider: "brave",
    rank: 1,
  }),
  makeResult({
    title: "شرح MCP بالعربي [دليل عملي]",
    url: "https://modelcontextprotocol.io/guide",
    snippet: "شرح خطوة بخطوة لبناء MCP server بالـ Node.js على الأقل في 20 دقيقة.",
    provider: "brave",
    rank: 2,
  }),
  makeResult({
    title: "GitHub — servers",
    url: "https://github.com/modelcontextprotocol/servers",
    snippet: "",
    provider: "brave",
    rank: 3,
  }),
];

// ═══════════════════════════════════════════════════════════════════════
section("groupBySource");

test("بيعدّ حسب الـ domain مرتّب تنازلي", () => {
  const g = groupBySource(results);
  assert.strictEqual(g[0].source, "modelcontextprotocol.io");
  assert.strictEqual(g[0].count, 2);
  assert.strictEqual(g.length, 2);
});

test("ترتيب ثابت عند التعادل (أبجدي)", () => {
  const r = [
    makeResult({ title: "a", url: "https://z.com/1", provider: "p" }),
    makeResult({ title: "b", url: "https://a.com/1", provider: "p" }),
  ];
  assert.strictEqual(groupBySource(r)[0].source, "a.com");
});

// ═══════════════════════════════════════════════════════════════════════
section("suggestTags");

test("بيقترح tags بالعدّ من العناوين والـ snippets", () => {
  const tags = suggestTags(results);
  assert.ok(Array.isArray(tags));
  assert.ok(tags.every((t) => typeof t === "string"));
});

test("🐛 stopwords عربية مبتظهرش (باگ سيشن 06)", () => {
  // "على الأقل" موجودة في الـ snippet. `على` بعد الـ normalization بتبقى `علي`،
  // واللي كان مش في القايمة الخام — الباگ ده صاده الـ dogfooding في سيشن 06.
  // الاختبار ده بيقفله من ناحية الـ search كمان.
  const tags = suggestTags(results, { limit: 20 });
  for (const bad of ["على", "علي", "الاقل", "الأقل", "في", "من"]) {
    assert.ok(!tags.includes(bad), `stopword عدّى كـ tag: "${bad}"`);
  }
});

// ═══════════════════════════════════════════════════════════════════════
section("searchNoteFilename");

test("بيحط التاريخ في الأول", () => {
  const f = searchNoteFilename("model context protocol", { date: "2026-07-19" });
  assert.ok(f.startsWith("2026-07-19-"), f);
  assert.ok(f.endsWith(".md"));
});

test("🔴 نفس البحث في يومين مختلفين = ملفين مختلفين", () => {
  // من غير التاريخ، البحث الجديد بيكتب فوق القديم — والمقارنة بين نتايج
  // النهاردة ونتايج الشهر اللي فات هي أهم فايدة من حفظ البحث أصلاً
  const a = searchNoteFilename("نفس البحث", { date: "2026-07-19" });
  const b = searchNoteFilename("نفس البحث", { date: "2026-08-19" });
  assert.notStrictEqual(a, b);
});

test("بيتعامل مع الحروف الممنوعة على ويندوز", () => {
  const f = searchNoteFilename('what is MCP? "protocol" <test> | a/b\\c', { date: "2026-07-19" });
  assert.ok(!/[<>:"/\\|?*]/.test(f.replace(/\.md$/, "")), `فيه حرف ممنوع: ${f}`);
});

test("عربي بيفضل زي ما هو", () => {
  const f = searchNoteFilename("شرح البروتوكول", { date: "2026-07-19" });
  assert.ok(/شرح/.test(f), f);
});

test("query فاضي مبيدّيش اسم فاضي", () => {
  const f = searchNoteFilename("   ", { date: "2026-07-19" });
  assert.ok(f.length > "2026-07-19-.md".length - 1, f);
});

// ═══════════════════════════════════════════════════════════════════════
section("buildSearchNote — الـ frontmatter");

const note = buildSearchNote({
  query: "Model Context Protocol: دليل",
  results,
  summary: "الملخص بتاعي.",
  tags: ["mcp", "protocol"],
  related: ["MOC-Research", "SESSION_06_learned"],
  provider: "brave",
  providerName: "Brave Search API",
  kind: "web",
  date: "2026-07-19",
});

test("الـ frontmatter بيتقري صح", () => {
  const { meta } = parseFrontmatter(note);
  assert.ok(meta && Object.keys(meta).length, "الـ frontmatter مقريش");
});

test("🐛 query فيه نقطتين مبيكسرش الـ YAML (درس سيشن 05)", () => {
  const { meta } = parseFrontmatter(note);
  assert.strictEqual(meta.query, "Model Context Protocol: دليل", `اتكسر: ${meta.query}`);
  assert.strictEqual(meta.title, "بحث: Model Context Protocol: دليل");
});

test("query فيه علامات YAML خطيرة تانية", () => {
  for (const q of ['بحث "مقتبس"', "- بيبدأ بشرطة", "[أقواس]", "{أقواس}", "#هاشتاج", "a: b: c"]) {
    const n = buildSearchNote({ query: q, results: [], summary: "s", date: "2026-07-19" });
    const { meta } = parseFrontmatter(n);
    assert.strictEqual(meta.query, q, `اتكسر على: ${q}`);
  }
});

test("الـ tags بتتنضّف وبتتحط عليها التصنيف", () => {
  const { meta } = parseFrontmatter(note);
  assert.ok(meta.tags.includes("mcp"));
  assert.ok(meta.tags.includes("search"), "tag التصنيف ناقص");
  assert.ok(meta.tags.includes("research"));
});

test("الأخبار بتاخد tag news مش research", () => {
  const n = buildSearchNote({ query: "خبر", results, summary: "s", kind: "news", date: "2026-07-19" });
  const { meta } = parseFrontmatter(n);
  assert.ok(meta.tags.includes("news"));
  assert.ok(!meta.tags.includes("research"));
});

test("العدادات صح", () => {
  const { meta } = parseFrontmatter(note);
  assert.strictEqual(meta.results_count, 3);
  assert.strictEqual(meta.domains_count, 2);
});

test("tags مقترحة بتتحط بس لو الـ AI مبعتش", () => {
  const n = buildSearchNote({ query: "q", results, summary: "s", tags: [], date: "2026-07-19" });
  const { meta } = parseFrontmatter(n);
  assert.ok(meta.tags.length > 2, "مفيش اقتراحات");
});

section("buildSearchNote — المحتوى");

test("فيه wikilinks (الـ style guide بيفرضها)", () => {
  assert.ok(/\[\[MOC-Research\]\]/.test(note));
  assert.ok(/\[\[SESSION_06_learned\]\]/.test(note));
});

test("من غير related → بيرجع لـ MOC-Research", () => {
  const n = buildSearchNote({ query: "q", results, summary: "s", date: "2026-07-19" });
  assert.ok(/\[\[MOC-Research\]\]/.test(n), "مفيش ولا wikilink — مخالف للـ style guide");
});

test("كل الأقسام المطلوبة موجودة", () => {
  for (const h of ["## الملخص", "## النتايج", "## المصادر", "## مرتبط بـ"]) {
    assert.ok(note.includes(h), `القسم ناقص: ${h}`);
  }
});

test("كل النتايج بلينكاتها في الـ note", () => {
  for (const r of results) assert.ok(note.includes(r.url), `اللينك ناقص: ${r.url}`);
});

test("🐛 أقواس مربعة في العنوان متعملش لينك markdown بايظ", () => {
  // "شرح MCP بالعربي [دليل عملي]" جوا [text](url) بيكسر الـ link parsing
  const line = note.split("\n").find((l) => l.includes("دليل عملي"));
  assert.ok(line, "العنوان ضاع");
  assert.ok(/\\\[دليل عملي\\\]/.test(line), `الأقواس متـescapeتش: ${line}`);
});

test("نتيجة من غير snippet بتتعرض بعلامة واضحة", () => {
  assert.ok(/مفيش وصف/.test(note));
});

test("⚠️ تحذير unverified بيظهر فوق قبل النتايج", () => {
  const n = buildSearchNote({
    query: "q", results, summary: "s", confidence: "unverified", date: "2026-07-19",
  });
  const warnAt = n.indexOf("متحققش");
  const firstResult = n.indexOf("## النتايج");
  assert.ok(warnAt > -1, "التحذير مش موجود");
  assert.ok(warnAt < firstResult, "التحذير تحت النتايج — اللي بيقرا هيبني رأيه قبل ما يوصله");
});

test("مفيش نتايج → note سليمة مش بتقع", () => {
  const n = buildSearchNote({ query: "لا شيء", results: [], summary: "مفيش", date: "2026-07-19" });
  const { meta } = parseFrontmatter(n);
  assert.strictEqual(meta.results_count, 0);
  assert.ok(/مفيش نتايج/.test(n));
});

test("من غير ملخص بيقول كده صراحةً مش بيسيب فراغ", () => {
  const n = buildSearchNote({ query: "q", results, summary: "", date: "2026-07-19" });
  assert.ok(/مبعتش/.test(n));
});

test("alsoFrom بيظهر لما نتيجة تيجي من أكتر من محرك", () => {
  const merged = [{ ...results[0], alsoFrom: ["google-cse"] }];
  const n = buildSearchNote({ query: "q", results: merged, summary: "s", date: "2026-07-19" });
  assert.ok(/google-cse/.test(n));
});

// ═══════════════════════════════════════════════════════════════════════
section("renderResults");

test("بيعرض العنوان والعدد والمحرك", () => {
  const out = renderResults({
    query: "بحث", results, providerName: "Brave", provider: "brave",
  });
  assert.ok(out.includes("# 🔎 بحث"));
  assert.ok(out.includes("3 نتيجة"));
  assert.ok(out.includes("Brave"));
});

test("💾 بيعلّم لما النتايج من الـ cache", () => {
  const out = renderResults({ query: "q", results, provider: "p", cached: true });
  assert.ok(/cache/.test(out));
});

test("⚠️ تحذير unverified فوق قبل أي نتيجة", () => {
  const out = renderResults({ query: "q", results, provider: "p", confidence: "unverified" });
  assert.ok(out.indexOf("متحققش") < out.indexOf("## 1."), "التحذير تحت النتايج");
});

test("مفيش تحذير للـ providers الموثّقة", () => {
  const out = renderResults({ query: "q", results, provider: "p", confidence: "documented" });
  assert.ok(!/متحققش/.test(out));
});

test("مفيش نتايج → بيقول الخطوة الجاية مش بس 'مفيش'", () => {
  const out = renderResults({ query: "q", results: [], provider: "p" });
  assert.ok(/مفيش نتايج/.test(out));
  assert.ok(/freshness/.test(out), "مفيش اقتراح للخطوة الجاية");
});

test("أخطاء الـ providers بتظهر مش بتتبلع", () => {
  const out = renderResults({
    query: "q", results, provider: "p",
    errors: [{ provider: "brave", message: "429" }],
  });
  assert.ok(/brave/.test(out) && /429/.test(out));
});

test("الدمج بيتعلّم في الرأس", () => {
  const out = renderResults({
    query: "q", results, provider: "multi", providers: ["brave", "google-cse"],
  });
  assert.ok(/دمج/.test(out));
});

// ═══════════════════════════════════════════════════════════════════════
section("searchOptions — الحدود");

test("limit بيتـclamp بين 1 و 20", () => {
  assert.strictEqual(searchOptions({ limit: 100 }).limit, 20);
  assert.strictEqual(searchOptions({ limit: 0 }).limit, 10, "0 falsy → الافتراضي");
  assert.strictEqual(searchOptions({ limit: -5 }).limit, 1);
  assert.strictEqual(searchOptions({}).limit, 10);
});

test("limit مش رقم → الافتراضي مش NaN", () => {
  assert.strictEqual(searchOptions({ limit: "عشرة" }).limit, 10);
  assert.strictEqual(searchOptions({ limit: null }).limit, 10);
});

test("safe افتراضياً true وبيتقفل صراحةً بس", () => {
  assert.strictEqual(searchOptions({}).safe, true);
  assert.strictEqual(searchOptions({ safe: false }).safe, false);
  assert.strictEqual(searchOptions({ safe: undefined }).safe, true);
});

test("قيم فاضية بترجع undefined مش نص فاضي", () => {
  // "" في الـ URL بتبعت باراميتر فاضي للـ API — وبعض المحركات بترفضه
  assert.strictEqual(searchOptions({ freshness: "" }).freshness, undefined);
  assert.strictEqual(searchOptions({ region: "" }).region, undefined);
});

// ═══════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ❌ ${failed} فشلت`);
console.log("═".repeat(64));
process.exit(failed > 0 ? 1 : 0);
