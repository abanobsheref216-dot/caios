/**
 * CAIOS — طبقة الشبكة لـ LinkedIn
 *
 * كل الـ fetch في الـ server ده عايش هنا. `api.js` بيبني ويحلّل، وده بينفّذ.
 *
 * ═══════════════════════════════════════════════════════════════════════
 * ⚠️ التسريب هنا في **الهيدرز** مش في الـ URL — عكس سيشن 09
 * ═══════════════════════════════════════════════════════════════════════
 *
 * سيشن 09 كتب `redact(url)` لأن Graph API بيحط التوكن في الـ query
 * string. الدرس اللي اتكتب ساعتها كان «التوكن بيمشي في الـ URL، يعني كل
 * log تسريب».
 *
 * **الدرس ده صح — وبينفع في المكان الغلط هنا.** LinkedIn بيحط التوكن في
 * هيدر `Authorization`، فالـ URL نضيف تماماً و `redact(url)` مش هتلاقي
 * حاجة تمسحها. لو نقلنا الحماية زي ما هي، هتعدّي كل الاختبارات وهي
 * **مش بتحمي حاجة**، والتوكن هيتطبع أول مرة حد يعمل debug للطلب.
 *
 * ده بالظبط نمط «المعرفة مبتنتقلش لوحدها من ملف لملف» (سيشن 06) —
 * بس في شكله الأخبث: الحماية **اتنقلت**، والمكان اللي بتحميه هو اللي
 * اتغيّر من تحتها.
 *
 * فـ `redactHeaders()` هو المقابل الصح، و `redact(url)` اتساب موجود
 * برضه (الـ OAuth callback فعلاً بيحط `code` في الـ URL).
 */

import { parseError, LinkedInError } from "./api.js";

/** أقصى وقت لطلب واحد */
const TIMEOUT_MS = 15000;

/**
 * شيل أي سر من object الهيدرز قبل أي طباعة.
 * بيرجّع **نسخة** — الأصل مبيتلمسش عشان الطلب نفسه يفضل شغال.
 */
export function redactHeaders(headers = {}) {
  const out = {};
  const src =
    typeof headers?.entries === "function" ? Object.fromEntries(headers.entries()) : headers;

  for (const [k, v] of Object.entries(src ?? {})) {
    const key = k.toLowerCase();
    if (key === "authorization") {
      // بنسيب `Bearer` عشان تعرف إن الشكل صح — والباقي بيختفي
      out[k] = String(v).replace(/^(Bearer\s+).*/i, "$1***") || "***";
    } else if (key.includes("token") || key.includes("secret") || key === "cookie") {
      out[k] = "***";
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** شيل الأسرار من الـ URL — الـ OAuth callback بيحط `code` جواه */
export function redact(url) {
  return String(url ?? "")
    .replace(/([?&](?:access_token|code|client_secret|refresh_token)=)[^&]*/gi, "$1***");
}

/**
 * نفّذ طلب LinkedIn وارجع `{ body, headers, status }`.
 *
 * ⚠️ **بنرجّع الهيدرز كمان — ده مش زيادة.** `POST /rest/posts` بيرجّع
 * **201 بـ body فاضي** والـ URN بتاع المنشور في هيدر `x-restli-id`.
 * لو رجّعنا الـ body بس (زي `graphFetch` في سيشن 09)، كل نشرة ناجحة
 * هتبان كأنها رجّعت لا حاجة — والـ AI هيعيد المحاولة **وينشر مرتين**.
 */
export async function linkedinFetch(
  { url, method = "GET", headers = {}, body = null },
  { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetchImpl(url, {
      method,
      headers: { accept: "application/json", ...headers },
      body: body === null ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new LinkedInError(
        "TIMEOUT",
        `الطلب عدّى ${timeoutMs / 1000} ثانية`,
        "اتأكد من النت وجرّب تاني.",
      );
    }
    throw new LinkedInError("NETWORK", `مقدرتش أوصل: ${err.message}`, redact(url));
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let parsed;
  try {
    // 201 بـ body فاضي حالة **عادية ومتوقعة** هنا مش خطأ
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new LinkedInError(
      "BAD_JSON",
      `الرد مش JSON (HTTP ${res.status})`,
      text.slice(0, 200),
    );
  }

  if (!res.ok) throw parseError(parsed, res.status);

  return { body: parsed, headers: res.headers, status: res.status };
}

/**
 * الإعدادات من البيئة.
 *
 * بيرجّع الحالة **كاملة حتى لو ناقصة** — عشان `linkedin_status` تقدر
 * تقول «ناقصك ده» بدل ما ترمي.
 */
export function readConfig(env = process.env) {
  const token = env.LINKEDIN_ACCESS_TOKEN?.trim() || null;

  /**
   * ⚠️ **تلات أسماء مقبولة عن قصد — والتالت اتصاد في السيشن نفسها.**
   *
   * علاج سيشن 09 كان لاسمين (`INSTAGRAM_ACCOUNT_ID` مقابل
   * `INSTAGRAM_BUSINESS_ACCOUNT_ID`). هنا الوضع أسوأ: تلاتة.
   *
   *   - `LINKEDIN_PERSON_URN` ← اللي الكود ده بيكتبه
   *   - `LINKEDIN_PERSON_ID`  ← الشايع في الأدلة على النت
   *   - `LINKEDIN_PROFILE_ID` ← 🔴 **مكتوب في `.env.example` من سيشن 01**
   *
   * التالت ده اتكتب قبل ما الـ server يتبني بـ 10 سيشنز، ولو مدعمناهوش
   * كان أبانوب هيلاقي الاسم جاهز في الملف، يملاه صح، ويشوف «الـ URN
   * ناقص» وهو حاططه — ويدوّر في التوكن والصلاحيات قبل ما يشك في اسم
   * متغير.
   *
   * ده **نفس الفشل بالحرف** اللي سيشن 09 كتبت عنه درس كامل. الدرس
   * اتكتب، والباگ اتكرر — لأن المشكلة مش في المعرفة، في إن حد لازم
   * يفتح `.env.example` ويقارن. عشان كده فيه اختبار بيقارن دلوقتي.
   */
  const rawUrn =
    env.LINKEDIN_PERSON_URN?.trim() ||
    env.LINKEDIN_PERSON_ID?.trim() ||
    env.LINKEDIN_PROFILE_ID?.trim() ||
    null;

  // ولو حطّ الـ sub خام، بنصلّحه بدل ما نرميه — 403 غامض مش عقوبة عادلة
  const personUrn =
    rawUrn && !rawUrn.startsWith("urn:li:person:") ? `urn:li:person:${rawUrn}` : rawUrn;

  return {
    token,
    personUrn,
    // اتصلّح تلقائياً؟ الـ status بتقول ده عشان يتظبط في `.env`
    urnWasCoerced: Boolean(rawUrn && rawUrn !== personUrn),
    version: env.LINKEDIN_API_VERSION?.trim() || undefined,
    configured: Boolean(token && personUrn),
    missing: [!token && "LINKEDIN_ACCESS_TOKEN", !personUrn && "LINKEDIN_PERSON_URN"].filter(
      Boolean,
    ),
  };
}
