/**
 * CAIOS — قراية صفحة ويب وتحويلها لنص
 *
 * ده المؤجَّل الوحيد من سيشن 07 اللي اتأجّل **عن قصد** لهنا: البحث بيدي
 * عناوين و snippets، والـ snippet بتاع 160 حرف مبيكفّيش تكتب منه تقرير.
 * من غير `fetch_page` الـ workflow كله بيبقى "الـ AI بيلخّص عناوين".
 *
 * ─── ليه مفيش مكتبة استخراج ─────────────────────────────────────────────
 * الإغراء كان `cheerio` + `@mozilla/readability`. رفضناه لسببين:
 *
 * 1. **صفر اعتماديات جديدة** — نفس المبدأ اللي خلّى الـ cache في سيشن 07
 *    عبارة عن `Map` بدل مكتبة. الاستخراج هنا regex-based وبيغطي 90% من
 *    الصفحات، والـ 10% الباقية بتبان **صراحةً** في `quality` بدل ما
 *    تعدّي كأنها نجحت.
 * 2. `readability` محتاج DOM كامل (`jsdom`) — ده ~40MB اعتماديات عشان
 *    نقرا مقالة.
 *
 * ⚠️ **الحد المعروف:** الصفحات اللي محتواها بيتبني بـ JavaScript بترجع
 * شبه فاضية. الـ tool بتقول ده في `quality: "empty"` بدل ما تسيب الـ AI
 * يفتكر إن المقالة فاضية فعلاً. (نفس درس سيشن 07: الافتراض **الموسوم**
 * مش دَيْن — المستخفي هو الدَيْن.)
 */

import { decodeEntities } from "@caios/shared";

export class FetchError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.name = "FetchError";
    this.code = code;
    this.hint = hint;
  }
}

/** أقصى حجم بننزّله — مقالة عادية أقل من 500KB بكتير */
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * ⚠️ **مش كل URL آمن نجيبه.**
 *
 * الـ URL هنا جاي من الـ AI، والـ AI بياخده من نتايج بحث — يعني من الويب.
 * من غير الفلتر ده، صفحة معادية تقدر تخلّي الـ server يطلب
 * `http://127.0.0.1:11434` أو `http://169.254.169.254` (endpoint الـ
 * metadata بتاع الـ cloud) ويرجّع الرد للـ AI. ده SSRF كلاسيكي.
 *
 * الـ server ده شغال على جهاز أبانوب مش على سحابة، بس القاعدة واحدة:
 * الحاجة اللي بتاخد URL من مصدر مش موثوق مبتوصلش للشبكة الداخلية.
 */
const BLOCKED_HOSTS = /^(localhost|.*\.local|.*\.internal)$/i;
const BLOCKED_IP =
  /^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/;

export function assertSafeUrl(input) {
  let u;
  try {
    u = new URL(String(input));
  } catch {
    throw new FetchError("BAD_URL", `URL مش صالح: ${input}`, "لازم يبدأ بـ https:// أو http://");
  }

  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new FetchError(
      "BAD_PROTOCOL",
      `البروتوكول ${u.protocol} مش مسموح`,
      "http و https بس.",
    );
  }

  const host = u.hostname.toLowerCase();
  if (BLOCKED_HOSTS.test(host) || BLOCKED_IP.test(host)) {
    throw new FetchError(
      "BLOCKED_HOST",
      `العنوان الداخلي ده محجوب: ${host}`,
      "الـ tool دي للصفحات العامة بس.",
    );
  }

  return u;
}

/**
 * HTML → نص.
 *
 * الترتيب مهم: بنشيل `<script>` و `<style>` **بمحتواهم** الأول، وبعدين
 * بنشيل الوسوم الباقية. لو عكسنا، جافاسكريبت الصفحة كلها كانت هتبقى
 * جزء من "النص".
 */
