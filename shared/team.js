/**
 * CAIOS shared — منطق الفريق
 *
 * دوال **نقية**: توزيع مهام، كشف تصادم، تصنيف حساسية، كشف كوتا.
 * مفيش نداء عمليات، مفيش قراية ملفات، مفيش `new Date()` —
 * نفس عقد `dashboard.js` و `memory.js` و `projects.js`.
 *
 * ─────────────────────────────────────────────────────────────
 * 🟢 الدور: Claude **مدير**، والعمال هما `codex` و `agy`.
 *
 * ⚠️ الوضع ده مشروط بإن العمال **موصولين** — شوف `shared/mode.js`.
 * في Cowork العمال مش موجودين أصلاً (ساندبوكس لينكس، والعمال ملفات
 * ويندوز)، وساعتها Claude بيكتب الكود بنفسه. الاستثناء ده **معلن**
 * مش ضمني، لأن القاعدة اللي ليها استثناء غير مكتوب بتتآكل.
 *
 * القاعدة اللي أبانوب حطها صراحةً:
 *
 *   > Claude مبيكتبش سطر كود في المنتج. بيوزّع، بيراجع، بيدمج.
 *
 * والاستثناء الوحيد المسموح: **لو العاملين الاتنين فشلوا**، Claude
 * بيكمّل — بشرط إن الكوتا تسمح. الاستثناء ده معلن هنا في الكود مش
 * متروك للاجتهاد، لأن القاعدة اللي ليها استثناء غير مكتوب بتتآكل.
 *
 * 🟢 ميزانية التوكنز هدف معماري مش تحسين لاحق
 *
 * كل قرار في الملف ده بيقلّل قراية Claude:
 *
 *   1. العامل بياخد **ملف تسليم مضغوط** — مش الذاكرة كلها
 *   2. Claude بيقرا **الملفات الحسّاسة بس** — الباقي بيعدّي ببوابات آلية
 *   3. مخرج العامل بيتلخّص قبل ما يوصل — مش بيتصبّ خام
 *
 * ⚠️ **بس البوابات الآلية بتكدب.** اليوم ده لوحده اتصادوا اتنين:
 * فحص الروابط اللي كان بيعد جوه code blocks، و `hasVar` اللي كان
 * بيطابق سطر تاني. عشان كده تصنيف «حسّاس» **واسع عن قصد** — الشك
 * بيروح لصالح القراية.
 * ─────────────────────────────────────────────────────────────
 */

/** العمال المتاحين، بترتيب الأفضلية الافتراضي */
// ⚠️ `gemini` اتشال في سيشن 18 — جوجل قطعت Gemini CLI عن الأفراد
// (بما فيهم Pro). البديل `agy` (Antigravity CLI) — نفس الاشتراك.
export const WORKERS = ["codex", "agy"];

/**
 * الملفات اللي **لازم** Claude يقراها بعينه قبل الدمج.
 *
 * الترتيب مش مهم — أول مطابقة بتكفي.
 *
 * ⚠️ القايمة دي **واسعة عن قصد**. الملف اللي بيتقرا بالغلط بيكلّف
 * توكنز؛ الملف اللي بيعدّي بالغلط بيكلّف باگ في الإنتاج. التكلفتين
 * مش متساويتين — نفس منطق `KEPT` في `memory.js`.
 */
export const CRITICAL_PATTERNS = [
  // أمان واعتمادات — أي حاجة بتلمس مفتاح أو توكن
  /\.env/i,
  /secret|token|credential|password|auth/i,
  /config\/.*\.json$/i,

  // حماية المسارات — `createSafePath` اتصاد فيها باگ خطير في سيشن 02
  /paths\.js$/,

  // الذاكرة — الغلط هنا بيمسح سياق مش موجود في حتة تانية
  /memory\//,
  /context\.md$/,

  // البنية التحتية المشتركة — أي تغيير بيلمس كل الـ servers
  /^shared\//,
  /package(-lock)?\.json$/,

  // اللي بيتنفّذ لوحده
  /^bin\//,
  /\.ps1$/,
  /\.(yml|yaml)$/,
  /^\.github\//,

  // النشر — قاعدة أبانوب: ممنوع نشر من غير موافقة صريحة
  /publish|social|instagram|linkedin/i,
];

