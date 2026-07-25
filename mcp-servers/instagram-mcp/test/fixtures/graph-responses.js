/**
 * fixtures لردود Instagram Graph API — SESSION_09
 *
 * ─── ⚠️ مستوى الثقة ─────────────────────────────────────────────────────
 * الـ fixtures دي مبنية على **شكل الـ response الموثّق رسمياً** من Meta.
 * الشكل عنده عقد رسمي ومستقر — زي Brave و Google CSE في سيشن 07، ومش
 * زي DuckDuckGo (اللي markup بتاعه بيتغيّر من غير إعلان).
 *
 * **اللي لسه متحققش منه: أسماء المقاييس.** الشكل صح، بس هل
 * `reach` موجود في `v21.0`؟ ده مبيتحددش من الشكل — بيتحدد وقت التشغيل
 * ومحتاج توكن حقيقي. `parseError` بيمسك ده بكود 100 ويقترح `legacy`.
 *
 * ─── الـ fixtures متسخة عن قصد (نفس نهج 06/07/08) ───────────────────────
 * كابشن فيه نقطتين وكوتيشن وسطور جديدة (بيكسر الـ YAML لو buildFrontmatter
 * ضعف)، منشور بـ `like_count` **ناقص** مش صفر، منشور بـ `like_count: 0`
 * حقيقي، ومنشور من غير كابشن خالص. لو التفرقة بين `null` و `0` مكسورة،
 * الاختبار هيمسكها هنا مش في الإنتاج.
 */

export const PROFILE = {
  id: "17841400000000000",
  username: "abanob.dev",
  name: "Abanob Sheref",
  biography: "مهندس برمجيات · بكتب عن الأتمتة\nCAIOS — Claude AI OS",
  website: "https://example.com",
  profile_picture_url: "https://scontent.cdninstagram.com/v/t51.pic.jpg",
  followers_count: 4820,
  follows_count: 311,
  media_count: 96,
};

export const MEDIA_LIST = {
  data: [
    {
      id: "17900000000111111",
      // ⚠️ نقطتين + كوتيشن + سطر جديد — الثلاثة بيكسروا YAML خام
      caption: 'MCP: إزاي تبني server بنفسك\n\nالـ "protocol" أبسط مما تتخيل. #mcp #نود',
      media_type: "IMAGE",
      media_product_type: "FEED",
      permalink: "https://www.instagram.com/p/AAA111/",
      timestamp: "2026-07-15T09:12:00+0000",
      like_count: 412,
      comments_count: 37,
      media_url: "https://scontent.cdninstagram.com/v/a.jpg",
    },
    {
      id: "17900000000222222",
      caption: "خلف الكواليس — الـ vault بتاعي",
      media_type: "CAROUSEL_ALBUM",
      media_product_type: "FEED",
      permalink: "https://www.instagram.com/p/BBB222/",
      timestamp: "2026-07-11T18:40:00+0000",
      // ⚠️ صفر لايك **حقيقي** — لازم يفضل 0 مش يتحوّل لـ null
      like_count: 0,
      comments_count: 0,
      media_url: "https://scontent.cdninstagram.com/v/b.jpg",
    },
    {
      id: "17900000000333333",
      // ⚠️ من غير كابشن خالص — `firstLine` لازم يتحمّلها
      media_type: "VIDEO",
      media_product_type: "REELS",
      permalink: "https://www.instagram.com/p/CCC333/",
      timestamp: "2026-07-02T07:05:00+0000",
      // ⚠️ `like_count` **ناقص تماماً** (صلاحية ناقصة) — لازم يبقى null
      comments_count: 12,
      thumbnail_url: "https://scontent.cdninstagram.com/v/c.jpg",
    },
  ],
  paging: {
    cursors: { before: "QVFI_before", after: "QVFI_after_cursor" },
    next: "https://graph.facebook.com/v21.0/1784.../media?after=QVFI_after_cursor",
  },
};

/** آخر صفحة — مفيش `next` */
export const MEDIA_LAST_PAGE = {
  data: [MEDIA_LIST.data[0]],
  paging: { cursors: { before: "x", after: "y" } },
};

