/**
 * اختبارات بناء الـ notes + الـ fallback العام — SESSION_09
 *
 * الجزء الأهم هنا: **الـ frontmatter لازم يفضل YAML صالح** مهما كان
 * الكابشن. درس سيشن 05 بالحرف — عناوين يوتيوب بالنقطتين كسرت
 * `buildFrontmatter`، وكابشنات إنستجرام أوسخ منها بكتير (إيموجي،
 * هاشتاجات، سطور جديدة، كوتيشن).
 */

import assert from "assert";
import { parseFrontmatter } from "@caios/shared";
import {
  buildDashboard,
  buildPostNote,
  summarizePosts,
  collectWarnings,
  postFilename,
} from "../note.js";
import { parseProfile, parseMediaList, parseInsights, parseComments } from "../api.js";
import {
  extractMeta,
  parseCount,
  parsePublicCounts,
  parsePublicProfile,
  isPublicAllowed,
  fetchPublicProfile,
} from "../public.js";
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

function throwsCode(fn, code) {
  assert.throws(fn, (err) => {
    assert.strictEqual(err.code, code, `توقعت ${code} لقيت ${err.code}`);
    return true;
  });
}

const PROFILE = parseProfile(F.PROFILE);
const POSTS = parseMediaList(F.MEDIA_LIST).posts;
const INSIGHTS = parseInsights(F.INSIGHTS_SERIES);
const COMMENTS = parseComments(F.COMMENTS).comments;

// ═════════════════════════════════════════════════════════════════════════
section("الإحصائيات المشتقّة");

test("⚠️ المنشورات الناقصة بتتشال من المتوسط مش بتتعد صفر", () => {
  const s = summarizePosts(POSTS);
  // 3 منشورات، واحد likes ناقص بس عنده comments → engagement = 12، فبيتعد
  assert.strictEqual(s.total, 3);
  assert.strictEqual(s.counted, 3);
  // (412+37) + (0+0) + (0+12) = 461 → 461/3 ≈ 154
  assert.strictEqual(s.avgEngagement, Math.round((449 + 0 + 12) / 3));
});

test("منشور من غير أي بيانات بيتشال من العدّ", () => {
  const s = summarizePosts([...POSTS, { id: "z", engagement: null, likes: null }]);
  assert.strictEqual(s.total, 4);
  assert.strictEqual(s.counted, 3, "المنشور الفاضي اتعد!");
});

test("مفيش منشورات → متوسطات null مش صفر", () => {
  const s = summarizePosts([]);
  assert.strictEqual(s.avgEngagement, null);
  assert.strictEqual(s.best, null);
});

test("أحسن منشور بيتحدد صح", () => {
  assert.strictEqual(summarizePosts(POSTS).best.id, "17900000000111111");
});

// ═════════════════════════════════════════════════════════════════════════
section("التحذيرات");

test("مصدر public → تحذير", () => {
  const w = collectWarnings({ profile: { source: "public" }, posts: [], insights: [] });
  assert.ok(w.some((x) => x.includes("الصفحة العامة")));
});

test("منشورات ناقصة البيانات → تحذير بالعدد", () => {
  const w = collectWarnings({
    profile: PROFILE,
    posts: [...POSTS, { id: "z", engagement: null }],
    insights: INSIGHTS,
  });
  assert.ok(w.some((x) => x.includes("1 من 4")));
});

test("graph من غير insights → تحذير عن الصلاحية", () => {
  const w = collectWarnings({ profile: PROFILE, posts: POSTS, insights: [] });
  assert.ok(w.some((x) => x.includes("instagram_manage_insights")));
});

test("كل حاجة تمام → مفيش تحذيرات", () => {
  assert.deepStrictEqual(collectWarnings({ profile: PROFILE, posts: POSTS, insights: INSIGHTS }), []);
});

// ═════════════════════════════════════════════════════════════════════════
section("الـ dashboard");

