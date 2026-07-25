/**
 * اختبارات التنسيق (fetch / cache / dedupe / fusion) — SESSION_07
 *
 * ─── ليه مفيش mock لـ globalThis.fetch هنا ──────────────────────────────
 * كل اللي محتاج شبكة بياخد `fetchImpl` كـ parameter. الفرق مش أسلوبي:
 * لما تعمل monkey-patch لـ `globalThis.fetch`، الاختبار بيسيب أثر عالمي —
 * وأول ما اختبار ينسى ينضّف وراه، الاختبار اللي بعده بيقع لسبب مش موجود
 * في كوده. الحقن الصريح بيخلي كل اختبار معزول بحكم بنيته.
 */

import assert from "assert";
import {
  dedupe,
  fuseRanks,
  runSearch,
  runMultiSearch,
  cache,
  SearchError,
} from "../search.js";
// من result.js مباشرة — عشان الاختبار ده ميسحبش كل الـ providers معاه
import { makeResult } from "../providers/result.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
  const done = (err) => {
    if (err) {
      failed++;
      console.log(`  ❌ ${name}\n     ${err.message}`);
    } else {
      passed++;
      console.log(`  ✅ ${name}`);
    }
  };
  try {
    const r = fn();
    if (r instanceof Promise) return r.then(() => done(), done);
    done();
  } catch (err) {
    done(err);
  }
}

function section(title) {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 60 - title.length))}`);
}

/** provider وهمي — بيرجّع اللي تديله بالظبط */
function fakeProvider(id, results, { confidence = "documented", newsSupported = true } = {}) {
  return {
    id,
    name: `Fake ${id}`,
    requiredEnv: [],
    confidence,
    isConfigured: () => true,
    buildRequest: (q) => ({ url: `https://fake.test/${id}?q=${encodeURIComponent(q)}`, headers: {} }),
    parse: () => results,
    news: { supported: newsSupported, fallbackNote: "دي مش أخبار حقيقية" },
  };
}

/** fetch وهمي — بيسجّل كل نداء عشان نتأكد من عدد المرات */
function fakeFetch(body = "{}", { status = 200, log = [] } = {}) {
  const fn = async (url) => {
    log.push(url);
    return { ok: status >= 200 && status < 300, status, text: async () => body };
  };
  fn.log = log;
  return fn;
}

const R = (url, rank, extra = {}) =>
  makeResult({ title: `T ${url}`, url, snippet: "s", provider: "p", rank, ...extra });

// ═══════════════════════════════════════════════════════════════════════
section("dedupe");

await test("بيدمج نفس الصفحة بأشكال URL مختلفة", () => {
  const out = dedupe([
    R("https://example.com/a", 1),
    R("http://www.example.com/a/", 2),
    R("https://example.com/a?utm_source=x", 3),
  ]);
  assert.strictEqual(out.length, 1, `المفروض 1، طلع ${out.length}`);
  assert.strictEqual(out[0].rank, 1, "المفروض يسيب الأعلى ترتيب");
});

await test("بيسجّل مين تاني لاقى الصفحة — ده إشارة مش إزعاج", () => {
  const out = dedupe([
    { ...R("https://example.com/a", 1), provider: "google-cse" },
    { ...R("https://example.com/a", 5), provider: "brave" },
  ]);
  assert.deepStrictEqual(out[0].alsoFrom, ["brave"]);
});

await test("بيكمّل الحقول الناقصة من النسخة المكررة", () => {
  const out = dedupe([
    { ...R("https://example.com/a", 1), snippet: "", date: null, provider: "a" },
    { ...R("https://example.com/a", 2), snippet: "وصف كويس", date: "2026-01-01", provider: "b" },
  ]);
  assert.strictEqual(out[0].snippet, "وصف كويس", "الـ snippet الناقص ماتملاش");
  assert.strictEqual(out[0].date, "2026-01-01");
});

