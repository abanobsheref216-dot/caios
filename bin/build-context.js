#!/usr/bin/env node
/**
 * CAIOS — تقسيم الذاكرة
 *
 * الاستخدام:
 *   node bin/build-context.js            # معاينة — مبيكتبش حاجة
 *   node bin/build-context.js --write    # بيكتب فعلاً
 *   node bin/build-context.js --write --force   # يستبدل أرشيف موجود
 *
 * ─────────────────────────────────────────────────────────────
 * بياخد `memory/context.md` ويقسّمه:
 *
 *   memory/context.md  →  memory/context.md         (قصير — مسار القراية)
 *                      →  vault/memory/archive/…    (التاريخ والدروس)
 *
 * 🔴 المعاينة هي الافتراضي. الكتابة محتاجة `--write` صراحةً.
 *
 * السكربت ده بيلمس **الذاكرة نفسها** — يعني الملف اللي فيه كل الحالة
 * اللي بتشتغل عليها السيشنز. لو غلط، مش بيكسر build؛ بيمسح سياق مش
 * موجود في حتة تانية. عشان كده الافتراضي هو العرض مش التنفيذ.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { buildMemory } from "../shared/memory.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONTEXT = path.join(ROOT, "memory", "context.md");
const ARCHIVE_DIR = path.join(ROOT, "vault", "memory", "archive");

const WRITE = process.argv.includes("--write");
const FORCE = process.argv.includes("--force");
const BUDGET = 200;

function die(msg) {
  console.error(`\x1b[31m❌ ${msg}\x1b[0m`);
  process.exit(1);
}

if (!fs.existsSync(CONTEXT)) die(`مش لاقي ${CONTEXT}`);

const markdown = fs.readFileSync(CONTEXT, "utf8");
const beforeLines = markdown.split("\n").length;

// ⚠️ الوقت بيتحسب هنا مرة واحدة ويتمرّر — الدالة نقية عن قصد
const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const { state, archive, report } = buildMemory({
  markdown,
  generatedAt: stamp,
  budget: BUDGET,
});

// ─── التقرير ────────────────────────────────────────────────────────────

const bar = "─".repeat(52);
console.log(`\n\x1b[36m📊 تقسيم الذاكرة — ${stamp}\x1b[0m`);
console.log(bar);
console.log(`  قبل:   ${beforeLines} سطر  (${(markdown.length / 1024).toFixed(1)}KB)`);
console.log(`  بعد:   ${report.stateLines} سطر  (${(state.length / 1024).toFixed(1)}KB)`);
console.log(
  `  توفير: ${(((beforeLines - report.stateLines) / beforeLines) * 100).toFixed(0)}%`
);
console.log(bar);

const KIND_LABEL = {
  state: "🔄 حالة      ",
  open: "🟡 معلّق     ",
  decision: "🟢 قرار      ",
  reference: "📁 مرجع      ",
  unclassified: "❓ غير مصنّف ",
  lesson: "⚠️  درس       ",
  history: "✅ تاريخ     ",
};

console.log(`\n  \x1b[32mبيفضل في context.md:\x1b[0m`);
for (const k of ["state", "open", "decision", "reference", "unclassified"]) {
  if (report.byKind[k]) console.log(`    ${KIND_LABEL[k]} ${report.byKind[k]} قسم`);
}
console.log(`\n  \x1b[33mبيتنقل للأرشيف:\x1b[0m`);
for (const k of ["lesson", "history"]) {
  if (report.byKind[k]) console.log(`    ${KIND_LABEL[k]} ${report.byKind[k]} قسم`);
}

if (report.unclassified.length > 0) {
  console.log(`\n\x1b[33m  ❓ ${report.unclassified.length} قسم متصنّفش — اتساب في context.md:\x1b[0m`);
  for (const h of report.unclassified) console.log(`     • ${h}`);
  console.log(`  \x1b[2m(الافتراضي احتفاظ مش أرشفة — ضيف قاعدة في RULES لو عايز)\x1b[0m`);
}

// 🔴 الـ preamble (اللي قبل أول `##`) بيتشال — الهيدر الجديد بيحل محله.
//    بنعرضه صراحةً: الشيل المعلَن مش ضياع، الشيل الصامت هو الضياع.
if (report.preambleDropped.length > 0) {
  console.log(
    `\n\x1b[33m  ✂️  ${report.preambleDropped.length} سطر قبل أول عنوان هيتشال ` +
      `(الهيدر الجديد بيحل محلهم):\x1b[0m`
  );
  for (const l of report.preambleDropped) console.log(`     \x1b[2m${l}\x1b[0m`);
  console.log(
    `  \x1b[2m(محفوظين في memory/context.before-split.md لو فيهم حاجة مهمة)\x1b[0m`
  );
}

// 🔴 الميزانية: الدالة بترجّعها كحقيقة، والقرار هنا.
// الملف ده الهدف الوحيد من وجوده إنه **يتقرا كامل** في بداية السيشن.
// لو عدّى الميزانية، التقسيم فشل في غرضه حتى لو الكود اشتغل.
if (report.overBudget) {
  console.log(
    `\n\x1b[31m  🔴 ${report.stateLines} سطر — فوق الميزانية (${BUDGET})\x1b[0m\n` +
      `     الملف ده بيتقرا في بداية كل سيشن. لو كبر، بيرجع لنفس\n` +
      `     المشكلة اللي التقسيم اتعمل عشانها. راجع أقسام 🟡 المعلّق —\n` +
      `     غالباً فيه بنود اتقفلت وممكن تتشال.`
  );
}

// ─── الكتابة ────────────────────────────────────────────────────────────

if (!WRITE) {
  console.log(
    `\n\x1b[2m  معاينة بس — مفيش حاجة اتكتبت.\x1b[0m\n` +
      `  للتنفيذ: \x1b[1mnode bin/build-context.js --write\x1b[0m\n`
  );
  process.exit(0);
}

fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

// 1) الأرشيف الأول — **مبيتكتبش فوق حاجة أبداً**
//
//    الترتيب مقصود: الأرشيف قبل الـ context. لو كتبنا الـ context
//    الجديد الأول وبعدين فشلت كتابة الأرشيف، يبقى الأقسام اتشالت
//    من مكانها ومراحتش مكان — **ضاعت**. بالترتيب ده، أسوأ حالة إن
//    فيه نسختين مش إن فيه صفر.
const archivePath = path.join(ARCHIVE_DIR, `context-${stamp}.md`);
if (fs.existsSync(archivePath) && !FORCE) {
  die(
    `أرشيف ${stamp} موجود بالفعل: vault/memory/archive/context-${stamp}.md\n` +
      `   مفيش حاجة اتكتبت. للاستبدال: --force\n` +
      `   ⚠️ لو شغّلت السكربت مرتين النهارده، التاني هيأرشف ملف\n` +
      `      **متقسّم أصلاً** ويستبدل بيه الأرشيف الكامل.`
  );
}
fs.writeFileSync(archivePath, archive, "utf8");
console.log(`\n  📦 أرشيف: vault/memory/archive/context-${stamp}.md`);

// 2) نسخة أمان من الأصلي — مرة واحدة بس
const backupPath = path.join(ROOT, "memory", `context.before-split.md`);
if (!fs.existsSync(backupPath)) {
  fs.writeFileSync(backupPath, markdown, "utf8");
  console.log(`  💾 نسخة أمان: memory/context.before-split.md`);
}

// 3) الـ context الجديد
fs.writeFileSync(CONTEXT, state, "utf8");
console.log(`  📍 context: memory/context.md (${report.stateLines} سطر)`);

console.log(
  `\n\x1b[32m✅ اتقسّم — ${report.keptSections} قسم فضل، ${report.archivedSections} اتأرشف\x1b[0m\n`
);
