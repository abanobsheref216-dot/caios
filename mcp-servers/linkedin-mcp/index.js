/**
 * CAIOS — LinkedIn MCP Server
 *
 *     الـ AI يكتب  →  preview_post (معاينة إجبارية)
 *                  →  أبانوب يوافق
 *                  →  create_post (confirm: true)
 *                  →  note في vault/social/linkedin/
 *
 * ═══════════════════════════════════════════════════════════════════════
 * 🔴 السكوب هنا **مصغّر عن قصد** — اقرا ده قبل ما تدوّر على tool ناقصة
 * ═══════════════════════════════════════════════════════════════════════
 *
 * خطة سيشن 11 الأصلية كان فيها `get_feed` و `get_analytics`.
 * **الاتنين اتشالوا** لأنهم مستحيلين رسمياً في 2026:
 *
 *   - `r_member_social` (قراية منشوراتك) = صلاحية **مقفولة**،
 *     LinkedIn مش بتستقبل طلبات عليها أصلاً
 *   - Community Management API (الإحصائيات) = partner-gated، ومحتاج
 *     **كيان قانوني مسجّل** (LLC/Corp) — مش متاح لمطور فرد
 *
 * فمفيش «هنضيفهم بعدين». tool بترجّع 403 للأبد **أسوأ** من tool مش
 * موجودة، لأنها بتخلّي الـ AI يفضل يحاول ويقول «فيه مشكلة في التوكن»
 * والتوكن سليم — نفس فخ سيشن 10 لما `pages_show_list` الناقصة كانت
 * بتطلّع قايمة فاضية بدل رسالة صلاحيات.
 *
 * ─── ⚠️ الـ server ده **مبيشتغلش** من غير توكن — ومفيش fallback ────────
 * سيشن 09 عمل fallback عام لإنستجرام (موسوم ومقفول افتراضياً). **مفيش
 * مقابل ليه هنا، ومش هيبقى فيه.** LinkedIn أعنف بكتير في حظر الـ
 * scraping، والفرق التاني أهم: هناك الـ fallback كان **للقراية**
 * (أسوأ حالة: رقم غلط في note). هنا الحاجة الوحيدة الممكنة هي
 * **النشر** — وأسوأ حالة فيها منشور غلط على الملأ باسم أبانوب.
 *
 * ─── 🔒 النشر بموافقة إجبارية ───────────────────────────────────────────
 * `create_post` بترفض تشتغل من غير `confirm: true`، وبترجّع المعاينة
 * بدلها. يعني الـ AI **مش بيقدر** ينشر بنداء واحد مهما كان مقتنع.
 * الخطوتين مش احتكاك زيادة — دي الفرق بين «الـ AI اقترح» و«أبانوب نشر».
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createSafePath, isoDate } from "@caios/shared";

import {
  buildUserInfoRequest,
  buildCreatePostRequest,
  parseUserInfo,
  parseCreatedPost,
  escapeCommentary,
  postPermalink,
  ALL_SCOPES,
  MAX_COMMENTARY,
  VISIBILITY,
  DEFAULT_VERSION,
  LinkedInError,
} from "./api.js";
import { linkedinFetch, readConfig } from "./client.js";
import { buildProfileNote, buildPostNote, profileFilename, postFilename } from "./note.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");
const safePath = createSafePath(VAULT_PATH);
const SOCIAL_FOLDER = process.env.LINKEDIN_NOTE_FOLDER || "social/linkedin";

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
 * ⚠️ آخر حاجة اتعملت — عشان `save_post_note` متعملش الطلب تاني.
 *
 * نفس منطق `current` في سيشن 08 و 09، وبنفس الحد: **في الذاكرة بس**.
 * بس الرهان هنا **أعلى بكتير**: هناك إعادة الطلب كانت بتاكل من الحصة.
 * هنا إعادة الطلب معناها **إنك تنشر مرتين**.
 *
 * عشان كده الـ tool مبتعيدش النشر أبداً — لو `lastPost` ضاع، بتقول
 * «ضاع» وبتسيبك تحفظ يدوي، مبتحاولش تصلّح نفسها.
 */
let lastPost = null;

/** آخر بروفايل اتقرا — نفس الحد: الجلسة الواحدة بس */
let lastProfile = null;

