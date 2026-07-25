#!/usr/bin/env node
/**
 * CAIOS — المدير
 *
 *   npm run team:doctor              # هل العمال موجودين وبيردّوا؟
 *   npm run team -- plan <خطة.json>  # معاينة التوزيع — مبيشغّلش
 *   npm run team -- run <خطة.json>   # تشغيل حقيقي
 *
 * ─────────────────────────────────────────────────────────────
 * 🟢 الدور: Claude **مدير**. العمال `codex` و `agy`.
 *
 * السكربت ده مبيكتبش كود — بيوزّع، بيشغّل، بيفحص، بيدمج.
 * الاستثناء الوحيد: لو العاملين فشلوا، بيرجّع `needsClaude` للمدير
 * ياخد القرار (قرار أبانوب: «كمّل انت لو الكوتا تسمح»).
 *
 * 🔴 المعاينة هي الافتراضي — زي `build-context.js` و `new-project.js`.
 * السكربت ده بيعمل worktrees وبيدمج فروع؛ الغلط هنا بيلوّث تاريخ git.
 * ─────────────────────────────────────────────────────────────
 *
 * شكل ملف الخطة:
 * {
 *   "taskId": "auth-refactor",
 *   "project": "اسم-البروجيكت",          // اختياري — بيربط بذاكرته
 *   "assignments": [
 *     { "worker": "codex",  "task": "...", "files": ["src/a.js"],
 *       "acceptance": ["npm test أخضر"] },
 *     { "worker": "agy",    "task": "...", "files": ["docs/"] }
 *   ]
 * }
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { checkOwnership, checkWorkers, checkWorkspace, parseWorktrees, planReview, buildHandoff, nextWorker, safeTaskId } from "../shared/team.js";
import { probe, delegate, run, WORKER_SPEC } from "./lib/workers.js";
import { createWorktree, removeWorktree, auditWorker, diffFor, mergeWorker } from "./lib/ownership.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`, green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`, dim: (s) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`, blue: (s) => `\x1b[34m${s}\x1b[0m`,
};
const die = (m) => { console.error(C.red(`❌ ${m}`)); process.exit(1); };

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--")) ?? "help";
const planPath = argv.filter((a) => !a.startsWith("--"))[1];
const WRITE = argv.includes("--write");

// ═══ doctor ══════════════════════════════════════════════════════════
if (cmd === "doctor") {
  console.log(`\n${C.blue("🩺 فحص العمال")}\n`);
  let ready = 0;

  for (const w of Object.keys(WORKER_SPEC)) {
    const r = await probe(w);
    if (r.ok) {
      ready++;
      console.log(`  ${C.green("✅")} ${w.padEnd(8)} ${C.dim(r.version ?? "")}`);
    } else {
      const hint = {
        // ⚠️ اسم حزمة `codex` متحقَّق منه. حزمة `agy` **مش** متحقَّق
        // منها — عشان كده الرسالة بتقول «سطّبه» من غير ما تدّعي أمر
        // معيّن. الأمر الغلط في رسالة إرشادية أسوأ من مفيش أمر.
        missing:
          w === "codex"
            ? "npm install -g @openai/codex"
            : "سطّب Antigravity CLI وتأكد إن `agy` في الـ PATH",
        auth: `شغّل \`${w}\` مرة واحدة وسجّل دخول`,
        quota: "الكوتا خلصت — استنى النافذة تتجدد",
      }[r.failure] ?? r.stderr?.slice(0, 120);
      console.log(`  ${C.red("❌")} ${w.padEnd(8)} ${C.dim(r.failure)} — ${hint}`);
    }
  }

  console.log(
    `\n  ${ready}/${Object.keys(WORKER_SPEC).length} جاهزين` +
      (ready === 0 ? C.red("  🔴 مفيش عمال — المدير مش هيقدر يوزّع") : ""),
  );
  console.log(
    C.dim(
      "\n  ⚠️ الفحص ده بيثبت إن الأداة **بترد** بس. إنها بتنفّذ مهمة صح\n" +
        "     مبيبانش غير من أول تشغيل حقيقي — نفس درس سيشن 15.\n",
    ),
  );
  process.exit(ready === 0 ? 1 : 0);
}

// ═══ clean ═══════════════════════════════════════════════════════════
//
// 🔴 الأمر ده اتضاف بعد أول تشغيل حقيقي (سيشن 18) ساب worktrees
// وفروع معلّقة. التنضيف اليدوي بـ `git worktree remove` بيفشل لما
// الـ worktree يكون اتعمل من جهاز تاني (المسار المطلق جوّه
// `.git/worktrees/*/gitdir` بيبقى غلط) — وساعتها `prune` هو الحل.
if (cmd === "clean") {
  const filter = argv.filter((a) => !a.startsWith("--"))[1] ?? "";
  console.log(`\n${C.blue("🧹 تنضيف")}${filter ? C.dim(`  · فلتر: ${filter}`) : ""}\n`);

  if (!WRITE) {
    const list = await run("git", ["worktree", "list"], { cwd: ROOT, timeoutMs: 30_000 });
    const lines = list.stdout.split("\n").filter((l) => l.includes(".team-worktrees") && l.includes(filter));
    if (!lines.length) console.log(C.dim("   مفيش worktrees للفريق.\n"));
    else {
      for (const l of lines) console.log(`   ${C.dim(l.trim())}`);
      console.log(`\n${C.yellow("👀 معاينة — مفيش حاجة اتشالت.")}`);
      console.log(C.dim("   ضيف --write عشان تنضّف.\n"));
    }
    process.exit(0);
  }

  const list = await run("git", ["worktree", "list", "--porcelain"], { cwd: ROOT, timeoutMs: 30_000 });
  const dirs = list.stdout
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => l.slice(9).trim())
    .filter((d) => d.includes(".team-worktrees") && d.includes(filter));

  for (const d of dirs) {
    await run("git", ["worktree", "remove", "--force", d], { cwd: ROOT, timeoutMs: 60_000 });
    console.log(`   ${C.green("✓")} ${C.dim(d)}`);
  }
  // `prune` بيمسح السجلات اللي مساراتها بقت مش صالحة — ودي الحالة
  // اللي `remove` بيفشل فيها
  await run("git", ["worktree", "prune"], { cwd: ROOT, timeoutMs: 60_000 });

  const branches = await run("git", ["branch", "--list", `team/${filter}*`], { cwd: ROOT, timeoutMs: 30_000 });
  for (const b of branches.stdout.split("\n").map((s) => s.replace(/^[*+]?\s*/, "").trim()).filter(Boolean)) {
    const r = await run("git", ["branch", "-D", b], { cwd: ROOT, timeoutMs: 30_000 });
    console.log(`   ${r.ok ? C.green("✓") : C.red("✗")} ${C.dim(`فرع ${b}`)}`);
  }

  console.log(C.dim("\n   ⚠️ الـ handoffs في `.team-handoffs/` مااتشالتش — فيها لوجات الأخطاء.\n"));
  process.exit(0);
}

// ═══ help ════════════════════════════════════════════════════════════
if (cmd === "help" || !planPath) {
  console.log(`
