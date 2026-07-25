/**
 * CAIOS — ميزانية التوكنز (Token Budget)
 *
 * ─────────────────────────────────────────────────────────────
 * السبب: أبانوب لاحظ استهلاك input tokens ضخم (~1.5 مليون) في سيشن واحدة.
 * التشخيص: مش الذاكرة ولا CLAUDE.md لوحدهم — أكبر جزء كان plugins/MCP
 * connectors متصلة ومش مستخدمة (اتشالت). الجزء اللي فعلاً تحت تحكمنا
 * هنا هو: CLAUDE.md نفسه (بيتحقن **كامل** مع كل رسالة عن طريق الـ harness)
 * + الملفات اللي البروتوكول في CLAUDE.md نفسه بيقول اقراها كل سيشن
 * (memory/context.md, memory/preferences.md, brain/identity/claude.md,
 * brain/MASTER.md, آخر SESSION_XX_learned.md).
 *
 * الوحدة دي بتعمل حاجتين:
 *   1. تقدير عدد التوكنز التقريبي لكل ملف من دول (getTokenBudget)
 *   2. ضغط **آمن وقابل للعكس بس** — مسافات/أسطر فاضية زيادة، مع نسخة
 *      احتياطية أول مرة بس (reduceConsumption). أي ضغط بيغيّر *المعنى*
 *      (زي تلخيص caveman-compress) **مش** بيتعمل هنا آلياً — ده متعمّد:
 *      الجودة بتتحفظ لما القرار الدلالي يبقى بإشراف Claude/أبانوب في
 *      الشات، مش بـ regex أعمى. الأداة هنا بترشّح الملفات اللي محتاجة
 *      الخطوة دي وتسيبها كاقتراح صريح.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { run } from "./dashboardControl.js";
import { compressFile, compressText, LEVELS, estimateTokens as estTok } from "./compress.js";

// ─── تقدير التوكنز ───────────────────────────────────────────────────────
//
// مفيش tokenizer حقيقي هنا (zero deps) — تقريب: العربي بياخد توكنز أكتر
// للحرف من الإنجليزي (~2 حرف/توكن مقابل ~4 حرف/توكن). كافي لمقياس
// نسبي (شريط/بار)، مش لفوترة دقيقة.
export function estimateTokens(text) {
  if (!text) return 0;
  let arabic = 0;
  let other = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code >= 0x0600 && code <= 0x06ff) arabic++;
    else other++;
  }
  return Math.ceil(arabic / 2 + other / 4);
}

/**
 * الملفات المتتبَّعة + مستوى الحمل بتاعها:
 *   - "always"  : بيتحقن كامل مع **كل رسالة** (CLAUDE.md عن طريق الـ harness)
 *   - "session" : CLAUDE.md نفسه بيقول اقراه في بداية كل سيشن (قاعدة "قواعد التشغيل")
 *   - "reference": بيتقرا بس وقت الحاجة الفعلية (مش كل سيشن)
 */
function trackedFiles(root) {
  const latestSession = (() => {
    const dir = path.join(root, "vault", "memory", "sessions");
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => /^SESSION_\d+_learned\.md$/.test(f))
        .sort();
      return files.length ? path.join(dir, files[files.length - 1]) : null;
    } catch {
      return null;
    }
  })();

  const list = [
    { key: "CLAUDE.md", file: path.join(root, "CLAUDE.md"), tier: "always" },
    { key: "memory/context.md", file: path.join(root, "memory", "context.md"), tier: "session" },
    { key: "memory/preferences.md", file: path.join(root, "memory", "preferences.md"), tier: "session" },
    { key: "brain/identity/claude.md", file: path.join(root, "brain", "identity", "claude.md"), tier: "session" },
    { key: "brain/MASTER.md", file: path.join(root, "brain", "MASTER.md"), tier: "session" },
    { key: "AGENTS.md", file: path.join(root, "AGENTS.md"), tier: "reference" },
    { key: "ARCHITECTURE.md", file: path.join(root, "ARCHITECTURE.md"), tier: "reference" },
    { key: "GEMINI.md", file: path.join(root, "GEMINI.md"), tier: "reference" },
  ];
  if (latestSession) {
    list.push({ key: "آخر session note", file: latestSession, tier: "session" });
  }
  return list;
}

