// CAIOS — اختبارات الإخراج (externalize)
import fs from "fs";
import os from "os";
import path from "path";
import { externalizeReference, splitSessionNote, archiveDecisions } from "../../bin/lib/tokenBudget.js";

let pass = 0,
  fail = 0;
const ok = (c, m) => (c ? (pass++, console.log("  ✅", m)) : (fail++, console.log("  ❌", m)));

function sandbox(body) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "caios-ext-"));
  fs.writeFileSync(path.join(root, "CLAUDE.md"), body, "utf8");
  return root;
}

const SAMPLE = `# CAIOS

## 🔴 قاعدة النشر — إجبارية، مفيش استثناء

ممنوع نشر أي حاجة من غير موافقة صريحة. ده سطر لازم يفضل.

## 🔀 الوضع — أول حاجة في أي سيشن

solo / team / blocked. لازم يفضل كمان.

## 🛠️ الأدوات المتاحة

جدول أدوات طويل مرجعي بحت. ده المفروض يتنقل.
سطر تاني في نفس القسم.

## 📍 مسارات الـ Workspace

مسارات مرجعية. المفروض تتنقل.

## 📋 Obsidian Note Template

\`\`\`markdown
## الملخص
## التفاصيل
\`\`\`

## ⚙️ قواعد التشغيل

قواعد سلوك — لازم تفضل.
`;