await test("مبيدمجش صفحات مختلفة فعلاً", () => {
  assert.strictEqual(dedupe([R("https://a.com/1", 1), R("https://a.com/2", 2)]).length, 2);
});

await test("URL فاضي بيتشال", () => {
  assert.strictEqual(dedupe([R("", 1), R("https://a.com", 2)]).length, 1);
});

// ═══════════════════════════════════════════════════════════════════════
section("fuseRanks — دمج أكتر من محرك");

await test("🎯 النتيجة #1 عند محرك بتكسب على #9 عند التاني", () => {
  // ده بالظبط اللي اللزق البسيط بيفشل فيه: لو لزقنا القوايم ورا بعض،
  // "غالي" (#9 عند A) هتيجي قبل "مهم" (#1 عند B) — والعكس هو الصح.
  const a = [R("https://a.com/low", 9)];
  const b = [R("https://b.com/top", 1)];
  const out = fuseRanks([a, b]);
  assert.strictEqual(out[0].url, "https://b.com/top", "الترتيب غلط — اللزق البسيط");
});

await test("اللي اتفق عليه محركين بيطلع فوق", () => {
  const a = [R("https://shared.com", 3), R("https://only-a.com", 1)];
  const b = [R("https://shared.com", 3), R("https://only-b.com", 1)];
  const out = fuseRanks([a, b]);
  assert.strictEqual(out[0].url, "https://shared.com", "الاتفاق مكسبش");
});

await test("بيسجّل alsoFrom عند الدمج", () => {
  const a = [{ ...R("https://x.com", 1), provider: "google-cse" }];
  const b = [{ ...R("https://x.com", 1), provider: "brave" }];
  assert.deepStrictEqual(fuseRanks([a, b])[0].alsoFrom, ["brave"]);
});

await test("الـ rank بيتعاد تسلسله من 1", () => {
  const out = fuseRanks([[R("https://a.com", 1), R("https://b.com", 2)]]);
  out.forEach((r, i) => assert.strictEqual(r.rank, i + 1));
});

await test("🔒 deterministic — نفس المدخل نفس الترتيب بالظبط", () => {
  const lists = [
    [R("https://a.com", 1), R("https://b.com", 2)],
    [R("https://b.com", 1), R("https://c.com", 2)],
  ];
  const one = fuseRanks(lists).map((r) => r.url);
  const two = fuseRanks(lists).map((r) => r.url);
  assert.deepStrictEqual(one, two);
});

await test("التعادل بيتفكّ بالـ URL — مش بترتيب عشوائي", () => {
  // نتيجتين بنفس الـ rank بالظبط: من غير فاصل تعادل صريح الترتيب
  // بيعتمد على ترتيب الإدخال في الـ Map، وده بيتغيّر لو المصدر اتقلب
  const out1 = fuseRanks([[R("https://z.com", 1)], [R("https://a.com", 1)]]);
  const out2 = fuseRanks([[R("https://a.com", 1)], [R("https://z.com", 1)]]);
  assert.deepStrictEqual(
    out1.map((r) => r.url),
    out2.map((r) => r.url),
  );
});

await test("قايمة فاضية مبتكسرش حاجة", () => {
  assert.deepStrictEqual(fuseRanks([[], []]), []);
});

// ═══════════════════════════════════════════════════════════════════════
section("runSearch");

cache.clear();

await test("بينفّذ بحث ويرجّع payload كامل", async () => {
  const p = fakeProvider("test", [R("https://a.com", 1)]);
  const out = await runSearch(p, "بحث", { fetchImpl: fakeFetch(), noCache: true });
  assert.strictEqual(out.query, "بحث");
  assert.strictEqual(out.provider, "test");
  assert.strictEqual(out.results.length, 1);
  assert.strictEqual(out.cached, false);
});

await test("query فاضي بيرمي EMPTY_QUERY", async () => {
  const p = fakeProvider("test", []);
  await assert.rejects(
    () => runSearch(p, "   ", { fetchImpl: fakeFetch() }),
    (e) => e.code === "EMPTY_QUERY",
  );
});

