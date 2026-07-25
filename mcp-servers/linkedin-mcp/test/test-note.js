/**
 * اختبارات بناء الـ notes — SESSION_11
 *
 * ⚠️ **مفيش كتابة على الديسك هنا.** الدوال بترجّع نص، والـ I/O عايش
 * في `index.js`. نفس فصل سيشن 07 و 09.
 */

import assert from "assert";
import { parseFrontmatter } from "@caios/shared";
import { buildProfileNote, buildPostNote, postFilename, profileFilename } from "../note.js";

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

const PROFILE = {
  sub: "AbC123",
  personUrn: "urn:li:person:AbC123",
  name: "Abanob Sheref",
  locale: "ar_EG",
  email: "a@b.com",
  emailAvailable: true,
};

const POST = {
  urn: "urn:li:share:7012345678901234567",
  permalink: "https://www.linkedin.com/feed/update/urn:li:share:7012345678901234567/",
  text: "شوفوا \\(الكود\\) ده",
  raw: "شوفوا (الكود) ده",
  visibility: "PUBLIC",
  publishedAt: "2026-07-20T10:00:00.000Z",
};

// ═════════════════════════════════════════════════════════════════════════
section("أسماء الملفات");

test("اسم ملف المنشور فيه التاريخ ومقطع من الـ URN", () => {
  const f = postFilename(POST);
  assert.ok(f.startsWith("2026-07-20"));
  assert.ok(f.endsWith(".md"));
  assert.ok(f.includes("34567"), "لازم يبقى فيه جزء من الـ URN عشان التصادم");
});

test("منشورين في نفس اليوم بنفس أول سطر مبيتصادموش", () => {
  const a = postFilename({ ...POST, urn: "urn:li:share:111111" });
  const b = postFilename({ ...POST, urn: "urn:li:share:222222" });
  assert.notStrictEqual(a, b);
});

test("منشور من غير URN بيتحفظ برضه", () => {
  const f = postFilename({ ...POST, urn: null });
  assert.ok(f.endsWith(".md"));
  assert.ok(!f.includes("undefined") && !f.includes("null"));
});

test("اسم ملف البروفايل ثابت", () => {
  assert.strictEqual(profileFilename(), "profile.md");
});

// ═════════════════════════════════════════════════════════════════════════
section("note البروفايل");

test("الـ frontmatter سليم والـ tags موجودة", () => {
  const md = buildProfileNote({ profile: PROFILE });
  const { meta } = parseFrontmatter(md);
  assert.ok(meta.tags.includes("linkedin"));
  assert.ok(meta.tags.includes("profile"));
  assert.ok(meta.date);
});

test("🔴 التحذير بيقول إن مفيش متابعين — الغياب موسوم مش مخفي", () => {
  const md = buildProfileNote({ profile: PROFILE });
  assert.ok(md.includes("متابعين"), "لازم يقول إن العدد مش متاح");
  assert.ok(md.indexOf("warning") < md.indexOf("| الاسم"), "التحذير فوق الجدول — درس سيشن 08");
});

test("غياب الإيميل بيضيف تحذير مخصوص", () => {
  const md = buildProfileNote({ profile: { ...PROFILE, emailAvailable: false, email: null } });
  assert.ok(md.includes("`email`"), "لازم يقول إن الصلاحية ناقصة مش إن مفيش إيميل");
});

test("الـ wikilinks بتتحط والافتراضي MOC-Social", () => {
  assert.ok(buildProfileNote({ profile: PROFILE }).includes("[[MOC-Social]]"));
  assert.ok(buildProfileNote({ profile: PROFILE, related: ["X"] }).includes("[[X]]"));
});

test("العنوان اللي فيه نقطتين مبيكسرش الـ YAML — درس سيشن 05", () => {
  const md = buildProfileNote({ profile: { ...PROFILE, name: 'Node.js: "الدليل"' } });
  assert.doesNotThrow(() => parseFrontmatter(md));
});

// ═════════════════════════════════════════════════════════════════════════
section("note المنشور");

test("النص الخام بيتحفظ — مش المتهرّب بس", () => {
  const md = buildPostNote({ post: POST, raw: POST.raw });
  assert.ok(md.includes("شوفوا (الكود) ده"), "الخام لازم يكون موجود عشان يتعاد استخدامه");
});

test("🔴 النسختين بيتحفظوا لما يختلفوا", () => {
  const md = buildPostNote({ post: POST, raw: POST.raw });
  assert.ok(md.includes("\\(الكود\\)"), "المتهرّب لازم يتحفظ عشان اللي هيقرا يفهم الفرق");
  assert.ok(md.includes("details"), "المتهرّب في details مش في المتن");
});

test("لما النسختين متطابقتين مفيش تكرار", () => {
  const same = { ...POST, text: "نص عادي", raw: "نص عادي" };
  const md = buildPostNote({ post: same, raw: same.raw });
  assert.ok(!md.includes("details"), "مفيش داعي لـ details لو مفيش فرق");
});

test("🔴 التحذير بيقول إن الـ note هي المصدر الوحيد", () => {
  const md = buildPostNote({ post: POST, raw: POST.raw });
  assert.ok(md.includes("المصدر الوحيد"), "لازم يبان إن مفيش استرجاع من الـ API");
});

test("منشور من غير URN بياخد تحذير مخصوص", () => {
  const md = buildPostNote({ post: { ...POST, urn: null, permalink: null }, raw: POST.raw });
  assert.ok(md.includes("النشر نجح"), "لازم يقول إنه اتنشر عشان محدش يعيد النشر");
});

test("`why` و `notes` بيتحطوا لما يتبعتوا بس", () => {
  const without = buildPostNote({ post: POST, raw: POST.raw });
  assert.ok(!without.includes("ليه المنشور ده"));

  const withWhy = buildPostNote({ post: POST, raw: POST.raw, why: "تجربة" });
  assert.ok(withWhy.includes("ليه المنشور ده"));
  assert.ok(withWhy.includes("تجربة"));
});

test("الـ frontmatter بيتبني والعنوان بيتقص", () => {
  const long = "س".repeat(300);
  const md = buildPostNote({ post: { ...POST, urn: null }, raw: long });
  const { meta } = parseFrontmatter(md);
  assert.ok(meta.title.length <= 80);
});

test("نص فيه backticks مبيكسرش بلوك الكود بشكل صامت", () => {
  const md = buildPostNote({ post: POST, raw: "فيه ``` جوه" });
  assert.doesNotThrow(() => parseFrontmatter(md));
  assert.ok(md.includes("فيه ``` جوه"), "النص لازم يفضل موجود بالكامل");
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
