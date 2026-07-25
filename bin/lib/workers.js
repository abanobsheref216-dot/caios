/**
 * CAIOS — تشغيل العمال (codex · agy)
 *
 * الطبقة الوسخة: بتنادي عمليات حقيقية. المنطق النقي في `shared/team.js`.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 الأوامر دي **متجرّبتش على أداة حقيقية** وقت الكتابة.
 *
 * الإصدارات المستهدفة: `gemini 0.51.0` · `codex-cli 0.144.6`
 *
 * الـ flags مبنية على التوثيق الرسمي — ونفس درس سيشن 09 بيقول إن
 * التوثيق بيوصف **الشكل** بس، والسلوك الحقيقي مبيبانش غير من
 * التشغيل. عشان كده فيه `npm run team:doctor` بيتحقق من كل flag
 * بنداء حقيقي قبل أي شغل جدّي.
 *
 * ⚠️ متبنيش فوق الملف ده قبل ما `team:doctor` يعدّي.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { classifyFailure, summarizeOutput } from "../../shared/team.js";
import { buildPromptScript } from "../../shared/winspawn.js";

/**
 * مواصفات كل عامل.
 *
 * `probe` = أرخص نداء بيثبت إن الأداة موجودة **وبترد** — مش بس
 * موجودة في الـ PATH. الفرق ده اتعلّمناه من سيشن 15: الاستيراد
 * بيثبت إن الكود بيتفكّ، والنداء بيثبت إنه بيرد.
 */
export const WORKER_SPEC = {
  codex: {
    bin: "codex",
    probe: ["--version"],
    /**
     * `codex exec` = غير تفاعلي، مبيسألش خالص.
     *
     * 🔴 `--sandbox workspace-write` هو **خط الدفاع الأول** —
     * بيمنع الكتابة بره مجلد العمل على مستوى النظام، مش على مستوى
     * الـ prompt. الـ prompt اقتراح؛ ده قيد.
     */
    args: (prompt) => ["exec", "--sandbox", "workspace-write", "--", prompt],
  },
  /**
   * ⚠️ `gemini` **اتشال كعامل** في سيشن 18.
   *
   * جوجل قطعت Gemini CLI عن حسابات الأفراد في 18 يونيو 2026 —
   * **بما فيهم Google AI Pro و Ultra**، مش المجاني بس. الرسالة
   * الحقيقية اللي رجعت:
   *
   *   "This client is no longer supported for Gemini Code Assist
   *    for individuals. Please migrate to the Antigravity suite"
   *
   * الاشتراك شغال — بس من `agy` مش من `gemini`.
   *
   * (لسه ينفع يشتغل بـ `GEMINI_API_KEY` من AI Studio، بس ده
   * بيدي Flash بس — موديل أضعف. متحطّهوش كعامل من غير ما تعلّم
   * إن جودته أقل، وإلا الفشل بيبقى صامت.)
   */
  agy: {
    bin: "agy",
    probe: ["--version"],
    /**
     * 🟡 الـ flags دي **متجرّبتش من spawn** وقت الكتابة.
     *
     * `agy -p "..."` اتجرّب من تيرمنال تفاعلي ورد صح. بس الباگ
     * الموثّق بيقول إن `-p` بيضيّع الرد **بره TTY** — وإحنا دايماً
     * بره TTY.
     *
     * `--yolo` القديمة اتشالت؛ البديل `--headless` + `--approve`.
     *
     * 🟢 الحماية موجودة: `classifyFailure` بيرجّع `"empty"` لو
     * الرد فاضي والـ exit صفر — فالفشل ده **هيبان** مش هيعدّي.
     */
    args: (prompt) => ["-p", prompt, "--headless", "--approve", "all"],
  },
};

