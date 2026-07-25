/**
 * CAIOS — طبقة LinkedIn API (خالصة، من غير شبكة)
 *
 * ─── نفس قرار سيشن 07 و 09، ولنفس السبب ──────────────────────────────────
 * الملف ده **مبيعملش fetch**. بيعرّف حاجتين بس لكل endpoint:
 *
 *     buildX(...)  → { url, method, headers, body }
 *     parseX(body) → شكل موحّد
 *
 * الـ fetch عايش في `client.js`. الـ sandbox محجوب عن `api.linkedin.com`
 * زي ما هو محجوب عن جوجل ويوتيوب وفيسبوك، ومن غير الفصل ده كل اختبار
 * كان هيحتاج mock للـ fetch العالمي — والـ mock بيختبر الـ mock مش الـ parser.
 *
 * ═══════════════════════════════════════════════════════════════════════
 * 🔴 اقرا ده قبل أي حاجة: LinkedIn **معكوس** عن إنستجرام
 * ═══════════════════════════════════════════════════════════════════════
 *
 * في إنستجرام: القراية سهلة والنشر معقد.
 * هنا العكس تماماً — **النشر هو الممكن الوحيد، والقراية مقفولة رسمياً.**
 *
 *   | العملية              | الحالة 2026                                  |
 *   |----------------------|----------------------------------------------|
 *   | بروفايلي (أساسي)     | ✅ `/v2/userinfo` بـ OpenID Connect           |
 *   | نشر بوست/مقال        | ✅ `/rest/posts` بـ `w_member_social`         |
 *   | قراية الـ feed        | 🔴 `r_member_social` **صلاحية مقفولة**        |
 *   | إحصائيات المنشورات   | 🔴 Community Management API — partner-gated   |
 *
 * `r_member_social` مش «محتاجة موافقة» — LinkedIn **مش بتستقبل طلبات
 * عليها** أصلاً. و Community Management API محتاج **كيان قانوني مسجّل**
 * (LLC / Corp)، مش متاح لمطور فرد مهما عمل.
 *
 * فمفيش `get_feed` ولا `get_analytics` في الـ server ده — **مش نسيان،
 * قرار.** tool بترجّع 403 للأبد أسوأ من tool مش موجودة، لأنها بتخلّي
 * الـ AI يفضل يحاول ويقول «فيه مشكلة في التوكن» وهو سليم.
 *
 * (درس سيشن 05 بالحرف — «اقرا حدود الـ API قبل ما تخطط عليه». خطة
 * سيشن 11 الأصلية كانت فيها `get_feed` و `get_analytics`، واتشالوا
 * **قبل** ما يتكتب سطر كود، مش بعد ما نبنيهم ونكتشف إنهم بيرجعوا 403.)
 */

/**
 * إصدار الـ API — LinkedIn بيطلّع إصدار **كل شهر** بصيغة `YYYYMM`
 * وبيدعم كل إصدار سنة على الأقل.
 *
 * ⚠️ **الهيدر ده إجباري.** من غيره الـ `/rest/*` بيرجّع 426
 * (Upgrade Required) — مش 400 ولا 401. الكود ده مش بديهي إنه معناه
 * «الهيدر ناقص»، فـ `parseError` بيترجمه صراحةً.
 */
export const DEFAULT_VERSION = "202606";

const REST_BASE = "https://api.linkedin.com/rest";
const V2_BASE = "https://api.linkedin.com/v2";

/**
 * الصلاحيات المطلوبة — **مصدر واحد.**
 *
 * ⚠️ درس سيشن 10 بالحرف: قايمة الصلاحيات كانت مكتوبة بالإيد في 3 أماكن
 * (`.env.example` و `index.js` و `dogfood.js`)، اتنين اتحدّثوا والتالت لأ،
 * وأبانوب كان هيعمل توكن ناقص صلاحيتين ويكتشف بعد الرحلة كلها.
 *
 * الحل مكانش «أحدّث التالتة» — كان **أشيلها**. أي ملف محتاج القايمة
 * بيستوردها من هنا. مصدر واحد، والنسخ بتختفي بدل ما تتزامن.
 */
export const ALL_SCOPES = ["openid", "profile", "email", "w_member_social"];

/**
 * الصلاحيات اللي **مش** هنطلبها ولو حد اقترحها — عشان محدش يضيّع رحلة
 * توكن كاملة عليها. القايمة دي بتتطبع في `resolve-urn.js` لما مفيش نتيجة.
 */
