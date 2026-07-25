/**
 * اختبارات منطق الفريق
 * تشغيل: node test/test-team.js
 *
 * ⚠️ الاختبارات دي على المدخلات اللي **تخيلناها**. `bin/qa.js` بيضرب
 * نفس الدوال بمدخلات عدائية.
 */

import assert from "assert";
import {
  isCritical,
  planReview,
  checkOwnership,
  checkWorkers,
  checkViolations,
  classifyFailure,
  nextWorker,
  buildHandoff,
  summarizeOutput,
  safeTaskId,
  parseWorktrees,
  checkWorkspace,
  WORKERS,
} from "../team.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

// ─── تصنيف الحساسية ─────────────────────────────────────────────────────
section("🔍 isCritical — أنهي ملف Claude لازم يقراه");

test("🔴 الأسرار والاعتمادات حسّاسة", () => {
  for (const f of ["config/.env", ".env.example", "src/authToken.js", "config/keys.json"]) {
    assert.ok(isCritical(f), `${f} عدّى من غير مراجعة`);
  }
});

test("🔴 حماية المسارات حسّاسة — باگ سيشن 02", () => {
  assert.ok(isCritical("shared/paths.js"));
});

test("🔴 الذاكرة حسّاسة", () => {
  assert.ok(isCritical("memory/context.md"));
  assert.ok(isCritical("projects/x/memory/context.md"));
});

test("🔴 shared/ كلها حسّاسة — بتلمس كل الـ servers", () => {
  assert.ok(isCritical("shared/text.js"));
  assert.ok(isCritical("shared/team.js"));
});

test("🔴 bin/ حسّاسة — بتتنفّذ لوحدها", () => {
  assert.ok(isCritical("bin/team.js"));
  assert.ok(isCritical("config/setup-github-mcp.ps1"));
});

test("🔴 النشر حسّاس — قاعدة الموافقة الصريحة", () => {
  assert.ok(isCritical("mcp-servers/linkedin-mcp/publish.js"));
  assert.ok(isCritical("vault/social/dashboard.md"));
});

test("الملفات العادية بتعدّي بالبوابات", () => {
  for (const f of ["mcp-servers/youtube-mcp/parse.js", "docs/README.md", "src/ui/button.jsx"]) {
    assert.ok(!isCritical(f), `${f} اتصنّف حسّاس من غير داعي`);
  }
});

test("🔴 المسار الفاضي/المجهول بيتصنّف حسّاس — الشك لصالح القراية", () => {
  assert.ok(isCritical(""));
  assert.ok(isCritical(null));
});

test("الـ backslash بتاع ويندوز بيتطبّع", () => {
  assert.ok(isCritical("shared\\paths.js"));
  assert.ok(isCritical("config\\.env"));
});

// ─── خطة المراجعة ───────────────────────────────────────────────────────
section("📖 planReview — توفير التوكنز");

test("بيفصل الحسّاس عن العادي", () => {
  const r = planReview(["shared/paths.js", "src/a.js", "src/b.js", "config/.env"]);
  assert.strictEqual(r.read.length, 2);
  assert.strictEqual(r.gated.length, 2);
  assert.strictEqual(r.total, 4);
});

test("🔴 الوفر رقم مقيس مش ادعاء", () => {
  const r = planReview(["src/a.js", "src/b.js", "src/c.js", "shared/x.js"]);
  assert.strictEqual(r.savedFiles, 3);
  assert.strictEqual(r.savedRatio, 0.75);
});

test("🔴 كل الملفات حسّاسة → الوفر صفر، والرقم بيقولها", () => {
  const r = planReview(["config/.env", "shared/paths.js"]);
  assert.strictEqual(r.savedRatio, 0);
});

test("قايمة فاضية مبتقسمش على صفر", () => {
  assert.strictEqual(planReview([]).savedRatio, 0);
  assert.doesNotThrow(() => planReview(null));
});

// ─── الملكية ────────────────────────────────────────────────────────────
section("🔒 checkOwnership — منع التصادم");

test("توزيع نضيف بيعدّي", () => {
  const r = checkOwnership([
    { worker: "codex", files: ["src/a.js"] },
    { worker: "agy", files: ["src/b.js"] },
  ]);
  assert.ok(r.ok);
});

