/**
 * CAIOS — Research MCP Server
 *
 * الـ workflow اللي بيربط سيشن 05-07 مع بعض:
 *
 *     موضوع → بحث ويب + بحث يوتيوب → قراية الصفحات → الـ AI يحلل
 *           → تقرير في vault/research/ → مربوط بالـ MOC
 *
 * ─── ليه server رابع ولا tools جوا search-mcp ───────────────────────────
 * لأن `search-mcp` مالوش أي علاقة بيوتيوب. لو حطينا الـ workflow جواه،
 * كل واحد بيستخدم `web_search` هيبقى محمّل معاه `yt-dlp` وشجرة التحليل.
 * ده بالظبط نوع الاقتران اللي اتصاد في سيشن 07 لما `search.js` كان
 * بيستورد من `providers/index.js` عشان دالة نصية واحدة.
 *
 * الـ server ده هو الوحيد اللي **من حقه** يعرف الاتنين — ده شغله.
 *
 * ─── ⚠️ deep imports مقصودة ──────────────────────────────────────────────
 * بنستورد `search-mcp/search.js` مش `search-mcp`. الـ main في الـ servers
 * التانية **بيشغّل MCP server على stdio أول ما يتحمّل** — استيراده كان
 * هيفتح server تاني جوا الـ process ده ويخرّب الـ protocol على stdout.
 *
 * ─── والـ server مبيلخّصش ────────────────────────────────────────────────
 * للمرة الرابعة على التوالي: `save_research_report` بتاخد الخلاصة
 * والاستنتاجات كـ parameters. الـ server بيجمع المادة، الـ AI بيفكّر.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createSafePath, isoDate } from "@caios/shared";

import { runSearch } from "search-mcp/search.js";
import { resolveProvider } from "search-mcp/providers/index.js";
import * as ytdlp from "youtube-mcp/ytdlp.js";

import { fetchPage } from "./fetch.js";
import { buildResearchReport, researchFilename, suggestReportTags, countDomains } from "./report.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");
const safePath = createSafePath(VAULT_PATH);
const RESEARCH_FOLDER = process.env.RESEARCH_NOTE_FOLDER || "research";

// ─── Helpers ─────────────────────────────────────────────────────────────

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
 * ⚠️ حالة البحث الحالي — عشان `save_research_report` متعملش كل حاجة تاني.
 *
 * نفس منطق `lastSearch` في سيشن 07، بس الرهان أكبر بكتير هنا: إعادة
 * `research_topic` معناها بحث + N صفحات + نداء yt-dlp. لو مخزّناش،
 * كل حفظ بيدفع التكلفة كلها مرتين.
 */
let current = null;

// ─── Server ──────────────────────────────────────────────────────────────

