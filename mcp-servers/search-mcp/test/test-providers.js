/**
 * اختبارات الـ providers — SESSION_07
 *
 * ─── إيه اللي الاختبارات دي بتثبته فعلاً (والأهم: إيه اللي مبتثبتوش) ────
 * الـ parsers بتتّختبر على fixtures. يعني بتثبت إن الـ parser بيتصرف صح
 * **مع الشكل اللي إحنا متوقعينه** — مش إن الشكل ده هو الحقيقي.
 *
 * الفرق ده مش أكاديمي: في سيشن 05 الـ chapters عدّت 66 assertion وطلّعت
 * chapters وهمية على فيديو حقيقي، لأن الـ fixture كان أنضف من الواقع.
 *
 * الثقة بتختلف حسب الـ provider:
 *   Brave / Google → fixtures مبنية على عقد JSON موثّق. ثقة معقولة.
 *   DuckDuckGo     → fixture مكتوب من الذاكرة، متحققش من صفحة حقيقية.
 *                    الاختبارات دي **مش** دليل إنه شغال على DDG الحقيقي.
 *                    `capture-fixtures.js` هو اللي بيحوّلها لدليل.
 */

import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import * as ddg from "../providers/duckduckgo.js";
import * as brave from "../providers/brave.js";
import * as google from "../providers/google-cse.js";
import { resolveProvider, providerStatus, canonicalUrl, PROVIDERS } from "../providers/index.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const fixture = (f) => fs.readFileSync(path.join(DIR, "fixtures", f), "utf8");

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

// ═══════════════════════════════════════════════════════════════════════
section("canonicalUrl — أساس إزالة التكرار");

test("بيشيل البروتوكول والـ www والـ slash الأخير", () => {
  assert.strictEqual(canonicalUrl("https://www.example.com/a/"), "example.com/a");
  assert.strictEqual(canonicalUrl("http://example.com/a"), "example.com/a");
});

test("نفس الصفحة بأشكال مختلفة → نفس المفتاح", () => {
  const forms = [
    "https://example.com/page",
    "http://www.example.com/page/",
    "https://example.com/page#section",
    "https://EXAMPLE.com/page",
  ];
  const keys = new Set(forms.map(canonicalUrl));
  assert.strictEqual(keys.size, 1, `المفروض مفتاح واحد، طلع ${keys.size}: ${[...keys]}`);
});

test("بيشيل باراميترات التتبّع بس", () => {
  assert.strictEqual(
    canonicalUrl("https://example.com/a?utm_source=ddg&id=5&fbclid=xyz"),
    "example.com/a?id=5",
  );
});

test("⚠️ مبيشيلش الـ params الحقيقية — ?id=5 و ?id=6 صفحتين", () => {
  assert.notStrictEqual(
    canonicalUrl("https://example.com/a?id=5"),
    canonicalUrl("https://example.com/a?id=6"),
  );
});

test("ترتيب الـ params مش فارق", () => {
  assert.strictEqual(
    canonicalUrl("https://example.com/a?b=2&a=1"),
    canonicalUrl("https://example.com/a?a=1&b=2"),
  );
});

test("URL بايظ مبيرميش — بيرجع نص lowercase", () => {
  assert.strictEqual(canonicalUrl("not a url"), "not a url");
  assert.strictEqual(canonicalUrl(""), "");
  assert.strictEqual(canonicalUrl(null), "");
});

// ═══════════════════════════════════════════════════════════════════════
section("DuckDuckGo — فك الـ redirect");

test("بيفك uddg للـ URL الحقيقي", () => {
  const out = ddg.unwrapUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&rut=x");
  assert.strictEqual(out, "https://example.com/a");
});

test("بيتعامل مع URL مباشر من غير redirect", () => {
  assert.strictEqual(ddg.unwrapUrl("https://example.com/a"), "https://example.com/a");
});

test("لينك الإعلان (y.js) بيرجع فاضي", () => {
  assert.strictEqual(ddg.unwrapUrl("//duckduckgo.com/y.js?ad_provider=bing"), "");
});

test("بيفك الـ entities في الـ href قبل الـ parsing", () => {
  // &amp; في الـ HTML لازم تبقى & قبل ما URLSearchParams يقراها،
  // وإلا الـ param بيبقى اسمه "amp;rut" والـ uddg نفسه بيتلخبط
  const out = ddg.unwrapUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fx.com%2Fp&amp;rut=abc");
  assert.strictEqual(out, "https://x.com/p");
});