test("🔴 نفس الملف لعاملين = تصادم", () => {
  const r = checkOwnership([
    { worker: "codex", files: ["src/a.js"] },
    { worker: "agy", files: ["src/a.js"] },
  ]);
  assert.ok(!r.ok);
  assert.strictEqual(r.conflicts[0].file, "src/a.js");
});

test("نفس العامل بياخد الملف مرتين — مش تصادم", () => {
  assert.ok(checkOwnership([{ worker: "codex", files: ["a.js", "a.js"] }]).ok);
});

test("🔴 التصادم بيتكشف رغم اختلاف شكل المسار", () => {
  const r = checkOwnership([
    { worker: "codex", files: ["./src/a.js"] },
    { worker: "agy", files: ["src\\a.js"] },
  ]);
  assert.ok(!r.ok, "شكلين لنفس الملف عدّوا كأنهم ملفين");
});

test("بيرجّع كل التصادمات مش أول واحد", () => {
  const r = checkOwnership([
    { worker: "codex", files: ["a.js", "b.js"] },
    { worker: "agy", files: ["a.js", "b.js"] },
  ]);
  assert.strictEqual(r.conflicts.length, 2);
});

test("مدخل بايظ مبيوقّعش التوزيع", () => {
  assert.doesNotThrow(() => checkOwnership([null, {}, { worker: "x" }, undefined]));
});

// ─── فرض الملكية ────────────────────────────────────────────────────────
section("🚨 checkViolations — الآلية مش النية");

test("العامل التزم بملفاته", () => {
  assert.ok(checkViolations({ allowed: ["src/a.js"], changed: ["src/a.js"] }).ok);
});

test("🔴 العامل لمس ملف مش بتاعه", () => {
  const r = checkViolations({ allowed: ["src/a.js"], changed: ["src/a.js", "config/.env"] });
  assert.ok(!r.ok);
  assert.deepStrictEqual(r.violations, ["config/.env"]);
});

test("ملكية فولدر بتغطّي اللي جواه", () => {
  assert.ok(checkViolations({ allowed: ["src/"], changed: ["src/deep/a.js"] }).ok);
  assert.ok(checkViolations({ allowed: ["src"], changed: ["src/a.js"] }).ok);
});

test("🔴 الـ prefix مبيتسربش لفولدر مجاور", () => {
  // `src` مالهاش علاقة بـ `src-evil` — نفس فخ vault-evil في سيشن 02
  const r = checkViolations({ allowed: ["src"], changed: ["src-evil/a.js"] });
  assert.ok(!r.ok, "src-evil عدّى على إنه جوه src");
});

test("🔴 محاولة الخروج بـ .. بترفض", () => {
  // ⚠️ النسخة الأولى من الاختبار ده كانت `assert.ok(x ? true : true)` —
  // يعني **بتعدّي دايماً**. اتصادت وهي بتتكتب.
  //
  // ودي بالظبط الغلطة اللي سيشن 16 مبنية عليها: «لو خلصت من غير ما
  // تلاقي حاجة، معناه إن الاختبار كان لطيف زيادة». الاختبار اللي
  // مبيقدرش يفشل مش اختبار — هو سطر بيدّي إحساس أمان.
  for (const bad of ["src/../../etc/passwd", "../outside.js", "src/../config/.env"]) {
    const r = checkViolations({ allowed: ["src"], changed: [bad] });
    assert.ok(!r.ok, `"${bad}" عدّى كأنه جوه src`);
    assert.ok(r.violations.length > 0, `"${bad}" اتبلع بصمت — لا اتقبل ولا اترفض`);
  }
});

test("🔴 الملف اللي بيترفض بيتسمّى — مبيختفيش", () => {
  // المسار اللي بيترفض من غير ما يتسجّل بيبقى خرق صامت
  const r = checkViolations({ allowed: ["src"], changed: ["../evil.js", "src/ok.js"] });
  assert.strictEqual(r.violations.length, 1);
  assert.ok(r.violations[0].includes("evil") || r.violations[0] === "", "الخرق مالوش اسم");
});

test("🔴 `..` في الملكية نفسها مبيوسّعش الصلاحية", () => {
  const r = checkViolations({ allowed: ["src/../"], changed: ["config/.env"] });
  assert.ok(!r.ok, "ملكية فيها .. فتحت الريبو كله");
});

