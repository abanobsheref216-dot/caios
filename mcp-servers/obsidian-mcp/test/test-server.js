/**
 * CAIOS — Obsidian MCP Server Test Suite
 * Spawns the server over stdio and exercises all 15 tools end-to-end.
 *
 * Usage:  node test/test-server.js
 * Env:    VAULT_PATH  (اختياري — لو مش متحدد بيتعمل vault مؤقت)
 *
 * ─── ليه vault مؤقت مش الـ vault الحقيقي (SESSION_05) ────────────────────
 * الاختبارات كانت بتشتغل على `D:\caios-workspace\vault` نفسه، والـ fixtures
 * بتتحط في `_test-sandbox` جواه. المشكلة إن `graph_stats` بيحسب الـ **vault
 * كله** — فأي assertion على ترتيب عام (زي "graph-c في أشهر 10 hubs")
 * بيبقى مربوط بالمحتوى الحقيقي.
 *
 * وده اللي حصل بالظبط: الـ vault كبر من 8 لـ 27 node بعد notes سيشن 05،
 * فالـ notes الحقيقية زاحت الـ fixture بره الـ top 10 والاختبار وقع —
 * **من غير ما يتغير سطر واحد في الكود اللي بيختبره.**
 *
 * الباگ ده عايش من سيشن 02، وماظهرش غير لما الـ vault كبر كفاية.
 *
 * القاعدة: **الاختبار اللي بيقرا داتا حقيقية مش اختبار، ده مقامرة.**
 * دلوقتي كل run بيعمل vault مؤقت لوحده وبيمسحه في الآخر.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, "..", "index.js");

/** لو حددت VAULT_PATH بنحترمه (للتشخيص اليدوي)، وإلا vault مؤقت */
const USING_TEMP_VAULT = !process.env.VAULT_PATH;
const VAULT_PATH =
  process.env.VAULT_PATH ||
  path.join(os.tmpdir(), `caios-test-vault-${process.pid}-${Date.now()}`);