/**
 * حضّر نداء آمن على ويندوز.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 باگ أمني اتصاد في أول تشغيل حقيقي (سيشن 18)
 *
 * النسخة الأولى كانت `shell: true` عشان `gemini` و `codex`
 * بيتسطّبوا كـ `.cmd` shims و `spawn` العادي مبيلاقيهمش.
 *
 * وNode رد بـ **DEP0190**:
 *
 *   > Passing args to a child process with shell option true can
 *   > lead to security vulnerabilities, as the arguments are not
 *   > escaped, only concatenated.
 *
 * يعني الـ args **بتتلزق في سطر واحد** ويتنفّذ في shell. وأي مسار
 * فيه `&` أو `|` أو `;` بيتحوّل لأمر تاني. والمسارات دي مش ثابتة —
 * فيها `taskId` جاي من **ملف الخطة**، يعني مدخل.
 *
 * خطة اسمها `taskId: "x & calc"` كانت هتشغّل `calc`.
 *
 * الحل: `cmd.exe /d /s /c` مع الـ args كـ **array**. Node بيعمل
 * quoting لكل عنصر لوحده قبل ما يوصل للنظام، فمفيش لزق.
 *
 * ⚠️ `cmd.exe` عنده حالات quoting حافّة معروفة، فالحماية دي **مش
 * مطلقة**. بس المدخلات هنا مسارات إحنا بنولّدها، والفرق بين ده
 * وبين اللزق المباشر كبير. الحماية الحقيقية إن الخطة نفسها
 * بتتكتب بإيدك — متشغّلش خطة من مصدر مش موثوق.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 باگ تاني اتصاد في تاني تشغيل حقيقي (سيشن 19): البرومبت نفسه
 * بيتقطع ويتعطب لو فيه سطر جديد أو عربي.
 *
 * `cmd.exe /c` بياخد سطر الأوامر **كله** ويعيد تفسيره بقواعده
 * الخاصة — وده مختلف عن `CreateProcessW` اللي Node بينده مباشرة.
 * قواعد cmd.exe بتتعامل مع أي `\n` خام كـ **نهاية أمر**، حتى جوّه
 * كوتيشن. والنتيجة الحقيقية: العامل استلم "# المهمة" بس وسأل
 * «ايه المهمة؟» — البرومبت كله بعد أول سطر جديد ضاع.
 *
 * ونفس السبب (إعادة تفسير cmd.exe لسطر الأوامر بـ OEM codepage)
 * عطّب رد `agy` العربي لبايتات `به??`.
 *
 * الحل: لو فيه حجة محتاجة تتفادى الطبقة دي (`needsPromptFile` —
 * سطر جديد أو Unicode)، بنكتبها في ملف مؤقت UTF-8 ونشغّل
 * PowerShell بدل `cmd.exe`. PowerShell بيقرا الملف ويبني الـ argv
 * **جوّاه هو**، فمفيش نص خام بيتحط في أي سطر أوامر تاني للـ OS
 * يعيد تفسيره.
 * ─────────────────────────────────────────────────────────────
 */
function resolveSpawn(bin, args) {
  if (process.platform !== "win32") return { file: bin, args, cleanup: () => {} };

  const script = buildPromptScript({ bin, args, promptFilePath: "__PLACEHOLDER__" });
  if (!script) {
    // مفيش حجة خطرة — الطريقة الأبسط والأسرع كفاية
    // `/d` مبيشغّلش AutoRun · `/s` بيبسّط قواعد الكوتيشن · `/c` نفّذ واخرج
    return { file: "cmd.exe", args: ["/d", "/s", "/c", bin, ...args], cleanup: () => {} };
  }

  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const promptFilePath = path.join(os.tmpdir(), `caios-prompt-${stamp}.txt`);
  const scriptPath = path.join(os.tmpdir(), `caios-run-${stamp}.ps1`);

  // الحجة الخطرة الوحيدة (البرومبت) بتتكتب في ملفها؛ الباقي بيفضل
  // في السكربت زي ما هو
  const idx = args.findIndex((a) => typeof a === "string" && /[\r\n]|[^\x00-\x7f]/.test(a));
  fs.writeFileSync(promptFilePath, args[idx] ?? "", "utf8");
  fs.writeFileSync(scriptPath, buildPromptScript({ bin, args, promptFilePath }), "utf8");

  return {
    file: "powershell.exe",
    args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
    cleanup: () => {
      // ⚠️ التنضيف **مش لازم ينجح** — لو فشل (نفس درس سيشن 19 عن
      // ساندبوكس Cowork اللي بيكتب بس مبيمسحش)، متكسرش التشغيل عشانه
      for (const f of [promptFilePath, scriptPath]) {
        try { fs.unlinkSync(f); } catch { /* مش قاتل */ }
      }
    },
  };
}

/**
 * شغّل أمر وارجّع مخرجه — من غير ما ترمي على فشل.
 *
 * الفشل هنا **بيانات** مش استثناء: المدير محتاج يعرف نوع الفشل
 * عشان يقرر يحوّل ولا يقف.
 */
