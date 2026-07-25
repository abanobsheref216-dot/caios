#!/usr/bin/env node
/**
 * CAIOS — بروجيكت جديد
 *
 * الاستخدام:
 *   npm run project:new -- "اسم البروجيكت"                    # معاينة
 *   npm run project:new -- "اسم البروجيكت" --write            # تنفيذ
 *   npm run project:new -- "اسم" --kind research --write
 *   npm run project:new -- "اسم" --desc "وصف قصير" --write
 *
 * الأنواع: general (افتراضي) · research · code · content
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 المعاينة هي الافتراضي — زي `build-context.js` بالظبط.
 *
 * السكربت ده بيعمل فولدرات في مكانين (`projects/` و `vault/projects/`)
 * وبيعيد توليد السجل المركزي. الغلط هنا مش بيكسر build — بيسيب فولدر
 * نص مكتمل ونوتة يتيمة في الـ graph، وده نوع الوسخ اللي بيفضل سنة.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  validateProjectName,
  buildProject,
  PROJECT_KINDS,
  DEFAULT_KIND,
} from "../shared/projects.js";
import { writeProjectsIndex, scanProjects } from "./lib/projects-io.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};

function die(msg) {
  console.error(C.red(`❌ ${msg}`));
  process.exit(1);
}

// ─── قراية الأوامر ──────────────────────────────────────────────────────
//
// ⚠️ الـ flags بتتشال من قايمة الاسم قبل ما نجمّعه. من غير ده،
// `npm run project:new -- "اسم" --write` كان هيعمل بروجيكت اسمه
// "اسم --write" — والاختبار مش هيمسكها لأن السلسلة بتعدّي slugify.
const argv = process.argv.slice(2);
const WRITE = argv.includes("--write");
const FORCE = argv.includes("--force");

function flagValue(name) {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null;
}

const kind = flagValue("kind") ?? DEFAULT_KIND;
const description = flagValue("desc") ?? "";
const session = flagValue("session");

const VALUE_FLAGS = new Set(["kind", "desc", "session"]);
const nameParts = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    if (VALUE_FLAGS.has(a.slice(2))) i++; // تخطّي القيمة كمان
    continue;
  }
  nameParts.push(a);
}
const rawName = nameParts.join(" ").trim();

if (!rawName) {
  console.log(`
${C.cyan("CAIOS — بروجيكت جديد")}

  npm run project:new -- "اسم البروجيكت"            ${C.dim("# معاينة")}
  npm run project:new -- "اسم البروجيكت" --write    ${C.dim("# تنفيذ")}

  ${C.dim("--kind")}     ${Object.keys(PROJECT_KINDS).join(" · ")}   ${C.dim(`(افتراضي: ${DEFAULT_KIND})`)}
  ${C.dim("--desc")}     وصف قصير
  ${C.dim("--session")}  رقم السيشن اللي البروجيكت اتعمل فيها
`);
  process.exit(0);
}

if (!PROJECT_KINDS[kind]) {
  die(`نوع مش معروف: "${kind}" — المتاح: ${Object.keys(PROJECT_KINDS).join(" · ")}`);
}

// ─── التحقق ─────────────────────────────────────────────────────────────

const existing = scanProjects(ROOT);
const check = validateProjectName(rawName, { existingSlugs: existing.map((p) => p.slug) });

for (const w of check.warnings) console.log(C.yellow(`⚠️  ${w}`));
if (!check.ok) {
  for (const e of check.errors) console.error(C.red(`❌ ${e}`));
  process.exit(1);
}

// ⚠️ الوقت بيتحسب هنا مرة واحدة ويتمرّر — الدالة نقية عن قصد
const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const project = buildProject({
  name: check.name,
  slug: check.slug,
  kind,
  description,
  generatedAt: stamp,
  session: session ? Number(session) : null,
});

// ─── فحص التصادم على الديسك ────────────────────────────────────────────
//
// `validateProjectName` بيشوف السجل (اللي بيتبنى من `project.json`).
// الفحص ده بيشوف **الديسك** — عشان فولدر موجود من غير `project.json`
// مبيظهرش في السجل بس لسه هيتكتب فوقه.
const collisions = [];
for (const f of project.files) {
  const abs = path.join(ROOT, f.path);
  if (fs.existsSync(abs)) collisions.push(f.path);
}
if (collisions.length && !FORCE) {
  console.error(C.red(`❌ الملفات دي موجودة خلاص:`));
  for (const c of collisions) console.error(`   ${c}`);
  console.error(C.dim("   استخدم --force لو متأكد إنك عايز تكتب فوقها"));
  process.exit(1);
}

// ─── المعاينة ───────────────────────────────────────────────────────────

console.log(`\n${C.cyan("🗂️  بروجيكت جديد")}`);
console.log(`   الاسم:  ${project.name}`);
console.log(`   slug:   ${project.slug}`);
console.log(`   النوع:  ${PROJECT_KINDS[project.kind].label} (${project.kind})`);
if (description) console.log(`   الوصف:  ${description}`);

console.log(`\n${C.cyan("📄 الملفات")} ${C.dim(`(${project.files.length})`)}`);
for (const f of project.files) {
  const bytes = Buffer.byteLength(f.content, "utf8");
  const where = f.path.startsWith("vault/") ? C.green("graph") : C.dim("ملف ");
  console.log(`   ${where}  ${f.path} ${C.dim(bytes ? `${bytes}b` : "فاضي")}`);
}

if (!WRITE) {
  console.log(`\n${C.yellow("👀 معاينة بس — مفيش حاجة اتكتبت.")}`);
  console.log(C.dim(`   ضيف --write عشان تنفّذ.\n`));
  process.exit(0);
}

// ─── الكتابة ────────────────────────────────────────────────────────────

let written = 0;
for (const f of project.files) {
  const abs = path.join(ROOT, f.path);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, f.content, "utf8");
  written++;
}

// إعادة توليد السجل — **بمسح الفولدرات مش بإضافة سطر**.
// شوف القرار المعماري 2 في `shared/projects.js`.
const index = writeProjectsIndex(ROOT, stamp);

console.log(`\n${C.green(`✅ اتكتب ${written} ملف`)}`);
console.log(`   السجل اتحدّث: ${index.count} بروجيكت في vault/projects/MOC-Projects.md`);
console.log(`\n${C.cyan("الخطوة الجاية:")}`);
console.log(`   1. اكتب الوصف في ${C.dim(`projects/${project.slug}/README.md`)}`);
console.log(`   2. حدّث الحالة في ${C.dim(`projects/${project.slug}/memory/context.md`)}`);
console.log(`   3. افتح [[${project.slug}]] في Obsidian واتأكد إن الروابط بتبان\n`);
