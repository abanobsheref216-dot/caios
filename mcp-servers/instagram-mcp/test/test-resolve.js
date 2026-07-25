/**
 * اختبارات اكتشاف الحساب والصلاحيات — SESSION_10
 *
 * ⚠️ **مفيش شبكة هنا خالص** — نفس قاعدة سيشن 09.
 * وكل فحص للأخطاء بـ predicate على `err.code` مش regex على الرسالة
 * (درس سيشن 08: `assert.throws` بيقارن بالـ `message` ورسايلنا عربي).
 */

import assert from "assert";
import {
  buildAccountsRequest,
  buildTokenDebugRequest,
  parseAccounts,
  parseTokenDebug,
  detectWrongApiPath,
  SCOPES,
  ALL_SCOPES,
  DEFAULT_VERSION,
} from "../api.js";
import { redact } from "../client.js";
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
    console.log(`  ❌ ${name}`);
    console.log(`     ${err.message}`);
  }
}

function section(t) {
  console.log(`\n${"─".repeat(64)}\n  ${t}\n${"─".repeat(64)}`);
}

const TOKEN = "EAAtest123456789";

// ═════════════════════════════════════════════════════════════════════════
section("بناء الطلبات");

test("buildAccountsRequest بيطلب الحقل المتداخل بتاع انستجرام", () => {
  const { url } = buildAccountsRequest({ token: TOKEN });
  const u = new URL(url);
  assert.ok(u.pathname.endsWith("/me/accounts"), `path غلط: ${u.pathname}`);
  const fields = u.searchParams.get("fields");
  assert.ok(
    fields.includes("instagram_business_account{id,username,name}"),
    `مفيش الحقل المتداخل: ${fields}`,
  );
});

test("buildAccountsRequest بيستخدم الإصدار الافتراضي", () => {
  const { url } = buildAccountsRequest({ token: TOKEN });
  assert.ok(url.includes(`/${DEFAULT_VERSION}/`), url);
});

test("buildAccountsRequest بيحترم إصدار مخصص", () => {
  const { url } = buildAccountsRequest({ token: TOKEN, version: "v19.0" });
  assert.ok(url.includes("/v19.0/"), url);
});

test("من غير توكن بيرمي NO_TOKEN", () => {
  assert.throws(
    () => buildAccountsRequest({ token: null }),
    (err) => err.code === "NO_TOKEN",
  );
});

test("🔒 التوكن بيتشال من URL الـ accounts", () => {
  const { url } = buildAccountsRequest({ token: TOKEN });
  const r = redact(url);
  assert.ok(!r.includes(TOKEN), "التوكن ظاهر في الـ redacted URL");
  assert.ok(r.includes("access_token=***"), r);
});