const DASH = buildDashboard({
  profile: PROFILE,
  posts: POSTS,
  insights: INSIGHTS,
  notes: "التفاعل بيزيد على المنشورات التقنية.",
  tags: ["Content-Review", "instagram"],
  related: ["SESSION_09_learned"],
  date: "2026-07-19",
});

test("الـ frontmatter YAML صالح", () => {
  const { meta } = parseFrontmatter(DASH);
  assert.ok(meta, "الـ frontmatter مش متقري");
  assert.strictEqual(meta.date, "2026-07-19");
  assert.strictEqual(meta.followers, 4820);
});

test("الـ tags بتتنضّف (lowercase + بدون تكرار)", () => {
  const { meta } = parseFrontmatter(DASH);
  assert.ok(meta.tags.includes("content-review"), `لقيت: ${JSON.stringify(meta.tags)}`);
  assert.strictEqual(meta.tags.filter((t) => t === "instagram").length, 1, "instagram اتكرر");
});

test("[[MOC-Social]] بيتضاف تلقائياً", () => {
  assert.ok(DASH.includes("[[MOC-Social]]"));
  assert.ok(DASH.includes("[[SESSION_09_learned]]"));
});

test("⚠️ صفر بيتعرض 0 مش —", () => {
  // المنشور التاني likes=0 حقيقي
  assert.ok(/\|\s*0\s*\|/.test(DASH), "الصفر اتعرض كـ — أو اختفى");
});

test("⚠️ الناقص بيتعرض — مش 0", () => {
  const noData = buildDashboard({
    profile: { ...PROFILE, followers: null, mediaCount: null },
    date: "2026-07-19",
  });
  assert.ok(noData.includes("| 👥 المتابعين | — |"));
  assert.ok(!noData.includes("| 👥 المتابعين | 0 |"), "الناقص اتعرض صفر!");
});

test("التحليل بتاع الـ AI بيدخل جوه", () => {
  assert.ok(DASH.includes("التفاعل بيزيد على المنشورات التقنية"));
});

test("الأقسام المطلوبة في CLAUDE.md موجودة", () => {
  for (const s of ["## الملخص", "## المصادر", "## مرتبط بـ"]) {
    assert.ok(DASH.includes(s), `ناقص: ${s}`);
  }
});

test("⚠️ التحذير فوق مش تحت", () => {
  const pub = buildDashboard({
    profile: { ...PROFILE, source: "public", confidence: "unverified" },
    posts: [],
    date: "2026-07-19",
  });
  const warnAt = pub.indexOf("[!warning]");
  const summaryAt = pub.indexOf("## الملخص");
  assert.ok(warnAt > 0 && warnAt < summaryAt, "التحذير مش قبل الملخص");
});

test("مصدر public بيتكتب في الـ frontmatter كـ unverified", () => {
  const pub = buildDashboard({
    profile: { ...PROFILE, source: "public", confidence: "unverified" },
    date: "2026-07-19",
  });
  assert.strictEqual(parseFrontmatter(pub).meta.confidence, "unverified");
});

test("مفيش بروفايل → بيرمي", () => {
  assert.throws(() => buildDashboard({ profile: null }));
});

// ═════════════════════════════════════════════════════════════════════════
section("note المنشور");

const NOTE = buildPostNote({
  post: POSTS.find((p) => p.id === "17900000000111111"),
  comments: COMMENTS,
  insights: parseInsights(F.INSIGHTS_TOTAL),
  analysis: "المنشور ده نجح لأنه بيحل مشكلة محددة.",
  tags: ["mcp"],
});

test("⚠️ كابشن فيه نقطتين وكوتيشن مبيكسرش الـ YAML", () => {
  const { meta } = parseFrontmatter(NOTE);
  assert.ok(meta, "الـ frontmatter اتكسر — نفس باگ سيشن 05");
  assert.ok(String(meta.title).includes("MCP"));
});

test("العنوان بياخد أول سطر بس", () => {
  assert.ok(!parseFrontmatter(NOTE).meta.title.includes("protocol"));
});

