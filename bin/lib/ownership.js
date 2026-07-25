/**
 * CAIOS — فرض الملكية بـ git
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 الملف ده هو اللي بيحوّل «الملكية الصارمة» من نية لآلية.
 *
 * الـ prompt بيقول للعامل «متلمسش الملفات دي» — وده **اقتراح**.
 * `agy --approve all` و `codex exec` مش هيقروا سياسة؛ هيعملوا اللي
 * شايفينه صح.
 *
 * الآليتين اللي بتشتغلوا فعلاً:
 *
 *   1. **العزل** — كل عامل في `git worktree` منفصل. مش شايف شغل
 *      التاني أصلاً، فمفيش تعارض ممكن يحصل من الأساس.
 *   2. **الفحص البعدي** — `git diff --name-only` بعد ما يخلص. أي
 *      ملف بره ملكيته → **رفض كامل + rollback**، مش تحذير.
 *
 * حزام وحمّالة: الأول بيمنع، والتاني بيثبت إن المنع اشتغل. ونفس
 * درس اليوم — البوابة الآلية لوحدها بتكدب.
 * ─────────────────────────────────────────────────────────────
 */

import path from "path";
import { run } from "./workers.js";
import { checkViolations } from "../../shared/team.js";

/**
 * نفّذ أمر git وارجّع stdout مقصوص.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 باگ اتصاد في تاني تشغيل حقيقي (سيشن 19): ده كان بيفحص
 * `r.ok` — و `run()` بيطبّق `classifyFailure` اللي فيها قاعدة
 * سيشن 18: «exit 0 + مخرج فاضي = مشبوه».
 *
 * القاعدة دي صح **للعمال** — العامل الصامت فشل صامت. وغلط
 * **لـ git**: `git status --porcelain` على شجرة نضيفة بيرجّع
 * exit 0 ومخرج فاضي، وده **النجاح الطبيعي** مش فشل.
 *
 * النتيجة كانت: العاملين ردّوا، الشجرة طلعت نضيفة، الفحص البعدي
 * «كرّش» برسالة فاضية، والتنضيف مسح الـ worktrees بمخرج العمال
 * جوّاها. باگ في المدير اتبلّغ ككراش غامض.
 *
 * الحكم الصح لـ git هو **exit code** وبس — دي semantics بتاعت
 * git نفسه، مش semantics العمال.
 * ─────────────────────────────────────────────────────────────
 */
async function git(args, cwd) {
  const r = await run("git", args, { cwd, timeoutMs: 60_000 });
  if (r.exitCode !== 0) {
    const detail = r.stderr.trim() || r.stdout.trim() || `(مفيش مخرج — failure: ${r.failure})`;
    throw new Error(`git ${args.join(" ")} فشل (exit ${r.exitCode}): ${detail}`);
  }
  return r.stdout.trim();
}

/** الملفات المتغيّرة في worktree — بما فيها الجديدة اللي لسه متتبّعتش */
export async function changedFiles(cwd) {
  // `--porcelain` شكل ثابت بين الإصدارات، عكس المخرج البشري
  const out = await git(["status", "--porcelain=v1", "--untracked-files=all"], cwd);
  if (!out) return [];

  return out
    .split("\n")
    .map((line) => {
      const p = line.slice(3).trim();
      // إعادة التسمية بتطلع `old -> new` — الاتنين بيتحسبوا تغيير
      if (p.includes(" -> ")) return p.split(" -> ").map((s) => s.trim());
      // المسار اللي فيه مسافة بيتحط في كوتيشن
      return [p.replace(/^"|"$/g, "")];
    })
    .flat()
    .filter(Boolean);
}

/**
 * اعمل worktree معزول لعامل.
 *
 * ⚠️ الـ worktree بيتعمل على **فرع جديد** — عشان لو العامل عمل
 * commit، ميلمسش الفرع الأصلي.
 */
export async function createWorktree(root, worker, taskId) {
  const branch = `team/${taskId}-${worker}`;
  const dir = path.join(root, ".team-worktrees", `${taskId}-${worker}`);

  // لو موجود من تشغيل قديم اتقطع، نظّفه الأول
  await run("git", ["worktree", "remove", "--force", dir], { cwd: root, timeoutMs: 60_000 });
  await run("git", ["branch", "-D", branch], { cwd: root, timeoutMs: 60_000 });

  await git(["worktree", "add", "-b", branch, dir], root);
  return { dir, branch };
}

/** شيل الـ worktree والفرع */
export async function removeWorktree(root, { dir, branch }) {
  await run("git", ["worktree", "remove", "--force", dir], { cwd: root, timeoutMs: 60_000 });
  await run("git", ["branch", "-D", branch], { cwd: root, timeoutMs: 60_000 });
}

/**
 * افحص شغل العامل بعد ما يخلص.
 *
 * بيرجّع `{ ok, changed, violations, diff }`.
 *
 * 🔴 `ok: false` معناها **ارفض الشغل كله** — مش «ارفض الملفات
 * المخالفة وخد الباقي». العامل اللي خرج عن ملفاته يبقى فهم المهمة
 * غلط، والباقي مشكوك فيه كمان.
 */
export async function auditWorker(worktreeDir, allowedFiles) {
  const changed = await changedFiles(worktreeDir);
  const { ok, violations } = checkViolations({ allowed: allowedFiles, changed });

  return {
    ok,
    changed,
    violations,
    // الـ diff بيتجاب **بس** لو هيتقرا — مفيش داعي ندفع توكنز على
    // شغل هيترفض أصلاً
    diff: null,
  };
}

/**
 * هات الـ diff لملفات محددة — للمراجعة.
 *
 * 🟢 التوفير هنا: بناخد diff الملفات **الحسّاسة بس** حسب
 * `planReview`. الباقي بيعدّي بالاختبارات وفحص الملكية.
 */
export async function diffFor(worktreeDir, files) {
  if (!files.length) return "";
  return git(["diff", "--", ...files], worktreeDir);
}

/** ادمج شغل عامل قُبل في الفرع الأصلي */
export async function mergeWorker(root, branch) {
  await git(["merge", "--no-ff", "--no-edit", branch], root);
}