// حد نسبي — مش رقم رسمي من Anthropic، بس هدف معقول لـ setup شخصي
// عشان الشريط يبقى له معنى. لو عدّي عليه، التصنيف "أحمر".
const BUDGET_TARGET_TOKENS = 6000;

export function getTokenBudget(root) {
  const files = trackedFiles(root).map((f) => {
    let raw = "";
    try {
      raw = fs.readFileSync(f.file, "utf8");
    } catch {
      return { ...f, exists: false, bytes: 0, lines: 0, tokens: 0 };
    }
    return {
      key: f.key,
      path: path.relative(root, f.file).replace(/\\/g, "/"),
      tier: f.tier,
      exists: true,
      bytes: Buffer.byteLength(raw, "utf8"),
      lines: raw.split("\n").length,
      tokens: estimateTokens(raw),
    };
  });

  const loadedEverySession = files.filter((f) => f.tier === "always" || f.tier === "session");
  const totalTokens = loadedEverySession.reduce((s, f) => s + f.tokens, 0);
  const pct = Math.round((totalTokens / BUDGET_TARGET_TOKENS) * 100);
  const status = pct <= 80 ? "green" : pct <= 120 ? "yellow" : "red";

  // ملفات لسه محتاجة ضغط دلالي (Claude/caveman-compress) — أي ملف
  // "always"/"session" لوحده فوق ~40% من الميزانية الكلية.
  const perFileSoftCap = Math.round(BUDGET_TARGET_TOKENS * 0.4);
  const needsSemanticCompression = loadedEverySession
    .filter((f) => f.tokens > perFileSoftCap)
    .map((f) => f.path);

  return {
    files,
    totalTokens,
    budgetTarget: BUDGET_TARGET_TOKENS,
    pct,
    status,
    needsSemanticCompression,
  };
}

// ─── ضغط آمن فقط — مسافات وأسطر فاضية، من غير لمس أي معنى ────────────────

const COMPRESSIBLE_KEYS = [
  "CLAUDE.md",
  "AGENTS.md",
  "ARCHITECTURE.md",
  "GEMINI.md",
  "brain/identity/claude.md",
  "brain/MASTER.md",
  "memory/preferences.md",
];

// ملاحظة: منطق الضغط اتنقل كامل لـ `bin/lib/compress.js` (أداة عامة
// بمستويات + فحص سلامة + نسخة أصلية). الملف ده بقى بيستورده بس.

// ─── الإخراج (externalize) — أكبر مكسب حقيقي وأأمنه ─────────────────────
//
// 🔴 ليه ده الأهم: `CLAUDE.md` بيتحقن **كامل مع كل رسالة**. أي قسم
//    مرجعي فيه (جدول أدوات، مسارات، تفاصيل workflow) بتدفع تمنه في
//    **كل** رسالة، مش مرة. نقله لملف مرجعي بيتقرا عند الحاجة بيوفّر
//    التوكنز دي **من غير ما يضيع حرف واحد** — الملف موجود، Claude
//    بيروح له لما يحتاجه، والمكان القديم بيسيب سطر إشارة.
//
// ⚠️ ده أخطر من ضغط المسافات لأنه بيغيّر **إيه اللي Claude شايفه
//    افتراضياً**. عشان كده فيه قايمة محميّة صريحة: أقسام القرارات
//    السلوكية (النشر، الوضع، Brain) **ممنوع** تتنقل — لو Claude
//    مشافش قاعدة النشر كل رسالة، ممكن ينشر من غير موافقة. ده بالظبط
//    نوع الفشل الصامت اللي المشروع كله متبني ضده.

/** أقسام ممنوع نقلها من CLAUDE.md — قواعد سلوك لازم تتشاف كل رسالة. */
const PROTECTED_SECTION_HINTS = [
  "قاعدة النشر",
  "الوضع",
  "Brain",
  "قواعد التشغيل",
  "قاعدة الذاكرة",
  "أنا مين",
];

/** أقسام مرشّحة للنقل — مرجع بحت، مش قاعدة سلوك. */
const EXTERNALIZABLE_HINTS = [
  "الأدوات المتاحة",
  "مسارات الـ Workspace",
  "Obsidian Note Template",
  "Style Guide",
  "نظام الذاكرة",
  "مسار التفكير",
];

