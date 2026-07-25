/**
 * CAIOS — طبقة Instagram Graph API (خالصة، من غير شبكة)
 *
 * ─── نفس قرار سيشن 07، ولنفس السبب بالظبط ────────────────────────────────
 * الملف ده **مبيعملش fetch**. بيعرّف حاجتين بس لكل endpoint:
 *
 *     buildRequest(...) → { url, ... }
 *     parseX(body)      → شكل موحّد
 *
 * الـ fetch عايش في `client.js`. ليه؟ لأن الـ sandbox محجوب عن
 * `graph.facebook.com` (نفس حجب جوجل ويوتيوب من سيشن 05)، ومن غير الفصل
 * ده كل اختبار كان هيحتاج mock للـ `fetch` العالمي — والـ mock بيختبر
 * الـ mock مش الـ parser.
 *
 * ─── ⚠️ حالة الـ fixtures ───────────────────────────────────────────────
 * الـ fixtures هنا مبنية على **شكل الـ response الموثّق رسمياً** من
 * Meta. الشكل ده عنده عقد رسمي ومستقر — الثقة فيه معقولة، زي Brave
 * و Google CSE في سيشن 07، ومش زي DuckDuckGo.
 *
 * **بس فيه حاجة واحدة معرفناش نتحقق منها: أسماء الـ metrics.**
 * Meta بتغيّر أسماء مقاييس الـ insights بين الإصدارات (`impressions`
 * اتشال لصالح `views` في الإصدارات الأحدث)، والفرق ده **مبيبانش في
 * شكل الـ response** — بيبان كـ error من السيرفر وقت التشغيل.
 *
 * فبدل ما نخمّن ونسيب أبانوب يقع في رسالة غامضة، بنعمل حاجتين:
 *   1. `INSIGHT_METRICS` مجموعات مسمّاة وقابلة للتعديل من `.env`
 *   2. `parseError` بيقرا رد الخطأ الرسمي ويطلّع hint فيه اسم الـ metric
 *
 * (درس سيشن 05 بالحرف: "اقرا حدود الـ API قبل ما تخطط عليه" — وهنا
 * الحد مش معروف من غير توكن، فالـ tool بتقوله بدل ما تخفيه.)
 */

/** الإصدار الافتراضي — بيتغيّر من `IG_API_VERSION` من غير تعديل كود */
export const DEFAULT_VERSION = "v21.0";

const BASE = "https://graph.facebook.com";

export class InstagramError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.name = "InstagramError";
    this.code = code;
    this.hint = hint;
  }
}

// ─── الحقول ──────────────────────────────────────────────────────────────

/**
 * ⚠️ **مبنطلبش `*`.** Graph API مبيرجّعش كل الحقول تلقائياً — لازم تسمّيها.
 * وكل حقل زيادة = صلاحية زيادة محتاجة على الـ token. القايمة دي أقل
 * حاجة تخلّي الـ tools مفيدة.
 */
export const PROFILE_FIELDS = [
  "id",
  "username",
  "name",
  "biography",
  "website",
  "profile_picture_url",
  "followers_count",
  "follows_count",
  "media_count",
];

export const MEDIA_FIELDS = [
  "id",
  "caption",
  "media_type",
  "media_product_type",
  "permalink",
  "timestamp",
  "like_count",
  "comments_count",
  "thumbnail_url",
  "media_url",
];

export const COMMENT_FIELDS = ["id", "text", "username", "timestamp", "like_count"];

/**
 * مقاييس الـ insights، مجمّعة بالنية مش بالاسم.
 *
 * ⚠️ **الأسماء دي بتتغيّر بين إصدارات الـ API.** لو رجع
 * `(#100) ... metric` جرّب مجموعة تانية أو حدّد `metrics` بنفسك.
 * `parseError` بيقترح ده لوحده لما يشوف كود 100.
 */
export const INSIGHT_METRICS = {
  // مقاييس الحساب اليومية
  account: ["reach", "profile_views", "follower_count"],
  // مقاييس المنشور الواحد
  media: ["reach", "saved", "likes", "comments", "shares"],
  // بديل للإصدارات الأقدم اللي لسه فيها impressions
  account_legacy: ["impressions", "reach", "profile_views"],
  media_legacy: ["impressions", "reach", "engagement", "saved"],
};

// ─── بناء الطلبات ────────────────────────────────────────────────────────

