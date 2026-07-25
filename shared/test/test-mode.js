/**
 * اختبارات مفتاح الوضع
 * تشغيل: node test/test-mode.js
 *
 * ⚠️ درس سيشن 18: **الاختبار اللي مبيقدرش يفشل مش اختبار.**
 * كل تأكيد هنا اتجرّب بقلب القيمة المتوقّعة — ولو معدّاش، اتشال.
 */

import assert from "assert";
import { detectMode, describeMode, hostExpectsWorkers, MODES } from "../mode.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

const OK = (w) => ({ worker: w, ok: true, failure: "ok" });
const BAD = (w, f = "auth") => ({ worker: w, ok: false, failure: f });

// ─── توقّع البيئة ───────────────────────────────────────────────────────
section("هل البيئة دي المفروض فيها عمال؟");

test("ويندوز = بيئة مضيفة، متوقّع فيها عمال", () => {
  assert.strictEqual(hostExpectsWorkers({ platform: "win32" }), true);
});

test("لينكس = ساندبوكس، مش متوقّع", () => {
  assert.strictEqual(hostExpectsWorkers({ platform: "linux" }), false);
  assert.strictEqual(hostExpectsWorkers({ platform: "darwin" }), false);
});

test("🔴 الحقن اليدوي بيغلب الاستنتاج — في الاتجاهين", () => {
  // الحد المعروف: Claude Code على WSL. من غير الغلبة دي، بيقع solo بصمت
  assert.strictEqual(hostExpectsWorkers({ platform: "linux", expectWorkers: true }), true);
  assert.strictEqual(hostExpectsWorkers({ platform: "win32", expectWorkers: false }), false);
});

test("`false` صريحة مش بتتقرا كـ «مفيش قيمة»", () => {
  // الفخ: `expectWorkers || platform === "win32"` كان هيدي `true` هنا
  assert.strictEqual(hostExpectsWorkers({ platform: "win32", expectWorkers: false }), false);
});

// ─── الأوضاع ────────────────────────────────────────────────────────────
section("جدول القرار");

test("ساندبوكس + مفيش عمال = solo (مش فشل)", () => {
  const r = detectMode({ platform: "linux", probes: [BAD("codex", "missing"), BAD("agy", "missing")] });
  assert.strictEqual(r.mode, MODES.SOLO);
});

test("ساندبوكس بيرجّع solo حتى لو العمال ردّوا", () => {
  // البيئة هي الحاكم — لو مش متوقّع فيها عمال، النتيجة solo
  const r = detectMode({ platform: "linux", probes: [OK("codex"), OK("agy")] });
  assert.strictEqual(r.mode, MODES.SOLO);
});

test("مضيف + كل العمال ردّوا = team", () => {
  const r = detectMode({ platform: "win32", probes: [OK("codex"), OK("agy")] });
  assert.strictEqual(r.mode, MODES.TEAM);
  assert.deepStrictEqual(r.reachable, ["codex", "agy"]);
});

test("🔴🔴 مضيف + عامل واحد بس = blocked مش team", () => {
  // ده **قلب الميزة**. لو رجّع team هنا، الخطة اللي فيها مهمتين
  // هتتنفّذ نصّها وتفشل بعد ما الـ worktrees اتعملت.
  const r = detectMode({ platform: "win32", probes: [OK("codex"), BAD("agy", "auth")] });
  assert.strictEqual(r.mode, MODES.BLOCKED, "التشغيل الجزئي عدّى من غير إذن صريح");
});

test("🔴🔴 مضيف + مفيش عمال = blocked مش solo", () => {
  // ده الفشل الصامت اللي الميزة كلها موجودة عشانه:
  // العامل المكسور في Claude Code لازم **مايبقاش** زي الغايب في Cowork
  const r = detectMode({ platform: "win32", probes: [BAD("codex", "auth"), BAD("agy", "auth")] });
  assert.strictEqual(r.mode, MODES.BLOCKED, "الفريق المكسور اتقرا كـ solo — ده الفشل الصامت");
});

test("--allow-partial بيحوّل الجزئي لـ team — بعلامة", () => {
  const r = detectMode({
    platform: "win32",
    probes: [OK("codex"), BAD("agy", "auth")],
    allowPartial: true,
  });
  assert.strictEqual(r.mode, MODES.TEAM);
  assert.strictEqual(r.partial, true, "التشغيل الجزئي عدّى من غير ما يتعلّم");
});

test("--allow-partial مبيعملش team لو مفيش ولا عامل", () => {
  const r = detectMode({
    platform: "win32",
    probes: [BAD("codex"), BAD("agy")],
    allowPartial: true,
  });
  assert.strictEqual(r.mode, MODES.BLOCKED);
});

test("مضيف من غير probes خالص = blocked", () => {
  // القايمة الفاضية مش «كله تمام» — هي «مفحصناش»
  assert.strictEqual(detectMode({ platform: "win32", probes: [] }).mode, MODES.BLOCKED);
});

// ─── الأسباب والوصف ─────────────────────────────────────────────────────
section("التبليغ");

test("سبب مكتوب في كل الحالات", () => {
  for (const p of ["win32", "linux"]) {
    for (const probes of [[OK("codex"), OK("agy")], [BAD("codex")], []]) {
      const r = detectMode({ platform: p, probes });
      assert.ok(r.reason && r.reason.length > 5, `مفيش سبب لـ ${p}/${probes.length}`);
    }
  }
});

test("blocked بيسمّي العامل ونوع فشله", () => {
  const r = detectMode({ platform: "win32", probes: [BAD("agy", "auth"), BAD("codex", "quota")] });
  const d = describeMode(r);
  assert.ok(d.detail.includes("agy"), "اسم العامل مش ظاهر");
  assert.ok(d.detail.includes("auth"), "نوع الفشل مش ظاهر");
  assert.ok(d.detail.includes("quota"));
});

test("team بيقول متكتبش كود · solo بيقول اكتب", () => {
  const team = describeMode(detectMode({ platform: "win32", probes: [OK("codex"), OK("agy")] }));
  const solo = describeMode(detectMode({ platform: "linux", probes: [] }));
  assert.ok(/متكتبش/.test(team.detail), "وضع الفريق مش بيمنع الكتابة");
  assert.ok(/اكتب/.test(solo.detail), "وضع solo مش بيسمح بالكتابة");
});

test("مبيرميش على أي مدخل", () => {
  for (const bad of [undefined, {}, { probes: null }, { platform: null, probes: [null, 3] }]) {
    assert.doesNotThrow(() => describeMode(detectMode(bad)), `رمى على ${JSON.stringify(bad)}`);
  }
});

// ─── الخلاصة ────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(52)}`);
console.log(`\x1b[32m✅ ${passed} PASSED\x1b[0m` + (failed ? `  \x1b[31m❌ ${failed} FAILED\x1b[0m` : ""));
if (failed) process.exit(1);