/** الشكل القديم: `values[]` */
export const INSIGHTS_SERIES = {
  data: [
    {
      name: "reach",
      period: "day",
      title: "Reach",
      description: "عدد الحسابات الفريدة اللي شافت المحتوى",
      values: [
        { value: 1204, end_time: "2026-07-17T07:00:00+0000" },
        { value: 980, end_time: "2026-07-18T07:00:00+0000" },
        { value: 1533, end_time: "2026-07-19T07:00:00+0000" },
      ],
    },
    {
      name: "profile_views",
      period: "day",
      title: "Profile Views",
      values: [
        { value: 88, end_time: "2026-07-17T07:00:00+0000" },
        { value: 0, end_time: "2026-07-18T07:00:00+0000" },
        { value: 45, end_time: "2026-07-19T07:00:00+0000" },
      ],
    },
  ],
};

/** الشكل الأحدث: `total_value` بدل `values` */
export const INSIGHTS_TOTAL = {
  data: [
    { name: "saved", period: "lifetime", title: "Saved", total_value: { value: 73 } },
    { name: "shares", period: "lifetime", title: "Shares", total_value: { value: 0 } },
  ],
};

/** طلب نجح وبيانات فاضية — **مش خطأ** */
export const INSIGHTS_EMPTY = { data: [] };

export const COMMENTS = {
  data: [
    {
      id: "18000000000000001",
      text: "شرح ممتاز 🔥 ممكن تعمل جزء تاني؟",
      username: "mina_k",
      timestamp: "2026-07-15T10:02:00+0000",
      like_count: 4,
    },
    {
      id: "18000000000000002",
      // ⚠️ تعليق بسطور متعددة — لازم يتسطّح في الـ note مش يكسر الـ list
      text: "جربته\nوشغال تمام\nشكراً",
      username: "sara.codes",
      timestamp: "2026-07-15T11:30:00+0000",
      // ⚠️ `like_count` ناقص
    },
  ],
  paging: { cursors: { after: "cmt_cursor" }, next: "https://graph.facebook.com/..." },
};

// ─── الأخطاء ─────────────────────────────────────────────────────────────

export const ERR_BAD_TOKEN = {
  error: {
    message: "Error validating access token: Session has expired",
    type: "OAuthException",
    code: 190,
    error_subcode: 463,
  },
};

export const ERR_BAD_METRIC = {
  error: {
    message: "(#100) The value must be a valid insights metric",
    type: "OAuthException",
    code: 100,
  },
};

export const ERR_NO_PERMISSION = {
  error: {
    message: "(#10) Application does not have permission for this action",
    type: "OAuthException",
    code: 10,
  },
};

export const ERR_RATE_LIMIT = {
  error: { message: "(#4) Application request limit reached", type: "OAuthException", code: 4 },
};

// ─── HTML الصفحة العامة ──────────────────────────────────────────────────

/**
 * ⚠️ **الـ HTML ده مكتوب من الذاكرة ومتحققش من صفحة حقيقية** — الـ sandbox
 * محجوب عن instagram.com. نفس وضع fixture الـ DuckDuckGo في سيشن 07،
 * وبنتعامل معاه بنفس الطريقة: `confidence: "unverified"` بيوصل للـ AI
 * وبيتكتب في الـ note.
 *
 * فيه فخ مقصود: تاني meta tag بيكتب `content` **قبل** `property` —
 * الترتيب ده بيحصل فعلاً والـ regex لازم يمسك الاتجاهين.
 */
export const PUBLIC_HTML = `<!DOCTYPE html><html><head>
<meta property="og:title" content="Abanob Sheref (@abanob.dev) &bull; Instagram photos and videos" />
<meta content="4,820 Followers, 311 Following, 96 Posts - See Instagram photos and videos from Abanob Sheref (@abanob.dev)" property="og:description" />
<meta property="og:image" content="https://scontent.cdninstagram.com/v/pfp.jpg" />
</head><body></body></html>`;

/** صفحة login — مفيش أي og. ده الرد الأشيع لما إنستجرام يقفل */
export const PUBLIC_BLOCKED_HTML = `<!DOCTYPE html><html><head>
<title>Login • Instagram</title></head><body><div id="react-root"></div></body></html>`;

/** أرقام مختصرة + لغة تانية */
export const PUBLIC_HTML_ABBREV = `<html><head>
<meta property="og:title" content="Someone (@big.account) • Instagram" />
<meta property="og:description" content="12.5M Followers, 1,203 Following, 2.4K Posts" />
</head></html>`;

// ─── /me/accounts و debug_token (SESSION_10) ─────────────────────────────

/**
 * ⚠️ **الشكل ده من التوثيق الرسمي، مش من رد سيرفر حقيقي.** نفس تحذير
 * سيشن 09 — الـ fixture بيتحقق من الـ **parsing**، والبروتوكول نفسه
 * (أسماء الحقول) مبيتحققش غير بنداء حقيقي من `resolve-account.js`.
 */

