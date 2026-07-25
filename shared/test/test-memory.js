/**
 * اختبارات مقسّم الذاكرة
 * تشغيل: node test/test-memory.js
 *
 * ⚠️ الـ fixtures هنا **مقصوصة حرفياً من `memory/context.md` الحقيقي**
 * (1109 سطر، 2026-07-20) — مش من صنعي. نفس مستوى ثقة سيشن 13.
 *
 * العناوين محفوظة بالحرف بما فيها الإيموچي والمسافات، عشان الاختبار
 * يقيس التصنيف على **المدخل الحقيقي** مش على شكل مثالي.
 */

import assert from "assert";
import {
  buildMemory,
  splitSections,
  extractPreamble,
  classify,
  RULES,
  KEPT,
} from "../memory.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

const AT = "2026-07-20";

// ─── fixtures حقيقية من context.md ───────────────────────────────────────

/** عناوين حقيقية بالحرف — منسوخة من الملف */
const REAL_HEADINGS = {
  state: [
    "🔄 الحالة الحالية",
    "⏳ اللي جاي",
  ],
  open: [
    "🟡 المعلّق من سيشن 13",
    "🟡 المعلّق من سيشن 12",
    "🟡 المعلّق الأكبر (من سيشن 09 — لسه مفتوح)",
    "🟡 معلّق من سيشن 08 (لسه مفتوح)",
    "🟡 المعلّقات القديمة (لسه مفتوحة)",
    "🔧 Technical Debt — instagram-mcp (سيشن 09)",
    "🔧 Technical Debt — search-mcp (سيشن 07)",
    "🔧 Technical Debt — research-mcp (سيشن 08)",
    "🔧 Technical Debt (الباقي بعد SESSION_06)",
  ],
  lesson: [
    "⚠️ درس مهم من SESSION_10",
    "⚠️ درس مهم من SESSION_09",
    "⚠️ درس مهم من SESSION_08",
    "⚠️ درس مهم من SESSION_07",
    "⚠️ درس مهم من SESSION_06",
    "⚠️ درس مهم من SESSION_05",
    "⚠️ درس مهم من SESSION_04",
    "⚠️ درس مهم من SESSION_03",
    "⚠️ درس مهم من SESSION_02",
  ],
  reference: [
    "📁 مسارات مهمة",
    "⚠️ ملاحظات مهمة",
    "✅ Setup مكتمل",
    "🔴 مهم جداً — Meta عندها **واجهتين** لانستجرام",
  ],
  decision: [
    "🟢 القرار المعماري: **مفيش social-mcp — والقرار ده اتأكّد**",
  ],
  history: [
    "✅ سيشن 13 — Social Dashboard",
    "✅ سيشن 12 — الخطة اتشالت، والمعلّق الأكبر اتقفل",
    "✅ سيشن 11 — LinkedIn (نشر بس، والسكوب اتقلّم قبل الكود)",
    "✅ سيشن 10 — الطريق للتوكن بقى خطوة واحدة",
    "✅ اللي اتعمل",
  ],
};

/**
 * 🔴 الفخ الحقيقي: قسم تاريخ **جوّاه** معلّق مفتوح.
 * ده مقصوص من الملف الحقيقي — سيشن 13 خالصة (✅) وجوّاها بنود لسه
 * مفتوحة (🟡). لو الأرشفة ورثت، البنود دي كانت هتختفي.
 */
const NESTED_FIXTURE = `# 📍 Current Context — CAIOS

> **آخر تحديث:** 2026-07-20

---

## ✅ سيشن 13 — Social Dashboard

**36 assertion جديدة** (shared بقى 92 ✅).

### 🟢 القرار المعماري: **مفيش social-mcp — والقرار ده اتأكّد**

SocialBu متوصّل بـ Claude مباشرة.

### 🟡 المعلّق من سيشن 13

- 🟡 **الداشبورد متفتحتش في Obsidian** — الرندر اتفحص كنص بس
- 🟡 **المقارنة عبر الزمن مبنتش** — فيه لقطة واحدة لحد دلوقتي.

---

## ⚠️ درس مهم من SESSION_09

**\`0\` و \`null\` قرارين مختلفين — والفرق بنى نص الـ server.**

---

## 🔄 الحالة الحالية

**المشروع:** CAIOS — Claude AI Operating System
**التالي:** SESSION_14 — Memory System
`;

/**
 * 🔴 فخ تاني حقيقي: `context.md` فيه كتل \`\`\`markdown جوّاها headings.
 * ده مقصوص من `SESSION_14_Memory_System.md` اللي بنفس الشكل.
 */
