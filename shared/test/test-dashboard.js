/**
 * اختبارات renderer الداشبورد
 * تشغيل: node test/test-dashboard.js
 *
 * ⚠️ الـ fixtures هنا **مقصوصة من ردود حقيقية** اتسجّلت في سيشن 13
 * (`list_accounts` + `get_account_metrics` + `list_posts`) — مش من صنعي.
 * ده الفرق عن كل الـ fixtures اللي فاتت في المشروع، ومكتوب هنا عشان
 * اللي جاي بعدنا يعرف مستوى الثقة.
 */

import assert from "assert";
import { buildDashboard, readFollowers, PLATFORM_SPEC } from "../dashboard.js";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✅ ${name}`); }
  catch (e) { failed++; console.log(`  ❌ ${name}\n     ${e.message}`); }
}
const section = (t) => console.log(`\n\x1b[36m${t}\x1b[0m`);

// ─── fixtures حقيقية (2026-07-20) ────────────────────────────────────────

const ACCOUNTS = [
  { id: 186397, name: "Abanob Sheref", type: "linkedin.profile", active: true,
    post_maxlength: 3000, max_attachments: 20, post_media_required: false, extra_data: {} },
  { id: 193603, name: "abanob790", type: "instagram.api", active: true,
    post_maxlength: 2000, max_attachments: 10, post_media_required: true, extra_data: {} },
  { id: 193604, name: "Abanob Sheref", type: "twitter.profile", active: true,
    post_maxlength: 280, max_attachments: 4, post_media_required: false,
    extra_data: { subscription_type: "None" } },
  { id: 193605, name: "Abanob Sheref", type: "facebook.page", active: true,
    post_maxlength: 5000, max_attachments: 80, post_media_required: false, extra_data: {} },
  { id: 193606, name: "abanobsheref3", type: "tiktok.profile", active: true,
    post_maxlength: 2200, max_attachments: 35, post_media_required: true, extra_data: {} },
  { id: 193607, name: "Abanob Sheref", type: "google.youtube", active: true,
    post_maxlength: 5000, max_attachments: 1, post_media_required: true, extra_data: {} },
];

// 🔴 لاحظ: **مفيش صف لـ 186397 (لينكدإن)** — ده الرد الحقيقي زي ما هو.
const METRICS = {
  data: [
    { account_id: 193603, metrics: [], latest: [
      { type: "followers", value: 178, timestamp: "2026-07-20 07:00:05" },
      { type: "reach", value: 0, timestamp: "2026-07-19 07:00:00" },
      { type: "followers_by_country/IN", value: 77, timestamp: "2026-07-20 07:00:05" },
      { type: "followers_by_country/EG", value: 48, timestamp: "2026-07-20 07:00:05" },
      { type: "followers_by_country/UZ", value: 11, timestamp: "2026-07-20 07:00:05" },
      { type: "followers_by_gender_age/18-24_U", value: 48, timestamp: "2026-07-20 07:00:05" },
      { type: "followers_by_gender_age/18-24_M", value: 34, timestamp: "2026-07-20 07:00:05" },
      { type: "followers_by_gender_age/13-17_M", value: 29, timestamp: "2026-07-20 07:00:05" },
    ]},
    { account_id: 193604, metrics: [], latest: [
      { type: "followers", value: 0, timestamp: "2026-07-20 07:00:04" },
    ]},
    { account_id: 193605, metrics: [], latest: [
      { type: "fans", value: 2, timestamp: "2026-07-18 07:00:00" },
      { type: "impressions", value: 0, timestamp: "2026-07-18 07:00:00" },
    ]},
    { account_id: 193606, metrics: [], latest: [
      { type: "followers", value: 0, timestamp: "2026-07-20 07:00:06" },
      { type: "likes", value: 0, timestamp: "2026-07-20 07:00:06" },
    ]},
    { account_id: 193607, metrics: [], latest: [
      { type: "subscribers", value: 0, timestamp: "2026-07-20 07:00:06" },
      { type: "views", value: 0, timestamp: "2026-07-20 07:00:06" },
    ]},
  ],
};

const PUBLISHED = [
  { id: 8004435, account_type: "LinkedIn Profile", content: "🤖 من Google Drive لـ LinkedIn أوتوماتيك!",
    published_at: "2026-06-15 04:14:04",
    permalink: "https://www.linkedin.com/feed/update/urn:li:share:7472139338189983745" },
  { id: 8002571, account_type: "LinkedIn Profile", content: "🤖 اليوم جربت حاجة مختلفة...",
    published_at: "2026-06-14 18:47:03",
    permalink: "https://www.linkedin.com/feed/update/urn:li:share:7471996646462242816" },
];

const AT = "2026-07-20 12:00";
const render = (over = {}) => buildDashboard({
  accounts: ACCOUNTS, metrics: METRICS, published: PUBLISHED, scheduled: [],
  generatedAt: AT, ...over,
});

/** بيرجّع سطر الجدول اللي فيه اسم المنصة */
function rowFor(md, label) {
  const line = md.split("\n").find((l) => l.startsWith("|") && l.includes(label));
  assert.ok(line, `مفيش صف للمنصة "${label}"`);
  return line;
}

/**
 * بيرجّع **خانة القيمة** لوحدها.
 *
 * ⚠️ الفحص على السطر كله بيكدب: خانة الملاحظة فيها شرطة عادية
 * («صفر حقيقي — الحساب لسه جديد»)، فـ `row.includes("—")` بيعدّي
 * على صف قيمته 0 سليمة. الفرق بين «مش متاح» و«صفر» بيتقاس في
 * خانة القيمة بس — أي فحص أوسع من كده بيقيس حاجة تانية.
 */
function valueCell(md, label) {
  const cells = rowFor(md, label).split("|").map((c) => c.trim());
  return cells[2]; // ["", المنصة, القيمة, الملاحظة, ""]
}

// ─── 🔴 القاعدة الأساسية: «مش متاح» ≠ «صفر» ──────────────────────────────
section("القاعدة الأساسية — «مش متاح» ≠ «صفر»");

test("🔴 لينكدإن (مفيش صف أصلاً) بيطلع — مش 0", () => {
  const res = readFollowers(ACCOUNTS[0], new Map());
  assert.strictEqual(res.state, "unavailable");
  assert.strictEqual(res.value, undefined, "قيمة اتحطت على حاجة مش متاحة");
});

test("🔴 خانة قيمة لينكدإن شرطة — مش 0", () => {
  assert.strictEqual(valueCell(render(), "LinkedIn"), "—");
});

test("🔴 السبب مكتوب جنب الشرطة مش مسكوت عنه", () => {
  const row = rowFor(render(), "LinkedIn");
  assert.ok(row.includes("Community Management"), `مفيش سبب: ${row}`);
});

test("✅ تويتر عنده صفر **حقيقي** — خانته 0 مش شرطة", () => {
  assert.strictEqual(valueCell(render(), "X (Twitter)"), "0");
});

test("✅ الصفر الحقيقي متعلّم إنه حساب جديد", () => {
  assert.ok(rowFor(render(), "TikTok").includes("جديد"));
});

test("🔴 حساب موجود في list_accounts وغايب من الإحصائيات = مش متاح", () => {
  const md = render({ metrics: { data: [] } });
  for (const p of ["Instagram", "X (Twitter)", "TikTok", "YouTube"]) {
    assert.strictEqual(valueCell(md, p), "—", `${p} اتملى بصفر وهو غايب من الرد`);
  }
});

test("🔴 الصف موجود بس المقياس مش فيه = مش متاح (مش 0)", () => {
  const md = render({ metrics: { data: [{ account_id: 193603, latest: [
    { type: "reach", value: 0, timestamp: "x" }, // فيه reach بس مفيش followers
  ]}]}});
  assert.strictEqual(valueCell(md, "Instagram"), "—", "اتملى من مقياس تاني");
  assert.ok(rowFor(md, "Instagram").includes("followers"), "المفروض يقول أنهي مقياس ناقص");
});

test("🔴 `value: 0` مبيتبلعش كأنه غايب (فخ falsy)", () => {
  const res = readFollowers(ACCOUNTS[2],
    new Map([[193604, new Map([["followers", { value: 0, timestamp: "x" }]])]]));
  assert.strictEqual(res.state, "ok");
  assert.strictEqual(res.value, 0);
});

// ─── أسماء المقاييس مش موحّدة ────────────────────────────────────────────
section("أسماء المقاييس بتختلف بين المنصات");

test("فيسبوك بيقرا `fans` مش `followers`", () => {
  assert.strictEqual(PLATFORM_SPEC["facebook.page"].followerMetric, "fans");
  assert.strictEqual(valueCell(render(), "Facebook"), "2");
});

test("يوتيوب بيقرا `subscribers` مش `followers`", () => {
  assert.strictEqual(PLATFORM_SPEC["google.youtube"].followerMetric, "subscribers");
  assert.strictEqual(valueCell(render(), "YouTube"), "0");
});

test("🔴 لو فيسبوك اتقرا بـ followers كان هيبان مش متاح وهو شغال", () => {
  // إثبات إن الاسم مهم: نفس البيانات بمقياس غلط = خانة فاضية
  const res = readFollowers(
    { id: 193605, type: "facebook.page" },
    new Map([[193605, new Map([["followers", { value: 999, timestamp: "x" }]])]])
  );
  assert.strictEqual(res.state, "unavailable");
});

test("منصة مش في الخريطة = مش متاح مش تخمين", () => {
  const res = readFollowers({ id: 1, type: "threads.profile" }, new Map());
  assert.strictEqual(res.state, "unavailable");
  assert.ok(res.reason.includes("threads.profile"));
});

// ─── حدود النشر بتتقرا من البيانات الحية ─────────────────────────────────
section("حدود النشر — من list_accounts مش مكتوبة بالإيد");

test("الحد بيتغيّر لو SocialBu غيّره", () => {
  const modified = ACCOUNTS.map((a) =>
    a.type === "twitter.profile" ? { ...a, post_maxlength: 4000 } : a);
  const md = render({ accounts: modified });
  assert.ok(md.includes("4000"), "الحد اتكتب ثابت في الكود");
  assert.ok(!/تويتر: 280/.test(md), "لسه بيقول 280 من الذاكرة");
});

test("تحذير الـ280 بيتولّد من subscription_type", () => {
  assert.ok(render().includes("280 حرف حقيقي"));
});

test("مفيش تحذير لو الاشتراك مدفوع", () => {
  const paid = ACCOUNTS.map((a) =>
    a.type === "twitter.profile" ? { ...a, extra_data: { subscription_type: "Premium" } } : a);
  assert.ok(!render({ accounts: paid }).includes("مفيش تمديد"));
});

test("الميديا الإجبارية متعلّمة على إنستجرام و TikTok و يوتيوب", () => {
  const md = render();
  for (const p of ["Instagram", "TikTok", "YouTube"]) {
    const rows = md.split("\n").filter((l) => l.includes(p) && l.includes("🔴 آه"));
    assert.ok(rows.length > 0, `${p} مش متعلّم إن الميديا إجبارية`);
  }
});

test("«نفس البوست على كل المنصات» متعلّم إنه مستحيل", () => {
  assert.ok(render().includes("مستحيل كنص واحد"));
});

// ─── التوزيعات ───────────────────────────────────────────────────────────
section("توزيع الجمهور");

test("الدول مترتبة تنازلي وبالنسب", () => {
  const md = render();
  assert.ok(md.indexOf("الهند") < md.indexOf("أوزبكستان"), "الترتيب مش تنازلي");
  assert.ok(md.includes("77"), "رقم الهند ضاع");
});

test("كود دولة مش في الخريطة بيتعرض خام مش بيتخمّن", () => {
  const md = render({ metrics: { data: [{ account_id: 193603, latest: [
    { type: "followers", value: 5, timestamp: "x" },
    { type: "followers_by_country/ZZ", value: 5, timestamp: "x" },
  ]}]}});
  assert.ok(md.includes("ZZ"));
});

test("الفئات العمرية بتتجمع عبر الأجناس", () => {
  const md = render();
  // 18-24: U=48 + M=34 = 82
  assert.ok(md.includes("82"), "مجموع الفئة العمرية غلط");
});

test("تحذير «غير محدّد» موجود", () => {
  assert.ok(render().includes("مش لازم يساوي إجمالي المتابعين"));
});

test("قسم الجمهور بيختفي خالص لو مفيش توزيعات", () => {
  const md = render({ metrics: { data: [
    { account_id: 193604, latest: [{ type: "followers", value: 0, timestamp: "x" }] },
  ]}});
  assert.ok(!md.includes("🌍 الجمهور"), "قسم فاضي اتعرض");
});

// ─── المنشورات ───────────────────────────────────────────────────────────
section("سجل النشر");

test("المنشورات بتظهر بروابطها", () => {
  const md = render();
  assert.ok(md.includes("urn:li:share:7472139338189983745"));
  assert.ok(md.includes("2026-06-15 04:14:04"));
});

test("مفيش مجدول = جملة مش جدول فاضي", () => {
  const md = render();
  assert.ok(md.includes("مفيش حاجة مجدولة"));
});

test("🔒 الـ pipe في المحتوى مبيكسرش الجدول", () => {
  const md = render({ published: [
    { account_type: "X", content: "a | b | c", published_at: "2026-01-01", permalink: null },
  ]});
  const row = md.split("\n").find((l) => l.includes("a \\| b"));
  assert.ok(row, "الـ pipe متهربش — الجدول مكسور");
});

test("المحتوى الطويل بيتقص من غير ما يكسر السطر", () => {
  const md = render({ published: [
    { account_type: "X", content: "ك".repeat(500), published_at: "2026-01-01", permalink: null },
  ]});
  const row = md.split("\n").find((l) => l.includes("ككك"));
  assert.ok(row.length < 200, "السطر طويل جداً");
  assert.ok(row.includes("…"));
});

test("سطر جديد في المحتوى مبيكسرش الجدول", () => {
  const md = render({ published: [
    { account_type: "X", content: "سطر\nتاني", published_at: "2026-01-01", permalink: null },
  ]});
  const idx = md.split("\n").findIndex((l) => l.includes("سطر تاني"));
  assert.ok(idx >= 0, "السطر اتقسم لسطرين");
});

// ─── الشكل العام ─────────────────────────────────────────────────────────
section("الشكل العام والنقاء");

test("🔒 الدالة نقية — بترفض تشتغل من غير generatedAt", () => {
  assert.throws(() => buildDashboard({ accounts: ACCOUNTS, metrics: METRICS }), /generatedAt/);
});

test("نفس المدخل = نفس المخرج بالحرف", () => {
  assert.strictEqual(render(), render());
});

test("الحسابات المفصولة بتتشال", () => {
  const off = ACCOUNTS.map((a) => a.type === "tiktok.profile" ? { ...a, active: false } : a);
  const md = render({ accounts: off });
  assert.ok(!md.includes("TikTok"), "حساب مفصول اتعرض");
  assert.ok(md.includes("5 منصة نشطة"));
});

test("مفيش حسابات خالص = مبيرميش", () => {
  const md = buildDashboard({ accounts: [], metrics: {}, generatedAt: AT });
  assert.ok(md.includes("0 منصة نشطة"));
});

test("metrics ناقص تماماً = مبيرميش", () => {
  assert.doesNotThrow(() => buildDashboard({ accounts: ACCOUNTS, generatedAt: AT }));
});

test("الوصلات موجودة (قاعدة الـ vault)", () => {
  const md = render();
  assert.ok(md.includes("[[MOC-Social]]"));
  assert.ok(md.includes("[[SESSION_13_learned]]"));
});

test("🔒 سطر فاضي قبل كل جدول (Obsidian مبيرندرش من غيره)", () => {
  const lines = render().split("\n");
  lines.forEach((l, i) => {
    if (l.startsWith("|") && i > 0 && !lines[i - 1].startsWith("|")) {
      assert.strictEqual(lines[i - 1].trim(), "",
        `جدول من غير سطر فاضي قبله عند السطر ${i}: "${lines[i - 1]}"`);
    }
  });
});

test("🔒 مفيش فاصل --- ورا فاصل (قسم فاضي اتشال بفاصله)", () => {
  // الجمهور بيختفي هنا — لازم يختفي الفاصل بتاعه معاه
  const md = render({ metrics: { data: [
    { account_id: 193604, latest: [{ type: "followers", value: 0, timestamp: "x" }] },
  ]}});
  assert.ok(!/---\s*\n\s*---/.test(md), "فاصل ورا فاصل — قسم اتشال وفاصله فضل");
});

test("مفتاح القراية (— مقابل 0) موجود في الداشبورد نفسها", () => {
  const md = render();
  assert.ok(md.includes("مش متاح") && md.includes("صفر حقيقي"),
    "الداشبورد مبتشرحش الفرق للقارئ");
});

console.log(`\n${"─".repeat(50)}`);
console.log(failed === 0
  ? `\x1b[32m✅ ${passed} PASSED\x1b[0m`
  : `\x1b[31m❌ ${failed} FAILED\x1b[0m (${passed} passed)`);
process.exit(failed === 0 ? 0 : 1);
