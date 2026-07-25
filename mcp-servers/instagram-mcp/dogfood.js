/**
 * CAIOS — dogfooding لـ instagram-mcp
 *
 *     node dogfood.js              # كل الفحوصات
 *     node dogfood.js --public @username   # اختبر الـ fallback العام
 *
 * ─── ليه ده موجود ───────────────────────────────────────────────────────
 * **كل** اختبارات السيشن دي ماشية على fixtures من صنعي، والـ sandbox
 * محجوب عن `graph.facebook.com`. الاختبارات بتثبت إن الـ parser بيعمل
 * اللي إحنا متوقعينه — **مش** إن توقّعنا صح.
 *
 * درس سيشن 04 بالحرف: "الـ tests بتثبت إن الكود بيعمل اللي انت متوقعه —
 * الـ dogfooding بيثبت إن توقعاتك نفسها صح." الـ graph tools عدّت كل
 * اختباراتها وطلعت 3 بَقّات أول ما شافت الـ vault الحقيقي.
 *
 * ─── الحاجات اللي متأكدش منها ومحتاجة توكن حقيقي ────────────────────────
 * 1. **أسماء المقاييس.** `reach` موجود في v21.0؟ `impressions` اتشال
 *    فعلاً؟ الشكل مبيقولش — السيرفر هو اللي بيقول.
 * 2. **هل `like_count` بيختفي فعلاً** لما الصلاحية ناقصة، ولا بيرجع 0؟
 *    بنيت التفرقة بين `null` و `0` على الافتراض الأول.
 * 3. **شكل `/tags`** — هل بيرجع نفس حقول الـ media ولا أقل؟
 * 4. **الترقيم** — هل الـ `after` cursor بيشتغل زي ما متوقع؟
 */

import {
  buildProfileRequest,
  buildMediaRequest,
  buildAccountInsightsRequest,
  buildMediaInsightsRequest,
  buildTagsRequest,
  buildTokenDebugRequest,
  parseProfile,
  parseMediaList,
  parseInsights,
  INSIGHT_METRICS,
  ALL_SCOPES,
  DEFAULT_VERSION,
} from "./api.js";
import { graphFetch, readConfig, redact } from "./client.js";
import { fetchPublicProfile } from "./public.js";
import { summarizePosts } from "./note.js";

const cfg = readConfig(process.env);
const version = cfg.version || DEFAULT_VERSION;

let issues = 0;

const log = (...a) => console.log(...a);
const bad = (msg) => {
  issues++;
  console.log(`  🔴 ${msg}`);
};
const good = (msg) => console.log(`  ✅ ${msg}`);
const warn = (msg) => console.log(`  🟡 ${msg}`);

function section(t) {
  console.log(`\n${"═".repeat(64)}\n  ${t}\n${"═".repeat(64)}`);
}

// ─── الـ fallback العام (مسار منفصل، مش محتاج توكن) ─────────────────────

const publicIdx = process.argv.indexOf("--public");
if (publicIdx !== -1) {
  const username = process.argv[publicIdx + 1];
  if (!username) {
    console.error("استخدم: node dogfood.js --public @username");
    process.exit(1);
  }
  section(`الـ fallback العام — ${username}`);
  warn("ده بيعمل طلب حقيقي لـ instagram.com. الاستخدام الآلي مخالف لشروطهم.");
  try {
    const p = await fetchPublicProfile(username, { env: process.env });
    good(`رجع: ${p.name} (@${p.username})`);
    log(`     متابعين: ${p.followers ?? "—"} · بيتابع: ${p.following ?? "—"} · منشورات: ${p.mediaCount ?? "—"}`);
    if (p.followers === null) {
      bad("الأرقام كلها null — الوصف اتغيّر شكله أو رجع بلغة تانية. `parsePublicCounts` محتاج تحديث.");
    }
  } catch (err) {
    bad(`${err.code}: ${err.message}`);
    if (err.hint) log(`     💡 ${err.hint}`);
    if (err.code === "PUBLIC_BLOCKED") {
      log(`     ده الحد المتوقع — إنستجرام بيقفل ده بانتظام. مش باگ.`);
    }
  }
  process.exit(issues ? 1 : 0);
}

// ─── المسار الأساسي ─────────────────────────────────────────────────────

section("1. الإعدادات");

