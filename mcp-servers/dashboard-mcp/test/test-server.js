/**
 * CAIOS — Dashboard MCP Server Test Suite
 * Spawns the server over stdio and exercises all 38 tools end-to-end.
 *
 * Usage:  node test/test-server.js
 *
 * كل نداء بيتم على CAIOS_ROOT مؤقت (زي obsidian-mcp/test/test-server.js) —
 * مفيش لمس لأي ملف حقيقي في الريبو. الـ root بيتبني بأقل هيكل كافي (memory/,
 * TASKS.md, brain/MASTER.md, brain/workers/*.task.md, config/*, projects/)
 * وبيتمسح في الآخر.
 *
 * بعض الأدوات (dashboard_run_script, dashboard_new_project, dashboard_git_commit,
 * dashboard_reduce_consumption) مش بتتفحص فعلياً هنا — بتنفّذ npm scripts/git حقيقي
 * أو بتنشئ بروجيكت كامل، وده تكلفة/بطء مش مناسب لاختبار وحدة. اتأكدنا بس إنها
 * معروضة صح في tools/list؛ الغطاء الوظيفي بتاعها موجود في integration.js.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, "..", "index.js");
const ROOT = path.join(os.tmpdir(), `caios-test-dashboard-${process.pid}-${Date.now()}`);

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

/** Extract + parse the JSON payload an MCP tool call returns. */
function data(result) {
  const raw = (result.content || []).map((c) => c.text ?? "").join("\n");
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function writeFixtures() {
  await fs.mkdir(path.join(ROOT, "memory"), { recursive: true });
  await fs.writeFile(
    path.join(ROOT, "memory", "context.md"),
    "# context\n\nسطر تجريبي واحد بس عشان contextLines يكون > 0.\n",
    "utf8"
  );

  await fs.writeFile(
    path.join(ROOT, "TASKS.md"),
    [
      "# TASKS",
      "",
      "## Fixture Section",
      "",
      "- [ ] بند تجريبي واحد",
      "- [x] بند تاني مقفول",
      "",
    ].join("\n"),
    "utf8"
  );

  await fs.mkdir(path.join(ROOT, "brain", "workers"), { recursive: true });
  await fs.writeFile(
    path.join(ROOT, "brain", "MASTER.md"),
    [
      "# MASTER",
      "",
      "- **execution:** —",
      "- **status:** `idle`",
      "- **summary:** تجريبي",
      "- **updated:** 2026-01-01 00:00",
      "- **active_workers:** []",
      "",
      "| worker | role | status |",
      "|---|---|---|",
      "| cursor | Worker | idle |",
      "| codex | Worker | idle |",
      "| agy | QA | idle |",
      "",
    ].join("\n"),
    "utf8"
  );

  for (const w of ["cursor", "codex", "agy"]) {
    await fs.writeFile(
      path.join(ROOT, "brain", "workers", `${w}.task.md`),
      "---\nstatus: idle\ngoal: —\n---\n\n_(فاضي)_\n",
      "utf8"
    );
  }

  await fs.mkdir(path.join(ROOT, "projects", "demo-project"), { recursive: true });

  await fs.mkdir(path.join(ROOT, "config"), { recursive: true });
  await fs.writeFile(
    path.join(ROOT, "config", "claude_desktop_config.json"),
    JSON.stringify(
      {
        mcpServers: {
          "fixture-server": { command: "node", args: ["fixture.js"], env: { FIXTURE_KEY: "x" } },
        },
      },
      null,
      2
    ),
    "utf8"
  );

  await fs.mkdir(path.join(ROOT, "vault"), { recursive: true });
  await fs.writeFile(path.join(ROOT, "vault", "one.md"), "# One\n", "utf8");
  await fs.writeFile(path.join(ROOT, "vault", "two.md"), "# Two\n", "utf8");

  // ملف مضغوط اختبارياً — مليان مسافات/أسطر فاضية زيادة عشان "safe" يغيّره فعلاً
  await fs.mkdir(path.join(ROOT, "scratch"), { recursive: true });
  await fs.writeFile(
    path.join(ROOT, "scratch", "big.md"),
    "# عنوان   \n\n\n\nسطر فيه   مسافات    زيادة.\n\n\n\nوسطر تاني كمان.   \n",
    "utf8"
  );
}

async function main() {
  console.log("🧪 CAIOS Dashboard MCP — Test Suite");
  console.log(`   root:   ${ROOT}`);
  console.log(`   server: ${SERVER_ENTRY}\n`);

  await writeFixtures();

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_ENTRY],
    env: { ...process.env, CAIOS_ROOT: ROOT },
    stderr: "pipe",
  });

  const client = new Client({ name: "caios-test-client", version: "1.0.0" }, { capabilities: {} });
  await client.connect(transport);
  console.log("🔌 Connected to server\n");

  const call = (name, args = {}) => client.callTool({ name, arguments: args });

  // ── 0. Tool discovery ─────────────────────────────────────────────────────
  console.log("── tools/list ──");
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  const expected = [
    "dashboard_add_connector",
    "dashboard_add_task",
    "dashboard_add_worker",
    "dashboard_compress_file",
    "dashboard_create_notification",
    "dashboard_create_publish_request",
    "dashboard_create_scheduled_task",
    "dashboard_delete_connector",
    "dashboard_get_connectors",
    "dashboard_get_git_detail",
    "dashboard_get_mcp_servers",
    "dashboard_get_social_snapshot",
    "dashboard_get_status",
    "dashboard_get_token_budget",
    "dashboard_get_vault_stats",
    "dashboard_git_commit",
    "dashboard_link_scheduled_task",
    "dashboard_list_notifications",
    "dashboard_list_publish_requests",
    "dashboard_list_scheduled_tasks",
    "dashboard_list_workers",
    "dashboard_mark_notification_read",
    "dashboard_mark_notification_sent",
    "dashboard_new_project",
    "dashboard_notify_config",
    "dashboard_project_reduction",
    "dashboard_prune_notifications",
    "dashboard_reduce_consumption",
    "dashboard_remove_worker",
    "dashboard_report_scheduled_task_run",
    "dashboard_restore_file",
    "dashboard_run_script",
    "dashboard_set_connector",
    "dashboard_set_execution",
    "dashboard_set_publish_request_status",
    "dashboard_set_scheduled_task_status",
    "dashboard_set_worker",
    "dashboard_toggle_task",
  ].sort();
  check(`exposes 38 tools`, tools.length === 38, `got ${tools.length}: ${names}`);
  check(`tool names match spec`, JSON.stringify(names) === JSON.stringify(expected), `got ${names.join(", ")}`);
  check(
    `every tool has a description + inputSchema`,
    tools.every((t) => t.description && t.inputSchema?.type === "object")
  );

  // ── 1. dashboard_get_status ───────────────────────────────────────────────
  console.log("\n── dashboard_get_status ──");
  let r = await call("dashboard_get_status");
  let d = data(r);
  check("contextLines > 0", d.status.contextLines > 0, JSON.stringify(d.status.contextLines));
  check("execution starts at —", d.status.brain.execution === "—", d.status.brain.execution);
  check("3 workers reported", d.status.brain.workers.length === 3, JSON.stringify(d.status.brain.workers));
  check("lists demo-project", d.status.projects.includes("demo-project"), JSON.stringify(d.status.projects));
  check(
    "returns fixture task items",
    d.tasks.some((t) => t.text === "بند تجريبي واحد" && !t.checked),
    JSON.stringify(d.tasks)
  );

  // ── 2. dashboard_toggle_task ──────────────────────────────────────────────
  console.log("\n── dashboard_toggle_task ──");
  const uncheckedLine = d.tasks.find((t) => t.text === "بند تجريبي واحد").line;
  r = await call("dashboard_toggle_task", { line: uncheckedLine });
  let items = data(r);
  check("toggles unchecked → checked", items.find((t) => t.line === uncheckedLine).checked === true);
  r = await call("dashboard_toggle_task", { line: uncheckedLine });
  items = data(r);
  check("toggles checked → unchecked", items.find((t) => t.line === uncheckedLine).checked === false);

  // ── 3. dashboard_add_task ─────────────────────────────────────────────────
  console.log("\n── dashboard_add_task ──");
  r = await call("dashboard_add_task", { section: "Fixture Section", text: "بند جديد اتضاف" });
  items = data(r);
  check("new item appears", items.some((t) => t.text === "بند جديد اتضاف"), JSON.stringify(items));

  // ── 4. dashboard_set_execution ────────────────────────────────────────────
  console.log("\n── dashboard_set_execution ──");
  r = await call("dashboard_set_execution", { execution: "team" });
  check("reports ok + echoes value", data(r).ok === true && data(r).execution === "team");
  r = await call("dashboard_get_status");
  check("execution persisted", data(r).status.brain.execution === "team");
  check("status flips to active", data(r).status.brain.status === "active");

  // ── 5. dashboard_set_worker + dashboard_list_workers ──────────────────────
  console.log("\n── dashboard_set_worker / dashboard_list_workers ──");
  r = await call("dashboard_set_worker", { worker: "cursor", status: "assigned" });
  check("set_worker ok", data(r).ok === true);
  r = await call("dashboard_get_status");
  check(
    "worker status reflected in get_status",
    data(r).status.brain.workers.find((w) => w.worker === "cursor").status === "assigned"
  );
  r = await call("dashboard_list_workers");
  d = data(r);
  check("lists 3 active workers", d.active.length === 3 && d.active.includes("cursor"), JSON.stringify(d.active));

  // ── 6. dashboard_add_worker + dashboard_remove_worker ─────────────────────
  console.log("\n── dashboard_add_worker / dashboard_remove_worker ──");
  r = await call("dashboard_add_worker", { name: "Newbot", role: "Worker / Test Fixture" });
  check("add_worker accepts and lowercases the name", data(r).name === "newbot", JSON.stringify(data(r)));
  const identityExists = await fs
    .access(path.join(ROOT, "brain", "identity", "newbot.md"))
    .then(() => true)
    .catch(() => false);
  check("scaffolds identity file", identityExists === true);
  r = await call("dashboard_list_workers");
  check("new worker is now active", data(r).active.includes("newbot"), JSON.stringify(data(r).active));

  r = await call("dashboard_add_worker", { name: "newbot", role: "dup" });
  check("rejects duplicate active worker", r.isError === true || data(r).error !== undefined || String(data(r)).includes("موجود"));

  r = await call("dashboard_remove_worker", { name: "newbot" });
  check("remove_worker retires (not deletes)", data(r).retired === true);
  r = await call("dashboard_list_workers");
  check("retired worker excluded from active list", !data(r).active.includes("newbot"), JSON.stringify(data(r).active));
  const identityStillExists = await fs
    .access(path.join(ROOT, "brain", "identity", "newbot.md"))
    .then(() => true)
    .catch(() => false);
  check("retiring keeps its files on disk", identityStillExists === true);

  // ── 7. dashboard_get_mcp_servers / dashboard_get_connectors ───────────────
  console.log("\n── connectors ──");
  r = await call("dashboard_get_mcp_servers");
  d = data(r);
  check("reads fixture mcp server", d.some((s) => s.name === "fixture-server"), JSON.stringify(d));

  r = await call("dashboard_get_connectors");
  d = data(r);
  check("mcp connector enabled by default", d.find((c) => c.name === "fixture-server")?.enabled === true, JSON.stringify(d));

  r = await call("dashboard_set_connector", { name: "fixture-server", enabled: false, notes: "معطّل مؤقتاً", tags: ["test"] });
  check("overrides known mcp connector", data(r).enabled === false && data(r).notes === "معطّل مؤقتاً");
  r = await call("dashboard_get_connectors");
  check(
    "override persisted",
    data(r).find((c) => c.name === "fixture-server").enabled === false
  );

  r = await call("dashboard_add_connector", { name: "figma", category: "design", notes: "Cowork connector" });
  check("registers app connector", data(r).source === "app" && data(r).enabled === true, JSON.stringify(data(r)));
  r = await call("dashboard_get_connectors");
  check("app connector listed", data(r).some((c) => c.name === "figma" && c.source === "app"));

  r = await call("dashboard_set_connector", { name: "figma", notes: "تحديث" });
  check("updates existing app connector via upsert path", data(r).notes === "تحديث");

  r = await call("dashboard_delete_connector", { name: "figma" });
  check("deletes app connector", data(r).ok === true);
  r = await call("dashboard_get_connectors");
  check("deleted connector gone", !data(r).some((c) => c.name === "figma"));

  r = await call("dashboard_delete_connector", { name: "no-such-connector" });
  check("deleting unknown app connector errors cleanly", r.isError === true, JSON.stringify(r));

  // ── 8. dashboard_get_vault_stats ──────────────────────────────────────────
  console.log("\n── dashboard_get_vault_stats ──");
  r = await call("dashboard_get_vault_stats");
  check("counts fixture vault notes", data(r).notes === 2, JSON.stringify(data(r)));
  check("counts fixture projects", data(r).projects === 1, JSON.stringify(data(r)));

  // ── 9. dashboard_get_git_detail ───────────────────────────────────────────
  console.log("\n── dashboard_get_git_detail ──");
  r = await call("dashboard_get_git_detail");
  check(
    "doesn't crash outside a git repo",
    typeof data(r).changed === "number" && Array.isArray(data(r).files),
    JSON.stringify(data(r))
  );

  // ── 10. token budget ──────────────────────────────────────────────────────
  console.log("\n── token budget ──");
  r = await call("dashboard_get_token_budget");
  check("returns without throwing on a minimal root", typeof data(r) === "object" && data(r) !== null, JSON.stringify(data(r)));
  r = await call("dashboard_project_reduction");
  check("project_reduction returns without throwing", typeof data(r) === "object" && data(r) !== null, JSON.stringify(data(r)));

  // ── 11. compress / restore ────────────────────────────────────────────────
  console.log("\n── dashboard_compress_file / dashboard_restore_file ──");
  const scratchRel = "scratch/big.md";
  const scratchAbs = path.join(ROOT, scratchRel);
  const beforeRaw = await fs.readFile(scratchAbs, "utf8");

  r = await call("dashboard_compress_file", { path: scratchRel, level: "safe", dryRun: true });
  d = data(r);
  check("dryRun reports a projected change without writing", d.changed === true, JSON.stringify(d));
  const stillOriginal = await fs.readFile(scratchAbs, "utf8");
  check("dryRun does not touch the file", stillOriginal === beforeRaw);

  r = await call("dashboard_compress_file", { path: scratchRel, level: "safe" });
  d = data(r);
  check("compress succeeds and preserves substance", d.changed === true && d.substanceOk === true, JSON.stringify(d));
  const afterRaw = await fs.readFile(scratchAbs, "utf8");
  check("file actually shrank on disk", afterRaw.length < beforeRaw.length);
  const originalSaved = await fs
    .access(path.join(ROOT, "scratch", "big.original.md"))
    .then(() => true)
    .catch(() => false);
  check("keeps a .original backup", originalSaved === true);

  r = await call("dashboard_restore_file", { path: scratchRel });
  check("restore reports success", data(r).path !== undefined);
  const restoredRaw = await fs.readFile(scratchAbs, "utf8");
  check("restore brings back the exact original bytes", restoredRaw === beforeRaw);

  r = await call("dashboard_compress_file", { path: "../outside.md", level: "safe" });
  check("blocks path traversal on compress", r.isError === true, JSON.stringify(r));

  // ── 12. scheduled tasks ───────────────────────────────────────────────────
  console.log("\n── scheduled tasks ──");
  r = await call("dashboard_create_scheduled_task", {
    name: "تقرير يومي",
    description: "ابعت ملخص السوشيال كل صبح",
    schedule: "يوميًا 8 الصبح",
    connectors: ["socialbu"],
  });
  d = data(r);
  const taskId = d.id;
  check("creates with pending status", d.status === "pending" && !!taskId, JSON.stringify(d));

  r = await call("dashboard_list_scheduled_tasks");
  check("appears in the list", data(r).some((t) => t.id === taskId));
  r = await call("dashboard_list_scheduled_tasks", { status: "linked" });
  check("status filter excludes pending", !data(r).some((t) => t.id === taskId));

  r = await call("dashboard_link_scheduled_task", { id: taskId, linkedTaskId: "real-123", note: "ربط تجريبي" });
  d = data(r);
  check("linking sets status + linkedTaskId", d.status === "linked" && d.linkedTaskId === "real-123", JSON.stringify(d));

  r = await call("dashboard_set_scheduled_task_status", { id: taskId, status: "paused" });
  check("status can be changed directly", data(r).status === "paused");

  r = await call("dashboard_report_scheduled_task_run", { id: taskId, ok: true, summary: "تم التنفيذ" });
  d = data(r);
  check("records a run", d.task.lastRun?.ok === true && d.task.lastRun?.summary === "تم التنفيذ", JSON.stringify(d.task.lastRun));

  // ── 13. publish requests ──────────────────────────────────────────────────
  console.log("\n── publish requests ──");
  r = await call("dashboard_create_publish_request", { platform: "twitter", text: "منشور تجريبي", accountId: 123 });
  d = data(r);
  const prId = d.id;
  check("creates with pending status + charCount", d.status === "pending" && d.charCount === "منشور تجريبي".length, JSON.stringify(d));

  r = await call("dashboard_list_publish_requests", { status: "pending" });
  check("filter includes the fresh request", data(r).some((p) => p.id === prId));
  r = await call("dashboard_list_publish_requests", { status: "approved" });
  check("filter excludes it under a different status", !data(r).some((p) => p.id === prId));

  r = await call("dashboard_set_publish_request_status", { id: prId, status: "approved" });
  check("approval sets approvedAt", !!data(r).approvedAt, JSON.stringify(data(r)));

  r = await call("dashboard_set_publish_request_status", { id: prId, status: "published", socialbuPostId: "sb_1" });
  d = data(r);
  check("publishing records the socialbu id", d.status === "published" && d.socialbuPostId === "sb_1", JSON.stringify(d));

  r = await call("dashboard_set_publish_request_status", { id: prId, status: "not-a-real-status" });
  check("rejects an unknown status", r.isError === true, JSON.stringify(r));

  // ── 14. social snapshot ───────────────────────────────────────────────────
  console.log("\n── dashboard_get_social_snapshot ──");
  r = await call("dashboard_get_social_snapshot");
  check("falls back to a note when no snapshot exists yet", typeof data(r).note === "string", JSON.stringify(data(r)));

  // ── 15. notifications ─────────────────────────────────────────────────────
  console.log("\n── notifications ──");
  r = await call("dashboard_create_notification", { kind: "test_failure", title: "فشل تجريبي", severity: "error" });
  d = data(r);
  const notifId = d.notification?.id;
  check("creates and formats a slack draft", d.created === true && !!d.slackText, JSON.stringify(d));

  r = await call("dashboard_create_notification", { kind: "not-a-real-kind", title: "x" });
  check("rejects an unknown kind", r.isError === true, JSON.stringify(r));

  r = await call("dashboard_list_notifications");
  check("lists the fresh notification", data(r).notifications.some((n) => n.id === notifId), JSON.stringify(data(r).notifications));
  r = await call("dashboard_list_notifications", { filter: "unread" });
  check("unread filter includes it before it's read", data(r).notifications.some((n) => n.id === notifId));

  r = await call("dashboard_mark_notification_read", { id: notifId, read: true });
  check("marks a single notification read", data(r).read === true);

  r = await call("dashboard_create_notification", { kind: "scheduled_task", title: "مهمة تانية" });
  const secondNotifId = data(r).notification.id;
  r = await call("dashboard_mark_notification_read", { all: true });
  check("mark-all reports a count", typeof data(r).count === "number" && data(r).count >= 1, JSON.stringify(data(r)));
  r = await call("dashboard_list_notifications", { filter: "unread" });
  check("nothing left unread after mark-all", !data(r).notifications.some((n) => n.id === secondNotifId));

  r = await call("dashboard_mark_notification_sent", { id: notifId, status: "sent", messageTs: "1234.5678" });
  check("records slack delivery", data(r).slack.status === "sent" && data(r).slack.messageTs === "1234.5678", JSON.stringify(data(r).slack));

  r = await call("dashboard_notify_config");
  const defaultCfg = data(r);
  check("returns defaults when no patch given", typeof defaultCfg.dedupeMinutes === "number");
  r = await call("dashboard_notify_config", { patch: { dedupeMinutes: 0 } });
  check("applies a patch", data(r).dedupeMinutes === 0);

  r = await call("dashboard_prune_notifications");
  check("prune reports a numeric count", typeof data(r).removed === "number", JSON.stringify(data(r)));

  // ── Teardown ──────────────────────────────────────────────────────────────
  await client.close();
  await fs.rm(ROOT, { recursive: true, force: true }).catch(() => {});

  console.log(`\n${"─".repeat(50)}`);
  console.log(`   PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`${"─".repeat(50)}`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error(`\n💥 Test harness crashed: ${err.message}\n${err.stack}`);
  await fs.rm(ROOT, { recursive: true, force: true }).catch(() => {});
  process.exit(1);
});
