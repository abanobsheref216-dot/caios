/**
 * اختبارات جلب الصفحات — SESSION_08
 *
 * ─── الـ fixtures متسخة عن قصد ──────────────────────────────────────────
 * درس سيشن 06: **الـ fixture لازم يشبه المدخل الحقيقي، مش يشبه اللي بيخلي
 * الاختبار يعدّي.** صفحة ويب حقيقية فيها scripts، تعليقات، nav، تذييل،
 * كيانات HTML، وسوم مش مقفولة، ومحتوى عربي جنب إنجليزي.
 *
 * ─── واللي منقدرش نتحقق منه موسوم ──────────────────────────────────────
 * درس سيشن 07: الـ sandbox محجوب عن الشبكة، فمفيش اختبار هنا بيعمل
 * `fetch` حقيقي. كل اللي بنختبره هو **الـ parser والحماية** — والاتنين
 * دول اللي فيهم المنطق أصلاً. `fetchPage` بتاخد `fetchImpl` عشان
 * الاختبار يحقن رد مزيّف من غير شبكة.
 */

import assert from "assert";
import {
  htmlToText,
  extractTitle,
  extractDescription,
  extractMainText,
  assessQuality,
  assertSafeUrl,
  fetchPage,
  FetchError,
} from "../fetch.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    const r = fn();
    if (r instanceof Promise) throw new Error("استخدم testAsync للاختبارات غير المتزامنة");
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

// ─── Fixture: صفحة "حقيقية" ──────────────────────────────────────────────

const DIRTY_PAGE = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <title>إزاي تبني MCP server &mdash; دليل عملي</title>
  <meta name="description" content="شرح خطوة بخطوة لبناء MCP server بالـ Node.js">
  <meta property="og:description" content="نسخة الـ og">
  <script>window.dataLayer = [{"page":"article","secret":"متظهرش"}];</script>
  <style>.hidden{display:none} body{font-family:"Cairo"}</style>
</head>
<body>
  <nav><a href="/">الرئيسية</a> · <a href="/about">من نحن</a> · <a href="/contact">اتصل بنا</a></nav>
  <header><h1>الموقع</h1></header>
  <!-- تعليق مالوش لازمة -->
  <article>
    <h1>إزاي تبني MCP server</h1>
    <p>الـ MCP بروتوكول مفتوح بيوحّد إزاي التطبيقات بتدي context للنماذج.</p>
    <p>أول خطوة: <code>npm install @modelcontextprotocol/sdk</code> &amp; بعدين تعمل server.</p>
    <ul>
      <li>الأداة بتتعرّف بـ inputSchema</li>
      <li>الرد بيرجع كـ content array
      <li>الـ stdout محجوز للبروتوكول
    </ul>
    <blockquote>القاعدة: الـ server مبيلخّصش &mdash; الـ AI بيفكّر.</blockquote>
    <p>الـ server بيشتغل على stdio: بيقرا JSON-RPC من الـ stdin وبيكتب الرد على
    الـ stdout. علشان كده أي <code>console.log</code> بيخرّب البروتوكول — كل الـ
    logs لازم تروح على stderr. ده أكتر غلط بيتكرر في أول server لأي حد.</p>
    <p>الـ inputSchema بيتكتب بـ JSON Schema عادي، والـ AI بيقراه عشان يعرف
    الـ tool بتاخد إيه. الوصف مش تزيين — ده اللي بيحدد الـ AI هينادي الأداة
    امتى أصلاً، فوصف مبهم معناه أداة مش بتتنادي أو بتتنادي في الوقت الغلط.</p>
    <p>وأخيراً: خلّي كل tool ترجّع رسالة خطأ بتقول الخطوة الجاية مش بس إن في
    غلط. الـ AI هو اللي هيقرا الرسالة، وهو قادر يتصرف لو عرف يعمل إيه.</p>
  </article>
  <aside>إعلان</aside>
  <footer>جميع الحقوق محفوظة &copy; 2026</footer>
  <script src="/analytics.js"></script>
