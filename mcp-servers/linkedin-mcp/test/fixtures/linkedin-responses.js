/**
 * Fixtures لردود LinkedIn — SESSION_11
 *
 * ═══════════════════════════════════════════════════════════════════════
 * ⚠️ حالة الـ fixtures دي — اقراها قبل ما تثق في نتيجة اختبار
 * ═══════════════════════════════════════════════════════════════════════
 *
 * مبنية على **الشكل الموثّق رسمياً** من Microsoft Learn. نفس مستوى ثقة
 * سيشن 09 (Meta) و 07 (Brave / Google CSE) — ومش زي DuckDuckGo اللي
 * كان مكتوب من الذاكرة.
 *
 * **بس الشكل مش السلوك.** الحاجات اللي fixture مثالي 100% **مش هيمسكها**:
 *
 *   1. إصدار `LinkedIn-Version` مقبول ولا لأ (بيرجع 426 وقت التشغيل)
 *   2. أنهي حروف بالظبط محتاجة escaping في `commentary`
 *   3. `x-restli-id` بيرجع فعلاً في كل الحالات ولا بيغيب أحياناً
 *
 * التلاتة دول **بروتوكول مش شكل** — نفس تفرقة سيشن 09 بالحرف
 * («الشكل الموثّق مش هو السلوك الموثّق»). `dogfood.js` هو اللي بيقفلهم.
 */

/** `/v2/userinfo` — الرد الكامل (كل الصلاحيات موجودة) */
export const USERINFO_FULL = {
  sub: "AbC123dEfG",
  name: "Abanob Sheref",
  given_name: "Abanob",
  family_name: "Sheref",
  picture: "https://media.licdn.com/dms/image/v2/abc/profile.jpg",
  locale: { country: "EG", language: "ar" },
  email: "example.user@example.com",
  email_verified: true,
};

/**
 * نفس الرد من غير صلاحية `email`.
 *
 * ⚠️ الحقل **بيختفي تماماً** مش بيرجع `null` — نفس سلوك `like_count`
 * في سيشن 09 بالظبط. لو استخدمنا `body.email ?? "—"` هنخلط بين
 * «مفيش إيميل» و«مش مسموح لنا نشوفه»، وهما حالتين مختلفتين تماماً.
 */
export const USERINFO_NO_EMAIL = {
  sub: "AbC123dEfG",
  name: "Abanob Sheref",
  given_name: "Abanob",
  family_name: "Sheref",
  locale: "ar_EG", // ⚠️ string مش object — LinkedIn بيرجّع الشكلين
};

/** رد ناقص `sub` — بيحصل لما التوكن مالوش `openid` */
export const USERINFO_NO_SUB = {
  name: "Abanob Sheref",
};

/** رد ناجح على النشر — ⚠️ الـ body **فاضي** والـ ID في الهيدر */
export const CREATED_POST_HEADERS = {
  "x-restli-id": "urn:li:share:7012345678901234567",
  "content-length": "0",
};

/** 426 — الهيدر ناقص. الكود ده أغمض حاجة في LinkedIn API */
export const ERR_426 = {
  message: "Requested version 200000 is not active",
  status: 426,
};

/** 403 — الغالب إن الـ URN غلط، مش الصلاحيات */
export const ERR_403 = {
  message: "Not enough permissions to access: POST /posts",
  serviceErrorCode: 100,
  status: 403,
};

/** 401 — التوكن خلص (60 يوم) */
export const ERR_401 = {
  message: "The token used in the request has expired",
  serviceErrorCode: 65601,
  status: 401,
};

/** 422 — المحتوى مرفوض */
export const ERR_422 = {
  message: "Invalid commentary: unescaped reserved character",
  status: 422,
};