const FENCE_FIXTURE = `## 🔄 الحالة الحالية

مثال على القالب:

\`\`\`markdown
# Context — {{date}}

## أنا في إيه دلوقتي؟
{{current_focus}}

## المشاريع الجارية
{{active_projects}}
\`\`\`

خلاص القالب.

## ⚠️ درس مهم من SESSION_05

**اقرا حدود الـ API قبل ما تخطط عليه.**
`;

// ─── 1. التصنيف على العناوين الحقيقية ────────────────────────────────────

section("1. التصنيف — عناوين حقيقية من context.md");

for (const [kind, headings] of Object.entries(REAL_HEADINGS)) {
  for (const h of headings) {
    test(`"${h.slice(0, 42)}" → ${kind}`, () => {
      assert.strictEqual(classify(h), kind);
    });
  }
}

test("عنوان مش معروف → unclassified مش history", () => {
  // 🔴 لو الافتراضي كان history، القسم ده كان هيختفي من غير ما حد يعرف
  assert.strictEqual(classify("🎨 حاجة جديدة خالص"), "unclassified");
});

test("العنوان بيتنضّف من الـ # قبل التصنيف", () => {
  assert.strictEqual(classify("## 🔄 الحالة الحالية"), "state");
  assert.strictEqual(classify("### 🟡 المعلّق من سيشن 13"), "open");
});

test("عنوان فاضي/null مبيرميش", () => {
  assert.strictEqual(classify(""), "unclassified");
  assert.strictEqual(classify(null), "unclassified");
  assert.strictEqual(classify(undefined), "unclassified");
});

// ─── 2. ترتيب القواعد — أخطر جزء ────────────────────────────────────────

section("2. ترتيب القواعد");

test("🔴 «🟡 المعلّق من سيشن 13» → open مش history", () => {
  // فيه كلمة «سيشن»، بس العلامة 🟡. لو قاعدة الـ history كسبت،
  // ده كان اتأرشف — يعني شغل ناقص يختفي جوّه سيشن خالصة.
  assert.strictEqual(classify("🟡 المعلّق من سيشن 13"), "open");
});

test("🔴🔴 «✅ سيشن 12 — ... والمعلّق الأكبر اتقفل» → history مش open", () => {
  // ده العنوان اللي كسر أول نسخة من القواعد. فيه كلمة «المعلّق»
  // وهو بيقول **اتقفل**. البحث عن الكلمة في أي مكان في السطر بيقرا
  // عكس المعنى ويخلّي قسم خالص يبان مفتوح للأبد.
  assert.strictEqual(
    classify("✅ سيشن 12 — الخطة اتشالت، والمعلّق الأكبر اتقفل"),
    "history"
  );
});

test("🔴 العلامة أول السطر هي اللي بتحكم مش الكلمة في نصه", () => {
  // نفس الكلمة، علامتين مختلفتين، تصنيفين مختلفين
  assert.strictEqual(classify("🟡 المعلّق الأكبر"), "open");
  assert.strictEqual(classify("✅ المعلّق الأكبر اتقفل"), "history");
});

test("🔴 «✅ Setup مكتمل» → reference مش history", () => {
  // بيبدأ بـ ✅ زي أقسام التاريخ بالظبط — بس ده مرجع لسه بيتقرا.
  // عشان كده قاعدة الـ reference لازم تكون **قبل** الـ history.
  assert.strictEqual(classify("✅ Setup مكتمل"), "reference");
});

test("🔴 «⚠️ درس مهم من SESSION_10» → lesson مش history", () => {
  assert.strictEqual(classify("⚠️ درس مهم من SESSION_10"), "lesson");
});

test("🔴 «⚠️ ملاحظات مهمة» → reference مش lesson", () => {
  // نفس الإيموچي ⚠️ بتاع الدروس — فالإيموچي لوحده مش كفاية هنا
  assert.strictEqual(classify("⚠️ ملاحظات مهمة"), "reference");
});

test("ترتيب RULES: lesson و reference قبل history", () => {
  const idx = (k) => RULES.findIndex((r) => r.kind === k);
  assert.ok(idx("lesson") < idx("history"), "lesson لازم قبل history");
  assert.ok(idx("reference") < idx("history"), "reference لازم قبل history");
  assert.ok(idx("open") < idx("history"), "open لازم قبل history");
});

// ─── 3. التقسيم ─────────────────────────────────────────────────────────

section("3. splitSections");