function build(version, path, params) {
  const u = new URL(`${BASE}/${version}/${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    u.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  return { url: u.toString() };
}

export function buildProfileRequest({ accountId, token, version = DEFAULT_VERSION, fields }) {
  requireIdent(accountId, token);
  return build(version, accountId, { fields: fields ?? PROFILE_FIELDS, access_token: token });
}

export function buildMediaRequest({
  accountId,
  token,
  version = DEFAULT_VERSION,
  limit = 10,
  after,
}) {
  requireIdent(accountId, token);
  return build(version, `${accountId}/media`, {
    fields: MEDIA_FIELDS,
    limit: clampLimit(limit),
    after,
    access_token: token,
  });
}

export function buildAccountInsightsRequest({
  accountId,
  token,
  version = DEFAULT_VERSION,
  metrics = INSIGHT_METRICS.account,
  period = "day",
  since,
  until,
}) {
  requireIdent(accountId, token);
  return build(version, `${accountId}/insights`, {
    metric: metrics,
    period,
    since,
    until,
    // `metric_type=total_value` مطلوب لبعض المقاييس في الإصدارات الأحدث.
    // بنسيبه بره عن قصد — إضافته لمقياس مبيدعمهاش بترجّع error كمان.
    access_token: token,
  });
}

export function buildMediaInsightsRequest({
  mediaId,
  token,
  version = DEFAULT_VERSION,
  metrics = INSIGHT_METRICS.media,
}) {
  requireIdent(mediaId, token);
  return build(version, `${mediaId}/insights`, { metric: metrics, access_token: token });
}

export function buildCommentsRequest({ mediaId, token, version = DEFAULT_VERSION, limit = 25 }) {
  requireIdent(mediaId, token);
  return build(version, `${mediaId}/comments`, {
    fields: COMMENT_FIELDS,
    limit: clampLimit(limit, 50),
    access_token: token,
  });
}

/**
 * المنشنز.
 *
 * ⚠️ **`/tags` مش نفس `/mentions`.** `/tags` بيرجّع المنشورات اللي حسابك
 * **متعلّم فيها** (tagged) — وده أقرب حاجة عامة للمنشنز في الـ Graph API.
 * المنشنز في الكابشن والتعليقات بتيجي عن طريق webhooks مش polling،
 * وده محتاج سيرفر عام — بره نطاق الـ MCP ده.
 *
 * الـ tool بتقول ده صراحةً في الرد بدل ما تسمّي النتيجة "منشنز" وتسيب
 * أبانوب يفتكر إنه بيشوف حاجة مش بيشوفها.
 */
export function buildTagsRequest({ accountId, token, version = DEFAULT_VERSION, limit = 10 }) {
  requireIdent(accountId, token);
  return build(version, `${accountId}/tags`, {
    fields: MEDIA_FIELDS,
    limit: clampLimit(limit),
    access_token: token,
  });
}

/** فحص التوكن — بيقول صالح لإمتى وإيه صلاحياته */
export function buildTokenDebugRequest({ token, version = DEFAULT_VERSION }) {
  if (!token) throw new InstagramError("NO_TOKEN", "مفيش توكن");
  return build(version, "debug_token", { input_token: token, access_token: token });
}

// ─── اكتشاف الحساب (SESSION_10) ──────────────────────────────────────────

/**
 * الصلاحيات المطلوبة، مقسّمة بالغرض.
 *
 * ⚠️ **`instagram_content_publish` مطلوبة للنشر بس — ومحطوطة هنا عن قصد
 * من سيشن 10.** الصلاحيات بتتطلب وقت ما التوكن بيتعمل، ومش بتتضاف عليه
 * بعدين. لو أبانوب عمل التوكن بصلاحيات القراية بس، هيعمل رحلة Meta
 * كاملة تاني أول ما ييجي ينشر. فبنطلبها **من دلوقتي** حتى لو النشر
 * لسه متبنيش.
 */
export const SCOPES = {
  read: ["instagram_basic", "pages_show_list"],
  insights: ["instagram_manage_insights", "pages_read_engagement"],
  publish: ["instagram_content_publish"],
};

/** كل الصلاحيات في قايمة واحدة — ده اللي بيتحط في Graph API Explorer */
export const ALL_SCOPES = [...SCOPES.read, ...SCOPES.insights, ...SCOPES.publish];

/**
 * 🔴 **بصمة الواجهة الغلط.**
 *
 * Meta عندها واجهتين لانستجرام، وبتحطك على الجديدة **افتراضياً**:
 *
 *   • `Instagram API with Facebook Login`  ← الكود ده كله مبني عليها
 *     `graph.facebook.com` · `/me/accounts` · صلاحيات `instagram_basic`
 *
 *   • `Instagram API with Instagram Login`
 *     `graph.instagram.com` · `/me` · صلاحيات `instagram_business_*`
 *
 * التوكن الجاي من التانية **صالح 100%** — بس على سيرفر تاني. `/me/accounts`
 * بيرجّعله شكل مش متوقع، والخطأ بيطلع `BAD_RESPONSE` وكأن الرد مكسور.
 *
 * فبنكتشفها من الـ scopes ونقول السبب الحقيقي. من غير كده أبانوب هيدوّر
 * في التوكن والصلاحيات والصفحة — والمشكلة إنه على واجهة تانية خالص.
 */
const WRONG_API_SCOPE_PREFIX = "instagram_business_";

/**
 * التوكن ده من الواجهة الغلط؟
 *
 * ⚠️ الفحص على **البادئة** مش على أسماء بعينها — Meta بتضيف صلاحيات
 * `instagram_business_*` جديدة، وقايمة ثابتة هتقدم في صمت.
 */
export function detectWrongApiPath(grantedScopes = []) {
  const hits = grantedScopes.filter((s) => s.startsWith(WRONG_API_SCOPE_PREFIX));
  if (hits.length === 0) return null;
  return {
    detected: true,
    scopes: hits,
    message:
      "التوكن ده من **Instagram API with Instagram Login** — " +
      "والكود ده مبني على **Facebook Login**.",
    hint:
      "التوكن سليم بس بيشتغل على `graph.instagram.com` مش " +
      "`graph.facebook.com`. ارجع لداشبورد الـ App → منتج Instagram → " +
      "اختار «API setup with Facebook login» (مش اللي Meta بتضيفها " +
      "افتراضياً)، واعمل توكن جديد. العلامة: لازم تشوف `instagram_basic` " +
      "مش `instagram_business_basic`.",
  };
}

/**
 * الصفحات اللي التوكن شايفها + الحساب المربوط بكل واحدة.
 *
 * ده الطريق الوحيد لجيبان الـ Instagram Business Account ID. مفيش
 * endpoint بياخد اسم المستخدم ويرجّع الـ ID — لازم تعدّي على الصفحة.
 */
export function buildAccountsRequest({ token, version = DEFAULT_VERSION }) {
  if (!token) throw new InstagramError("NO_TOKEN", "مفيش توكن");
  return build(version, "me/accounts", {
    fields: "id,name,instagram_business_account{id,username,name}",
    limit: 50,
    access_token: token,
  });
}

/**
 * حوّل رد `/me/accounts` لقايمة صفحات مفهومة.
 *
 * ⚠️ **الصفحة من غير `instagram_business_account` مش خطأ.** ده الوضع
 * الطبيعي لأي صفحة فيسبوك مش مربوطة بحساب انستجرام — وأبانوب ممكن يكون
 * عنده صفحات كتير وواحدة بس هي المطلوبة. فبنرجّعهم كلهم بعلامة
 * `linked` بدل ما نفلتر — الفلترة بتخفي "لقيت صفحتك بس مش مربوطة"،
 * وهي بالظبط الحالة اللي محتاج يعرفها.
 */
export function parseAccounts(body) {
  const data = body?.data;
  if (!Array.isArray(data)) {
    throw new InstagramError(
      "BAD_RESPONSE",
      "الرد مفيهوش `data` — مش شكل قايمة صفحات",
      "غالباً التوكن نوعه غلط. لازم User token مش App token.",
    );
  }
  return data.map((p) => {
    const ig = p.instagram_business_account ?? null;
    return {
      pageId: String(p.id),
      pageName: p.name ?? null,
      linked: Boolean(ig?.id),
      accountId: ig?.id ? String(ig.id) : null,
      username: ig?.username ?? null,
      accountName: ig?.name ?? null,
    };
  });
}

/**
 * حلّل رد `debug_token` وقارن الصلاحيات بالمطلوب.
 *
 * ⚠️ **`is_valid: false` مش الحالة الوحيدة للفشل.** التوكن ممكن يبقى
 * صالح 100% وناقصه الصلاحية اللي محتاجينها — وده بيطلع بعدين كخطأ
 * كود 10 أو 200 وقت النداء الحقيقي، بعيد عن سببه. فبنقارن هنا بدري.
 */
export function parseTokenDebug(body) {
  const d = body?.data;
  if (!d) throw new InstagramError("BAD_RESPONSE", "الرد مفيهوش `data`");

  const granted = Array.isArray(d.scopes) ? d.scopes : [];
  const missingFor = (list) => list.filter((s) => !granted.includes(s));

  // `expires_at: 0` معناها التوكن مبيخلصش — مش إنه خلص.
  // (نفس درس سيشن 09: 0 قيمة صحيحة، مش قيمة ناقصة.)
  const exp = d.expires_at;
  const neverExpires = exp === 0;
  const expiresAt = neverExpires || exp === undefined || exp === null ? null : Number(exp);

  return {
    valid: Boolean(d.is_valid),
    type: d.type ?? null,
    // 🔴 الواجهة الغلط — بيتفحص قبل أي حاجة تانية في `resolve-account.js`
    wrongApi: detectWrongApiPath(granted),
    appId: d.app_id ? String(d.app_id) : null,
    userId: d.user_id ? String(d.user_id) : null,
    granted,
    neverExpires,
    expiresAt,
    // ثانية → يوم. `null` معناها معرفناش، مش صفر يوم.
    daysLeft:
      expiresAt === null ? null : Math.floor((expiresAt * 1000 - Date.now()) / 86400000),
    missing: {
      read: missingFor(SCOPES.read),
      insights: missingFor(SCOPES.insights),
      publish: missingFor(SCOPES.publish),
    },
  };
}

// ─── تحليل الردود ────────────────────────────────────────────────────────

/**
 * ⚠️ **الرقم 0 مش زي الحقل الناقص.**
 *
 * `like_count` بيرجع `0` على منشور من غير لايكات، و**بيختفي تماماً** لو
 * الحساب مقفول اللايكات أو التوكن مالوش الصلاحية. الاتنين مش نفس الحاجة:
 * الأول "صفر لايك"، والتاني "معرفناش". لو خلطناهم، الـ AI هيكتب
 * "المنشور ده مجابش لايكات" على منشور جايب 5000.
 *
 * فبنرجّع `null` للناقص و `0` للصفر — و `render` بيعرض `—` للـ null.
 * (نفس درس `??` على النص الفاضي من سيشن 07، بس معكوس: هنا `0` قيمة
 * صحيحة فـ `||` كان هيبلعها.)
 */
const num = (v) => (v === undefined || v === null ? null : Number(v));

export function parseProfile(body) {
  const d = body ?? {};
  if (!d.id) throw new InstagramError("BAD_RESPONSE", "الرد مفيهوش `id` — مش شكل حساب");
  return {
    id: String(d.id),
    username: d.username ?? null,
    name: d.name ?? null,
    biography: d.biography ?? null,
    website: d.website || null,
    profilePicture: d.profile_picture_url ?? null,
    followers: num(d.followers_count),
    following: num(d.follows_count),
    mediaCount: num(d.media_count),
    source: "graph",
  };
}

export function parseMediaList(body) {
  const items = Array.isArray(body?.data) ? body.data : [];
  return {
    posts: items.map(parseMediaItem),
    nextCursor: body?.paging?.cursors?.after ?? null,
    hasMore: Boolean(body?.paging?.next),
  };
}

export function parseMediaItem(m) {
  const likes = num(m?.like_count);
  const comments = num(m?.comments_count);
  return {
    id: String(m?.id ?? ""),
    caption: m?.caption ?? null,
    type: m?.media_type ?? null,
    productType: m?.media_product_type ?? null,
    permalink: m?.permalink ?? null,
    timestamp: m?.timestamp ?? null,
    likes,
    comments,
    // مجموع التفاعل — `null` لو **الاتنين** ناقصين، مش لو واحد منهم صفر
    engagement: likes === null && comments === null ? null : (likes ?? 0) + (comments ?? 0),
    thumbnail: m?.thumbnail_url ?? m?.media_url ?? null,
    source: "graph",
  };
}

/**
 * الـ insights بترجع شكل متداخل غريب:
 *   { data: [ { name, period, values: [ { value, end_time } ], title } ] }
 * وفي الإصدارات الأحدث بيبقى فيه `total_value: { value }` بدل `values`.
 *
 * بندعم الاتنين — لأن الإصدار بيتحدد من `.env` والاتنين واردين.
 */
export function parseInsights(body) {
  const items = Array.isArray(body?.data) ? body.data : [];
  return items.map((it) => {
    const series = Array.isArray(it?.values)
      ? it.values.map((v) => ({ value: num(v?.value), at: v?.end_time ?? null }))
      : [];
    const total =
      it?.total_value?.value !== undefined
        ? num(it.total_value.value)
        : series.length
          ? series.reduce((a, b) => a + (b.value ?? 0), 0)
          : null;
    return {
      metric: it?.name ?? "(بدون اسم)",
      title: it?.title ?? null,
      description: it?.description ?? null,
      period: it?.period ?? null,
      total,
      series,
    };
  });
}

export function parseComments(body) {
  const items = Array.isArray(body?.data) ? body.data : [];
  return {
    comments: items.map((c) => ({
      id: String(c?.id ?? ""),
      text: c?.text ?? "",
      username: c?.username ?? null,
      timestamp: c?.timestamp ?? null,
      likes: num(c?.like_count),
    })),
    nextCursor: body?.paging?.cursors?.after ?? null,
    hasMore: Boolean(body?.paging?.next),
  };
}

/**
 * حوّل خطأ Graph API لحاجة أبانوب يقدر يتصرف بناءً عليها.
 *
 * ─── ليه ده مستاهل ملف خاص ──────────────────────────────────────────────
 * أخطاء Meta بترجع كودات رقمية ورسايل إنجليزي عامة. `(#10) Application
 * does not have permission for this action` مبتقولش **أنهي صلاحية**
 * ولا **فين تجيبها**. الـ mapping ده بيحوّل الكود لخطوة عملية.
 *
 * ⚠️ الكودات دي من التوثيق الرسمي — **متحققناش منها بتوكن حقيقي**،
 * فالرسالة الأصلية من Meta بترجع دايماً جنب الـ hint بتاعنا. لو الـ hint
 * غلط، النص الخام لسه موجود.
 */
export function parseError(body, httpStatus) {
  const e = body?.error ?? {};
  const raw = e.message ?? `HTTP ${httpStatus}`;
  const code = e.code ?? null;
  const sub = e.error_subcode ?? null;

  let hint = null;
  if (code === 190) {
    hint =
      sub === 463
        ? "التوكن انتهت صلاحيته. اعمل واحد جديد طويل المدى (60 يوم) من Graph API Explorer."
        : "التوكن مش صالح. اتأكد من `INSTAGRAM_ACCESS_TOKEN` في config/.env.";
  } else if (code === 100) {
    hint =
      "الغالب اسم حقل أو metric مش موجود في الإصدار ده. جرّب " +
      "`IG_API_VERSION` أقدم، أو حدّد `metrics` بنفسك — " +
      "Meta بتشيل مقاييس بين الإصدارات (`impressions` مثلاً).";
  } else if (code === 10 || code === 200) {
    hint =
      "صلاحية ناقصة على التوكن. محتاج: instagram_basic, " +
      "instagram_manage_insights, pages_read_engagement — وكلهم على " +
      "نفس الـ Page المربوطة بالحساب.";
  } else if (code === 4 || code === 17 || code === 32 || sub === 2207051) {
    hint = "عدّيت حد الاستخدام. استنى شوية — Meta بتحسبه على نافذة ساعة.";
  } else if (code === 803) {
    hint = "الـ ID ده مش موجود أو التوكن مش شايفه. اتأكد من `INSTAGRAM_ACCOUNT_ID`.";
  }

  return new InstagramError(code ? `FB_${code}` : "FB_ERROR", raw, hint);
}

// ─── Utils ───────────────────────────────────────────────────────────────

function requireIdent(id, token) {
  if (!id) {
    throw new InstagramError(
      "NO_ACCOUNT_ID",
      "مفيش ID",
      "حط `INSTAGRAM_ACCOUNT_ID` في config/.env أو مرّره في الـ tool.",
    );
  }
  if (!token) {
    throw new InstagramError(
      "NO_TOKEN",
      "مفيش توكن",
      "حط `INSTAGRAM_ACCESS_TOKEN` في config/.env. شوف instagram_status.",
    );
  }
}

function clampLimit(v, max = 25) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 10;
  return Math.max(1, Math.min(max, Math.floor(n)));
}
