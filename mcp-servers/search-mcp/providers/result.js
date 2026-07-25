/**
 * CAIOS — شكل النتيجة الموحّد + أدوات الـ URL
 *
 * ─── ليه الملف ده اتفصل عن `providers/index.js` ─────────────────────────
 * كان كله في `index.js`. المشكلة اتكشفت وأنا بشغّل الاختبارات:
 *
 *   1. **دورة استيراد حقيقية.** `index.js` بيـimport كل provider، وكل
 *      provider بيـimport `makeResult` من `index.js`. ESM بيتحمّل الدورة
 *      دي من غير ما يشتكي — بس القيمة بتبقى `undefined` لو الترتيب اتغيّر،
 *      وده النوع اللي بيقع في الإنتاج بس.
 *
 *   2. **اقتران مش مبرر.** `search.js` عايز `canonicalUrl` بس — دالة نصية
 *      خالصة. وكان بيسحب معاها كل الـ providers، ومعاهم `@caios/shared`،
 *      ومعاها كل شجرة الاعتماديات. النتيجة إن اختبار منطق الـ dedupe بقى
 *      مستحيل من الـ sandbox رغم إنه مبيلمسش شبكة ولا ملفات.
 *
 * القاعدة: **الأدوات الخالصة تعيش في أخفّ ملف ممكن.** أي حاجة بتـimport
 * حاجة تانية بتورّث قيودها لكل اللي بيستخدمها.
 */

/**
 * وحّد شكل الـ URL عشان المقارنة.
 *
 * ليه ده محتاج شغل: نفس الصفحة بترجع من مصدرين بأشكال مختلفة —
 * `https://example.com/a`, `http://www.example.com/a/`,
 * `https://example.com/a?utm_source=x#intro`. لو قارناها نصياً هتعدّ
 * أربع نتايج مختلفة، والمستخدم هيشوف نفس اللينك 4 مرات.
 *
 * بنشيل: البروتوكول، الـ www، الـ fragment، الـ slash الأخير، وباراميترات
 * التتبّع. **مبنشيلش باقي الـ query params** — `?id=5` و `?id=6` صفحتين
 * مختلفتين فعلاً، ولو شيلناهم هنبلع نتايج حقيقية.
 */
const TRACKING_PARAMS =
  /^(utm_|fbclid$|gclid$|msclkid$|ref$|ref_src$|mc_[ce]id$|_ga$|igshid$|si$)/i;

export function canonicalUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    u.hash = "";
    u.protocol = "https:";
    u.hostname = u.hostname.replace(/^www\./i, "").toLowerCase();
    for (const k of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
    }
    u.searchParams.sort(); // ?a=1&b=2 و ?b=2&a=1 نفس الصفحة
    return u.toString().replace(/\/$/, "").replace(/^https:\/\//, "");
  } catch {
    return s.toLowerCase(); // مش URL صالح — قارن نصياً
  }
}

export function hostOf(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
}

/**
 * شكل موحّد لأي نتيجة، مهما كان مصدرها.
 *
 * الحقول الاختيارية (`date`, `source`) بترجع `null` مش `undefined` —
 * عشان `JSON.stringify` ميشيلهاش، والـ AI يشوف إن الحقل موجود وفاضي
 * بدل ما يفتكر إن الـ provider نسيه.
 */
export function makeResult({ title, url, snippet, date, source, provider, rank }) {
  return {
    title: String(title ?? "").trim() || "(بدون عنوان)",
    url: String(url ?? "").trim(),
    snippet: String(snippet ?? "").trim(),
    date: date ?? null,
    source: source ?? hostOf(url),
    provider,
    rank: rank ?? null,
  };
}