export function htmlToText(html) {
  let s = String(html ?? "");

  // 1) العناصر اللي محتواها مش محتوى — بمحتواها
  s = s.replace(
    /<(script|style|noscript|template|svg|iframe|form)\b[^>]*>[\s\S]*?<\/\1>/gi,
    " ",
  );
  s = s.replace(/<!--[\s\S]*?-->/g, " ");

  // 2) القوائم والـ nav — بنشيلهم عشان "الرئيسية · من نحن · اتصل بنا"
  //    مبتضيفش معنى وبتاكل نص التقرير
  s = s.replace(/<(nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

  // 3) الوسوم اللي بتفصل فقرات → أسطر (قبل ما نشيل الوسوم)
  s = s.replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote)>/gi, "\n\n");
  s = s.replace(/<(br|hr)\s*\/?>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n- ");

  // 4) الباقي
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);

  // 5) تنضيف المسافات — سطرين فاضيين كحد أقصى
  return s
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** العنوان من `<title>` أو أول `<h1>` */
export function extractTitle(html) {
  const t =
    /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ??
    /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ??
    "";
  return decodeEntities(t.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() || null;
}

/** وصف الصفحة من الـ meta tags */
export function extractDescription(html) {
  const patterns = [
    /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']*)["']/i,
    /<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i,
  ];
  for (const p of patterns) {
    const m = p.exec(html);
    if (m?.[1]) return decodeEntities(m[1]).replace(/\s+/g, " ").trim() || null;
  }
  return null;
}

/**
 * جرّب تلاقي جسم المقالة بدل الصفحة كلها.
 *
 * ⚠️ **بنرجع للصفحة كلها لو الجزء المستخرج طلع أقصر بكتير.** بعض المواقع
 * بتحط `<article>` حوالين الـ teaser والمقالة الحقيقية بره — لو أخدنا
 * `<article>` أعمى هنرجّع سطرين ونقول للـ AI "دي المقالة".
 */
export function extractMainText(html) {
  const full = htmlToText(html);

  const candidates = [
    /<article\b[^>]*>([\s\S]*?)<\/article>/i,
    /<main\b[^>]*>([\s\S]*?)<\/main>/i,
    /<div\b[^>]*(?:id|class)=["'][^"']*(?:article|post-content|entry-content|content-body)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
  ];

  let best = "";
  for (const re of candidates) {
    const m = re.exec(html);
    if (!m) continue;
    const text = htmlToText(m[1]);
    if (text.length > best.length) best = text;
  }

  // 40% عتبة تجريبية: لو المستخرَج أقل من ده، الأغلب إننا مسكنا حاوية غلط
  const useMain = best.length >= Math.max(400, full.length * 0.4);

  return {
    text: useMain ? best : full,
    extractedFrom: useMain ? "article" : "body",
    fullLength: full.length,
  };
}

/**
 * جودة الاستخراج — إشارة للـ AI مش للـ log.
 *
 * `empty` معناها الأغلب صفحة JavaScript. `thin` معناها فيه نص بس مش
 * كفاية لتقرير. الـ AI بيقرا ده ويقرر يستشهد بالصفحة ولا يعدّيها.
 */
export function assessQuality(text) {
  const n = text.length;
  if (n < 200) return "empty";
  if (n < 800) return "thin";
  return "ok";
}

/**
 * نزّل صفحة وحوّلها لنص.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {number} [opts.timeout=20000]
 * @param {number} [opts.maxChars=12000] - قص النص. transcript فيديو ساعة
 *   علّمنا إن رمي 60k حرف في الـ context مرة واحدة بياكل الـ window.
 * @param {Function} [opts.fetchImpl] - للاختبار من غير شبكة
 */
export async function fetchPage(url, { timeout = 20000, maxChars = 12000, fetchImpl = fetch } = {}) {
  const u = assertSafeUrl(url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let res;
  try {
    res = await fetchImpl(u.href, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        // بعض المواقع بترجّع 403 للـ user-agent الافتراضي بتاع Node
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "ar,en;q=0.8",
      },
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new FetchError("TIMEOUT", `الصفحة خدت أكتر من ${timeout / 1000} ثانية`);
    }
    throw new FetchError("NETWORK", `مقدرتش أوصل للصفحة: ${err?.message ?? err}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new FetchError(
      "HTTP_ERROR",
      `الصفحة ردّت ${res.status}`,
      res.status === 403 || res.status === 429
        ? "الموقع بيحجب القراية الآلية — جرّب مصدر تاني من نتايج البحث."
        : undefined,
    );
  }

  const ctype = res.headers?.get?.("content-type") ?? "";
  if (ctype && !/text\/html|text\/plain|application\/xhtml/i.test(ctype)) {
    throw new FetchError(
      "NOT_HTML",
      `نوع المحتوى مش صفحة: ${ctype.split(";")[0]}`,
      /pdf/i.test(ctype) ? "الـ PDF مش مدعوم لسه — افتحه انت وانسخ اللي يهمك." : undefined,
    );
  }

  const html = await res.text();
  if (html.length > MAX_BYTES) {
    throw new FetchError("TOO_LARGE", `الصفحة أكبر من ${MAX_BYTES / 1024 / 1024}MB`);
  }

  const { text, extractedFrom, fullLength } = extractMainText(html);
  const truncated = text.length > maxChars;

  return {
    url: res.url || u.href,
    // ⚠️ نفس `res.url` مش `u.href` — لو في redirect، الـ AI لازم يعرف
    //    فين وصل فعلاً عشان الاستشهاد يبقى على المصدر الحقيقي
    redirected: Boolean(res.url && res.url !== u.href),
    title: extractTitle(html),
    description: extractDescription(html),
    text: truncated ? text.slice(0, maxChars) : text,
    chars: text.length,
    truncated,
    extractedFrom,
    fullLength,
    quality: assessQuality(text),
  };
}
