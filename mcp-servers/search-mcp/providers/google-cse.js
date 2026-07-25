/**
 * Provider: Google Custom Search API (CSE)
 *
 * ده اللي خطة سيشن 07 كانت مكتوبة عليه. بنبنيه، بس **مش كشرط للتشغيل**.
 *
 * ─── حدود لازم تعرفها قبل ما تعتمد عليه ─────────────────────────────────
 * 1. **100 بحث/يوم مجاناً** وبعدين $5 لكل 1000. الحد ده يومي مش شهري —
 *    يعني سكربت فيه loop غلط ممكن يحرق اليوم كله في دقيقة.
 * 2. **10 نتايج كحد أقصى لكل نداء.** `num` فوق 10 بيرجّع 400، مش بيتقص.
 *    بنـclamp هنا عشان الغلطة دي متوصلش للـ API أصلاً.
 * 3. **مفيش endpoint أخبار.** جوجل شال Google News من الـ CSE. أقرب حاجة
 *    هي `sort=date` — ودي بترتّب بالتاريخ، مش بتفلتر لمصادر أخبار.
 * 4. الـ CSE بيدوّر في **المواقع اللي انت حددتها** بس افتراضياً. عشان يدوّر
 *    في الويب كله لازم تفعّل "Search the entire web" في cse.google.com،
 *    وده أكتر حاجة بتتنسي وبتخلي النتايج تبان "ناقصة" من غير سبب واضح.
 */

import { makeResult } from "./result.js"; // مش من index.js — بيعمل دورة

export const id = "google-cse";
export const name = "Google Custom Search";
export const requiredEnv = ["GOOGLE_API_KEY", "GOOGLE_SEARCH_ENGINE_ID"];
export const confidence = "documented";

export function isConfigured(env = process.env) {
  return Boolean(env.GOOGLE_API_KEY && env.GOOGLE_SEARCH_ENGINE_ID);
}

const MAX_NUM = 10;

export function buildRequest(query, opts = {}) {
  const env = opts.env ?? process.env;

  const params = new URLSearchParams({
    key: env.GOOGLE_API_KEY,
    cx: env.GOOGLE_SEARCH_ENGINE_ID,
    q: String(query ?? "").trim(),
    num: String(Math.min(Math.max(opts.limit ?? 10, 1), MAX_NUM)), // ← clamp، شوف الملاحظة فوق
  });

  // dateRestrict بصيغة d1 / w1 / m1 / y1
  if (opts.freshness) params.set("dateRestrict", `${opts.freshness}1`);
  if (opts.region) params.set("gl", String(opts.region).slice(0, 2).toLowerCase());
  if (opts.safe !== false) params.set("safe", "active");
  // "أخبار" عند جوجل = ترتيب بالتاريخ. مش نفس حاجة، وبنقولها للمستخدم.
  if (opts.kind === "news") params.set("sort", "date");

  return {
    url: `https://www.googleapis.com/customsearch/v1?${params}`,
    headers: { Accept: "application/json" },
  };
}

export function parse(body, { limit = 10 } = {}) {
  const data = typeof body === "string" ? JSON.parse(body) : body;

  /**
   * جوجل بيرجّع الأخطاء في `error` مع status 4xx — بس الرسالة الافتراضية
   * ("Request contains an invalid argument") مبتقولش إيه الغلط. أشهر
   * سببين بالفرق كبير في العلاج، فبنترجمهم لرسالة مفيدة.
   */
  if (data?.error) {
    const reason = data.error.errors?.[0]?.reason ?? "";
    const extra =
      reason === "dailyLimitExceeded"
        ? " — خلّصت الـ 100 بحث المجانية النهاردة. جرّب بكرة أو استخدم Brave."
        : reason === "keyInvalid"
          ? " — الـ GOOGLE_API_KEY غلط أو متلغي."
          : /invalid.*cx|invalid argument/i.test(data.error.message)
            ? " — على الأغلب GOOGLE_SEARCH_ENGINE_ID غلط."
            : "";
    throw new Error(`Google رفض الطلب: ${data.error.message}${extra}`);
  }

  const items = data?.items ?? [];

  return items.slice(0, limit).map((r, i) =>
    makeResult({
      title: r.title,
      url: r.link,
      snippet: r.snippet ?? "",
      // التاريخ مش في حقل ثابت — جوجل بيحطه في الـ pagemap لو الصفحة نشرته
      date: extractDate(r),
      source: r.displayLink ?? null,
      provider: id,
      rank: i + 1,
    }),
  );
}

/**
 * جوجل مبيرجّعش تاريخ نشر في حقل من الدرجة الأولى. بيبقى مدفون في
 * الـ pagemap لو الصفحة كاتبة metadata — وبأسماء مختلفة حسب الـ schema
 * اللي الموقع مستخدمه. بنجرّب المعروفين بالترتيب.
 */
function extractDate(item) {
  const pm = item.pagemap ?? {};
  const candidates = [
    pm.metatags?.[0]?.["article:published_time"],
    pm.metatags?.[0]?.["og:updated_time"],
    pm.newsarticle?.[0]?.datepublished,
    pm.article?.[0]?.datepublished,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && /^\d{4}-\d{2}-\d{2}/.test(c)) return c.slice(0, 10);
  }
  return null;
}

export const news = {
  supported: false,
  fallbackNote:
    "Google CSE مفيهوش بحث أخبار — دي نتايج ويب **مرتّبة بالتاريخ** (sort=date)، " +
    "مش مفلترة لمصادر أخبار. للأخبار الحقيقية استخدم Brave.",
};