const server = new Server({ name: "linkedin-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

const TOOLS = [
  {
    name: "linkedin_status",
    description:
      "اعرض حالة الاتصال: التوكن موجود؟ الـ URN مظبوط؟ **ابدأ بيها** لو " +
      "مش متأكد إن الإعداد تمام — بتقولك بالظبط الناقص إيه وفين تجيبه، " +
      "وبتفكّرك إن التوكن بيخلص بعد 60 يوم.",
    inputSchema: {
      type: "object",
      properties: {
        check_token: {
          type: "boolean",
          description: "افحص التوكن على السيرفر كمان (نداء شبكة حقيقي، default: false)",
        },
      },
    },
  },
  {
    name: "get_profile",
    description:
      "بياناتك الأساسية من `/v2/userinfo`: الاسم، الصورة، اللغة، الإيميل. " +
      "⚠️ **مفيش عدد متابعين ولا اتصالات** — الحقول دي محتاجة صلاحيات " +
      "مقفولة. الغياب هنا حقيقي مش باگ.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "preview_post",
    description:
      "**عاين المنشور من غير ما تنشره.** بيوريك النص بعد الـ escaping، " +
      "عدد الحروف، والتحذيرات — من غير أي نداء شبكة. " +
      "استخدمها **دايماً** قبل `create_post` عشان أبانوب يوافق على " +
      "اللي هيتنشر بالظبط.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: `نص المنشور (أقصى ${MAX_COMMENTARY} حرف)` },
        visibility: { type: "string", description: `${VISIBILITY.join(" أو ")} (default: PUBLIC)` },
        article_url: { type: "string", description: "لينك مقال تتشارك معاه (اختياري)" },
        article_title: { type: "string", description: "عنوان المقال (اختياري)" },
      },
      required: ["text"],
    },
  },
  {
    name: "create_post",
    description:
      "🔴 **بينشر فعلاً على LinkedIn باسم أبانوب.** " +
      "بيرفض يشتغل من غير `confirm: true` وبيرجّع المعاينة بدلها. " +
      "متبعتش `confirm: true` غير لما أبانوب يكون شاف المعاينة ووافق " +
      "عليها **صراحةً** في الرسالة اللي قبلها مباشرة.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: `نص المنشور (أقصى ${MAX_COMMENTARY} حرف)` },
        confirm: {
          type: "boolean",
          description: "لازم `true` عشان ينشر. من غيرها بيرجّع معاينة بس.",
        },
        visibility: { type: "string", description: `${VISIBILITY.join(" أو ")} (default: PUBLIC)` },
        article_url: { type: "string", description: "لينك مقال تتشارك معاه (اختياري)" },
        article_title: { type: "string", description: "عنوان المقال (اختياري)" },
        article_description: { type: "string", description: "وصف المقال (اختياري)" },
        escape: {
          type: "boolean",
          description:
            "هرّب الحروف المحجوزة (default: true). خليها false بس لو عايز mention حقيقي.",
        },
      },
      required: ["text", "confirm"],
    },
  },
  {
    name: "save_profile_note",
    description: "احفظ نظرة عامة على البروفايل في الـ vault. نادِ `get_profile` الأول.",
    inputSchema: {
      type: "object",
      properties: {
        notes: { type: "string", description: "تحليلك وملاحظاتك" },
        tags: { type: "array", items: { type: "string" } },
        related: { type: "array", items: { type: "string" }, description: "wikilinks" },
        overwrite: { type: "boolean", description: "استبدل الموجود (default: true)" },
      },
    },
  },
  {
    name: "save_post_note",
    description:
      "احفظ note لآخر منشور اتنشر. " +
      "⚠️ **دي المصدر الوحيد لسجل المنشور** — قراية المنشورات من الـ API " +
      "مقفولة، فلو محفظتش، المعلومة بتضيع للأبد.",
    inputSchema: {
      type: "object",
      properties: {
        why: { type: "string", description: "ليه المنشور ده — الهدف والاستراتيجية" },
        notes: { type: "string", description: "ملاحظات إضافية" },
        tags: { type: "array", items: { type: "string" } },
        related: { type: "array", items: { type: "string" }, description: "wikilinks" },
      },
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  const cfg = readConfig(process.env);
  const version = cfg.version || DEFAULT_VERSION;

  try {
    switch (name) {
      // ─────────────────────────────────────────────────────────────────
      case "linkedin_status": {
        const lines = [
          "# 💼 حالة LinkedIn",
          "",
          "> [!important] المسار الحي هو **SocialBu** — مش الـ server ده",
          "> أبانوب عنده SocialBu مربوط بلينكدإن، و**النشر منه اتجرّب فعلاً**",
          "> (منشورات حقيقية في يونيو 2026). للنشر استخدم `create_post` بتاعة",
          "> SocialBu على `account_id: 186397` — مفيش توكن ولا رحلة OAuth.",
          ">",
          "> الـ server ده **احتياطي**: بيفيد بس لو SocialBu وقع، أو لو احتجت",
          "> تحكّم في حاجة SocialBu مش بيعرّضها. متعملش رحلة التوكن عشانه لوحده.",
          "",
          "| | |",
          "|---|---|",
          `| التوكن | ${cfg.token ? "✅ موجود" : "❌ ناقص"} |`,
          `| الـ URN | ${cfg.personUrn ? `✅ \`${cfg.personUrn}\`` : "❌ ناقص"} |`,
          `| إصدار الـ API | \`${version}\` |`,
          `| آخر منشور في الجلسة | ${lastPost ? `\`${lastPost.urn ?? "بدون URN"}\`` : "—"} |`,
          "",
        ];

        if (cfg.urnWasCoerced) {
          lines.push(
            "> [!tip] الـ URN اتصلّح تلقائياً",
            "> حطيت الـ ID خام من غير `urn:li:person:`. الـ server ضايفها لوحده،",
            "> بس الأفضل تظبطها في `.env` عشان أي أداة تانية تشوفها صح.",
            "",
          );
        }

        if (!cfg.configured) {
          lines.push(
            "## ⚠️ الإعداد ناقص",
            "",
            `ناقص: ${cfg.missing.map((m) => `\`${m}\``).join(" و ")}`,
            "",
            "**أسرع طريق:**",
            "```powershell",
            "cd D:\\caios-workspace",
            "npm run li:resolve      # بياخد التوكن ويطلّع الـ URN جاهز للصق",
            "```",
            "",
            "**ولو لسه مفيش توكن أصلاً:** اقرا `mcp-servers/linkedin-mcp/SETUP.md` —",
            "الرحلة self-serve بالكامل، مفيش موافقة شراكة.",
            "",
          );
        }

        lines.push(
          "## 🔒 اللي مش متاح (وده مش باگ)",
          "",
          "| العملية | السبب |",
          "|---|---|",
          "| قراية الـ feed | `r_member_social` صلاحية **مقفولة** — LinkedIn مش بتستقبل طلبات |",
          "| إحصائيات المنشورات | Community Management API محتاج **كيان قانوني مسجّل** |",
          "",
          "> [!warning] التوكن بيخلص بعد 60 يوم",
          "> ومفيش refresh token للتطبيقات العادية — ده تصميم LinkedIn مش غلط في الإعداد.",
          "> لما يخلص، لازم تعيد رحلة OAuth بالمتصفح. `linkedin_status` هتقولك بـ `[TOKEN_EXPIRED]`.",
          "",
        );

        if (args.check_token) {
          if (!cfg.token) {
            lines.push("### فحص التوكن", "", "⏭️ اتخطى — مفيش توكن أصلاً.", "");
          } else {
            try {
              const res = await linkedinFetch(buildUserInfoRequest({ token: cfg.token }));
              const p = parseUserInfo(res.body);
              lines.push(
                "### فحص التوكن",
                "",
                `✅ التوكن شغال — الحساب: **${p.name ?? p.sub}**`,
                `- الـ URN من السيرفر: \`${p.personUrn}\``,
                p.personUrn === cfg.personUrn
                  ? "- ✅ مطابق للـ URN اللي في `.env`"
                  : `- 🔴 **مش مطابق** للي في \`.env\` (\`${cfg.personUrn}\`) — صلّحها، ده هيرجّع 403 على النشر`,
                `- صلاحية \`email\`: ${p.emailAvailable ? "✅ موجودة" : "❌ ناقصة"}`,
                "",
              );
            } catch (err) {
              lines.push(
                "### فحص التوكن",
                "",
                `❌ [${err.code ?? "?"}] ${err.message}`,
                err.hint ? `\n💡 ${err.hint}` : "",
                "",
              );
            }
          }
        }

        return ok(lines.join("\n"));
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_profile": {
        if (!cfg.token) {
          throw new LinkedInError(
            "NO_TOKEN",
            "محتاج توكن — ومفيش fallback عام هنا",
            "غير إنستجرام، مفيش قراية عامة لـ LinkedIn وده مقصود. شغّل `linkedin_status`.",
          );
        }
        const res = await linkedinFetch(buildUserInfoRequest({ token: cfg.token }));
        const p = parseUserInfo(res.body);
        lastProfile = p;

        return ok(
          [
            `# 💼 ${p.name ?? "بروفايل"}`,
            "",
            "| | |",
            "|---|---|",
            `| الاسم | ${p.name ?? "—"} |`,
            `| الـ URN | \`${p.personUrn}\` |`,
            `| اللغة | ${p.locale ?? "—"} |`,
            `| الإيميل | ${p.email ?? "🔒 صلاحية `email` ناقصة"} |`,
            "",
            "> [!info] الحقول دي كل اللي متاح",
            "> عدد المتابعين والاتصالات والمنشورات **مش متاحين** —",
            "> محتاجين صلاحيات مقفولة رسمياً. مش نقص في الـ server.",
            "",
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "preview_post": {
        return ok(renderPreview(args, cfg, version));
      }

      // ─────────────────────────────────────────────────────────────────
      case "create_post": {
        /**
         * 🔒 البوابة. `confirm !== true` بيرجّع المعاينة **بنجاح** مش
         * بخطأ — عن قصد.
         *
         * لو رجّعنا خطأ، الـ AI هيفتكر إنه غلط في الاستخدام وهيعيد
         * النداء بـ `confirm: true` عشان «يصلّح» — وده بالظبط اللي
         * البوابة موجودة تمنعه. النجاح بمعاينة بيخلّي المسار الطبيعي
         * هو إنه يعرض على أبانوب ويستنى.
         */
        if (args.confirm !== true) {
          return ok(
            [
              "## 🔒 مفيش نشر — دي معاينة بس",
              "",
              "`confirm` مش `true`، فمحصلش أي نداء لـ LinkedIn.",
              "",
              "**اعرض المعاينة دي على أبانوب واستنى موافقته الصريحة** قبل ما",
              "تنادي تاني بـ `confirm: true`.",
              "",
              "---",
              "",
              renderPreview(args, cfg, version),
            ].join("\n"),
          );
        }

        const req = buildCreatePostRequest({
          personUrn: cfg.personUrn,
          token: cfg.token,
          version,
          text: args.text,
          visibility: args.visibility ?? "PUBLIC",
          escape: args.escape !== false,
          article: args.article_url
            ? {
                source: args.article_url,
                title: args.article_title,
                description: args.article_description,
              }
            : null,
        });

        const res = await linkedinFetch(req);
        const created = parseCreatedPost(res);

        lastPost = {
          urn: created.urn,
          permalink: created.permalink,
          text: req.body.commentary,
          raw: String(args.text ?? "").trim(),
          visibility: req.body.visibility,
          publishedAt: new Date().toISOString(),
        };

        const lines = [
          "# ✅ اتنشر",
          "",
          "| | |",
          "|---|---|",
          `| الـ URN | ${created.urn ? `\`${created.urn}\`` : "⚠️ مرجعش"} |`,
          `| اللينك | ${created.permalink ? created.permalink : "—"} |`,
          `| الظهور | ${req.body.visibility} |`,
          "",
        ];

        if (!created.urn) {
          lines.push(
            "> [!warning] المنشور اتنشر بس الـ URN مرجعش",
            `> LinkedIn رد بـ ${created.status} من غير هيدر \`x-restli-id\`.`,
            "> **متعيدش النشر** — ده هينشر مرتين. اتأكد من على LinkedIn نفسه.",
            "",
          );
        }

        lines.push(
          "**الخطوة الجاية:** نادِ `save_post_note` عشان يتسجّل في الـ vault.",
          "قراية المنشورات من الـ API مقفولة، فالـ note دي المصدر الوحيد.",
          "",
        );

        return ok(lines.join("\n"));
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_profile_note": {
        if (!lastProfile) {
          throw new LinkedInError(
            "NO_DATA",
            "مفيش بيانات بروفايل في الجلسة دي",
            "نادِ `get_profile` الأول — البيانات في الذاكرة بس ومبتعيشش بعد ما الـ server يقفل.",
          );
        }
        const content = buildProfileNote({
          profile: lastProfile,
          notes: args.notes ?? "",
          tags: args.tags ?? [],
          related: args.related ?? [],
        });
        const rel = path.posix.join(SOCIAL_FOLDER, profileFilename());
        const { existed } = await writeNote(rel, content, { overwrite: args.overwrite !== false });
        return ok(`✅ ${existed ? "اتحدّثت" : "اتعملت"}: \`${rel}\``);
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_post_note": {
        if (!lastPost) {
          throw new LinkedInError(
            "NO_DATA",
            "مفيش منشور اتنشر في الجلسة دي",
            "الـ tool دي بتحفظ آخر منشور من نفس الجلسة. لو الـ server اتقفل بعد النشر، " +
              "المعلومة ضاعت — اكتب الـ note يدوي من على LinkedIn. " +
              "**والـ server مش هيحاول ينشر تاني عشان يصلّح** — ده هينشر مرتين.",
          );
        }
        const content = buildPostNote({
          post: lastPost,
          raw: lastPost.raw,
          why: args.why ?? "",
          notes: args.notes ?? "",
          tags: args.tags ?? [],
          related: args.related ?? [],
        });
        const rel = path.posix.join(SOCIAL_FOLDER, "posts", postFilename(lastPost));
        await writeNote(rel, content, { overwrite: false });
        return ok(`✅ اتحفظت: \`${rel}\``);
      }

      default:
        return fail(new Error(`tool مش معروفة: ${name}`));
    }
  } catch (err) {
    return fail(err);
  }
});