export const CLOSED_SCOPES = {
  r_member_social: "مقفولة تماماً — LinkedIn مش بتستقبل طلبات عليها",
  r_organization_social: "محتاج Community Management API (كيان قانوني مسجّل)",
  rw_organization_admin: "محتاج Community Management API (كيان قانوني مسجّل)",
  r_basicprofile: "قديمة — اتبدلت بـ openid + profile",
  r_liteprofile: "🔴 ملغية في 2026 — اتبدلت بـ openid + profile",
  r_emailaddress: "🔴 ملغية في 2026 — اتبدلت بـ email",
};

/** أقصى طول للنص في منشور — LinkedIn بيرفض اللي أطول بـ 422 */
export const MAX_COMMENTARY = 3000;

export class LinkedInError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.name = "LinkedInError";
    this.code = code;
    this.hint = hint;
  }
}

// ─── الهيدرز ─────────────────────────────────────────────────────────────

/**
 * ⚠️ **التوكن في الهيدر هنا، مش في الـ query string.**
 *
 * ده فرق جوهري عن Instagram وله نتيجة أمنية معكوسة:
 *
 *   - Graph API: التوكن في الـ URL → أي log للـ URL = تسريب.
 *     `redact()` بتاع سيشن 09 كان بيمسح الـ URL.
 *   - LinkedIn: التوكن في `Authorization` → الـ URL **نضيف**، بس أي
 *     طباعة للـ **هيدرز** (وده بالظبط اللي بيتعمل في debugging) = تسريب.
 *
 * يعني الحماية اللي اتكتبت في سيشن 09 **مش بتنفع هنا** — بتحمي المكان
 * الغلط. `redactHeaders()` في `client.js` هي المقابل الصح.
 *
 * (خامس مرة في المشروع إن المعرفة مبتنتقلش لوحدها — سيشن 06
 * `normalizeArabic` · 08 `decodeEntities` · 10 `expires_at: 0` ·
 * 10 قايمة الصلاحيات · ودلوقتي دي. النمط اتأكد.)
 */
export function buildHeaders(token, version = DEFAULT_VERSION, extra = {}) {
  if (!token) {
    throw new LinkedInError(
      "NO_TOKEN",
      "مفيش access token",
      "حط `LINKEDIN_ACCESS_TOKEN` في `config/.env` — شغّل `npm run li:resolve` عشان يقولك الناقص.",
    );
  }
  return {
    authorization: `Bearer ${token}`,
    "linkedin-version": String(version),
    "x-restli-protocol-version": "2.0.0",
    ...extra,
  };
}

// ─── البروفايل (OpenID Connect) ──────────────────────────────────────────

/**
 * `/v2/userinfo` — الطريقة الوحيدة الشغالة لقراية بروفايلك في 2026.
 *
 * ⚠️ ده **مش** `/v2/me`. الـ endpoint القديم بيحتاج `r_liteprofile`
 * وهي ملغية. لو شفت `r_liteprofile` في أي دليل، الدليل ده قبل 2026.
 *
 * ملحوظة: `/v2/userinfo` **مبياخدش** هيدر `LinkedIn-Version` — ده
 * endpoint بتاع OpenID مش بتاع الـ versioned REST. لو بعتّه مش هيكسر،
 * بس الفصل مقصود عشان يفضل واضح إن ده مسار تاني.
 */
export function buildUserInfoRequest({ token }) {
  return {
    url: `${V2_BASE}/userinfo`,
    method: "GET",
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
  };
}

/**
 * ⚠️ **`sub` هو الـ member ID، مش الـ URN.**
 *
 * نفس فخ سيشن 10 بالظبط (Page ID مقابل Account ID) في شكل جديد:
 * `sub` بيرجع حاجة زي `"AbC123dEf"` — و LinkedIn عايز
 * `"urn:li:person:AbC123dEf"` في حقل الـ `author`.
 *
 * ولو بعتّ الـ `sub` خام، الرد بيبقى **403 ACCESS_DENIED** — مش
 * «الصيغة غلط». يعني هتروح تدوّر في الصلاحيات والتوكن، والمشكلة إن
 * ناقص 15 حرف في أول السطر.
 *
 * عشان كده `personUrn` بيتحسب هنا مرة واحدة ومبيتكتبش بالإيد في أي مكان.
 */
export function parseUserInfo(body) {
  if (!body || typeof body !== "object") {
    throw new LinkedInError("BAD_RESPONSE", "رد `/v2/userinfo` مش object");
  }
  const sub = body.sub ?? null;
  if (!sub) {
    throw new LinkedInError(
      "BAD_RESPONSE",
      "الرد مفيهوش `sub`",
      "غالباً التوكن مالوش صلاحية `openid`. شغّل `npm run li:resolve`.",
    );
  }
  return {
    sub,
    personUrn: toPersonUrn(sub),
    name: body.name ?? null,
    givenName: body.given_name ?? null,
    familyName: body.family_name ?? null,
    picture: body.picture ?? null,
    locale: normalizeLocale(body.locale),
    // ⚠️ `email` بيظهر بس لو صلاحية `email` موجودة — غيابه معلومة
    // مفيدة مش خطأ، فبنرجّعه null وبنقول السبب في `emailAvailable`.
    email: body.email ?? null,
    emailVerified: body.email_verified ?? null,
    emailAvailable: Object.prototype.hasOwnProperty.call(body, "email"),
  };
}

