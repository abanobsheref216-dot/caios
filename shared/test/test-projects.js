/**
 * اختبارات نظام البروجيكتس
 * تشغيل: node test/test-projects.js
 *
 * ⚠️ الاختبارات دي بتختبر المدخلات اللي **تخيلناها**. الدرس المتكرر
 * عبر 6 سيشنز إن الواقع بيدخّل حاجات متخيلناهاش — عشان كده فيه
 * `bin/qa.js` بيضرب نفس الدوال بمدخلات عدائية.
 */

import assert from "assert";
import {
  validateProjectName,
  buildProject,
  buildProjectsIndex,
  PROJECT_KINDS,
  RESERVED_SLUGS,
  DEFAULT_KIND,
} from "../projects.js";
import { parseFrontmatter } from "../frontmatter.js";
import { classify } from "../memory.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

const AT = "2026-07-20";
const build = (over = {}) =>
  buildProject({ name: "تجربة", slug: "تجربة", generatedAt: AT, ...over });
const fileAt = (p, res) => res.files.find((f) => f.path === p);

// ─── التحقق من الأسماء ──────────────────────────────────────────────────
section("🔤 validateProjectName");

test("اسم عربي عادي بيعدّي", () => {
  const r = validateProjectName("مساعد المحتوى");
  assert.ok(r.ok, r.errors.join());
  assert.strictEqual(r.slug, "مساعد-المحتوى");
});

test("🔴 المسافات بتبقى `-` — عشان الأمر ميحتاجش كوتيشن في PowerShell", () => {
  for (const input of ["a b c", "a  b", " a b ", "a\tb"]) {
    const r = validateProjectName(input);
    assert.ok(!/\s/.test(r.slug), `مسافة عدّت في "${r.slug}" من "${input}"`);
  }
});

test("مفيش `-` مكرر ولا في الأول ولا الآخر", () => {
  for (const input of ["a   b", "--a--", "a - - b"]) {
    const r = validateProjectName(input);
    assert.ok(!/--/.test(r.slug), `\`--\` في "${r.slug}"`);
    assert.ok(!/^-|-$/.test(r.slug), `\`-\` على الطرف في "${r.slug}"`);
  }
});

test("الاسم المعروض بيفضل بمسافاته — الـ slug بس اللي بيتغيّر", () => {
  const r = validateProjectName("مساعد المحتوى");
  assert.strictEqual(r.name, "مساعد المحتوى");
});

test("اسم إنجليزي عادي بيعدّي", () => {
  assert.ok(validateProjectName("my-project").ok);
});

test("الاسم الفاضي بيترفض", () => {
  const r = validateProjectName("");
  assert.ok(!r.ok);
  assert.match(r.errors[0], /فاضي/);
});

test("null و undefined بيترفضوا من غير ما يرموا", () => {
  assert.ok(!validateProjectName(null).ok);
  assert.ok(!validateProjectName(undefined).ok);
});

test("المسافات لوحدها بتترفض", () => {
  assert.ok(!validateProjectName("     ").ok);
});

test("🔴 path traversal بيتفلتر — مش بيوصل لـ slug", () => {
  const r = validateProjectName("../../etc/passwd");
  // slugify بيشيل الـ `/` — المهم إن الناتج مفيهوش separator
  assert.ok(!r.slug.includes("/"), `تسرّب separator: ${r.slug}`);
  assert.ok(!r.slug.includes("\\"), `تسرّب separator: ${r.slug}`);
});

test("🔴 الحروف الممنوعة على ويندوز بتتشال", () => {
  const r = validateProjectName('a<b>c:d"e|f?g*h');
  for (const ch of ['<', '>', ':', '"', '|', '?', '*']) {
    assert.ok(!r.slug.includes(ch), `${ch} عدّى في "${r.slug}"`);
  }
});

test("🔴 الأسماء المحجوزة على ويندوز (CON) بتتعالج", () => {
  const r = validateProjectName("CON");
  // slugify بيحطّ `_` قدامها — المهم إنها مبقتش CON بالظبط
  assert.notStrictEqual(r.slug.toUpperCase(), "CON");
});