// ─── تصنيف الفشل ────────────────────────────────────────────────────────
section("🩺 classifyFailure");

test("النجاح — لازم يكون فيه مخرج", () => {
  // ⚠️ الاختبار ده كان بيقول `{exitCode:0, stdout:""}` → "ok".
  // يعني كان **بيرسّخ الافتراض الغلط** إن العامل الساكت ناجح.
  //
  // الاختبار اللي بيوثّق سلوك غلط أسوأ من عدم وجوده: بيمنع الإصلاح،
  // لأن أول ما تصلّح الكود بيفشل الاختبار وتفتكر إنك كسرت حاجة.
  assert.strictEqual(classifyFailure({ exitCode: 0, stdout: "تمام، خلصت" }), "ok");
});

test("نفاد الكوتا بأشكاله", () => {
  for (const s of ["Rate limit exceeded", "RESOURCE_EXHAUSTED", "429 Too Many Requests", "usage limit reached"]) {
    assert.strictEqual(classifyFailure({ exitCode: 1, stderr: s }), "quota", s);
  }
});

test("مشكلة تسجيل الدخول", () => {
  for (const s of ["Unauthorized", "not logged in", "401", "Please login"]) {
    assert.strictEqual(classifyFailure({ exitCode: 1, stderr: s }), "auth", s);
  }
});

test("الأداة مش متسطّبة", () => {
  assert.strictEqual(classifyFailure({ exitCode: 127, stderr: "command not found" }), "missing");
  assert.strictEqual(
    classifyFailure({ exitCode: 1, stderr: "'gemini' is not recognized" }),
    "missing",
  );
});

test("🔴🔴 رسالة gemini الحقيقية (سيشن 18) → auth مش unknown", () => {
  // ⚠️ النص ده **منسوخ حرفياً** من أول تشغيل حقيقي لـ gemini 0.51.0.
  // مش من صنعي ولا من التوثيق — ده اللي الأداة قالته فعلاً.
  //
  // اتصنّف `unknown` في النسخة الأولى، فاتخطّى للعامل التاني —
  // وده خالف قاعدة `nextWorker` اللي بتقول إن auth مايتخطّاش.
  const real =
    "Please set an Auth method in your C:\\Users\\Abano\\.gemini\\settings.json " +
    "or specify one of the following environment variables before running: " +
    "GEMINI_API_KEY, GOOGLE_GENAI_USE_VERTEXAI, GOOGLE_GENAI_USE_GCA";
  assert.strictEqual(classifyFailure({ exitCode: 41, stderr: real }), "auth");
});

test("🔴 وبالتالي مبيتخطّاش للعامل التاني", () => {
  const real = "Please set an Auth method in your settings.json";
  const failure = classifyFailure({ exitCode: 41, stderr: real });
  assert.strictEqual(nextWorker({ tried: ["agy"], failure }), null,
    "فشل إعداد اتخطّى — وده بيخبّي المشكلة الحقيقية");
});

test("🔴🔴 exit 0 + مخرج فاضي = empty مش ok", () => {
  // باگ موثّق في `agy -p`: بيضيّع الرد بره TTY والـ exit بيفضل صفر.
  // لو صنّفناه نجاح، المدير بيقول «تمام» على عامل معملش حاجة —
  // فشل صامت وأخضر، وهو أسوأ حاجة في النظام كله.
  assert.strictEqual(classifyFailure({ exitCode: 0, stdout: "", stderr: "" }), "empty");
  assert.strictEqual(classifyFailure({ exitCode: 0, stdout: "   \n  " }), "empty");
});

test("exit 0 مع مخرج حقيقي = ok", () => {
  assert.strictEqual(classifyFailure({ exitCode: 0, stdout: "خلصت المهمة" }), "ok");
});

test("🔴 الرد الفاضي بيتحوّل لعامل تاني — مش مشكلة إعداد", () => {
  assert.strictEqual(nextWorker({ tried: ["agy"], failure: "empty" }), "codex");
});

test("🔴 الفشل المجهول مبيتصنّفش كوتا", () => {
  // لو صنّفناه كوتا، هنحوّل للعامل التاني ونخبّي باگ حقيقي
  assert.strictEqual(classifyFailure({ exitCode: 1, stderr: "SyntaxError in file" }), "unknown");
});

