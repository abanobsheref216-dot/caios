/**
 * CAIOS shared — Memory splitter
 *
 * دالة **نقية**: بتاخد نص `context.md` وبترجّع تقسيمه.
 * مفيش قراية ملفات، مفيش كتابة، مفيش `new Date()` جوّه —
 * نفس عقد `dashboard.js` بالظبط.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 القاعدة اللي البناء كله قايم عليها:
 *
 *     الحقايق في الذاكرة **أعمارها مختلفة** — وخلطها هو سبب التضخم
 *
 * `context.md` وصل **1109 سطر / 64KB** في 13 سيشن، وهو الملف اللي
 * المفروض يتقرا في **بداية كل سيشن**. وصل لحد إن قراية واحدة مبتجبوش
 * كله — يعني نظام الذاكرة بقى بيفشل بالظبط في اللحظة اللي موجود
 * عشانها.
 *
 * السبب مش إن فيه معلومات كتير. السبب إن **4 أنواع بأعمار مختلفة**
 * كانوا مكتوبين في ملف واحد بيتقرا كله كل مرة:
 *
 *   state     → بيموت كل سيشن       → يتكتب فوقه
 *   open      → عايش لحد ما يتقفل   → يفضل، وبيخرج بالقفل
 *   lesson    → عايش للأبد          → **يخرج من مسار القراية للـ vault**
 *   reference → عايش لحد ما يتغيّر  → يتحدّث مكانه
 *
 * الدرس الدايم قيمته **مبتقلّش** لو اتنقل للـ vault — بالعكس، هو
 * الوحيد اللي فعلاً بيستفيد من الـ graph والـ backlinks. اللي كان
 * بيحصل إنه بياخد مساحة في ملف بيتقرا يومياً عشان يتقرا **مرة واحدة**
 * وقت ما اتكتب.
 * ─────────────────────────────────────────────────────────────
 */

/**
 * تصنيف الأقسام بقواعد **صريحة**، مش باستنتاج من الشكل.
 *
 * الترتيب مهم — أول قاعدة بتطابق هي اللي بتكسب. القواعد الأخص فوق.
 *
 * ⚠️ `history` بيتأرشف — يعني بيخرج من مسار القراية اليومي. ده أخطر
 * تصنيف في القايمة، عشان كده هو **مش** الافتراضي. القسم اللي مطابقش
 * أي قاعدة بيروح لـ `unclassified` وبيفضل **ظاهر** مع تحذير.
 */
export const RULES = [
  // 1. الدروس — «درس مهم من SESSION_XX». لازم قبل الـ history عشان
  //    فيها اسم سيشن.
  { kind: "lesson", test: /درس مهم|الدرس المهم/ },

  // 2. المرجع — بالاسم صراحةً. لازم قبل الـ history عشان
  //    `✅ Setup مكتمل` بيبدأ بـ ✅ وهو **مش** تاريخ.
  { kind: "reference", test: /مسارات مهمة|ملاحظات مهمة|Setup|مهم جداً|sandbox|config/i },

  // 3. القرارات المعمارية — «إحنا اخترنا كذا وليه».
  //    مش درس (مش غلطة اتعلمنا منها) ومش تاريخ (لسه سارية).
  //    القرار بيفضل **ظاهر** عشان محدش يعيد بناء حاجة اتشالت عن قصد.
  { kind: "decision", test: /^🟢|القرار المعماري|قرار معماري/ },

  // 4. 🔴 المعلّقات — **مربوطة بعلامة أول السطر مش بالكلمة**.
  //
  //    الفخ اللي مسكه الاختبار: `## ✅ سيشن 12 — الخطة اتشالت،
  //    والمعلّق الأكبر اتقفل` فيه كلمة «المعلّق» وهو بيقول **اتقفل**.
  //    البحث عن الكلمة في أي مكان في السطر بيقرا **عكس** المعنى
  //    ويخلّي قسم خالص يبان مفتوح للأبد.
  //
  //    أبانوب أصلاً بيكتب نيّته في أول العنوان (🟡 معلّق · ✅ خالص ·
  //    🔧 debt). العلامة دي **تصريح** — والكلمة في نص الجملة **سرد**.
  //    نقرا التصريح.
  { kind: "open", test: /^🟡|^🔧|Technical Debt/i },

  // 5. التاريخ — أوسع قاعدة، فآخر واحدة قبل الافتراضي
  { kind: "history", test: /^✅|اللي اتعمل|^سيشن \d|^SESSION[_ ]\d/i },

  // 6. الحالة
  { kind: "state", test: /الحالة الحالية|اللي جاي|الخطوة الجاية/ },
];

/** التصنيفات اللي بتفضل في `state.md` (مسار القراية اليومي) */
export const KEPT = new Set([
  "state",
  "open",
  "decision",
  "reference",
  "unclassified",
]);

/**
 * بيصنّف عنوان قسم واحد.
 * @returns {"state"|"open"|"lesson"|"reference"|"history"|"unclassified"}
 */