await test("💾 الـ cache بيمنع النداء التاني — ده بيوفّر حصة جوجل اليومية", async () => {
  cache.clear();
  const log = [];
  const p = fakeProvider("cached", [R("https://a.com", 1)]);
  const f = fakeFetch("{}", { log });

  await runSearch(p, "نفس البحث", { fetchImpl: f });
  const second = await runSearch(p, "نفس البحث", { fetchImpl: f });

  assert.strictEqual(log.length, 1, `المفروض نداء واحد، حصل ${log.length}`);
  assert.strictEqual(second.cached, true);
});

await test("no_cache بيجبر نداء جديد", async () => {
  cache.clear();
  const log = [];
  const p = fakeProvider("nc", [R("https://a.com", 1)]);
  const f = fakeFetch("{}", { log });
  await runSearch(p, "q", { fetchImpl: f });
  await runSearch(p, "q", { fetchImpl: f, noCache: true });
  assert.strictEqual(log.length, 2);
});

await test("الـ cache بيفرّق بين web و news لنفس الكلمة", async () => {
  cache.clear();
  const log = [];
  const p = fakeProvider("k", [R("https://a.com", 1)]);
  const f = fakeFetch("{}", { log });
  await runSearch(p, "q", { fetchImpl: f, kind: "web" });
  await runSearch(p, "q", { fetchImpl: f, kind: "news" });
  assert.strictEqual(log.length, 2, "الـ cache خلط النوعين");
});

await test("provider مبيدعمش أخبار → الملاحظة بترجع مع النتايج", async () => {
  cache.clear();
  const p = fakeProvider("nonews", [R("https://a.com", 1)], { newsSupported: false });
  const out = await runSearch(p, "q", { fetchImpl: fakeFetch(), kind: "news", noCache: true });
  assert.ok(out.note, "الملاحظة ضاعت — المستخدم هيفتكرها أخبار حقيقية");
});

await test("provider بيدعم أخبار → مفيش ملاحظة", async () => {
  cache.clear();
  const p = fakeProvider("news-ok", [R("https://a.com", 1)]);
  const out = await runSearch(p, "q", { fetchImpl: fakeFetch(), kind: "news", noCache: true });
  assert.strictEqual(out.note, null);
});

section("runSearch — الأخطاء");

await test("429 بيترجم لـ RATE_LIMITED برسالة مفيدة", async () => {
  cache.clear();
  const p = fakeProvider("rl", []);
  await assert.rejects(
    () =>
      runSearch(p, "q", {
        fetchImpl: fakeFetch("too many", { status: 429 }),
        noCache: true,
        timeoutMs: 500,
      }),
    (e) => e.code === "RATE_LIMITED" && /استنى/.test(e.hint),
  );
});

await test("401 بيقول راجع الـ .env", async () => {
  cache.clear();
  const p = fakeProvider("auth", []);
  await assert.rejects(
    () => runSearch(p, "q", { fetchImpl: fakeFetch("nope", { status: 401 }), noCache: true }),
    (e) => /\.env/.test(e.hint),
  );
});

await test("⏱ الـ timeout بيقطع الانتظار — مبيعلّقش للأبد", async () => {
  cache.clear();
  const p = fakeProvider("slow", []);
  const hang = (url, { signal }) =>
    new Promise((_, reject) => {
      signal?.addEventListener("abort", () =>
        reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
      );
    });
  await assert.rejects(
    () => runSearch(p, "q", { fetchImpl: hang, timeoutMs: 100, noCache: true }),
    (e) => e.code === "TIMEOUT",
  );
});