${C.cyan("CAIOS — المدير")}

  npm run mode                           ${C.dim("# أنا في أنهي وضع؟ (solo/team)")}
  npm run team:doctor                    ${C.dim("# فحص العمال")}
  npm run team -- plan <خطة.json>        ${C.dim("# معاينة")}
  npm run team -- run <خطة.json> --write ${C.dim("# تنفيذ")}
  npm run team -- clean [taskId]         ${C.dim("# معاينة worktrees المعلّقة")}
  npm run team -- clean [taskId] --write ${C.dim("# شيلها")}
`);
  process.exit(0);
}

// ═══ قراية الخطة ═════════════════════════════════════════════════════
const abs = path.isAbsolute(planPath) ? planPath : path.join(ROOT, planPath);
if (!fs.existsSync(abs)) die(`مش لاقي ${planPath}`);

let plan;
try { plan = JSON.parse(fs.readFileSync(abs, "utf8")); }
catch (e) { die(`الخطة مش JSON صالح: ${e.message}`); }

const { taskId: rawTaskId, assignments = [], project = null } = plan;
if (!rawTaskId) die("الخطة محتاجة `taskId`");
if (!assignments.length) die("الخطة مفيهاش `assignments`");

// 🔴 دفاع في العمق — الطبقة التانية.
//
// `resolveSpawn` في `lib/workers.js` بتحمي **القناة** (حقن أوامر)،
// و `safeTaskId` بتحمي **القيمة** (خروج من المسار، كسر اسم فرع).
//
// المنطق في `shared/team.js` مش هنا — عشان يتختبر (8 assertions).
// النسخة المكررة في الـ CLI كانت هتتفرّع عن الأصل مع أول تعديل.
const idCheck = safeTaskId(rawTaskId);
if (!idCheck.ok) die(`\`taskId\` مفيهوش أي حرف صالح: ${JSON.stringify(rawTaskId)}`);
const taskId = idCheck.taskId;
if (idCheck.changed) {
  console.log(C.yellow(`⚠️  taskId اتحوّل لـ "${taskId}" — بيتحط في مسارات وفروع git`));
}