/**
 * مستوى 4 — أقسام **إجراءات** (procedure). القاعدة نفسها سطر أو
 * اتنين، والباقي «إزاي تعملها» بالتفصيل — Claude محتاج القاعدة كل
 * رسالة، والتفاصيل عند التنفيذ بس.
 *
 * دول بيتنقلوا **جزئياً**: أول كتلة (العنوان + أول فقرة/قاعدة)
 * بتفضل، والباقي بيروح المرجع مع إشارة. فالسلوك محفوظ والحجم بيقل.
 */
const PARTIAL_EXTERNALIZE_HINTS = [
  "Connectors والمهام المجدولة",
  "البروجيكتس",
  "الضغط وميزانية التوكنز",
  "إضافة أداة للفريق",
];

const REFERENCE_FILE = ["vault", "CAIOS-Reference.md"];

// 🔴 التقسيم بيتجاهل `##` اللي جوّه code fence — قوالب الماركداون
//    (زي قالب نوتة Obsidian) بتحتوي عناوين كمحتوى، ولو اتعاملنا معاها
//    كأقسام حقيقية بننقل نص القسم ونسيب باقيه أيتام في الملف.
function splitSections(raw) {
  const lines = raw.split("\n");
  const out = [];
  let cur = { heading: null, lines: [] };
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^##\s+/.test(line)) {
      out.push(cur);
      cur = { heading: line.replace(/^##\s+/, "").trim(), lines: [line] };
    } else {
      cur.lines.push(line);
    }
  }
  out.push(cur);
  return out.filter((s) => s.heading !== null || s.lines.join("").trim());
}

function isProtected(heading) {
  return PROTECTED_SECTION_HINTS.some((h) => heading.includes(h));
}

/**
 * 🔴 القسم اللي **اتنقل خلاص** جسمه بقى سطر إشارة بس. من غير الفحص ده
 *    كل تشغيلة كانت بتنقل الإشارة نفسها تاني وتلزقها في ملف المرجع —
 *    فالمرجع اتملى نسخ مكررة (٤ نسخ من كل قسم) والتوفير وقف. الثبات
 *    (idempotency) هنا مش رفاهية: الزرار ممكن يتداس أكتر من مرة.
 */
function alreadyMoved(section) {
  const body = section.lines.slice(1).join("\n").trim();
  return body.startsWith("> 📎") || body === "";
}

function isExternalizable(heading, section) {
  if (isProtected(heading)) return false;
  if (section && alreadyMoved(section)) return false;
  return EXTERNALIZABLE_HINTS.some((h) => heading.includes(h));
}

/**
 * بينقل الأقسام المرجعية من CLAUDE.md لملف مرجع في الـ vault.
 * `dryRun` بيحسب بس. بيرجّع الأقسام اللي اتنقلت والتوكنز اللي اتوفّرت.
 *
 * المكان القديم بياخد **سطر إشارة** مش حذف — عشان Claude يعرف إن
 * المعلومة موجودة وفين، بدل ما تختفي وكأنها مكانتش.
 */
/**
 * بيقسّم قسم لـ«الكتلة الأولى» (بتفضل) و«الباقي» (بيتنقل).
 * الكتلة الأولى = العنوان + أول محتوى متصل لحد أول سطر فاضي بعده.
 * ده بيحافظ على القاعدة/التحذير اللي دايماً بيبقى في أول القسم.
 */
// 🔴 باگ سيشن 22: `externalizeReference` كان بيتنادى تاني على قسم
// **اتنقل خلاص**. الباقي منه في `CLAUDE.md` بقى سطر إشارة بس، والدالة
// كانت بتشوفه «محتوى» وتنقله للمرجع تحت نفس العنوان — فالمرجع بقى فيه
// 20 مؤشّر بيلفّوا على نفسهم: «التفاصيل في CAIOS-Reference تحت …» وهو
// **جوّه** CAIOS-Reference.
//
// ⚠️ الخطورة إنه فشل **صامت**: الرقم بينزل (كأننا وفّرنا)، والمحتوى
// الحقيقي لسه موجود فوق، فمفيش حاجة بتصرخ. اللي بيتكسر هو المؤشّر —
// اللي بيتبعه بيلف في دايرة.
//
// المؤشّر = كتلة كلها `>` وفيها 📎. أي محتوى حقيقي بيكسر الشرط.
function isOnlyPointer(lines) {
  const meaningful = lines.map((l) => l.trim()).filter(Boolean);
  if (!meaningful.length) return true;
  return meaningful.every((l) => l.startsWith(">")) && meaningful.some((l) => l.includes("📎"));
}