test("بيقسّم على ## و ### مع بعض", () => {
  const s = splitSections(NESTED_FIXTURE);
  const headings = s.map((x) => x.heading);
  assert.ok(headings.some((h) => h.includes("سيشن 13 — Social Dashboard")));
  assert.ok(headings.some((h) => h.includes("المعلّق من سيشن 13")));
});

test("🔴 المعلّق الجوّاني بياخد تصنيفه هو مش تصنيف أبوه", () => {
  const s = splitSections(NESTED_FIXTURE);
  const parent = s.find((x) => x.heading.includes("سيشن 13 — Social Dashboard"));
  const child = s.find((x) => x.heading.includes("المعلّق من سيشن 13"));
  assert.strictEqual(parent.kind, "history");
  assert.strictEqual(child.kind, "open");
});

test("بيحفظ الـ level صح", () => {
  const s = splitSections(NESTED_FIXTURE);
  assert.strictEqual(s.find((x) => x.heading.includes("سيشن 13 —")).level, 2);
  assert.strictEqual(s.find((x) => x.heading.includes("المعلّق من سيشن 13")).level, 3);
});

test("🔴 headings جوّه code fence مش بتتحسب أقسام", () => {
  const s = splitSections(FENCE_FIXTURE);
  const headings = s.map((x) => x.heading);
  assert.ok(
    !headings.some((h) => h.includes("أنا في إيه دلوقتي")),
    "heading من جوّه ``` اتحسب قسم — الملف هيتقسّم في نص كتلة كود"
  );
  assert.ok(
    !headings.some((h) => h.includes("المشاريع الجارية")),
    "heading تاني من جوّه ``` اتحسب قسم"
  );
});

test("محتوى الـ fence بيفضل جوّه القسم بتاعه", () => {
  const s = splitSections(FENCE_FIXTURE);
  const state = s.find((x) => x.heading.includes("الحالة الحالية"));
  assert.ok(state.body.join("\n").includes("{{current_focus}}"));
  assert.ok(state.body.join("\n").includes("خلاص القالب"));
});

test("🔴 الابن غير المصنّف بيورث تصنيف أبوه", () => {
  // `### 🔴🔴 أهم حاجة في السيشن` جوّه `## ✅ سيشن 12` = تفصيلة تاريخية
  const md = `## ✅ سيشن 12 — تصحيح المسار

كلام.

### 🔴🔴 أهم حاجة في السيشن: النداءات الحقيقية كانت موجودة

تفصيلة تاريخية.
`;
  const s = splitSections(md);
  const child = s.find((x) => x.heading.includes("أهم حاجة"));
  assert.strictEqual(child.kind, "history");
  assert.strictEqual(child.ownKind, "unclassified");
  assert.strictEqual(child.inherited, true);
});

test("🔴 الابن اللي بيعلن علامته بيكسر الوراثة", () => {
  const s = splitSections(NESTED_FIXTURE);
  const child = s.find((x) => x.heading.includes("المعلّق من سيشن 13"));
  assert.strictEqual(child.kind, "open");
  assert.strictEqual(child.inherited, false, "ماكانش المفروض يورث — عنده علامة 🟡");
});

test("ابن جوّه أب مش مصنّف بيفضل unclassified", () => {
  const md = `## 🎨 أب ملوش قاعدة

كلام.

### 🎨 ابن ملوش قاعدة

كلام تاني.
`;
  const s = splitSections(md);
  assert.strictEqual(s[0].kind, "unclassified");
  assert.strictEqual(s[1].kind, "unclassified");
  assert.strictEqual(s[1].inherited, false);
});

test("`##` جديد بيصفّر الوراثة", () => {
  const md = `## ✅ سيشن 12

### 🔴 تفصيلة

## 🔄 الحالة الحالية

### 📸 أدوات
`;
  const s = splitSections(md);
  assert.strictEqual(s.find((x) => x.heading.includes("تفصيلة")).kind, "history");
  assert.strictEqual(s.find((x) => x.heading.includes("أدوات")).kind, "state");
});

test("مدخل فاضي بيرجّع array فاضية", () => {
  assert.deepStrictEqual(splitSections(""), []);
  assert.deepStrictEqual(splitSections(null), []);
});

test("`#` (level 1) مش بيبدأ قسم", () => {
  const s = splitSections("# عنوان رئيسي\n\nكلام\n\n## قسم\n\nتاني");
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].heading, "قسم");
});

// ─── 4. buildMemory ─────────────────────────────────────────────────────

section("4. buildMemory");

