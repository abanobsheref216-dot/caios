/**
 * CAIOS — قراية البيانات العامة من غير توكن (fallback)
 *
 * ═══════════════════════════════════════════════════════════════════════
 * ⚠️  اقرا ده قبل ما تعتمد على الملف ده في أي حاجة
 * ═══════════════════════════════════════════════════════════════════════
 *
 * ده **مش** بديل للـ Graph API. ده أضعف من كده بكتير، وبيتكسر بانتظام.
 * أبانوب طلبه صراحةً كـ fallback، فاتبنى — بس اتبنى **موسوم** مش متخفي،
 * لأن الافتراض المستخفي هو الدَيْن (درس سيشن 07).
 *
 * ─── إيه اللي بيقدر يجيبه فعلاً ─────────────────────────────────────────
 * صفحة البروفايل العامة فيها `<meta property="og:*">` — وده كل حاجة.
 * يعني: اسم، صورة، ووصف فيه أرقام المتابعين **أحياناً**. وخلاص.
 *
 * ─── إيه اللي **مش** بيقدر يجيبه ────────────────────────────────────────
 * المنشورات، الإحصائيات، التعليقات، المنشنز. كل دي ورا JSON متضمَّن
 * إنستجرام بيقفله ورا تسجيل دخول وبيغيّر شكله من غير إعلان. أي محاولة
 * لاستخراجها معناها إعادة كتابة الـ parser كل كام أسبوع، وطلبات متكررة
 * من نفس الـ IP — وده بالظبط اللي بيخلّي إنستجرام يبدأ يرجّع challenge.
 *
 * فالـ tools التانية **مبتستخدمش** الـ fallback ده. `get_posts` و
 * `get_analytics` و `get_comments` بيرموا برسالة واضحة إن التوكن مطلوب،
 * بدل ما يرجّعوا حاجة نص مليانة ويسيبوا الـ AI يبني عليها.
 *
 * ─── ⚠️ المخاطرة اللي أبانوب لازم يعرفها ────────────────────────────────
 * الاستخدام الآلي للواجهة العامة **مخالف لشروط إنستجرام**. طلب واحد
 * كل فترة من IP بيتي غالباً مش هيعمل حاجة، بس القرار قرار أبانوب —
 * فالـ fallback **مقفول افتراضياً** ومحتاج `IG_ALLOW_PUBLIC=1` عشان
 * يشتغل. مفيش حاجة بتحصل من ورا ضهره.
 *
 * ═══════════════════════════════════════════════════════════════════════
 */

import { decodeEntities } from "@caios/shared";
import { InstagramError } from "./api.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

/** هل الـ fallback مسموح؟ opt-in صريح مش افتراضي */
export function isPublicAllowed(env = process.env) {
  return env.IG_ALLOW_PUBLIC === "1" || env.IG_ALLOW_PUBLIC === "true";
}

/**
 * استخرج meta tag واحد.
 *
 * ⚠️ الترتيب بين `property` و `content` **مش مضمون** في الـ HTML —
 * فيه صفحات بتكتب `content` الأول. الـ regex بيغطي الاتجاهين، وده
 * بالظبط نوع الحاجة اللي fixture مكتوب من الذاكرة بيفوّتها.
 */
export function extractMeta(html, prop) {
  const s = String(html ?? "");
  const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${esc}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${esc}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) return decodeEntities(m[1]).trim() || null;
  }
  return null;
}

/**
 * اقرا الأرقام من وصف الـ og.
 *
 * الشكل المتوقع: `1,234 Followers, 567 Following, 89 Posts - ...`
 *
 * ⚠️ **الفاصلة فاصل آلاف مش فاصل حقول** — `1,234 Followers`. لو قسمنا
 * على `,` هنطلّع `1` متابع. بنمسك كل رقم بكلمته المفتاحية بدل ما نقسّم.
 *
 * ⚠️ **والصفحة بترجع بلغة الـ IP.** وصف عربي مفهوش كلمة `Followers`
 * هيرجّع `null` لكل حاجة — وده **الرد الصح**: معرفناش، مش صفر.
 */