test("🔴 الأسماء اللي بتتصادم مع فولدرات الـ workspace بتترفض", () => {
  for (const reserved of ["memory", "shared", "vault", "bin", "config"]) {
    const r = validateProjectName(reserved);
    assert.ok(!r.ok, `"${reserved}" عدّى وهو محجوز`);
    assert.match(r.errors.join(), /محجوز/);
  }
});

test("الاسم المحجوز بيترفض مهما كانت حالة الحروف", () => {
  assert.ok(!validateProjectName("MEMORY").ok);
  assert.ok(!validateProjectName("Vault").ok);
});

test("التصادم مع بروجيكت موجود بيترفض", () => {
  const r = validateProjectName("ألفا", { existingSlugs: ["ألفا"] });
  assert.ok(!r.ok);
  assert.match(r.errors.join(), /نفس الاسم/);
});

test("🔴 التصادم case-insensitive — عشان ويندوز مبيفرقش", () => {
  const r = validateProjectName("Alpha", { existingSlugs: ["alpha"] });
  assert.ok(!r.ok, "ويندوز هيكتب فوق البروجيكت القديم من غير تحذير");
});

test("الاسم الطويل بيتقص لـ 48 حرف — حد المسار في ويندوز", () => {
  const r = validateProjectName("ب".repeat(200));
  assert.ok(r.slug.length <= 48, `الطول ${r.slug.length}`);
});

test("لما الاسم يتغيّر، بيطلع تحذير مش خطأ", () => {
  const r = validateProjectName("a/b");
  assert.ok(r.warnings.length > 0);
  assert.strictEqual(r.errors.length, 0);
});

test("zero-width chars بتتشال", () => {
  const r = validateProjectName("ا​ب‌ج");
  assert.ok(!/[​-‍﻿]/.test(r.slug));
});

test("مبيرميش exception أبداً — بيرجّع errors", () => {
  for (const bad of [null, undefined, 0, false, {}, [], NaN]) {
    assert.doesNotThrow(() => validateProjectName(bad));
  }
});

// ─── بناء البروجيكت ─────────────────────────────────────────────────────
section("🏗️ buildProject");

test("generatedAt مطلوب — الدالة نقية", () => {
  assert.throws(() => buildProject({ name: "x", slug: "x" }), /generatedAt/);
});

test("slug مطلوب", () => {
  assert.throws(() => buildProject({ name: "x", generatedAt: AT }), /slug/);
});

test("النوع الغلط بيقع على general مش بيرمي", () => {
  const r = build({ kind: "مش-موجود" });
  assert.strictEqual(r.kind, DEFAULT_KIND);
});

test("كل نوع بيطلّع فولدراته", () => {
  for (const [kind, spec] of Object.entries(PROJECT_KINDS)) {
    const r = build({ kind });
    for (const d of spec.dirs) assert.ok(r.dirs.includes(d), `${kind} ناقصه ${d}`);
  }
});

test("فولدر memory بيتعمل لكل الأنواع", () => {
  for (const kind of Object.keys(PROJECT_KINDS)) {
    assert.ok(build({ kind }).dirs.includes("memory"));
  }
});

test("🔴 كل الملفات جوه projects/ أو vault/projects/ — مفيش تسرّب", () => {
  const r = build({ slug: "س" });
  for (const f of r.files) {
    assert.ok(
      f.path.startsWith("projects/س/") || f.path.startsWith("vault/projects/س/"),
      `ملف بره النطاق: ${f.path}`,
    );
  }
});

test("🔴 الداتا بره الـ vault والنوتة جوّه — ده القرار المعماري", () => {
  const r = build({ slug: "س", kind: "research" });
  assert.ok(fileAt("projects/س/data/.gitkeep", r), "فولدر الداتا مش موجود");
  assert.ok(fileAt("vault/projects/س/س.md", r), "النوتة مش في الـ vault");
  const vaultFiles = r.files.filter((f) => f.path.startsWith("vault/"));
  assert.strictEqual(vaultFiles.length, 1, "أكتر من ملف دخل الـ vault");
});

