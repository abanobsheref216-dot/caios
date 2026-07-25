/**
 * CAIOS — YouTube MCP Server
 *
 * 10 tools بيدّوا Claude القدرة إنه يدوّر على فيديوهات يوتيوب، يقراها،
 * يفكّكها لمواضيع، ويحفظها في الـ vault.
 *
 * ─── قرار تصميم: التلخيص مش جوا الـ server ───────────────────────────────
 * الـ tools دي **كلها deterministic** — مفيش ولا AI call جوا الـ server.
 * `save_video_note` بتاخد الملخص كـ parameter من الـ AI بدل ما تعمله.
 *
 * ليه؟ نفس سبب `suggest_links` في SESSION_04: tool بينادي AI بيبقى بطيء
 * وغالي و**مش قابل للاختبار** (نفس المدخل بيدي مخرج مختلف). الـ server
 * بيجهّز المادة الخام منظّمة — chunks، chapters، keywords — والـ AI بيقرا
 * ويقرر. ده كمان بيوفّر: الـ transcript بيتقري مرة واحدة.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import {
  createSafePath,
  slugify,
  isoDate,
  buildFrontmatter,
  normalizeTags,
  formatTimestamp,
  chunkText,
  extractKeywords,
} from "@caios/shared";
import { createYtDlpClient, TranscriptError } from "./transcript.js";
import * as ytdlp from "./ytdlp.js";
import {
  detectTopics,
  extractPhrases,
  analyzePacing,
  extractHighlights,
  compareTranscripts,
} from "./analysis.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");
const safePath = createSafePath(VAULT_PATH);

/**
 * الـ backend هو yt-dlp — مش اختيار أسلوب، ده اللي الدليل فرضه.
 *
 * تشخيص 2026-07-19: `api/timedtext` بيرجّع 200 بصفر بايت لكل الصيغ
 * والهيدرز، وكل عملاء InnerTube اللي جربناهم بيردّوا من غير caption tracks
 * أو 400. yt-dlp شغال لأنه بيستخدم عميل ANDROID_VR.
 *
 * التفاصيل الكاملة في `ytdlp.js`، والأدلة في `diagnose.js` / `diagnose2.js`.
 */
const yt = createYtDlpClient({ ytdlp });

/** المجلد اللي بتتحفظ فيه notes الفيديوهات */
const VIDEO_FOLDER = process.env.YT_NOTE_FOLDER || "research/youtube";

// ─── Helpers ─────────────────────────────────────────────────────────────

const ok = (text) => ({ content: [{ type: "text", text }] });

/**
 * رسالة خطأ مفيدة.
 *
 * الـ MCP بيرجّع نص للـ AI — فالرسالة لازم تقوله **إيه الخطوة الجاية**
 * مش بس إن في غلط. TranscriptError بيحمل hint مخصص لكل حالة.
 */
function fail(err) {
  if (err instanceof TranscriptError) {
    const hint = err.hint ? `\n\n💡 ${err.hint}` : "";
    return { content: [{ type: "text", text: `❌ [${err.code}] ${err.message}${hint}` }], isError: true };
  }
  return { content: [{ type: "text", text: `❌ ${err.message}` }], isError: true };
}

/**
 * حوّل الـ chapters الرسمية لنفس شكل الـ topics.
 *
 * ─── ليه الـ chapters بتكسب على التقسيم الآلي ───────────────────────────
 * `detectTopics` بيخمّن حدود المواضيع من تغيّر المفردات. الـ chapters
 * **مش تخمين** — صاحب الفيديو كتبها بإيده. أدق تقسيم آلي أضعف من أسوأ
 * تقسيم بشري، فلو الاتنين موجودين ناخد البشري.
 *
 * امتداد مباشر لدرس سيشن 05: *الأداة الأصلية بتفسّر ده إزاي؟*
 */