/** هل الملف ده محتاج مراجعة Claude؟ */
export function isCritical(filePath) {
  const p = String(filePath ?? "").replace(/\\/g, "/");
  if (!p) return true; // مسار فاضي = مش عارفين إيه ده = اقراه
  return CRITICAL_PATTERNS.some((re) => re.test(p));
}

/**
 * قسّم الملفات المتغيّرة لـ «لازم تتقرا» و «تعدّي بالبوابات».
 *
 * ده **قلب توفير التوكنز**. بيرجّع كمان `savedFiles` عشان الوفر
 * يبقى رقم مقيس مش ادعاء — الرقم المخزّن بيقدم، المحسوب لأ.
 */
export function planReview(changedFiles = []) {
  const files = (changedFiles ?? []).filter((f) => typeof f === "string" && f.trim());
  const read = files.filter(isCritical);
  const gated = files.filter((f) => !isCritical(f));
  return {
    read,
    gated,
    total: files.length,
    savedFiles: gated.length,
    // لو **كل** الملفات حسّاسة، مفيش وفر — والرقم بيقول كده صراحةً
    savedRatio: files.length ? gated.length / files.length : 0,
  };
}

/**
 * تحقّق إن توزيع الملكية مفيهوش تصادم.
 *
 * 🔴 دي البوابة اللي بتمنع الفوضى. عاملين على نفس الملف = تعارض
 * مضمون، ومش احتمال.
 *
 * بيرجّع `{ ok, conflicts, unowned }` — **مبيرميش**، عشان الـ CLI
 * يعرض كل التصادمات مرة واحدة بدل ما يقف على أول واحد.
 */
export function checkOwnership(assignments = []) {
  const owner = new Map(); // file → worker
  const conflicts = [];
  // ⚠️ زي `checkWorkers` — الـ default مبيغطّيش `null`
  const list = Array.isArray(assignments) ? assignments : [];

  for (const a of list) {
    if (!a || typeof a !== "object") continue;
    const worker = String(a.worker ?? "?");
    for (const raw of a.files ?? []) {
      const file = normalizePath(raw);
      if (!file) continue;
      if (owner.has(file) && owner.get(file) !== worker) {
        conflicts.push({ file, workers: [owner.get(file), worker] });
      } else {
        owner.set(file, worker);
      }
    }
  }

  return { ok: conflicts.length === 0, conflicts, owned: [...owner.keys()] };
}

/**
 * العمال اللي اتشالوا — والبديل بتاعهم.
 *
 * ⚠️ ده مش تجميل. الخطة اللي فيها عامل متشال بتفشل برسالة «عامل مش
 * معروف»، والرسالة دي **مبتقولش السبب**: إن الأداة اتقطعت وليها
 * بديل. الخريطة دي بتحوّل الرسالة من «غلط» لـ «غلط، اعمل كذا».
 */
export const RETIRED_WORKERS = {
  gemini: "agy", // جوجل قطعت Gemini CLI عن الأفراد — سيشن 18
};

