/**
 * CAIOS — ضاغط الملفات (Compressor)
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 اقرا ده الأول — الحقيقة اللي الأداة دي مبنية عليها:
 *
 * **الضغط اللي بيقلل التوكنز ≠ الضغط اللي بيحافظ على كل بايت.**
 *
 * ضغط زي gzip/zip بيقلل *حجم الملف على القرص* — بس **مبيقللش
 * توكنز خالص**. Claude لازم يقرا النص مفكوك، والـ base64 بتاع أي
 * ملف مضغوط بياخد توكنز **أكتر** من النص الأصلي. فأي وعد بـ«ضغط
 * تلقائي بيقلل التوكنز ويحتفظ بكل بايت» وعد مستحيل فيزيائياً.
 *
 * اللي بيقلل التوكنز فعلاً حاجتين بس:
 *   1. **الإخراج (externalize)** — تنقل التفاصيل من ملف بيتقرا كل
 *      سيشن لملف مرجعي بيتقرا عند الحاجة. **مفيش أي فقدان** — كل
 *      حرف لسه موجود، بس مش بيتحمّل كل مرة. ده أكبر مكسب وأأمنه.
 *      (منفّذ في `tokenBudget.js`)
 *   2. **إعادة الصياغة (semantic)** — نفس المعنى بكلمات أقل.
 *      بيفقد *الأسلوب* مش *المضمون*. (منفّذ هنا)
 *
 * الملف ده بينفّذ رقم 2 بقواعد **حتمية** (deterministic) — مفيش
 * نموذج لغوي، مفيش عشوائية، نفس المدخل بيدي نفس المخرج دايماً.
 *
 * 🔴 الجوهر المحمي (مبيتلمسش أبداً):
 *   code fences · inline code · روابط · مسارات · أرقام · wikilinks
 *   · frontmatter · علامات الحالة (🔄🟡🟢⚠️✅📁) · جداول · عناوين
 *
 * كل عملية بتاخد نسخة أصلية دايمة (`.original.md`) — و`restoreFile`
 * بيرجّعها بالظبط. فأي ضغط هنا **قابل للعكس 100%**.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";

// ─── تقدير التوكنز ───────────────────────────────────────────────────────
// نفس تقريب tokenBudget.js — العربي ~2 حرف/توكن، غيره ~4.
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

export const LEVELS = ["safe", "medium", "ultra", "max"];

// ─── حماية المقاطع الحساسة ───────────────────────────────────────────────
//
// الفكرة: نشيل كل حاجة ممنوع نلمسها ونحطها في placeholders، نضغط
// اللي فاضل، وبعدين نرجّعها مكانها. كده أي قاعدة ضغط مستحيل تلمس
// كود أو رابط أو رقم بالغلط — **بنية** مش **انضباط**.
//
// 🔴 الحارس **ASCII صريح** عن قصد. أول محاولة استخدمت NUL حرفي،
//    فـ git وgrep اعتبروا الملف binary وبقى صعب المراجعة؛ والتانية
//    استخدمت حروف المنطقة الخاصة (U+E000) فاتفضّت وهي بتتكتب.
//    الدرس: الحارس لازم يكون حاجة **تقدر تشوفها وتـ grep عليها**.
//    الاصطدام بيتفحص صراحةً تحت بدل ما نراهن على الندرة.
const G0 = "@@CAIOS_SLOT_";
const G1 = "_END@@";

function protect(text) {
  // 🔴 الحارس ASCII، فالاصطدام **ممكن نظرياً**. بنفحصه صراحةً بدل ما
  //    نراهن على إنه نادر — لو النص أصلاً فيه الحارس، بنوقف بدل ما
  //    نخرّب الملف بصمت. (فشل ظاهر أحسن من فشل صامت.)
  if (text.includes(G0)) {
    throw new Error(`النص فيه حارس الضغط (${G0}) — وقفنا بدل ما نخرّب الملف.`);
  }
  const slots = [];
  const keep = (m) => {
    slots.push(m);
    return `${G0}${slots.length - 1}${G1}`;
  };
  let out = text;
  // الترتيب مهم: الأطول/الأعم الأول
  out = out.replace(/^---\n[\s\S]*?\n---\n/, keep); // frontmatter
  out = out.replace(/```[\s\S]*?```/g, keep); // code fences
  out = out.replace(/`[^`\n]+`/g, keep); // inline code
  out = out.replace(/!?\[[^\]]*\]\([^)]*\)/g, keep); // روابط ماركداون
  out = out.replace(/\[\[[^\]]+\]\]/g, keep); // wikilinks
  out = out.replace(/https?:\/\/\S+/g, keep); // روابط خام
  out = out.replace(/^[ \t]*\|.*\|[ \t]*$/gm, keep); // صفوف الجداول
  out = out.replace(/[A-Za-z]:\\[^\s،؛.]+/g, keep); // مسارات ويندوز
  return { text: out, slots };
}

/**
 * 🔴 الاسترجاع **متكرر** عن قصد — والسبب باگ حقيقي اتمسك على ملف فعلي:
 *
 * الحراس بيتداخلوا. صف جدول فيه `inline code` بيتحفظ *بعد* ما الكود
 * جوّاه اتحوّل لحارس، فالمحتوى المخزّن نفسه بيبقى فيه حارس جوّاه.
 * و`String.replace` **مبيعيدش مسح النص اللي حطّه**، فالحارس الداخلي
 * كان بيفضل ظاهر في المخرج النهائي (32 حارس متسرّب في CLAUDE.md،
 * والملف كان بيكبر بدل ما يصغر).
 *
 * الحل: نكرر لحد ما مفيش حارس فاضل. الحد الأقصى بيمنع لوب لا نهائي
 * لو حصل تلف غير متوقع — ووقتها بنرمي بدل ما نرجّع نص مكسور بصمت.
 */