test("🔒 debug_token فيه التوكن مرتين — الاتنين بيتشالوا", () => {
  const { url } = buildTokenDebugRequest({ token: TOKEN });
  assert.ok(url.includes("input_token="), "مفيش input_token");
  const r = redact(url);
  assert.ok(!r.includes(TOKEN), `التوكن لسه ظاهر: ${r}`);
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل الصفحات");

test("صفحة واحدة مربوطة بترجع الـ Account ID مش الـ Page ID", () => {
  const [p] = parseAccounts(F.ACCOUNTS_ONE);
  assert.strictEqual(p.linked, true);
  assert.strictEqual(p.accountId, "17841400000000001");
  assert.strictEqual(p.pageId, "102938475610293");
  assert.notStrictEqual(p.accountId, p.pageId, "خلط الـ Account ID بالـ Page ID");
  assert.strictEqual(p.username, "abanob.dev");
});

test("⚠️ الصفحات غير المربوطة بترجع كمان — مبتتفلترش", () => {
  const pages = parseAccounts(F.ACCOUNTS_MIXED);
  assert.strictEqual(pages.length, 3, "اتفلترت صفحات — ده بيخفي معلومة مهمة");
  assert.strictEqual(pages.filter((p) => p.linked).length, 1);
});

test("`instagram_business_account: null` بيتعامل زي الغايب", () => {
  const pages = parseAccounts(F.ACCOUNTS_MIXED);
  const nulled = pages.find((p) => p.pageId === "333333333333333");
  assert.strictEqual(nulled.linked, false);
  assert.strictEqual(nulled.accountId, null);
});

test("اتنين مربوطين بيرجعوا الاتنين — الاختيار مش شغل الـ parser", () => {
  const linked = parseAccounts(F.ACCOUNTS_TWO_LINKED).filter((p) => p.linked);
  assert.strictEqual(linked.length, 2);
  assert.notStrictEqual(linked[0].accountId, linked[1].accountId);
});

test("مفيش ولا صفحة مربوطة → قايمة فيها صفحات بس linked=false", () => {
  const pages = parseAccounts(F.ACCOUNTS_NONE_LINKED);
  assert.strictEqual(pages.length, 1);
  assert.strictEqual(pages.every((p) => !p.linked), true);
});

test("قايمة فاضية مش خطأ — التمييز بين «مفيش صفحات» و«رد مكسور»", () => {
  assert.deepStrictEqual(parseAccounts(F.ACCOUNTS_EMPTY), []);
});

test("⚠️ App token بالغلط بيرمي BAD_RESPONSE بتلميحة عن نوع التوكن", () => {
  assert.throws(
    () => parseAccounts(F.ACCOUNTS_WRONG_TOKEN_TYPE),
    (err) => err.code === "BAD_RESPONSE" && /User token/i.test(err.hint ?? ""),
  );
});

test("الـ IDs بترجع strings — الأرقام دي أطول من Number.MAX_SAFE_INTEGER", () => {
  const [p] = parseAccounts(F.ACCOUNTS_ONE);
  assert.strictEqual(typeof p.accountId, "string");
  assert.strictEqual(typeof p.pageId, "string");
});

// ═════════════════════════════════════════════════════════════════════════
section("تحليل التوكن والصلاحيات");

test("توكن كامل → مفيش أي ناقص", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_FULL);
  assert.strictEqual(d.valid, true);
  assert.deepStrictEqual(d.missing.read, []);
  assert.deepStrictEqual(d.missing.insights, []);
  assert.deepStrictEqual(d.missing.publish, []);
});

test("⚠️ توكن سيشن 09 (قراية بس) بيبان إن النشر ناقص", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_READ_ONLY);
  assert.strictEqual(d.valid, true);
  assert.deepStrictEqual(d.missing.read, []);
  assert.deepStrictEqual(d.missing.insights, []);
  assert.deepStrictEqual(d.missing.publish, ["instagram_content_publish"]);
});

test("توكن قصير المدى بيبان بأقل من 7 أيام", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_SHORT);
  assert.ok(d.daysLeft !== null && d.daysLeft < 7, `daysLeft=${d.daysLeft}`);
});

test("توكن 60 يوم بيبان طويل المدى", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_FULL);
  assert.ok(d.daysLeft >= 58, `daysLeft=${d.daysLeft}`);
});

test("⚠️ `expires_at: 0` معناها مبيخلصش — مش خلص (فخ سيشن 09 تاني)", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_NEVER_EXPIRES);
  assert.strictEqual(d.neverExpires, true);
  assert.strictEqual(d.expiresAt, null);
  assert.strictEqual(d.daysLeft, null, "0 اتحسبت كتاريخ انتهاء في 1970");
});

test("توكن ميت → valid=false", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_INVALID);
  assert.strictEqual(d.valid, false);
});

test("توكن ميت من غير scopes مبيرميش — بيرجّع الناقص كله", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_INVALID);
  assert.deepStrictEqual(d.missing.read, SCOPES.read);
});

test("رد من غير `data` بيرمي BAD_RESPONSE", () => {
  assert.throws(
    () => parseTokenDebug({}),
    (err) => err.code === "BAD_RESPONSE",
  );
});

