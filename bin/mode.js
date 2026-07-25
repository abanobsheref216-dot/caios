#!/usr/bin/env node
/**
 * CAIOS — أنا في أنهي وضع؟
 *
 *   npm run mode                  # solo · team · blocked
 *   npm run mode -- --json        # للسكربتات
 *   npm run mode -- --allow-partial
 *
 * ─────────────────────────────────────────────────────────────
 * الطبقة الوسخة: بتنادي الـ probes الحقيقية. المنطق النقي في
 * `shared/mode.js` (متختبر).
 *
 * 🔴 السكربت ده **بينادي العمال فعلاً** — يعني بياخد ثانية أو
 * اتنين. وده مقصود: الوضع اللي بيتقرا من ملف بيقدم، واللي بيتقاس
 * بنداء لأ. نفس قاعدة `MOC-Projects`: الرقم المخزّن بيقدم؛ المحسوب لأ.
 * ─────────────────────────────────────────────────────────────
 */

import { detectMode, describeMode, MODES } from "../shared/mode.js";
import { probe } from "./lib/workers.js";
import { WORKERS } from "../shared/team.js";

const argv = process.argv.slice(2);
const JSON_OUT = argv.includes("--json");
const ALLOW_PARTIAL = argv.includes("--allow-partial");

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`, green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`, dim: (s) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};

// `CAIOS_EXPECT_WORKERS=1` بتغلب الاستنتاج من المنصة.
// موجودة عشان الحد المعروف في `hostExpectsWorkers`: لو Claude Code
// اشتغل على WSL/لينكس، الاستنتاج هيغلط — والحقن بيصلّحه.
const envExpect = process.env.CAIOS_EXPECT_WORKERS;
const expectWorkers = envExpect === undefined ? null : envExpect === "1" || envExpect === "true";

// الـ probes بالتوازي — كل واحد نداء منفصل، مفيش اعتماد بينهم
const probes = await Promise.all(
  WORKERS.map(async (w) => ({ worker: w, ...(await probe(w)) })),
);

const result = detectMode({
  platform: process.platform,
  expectWorkers,
  probes,
  allowPartial: ALLOW_PARTIAL,
});

if (JSON_OUT) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.mode === MODES.BLOCKED ? 1 : 0);
}

const d = describeMode(result);
const color = result.mode === MODES.TEAM ? C.green : result.mode === MODES.SOLO ? C.cyan : C.red;

console.log(`\n${d.icon} ${color(d.title)}\n`);
console.log(`   ${C.dim(result.reason)}\n`);
for (const line of d.detail.split("\n")) console.log(`   ${line}`);

if (result.unreachable.length && result.mode !== MODES.SOLO) {
  console.log(`\n   ${C.dim("العمال المش رادين:")}`);
  for (const u of result.unreachable) {
    console.log(`     ${C.red("✗")} ${u.worker.padEnd(8)} ${C.dim(u.failure)}`);
  }
  console.log(C.dim("\n   شغّل `npm run team:doctor` للتفاصيل."));
}

if (result.partial) {
  console.log(C.yellow(`\n   ⚠️ تشغيل جزئي — الخطة اللي فيها عامل مش راد هتفشل في النص.`));
}

console.log();

// 🔴 خروج بـ 1 على `blocked` — عشان أي سكربت بيستدعيه يقف كمان.
// الوضع المسدود اللي بيرجّع صفر بيبقى تحذير، والتحذير بيتعدّى.
process.exit(result.mode === MODES.BLOCKED ? 1 : 0);
