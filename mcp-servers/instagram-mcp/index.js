/**
 * CAIOS — Instagram MCP Server
 *
 *     الحساب → بروفايل + منشورات + إحصائيات + تعليقات
 *            → الـ AI يحلل
 *            → dashboard في vault/social/instagram/
 *
 * ─── ⚠️ الـ server ده بيشتغل من غير مفاتيح — بشكل محدود جداً ────────────
 * غير `search-mcp` (اللي عنده DuckDuckGo كـ fallback حقيقي)، الـ fallback
 * هنا **مش بديل**. بيجيب صورة وبايو وأرقام تقريبية، وبس. المنشورات
 * والإحصائيات والتعليقات محتاجة توكن — نقطة.
 *
 * ده مقصود. البديل كان نكتب scraper للمنشورات ونسيبه يتكسر كل كام أسبوع
 * ويرجّع للـ AI بيانات نص مليانة يبني عليها تحليل. ورا القرار ده درس
 * سيشن 08 بالحرف: **`error` و `empty` قرارين مختلفين** — والأسوأ منهم
 * التالت، اللي هو ترجّع حاجة تبان صح وهي ناقصة.
 *
 * ─── الترتيب اللي اتاخد ─────────────────────────────────────────────────
 *   1. في توكن؟ → Graph API، كل الـ tools شغالة
 *   2. مفيش؟ → `get_profile` بس، وبعلامة `unverified` واضحة،
 *              و**بس لو** `IG_ALLOW_PUBLIC=1` (opt-in صريح)
 *   3. الباقي بيرمي برسالة بتقول محتاج إيه بالظبط وفين يجيبه
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createSafePath, isoDate } from "@caios/shared";

import {
  buildProfileRequest,
  buildMediaRequest,
  buildAccountInsightsRequest,
  buildMediaInsightsRequest,
  buildCommentsRequest,
  buildTagsRequest,
  buildTokenDebugRequest,
  parseProfile,
  parseMediaList,
  parseInsights,
  parseComments,
  INSIGHT_METRICS,
  DEFAULT_VERSION,
  InstagramError,
} from "./api.js";
import { graphFetch, readConfig } from "./client.js";
import { fetchPublicProfile, isPublicAllowed } from "./public.js";
import {
  buildDashboard,
  buildPostNote,
  dashboardFilename,
  postFilename,
  summarizePosts,
} from "./note.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");
const safePath = createSafePath(VAULT_PATH);
const SOCIAL_FOLDER = process.env.INSTAGRAM_NOTE_FOLDER || "social/instagram";

const ok = (text) => ({ content: [{ type: "text", text }] });

function fail(err) {
  const hint = err?.hint ? `\n\n💡 ${err.hint}` : "";
  const code = err?.code ? `[${err.code}] ` : "";
  return {
    content: [{ type: "text", text: `❌ ${code}${err?.message ?? err}${hint}` }],
    isError: true,
  };
}

/**
 * ⚠️ آخر حاجة اتجمعت — عشان `save_instagram_dashboard` متعملش الطلبات تاني.
 *
 * نفس منطق `current` في سيشن 08، وبنفس الحد: **في الذاكرة بس**. الجمع
 * والحفظ لازم يبقوا في نفس الجلسة. الرهان هنا أعلى شوية لأن Graph API
 * عنده حد استخدام على نافذة ساعة — كل إعادة بتاكل من الحصة.
 */
let current = null;