function splitFirstBlock(section) {
  const lines = section.lines;
  let i = 1;
  while (i < lines.length && !lines[i].trim()) i++; // تخطي الفراغ بعد العنوان
  const start = i;
  while (i < lines.length && lines[i].trim()) i++; // أول كتلة متصلة
  return { keep: lines.slice(0, Math.max(i, start)), rest: lines.slice(i) };
}

export function externalizeReference(root, { dryRun = false, level = "medium" } = {}) {
  const claudeMd = path.join(root, "CLAUDE.md");
  let raw;
  try {
    raw = fs.readFileSync(claudeMd, "utf8");
  } catch {
    return { ok: false, reason: "CLAUDE.md مش موجود", moved: [], tokensSaved: 0 };
  }

  const sections = splitSections(raw);
  // القسم اللي جسمه مؤشّر بس **اتنقل خلاص** — إعادة نقله بتعمل الدايرة
  const moving = sections.filter(
    (s) => s.heading && isExternalizable(s.heading, s) && !isOnlyPointer(s.lines.slice(1)),
  );

  // نقل جزئي — مستوى max بس
  const partial =
    level === "max"
      ? sections.filter(
          (s) =>
            s.heading &&
            !isProtected(s.heading) &&
            PARTIAL_EXTERNALIZE_HINTS.some((h) => s.heading.includes(h)) &&
            splitFirstBlock(s).rest.join("").trim() &&
            // نفس الحراسة: الباقي مؤشّر بس = اتنقل قبل كده
            !isOnlyPointer(splitFirstBlock(s).rest)
        )
      : [];

  if (!moving.length && !partial.length) {
    return { ok: true, moved: [], tokensSaved: 0, note: "مفيش أقسام مرجعية مرشّحة للنقل" };
  }

  const refPath = path.join(root, ...REFERENCE_FILE);
  const relRef = REFERENCE_FILE.join("/");
  const tokensSaved =
    moving.reduce((sum, s) => sum + estTok(s.lines.join("\n")), 0) +
    partial.reduce((sum, s) => sum + estTok(splitFirstBlock(s).rest.join("\n")), 0);

  const allMoved = [...moving.map((s) => s.heading), ...partial.map((s) => s.heading + " (تفاصيل)")];

  if (dryRun) {
    return { ok: true, moved: allMoved, tokensSaved, dryRun: true, refPath: relRef };
  }

  // 1) نضيف الأقسام لملف المرجع (بنلحق، مش بنكتب فوق)
  let refRaw = "";
  try {
    refRaw = fs.readFileSync(refPath, "utf8");
  } catch {
    refRaw =
      "---\ntitle: CAIOS Reference\ntags: [\"caios\", \"reference\"]\n" +
      `date: ${new Date().toISOString().slice(0, 10)}\nsource: CLAUDE.md\n` +
      'related: ["MOC-Memory"]\n---\n\n# مرجع CAIOS\n\n' +
      "> الأقسام دي اتنقلت من `CLAUDE.md` عشان متتحملش مع كل رسالة.\n" +
      "> **مفيش حاجة اتشالت** — كلها هنا كاملة، وClaude بيقراها عند الحاجة.\n";
  }
  fs.mkdirSync(path.dirname(refPath), { recursive: true });
  const addition = [
    ...moving.map((s) => s.lines.join("\n").trimEnd()),
    // الجزئي بيتكتب تحت عنوان بيوضح إنه تفاصيل قسم لسه موجود
    ...partial.map((s) => `## ${s.heading} — التفاصيل\n` + splitFirstBlock(s).rest.join("\n").trimEnd()),
  ].join("\n\n");
  fs.writeFileSync(refPath, refRaw.trimEnd() + "\n\n" + addition + "\n", "utf8");

  // 2) نستبدل الأقسام في CLAUDE.md بسطر إشارة
  const movedSet = new Set(moving.map((s) => s.heading));
  const partialSet = new Set(partial.map((s) => s.heading));
  const rebuilt = sections
    .map((s) => {
      if (s.heading && movedSet.has(s.heading)) {
        return `## ${s.heading}\n\n> 📎 اتنقل لـ \`${relRef}\` — اقراه من هناك عند الحاجة.\n`;
      }
      if (s.heading && partialSet.has(s.heading)) {
        // القاعدة بتفضل، التفاصيل بتروح المرجع
        return splitFirstBlock(s).keep.join("\n").trimEnd() +
          `\n\n> 📎 التفاصيل في \`${relRef}\` تحت «${s.heading} — التفاصيل».\n`;
      }
      return s.lines.join("\n");
    })
    .join("\n");

  const origPath = claudeMd.replace(/\.md$/, ".pre-externalize.md");
  if (!fs.existsSync(origPath)) fs.writeFileSync(origPath, raw, "utf8");
  fs.writeFileSync(claudeMd, rebuilt.replace(/\n{3,}/g, "\n\n"), "utf8");

  return { ok: true, moved: allMoved, tokensSaved, refPath: relRef };
}