test("project.json هو المصدر الوحيد للحقيقة وبيتفكّ صح", () => {
  const r = build({ slug: "س", name: "سين", kind: "code", description: "وصف" });
  const j = JSON.parse(fileAt("projects/س/project.json", r).content);
  assert.strictEqual(j.slug, "س");
  assert.strictEqual(j.name, "سين");
  assert.strictEqual(j.kind, "code");
  assert.strictEqual(j.created, AT);
  assert.strictEqual(j.memory, "projects/س/memory/context.md");
});

test("🔴 project.json بيفضل JSON صالح مع اسم فيه كوتيشن", () => {
  const r = build({ slug: "س", name: 'اسم "فيه" كوتيشن' });
  assert.doesNotThrow(() => JSON.parse(fileAt("projects/س/project.json", r).content));
});

test("الوصف بيوصل للنوتة والـ README", () => {
  const r = build({ slug: "س", description: "علامة مميزة" });
  assert.match(fileAt("vault/projects/س/س.md", r).content, /علامة مميزة/);
  assert.match(fileAt("projects/س/README.md", r).content, /علامة مميزة/);
});

test(".gitkeep بيتعمل لكل فولدر فاضي — عشان git بيتجاهل الفاضي", () => {
  const r = build({ slug: "س", kind: "code" });
  for (const d of PROJECT_KINDS.code.dirs) {
    assert.ok(fileAt(`projects/س/${d}/.gitkeep`, r), `${d} من غير .gitkeep`);
  }
});

test("memory مبياخدش .gitkeep — فيه context.md خلاص", () => {
  const r = build({ slug: "س" });
  assert.ok(!fileAt("projects/س/memory/.gitkeep", r));
});

test("مفيش مسارات متكررة", () => {
  const paths = build({ slug: "س", kind: "research" }).files.map((f) => f.path);
  assert.strictEqual(paths.length, new Set(paths).size, "فيه مسار مكرر");
});

// ─── الربط بالذاكرة الكبيرة — ده جوهر الطلب ────────────────────────────
section("🔗 الربط بالذاكرة الكبيرة");

test("🔴 نوتة البروجيكت بتربط بـ MOC-Projects", () => {
  const c = fileAt("vault/projects/س/س.md", build({ slug: "س" })).content;
  assert.match(c, /\[\[MOC-Projects\]\]/);
});

test("🔴 نوتة البروجيكت بتربط بـ MOC-Memory — الذاكرة الكبيرة", () => {
  const c = fileAt("vault/projects/س/س.md", build({ slug: "س" })).content;
  assert.match(c, /\[\[MOC-Memory\]\]/);
});

test("الـ related في الـ frontmatter فيه الاتنين — مش في المتن بس", () => {
  const { meta } = parseFrontmatter(fileAt("vault/projects/س/س.md", build({ slug: "س" })).content);
  assert.ok(Array.isArray(meta.related), "related مش array");
  assert.ok(meta.related.includes("MOC-Projects"));
  assert.ok(meta.related.includes("MOC-Memory"));
});

test("ذاكرة البروجيكت بتربط بالـ hub", () => {
  const c = fileAt("projects/س/memory/context.md", build({ slug: "س" })).content;
  assert.match(c, /\[\[MOC-Projects\]\]/);
});

test("الـ frontmatter بيتفكّ من غير ما ينكسر", () => {
  const { meta } = parseFrontmatter(fileAt("vault/projects/س/س.md", build({ slug: "س", name: "سين" })).content);
  assert.strictEqual(meta.title, "سين");
  assert.strictEqual(meta.project, "س");
  assert.strictEqual(meta.status, "active");
});

test("🔴 اسم فيه نقطتين مبيكسرش الـ YAML — نفس باگ عناوين اليوتيوب", () => {
  const r = build({ slug: "س", name: "Node.js: الدليل الكامل" });
  const { meta } = parseFrontmatter(fileAt("vault/projects/س/س.md", r).content);
  assert.strictEqual(meta.title, "Node.js: الدليل الكامل");
});

test("الـ tags فيها project دايماً — عشان search_vault يجمّعهم", () => {
  const { meta } = parseFrontmatter(fileAt("vault/projects/س/س.md", build({ slug: "س" })).content);
  assert.ok(meta.tags.includes("project"));
  assert.ok(meta.tags.includes("caios"));
});