const server = new Server(
  { name: "instagram-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

const TOOLS = [
  {
    name: "instagram_status",
    description:
      "اعرض حالة الاتصال: التوكن موجود؟ صالح لإمتى؟ وإيه اللي اتجمع في " +
      "الجلسة دي. **ابدأ بيها** لو مش متأكد إن الإعداد تمام — بتقولك " +
      "بالظبط إيه الناقص وفين تجيبه.",
    inputSchema: {
      type: "object",
      properties: {
        check_token: {
          type: "boolean",
          description: "افحص التوكن على السيرفر كمان (نداء شبكة، default: false)",
        },
      },
    },
  },
  {
    name: "get_profile",
    description:
      "معلومات الحساب: متابعين، منشورات، بايو، صورة. " +
      "بيستخدم Graph API لو في توكن. " +
      "⚠️ من غير توكن بيجرّب الصفحة العامة — أرقام تقريبية وموسومة " +
      "`unverified`، ومحتاجة `IG_ALLOW_PUBLIC=1`.",
    inputSchema: {
      type: "object",
      properties: {
        username: {
          type: "string",
          description: "اسم المستخدم — للـ fallback العام بس. الـ Graph API بيستخدم الـ ID.",
        },
        account_id: { type: "string", description: "سيبها فاضية لاستخدام INSTAGRAM_ACCOUNT_ID" },
      },
    },
  },
  {
    name: "get_posts",
    description:
      "آخر منشورات الحساب بلايكاتها وتعليقاتها وروابطها. " +
      "⚠️ **محتاج توكن** — مفيش fallback عام للمنشورات، وده مقصود.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "عدد المنشورات 1-25 (default: 10)" },
        after: { type: "string", description: "cursor للصفحة التالية — من نتيجة قبل كده" },
        account_id: { type: "string" },
      },
    },
  },
  {
    name: "get_analytics",
    description:
      "إحصائيات الحساب أو منشور محدد (وصول، حفظ، مشاهدات بروفايل). " +
      "⚠️ محتاج توكن بصلاحية `instagram_manage_insights`. " +
      "⚠️ أسماء المقاييس بتتغيّر بين إصدارات الـ API — لو رجع خطأ 100، " +
      "جرّب `metric_set: \"legacy\"`.",
    inputSchema: {
      type: "object",
      properties: {
        media_id: { type: "string", description: "إحصائيات منشور واحد. سيبها فاضية لإحصائيات الحساب." },
        metric_set: {
          type: "string",
          enum: ["default", "legacy"],
          description: "legacy فيها impressions/engagement للإصدارات الأقدم",
        },
        metrics: {
          type: "array",
          items: { type: "string" },
          description: "مقاييس بالاسم — بتتخطى metric_set",
        },
        period: { type: "string", enum: ["day", "week", "days_28"], description: "default: day" },
        since: { type: "string", description: "YYYY-MM-DD" },
        until: { type: "string", description: "YYYY-MM-DD" },
        account_id: { type: "string" },
      },
    },
  },
  {
    name: "get_comments",
    description: "تعليقات منشور محدد. ⚠️ محتاج توكن.",
    inputSchema: {
      type: "object",
      properties: {
        media_id: { type: "string", description: "الـ ID بتاع المنشور — من get_posts" },
        limit: { type: "number", description: "1-50 (default: 25)" },
      },
      required: ["media_id"],
    },
  },
  {
    name: "get_mentions",
    description:
      "المنشورات اللي حسابك متعلّم فيها (tagged). " +
      "⚠️ **مش نفس المنشنز في الكابشن والتعليقات** — دي محتاجة webhooks " +
      "وسيرفر عام، بره نطاق الـ MCP ده. الـ tool بتقول ده في ردها.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "1-25 (default: 10)" },
        account_id: { type: "string" },
      },
    },
  },
  {
    name: "save_instagram_dashboard",
    description:
      "احفظ dashboard في vault/social/instagram/ بالمادة اللي اتجمعت في " +
      "الجلسة دي. انت بتبعت التحليل — الأرقام والجداول بتتبني تلقائياً. " +
      "بيضيف قسم تحذيرات فوق لو البيانات ناقصة أو من الـ fallback.",
    inputSchema: {
      type: "object",
      properties: {
        notes: { type: "string", description: "تحليلك — إيه اللي الأرقام دي بتقوله (markdown)" },
        tags: { type: "array", items: { type: "string" }, description: "lowercase و kebab-case" },
        related: { type: "array", items: { type: "string" }, description: "notes مرتبطة للـ wikilinks" },
        folder: { type: "string", description: `default: ${SOCIAL_FOLDER}` },
        overwrite: { type: "boolean", description: "default: true للـ dashboard" },
      },
    },
  },
  {
    name: "save_post_note",
    description:
      "احفظ note لمنشور واحد بتحليله وتعليقاته في vault/social/instagram/posts/. " +
      "المنشور لازم يكون في نتيجة get_posts في الجلسة دي.",
    inputSchema: {
      type: "object",
      properties: {
        media_id: { type: "string", description: "الـ ID بتاع المنشور" },
        analysis: { type: "string", description: "تحليلك للمنشور (markdown)" },
        tags: { type: "array", items: { type: "string" } },
        related: { type: "array", items: { type: "string" } },
        overwrite: { type: "boolean", description: "default: false" },
      },
      required: ["media_id"],
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  const cfg = readConfig(process.env);
  const version = cfg.version || DEFAULT_VERSION;

  try {
    switch (name) {
      // ─────────────────────────────────────────────────────────────────
      case "instagram_status": {
        const lines = [
          `# 📸 حالة Instagram`,
          ``,
          `> [!important] المسار الحي هو **SocialBu** — مش الـ server ده`,
          `> حساب إنستجرام مربوط ونشط على SocialBu (\`account_id: 193603\`,`,
          `> \`abanob790\`). النشر والإحصائيات الاتنين شغالين من هناك —`,
          `> **من غير توكن Meta ولا رحلة الـ8 خطوات**.`,
          `>`,
          `> 🔴 **الـ ID اتغيّر:** كان \`186396\` قبل إعادة الربط. الرقم القديم`,
          `> لسه بيظهر في \`list_posts\` وهو **ميت** — اقرا \`list_accounts\``,
          `> كل مرة، متخزّنش ID.`,
          `>`,
          `> الـ server ده **احتياطي**. رحلة توكن Meta مبقتش مطلوبة لأي حاجة`,
          `> بنعملها دلوقتي — متعملهاش غير لو احتجت حاجة SocialBu مش بيعرّضها.`,
          ``,
          `| | |`,
          `|---|---|`,
          `| التوكن | ${cfg.token ? "✅ موجود" : "❌ ناقص"} |`,
          `| الحساب | ${cfg.accountId ? `✅ \`${cfg.accountId}\`` : "❌ ناقص"} |`,
          `| إصدار الـ API | \`${version}\` |`,
          `| الـ fallback العام | ${isPublicAllowed(process.env) ? "🟡 مفتوح" : "🔒 مقفول"} |`,
          ``,
        ];

        if (!cfg.configured) {
          lines.push(
            `## ⚠️ الإعداد ناقص`,
            ``,
            `ناقص: ${cfg.missing.map((m) => `\`${m}\``).join(" و ")}`,
            ``,
            `**إزاي تجيبهم:**`,
            `1. حوّل حساب إنستجرام لـ Business/Creator (من التطبيق)`,
            `2. اربطه بصفحة فيسبوك`,
            `3. من \`developers.facebook.com\` اعمل App نوع Business`,
            `4. ضيف منتج **Instagram Graph API**`,
            `5. من **Graph API Explorer** اطلب الصلاحيات **الخمسة**:`,
            `   \`instagram_basic\`, \`pages_show_list\`, \`instagram_manage_insights\`,`,
            `   \`pages_read_engagement\`, \`instagram_content_publish\``,
            `6. حوّل التوكن لطويل المدى (60 يوم) — القصير بيموت في ساعة`,
            `7. حط التوكن في \`config/.env\` وشغّل من الـ terminal:`,
            "```",
            `npm run ig:resolve`,
            "```",
            `   بيلاقي الـ \`INSTAGRAM_ACCOUNT_ID\` لوحده ويطبعهولك.`,
            ``,
            `> ⚠️ **الصلاحيات بتتطلب وقت عمل التوكن ومش بتتضاف بعدين.**`,
            `> \`instagram_content_publish\` للنشر — اطلبها دلوقتي حتى لو`,
            `> لسه مش هتنشر، عشان متعملش رحلة Meta مرتين.`,
            `>`,
            `> ⚠️ الـ ID المطلوب هو **Instagram Business Account ID** مش الـ Page ID`,
            `> ولا اسم المستخدم. \`ig:resolve\` بيفرّق بينهم — متدوّرش بإيدك.`,
            ``,
          );

          if (!isPublicAllowed(process.env)) {
            lines.push(
              `**لحد ما ده يتظبط:** \`get_profile\` تقدر تجرّب الصفحة العامة، `,
              `بس محتاجة \`IG_ALLOW_PUBLIC=1\` — وبترجّع أرقام تقريبية بس.`,
              ``,
            );
          }
        }

        if (args.check_token && cfg.token) {
          try {
            const body = await graphFetch(buildTokenDebugRequest({ token: cfg.token, version }).url);
            const d = body?.data ?? {};
            const exp = d.expires_at ? new Date(d.expires_at * 1000) : null;
            const days = exp ? Math.round((exp - Date.now()) / 86400000) : null;
            lines.push(
              `## 🔑 فحص التوكن`,
              ``,
              `- صالح: ${d.is_valid ? "✅ أيوه" : "❌ لأ"}`,
              `- بينتهي: ${exp ? `${exp.toISOString().slice(0, 10)} (${days} يوم)` : "مبينتهيش"}`,
              `- الصلاحيات: ${(d.scopes ?? []).join(", ") || "—"}`,
              ``,
              days !== null && days < 7
                ? `> ⚠️ **التوكن هيموت خلال ${days} يوم.** جدّده من Graph API Explorer.`
                : ``,
              ``,
            );
          } catch (err) {
            lines.push(`## 🔑 فحص التوكن`, ``, `❌ ${err.message}`, err.hint ? `💡 ${err.hint}` : ``, ``);
          }
        }

        if (current) {
          lines.push(
            `## 📦 اللي اتجمع في الجلسة دي`,
            ``,
            `- بروفايل: ${current.profile ? `✅ @${current.profile.username ?? "?"}` : "—"}`,
            `- منشورات: ${current.posts?.length ?? 0}`,
            `- إحصائيات: ${current.insights?.length ?? 0} مقياس`,
            `- تعليقات محمّلة: ${Object.keys(current.comments ?? {}).length} منشور`,
            ``,
            `**جاهز للحفظ:** \`save_instagram_dashboard\``,
            ``,
          );
        } else {
          lines.push(`## 📦 الجلسة`, ``, `مفيش حاجة اتجمعت. ابدأ بـ \`get_profile\`.`, ``);
        }

        return ok(lines.filter((l) => l !== undefined).join("\n"));
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_profile": {
        const accountId = args.account_id || cfg.accountId;
        let profile;
        let note = null;

        if (cfg.token && accountId) {
          const { url } = buildProfileRequest({ accountId, token: cfg.token, version });
          profile = parseProfile(await graphFetch(url));
        } else {
          // مفيش توكن — الـ fallback بيرمي لوحده لو مقفول أو الاسم ناقص
          const username = args.username || cfg.accountId;
          if (!username) {
            throw new InstagramError(
              "NO_TOKEN",
              "مفيش توكن ولا اسم مستخدم",
              "شغّل `instagram_status` — بتقولك الناقص إيه بالظبط.",
            );
          }
          profile = await fetchPublicProfile(username, { env: process.env });
          note =
            `⚠️ **البيانات دي من الصفحة العامة مش من الـ Graph API.** ` +
            `الأرقام تقريبية (إنستجرام بيقرّبها في الوصف)، والـ parser ` +
            `متحققش من صفحة حقيقية. المنشورات والإحصائيات مش متاحة كده — ` +
            `محتاجة توكن.`;
        }

        current = { ...(current ?? {}), profile, date: isoDate() };

        return ok(
          [
            `# ${profile.name ?? profile.username ?? "حساب"}` +
              (profile.username ? ` (@${profile.username})` : ""),
            ``,
            note ? `${note}\n` : ``,
            `| | |`,
            `|---|---|`,
            `| 👥 متابعين | ${fmt(profile.followers)} |`,
            `| ➡️ بيتابع | ${fmt(profile.following)} |`,
            `| 🖼️ منشورات | ${fmt(profile.mediaCount)} |`,
            profile.website ? `| 🔗 موقع | ${profile.website} |` : ``,
            profile.id ? `| 🆔 | \`${profile.id}\` |` : ``,
            ``,
            profile.biography ? `**البايو:**\n> ${profile.biography.replace(/\n/g, "\n> ")}\n` : ``,
            `**الخطوة الجاية:** ` +
              (cfg.token
                ? `\`get_posts\` للمنشورات، أو \`get_analytics\` للإحصائيات.`
                : `حط توكن عشان توصل للمنشورات والإحصائيات — \`instagram_status\`.`),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_posts": {
        requireToken(cfg, "المنشورات");
        const accountId = args.account_id || cfg.accountId;
        const { url } = buildMediaRequest({
          accountId,
          token: cfg.token,
          version,
          limit: args.limit ?? 10,
          after: args.after,
        });
        const { posts, nextCursor, hasMore } = parseMediaList(await graphFetch(url));

        // ⚠️ بندمج مش بنستبدل — عشان `after` (الصفحة التانية) ميرميش الأولى
        const merged = mergeById(current?.posts ?? [], posts);
        current = { ...(current ?? {}), posts: merged, date: isoDate() };

        const stats = summarizePosts(posts);
        const lines = [
          `# 🖼️ ${posts.length} منشور`,
          ``,
          stats.counted < posts.length
            ? `⚠️ **${posts.length - stats.counted} منشور من غير بيانات تفاعل** — ` +
              `المتوسطات تحت محسوبة على ${stats.counted} بس. الأغلب صلاحية ناقصة.`
            : ``,
          stats.counted ? `متوسط التفاعل: **${fmt(stats.avgEngagement)}** · متوسط اللايكات: **${fmt(stats.avgLikes)}**` : ``,
          ``,
        ];

        for (const p of posts) {
          lines.push(
            `### ${(p.timestamp ?? "").slice(0, 10) || "—"} · ${p.type ?? "—"}`,
            `\`${p.id}\`${p.permalink ? ` · ${p.permalink}` : ""}`,
            `❤️ ${fmt(p.likes)} · 💬 ${fmt(p.comments)} · 🔥 ${fmt(p.engagement)}`,
            ``,
            p.caption ? `> ${truncate(p.caption.replace(/\n+/g, " "), 300)}` : `> _(بدون كابشن)_`,
            ``,
          );
        }

        if (hasMore) {
          lines.push(
            `---`,
            ``,
            `📄 في منشورات تانية. للصفحة الجاية: \`get_posts\` بـ ` +
              `\`after: "${nextCursor}"\``,
            ``,
          );
        }

        lines.push(
          `**الخطوة الجاية:** \`get_comments\` على منشور، \`get_analytics\` ` +
            `بـ \`media_id\`، أو \`save_instagram_dashboard\` لما تخلص.`,
        );

        return ok(lines.filter((l) => l !== undefined).join("\n"));
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_analytics": {
        requireToken(cfg, "الإحصائيات");

        const legacy = args.metric_set === "legacy";
        const isMedia = Boolean(args.media_id);
        const metrics =
          args.metrics?.length
            ? args.metrics
            : isMedia
              ? legacy
                ? INSIGHT_METRICS.media_legacy
                : INSIGHT_METRICS.media
              : legacy
                ? INSIGHT_METRICS.account_legacy
                : INSIGHT_METRICS.account;

        const { url } = isMedia
          ? buildMediaInsightsRequest({ mediaId: args.media_id, token: cfg.token, version, metrics })
          : buildAccountInsightsRequest({
              accountId: args.account_id || cfg.accountId,
              token: cfg.token,
              version,
              metrics,
              period: args.period || "day",
              since: args.since,
              until: args.until,
            });

        const insights = parseInsights(await graphFetch(url));

        if (!isMedia) current = { ...(current ?? {}), insights, date: isoDate() };
        else {
          current = {
            ...(current ?? {}),
            mediaInsights: { ...(current?.mediaInsights ?? {}), [args.media_id]: insights },
          };
        }

        if (!insights.length) {
          return ok(
            `# 📊 مفيش إحصائيات\n\n` +
              `الطلب نجح بس رجع فاضي. ده بيحصل لما:\n` +
              `- الحساب جديد أو متابعينه أقل من 100 (Meta بتخفي بعض المقاييس)\n` +
              `- المنشور نوعه مبيدعمش المقاييس دي (الـ Stories ليها مقاييس تانية)\n` +
              `- الفترة المطلوبة مفيهاش نشاط\n\n` +
              `💡 مش نفس الخطأ — الطلب عدّى، والبيانات هي اللي مش موجودة.`,
          );
        }

        const lines = [
          `# 📊 إحصائيات ${isMedia ? `المنشور \`${args.media_id}\`` : "الحساب"}`,
          ``,
          `| المقياس | الإجمالي | الفترة |`,
          `|---|---|---|`,
          ...insights.map((i) => `| ${i.title ?? i.metric} | ${fmt(i.total)} | ${i.period ?? "—"} |`),
          ``,
        ];

        for (const i of insights.filter((x) => x.series.length > 1)) {
          lines.push(`### ${i.title ?? i.metric}`, ``);
          for (const s of i.series) {
            lines.push(`- ${(s.at ?? "").slice(0, 10)}: ${fmt(s.value)}`);
          }
          lines.push(``);
        }

        return ok(lines.join("\n"));
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_comments": {
        requireToken(cfg, "التعليقات");
        const { url } = buildCommentsRequest({
          mediaId: args.media_id,
          token: cfg.token,
          version,
          limit: args.limit ?? 25,
        });
        const { comments, hasMore } = parseComments(await graphFetch(url));

        current = {
          ...(current ?? {}),
          comments: { ...(current?.comments ?? {}), [args.media_id]: comments },
        };

        if (!comments.length) return ok(`# 💬 مفيش تعليقات على المنشور ده`);

        return ok(
          [
            `# 💬 ${comments.length} تعليق`,
            ``,
            ...comments.map(
              (c) =>
                `- **@${c.username ?? "?"}** · ${(c.timestamp ?? "").slice(0, 10)}` +
                `${c.likes ? ` · ${c.likes} ❤️` : ""}\n  ${String(c.text).replace(/\n+/g, " ")}`,
            ),
            ``,
            hasMore ? `📄 في تعليقات تانية — زوّد \`limit\`.` : ``,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_mentions": {
        requireToken(cfg, "المنشنز");
        const { url } = buildTagsRequest({
          accountId: args.account_id || cfg.accountId,
          token: cfg.token,
          version,
          limit: args.limit ?? 10,
        });
        const { posts } = parseMediaList(await graphFetch(url));

        const header =
          `# 🏷️ ${posts.length} منشور متعلّم فيه حسابك\n\n` +
          `⚠️ **دي المنشورات اللي حسابك متـ\\"tag\\" فيها — مش المنشنز في ` +
          `الكابشن أو التعليقات.** المنشنز دي بتوصل عن طريق webhooks ` +
          `(سيرفر عام بيستقبل إشعارات) مش عن طريق سؤال الـ API، فهي بره ` +
          `نطاق الـ MCP ده.\n`;

        if (!posts.length) {
          return ok(`${header}\nمفيش منشورات متعلّم فيها حسابك في الفترة الأخيرة.`);
        }

        return ok(
          [
            header,
            ...posts.map(
              (p) =>
                `### ${(p.timestamp ?? "").slice(0, 10) || "—"} · ${p.type ?? "—"}\n` +
                `${p.permalink ?? ""}\n` +
                `❤️ ${fmt(p.likes)} · 💬 ${fmt(p.comments)}\n\n` +
                (p.caption ? `> ${truncate(p.caption.replace(/\n+/g, " "), 250)}\n` : ""),
            ),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_instagram_dashboard": {
        if (!current?.profile) {
          return fail({
            code: "NO_DATA",
            message: "مفيش بيانات حساب",
            hint: "شغّل `get_profile` الأول — الحفظ مبيجبش بيانات.",
          });
        }

        const folder = (args.folder || SOCIAL_FOLDER).replace(/\\/g, "/");
        const relPath = path.posix.join(folder, dashboardFilename());

        const content = buildDashboard({
          profile: current.profile,
          posts: current.posts ?? [],
          insights: current.insights ?? [],
          notes: args.notes ?? "",
          tags: args.tags ?? [],
          related: args.related ?? [],
          date: isoDate(),
        });

        // الـ dashboard بطبعه بيتحدّث — `overwrite` افتراضياً `true` هنا،
        // عكس التقارير في سيشن 08 اللي كل واحد فيها لحظة زمنية مستقلة
        const { existed } = await writeNote(relPath, content, {
          overwrite: args.overwrite !== false,
        });

        const stats = summarizePosts(current.posts ?? []);

        return ok(
          [
            `✅ اتحفظ: \`${relPath}\`${existed ? " (اتحدّث)" : ""}`,
            ``,
            `**@${current.profile.username ?? "?"}**`,
            `- ${fmt(current.profile.followers)} متابع`,
            `- ${current.posts?.length ?? 0} منشور متتبَّع` +
              (stats.counted < (current.posts?.length ?? 0)
                ? ` (${stats.counted} بس عندهم بيانات تفاعل)`
                : ""),
            `- ${current.insights?.length ?? 0} مقياس`,
            ``,
            current.profile.source === "public"
              ? `⚠️ الـ note اتكتبت بعلامة \`confidence: unverified\` لأن البيانات من الصفحة العامة.`
              : ``,
            args.related?.length
              ? ``
              : `💡 مبعتش \`related\` — اتربطت بـ [[MOC-Social]] بس.`,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_post_note": {
        const post = (current?.posts ?? []).find((p) => p.id === String(args.media_id));
        if (!post) {
          return fail({
            code: "POST_NOT_LOADED",
            message: `المنشور \`${args.media_id}\` مش في الجلسة دي`,
            hint: "شغّل `get_posts` الأول — الحفظ بيكتب اللي اتجمع مش بيجيب.",
          });
        }

        const folder = path.posix.join(
          (args.folder || SOCIAL_FOLDER).replace(/\\/g, "/"),
          "posts",
        );
        const relPath = path.posix.join(folder, postFilename(post));

        const content = buildPostNote({
          post,
          comments: current?.comments?.[post.id] ?? [],
          insights: current?.mediaInsights?.[post.id] ?? [],
          analysis: args.analysis ?? "",
          tags: args.tags ?? [],
          related: args.related ?? [],
        });

        const { existed } = await writeNote(relPath, content, {
          overwrite: Boolean(args.overwrite),
        });

        return ok(
          [
            `✅ اتحفظ: \`${relPath}\`${existed ? " (اتستبدل)" : ""}`,
            ``,
            `❤️ ${fmt(post.likes)} · 💬 ${fmt(post.comments)}`,
            (current?.comments?.[post.id]?.length ?? 0) === 0
              ? `\n💡 مفيش تعليقات محمّلة — \`get_comments\` قبل الحفظ بيضيفهم للـ note.`
              : ``,
          ].join("\n"),
        );
      }

      default:
        return fail(new Error(`Tool مش معروف: ${name}`));
    }
  } catch (err) {
    return fail(err);
  }
});

// ─── Utils ───────────────────────────────────────────────────────────────

/**
 * ⚠️ رسالة واحدة واضحة بدل ما كل tool تخترع رسالتها.
 *
 * الرسالة بتقول **إيه اللي مش شغال ليه** و**فين الخطوة الجاية** — مش
 * "unauthorized". السبب إن الخطأ ده هيحصل كتير في أول استخدام، ولو
 * الرسالة غامضة أبانوب هيدوّر في الأماكن الغلط.
 */
function requireToken(cfg, what) {
  if (!cfg.token || !cfg.accountId) {
    throw new InstagramError(
      "NEEDS_TOKEN",
      `${what} محتاجة توكن Graph API — مفيش fallback عام ليها`,
      `ناقص: ${cfg.missing.join(" و ")}. شغّل \`instagram_status\` للخطوات كاملة. ` +
        `الـ fallback العام بيجيب البروفايل بس، وده مقصود: بيانات نص ` +
        `مليانة أخطر من رسالة خطأ واضحة.`,
    );
  }
}

/** ادمج منشورات جديدة على القديمة من غير تكرار، والأحدث الأول */
function mergeById(oldArr, newArr) {
  const map = new Map(oldArr.map((p) => [p.id, p]));
  for (const p of newArr) map.set(p.id, p);
  return [...map.values()].sort((a, b) =>
    String(b.timestamp ?? "").localeCompare(String(a.timestamp ?? "")),
  );
}

function fmt(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  return Number(n).toLocaleString("en-US");
}

function truncate(s, max) {
  const t = String(s ?? "").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

async function writeNote(relPath, content, { overwrite = false } = {}) {
  const full = safePath(relPath);
  let existed = false;
  try {
    await fs.access(full);
    existed = true;
  } catch {}

  if (existed && !overwrite) {
    throw new Error(`الملف موجود: ${relPath}\nاستخدم overwrite: true لو عايز تستبدله.`);
  }

  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
  return { full, existed };
}

// ─── Start ───────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
// stdout محجوز للـ protocol — كل الـ logs على stderr.
// ⚠️ بنطبع **وجود** التوكن مش قيمته. الـ stderr بيتكتب في ملف log على
// الديسك، والملف ده بيتنسى. `redact` في `client.js` بيحمي أي URL بيتطبع.
console.error(
  `[instagram-mcp] شغال — vault: ${VAULT_PATH} · ` +
    `توكن: ${readConfig().token ? "موجود" : "ناقص"}`,
);