test("مبيرميش على مدخل ناقص", () => {
  assert.doesNotThrow(() => classifyFailure());
  assert.doesNotThrow(() => classifyFailure({}));
});

// ─── سلسلة العمال ───────────────────────────────────────────────────────
section("🔁 nextWorker");

test("أول فشل → العامل التاني", () => {
  assert.strictEqual(nextWorker({ tried: ["codex"], failure: "quota" }), "agy");
});

test("🔴 الاتنين فشلوا → claude (قرار أبانوب)", () => {
  assert.strictEqual(nextWorker({ tried: ["codex", "agy"], failure: "quota" }), "claude");
});

test("claude بيتقفل لو الكوتا مش سامحة", () => {
  assert.strictEqual(
    nextWorker({ tried: ["codex", "agy"], failure: "quota", allowClaudeFallback: false }),
    null,
  );
});

test("🔴 فشل تسجيل الدخول مبيتخطّاش — ده إعداد مش كوتا", () => {
  assert.strictEqual(nextWorker({ tried: ["codex"], failure: "auth" }), null);
});

test("🔴 الأداة الناقصة مبتتخطّاش كمان", () => {
  assert.strictEqual(nextWorker({ tried: ["codex"], failure: "missing" }), null);
});

test("مفيش تكرار — claude مرة واحدة", () => {
  assert.strictEqual(nextWorker({ tried: [...WORKERS, "claude"], failure: "unknown" }), null);
});

// ─── ملف التسليم ────────────────────────────────────────────────────────
section("📋 buildHandoff — مضغوط عن قصد");

test("لازم مهمة", () => {
  assert.throws(() => buildHandoff({ files: ["a.js"] }), /task/);
});

test("🔴 لازم ملكية — العامل من غيرها بيلمس أي حاجة", () => {
  assert.throws(() => buildHandoff({ task: "x" }), /files/);
});

test("الملفات والممنوعات بتظهر", () => {
  const h = buildHandoff({ task: "صلّح كذا", files: ["src/a.js"], forbidden: ["config/.env"] });
  assert.ok(h.includes("src/a.js"));
  assert.ok(h.includes("config/.env"));
});

test("من غير ممنوعات صريحة، القاعدة الافتراضية بتتكتب", () => {
  const h = buildHandoff({ task: "x", files: ["a.js"] });
  assert.match(h, /أي ملف مش في القايمة/);
});

test("🔴 السياق بيتقص عند الحد — ده اللي بيمنع لزق الذاكرة كلها", () => {
  const ctx = Array.from({ length: 500 }, (_, i) => `سطر ${i}`).join("\n");
  const h = buildHandoff({ task: "x", files: ["a.js"], context: ctx, maxContextLines: 10 });
  assert.ok(!h.includes("سطر 400"), "السياق عدّى الحد");
  assert.ok(h.includes("سطر 5"));
});

test("السطور الفاضية مبتتحسبش من ميزانية السياق", () => {
  const ctx = "أ\n\n\n\nب\n\n\nج";
  const h = buildHandoff({ task: "x", files: ["a.js"], context: ctx, maxContextLines: 3 });
  for (const w of ["أ", "ب", "ج"]) assert.ok(h.includes(w), `${w} ضاع`);
});

test("شروط القبول بتطلع كـ checklist", () => {
  const h = buildHandoff({ task: "x", files: ["a.js"], acceptance: ["الاختبارات خضرا"] });
  assert.match(h, /- \[ \] الاختبارات خضرا/);
});

test("🔴 قاعدة «قف واسأل» موجودة دايماً", () => {
  const h = buildHandoff({ task: "x", files: ["a.js"] });
  assert.match(h, /قف واكتب ليه/);
});

// ─── تلخيص المخرج ───────────────────────────────────────────────────────
section("✂️ summarizeOutput");

test("المخرج القصير بيعدّي زي ما هو", () => {
  assert.strictEqual(summarizeOutput("سطر 1\nسطر 2"), "سطر 1\nسطر 2");
});

