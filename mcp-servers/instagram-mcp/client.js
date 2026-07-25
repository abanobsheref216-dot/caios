/**
 * CAIOS — طبقة الشبكة لـ Instagram
 *
 * كل الـ fetch في المشروع ده عايش هنا. `api.js` بيبني ويحلّل، وده بينفّذ.
 *
 * ─── ⚠️ التوكن مبيتطبعش أبداً ────────────────────────────────────────────
 * الـ access token بيمشي في الـ **query string** (كده Graph API شغال)،
 * يعني أي log للـ URL بيسرّب توكن كامل. والـ `console.error` بتاعنا
 * بيروح للـ stderr اللي Claude Desktop بيكتبه في ملف log على الديسك.
 *
 * فـ `redact()` بيتنادى على **كل** URL قبل أي طباعة أو رسالة خطأ.
 * ومفيش استثناء "ده debug بس" — الـ debug logs هي بالظبط اللي بتفضل
 * على الديسك وتتنسى.
 */

import { parseError, InstagramError } from "./api.js";

/** أقصى وقت لطلب واحد — Graph API عادةً أقل من ثانية */
const TIMEOUT_MS = 15000;

/** شيل التوكن من أي URL قبل ما يتكتب في أي مكان */
export function redact(url) {
  const s = String(url ?? "");
  return s.replace(/([?&]access_token=)[^&]*/gi, "$1***").replace(/([?&]input_token=)[^&]*/gi, "$1***");
}

/**
 * نفّذ طلب Graph API وارجع الـ JSON.
 *
 * ⚠️ **Graph API بيرجّع 200 مع `error` جوا الـ body أحياناً** (مش دايماً
 * بيستخدم كود HTTP). فبنفحص الـ body **قبل** ما نفحص `res.ok` — العكس
 * كان هيخلّي أخطاء حقيقية تعدّي كأنها نجحت.
 */
export async function graphFetch(url, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new InstagramError(
        "TIMEOUT",
        `الطلب عدّى ${timeoutMs / 1000} ثانية`,
        "اتأكد من النت، أو قلّل `limit`.",
      );
    }
    throw new InstagramError("NETWORK", `مقدرتش أوصل: ${err.message}`, redact(url));
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new InstagramError(
      "BAD_JSON",
      `الرد مش JSON (HTTP ${res.status})`,
      // 200 حرف كفاية تشوف لو ده صفحة login أو HTML خطأ
      text.slice(0, 200),
    );
  }

  // الـ body الأول — Meta بترجّع 200 مع error جواه أحياناً
  if (body?.error) throw parseError(body, res.status);
  if (!res.ok) throw parseError(body, res.status);

  return body;
}

/**
 * الإعدادات من البيئة.
 *
 * بيرجّع الحالة **كاملة حتى لو ناقصة** — عشان `instagram_status` تقدر
 * تقول "ناقصك ده" بدل ما ترمي. الـ tools اللي محتاجة توكن بترمي بنفسها
 * عن طريق `requireIdent` في `api.js`.
 */
export function readConfig(env = process.env) {
  const token = env.INSTAGRAM_ACCESS_TOKEN?.trim() || null;

  /**
   * ⚠️ **اسمين للمتغير ده، والاتنين مقبولين عن قصد.**
   *
   * خطة سيشن 09 كتبت `INSTAGRAM_ACCOUNT_ID`، و `.env.example` من سيشن 01
   * كتب `INSTAGRAM_BUSINESS_ACCOUNT_ID`. الاتنين اتكتبوا قبل ما الـ server
   * يتبني، ومحدش لاحظ الفرق.
   *
   * لو دعمنا واحد بس، أبانوب هيحط القيمة الصح في الاسم الغلط وهيشوف
   * "مفيش حساب" وهو حاطط الحساب — وهيدوّر في التوكن والصلاحيات قبل ما
   * يشك في اسم المتغير. الفشل الصامت ده أغلى بكتير من `||` هنا.
   */
  const accountId =
    env.INSTAGRAM_ACCOUNT_ID?.trim() || env.INSTAGRAM_BUSINESS_ACCOUNT_ID?.trim() || null;
  return {
    token,
    accountId,
    version: env.IG_API_VERSION?.trim() || undefined,
    configured: Boolean(token && accountId),
    // اللي ناقص بالاسم — الرسالة بتتبني منه مباشرة
    missing: [
      !token && "INSTAGRAM_ACCESS_TOKEN",
      !accountId && "INSTAGRAM_ACCOUNT_ID",
    ].filter(Boolean),
  };
}