// ─── وراثة انضباط الذاكرة ───────────────────────────────────────────────
section("🧠 ذاكرة البروجيكت بتورث قواعد الذاكرة الكبيرة");

test("🔴 أقسام ذاكرة البروجيكت بتتصنّف صح بـ classify نفسها", () => {
  const c = fileAt("projects/س/memory/context.md", build({ slug: "س" })).content;
  const expect = {
    "🔄 الحالة الحالية": "state",
    "⏳ اللي جاي": "state",
    "🟡 المعلّق": "open",
    "🟢 القرارات المعمارية": "decision",
    "📁 مسارات مهمة": "reference",
    "⚠️ ملاحظات مهمة": "reference",
  };
  for (const [heading, kind] of Object.entries(expect)) {
    assert.ok(c.includes(`## ${heading}`), `العنوان مش موجود: ${heading}`);
    assert.strictEqual(classify(heading), kind, `"${heading}" اتصنّف غلط`);
  }
});

test("🔴 مفيش قسم في القالب بيطلع unclassified", () => {
  const c = fileAt("projects/س/memory/context.md", build({ slug: "س" })).content;
  const headings = [...c.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  const bad = headings.filter((h) => classify(h) === "unclassified");
  assert.strictEqual(bad.length, 0, `أقسام مش متصنّفة: ${bad.join(" · ")}`);
});

// ─── السجل المركزي ──────────────────────────────────────────────────────
section("🗂️ buildProjectsIndex");

test("generatedAt مطلوب", () => {
  assert.throws(() => buildProjectsIndex({ projects: [] }), /generatedAt/);
});

test("السجل الفاضي بيشتغل مبيقعش", () => {
  const md = buildProjectsIndex({ projects: [], generatedAt: AT });
  assert.match(md, /العدد:\*\* 0/);
});

test("الترتيب بالأحدث", () => {
  const md = buildProjectsIndex({
    projects: [
      { slug: "قديم", kind: "general", created: "2026-01-01" },
      { slug: "جديد", kind: "general", created: "2026-07-01" },
    ],
    generatedAt: AT,
  });
  assert.ok(md.indexOf("[[جديد]]") < md.indexOf("[[قديم]]"));
});

test("🔴 نفس التاريخ → ترتيب ثابت بالاسم (عشان الـ git diff)", () => {
  const projects = [
    { slug: "ج", kind: "general", created: AT },
    { slug: "ا", kind: "general", created: AT },
    { slug: "ب", kind: "general", created: AT },
  ];
  const a = buildProjectsIndex({ projects, generatedAt: AT });
  const b = buildProjectsIndex({ projects: [...projects].reverse(), generatedAt: AT });
  assert.strictEqual(a, b, "الترتيب بيتغيّر حسب ترتيب المدخل");
});

test("كل بروجيكت بيطلع كـ wikilink", () => {
  const md = buildProjectsIndex({
    projects: [{ slug: "ألفا", kind: "code", created: AT }],
    generatedAt: AT,
  });
  assert.match(md, /\[\[ألفا\]\]/);
});

test("السجل بيربط بـ MOC-Memory — الوصلة للذاكرة الكبيرة", () => {
  const md = buildProjectsIndex({ projects: [], generatedAt: AT });
  assert.match(md, /\[\[MOC-Memory\]\]/);
  const { meta } = parseFrontmatter(md);
  assert.ok(meta.related.includes("MOC-Memory"));
});

test("السجل بيحذّر إنه بيتولّد — عشان محدش يعدّله بإيده", () => {
  assert.match(buildProjectsIndex({ projects: [], generatedAt: AT }), /بيتولّد/);
});

test("بروجيكت ناقص بيانات مبيكسرش السجل", () => {
  const md = buildProjectsIndex({ projects: [{ slug: "ناقص" }], generatedAt: AT });
  assert.match(md, /\[\[ناقص\]\]/);
});

// ─── الخلاصة ────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(52)}`);
console.log(`\x1b[32m✅ ${passed} PASSED\x1b[0m` + (failed ? `  \x1b[31m❌ ${failed} failed\x1b[0m` : ""));
if (failed) process.exit(1);