// ─── مستوى 3: تقسيم آخر session note ────────────────────────────────────
//
// 🔴 المقاس بيقول: آخر note = 2039 توكن، منهم **1532 في `## التفاصيل`**
//    لوحده (75%). والـ note دي بتتقرا **كل سيشن** حسب البروتوكول.
//    بس اللي محتاجه فعلاً في بداية السيشن هو `## الملخص` و`## الحالة
//    في الآخر` و`## اللي فاضل` — 378 توكن. التفاصيل مرجع للرجوع مش
//    للتحميل الافتراضي.
//
// بنقسمها لملفين: الأصلي بيفضل فيه الملخص + إشارة، والتفاصيل بتروح
// `SESSION_XX_details.md` جنبه. مفيش حرف بيضيع.

const SESSION_KEEP = ["الملخص", "الحالة في الآخر", "اللي فاضل", "مرتبط بـ"];

function latestSessionNote(root) {
  const dir = path.join(root, "vault", "memory", "sessions");
  try {
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^SESSION_\d+_learned\.md$/.test(f))
      .sort();
    return files.length ? path.join(dir, files[files.length - 1]) : null;
  } catch {
    return null;
  }
}

export function splitSessionNote(root, { dryRun = false } = {}) {
  const notePath = latestSessionNote(root);
  if (!notePath) return { ok: true, tokensSaved: 0, note: "مفيش session note" };

  let raw;
  try {
    raw = fs.readFileSync(notePath, "utf8");
  } catch {
    return { ok: false, tokensSaved: 0 };
  }

  const sections = splitSections(raw);
  const detail = sections.filter(
    (s) => s.heading && !SESSION_KEEP.some((k) => s.heading.includes(k)) && !alreadyMoved(s)
  );
  if (!detail.length) return { ok: true, tokensSaved: 0, note: "متقسّمة خلاص" };

  const tokensSaved = detail.reduce((sum, s) => sum + estTok(s.lines.join("\n")), 0);
  const detailPath = notePath.replace(/_learned\.md$/, "_details.md");
  const detailRel = path.relative(root, detailPath).replace(/\\/g, "/");

  if (dryRun) {
    return { ok: true, tokensSaved, moved: detail.map((s) => s.heading), detailPath: detailRel, dryRun: true };
  }

  const base = path.basename(notePath);
  let detailRaw = "";
  try {
    detailRaw = fs.readFileSync(detailPath, "utf8");
  } catch {
    detailRaw =
      `---\ntitle: ${base.replace(/\.md$/, "")} — التفاصيل\n` +
      `tags: ["caios", "session", "details"]\ndate: ${new Date().toISOString().slice(0, 10)}\n` +
      `source: ${base}\nrelated: ["MOC-Memory"]\n---\n\n` +
      `# تفاصيل ${base.replace(/^SESSION_(\d+)_learned\.md$/, "سيشن $1")}\n\n` +
      `> اتنقلت من \`${base}\` عشان متتحملش كل سيشن. **مفيش حاجة اتشالت.**\n`;
  }
  fs.writeFileSync(detailPath, detailRaw.trimEnd() + "\n\n" + detail.map((s) => s.lines.join("\n").trimEnd()).join("\n\n") + "\n", "utf8");

  const movedSet = new Set(detail.map((s) => s.heading));
  const rebuilt = sections
    .map((s) =>
      s.heading && movedSet.has(s.heading)
        ? `## ${s.heading}\n\n> 📎 اتنقل لـ \`${path.basename(detailPath)}\` — اقراه عند الحاجة.\n`
        : s.lines.join("\n")
    )
    .join("\n");

  const bak = notePath.replace(/\.md$/, ".pre-split.md");
  if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw, "utf8");
  fs.writeFileSync(notePath, rebuilt.replace(/\n{3,}/g, "\n\n"), "utf8");

  return { ok: true, tokensSaved, moved: detail.map((s) => s.heading), detailPath: detailRel };
}

