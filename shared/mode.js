/**
 * CAIOS shared — مفتاح الوضع (solo · team · blocked)
 *
 * دوال **نقية**: مفيش نداء عمليات، مفيش قراية ملفات، مفيش
 * `process.platform` جوّه — كله بيتحقن. نفس عقد `team.js` و
 * `memory.js` و `projects.js`.
 *
 * ─────────────────────────────────────────────────────────────
 * 🟢 القرار المعماري: **الكشف بالقدرة، مش بالتطبيق** (سيشن 18)
 *
 * الغريزة الأولى كانت: «اكشف إنت في Cowork ولا Claude Code من متغير
 * بيئة». وده **اتجرّب وفشل**:
 *
 *   env | grep -i claude   →   CLAUDE_CODE_HOST_SOCKS_PROXY_PORT
 *                              CLAUDE_CODE_TMPDIR
 *                              CLAUDE_CODE_HOST_HTTP_PROXY_PORT
 *
 * المتغيرات دي طلعت **موجودة في Cowork برضه** — لأن Cowork مبني فوق
 * Claude Code. يعني أي كشف مبني عليها بيرجّع نفس الإجابة للاتنين.
 *
 * فالسؤال اتغيّر من:
 *     ❌ «أنا في أنهي تطبيق؟»   ← Claude بيحدد نفسه = **سياسة**
 * لـ:
 *     ✅ «أقدر أوصل للعمال؟»    ← نداء حقيقي = **آلية**
 *
 * والفرق ده هو درس سيشن 18 بالحرف: الـ prompt اقتراح، النداء قيد.
 *
 * 🔴 والفرق عملي مش نظري: في Cowork الباش **ساندبوكس لينكس**
 * والعمال (`codex` · `agy`) ملفات ويندوز على جهاز أبانوب. مفيش وصل
 * بينهم أصلاً. `which agy` رجع فاضي — متحقَّق، مش مفترض.
 * ─────────────────────────────────────────────────────────────
 */

/**
 * الأوضاع التلاتة.
 *
 * `blocked` هو **أهم واحد فيهم** — وهو اللي مش موجود في التصميم
 * الساذج. من غيره، العامل المكسور في Claude Code بيدّي نفس نتيجة
 * العامل الغايب في Cowork: `solo`. وساعتها Claude بيكتب الكود،
 * وينجح، بالأخضر — **من غير ما أبانوب يعرف إن الفريق اتخطى**.
 *
 * وده بالظبط الفشل الصامت اللي المشروع بيحاربه من سيشن 09.
 */
export const MODES = {
  SOLO: "solo",     // مفيش عمال ومش مفروض يكونوا — Claude بيشتغل لوحده
  TEAM: "team",     // العمال موصولين — Claude مدير
  BLOCKED: "blocked", // مفروض يكونوا موجودين ومش رادين — **قف وبلّغ**
};

/**
 * هل البيئة دي **يُفترض** إن العمال فيها؟
 *
 * ⚠️ الافتراض ده مكتوب صراحةً عشان لو اتكسر يبان.
 *
 * العمال متسطّبين على ويندوز (جهاز أبانوب). الساندبوكس بتاع Cowork
 * لينكس. فـ `win32` = بيئة مضيفة، أي حاجة تانية = ساندبوكس.
 *
 * 🔴 **الحد المعروف:** لو أبانوب شغّل Claude Code على WSL أو لينكس،
 * الدالة دي هترجّع `false` وهيقع في `solo` **بصمت** رغم إن العمال
 * ممكن يكونوا موجودين. عشان كده فيه `expectWorkers` تحقن يدوي —
 * والحد ده مكتوب هنا مش مخبّي.
 */
export function hostExpectsWorkers({ platform, expectWorkers = null } = {}) {
  // الحقن اليدوي بيغلب الاستنتاج — دايماً
  if (expectWorkers !== null) return Boolean(expectWorkers);
  return platform === "win32";
}