section("DuckDuckGo — الـ parser على الـ fixture");

const ddgHtml = fixture("duckduckgo.html");
const ddgResults = ddg.parse(ddgHtml, { limit: 10 });

test("بيطلّع النتايج العضوية", () => {
  assert.ok(ddgResults.length >= 5, `طلّع ${ddgResults.length} نتيجة بس`);
});

test("🚫 بيتخطّى الإعلان", () => {
  assert.ok(
    !ddgResults.some((r) => /example-ad\.com/.test(r.url)),
    "الإعلان عدّى ضمن النتايج",
  );
  assert.ok(
    !ddgResults.some((r) => /duckduckgo\.com/.test(r.url)),
    "في نتيجة لسه شايلة لينك duckduckgo",
  );
});

test("كل الـ URLs مفكوكة — ولا واحد فيه uddg", () => {
  for (const r of ddgResults) {
    assert.ok(!r.url.includes("uddg"), `URL لسه ملفوف: ${r.url}`);
    assert.ok(r.url.startsWith("http"), `URL مش كامل: ${r.url}`);
  }
});

test("الـ snippet متنضّف من الـ tags", () => {
  const r = ddgResults[0];
  assert.ok(!r.snippet.includes("<b>"), "لسه فيه <b>");
  assert.ok(r.snippet.includes("MCP"), "المحتوى ضاع مع الـ tags");
});

test("🐛 الـ entities المضاعفة بتتفك (&amp;#39; → ')", () => {
  const withApos = ddgResults.find((r) => /open-sourcing/.test(r.snippet));
  assert.ok(withApos, "ملقتش النتيجة");
  assert.ok(
    !withApos.snippet.includes("&#39;") && !withApos.snippet.includes("&amp;"),
    `entities لسه موجودة: ${withApos.snippet.slice(0, 80)}`,
  );
  assert.ok(withApos.snippet.includes("we're"), "الأبوستروف مطلعش صح");
});

test("ترتيب الـ attributes مش فارق (href قبل class والعكس)", () => {
  // النتيجة بتاعت github في الـ fixture مكتوبة بـ href الأول
  assert.ok(
    ddgResults.some((r) => r.url.includes("github.com")),
    "النتيجة اللي الـ href فيها قبل الـ class ضاعت",
  );
});

test("نتيجة من غير snippet بتعدّي بـ snippet فاضي مش بتترمي", () => {
  const noSnippet = ddgResults.find((r) => r.url.includes("no-snippet-page"));
  assert.ok(noSnippet, "النتيجة اللي مفيهاش snippet اترمت");
  assert.strictEqual(noSnippet.snippet, "");
});

test("العربي بيعدّي سليم في العنوان والـ snippet", () => {
  const ar = ddgResults.find((r) => /شرح/.test(r.title));
  assert.ok(ar, "النتيجة العربية ضاعت");
  assert.ok(/بالعربي/.test(ar.title), `العنوان اتكسر: ${ar.title}`);
  assert.ok(/الصفر/.test(ar.snippet), `الـ snippet اتكسر: ${ar.snippet}`);
});

test("الـ rank متسلسل من 1", () => {
  ddgResults.forEach((r, i) => assert.strictEqual(r.rank, i + 1));
});

test("الـ source بيتستخرج من الـ URL", () => {
  assert.strictEqual(ddgResults[0].source, "modelcontextprotocol.io");
});

test("limit بيتحترم", () => {
  assert.strictEqual(ddg.parse(ddgHtml, { limit: 2 }).length, 2);
});

section("DuckDuckGo — الفشل الصامت");

test("🔴 markup فيه علامات نتايج بس مش قابل للقراية → بيرمي", () => {
  const broken = `<html><div class="result"><span class="result__a">no anchor</span></div></html>`;
  assert.throws(
    () => ddg.parse(broken),
    (e) => e.code === "MARKUP_CHANGED",
    "المفروض يرمي MARKUP_CHANGED بدل ما يرجّع []",
  );
});

test("✅ صفحة مفيهاش نتايج فعلاً → بترجع [] من غير ما ترمي", () => {
  // الفرق ده مهم: "مفيش نتايج" حاجة و"الكود اتكسر" حاجة تانية،
  // والـ AI لازم يفرّق بينهم عشان يقرر يدوّر تاني ولا يبلّغ عن عطل
  const empty = `<html><body><div class="no-results">No results found.</div></body></html>`;
  assert.deepStrictEqual(ddg.parse(empty), []);
});

