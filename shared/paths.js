/**
 * CAIOS shared — path safety
 *
 * كل MCP server بيكتب على الديسك محتاج نفس الحماية: يتأكد إن أي مسار جايله
 * من الـ AI فاضل جوا الـ root المسموح. نسخة واحدة هنا أأمن من نسخة في كل server.
 */

import path from "path";

// 0x00-0x1F هي الـ ASCII control characters (فيها NUL). بنبنيها بالكود
// مش بـ escape literal في النص، عشان نتجنب أي لبس في التمثيل.
const CONTROL_CHAR_RANGE = Array.from({ length: 32 }, (_, i) => String.fromCharCode(i)).join("");
const CONTROL_CHARS_RE = new RegExp(`[${CONTROL_CHAR_RANGE}]`);

const TRAILING_DOT_OR_SPACE_RE = /[. ]$/;
const ALL_DOTS_RE = /^\.+$/;

/**
 * بيعمل دالة safePath مربوطة بـ root معيّن.
 *
 * ليه closure مش دالة بتاخد root كل مرة؟ عشان كل server عنده root واحد ثابت،
 * والـ closure بيمنع إن حد ينسى يبعت الـ root فيقع على الـ default.
 *
 * الفخ الأمني المعروف (اتصاد في SESSION_02): `startsWith(root)` لوحدها مش كفاية —
 * "/vault-evil" بتبدأ بـ "/vault" حرفياً. لازم نتأكد إن اللي بعد الـ root
 * هو separator، أو إن المسار هو الـ root نفسه.
 *
 * فخ تاني (لقاه Codex في `npm run qa`): `path.resolve` بيحسب سلسلة نقط
 * زي "...." كاسم فولدر حرفي مش كـ ".." — فمهما اتكررت النقط، الناتج
 * بيفضل **جوه** الـ root فعلاً (مفيش escape حقيقي هنا). المشكلة الحقيقية
 * إن NUL وباقي control characters كانت بتعدّي لحد الـ output من غير رفض،
 * وده بيفتح باب لمشاكل NUL-byte truncation في أي كود تاني (شل، أداة C،
 * إلخ) بيقرا نفس المسار. وكمان ويندوز بيقص المسافات والنقط الزيادة من
 * آخر اسم الملف عند الفتح الفعلي — فملف اتعمل باسم فيه مسافة أو نقطة
 * زيادة ممكن يتفتح كملف تاني تماماً بعدين. الحل: رفض control characters
 * وأسماء أجزاء كلها نقط أو بتنتهي بمسافة/نقطة، **قبل** ما نرجع الناتج —
 * مش بس فحص الـ prefix.
 */
export function createSafePath(rootPath) {
  const root = path.resolve(rootPath);
  return function safePath(relative = "") {
    if (CONTROL_CHARS_RE.test(relative)) {
      throw new Error("Path traversal not allowed");
    }

    const full = path.resolve(root, relative);
    if (full !== root && !full.startsWith(root + path.sep)) {
      throw new Error("Path traversal not allowed");
    }

    const segments = full.slice(root.length).split(/[\\/]/).filter(Boolean);
    if (segments.some((s) => ALL_DOTS_RE.test(s) || TRAILING_DOT_OR_SPACE_RE.test(s))) {
      throw new Error("Path traversal not allowed");
    }

    return full;
  };
}

/** escape علامات الـ regex في نص جاي من المستخدم */
export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// zero-width chars اللي بنشيلهم من الأسماء — بنبنيهم بالكود مش بحروف
// حرفية في المصدر، عشان الملف يفضل نصي واضح في git.
const ZERO_WIDTH_RE = new RegExp(
  `[${[0x200b, 0x200c, 0x200d, 0xfeff].map((c) => String.fromCharCode(c)).join("")}]`,
  "g",
);

/**
 * حوّل أي نص لاسم ملف آمن على Windows و POSIX.
 *
 * Windows بيمنع < > : " / \ | ? * وكمان أسماء محجوزة (CON, PRN, AUX, NUL,
 * COM1-9, LPT1-9) — وعناوين اليوتيوب مليانة نقطتين وعلامات استفهام.
 * بنسيب الحروف العربية زي ما هي لأن الـ vault عربي.
 */
export function slugify(input, { maxLength = 80, fallback = "untitled" } = {}) {
  let s = String(input ?? "")
    .normalize("NFC")
    .replace(new RegExp(`[<>:"/\\\\|?*${CONTROL_CHAR_RANGE}]`, "g"), " ") // ممنوعة على Windows + control chars
    .replace(ZERO_WIDTH_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, ""); // Windows بيرفض ملف بينتهي بنقطة أو مسافة

  if (s.length > maxLength) s = s.slice(0, maxLength).trim().replace(/[. ]+$/, "");

  const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
  if (!s || RESERVED.test(s)) s = s ? `_${s}` : fallback;

  return s;
}

/** تاريخ بصيغة YYYY-MM-DD (تفضيل أبانوب في CLAUDE.md) */
export function isoDate(d = new Date()) {
  return new Date(d).toISOString().slice(0, 10);
}