if (!cfg.configured) {
  bad(`ناقص: ${cfg.missing.join(" و ")}`);
  log(`
  الـ dogfood ده محتاج توكن حقيقي — ده كل الهدف منه.
  شغّل \`instagram_status\` من Claude للخطوات، أو:

    1. حساب Business/Creator مربوط بصفحة فيسبوك
    2. developers.facebook.com → App نوع Business → Instagram Graph API
    3. Graph API Explorer → اطلب الصلاحيات **الخمسة** مرة واحدة:
${ALL_SCOPES.map((s) => `         · ${s}`).join("\n")}

       ⚠️ الصلاحيات بتتطلب وقت عمل التوكن ومش بتتضاف بعدين.
          ناقصة واحدة = رحلة Meta كاملة تاني.

    4. التوكن الطويل (60 يوم) — القصير بيموت في ساعة
    5. حط التوكن **بس** في config/.env وشغّل:

         npm run ig:resolve

       بيلاقي الـ INSTAGRAM_ACCOUNT_ID لوحده ويطبعهولك.
       ⚠️ متدوّرش على الـ ID بإيدك — الـ Page ID والـ Account ID
          أرقام شبه بعض، والغلط بيطلع كـ «مش موجود» مش كنوع غلط.

  لاختبار الـ fallback العام بدل كده:
    node dogfood.js --public @username
`);
  process.exit(1);
}
good(`توكن موجود · حساب \`${cfg.accountId}\` · إصدار \`${version}\``);

// ─── 2. التوكن ──────────────────────────────────────────────────────────

section("2. صلاحية التوكن");

try {
  const d = (await graphFetch(buildTokenDebugRequest({ token: cfg.token, version }).url))?.data ?? {};
  if (!d.is_valid) bad("التوكن مش صالح");
  else good("التوكن صالح");

  const scopes = d.scopes ?? [];
  log(`     الصلاحيات: ${scopes.join(", ") || "—"}`);
  for (const need of ["instagram_basic", "instagram_manage_insights", "pages_read_engagement"]) {
    if (!scopes.includes(need)) warn(`ناقص \`${need}\` — بعض الـ tools هتفشل`);
  }

  if (d.expires_at) {
    const days = Math.round((d.expires_at * 1000 - Date.now()) / 86400000);
    if (days < 7) bad(`التوكن هيموت خلال ${days} يوم — جدّده`);
    else good(`صالح ${days} يوم كمان`);
  }
} catch (err) {
  bad(`${err.code}: ${err.message}`);
  if (err.hint) log(`     💡 ${err.hint}`);
}

// ─── 3. البروفايل ───────────────────────────────────────────────────────

section("3. البروفايل");

let profile = null;
try {
  profile = parseProfile(
    await graphFetch(buildProfileRequest({ accountId: cfg.accountId, token: cfg.token, version }).url),
  );
  good(`@${profile.username} — ${profile.followers?.toLocaleString("en-US") ?? "—"} متابع`);

  // ⚠️ الفخ: حقل موجود في الـ fixture ومش راجع من السيرفر
  for (const [k, v] of Object.entries(profile)) {
    if (v === null && !["website"].includes(k)) {
      warn(`\`${k}\` رجع null — الحقل مش مدعوم في \`${version}\` أو الصلاحية ناقصة`);
    }
  }
} catch (err) {
  bad(`${err.code}: ${err.message}`);
  if (err.hint) log(`     💡 ${err.hint}`);
}

// ─── 4. المنشورات — أهم فحص في الملف ده ─────────────────────────────────

section("4. المنشورات");