test("HTML فاضي → []", () => {
  assert.deepStrictEqual(ddg.parse(""), []);
  assert.deepStrictEqual(ddg.parse(null), []);
});

section("DuckDuckGo — buildRequest");

test("بيحط الـ query والـ User-Agent", () => {
  const { url, headers } = ddg.buildRequest("مودل كونتكست");
  assert.ok(url.includes("html.duckduckgo.com"));
  // ⚠️ `URLSearchParams` بيرمّز المسافة `+` مش `%20`، و `decodeURIComponent`
  // مبيفكّش الـ `+`. القراية الصح للـ query هي بـ URLSearchParams نفسه —
  // (أول نسخة من الاختبار ده وقعت على الفرق ده، والكود كان سليم)
  const q = new URL(url).searchParams.get("q");
  assert.strictEqual(q, "مودل كونتكست");
  assert.ok(/Mozilla/.test(headers["User-Agent"]), "من غير UA بترجع صفحة تانية");
});

test("freshness → df", () => {
  assert.ok(ddg.buildRequest("x", { freshness: "w" }).url.includes("df=w"));
});

test("safe search شغّال افتراضياً", () => {
  assert.ok(ddg.buildRequest("x").url.includes("kp=1"));
  assert.ok(ddg.buildRequest("x", { safe: false }).url.includes("kp=-2"));
});

// ═══════════════════════════════════════════════════════════════════════
section("Brave — الـ parser");

const braveWeb = brave.parse(fixture("brave-web.json"), { kind: "web" });

test("بيقرا من web.results", () => {
  assert.strictEqual(braveWeb.length, 3);
  assert.strictEqual(braveWeb[0].url, "https://modelcontextprotocol.io/introduction");
});

test("page_age بيتقص لـ YYYY-MM-DD", () => {
  assert.strictEqual(braveWeb[0].date, "2024-11-25");
});

test("لما description فاضي بيرجع لـ extra_snippets", () => {
  const gh = braveWeb.find((r) => r.url.includes("github"));
  assert.ok(gh.snippet.includes("reference implementations"), `snippet ضاع: "${gh.snippet}"`);
});

test("🐛 الأخبار في `results` مش `web.results` — الشكلين مختلفين", () => {
  const news = brave.parse(fixture("brave-news.json"), { kind: "news" });
  assert.strictEqual(news.length, 2, "الأخبار مطلعتش — الـ parser بيدوّر في المكان الغلط");
  assert.ok(/أنثروبيك/.test(news[1].title), "العنوان العربي اتكسر");
});

test("⚠️ لو استخدمت kind=web على response أخبار بترجع فاضية (مش بترمي)", () => {
  // ده سلوك مقصود: الـ provider مبيخمّنش. الـ tool هو اللي بيمرّر الـ kind الصح.
  const wrong = brave.parse(fixture("brave-news.json"), { kind: "web" });
  assert.strictEqual(wrong.length, 0);
});

test("error في الـ body بيترمي برسالة مفيدة", () => {
  assert.throws(
    () => brave.parse(JSON.stringify({ error: { detail: "Invalid token" } })),
    /BRAVE_API_KEY/,
  );
});

test("isConfigured بيعتمد على المفتاح", () => {
  assert.strictEqual(brave.isConfigured({}), false);
  assert.strictEqual(brave.isConfigured({ BRAVE_API_KEY: "k" }), true);
});

test("count بيتـclamp عند 20 (حد Brave)", () => {
  const { url } = brave.buildRequest("x", { limit: 99, env: { BRAVE_API_KEY: "k" } });
  assert.ok(url.includes("count=20"), url);
});

test("freshness بيتترجم لمفردات Brave (w → pw)", () => {
  const { url } = brave.buildRequest("x", { freshness: "w", env: { BRAVE_API_KEY: "k" } });
  assert.ok(url.includes("freshness=pw"), url);
});

test("الأخبار بتروح على endpoint مختلف", () => {
  const { url } = brave.buildRequest("x", { kind: "news", env: { BRAVE_API_KEY: "k" } });
  assert.ok(url.includes("/news/search"), url);
});

// ═══════════════════════════════════════════════════════════════════════
section("Google CSE — الـ parser");

const g = google.parse(fixture("google-cse.json"));

test("بيقرا items", () => {
  assert.strictEqual(g.length, 4);
  assert.strictEqual(g[0].url, "https://modelcontextprotocol.io/introduction");
});