/**
 * تحقّق إن كل عامل في الخطة معروف.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 البوابة دي اتضافت بعد أول تشغيل حقيقي فشل (سيشن 18).
 *
 * الخطة كانت لسه فيها `"worker": "gemini"` بعد ما العامل اتشال
 * واتغيّر لـ `agy`. واللي حصل:
 *
 *   1. `checkOwnership` عدّاها — هو بيفحص **تصادم الملفات** بس
 *   2. المعاينة طبعت الخطة بالأخضر وكأنها سليمة
 *   3. `run --write` اشتغل، عمل worktree و فرع git للعامل الوهمي
 *   4. و `delegate` **رمى** جوّه `Promise.all` → كراش
 *   5. والكراش ساب worktrees وفروع ورا — والتشغيل التاني بيتعارض معاها
 *
 * يعني الغلط اتكشف في **وقت التنفيذ** بدل **وقت التحقق**. والفرق
 * مش شكلي: التحقق بيقف من غير أثر جانبي، والتنفيذ بيقف بعد ما يكون
 * غيّر حالة git.
 *
 * ⚠️ **ودي نفس بقّة `checkViolations` بالحرف** (فوق): حاجة النظام
 * مفهمهاش، فعدّت بدل ما تترفض. المرة اللي فاتت كانت مسار فيه `..`؛
 * المرة دي اسم عامل. القاعدة واحدة:
 *
 *   > اللي مش فاهمينه = رفض. مش «كمّل وشوف».
 * ─────────────────────────────────────────────────────────────
 */
export function checkWorkers(assignments = [], known = WORKERS) {
  const unknown = [];
  // ⚠️ الـ default بيشتغل مع `undefined` بس — `null` بيعدّي ويرمي
  const list = Array.isArray(assignments) ? assignments : [];

  for (const a of list) {
    if (!a || typeof a !== "object") continue;
    const worker = String(a.worker ?? "").trim();

    // العامل الفاضي **مش** بيتخطّى — مهمة من غير عامل مهمة مش
    // هتتنفّذ، والسكوت عليها بيخلّيها تختفي من التقرير
    if (!worker) {
      unknown.push({ worker: "(فاضي)", hint: `حدّد عامل: ${known.join(" أو ")}` });
      continue;
    }
    if (known.includes(worker)) continue;

    const replacement = RETIRED_WORKERS[worker];
    unknown.push({
      worker,
      hint: replacement
        ? `\`${worker}\` اتشال — البديل \`${replacement}\``
        : `مش معروف — المتاح: ${known.join(" · ")}`,
    });
  }

  return { ok: unknown.length === 0, unknown, known: [...known] };
}

/**
 * فكّ مخرج `git worktree list --porcelain`.
 *
 * الشكل: بلوكات مفصولة بسطر فاضي، كل بلوك فيه `worktree <path>`
 * و (اختياري) `branch refs/heads/<name>` و `prunable <سبب>`.
 *
 * ⚠️ بيتفك هنا كدالة نقية عشان يتختبر. الفك اللي جوّه الـ CLI
 * مبيتختبرش، والفك الغلط بيخلّي البوابة تعدّي وهي فاضية —
 * نفس درس «الاختبار اللي مبيقدرش يفشل» في سيشن 18.
 */
