/**
 * اختبارات طبقة الشبكة — SESSION_11
 *
 * ─── ليه الملف ده موجود أصلاً ───────────────────────────────────────────
 * سيشن 09 اختبر `redact(url)` وعدّى. لو نقلنا نفس الاختبارات هنا هتعدّي
 * كمان — **وهي مش بتختبر حاجة**، لأن التوكن في LinkedIn مش في الـ URL
 * أصلاً. اختبار بيعدّي على حماية بتحمي المكان الغلط أخطر من مفيش اختبار،
 * لأنه بيدي إحساس زائف بالأمان.
 *
 * فالاختبارات هنا بتتأكد من الحاجتين: إن `redactHeaders` بتمسك التوكن
 * فعلاً، وإن `redact(url)` لسه بتنفع للـ OAuth callback.
 */

import assert from "assert";
import { readFileSync } from "fs";
import { redact, redactHeaders, readConfig, linkedinFetch } from "../client.js";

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

async function testAsync(name, fn) {
  try {
    await fn();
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

const TOKEN = "AQV_super_secret_token_abcdef123456";

// ═════════════════════════════════════════════════════════════════════════
section("إخفاء الأسرار — في المكان الصح المرة دي");

test("🔴 redactHeaders بتمسح الـ Bearer token", () => {
  const out = redactHeaders({ authorization: `Bearer ${TOKEN}`, accept: "application/json" });
  assert.ok(!JSON.stringify(out).includes(TOKEN), "التوكن تسرّب في الهيدرز!");
  assert.ok(out.authorization.includes("Bearer"), "الشكل لازم يفضل باين عشان الـ debugging");
  assert.strictEqual(out.accept, "application/json", "الهيدرز العادية مبتتلمسش");
});

test("بتشتغل مع Headers object الحقيقي", () => {
  const h = new Headers({ authorization: `Bearer ${TOKEN}` });
  assert.ok(!JSON.stringify(redactHeaders(h)).includes(TOKEN));
});

test("الأصل مبيتغيّرش — الطلب لازم يفضل شغال", () => {
  const orig = { authorization: `Bearer ${TOKEN}` };
  redactHeaders(orig);
  assert.strictEqual(orig.authorization, `Bearer ${TOKEN}`);
});

test("cookie و أي حقل فيه token/secret بيتمسحوا", () => {
  const out = redactHeaders({ cookie: "s=1", "x-refresh-token": "abc", "x-client-secret": "d" });
  assert.strictEqual(out.cookie, "***");
  assert.strictEqual(out["x-refresh-token"], "***");
  assert.strictEqual(out["x-client-secret"], "***");
});

test("redact(url) لسه بتنفع — الـ OAuth callback فيه `code`", () => {
  const u = "https://example.com/cb?code=SECRET123&state=x";
  const out = redact(u);
  assert.ok(!out.includes("SECRET123"));
  assert.ok(out.includes("state=x"), "الباراميترات العادية مبتتلمسش");
});

test("🔴 redact(url) **مش** بتحمي طلبات LinkedIn — وده متوقع", () => {
  // الاختبار ده بيوثّق الفجوة عشان محدش يفتكر إن redact كفاية
  const url = "https://api.linkedin.com/rest/posts";
  assert.strictEqual(redact(url), url, "مفيش حاجة تتمسح — التوكن في الهيدر");
});

// ═════════════════════════════════════════════════════════════════════════
section("الإعدادات");

test("بتقص المسافات", () => {
  const c = readConfig({
    LINKEDIN_ACCESS_TOKEN: `  ${TOKEN}\n`,
    LINKEDIN_PERSON_URN: " urn:li:person:X1 ",
  });
  assert.strictEqual(c.token, TOKEN);
  assert.strictEqual(c.personUrn, "urn:li:person:X1");
  assert.strictEqual(c.configured, true);
});

test("قيمة فاضية بتتعامل كناقصة مش كموجودة", () => {
  assert.strictEqual(readConfig({ LINKEDIN_ACCESS_TOKEN: "   " }).token, null);
});

test("🔴 التلات أسماء مقبولة — درس سيشن 09", () => {
  // القيمة الصح في الاسم الغلط = ساعات تشخيص في المكان الغلط
  for (const key of ["LINKEDIN_PERSON_URN", "LINKEDIN_PERSON_ID", "LINKEDIN_PROFILE_ID"]) {
    assert.strictEqual(
      readConfig({ [key]: "urn:li:person:X" }).personUrn,
      "urn:li:person:X",
      `${key} مش مقبول — ولو ده الاسم اللي أبانوب لقاه في .env.example هيفشل صامت`,
    );
  }
});

/**
 * 🔴 الاختبار ده هو **العلاج الحقيقي** لنمط اتكرر 5 مرات في المشروع.
 *
 * قاعدة سيشن 10 كانت: «أي حقيقة مكتوبة في أكتر من مكان هتتفرّق. لو
 * مقدرتش تخليها مصدر واحد، حط اختبار بيقارن النسخ.»
 *
 * `.env.example` **مينفعش** يستورد من `client.js` (ملف نصي لمستخدم).
 * فبنقارن. لو حد ضاف اسم جديد في الملف من غير ما يدعمه في الكود،
 * الاختبار ده بيقع — بدل ما أبانوب يقع.
 */
test("🔴 كل اسم في .env.example مدعوم في readConfig", () => {
  const envPath = new URL("../../../config/.env.example", import.meta.url);
  let text;
  try {
    text = readFileSync(envPath, "utf8");
  } catch {
    console.log("     (اتخطى — .env.example مش موجود)");
    return;
  }

  const declared = [...text.matchAll(/^#?\s*(LINKEDIN_[A-Z_]+)\s*=/gm)].map((m) => m[1]);
  const identity = declared.filter((k) => /(URN|PERSON_ID|PROFILE_ID)$/.test(k));

  assert.ok(identity.length > 0, ".env.example مفيهوش اسم للهوية خالص");

  for (const key of identity) {
    assert.strictEqual(
      readConfig({ [key]: "urn:li:person:Z" }).personUrn,
      "urn:li:person:Z",
      `\`${key}\` مكتوب في .env.example بس readConfig مبيقراهوش — ده فشل صامت`,
    );
  }
});

test("الـ sub الخام بيتصلّح تلقائياً وبيتعلّم إنه اتصلّح", () => {
  const c = readConfig({ LINKEDIN_PERSON_URN: "AbC123" });
  assert.strictEqual(c.personUrn, "urn:li:person:AbC123");
  assert.strictEqual(c.urnWasCoerced, true, "لازم يتعلّم عشان الـ status تقول يظبطها في .env");
});

test("الـ URN الكامل مبيتعلّمش إنه اتصلّح", () => {
  assert.strictEqual(readConfig({ LINKEDIN_PERSON_URN: "urn:li:person:X" }).urnWasCoerced, false);
});

test("`missing` بتقول الناقص بالاسم", () => {
  assert.deepStrictEqual(readConfig({}).missing, [
    "LINKEDIN_ACCESS_TOKEN",
    "LINKEDIN_PERSON_URN",
  ]);
});

// ═════════════════════════════════════════════════════════════════════════
section("الشبكة — بـ fetch مزيّف");

await testAsync("🔴 بيرجّع الهيدرز مش الـ body بس", async () => {
  // لو رجّعنا الـ body بس زي graphFetch بتاع سيشن 09، كل نشرة ناجحة
  // هتبان كأنها رجّعت لا حاجة — والـ AI هيعيد وينشر مرتين
  const fake = async () =>
    new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:1" } });
  const res = await linkedinFetch({ url: "https://x", method: "POST" }, { fetchImpl: fake });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.headers.get("x-restli-id"), "urn:li:share:1");
});

await testAsync("body فاضي على 201 حالة عادية مش خطأ", async () => {
  const fake = async () => new Response("", { status: 201 });
  const res = await linkedinFetch({ url: "https://x" }, { fetchImpl: fake });
  assert.deepStrictEqual(res.body, {});
});

await testAsync("الخطأ بيتترجم لكود صح", async () => {
  const fake = async () =>
    new Response(JSON.stringify({ message: "expired" }), { status: 401 });
  await assert.rejects(
    linkedinFetch({ url: "https://x" }, { fetchImpl: fake }),
    (err) => err.code === "TOKEN_EXPIRED",
  );
});

await testAsync("رد مش JSON بيرمي BAD_JSON مع عيّنة", async () => {
  const fake = async () => new Response("<html>login</html>", { status: 200 });
  await assert.rejects(
    linkedinFetch({ url: "https://x" }, { fetchImpl: fake }),
    (err) => err.code === "BAD_JSON" && err.hint.includes("html"),
  );
});

await testAsync("الـ timeout بيرمي TIMEOUT مش NETWORK", async () => {
  const fake = async (_u, { signal }) =>
    new Promise((_, rej) => signal.addEventListener("abort", () => rej(new DOMException("x", "AbortError"))));
  await assert.rejects(
    linkedinFetch({ url: "https://x" }, { fetchImpl: fake, timeoutMs: 20 }),
    (err) => err.code === "TIMEOUT",
  );
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