/** `locale` بيرجع أحياناً object `{country, language}` وأحياناً string */
function normalizeLocale(loc) {
  if (!loc) return null;
  if (typeof loc === "string") return loc;
  const lang = loc.language ?? "";
  const country = loc.country ?? "";
  return [lang, country].filter(Boolean).join("_") || null;
}

export function toPersonUrn(sub) {
  const s = String(sub ?? "").trim();
  if (!s) return null;
  return s.startsWith("urn:li:person:") ? s : `urn:li:person:${s}`;
}

// ─── النشر ───────────────────────────────────────────────────────────────

export const VISIBILITY = ["PUBLIC", "CONNECTIONS"];

/**
 * 🔴 **الحروف المحجوزة في `commentary` لازم تتهرّب بـ backslash.**
 *
 * حقل الـ `commentary` في Posts API مش نص عادي — إنه صيغة LinkedIn
 * بتستخدم الحروف دي للـ mentions والـ hashtags. لو سبتها خام:
 *
 *   - أحسن حالة: 422 برسالة غامضة عن «invalid commentary»
 *   - **أسوأ حالة: المنشور بيتنشر والنص مقصوص أو متشوّه** — وده أخطر
 *     لأنه بينجح بصوت عالي والغلط بيبان على الملأ
 *
 * والفخ إن الحروف دي بالظبط اللي بتيجي في الكتابة التقنية:
 * `()` في الكود، `[]` في الـ markdown، `#` في الـ hashtags، `*` في
 * التشديد، `_` في أسماء المتغيرات. يعني أول منشور عن كود هيقع فيها.
 */