export function parsePublicCounts(description) {
  const s = String(description ?? "");
  const grab = (words) => {
    const re = new RegExp(`([\\d.,]+(?:\\s*[KMB])?)\\s*(?:${words})`, "i");
    const m = s.match(re);
    return m ? parseCount(m[1]) : null;
  };
  return {
    followers: grab("followers|متابع"),
    following: grab("following|يتابع"),
    posts: grab("posts|منشور"),
  };
}

/** `1,234` → 1234 · `12.5K` → 12500 · `1.2M` → 1200000 */
export function parseCount(raw) {
  const s = String(raw ?? "").trim().replace(/,/g, "");
  const m = s.match(/^([\d.]+)\s*([KMB])?$/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[m[2]?.toLowerCase()] ?? 1;
  return Math.round(n * mult);
}

/** حلّل صفحة بروفايل عامة → نفس شكل `parseProfile` بس بحقول ناقصة */
export function parsePublicProfile(html, username) {
  const title = extractMeta(html, "og:title");
  const description = extractMeta(html, "og:description");
  const image = extractMeta(html, "og:image");

  // مفيش أي og؟ يبقى إحنا مش على صفحة بروفايل أصلاً — الأغلب صفحة login
  if (!title && !description) {
    throw new InstagramError(
      "PUBLIC_BLOCKED",
      "الصفحة رجعت من غير بيانات — الأغلب إنستجرام طلب تسجيل دخول",
      "ده الحد المتوقع للـ fallback. التوكن هو الحل الحقيقي.",
    );
  }

  const counts = parsePublicCounts(description);
  const nameMatch = title?.match(/^(.*?)\s*\(@([^)]+)\)/);

  return {
    id: null, // الـ ID الرقمي مش في الـ meta tags
    username: nameMatch?.[2] ?? username ?? null,
    name: nameMatch?.[1]?.trim() || title || null,
    biography: description ?? null,
    website: null,
    profilePicture: image ?? null,
    followers: counts.followers,
    following: counts.following,
    mediaCount: counts.posts,
    source: "public",
    // العلامة دي بتوصل للـ AI وبتتكتب في الـ note — نفس نمط DDG في سيشن 07
    confidence: "unverified",
  };
}

/**
 * هات صفحة بروفايل عامة.
 *
 * ⚠️ **بيرمي لو `IG_ALLOW_PUBLIC` مش متظبط.** ده الـ opt-in.
 */
export async function fetchPublicProfile(
  username,
  { fetchImpl = fetch, env = process.env, timeoutMs = 12000 } = {},
) {
  const u = String(username ?? "").trim().replace(/^@/, "");
  if (!u || !/^[\w.]{1,30}$/.test(u)) {
    throw new InstagramError("BAD_USERNAME", `اسم مستخدم مش صالح: ${username}`);
  }
  if (!isPublicAllowed(env)) {
    throw new InstagramError(
      "PUBLIC_DISABLED",
      "الـ fallback العام مقفول",
      "حط `IG_ALLOW_PUBLIC=1` في config/.env لو موافق على المخاطرة — " +
        "الاستخدام الآلي مخالف لشروط إنستجرام وبيتكسر بانتظام. " +
        "الطريقة المدعومة هي INSTAGRAM_ACCESS_TOKEN.",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(`https://www.instagram.com/${encodeURIComponent(u)}/`, {
      signal: controller.signal,
      headers: { "user-agent": UA, accept: "text/html", "accept-language": "en-US,en;q=0.9" },
    });
  } catch (err) {
    if (err?.name === "AbortError") throw new InstagramError("TIMEOUT", "الطلب اتأخر");
    throw new InstagramError("NETWORK", `مقدرتش أوصل: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) {
    throw new InstagramError("NOT_FOUND", `الحساب @${u} مش موجود أو مقفول`);
  }
  if (res.status === 429) {
    throw new InstagramError(
      "RATE_LIMITED",
      "إنستجرام رجّع 429",
      "ده بالظبط الخطر اللي التحذير بيتكلم عنه. بطّل الـ fallback واستخدم توكن.",
    );
  }
  if (!res.ok) {
    throw new InstagramError("HTTP_ERROR", `HTTP ${res.status} من إنستجرام`);
  }

  return parsePublicProfile(await res.text(), u);
}
