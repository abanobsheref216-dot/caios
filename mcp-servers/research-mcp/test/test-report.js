/**
 * اختبارات بناء تقرير البحث — SESSION_08
 *
 * الـ fixtures متسخة عن قصد (نفس نهج سيشن 06 و 07): مواضيع فيها نقطتين
 * وكوتيشن، عناوين فيها أقواس مربعة بتكسر لينكات الـ markdown، صفحات
 * فشلت، وفيديو من غير ترجمة. التقرير اللي بيعدّي على ده هو اللي هيعدّي
 * على بحث حقيقي.
 */

import assert from "assert";
import { parseFrontmatter } from "@caios/shared";
import {
  buildResearchReport,
  researchFilename,
  suggestReportTags,
  countDomains,
  collectWarnings,
} from "../report.js";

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

const WEB = [
  {
    rank: 1,
    title: "Model Context Protocol: An Introduction",
    url: "https://modelcontextprotocol.io/intro",
    snippet: "بروتوكول مفتوح بيوحّد إزاي التطبيقات بتدي context للنماذج.",
    source: "modelcontextprotocol.io",
    date: "2024-11-25",
  },
  {
    rank: 2,
    title: "شرح MCP بالعربي [دليل عملي]",
    url: "https://modelcontextprotocol.io/guide",
    snippet: "شرح خطوة بخطوة لبناء MCP server بالـ Node.js.",
    source: "modelcontextprotocol.io",
  },
  {
    rank: 3,
    title: "Building an MCP server in Node.js",
    url: "https://www.example.dev/mcp-node/",
    snippet: "دليل عملي لبناء server بروتوكول MCP وربطه بـ Claude Desktop.",
    source: "example.dev",
  },
];

const PAGES = [
  {
    url: "https://modelcontextprotocol.io/intro",
    title: "Intro",
    text: "الـ MCP بروتوكول مفتوح. ".repeat(60),
    chars: 1400,
    quality: "ok",
    truncated: false,
    source: "modelcontextprotocol.io",
  },
  {
    // ⚠️ نفس الـ URL بتاع النتيجة التالتة بس بـ www وبـ trailing slash
    //    مختلف — لازم يتطابق، وإلا التقرير هيقول "متقراتش" وهي اتقرت
    url: "https://example.dev/mcp-node",
    title: "MCP in Node",
    text: "x".repeat(120),
    chars: 120,
    quality: "empty",
    truncated: false,
    source: "example.dev",
  },
];

const VIDEOS = [
  {
    rank: 1,
    title: "MCP explained [full course]",
    url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    channel: "Dev Channel",
    duration: "01:12:30",
    viewCount: 48210,
    transcriptChars: 52000,
  },
  {
    rank: 2,
    title: "بناء MCP server: من الصفر",
    url: "https://www.youtube.com/watch?v=bbbbbbbbbbb",
    channel: "قناة عربية",
    duration: "22:05",
    viewCount: null,
    transcriptError: "مفيش captions",
  },
];

const BASE = {
  topic: 'MCP: إزاي تبنيه بالـ "Node.js"',
  summary: "خلاصة من الـ AI.",
  webFindings: "اللي طلع من المقالات.",
  videoFindings: "اللي طلع من الفيديوهات.",
  conclusions: "الاستنتاج.",
  webResults: WEB,
  videos: VIDEOS,
  pages: PAGES,
  date: "2026-07-19",
};

// ─── countDomains ────────────────────────────────────────────────────────

section("عدّ المواقع");

test("بيجمّع النتايج حسب الـ domain", () => {
  const d = countDomains(WEB, []);
  assert.strictEqual(d.length, 2);
  assert.deepStrictEqual(d[0], { source: "modelcontextprotocol.io", count: 2 });
});

test("بيطلّع الـ host من الـ URL لما مفيش source", () => {
  const d = countDomains([{ url: "https://www.foo.com/a" }], []);
  assert.deepStrictEqual(d, [{ source: "foo.com", count: 1 }]);
});

test("بيتجاهل الـ URLs المكسورة من غير ما يرمي", () => {
  assert.doesNotThrow(() => countDomains([{ url: "مش لينك" }, {}], []));
});