export function run(bin, args, { cwd, timeoutMs = 600_000, env = {} } = {}) {
  return new Promise((resolve) => {
    let child;
    let cleanup = () => {};
    try {
      const spawned = resolveSpawn(bin, args);
      cleanup = spawned.cleanup;
      child = spawn(spawned.file, spawned.args, {
        cwd,
        env: { ...process.env, ...env },
        // 🔴 `shell: false` **مقصودة** — شوف `resolveSpawn` تحت.
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      cleanup();
      return resolve({ ok: false, exitCode: -1, stdout: "", stderr: String(e.message), failure: "missing" });
    }

    let stdout = "", stderr = "", done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); cleanup(); resolve(r); } };

    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, exitCode: -1, stdout, stderr: stderr + "\ntimed out", failure: "timeout" });
    }, timeoutMs);

    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) =>
      finish({ ok: false, exitCode: -1, stdout, stderr: String(e.message), failure: "missing" }),
    );
    child.on("close", (code) => {
      const failure = classifyFailure({ stdout, stderr, exitCode: code ?? 0 });
      finish({ ok: failure === "ok", exitCode: code ?? 0, stdout, stderr, failure });
    });
  });
}

/** هل العامل ده موجود وبيرد؟ */
export async function probe(worker) {
  const spec = WORKER_SPEC[worker];
  if (!spec) return { ok: false, failure: "missing", version: null };
  const r = await run(spec.bin, spec.probe, { timeoutMs: 30_000 });
  return {
    ok: r.ok,
    failure: r.failure,
    version: r.ok ? r.stdout.trim().split("\n")[0] : null,
    stderr: r.stderr.trim(),
  };
}

/**
 * كلّف عامل بمهمة.
 *
 * `promptFile` مسار ملف التسليم — **مش** النص نفسه.
 *
 * ليه ملف مش inline؟ عشان ملفات التسليم فيها عربي وأسطر جديدة
 * وعلامات اقتباس، وتمريرها في سطر أوامر على ويندوز بيكسرها بطرق
 * صامتة. الملف بيشيل مشكلة الـ escaping كلها.
 */
export async function delegate(worker, promptFile, { cwd, timeoutMs } = {}) {
  const spec = WORKER_SPEC[worker];

  // 🔴 باگ اتصاد في أول تشغيل حقيقي (سيشن 18): ده كان `throw`.
  //
  // والـ throw ده **خالف عقد الموديول المكتوب فوق بالنص**:
  //
  //   > الفشل هنا **بيانات** مش استثناء: المدير محتاج يعرف نوع
  //   > الفشل عشان يقرر يحوّل ولا يقف.
  //
  // وكل النداءات جوّه `Promise.all`، يعني الاستثناء بقى unhandled
  // rejection → العملية ماتت **بعد** ما اتعملت worktrees وفروع git،
  // وسابتهم ورا. التشغيل اللي بعده بيتعارض معاهم.
  //
  // دلوقتي الفشل بيرجع كبيانات زي أي فشل تاني، فالمدير بيبلّغ عنه
  // ويكمّل التنضيف بدل ما يموت في النص.
  //
  // ⚠️ ودي **الطبقة التانية**. الطبقة الأولى `checkWorkers` بتوقف
  // الخطة قبل ما أي worktree يتعمل أصلاً. لو وصلنا هنا يبقى فيه
  // مسار تخطّى البوابة — وساعتها لازم يبان، مش يكرّش.
  if (!spec) {
    return {
      worker,
      ok: false,
      failure: "missing",
      exitCode: -1,
      output: "",
      error: `عامل مش معروف: ${worker} — المتاح: ${Object.keys(WORKER_SPEC).join(" · ")}`,
      durationMs: 0,
    };
  }

  // 🟢 المحتوى بيتمرّر **inline** مش كـ `@file`.
  //
  // صيغة `@file` اختصار في الوضع التفاعلي، ومش مضمونة في headless
  // — ولا في `codex` ولا في `agy`. ولو الأداة قرَتها حرفياً، هتشتغل
  // على النص `@D:\...` كأنه المهمة، وترجع رد **مش فاضي وغلط** —
  // وده بيعدّي من كل البوابات.
  //
  // التمرير inline بيشيل الاعتماد ده. وحد ويندوز للأمر ~32k حرف،
  // وملف التسليم ~3k — فيه مساحة.
  const prompt = fs.readFileSync(promptFile, "utf8");

  const started = Date.now();
  const r = await run(spec.bin, spec.args(prompt), { cwd, timeoutMs });

  return {
    worker,
    ok: r.ok,
    failure: r.failure,
    exitCode: r.exitCode,
    // 🟢 التلخيص هنا مش تجميل — ده اللي بيمنع مخرج 2000 سطر من
    // إنه يوصل لسياق المدير ويأكل توكنز في كل مهمة.
    output: summarizeOutput(r.stdout),
    error: r.ok ? null : summarizeOutput(r.stderr, { maxLines: 15 }),
    durationMs: Date.now() - started,
  };
}