// ─── مستوى 4: أرشفة القرارات المعمارية من context.md ────────────────────
//
// 🔴 المقاس بيقول: أقسام `🟢 القرار:` في context.md = 1729 توكن،
//    وكلها **موثّقة أصلاً في `ARCHITECTURE.md`** (اللي تصنيفه reference
//    — بيتقرا عند الحاجة مش كل سيشن). يعني إحنا بندفع تمنها مرتين.
//
// ⚠️ ده بيغيّر قاعدة موثّقة في CLAUDE.md («🟢 قرار معماري يفضل»).
//    عشان كده هو **مستوى 4 بس** ومش بيشتغل تلقائي — القرارات بتروح
//    أرشيف في الـ vault مع إشارة، مش بتتمسح.

export function archiveDecisions(root, { dryRun = false } = {}) {
  const ctxPath = path.join(root, "memory", "context.md");
  let raw;
  try {
    raw = fs.readFileSync(ctxPath, "utf8");
  } catch {
    return { ok: false, tokensSaved: 0 };
  }

  const sections = splitSections(raw);
  // بس اللي شكله «🟢 القرار: ...» — القرار التاريخي. أقسام 🟢 التانية
  // (زي «🟢 الـ MCP servers») حالة حالية مش قرار، فبتفضل.
  const moving = sections.filter((s) => s.heading && /^🟢\s*القرار\s*:/.test(s.heading) && !alreadyMoved(s));
  if (!moving.length) return { ok: true, tokensSaved: 0, moved: [] };

  const tokensSaved = moving.reduce((sum, s) => sum + estTok(s.lines.join("\n")), 0);
  const stamp = new Date().toISOString().slice(0, 10);
  const archRel = `vault/memory/archive/decisions-${stamp}.md`;
  const archPath = path.join(root, ...archRel.split("/"));

  if (dryRun) return { ok: true, tokensSaved, moved: moving.map((s) => s.heading), archivePath: archRel, dryRun: true };

  fs.mkdirSync(path.dirname(archPath), { recursive: true });
  let archRaw = "";
  try {
    archRaw = fs.readFileSync(archPath, "utf8");
  } catch {
    archRaw =
      `---\ntitle: قرارات معمارية مؤرشفة\ntags: ["caios", "memory", "decisions"]\n` +
      `date: ${stamp}\nsource: memory/context.md\nrelated: ["MOC-Memory", "ARCHITECTURE"]\n---\n\n` +
      `# قرارات معمارية — أرشيف\n\n` +
      `> اتنقلت من \`memory/context.md\` عشان متتحملش كل سيشن.\n` +
      `> الشرح الكامل لكل قرار موجود كمان في \`ARCHITECTURE.md\`.\n`;
  }
  fs.writeFileSync(archPath, archRaw.trimEnd() + "\n\n" + moving.map((s) => s.lines.join("\n").trimEnd()).join("\n\n") + "\n", "utf8");

  const movedSet = new Set(moving.map((s) => s.heading));
  const rebuilt = sections
    .map((s) =>
      s.heading && movedSet.has(s.heading)
        ? `## ${s.heading}\n\n> 📎 اتأرشف في \`${archRel}\` · الشرح كمان في \`ARCHITECTURE.md\`\n`
        : s.lines.join("\n")
    )
    .join("\n");

  const bak = ctxPath.replace(/\.md$/, ".pre-archive.md");
  if (!fs.existsSync(bak)) fs.writeFileSync(bak, raw, "utf8");
  fs.writeFileSync(ctxPath, rebuilt.replace(/\n{3,}/g, "\n\n"), "utf8");

  return { ok: true, tokensSaved, moved: moving.map((s) => s.heading), archivePath: archRel };
}

/**
 * توقّع التوفير لكل مستوى — من غير أي كتابة. الداشبورد بيستخدمه عشان
 * يوريك الفرق بين المستويات **قبل** ما تختار.
 */