test("بيرمي من غير generatedAt", () => {
  assert.throws(
    () => buildMemory({ markdown: NESTED_FIXTURE }),
    (e) => e.message.includes("generatedAt")
  );
});

test("state فيه الحالة والمعلّق", () => {
  const { state } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(state.includes("الحالة الحالية"));
  assert.ok(state.includes("المعلّق من سيشن 13"));
});

test("🔴 state مفهوش الدروس ولا التاريخ", () => {
  const { state } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(!state.includes("درس مهم من SESSION_09"));
  assert.ok(!state.includes("Social Dashboard"));
});

test("archive فيه الدروس والتاريخ", () => {
  const { archive } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(archive.includes("درس مهم من SESSION_09"));
  assert.ok(archive.includes("Social Dashboard"));
});

test("🔴 محتوى المعلّق الجوّاني موجود في state بالكامل", () => {
  const { state } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(state.includes("الداشبورد متفتحتش في Obsidian"));
  assert.ok(state.includes("المقارنة عبر الزمن مبنتش"));
});

test("archive فيه frontmatter صالح", () => {
  const { archive } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(archive.startsWith("---\n"));
  assert.ok(archive.includes("tags: [caios, memory, archive]"));
  assert.ok(archive.includes(`date: ${AT}`));
});

test("archive فيه wikilinks", () => {
  const { archive } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(archive.includes("[[MOC-Memory]]"));
  assert.ok(archive.includes("[[SESSION_14_learned]]"));
});

test("الاتنين بينتهوا بسطر جديد", () => {
  const { state, archive } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(state.endsWith("\n"));
  assert.ok(archive.endsWith("\n"));
});

// ─── 5. الأقسام غير المصنّفة ────────────────────────────────────────────

section("5. غير المصنّف — الافتراضي الآمن");

const UNKNOWN_FIXTURE = `## 🔄 الحالة الحالية

كلام.

## 🎨 قسم جديد ملوش قاعدة

معلومة مهمة جداً متضيعش.
`;

test("🔴 القسم غير المصنّف بيفضل في state مش بيتأرشف", () => {
  const { state, archive } = buildMemory({ markdown: UNKNOWN_FIXTURE, generatedAt: AT });
  assert.ok(state.includes("معلومة مهمة جداً متضيعش"));
  assert.ok(!archive.includes("معلومة مهمة جداً متضيعش"));
});

test("بيتحط تحذير باسم القسم", () => {
  const { state } = buildMemory({ markdown: UNKNOWN_FIXTURE, generatedAt: AT });
  assert.ok(state.includes("أقسام متصنّفتش"));
  assert.ok(state.includes("قسم جديد ملوش قاعدة"));
});

test("🔴 التحذير بيختفي لوحده لما كل الأقسام تتصنّف", () => {
  // التحذير بيتولّد من الحالة مش مكتوب ثابت — لو فضل ظاهر على ملف
  // نضيف، الناس هتتعلّم تتجاهله وهو بيقول حاجة حقيقية بعدين
  const { state } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(!state.includes("أقسام متصنّفتش"));
});

test("🔴 القرار المعماري بيفضل ظاهر مش بيتأرشف", () => {
  // «مفيش social-mcp» قرار سارٍ. لو اتأرشف مع التاريخ، سيشن جاية
  // ممكن تعيد بناء الحاجة اللي اتشالت عن قصد.
  const { state, archive } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(state.includes("مفيش social-mcp"));
  assert.ok(!archive.includes("مفيش social-mcp"));
});

test("unclassified في التقرير بالأسماء", () => {
  const { report } = buildMemory({ markdown: UNKNOWN_FIXTURE, generatedAt: AT });
  assert.strictEqual(report.unclassified.length, 1);
  assert.ok(report.unclassified[0].includes("قسم جديد"));
});

// ─── 5ب. الـ preamble ───────────────────────────────────────────────────

section("5ب. الـ preamble — الشيل المعلَن");

test("extractPreamble بياخد اللي قبل أول ##", () => {
  const p = extractPreamble(NESTED_FIXTURE);
  assert.ok(p.join("\n").includes("# 📍 Current Context — CAIOS"));
  assert.ok(!p.join("\n").includes("سيشن 13 — Social Dashboard"));
});

test("🔴 الـ preamble المتشال بيترجع في التقرير مش بيختفي", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(report.preambleDropped.length > 0);
  assert.ok(report.preambleDropped.some((l) => l.includes("Current Context")));
});

test("preambleDropped مفهوش سطور فاضية", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.ok(report.preambleDropped.every((l) => l.trim() !== ""));
});