console.log("\n📤 النقل الأساسي");
{
  const root = sandbox(SAMPLE);
  const r = externalizeReference(root);
  const after = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const ref = fs.readFileSync(path.join(root, "vault", "CAIOS-Reference.md"), "utf8");

  ok(r.moved.length >= 3, `اتنقل ${r.moved.length} أقسام`);
  ok(r.tokensSaved > 0, "وفّر توكنز فعلاً");
  ok(/جدول أدوات طويل/.test(ref), "المحتوى وصل ملف المرجع");
  ok(!/جدول أدوات طويل/.test(after), "والمحتوى اتشال من CLAUDE.md");
  ok(/## 🛠️ الأدوات المتاحة/.test(after), "🔴 العنوان فضل مكانه — المعلومة مختفتش، بس اتنقلت");
  ok(/> 📎/.test(after), "وفيه سطر إشارة بيقول راحت فين");
}

console.log("\n🛡️ الأقسام المحميّة مبتتنقلش أبداً");
{
  const root = sandbox(SAMPLE);
  externalizeReference(root);
  const after = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  ok(/ممنوع نشر أي حاجة من غير موافقة صريحة/.test(after), "🔴 قاعدة النشر لسه كاملة في CLAUDE.md");
  ok(/solo \/ team \/ blocked/.test(after), "🔴 قاعدة الوضع لسه كاملة");
  ok(/قواعد سلوك — لازم تفضل/.test(after), "🔴 قواعد التشغيل لسه كاملة");
}

console.log("\n♻️ الثبات — الزرار ممكن يتداس مليون مرة");
{
  const root = sandbox(SAMPLE);
  const r1 = externalizeReference(root);
  const r2 = externalizeReference(root);
  const r3 = externalizeReference(root);
  ok(r1.moved.length > 0, "التشغيلة الأولى بتنقل");
  ok(r2.moved.length === 0, "🔴 التانية مبتنقلش حاجة");
  ok(r3.moved.length === 0, "🔴 والتالتة كمان");

  const ref = fs.readFileSync(path.join(root, "vault", "CAIOS-Reference.md"), "utf8");
  const count = (ref.match(/## 🛠️ الأدوات المتاحة/g) || []).length;
  ok(count === 1, `🔴 القسم مرة واحدة بس في المرجع (لقينا ${count}) — ده الباگ اللي ملا الملف ٤ نسخ`);
}

console.log("\n🧱 عناوين جوّه code fence مش أقسام");
{
  const root = sandbox(SAMPLE);
  externalizeReference(root);
  const ref = fs.readFileSync(path.join(root, "vault", "CAIOS-Reference.md"), "utf8");
  // القالب بيتنقل كتلة واحدة — عناوينه الداخلية بتمشي معاه مش بتتيتّم
  ok(/## الملخص/.test(ref) && /## التفاصيل/.test(ref), "عناوين القالب اتنقلت مع قسمها");
  const after = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  ok(!/^## الملخص/m.test(after), "🔴 ومسابتش عناوين أيتام ورا في CLAUDE.md");
}

console.log("\n💾 نسخة احتياطية قبل أول تعديل");
{
  const root = sandbox(SAMPLE);
  externalizeReference(root);
  ok(fs.existsSync(path.join(root, "CLAUDE.pre-externalize.md")), "النسخة الأصلية اتحفظت");
  const orig = fs.readFileSync(path.join(root, "CLAUDE.pre-externalize.md"), "utf8");
  ok(orig === SAMPLE, "وهي مطابقة للأصل بالظبط");
}

console.log("\n🔍 المعاينة مبتكتبش");
{
  const root = sandbox(SAMPLE);
  const r = externalizeReference(root, { dryRun: true });
  ok(r.moved.length > 0, "المعاينة بتقول هيتنقل إيه");
  ok(fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8") === SAMPLE, "🔴 ومكتبتش أي حاجة");
  ok(!fs.existsSync(path.join(root, "vault", "CAIOS-Reference.md")), "ومعملتش ملف مرجع");
}


// ═══ مستوى 3: تقسيم session note ════════════════════════════════════
console.log("\n📝 تقسيم آخر session note");
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "caios-sn-"));
  const dir = path.join(root, "vault", "memory", "sessions");
  fs.mkdirSync(dir, { recursive: true });
  const note = `---
title: SESSION_20
---

## الملخص

ملخص قصير لازم يفضل.

## التفاصيل

تفاصيل طويلة جداً المفروض تتنقل.
سطر تاني.
سطر تالت.

## الحالة في الآخر

الحالة لازم تفضل.

## اللي فاضل

المتبقي لازم يفضل.
`;
  fs.writeFileSync(path.join(dir, "SESSION_20_learned.md"), note, "utf8");

  const r = splitSessionNote(root);
  const after = fs.readFileSync(path.join(dir, "SESSION_20_learned.md"), "utf8");
  const det = fs.readFileSync(path.join(dir, "SESSION_20_details.md"), "utf8");

  ok(r.tokensSaved > 0, "وفّر توكنز");
  ok(/ملخص قصير لازم يفضل/.test(after), "🔴 الملخص فضل");
  ok(/الحالة لازم تفضل/.test(after), "🔴 الحالة في الآخر فضلت");
  ok(/المتبقي لازم يفضل/.test(after), "🔴 اللي فاضل فضل");
  ok(!/تفاصيل طويلة جداً/.test(after), "التفاصيل اتشالت من النوت");
  ok(/تفاصيل طويلة جداً/.test(det), "والتفاصيل موجودة كاملة في الملف الجديد");
  ok(/سطر تالت/.test(det), "بكل سطورها");
  ok(fs.existsSync(path.join(dir, "SESSION_20_learned.pre-split.md")), "نسخة احتياطية اتحفظت");

  const r2 = splitSessionNote(root);
  ok(r2.tokensSaved === 0, "🔴 ثابت — التشغيلة التانية مبتعملش حاجة");
}

// ═══ مستوى 4: أرشفة القرارات ═══════════════════════════════════════
console.log("\n🗃️ أرشفة القرارات المعمارية");
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "caios-dec-"));
  fs.mkdirSync(path.join(root, "memory"), { recursive: true });
  const ctx = `# Context

## 🔄 الحالة الحالية

الحالة الحالية لازم تفضل.

## 🟢 القرار: نظام الفريق (سيشن 18)

قرار تاريخي المفروض يتأرشف.

## 🟢 الـ MCP servers

ده حالة مش قرار — لازم يفضل.

## 🟡 معلّق — حاجة

معلّق لازم يفضل.
`;
  fs.writeFileSync(path.join(root, "memory", "context.md"), ctx, "utf8");

  const r = archiveDecisions(root);
  const after = fs.readFileSync(path.join(root, "memory", "context.md"), "utf8");
  const arch = fs.readFileSync(path.join(root, r.archivePath), "utf8");

  ok(r.moved.length === 1, `اتأرشف قرار واحد بس (${r.moved.length})`);
  ok(/الحالة الحالية لازم تفضل/.test(after), "🔴 الحالة الحالية فضلت");
  ok(/ده حالة مش قرار — لازم يفضل/.test(after), "🔴 قسم 🟢 اللي مش «القرار:» فضل");
  ok(/معلّق لازم يفضل/.test(after), "🔴 المعلّق فضل");
  ok(!/قرار تاريخي المفروض يتأرشف/.test(after), "القرار اتشال من context");
  ok(/قرار تاريخي المفروض يتأرشف/.test(arch), "والقرار كامل في الأرشيف");
  ok(fs.existsSync(path.join(root, "memory", "context.pre-archive.md")), "نسخة احتياطية اتحفظت");

  const r2 = archiveDecisions(root);
  ok(r2.moved.length === 0, "🔴 ثابت — التشغيلة التانية مبتأرشفش تاني");
}