const RESERVED = /([\\<>@\[\]()~_*#{}|])/g;

export function escapeCommentary(text) {
  return String(text ?? "").replace(RESERVED, "\\$1");
}

/**
 * ابني منشور نصي.
 *
 * `escape: false` بتسيب النص خام — للحالة النادرة اللي عايز فيها
 * تحط mention حقيقي. الافتراضي `true` لأن الحالة الغالبة نص عادي،
 * والفشل في الاتجاه ده (backslash زيادة يبان) أرحم بكتير من الاتجاه
 * التاني (منشور متشوّه على الملأ).
 */
export function buildCreatePostRequest({
  personUrn,
  token,
  version = DEFAULT_VERSION,
  text,
  visibility = "PUBLIC",
  escape = true,
  article = null,
}) {
  requireUrn(personUrn);

  const raw = String(text ?? "").trim();
  if (!raw) {
    throw new LinkedInError("EMPTY_TEXT", "نص المنشور فاضي", "ابعت `text` فيه كلام.");
  }
  if (raw.length > MAX_COMMENTARY) {
    throw new LinkedInError(
      "TOO_LONG",
      `النص ${raw.length} حرف — الحد ${MAX_COMMENTARY}`,
      `اقصر ${raw.length - MAX_COMMENTARY} حرف. LinkedIn بيرفض بـ 422 مش بيقص.`,
    );
  }
  if (!VISIBILITY.includes(visibility)) {
    throw new LinkedInError(
      "BAD_VISIBILITY",
      `\`visibility\` لازم تكون ${VISIBILITY.join(" أو ")} — وصلني \`${visibility}\``,
    );
  }

  const body = {
    author: personUrn,
    commentary: escape ? escapeCommentary(raw) : raw,
    visibility,
    distribution: {
      feedDistribution: "MAIN_FEED",
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  if (article) {
    const source = String(article.source ?? "").trim();
    if (!/^https?:\/\//i.test(source)) {
      throw new LinkedInError(
        "BAD_ARTICLE_URL",
        "لينك المقال لازم يبدأ بـ http:// أو https://",
        `وصلني: ${source || "(فاضي)"}`,
      );
    }
    body.content = {
      article: {
        source,
        title: String(article.title ?? "").trim() || undefined,
        description: String(article.description ?? "").trim() || undefined,
      },
    };
  }

  return {
    url: `${REST_BASE}/posts`,
    method: "POST",
    headers: buildHeaders(token, version, { "content-type": "application/json" }),
    body,
  };
}

/**
 * ⚠️ **الـ URN بتاع المنشور بيرجع في هيدر، مش في الـ body.**
 *
 * `POST /rest/posts` بيرجّع **201 بـ body فاضي** والـ ID في هيدر
 * `x-restli-id`. لو قريت الـ body هتلاقي `{}` وتفتكر إنه فشل — وهو نجح
 * والمنشور اتنشر فعلاً. وده أخطر نوع فشل: بتعيد المحاولة فبتنشر مرتين.
 */
export function parseCreatedPost({ headers, status } = {}) {
  const get = (k) =>
    typeof headers?.get === "function" ? headers.get(k) : headers?.[k] ?? headers?.[k?.toLowerCase()];

  const urn = get("x-restli-id") ?? get("X-RestLi-Id") ?? null;
  return {
    urn,
    status: status ?? null,
    // لو مفيش URN بس الحالة 201، المنشور اتنشر — منقولش إنه فشل
    published: status === 201 || Boolean(urn),
    permalink: urn ? postPermalink(urn) : null,
  };
}

export function postPermalink(urn) {
  const id = String(urn ?? "").split(":").pop();
  return id ? `https://www.linkedin.com/feed/update/urn:li:share:${id}/` : null;
}

// ─── الأخطاء ─────────────────────────────────────────────────────────────

/**
 * ترجم رد الخطأ لكود + تلميح قابل للتنفيذ.
 *
 * الأكواد اللي LinkedIn بيرجّعها **مش بديهية**، وكل واحد فيهم بيوجّه
 * التحقيق في اتجاه غلط لو اتقرا حرفياً:
 *
 *   - `426` = «الهيدر ناقص»، مش «حدّث الـ SDK»
 *   - `403` على النشر = غالباً الـ URN غلط، مش الصلاحيات
 *   - `401` = التوكن خلص (60 يوم)، مش إنه باطل من الأصل
 */
export function parseError(body, status) {
  const msg = body?.message ?? body?.error_description ?? body?.error ?? "خطأ من LinkedIn";
  const svc = body?.serviceErrorCode ?? null;

  if (status === 426) {
    return new LinkedInError(
      "VERSION_HEADER",
      "LinkedIn رفض الطلب: الإصدار ناقص أو مش مدعوم",
      "هيدر `LinkedIn-Version` مطلوب بصيغة YYYYMM. غيّر `LINKEDIN_API_VERSION` في `.env` — مش محتاج تعديل كود.",
    );
  }

  if (status === 401) {
    return new LinkedInError(
      "TOKEN_EXPIRED",
      `التوكن مرفوض: ${msg}`,
      "🔴 توكن LinkedIn بيخلص بعد **60 يوم** ومفيش refresh token للتطبيقات العادية. لازم تعيد رحلة الـ OAuth بالمتصفح — شغّل `npm run li:resolve` بعدها.",
    );
  }

  if (status === 403) {
    return new LinkedInError(
      "FORBIDDEN",
      `ممنوع: ${msg}`,
      "اتأكد من ترتيب دول: (1) الـ author URN بصيغة `urn:li:person:XXX` مش الـ `sub` خام — ده السبب الأشهر · (2) صلاحية `w_member_social` موجودة · (3) منتج «Share on LinkedIn» متضاف للـ App.",
    );
  }

  if (status === 422) {
    return new LinkedInError(
      "UNPROCESSABLE",
      `LinkedIn رفض المحتوى: ${msg}`,
      "غالباً حروف محجوزة مش متهرّبة في النص، أو النص أطول من 3000 حرف.",
    );
  }

  if (status === 429) {
    return new LinkedInError(
      "RATE_LIMIT",
      "عدّيت حد الاستخدام",
      "LinkedIn عنده حد يومي على النشر. استنى وجرّب بكرة.",
    );
  }

  return new LinkedInError(
    "API_ERROR",
    `${msg}${svc ? ` (serviceErrorCode: ${svc})` : ""}`,
    status ? `HTTP ${status}` : undefined,
  );
}

// ─── مساعدات ─────────────────────────────────────────────────────────────

function requireUrn(personUrn) {
  const s = String(personUrn ?? "").trim();
  if (!s) {
    throw new LinkedInError(
      "NO_URN",
      "مفيش `LINKEDIN_PERSON_URN`",
      "شغّل `npm run li:resolve` — بياخد التوكن ويطلّع الـ URN جاهز للصق في `.env`.",
    );
  }
  if (!s.startsWith("urn:li:person:")) {
    throw new LinkedInError(
      "BAD_URN",
      `الـ URN لازم يبدأ بـ \`urn:li:person:\` — وصلني \`${s}\``,
      "لو ده الـ `sub` من `/v2/userinfo`، حط `urn:li:person:` قدامه. LinkedIn بيرد على ده بـ 403 مش برسالة صيغة، فالفحص هنا بيوفّر رحلة تشخيص كاملة.",
    );
  }
}