let posts = [];
try {
  const body = await graphFetch(
    buildMediaRequest({ accountId: cfg.accountId, token: cfg.token, version, limit: 10 }).url,
  );
  const parsed = parseMediaList(body);
  posts = parsed.posts;
  good(`${posts.length} منشور`);

  // ⚠️⚠️ ده الافتراض اللي البناء كله قايم عليه
  const nullLikes = posts.filter((p) => p.likes === null);
  const zeroLikes = posts.filter((p) => p.likes === 0);
  log(`     likes: ${posts.length - nullLikes.length} فيهم رقم · ${nullLikes.length} null · ${zeroLikes.length} صفر`);

  if (nullLikes.length === posts.length && posts.length) {
    bad(
      "كل الـ likes رجعت null — يا إما الصلاحية ناقصة، يا إما الحقل اتسمّى " +
        "بشكل تاني في الإصدار ده. راجع `MEDIA_FIELDS` في api.js.",
    );
  }

  const stats = summarizePosts(posts);
  if (stats.counted < posts.length) {
    warn(`${posts.length - stats.counted} منشور اتشال من المتوسطات (بيانات ناقصة)`);
  }
  if (stats.avgEngagement !== null) {
    log(`     متوسط التفاعل: ${stats.avgEngagement.toLocaleString("en-US")}`);
  }

  // الترقيم
  if (parsed.hasMore && parsed.nextCursor) {
    const page2 = parseMediaList(
      await graphFetch(
        buildMediaRequest({
          accountId: cfg.accountId,
          token: cfg.token,
          version,
          limit: 5,
          after: parsed.nextCursor,
        }).url,
      ),
    );
    const overlap = page2.posts.filter((p) => posts.some((q) => q.id === p.id));
    if (overlap.length) bad(`الصفحة التانية فيها ${overlap.length} منشور مكرر — الـ cursor غلط`);
    else good(`الترقيم شغال (${page2.posts.length} منشور جديد)`);
  } else {
    warn("مفيش صفحة تانية — الترقيم متجربش");
  }

  // ⚠️ الكابشنات الحقيقية بتكسر الـ YAML — نفس باگ سيشن 05
  const nasty = posts.filter((p) => /[:"'\n[\]{}#]/.test(p.caption ?? ""));
  log(`     ${nasty.length} كابشن فيه محارف بتكسر YAML خام (الـ fixture فيه واحد)`);
} catch (err) {
  bad(`${err.code}: ${err.message}`);
  if (err.hint) log(`     💡 ${err.hint}`);
}

// ─── 5. المقاييس — الفحص اللي مستحيل يتعمل من غير توكن ──────────────────

section("5. مقاييس الـ insights (الافتراض الأضعف)");

for (const [label, metrics] of [
  ["default", INSIGHT_METRICS.account],
  ["legacy", INSIGHT_METRICS.account_legacy],
]) {
  try {
    const got = parseInsights(
      await graphFetch(
        buildAccountInsightsRequest({
          accountId: cfg.accountId,
          token: cfg.token,
          version,
          metrics,
          period: "day",
        }).url,
      ),
    );
    if (!got.length) warn(`\`${label}\` عدّى بس رجع فاضي (حساب صغير؟ مفيش نشاط؟)`);
    else good(`\`${label}\` شغال: ${got.map((g) => `${g.metric}=${g.total}`).join(" · ")}`);
  } catch (err) {
    if (err.code === "FB_100") {
      warn(`\`${label}\` مرفوض في \`${version}\` — ${err.message}`);
    } else {
      bad(`\`${label}\`: ${err.code} ${err.message}`);
    }
  }
}

if (posts.length) {
  for (const [label, metrics] of [
    ["media default", INSIGHT_METRICS.media],
    ["media legacy", INSIGHT_METRICS.media_legacy],
  ]) {
    try {
      const got = parseInsights(
        await graphFetch(
          buildMediaInsightsRequest({ mediaId: posts[0].id, token: cfg.token, version, metrics }).url,
        ),
      );
      good(`\`${label}\`: ${got.map((g) => g.metric).join(", ") || "(فاضي)"}`);
    } catch (err) {
      if (err.code === "FB_100") warn(`\`${label}\` مرفوض — ${err.message}`);
      else bad(`\`${label}\`: ${err.code} ${err.message}`);
    }
  }
}

// ─── 6. المنشنز ─────────────────────────────────────────────────────────

section("6. /tags (المنشورات المتعلّم فيها)");

try {
  const { posts: tagged } = parseMediaList(
    await graphFetch(
      buildTagsRequest({ accountId: cfg.accountId, token: cfg.token, version, limit: 5 }).url,
    ),
  );
  good(`${tagged.length} منشور`);
  if (tagged.length && tagged[0].likes === null && tagged[0].comments === null) {
    warn("`/tags` رجع من غير أرقام تفاعل — الحقول المتاحة هنا أقل من `/media`");
  }
} catch (err) {
  if (err.code === "FB_100") warn(`\`/tags\` مش مدعوم بالحقول دي — ${err.message}`);
  else bad(`${err.code}: ${err.message}`);
}

// ─── 7. التوكن مبيتسربش ─────────────────────────────────────────────────

section("7. 🔒 تسريب التوكن");

const sample = buildProfileRequest({ accountId: cfg.accountId, token: cfg.token, version }).url;
if (redact(sample).includes(cfg.token)) bad("`redact` مش بيشيل التوكن!");
else good("`redact` بيشيل التوكن من الـ URL");

// ─── الخلاصة ────────────────────────────────────────────────────────────

section(issues ? `🔴 ${issues} مشكلة` : "✅ كله تمام");
if (!issues) {
  log(`  الافتراضات اتحققت على بيانات حقيقية. حدّث الـ fixtures لو الشكل اختلف.`);
} else {
  log(`  صلّح اللي فوق قبل ما تعتمد على الـ server ده في شغل حقيقي.`);
}
log("");
process.exit(issues ? 1 : 0);