function officialTopics(t) {
  return t.chapterTranscripts.map((ch, i) => {
    const next = t.chapters[i + 1];
    const end = next ? next.start : (t.durationSeconds ?? ch.start);
    const text = ch.text ?? "";
    return {
      start: ch.start,
      end,
      timestamp: ch.timestamp,
      duration: Math.max(0, Math.round(end - ch.start)),
      keywords: extractPhrases(text, { limit: 4, minCount: 1 }).map((p) => p.phrase),
      label: ch.title, // ← عنوان حقيقي، مش كلمات متجمعة
      wordCount: text.split(/\s+/).filter(Boolean).length,
      text,
    };
  });
}

/** اكتب ملف وارجع لو كان موجود قبل كده */
async function writeNote(relPath, content, { overwrite = false } = {}) {
  const full = safePath(relPath);
  let existed = false;
  try {
    await fs.access(full);
    existed = true;
  } catch {}

  if (existed && !overwrite) {
    throw new Error(
      `الـ note موجودة قبل كده: ${relPath}\nاستخدم overwrite: true لو عايز تستبدلها.`,
    );
  }

  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
  return { full, existed };
}

// ─── Server ──────────────────────────────────────────────────────────────

const server = new Server(
  { name: "youtube-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

const TOOLS = [
  {
    name: "get_video_info",
    description:
      "معلومات الفيديو من غير ما ينزّل الـ transcript: العنوان، القناة، المدة، " +
      "المشاهدات، الوصف، الـ chapters، واللغات المتاحة للترجمة. " +
      "استخدمها الأول عشان تعرف الفيديو طويل قد إيه وفيه captions ولا لأ.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "رابط الفيديو أو الـ ID" } },
      required: ["url"],
    },
  },
  {
    name: "get_transcript",
    description:
      "الـ transcript الكامل للفيديو. ⚠️ فيديو ساعة ممكن يبقى 60 ألف حرف — " +
      "لو الفيديو طويل استخدم get_transcript_chunks أو chapters بدلها. " +
      "with_timestamps بتحط توقيت كل 30 ثانية عشان تقدر تشاور على لحظة معينة.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "رابط الفيديو أو الـ ID" },
        language: { type: "string", description: "كود اللغة (ar/en). سيبها فاضية للاختيار التلقائي" },
        with_timestamps: { type: "boolean", description: "حط توقيتات جوا النص (default: false)" },
        max_chars: { type: "number", description: "اقطع النص عند حد معين — للفيديوهات الطويلة" },
      },
      required: ["url"],
    },
  },
  {
    name: "get_transcript_chunks",
    description:
      "الـ transcript مقسّم أجزاء على حدود الجُمل — للفيديوهات الطويلة. " +
      "لخّص كل جزء لوحده وبعدين اجمع الملخصات. " +
      "بترجع كمان أشهر الكلمات المفتاحية (بالعدّ، مش بالـ AI) كنقطة بداية للـ tags.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        language: { type: "string" },
        chunk_size: { type: "number", description: "أقصى عدد حروف للجزء (default: 4000)" },
        chunk_index: { type: "number", description: "رجّع جزء واحد بس برقمه (يبدأ من 0)" },
      },
      required: ["url"],
    },
  },
  {
    name: "get_chapters",
    description:
      "الـ chapters بتاعت الفيديو ومعاها نص كل chapter لوحده. " +
      "دي أحسن طريقة لتلخيص فيديو طويل — التقسيم بتاع صاحب الفيديو نفسه " +
      "أدق من أي تقسيم آلي. بترجع فاضية لو الفيديو مفهوش chapters.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string" }, language: { type: "string" } },
      required: ["url"],
    },
  },
  {
    name: "search_transcript",
    description:
      "دوّر على كلمة أو جملة جوا الـ transcript وارجع اللحظات اللي اتقالت فيها " +
      "مع التوقيت ورابط مباشر للحظة دي. مفيد لما تكون عايز تتأكد من اقتباس.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        query: { type: "string", description: "الكلمة أو الجملة" },
        language: { type: "string" },
        context: { type: "number", description: "كام segment قبل وبعد (default: 1)" },
      },
      required: ["url", "query"],
    },
  },
  {
    name: "save_video_note",
    description:
      "احفظ note للفيديو في الـ vault بالـ template بتاع CAIOS. " +
      "⚠️ الـ server مبيلخّصش — انت (الـ AI) بتبعت الملخص والنقاط في الـ parameters " +
      "بعد ما تقرا الـ transcript. كده الملخص بيبقى بجودتك مش بخوارزمية عدّ كلمات. " +
      "بيضيف frontmatter كامل و wikilinks حسب الـ style guide.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "رابط الفيديو" },
        summary: { type: "string", description: "الملخص اللي كتبته انت (markdown)" },
        key_points: { type: "array", items: { type: "string" }, description: "أهم النقاط" },
        tags: { type: "array", items: { type: "string" }, description: "tags — lowercase و kebab-case" },
        related: { type: "array", items: { type: "string" }, description: "notes مرتبطة للـ wikilinks" },
        include_transcript: { type: "boolean", description: "أرفق الـ transcript الكامل (default: true)" },
        folder: { type: "string", description: `المجلد (default: ${VIDEO_FOLDER})` },
        overwrite: { type: "boolean", description: "استبدل لو موجودة (default: false)" },
      },
      required: ["url", "summary"],
    },
  },

  // ─── SESSION_06: أدوات التحليل ─────────────────────────────────────────
  {
    name: "analyze_video",
    description:
      "🎯 **ابدأ بيها لأي فيديو طويل.** بترجع خريطة كاملة للفيديو في نداء واحد: " +
      "المواضيع بتوقيتاتها، أهم المصطلحات، إيقاع الكلام، والجمل عالية القيمة " +
      "(أسئلة/أرقام/تأكيدات). بتحمّل الـ transcript **مرة واحدة** بدل 4 نداءات. " +
      "بعدها استخدم get_topic_text للجزء اللي يهمك بس — بدل ما تقرا الفيديو كله.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        language: { type: "string" },
        sensitivity: {
          type: "number",
          description: "حساسية تقسيم المواضيع: 0 = مواضيع كتير، 1 = قليلة (default: 0.5)",
        },
        include_text: {
          type: "boolean",
          description: "أرفق نص كل موضوع كامل (default: false — بيرجع الملخص بس)",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "get_topic_text",
    description:
      "نص موضوع واحد بالكامل برقمه، من التقسيم اللي طلع من analyze_video. " +
      "ده اللي بيخلي تحليل فيديو ساعة ممكن: تقرا الجزء المطلوب بس. " +
      "⚠️ الترقيم لازم يطابق نفس الـ sensitivity اللي استخدمتها في analyze_video.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        topic_index: { type: "number", description: "رقم الموضوع (يبدأ من 0)" },
        language: { type: "string" },
        sensitivity: { type: "number", description: "لازم نفس القيمة اللي في analyze_video" },
      },
      required: ["url", "topic_index"],
    },
  },
  {
    name: "search_videos",
    description:
      "ابحث في يوتيوب وارجع فيديوهات مرتبة (عنوان، قناة، مدة، مشاهدات، لينك). " +
      "بيشتغل من غير أي مفتاح API — نفس yt-dlp اللي بينزّل الترجمات. " +
      "⚠️ بيرجّع metadata مختصرة بس (مفيش تاريخ نشر ولا وصف كامل) — " +
      "لو محتاج التفاصيل نادي get_video_info على الـ URL. " +
      "الاستخدام الطبيعي: ابحث → اختار → analyze_video على اللي اخترته.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "كلمات البحث" },
        limit: { type: "number", description: "عدد النتايج 1-20 (default: 5)" },
      },
      required: ["query"],
    },
  },
  {
    name: "compare_videos",
    description:
      "قارن فيديوهين: نسبة التداخل، المصطلحات المشتركة، واللي متفرد لكل واحد. " +
      "بيجاوب على 'الفيديوهين دول بيقولوا نفس الحاجة؟' و 'إيه الجديد في التاني؟' " +
      "من غير ما تقرا الاتنين كاملين.",
    inputSchema: {
      type: "object",
      properties: {
        url_a: { type: "string" },
        url_b: { type: "string" },
        language: { type: "string" },
      },
      required: ["url_a", "url_b"],
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    switch (name) {
      // ─────────────────────────────────────────────────────────────────
      case "search_videos": {
        const limit = Math.max(1, Math.min(20, Number(args.limit) || 5));
        const videos = await ytdlp.searchVideos(args.query, { limit });

        if (!videos.length) {
          return ok(`🔍 **${args.query}** — مفيش نتايج.`);
        }

        return ok(
          [
            `# 🔍 ${args.query}`,
            ``,
            `${videos.length} فيديو`,
            ``,
            ...videos.flatMap((v) => [
              `### ${v.rank}. ${v.title}`,
              ``,
              [
                v.channel ? `**${v.channel}**` : null,
                v.duration ? `⏱ ${v.duration}` : null,
                v.viewCount ? `👁 ${v.viewCount.toLocaleString("en-US")}` : null,
                v.isLive ? `🔴 بث مباشر` : null,
              ]
                .filter(Boolean)
                .join(" · "),
              ``,
              v.url,
              ``,
            ]),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_video_info": {
        const { info } = await yt.loadVideo(args.url);

        // yt-dlp بيدي الـ chapters الرسمية — الاستخراج من الوصف احتياطي بس
        const chapters = info.chapters?.length
          ? info.chapters
          : (await import("./transcript.js")).parseChapters(
              info.description,
              info.durationSeconds || Infinity,
            );

        // بنفصل اليدوي عن التلقائي — الفرق ده بيحدد تثق في الاقتباسات ولا لأ
        const manual = info.subtitles ?? [];
        const auto = info.automaticCaptions ?? [];
        const langs =
          manual.length || auto.length
            ? [
                manual.length ? `يدوية: ${manual.slice(0, 12).join(", ")}` : null,
                auto.length ? `تلقائية: ${auto.length} لغة` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : "❌ مفيش captions";

        return ok(
          [
            `# ${info.title ?? "—"}`,
            ``,
            `**القناة:** ${info.channel ?? "—"}`,
            `**المدة:** ${info.duration}`,
            `**المشاهدات:** ${info.viewCount?.toLocaleString("en-US") ?? "—"}`,
            `**تاريخ النشر:** ${info.publishDate ?? "—"}`,
            `**الترجمات المتاحة:** ${langs}`,
            `**Chapters:** ${chapters.length || "مفيش"}`,
            ``,
            `## الوصف`,
            info.description ? info.description.slice(0, 1500) : "—",
            info.description.length > 1500 ? "\n…(الوصف متقطوع)" : "",
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_transcript": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const { segmentsToText } = await import("./transcript.js");

        let text = args.with_timestamps
          ? segmentsToText(t.segments, { withTimestamps: true })
          : t.text;

        let truncated = false;
        if (args.max_chars && text.length > args.max_chars) {
          text = text.slice(0, args.max_chars);
          truncated = true;
        }

        return ok(
          [
            `# ${t.title}`,
            `**القناة:** ${t.channel} | **المدة:** ${t.duration} | ` +
              `**اللغة:** ${t.language}${t.isAutoGenerated ? " (تلقائي)" : ""} | ` +
              `**الكلمات:** ${t.wordCount.toLocaleString("en-US")}`,
            t.isAutoGenerated
              ? `\n> ⚠️ دي captions تلقائية — الأسماء والمصطلحات ممكن تكون غلط.`
              : "",
            truncated
              ? `\n> ✂️ النص متقطوع عند ${args.max_chars} حرف من أصل ${t.charCount}. ` +
                `استخدم get_transcript_chunks للنص كامل.`
              : "",
            ``,
            `---`,
            ``,
            text,
          ].filter(Boolean).join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_transcript_chunks": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const chunks = chunkText(t.text, { maxChars: args.chunk_size ?? 4000 });

        if (args.chunk_index != null) {
          const i = Number(args.chunk_index);
          if (!Number.isInteger(i) || i < 0 || i >= chunks.length) {
            return fail(new Error(`chunk_index لازم يكون بين 0 و ${chunks.length - 1}`));
          }
          return ok(`# ${t.title} — جزء ${i + 1}/${chunks.length}\n\n${chunks[i]}`);
        }

        const keywords = extractKeywords(t.text, { limit: 15 });

        return ok(
          [
            `# ${t.title}`,
            `**المدة:** ${t.duration} | **الكلمات:** ${t.wordCount.toLocaleString("en-US")} | ` +
              `**الأجزاء:** ${chunks.length}`,
            ``,
            `## 🔑 أشهر الكلمات (بالعدّ — راجعها قبل ما تستخدمها كـ tags)`,
            keywords.map((k) => `- ${k.word} (${k.count})`).join("\n") || "—",
            ``,
            `## 📄 الأجزاء`,
            ...chunks.map((c, i) => `\n### جزء ${i + 1}/${chunks.length}\n\n${c}`),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_chapters": {
        const t = await yt.getTranscript(args.url, { language: args.language });

        if (!t.chapters.length) {
          return ok(
            `الفيديو "${t.title}" مفهوش chapters.\n\n` +
              `💡 استخدم get_transcript_chunks بدلها — بتقسّم على حدود الجُمل.`,
          );
        }

        return ok(
          [
            `# ${t.title} — ${t.chapters.length} chapters`,
            `**المدة:** ${t.duration}`,
            ``,
            ...t.chapterTranscripts.map(
              (ch) =>
                `\n## [${ch.timestamp}] ${ch.title}\n\n` +
                `${ch.text || "_(مفيش كلام في الجزء ده)_"}\n`,
            ),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "search_transcript": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const q = String(args.query ?? "").trim().toLowerCase();
        if (!q) return fail(new Error("query فاضي"));

        const ctx = Number.isInteger(args.context) ? args.context : 1;
        const hits = [];

        t.segments.forEach((seg, i) => {
          if (!seg.text.toLowerCase().includes(q)) return;
          const from = Math.max(0, i - ctx);
          const to = Math.min(t.segments.length, i + ctx + 1);
          hits.push({
            start: seg.start,
            timestamp: formatTimestamp(seg.start),
            link: `${t.url}&t=${Math.floor(seg.start)}s`,
            text: t.segments.slice(from, to).map((s) => s.text).join(" "),
          });
        });

        if (!hits.length) {
          return ok(`مفيش نتايج لـ "${args.query}" في "${t.title}".`);
        }

        return ok(
          [
            `# نتايج "${args.query}" — ${hits.length} نتيجة`,
            `في: ${t.title}`,
            ``,
            ...hits.map((h) => `\n### [${h.timestamp}](${h.link})\n\n> ${h.text}`),
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_video_note": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const folder = args.folder || VIDEO_FOLDER;
        const filename = `${slugify(t.title, { fallback: t.videoId })}.md`;
        const relPath = path.posix.join(folder.replace(/\\/g, "/"), filename);

        // tags: اللي بعتها الـ AI + tags ثابتة للتصنيف
        const tags = normalizeTags([...(args.tags ?? []), "youtube", "video"]);

        const frontmatter = buildFrontmatter({
          title: t.title,
          tags,
          date: isoDate(),
          source: t.url,
          channel: t.channel,
          duration: t.duration,
          video_id: t.videoId,
          language: t.language,
          auto_captions: t.isAutoGenerated,
          published: t.publishDate ?? null,
          related: args.related ?? [],
        });

        const sections = [
          frontmatter,
          ``,
          `# ${t.title}`,
          ``,
          `> 📺 [${t.channel}](https://www.youtube.com/channel/${t.channelId}) · ` +
            `${t.duration} · [شوف الفيديو](${t.url})`,
          t.isAutoGenerated
            ? `>\n> ⚠️ الترجمة تلقائية — راجع أي اقتباس قبل ما تعتمد عليه.`
            : "",
          ``,
          `## الملخص`,
          ``,
          args.summary,
        ];

        if (args.key_points?.length) {
          sections.push(``, `## أهم النقاط`, ``, ...args.key_points.map((p) => `- ${p}`));
        }

        if (t.chapters.length) {
          sections.push(
            ``,
            `## Chapters`,
            ``,
            ...t.chapters.map((ch) => `- [${ch.timestamp}](${t.url}&t=${ch.start}s) — ${ch.title}`),
          );
        }

        if (args.include_transcript !== false) {
          sections.push(
            ``,
            `## Transcript`,
            ``,
            `<details>`,
            `<summary>الـ transcript الكامل (${t.wordCount.toLocaleString("en-US")} كلمة)</summary>`,
            ``,
            t.text,
            ``,
            `</details>`,
          );
        }

        sections.push(``, `## المصادر`, ``, `- ${t.url}`);

        // wikilinks — الـ style guide بيقول كل note لازم فيها wikilinks
        const links = (args.related ?? []).map((r) => `[[${r}]]`);
        sections.push(
          ``,
          `## مرتبط بـ`,
          ``,
          links.length ? links.join(" | ") : `[[MOC-YouTube]]`,
        );

        const { existed } = await writeNote(relPath, sections.filter((s) => s !== "").join("\n") + "\n", {
          overwrite: Boolean(args.overwrite),
        });

        return ok(
          `✅ اتحفظت: \`${relPath}\`${existed ? " (اتستبدلت)" : ""}\n\n` +
            `**${t.title}** — ${t.duration} · ${t.wordCount.toLocaleString("en-US")} كلمة\n` +
            `Tags: ${tags.map((x) => `#${x}`).join(" ")}`,
        );
      }

      // ─── SESSION_06: التحليل ──────────────────────────────────────────
      case "analyze_video": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const opts = { sensitivity: args.sensitivity ?? 0.5 };

        // لو الفيديو عنده chapters رسمية، دي **أدق** من أي تقسيم آلي —
        // صاحب الفيديو هو اللي كتبها. الـ TextTiling بديل مش منافس.
        const useOfficial = t.chapters.length > 0;
        const { topics, usedFallback } = useOfficial
          ? { topics: officialTopics(t), usedFallback: false }
          : detectTopics(t.segments, opts);

        const phrases = extractPhrases(t.text, { limit: 18 });
        const pacing = analyzePacing(t.segments);
        const hl = extractHighlights(t.segments, { limit: 12 });

        const line = (h) => `- [${h.timestamp}](${t.url}&t=${Math.floor(h.start)}s) ${h.text}`;

        return ok(
          [
            `# 🔬 تحليل: ${t.title}`,
            `**${t.channel}** · ${t.duration} · ${t.wordCount.toLocaleString("en-US")} كلمة` +
              `${t.isAutoGenerated ? " · ⚠️ ترجمة تلقائية" : ""}`,
            ``,
            `## 🗂 المواضيع (${topics.length}) — ${
              useOfficial
                ? "chapters رسمية من صاحب الفيديو"
                : usedFallback
                  ? "الفيديو أقصر من إنه يتقسّم"
                  : "تقسيم آلي بتحليل تغيّر المفردات"
            }`,
            ``,
            ...topics.map(
              (tp, i) =>
                `**[${i}] [${tp.timestamp}](${t.url}&t=${Math.floor(tp.start)}s)** ` +
                `(${Math.round(tp.duration / 60)}د · ${tp.wordCount} كلمة) — ${tp.label}` +
                (args.include_text ? `\n\n${tp.text}\n` : ""),
            ),
            ``,
            !useOfficial && !usedFallback
              ? `> 💡 دي عناوين **مولّدة من الكلمات المتكررة** — مش عناوين كتبها حد. ` +
                `اقرا الموضوع قبل ما تسميه.`
              : "",
            ``,
            `## 🔑 أهم المصطلحات`,
            ``,
            phrases.map((p) => `- **${p.phrase}** (${p.count})`).join("\n") || "—",
            ``,
            `## ⏱ الإيقاع`,
            ``,
            `- متوسط: **${pacing.wordsPerMinute} كلمة/دقيقة** · نسبة الكلام: ${
              Math.round(pacing.speakingRatio * 100)
            }%`,
            pacing.densest
              ? `- الأكثف: [${pacing.densest.timestamp}](${t.url}&t=${Math.floor(pacing.densest.start)}s) ` +
                `(${pacing.densest.wpm} كلمة/د)`
              : "",
            pacing.silences.length
              ? `- أطول صمت: ${pacing.silences
                  .slice(0, 3)
                  .map((s) => `[${s.timestamp}](${t.url}&t=${Math.floor(s.start)}s) ${s.seconds}ث`)
                  .join(" · ")}`
              : "",
            ``,
            `## 💬 جمل تستاهل القراية`,
            ``,
            hl.questions.length
              ? `### ❓ أسئلة (${hl.counts.questions})\n${hl.questions.map(line).join("\n")}`
              : "",
            hl.claims.length
              ? `\n### 📊 أرقام وادعاءات (${hl.counts.claims})\n${hl.claims.map(line).join("\n")}`
              : "",
            hl.emphasis.length
              ? `\n### ⭐ المتكلم علّم عليها (${hl.counts.emphasis})\n${hl.emphasis.map(line).join("\n")}`
              : "",
            ``,
            `---`,
            `💡 **الخطوة الجاية:** \`get_topic_text\` برقم الموضوع اللي يهمك — ` +
              `مش محتاج تقرا الفيديو كله.`,
          ]
            .filter((x) => x !== "")
            .join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "get_topic_text": {
        const t = await yt.getTranscript(args.url, { language: args.language });
        const topics = t.chapters.length
          ? officialTopics(t)
          : detectTopics(t.segments, { sensitivity: args.sensitivity ?? 0.5 }).topics;

        const i = Number(args.topic_index);
        if (!Number.isInteger(i) || i < 0 || i >= topics.length) {
          return fail(
            new Error(
              `topic_index لازم يكون بين 0 و ${topics.length - 1} ` +
                `(الفيديو ده فيه ${topics.length} مواضيع).`,
            ),
          );
        }

        const tp = topics[i];
        return ok(
          [
            `# ${t.title}`,
            `## موضوع ${i + 1}/${topics.length} — [${tp.timestamp}](${t.url}&t=${Math.floor(tp.start)}s)`,
            `**المدة:** ${Math.round(tp.duration / 60)} دقيقة · **الكلمات:** ${tp.wordCount}`,
            `**كلمات مفتاحية:** ${tp.keywords.join(", ") || "—"}`,
            ``,
            `---`,
            ``,
            tp.text,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "compare_videos": {
        // بالتوازي — النداءين مستقلين، والانتظار المتسلسل بيضاعف الوقت
        const [a, b] = await Promise.all([
          yt.getTranscript(args.url_a, { language: args.language }),
          yt.getTranscript(args.url_b, { language: args.language }),
        ]);

        const c = compareTranscripts(a, b);
        const pct = Math.round(c.overlap * 100);

        return ok(
          [
            `# ⚖️ مقارنة`,
            ``,
            `**أ:** [${a.title}](${a.url}) — ${a.duration}`,
            `**ب:** [${b.title}](${b.url}) — ${b.duration}`,
            ``,
            `## 🔗 التداخل: ${pct}%`,
            ``,
            pct >= 60
              ? `> الفيديوهين بيغطوا نفس الأرضية إلى حد كبير.`
              : pct >= 25
                ? `> فيه أرضية مشتركة، بس كل واحد بيضيف حاجة.`
                : `> موضوعين مختلفين — التداخل ضعيف.`,
            ``,
            `⚠️ الرقم ده **تداخل مفردات**، مش تطابق معنى. فيديوهين ممكن يستخدموا`,
            `نفس المصطلحات ويقولوا العكس — اقرا المتفرد تحت قبل ما تستنتج.`,
            ``,
            `## 🤝 مشترك (${c.counts.shared})`,
            ``,
            c.shared.map((s) => `- **${s.phrase}** — أ:${s.a} ب:${s.b}`).join("\n") || "—",
            ``,
            `## 🅰️ في الأول بس`,
            ``,
            c.onlyA.map((s) => `- ${s.phrase} (${s.count})`).join("\n") || "—",
            ``,
            `## 🅱️ في التاني بس`,
            ``,
            c.onlyB.map((s) => `- ${s.phrase} (${s.count})`).join("\n") || "—",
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

const transport = new StdioServerTransport();
await server.connect(transport);
// stdout محجوز للـ protocol — كل الـ logs على stderr
console.error(`[youtube-mcp] شغال — vault: ${VAULT_PATH}`);