const server = new Server(
  { name: "research-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

const TOOLS = [
  {
    name: "research_topic",
    description:
      "ابدأ بحث كامل على موضوع: بيبحث في الويب، بيدوّر على فيديوهات يوتيوب، " +
      "وبيقرا أهم الصفحات بالكامل — كل ده في نداء واحد. " +
      "بيرجّع المادة الخام منظّمة عشان تقراها وتحللها انت. " +
      "⚠️ الـ tool دي **مبتلخّصش ومبتكتبش** — بعد ما تقرا النتايج، " +
      "نادي save_research_report بالخلاصة والاستنتاجات بتاعتك.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "الموضوع اللي عايز تبحث فيه" },
        web_limit: { type: "number", description: "عدد نتايج الويب 1-20 (default: 10)" },
        video_limit: { type: "number", description: "عدد الفيديوهات 0-10 (default: 3). حط 0 لتخطّي يوتيوب." },
        read_pages: {
          type: "number",
          description:
            "كام صفحة تتقرا بالكامل من أول النتايج (default: 3، أقصى 8). " +
            "كل صفحة نداء شبكة — 3 توازن معقول بين العمق والوقت.",
        },
        freshness: {
          type: "string",
          enum: ["d", "w", "m", "y"],
          description: "فلتر زمني للبحث: d يوم · w أسبوع · m شهر · y سنة",
        },
        region: { type: "string", description: "كود المنطقة — مثال: eg-ar" },
      },
      required: ["topic"],
    },
  },
  {
    name: "fetch_page",
    description:
      "اقرا صفحة ويب وحوّلها لنص نضيف. استخدمها لما نتيجة بحث تبان مهمة " +
      "والـ snippet مش كفاية. " +
      "⚠️ الصفحات اللي محتواها بيتبني بـ JavaScript بترجع فاضية — " +
      "الـ tool بتقولك ده في quality بدل ما تسيبك تفتكر إن المقالة فاضية.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "لينك الصفحة (http/https بس)" },
        max_chars: { type: "number", description: "أقصى عدد حروف (default: 12000)" },
      },
      required: ["url"],
    },
  },
  {
    name: "save_research_report",
    description:
      "احفظ تقرير البحث في vault/research/ بالـ template بتاع CAIOS. " +
      "بياخد المادة من آخر research_topic تلقائياً — انت بتبعت التحليل بس. " +
      "بيضيف frontmatter كامل، عدّ المصادر والمواقع، wikilinks، " +
      "وقسم 'حدود البحث' بالحاجات اللي متقراتش أو رجعت فاضية.",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "الخلاصة التنفيذية — إيه اللي البحث ده بيقوله (markdown)" },
        web_findings: { type: "string", description: "اللي طلع من المقالات (markdown)" },
        video_findings: { type: "string", description: "اللي طلع من الفيديوهات (markdown)" },
        conclusions: { type: "string", description: "الاستنتاجات — الحكم بتاعك مش تكرار المصادر" },
        topic: { type: "string", description: "سيبها فاضية لاستخدام موضوع آخر بحث" },
        tags: { type: "array", items: { type: "string" }, description: "tags — lowercase و kebab-case" },
        related: { type: "array", items: { type: "string" }, description: "notes مرتبطة للـ wikilinks" },
        folder: { type: "string", description: `المجلد (default: ${RESEARCH_FOLDER})` },
        overwrite: { type: "boolean", description: "استبدل لو موجود (default: false)" },
      },
      required: ["summary"],
    },
  },
  {
    name: "research_status",
    description:
      "اعرض حالة البحث الحالي: الموضوع، إيه اللي اتجمع، إيه اللي فشل، " +
      "وإيه اللي ناقص عشان تحفظ. ابدأ بيها لو مش فاكر وصلت لفين.",
    inputSchema: { type: "object", properties: {} },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    switch (name) {
      // ─────────────────────────────────────────────────────────────────
      case "research_topic": {
        const topic = String(args.topic ?? "").trim();
        if (!topic) return fail(new Error("الموضوع فاضي"));

        const webLimit = clamp(args.web_limit, 1, 20, 10);
        const videoLimit = clamp(args.video_limit, 0, 10, 3);
        const readPages = clamp(args.read_pages, 0, 8, 3);

        const problems = [];

        // 1) بحث الويب — لو فشل، الباقي مالوش لازمة
        const payload = await runSearch(resolveProvider(process.env), topic, {
          limit: webLimit,
          kind: "web",
          freshness: args.freshness || undefined,
          region: args.region || undefined,
          safe: true,
          env: process.env,
        });

        // 2) الفيديوهات — الفشل هنا **مش قاتل**
        //    yt-dlp ممكن ميكونش متنصب، أو يوتيوب يطلب إثبات إنك مش بوت.
        //    بحث من غير فيديوهات لسه بحث؛ بحث بيقع كله عشان يوتيوب وقع لأ.
        let videos = [];
        if (videoLimit > 0) {
          try {
            videos = await ytdlp.searchVideos(topic, { limit: videoLimit });
          } catch (err) {
            problems.push(`🎬 بحث يوتيوب فشل: ${err.message}${err.hint ? ` (${err.hint})` : ""}`);
          }
        }

        // 3) قراية الصفحات — بالتوازي، وكل واحدة بتفشل لوحدها
        //    ⚠️ `allSettled` مش `all`: صفحة واحدة بترجّع 403 مكنتش تخلّي
        //    الـ 3 يضيعوا. ده أكتر سيناريو متوقع أصلاً.
        const targets = payload.results.slice(0, readPages);
        const settled = await Promise.allSettled(targets.map((r) => fetchPage(r.url)));

        const pages = [];
        settled.forEach((s, i) => {
          if (s.status === "fulfilled") pages.push({ ...s.value, source: targets[i].source });
          else problems.push(`📄 ${targets[i].source ?? targets[i].url}: ${s.reason?.message ?? s.reason}`);
        });

        current = {
          topic,
          date: isoDate(),
          webResults: payload.results,
          videos,
          pages,
          provider: payload.providerName ?? payload.provider,
          confidence: payload.confidence ?? null,
          problems,
        };

        return ok(renderResearch(current));
      }

      // ─────────────────────────────────────────────────────────────────
      case "fetch_page": {
        const page = await fetchPage(args.url, {
          maxChars: clamp(args.max_chars, 500, 50000, 12000),
        });

        const notes = [
          page.redirected ? `↪︎ اتحوّل لـ: ${page.url}` : null,
          page.quality === "empty"
            ? `⚠️ **الصفحة رجعت شبه فاضية** (${page.chars} حرف). الأغلب محتواها ` +
              `بيتبني بـ JavaScript — الـ fetch بيشوف الـ HTML الأولي بس. ` +
              `متقولش إن المقالة فاضية؛ قول إنك مقدرتش تقراها.`
            : null,
          page.quality === "thin" ? `⚠️ النص قصير (${page.chars} حرف) — الاستخراج ممكن يكون ناقص.` : null,
          page.truncated ? `✂️ اتقص عند ${args.max_chars ?? 12000} حرف (الأصل ${page.chars}).` : null,
          page.extractedFrom === "body"
            ? `ℹ️ مالقتش <article> واضح — النص من الصفحة كلها، فممكن يكون فيه قوائم وتذييل.`
            : null,
        ].filter(Boolean);

        return ok(
          [
            `# ${page.title ?? "(بدون عنوان)"}`,
            ``,
            `${page.url}`,
            page.description ? `\n_${page.description}_` : ``,
            notes.length ? `\n${notes.join("\n")}` : ``,
            ``,
            `---`,
            ``,
            page.text || `_(مفيش نص)_`,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_research_report": {
        if (!current) {
          return fail({
            code: "NO_RESEARCH",
            message: "مفيش بحث محفوظ",
            hint: "شغّل research_topic الأول.",
          });
        }
        if (args.topic && args.topic !== current.topic) {
          return fail({
            code: "TOPIC_MISMATCH",
            message: `آخر بحث كان عن "${current.topic}" مش "${args.topic}"`,
            hint: "شغّل research_topic على الموضوع الجديد الأول — الحفظ مبيبحثش.",
          });
        }

        const date = isoDate();
        const folder = (args.folder || RESEARCH_FOLDER).replace(/\\/g, "/");
        const relPath = path.posix.join(folder, researchFilename(current.topic, { date }));

        const content = buildResearchReport({
          topic: current.topic,
          summary: args.summary,
          webFindings: args.web_findings ?? "",
          videoFindings: args.video_findings ?? "",
          conclusions: args.conclusions ?? "",
          webResults: current.webResults,
          videos: current.videos,
          pages: current.pages,
          tags: args.tags ?? [],
          related: args.related ?? [],
          confidence: current.confidence,
          provider: current.provider,
          date,
        });

        const { existed } = await writeNote(relPath, content, {
          overwrite: Boolean(args.overwrite),
        });

        const domains = countDomains(current.webResults, current.pages);

        return ok(
          [
            `✅ اتحفظ: \`${relPath}\`${existed ? " (اتستبدل)" : ""}`,
            ``,
            `**${current.topic}**`,
            `- ${current.webResults.length} نتيجة ويب من ${domains.length} موقع`,
            `- ${current.pages.length} صفحة اتقرت بالكامل`,
            `- ${current.videos.length} فيديو`,
            ``,
            args.tags?.length
              ? `Tags: ${args.tags.map((t) => `#${t}`).join(" ")}`
              : `Tags مقترحة (بالعدّ): ` +
                (suggestReportTags(current).map((t) => `#${t}`).join(" ") || "—"),
            args.related?.length
              ? ``
              : `\n💡 مبعتش \`related\` — التقرير اتربط بـ [[MOC-Research]] بس. ` +
                `لو في notes موجودة عن نفس الموضوع، اربطها.`,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "research_status": {
        if (!current) {
          return ok(
            [
              `# 🔬 حالة البحث`,
              ``,
              `مفيش بحث شغال دلوقتي.`,
              ``,
              `**ابدأ بـ:** \`research_topic\` بالموضوع اللي عايزه.`,
            ].join("\n"),
          );
        }

        return ok(
          [
            renderResearch(current, { compact: true }),
            ``,
            `**الخطوة الجاية:** \`save_research_report\` بالخلاصة والاستنتاجات.`,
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

// ─── Rendering ───────────────────────────────────────────────────────────

/**
 * اعرض المادة المجمّعة للـ AI.
 *
 * ⚠️ **المشاكل فوق مش تحت.** لو 2 من 3 صفحات فشلوا، الـ AI لازم يعرف
 * ده قبل ما يقرا الـ snippets ويفتكر إن دي كل المادة المتاحة. نفس قاعدة
 * التحذيرات في `report.js` — بس هنا للـ AI بدل القارئ.
 */
function renderResearch(r, { compact = false } = {}) {
  const domains = countDomains(r.webResults, r.pages);
  const lines = [
    `# 🔬 بحث: ${r.topic}`,
    ``,
    `📅 ${r.date} · 🔎 ${r.provider ?? "—"} · ` +
      `${r.webResults.length} نتيجة من ${domains.length} موقع · ` +
      `${r.pages.length}/${r.pages.length + r.problems.filter((p) => p.startsWith("📄")).length} صفحة اتقرت · ` +
      `${r.videos.length} فيديو`,
  ];

  if (r.confidence === "unverified") {
    lines.push(
      ``,
      `⚠️ **محرك البحث ثقته "unverified"** — الـ parser متحققش من صفحة حقيقية. ` +
        `اعتمد على الصفحات اللي اتقرت بالكامل أكتر من الـ snippets.`,
    );
  }

  if (r.problems.length) {
    lines.push(``, `## ⚠️ اللي فشل`, ``, ...r.problems.map((p) => `- ${p}`));
  }

  lines.push(``, `## 📊 نتايج الويب`, ``);
  for (const w of r.webResults) {
    const page = r.pages.find((p) => p.url && sameHostPath(p.url, w.url));
    lines.push(
      `### ${w.rank ?? "•"}. ${w.title}`,
      `${w.url}${w.source ? ` · \`${w.source}\`` : ""}${w.date ? ` · ${w.date}` : ""}` +
        (page ? ` · ✅ اتقرت (${page.chars} حرف، جودة: ${page.quality})` : ""),
      ``,
      w.snippet ? `> ${w.snippet}` : `> _(مفيش وصف)_`,
      ``,
    );
  }

  if (r.videos.length) {
    lines.push(`## 🎬 فيديوهات`, ``);
    for (const v of r.videos) {
      lines.push(
        `### ${v.rank}. ${v.title}`,
        [v.channel, v.duration, v.viewCount ? `${v.viewCount.toLocaleString("en-US")} مشاهدة` : null]
          .filter(Boolean)
          .join(" · "),
        `${v.url}`,
        ``,
      );
    }
    lines.push(
      `💡 عايز محتواهم؟ \`analyze_video\` أو \`get_transcript\` من youtube-mcp ` +
        `على الـ URL اللي يهمك.`,
      ``,
    );
  }

  // النص الكامل للصفحات — الجزء التقيل، بنشيله في الـ compact
  if (!compact && r.pages.length) {
    lines.push(`## 📄 نص الصفحات`, ``);
    for (const p of r.pages) {
      lines.push(
        `### ${p.title ?? p.url}`,
        `${p.url} · ${p.chars} حرف · جودة: ${p.quality}${p.truncated ? " · مقصوص" : ""}`,
        ``,
        p.quality === "empty"
          ? `_(الصفحة رجعت شبه فاضية — الأغلب محتواها JavaScript)_`
          : // 4000 حرف لكل صفحة: 3 صفحات = 12k حرف، مساحة معقولة في الـ context
            String(p.text ?? "").slice(0, 4000),
        ``,
        `---`,
        ``,
      );
    }
  }

  lines.push(
    ``,
    `## 👉 الخطوة الجاية`,
    ``,
    `اقرا اللي فوق، وبعدين نادي \`save_research_report\` بـ:`,
    `- \`summary\` — الخلاصة`,
    `- \`web_findings\` / \`video_findings\` — التحليل`,
    `- \`conclusions\` — **حكمك انت**، مش تكرار المصادر`,
  );

  return lines.join("\n");
}

// ─── Utils ───────────────────────────────────────────────────────────────

function clamp(v, min, max, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function sameHostPath(a, b) {
  const norm = (x) => {
    try {
      const u = new URL(String(x));
      return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`;
    } catch {
      return String(x ?? "");
    }
  };
  return norm(a) === norm(b);
}

/** اكتب note وارجع لو كانت موجودة قبل كده */
async function writeNote(relPath, content, { overwrite = false } = {}) {
  const full = safePath(relPath);
  let existed = false;
  try {
    await fs.access(full);
    existed = true;
  } catch {}

  if (existed && !overwrite) {
    throw new Error(
      `التقرير موجود قبل كده: ${relPath}\nاستخدم overwrite: true لو عايز تستبدله.`,
    );
  }

  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
  return { full, existed };
}

// ─── Start ───────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
// stdout محجوز للـ protocol — كل الـ logs على stderr
console.error(`[research-mcp] شغال — vault: ${VAULT_PATH}`);
