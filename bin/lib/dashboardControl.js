/**
 * CAIOS — منطق لوحة التحكم (مشترك بين HTTP server و MCP server)
 *
 * ─────────────────────────────────────────────────────────────
 * الملف ده كان جوّه `bin/dashboard-control.js` بس، وطلع منه لما
 * احتجنا نفس المنطق بالظبط من مكانين: السيرفر المحلي (HTTP، للواجهة
 * في المتصفح) وسيرفر MCP (لـ Claude نفسه). نفس نمط `bin/lib/*.js`
 * التاني — بيلمس `fs`/`child_process` فعلياً، مش نقي زي `shared/`،
 * بس **مبيعرفش** هو بيتنادى إزاي (HTTP ولا MCP) — القرار ده لحدود
 * الطبقة اللي فوقه.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { listWorkers, listWorkerDetails, addWorker, removeWorker } from "./workerRegistry.js";
import { notifyPublishRequest, notifyScheduledTaskRun } from "./notifications.js";

export { listWorkerDetails, addWorker, removeWorker };

// 🔴 العمال بقوا **ديناميك** — بيتقروا من `brain/workers.json` عن طريق
//    `workerRegistry.js`. الثابت ده اتساب كـ fallback بس لو السجل مش
//    موجود، وكل الاستخدامات الحقيقية بتنادي `currentWorkers(root)`.
export const WORKERS = ["cursor", "codex", "agy"];

/** أسماء العمال النشطين حسب السجل — المصدر الوحيد للحقيقة. */
export function currentWorkers(root) {
  try {
    return listWorkers(root);
  } catch {
    return WORKERS;
  }
}

// ─── أوامر مسموحة — whitelist ثابتة، مفيش تنفيذ حر لمدخل حر ────────────
export const ALLOWED_SCRIPTS = {
  mode: ["node", ["bin/mode.js", "--json"]],
  integration: ["npm", ["run", "integration"]],
  qa: ["npm", ["run", "qa"]],
  "context:write": ["npm", ["run", "context:write"]],
  "team:doctor": ["npm", ["run", "team:doctor"]],
};

export function paths(root) {
  return {
    context: path.join(root, "memory", "context.md"),
    tasks: path.join(root, "TASKS.md"),
    master: path.join(root, "brain", "MASTER.md"),
    workersDir: path.join(root, "brain", "workers"),
    projectsDir: path.join(root, "projects"),
  };
}

function safeRead(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

// على ويندوز، "npm" فعلياً "npm.cmd" (batch script) — execFile من غير
// shell مبيقدرش ينفّذه مباشرة (EINVAL/ENOENT صامت). "node" و "git" ملفات
// .exe حقيقية فبيشتغلوا عادي، فالمشكلة كانت مقتصرة على أزرار npm run
// (integration/qa/context:write/team:doctor) — "فحص الوضع" (node) كان
// الوحيد اللي شغال، وده بالظبط اللي لاحظه أبانوب.
const IS_WIN = process.platform === "win32";
function resolveCmd(cmd) {
  return IS_WIN && cmd === "npm" ? "npm.cmd" : cmd;
}

// سكربتاتنا (build-context.js, mode.js, qa.js...) بتلوّن الـ console.log
// بـ ANSI escape codes (\x1b[36m...) عشان تبان حلوة في التيرمنال. الداشبورد
// بيعرض نفس الـ stdout جوّه <pre> في المتصفح — واللي مش عارف يفهم ANSI
// بيعرضها كرموز مبهمة (ده بالظبط اللي أبانوب شافه). بنشيلها هنا مركزي
// عشان كل زرار (مش بس context:write) يطلع نضيف.
function stripAnsi(str) {
  return String(str ?? "").replace(/\x1b\[[0-9;]*m/g, "");
}

// مُصدَّرة عشان tokenBudget.js يقدر يشغّل `npm run context:write` بنفس
// طبقة التنفيذ (whitelist + resolveCmd الخاص بويندوز) من غير ما يكرر المنطق.
export function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const resolvedCmd = resolveCmd(cmd);
    // .cmd/.bat على ويندوز لازم shell:true — CreateProcess مش عارف
    // ينفذهم من غير cmd.exe (بيرمي "spawn EINVAL"). ده اللي كان
    // بيحصل بعد تصليح الاسم لـ npm.cmd لوحده من غير الخطوة دي.
    // shell محدود بس للحالة دي — مفيش أي مدخل حر واصل هنا أصلاً،
    // الأمر والـ args ثابتين من ALLOWED_SCRIPTS (whitelist).
    const useShell = IS_WIN && resolvedCmd.toLowerCase().endsWith(".cmd");
    execFile(resolvedCmd, args, { cwd, timeout: 60_000, maxBuffer: 5_000_000, shell: useShell }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err?.code ?? 0, stdout: stripAnsi(stdout), stderr: stripAnsi(stderr) });
    });
  });
}

export async function runAllowed(root, scriptKey) {
  const spec = ALLOWED_SCRIPTS[scriptKey];
  if (!spec) throw new Error("سكربت غير مسموح: " + scriptKey);
  const [cmd, args] = spec;
  return run(cmd, args, root);
}

