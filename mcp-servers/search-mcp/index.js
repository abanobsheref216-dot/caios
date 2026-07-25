/**
 * CAIOS — Search MCP Server
 *
 * 4 tools بيدّوا Claude القدرة يبحث على الويب ويحفظ النتايج في الـ vault.
 *
 * ─── القرار المعماري بتاع السيشن دي ─────────────────────────────────────
 * الخطة الأصلية كانت "Google Custom Search API" — provider واحد مربوط
 * بالكود. غيّرناها لـ **طبقة providers**، والسبب مش تجريد لوجه التجريد:
 *
 * الخطة كانت بتخلي الـ server **ميّت** لحد ما أبانوب يخلّص 7 خطوات يدوية
 * على Cloud Console. وده نفس الفخ بالظبط اللي وقعنا فيه في سيشن 05:
 * خططنا على `YOUTUBE_API_KEY` وبعدين اكتشفنا إن الـ API مبيديش
 * transcripts أصلاً. **الاعتماد على مصدر واحد مخاطرة مش بساطة.**
 *
 * دلوقتي: DuckDuckGo بيشتغل من غير أي مفتاح، وأول ما مفتاح Brave أو Google
 * يتحط في `.env` الـ server بيترقّى لوحده. صفر تعديل كود.
 *
 * ─── والـ server مبيلخّصش ────────────────────────────────────────────────
 * `save_search_results` بتاخد الملخص كـ parameter من الـ AI. نفس القاعدة
 * من سيشن 04 و 06: أي tool بينادي AI بيبقى بطيء وغالي و**مش قابل للاختبار**.
 * الـ server بيجهّز النتايج منظّمة، والـ AI بيقرا ويقرر.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { createSafePath, isoDate } from "@caios/shared";
import { resolveProvider, providerStatus, PROVIDERS } from "./providers/index.js";
import { runSearch, runMultiSearch, SearchError } from "./search.js";
import { buildSearchNote, searchNoteFilename, suggestTags } from "./note.js";
import { renderResults, searchOptions } from "./render.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");
const safePath = createSafePath(VAULT_PATH);
const RESEARCH_FOLDER = process.env.SEARCH_NOTE_FOLDER || "research";

// ─── Helpers ─────────────────────────────────────────────────────────────

const ok = (text) => ({ content: [{ type: "text", text }] });

/**
 * رسالة خطأ بتقول الخطوة الجاية.
 *
 * نفس نمط `fail` في youtube-mcp: الـ MCP بيرجّع نص للـ AI، فالرسالة
 * لازم تقوله يعمل إيه — مش بس إن في غلط.
 */
function fail(err) {
  const hint = err?.hint ? `\n\n💡 ${err.hint}` : "";
  const code = err?.code ? `[${err.code}] ` : "";
  return {
    content: [{ type: "text", text: `❌ ${code}${err?.message ?? err}${hint}` }],
    isError: true,
  };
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
      `الـ note موجودة قبل كده: ${relPath}\nاستخدم overwrite: true لو عايز تستبدلها.`,
    );
  }

  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
  return { full, existed };
}

/**
 * ⚠️ آخر نتايج بحث — عشان `save_search_results` متعملش البحث تاني.
 *
 * من غير ده، حفظ النتايج معناه نداء تاني للـ API — وعند Google CSE ده
 * **يوم شغل بيتحرق مرتين لنفس البحث**. الـ cache في `search.js` بيغطي
 * جزء من ده، بس بنخزّن آخر نتيجة صراحةً عشان الحفظ يشتغل حتى لو
 * الـ TTL خلص.
 */
let lastSearch = null;

// ─── Server ──────────────────────────────────────────────────────────────