await test("🔁 بيعيد المحاولة على 500 مش على 404", async () => {
  cache.clear();
  const p = fakeProvider("retry", []);

  const log500 = [];
  await assert.rejects(() =>
    runSearch(p, "q", { fetchImpl: fakeFetch("err", { status: 500, log: log500 }), noCache: true }),
  );
  assert.strictEqual(log500.length, 3, `500 المفروض 3 محاولات، حصل ${log500.length}`);

  const log404 = [];
  await assert.rejects(() =>
    runSearch(p, "q", { fetchImpl: fakeFetch("nf", { status: 404, log: log404 }), noCache: true }),
  );
  assert.strictEqual(log404.length, 1, `404 المفروض محاولة واحدة، حصل ${log404.length}`);
});

// ═══════════════════════════════════════════════════════════════════════
section("runMultiSearch");

await test("بيدمج نتايج أكتر من provider", async () => {
  cache.clear();
  const a = fakeProvider("a", [R("https://a.com", 1)]);
  const b = fakeProvider("b", [R("https://b.com", 1)]);
  const out = await runMultiSearch([a, b], "q", { fetchImpl: fakeFetch(), noCache: true });
  assert.strictEqual(out.results.length, 2);
  assert.deepStrictEqual(out.providers.sort(), ["a", "b"]);
});

await test("🛟 فشل provider واحد مبيضيّعش نتايج التاني", async () => {
  cache.clear();
  const good = fakeProvider("good", [R("https://ok.com", 1)]);
  const bad = { ...fakeProvider("bad", []), parse: () => { throw new Error("اتكسر"); } };

  const out = await runMultiSearch([good, bad], "q", { fetchImpl: fakeFetch(), noCache: true });
  assert.strictEqual(out.results.length, 1, "نتيجة الـ provider الشغال ضاعت");
  assert.strictEqual(out.errors.length, 1);
  assert.strictEqual(out.errors[0].provider, "bad");
});

await test("كلهم فشلوا → بيرمي بملخص كل الأخطاء", async () => {
  cache.clear();
  const bad = (id) => ({
    ...fakeProvider(id, []),
    parse: () => { throw new Error(`${id} مات`); },
  });
  await assert.rejects(
    () => runMultiSearch([bad("x"), bad("y")], "q", { fetchImpl: fakeFetch(), noCache: true }),
    (e) => e.code === "ALL_PROVIDERS_FAILED" && /x مات/.test(e.message) && /y مات/.test(e.message),
  );
});

await test("limit بيتحترم بعد الدمج", async () => {
  cache.clear();
  const a = fakeProvider("a", [R("https://1.com", 1), R("https://2.com", 2)]);
  const b = fakeProvider("b", [R("https://3.com", 1), R("https://4.com", 2)]);
  const out = await runMultiSearch([a, b], "q", { fetchImpl: fakeFetch(), limit: 2, noCache: true });
  assert.strictEqual(out.results.length, 2);
});

// ═══════════════════════════════════════════════════════════════════════
section("TTLCache");

await test("بينتهي بعد الـ TTL", async () => {
  cache.clear();
  cache.ttlMs = 50;
  const log = [];
  const p = fakeProvider("ttl", [R("https://a.com", 1)]);
  const f = fakeFetch("{}", { log });

  await runSearch(p, "q", { fetchImpl: f });
  await new Promise((r) => setTimeout(r, 80));
  await runSearch(p, "q", { fetchImpl: f });

  assert.strictEqual(log.length, 2, "الـ cache مانتهاش بعد الـ TTL");
  cache.ttlMs = 10 * 60 * 1000;
});

await test("بيلتزم بالحد الأقصى للحجم", () => {
  cache.clear();
  const saved = cache.max;
  cache.max = 3;
  for (let i = 0; i < 10; i++) cache.set(`k${i}`, i);
  assert.ok(cache.map.size <= 3, `الحجم ${cache.map.size} أكبر من 3`);
  cache.max = saved;
  cache.clear();
});

// ═══════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ❌ ${failed} فشلت`);
console.log("═".repeat(64));
process.exit(failed > 0 ? 1 : 0);