/** الحالة العادية: صفحة واحدة مربوطة */
export const ACCOUNTS_ONE = {
  data: [
    {
      id: "102938475610293",
      name: "Abanob Sheref",
      instagram_business_account: {
        id: "17841400000000001",
        username: "abanob.dev",
        name: "Abanob Sheref",
      },
    },
  ],
};

/**
 * فخ مقصود: صفحتين، واحدة بس مربوطة.
 * ده بيحصل كتير — ناس عندها صفحات قديمة من مشاريع خلصت.
 */
export const ACCOUNTS_MIXED = {
  data: [
    { id: "111111111111111", name: "صفحة قديمة" },
    {
      id: "222222222222222",
      name: "Abanob Sheref",
      instagram_business_account: { id: "17841400000000002", username: "abanob.dev" },
    },
    { id: "333333333333333", name: "Page With No IG", instagram_business_account: null },
  ],
};

/** اتنين مربوطين — السكربت لازم ميختارش لوحده */
export const ACCOUNTS_TWO_LINKED = {
  data: [
    {
      id: "111111111111111",
      name: "Personal",
      instagram_business_account: { id: "17841400000000003", username: "abanob.personal" },
    },
    {
      id: "222222222222222",
      name: "Work",
      instagram_business_account: { id: "17841400000000004", username: "abanob.work" },
    },
  ],
};

/** صفحات موجودة بس مفيش ولا واحدة مربوطة — أشهر سبب فشل */
export const ACCOUNTS_NONE_LINKED = {
  data: [{ id: "111111111111111", name: "صفحة من غير انستجرام" }],
};

/** التوكن مش شايف صفحات خالص */
export const ACCOUNTS_EMPTY = { data: [] };

/** App token بالغلط بدل User token — بيرجّع شكل مختلف تماماً */
export const ACCOUNTS_WRONG_TOKEN_TYPE = { id: "1234567890", name: "My App" };

/** توكن كامل الصلاحيات وطويل المدى */
export const TOKEN_DEBUG_FULL = {
  data: {
    app_id: "1234567890",
    type: "USER",
    user_id: "998877",
    is_valid: true,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 86400,
    scopes: [
      "instagram_basic",
      "pages_show_list",
      "instagram_manage_insights",
      "pages_read_engagement",
      "instagram_content_publish",
    ],
  },
};

/** ⚠️ قراية بس — ناقص النشر. ده اللي هيحصل لو مشى على خطة سيشن 09 */
export const TOKEN_DEBUG_READ_ONLY = {
  data: {
    app_id: "1234567890",
    type: "USER",
    is_valid: true,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 86400,
    scopes: ["instagram_basic", "pages_show_list", "instagram_manage_insights", "pages_read_engagement"],
  },
};

/** توكن قصير المدى — الفخ اللي بيخلي الإعداد يموت بعد ساعة */
export const TOKEN_DEBUG_SHORT = {
  data: {
    app_id: "1234567890",
    type: "USER",
    is_valid: true,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    scopes: ["instagram_basic", "pages_show_list"],
  },
};

/**
 * ⚠️ `expires_at: 0` معناها **مبيخلصش** — مش إنه خلص.
 * ده بالظبط فخ سيشن 09 (`0` مش زي `null`) في مكان جديد.
 */
export const TOKEN_DEBUG_NEVER_EXPIRES = {
  data: {
    app_id: "1234567890",
    type: "USER",
    is_valid: true,
    expires_at: 0,
    scopes: ["instagram_basic", "pages_show_list"],
  },
};

/** توكن ميت */
export const TOKEN_DEBUG_INVALID = {
  data: { app_id: "1234567890", is_valid: false, scopes: [] },
};

/**
 * 🔴 توكن من **الواجهة الغلط** (Instagram API with Instagram Login).
 *
 * صالح 100% وصلاحياته كاملة — وبرضه مش هيشتغل ولا مرة مع الكود ده،
 * لأنه بيشتغل على `graph.instagram.com` مش `graph.facebook.com`.
 *
 * ده أخطر شكل فشل في السيشن: كل المؤشرات خضرا والنتيجة صفر.
 */
export const TOKEN_DEBUG_WRONG_API = {
  data: {
    app_id: "1234567890",
    type: "USER",
    is_valid: true,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 86400,
    scopes: [
      "instagram_business_basic",
      "instagram_business_content_publish",
      "instagram_business_manage_comments",
      "instagram_business_manage_insights",
      "instagram_business_manage_messages",
    ],
  },
};