// Scratch area inside the vault — wiped before and after the run.
const SANDBOX = "_test-sandbox";

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✅ ${label}`);
  } else {
    failed++;
    console.log(`  ❌ ${label}${detail ? `\n     → ${detail}` : ""}`);
  }
}

/** Extract the plain-text payload from an MCP tool result. */
function text(result) {
  return (result.content || []).map((c) => c.text ?? "").join("\n");
}

async function rmSandbox() {
  await fs.rm(path.join(VAULT_PATH, SANDBOX), { recursive: true, force: true });
  // نظّف بقايا الـ soft-delete بتاعة الـ tests بس — مش الـ trash كله
  const trashDir = path.join(VAULT_PATH, ".trash");
  const entries = await fs.readdir(trashDir).catch(() => []);
  for (const f of entries) {
    if (/^(doomed|nuked|graph-d)__/.test(f)) {
      await fs.rm(path.join(trashDir, f), { force: true }).catch(() => {});
    }
  }
}

async function main() {
  console.log("🧪 CAIOS Obsidian MCP — Test Suite");
  console.log(`   vault:  ${VAULT_PATH}`);
  console.log(`   server: ${SERVER_ENTRY}\n`);

  if (USING_TEMP_VAULT) {
    // vault نضيف لكل run — الـ notes الوحيدة اللي هتكون موجودة هي اللي
    // الاختبارات نفسها بتعملها، فمفيش ترتيب عام يتأثر بمحتوى حقيقي
    await fs.mkdir(VAULT_PATH, { recursive: true });
    await fs.mkdir(path.join(VAULT_PATH, "memory"), { recursive: true });
    await fs.writeFile(
      path.join(VAULT_PATH, "memory", "MASTER_PROGRESS.md"),
      "---\ntitle: MASTER_PROGRESS\ntags: [\"fixture\"]\n---\n\n# MASTER_PROGRESS\n\nnote ثابتة عشان اختبار list_notes للـ vault كله.\n",
      "utf8",
    );
  } else {
    await fs.access(VAULT_PATH).catch(() => {
      throw new Error(`Vault not found at ${VAULT_PATH}`);
    });
  }
  await rmSandbox();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_ENTRY],
    env: { ...process.env, VAULT_PATH },
    stderr: "pipe",
  });

  const client = new Client(
    { name: "caios-test-client", version: "1.0.0" },
    { capabilities: {} }
  );

  await client.connect(transport);
  console.log("🔌 Connected to server\n");

  const call = (name, args = {}) => client.callTool({ name, arguments: args });

  // ── 0. Tool discovery ─────────────────────────────────────────────────────
  console.log("── tools/list ──");
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  const expected = [
    "create_folder",
    "create_note",
    "create_wikilink",
    "delete_note",
    "find_orphans",
    "get_backlinks",
    "get_graph",
    "get_related",
    "graph_stats",
    "list_notes",
    "read_note",
    "rename_note",
    "search_vault",
    "suggest_links",
    "update_note",
  ];
  check(`exposes 15 tools`, tools.length === 15, `got ${tools.length}: ${names}`);
  check(
    `tool names match spec`,
    JSON.stringify(names) === JSON.stringify(expected),
    `got ${names.join(", ")}`
  );
  check(
    `every tool has a description + inputSchema`,
    tools.every((t) => t.description && t.inputSchema?.type === "object")
  );

  // ── 1. create_folder ──────────────────────────────────────────────────────
  console.log("\n── create_folder ──");
  let r = await call("create_folder", { folder_path: `${SANDBOX}/nested/deep` });
  check("creates nested folder", text(r).includes("✅"), text(r));
  const dirStat = await fs
    .stat(path.join(VAULT_PATH, SANDBOX, "nested", "deep"))
    .catch(() => null);
  check("folder exists on disk", dirStat?.isDirectory() === true);
  const keepDefault = await fs
    .access(path.join(VAULT_PATH, SANDBOX, "nested", "deep", ".gitkeep"))
    .then(() => true)
    .catch(() => false);
  check("no .gitkeep by default", keepDefault === false);
  await call("create_folder", { folder_path: `${SANDBOX}/kept`, gitkeep: true });
  const keptOptIn = await fs
    .access(path.join(VAULT_PATH, SANDBOX, "kept", ".gitkeep"))
    .then(() => true)
    .catch(() => false);
  check("gitkeep:true writes .gitkeep", keptOptIn === true);

  // ── 2. create_note ────────────────────────────────────────────────────────
  console.log("\n── create_note ──");
  r = await call("create_note", {
    path: `${SANDBOX}/alpha.md`,
    title: "Alpha Note",
    content: "محتوى تجريبي — CAIOS testing keyword ZEBRAFISH.",
    tags: ["test", "caios"],
    source: "test-suite",
    related: ["beta"],
  });
  check("creates note", text(r).includes("✅"), text(r));

  const alphaRaw = await fs.readFile(
    path.join(VAULT_PATH, SANDBOX, "alpha.md"),
    "utf8"
  );
  check("has YAML frontmatter", alphaRaw.startsWith("---\n"));
  check("frontmatter carries title", alphaRaw.includes("title: Alpha Note"));
  check("frontmatter carries tags array", alphaRaw.includes('tags: ["test", "caios"]'));
  check(
    "frontmatter carries ISO date",
    /^date: \d{4}-\d{2}-\d{2}$/m.test(alphaRaw)
  );
  check("renders H1 title", alphaRaw.includes("# Alpha Note"));
  check("renders wikilink from related[]", alphaRaw.includes("[[beta]]"));

  await call("create_note", {
    path: `${SANDBOX}/beta.md`,
    title: "Beta Note",
    content: "Beta body.",
    tags: ["test"],
    related: ["alpha"],
  });

  // ── 3. read_note ──────────────────────────────────────────────────────────
  console.log("\n── read_note ──");
  r = await call("read_note", { path: `${SANDBOX}/alpha.md` });
  check("reads existing note", text(r).includes("# Alpha Note"));
  r = await call("read_note", { path: `${SANDBOX}/does-not-exist.md` });
  check("handles missing note gracefully", text(r).includes("❌"), text(r));

  // ── 4. list_notes ─────────────────────────────────────────────────────────
  console.log("\n── list_notes ──");
  r = await call("list_notes", { folder: SANDBOX });
  const listed = text(r);
  check("lists notes in folder", listed.includes("alpha.md") && listed.includes("beta.md"));
  r = await call("list_notes", { folder: "" });
  check("lists whole vault", text(r).includes("MASTER_PROGRESS.md"), text(r).slice(0, 200));
  r = await call("list_notes", { folder: `${SANDBOX}/nested/deep` });
  check("reports empty folder", text(r).includes("📭"), text(r));

  // ── 5. search_vault ───────────────────────────────────────────────────────
  console.log("\n── search_vault ──");
  r = await call("search_vault", { query: "ZEBRAFISH", folder: SANDBOX });
  check("finds unique keyword", text(r).includes("alpha.md"), text(r));
  r = await call("search_vault", { query: "zebrafish", folder: SANDBOX });
  check("search is case-insensitive", text(r).includes("alpha.md"));
  r = await call("search_vault", { query: "QQQ_NO_SUCH_TOKEN_QQQ" });
  check("reports no results", text(r).includes("🔍 مفيش نتايج"), text(r));

  // ── 6. get_backlinks ──────────────────────────────────────────────────────
  console.log("\n── get_backlinks ──");
  r = await call("get_backlinks", { note_name: "beta" });
  check("finds backlink alpha → beta", text(r).includes("alpha.md"), text(r));
  r = await call("get_backlinks", { note_name: "NoSuchNoteXYZ" });
  check("reports no backlinks", text(r).includes("🔗 مفيش"), text(r));

  // regression: prefix matching used to make [[betamax]] a false backlink of "beta"
  await call("create_note", {
    path: `${SANDBOX}/decoy.md`,
    title: "Decoy",
    content: "This links to [[betamax]] which is NOT beta.",
  });
  r = await call("get_backlinks", { note_name: "beta" });
  check(
    "does not false-positive on [[betamax]]",
    !text(r).includes("decoy.md"),
    text(r)
  );
  r = await call("get_backlinks", { note_name: "betamax" });
  check("still matches exact [[betamax]]", text(r).includes("decoy.md"), text(r));

  // aliased links must still resolve
  await call("create_note", {
    path: `${SANDBOX}/aliaser.md`,
    title: "Aliaser",
    content: "Pointing at [[alpha|the first note]] here.",
  });
  r = await call("get_backlinks", { note_name: "alpha" });
  check("matches aliased [[alpha|...]]", text(r).includes("aliaser.md"), text(r));

  // ── 7. update_note ────────────────────────────────────────────────────────
  console.log("\n── update_note ──");
  r = await call("update_note", {
    path: `${SANDBOX}/beta.md`,
    content: "## Appended Section\nAPPEND_MARKER",
    mode: "append",
  });
  check("append succeeds", text(r).includes("✅"), text(r));
  let betaRaw = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "beta.md"), "utf8");
  check("append keeps original body", betaRaw.includes("Beta body."));
  check("append adds new content", betaRaw.includes("APPEND_MARKER"));

  r = await call("update_note", {
    path: `${SANDBOX}/beta.md`,
    content: "REPLACED_BODY_ONLY",
    mode: "replace",
  });
  check("replace succeeds", text(r).includes("✅"), text(r));
  betaRaw = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "beta.md"), "utf8");
  check("replace drops old body", !betaRaw.includes("Beta body."));
  check("replace writes new body", betaRaw.includes("REPLACED_BODY_ONLY"));
  check("replace preserves frontmatter", betaRaw.startsWith("---\n") && betaRaw.includes("title: Beta Note"));

  r = await call("update_note", { path: `${SANDBOX}/ghost.md`, content: "x" });
  check("update on missing note errors cleanly", text(r).includes("❌"), text(r));

  // ── 8. create_wikilink ────────────────────────────────────────────────────
  console.log("\n── create_wikilink ──");
  r = await call("create_wikilink", {
    source_path: `${SANDBOX}/alpha.md`,
    target_note: "gamma",
  });
  check("adds new wikilink", text(r).includes("✅"), text(r));
  const alphaAfter = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "alpha.md"), "utf8");
  check("wikilink written to file", alphaAfter.includes("[[gamma]]"));

  r = await call("create_wikilink", {
    source_path: `${SANDBOX}/alpha.md`,
    target_note: "gamma",
  });
  check("is idempotent on duplicate", text(r).includes("ℹ️"), text(r));

  r = await call("create_wikilink", {
    source_path: `${SANDBOX}/alpha.md`,
    target_note: "delta",
    display_text: "Delta Display",
  });
  const alphaAlias = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "alpha.md"), "utf8");
  check("supports alias syntax", alphaAlias.includes("[[delta|Delta Display]]"));

  r = await call("create_wikilink", { source_path: `${SANDBOX}/ghost.md`, target_note: "x" });
  check("wikilink on missing note errors cleanly", text(r).includes("❌"), text(r));

  // ── 9. YAML frontmatter parsing ───────────────────────────────────────────
  console.log("\n── yaml frontmatter ──");
  await fs.writeFile(
    path.join(VAULT_PATH, SANDBOX, "yamlish.md"),
    [
      "---",
      "title: Yaml Note",
      'tags: ["one", "two"]',
      "date: 2026-07-19",
      "count: 3",
      "draft: true",
      "# تعليق لازم يفضل موجود",
      "---",
      "",
      "ORIGINAL_BODY",
      "",
    ].join("\n"),
    "utf8"
  );
  r = await call("update_note", {
    path: `${SANDBOX}/yamlish.md`,
    content: "NEW_BODY_AFTER_REPLACE",
    mode: "replace",
  });
  check("replace on yaml note succeeds", text(r).includes("✅"), text(r));
  const yamlAfter = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "yamlish.md"), "utf8");
  check("array stays a real YAML array", yamlAfter.includes('tags: ["one", "two"]'), yamlAfter);
  check("scalars survive round-trip", yamlAfter.includes("count: 3") && yamlAfter.includes("draft: true"));
  check("comments preserved in frontmatter", yamlAfter.includes("# تعليق لازم يفضل موجود"));
  check("body replaced", yamlAfter.includes("NEW_BODY_AFTER_REPLACE") && !yamlAfter.includes("ORIGINAL_BODY"));

  // frontmatter مكسور مايوقعش الـ tool
  await fs.writeFile(
    path.join(VAULT_PATH, SANDBOX, "broken-yaml.md"),
    "---\ntitle: [unclosed\n  bad: : :\n---\n\nBROKEN_BODY\n",
    "utf8"
  );
  r = await call("update_note", { path: `${SANDBOX}/broken-yaml.md`, content: "X", mode: "replace" });
  check("broken YAML does not crash the tool", text(r).includes("✅"), text(r));

  // ── 10. delete_note ───────────────────────────────────────────────────────
  console.log("\n── delete_note ──");
  await call("create_note", { path: `${SANDBOX}/doomed.md`, title: "Doomed", content: "bye" });
  r = await call("delete_note", { path: `${SANDBOX}/doomed.md` });
  check("soft delete succeeds", text(r).includes("🗑️"), text(r));
  const doomedGone = await fs
    .access(path.join(VAULT_PATH, SANDBOX, "doomed.md"))
    .then(() => true)
    .catch(() => false);
  check("note removed from original location", doomedGone === false);
  const trashed = await fs.readdir(path.join(VAULT_PATH, ".trash")).catch(() => []);
  check("note landed in .trash", trashed.some((f) => f.startsWith("doomed__")), trashed.join(","));

  await call("create_note", { path: `${SANDBOX}/nuked.md`, title: "Nuked", content: "gone" });
  r = await call("delete_note", { path: `${SANDBOX}/nuked.md`, permanent: true });
  check("permanent delete succeeds", text(r).includes("🗑️"), text(r));
  const trashedAfter = await fs.readdir(path.join(VAULT_PATH, ".trash")).catch(() => []);
  check("permanent delete skips trash", !trashedAfter.some((f) => f.startsWith("nuked__")));

  r = await call("delete_note", { path: `${SANDBOX}/never-existed.md` });
  check("delete on missing note errors cleanly", text(r).includes("❌"), text(r));

  // .trash مايظهرش في list_notes ولا search
  r = await call("list_notes", { folder: "" });
  check("list_notes hides .trash", !text(r).includes(".trash"), text(r).slice(0, 200));

  // ── 11. rename_note ───────────────────────────────────────────────────────
  console.log("\n── rename_note ──");
  await call("create_note", { path: `${SANDBOX}/oldname.md`, title: "Old Name", content: "body" });
  await call("create_note", {
    path: `${SANDBOX}/linker.md`,
    title: "Linker",
    content: "See [[oldname]] and [[oldname|aliased]] and [[oldnamely]] too.",
  });

  r = await call("rename_note", { from: `${SANDBOX}/oldname.md`, to: `${SANDBOX}/newname.md` });
  check("rename succeeds", text(r).includes("✅"), text(r));
  const renamedExists = await fs
    .access(path.join(VAULT_PATH, SANDBOX, "newname.md"))
    .then(() => true)
    .catch(() => false);
  check("new file exists", renamedExists === true);
  const oldExists = await fs
    .access(path.join(VAULT_PATH, SANDBOX, "oldname.md"))
    .then(() => true)
    .catch(() => false);
  check("old file gone", oldExists === false);

  const linkerRaw = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "linker.md"), "utf8");
  check("plain backlink rewritten", linkerRaw.includes("[[newname]]"), linkerRaw);
  check("aliased backlink rewritten", linkerRaw.includes("[[newname|aliased]]"), linkerRaw);
  check("prefix-match link untouched", linkerRaw.includes("[[oldnamely]]"), linkerRaw);
  check("no stale [[oldname]] left", !/\[\[oldname[|#\]]/.test(linkerRaw), linkerRaw);

  r = await call("rename_note", { from: `${SANDBOX}/nope.md`, to: `${SANDBOX}/whatever.md` });
  check("rename on missing note errors cleanly", text(r).includes("❌"), text(r));

  await call("create_note", { path: `${SANDBOX}/occupied.md`, title: "Occupied", content: "x" });
  r = await call("rename_note", { from: `${SANDBOX}/newname.md`, to: `${SANDBOX}/occupied.md` });
  check("refuses to overwrite existing note", text(r).includes("❌"), text(r));
  const occupiedRaw = await fs.readFile(path.join(VAULT_PATH, SANDBOX, "occupied.md"), "utf8");
  check("target file untouched after refusal", occupiedRaw.includes("Occupied"));

  r = await call("rename_note", { from: `${SANDBOX}/newname.md`, to: "../ESCAPED-RENAME.md" });
  check("rename blocks path traversal", text(r).includes("Path traversal"), text(r));

  // ── 12. search cache invalidation ─────────────────────────────────────────
  console.log("\n── search cache ──");
  await call("create_note", { path: `${SANDBOX}/cached.md`, title: "Cached", content: "TOKEN_BEFORE" });
  r = await call("search_vault", { query: "TOKEN_BEFORE", folder: SANDBOX });
  check("finds token before edit", text(r).includes("cached.md"), text(r));
  await call("update_note", { path: `${SANDBOX}/cached.md`, content: "TOKEN_AFTER", mode: "replace" });
  r = await call("search_vault", { query: "TOKEN_AFTER", folder: SANDBOX });
  check("cache invalidated on write", text(r).includes("cached.md"), text(r));
  r = await call("search_vault", { query: "TOKEN_BEFORE", folder: SANDBOX });
  check("stale content not served from cache", !text(r).includes("cached.md"), text(r));

  // ── 13. Knowledge graph (SESSION_04) ──────────────────────────────────────
  console.log("\n── knowledge graph ──");

  // fixtures:  A → B, A → C (alias), A → missing (broken),  B → C,  lonely = orphan
  await call("create_note", {
    path: `${SANDBOX}/graph-a.md`,
    title: "Graph A",
    tags: ["ai", "mcp"],
    content: "بيشاور على [[graph-b]] و [[graph-c|الاسم التاني]] و [[graph-missing]]",
  });
  await call("create_note", {
    path: `${SANDBOX}/graph-b.md`,
    title: "Graph B",
    tags: ["ai"],
    content: "بيشاور على [[graph-c]]",
  });
  await call("create_note", {
    path: `${SANDBOX}/graph-c.md`,
    title: "Graph C",
    tags: ["mcp"],
    content: "مفيش links هنا.",
  });
  await call("create_note", {
    path: `${SANDBOX}/graph-lonely.md`,
    title: "Graph Lonely",
    tags: ["ai", "mcp"],
    content: "معزولة تماماً.",
  });

  // regression: نفس الـ link المكسور متكرر — كان بيتعدّ 3 مرات
  await call("create_note", {
    path: `${SANDBOX}/graph-dupe.md`,
    title: "Graph Dupe",
    content: "[[graph-missing]] وبعدين [[graph-missing]] وكمان [[graph-missing|شكل تاني]]",
  });
  // regression: links جوا code مش لينكات — Obsidian مش بيعمل لها render
  await call("create_note", {
    path: `${SANDBOX}/graph-code.md`,
    title: "Graph Code",
    content:
      "لينك حقيقي [[graph-b]].\n\n" +
      "inline `[[graph-in-single]]` و ``[[graph-in-double]]``.\n\n" +
      "```md\n[[graph-in-fence]]\n```\n",
  });
  // regression: template بـ placeholder — YAML بيقراه كـ object مش string
  await fs.writeFile(
    path.join(VAULT_PATH, SANDBOX, "graph-tpl.md"),
    "---\ntitle: Tpl\ntags: [{{tags}}]\n---\n\nplaceholder template\n",
    "utf8"
  );

  // ── get_graph ──
  r = await call("get_graph", { format: "json" });
  let g;
  try {
    g = JSON.parse(text(r));
  } catch {
    g = null;
  }
  check("get_graph returns valid JSON", g !== null, text(r).slice(0, 160));
  check(
    "graph contains the fixture nodes",
    ["graph-a", "graph-b", "graph-c", "graph-lonely"].every((n) =>
      g?.nodes.some((x) => x.path.endsWith(`${n}.md`))
    ),
    JSON.stringify(g?.nodes?.slice(0, 5))
  );

  const edgeOf = (from, to) =>
    g?.edges.some((e) => e.from.endsWith(from) && e.to.endsWith(to));
  check("edge A → B exists", edgeOf("graph-a", "graph-b"));
  check("resolves aliased link A → C", edgeOf("graph-a", "graph-c"));
  check("edge B → C exists", edgeOf("graph-b", "graph-c"));
  check("no phantom edge C → A", !edgeOf("graph-c", "graph-a"));
  check(
    "unresolved link recorded as broken",
    g?.broken.some((b) => b.target === "graph-missing"),
    JSON.stringify(g?.broken)
  );

  r = await call("get_graph");
  check("get_graph text mode renders edges", text(r).includes("graph-a.md → "), text(r).slice(0, 200));

  // ── subgraph ──
  r = await call("get_graph", { from_note: "graph-a", depth: 1, format: "json" });
  const sub = JSON.parse(text(r));
  check("subgraph is centred on the note", sub.center.endsWith("graph-a.md"), sub.center);
  check(
    "subgraph depth 1 excludes unreachable notes",
    !sub.nodes.some((n) => n.path.endsWith("graph-lonely.md")),
    JSON.stringify(sub.nodes)
  );

  // ── get_related ──
  r = await call("get_related", { note: "graph-a" });
  check("related finds outgoing neighbours", text(r).includes("graph-b.md") && text(r).includes("graph-c.md"), text(r));
  r = await call("get_related", { note: "graph-c" });
  check("related is bidirectional", text(r).includes("graph-a.md") && text(r).includes("graph-b.md"), text(r));
  r = await call("get_related", { note: "graph-lonely" });
  check("isolated note has no relations", text(r).includes("مش مرتبطة"), text(r));
  r = await call("get_related", { note: "does-not-exist-xyz" });
  check("related rejects unknown note", text(r).includes("❌"), text(r));

  // ── find_orphans ──
  r = await call("find_orphans");
  check("orphan detected", text(r).includes("graph-lonely.md"), text(r));
  check("linked notes are not orphans", !text(r).includes("graph-b.md →") && !/\s{2}\S*graph-b\.md$/m.test(text(r)), text(r));
  check("broken links reported", text(r).includes("[[graph-missing]]"), text(r));
  r = await call("find_orphans", { include_broken: false });
  check("broken links can be suppressed", !text(r).includes("graph-missing"), text(r));

  // ── suggest_links ──
  r = await call("suggest_links", { note: "graph-a", limit: 3 });
  check("suggests the unlinked tag-sibling", text(r).includes("[[graph-lonely]]"), text(r));
  check("suggestion explains its reasoning", /tags:\s*(ai|mcp)/.test(text(r)), text(r));
  check("does not suggest already-linked notes", !text(r).includes("[[graph-b]]"), text(r));
  r = await call("suggest_links", { note: "does-not-exist-xyz" });
  check("suggest rejects unknown note", text(r).includes("❌"), text(r));

  // ── graph_stats ──
  r = await call("graph_stats");
  const statsTxt = text(r);
  check("stats reports node count", /Nodes:\s+\d+/.test(statsTxt), statsTxt.slice(0, 200));
  check("stats reports edges, orphans, broken", /Edges:\s+\d+/.test(statsTxt) && /Orphans:\s+\d+/.test(statsTxt) && /Broken:\s+\d+/.test(statsTxt), statsTxt.slice(0, 300));
  check("stats lists hubs", statsTxt.includes("🌟 Hubs:") && statsTxt.includes("graph-c.md"), statsTxt);
  check("stats lists tags", statsTxt.includes("#mcp"), statsTxt);
  check(
    "object-valued tag never reaches the tag list",
    !/object object/i.test(statsTxt),
    statsTxt
  );

  // regression: broken links تتعدّ مرة واحدة لكل (note, target)
  r = await call("get_graph", { format: "json" });
  const dupeBroken = JSON.parse(text(r)).broken.filter(
    (b) => b.from.endsWith("graph-dupe") && b.target === "graph-missing"
  );
  check("repeated broken link counted once", dupeBroken.length === 1, JSON.stringify(dupeBroken));

  // regression: الـ links جوا code متتعدش خالص
  const gc = JSON.parse(text(r));
  const codeTargets = gc.broken.filter((b) => b.from.endsWith("graph-code")).map((b) => b.target);
  check("inline code span link ignored", !codeTargets.includes("graph-in-single"), JSON.stringify(codeTargets));
  check("double-backtick span link ignored", !codeTargets.includes("graph-in-double"), JSON.stringify(codeTargets));
  check("fenced code block link ignored", !codeTargets.includes("graph-in-fence"), JSON.stringify(codeTargets));
  check(
    "real link outside code still counted",
    gc.edges.some((e) => e.from.endsWith("graph-code") && e.to.endsWith("graph-b")),
    JSON.stringify(codeTargets)
  );

  // ── graph cache invalidation ──
  // الـ graph بيتبني مرة ويتكاش — أي كتابة لازم تبطّله، وإلا هنجاوب من صورة قديمة
  await call("create_note", {
    path: `${SANDBOX}/graph-d.md`,
    title: "Graph D",
    content: "بيشاور على [[graph-a]]",
  });
  r = await call("get_related", { note: "graph-a" });
  check("graph cache invalidated after write", text(r).includes("graph-d.md"), text(r));

  // soft delete عن قصد — بيشيل الملف بـ rename لـ .trash، وده بيشتغل على أي
  // filesystem. الـ permanent delete بيحتاج unlink واللي بيتمنع على بعض الـ mounts.
  await call("delete_note", { path: `${SANDBOX}/graph-d.md` });
  r = await call("get_related", { note: "graph-a" });
  check("graph cache invalidated after delete", !text(r).includes("graph-d.md"), text(r));

  // ── 14. Security: path traversal ──────────────────────────────────────────
  console.log("\n── security ──");
  r = await call("read_note", { path: "../../CLAUDE.md" });
  check(
    "blocks path traversal via ../",
    text(r).includes("Path traversal not allowed"),
    text(r).slice(0, 120)
  );
  r = await call("create_note", {
    path: "../ESCAPED.md",
    title: "escape",
    content: "should not exist",
  });
  const escaped = await fs
    .access(path.resolve(VAULT_PATH, "..", "ESCAPED.md"))
    .then(() => true)
    .catch(() => false);
  check("blocks traversal on write", escaped === false, "ESCAPED.md was created outside the vault!");

  // regression: startsWith() alone let a sibling dir "<vault>-evil" pass the check
  const siblingName = path.basename(VAULT_PATH) + "-evil";
  r = await call("read_note", { path: `../${siblingName}/secret.md` });
  check(
    "blocks sibling-directory escape (vault-evil)",
    text(r).includes("Path traversal not allowed"),
    text(r).slice(0, 120)
  );

  // the vault root itself must remain addressable
  r = await call("list_notes", { folder: "." });
  check("vault root still accessible", !text(r).includes("Path traversal"), text(r).slice(0, 120));

  // ── Teardown ──────────────────────────────────────────────────────────────
  await rmSandbox();
  await client.close();
  if (USING_TEMP_VAULT) await fs.rm(VAULT_PATH, { recursive: true, force: true }).catch(() => {});

  console.log(`\n${"─".repeat(50)}`);
  console.log(`   PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`${"─".repeat(50)}`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error(`\n💥 Test harness crashed: ${err.message}`);
  await rmSandbox().catch(() => {});
  if (USING_TEMP_VAULT) await fs.rm(VAULT_PATH, { recursive: true, force: true }).catch(() => {});
  process.exit(1);
});