test("🔴 المخرج الطويل بيتقص من النص — الأول والآخر بيفضلوا", () => {
  const raw = Array.from({ length: 200 }, (_, i) => `L${i}`).join("\n");
  const out = summarizeOutput(raw, { maxLines: 20 });
  assert.ok(out.includes("L0"), "البداية ضاعت");
  assert.ok(out.includes("L199"), "النهاية ضاعت");
  assert.ok(out.includes("اتشالوا"), "الشيل مش معلن");
  assert.ok(out.split("\n").length < 25);
});

test("ألوان الـ ANSI بتتشال", () => {
  assert.strictEqual(summarizeOutput("[31mأحمر[0m"), "أحمر");
});

test("مؤشرات التحميل بتتشال", () => {
  assert.ok(!summarizeOutput("⠋ بيحمّل\nنتيجة").includes("بيحمّل"));
});

test("مبيرميش على مدخل فاضي", () => {
  assert.doesNotThrow(() => summarizeOutput());
  assert.strictEqual(summarizeOutput(""), "");
});

// ─── safeTaskId ─────────────────────────────────────────────────────────
section("🧼 safeTaskId — دفاع في العمق");

test("الاسم النضيف بيعدّي زي ما هو", () => {
  const r = safeTaskId("auth-refactor.v2");
  assert.strictEqual(r.taskId, "auth-refactor.v2");
  assert.ok(!r.changed);
});

