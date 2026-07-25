/**
 * Provider: DuckDuckGo (HTML) — من غير أي مفتاح
 *
 * ─── ليه ده موجود أصلاً ──────────────────────────────────────────────────
 * الخطة الأصلية لسيشن 07 كانت Google CSE بس. المشكلة إن ده معناه إن
 * الـ server **مبيشتغلش خالص** لحد ما أبانوب يفتح Cloud Console ويعمل
 * project ويفعّل API ويعمل مفتاح ويعمل search engine ويجيب الـ ID — 7 خطوات
 * يدوية قبل أول نتيجة بحث.
 *
 * الـ provider ده بيخلي الـ server شغال من أول `npm install`، والمفاتيح
 * تبقى **ترقية** مش **شرط**.
 *
 * ─── ⚠️ ولا مرة تثق في الـ parser ده زي ما بتثق في الـ JSON ──────────────
 * ده scraping لـ HTML مفيش وراه أي عقد. DuckDuckGo ممكن يغيّر أسماء
 * الـ classes النهاردة من غير ما يقول لحد، والـ parser هيرجّع صفر نتايج
 * **من غير ما يرمي error** — وده أسوأ شكل للفشل: بحث "مفيهوش نتايج"
 * مبيفرقش عن بحث الـ parser اتكسر فيه.
 *
 * علشان كده `parse` بترمي `MarkupChangedError` لما تلاقي HTML فيه
 * علامات نتايج بس مش عارفة تطلّعها — بدل ما ترجّع `[]` بالسكوت.
 */

import { decodeEntities } from "@caios/shared";
// ⚠️ من `result.js` مباشرة مش من `index.js` — الاستيراد من الـ index
// بيعمل دورة (index → duckduckgo → index) وبيخلي makeResult undefined
// حسب ترتيب التحميل.
import { makeResult } from "./result.js";

export const id = "duckduckgo";
export const name = "DuckDuckGo (HTML)";
export const requiredEnv = [];
/**
 * ⚠️ "unverified" مش تواضع — ده تصنيف دقيق.
 * الـ fixture اللي الاختبارات ماشية عليه مكتوب من الذاكرة، مش متنزّل من
 * صفحة حقيقية (الـ sandbox محجوب). شغّل `capture-fixtures.js` من ويندوز
 * وبعدين غيّر ده لـ "verified".
 */
export const confidence = "unverified";

/** مفيش مفاتيح — فهو متاح دايماً. ده اللي بيخليه الـ fallback الآمن. */
export function isConfigured() {
  return true;
}

export class MarkupChangedError extends Error {
  constructor(message, sample) {
    super(message);
    this.name = "MarkupChangedError";
    this.code = "MARKUP_CHANGED";
    this.sample = sample;
    this.hint =
      "الـ HTML بتاع DuckDuckGo اتغيّر على الأغلب. شغّل " +
      "`node capture-fixtures.js` من ويندوز عشان تجيب الشكل الجديد، " +
      "أو حط BRAVE_API_KEY في config/.env واستخدم provider ليه عقد ثابت.";
  }
}

/**
 * @param {string} query
 * @param {{ freshness?: "d"|"w"|"m"|"y", region?: string, safe?: boolean }} opts
 */
export function buildRequest(query, opts = {}) {
  const params = new URLSearchParams({ q: String(query ?? "").trim() });

  // df = date filter. القيم: d (يوم) w (أسبوع) m (شهر) y (سنة)
  if (opts.freshness) params.set("df", opts.freshness);
  if (opts.region) params.set("kl", opts.region); // مثال: eg-ar, us-en
  params.set("kp", opts.safe === false ? "-2" : "1"); // safe search

  return {
    url: `https://html.duckduckgo.com/html/?${params}`,
    headers: {
      // من غير User-Agent شبه المتصفح، DuckDuckGo بيرجّع صفحة تانية خالص
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept-Language": opts.acceptLanguage || "ar,en;q=0.8",
    },
  };
}

// ─── الـ parser ──────────────────────────────────────────────────────────

/** شيل أي tags وفكّ الـ entities — الـ snippets بترجع فيها <b> حوالين الكلمات */
function toText(html) {
  return decodeEntities(
    String(html ?? "")
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " "),
  ).trim();
}