test("التعليقات متعددة السطور بتتسطّح", () => {
  const line = NOTE.split("\n").find((l) => l.includes("sara.codes"));
  assert.ok(line, "التعليق مش موجود");
  assert.ok(!line.includes("\n"));
  assert.ok(line.includes("وشغال تمام"), "المحتوى اتقص");
});

test("الكابشن بيتكتب كـ blockquote سليم", () => {
  assert.ok(NOTE.includes("> MCP: إزاي تبني server بنفسك"));
});

test("منشور من غير كابشن مبيرميش", () => {
  const n = buildPostNote({ post: POSTS.find((p) => p.id === "17900000000333333") });
  assert.ok(parseFrontmatter(n).meta.title.includes("منشور"));
});

test("مفيش id → بيرمي", () => {
  assert.throws(() => buildPostNote({ post: {} }));
});

test("اسم الملف فيه التاريخ ولاحقة الـ ID", () => {
  const f = postFilename(POSTS[0]);
  assert.ok(f.startsWith("2026-07-15"), f);
  assert.ok(f.endsWith(".md"));
  assert.ok(f.includes("111111"), "لاحقة الـ ID ناقصة — منشورين في يوم هيتصادموا");
});

test("⚠️ منشورين نفس اليوم بأسماء مختلفة", () => {
  const a = postFilename({ id: "111", timestamp: "2026-07-15T09:00:00+0000", caption: "نفس الكلام" });
  const b = postFilename({ id: "222", timestamp: "2026-07-15T18:00:00+0000", caption: "نفس الكلام" });
  assert.notStrictEqual(a, b);
});