test("التاريخ بيتنبش من pagemap.metatags", () => {
  assert.strictEqual(g[1].date, "2024-11-25");
});

test("والتاريخ من newsarticle كمان (schema تاني)", () => {
  assert.strictEqual(g[2].date, "2025-03-14");
});

test("مفيش تاريخ → null مش undefined", () => {
  assert.strictEqual(g[3].date, null);
});

test("🔴 num بيتـclamp عند 10 — فوق كده جوجل بيرمي 400", () => {
  const env = { GOOGLE_API_KEY: "k", GOOGLE_SEARCH_ENGINE_ID: "c" };
  assert.ok(google.buildRequest("x", { limit: 50, env }).url.includes("num=10"));
  assert.ok(google.buildRequest("x", { limit: 0, env }).url.includes("num=1"));
});

test("dailyLimitExceeded بيتترجم لرسالة مفهومة", () => {
  const body = JSON.stringify({
    error: { message: "Quota exceeded", errors: [{ reason: "dailyLimitExceeded" }] },
  });
  assert.throws(() => google.parse(body), /100 بحث المجانية/);
});

test("keyInvalid بيتترجم كمان", () => {
  const body = JSON.stringify({
    error: { message: "Bad Request", errors: [{ reason: "keyInvalid" }] },
  });
  assert.throws(() => google.parse(body), /GOOGLE_API_KEY غلط/);
});

test("isConfigured محتاج المفتاحين مش واحد", () => {
  assert.strictEqual(google.isConfigured({ GOOGLE_API_KEY: "k" }), false);
  assert.strictEqual(google.isConfigured({ GOOGLE_SEARCH_ENGINE_ID: "c" }), false);
  assert.strictEqual(
    google.isConfigured({ GOOGLE_API_KEY: "k", GOOGLE_SEARCH_ENGINE_ID: "c" }),
    true,
  );
});

// ═══════════════════════════════════════════════════════════════════════
section("resolveProvider — الترقية التلقائية");

test("من غير مفاتيح → DuckDuckGo (الـ server بيشتغل من غير setup)", () => {
  assert.strictEqual(resolveProvider({}).id, "duckduckgo");
});

test("مع مفتاح Brave → Brave", () => {
  assert.strictEqual(resolveProvider({ BRAVE_API_KEY: "k" }).id, "brave");
});

test("مفاتيح جوجل بتكسب على Brave", () => {
  const env = { BRAVE_API_KEY: "k", GOOGLE_API_KEY: "g", GOOGLE_SEARCH_ENGINE_ID: "c" };
  assert.strictEqual(resolveProvider(env).id, "google-cse");
});

test("مفتاح جوجل ناقص → مبيترقّاش (بيفضل على Brave)", () => {
  // الفخ: GOOGLE_API_KEY لوحده من غير الـ CSE ID بيدي 400 على كل بحث.
  // لازم الاتنين يكونوا موجودين قبل ما نعتبره متظبط.
  assert.strictEqual(resolveProvider({ BRAVE_API_KEY: "k", GOOGLE_API_KEY: "g" }).id, "brave");
});

test("provider محدد بالاسم بيتحترم", () => {
  const env = { BRAVE_API_KEY: "k" };
  assert.strictEqual(resolveProvider(env, "duckduckgo").id, "duckduckgo");
});

test("provider محدد بس مش متظبط → بيرمي برسالة بتقول محتاج إيه", () => {
  assert.throws(() => resolveProvider({}, "brave"), /BRAVE_API_KEY/);
});

test("اسم provider غلط → بيرمي بقايمة المتاح", () => {
  assert.throws(() => resolveProvider({}, "bing"), /duckduckgo/);
});

test("providerStatus بيرجّع الكل بحالته", () => {
  const st = providerStatus({ BRAVE_API_KEY: "k" });
  assert.strictEqual(st.length, Object.keys(PROVIDERS).length);
  assert.strictEqual(st.find((s) => s.id === "brave").configured, true);
  assert.strictEqual(st.find((s) => s.id === "google-cse").configured, false);
  assert.strictEqual(st.find((s) => s.id === "duckduckgo").configured, true);
});

test("⚠️ DuckDuckGo متعلّم unverified — لحد ما capture-fixtures يشتغل", () => {
  assert.strictEqual(ddg.confidence, "unverified");
  assert.strictEqual(brave.confidence, "documented");
});

// ═══════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ❌ ${failed} فشلت`);
console.log("═".repeat(64));
process.exit(failed > 0 ? 1 : 0);
