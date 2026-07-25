/**
 * اختبارات طبقة الـ Graph API — SESSION_09
 *
 * ⚠️ **مفيش شبكة هنا خالص.** كل حاجة إما بناء URL أو parse لـ fixture.
 * ده مش تقشّف — الـ sandbox محجوب عن `graph.facebook.com` زي ما هو
 * محجوب عن جوجل ويوتيوب من سيشن 05.
 *
 * ─── درس سيشن 08 متطبّق هنا ─────────────────────────────────────────────
 * **متستخدمش `assert.throws(fn, /نص/)`** — بيقارن الـ regex بالـ
 * `message`، ورسايلنا عربي. 4 اختبارات وقعت على كود سليم في سيشن 08
 * بسبب كده. كل فحص للأخطاء هنا بيتعمل بـ predicate على `err.code`.
 */

import assert from "assert";
import {
  buildProfileRequest,
  buildMediaRequest,
  buildAccountInsightsRequest,
  buildMediaInsightsRequest,
  buildCommentsRequest,
  buildTagsRequest,
  parseProfile,
  parseMediaList,
  parseMediaItem,
  parseInsights,
  parseComments,
  parseError,
  INSIGHT_METRICS,
  DEFAULT_VERSION,
} from "../api.js";
import { redact, readConfig } from "../client.js";
import * as F from "./fixtures/graph-responses.js";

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

const TOKEN = "EAAtest123";
const ACCT = "17841400000000000";

// ═════════════════════════════════════════════════════════════════════════
section("بناء الطلبات");

test("الـ profile بياخد كل الحقول والتوكن", () => {
  const { url } = buildProfileRequest({ accountId: ACCT, token: TOKEN });
  const u = new URL(url);
  assert.ok(u.pathname.includes(ACCT));
  assert.ok(u.pathname.includes(DEFAULT_VERSION));
  assert.ok(u.searchParams.get("fields").includes("followers_count"));
  assert.strictEqual(u.searchParams.get("access_token"), TOKEN);
});

test("الإصدار بيتغيّر من غير تعديل كود", () => {
  const { url } = buildProfileRequest({ accountId: ACCT, token: TOKEN, version: "v18.0" });
  assert.ok(url.includes("/v18.0/"));
  assert.ok(!url.includes(DEFAULT_VERSION));
});

test("limit بيتحبس في المدى", () => {
  assert.ok(new URL(buildMediaRequest({ accountId: ACCT, token: TOKEN, limit: 999 }).url)
    .searchParams.get("limit") === "25");
  assert.ok(new URL(buildMediaRequest({ accountId: ACCT, token: TOKEN, limit: -5 }).url)
    .searchParams.get("limit") === "1");
  // تعليقات مداها أوسع
  assert.ok(new URL(buildCommentsRequest({ mediaId: "1", token: TOKEN, limit: 50 }).url)
    .searchParams.get("limit") === "50");
});

test("limit مش رقم بيرجع للافتراضي مش NaN", () => {
  const u = new URL(buildMediaRequest({ accountId: ACCT, token: TOKEN, limit: "كتير" }).url);
  assert.strictEqual(u.searchParams.get("limit"), "10");
});

test("القيم الفاضية مبتتكتبش في الـ query", () => {
  const u = new URL(
    buildAccountInsightsRequest({ accountId: ACCT, token: TOKEN, since: "", until: null }).url,
  );
  assert.ok(!u.searchParams.has("since"));
  assert.ok(!u.searchParams.has("until"));
});

test("المقاييس بتتحول لـ comma-separated", () => {
  const u = new URL(
    buildMediaInsightsRequest({ mediaId: "9", token: TOKEN, metrics: ["reach", "saved"] }).url,
  );
  assert.strictEqual(u.searchParams.get("metric"), "reach,saved");
});

test("الـ legacy metrics فيها impressions والافتراضية لأ", () => {
  assert.ok(INSIGHT_METRICS.media_legacy.includes("impressions"));
  assert.ok(!INSIGHT_METRICS.media.includes("impressions"));
});

test("tags بيروح على /tags مش /mentions", () => {
  const u = new URL(buildTagsRequest({ accountId: ACCT, token: TOKEN }).url);
  assert.ok(u.pathname.endsWith("/tags"));
});

test("مفيش توكن → NO_TOKEN", () => {
  throwsCode(() => buildProfileRequest({ accountId: ACCT, token: null }), "NO_TOKEN");
});