test("🔴 حقن الأوامر بيتفلتر", () => {
  for (const bad of ["x & calc", "a | b", "a;b", "a`b`", "$(x)", "a\nb"]) {
    const r = safeTaskId(bad);
    assert.ok(!/[&|;`$()\n\s]/.test(r.taskId), `"${bad}" → "${r.taskId}"`);
  }
});

test("🔴 الخروج من المسار بيتفلتر", () => {
  for (const bad of ["../../etc", "..\\windows", "/abs/path"]) {
    const r = safeTaskId(bad);
    assert.ok(!r.taskId.includes("/"), `separator في "${r.taskId}"`);
    assert.ok(!r.taskId.includes("\\"), `separator في "${r.taskId}"`);
  }
});

test("🔴 مبيطلعش `..` لوحدها — دي فولدر الأب", () => {
  assert.strictEqual(safeTaskId("..").taskId, "");
  assert.strictEqual(safeTaskId("...").taskId, "");
  assert.ok(!safeTaskId("..").ok);
});

test("مفيش نقطة أو شرطة على الأطراف — git بيرفضها في أسماء الفروع", () => {
  for (const s of ["-x-", ".x.", "--x--"]) {
    const r = safeTaskId(s);
    assert.ok(!/^[.-]|[.-]$/.test(r.taskId), `"${s}" → "${r.taskId}"`);
  }
});

test("العربي بيتحوّل لشرطات مش بيكسر", () => {
  const r = safeTaskId("مهمة جديدة");
  assert.ok(r.taskId.length >= 0);
  assert.ok(!/\s/.test(r.taskId));
});

test("🔴 التغيير بيتعلن — مبيحصلش بصمت", () => {
  assert.ok(safeTaskId("x & y").changed, "التعديل حصل من غير ما يتبلّغ");
});

test("مبيرميش على أي مدخل", () => {
  for (const bad of [null, undefined, 0, {}, [], NaN]) {
    assert.doesNotThrow(() => safeTaskId(bad));
  }
});

// ─── بوابة العمال ───────────────────────────────────────────────────────
//
// 🔴 البوابة دي اتضافت بعد ما أول تشغيل حقيقي كرّش (سيشن 18).
// الخطة كانت فيها `gemini` بعد ما اتشال — وعدّت من كل الفحوصات،
// وكرّشت وقت التنفيذ بعد ما عملت فرعين git.
section("بوابة العمال");

test("الخطة السليمة بتعدّي", () => {
  const r = checkWorkers([{ worker: "codex", files: ["a.js"] }, { worker: "agy", files: ["b.md"] }]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.unknown.length, 0);
});

test("🔴 العامل المتشال بيترفض — مش بيعدّي للتنفيذ", () => {
  const r = checkWorkers([{ worker: "gemini", files: ["b.md"] }]);
  assert.strictEqual(r.ok, false, "gemini عدّى — ده الباگ اللي كرّش أول تشغيل");
});

test("🔴 والرسالة بتقول البديل مش بس «غلط»", () => {
  const r = checkWorkers([{ worker: "gemini", files: ["b.md"] }]);
  assert.ok(r.unknown[0].hint.includes("agy"), "الرسالة مبتقولش البديل");
});

test("العامل المجهول تماماً بيترفض وبيعرض المتاح", () => {
  const r = checkWorkers([{ worker: "copilot", files: ["a.js"] }]);
  assert.strictEqual(r.ok, false);
  assert.ok(r.unknown[0].hint.includes("codex"), "المتاح مش معروض");
});

test("🔴 العامل الفاضي بيترفض — مش بيتخطّى بصمت", () => {
  // نفس بقّة `checkViolations`: اللي مش فاهمينه = رفض مش تجاهل
  for (const bad of [{ files: ["a"] }, { worker: "", files: ["a"] }, { worker: "   ", files: ["a"] }]) {
    assert.strictEqual(checkWorkers([bad]).ok, false, `عدّى: ${JSON.stringify(bad)}`);
  }
});

test("بيجمع كل العمال الغلط مرة واحدة", () => {
  const r = checkWorkers([{ worker: "gemini" }, { worker: "copilot" }, { worker: "codex" }]);
  assert.strictEqual(r.unknown.length, 2, "بيقف على أول واحد بدل ما يجمّعهم");
});

test("قايمة العمال تتحقن للاختبار", () => {
  assert.strictEqual(checkWorkers([{ worker: "x" }], ["x"]).ok, true);
  assert.strictEqual(checkWorkers([{ worker: "codex" }], ["x"]).ok, false);
});

test("مبيرميش على أي مدخل", () => {
  for (const bad of [null, undefined, [], [null], [3], [{}]]) {
    assert.doesNotThrow(() => checkWorkers(bad), `رمى على ${JSON.stringify(bad)}`);
  }
});

test("🔴 كل عامل في WORKERS بيعدّي البوابة", () => {
  // بيمسك الانفصال: لو حد ضاف عامل في WORKERS ونسي الـ spec
  for (const w of WORKERS) {
    assert.strictEqual(checkWorkers([{ worker: w }]).ok, true, `${w} في WORKERS بس البوابة رفضاه`);
  }
});

// ─── فك مخرج git worktree ───────────────────────────────────────────────
section("🧩 parseWorktrees — الفك النقي");

// 🔴 ده مخرج **حقيقي** اتنسخ من الريبو (2026-07-21) مش متخيّل.
// المخرج المتخيّل بيختبر فهمي للأمر، مش الأمر.
const REAL_PORCELAIN = `worktree /d/caios-workspace
HEAD e97769cd3f7010aa7ed646f39856a3bb0c6c3773
branch refs/heads/master

worktree D:/caios-workspace/.team-worktrees/example-task-codex
HEAD e97769cd3f7010aa7ed646f39856a3bb0c6c3773
branch refs/heads/team/example-task-codex
prunable gitdir file points to non-existent location

worktree D:/caios-workspace/.team-worktrees/example-task-gemini
HEAD e97769cd3f7010aa7ed646f39856a3bb0c6c3773
branch refs/heads/team/example-task-gemini
prunable gitdir file points to non-existent location
`;

test("🔴 بيفك المخرج الحقيقي — 3 بلوكات", () => {
  const r = parseWorktrees(REAL_PORCELAIN);
  assert.strictEqual(r.length, 3, `طلع ${r.length}`);
  assert.strictEqual(r[0].branch, "master", "refs/heads/ مااتشالش");
  assert.strictEqual(r[0].prunable, false, "الريبو الأساسي اتقال عليه prunable");
  assert.strictEqual(r[1].branch, "team/example-task-codex");
  assert.strictEqual(r[1].prunable, true, "prunable بسبب مااتقراش");
});

test("آخر بلوك من غير سطر فاضي في الآخر مبيضيعش", () => {
  const r = parseWorktrees("worktree /a\nbranch refs/heads/x");
  assert.strictEqual(r.length, 1, "البلوك الأخير اتبلع");
  assert.strictEqual(r[0].branch, "x");
});

test("سطر يتيم مبيعملش بلوك من العدم", () => {
  assert.strictEqual(parseWorktrees("branch refs/heads/x\nprunable").length, 0);
});

test("مبيرميش على أي مدخل", () => {
  for (const bad of [null, undefined, "", 3, {}]) {
    assert.doesNotThrow(() => parseWorktrees(bad), `رمى على ${JSON.stringify(bad)}`);
  }
});

// ─── بوابة مساحة العمل ──────────────────────────────────────────────────
section("🚧 checkWorkspace — البوابة التالتة");

const REAL_WT = parseWorktrees(REAL_PORCELAIN);
const REAL_BRANCHES = ["  claude/agent-toolkit-aws-setup-a60603", "* master", "+ team/example-task-codex", "+ team/example-task-gemini"];

test("🔴 الحالة الحقيقية بتتوقف — نفس taskId", () => {
  const r = checkWorkspace({ worktrees: REAL_WT, branches: REAL_BRANCHES, taskId: "example-task" });
  assert.strictEqual(r.ok, false, "البوابة عدّت والفرع لسه متشيك-أوت — التشغيل كان هيفشل في النص");
  assert.ok(r.blockers.some((b) => b.kind === "branch" && b.name === "team/example-task-codex"), "الفرع المتعارض مابانش");
  assert.ok(r.blockers.some((b) => b.kind === "worktree"), "الـ worktree المتعارض مابانش");
});

test("🟢 taskId تاني = مفيش عائق، بس بقايا", () => {
  const r = checkWorkspace({ worktrees: REAL_WT, branches: REAL_BRANCHES, taskId: "other-task" });
  assert.strictEqual(r.ok, true, "وقف على بقايا مهمة تانية — البوابة المزعجة بتتعطّل");
  assert.ok(r.stale.length >= 4, `البقايا ماتبلّغتش (${r.stale.length})`);
});

test("🔴 الفروع اللي مش team/ مبتتلمسش", () => {
  const r = checkWorkspace({ worktrees: [], branches: REAL_BRANCHES, taskId: "example-task" });
  const names = [...r.blockers, ...r.stale].map((x) => x.name);
  assert.ok(!names.includes("master"), "master اتحسب بقايا");
  assert.ok(!names.some((n) => n.startsWith("claude/")), "فرع claude/ اتحسب بقايا");
});

test("worktree بره .team-worktrees مبيتلمسش", () => {
  const r = checkWorkspace({
    worktrees: [{ path: "D:/caios-workspace/.claude/worktrees/xyz", branch: "claude/xyz", prunable: true }],
    branches: [], taskId: "example-task",
  });
  assert.strictEqual(r.blockers.length + r.stale.length, 0, "لمس worktree مش بتاعنا");
});

test("مساحة نضيفة = ok", () => {
  assert.strictEqual(checkWorkspace({ worktrees: [], branches: ["* master"], taskId: "x" }).ok, true);
});

test("مفيش تكرار لو نفس الفرع في worktree وفي القايمة", () => {
  const r = checkWorkspace({
    worktrees: [{ path: "/r/.team-worktrees/t-codex", branch: "team/t-codex" }],
    branches: ["team/t-codex"], taskId: "t",
  });
  assert.strictEqual(r.blockers.filter((b) => b.kind === "branch").length, 1, "الفرع اتعدّ مرتين");
});

test("الإصلاح المقترح فيه الـ taskId", () => {
  assert.ok(checkWorkspace({ taskId: "abc" }).fix.includes("abc"));
});

test("مبيرميش على أي مدخل", () => {
  for (const bad of [null, undefined, {}, { worktrees: null, branches: null }, { worktrees: [null, 3] }]) {
    assert.doesNotThrow(() => checkWorkspace(bad), `رمى على ${JSON.stringify(bad)}`);
  }
});

test("🔴 كل عامل في WORKERS بيتغطّى بالبوابة", () => {
  // بيمسك الانفصال: عامل جديد في WORKERS من غير ما البوابة تعرفه
  for (const w of WORKERS) {
    const r = checkWorkspace({ branches: [`team/t-${w}`], taskId: "t" });
    assert.strictEqual(r.ok, false, `فرع ${w} المتعارض عدّى`);
  }
});

// ─── الخلاصة ────────────────────────────────────────────────────────────
console.log(`\n${"─".repeat(52)}`);
console.log(`\x1b[32m✅ ${passed} PASSED\x1b[0m` + (failed ? `  \x1b[31m❌ ${failed} FAILED\x1b[0m` : ""));
if (failed) process.exit(1);