export function projectReduction(root) {
  const files = trackedFiles(root).filter((f) => COMPRESSIBLE_KEYS.includes(f.key));
  const out = {};
  for (const level of LEVELS) {
    let saved = 0;
    let affected = 0;
    for (const f of files) {
      const r = compressFile(f.file, level, { dryRun: true });
      if (!r.exists) continue;
      saved += r.tokensSaved;
      if (r.changed) affected++;
    }

    // كل مستوى بيضيف آلية جديدة فوق اللي قبله
    const ext = level !== "safe" ? externalizeReference(root, { dryRun: true, level: level }) : { tokensSaved: 0, moved: [] };
    const split = level === "ultra" || level === "max" ? splitSessionNote(root, { dryRun: true }) : { tokensSaved: 0, moved: [] };
    const arch = level === "max" ? archiveDecisions(root, { dryRun: true }) : { tokensSaved: 0, moved: [] };

    out[level] = {
      compressionSaved: saved,
      externalizeSaved: ext.tokensSaved,
      sessionSplitSaved: split.tokensSaved,
      decisionsArchivedSaved: arch.tokensSaved,
      totalSaved: saved + ext.tokensSaved + split.tokensSaved + arch.tokensSaved,
      filesAffected: affected,
      sectionsMoved: ext.moved,
      sessionSectionsMoved: split.moved || [],
      decisionsMoved: arch.moved || [],
    };
  }
  return out;
}

/**
 * الزرار "قلل الاستهلاك":
 *   safe   — ضغط مسافات بس + أرشفة context.md (السلوك القديم)
 *   medium — + إخراج الأقسام المرجعية من CLAUDE.md (بدون فقدان)
 *   ultra  — + ضغط دلالي حتمي (حشو لغوي)
 *
 * كل مستوى بياخد نسخة أصلية دايمة قبل أي كتابة، فكله قابل للعكس.
 */
export async function reduceConsumption(root, level = "safe") {
  if (!LEVELS.includes(level)) throw new Error("مستوى غير معروف: " + level);
  const before = getTokenBudget(root);

  // 1) ضغط الملفات بالمستوى المطلوب
  const changed = [];
  const failed = [];
  for (const f of trackedFiles(root)) {
    if (!COMPRESSIBLE_KEYS.includes(f.key)) continue;
    const result = compressFile(f.file, level);
    if (result?.error) failed.push({ key: f.key, error: result.error });
    else if (result?.changed) changed.push({ key: f.key, ...result });
  }

  // 2) الإخراج — من medium وطالع
  let externalized = { moved: [], tokensSaved: 0 };
  if (level !== "safe") externalized = externalizeReference(root, { level: level });

  // 3) تقسيم آخر session note — من ultra وطالع (أكبر مكسب مفرد)
  let sessionSplit = { moved: [], tokensSaved: 0 };
  if (level === "ultra" || level === "max") sessionSplit = splitSessionNote(root);

  // 4) أرشفة القرارات المعمارية — max بس (بيغيّر قاعدة موثّقة)
  let decisions = { moved: [], tokensSaved: 0 };
  if (level === "max") decisions = archiveDecisions(root);

  // 5) أرشفة context.md (نفس الآلية الموجودة أصلاً)
  const contextWrite = await run("npm", ["run", "context:write"], root);

  const after = getTokenBudget(root);

  return {
    level,
    before: { totalTokens: before.totalTokens, pct: before.pct, status: before.status },
    after: { totalTokens: after.totalTokens, pct: after.pct, status: after.status },
    tokensSaved: Math.max(0, before.totalTokens - after.totalTokens),
    filesChanged: changed.map((c) => c.key),
    compressionFailed: failed,
    externalized: { sections: externalized.moved, tokensSaved: externalized.tokensSaved, refPath: externalized.refPath },
    sessionSplit: { sections: sessionSplit.moved || [], tokensSaved: sessionSplit.tokensSaved, detailPath: sessionSplit.detailPath },
    decisionsArchived: { sections: decisions.moved || [], tokensSaved: decisions.tokensSaved, archivePath: decisions.archivePath },
    contextArchive: { ok: contextWrite.ok, note: (contextWrite.stdout || contextWrite.stderr || "").trim().slice(0, 400) },
    needsSemanticCompression: after.needsSemanticCompression,
  };
}