export function classify(heading) {
  const clean = String(heading ?? "")
    .replace(/^#+\s*/, "")
    .trim();
  for (const rule of RULES) {
    if (rule.test.test(clean)) return rule.kind;
  }
  return "unclassified";
}

/**
 * بيقسّم markdown لأقسام على الـ headings.
 *
 * 🔴 **الوراثة هي الافتراضي — والعلامة الصريحة بتكسرها.**
 *
 * القسم الجوّاني (`###`) اللي **مطابقش أي قاعدة** بيورث تصنيف أبوه.
 * `### 🔴🔴 أهم حاجة في السيشن` جوّه `## ✅ سيشن 12` هو تفصيلة تاريخية
 * — منطقي يتأرشف مع أبوه.
 *
 * بس القسم اللي **بيعلن** تصنيفه بعلامته (🟡 · 🔧 · 🟢) بياخد تصنيفه
 * هو مهما كان أبوه. `### 🟡 المعلّق من سيشن 13` جوّه `## ✅ سيشن 13`
 * لازم يفضل — سيشن خالصة ممكن يكون جوّاها شغل ناقص.
 *
 * ⚠️ أول نسخة من الكود ده **منعت الوراثة خالص** عشان الحالة التانية.
 * النتيجة: 23 قسم تفصيلي فضلوا في مسار القراية بلا داعي. القاعدة
 * الصح مش «امنع الوراثة» — الصح **«ورّث، إلا لما الابن يعلن غير كده»**.
 */
export function splitSections(markdown) {
  const lines = String(markdown ?? "").split("\n");
  const sections = [];
  let current = null;
  let inFence = false;

  for (const line of lines) {
    // ⚠️ `###` جوّه code fence مش heading — والـ context.md فيه
    // كتل ```markdown فيها `# عنوان` بالظبط. من غير الفحص ده، الكود
    // بتاعنا بيتقسّم في نص كتلة كود.
    if (/^\s*```/.test(line)) inFence = !inFence;

    const m = !inFence && /^(#{2,3})\s+(.*)$/.exec(line);
    if (m) {
      if (current) sections.push(current);
      current = { level: m[1].length, heading: m[2].trim(), body: [] };
    } else if (current) {
      current.body.push(line);
    } else {
      // اللي قبل أول heading — preamble
      if (!sections.preamble) sections.preamble = [];
      sections.preamble.push(line);
    }
  }
  if (current) sections.push(current);

  // تمريرة تانية: التصنيف + الوراثة
  let parentKind = null;
  return sections.map((s) => {
    const own = classify(s.heading);
    let kind = own;
    let inherited = false;

    if (s.level === 2) {
      parentKind = own === "unclassified" ? null : own;
    } else if (own === "unclassified" && parentKind) {
      // الابن مطابقش أي قاعدة → بيورث. لو أبوه كمان مش مصنّف،
      // بيفضل unclassified ويبان في التحذير.
      kind = parentKind;
      inherited = true;
    }

    return { ...s, kind, ownKind: own, inherited, lineCount: s.body.length + 1 };
  });
}

/**
 * بيرجّع السطور اللي قبل أول `##` (بره أي code fence).
 * دالة منفصلة عشان `splitSections` تفضل بترجّع array بسيطة.
 */
export function extractPreamble(markdown) {
  const out = [];
  let inFence = false;
  for (const line of String(markdown ?? "").split("\n")) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^#{2,3}\s+/.test(line)) break;
    out.push(line);
  }
  return out;
}

const hashes = (n) => "#".repeat(n);

/**
 * 🔴 بيشيل الفواصل والسطور الفاضية من **آخر** القسم.
 *
 * الأقسام بتتلزق بـ `\n\n---\n\n`. في التشغيلة التانية، الفاصل ده بقى
 * جزء من **جسم** القسم اللي قبله (مش heading فمبيبدأش قسم جديد)،
 * والرندر بيضيف فاصل تاني فوقه. النتيجة: `---` بتتراكم والملف **بيكبر**
 * مع كل build بدل ما يثبت.
 *
 * ⚠️ اختبار الـ idempotency الأول كان بيقيس **الأرشفة** (صفر قسم اتأرشف
 * تاني) وعدّى — بس الحجم كان بيكبر 12%. الخاصية اللي اتقاست كانت
 * صح والناقصة كانت حاجة تانية خالص.
 */
function renderSection(s) {
  const body = [...s.body];
  while (
    body.length &&
    (body[body.length - 1].trim() === "" || /^-{3,}$/.test(body[body.length - 1].trim()))
  ) {
    body.pop();
  }
  return [`${hashes(s.level)} ${s.heading}`, ...body].join("\n");
}

/**
 * بيبني الملفين من نص `context.md`.
 *
 * @param {object} input
 * @param {string} input.markdown       نص context.md الحالي
 * @param {string} input.generatedAt    الوقت — بيتمرّر عشان الدالة تفضل نقية
 * @param {number} [input.budget=200]   أقصى عدد سطور مسموح بيه لـ state.md
 * @returns {{state: string, archive: string, report: object}}
 */
export function buildMemory({ markdown, generatedAt, budget = 200, title = "CAIOS" }) {
  if (!generatedAt) {
    throw new Error("generatedAt مطلوب — الدالة نقية ومبتقراش الساعة لوحدها");
  }

  const sections = splitSections(markdown);

  /**
   * 🔴 الـ preamble = اللي قبل أول `##`. الهيدر الجديد بيحل محله،
   * يعني **بيتشال**. هنا ده صح (عنوان + سطر حالة بايظ)، بس لو حد حط
   * محتوى حقيقي فوق أول heading، كان هيختفي بصمت.
   *
   * بيترجع في التقرير عشان الـ caller يشوفه — الشيل المعلَن مش ضياع،
   * الشيل الصامت هو الضياع.
   */
  const preambleDropped = extractPreamble(markdown).filter((l) => l.trim() !== "");

  const kept = sections.filter((s) => KEPT.has(s.kind));
  const archived = sections.filter((s) => !KEPT.has(s.kind));
  const unclassified = sections.filter((s) => s.kind === "unclassified");

  const byKind = {};
  for (const s of sections) {
    byKind[s.kind] = (byKind[s.kind] || 0) + 1;
  }

  // ─── state.md ───────────────────────────────────────────────────────
  // `title` بيسمح لذاكرة بروجيكت تستخدم **نفس** الدالة دي من غير ما
  // تطلّع هيدر مكتوب فيه CAIOS. الافتراضي بيحافظ على السلوك القديم.
  const stateHeader = [
    `# 📍 Context — ${title}`,
    "",
    `> **آخر تحديث:** ${generatedAt}`,
    "> **ده الملف اللي بيتقرا في بداية كل سيشن.** لازم يفضل قصير.",
    "",
    `> 📦 التاريخ الكامل في [[MOC-Memory]] — ${archived.length} قسم اتأرشف.`,
  ].join("\n");

  const order = ["state", "open", "decision", "reference", "unclassified"];
  const body = order.flatMap((kind) =>
    kept.filter((s) => s.kind === kind).map(renderSection)
  );

  // 🔴 التحذير بيتولّد من الحالة، مش مكتوب ثابت — لو مفيش قسم مصنّف
  // التحذير بيختفي لوحده بدل ما يفضل يصرّخ على مشكلة اتحلّت.
  const warning =
    unclassified.length > 0
      ? [
          "## ⚠️ أقسام متصنّفتش",
          "",
          `${unclassified.length} قسم مطابقش أي قاعدة في \`RULES\`، **فاتساب هنا** ` +
            "بدل ما يتأرشف.",
          "",
          ...unclassified.map((s) => `- \`${s.heading}\``),
          "",
          "> الافتراضي هو **الاحتفاظ** مش الأرشفة. قسم بيتأرشف بالغلط " +
            "بيختفي بصمت؛ قسم بيتساب بالغلط بيبان ويتصلّح. التكلفتين مش متساويتين.",
        ].join("\n")
      : null;

  const stateBlocks = [stateHeader, ...body, warning].filter(
    (b) => typeof b === "string" && b.trim() !== ""
  );
  const state = stateBlocks.join("\n\n---\n\n") + "\n";
  const stateLines = state.split("\n").length;

  // ─── الأرشيف ────────────────────────────────────────────────────────
  const archive =
    [
      "---",
      `title: أرشيف الذاكرة — ${generatedAt}`,
      "tags: [caios, memory, archive]",
      `date: ${generatedAt}`,
      "source: memory/context.md",
      "related: [MOC-Memory, SESSION_14_learned]",
      "---",
      "",
      `# 📦 أرشيف الذاكرة — ${generatedAt}`,
      "",
      `اتأرشف من \`memory/context.md\` وقت تقسيمه في سيشن 14.`,
      `**${archived.length} قسم** (${sections.length} إجمالي).`,
      "",
      "> ⚠️ الملف ده **مرجع مش مسار قراية**. مبيتقراش تلقائياً —",
      "> ابحث فيه بـ `search_vault` لما تحتاج تفصيلة من سيشن قديمة.",
      "",
      "---",
      "",
      ...archived.map(renderSection),
      "",
      "---",
      "",
      "## 🔗 مرتبط بـ",
      "",
      "[[MOC-Memory]] | [[SESSION_14_learned]] | [[SESSION_13_learned]]",
    ].join("\n\n").replace(/\n\n(?=---\ntitle)/g, "\n") + "\n";

  return {
    state,
    archive,
    report: {
      totalSections: sections.length,
      keptSections: kept.length,
      archivedSections: archived.length,
      unclassified: unclassified.map((s) => s.heading),
      preambleDropped,
      byKind,
      stateLines,
      budget,
      // 🔴 الميزانية بترجع كحقيقة مش بتترمي كخطأ — الدالة نقية،
      // القرار (أفشل ولا أكمّل) بتاع الـ caller.
      overBudget: stateLines > budget,
    },
  };
}
