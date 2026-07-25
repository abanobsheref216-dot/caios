#!/usr/bin/env node
/**
 * CAIOS — تقسيم ذاكرة بروجيكت
 *
 *   npm run project:context <slug>            # معاينة
 *   npm run project:context <slug> -- --write # تنفيذ
 *   npm run projects:index                    # إعادة توليد السجل بس
 *
 * ─────────────────────────────────────────────────────────────
 * نفس `build-context.js` بالظبط، بس على ذاكرة بروجيكت.
 *
 * 🟢 ليه نفس `buildMemory` من غير سطر جديد؟ عشان القالب في
 * `shared/projects.js` بيكتب **نفس العلامات** (🔄 🟡 🟢 📁 ⚠️ ✅).
 * البروجيكت بيرث الانضباط بدل ما يخترع نظام تاني يتضخّم بره الرقابة —
 * وده بالظبط اللي حصل لـ `context.md` لما وصل 1109 سطر.
 *
 * الأرشيف بيروح `vault/projects/<slug>/archive/` — يعني جوه الـ vault
 * عشان `search_vault` يلاقيه، وجنب نوتة البروجيكت عشان الـ backlinks
 * تفضل قريبة.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { buildMemory } from "../shared/memory.js";
import { scanProjects, writeProjectsIndex } from "./lib/projects-io.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};
const die = (m) => { console.error(C.red(`❌ ${m}`)); process.exit(1); };

const argv = process.argv.slice(2);
const WRITE = argv.includes("--write");
const FORCE = argv.includes("--force");
const INDEX_ONLY = argv.includes("--index-only");
const slug = argv.find((a) => !a.startsWith("--"));

const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

// ─── وضع السجل بس ───────────────────────────────────────────────────────
if (INDEX_ONLY) {
  const r = writeProjectsIndex(ROOT, stamp);
  console.log(C.green(`✅ السجل اتولّد: ${r.count} بروجيكت`));
  console.log(C.dim(`   ${path.relative(ROOT, r.target)}`));
  process.exit(0);
}

const projects = scanProjects(ROOT);

if (!slug) {
  console.log(`\n${C.cyan("البروجيكتس الموجودة")} ${C.dim(`(${projects.length})`)}\n`);
  if (!projects.length) console.log(C.dim("   مفيش — اعمل واحد بـ npm run project:new\n"));
  for (const p of projects) {
    console.log(`   ${p.slug} ${C.dim(`· ${p.kind ?? "—"} · ${p.created ?? "—"}`)}`);
  }
  console.log(`\n${C.dim("npm run project:context <slug>")}\n`);
  process.exit(0);
}

const project = projects.find((p) => p.slug === slug || p.dir === slug);
if (!project) die(`مفيش بروجيكت اسمه "${slug}" — شغّل الأمر من غير اسم عشان تشوف القايمة`);

const CONTEXT = path.join(ROOT, "projects", project.dir, "memory", "context.md");
if (!fs.existsSync(CONTEXT)) die(`مش لاقي ${path.relative(ROOT, CONTEXT)}`);

const markdown = fs.readFileSync(CONTEXT, "utf8");
const beforeLines = markdown.split("\n").length;

// الميزانية هنا أصغر من الذاكرة الكبيرة (200) — ذاكرة بروجيكت واحد
// المفروض تبقى أقصر من ذاكرة النظام كله. لو عدّت 120 سطر، غالباً فيه
// معلّقات متراكمة محتاجة تتقفل مش تقسيم أكتر.
const BUDGET = 120;

const { state, archive, report } = buildMemory({
  markdown,
  generatedAt: stamp,
  budget: BUDGET,
  title: project.name ?? project.slug,
});

console.log(`\n${C.cyan(`🧠 ذاكرة: ${project.name ?? project.slug}`)}`);
console.log(`   قبل:  ${beforeLines} سطر`);
console.log(
  `   بعد:  ${report.stateLines} سطر ${C.dim(`(ميزانية ${BUDGET})`)}` +
    (report.overBudget ? ` ${C.yellow("⚠️ فوق الميزانية")}` : ""),
);

console.log(`\n${C.cyan("التصنيف")}`);
for (const [k, n] of Object.entries(report.byKind)) {
  const flag = k === "unclassified" ? C.yellow("⚠️ ") : "   ";
  console.log(`${flag}${k.padEnd(14)} ${n}`);
}

if (report.unclassified.length) {
  console.log(C.yellow(`\n⚠️  الأقسام دي هتفضل ظاهرة (مش هتضيع) بس التصنيف مش واضح:`));
  for (const h of report.unclassified) console.log(`   ${h}`);
  console.log(C.dim(`   ابدأ العنوان بـ 🔄 أو 🟡 أو 🟢 أو 📁 عشان يتصنّف`));
}

if (report.preambleDropped.length) {
  console.log(C.yellow(`\n⚠️  ${report.preambleDropped.length} سطر فوق أول عنوان هيتشال`));
}

if (!WRITE) {
  console.log(`\n${C.yellow("👀 معاينة بس — مفيش حاجة اتكتبت.")}`);
  console.log(C.dim("   ضيف --write عشان تنفّذ.\n"));
  process.exit(0);
}

const archiveDir = path.join(ROOT, "vault", "projects", project.dir, "archive");
if (archive && archive.trim()) {
  fs.mkdirSync(archiveDir, { recursive: true });
  const target = path.join(archiveDir, `context-${stamp}.md`);
  if (fs.existsSync(target) && !FORCE) {
    die(`الأرشيف موجود خلاص: ${path.relative(ROOT, target)} — استخدم --force`);
  }
  fs.writeFileSync(target, archive, "utf8");
  console.log(C.green(`\n✅ الأرشيف: ${path.relative(ROOT, target)}`));
}

fs.writeFileSync(CONTEXT, state, "utf8");
console.log(C.green(`✅ الذاكرة اتقسّمت: ${path.relative(ROOT, CONTEXT)}\n`));