export async function getStatus(root) {
  const P = paths(root);
  const contextRaw = safeRead(P.context) ?? "";
  const contextLines = contextRaw ? contextRaw.split("\n").length : 0;

  const gitStatus = await run("git", ["status", "--porcelain"], root);
  const gitBranch = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], root);
  const gitLines = gitStatus.stdout.split("\n").filter(Boolean);

  const modeResult = await run("node", ["bin/mode.js", "--json"], root);
  let mode = null;
  try {
    mode = JSON.parse(modeResult.stdout);
  } catch {
    mode = { mode: "unknown", reason: modeResult.stderr || modeResult.stdout };
  }

  const masterRaw = safeRead(P.master) ?? "";
  const execution = /- \*\*execution:\*\*\s*(.+)/.exec(masterRaw)?.[1]?.trim() ?? "—";
  const brainStatus = /- \*\*status:\*\*\s*`?([^`\n]+)`?/.exec(masterRaw)?.[1]?.trim() ?? "—";
  const summary = /- \*\*summary:\*\*\s*(.+)/.exec(masterRaw)?.[1]?.trim() ?? "—";

  const workers = currentWorkers(root).map((w) => {
    const raw = safeRead(path.join(P.workersDir, `${w}.task.md`)) ?? "";
    const status = /^status:\s*(.+)$/m.exec(raw)?.[1]?.trim() ?? "unknown";
    const goal = /^goal:\s*(.+)$/m.exec(raw)?.[1]?.trim() ?? "—";
    return { worker: w, status, goal };
  });

  let projects = [];
  try {
    projects = fs
      .readdirSync(P.projectsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    projects = [];
  }

  return {
    contextLines,
    contextOverLimit: contextLines > 300,
    git: { branch: gitBranch.stdout.trim(), changed: gitLines.length, files: gitLines.slice(0, 30) },
    mode,
    brain: { status: brainStatus, execution, summary, workers },
    projects,
  };
}

export function parseTasks(root) {
  const P = paths(root);
  const raw = safeRead(P.tasks);
  if (raw === null) return { raw: null, items: [] };
  const lines = raw.split("\n");
  const items = [];
  let section = "";
  lines.forEach((line, idx) => {
    const h = /^##\s+(.*)/.exec(line);
    if (h) section = h[1].trim();
    const m = /^(\s*)- \[( |x)\]\s*(.*)$/.exec(line);
    if (m) {
      items.push({ line: idx, checked: m[2] === "x", text: m[3], section });
    }
  });
  return { raw, items };
}

export function toggleTask(root, lineNo) {
  const P = paths(root);
  const raw = safeRead(P.tasks);
  if (raw === null) throw new Error("TASKS.md مش موجود");
  const lines = raw.split("\n");
  const target = lines[lineNo];
  if (target === undefined) throw new Error("سطر غير موجود");
  if (/- \[ \]/.test(target)) {
    lines[lineNo] = target.replace("- [ ]", "- [x]");
  } else if (/- \[x\]/.test(target)) {
    lines[lineNo] = target.replace("- [x]", "- [ ]");
  } else {
    throw new Error("السطر ده مش بند تودو");
  }
  fs.writeFileSync(P.tasks, lines.join("\n"), "utf8");
  return true;
}

export function setExecution(root, execution) {
  const allowed = ["—", "idle", "claude-solo", "team-partial", "team"];
  if (!allowed.includes(execution)) throw new Error("execution غير معروف: " + execution);
  const P = paths(root);
  let raw = safeRead(P.master);
  if (raw === null) throw new Error("MASTER.md مش موجود");
  raw = raw.replace(/(- \*\*execution:\*\*\s*).+/, `$1${execution}`);
  raw = raw.replace(/(- \*\*status:\*\*\s*)`[^`]*`/, `$1\`${execution === "—" ? "idle" : "active"}\``);
  raw = raw.replace(/(- \*\*updated:\*\*\s*).+/, `$1${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
  fs.writeFileSync(P.master, raw, "utf8");
  return true;
}

export function setWorkerStatus(root, worker, status) {
  if (!currentWorkers(root).includes(worker)) throw new Error("عامل غير معروف: " + worker);
  const allowed = ["idle", "assigned", "done", "cancelled"];
  if (!allowed.includes(status)) throw new Error("status غير معروف: " + status);

  const P = paths(root);
  const taskPath = path.join(P.workersDir, `${worker}.task.md`);
  let raw = safeRead(taskPath);
  if (raw === null) throw new Error(`${worker}.task.md مش موجود`);
  raw = raw.replace(/^status:\s*.+$/m, `status: ${status}`);
  fs.writeFileSync(taskPath, raw, "utf8");

  // مرآة في MASTER.md — جدول توزيع الأدوار + active_workers[]
  let master = safeRead(P.master) ?? "";
  const rowRe = new RegExp(`(\\|\\s*${worker}\\s*\\|[^|]*\\|)[^|]+(\\|)`);
  if (rowRe.test(master)) {
    master = master.replace(rowRe, `$1 ${status} $2`);
  }
  const activeMatch = /- \*\*active_workers:\*\*\s*\[(.*)\]/.exec(master);
  if (activeMatch) {
    const current = activeMatch[1]
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""))
      .filter(Boolean);
    const set = new Set(current);
    if (status === "assigned") set.add(worker);
    else set.delete(worker);
    const next = [...set].map((w) => `"${w}"`).join(", ");
    master = master.replace(/- \*\*active_workers:\*\*\s*\[.*\]/, `- **active_workers:** [${next}]`);
  }
  fs.writeFileSync(P.master, master, "utf8");
  return true;
}

export async function newProject(root, name, kind) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("اسم البروجيكت مطلوب");
  return run("node", ["bin/new-project.js", cleanName, "--kind", String(kind || "general"), "--write"], root);
}

// ─── MCP servers — مرجع اللي مسجّل، للعرض بس ────────────────────────────

/**
 * بيقرا `config/claude_desktop_config.json` (ملف مرجعي جوّه الريبو،
 * مش الملف الحي على الجهاز — ده عمداً، الملف ده مفيهوش توكنز حقيقية
 * أبداً بعكس `claude_desktop_config.MERGED.json` اللي متجاهلة من git).
 */
export function getMcpServers(root) {
  const raw = safeRead(path.join(root, "config", "claude_desktop_config.json"));
  if (raw === null) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const servers = parsed.mcpServers ?? {};
  return Object.entries(servers).map(([name, cfg]) => ({
    name,
    command: cfg.command,
    entry: (cfg.args ?? []).join(" "),
    env: Object.keys(cfg.env ?? {}),
  }));
}

// ─── إحصائيات الـ vault ──────────────────────────────────────────────────

function countFiles(dir, ext) {
  let count = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) count += countFiles(full, ext);
    else if (!ext || e.name.endsWith(ext)) count += 1;
  }
  return count;
}

export function getVaultStats(root) {
  const vault = path.join(root, "vault");
  return {
    notes: countFiles(vault, ".md"),
    sessionsLearned: countFiles(path.join(vault, "memory", "sessions"), ".md"),
    sessionsRoot: countFiles(path.join(root, "sessions"), ".md"),
    projects: (() => {
      try {
        return fs.readdirSync(path.join(root, "projects"), { withFileTypes: true }).filter((d) => d.isDirectory()).length;
      } catch {
        return 0;
      }
    })(),
  };
}

// ─── git — تفاصيل + commit (whitelist أفعال، مفيش push) ────────────────

export async function getGitDetail(root) {
  const status = await run("git", ["status", "--porcelain"], root);
  const branch = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], root);
  const log = await run("git", ["log", "--oneline", "-8"], root);
  const files = status.stdout.split("\n").filter(Boolean);
  return {
    branch: branch.stdout.trim(),
    changed: files.length,
    files,
    recentCommits: log.stdout.split("\n").filter(Boolean),
  };
}

/**
 * `git add -A` + `git commit -m <message>` — مفيش push، مفيش force،
 * ومفيش تنفيذ حر: الرسالة بتتبعت كـ argument منفصل لـ execFile
 * (مش سطر shell) فمفيش مجال لحقن أوامر منها.
 */
export async function gitCommitAll(root, message) {
  const clean = String(message || "").trim();
  if (!clean) throw new Error("رسالة الـ commit مطلوبة");
  if (clean.length > 500) throw new Error("رسالة طويلة أوي (حد 500 حرف)");
  const add = await run("git", ["add", "-A"], root);
  if (!add.ok) throw new Error("git add فشل: " + add.stderr);
  const commit = await run("git", ["commit", "-m", clean], root);
  return commit;
}

// ─── TASKS.md — إضافة بند جديد ──────────────────────────────────────────

// ─── SocialBu — لقطة حية (مش نداء مباشر) ────────────────────────────────
//
// السكربت ده Node عادي — معندوش مفتاح SocialBu، Claude بس هو اللي متوصّل
// بيه كـ MCP connector. فالمسار هنا زي `bin/build-dashboard.js` بالظبط:
// Claude بينادي SocialBu، بيكتب لقطة خام في الملف ده، والداشبورد بتعرضها.
// مفيش "نداء حي" من زرار — التحديث بيحصل لما تطلب من Claude يحدّثها.

export function getSocialSnapshot(root) {
  const raw = safeRead(path.join(root, "vault", "social", "socialbu-snapshot.json"));
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function addTask(root, section, text) {
  const clean = String(text || "").trim();
  if (!clean) throw new Error("نص البند مطلوب");
  const P = paths(root);
  const raw = safeRead(P.tasks);
  if (raw === null) throw new Error("TASKS.md مش موجود");
  const lines = raw.split("\n");
  const idx = lines.findIndex((l) => /^##\s+/.test(l) && l.includes(section));
  if (idx === -1) throw new Error("القسم ده مش موجود: " + section);
  // ندخل البند مباشرة بعد سطر العنوان (+ سطر فاضي لو مش موجود)
  let insertAt = idx + 1;
  if (lines[insertAt] !== undefined && lines[insertAt].trim() !== "") {
    lines.splice(insertAt, 0, "");
    insertAt += 1;
  }
  lines.splice(insertAt, 0, `- [ ] ${clean}`);
  fs.writeFileSync(P.tasks, lines.join("\n"), "utf8");
  return true;
}

// ─── SocialBu — طلبات النشر (approval workflow) ─────────────────────────
//
// القاعدة الأساسية في CLAUDE.md: مفيش نشر من غير موافقة صريحة. القناة
// الأصلية كانت "اعرض في الشات واستنى موافق". القناة دي بتضيف بديل: Claude
// بيكتب طلب كامل التفاصيل هنا (pending)، أبانوب بيوافق/يرفض من الداشبورد،
// وClaude بيتأكد من status="approved" ويفعلي ينشر (عبر SocialBu الحقيقي)
// أول ما يتكلموا تاني — وبعدين يعلّم الطلب "published" أو "failed" هنا.
//
// كل طلب = ملف JSON واحد في vault/social/requests/<id>.json. الحالات
// الممكنة: pending → approved|rejected → (لو approved) published|failed.

export const PUBLISH_REQUEST_STATUSES = ["pending", "approved", "rejected", "published", "failed"];

function requestsDir(root) {
  return path.join(root, "vault", "social", "requests");
}

export function listPublishRequests(root) {
  const dir = requestsDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const raw = safeRead(path.join(dir, f));
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}

export function getPublishRequest(root, id) {
  const raw = safeRead(path.join(requestsDir(root), `${id}.json`));
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// بيستخدمها Claude (عبر MCP tool) لما يبني طلب نشر كامل التفاصيل.
// مفيش نشر فعلي هنا — الملف ده بس بيكتب "طلب"، والنشر الحقيقي بيحصل
// لما Claude يشوف status="approved" في سيشن تانية وينادي SocialBu بنفسه.
export function createPublishRequest(root, data) {
  const text = String(data?.text || "").trim();
  if (!text) throw new Error("نص المنشور مطلوب");
  const platform = String(data?.platform || "").trim();
  if (!platform) throw new Error("المنصة مطلوبة");

  const dir = requestsDir(root);
  fs.mkdirSync(dir, { recursive: true });

  const id =
    data?.id ||
    `pr_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}_${Math.random().toString(36).slice(2, 7)}`;

  const record = {
    id,
    createdAt: new Date().toISOString(),
    createdBy: data?.createdBy || "claude",
    platform,
    accountId: data?.accountId ?? null,
    text,
    charCount: text.length,
    charLimit: data?.charLimit ?? null,
    media: Array.isArray(data?.media) ? data.media : [],
    scheduledFor: data?.scheduledFor || null,
    notes: data?.notes || "",
    status: "pending",
    approvedAt: null,
    rejectedAt: null,
    publishedAt: null,
    socialbuPostId: null,
    publishError: null,
  };

  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(record, null, 2), "utf8");

  // 🔔 الإشعار **جانبي** — لو وقع، الطلب نفسه اتكتب وده اللي يهم.
  // من غير الـ try ده، باگ في طبقة الإشعارات بيمنع طلب نشر أصلاً.
  try {
    notifyPublishRequest(root, record);
  } catch {
    /* الإشعار مش شرط لنجاح الطلب */
  }

  return record;
}

// بيستخدمها كل من: زرار "موافقة/رفض" في الداشبورد (approved/rejected)،
// وClaude بعد النشر الفعلي (published/failed مع socialbuPostId أو
// publishError). أي status مش في PUBLISH_REQUEST_STATUSES بيترفض.
export function setPublishRequestStatus(root, id, status, extra = {}) {
  if (!PUBLISH_REQUEST_STATUSES.includes(status)) {
    throw new Error("حالة غير معروفة: " + status);
  }
  const record = getPublishRequest(root, id);
  if (!record) throw new Error("طلب نشر غير موجود: " + id);

  record.status = status;
  if (status === "approved") record.approvedAt = new Date().toISOString();
  if (status === "rejected") record.rejectedAt = new Date().toISOString();
  if (status === "published") record.publishedAt = new Date().toISOString();
  if (extra && typeof extra === "object") Object.assign(record, extra);

  fs.writeFileSync(path.join(requestsDir(root), `${id}.json`), JSON.stringify(record, null, 2), "utf8");
  return record;
}

// ─── Connectors — تحكم محلي (تفعيل/تعطيل + تفاصيل + ملاحظات/تاجز) ──────
//
// فيه مصدرين مختلفين للـ connectors، ومحدش منهم عنده API يتقرا من كود
// عادي جوّه الـ sandbox:
//
//   1. "mcp" — سيرفرات مسجّلة في `config/claude_desktop_config.json`
//      (obsidian, youtube, search, dashboard...) — دي بنقراها فعلياً
//      (getMcpServers) وبنضيف عليها طبقة overrides محلية بس.
//   2. "app" — connectors حساب Cowork/claude.ai نفسه (Adobe, Airtable,
//      Figma, Gmail, Google Drive/Calendar, Notion, Slack, GitHub...) —
//      دي بتتدار من شاشة Settings → Connectors جوّه التطبيق مباشرة،
//      **مفيش ملف أو API محلي يعرضها**. بنسجّلها هنا يدوي (بتتضاف من
//      الداشبورد بالاسم) عشان يبقى عندنا مكان واحد نلاحظ فيه ونصنّفها
//      ونربطها بمهام مجدولة — مش عشان نتحكم فيها فعليًا.
//
// في الحالتين: `enabled: false` هنا **تسجيل نية بس**. تفعيل/تعطيل حقيقي
// لـ connector من نوع "app" بيحصل من نفس شاشة Settings → Connectors في
// Cowork، مش من هنا.

// تعريف/لازمة/طريقة شغل كل connector معروف — بيتعرض في تلميح "؟" جنب
// كل كارت في الداشبورد. الأسماء لازم تطابق بالظبط اسم الـ connector
// (مفتاح obsidian/youtube/... من config file، أو الاسم اللي اتكتب يدوي
// لـ connector نوع app زي "Figma"/"Gmail").
//
// كل تعريف بلغتين — الداشبورد بيدعم عربي/إنجليزي، والواجهة بتختار
// حسب اللغة النشطة. القيمة `{ ar: {what,why,how}, en: {...} }`.
export const CONNECTOR_INFO = {
  // ── mcp — سيرفرات محلية (config/claude_desktop_config.json) ──────────
  obsidian: {
    ar: {
      what: "سيرفر MCP بيوصّل Claude بمخزن الملاحظات (Obsidian vault) في vault/.",
      why: "عشان Claude يقرا/يكتب/يربط notes، يدور في الـ graph، ويجيب backlinks من غير ما يفتح الملفات يدوي.",
      how: "عملية Node محلية بتتفعّل تلقائي مع أول أداة تتنادى منه، وبتقرا مسار الـ vault من متغيّر البيئة VAULT_PATH.",
    },
    en: {
      what: "An MCP server connecting Claude to the Obsidian note vault under vault/.",
      why: "So Claude can read, write and link notes, traverse the graph, and pull backlinks without opening files manually.",
      how: "A local Node process that starts on first tool call and reads the vault path from the VAULT_PATH environment variable.",
    },
  },
  youtube: {
    ar: {
      what: "سيرفر MCP لتحليل فيديوهات يوتيوب — ترانسكريبت، فصول، بحث جوّه محتوى الفيديو.",
      why: "تلخيص فيديو أو الدور جوّه محتواه من غير ما تتفرج عليه كامل.",
      how: "بيجيب الترانسكريبت والميتاداتا من يوتيوب، وممكن يكتب note بالتلخيص في مجلد داخل الـ vault.",
    },
    en: {
      what: "An MCP server for analyzing YouTube videos — transcripts, chapters, and search inside video content.",
      why: "Summarize a video or find something inside it without watching the whole thing.",
      how: "Pulls the transcript and metadata from YouTube, and can write a summary note into a folder in the vault.",
    },
  },
  search: {
    ar: {
      what: "سيرفر بحث ويب بيغطي 3 محركات بحث.",
      why: "أي سؤال عن حاجة حديثة أو مش موجودة في معرفة Claude المدرَّبة.",
      how: "بينادي محركات البحث ويرجّع نتائج، وممكن يحفظها كـ note لو طلبت.",
    },
    en: {
      what: "A web search server covering three search engines.",
      why: "Any question about something recent or outside Claude's trained knowledge.",
      how: "Calls the search engines and returns results, and can save them as a note on request.",
    },
  },
  research: {
    ar: {
      what: "workflow بحث كامل — من سؤال لحد تقرير جاهز.",
      why: "أبحاث أعمق من بحث بسيط، بتجمع مصادر متعددة وتلخّصها في مكان واحد.",
      how: "بيسلسل خطوات بحث ثم تلخيص، وبيحفظ التقرير النهائي كملف note.",
    },
    en: {
      what: "A full research workflow — from a question to a finished report.",
      why: "Deeper work than a single search: it gathers multiple sources and consolidates them in one place.",
      how: "Chains search then summarization steps, and saves the final report as a note file.",
    },
  },
  instagram: {
    ar: {
      what: "سيرفر محلي لملاحظات إنستجرام — نطاقه اتقلّص لأدوات الـ vault بس.",
      why: "تدوين ملاحظات/تحليل عن بوستات إنستجرام كـ notes قابلة للربط.",
      how: "النشر الفعلي بقى بيمر بـ SocialBu مش من هنا — ده بس لكتابة الملاحظات في الـ vault.",
    },
    en: {
      what: "A local server for Instagram notes — its scope was narrowed to vault tools only.",
      why: "Recording notes and analysis about Instagram posts as linkable notes.",
      how: "Actual publishing now goes through SocialBu, not here — this only writes notes into the vault.",
    },
  },
  linkedin: {
    ar: {
      what: "زي instagram بالظبط بس للينكدإن — نطاقه اتقلّص لأدوات الـ vault.",
      why: "تدوين ملاحظات عن بوستات أو بروفايلات لينكدإن.",
      how: "بيكتب notes في الـ vault، والنشر الفعلي بيحصل عبر SocialBu.",
    },
    en: {
      what: "Exactly like the Instagram one but for LinkedIn — scope narrowed to vault tools.",
      why: "Recording notes about LinkedIn posts or profiles.",
      how: "Writes notes into the vault; actual publishing happens through SocialBu.",
    },
  },
  "caios-dashboard": {
    ar: {
      what: "نفس منطق لوحة التحكم دي بالظبط، بس متاح لـ Claude نفسه كأدوات MCP.",
      why: "عشان Claude يقرا حالة البنية التحتية ويعدّل TASKS.md/Brain/git من جوّه المحادثة مباشرة، من غير ما يعدّي عبر المتصفح.",
      how: "بيقرا مسار المشروع من CAIOS_ROOT، وبيستخدم نفس bin/lib/dashboardControl.js اللي السيرفر ده وده مبنيين عليه.",
    },
    en: {
      what: "Exactly the same logic as this dashboard, exposed to Claude itself as MCP tools.",
      why: "So Claude can read infrastructure state and edit TASKS.md, Brain and git from inside the conversation, without going through the browser.",
      how: "Reads the project path from CAIOS_ROOT and uses the same bin/lib/dashboardControl.js that this server is built on.",
    },
  },
  // ── app — connectors حساب Cowork (Settings → Connectors) ─────────────
  "Adobe for creativity": {
    ar: {
      what: "تكامل مع أدوات أدوبي (زي Photoshop/Express عبر Creative Cloud).",
      why: "توليد أو تعديل تصاميم وصور من جوّه المحادثة من غير ما تفتح البرنامج.",
      how: "Claude بينادي أدوات أدوبي عبر حسابك المتصل، والنتيجة بترجع كملف أو معاينة.",
    },
    en: {
      what: "Integration with Adobe tools (such as Photoshop/Express via Creative Cloud).",
      why: "Generate or edit designs and images from inside the conversation without opening the app.",
      how: "Claude calls Adobe tools through your connected account, and the result comes back as a file or preview.",
    },
  },
  Airtable: {
    ar: {
      what: "قواعد بيانات/جداول Airtable بتاعتك.",
      why: "قراءة وتعديل سجلات، بناء جداول، وأتمتة عمليات على بيانات منظمة.",
      how: "Claude بيستخدم Airtable API المتصل بحسابك عشان يقرا ويكتب بيانات مباشرة.",
    },
    en: {
      what: "Your Airtable databases and tables.",
      why: "Read and edit records, build tables, and automate operations on structured data.",
      how: "Claude uses the Airtable API connected to your account to read and write data directly.",
    },
  },
  "Anthropic Economic Index": {
    ar: {
      what: "بيانات عامة من Anthropic عن إزاي الناس بتستخدم Claude فعليًا حول العالم.",
      why: "أسئلة عن أنماط استخدام الذكاء الاصطناعي — مش أداء وظيفي أو تهديد وظائف.",
      how: "بيرجّع إحصائيات جاهزة (مش بيانات خام) عن الاستخدام حسب الدولة أو المهنة.",
    },
    en: {
      what: "A public Anthropic dataset on how people actually use Claude around the world.",
      why: "Questions about AI usage patterns — not job performance or job risk.",
      how: "Returns prepared statistics (not raw data) on usage by country or occupation category.",
    },
  },
  "AWS Marketplace": {
    ar: {
      what: "تكامل مع أمازون AWS Marketplace.",
      why: "البحث عن حلول/منتجات جاهزة على AWS تناسب مشروع معيّن.",
      how: "بيدور في الماركت بليس ويرجّع اقتراحات حلول متوافقة مع احتياجك.",
    },
    en: {
      what: "Integration with the Amazon AWS Marketplace.",
      why: "Finding ready-made AWS solutions and products that fit a given project.",
      how: "Searches the marketplace and returns solution suggestions matching your requirements.",
    },
  },
  Canva: {
    ar: {
      what: "أداة تصميم جرافيك سريعة (بوستات، عروض، لوجوهات).",
      why: "تصميم محتوى بصري بسرعة من غير خبرة تصميم.",
      how: "Claude بيستخدم قوالب Canva وبيولّد تصميم جاهز تقدر تعدّله بنفسك بعدها.",
    },
    en: {
      what: "A fast graphic design tool (posts, presentations, logos).",
      why: "Producing visual content quickly without design experience.",
      how: "Claude uses Canva templates and generates a ready design you can then edit yourself.",
    },
  },
  "Cloudflare Developer Platform": {
    ar: {
      what: "منصة Cloudflare للمطورين (Workers, D1, R2, KV...).",
      why: "نشر كود أو إدارة قواعد بيانات/تخزين سحابي لمشاريع برمجية.",
      how: "Claude بينادي Cloudflare API عشان يدير الموارد دي مباشرة من المحادثة.",
    },
    en: {
      what: "The Cloudflare developer platform (Workers, D1, R2, KV and more).",
      why: "Deploying code or managing cloud databases and storage for software projects.",
      how: "Claude calls the Cloudflare API to manage these resources directly from the conversation.",
    },
  },
  Figma: {
    ar: {
      what: "أداة تصميم UI/UX الأشهر.",
      why: "قراءة تصميم موجود، توليد تصميم جديد، أو تحويل تصميم لكود.",
      how: "Claude بيقرا ويكتب ملفات Figma عبر API متصل بحسابك.",
    },
    en: {
      what: "The most widely used UI/UX design tool.",
      why: "Reading an existing design, generating a new one, or turning a design into code.",
      how: "Claude reads and writes Figma files through an API connected to your account.",
    },
  },
  Gamma: {
    ar: {
      what: "أداة توليد عروض تقديمية ومستندات بالذكاء الاصطناعي.",
      why: "عمل presentation احترافي بسرعة من نص أو فكرة.",
      how: "بتاخد المحتوى وتولّد عرض جاهز تقدر تصدّره أو تعدّله.",
    },
    en: {
      what: "An AI tool that generates presentations and documents.",
      why: "Producing a polished presentation quickly from text or an idea.",
      how: "Takes your content and generates a finished deck you can export or edit.",
    },
  },
  "GitHub Integration": {
    ar: {
      what: "تكامل مع مستودعات GitHub بتاعتك.",
      why: "مراجعة كود، فتح وقراءة Pull Requests وIssues، إدارة مستودعات من جوّه المحادثة.",
      how: "Claude بيستخدم GitHub API المتصل بحسابك.",
    },
    en: {
      what: "Integration with your GitHub repositories.",
      why: "Reviewing code, opening and reading pull requests and issues, managing repos from the conversation.",
      how: "Claude uses the GitHub API connected to your account.",
    },
  },
  Gmail: {
    ar: {
      what: "بريدك الإلكتروني على Gmail.",
      why: "قراءة/تلخيص/فرز الإيميلات، وعمل مسودات (draft) — مش إرسال فعلي.",
      how: "بيتصل بحسابك عبر Gmail API؛ الإرسال الفعلي مقفول، الـ draft بس هو المتاح.",
    },
    en: {
      what: "Your Gmail inbox.",
      why: "Reading, summarizing and triaging email, and creating drafts — not actually sending.",
      how: "Connects to your account via the Gmail API; sending is disabled, drafting is what's available.",
    },
  },
  "Google Calendar": {
    ar: {
      what: "تقويم جوجل بتاعك.",
      why: "جدولة ومراجعة مواعيد، واقتراح أوقات اجتماعات.",
      how: "Claude بيقرا ويكتب أحداث على التقويم عبر API متصل بحسابك.",
    },
    en: {
      what: "Your Google Calendar.",
      why: "Scheduling and reviewing appointments, and suggesting meeting times.",
      how: "Claude reads and writes calendar events through an API connected to your account.",
    },
  },
  "Google Drive": {
    ar: {
      what: "تخزين جوجل درايف بتاعك.",
      why: "قراءة أو البحث في ملفاتك المخزّنة هناك.",
      how: "Claude بيوصل لملفاتك عبر Drive API بنفس صلاحيات حسابك.",
    },
    en: {
      what: "Your Google Drive storage.",
      why: "Reading or searching the files you keep there.",
      how: "Claude reaches your files through the Drive API with the same permissions as your account.",
    },
  },
  Granola: {
    ar: {
      what: "أداة تسجيل وتلخيص اجتماعات (meeting notes).",
      why: "استرجاع ملخصات أو ترانسكريبت اجتماعات سابقة.",
      how: "بيقرا الاجتماعات المسجّلة في حسابك ويرجّع تفاصيلها.",
    },
    en: {
      what: "A meeting recording and summarization tool.",
      why: "Retrieving summaries or transcripts of past meetings.",
      how: "Reads the meetings recorded in your account and returns their details.",
    },
  },
  Notion: {
    ar: {
      what: "مساحة العمل والملاحظات بتاعتك على Notion.",
      why: "قراءة أو تعديل صفحات وقواعد بيانات Notion من جوّه المحادثة.",
      how: "Claude بيستخدم Notion API المتصل بحسابك.",
    },
    en: {
      what: "Your Notion workspace and notes.",
      why: "Reading or editing Notion pages and databases from inside the conversation.",
      how: "Claude uses the Notion API connected to your account.",
    },
  },
  Slack: {
    ar: {
      what: "مساحة العمل بتاعتك على Slack.",
      why: "قراءة/بحث/إرسال رسايل في قنوات سلاك.",
      how: "Claude بيستخدم Slack API المتصل بحسابك — الإرسال الفعلي بيحصل بس لو طلبت صراحة.",
    },
    en: {
      what: "Your Slack workspace.",
      why: "Reading, searching and sending messages in Slack channels.",
      how: "Claude uses the Slack API connected to your account — actual sending happens only if you explicitly ask.",
    },
  },
};

function getConnectorAbout(name) {
  return CONNECTOR_INFO[name] || null;
}

function connectorsStorePath(root) {
  return path.join(root, "vault", "automation", "connectors.json");
}

function readConnectorsStore(root) {
  const raw = safeRead(connectorsStorePath(root));
  if (raw === null) return { overrides: {}, manual: {} };
  try {
    const parsed = JSON.parse(raw);
    // توافق رجعي: نسخة قديمة كانت بتكتب overrides على مستوى الجذر مباشرة
    if (parsed && (parsed.overrides || parsed.manual)) {
      return { overrides: parsed.overrides ?? {}, manual: parsed.manual ?? {} };
    }
    return { overrides: parsed ?? {}, manual: {} };
  } catch {
    return { overrides: {}, manual: {} };
  }
}

function writeConnectorsStore(root, store) {
  const p = connectorsStorePath(root);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(store, null, 2), "utf8");
}

export function getConnectors(root) {
  const store = readConnectorsStore(root);

  const mcpConnectors = getMcpServers(root).map((s) => {
    const o = store.overrides[s.name] ?? {};
    return {
      name: s.name,
      source: "mcp",
      command: s.command,
      entry: s.entry,
      env: s.env,
      enabled: o.enabled !== false, // افتراضي: مفعّل لحد ما يتعطّل صراحة
      notes: o.notes || "",
      tags: Array.isArray(o.tags) ? o.tags : [],
      category: o.category || "",
      updatedAt: o.updatedAt || null,
      about: getConnectorAbout(s.name),
    };
  });

  const appConnectors = Object.entries(store.manual).map(([name, o]) => ({
    name,
    source: "app",
    command: null,
    entry: "Cowork Connector (Settings → Connectors)",
    env: [],
    enabled: o.enabled !== false,
    notes: o.notes || "",
    tags: Array.isArray(o.tags) ? o.tags : [],
    category: o.category || "",
    updatedAt: o.updatedAt || null,
    about: getConnectorAbout(name),
  }));

  return [...mcpConnectors, ...appConnectors];
}

// تحديث connector من نوع "mcp" (موجود فعلاً في config/claude_desktop_config.json)
export function setConnectorOverride(root, name, patch = {}) {
  const servers = getMcpServers(root);
  if (!servers.some((s) => s.name === name)) {
    throw new Error("connector غير معروف في config/claude_desktop_config.json: " + name);
  }
  const store = readConnectorsStore(root);
  const current = store.overrides[name] ?? {};
  const next = { ...current };
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  if (typeof patch.notes === "string") next.notes = patch.notes;
  if (Array.isArray(patch.tags)) next.tags = patch.tags.map((t) => String(t).trim()).filter(Boolean);
  if (typeof patch.category === "string") next.category = patch.category;
  next.updatedAt = new Date().toISOString();
  store.overrides[name] = next;
  writeConnectorsStore(root, store);
  return { name, source: "mcp", ...next };
}

// إضافة/تحديث connector من نوع "app" — Cowork connector متسجّل يدوي هنا
// (اسمه زي ما ظاهر في Settings → Connectors)، مش من config file.
export function upsertManualConnector(root, name, patch = {}) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("اسم الـ connector مطلوب");
  const store = readConnectorsStore(root);
  const current = store.manual[clean] ?? { enabled: true, notes: "", tags: [], category: "", addedAt: new Date().toISOString() };
  const next = { ...current };
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  if (typeof patch.notes === "string") next.notes = patch.notes;
  if (Array.isArray(patch.tags)) next.tags = patch.tags.map((t) => String(t).trim()).filter(Boolean);
  if (typeof patch.category === "string") next.category = patch.category;
  next.updatedAt = new Date().toISOString();
  store.manual[clean] = next;
  writeConnectorsStore(root, store);
  return { name: clean, source: "app", ...next };
}

export function deleteManualConnector(root, name) {
  const store = readConnectorsStore(root);
  if (!store.manual[name]) throw new Error("connector (app) غير موجود: " + name);
  delete store.manual[name];
  writeConnectorsStore(root, store);
  return true;
}

// ─── Scheduled Tasks — طلبات ربط بجدولة Claude الحقيقية ─────────────────
//
// نفس نمط طلبات النشر بالظبط: السيرفر المحلي ده معندوش وصول لأدوات
// Claude/Cowork (mcp__scheduled-tasks__*) — مفيش تنفيذ أو جدولة فعلية
// من جوّه Node. فالمسار:
//
//   1) أبانوب يعرّف المهمة من الداشبورد (اسم، وصف/prompt، جدولة نصية،
//      أي connectors المهمة محتاجة تستخدمهم) → بتتكتب status="pending"
//   2) Claude — أول ما يتكلم أي سيشن جديدة عن automation/scheduled tasks —
//      بينادي dashboard_list_scheduled_tasks، يلاقي pending، يتأكد إن
//      الـ connectors المطلوبة متاحة ومفعّلة (dashboard_get_connectors)،
//      وبعدين بينادي mcp__scheduled-tasks__create_scheduled_task فعليًا
//   3) Claude بينادي dashboard_link_scheduled_task بالـ id الحقيقي اللي
//      رجع من الأداة الحقيقية → status يبقى "linked"
//   4) وقف/إلغاء: Claude بيستخدم mcp__scheduled-tasks__update/delete
//      الحقيقي، وبعدين dashboard_set_scheduled_task_status هنا عشان
//      الداشبورد يفضل متزامن مع الواقع.

export const SCHEDULED_TASK_STATUSES = ["pending", "linked", "paused", "cancelled", "failed"];

function scheduledTasksDir(root) {
  return path.join(root, "vault", "automation", "scheduled-tasks");
}

export function listScheduledTasks(root) {
  const dir = scheduledTasksDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const raw = safeRead(path.join(dir, f));
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}

export function getScheduledTask(root, id) {
  const raw = safeRead(path.join(scheduledTasksDir(root), `${id}.json`));
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createScheduledTaskRequest(root, data) {
  const name = String(data?.name || "").trim();
  if (!name) throw new Error("اسم المهمة مطلوب");
  const description = String(data?.description || "").trim();
  if (!description) throw new Error("وصف المهمة (اللي المفروض Claude ينفّذه) مطلوب");
  const schedule = String(data?.schedule || "").trim();
  if (!schedule) throw new Error("الجدولة مطلوبة (مثال: كل يوم 8 الصبح، أو cron expression)");

  const connectors = Array.isArray(data?.connectors) ? data.connectors.map((c) => String(c).trim()).filter(Boolean) : [];

  const dir = scheduledTasksDir(root);
  fs.mkdirSync(dir, { recursive: true });

  const id =
    data?.id ||
    `st_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}_${Math.random().toString(36).slice(2, 7)}`;

  const record = {
    id,
    createdAt: new Date().toISOString(),
    createdBy: data?.createdBy || "abanob",
    name,
    description,
    schedule,
    connectors,
    status: "pending",
    linkedTaskId: null,
    linkedAt: null,
    lastStatusNote: "",
  };

  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(record, null, 2), "utf8");
  return record;
}

// بيستخدمها Claude (عبر MCP) لما يربط الطلب بالمهمة الحقيقية اللي أنشأها
// بـ mcp__scheduled-tasks__create_scheduled_task.
export function linkScheduledTask(root, id, linkedTaskId, note = "") {
  const clean = String(linkedTaskId || "").trim();
  if (!clean) throw new Error("linkedTaskId مطلوب");
  return setScheduledTaskStatus(root, id, "linked", { linkedTaskId: clean, linkedAt: new Date().toISOString(), lastStatusNote: note });
}

// بيستخدمها زرار الداشبورد (pending/paused/cancelled بس — تنظيمي محلي)
// وClaude (linked/paused/cancelled/failed بعد ما يتأكد أو يعدّل الحقيقي).
export function setScheduledTaskStatus(root, id, status, extra = {}) {
  if (!SCHEDULED_TASK_STATUSES.includes(status)) {
    throw new Error("حالة غير معروفة: " + status);
  }
  const record = getScheduledTask(root, id);
  if (!record) throw new Error("مهمة مجدولة غير موجودة: " + id);

  record.status = status;
  if (extra && typeof extra === "object") Object.assign(record, extra);

  fs.writeFileSync(path.join(scheduledTasksDir(root), `${id}.json`), JSON.stringify(record, null, 2), "utf8");
  return record;
}

// بيناديها Claude بعد ما مهمة مجدولة تشتغل فعلاً — دي **مش** تغيير
// حالة (المهمة بتفضل linked)، دي تسجيل نتيجة تشغيلة + إشعار.
//
// ⚠️ الفرق مهم: `status="failed"` معناها «الربط بالجدولة الحقيقية
// فشل»، أما `ok:false` هنا معناها «الربط سليم والمهمة اشتغلت ووقعت».
// خلطهم كان هيخلي مهمة بتفشل كل يوم تبان كأنها مش متربطة.
export function reportScheduledTaskRun(root, id, { ok = true, summary = "" } = {}) {
  const record = getScheduledTask(root, id);
  if (!record) throw new Error("مهمة مجدولة غير موجودة: " + id);

  const run = { at: new Date().toISOString(), ok: !!ok, summary: String(summary || "") };
  record.lastRun = run;
  record.runs = [run, ...(Array.isArray(record.runs) ? record.runs : [])].slice(0, 10);
  if (!ok) record.lastStatusNote = run.summary || "التشغيلة الأخيرة فشلت";

  fs.writeFileSync(path.join(scheduledTasksDir(root), `${id}.json`), JSON.stringify(record, null, 2), "utf8");

  let notification = null;
  try {
    notification = notifyScheduledTaskRun(root, record, { ok, summary }).notification;
  } catch {
    /* الإشعار مش شرط لتسجيل النتيجة */
  }
  return { task: record, notification };
}