test("ملف بيبدأ بـ ## على طول → preamble فاضي", () => {
  const { report } = buildMemory({
    markdown: "## 🔄 الحالة الحالية\n\nكلام.\n",
    generatedAt: AT,
  });
  assert.strictEqual(report.preambleDropped.length, 0);
});

test("extractPreamble بيحترم الـ code fence", () => {
  const p = extractPreamble("مقدمة\n\n```\n## مش heading\n```\n\n## heading حقيقي\n");
  assert.ok(p.join("\n").includes("## مش heading"), "الـ fence اتكسر");
  assert.ok(!p.join("\n").includes("heading حقيقي"));
});

// ─── 6. التقرير والميزانية ──────────────────────────────────────────────

section("6. التقرير والميزانية");

test("العد بيتطابق: kept + archived = total", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(
    report.keptSections + report.archivedSections,
    report.totalSections
  );
});

test("byKind بيعد كل التصنيفات", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(report.byKind.history, 1);
  assert.strictEqual(report.byKind.open, 1);
  assert.strictEqual(report.byKind.lesson, 1);
  assert.strictEqual(report.byKind.state, 1);
});

test("overBudget = false على ملف صغير", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(report.overBudget, false);
});

test("🔴 overBudget = true لما يتعدّى — بيرجع كحقيقة مش بيرمي", () => {
  // الدالة نقية: بتقول الحقيقة والـ caller هو اللي يقرر يفشل ولا لأ
  const { report, state } = buildMemory({
    markdown: NESTED_FIXTURE,
    generatedAt: AT,
    budget: 3,
  });
  assert.strictEqual(report.overBudget, true);
  assert.ok(state.length > 0, "المخرج بيتبني برضه — القرار مش هنا");
});

test("stateLines بيطابق العد الحقيقي", () => {
  const { state, report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(report.stateLines, state.split("\n").length);
});

test("budget الافتراضي 200", () => {
  const { report } = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(report.budget, 200);
});

// ─── 7. الثبات ──────────────────────────────────────────────────────────

section("7. الثبات — نفس المدخل = نفس المخرج");

test("النداء مرتين بيدي نفس النتيجة بالظبط", () => {
  const a = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  const b = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  assert.strictEqual(a.state, b.state);
  assert.strictEqual(a.archive, b.archive);
});

test("🔴 idempotent: تشغيل على المخرج مبيأرشفش تاني", () => {
  // لو الـ state اتقسّم تاني، مفروض يفضل زي ما هو — مفيش حاجة تتأرشف.
  // من غير الخاصية دي، كل تشغيل بياكل من الذاكرة.
  const first = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  const second = buildMemory({ markdown: first.state, generatedAt: AT });
  assert.strictEqual(
    second.report.archivedSections,
    0,
    "تشغيل تاني أرشف حاجة — الذاكرة بتتآكل مع كل build"
  );
});

test("🔴🔴 idempotent: المخرج **مبيكبرش** مع التكرار", () => {
  // الاختبار اللي فوق كان بيقيس الأرشفة وعدّى، والملف الحقيقي كان
  // بيكبر 12% كل build من تراكم الفواصل `---`. خاصيتين مختلفتين.
  const a = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  const b = buildMemory({ markdown: a.state, generatedAt: AT });
  const c = buildMemory({ markdown: b.state, generatedAt: AT });
  assert.strictEqual(b.state, c.state, "التشغيلة التالتة غيّرت المخرج");
  assert.ok(
    b.report.stateLines <= a.report.stateLines,
    `الملف كبر: ${a.report.stateLines} → ${b.report.stateLines}`
  );
});

test("🔴 الفواصل `---` مبتتراكمش في آخر الأقسام", () => {
  const a = buildMemory({ markdown: NESTED_FIXTURE, generatedAt: AT });
  const b = buildMemory({ markdown: a.state, generatedAt: AT });
  const count = (s) => (s.match(/^-{3,}$/gm) || []).length;
  assert.strictEqual(count(b.state), count(a.state), "عدد الفواصل زاد");
});

test("KEPT فيها unclassified", () => {
  assert.ok(KEPT.has("unclassified"), "غير المصنّف لازم يتحفظ مش يتأرشف");
  assert.ok(!KEPT.has("history"));
  assert.ok(!KEPT.has("lesson"));
});

// ─── النتيجة ────────────────────────────────────────────────────────────

console.log(`\n${"─".repeat(50)}`);
console.log(`✅ نجح: ${passed}   ❌ فشل: ${failed}`);
if (failed > 0) process.exit(1);
