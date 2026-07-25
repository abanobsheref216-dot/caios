#!/usr/bin/env node
/**
 * CAIOS — ضاغط الملفات (CLI)
 *
 *   npm run compress -- <ملف> [--level safe|medium|ultra] [--write] [--restore]
 *
 * ─────────────────────────────────────────────────────────────
 * الافتراضي **معاينة** — مفيش كتابة إلا بـ `--write`. نفس نمط باقي
 * سكربتات المشروع (`project:new`, `context`): تشوف الأول، تنفّذ بعدين.
 *
 * 🔴 الضغط هنا بيقلل **توكنز**، مش حجم على القرص. ضغط زي gzip بيصغّر
 *    الملف بس Claude لازم يقراه مفكوك — فمفيش أي توفير توكنز منه.
 *    اللي بيوفّر فعلاً: شيل حشو مالوش معنى + نقل التفاصيل لملفات
 *    بتتقرا عند الحاجة (`npm run dashboard:control` → قسم التوكنز).
 * ─────────────────────────────────────────────────────────────
 */

import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { compressFile, restoreFile, LEVELS, originalPathFor } from "./lib/compress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const C = { r: "\x1b[31m", g: "\x1b[32m", y: "\x1b[33m", c: "\x1b[36m", d: "\x1b[2m", b: "\x1b[1m", x: "\x1b[0m" };

function die(msg) {
  console.error(`${C.r}❌ ${msg}${C.x}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const write = args.includes("--write");
const doRestore = args.includes("--restore");
const levelIdx = args.indexOf("--level");
const level = levelIdx !== -1 ? args[levelIdx + 1] : "safe";

if (!target) {
  console.log(`
${C.b}CAIOS — ضاغط الملفات${C.x}

  ${C.c}npm run compress -- <ملف> [خيارات]${C.x}

  ${C.b}--level <مستوى>${C.x}   safe (افتراضي) · medium · ultra
  ${C.b}--write${C.x}           نفّذ فعلاً (من غيره معاينة بس)
  ${C.b}--restore${C.x}         رجّع الملف من نسخته الأصلية

${C.d}  safe    مسافات وأسطر فاضية بس — صفر تغيير في أي كلمة
  medium  + شيل الزخرفة وتعليقات HTML ولمّ المسافات
  ultra   + شيل الحشو اللغوي بقواعد ثابتة

  الجوهر محمي بالبنية في كل المستويات: كود، روابط، مسارات، أرقام،
  جداول، wikilinks، علامات الحالة، frontmatter.${C.x}
`);
  process.exit(0);
}

if (!LEVELS.includes(level)) die(`مستوى غير معروف: ${level} (المتاح: ${LEVELS.join(", ")})`);

const filePath = path.resolve(ROOT, target);
if (!filePath.startsWith(ROOT)) die("مسار بره المشروع مرفوض");
if (!fs.existsSync(filePath)) die(`الملف مش موجود: ${target}`);

const rel = path.relative(ROOT, filePath).replace(/\\/g, "/");

if (doRestore) {
  try {
    const r = restoreFile(filePath);
    console.log(`${C.g}✅ اترجع${C.x} ${rel} ${C.d}من ${r.restoredFrom}${C.x}`);
  } catch (e) {
    die(e.message);
  }
  process.exit(0);
}

const r = compressFile(filePath, level, { dryRun: !write });

if (!r.exists) die("مقدرتش أقرا الملف");

console.log(`\n${C.b}${rel}${C.x} ${C.d}— مستوى ${level}${C.x}\n`);
console.log(`  حروف   ${r.bytesBefore} ${C.d}→${C.x} ${r.bytesAfter}`);
console.log(`  توكنز  ${r.tokensBefore} ${C.d}→${C.x} ${r.tokensAfter}   ${r.tokensSaved > 0 ? C.g : C.d}(${r.tokensSaved > 0 ? "−" : ""}${r.tokensSaved})${C.x}`);

if (!r.substanceOk) {
  console.log(`\n${C.r}🔴 فحص السلامة فشل — الجوهر اتأثر: ${r.lost.join(", ")}${C.x}`);
  console.log(`${C.d}   مفيش كتابة. ده يعني إن فيه قاعدة ضغط بتاكل معلومة — بلّغ عنه.${C.x}\n`);
  process.exit(1);
}

if (!r.changed) {
  console.log(`\n${C.d}  مفيش تغيير — الملف مضغوط أصلاً على المستوى ده.${C.x}\n`);
  process.exit(0);
}

if (write) {
  console.log(`\n${C.g}✅ اتكتب${C.x}${r.originalSaved ? ` ${C.d}(نسخة أصلية: ${r.originalSaved})${C.x}` : ""}`);
  console.log(`${C.d}   للتراجع: npm run compress -- ${rel} --restore${C.x}\n`);
} else {
  console.log(`\n${C.y}  معاينة بس — مفيش حاجة اتكتبت.${C.x}`);
  console.log(`${C.d}   للتنفيذ: npm run compress -- ${rel} --level ${level} --write${C.x}\n`);
}