const server = new Server(
  { name: "search-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

const FRESHNESS_DESC =
  "فلتر زمني: d (آخر يوم) · w (أسبوع) · m (شهر) · y (سنة). سيبها فاضية لكل الأوقات.";

const TOOLS = [
  {
    name: "web_search",
    description:
      "ابحث على الويب وارجع نتايج منظّمة (عنوان، لينك، وصف، مصدر، تاريخ). " +
      "بيشتغل من غير أي مفتاح API (DuckDuckGo)، وبيترقّى تلقائياً لـ Brave أو " +
      "Google لو مفاتيحهم موجودة في .env. " +
      "استخدم multi: true عشان تدمج نتايج أكتر من محرك — أدق بس أبطأ.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "كلمات البحث" },
        limit: { type: "number", description: "عدد النتايج 1-20 (default: 10)" },
        freshness: { type: "string", enum: ["d", "w", "m", "y"], description: FRESHNESS_DESC },
        region: { type: "string", description: "كود المنطقة — مثال: eg-ar, us-en" },
        provider: {
          type: "string",
          enum: Object.keys(PROVIDERS),
          description: "أجبر محرك معيّن. سيبها فاضية للاختيار التلقائي.",
        },
        multi: {
          type: "boolean",
          description: "ادمج كل المحركات المتاحة بـ rank fusion (default: false)",
        },
        safe: { type: "boolean", description: "safe search (default: true)" },
        no_cache: { type: "boolean", description: "تجاهل الـ cache واعمل بحث جديد" },
      },
      required: ["query"],
    },
  },
  {
    name: "news_search",
    description:
      "ابحث في الأخبار. ⚠️ Brave بس هو اللي عنده بحث أخبار حقيقي — " +
      "DuckDuckGo و Google CSE بيرجّعوا نتايج ويب متفلترة بالتاريخ، " +
      "والـ tool بتقولك ده صراحةً في المخرجات. الفلتر الافتراضي: آخر أسبوع.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "موضوع الخبر" },
        limit: { type: "number", description: "عدد النتايج 1-20 (default: 10)" },
        freshness: { type: "string", enum: ["d", "w", "m", "y"], description: FRESHNESS_DESC },
        region: { type: "string", description: "كود المنطقة — مثال: eg-ar" },
        provider: { type: "string", enum: Object.keys(PROVIDERS) },
        no_cache: { type: "boolean" },
      },
      required: ["query"],
    },
  },
  {
    name: "save_search_results",
    description:
      "احفظ نتايج آخر بحث كـ note في الـ vault بالـ template بتاع CAIOS. " +
      "⚠️ الـ server مبيلخّصش — انت (الـ AI) بتبعت الملخص بعد ما تقرا النتايج. " +
      "بيضيف frontmatter كامل، تجميع بالمواقع، و wikilinks. " +
      "اسم الملف فيه التاريخ فمش هيكتب فوق بحث قديم لنفس الكلمة.",
    inputSchema: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "الملخص اللي كتبته انت — إيه اللي النتايج بتقوله (markdown)",
        },
        query: {
          type: "string",
          description: "سيبها فاضية عشان يستخدم آخر بحث. حطها بس لو عايز تحفظ بحث تاني.",
        },
        tags: { type: "array", items: { type: "string" }, description: "tags — lowercase و kebab-case" },
        related: { type: "array", items: { type: "string" }, description: "notes مرتبطة للـ wikilinks" },
        folder: { type: "string", description: `المجلد (default: ${RESEARCH_FOLDER})` },
        overwrite: { type: "boolean", description: "استبدل لو موجودة (default: false)" },
      },
      required: ["summary"],
    },
  },
  {
    name: "search_status",
    description:
      "اعرض المحركات المتاحة وأنهي واحد شغال دلوقتي وإيه الناقص لتفعيل الباقي. " +
      "ابدأ بيها لو البحث بيدي نتايج غريبة أو لو عايز تعرف الـ setup ناقصه إيه.",
    inputSchema: { type: "object", properties: {} },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    switch (name) {
      // ─────────────────────────────────────────────────────────────────
      case "web_search":
      case "news_search": {
        const kind = name === "news_search" ? "news" : "web";
        const opts = { ...searchOptions(args), kind };

        // الأخبار من غير فلتر زمني مش أخبار — أسبوع افتراضي
        if (kind === "news" && !opts.freshness) opts.freshness = "w";

        let payload;
        if (args.multi && !args.provider) {
          const available = Object.values(PROVIDERS).filter((p) => p.isConfigured(process.env));
          payload =
            available.length > 1
              ? await runMultiSearch(available, args.query, opts)
              : await runSearch(available[0], args.query, opts);
        } else {
          payload = await runSearch(resolveProvider(process.env, args.provider), args.query, opts);
        }

        lastSearch = payload;
        return ok(renderResults(payload));
      }

      // ─────────────────────────────────────────────────────────────────
      case "save_search_results": {
        // لو الـ AI حدد query مختلف، نعمل البحث تاني — غير كده نستخدم المحفوظ
        let payload = lastSearch;
        if (args.query && args.query !== lastSearch?.query) {
          payload = await runSearch(resolveProvider(process.env), args.query, {
            ...searchOptions(args),
            kind: "web",
          });
          lastSearch = payload;
        }

        if (!payload) {
          return fail(
            new SearchError("مفيش نتايج محفوظة تتحفظ", {
              code: "NO_RESULTS",
              hint: "شغّل web_search أو news_search الأول، أو حط query في الـ parameters.",
            }),
          );
        }

        const date = isoDate();
        const folder = (args.folder || RESEARCH_FOLDER).replace(/\\/g, "/");
        const relPath = path.posix.join(folder, searchNoteFilename(payload.query, { date }));

        const content = buildSearchNote({
          query: payload.query,
          results: payload.results,
          summary: args.summary,
          tags: args.tags ?? [],
          related: args.related ?? [],
          provider: payload.provider ?? payload.providers?.join("+"),
          providerName: payload.providerName,
          kind: payload.kind,
          confidence: payload.confidence,
          note: payload.note,
          date,
        });

        const { existed } = await writeNote(relPath, content, {
          overwrite: Boolean(args.overwrite),
        });

        return ok(
          [
            `✅ اتحفظت: \`${relPath}\`${existed ? " (اتستبدلت)" : ""}`,
            ``,
            `**${payload.query}** — ${payload.results.length} نتيجة`,
            args.tags?.length
              ? `Tags: ${args.tags.map((t) => `#${t}`).join(" ")}`
              : `Tags مقترحة (بالعدّ): ${suggestTags(payload.results).map((t) => `#${t}`).join(" ") || "—"}`,
          ].join("\n"),
        );
      }

      // ─────────────────────────────────────────────────────────────────
      case "search_status": {
        const status = providerStatus(process.env);
        const active = status.find((s) => s.configured);

        return ok(
          [
            `# 🔎 حالة محركات البحث`,
            ``,
            `**الشغال دلوقتي:** ${active ? active.name : "مفيش"}`,
            ``,
            `| المحرك | الحالة | محتاج | الثقة |`,
            `|--------|--------|-------|-------|`,
            ...status.map(
              (s) =>
                `| ${s.name} | ${s.configured ? "✅ متاح" : "🔴 مش متظبط"} | ` +
                `${s.requires.length ? s.requires.join(", ") : "—"} | ${s.confidence} |`,
            ),
            ``,
            `## التفعيل`,
            ``,
            `المفاتيح بتتحط في \`config/.env\`:`,
            ``,
            `- **Brave** (مُرشَّح — مفتاح واحد، 2000 بحث/شهر مجاناً):`,
            `  https://api.search.brave.com/app/keys → \`BRAVE_API_KEY=...\``,
            `- **Google CSE** (100 بحث/يوم، محتاج مفتاحين):`,
            `  console.cloud.google.com + cse.google.com →`,
            `  \`GOOGLE_API_KEY=...\` و \`GOOGLE_SEARCH_ENGINE_ID=...\``,
            ``,
            `> ⚠️ **ثقة "unverified"** معناها إن الـ parser بيقرا HTML من غير عقد`,
            `> رسمي والـ fixture بتاعه متحققش من صفحة حقيقية لسه.`,
            `> شغّل \`node capture-fixtures.js\` من ويندوز عشان تتحقق منه.`,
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
const active = providerStatus(process.env).find((s) => s.configured);
console.error(`[search-mcp] شغال — المحرك: ${active?.name ?? "مفيش"} · vault: ${VAULT_PATH}`);