// ═══ 🔴 بوابة العمال — قبل أي تشغيل وقبل أي worktree ═════════════════
//
// الترتيب هنا **مقصود**: البوابة دي قبل بوابة الملكية وقبل إنشاء أي
// worktree. الخطة اللي فيها عامل مجهول مش محتاجة نفحص ملكيتها أصلاً.
//
// أول تشغيل حقيقي (سيشن 18) كان بيعدّي من غير الفحص ده، ويكرّش بعد
// ما يعمل فرعين git — يعني الغلط اتكلّف حالة، والحالة دي فضلت
// وعارضت التشغيل اللي بعده.
const workerCheck = checkWorkers(assignments);
if (!workerCheck.ok) {
  console.error(C.red(`\n❌ عامل مش معروف — التشغيل اتوقف قبل ما يبدأ\n`));
  for (const u of workerCheck.unknown) {
    console.error(`   ${C.yellow(u.worker)} ${C.dim(`← ${u.hint}`)}`);
  }
  console.error(C.dim(`\n   المتاح: ${workerCheck.known.join(" · ")}\n`));
  process.exit(1);
}

// ═══ 🔴 بوابة الملكية — قبل أي تشغيل ═════════════════════════════════
const own = checkOwnership(assignments);
if (!own.ok) {
  console.error(C.red(`\n❌ تصادم ملكية — التشغيل اتوقف\n`));
  for (const c of own.conflicts) {
    console.error(`   ${c.file} ${C.dim(`← ${c.workers.join(" و ")}`)}`);
  }
  console.error(
    C.dim("\n   عاملين على نفس الملف = تعارض مضمون مش احتمال.\n" +
          "   عدّل الخطة عشان كل ملف يبقى لعامل واحد.\n"),
  );
  process.exit(1);
}

console.log(`\n${C.blue(`🗂️  ${taskId}`)}${project ? C.dim(`  · بروجيكت: ${project}`) : ""}\n`);
for (const a of assignments) {
  console.log(`  ${C.cyan(a.worker.padEnd(8))} ${a.files.length} ملف  ${C.dim(a.task.slice(0, 60))}`);
  for (const f of a.files) console.log(`           ${C.dim(f)}`);
}

// ═══ 🔴 بوابة مساحة العمل — قبل أي worktree ══════════════════════════
//
// البوابتين اللي فوق بيفحصوا **الخطة**. دي بتفحص **الأرض**.
//
// كراش سيشن 18 ساب فروع و worktrees، و `git worktree add -b` بيرفض
// فرع متشيك-أوت في مكان تاني. من غير الفحص ده، التشغيل اللي بعده
// بيفشل **في النص** — بعد ما يكون عمل worktree لأول عامل. والفشل
// الجزئي بيبني طبقة جديدة فوق القديمة.
//
// 🔴 بتتنفّذ في المعاينة كمان (مش بس مع --write). البوابة اللي
// بتبان وقت التنفيذ بس بتخلّي المعاينة تكدب بالأخضر — وده بالظبط
// اللي حصل في سيشن 18.
let ws = { ok: true, blockers: [], stale: [], fix: "" };
try {
  const [wtRaw, brRaw] = await Promise.all([
    run("git", ["worktree", "list", "--porcelain"], { cwd: ROOT, timeoutMs: 30_000 }),
    run("git", ["branch", "--list", "team/*"], { cwd: ROOT, timeoutMs: 30_000 }),
  ]);
  ws = checkWorkspace({
    worktrees: parseWorktrees(wtRaw.stdout),
    branches: brRaw.stdout.split("\n"),
    taskId,
  });
} catch (e) {
  // ⚠️ فشل النداء **مش** «نضيفة». مش عارفين = وقف.
  // نفس قاعدة `checkViolations` و `checkWorkers`: اللي مش فاهمينه
  // بيترفض، مش بيتبلع.
  console.error(C.red(`\n❌ مقدرتش أقرا حالة git — التشغيل اتوقف\n   ${e.message}\n`));
  process.exit(1);
}

