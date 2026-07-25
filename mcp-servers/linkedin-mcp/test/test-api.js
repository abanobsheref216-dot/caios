/**
 * اختبارات طبقة LinkedIn API — SESSION_11
 *
 * ⚠️ **مفيش شبكة هنا خالص.** كل حاجة إما بناء طلب أو parse لـ fixture.
 * الـ sandbox محجوب عن `api.linkedin.com` زي ما هو محجوب عن جوجل
 * ويوتيوب وفيسبوك من سيشن 05.
 *
 * ─── درس سيشن 08 متطبّق هنا ─────────────────────────────────────────────
 * **متستخدمش `assert.throws(fn, /نص/)`** — بيقارن الـ regex بالـ
 * `message`، ورسايلنا عربي. 4 اختبارات وقعت على كود سليم في سيشن 08
 * بسبب كده. كل فحص للأخطاء هنا بيتعمل بـ predicate على `err.code`.
 */

import assert from "assert";
import {
  buildHeaders,
  buildUserInfoRequest,
  buildCreatePostRequest,
  parseUserInfo,
  parseCreatedPost,
  parseError,
  escapeCommentary,
  toPersonUrn,
  postPermalink,
  ALL_SCOPES,
  CLOSED_SCOPES,
  MAX_COMMENTARY,
  DEFAULT_VERSION,
} from "../api.js";
import * as F from "./fixtures/linkedin-responses.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ❌ ${name}\n     ${err.message}`);
  }
}

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 60 - title.length))}`);
}

/** فحص الأخطاء بالـ code مش بالرسالة — شوف التعليق فوق */
function throwsCode(fn, code) {
  assert.throws(fn, (err) => {
    assert.strictEqual(err.code, code, `توقعت code=${code} لقيت ${err.code} (${err.message})`);
    return true;
  });
}

const TOKEN = "AQV_test_token_123";
const URN = "urn:li:person:AbC123dEfG";

// ═════════════════════════════════════════════════════════════════════════
section("الهيدرز — التوكن مش في الـ URL");

test("الهيدرز فيها Bearer والإصدار والبروتوكول", () => {
  const h = buildHeaders(TOKEN);
  assert.strictEqual(h.authorization, `Bearer ${TOKEN}`);
  assert.strictEqual(h["linkedin-version"], DEFAULT_VERSION);
  assert.strictEqual(h["x-restli-protocol-version"], "2.0.0");
});

test("الإصدار بيتغيّر من غير تعديل كود", () => {
  assert.strictEqual(buildHeaders(TOKEN, "202501")["linkedin-version"], "202501");
});

test("من غير توكن بيرمي NO_TOKEN مش بيبني هيدر ناقص", () => {
  throwsCode(() => buildHeaders(null), "NO_TOKEN");
  throwsCode(() => buildHeaders(""), "NO_TOKEN");
});

test("🔴 التوكن مش بيظهر في الـ URL أبداً — عكس Graph API", () => {
  const { url } = buildUserInfoRequest({ token: TOKEN });
  assert.ok(!url.includes(TOKEN), "التوكن ظهر في الـ URL! ده كان هيسرّب في كل log");
  assert.ok(!url.includes("access_token"));
});

// ═════════════════════════════════════════════════════════════════════════
section("البروفايل — OpenID Connect");

test("userinfo بيروح على /v2/userinfo مش /v2/me", () => {
  const req = buildUserInfoRequest({ token: TOKEN });
  assert.ok(req.url.endsWith("/v2/userinfo"));
  assert.ok(!req.url.includes("/v2/me"), "/v2/me بيحتاج r_liteprofile وهي ملغية");
  assert.strictEqual(req.method, "GET");
});

test("parseUserInfo بيطلّع الـ URN مبني مش خام", () => {
  const p = parseUserInfo(F.USERINFO_FULL);
  assert.strictEqual(p.sub, "AbC123dEfG");
  assert.strictEqual(p.personUrn, "urn:li:person:AbC123dEfG");
  assert.strictEqual(p.name, "Abanob Sheref");
});

test("locale بيتقبل object و string", () => {
  assert.strictEqual(parseUserInfo(F.USERINFO_FULL).locale, "ar_EG");
  assert.strictEqual(parseUserInfo(F.USERINFO_NO_EMAIL).locale, "ar_EG");
});

test("🔴 غياب `email` بيتفرّق عن `email` فاضي — درس سيشن 09", () => {
  const full = parseUserInfo(F.USERINFO_FULL);
  const noEmail = parseUserInfo(F.USERINFO_NO_EMAIL);

  assert.strictEqual(full.emailAvailable, true);
  assert.strictEqual(full.email, "example.user@example.com");

  // الحقل **اختفى** — مش رجع null. الفرق ده معناه «مش مسموح لنا نشوفه»
  assert.strictEqual(noEmail.emailAvailable, false);
  assert.strictEqual(noEmail.email, null);
});

test("رد من غير sub بيرمي BAD_RESPONSE مش بيرجّع URN فاضي", () => {
  throwsCode(() => parseUserInfo(F.USERINFO_NO_SUB), "BAD_RESPONSE");
  throwsCode(() => parseUserInfo(null), "BAD_RESPONSE");
});

test("toPersonUrn مبيكررش الـ prefix", () => {
  assert.strictEqual(toPersonUrn("AbC123"), "urn:li:person:AbC123");
  assert.strictEqual(toPersonUrn("urn:li:person:AbC123"), "urn:li:person:AbC123");
  assert.strictEqual(toPersonUrn(""), null);
});

// ═════════════════════════════════════════════════════════════════════════
section("الـ escaping — الفخ اللي بينشر نص متشوّه");

test("الحروف المحجوزة بتتهرّب", () => {
  assert.strictEqual(escapeCommentary("(test)"), "\\(test\\)");
  assert.strictEqual(escapeCommentary("a[b]c"), "a\\[b\\]c");
  assert.strictEqual(escapeCommentary("#hashtag"), "\\#hashtag");
  assert.strictEqual(escapeCommentary("a_b*c"), "a\\_b\\*c");
  assert.strictEqual(escapeCommentary("x{y}z"), "x\\{y\\}z");
  assert.strictEqual(escapeCommentary("a|b~c"), "a\\|b\\~c");
  assert.strictEqual(escapeCommentary("<tag>"), "\\<tag\\>");
  assert.strictEqual(escapeCommentary("@name"), "\\@name");
});

test("الـ backslash نفسه بيتهرّب — وإلا الهروب بيتكسر", () => {
  assert.strictEqual(escapeCommentary("a\\b"), "a\\\\b");
});

test("النص العربي العادي مبيتلمسش", () => {
  const ar = "ده منشور عربي عادي من غير رموز";
  assert.strictEqual(escapeCommentary(ar), ar);
});

test("🔴 الكتابة التقنية بتقع في الفخ ده — كل الحروف مرة واحدة", () => {
  const src = "استخدم build_post() مع [الـ API] #nodejs";
  const out = escapeCommentary(src);
  // كل حرف محجوز لازم يكون قدامه backslash
  for (const ch of ["(", ")", "[", "]", "#", "_"]) {
    assert.ok(out.includes(`\\${ch}`), `الحرف ${ch} متهرّبش`);
  }
});

// ═════════════════════════════════════════════════════════════════════════
section("بناء المنشور");

test("المنشور فيه author و commentary والتوزيع", () => {
  const req = buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "أهلاً" });
  assert.strictEqual(req.method, "POST");
  assert.ok(req.url.endsWith("/rest/posts"));
  assert.strictEqual(req.body.author, URN);
  assert.strictEqual(req.body.commentary, "أهلاً");
  assert.strictEqual(req.body.lifecycleState, "PUBLISHED");
  assert.strictEqual(req.body.distribution.feedDistribution, "MAIN_FEED");
});

test("الـ escaping شغال افتراضياً وبيتقفل بـ escape:false", () => {
  const on = buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "(x)" });
  assert.strictEqual(on.body.commentary, "\\(x\\)");

  const off = buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "(x)", escape: false });
  assert.strictEqual(off.body.commentary, "(x)");
});

test("🔴 الـ sub الخام بيترفض قبل ما يوصل لـ LinkedIn", () => {
  // من غير الفحص ده، LinkedIn بيرد بـ 403 — وهتدوّر في الصلاحيات
  // والمشكلة إن ناقص 15 حرف في أول السطر
  throwsCode(
    () => buildCreatePostRequest({ personUrn: "AbC123dEfG", token: TOKEN, text: "x" }),
    "BAD_URN",
  );
});

test("URN ناقص بيرمي NO_URN برسالة فيها الحل", () => {
  throwsCode(() => buildCreatePostRequest({ personUrn: "", token: TOKEN, text: "x" }), "NO_URN");
});

test("نص فاضي أو مسافات بس بيترفض", () => {
  throwsCode(() => buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "" }), "EMPTY_TEXT");
  throwsCode(
    () => buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "   \n  " }),
    "EMPTY_TEXT",
  );
});

test("النص الطويل بيترفض محلياً مش بـ 422 من السيرفر", () => {
  throwsCode(
    () => buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "x".repeat(MAX_COMMENTARY + 1) }),
    "TOO_LONG",
  );
});

test("visibility غلط بيترفض", () => {
  throwsCode(
    () => buildCreatePostRequest({ personUrn: URN, token: TOKEN, text: "x", visibility: "PRIVATE" }),
    "BAD_VISIBILITY",
  );
});

test("المقال بيضيف content.article", () => {
  const req = buildCreatePostRequest({
    personUrn: URN,
    token: TOKEN,
    text: "شوفوا ده",
    article: { source: "https://example.com/a", title: "عنوان" },
  });
  assert.strictEqual(req.body.content.article.source, "https://example.com/a");
  assert.strictEqual(req.body.content.article.title, "عنوان");
});

test("لينك مقال من غير http بيترفض", () => {
  throwsCode(
    () =>
      buildCreatePostRequest({
        personUrn: URN,
        token: TOKEN,
        text: "x",
        article: { source: "example.com" },
      }),
    "BAD_ARTICLE_URL",
  );
});

// ═════════════════════════════════════════════════════════════════════════
section("رد النشر — الـ ID في الهيدر مش في الـ body");

test("🔴 الـ URN بيتقرا من x-restli-id مش من الـ body", () => {
  const r = parseCreatedPost({ headers: F.CREATED_POST_HEADERS, status: 201 });
  assert.strictEqual(r.urn, "urn:li:share:7012345678901234567");
  assert.strictEqual(r.published, true);
});

test("بيشتغل مع Headers object الحقيقي كمان", () => {
  const h = new Headers(F.CREATED_POST_HEADERS);
  assert.strictEqual(parseCreatedPost({ headers: h, status: 201 }).urn, "urn:li:share:7012345678901234567");
});

test("🔴🔴 201 من غير URN = **اتنشر**، مش فشل", () => {
  // لو قلنا فشل، الـ AI هيعيد المحاولة وينشر مرتين — أخطر من مفيش لينك
  const r = parseCreatedPost({ headers: {}, status: 201 });
  assert.strictEqual(r.urn, null);
  assert.strictEqual(r.published, true, "201 من غير هيدر لازم تفضل published");
});

test("permalink بيتبني من آخر جزء في الـ URN", () => {
  assert.ok(postPermalink("urn:li:share:7012345678901234567").includes("7012345678901234567"));
  assert.strictEqual(postPermalink(null), null);
});

// ═════════════════════════════════════════════════════════════════════════
section("الأخطاء — الترجمة من كود غامض لتلميح قابل للتنفيذ");

test("426 = الهيدر ناقص، مش «حدّث الـ SDK»", () => {
  const e = parseError(F.ERR_426, 426);
  assert.strictEqual(e.code, "VERSION_HEADER");
  assert.ok(e.hint.includes("LINKEDIN_API_VERSION"), "التلميح لازم يقول الحل من غير تعديل كود");
});

test("401 = التوكن خلص (60 يوم) والتلميح بيقول مفيش refresh", () => {
  const e = parseError(F.ERR_401, 401);
  assert.strictEqual(e.code, "TOKEN_EXPIRED");
  assert.ok(e.hint.includes("60"), "لازم يفكّر بالـ 60 يوم — ده مش واضح من الرسالة");
});

test("403 = التلميح بيحط الـ URN **الأول** لأنه السبب الأشهر", () => {
  const e = parseError(F.ERR_403, 403);
  assert.strictEqual(e.code, "FORBIDDEN");
  const urnPos = e.hint.indexOf("urn:li:person");
  const scopePos = e.hint.indexOf("w_member_social");
  assert.ok(urnPos !== -1 && scopePos !== -1);
  assert.ok(urnPos < scopePos, "الـ URN لازم ييجي قبل الصلاحيات في الترتيب");
});

test("422 = المحتوى مرفوض", () => {
  assert.strictEqual(parseError(F.ERR_422, 422).code, "UNPROCESSABLE");
});

test("429 = حد الاستخدام", () => {
  assert.strictEqual(parseError({}, 429).code, "RATE_LIMIT");
});

test("أي كود تاني بيرجع API_ERROR من غير ما يبلع الرسالة", () => {
  const e = parseError({ message: "حاجة غريبة" }, 500);
  assert.strictEqual(e.code, "API_ERROR");
  assert.ok(e.message.includes("حاجة غريبة"));
});

// ═════════════════════════════════════════════════════════════════════════
section("الصلاحيات — مصدر واحد (درس سيشن 10)");

test("ALL_SCOPES فيها الأربعة المطلوبين", () => {
  for (const s of ["openid", "profile", "email", "w_member_social"]) {
    assert.ok(ALL_SCOPES.includes(s), `${s} ناقصة`);
  }
});

test("🔴 مفيش صلاحية مقفولة في القايمة المطلوبة", () => {
  // القايمة دي بتتطلب مرة واحدة. لو دخلت فيها صلاحية مقفولة،
  // رحلة الـ OAuth كلها بتفشل وأبانوب مش هيعرف السبب
  for (const closed of Object.keys(CLOSED_SCOPES)) {
    assert.ok(!ALL_SCOPES.includes(closed), `${closed} مقفولة ومع ذلك في ALL_SCOPES!`);
  }
});

test("الصلاحيات الملغية موثّقة بسبب الإلغاء", () => {
  assert.ok(CLOSED_SCOPES.r_liteprofile.includes("ملغية"));
  assert.ok(CLOSED_SCOPES.r_member_social.includes("مقفولة"));
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