test("`scopes` غايبة بتتعامل كقايمة فاضية مش بترمي", () => {
  const d = parseTokenDebug({ data: { is_valid: true } });
  assert.deepStrictEqual(d.granted, []);
});

// ═════════════════════════════════════════════════════════════════════════
section("🔴 اكتشاف الواجهة الغلط");

test("توكن Instagram-Login بيتمسك من بادئة الصلاحيات", () => {
  const w = detectWrongApiPath(F.TOKEN_DEBUG_WRONG_API.data.scopes);
  assert.ok(w, "معرفش يفرّق بين الواجهتين");
  assert.strictEqual(w.detected, true);
  assert.strictEqual(w.scopes.length, 5);
});

test("توكن Facebook-Login السليم مش بيتعلّم غلط", () => {
  assert.strictEqual(detectWrongApiPath(F.TOKEN_DEBUG_FULL.data.scopes), null);
});

test("قايمة فاضية → null مش اكتشاف كاذب", () => {
  assert.strictEqual(detectWrongApiPath([]), null);
  assert.strictEqual(detectWrongApiPath(), null);
});

test("⚠️ `instagram_basic` مش بيتلغبط مع `instagram_business_basic`", () => {
  assert.strictEqual(detectWrongApiPath(["instagram_basic"]), null);
  assert.ok(detectWrongApiPath(["instagram_business_basic"]));
});

test("⚠️ الفحص على البادئة — صلاحية جديدة مبتقدمش الكشف", () => {
  const w = detectWrongApiPath(["instagram_business_something_new_2027"]);
  assert.ok(w, "قايمة ثابتة كانت هتفوّت الصلاحية الجديدة");
});

test("التلميحة بتسمّي الخطوة الصح في الداشبورد", () => {
  const w = detectWrongApiPath(["instagram_business_basic"]);
  assert.ok(/Facebook login/i.test(w.hint), `التلميحة مش بتقول يعمل إيه: ${w.hint}`);
});

test("🔴 parseTokenDebug بيوصّل الاكتشاف — مش بس بيقول valid", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_WRONG_API);
  assert.strictEqual(d.valid, true, "التوكن ده صالح فعلاً — دي كل الخطورة");
  assert.ok(d.wrongApi, "توكن صالح على واجهة غلط عدّى من غير علامة");
});

test("⚠️ الواجهة الغلط بتبان رغم إن كل الصلاحيات مكتملة عندها", () => {
  const d = parseTokenDebug(F.TOKEN_DEBUG_WRONG_API);
  // كل المؤشرات التانية هتقول "ناقص" — والسبب الحقيقي مش النقص
  assert.ok(d.missing.read.length > 0, "المقارنة العادية بتقول ناقص");
  assert.ok(d.wrongApi, "لازم السبب الحقيقي يوصل قبل رسالة النقص");
});

test("توكن سليم → wrongApi = null", () => {
  assert.strictEqual(parseTokenDebug(F.TOKEN_DEBUG_FULL).wrongApi, null);
});

// ═════════════════════════════════════════════════════════════════════════
section("ثبات قايمة الصلاحيات");

test("ALL_SCOPES بتجمع التلات مجموعات من غير تكرار", () => {
  assert.strictEqual(ALL_SCOPES.length, new Set(ALL_SCOPES).size, "فيه صلاحية مكررة");
  assert.strictEqual(
    ALL_SCOPES.length,
    SCOPES.read.length + SCOPES.insights.length + SCOPES.publish.length,
  );
});

test("⚠️ صلاحية النشر موجودة في القايمة — عشان متتعملش رحلة Meta مرتين", () => {
  assert.ok(
    ALL_SCOPES.includes("instagram_content_publish"),
    "من غيرها أبانوب هيعيد الإعداد كله وقت النشر",
  );
});

test("`pages_show_list` موجودة — من غيرها /me/accounts بيرجع فاضي", () => {
  assert.ok(ALL_SCOPES.includes("pages_show_list"));
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