export function parseWorktrees(porcelain = "") {
  const out = [];
  let cur = null;

  for (const raw of String(porcelain ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) { if (cur) out.push(cur); cur = null; continue; }

    if (line.startsWith("worktree ")) {
      if (cur) out.push(cur);
      cur = { path: line.slice(9).trim().replace(/\\/g, "/"), branch: "", prunable: false };
      continue;
    }
    if (!cur) continue; // سطر يتيم — مش بيعمل بلوك من العدم
    if (line.startsWith("branch ")) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, "");
    else if (line === "prunable" || line.startsWith("prunable ")) cur.prunable = true;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * هل مساحة العمل نضيفة قبل ما نبدأ؟
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 البوابة التالتة — واتضافت لنفس السبب اللي اتضافت عشانه
 * التانية (سيشن 18): غلط اتكشف في **وقت التنفيذ** بدل **وقت
 * التحقق**.
 *
 * القصة: كراش التشغيل الأول ساب `team/example-task-*` وفرعين
 * و worktrees معلّقة. و `git worktree add -b <فرع>` **بيرفض** فرع
 * متشيك-أوت في مكان تاني. يعني التشغيل اللي بعده كان هيفشل —
 * بس **بعد** ما يكون عمل worktree لأول عامل.
 *
 * والفشل الجزئي أسوأ من الفشل الكامل: بيسيب حالة جديدة فوق
 * الحالة القديمة، وكل تشغيل بيزوّد الطبقة.
 *
 * ⚠️ **الفرق بين `blocker` و `stale` مقصود:**
 *   - `blocker` = هيتعارض مع اللي إحنا رايحين نعمله دلوقتي → وقف
 *   - `stale`   = بقايا مهمة تانية → نبّه بس، متوقفش
 *
 * لو خلطناهم، البوابة تبقى مزعجة فيتم تعطيلها — والبوابة
 * المعطّلة زي اللي مش موجودة.
 * ─────────────────────────────────────────────────────────────
 *
 * دالة **نقية**: بتاخد المخرج المفكوك مش بتنادي git.
 */
export function checkWorkspace(input) {
  // ⚠️ **مش** destructuring في التوقيع. الـ default بتاع الـ
  // destructuring بيشتغل مع `undefined` بس — `null` بيعدّي منه
  // ويرمي. دي تالت مرة نفس الباگ يتصاد بنفس الاختبار
  // (`checkOwnership` · `checkWorkers` · هنا) — يعني مش سهو،
  // ده نمط. الاختبار «مبيرميش على أي مدخل» هو اللي صاده تلات مرات.
  const src = input && typeof input === "object" ? input : {};
  const { worktrees, branches, taskId, workers } = src;

  const wtList = Array.isArray(worktrees) ? worktrees : [];
  const brList = (Array.isArray(branches) ? branches : [])
    .map((b) => String(b ?? "").replace(/^[*+]?\s*/, "").trim())
    .filter(Boolean);

  const id = String(taskId ?? "").trim();
  const wk = Array.isArray(workers) ? workers : WORKERS;

  // اللي التشغيل ده هيحاول يعمله
  const wanted = new Set(id ? wk.map((w) => `team/${id}-${w}`) : []);

  const blockers = [];
  const stale = [];
  const seen = new Set();

  const add = (bucket, item) => {
    const key = `${item.kind}:${item.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    bucket.push(item);
  };

  for (const w of wtList) {
    if (!w || typeof w !== "object") continue;
    const p = String(w.path ?? "").replace(/\\/g, "/");
    if (!p.includes(".team-worktrees")) continue; // مش بتاعنا — مش بنلمسه

    const branch = String(w.branch ?? "");
    const isOurs = wanted.has(branch) || (id && p.includes(`.team-worktrees/${id}-`));

    add(isOurs ? blockers : stale, {
      kind: "worktree",
      name: p,
      branch,
      hint: w.prunable
        ? "المجلد مش موجود بس التسجيل لسه — محتاج `git worktree prune`"
        : "worktree شغّال — `git worktree remove --force`",
    });
  }

  // ⚠️ الفرع بيرث تصنيف الـ worktree بتاعه. من غير السطر ده، الفرع
  // بتاع عامل متشال (زي `gemini`) بيتقال عليه «بقايا» بينما الـ
  // worktree بتاعه «عائق» — تقريرين متناقضين عن نفس الحاجة، وأبانوب
  // بيصدّق الأهون منهم.
  for (const b of blockers) if (b.kind === "worktree" && b.branch) wanted.add(b.branch);

  for (const b of brList) {
    if (!b.startsWith("team/")) continue;
    add(wanted.has(b) ? blockers : stale, {
      kind: "branch",
      name: b,
      hint: "فرع متشيك-أوت في worktree بيمنع `worktree add -b` بنفس الاسم",
    });
  }

  return {
    ok: blockers.length === 0,
    blockers,
    stale,
    // 🔴 الأمر ده لازم يتنفّذ من **ويندوز**. الساندبوكس بتاع Cowork
    // بيقدر يكتب على مسار الويندوز بس **مش بيقدر يمسح** — `rm` و
    // `rmdir` الاتنين بيرجّعوا EPERM (متحقَّق، سيشن 19).
    fix: id ? `npm run team:clean -- ${id} --write` : "npm run team:clean -- --write",
  };
}

/**
 * هل العامل خرج عن ملفاته؟
 *
 * المدخل جاي من `git diff --name-only` بعد ما العامل يخلص.
 *
 * ⚠️ **ده الفحص اللي بيحوّل الملكية من نية لآلية.** الـ prompt
 * بيقول للعامل «متلمسش كذا» — وده **اقتراح**. الفحص ده هو القيد.
 *
 * الأمر بيدعم الـ prefix: لو العامل عنده `src/` يبقى `src/a/b.js`
 * بتاعته. بس **مبيدعمش** الخروج بـ `..`.
 */
export function checkViolations({ allowed = [], changed = [] }) {
  const allow = allowed.map(normalizePath).filter(Boolean);
  const violations = [];

  for (const raw of changed) {
    const file = normalizePath(raw);

    // 🔴 باگ اتصاد في سيشن 18 وقت كتابة الاختبار.
    //
    // النسخة الأولى كانت `if (!file) continue;` — يعني المسار اللي
    // مبيتطبّعش (اللي فيه `..`) كان **بيتبلع بصمت**: لا بيتقبل ولا
    // بيترفض، ومبيظهرش في `violations` خالص.
    //
    // والنتيجة إن `checkViolations` كان بيرجّع `ok: true` لعامل
    // كتب في `src/../../etc/passwd`. الآلية اللي المفروض تفرض
    // الملكية كانت **هي نفسها** الثغرة.
    //
    // المسار اللي مقدرناش نفهمه = خرق. مش «تجاهله».
    if (!file) {
      violations.push(String(raw ?? "(مسار فاضي)"));
      continue;
    }

    const permitted = allow.some(
      (a) => file === a || (a.endsWith("/") ? file.startsWith(a) : file.startsWith(a + "/")),
    );
    if (!permitted) violations.push(file);
  }

  return { ok: violations.length === 0, violations };
}

function normalizePath(p) {
  const s = String(p ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  // 🔴 أي مسار فيه `..` بيترفض — مش بيتطبّع.
  // التطبيع هنا كان هيخفي محاولة خروج بدل ما يوقفها.
  if (!s || s.includes("..")) return "";
  return s;
}

/**
 * صنّف فشل العامل من مخرجه.
 *
 * ⚠️ الأنماط دي **مبنية على رسائل الأدوات وقت الكتابة** (gemini
 * 0.51.0 · codex-cli 0.144.6) — يعني ممكن تتغيّر مع أي إصدار.
 * عشان كده الافتراضي `"unknown"` **مش** `"quota"`: لو صنّفنا فشل
 * حقيقي كنفاد كوتا، هنحوّل للعامل التاني ونخبّي الباگ.
 */
export function classifyFailure({ stderr = "", stdout = "", exitCode = 0 } = {}) {
  const text = `${stderr}\n${stdout}`.toLowerCase();

  // 🔴🔴 exit 0 + مخرج فاضي = **مشبوه**، مش نجاح.
  //
  // النسخة الأولى كانت `if (exitCode === 0 && !text.trim()) return "ok"` —
  // يعني العامل اللي رجع بصفر ومن غير كلمة كان بيتصنّف **ناجح**.
  //
  // وده مش احتمال نظري. `agy -p` (Antigravity CLI) عنده باگ موثّق:
  // بيضيّع الرد النهائي من stdout لما يشتغل **بره TTY** — والـ exit
  // code بيفضل صفر. وإحنا بنشغّل بره TTY دايماً.
  //
  // النتيجة كانت هتبقى: العامل يرجع فاضي، المدير يقول «تمام»،
  // والفحص البعدي يلاقي صفر ملفات متغيّرة ويعدّي — لأن «مغيّرش
  // حاجة» مش خرق ملكية.
  //
  // **ده أسوأ فشل ممكن في النظام كله: بصمت وباللون الأخضر.**
  // وهو بالظبط اللي المشروع بيحارب من سيشن 09.
  //
  // العامل اللي مقالش حاجة **معملش حاجة**. النجاح لازم يبان.
  if (exitCode === 0 && !text.trim()) return "empty";

  if (/rate.?limit|quota|resource.?exhausted|429|too many requests|usage limit/.test(text)) {
    return "quota";
  }
  // 🔴 الأنماط دي اتصححت من **رسالة حقيقية** في سيشن 18، مش من توثيق.
  //
  // gemini 0.51.0 بيرد بـ:
  //   "Please set an Auth method in your ~/.gemini/settings.json or
  //    specify one of: GEMINI_API_KEY, GOOGLE_GENAI_USE_VERTEXAI, …"
  //
  // النسخة الأولى كانت بتدوّر على `authentication` و `not logged in`،
  // والرسالة دي مفيهاش أي واحدة فيهم. فاتصنّفت `unknown`.
  //
  // ⚠️ **والنتيجة خالفت قاعدة مكتوبة في نفس الملف:** فشل `auth`
  // المفروض **مايتخطّاش** للعامل التاني (شوف `nextWorker`) — لأنه
  // مشكلة إعداد والتحويل بيخبّيها. بس التصنيف الغلط خلّاه يتخطّى
  // فعلاً.
  //
  // الدرس: القاعدة الصح + التصنيف الغلط = القاعدة مبتشتغلش.
  // والتصنيف مبني على نص، والنص بيتغيّر مع كل إصدار.
  if (
    /unauthor|not logged in|authentication|401|invalid.?api.?key|please (run )?login/.test(text) ||
    /set an auth method|auth method|no api key|api key not (set|found)|sign in|credentials? not/.test(text)
  ) {
    return "auth";
  }
  if (/timed? ?out|deadline exceeded|etimedout/.test(text)) return "timeout";
  if (/enoent|command not found|is not recognized/.test(text)) return "missing";

  return exitCode === 0 ? "ok" : "unknown";
}

/**
 * سلسلة العمال بعد فشل.
 *
 * `claude` بيتحط **آخر واحد** وبس لو `allowClaudeFallback` مفعّلة —
 * ده قرار أبانوب الصريح: «لو الاتنين وقفوا كمّل انت لو الكوتا تسمح».
 *
 * ⚠️ فشل `auth` أو `missing` **مبيتخطّاش للعامل التاني**. دول مشاكل
 * إعداد، والتحويل بيخبّيها ويخلّي أبانوب يفتكر إن العامل شغال.
 */
export function nextWorker({ tried = [], failure = "unknown", allowClaudeFallback = true }) {
  // إعداد ناقص — التحويل بيخبّي المشكلة
  if (failure === "auth" || failure === "missing") return null;

  // `empty` **بيتحوّل** — ده غالباً باگ في الأداة (زي `agy -p` بره TTY)
  // مش مشكلة في المهمة. عامل تاني ممكن يرجّع رد فعلاً.

  const remaining = WORKERS.filter((w) => !tried.includes(w));
  if (remaining.length) return remaining[0];
  if (allowClaudeFallback && !tried.includes("claude")) return "claude";
  return null;
}

/**
 * ابني ملف التسليم للعامل.
 *
 * 🟢 **مضغوط عن قصد.** العامل مش محتاج تاريخ المشروع ولا الدروس —
 * محتاج: إيه المطلوب، أنهي ملفات بتاعته، وإيه القيود.
 *
 * `contextLines` بتتقص عند حد صريح. من غير الحد ده، الإغراء إنك
 * تلزق ذاكرة البروجيكت كلها — وساعتها بتدفع توكنز في **كل** نداء
 * لعامل، وهو أصلاً مش هيستخدم 90% منها.
 */
export function buildHandoff({
  task,
  files = [],
  forbidden = [],
  context = "",
  acceptance = [],
  maxContextLines = 40,
}) {
  if (!task || !String(task).trim()) throw new Error("task مطلوب");
  if (!files.length) throw new Error("files مطلوبة — العامل من غير ملكية بيلمس أي حاجة");

  const trimmed = String(context)
    .split("\n")
    .filter((l) => l.trim())
    .slice(0, maxContextLines)
    .join("\n");

  const lines = [
    `# المهمة`,
    "",
    String(task).trim(),
    "",
    `## الملفات بتاعتك — دي وبس`,
    "",
    ...files.map((f) => `- ${f}`),
    "",
    `## ممنوع تلمس`,
    "",
    ...(forbidden.length ? forbidden.map((f) => `- ${f}`) : ["- أي ملف مش في القايمة فوق"]),
    "",
  ];

  if (trimmed) lines.push("## سياق", "", trimmed, "");

  if (acceptance.length) {
    lines.push("## شروط القبول", "", ...acceptance.map((a) => `- [ ] ${a}`), "");
  }

  lines.push(
    "## قواعد",
    "",
    "- **متعدّلش أي ملف بره القايمة.** التغيير بيتفحص بعد ما تخلص، وأي خرق بيترفض بالكامل.",
    "- لو محتاج تعدّل ملف مش بتاعك، **قف واكتب ليه** — متعملهوش.",
    "- خلّي التغيير أصغر ما يمكن. الوضوح أهم من الشطارة.",
    "- لو المهمة مش واضحة، اسأل بدل ما تخمّن.",
  );

  return lines.join("\n");
}

/**
 * لخّص مخرج العامل قبل ما يوصل للمدير.
 *
 * العمال بيطبعوا كتير (خطوات تفكير، تقدّم، ألوان). المدير محتاج
 * الخلاصة بس — وده بيوفّر توكنز في **كل** مهمة.
 */
export function summarizeOutput(raw = "", { maxLines = 30 } = {}) {
  const clean = String(raw ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/\[[0-9;]*m/g, "") // ANSI
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() && !/^\s*[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/.test(l)); // spinners

  if (clean.length <= maxLines) return clean.join("\n");

  // الأول والآخر — الوسط عادةً تقدّم متكرر
  const head = clean.slice(0, Math.ceil(maxLines / 2));
  const tail = clean.slice(-Math.floor(maxLines / 2));
  return [...head, `… (${clean.length - maxLines} سطر اتشالوا)`, ...tail].join("\n");
}

/**
 * نضّف `taskId` عشان يبقى آمن كاسم فولدر وفرع git.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 دفاع في العمق — الطبقة التانية.
 *
 * `resolveSpawn` في `bin/lib/workers.js` بيمنع **حقن الأوامر** وقت
 * النداء. بس ده مبيمنعش `taskId: "../../etc"` من إنه يعمل worktree
 * بره الريبو، ولا `taskId: "x;y"` من إنه يكسر اسم فرع git.
 *
 * الطبقة الأولى بتحمي **القناة**؛ دي بتحمي **القيمة**.
 * واحدة لوحدها مش كفاية — والدرس ده اتكرر النهاردة تلات مرات.
 * ─────────────────────────────────────────────────────────────
 */
export function safeTaskId(input) {
  const raw = String(input ?? "").trim();
  const clean = raw
    .replace(/[^A-Za-z0-9._-]/g, "-")   // أي حاجة تانية → شرطة
    .replace(/-{2,}/g, "-")             // مفيش شرط متكررة
    .replace(/^[.-]+|[.-]+$/g, "");     // مفيش نقطة/شرطة على الأطراف

  return { ok: Boolean(clean), taskId: clean, changed: clean !== raw };
}
