/**
 * اختبارات بناء سكربت PowerShell — منع باگ سيشن 19
 * تشغيل: node test/test-winspawn.js
 */

import assert from "assert";
import { needsPromptFile, psQuote, buildPromptScript } from "../winspawn.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

section("🔍 needsPromptFile — أنهي حجة خطرة على cmd.exe");

test("سطر واحد إنجليزي عادي — مش خطر", () => {
  assert.strictEqual(needsPromptFile("--sandbox"), false);
});

test("🔴 سطر جديد \\n — خطر (ده اللي قطع البرومبت)", () => {
  assert.strictEqual(needsPromptFile("# المهمة\n\nاكتب دالة"), true);
});

test("🔴 CRLF — خطر برضه", () => {
  assert.strictEqual(needsPromptFile("a\r\nb"), true);
});

test("🔴 عربي من غير سطر جديد — برضه خطر (باگ الـ codepage)", () => {
  assert.strictEqual(needsPromptFile("اكتب دالة"), true);
});

test("مدخل مش نص — مش بيرمي", () => {
  for (const bad of [null, undefined, 3, {}]) {
    assert.doesNotThrow(() => needsPromptFile(bad));
    assert.strictEqual(needsPromptFile(bad), false);
  }
});

section("🔒 psQuote — الهروب من كوتيشن PowerShell");

test("نص عادي بيتحط بين كوتيشن", () => {
  assert.strictEqual(psQuote("workspace-write"), "'workspace-write'");
});

test("🔴 الكوتيشن المفردة جوّه النص بتتضاعف — وإلا بتقفل السلسلة بدري", () => {
  assert.strictEqual(psQuote("it's"), "'it''s'");
});

test("نص فاضي", () => {
  assert.strictEqual(psQuote(""), "''");
});

section("📜 buildPromptScript — السكربت الكامل");

test("مفيش حجة محتاجة ملف → null (مفيش داعي للطريقة دي)", () => {
  const s = buildPromptScript({ bin: "codex", args: ["--version"], promptFilePath: "C:\\x.txt" });
  assert.strictEqual(s, null);
});

test("🔴 البرومبت بيتحط في ملف — مش في السكربت نفسه", () => {
  const prompt = "# المهمة\n\nاكتب دالة تحسب متوسط";
  const s = buildPromptScript({
    bin: "codex",
    args: ["exec", "--sandbox", "workspace-write", "--", prompt],
    promptFilePath: "C:\\tmp\\p.txt",
  });
  assert.ok(!s.includes(prompt), "البرومبت الخام دخل السكربت — نفس باگ سيشن 19");
  assert.ok(s.includes("Get-Content"), "مفيش قراية من ملف");
  assert.ok(s.includes("$p"), "المتغيّر مش متحط مكان البرومبت");
});

test("🔴 الترميز UTF-8 صريح — وإلا نفس عطب `agy` (به??)", () => {
  const s = buildPromptScript({ bin: "agy", args: ["-p", "نص عربي"], promptFilePath: "C:\\p.txt" });
  assert.ok(s.includes("UTF8"), "مفيش فرض UTF-8");
});

test("ترتيب الحجج بيتحافظ عليه — البرومبت مش لازم يكون آخر واحدة", () => {
  // agy بيحط البرومبت تاني مش آخر حجة
  const s = buildPromptScript({
    bin: "agy",
    args: ["-p", "نص طويل\nبسطرين", "--headless", "--approve", "all"],
    promptFilePath: "C:\\p.txt",
  });
  const line = s.split("\n").find((l) => l.startsWith("&"));
  assert.ok(line.includes("'-p' $p '--headless' '--approve' 'all'"), `الترتيب اتلخبط: ${line}`);
});

test("🔴 اسم البرنامج والمسار بيتهرّبوا — مسار فيه مسافة أو كوتيشن", () => {
  const s = buildPromptScript({
    bin: "codex",
    args: ["--", "برومبت\nمتعدد"],
    promptFilePath: "C:\\Program Files\\it's a path\\p.txt",
  });
  assert.ok(s.includes("it''s a path"), "الكوتيشن في المسار مبتهرّبش");
});

test("exit code العامل بيترجع — مش exit code الـ wrapper", () => {
  const s = buildPromptScript({ bin: "codex", args: ["--", "x\ny"], promptFilePath: "C:\\p.txt" });
  assert.ok(s.includes("exit $LASTEXITCODE"), "مفيش تمرير لكود الخروج");
});

test("مبيرميش على مدخل غلط", () => {
  for (const bad of [{}, { args: null }, { args: [null, 3, undefined] }]) {
    assert.doesNotThrow(() => buildPromptScript(bad));
  }
});

console.log(`\n${"─".repeat(52)}`);
console.log(`\x1b[32m✅ ${passed} PASSED\x1b[0m` + (failed ? `  \x1b[31m❌ ${failed} FAILED\x1b[0m` : ""));
if (failed) process.exit(1);