if (ws.stale.length) {
  console.log(C.yellow(`\n⚠️  بقايا من مهام تانية (مش بتوقف التشغيل ده):`));
  for (const s of ws.stale) console.log(`   ${C.dim(`${s.kind}  ${s.name}`)}`);
}

if (!ws.ok) {
  console.error(C.red(`\n❌ مساحة العمل مش نضيفة — التشغيل اتوقف قبل ما يبدأ\n`));
  for (const b of ws.blockers) {
    console.error(`   ${C.yellow(b.kind.padEnd(9))} ${b.name}`);
    console.error(`   ${" ".repeat(9)} ${C.dim(`← ${b.hint}`)}`);
  }
  console.error(
    C.dim(`\n   \`worktree add -b\` بيرفض فرع متشيك-أوت في مكان تاني،\n` +
          `   فالتشغيل كان هيفشل في النص وهو سايب worktrees جديدة ورا.\n\n`) +
    C.cyan(`   ${ws.fix}\n`) +
    C.dim(`   🔴 من PowerShell — ساندبوكس Cowork بيكتب بس مبيمسحش.\n`),
  );
  process.exit(1);
}

if (cmd === "plan" || !WRITE) {
  console.log(`\n${C.yellow("👀 معاينة — مفيش حاجة اتشغّلت.")}`);
  console.log(C.dim("   ضيف --write عشان تنفّذ.\n"));
  process.exit(0);
}

// ═══ التشغيل المتوازي ════════════════════════════════════════════════
//
// 🟢 التوازي آمن **بس** لأن كل عامل في worktree منفصل. من غير العزل
// ده، التوازي بيبقى سباق على نفس الملفات.

const handoffDir = path.join(ROOT, ".team-handoffs", taskId);
fs.mkdirSync(handoffDir, { recursive: true });

const allFiles = assignments.flatMap((a) => a.files);

console.log(`\n${C.blue("🚀 التشغيل")}\n`);

const jobs = assignments.map(async (a) => {
  const forbidden = allFiles.filter((f) => !a.files.includes(f));
  const handoff = buildHandoff({
    task: a.task,
    files: a.files,
    forbidden,
    context: a.context ?? "",
    acceptance: a.acceptance ?? [],
  });

  const promptFile = path.join(handoffDir, `${a.worker}.md`);
  fs.writeFileSync(promptFile, handoff, "utf8");

  const tree = await createWorktree(ROOT, a.worker, taskId);

  // 🔴 من هنا لحد آخر الدالة، أي رمية بتسيب worktree وفرع git ورا.
  //
  // ده اللي حصل بالظبط في أول تشغيل حقيقي (سيشن 18): `delegate` رمى
  // على عامل مجهول، والعملية ماتت، وفضل فرعين معلّقين عطّلوا
  // التشغيل اللي بعده برسالة «فرع متشيك-أوت في worktree تاني».
  //
  // الـ `try` ده بيضمن إن أي فشل مهما كان نوعه بيسيب الشجرة نضيفة.
  try {
    return await runAssignment(a, tree, promptFile);
  } catch (e) {
    // التنضيف **قبل** ما نبلّغ — عشان لو التبليغ نفسه وقع، الشجرة
    // تكون اتشالت أصلاً
    await removeWorktree(ROOT, tree).catch(() => {});
    return {
      assignment: a,
      tree,
      tried: [a.worker],
      result: { ok: false, failure: "crashed", exitCode: -1, error: String(e?.message ?? e) },
      audit: { ok: false, changed: [], violations: [] },
      needsClaude: false,
      crashed: true,
    };
  }
});

