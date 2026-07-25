/**
 * CAIOS — Obsidian MCP Server
 * Provides Claude with full read/write access to the Obsidian vault
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import {
  createSafePath,
  escapeRegex,
  buildFrontmatter,
  parseFrontmatter,
} from "@caios/shared";
import { createGraphEngine } from "./graph.js";

// ← مسار الـ vault — عدّله لو اختلف
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 🔴 fallback نسبي لجذر الريبو — مش مسار شخصي. الإعداد الحقيقي بيمرّر
// VAULT_PATH صراحة من إعدادات Claude Desktop، فده بيتفعّل بس لو حد
// شغّل السيرفر مباشرة من غير config (اختبار محلي مثلاً).
const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "..", "..", "vault");

// ─── Utils ────────────────────────────────────────────────────────────────────

/**
 * حماية الـ path والـ frontmatter بقوا في @caios/shared (SESSION_05).
 *
 * ليه اتنقلوا؟ لأن youtube-mcp محتاج نفس الحاجات بالظبط — والنسخ واللصق
 * كان معناه إن أي إصلاح أمني لازم يتعمل مرتين. نسخة واحدة = إصلاح واحد.
 * (وفعلاً: إصلاح الـ quoting في buildFrontmatter نفع الـ server ده كمان.)
 */
const safePath = createSafePath(VAULT_PATH);

/** اقرأ ملف، إرجع null لو مش موجود */
async function readFileSafe(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

/**
 * Cache لمحتوى الـ notes مفتاحه المسار وقيمته { mtimeMs, content }.
 *
 * search_vault كان بيقرا كل ملف من الديسك في كل بحث. دلوقتي بنقرا الملف
 * أول مرة بس، وبنعيد القراية لما الـ mtime يتغير. الـ MCP server بيفضل شغال
 * طول الـ session فالـ cache بيعيش معاه.
 */
const noteCache = new Map();

async function readNoteCached(filePath) {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    noteCache.delete(filePath);
    return null;
  }
  const hit = noteCache.get(filePath);
  if (hit && hit.mtimeMs === stat.mtimeMs) return hit.content;
  const content = await readFileSafe(filePath);
  if (content !== null) noteCache.set(filePath, { mtimeMs: stat.mtimeMs, content });
  return content;
}

/**
 * امسح الـ cache لملف اتغير أو اتمسح.
 *
 * بيمسح كمان الـ graph cache — أي كتابة ممكن تضيف أو تشيل edge، والـ graph
 * المبني على محتوى قديم أخطر من graph مش مبني أصلاً.
 */
function invalidateCache(filePath) {
  noteCache.delete(filePath);
  graph?.invalidate();
}

/** ابحث عن كل الـ .md files بـ recursive */
async function getAllNotes(dir) {
  const results = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      // .trash و .obsidian مش جزء من المحتوى — متبحتش فيهم
      if (entry.name === ".trash" || entry.name === ".obsidian") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...(await getAllNotes(full)));
      } else if (entry.name.endsWith(".md")) {
        results.push(full);
      }
    }
  } catch {}
  return results;
}

// ─── Knowledge Graph ──────────────────────────────────────────────────────────

/**
 * الـ graph engine بياخد الـ I/O helpers بتاعتنا بالـ injection عشان يفضل
 * فيه مصدر واحد للقراية (ومعاه الـ cache) بدل ما يعمل layer تاني.
 */
const graph = createGraphEngine({
  vaultPath: VAULT_PATH,
  getAllNotes,
  readNoteCached,
  parseFrontmatter,
  fs,
});

/** حوّل node key لمسار للعرض */
async function nodePath(key) {
  const g = await graph.build();
  return g.nodes.get(key)?.path ?? key;
}

// ─── Server Setup ─────────────────────────────────────────────────────────────