/**
 * DuckDuckGo **مبيديش الـ URL الحقيقي مباشرة** — بيلفّه في redirect:
 *   //duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&rut=...
 *
 * لو سبناه كده، كل نتيجة هتبقى لينك لـ duckduckgo.com — يعني الـ dedupe
 * هيشوف كل النتايج نفس الـ host، و `save_search_results` هتحفظ لينكات
 * مبتودّيش أي حتة. لازم نفك الـ uddg.
 *
 * ساعات بيرجّع الـ URL مباشرة (نتايج معينة) — فالدالة بتتعامل مع الاتنين.
 */
export function unwrapUrl(href) {
  let s = decodeEntities(String(href ?? "").trim());
  if (!s) return "";
  if (s.startsWith("//")) s = "https:" + s;

  try {
    const u = new URL(s, "https://duckduckgo.com");
    const uddg = u.searchParams.get("uddg");
    if (uddg) return uddg; // URLSearchParams بيفك الـ encoding لوحده
    if (/duckduckgo\.com$/i.test(u.hostname) && u.pathname.startsWith("/y.js")) {
      return ""; // إعلان — مالوش وجهة حقيقية
    }
    return u.toString();
  } catch {
    return "";
  }
}

/**
 * @param {string} html
 * @param {{ limit?: number }} opts
 * @returns {import("./index.js").SearchResult[]}
 */
export function parse(html, { limit = 10 } = {}) {
  const src = String(html ?? "");

  // بنقسّم على بداية كل نتيجة بدل ما نحاول نعمل regex واحد لكتلة كاملة —
  // الـ regex الكبير بيقع أول ما يتغيّر ترتيب attribute واحد جوا الكتلة.
  const blocks = src.split(/<div[^>]*class="[^"]*\bresult\b[^"]*"/i).slice(1);

  const out = [];
  let skippedAds = 0;

  for (const block of blocks) {
    if (out.length >= limit) break;

    // الإعلانات جوا نفس الـ container — بنعرفها من الـ class أو من y.js
    if (/\bresult--ad\b|\bresults--ad\b/i.test(block.slice(0, 200))) {
      skippedAds++;
      continue;
    }

    const linkMatch = block.match(
      /<a\b[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
    ) ||
    // ترتيب الـ attributes مش مضمون — نجرّب href الأول كمان
    block.match(
      /<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
    );

    if (!linkMatch) continue;

    const url = unwrapUrl(linkMatch[1]);
    if (!url) {
      skippedAds++;
      continue;
    }

    const snippetMatch = block.match(
      /class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
    );

    out.push(
      makeResult({
        title: toText(linkMatch[2]),
        url,
        snippet: snippetMatch ? toText(snippetMatch[1]) : "",
        provider: id,
        rank: out.length + 1,
      }),
    );
  }

  /**
   * ─── الفشل الصامت هو العدو ─────────────────────────────────────────────
   * لو الصفحة **فيها علامات نتايج** (كلمة result__ ظاهرة) وطلعنا صفر،
   * يبقى الـ markup اتغيّر — مش يبقى مفيش نتايج. الفرق بين الحالتين هو
   * الفرق بين "دوّر بكلمة تانية" و "الكود بايظ"، والـ AI مش هيعرف يفرّق
   * لو رجّعنا `[]` في الحالتين.
   */
  if (!out.length && /result__a|result__snippet/i.test(src)) {
    throw new MarkupChangedError(
      "لقيت علامات نتايج في الـ HTML بس مقدرتش أطلّع ولا نتيجة — " +
        "الـ markup اتغيّر على الأغلب.",
      src.slice(0, 400),
    );
  }

  return out;
}

/**
 * ⚠️ DuckDuckGo مفيهوش endpoint أخبار منفصل في نسخة الـ HTML.
 * بنعمل أقرب حاجة: بحث عادي بفلتر تاريخ ضيّق. النتيجة **مش** مصادر أخبار
 * متحققة زي Brave/Google — دي صفحات ويب اتنشرت مؤخراً وبس.
 *
 * بنرجّع العلم ده مع النتايج بدل ما ندّعي إنها أخبار.
 */
export const news = {
  supported: false,
  fallbackNote:
    "DuckDuckGo مفيهوش بحث أخبار منفصل — دي نتايج ويب عادية متفلترة بالتاريخ " +
    "(آخر أسبوع). للأخبار الحقيقية حط BRAVE_API_KEY أو GOOGLE_API_KEY.",
};