</body>
</html>`;

// صفحة SPA — الفخ اللي `quality: "empty"` موجود عشانه
const SPA_PAGE = `<!DOCTYPE html><html><head><title>تطبيق</title>
<script src="/bundle.js"></script></head>
<body><div id="root"></div><noscript>محتاج JavaScript</noscript></body></html>`;

// الفخ: <article> حوالين teaser والمقالة الحقيقية بره
const TEASER_PAGE = `<html><head><title>خبر</title></head><body>
<article><p>ملخص قصير.</p></article>
<div class="entry-content">
<p>${"النص الحقيقي بتاع المقالة بيبدأ هنا وبيكمل لفقرات طويلة. ".repeat(20)}</p>
</div></body></html>`;

// ─── htmlToText ──────────────────────────────────────────────────────────

section("htmlToText");

test("بيشيل الـ script بمحتواه", () => {
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(!t.includes("dataLayer"), "كود الـ script ظهر في النص");
  assert.ok(!t.includes("متظهرش"), "محتوى الـ script ظهر في النص");
});

test("بيشيل الـ style بمحتواه", () => {
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(!t.includes("display:none"), "الـ CSS ظهر");
  assert.ok(!t.includes("Cairo"), "اسم الخط ظهر");
});

test("بيشيل التعليقات", () => {
  assert.ok(!htmlToText(DIRTY_PAGE).includes("مالوش لازمة"));
});

test("بيشيل nav و footer و aside", () => {
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(!t.includes("اتصل بنا"), "الـ nav ظهر");
  assert.ok(!t.includes("جميع الحقوق"), "الـ footer ظهر");
  assert.ok(!t.includes("إعلان"), "الـ aside ظهر");
});

test("بيفكّ الكيانات", () => {
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(t.includes("—") || t.includes("&"), "الكيانات متفكّتش");
  assert.ok(!t.includes("&mdash;"), "الكيان فضل خام");
  assert.ok(!t.includes("&amp;"), "&amp; فضل خام");
});

test("بيحوّل li لبنود", () => {
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(/- الأداة بتتعرّف/.test(t), "الـ li متحولش لبند");
});

test("بيتعامل مع li مش مقفولة", () => {
  // ⚠️ ده مش fixture متسخ لوجه القذارة — HTML5 بيسمح بـ <li> من غير قفل،
  //    وصفحات كتير بتستغل ده. لو الـ parser بيعتمد على `</li>` هيلزقهم.
  const t = htmlToText(DIRTY_PAGE);
  assert.ok(t.includes("الرد بيرجع كـ content array"), "البند التاني ضاع");
  assert.ok(t.includes("الـ stdout محجوز"), "البند التالت ضاع");
});

test("مبيسيبش أكتر من سطرين فاضيين", () => {
  assert.ok(!/\n{3,}/.test(htmlToText(DIRTY_PAGE)), "في فراغ زيادة");
});

test("مبيسيبش وسوم", () => {
  assert.ok(!/<[a-z]/i.test(htmlToText(DIRTY_PAGE)), "في وسم فاضل");
});

test("بيرجّع نص فاضي للمدخل الفاضي", () => {
  assert.strictEqual(htmlToText(""), "");
  assert.strictEqual(htmlToText(null), "");
  assert.strictEqual(htmlToText(undefined), "");
});

// ─── extractTitle / extractDescription ──────────────────────────────────

section("العنوان والوصف");

test("بيطلّع العنوان من <title> ويفك كياناته", () => {
  assert.strictEqual(extractTitle(DIRTY_PAGE), "إزاي تبني MCP server — دليل عملي");
});

test("بيرجع لـ <h1> لما مفيش <title>", () => {
  assert.strictEqual(extractTitle("<html><body><h1>عنوان بديل</h1></body></html>"), "عنوان بديل");
});

test("بيرجّع null لما مفيش الاتنين", () => {
  assert.strictEqual(extractTitle("<html><body><p>لا ده ولا ده</p></body></html>"), null);
});

test("بيفضّل description على og:description", () => {
  // الترتيب مقصود: `description` أدق للمقالة، و `og:` متظبّط للمشاركة
  assert.strictEqual(
    extractDescription(DIRTY_PAGE),
    "شرح خطوة بخطوة لبناء MCP server بالـ Node.js",
  );
});

test("بيمسك الـ meta بترتيب الحقول المعكوس", () => {
  // ⚠️ الترتيب `content` قبل `name` شرعي تماماً في HTML — والـ regex
  //    الواحد بيفوّته. ده السبب في وجود نمطين.
  const html = `<meta content="وصف معكوس" name="description">`;
  assert.strictEqual(extractDescription(html), "وصف معكوس");
});

test("بيرجّع null لما مفيش وصف", () => {
  assert.strictEqual(extractDescription("<html></html>"), null);
});

// ─── extractMainText ────────────────────────────────────────────────────

section("استخراج جسم المقالة");

test("بيفضّل <article> لما يكون هو المحتوى", () => {
  const r = extractMainText(DIRTY_PAGE);
  assert.strictEqual(r.extractedFrom, "article");
  assert.ok(r.text.includes("بروتوكول مفتوح"), "نص المقالة ضاع");
});

test("بيرجع للصفحة كلها لما الـ <article> teaser", () => {
  // ⚠️ الفخ ده حقيقي: مواقع أخبار كتير بتحط <article> على الملخص
  //    والمقالة في div تاني. لو أخدنا <article> أعمى هنرجّع سطر.
  const r = extractMainText(TEASER_PAGE);
  assert.ok(r.text.length > 500, `النص قصير: ${r.text.length}`);
  assert.ok(r.text.includes("النص الحقيقي"), "المقالة الحقيقية ضاعت");
});

test("بيرجّع طول الصفحة كلها للمقارنة", () => {
  const r = extractMainText(DIRTY_PAGE);
  assert.ok(r.fullLength >= r.text.length, "fullLength أقل من المستخرَج");
});

test("صفحة SPA بترجع شبه فاضية", () => {
  const r = extractMainText(SPA_PAGE);
  assert.ok(r.text.length < 200, `طلع فيها نص: ${r.text.length}`);
});

// ─── assessQuality ──────────────────────────────────────────────────────

section("تقييم الجودة");

test("SPA → empty", () => {
  assert.strictEqual(assessQuality(extractMainText(SPA_PAGE).text), "empty");
});

test("مقالة → ok", () => {
  assert.strictEqual(assessQuality(extractMainText(DIRTY_PAGE).text), "ok");
});

test("نص قصير → thin", () => {
  assert.strictEqual(assessQuality("x".repeat(500)), "thin");
});

test("الحدود بالظبط", () => {
  assert.strictEqual(assessQuality("x".repeat(199)), "empty");
  assert.strictEqual(assessQuality("x".repeat(200)), "thin");
  assert.strictEqual(assessQuality("x".repeat(799)), "thin");
  assert.strictEqual(assessQuality("x".repeat(800)), "ok");
});

// ─── assertSafeUrl ──────────────────────────────────────────────────────

section("حماية الـ URL (SSRF)");

/**
 * ⚠️ بنتحقق من `err.code` مش من الرسالة.
 *
 * أول نسخة من الاختبارات دي كانت `assert.throws(fn, /BLOCKED_HOST/)` —
 * و `assert.throws` بيقارن الـ regex بالـ **message**، والرسايل عندنا
 * عربي. النتيجة: 4 اختبارات وقعت رغم إن الكود شغال صح.
 *
 * الدرس: الاختبار اللي بيقيس حاجة غير اللي فاكر إنه بيقيسها بيفشل
 * على الكود السليم — وده أخطر من إنه ينجح على الكود المكسور، لأنه
 * بيخليك تصلّح حاجة مش مكسورة.
 */
function throwsCode(fn, code, msg) {
  assert.throws(fn, (err) => {
    assert.strictEqual(err.code, code, `${msg ?? ""} — الكود: ${err.code}`);
    return true;
  }, msg);
}

test("بيقبل https و http", () => {
  assert.strictEqual(assertSafeUrl("https://example.com/a").hostname, "example.com");
  assert.strictEqual(assertSafeUrl("http://example.com").hostname, "example.com");
});

test("بيرفض file: و ftp: و javascript:", () => {
  for (const u of ["file:///etc/passwd", "ftp://x.com", "javascript:alert(1)"]) {
    assert.throws(
      () => assertSafeUrl(u),
      (err) => ["BAD_PROTOCOL", "BAD_URL"].includes(err.code),
      `عدّى: ${u}`,
    );
  }
});

test("بيرفض localhost وأشكاله", () => {
  for (const u of [
    "http://localhost:3000",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://printer.local/",
    "http://db.internal/",
  ]) {
    throwsCode(() => assertSafeUrl(u), "BLOCKED_HOST", `عدّى: ${u}`);
  }
});

test("بيرفض الشبكات الخاصة والـ cloud metadata", () => {
  // 169.254.169.254 هو endpoint الـ metadata في AWS/GCP/Azure — أشهر
  // هدف لـ SSRF على الإطلاق
  for (const u of [
    "http://10.0.0.5/",
    "http://192.168.1.1/",
    "http://172.16.0.1/",
    "http://172.31.255.255/",
    "http://169.254.169.254/latest/meta-data/",
  ]) {
    throwsCode(() => assertSafeUrl(u), "BLOCKED_HOST", `عدّى: ${u}`);
  }
});

test("مبيرفضش IPs عامة شبه الخاصة", () => {
  // 172.32.x بره نطاق 172.16-31 الخاص — لو رفضناه يبقى الـ regex غلط
  assert.doesNotThrow(() => assertSafeUrl("http://172.32.0.1/"));
  assert.doesNotThrow(() => assertSafeUrl("http://11.0.0.1/"));
});

test("بيرفض النص اللي مش URL", () => {
  throwsCode(() => assertSafeUrl("مش لينك"), "BAD_URL");
  throwsCode(() => assertSafeUrl(""), "BAD_URL");
});

// ─── fetchPage (بـ fetch مزيّف) ─────────────────────────────────────────

section("fetchPage");

/** رد مزيّف — نفس شكل Response اللي الكود بيستخدمه بس */
function fakeResponse(body, { status = 200, ctype = "text/html; charset=utf-8", url } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? ctype : null) },
    text: async () => body,
  };
}

await testAsync("بيرجّع نص ومetadata من صفحة سليمة", async () => {
  const r = await fetchPage("https://example.com/article", {
    fetchImpl: async () => fakeResponse(DIRTY_PAGE, { url: "https://example.com/article" }),
  });
  assert.strictEqual(r.quality, "ok");
  assert.strictEqual(r.title, "إزاي تبني MCP server — دليل عملي");
  assert.ok(r.text.includes("بروتوكول مفتوح"));
  assert.strictEqual(r.redirected, false);
  assert.strictEqual(r.truncated, false);
});

await testAsync("بيعلّم الـ redirect", async () => {
  const r = await fetchPage("https://example.com/a", {
    fetchImpl: async () => fakeResponse(DIRTY_PAGE, { url: "https://example.com/b" }),
  });
  assert.strictEqual(r.redirected, true);
  assert.strictEqual(r.url, "https://example.com/b");
});

await testAsync("بيقص عند maxChars ويعلّمها", async () => {
  const r = await fetchPage("https://example.com/a", {
    maxChars: 100,
    fetchImpl: async () => fakeResponse(DIRTY_PAGE),
  });
  assert.strictEqual(r.text.length, 100);
  assert.strictEqual(r.truncated, true);
  // ⚠️ `chars` هو الطول **الأصلي** مش المقصوص — لو رجّعنا المقصوص،
  //    الـ AI مش هيعرف إنه فات عليه حاجة
  assert.ok(r.chars > 100, "chars اترجّع بعد القص");
});

await testAsync("SPA بترجع quality: empty مش error", async () => {
  // ⚠️ الفرق مهم: error معناه "مقدرتش أوصل"، و empty معناها "وصلت
  //    ومفيش حاجة" — والاتنين بيوّدوا الـ AI لقرار مختلف
  const r = await fetchPage("https://example.com/app", {
    fetchImpl: async () => fakeResponse(SPA_PAGE),
  });
  assert.strictEqual(r.quality, "empty");
});

await testAsync("بيرمي HTTP_ERROR مع hint على 403", async () => {
  await assert.rejects(
    fetchPage("https://example.com/a", { fetchImpl: async () => fakeResponse("", { status: 403 }) }),
    (err) => {
      assert.strictEqual(err.code, "HTTP_ERROR");
      assert.ok(err.hint?.includes("بيحجب"), "مفيش hint مفيد");
      return true;
    },
  );
});

await testAsync("بيرفض الـ PDF مع hint", async () => {
  await assert.rejects(
    fetchPage("https://example.com/a.pdf", {
      fetchImpl: async () => fakeResponse("%PDF-1.4", { ctype: "application/pdf" }),
    }),
    (err) => {
      assert.strictEqual(err.code, "NOT_HTML");
      assert.ok(err.hint?.includes("PDF"));
      return true;
    },
  );
});

await testAsync("بيقبل text/plain", async () => {
  const r = await fetchPage("https://example.com/a.txt", {
    fetchImpl: async () => fakeResponse("نص عادي ".repeat(200), { ctype: "text/plain" }),
  });
  assert.strictEqual(r.quality, "ok");
});

await testAsync("بيترجم الـ abort لـ TIMEOUT", async () => {
  await assert.rejects(
    fetchPage("https://example.com/a", {
      fetchImpl: async () => {
        const e = new Error("aborted");
        e.name = "AbortError";
        throw e;
      },
    }),
    (err) => {
      assert.strictEqual(err.code, "TIMEOUT");
      return true;
    },
  );
});

await testAsync("بيرمي قبل ما يعمل fetch للـ URL المحجوب", async () => {
  let called = false;
  await assert.rejects(
    fetchPage("http://169.254.169.254/", {
      fetchImpl: async () => {
        called = true;
        return fakeResponse("x");
      },
    }),
    (err) => err.code === "BLOCKED_HOST",
  );
  // ⚠️ الترتيب هو الحماية نفسها: لو الفحص بعد الـ fetch، الطلب بيبقى
  //    اتبعت فعلاً والضرر حصل
  assert.strictEqual(called, false, "الـ fetch اتنفّذ على عنوان محجوب");
});

// ─── النتيجة ────────────────────────────────────────────────────────────

console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);

if (failed) process.exit(1);