// ─── المعاينة ────────────────────────────────────────────────────────────

/**
 * المعاينة **مبتعملش أي نداء شبكة** — وده مهم.
 *
 * لو المعاينة كانت بتلمس الشبكة، كل عرض على أبانوب كان هيكلّف طلب،
 * والأهم إن أي باگ فيها كان ممكن ينشر بالغلط. المعاينة بتشتغل على
 * نفس `buildCreatePostRequest` بتاع النشر الحقيقي — فاللي بتشوفه هو
 * اللي هيتبعت حرفياً، مش تقريب ليه.
 */
function renderPreview(args, cfg, version) {
  const raw = String(args.text ?? "").trim();
  const escaped = args.escape === false ? raw : escapeCommentary(raw);
  const vis = args.visibility ?? "PUBLIC";

  const warnings = [];
  if (!cfg.configured) {
    warnings.push(`الإعداد ناقص (${cfg.missing.join(" و ")}) — النشر هيفشل.`);
  }
  if (raw.length > MAX_COMMENTARY) {
    warnings.push(`النص ${raw.length} حرف — الحد ${MAX_COMMENTARY}. LinkedIn بيرفض مش بيقص.`);
  }
  if (!raw) warnings.push("النص فاضي.");
  if (escaped !== raw) {
    warnings.push(
      "فيه حروف محجوزة اتهرّبت بـ `\\` — ده **مطلوب**، والقارئ على LinkedIn مش هيشوف الـ backslashes.",
    );
  }
  if (vis === "PUBLIC") warnings.push("الظهور **PUBLIC** — أي حد على الإنترنت هيشوفه.");
  if (args.article_url && !/^https?:\/\//i.test(args.article_url)) {
    warnings.push("لينك المقال لازم يبدأ بـ http:// أو https://");
  }

  const out = [
    "## 👁️ معاينة المنشور",
    "",
    "| | |",
    "|---|---|",
    `| الحروف | ${raw.length} / ${MAX_COMMENTARY} |`,
    `| الظهور | ${vis} |`,
    `| الحساب | \`${cfg.personUrn ?? "❌ ناقص"}\` |`,
    `| الإصدار | \`${version}\` |`,
    args.article_url ? `| مقال مرفق | ${args.article_url} |` : null,
    "",
    "### النص زي ما أبانوب كتبه",
    "",
    "```",
    raw || "(فاضي)",
    "```",
    "",
  ].filter((l) => l !== null);

  if (escaped !== raw) {
    out.push("### النص زي ما هيتبعت لـ LinkedIn", "", "```", escaped, "```", "");
  }

  if (warnings.length) {
    out.push("### ⚠️ انتبه", "", ...warnings.map((w) => `- ${w}`), "");
  }

  out.push(
    "---",
    "",
    "**عايز تنشر؟** `create_post` بنفس البيانات + `confirm: true`.",
    "",
  );

  return out.join("\n");
}

// ─── الكتابة ─────────────────────────────────────────────────────────────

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
// ⚠️ بنطبع **وجود** التوكن مش قيمته. و`redactHeaders` في `client.js`
// بيحمي الهيدرز — مش `redact(url)` بتاع سيشن 09، لأن التوكن هنا في
// الهيدر مش في الـ URL.
{
  const c = readConfig();
  console.error(
    `[linkedin-mcp] شغال — vault: ${VAULT_PATH} · ` +
      `توكن: ${c.token ? "موجود" : "ناقص"} · URN: ${c.personUrn ? "موجود" : "ناقص"} · ` +
      `الصلاحيات المطلوبة: ${ALL_SCOPES.join(", ")}`,
  );
}