const server = new Server(
  { name: "obsidian-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

// ─── Tool Definitions ─────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "read_note",
      description: "اقرأ محتوى note من الـ Obsidian vault بالاسم أو المسار",
      inputSchema: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: 'مسار الـ note نسبي للـ vault مثل "notes/my-note.md" أو "memory/context.md"',
          },
        },
        required: ["path"],
      },
    },
    {
      name: "list_notes",
      description: "اعرض كل الـ notes في folder معين",
      inputSchema: {
        type: "object",
        properties: {
          folder: {
            type: "string",
            description: 'اسم الـ folder مثل "notes" أو "research" أو "" للكل',
            default: "",
          },
        },
      },
    },
    {
      name: "search_vault",
      description: "ابحث عن keyword في كل الـ vault",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "الكلمة أو العبارة اللي بتدور عليها",
          },
          folder: {
            type: "string",
            description: "حصّر البحث في folder معين (اختياري)",
            default: "",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "get_backlinks",
      description: "اعرض كل الـ notes اللي بتشير لـ note معينة",
      inputSchema: {
        type: "object",
        properties: {
          note_name: {
            type: "string",
            description: "اسم الـ note (من غير .md)",
          },
        },
        required: ["note_name"],
      },
    },
    {
      name: "create_note",
      description: "اكتب note جديدة في الـ vault بـ frontmatter تلقائي",
      inputSchema: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: 'مسار الـ note مثل "notes/my-topic.md"',
          },
          title: { type: "string", description: "عنوان الـ note" },
          content: { type: "string", description: "محتوى الـ note" },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "الـ tags",
            default: [],
          },
          source: {
            type: "string",
            description: "مصدر المعلومة",
            default: "",
          },
          related: {
            type: "array",
            items: { type: "string" },
            description: "أسماء الـ notes المرتبطة (هيتعملها wikilinks تلقائي)",
            default: [],
          },
        },
        required: ["path", "title", "content"],
      },
    },
    {
      name: "update_note",
      description: "حدّث note موجودة — append أو replace",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "مسار الـ note" },
          content: { type: "string", description: "المحتوى الجديد أو الإضافة" },
          mode: {
            type: "string",
            enum: ["append", "replace"],
            description: '"append" يضيف في الآخر، "replace" يستبدل كل الـ body',
            default: "append",
          },
        },
        required: ["path", "content"],
      },
    },
    {
      name: "create_wikilink",
      description: "ضيف wikilink في note موجودة",
      inputSchema: {
        type: "object",
        properties: {
          source_path: {
            type: "string",
            description: "الـ note اللي هيتضاف فيها الـ link",
          },
          target_note: {
            type: "string",
            description: "اسم الـ note الهدف (من غير .md)",
          },
          display_text: {
            type: "string",
            description: "النص اللي بيظهر (اختياري)",
            default: "",
          },
        },
        required: ["source_path", "target_note"],
      },
    },
    {
      name: "create_folder",
      description: "اعمل folder جديد في الـ vault",
      inputSchema: {
        type: "object",
        properties: {
          folder_path: {
            type: "string",
            description: 'مسار الـ folder مثل "research/ai"',
          },
          gitkeep: {
            type: "boolean",
            description:
              "اعمل .gitkeep جوه الـ folder (default: false — بيظهر في Obsidian)",
            default: false,
          },
        },
        required: ["folder_path"],
      },
    },
    {
      name: "delete_note",
      description:
        "امسح note. الافتراضي إنها بتتنقل لـ .trash/ جوه الـ vault مش بتتمسح خالص",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "مسار الـ note" },
          permanent: {
            type: "boolean",
            description: "true = مسح نهائي من غير رجعة (default: false)",
            default: false,
          },
        },
        required: ["path"],
      },
    },
    {
      name: "rename_note",
      description:
        "غيّر اسم/مكان note وحدّث كل الـ wikilinks اللي بتشير ليها في الـ vault",
      inputSchema: {
        type: "object",
        properties: {
          from: { type: "string", description: 'المسار الحالي مثل "notes/old.md"' },
          to: { type: "string", description: 'المسار الجديد مثل "notes/new.md"' },
          update_backlinks: {
            type: "boolean",
            description: "حدّث الـ wikilinks في باقي الـ notes (default: true)",
            default: true,
          },
        },
        required: ["from", "to"],
      },
    },

    // ── Knowledge Graph (SESSION_04) ──────────────────────────────────────
    {
      name: "get_graph",
      description:
        "ارجع الـ knowledge graph بتاع الـ vault (nodes + edges). " +
        "لو حددت from_note بيرجع subgraph حواليها بس.",
      inputSchema: {
        type: "object",
        properties: {
          from_note: {
            type: "string",
            description: "اسم أو مسار note — لو موجود بيرجع الـ subgraph حواليها",
          },
          depth: {
            type: "number",
            description: "عمق الـ subgraph لما from_note موجودة (default: 2)",
            default: 2,
          },
          format: {
            type: "string",
            enum: ["text", "json"],
            description: "text = ملخص مقروء، json = الـ graph كامل (default: text)",
            default: "text",
          },
        },
      },
    },
    {
      name: "find_orphans",
      description:
        "لاقي الـ notes المعزولة — من غير أي wikilink داخل أو خارج. " +
        "كمان بيرجّع الـ broken links (روابط لـ notes مش موجودة).",
      inputSchema: {
        type: "object",
        properties: {
          include_broken: {
            type: "boolean",
            description: "ضيف الـ broken links في النتيجة (default: true)",
            default: true,
          },
        },
      },
    },
    {
      name: "get_related",
      description:
        "الـ notes المرتبطة بـ note معيّنة عبر الـ wikilinks (الاتجاهين) لحد عمق محدد",
      inputSchema: {
        type: "object",
        properties: {
          note: { type: "string", description: "اسم أو مسار الـ note" },
          depth: { type: "number", description: "عمق البحث (default: 1)", default: 1 },
        },
        required: ["note"],
      },
    },
    {
      name: "suggest_links",
      description:
        "اقترح wikilinks جديدة لـ note على أساس الـ tags وكلمات العنوان المشتركة. " +
        "deterministic — من غير AI. بيتجاهل اللي متربط بالفعل.",
      inputSchema: {
        type: "object",
        properties: {
          note: { type: "string", description: "اسم أو مسار الـ note" },
          limit: { type: "number", description: "أقصى عدد اقتراحات (default: 5)", default: 5 },
        },
        required: ["note"],
      },
    },
    {
      name: "graph_stats",
      description:
        "إحصائيات الـ vault كـ graph: عدد الـ nodes/edges، الـ hubs الأكتر ارتباطاً، " +
        "الـ orphans، الـ broken links، الـ components، وأشهر الـ tags",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

// ─── Tool Handlers ────────────────────────────────────────────────────────────

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    // ── read_note ──────────────────────────────────────────────────────────
    if (name === "read_note") {
      const filePath = safePath(args.path);
      const content = await readFileSafe(filePath);
      if (!content) return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.path}` }] };
      return { content: [{ type: "text", text: content }] };
    }

    // ── list_notes ─────────────────────────────────────────────────────────
    if (name === "list_notes") {
      const searchDir = safePath(args.folder || "");
      const files = await getAllNotes(searchDir);
      const relative = files.map((f) => path.relative(VAULT_PATH, f));
      if (!relative.length) return { content: [{ type: "text", text: "📭 مفيش notes هنا." }] };
      return { content: [{ type: "text", text: relative.join("\n") }] };
    }

    // ── search_vault ───────────────────────────────────────────────────────
    if (name === "search_vault") {
      const searchDir = safePath(args.folder || "");
      const files = await getAllNotes(searchDir);
      const results = [];
      const query = args.query.toLowerCase();

      for (const file of files) {
        const content = await readNoteCached(file);
        if (!content) continue;
        if (content.toLowerCase().includes(query)) {
          const relPath = path.relative(VAULT_PATH, file);
          // استخرج الـ lines اللي فيها الـ match
          const matchLines = content
            .split("\n")
            .filter((l) => l.toLowerCase().includes(query))
            .slice(0, 2)
            .join(" | ");
          results.push(`📄 ${relPath}\n   ${matchLines}`);
        }
      }

      if (!results.length) return { content: [{ type: "text", text: `🔍 مفيش نتايج لـ "${args.query}"` }] };
      return { content: [{ type: "text", text: `🔍 ${results.length} نتيجة:\n\n${results.join("\n\n")}` }] };
    }

    // ── get_backlinks ──────────────────────────────────────────────────────
    if (name === "get_backlinks") {
      const files = await getAllNotes(VAULT_PATH);
      const target = args.note_name;
      const backlinks = [];

      // بيماتش [[target]] و [[target|alias]] و [[target#heading]] بس —
      // مش [[targetSomethingElse]] (كان بيحصل false positives مع prefix match)
      const linkRe = new RegExp(`\\[\\[${escapeRegex(target)}\\s*(?:[|#\\]])`, "i");

      for (const file of files) {
        const content = await readNoteCached(file);
        if (!content) continue;
        if (linkRe.test(content)) {
          backlinks.push(path.relative(VAULT_PATH, file));
        }
      }

      if (!backlinks.length) return { content: [{ type: "text", text: `🔗 مفيش backlinks لـ "${args.note_name}"` }] };
      return { content: [{ type: "text", text: `🔗 Backlinks لـ "${args.note_name}":\n${backlinks.join("\n")}` }] };
    }

    // ── create_note ────────────────────────────────────────────────────────
    if (name === "create_note") {
      const filePath = safePath(args.path);
      await fs.mkdir(path.dirname(filePath), { recursive: true });

      const meta = {
        title: args.title,
        tags: args.tags || [],
        date: new Date().toISOString().split("T")[0],
        source: args.source || "",
        related: args.related || [],
      };

      const wikilinks =
        args.related?.length
          ? `\n\n## مرتبط بـ\n${args.related.map((r) => `[[${r}]]`).join(" | ")}`
          : "";

      const fullContent = `${buildFrontmatter(meta)}\n\n# ${args.title}\n\n${args.content}${wikilinks}\n`;
      await fs.writeFile(filePath, fullContent, "utf8");
      invalidateCache(filePath);
      return { content: [{ type: "text", text: `✅ Note اتكتبت: ${args.path}` }] };
    }

    // ── update_note ────────────────────────────────────────────────────────
    if (name === "update_note") {
      const filePath = safePath(args.path);
      const existing = await readFileSafe(filePath);
      if (!existing) return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.path}` }] };

      let newContent;
      if (args.mode === "replace") {
        // نستخدم الـ raw بتاع الـ frontmatter زي ما هو — إعادة البناء من الـ meta
        // بتخسر التعليقات والترتيب والـ formatting الأصلي
        const { raw } = parseFrontmatter(existing);
        const fm = raw ? `---\n${raw}\n---\n\n` : "";
        newContent = fm + args.content + "\n";
      } else {
        newContent = existing.trimEnd() + "\n\n" + args.content + "\n";
      }

      await fs.writeFile(filePath, newContent, "utf8");
      invalidateCache(filePath);
      return { content: [{ type: "text", text: `✅ Note اتحدثت: ${args.path}` }] };
    }

    // ── create_wikilink ────────────────────────────────────────────────────
    if (name === "create_wikilink") {
      const filePath = safePath(args.source_path);
      const existing = await readFileSafe(filePath);
      if (!existing) return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.source_path}` }] };

      const linkText = args.display_text
        ? `[[${args.target_note}|${args.display_text}]]`
        : `[[${args.target_note}]]`;

      if (existing.includes(linkText) || existing.includes(`[[${args.target_note}]]`)) {
        return { content: [{ type: "text", text: `ℹ️ الـ wikilink موجودة بالفعل.` }] };
      }

      const newContent = existing.trimEnd() + `\n\n${linkText}\n`;
      await fs.writeFile(filePath, newContent, "utf8");
      invalidateCache(filePath);
      return { content: [{ type: "text", text: `✅ Wikilink اتضافت: ${linkText} في ${args.source_path}` }] };
    }

    // ── create_folder ──────────────────────────────────────────────────────
    if (name === "create_folder") {
      const dirPath = safePath(args.folder_path);
      await fs.mkdir(dirPath, { recursive: true });
      // .gitkeep بقى opt-in — كان بيظهر كملف فاضي في Obsidian
      if (args.gitkeep === true) {
        await fs.writeFile(path.join(dirPath, ".gitkeep"), "");
      }
      return { content: [{ type: "text", text: `✅ Folder اتعمل: ${args.folder_path}` }] };
    }

    // ── delete_note ────────────────────────────────────────────────────────
    if (name === "delete_note") {
      const filePath = safePath(args.path);
      const stat = await fs.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.path}` }] };
      }

      invalidateCache(filePath);

      if (args.permanent === true) {
        await fs.unlink(filePath);
        return { content: [{ type: "text", text: `🗑️ اتمسحت نهائياً: ${args.path}` }] };
      }

      // soft delete: انقلها لـ .trash/ مع timestamp عشان مفيش تصادم أسامي
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const base = path.basename(args.path, ".md");
      const trashDir = safePath(".trash");
      await fs.mkdir(trashDir, { recursive: true });
      const dest = path.join(trashDir, `${base}__${stamp}.md`);
      await fs.rename(filePath, dest);
      return {
        content: [
          {
            type: "text",
            text: `🗑️ اتنقلت للـ trash: ${args.path} → .trash/${path.basename(dest)}`,
          },
        ],
      };
    }

    // ── rename_note ────────────────────────────────────────────────────────
    if (name === "rename_note") {
      const fromPath = safePath(args.from);
      const toPath = safePath(args.to);

      const fromStat = await fs.stat(fromPath).catch(() => null);
      if (!fromStat || !fromStat.isFile()) {
        return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.from}` }] };
      }
      // متكتبش فوق note موجودة
      const exists = await fs.stat(toPath).then(() => true).catch(() => false);
      if (exists) {
        return { content: [{ type: "text", text: `❌ فيه note بالاسم ده بالفعل: ${args.to}` }] };
      }

      await fs.mkdir(path.dirname(toPath), { recursive: true });
      await fs.rename(fromPath, toPath);
      invalidateCache(fromPath);
      invalidateCache(toPath);

      const oldName = path.basename(args.from, ".md");
      const newName = path.basename(args.to, ".md");

      let updated = 0;
      if (args.update_backlinks !== false && oldName !== newName) {
        // بيماتش [[old]] و [[old|alias]] و [[old#heading]] — مش [[oldSomething]]
        const linkRe = new RegExp(
          `\\[\\[${escapeRegex(oldName)}(?=\\s*[|#\\]])`,
          "g"
        );
        for (const file of await getAllNotes(VAULT_PATH)) {
          const content = await readFileSafe(file);
          if (!content || !linkRe.test(content)) continue;
          linkRe.lastIndex = 0;
          await fs.writeFile(file, content.replace(linkRe, `[[${newName}`), "utf8");
          invalidateCache(file);
          updated++;
        }
      }

      return {
        content: [
          {
            type: "text",
            text: `✅ اتغير الاسم: ${args.from} → ${args.to}${
              updated ? `\n🔗 اتحدّثت الـ backlinks في ${updated} note` : ""
            }`,
          },
        ],
      };
    }

    // ── get_graph ──────────────────────────────────────────────────────────
    if (name === "get_graph") {
      const g = await graph.build();

      // subgraph حوالين note معيّنة
      if (args.from_note) {
        const rel = await graph.related(args.from_note, args.depth ?? 2);
        if (rel === null) {
          return { content: [{ type: "text", text: `❌ Note مش موجودة في الـ graph: ${args.from_note}` }] };
        }
        const center = await graph.findNode(args.from_note);
        const keys = new Set([center, ...rel.map((r) => r.key)]);
        const edges = g.edges.filter((e) => keys.has(e.from) && keys.has(e.to));

        if (args.format === "json") {
          const nodes = [...keys].map((k) => {
            const n = g.nodes.get(k);
            return { path: n.path, title: n.title, tags: n.tags };
          });
          return { content: [{ type: "text", text: JSON.stringify({ center: g.nodes.get(center).path, nodes, edges }, null, 2) }] };
        }

        const lines = await Promise.all(
          edges.map(async (e) => `  ${await nodePath(e.from)} → ${await nodePath(e.to)}`)
        );
        return {
          content: [
            {
              type: "text",
              text:
                `🕸️ Subgraph حوالين "${g.nodes.get(center).path}" (depth ${args.depth ?? 2}):\n` +
                `   ${keys.size} node · ${edges.length} edge\n\n${lines.join("\n") || "  (مفيش edges)"}`,
            },
          ],
        };
      }

      if (args.format === "json") {
        const nodes = [...g.nodes.values()].map((n) => ({
          path: n.path,
          title: n.title,
          tags: n.tags,
          in: n.incoming.length,
          out: n.outgoing.length,
        }));
        return { content: [{ type: "text", text: JSON.stringify({ nodes, edges: g.edges, broken: g.broken }, null, 2) }] };
      }

      const edgeLines = g.edges.map(
        (e) => `  ${g.nodes.get(e.from).path} → ${g.nodes.get(e.to).path}${e.type === "embed" ? " (embed)" : ""}`
      );
      return {
        content: [
          {
            type: "text",
            text:
              `🕸️ Knowledge Graph: ${g.nodes.size} node · ${g.edges.length} edge` +
              `${g.broken.length ? ` · ${g.broken.length} broken` : ""}\n\n` +
              (edgeLines.join("\n") || "  (مفيش أي wikilinks في الـ vault)"),
          },
        ],
      };
    }

    // ── find_orphans ───────────────────────────────────────────────────────
    if (name === "find_orphans") {
      const list = await graph.orphans();
      const g = await graph.build();

      let text =
        list.length
          ? `🏝️ ${list.length} note معزولة:\n${list.map((p) => `  ${p}`).join("\n")}`
          : `✅ مفيش notes معزولة — كل note مربوطة بحاجة.`;

      if (args.include_broken !== false && g.broken.length) {
        const broken = g.broken.map(
          (b) => `  ${g.nodes.get(b.from)?.path ?? b.from} → [[${b.target}]] ❌`
        );
        text += `\n\n🔗 ${g.broken.length} broken link:\n${broken.join("\n")}`;
      }
      return { content: [{ type: "text", text }] };
    }

    // ── get_related ────────────────────────────────────────────────────────
    if (name === "get_related") {
      const rel = await graph.related(args.note, args.depth ?? 1);
      if (rel === null) {
        return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.note}` }] };
      }
      if (!rel.length) {
        return { content: [{ type: "text", text: `🔗 "${args.note}" مش مرتبطة بأي note.` }] };
      }
      const g = await graph.build();
      const arrows = { outgoing: "→", incoming: "←", both: "↔", indirect: "⇢" };
      const lines = rel.map(
        (r) => `  ${arrows[r.direction]} ${g.nodes.get(r.key).path}  (depth ${r.depth})`
      );
      return {
        content: [{ type: "text", text: `🔗 ${rel.length} note مرتبطة بـ "${args.note}":\n${lines.join("\n")}` }],
      };
    }

    // ── suggest_links ──────────────────────────────────────────────────────
    if (name === "suggest_links") {
      const suggestions = await graph.suggest(args.note, args.limit ?? 5);
      if (suggestions === null) {
        return { content: [{ type: "text", text: `❌ Note مش موجودة: ${args.note}` }] };
      }
      if (!suggestions.length) {
        return { content: [{ type: "text", text: `💡 مفيش اقتراحات لـ "${args.note}" — مفيش tags ولا كلمات مشتركة.` }] };
      }
      const lines = suggestions.map(
        (s) => `  [[${s.name}]]  (score ${s.score})\n     ${s.reasons.join(" · ")}`
      );
      return {
        content: [{ type: "text", text: `💡 اقتراحات links لـ "${args.note}":\n${lines.join("\n")}` }],
      };
    }

    // ── graph_stats ────────────────────────────────────────────────────────
    if (name === "graph_stats") {
      const s = await graph.stats();
      const hubs = s.hubs.length
        ? s.hubs.map((h) => `  ${h.path}  (in ${h.in} / out ${h.out})`).join("\n")
        : "  (مفيش)";
      const tags = s.topTags.length
        ? s.topTags.map(([t, c]) => `  #${t} × ${c}`).join("\n")
        : "  (مفيش tags)";

      return {
        content: [
          {
            type: "text",
            text:
              `📊 Graph Stats\n\n` +
              `  Nodes:       ${s.nodes}\n` +
              `  Edges:       ${s.edges}\n` +
              `  Orphans:     ${s.orphans}\n` +
              `  Broken:      ${s.broken}\n` +
              `  Components:  ${s.components}\n` +
              `  Avg degree:  ${s.avgDegree}\n\n` +
              `🌟 Hubs:\n${hubs}\n\n🏷️ Top tags:\n${tags}`,
          },
        ],
      };
    }

    return { content: [{ type: "text", text: `❌ Tool مش موجود: ${name}` }] };
  } catch (err) {
    return { content: [{ type: "text", text: `❌ Error: ${err.message}` }] };
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

// اتأكد إن الـ vault موجود قبل ما نبدأ — أحسن من fail صامت في كل tool call
try {
  const stat = await fs.stat(VAULT_PATH);
  if (!stat.isDirectory()) throw new Error("not a directory");
} catch {
  console.error(
    `❌ VAULT_PATH مش موجود أو مش folder: ${VAULT_PATH}\n` +
      `   ظبّط الـ env variable VAULT_PATH أو عدّل المسار في index.js`
  );
  process.exit(1);
}

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`✅ CAIOS Obsidian MCP Server شغال — vault: ${VAULT_PATH}`);
