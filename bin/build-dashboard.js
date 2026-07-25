#!/usr/bin/env node
/**
 * CAIOS — بناء Social Dashboard
 *
 * الاستخدام:
 *   node bin/build-dashboard.js <payload.json>
 *
 * ─────────────────────────────────────────────────────────────
 * ليه ملف JSON مش نداء API مباشر؟
 *
 * SocialBu متوصّل بـ **Claude** كـ MCP connector، مش بالكود بتاعنا.
 * فالمسار هو:
 *
 *   Claude ينادي list_accounts + get_account_metrics + list_posts
 *        ↓
 *   يكتب الردود **زي ما هي** في payload.json
 *        ↓
 *   السكربت ده يرندر ويحفظ
 *
 * الميزة: طبقة الـ API مبتتكررش (المُوصِّل موجود)، ومنطق العرض
 * — اللي فيه القاعدة الخطيرة «مش متاح ≠ صفر» — يفضل كود نقي متغطّى
 * باختبارات. سيرفر MCP تاني كان هيحتاج مفتاح API جديد وبوابة إعداد
 * يدوية جديدة، ومكانش هيدّي حاجة زيادة.
 *
 * 🔴 الـ payload لازم يبقى الردود **الخام** — متعدّلش فيها ومتلخّصش.
 *    الـ renderer هو اللي بيقرر إيه اللي يتعرض وإيه اللي يتشال.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { buildDashboard } from "../shared/dashboard.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SOCIAL_DIR = path.join(ROOT, "vault", "social");
const HISTORY_DIR = path.join(SOCIAL_DIR, "history");

function die(msg) {
  console.error(`\x1b[31m❌ ${msg}\x1b[0m`);
  process.exit(1);
}

const payloadPath = process.argv[2];
if (!payloadPath) die("محتاج مسار الـ payload: node bin/build-dashboard.js payload.json");
if (!fs.existsSync(payloadPath)) die(`الملف مش موجود: ${payloadPath}`);

let payload;
try {
  payload = JSON.parse(fs.readFileSync(payloadPath, "utf8"));
} catch (e) {
  die(`JSON مكسور: ${e.message}`);
}

const accounts = payload.accounts;
if (!Array.isArray(accounts)) {
  die("`accounts` لازم تكون رد `list_accounts` زي ما هو (مصفوفة).");
}
if (accounts.length === 0) {
  die("`accounts` فاضية — متبنيش داشبورد على رد فاضي، ده غالباً فشل نداء مش صفر حسابات.");
}

// ⚠️ الوقت بيتحسب هنا **مرة واحدة** ويتمرّر — الـ renderer نقي عن قصد
const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const generatedAt = `${stamp} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

const published = payload.published?.items ?? payload.published ?? [];
const scheduled = payload.scheduled?.items ?? payload.scheduled ?? [];

const body = buildDashboard({
  accounts,
  metrics: payload.metrics ?? {},
  published,
  scheduled,
  generatedAt,
  range: payload.range,
});

const frontmatter = (extraTags = []) =>
  [
    "---",
    "title: Social Media Dashboard",
    `tags: ["social", "dashboard", "socialbu"${extraTags.map((t) => `, "${t}"`).join("")}]`,
    `date: ${stamp}`,
    "source: SocialBu API",
    'related: ["MOC-Social", "SESSION_13_learned"]',
    "---",
    "",
  ].join("\n");

fs.mkdirSync(HISTORY_DIR, { recursive: true });

// 1) اللقطة الحية — بتتكتب فوق القديم
const livePath = path.join(SOCIAL_DIR, "dashboard.md");
fs.writeFileSync(livePath, frontmatter() + body, "utf8");

// 2) الأرشيف — **مبيتكتبش فوق حاجة أبداً**
//    الأرقام دي متقدرش تتعوّض بأثر رجعي. لو فيه لقطة بنفس التاريخ،
//    السكربت بيقف بدل ما يمسحها.
const snapPath = path.join(HISTORY_DIR, `${stamp}.md`);
if (fs.existsSync(snapPath) && !process.argv.includes("--force")) {
  console.warn(
    `\x1b[33m⚠️  لقطة ${stamp} موجودة — الأرشيف اتساب زي ما هو.\x1b[0m\n` +
      `   الداشبورد الحية اتحدّثت. لاستبدال اللقطة: --force`
  );
} else {
  fs.writeFileSync(snapPath, frontmatter(["snapshot"]) + body, "utf8");
  console.log(`  📦 لقطة: vault/social/history/${stamp}.md`);
}

console.log(`  📊 داشبورد: vault/social/dashboard.md`);
console.log(`\n\x1b[32m✅ اتبنت — ${accounts.filter((a) => a.active !== false).length} منصة نشطة\x1b[0m`);