async function runAssignment(a, tree, promptFile) {
  const tried = [];
  let current = a.worker;
  let result = null;

  // سلسلة المحاولات: العامل المطلوب → التاني → (claude للمدير)
  while (current && current !== "claude") {
    tried.push(current);
    console.log(`  ${C.dim("▶")} ${current} بدأ…`);
    result = await delegate(current, promptFile, { cwd: tree.dir });
    if (result.ok) break;

    console.log(`  ${C.yellow("⚠")} ${current} فشل (${result.failure}) · exit ${result.exitCode}`);

    // 🔴 باگ اتصاد في أول تشغيل حقيقي (سيشن 18).
    //
    // النسخة الأولى كانت بتطبع نوع الفشل بس. ومع `unknown` — اللي
    // معناها بالتحديد «مطابقناش أي نمط معروف» — الحاجة الوحيدة اللي
    // بتفيد هي **نص الخطأ**، وكان بيتجمع في `result.error` ويترمي.
    //
    // يعني المدير كان بيبلّغ عن فشل **وبيخفي سببه**. وده أسوأ من
    // إنه ميبلّغش: أبانوب شاف "unknown" ومقدرش يعمل حاجة بيها.
    //
    // القاعدة: **الفشل اللي مش مفهوم بيتطبع بالكامل.** المعروف
    // بيتلخّص لأن العنوان بيكفي.
    if (result.error) {
      const raw = result.failure === "unknown" ? result.error : result.error.split("\n").slice(0, 3).join("\n");
      for (const line of raw.split("\n")) console.log(`      ${C.dim(line)}`);
    }

    // والمخرج الخام بيتحفظ دايماً — التلخيص بيوفّر توكنز، مش أدلة
    const logFile = path.join(handoffDir, `${current}.error.log`);
    fs.writeFileSync(
      logFile,
      `worker: ${current}\nfailure: ${result.failure}\nexit: ${result.exitCode}\n\n--- stderr ---\n${result.error ?? ""}\n\n--- stdout ---\n${result.output ?? ""}\n`,
      "utf8",
    );
    console.log(`      ${C.dim(`↳ ${path.relative(ROOT, logFile)}`)}`);

    current = nextWorker({ tried, failure: result.failure });
    if (current && current !== "claude") console.log(`  ${C.dim("↻")} بيحوّل لـ ${current}`);
  }

  // 🔴 مخرج العامل بيتحفظ **دايماً** — مش بس عند الفشل.
  //
  // في كراش سيشن 19، العاملين ردّوا بنجاح وبعدين المدير كرّش —
  // ومخرجهم ضاع لأن اللوج كان بيتكتب عند الفشل بس. يعني أهم دليل
  // (العامل قال إيه؟) اختفى بالظبط في اللحظة اللي كنا محتاجينه.
  if (result?.ok) {
    fs.writeFileSync(
      path.join(handoffDir, `${tried[tried.length - 1]}.output.log`),
      `worker: ${tried[tried.length - 1]}\nexit: ${result.exitCode}\nduration: ${result.durationMs}ms\n\n--- stdout (ملخّص) ---\n${result.output ?? ""}\n`,
      "utf8",
    );
  }

  // 🔴 الفحص البعدي — الآلية اللي بتفرض الملكية
  const audit = result?.ok ? await auditWorker(tree.dir, a.files) : { ok: false, changed: [], violations: [] };

  // 🔴 «رد ونجح ومكتبش ولا ملف» = فشل، مش قبول بصفر ملفات.
  //
  // ده بالظبط اللي حصل في سيشن 19: العاملين ردّوا كلام (exit 0،
  // مخرج مش فاضي) بس **الشجرة فضلت نضيفة**. من غير الفحص ده،
  // التقرير كان هيقول «✅ 0 ملف» — أخضر وصفر شغل، وده الفشل
  // الصامت اللي المشروع بيحاربه من سيشن 09.
  if (result?.ok && audit.ok && audit.changed.length === 0) {
    result = { ...result, ok: false, failure: "no-files" };
    audit.ok = false;
  }

  return { assignment: a, tree, tried, result, audit, needsClaude: current === "claude" };
}

// 🟢 `Promise.all` بقت آمنة هنا **لأن** كل مهمة بتمسك رمياتها جوّه.
// من غير الـ try ده، أول رمية بتقتل العملية كلها وتسيب worktrees
// الباقيين معلّقين — وده اللي حصل في أول تشغيل حقيقي.
const results = await Promise.all(jobs);