test("اسم الملف مفيهوش محارف ممنوعة على ويندوز", () => {
  const f = postFilename({ id: "999888", timestamp: "2026-01-01T00:00:00+0000", caption: 'A/B: "x" <y>|z?' });
  assert.ok(!/[<>:"/\\|?*]/.test(f), `اسم بايظ: ${f}`);
});

// ═════════════════════════════════════════════════════════════════════════
section("الـ fallback العام");

test("extractMeta بيقرا الترتيب العادي", () => {
  assert.ok(extractMeta(F.PUBLIC_HTML, "og:title").includes("abanob.dev"));
});

test("⚠️ extractMeta بيقرا content-قبل-property كمان", () => {
  const d = extractMeta(F.PUBLIC_HTML, "og:description");
  assert.ok(d, "الترتيب المعكوس مش متقري — وده بيحصل فعلاً");
  assert.ok(d.includes("4,820"));
});

test("extractMeta بيفك الـ HTML entities", () => {
  assert.ok(!extractMeta(F.PUBLIC_HTML, "og:title").includes("&bull;"));
});

test("meta مش موجود → null", () => {
  assert.strictEqual(extractMeta(F.PUBLIC_HTML, "og:nonexistent"), null);
});

test("⚠️ الفاصلة فاصل آلاف مش فاصل حقول", () => {
  assert.strictEqual(parseCount("4,820"), 4820);
  assert.notStrictEqual(parseCount("4,820"), 4);
});

test("الاختصارات K/M/B بتتفك", () => {
  assert.strictEqual(parseCount("12.5K"), 12500);
  assert.strictEqual(parseCount("1.2M"), 1200000);
  assert.strictEqual(parseCount("2.4K"), 2400);
});

test("نص مش رقم → null", () => {
  assert.strictEqual(parseCount("كتير"), null);
  assert.strictEqual(parseCount(""), null);
});

test("الأرقام الثلاثة بتتقرا من الوصف", () => {
  const c = parsePublicCounts(F.PUBLIC_HTML.match(/content="([^"]*Followers[^"]*)"/)[1]);
  assert.strictEqual(c.followers, 4820);
  assert.strictEqual(c.following, 311);
  assert.strictEqual(c.posts, 96);
});

test("⚠️ وصف بلغة تانية → null مش صفر", () => {
  const c = parsePublicCounts("مشاركات وصور من الحساب ده");
  assert.strictEqual(c.followers, null, "رجّع صفر — ده كذب، إحنا معرفناش");
});

test("البروفايل العام بيتحلل بعلامة unverified", () => {
  const p = parsePublicProfile(F.PUBLIC_HTML, "abanob.dev");
  assert.strictEqual(p.username, "abanob.dev");
  assert.strictEqual(p.name, "Abanob Sheref");
  assert.strictEqual(p.followers, 4820);
  assert.strictEqual(p.source, "public");
  assert.strictEqual(p.confidence, "unverified");
  assert.strictEqual(p.id, null, "الـ ID مش في الـ meta — لازم null");
});

test("أرقام مختصرة بتتحول", () => {
  const p = parsePublicProfile(F.PUBLIC_HTML_ABBREV, "big.account");
  assert.strictEqual(p.followers, 12500000);
  assert.strictEqual(p.mediaCount, 2400);
});

test("⚠️ صفحة login → PUBLIC_BLOCKED مش بيانات فاضية", () => {
  throwsCode(() => parsePublicProfile(F.PUBLIC_BLOCKED_HTML, "x"), "PUBLIC_BLOCKED");
});

test("الـ fallback مقفول افتراضياً", () => {
  assert.strictEqual(isPublicAllowed({}), false);
  assert.strictEqual(isPublicAllowed({ IG_ALLOW_PUBLIC: "1" }), true);
  assert.strictEqual(isPublicAllowed({ IG_ALLOW_PUBLIC: "0" }), false);
});

await testAsync("⚠️ مقفول → بيرمي **من غير** ما يلمس الشبكة", async () => {
  let called = false;
  await assert.rejects(
    fetchPublicProfile("abanob.dev", {
      env: {},
      fetchImpl: async () => {
        called = true;
        return new Response("");
      },
    }),
    (err) => err.code === "PUBLIC_DISABLED",
  );
  assert.strictEqual(called, false, "نادى fetch رغم إن الـ fallback مقفول!");
});

await testAsync("اسم مستخدم بايظ بيترفض قبل الشبكة", async () => {
  let called = false;
  await assert.rejects(
    fetchPublicProfile("../../etc/passwd", {
      env: { IG_ALLOW_PUBLIC: "1" },
      fetchImpl: async () => {
        called = true;
        return new Response("");
      },
    }),
    (err) => err.code === "BAD_USERNAME",
  );
  assert.strictEqual(called, false);
});

await testAsync("@ في الأول بيتشال", async () => {
  const p = await fetchPublicProfile("@abanob.dev", {
    env: { IG_ALLOW_PUBLIC: "1" },
    fetchImpl: async (url) => {
      assert.ok(!url.includes("%40"), `الـ @ وصل للـ URL: ${url}`);
      return new Response(F.PUBLIC_HTML, { status: 200 });
    },
  });
  assert.strictEqual(p.username, "abanob.dev");
});

await testAsync("429 → RATE_LIMITED برسالة صريحة", async () => {
  await assert.rejects(
    fetchPublicProfile("x", {
      env: { IG_ALLOW_PUBLIC: "1" },
      fetchImpl: async () => new Response("", { status: 429 }),
    }),
    (err) => err.code === "RATE_LIMITED" && err.hint.includes("توكن"),
  );
});

await testAsync("404 → NOT_FOUND", async () => {
  await assert.rejects(
    fetchPublicProfile("nope", {
      env: { IG_ALLOW_PUBLIC: "1" },
      fetchImpl: async () => new Response("", { status: 404 }),
    }),
    (err) => err.code === "NOT_FOUND",
  );
});

// ═════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(64)}`);
console.log(`  ✅ ${passed} نجحت   ${failed ? `❌ ${failed} فشلت` : ""}`);
console.log(`${"═".repeat(64)}\n`);
process.exit(failed ? 1 : 0);