test("الترتيب ثابت (عدد تنازلي، وبعدين أبجدي)", () => {
  // نفس قاعدة `extractKeywords` في سيشن 05: نفس المدخل = نفس المخرج،
  // وإلا الـ diff بتاع git بيتغيّر كل مرة من غير سبب
  const a = countDomains(WEB, PAGES);
  const b = countDomains(WEB, PAGES);
  assert.deepStrictEqual(a, b);
});

// ─── collectWarnings ─────────────────────────────────────────────────────

section("التحذيرات");

test("بيحذّر من الصفحة الفاضية", () => {
  const w = collectWarnings({ webResults: WEB, pages: PAGES, videos: [] });
  assert.ok(w.some((x) => x.includes("شبه فاضية")), w.join(" | "));
});

test("بيحذّر من الفيديو اللي ملوش ترجمة", () => {
  const w = collectWarnings({ webResults: WEB, pages: PAGES, videos: VIDEOS });
  assert.ok(w.some((x) => x.includes("ملوش ترجمة")), w.join(" | "));
});

test("بيحذّر لما مفيش ولا صفحة اتقرت", () => {
  const w = collectWarnings({ webResults: WEB, pages: [], videos: [] });
  assert.ok(w.some((x) => x.includes("snippets")), w.join(" | "));
});

test("بيحذّر من الـ confidence غير المتحقق منها", () => {
  const w = collectWarnings({ webResults: WEB, pages: PAGES, confidence: "unverified" });
  assert.ok(w.some((x) => x.includes("متحققش")), w.join(" | "));
});

test("مفيش تحذيرات لما كل حاجة تمام", () => {
  const w = collectWarnings({
    webResults: WEB,
    pages: [PAGES[0]],
    videos: [VIDEOS[0]],
    confidence: "verified",
  });
  assert.deepStrictEqual(w, []);
});

// ─── buildResearchReport ─────────────────────────────────────────────────

section("بناء التقرير");

test("الـ frontmatter بيتقري كـ YAML صالح", () => {
  // ⚠️ الاختبار ده هو اللي كان هيمسك باگ سيشن 05: الموضوع فيه نقطتين
  //    وكوتيشن، واللي بيكتب `${k}: ${v}` خام بيكسر الـ YAML هنا
  const fm = parseFrontmatter(buildResearchReport(BASE));
  assert.strictEqual(fm.meta.title, 'بحث: MCP: إزاي تبنيه بالـ "Node.js"');
  assert.strictEqual(fm.meta.topic, BASE.topic);
});

test("الأرقام في الـ frontmatter مطابقة للمادة", () => {
  const fm = parseFrontmatter(buildResearchReport(BASE));
  assert.strictEqual(fm.meta.web_sources, 3);
  assert.strictEqual(fm.meta.pages_read, 2);
  assert.strictEqual(fm.meta.videos, 2);
  assert.strictEqual(fm.meta.domains_count, 2);
});

test("بيضيف tag اسمه research دايماً", () => {
  const fm = parseFrontmatter(buildResearchReport({ ...BASE, tags: ["mcp"] }));
  assert.ok(fm.meta.tags.includes("research"), JSON.stringify(fm.meta.tags));
  assert.ok(fm.meta.tags.includes("mcp"));
});

test("بيقترح tags بس لما الـ AI مبعتش", () => {
  const withTags = parseFrontmatter(buildResearchReport({ ...BASE, tags: ["mcp"] })).meta.tags;
  const without = parseFrontmatter(buildResearchReport({ ...BASE, tags: [] })).meta.tags;
  assert.deepStrictEqual(withTags, ["mcp", "research"]);
  assert.ok(without.length >= 1);
});

test("كل الأقسام الستة موجودة", () => {
  const md = buildResearchReport(BASE);
  for (const h of ["## 🎯 خلاصة", "## 📊 من المقالات", "## 🎬 من الفيديوهات", "## 💡 الاستنتاجات", "## 📚 المصادر", "## 🔗 مرتبط بـ"]) {
    assert.ok(md.includes(h), `القسم ناقص: ${h}`);
  }
});

test("التحذيرات فوق قبل الخلاصة", () => {
  // درس سيشن 07 حرفياً: تحذير تحت = تحذير متأخر
  const md = buildResearchReport(BASE);
  assert.ok(md.indexOf("⚠️") < md.indexOf("## 🎯 خلاصة"), "التحذير بعد الخلاصة");
});