// ═══ التقرير وبوابات القبول ══════════════════════════════════════════
console.log(`\n${C.blue("📋 النتيجة")}\n`);

const accepted = [], rejected = [], escalated = [];

for (const r of results) {
  const w = r.assignment.worker;

  // 🔴 الكراش بيتبلّغ **منفصل** عن الفشل العادي.
  //
  // الفشل العادي = العامل اشتغل ومنجحش. الكراش = النظام نفسه وقع،
  // والشجرة اتشالت. خلطهم بيخلّي باگ في المدير يبان كأنه باگ في
  // العامل — وساعتها بتدوّر في المكان الغلط.
  if (r.crashed) {
    rejected.push(r);
    console.log(`  ${C.red("💥")} ${w} — ${C.red("كراش في المدير")} ${C.dim("(الشجرة اتشالت)")}`);
    for (const line of String(r.result?.error ?? "").split("\n").slice(0, 5)) {
      console.log(`         ${C.dim(line)}`);
    }
    continue;
  }
  if (r.needsClaude) {
    escalated.push(r);
    console.log(`  ${C.yellow("🙋")} ${w} — العمال كلهم فشلوا · محتاج قرار المدير`);
    continue;
  }
  if (!r.result?.ok) {
    rejected.push(r);
    if (r.result?.failure === "no-files") {
      console.log(`  ${C.red("❌")} ${w} — ${C.red("رد بنجاح بس مكتبش ولا ملف")}`);
      console.log(`         ${C.dim(`اللي قاله في: .team-handoffs/${taskId}/${w}.output.log`)}`);
      console.log(`         ${C.dim("غالباً طبع الكود في الرد بدل ما يكتبه — أو الـ sandbox منعه")}`);
    } else {
      console.log(`  ${C.red("❌")} ${w} — ${r.result?.failure}`);
    }
    continue;
  }
  if (!r.audit.ok) {
    rejected.push(r);
    console.log(`  ${C.red("🚨")} ${w} — ${C.red("خرق ملكية، الشغل كله اترفض")}`);
    for (const v of r.audit.violations) console.log(`         ${v}`);
    continue;
  }

  accepted.push(r);
  const review = planReview(r.audit.changed);
  console.log(
    `  ${C.green("✅")} ${w} — ${r.audit.changed.length} ملف ` +
      C.dim(`(${(r.result.durationMs / 1000).toFixed(0)}ث)`),
  );
  console.log(
    `         ${C.cyan(`📖 ${review.read.length} للمراجعة`)} · ` +
      C.dim(`${review.gated.length} بالبوابات (وفر ${Math.round(review.savedRatio * 100)}%)`),
  );
  r.review = review;
}

// ═══ ملفات المراجعة للمدير ═══════════════════════════════════════════
//
// 🟢 هنا التوفير الحقيقي: بنكتب diff **الملفات الحسّاسة بس** في ملف،
// والمدير بيقراه. الملفات العادية عدّت بفحص الملكية والاختبارات.

if (accepted.length) {
  const reviewDir = path.join(ROOT, ".team-review", taskId);
  fs.mkdirSync(reviewDir, { recursive: true });

  for (const r of accepted) {
    if (!r.review.read.length) continue;
    const d = await diffFor(r.tree.dir, r.review.read);
    fs.writeFileSync(path.join(reviewDir, `${r.assignment.worker}.diff`), d, "utf8");
  }

  console.log(`\n${C.cyan("📖 محتاج مراجعتي:")}  ${C.dim(path.relative(ROOT, reviewDir))}`);
  console.log(
    C.dim(
      "\n   🔴 الدمج **متعملش**. اقرا الـ diffs، وبعدين:\n" +
        `   npm run team -- merge ${taskId}\n`,
    ),
  );
}

if (escalated.length) {
  console.log(
    C.yellow(`\n🙋 ${escalated.length} مهمة محتاجة المدير:`) +
      C.dim("\n   العمال فشلوا. القرار (تكمّل ولا تقف) بتاع Claude حسب الكوتا.\n"),
  );
}

// الـ worktrees بتفضل عشان المراجعة والدمج
console.log(C.dim(`\n   worktrees: .team-worktrees/  ·  تسليمات: .team-handoffs/${taskId}/\n`));

process.exit(rejected.length ? 1 : 0);