test("مفيش ID → NO_ACCOUNT_ID (والـ ID بيتفحص قبل التوكن)", () => {
  throwsCode(() => buildProfileRequest({ accountId: null, token: null }), "NO_ACCOUNT_ID");
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل البروفايل");

test("البروفايل بيتحلل كامل", () => {
  const p = parseProfile(F.PROFILE);
  assert.strictEqual(p.username, "abanob.dev");
  assert.strictEqual(p.followers, 4820);
  assert.strictEqual(p.mediaCount, 96);
  assert.strictEqual(p.source, "graph");
});

test("رد من غير id بيرمي BAD_RESPONSE", () => {
  throwsCode(() => parseProfile({ username: "x" }), "BAD_RESPONSE");
});

test("الحقول الناقصة بترجع null مش undefined", () => {
  const p = parseProfile({ id: "1" });
  assert.strictEqual(p.followers, null);
  assert.strictEqual(p.website, null);
  // مهم: JSON.stringify بيشيل undefined فالـ AI مكانش هيشوف الحقل أصلاً
  assert.ok("followers" in JSON.parse(JSON.stringify(p)));
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل المنشورات — الفرق بين 0 و null");

test("قايمة المنشورات بتتحلل بالـ cursor", () => {
  const { posts, nextCursor, hasMore } = parseMediaList(F.MEDIA_LIST);
  assert.strictEqual(posts.length, 3);
  assert.strictEqual(nextCursor, "QVFI_after_cursor");
  assert.strictEqual(hasMore, true);
});

test("مفيش `next` → hasMore false حتى لو في cursor", () => {
  const { hasMore, nextCursor } = parseMediaList(F.MEDIA_LAST_PAGE);
  assert.strictEqual(hasMore, false);
  assert.strictEqual(nextCursor, "y");
});

test("⚠️ صفر لايك بيفضل 0 مش null", () => {
  const p = parseMediaItem(F.MEDIA_LIST.data[1]);
  assert.strictEqual(p.likes, 0);
  assert.notStrictEqual(p.likes, null);
});

test("⚠️ لايك ناقص بيبقى null مش 0", () => {
  const p = parseMediaItem(F.MEDIA_LIST.data[2]);
  assert.strictEqual(p.likes, null);
});

test("⚠️ التفاعل بيتحسب صح لما حقل واحد بس ناقص", () => {
  // likes ناقص، comments = 12 → 12 مش null ومش NaN
  const p = parseMediaItem(F.MEDIA_LIST.data[2]);
  assert.strictEqual(p.engagement, 12);
});

test("⚠️ التفاعل null بس لما الاتنين ناقصين", () => {
  assert.strictEqual(parseMediaItem({ id: "x" }).engagement, null);
  assert.strictEqual(parseMediaItem({ id: "x", like_count: 0 }).engagement, 0);
});

test("الصورة المصغّرة بتقع على media_url لو مفيش thumbnail", () => {
  assert.ok(parseMediaItem(F.MEDIA_LIST.data[0]).thumbnail.endsWith("a.jpg"));
  assert.ok(parseMediaItem(F.MEDIA_LIST.data[2]).thumbnail.endsWith("c.jpg"));
});

test("رد فاضي مبيرميش — بيرجع قايمة فاضية", () => {
  assert.deepStrictEqual(parseMediaList({}).posts, []);
  assert.deepStrictEqual(parseMediaList(null).posts, []);
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل الإحصائيات — الشكلين");

test("الشكل القديم (values) بيتجمع", () => {
  const [reach] = parseInsights(F.INSIGHTS_SERIES);
  assert.strictEqual(reach.metric, "reach");
  assert.strictEqual(reach.series.length, 3);
  assert.strictEqual(reach.total, 1204 + 980 + 1533);
});

test("الشكل الأحدث (total_value) بيتقرا", () => {
  const [saved, shares] = parseInsights(F.INSIGHTS_TOTAL);
  assert.strictEqual(saved.total, 73);
  // ⚠️ صفر حقيقي مش null
  assert.strictEqual(shares.total, 0);
});

test("⚠️ صفر جوا السلسلة بيتحسب مش بيتبلع", () => {
  const views = parseInsights(F.INSIGHTS_SERIES)[1];
  assert.strictEqual(views.total, 88 + 0 + 45);
  assert.strictEqual(views.series[1].value, 0);
});

test("data فاضية بترجع [] مش خطأ", () => {
  assert.deepStrictEqual(parseInsights(F.INSIGHTS_EMPTY), []);
});

test("مقياس من غير values ولا total_value → total null", () => {
  const [m] = parseInsights({ data: [{ name: "x", period: "day" }] });
  assert.strictEqual(m.total, null);
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل التعليقات");

test("التعليقات بتتحلل", () => {
  const { comments, hasMore } = parseComments(F.COMMENTS);
  assert.strictEqual(comments.length, 2);
  assert.strictEqual(comments[0].username, "mina_k");
  assert.strictEqual(comments[0].likes, 4);
  assert.strictEqual(hasMore, true);
});

test("تعليق من غير like_count → null", () => {
  assert.strictEqual(parseComments(F.COMMENTS).comments[1].likes, null);
});

// ═════════════════════════════════════════════════════════════════════════
section("تحويل الأخطاء لخطوة عملية");

test("190/463 → التوكن انتهى، والرسالة الأصلية محفوظة", () => {
  const e = parseError(F.ERR_BAD_TOKEN, 400);
  assert.strictEqual(e.code, "FB_190");
  assert.ok(e.hint.includes("انتهت"));
  // ⚠️ النص الأصلي من Meta لازم يفضل — لو الـ hint غلط ده اللي هينقذ
  assert.ok(e.message.includes("Session has expired"));
});

test("100 → بيقترح تغيير الإصدار أو المقاييس", () => {
  const e = parseError(F.ERR_BAD_METRIC, 400);
  assert.strictEqual(e.code, "FB_100");
  assert.ok(e.hint.includes("IG_API_VERSION") || e.hint.includes("metrics"));
});

test("10 → بيسمّي الصلاحيات الناقصة بالاسم", () => {
  const e = parseError(F.ERR_NO_PERMISSION, 403);
  assert.ok(e.hint.includes("instagram_manage_insights"));
});

test("4 → حد الاستخدام", () => {
  assert.ok(parseError(F.ERR_RATE_LIMIT, 429).hint.includes("حد الاستخدام"));
});

test("كود مش معروف → مفيش hint بس الرسالة موجودة", () => {
  const e = parseError({ error: { message: "Something odd", code: 99999 } }, 500);
  assert.strictEqual(e.hint, null);
  assert.strictEqual(e.message, "Something odd");
});

test("body من غير error بيستخدم كود HTTP", () => {
  assert.ok(parseError({}, 502).message.includes("502"));
});

// ═════════════════════════════════════════════════════════════════════════
section("🔒 التوكن مبيتسربش");

test("redact بيشيل access_token", () => {
  const r = redact(`https://graph.facebook.com/v21.0/me?fields=id&access_token=${TOKEN}`);
  assert.ok(!r.includes(TOKEN), "التوكن لسه في النص!");
  assert.ok(r.includes("access_token=***"));
});

test("redact بيشيل input_token كمان (debug_token)", () => {
  const r = redact(`https://x/debug_token?input_token=${TOKEN}&access_token=${TOKEN}`);
  assert.ok(!r.includes(TOKEN));
});

test("redact بيسيب باقي الـ query زي ما هو", () => {
  const r = redact("https://x/y?fields=id,username&access_token=abc&limit=10");
  assert.ok(r.includes("fields=id,username"));
  assert.ok(r.includes("limit=10"));
});

test("redact بيتحمّل قيم فاضية", () => {
  assert.strictEqual(redact(null), "");
  assert.strictEqual(redact(undefined), "");
});

// ═════════════════════════════════════════════════════════════════════════
section("قراية الإعدادات");

test("ناقص كل حاجة → configured=false والناقص مسمّى", () => {
  const c = readConfig({});
  assert.strictEqual(c.configured, false);
  assert.deepStrictEqual(c.missing, ["INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_ACCOUNT_ID"]);
});

test("توكن بس → لسه مش configured", () => {
  const c = readConfig({ INSTAGRAM_ACCESS_TOKEN: TOKEN });
  assert.strictEqual(c.configured, false);
  assert.deepStrictEqual(c.missing, ["INSTAGRAM_ACCOUNT_ID"]);
});

test("⚠️ المسافات البيضا بتتشال — نسخ/لصق بيجيبها", () => {
  const c = readConfig({ INSTAGRAM_ACCESS_TOKEN: `  ${TOKEN}\n`, INSTAGRAM_ACCOUNT_ID: ` ${ACCT} ` });
  assert.strictEqual(c.token, TOKEN);
  assert.strictEqual(c.accountId, ACCT);
  assert.strictEqual(c.configured, true);
});

test("قيمة فاضية بتتعامل كناقصة مش كموجودة", () => {
  assert.strictEqual(readConfig({ INSTAGRAM_ACCESS_TOKEN: "   " }).token, null);
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