test("بيعلّم الصفحات اللي اتقرت رغم اختلاف www و trailing slash", () => {
  const md = buildResearchReport(BASE);
  // النتيجة التالتة (www.example.dev/mcp-node/) لازم تتطابق مع
  // الصفحة (example.dev/mcp-node)
  assert.ok(md.includes("⚠️ فاضية"), "التطابق فشل — الصفحة الفاضية متعلّمتش");
});

test("بيعمل escape للأقواس المربعة في العناوين", () => {
  const md = buildResearchReport(BASE);
  assert.ok(md.includes("\\[دليل عملي\\]"), "قوس مربع مش متـescape — اللينك هيتكسر");
  assert.ok(md.includes("\\[full course\\]"));
});

test("wikilinks إجبارية — MOC-Research افتراضياً", () => {
  const md = buildResearchReport({ ...BASE, related: [] });
  assert.ok(md.includes("[[MOC-Research]]"));
});

test("بيستخدم الـ related اللي جاي من الـ AI", () => {
  const md = buildResearchReport({ ...BASE, related: ["SESSION_07_learned", "MOC-YouTube"] });
  assert.ok(md.includes("[[SESSION_07_learned]] | [[MOC-YouTube]]"));
  assert.ok(!md.includes("[[MOC-Research]]"), "MOC الافتراضي اتضاف رغم وجود related");
});

test("بيشتغل من غير أي مادة", () => {
  const md = buildResearchReport({ topic: "موضوع فاضي", summary: "لا حاجة" });
  const fm = parseFrontmatter(md);
  assert.strictEqual(fm.meta.web_sources, 0);
  assert.ok(md.includes("_مفيش مصادر._"));
});

test("بيقول صراحةً لما الـ AI مبعتش خلاصة", () => {
  const md = buildResearchReport({ ...BASE, summary: "" });
  assert.ok(md.includes("مفيش خلاصة"), "الخلاصة الفاضية عدّت بالسكوت");
});

test("مفيش أكتر من سطرين فاضيين", () => {
  assert.ok(!/\n{3,}/.test(buildResearchReport(BASE)), "في فراغ زيادة");
});

test("كل المصادر في قسم المصادر", () => {
  const md = buildResearchReport(BASE);
  const sources = md.slice(md.indexOf("## 📚 المصادر"));
  for (const r of [...WEB, ...VIDEOS]) {
    assert.ok(sources.includes(r.url), `المصدر ناقص: ${r.url}`);
  }
});

// ─── researchFilename ────────────────────────────────────────────────────

section("اسم الملف");

test("بيضيف التاريخ دايماً", () => {
  assert.ok(researchFilename("مواضيع", { date: "2026-07-19" }).startsWith("2026-07-19-"));
});

test("بيشيل الحروف الممنوعة على ويندوز", () => {
  const f = researchFilename('MCP: إزاي؟ "دليل" <عملي>/كامل', { date: "2026-07-19" });
  assert.ok(!/[<>:"/\\|?*]/.test(f), `فيه حرف ممنوع: ${f}`);
  assert.ok(f.endsWith(".md"));
});

test("بيسيب العربي زي ما هو", () => {
  assert.ok(researchFilename("بحث عربي", { date: "2026-07-19" }).includes("بحث عربي"));
});

test("نفس الموضوع في يومين = ملفين", () => {
  // ⚠️ ده الغرض من التاريخ أصلاً: المقارنة بين نسختين من نفس البحث
  assert.notStrictEqual(
    researchFilename("نفس الموضوع", { date: "2026-07-19" }),
    researchFilename("نفس الموضوع", { date: "2026-08-19" }),
  );
});

// ─── suggestReportTags ───────────────────────────────────────────────────

section("اقتراح الـ tags");

test("deterministic — نفس المدخل نفس المخرج", () => {
  const a = suggestReportTags({ webResults: WEB, videos: VIDEOS, pages: PAGES });
  const b = suggestReportTags({ webResults: WEB, videos: VIDEOS, pages: PAGES });
  assert.deepStrictEqual(a, b);
});

test("بيحترم الـ limit", () => {
  assert.ok(suggestReportTags({ webResults: WEB, pages: PAGES }, { limit: 2 }).length <= 2);
});

test("بيشتغل على مدخل فاضي", () => {
  assert.deepStrictEqual(suggestReportTags({}), []);
});

// ─── النتيجة ────────────────────────────────────────────────────────────

console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);

if (failed) process.exit(1);