function restoreSlots(text, slots) {
  const re = new RegExp(`${G0}(\\d+)${G1}`, "g");
  let out = text;
  for (let pass = 0; pass < 12; pass++) {
    if (!re.test(out)) return out;
    re.lastIndex = 0;
    out = out.replace(re, (_, i) => slots[Number(i)] ?? "");
  }
  if (new RegExp(`${G0}\\d+${G1}`).test(out)) {
    throw new Error("فشل استرجاع الحراس — تداخل أعمق من المتوقع (مفيش كتابة).");
  }
  return out;
}

// ─── قواعد الضغط ─────────────────────────────────────────────────────────

// مستوى 1 — مسافات بس. مفيش أي فقدان محتوى.
function stripWhitespace(text) {
  return text
    .split("\n")
    .map((line) => {
      const trailing = line.match(/[ \t]*$/)[0];
      // سطرين مسافة بالظبط = hard break في ماركداون — علامة قصدية
      if (trailing === "  ") return line;
      return line.slice(0, line.length - trailing.length);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

// مستوى 2 — زخرفة وحشو مساحي، مش بيحمل معلومة
function stripDecoration(text) {
  return (
    text
      // تعليقات HTML — مخفية عن القارئ أصلاً
      .replace(/<!--[\s\S]*?-->/g, "")
      // خطوط زخرفية طويلة → أقصر (المعنى: فاصل. الطول مالوش لازمة)
      .replace(/^([ \t]*)[─═━_=*]{12,}[ \t]*$/gm, "$1———")
      // مسافات متعددة جوّه السطر → واحدة
      .replace(/(\S)[ \t]{2,}(\S)/g, "$1 $2")
      // نقط زيادة
      .replace(/\.{4,}/g, "…")
  );
}

// مستوى 3 — حشو لغوي عربي/إنجليزي. القواعد دي **محافظة عن قصد**:
// كل واحدة بتشيل تعبير معناه صفر في سياق تعليمات تقنية.
//
// 🔴 درس اتمسك بالاختبار: `\b` في JS معرّفة على [A-Za-z0-9_] بس —
//    فمبتشتغلش مع العربي إطلاقاً (`\bبشكل` مبيطابقش جوّه «وبشكل»).
//    الحل: lookarounds بـ \p{L} مع علم `u`، والسماح بسابقة ربط
//    عربية (و/ف/ب/ل) وإرجاعها زي ما هي في البدل.
const arRe = (body) => new RegExp(`(?<![\\p{L}])([وفبل]?)${body}(?![\\p{L}])`, "gu");

const FILLER_PATTERNS = [
  // عربي
  [arRe("اللي\\s+هو"), "$1"],
  [arRe("في\\s+الحقيقة"), "$1"],
  [arRe("من\\s+الجدير\\s+بالذكر\\s+إن"), "$1"],
  [arRe("زي\\s+ما\\s+قلنا\\s+قبل\\s+كده"), "$1"],
  [arRe("على\\s+فكرة"), "$1"],
  [arRe("بشكل\\s+عام"), "$1عمومًا"],
  [arRe("بشكل\\s+كامل"), "$1كاملًا"],
  [arRe("بشكل\\s+تلقائي"), "$1تلقائيًا"],
  [arRe("بشكل\\s+صحيح"), "$1صح"],
  [arRe("بشكل\\s+مباشر"), "$1مباشرة"],
  // إنجليزي — هنا `\b` شغالة عادي
  [/\bin\s+order\s+to\b/gi, "to"],
  [/\bit\s+is\s+important\s+to\s+note\s+that\b/gi, ""],
  [/\bplease\s+note\s+that\b/gi, ""],
  [/\bas\s+a\s+matter\s+of\s+fact\b/gi, ""],
  [/\bdue\s+to\s+the\s+fact\s+that\b/gi, "because"],
  [/\bat\s+this\s+point\s+in\s+time\b/gi, "now"],
  [/\bin\s+the\s+event\s+that\b/gi, "if"],
  [/\bis\s+able\s+to\b/gi, "can"],
];

function stripFiller(text) {
  let out = text;
  for (const [re, rep] of FILLER_PATTERNS) out = out.replace(re, rep);
  // تنضيف مسافات ناتجة عن الشيل
  return out.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n");
}

// مستوى 4 — الاستطرادات التاريخية. في المشروع ده فيه كتير من نمط
// «ليه اتعمل كده» و«الفخ اللي وقعنا فيه» — قيمتها توثيقية عالية، بس
// Claude **مش محتاجها كل رسالة** عشان ينفّذ القاعدة.
//
// 🔴 بنشيل بس اقتباسات (> ...) اللي بتبدأ بعلامة استطراد صريحة، ومش
//    بنلمس أي اقتباس فيه 🔴 (تحذير حرج) أو ⚠️ (تنبيه). القاعدة نفسها
//    دايماً بره الاقتباس، فالسلوك مبيتأثرش.
const ASIDE_STARTERS = /^>\s*(?:💡|📝|🕐|📌|ℹ️|\(?درس\b|\(?السبب التاريخي\b|\(?خلفية\b)/u;

function stripBlockquoteAside(text) {
  const lines = text.split("\n");
  const out = [];
  let dropping = false;
  for (const line of lines) {
    const isQuote = /^>\s?/.test(line);
    if (!isQuote) {
      dropping = false;
      out.push(line);
      continue;
    }
    if (!dropping && ASIDE_STARTERS.test(line)) {
      // متلمسش أي حاجة فيها علامة حرجة
      if (/🔴|⚠️|❌/u.test(line)) {
        out.push(line);
        continue;
      }
      dropping = true;
      continue;
    }
    if (dropping) continue;
    out.push(line);
  }
  return out.join("\n");
}

/**
 * الضغط الأساسي. `level`:
 *   safe   — مسافات بس (نفس سلوك الزرار القديم)
 *   medium — + زخرفة وحشو مساحي
 *   ultra  — + حشو لغوي
 *
 * في كل المستويات: الجوهر (كود/روابط/مسارات/جداول) **محمي بالبنية**
 * مش بالحظ — بيتشال قبل الضغط وبيترجع بعده.
 */
export function compressText(raw, level = "safe") {
  if (!LEVELS.includes(level)) throw new Error("مستوى غير معروف: " + level);
  const { text, slots } = protect(raw);
  let out = text;
  out = stripWhitespace(out);
  if (level !== "safe") out = stripDecoration(out);
  if (level === "ultra" || level === "max") out = stripFiller(out);
  if (level === "max") out = stripBlockquoteAside(out);
  out = out.replace(/\n{3,}/g, "\n\n");
  return restoreSlots(out, slots);
}

/**
 * فحص سلامة: هل الجوهر لسه موجود بعد الضغط؟
 * بيقارن **مجموعات** (مش ترتيب) الأرقام/الروابط/الكود/المسارات.
 * الغرض: نمسك أي قاعدة ضغط بتاكل معلومة **قبل** ما تتكتب على القرص.
 */
export function verifySubstance(before, after) {
  // 🔴 العناوين بتتقارن بعد **تطبيع المسافات** — لمّ مسافتين جوّه
  //    عنوان تغيير شكلي مش فقدان محتوى، والمقارنة الحرفية كانت
  //    بتبلّغ عنه كأنه ضياع (اتمسك بالاختبار). أي فرق تاني لسه بيتمسك.
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const grab = (t) => ({
    code: (t.match(/```[\s\S]*?```/g) || []).join(""),
    inline: (t.match(/`[^`\n]+`/g) || []).sort().join(""),
    links: (t.match(/https?:\/\/\S+/g) || []).sort().join(""),
    wiki: (t.match(/\[\[[^\]]+\]\]/g) || []).sort().join(""),
    nums: (t.match(/\d+(?:\.\d+)?/g) || []).sort().join(","),
    heads: (t.match(/^#{1,6}\s+.*$/gm) || []).map(norm).join(""),
    marks: (t.match(/[🔄🟡🟢⚠️✅📁🔴🔵⚫]/gu) || []).sort().join(""),
  });
  const a = grab(before);
  const b = grab(after);
  const lost = [];
  for (const k of Object.keys(a)) if (a[k] !== b[k]) lost.push(k);
  return { ok: lost.length === 0, lost };
}

// ─── عمليات على الملفات ──────────────────────────────────────────────────

export function originalPathFor(filePath) {
  const ext = path.extname(filePath);
  return filePath.slice(0, filePath.length - ext.length) + ".original" + ext;
}

/**
 * بيضغط ملف. `dryRun` بيحسب من غير ما يكتب — الداشبورد بيستخدمه
 * عشان يوري التوفير المتوقع لكل مستوى **قبل** ما تضغط.
 *
 * 🔴 النسخة الأصلية بتتاخد **أول مرة بس** ومبيتكتبش فوقها أبداً —
 *    فهي دايماً الأصل الحقيقي مهما اتكرر الضغط.
 * 🔴 لو فحص السلامة فشل، **مفيش كتابة** — بيرجّع الخطأ بدل ما يخرب.
 */
export function compressFile(filePath, level = "safe", { dryRun = false } = {}) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { path: filePath, exists: false };
  }
  const out = compressText(raw, level);
  const tokensBefore = estimateTokens(raw);
  const tokensAfter = estimateTokens(out);
  const check = verifySubstance(raw, out);

  const result = {
    path: filePath,
    exists: true,
    level,
    changed: out !== raw,
    bytesBefore: Buffer.byteLength(raw, "utf8"),
    bytesAfter: Buffer.byteLength(out, "utf8"),
    tokensBefore,
    tokensAfter,
    tokensSaved: tokensBefore - tokensAfter,
    substanceOk: check.ok,
    lost: check.lost,
  };

  if (dryRun || !result.changed) return result;
  if (!check.ok) {
    result.error = "فحص السلامة فشل — الجوهر اتأثر: " + check.lost.join(", ") + " (مفيش كتابة)";
    return result;
  }

  const orig = originalPathFor(filePath);
  if (!fs.existsSync(orig)) fs.writeFileSync(orig, raw, "utf8");
  fs.writeFileSync(filePath, out, "utf8");
  result.originalSaved = path.basename(orig);
  return result;
}

/** بيرجّع الملف من نسخته الأصلية — عكس كامل لأي ضغط اتعمل. */
export function restoreFile(filePath) {
  const orig = originalPathFor(filePath);
  if (!fs.existsSync(orig)) throw new Error("مفيش نسخة أصلية للملف ده: " + path.basename(orig));
  const raw = fs.readFileSync(orig, "utf8");
  fs.writeFileSync(filePath, raw, "utf8");
  return { path: filePath, restoredFrom: path.basename(orig), bytes: Buffer.byteLength(raw, "utf8") };
}

/** توقّع التوفير لكل المستويات — من غير أي كتابة. للداشبورد. */
export function projectLevels(filePaths) {
  const out = {};
  for (const level of LEVELS) {
    let before = 0;
    let after = 0;
    let files = 0;
    for (const f of filePaths) {
      const r = compressFile(f, level, { dryRun: true });
      if (!r.exists) continue;
      before += r.tokensBefore;
      after += r.tokensAfter;
      if (r.changed) files++;
    }
    out[level] = {
      tokensBefore: before,
      tokensAfter: after,
      tokensSaved: before - after,
      pctSaved: before ? Math.round(((before - after) / before) * 100) : 0,
      filesAffected: files,
    };
  }
  return out;
}