/**
 * حدّد الوضع من نتايج الـ probes.
 *
 * `probes` = `[{ worker, ok, failure }]` — جاية من `probe()` في
 * `bin/lib/workers.js`. الدالة دي مبتناديش حاجة بنفسها.
 *
 * جدول القرار:
 *
 * | البيئة تتوقع عمال؟ | العمال ردّوا؟ | الوضع |
 * |---|---|---|
 * | لأ | — | `solo` |
 * | آه | كلهم | `team` |
 * | آه | بعضهم | `blocked` |
 * | آه | ولا واحد | `blocked` |
 *
 * 🔴 **بعضهم = blocked مش team.** ده مقصود.
 *
 * الإغراء إنك تقول «واحد كفاية، كمّل بيه». بس ساعتها الخطة اللي
 * فيها مهمتين بتتنفّذ نصّها، والنص التاني بيفشل **بعد** ما الـ
 * worktrees اتعملت. الرفض قبل التشغيل أرخص من الفشل في النص.
 *
 * ولو أبانوب عايز يشتغل بعامل واحد، `--allow-partial` بتقول كده
 * **صراحةً** — والفرق بين «قرّرت» و«حصل» هو كل الفرق.
 */
export function detectMode({ platform, expectWorkers = null, probes = [], allowPartial = false } = {}) {
  const expected = hostExpectsWorkers({ platform, expectWorkers });

  // ⚠️ الـ default parameter بيشتغل مع `undefined` **بس** — `null`
  // بيعدّي منه ويوصل للـ `.filter` ويرمي. اتصادت في الاختبار العدائي.
  const list = Array.isArray(probes) ? probes : [];
  const reachable = list.filter((p) => p?.ok).map((p) => p.worker);
  const unreachable = list
    .filter((p) => p && typeof p === "object" && !p.ok)
    .map((p) => ({ worker: p.worker ?? "(مجهول)", failure: p.failure ?? "unknown" }));

  // بيئة مش متوقّع فيها عمال (الساندبوكس) — `solo` وخلاص، من غير
  // تحذير. ده مش فشل، ده الوضع الطبيعي هناك.
  if (!expected) {
    return {
      mode: MODES.SOLO,
      expected,
      reachable,
      unreachable,
      reason: "البيئة دي مفيهاش عمال أصلاً (ساندبوكس) — Claude بيشتغل لوحده",
    };
  }

  if (unreachable.length === 0 && reachable.length > 0) {
    return { mode: MODES.TEAM, expected, reachable, unreachable, reason: "كل العمال ردّوا" };
  }

  if (allowPartial && reachable.length > 0) {
    return {
      mode: MODES.TEAM,
      expected,
      reachable,
      unreachable,
      partial: true,
      reason: `شغّال بـ ${reachable.join(" · ")} — و ${unreachable.length} مش راد (--allow-partial)`,
    };
  }

  // 🔴 دي الحالة اللي بتمنع الفشل الصامت.
  //
  // قرار أبانوب صريح: «قف وبلّغ». ومتوافق مع قاعدة مكتوبة أصلاً في
  // `nextWorker`: فشل `auth` أو `missing` **مبيتخطّاش** — دول مشاكل
  // إعداد، والتحويل بيخبّيها.
  return {
    mode: MODES.BLOCKED,
    expected,
    reachable,
    unreachable,
    reason: reachable.length
      ? `${unreachable.length} عامل مش راد — التشغيل الجزئي محتاج --allow-partial`
      : "مفيش ولا عامل راد، والبيئة دي المفروض فيها عمال",
  };
}

/**
 * رسالة بشرية للوضع.
 *
 * منفصلة عن `detectMode` عشان المنطق يتختبر من غير ما نختبر نصوص.
 */
export function describeMode(result) {
  const { mode, reachable = [], unreachable = [] } = result ?? {};

  if (mode === MODES.SOLO) {
    return {
      icon: "🧍",
      title: "solo — Claude بيشتغل لوحده",
      detail: "العمال مش متاحين في البيئة دي. اكتب الكود عادي.",
    };
  }
  if (mode === MODES.TEAM) {
    return {
      icon: "👷",
      title: `team — Claude مدير (${reachable.join(" · ")})`,
      detail: "متكتبش كود في المنتج. وزّع بـ `npm run team -- run <خطة> --write`.",
    };
  }
  return {
    icon: "🛑",
    title: "blocked — العمال مش رادين",
    detail:
      unreachable.map((u) => `${u.worker}: ${u.failure}`).join(" · ") +
      "\nالبيئة دي المفروض فيها عمال. صلّح الإعداد — متكملش لوحدك من غير قرار صريح.",
  };
}