// ═══ باگ سيشن 22: المؤشّر الدائري ════════════════════════════════════
//
// `externalizeReference` كان بيتنادى تاني على قسم اتنقل خلاص. الباقي
// منه سطر إشارة، والدالة كانت بتعتبره «محتوى» وتنقله للمرجع تحت نفس
// العنوان → المرجع بقى فيه 20 مؤشّر بيقولوا «التفاصيل في CAIOS-Reference»
// وهم **جوّه** CAIOS-Reference.
//
// الفشل كان **صامت**: الرقم بينزل كأننا وفّرنا، والمحتوى الحقيقي لسه
// فوق، فمفيش حاجة بتصرخ. اللي بيتكسر هو المؤشّر — اللي بيتبعه بيلف.
{
  console.log("\n🔁 المؤشّر الدائري (باگ سيشن 22)");
  const root = sandbox(`# CAIOS

## 🗂️ البروجيكتس — إجباري لأي شغل جديد

القاعدة دي لازم تفضل في CLAUDE.md.

تفاصيل طويلة المفروض تتنقل للمرجع.
سطر تاني من التفاصيل.

## 🛠️ الأدوات المتاحة

محتوى مرجعي كامل المفروض ينتقل.
`);

  const first = externalizeReference(root, { level: "max" });
  ok(first.moved.length > 0, "التشغيلة الأولى بتنقل فعلاً");

  const refPath = path.join(root, "vault", "CAIOS-Reference.md");
  const refAfter1 = fs.readFileSync(refPath, "utf8");
  ok(/تفاصيل طويلة المفروض تتنقل/.test(refAfter1), "التفاصيل وصلت المرجع كاملة");

  // 🔴 الـ assertion الأهم: التشغيلة التانية متنقلش المؤشّر نفسه
  const second = externalizeReference(root, { level: "max" });
  ok(second.moved.length === 0, "🔴 التشغيلة التانية مبتنقلش حاجة");

  const refAfter2 = fs.readFileSync(refPath, "utf8");
  ok(refAfter1 === refAfter2, "🔴 ملف المرجع ما اتغيّرش خالص في التشغيلة التانية");

  // ولا حتى بعد 5 تشغيلات — ده اللي حصل فعلياً في الواقع
  for (let i = 0; i < 5; i++) externalizeReference(root, { level: "max" });
  const refAfterMany = fs.readFileSync(refPath, "utf8");
  ok(refAfter1 === refAfterMany, "🔴 ثابت بعد 5 تشغيلات كمان");

  // مفيش قسم في المرجع بيشاور على المرجع نفسه
  const selfPointing = refAfterMany
    .split("\n")
    .filter((l) => l.includes("📎") && l.includes("CAIOS-Reference.md"));
  ok(selfPointing.length === 0, "🔴 مفيش مؤشّر جوّه المرجع بيشاور على المرجع");
}

console.log("\n" + (fail ? `❌ ${fail} فشلت` : `✅ كل الـ ${pass} نجحت`));
process.exit(fail ? 1 : 0);
