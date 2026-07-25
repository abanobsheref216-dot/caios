#!/usr/bin/env node
/**
 * CAIOS — لوحة التحكم (Control Dashboard)
 *
 *   npm run dashboard:control
 *   افتح: http://localhost:4590
 *
 * ─────────────────────────────────────────────────────────────
 * سيرفر Node محلي، بدون تبعيات خارجية (http built-in بس). بيوريك
 * حالة البنية التحتية الحقيقية وبيسمح بتنفيذ إجراءات عليها مباشرة.
 *
 * 🔴 القاعدة الأمنية الوحيدة اللي الملف ده مبني عليها: **مفيش تنفيذ
 * حر لمدخل المستخدم**. كل أمر ممكن يتشغّل موجود في `ALLOWED_SCRIPTS`
 * كسلسلة ثابتة — الواجهة بتبعت *مفتاح* (زي "mode")، والسيرفر هو اللي
 * بيقرر الأمر الفعلي. مفيش `exec(userInput)` في أي مكان في الملف ده.
 *
 * السيرفر ده لوحدك بس على جهازك (`localhost`) — مفيش auth لأنه مش
 * متعرّض على الشبكة. لو غيّرت `HOST` لغير `127.0.0.1` ضيف auth الأول.
 * ─────────────────────────────────────────────────────────────
 */

import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import {
  getStatus,
  parseTasks,
  toggleTask,
  setExecution,
  setWorkerStatus,
  newProject,
  runAllowed,
  getMcpServers,
  getVaultStats,
  getGitDetail,
  gitCommitAll,
  addTask,
  getSocialSnapshot,
  listPublishRequests,
  setPublishRequestStatus,
  getConnectors,
  setConnectorOverride,
  upsertManualConnector,
  deleteManualConnector,
  listScheduledTasks,
  createScheduledTaskRequest,
  setScheduledTaskStatus,
  reportScheduledTaskRun,
  listWorkerDetails,
  addWorker,
  removeWorker,
  ALLOWED_SCRIPTS,
} from "./lib/dashboardControl.js";
import { projectReduction } from "./lib/tokenBudget.js";
import { getTokenBudget, reduceConsumption } from "./lib/tokenBudget.js";
import {
  listNotifications,
  notificationSummary,
  markNotificationRead,
  markAllRead,
  deleteNotification,
  readNotifyConfig,
  writeNotifyConfig,
  notifyTokenBudget,
} from "./lib/notifications.js";
import { BASE_CSS, BASE_JS, I18N, ABOUT_I18N, topbarHtml } from "./lib/dashboardUI.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PORT = process.env.CAIOS_DASHBOARD_PORT || 4590;
const HOST = "127.0.0.1";

// ─── HTTP layer ─────────────────────────────────────────────────────────
// المنطق الفعلي (قراية/كتابة الملفات، تشغيل الأوامر) في
// `bin/lib/dashboardControl.js` — نفس المنطق بالظبط بيستخدمه
// `mcp-servers/dashboard-mcp/index.js` عشان Claude يقدر يتحكم من
// جوّه المحادثة برضه، مش بس من المتصفح.

function send(res, code, body, headers = {}) {
  const isJson = typeof body !== "string";
  res.writeHead(code, { "Content-Type": isJson ? "application/json; charset=utf-8" : "text/html; charset=utf-8", ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/") {
      return send(res, 200, HTML);
    }

    if (req.method === "GET" && url.pathname === "/about") {
      return send(res, 200, ABOUT_HTML);
    }

    if (req.method === "GET" && url.pathname === "/api/status") {
      const status = await getStatus(ROOT);
      const { items } = parseTasks(ROOT);
      return send(res, 200, { status, tasks: items });
    }

    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readJsonBody(req);
      let result;
      try {
        result = await runAllowed(ROOT, body.script);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      return send(res, 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/tasks/toggle") {
      const body = await readJsonBody(req);
      toggleTask(ROOT, Number(body.line));
      const { items } = parseTasks(ROOT);
      return send(res, 200, { ok: true, items });
    }

    if (req.method === "POST" && url.pathname === "/api/brain/execution") {
      const body = await readJsonBody(req);
      setExecution(ROOT, body.execution);
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/brain/worker") {
      const body = await readJsonBody(req);
      setWorkerStatus(ROOT, body.worker, body.status);
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/project/new") {
      const body = await readJsonBody(req);
      let result;
      try {
        result = await newProject(ROOT, body.name, body.kind);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      return send(res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/social") {
      const snapshot = getSocialSnapshot(ROOT);
      const requests = listPublishRequests(ROOT);
      return send(res, 200, { snapshot, requests });
    }

    // /api/social/requests/<id>/approve أو /reject — الوحيدين اللي
    // الداشبورد نفسه بيعمل تعديل عليهم. إنشاء الطلب نفسه (كل التفاصيل)
    // بيحصل من Claude بس عبر dashboard_create_publish_request (MCP) —
    // مش من واجهة المتصفح، عشان الالتزام بقاعدة "Claude بيجهّز، أبانوب بيوافق".
    {
      const m = url.pathname.match(/^\/api\/social\/requests\/([^/]+)\/(approve|reject)$/);
      if (req.method === "POST" && m) {
        const [, id, action] = m;
        const status = action === "approve" ? "approved" : "rejected";
        try {
          const result = setPublishRequestStatus(ROOT, decodeURIComponent(id), status);
          return send(res, 200, { ok: true, request: result });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
    }

    if (req.method === "GET" && url.pathname === "/api/mcp-servers") {
      return send(res, 200, { servers: getMcpServers(ROOT), allowedScripts: Object.keys(ALLOWED_SCRIPTS) });
    }

    if (req.method === "GET" && url.pathname === "/api/connectors") {
      return send(res, 200, { connectors: getConnectors(ROOT) });
    }

    if (req.method === "POST" && url.pathname === "/api/connectors/update") {
      const body = await readJsonBody(req);
      const patch = { enabled: body.enabled, notes: body.notes, tags: body.tags, category: body.category };
      try {
        const isMcp = getMcpServers(ROOT).some((s) => s.name === body.name);
        const result = isMcp ? setConnectorOverride(ROOT, body.name, patch) : upsertManualConnector(ROOT, body.name, patch);
        return send(res, 200, { ok: true, connector: result });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/connectors/add") {
      const body = await readJsonBody(req);
      try {
        const result = upsertManualConnector(ROOT, body.name, { category: body.category, notes: body.notes, tags: body.tags, enabled: true });
        return send(res, 200, { ok: true, connector: result });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/connectors/delete") {
      const body = await readJsonBody(req);
      try {
        deleteManualConnector(ROOT, body.name);
        return send(res, 200, { ok: true });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/scheduled-tasks") {
      return send(res, 200, { tasks: listScheduledTasks(ROOT) });
    }

    if (req.method === "POST" && url.pathname === "/api/scheduled-tasks/create") {
      const body = await readJsonBody(req);
      try {
        const result = createScheduledTaskRequest(ROOT, body);
        return send(res, 200, { ok: true, task: result });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    {
      const m = url.pathname.match(/^\/api\/scheduled-tasks\/([^/]+)\/status$/);
      if (req.method === "POST" && m) {
        const [, id] = m;
        const body = await readJsonBody(req);
        try {
          const result = setScheduledTaskStatus(ROOT, decodeURIComponent(id), body.status, { lastStatusNote: body.note || "" });
          return send(res, 200, { ok: true, task: result });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
    }

    if (req.method === "GET" && url.pathname === "/api/vault-stats") {
      return send(res, 200, getVaultStats(ROOT));
    }

    if (req.method === "GET" && url.pathname === "/api/git") {
      return send(res, 200, await getGitDetail(ROOT));
    }

    if (req.method === "POST" && url.pathname === "/api/git/commit") {
      const body = await readJsonBody(req);
      let result;
      try {
        result = await gitCommitAll(ROOT, body.message);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      return send(res, 200, result);
    }

    if (req.method === "GET" && url.pathname === "/api/tokens") {
      const budget = getTokenBudget(ROOT);
      // 🔔 نقطة التوليد الوحيدة لإشعار الميزانية: القراءة نفسها.
      // الـ dedupe جوّه `notifyTokenBudget` هو اللي بيمنع إشعار مع كل
      // refresh — من غيره الصفحة المفتوحة كانت هتعمل سبام.
      try {
        notifyTokenBudget(ROOT, budget);
      } catch {
        /* الإشعار مش شرط لعرض الميزانية */
      }
      return send(res, 200, budget);
    }

    // ─── الإشعارات ───────────────────────────────────────────────
    if (req.method === "GET" && url.pathname === "/api/notifications") {
      return send(res, 200, {
        notifications: listNotifications(ROOT, { filter: url.searchParams.get("filter") || "all", limit: 50 }),
        summary: notificationSummary(ROOT),
        config: readNotifyConfig(ROOT),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/notifications/read-all") {
      return send(res, 200, { ok: true, count: markAllRead(ROOT) });
    }

    if (req.method === "POST" && url.pathname === "/api/notifications/config") {
      const body = await readJsonBody(req);
      try {
        return send(res, 200, { ok: true, config: writeNotifyConfig(ROOT, body) });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    {
      const m = url.pathname.match(/^\/api\/notifications\/([^/]+)\/(read|unread|delete)$/);
      if (req.method === "POST" && m) {
        const [, rawId, action] = m;
        const id = decodeURIComponent(rawId);
        try {
          if (action === "delete") return send(res, 200, { ok: deleteNotification(ROOT, id) });
          return send(res, 200, { ok: true, notification: markNotificationRead(ROOT, id, action === "read") });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
    }

    {
      const m = url.pathname.match(/^\/api\/scheduled-tasks\/([^/]+)\/run$/);
      if (req.method === "POST" && m) {
        const body = await readJsonBody(req);
        try {
          const result = reportScheduledTaskRun(ROOT, decodeURIComponent(m[1]), body);
          return send(res, 200, { ok: true, ...result });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
    }

    if (req.method === "POST" && url.pathname === "/api/tokens/reduce") {
      const body = await readJsonBody(req);
      try {
        const result = await reduceConsumption(ROOT, body.level || "safe");
        return send(res, 200, result);
      } catch (e) {
        return send(res, 500, { error: e.message });
      }
    }

    // توقّع التوفير لكل مستوى — من غير أي كتابة. بيتنادى مع تحميل الصفحة
    // عشان تشوف الفرق قبل ما تختار.
    if (req.method === "GET" && url.pathname === "/api/tokens/projection") {
      try {
        return send(res, 200, projectReduction(ROOT));
      } catch (e) {
        return send(res, 500, { error: e.message });
      }
    }

    if (req.method === "GET" && url.pathname === "/api/workers") {
      return send(res, 200, { workers: listWorkerDetails(ROOT) });
    }

    if (req.method === "POST" && url.pathname === "/api/workers/add") {
      const body = await readJsonBody(req);
      try {
        return send(res, 200, { ok: true, worker: addWorker(ROOT, body) });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/workers/remove") {
      const body = await readJsonBody(req);
      try {
        return send(res, 200, { ok: true, result: removeWorker(ROOT, body.name) });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/tasks/add") {
      const body = await readJsonBody(req);
      try {
        addTask(ROOT, body.section, body.text);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      const { items } = parseTasks(ROOT);
      return send(res, 200, { ok: true, items });
    }

    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n\x1b[32m✅ لوحة التحكم شغالة\x1b[0m — http://${HOST}:${PORT}\n`);
});

// ─── الواجهة — HTML/JS واحد، من غير تبعيات ──────────────────────────────

const HTML = `<!doctype html>
<html lang="ar" dir="rtl" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>CAIOS — Control Dashboard</title>
<style>${BASE_CSS}</style>
</head>
<body>
<canvas id="glCanvas"></canvas>
<div class="page">
${topbarHtml("dashboard")}

<div class="wrap">
  <div class="page-head">
    <h1 data-i18n="appTitle"></h1>
    <div class="desc">
      <span data-i18n="appSubtitle"></span>
      <span class="tip" data-i18n-tip="appSubtitleTip">؟</span>
      <span class="status-chip"><span class="pulse-dot"></span><span data-i18n="connected"></span></span>
      <span class="faint" id="ts"></span>
    </div>
  </div>

  <h2 class="sec"><span data-i18n="secOverview"></span><span class="tip" data-i18n-tip="secOverviewTip">؟</span></h2>
  <div class="grid" id="statusGrid"></div>

  <h2 class="sec"><span data-i18n="secTokens"></span><span class="tip" data-i18n-tip="secTokensTip">؟</span></h2>
  <div class="card reveal">
    <div class="row"><b data-i18n="total"></b> <span id="tokenTotal" class="mono"></span></div>
    <div class="bar-track"><div id="tokenBar" class="bar-fill green" style="width:0%"></div></div>
    <div class="row faint" style="font-size:11px;"><span id="tokenStatusNote"></span></div>
    <div id="tokenFiles" style="margin-top:10px;"></div>
    <div id="tokenSuggestion" class="warn-t" style="font-size:11.5px;margin-top:8px;"></div>
    <div class="faint" style="font-size:11px;margin-top:12px;" data-i18n="reversible"></div>
    <div id="levelGrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-top:8px;"></div>
    <pre id="reduceOutput" style="display:none;margin-top:10px;"></pre>
  </div>

  <h2 class="sec"><span data-i18n="secWorkers"></span><span class="tip" data-i18n-tip="secWorkersTip">؟</span></h2>
  <div class="grid" id="workersGrid"></div>

  <h2 class="sec"><span data-i18n="secWorkerMgmt"></span><span class="tip" data-i18n-tip="secWorkerMgmtTip">؟</span></h2>
  <div class="card reveal">
    <div class="row-form">
      <input id="wName" type="text" data-i18n-ph="workerName" style="min-width:210px;direction:ltr;" />
      <span class="tip" data-i18n-tip="workerNameTip">؟</span>
      <input id="wRole" type="text" data-i18n-ph="workerRole" style="min-width:230px;unicode-bidi:plaintext;" />
      <span class="tip" data-i18n-tip="workerRoleTip">؟</span>
    </div>
    <div class="row-form">
      <input id="wProbe" type="text" data-i18n-ph="workerProbe" style="min-width:230px;direction:ltr;" />
      <span class="tip" data-i18n-tip="workerProbeTip">؟</span>
      <button onclick="addWorkerUI()"><span data-i18n="addWorkerBtn"></span><span class="tip" data-i18n-tip="addWorkerBtnTip">؟</span></button>
    </div>
    <pre id="workerOutput" style="display:none;margin-top:10px;"></pre>
  </div>
  <div class="grid" id="workerMgmtGrid" style="margin-top:14px;"></div>

  <h2 class="sec"><span data-i18n="secSocial"></span><span class="tip" data-i18n-tip="secSocialTip">؟</span></h2>
  <div class="row dim" id="socialMeta" style="margin-bottom:10px;justify-content:flex-start;"></div>
  <div class="grid" id="socialGrid"></div>

  <h2 class="sec"><span data-i18n="secPublish"></span><span class="tip" data-i18n-tip="secPublishTip">؟</span></h2>
  <div class="grid" id="requestsGrid"></div>

  <h2 class="sec"><span data-i18n="secNotifications"></span><span class="tip" data-i18n-tip="secNotificationsTip">؟</span><span id="ntBadge"></span></h2>
  <div class="card reveal">
    <div class="row-form">
      <label class="chip-check"><input type="checkbox" id="ntSlackEnabled" /><span data-i18n="ntSlackOn"></span></label>
      <span class="tip" data-i18n-tip="ntSlackOnTip">؟</span>
      <span class="dim" style="font-size:12px;" id="ntSlackTarget"></span>
    </div>
    <div class="row-form">
      <span class="dim" style="font-size:12px;" data-i18n="ntKindsLabel"></span>
      <span class="tip" data-i18n-tip="ntKindsTip">؟</span>
      <div id="ntKindPicker" style="display:flex;flex-wrap:wrap;gap:6px;"></div>
    </div>
    <div class="row-form">
      <span class="dim" style="font-size:12px;" data-i18n="ntThreshold"></span>
      <input id="ntThreshold" type="number" min="50" step="10" style="width:90px;" />
      <span class="tip" data-i18n-tip="ntThresholdTip">؟</span>
      <span class="dim" style="font-size:12px;" data-i18n="ntDedupe"></span>
      <input id="ntDedupe" type="number" min="0" step="10" style="width:90px;" />
      <span class="tip" data-i18n-tip="ntDedupeTip">؟</span>
    </div>
    <div class="row-form">
      <button onclick="saveNotifyConfig()"><span data-i18n="ntSaveConfig"></span></button>
      <button class="ghost" onclick="markAllNotificationsRead()"><span data-i18n="ntMarkAllRead"></span></button>
    </div>
  </div>
  <div class="grid" id="notificationsGrid" style="margin-top:14px;"></div>

  <h2 class="sec"><span data-i18n="secConnectors"></span><span class="tip" data-i18n-tip="secConnectorsTip">؟</span></h2>
  <div class="grid" id="connectorsGrid"></div>

  <h2 class="sec"><span data-i18n="secScheduled"></span><span class="tip" data-i18n-tip="secScheduledTip">؟</span></h2>
  <div class="card reveal">
    <div class="row-form">
      <input id="stName" type="text" data-i18n-ph="stTaskName" style="min-width:160px;unicode-bidi:plaintext;" />
      <span class="tip" data-i18n-tip="stTaskNameTip">؟</span>
      <input id="stSchedule" type="text" data-i18n-ph="stSchedule" style="min-width:200px;unicode-bidi:plaintext;" />
      <span class="tip" data-i18n-tip="stScheduleTip">؟</span>
    </div>
    <div class="row-form">
      <input id="stDescription" type="text" data-i18n-ph="stDescription" style="flex:1;min-width:260px;unicode-bidi:plaintext;" />
      <span class="tip" data-i18n-tip="stDescriptionTip">؟</span>
    </div>
    <div class="row-form">
      <span class="dim" style="font-size:12px;" data-i18n="stConnectorsUsed"></span>
      <span class="tip" data-i18n-tip="stConnectorsUsedTip">؟</span>
      <div id="stConnectorPicker" style="display:flex;flex-wrap:wrap;gap:6px;"></div>
    </div>
    <div class="row-form">
      <button onclick="createScheduledTask()"><span data-i18n="stCreate"></span><span class="tip" data-i18n-tip="stCreateTip">؟</span></button>
    </div>
  </div>
  <div class="grid" id="scheduledTasksGrid" style="margin-top:14px;"></div>

  <h2 class="sec"><span data-i18n="secMcp"></span><span class="tip" data-i18n-tip="secMcpTip">؟</span></h2>
  <div class="grid" id="mcpGrid"></div>

  <h2 class="sec"><span data-i18n="secGit"></span><span class="tip" data-i18n-tip="secGitTip">؟</span></h2>
  <div class="card reveal">
    <div class="row"><b data-i18n="branch"></b> <bdi id="gitBranch" class="mono dim"></bdi></div>
    <div class="file-list" id="gitFiles"></div>
    <div class="row-form">
      <input id="commitMsg" type="text" data-i18n-ph="commitPlaceholder" style="unicode-bidi:plaintext;" />
      <button onclick="gitCommit()"><span data-i18n="commitBtn"></span><span class="tip" data-i18n-tip="commitTip">؟</span></button>
    </div>
    <div style="margin-top:10px;">
      <b style="font-size:11.5px;" class="dim" data-i18n="recentCommits"></b>
      <pre id="gitLog" style="max-height:150px;"></pre>
    </div>
  </div>

  <h2 class="sec"><span data-i18n="secVault"></span><span class="tip" data-i18n-tip="secVaultTip">؟</span></h2>
  <div class="grid" id="vaultGrid"></div>

  <h2 class="sec"><span data-i18n="secActions"></span><span class="tip" data-i18n-tip="secActionsTip">؟</span></h2>
  <div class="card reveal">
    <div style="display:flex;flex-wrap:wrap;gap:6px;">
      <button class="ghost" onclick="runScript('mode')"><span data-i18n="actMode"></span><span class="tip" data-i18n-tip="actModeTip">؟</span></button>
      <button class="ghost" onclick="runScript('integration')">integration<span class="tip" data-i18n-tip="actIntegrationTip">؟</span></button>
      <button class="ghost" onclick="runScript('qa')">qa<span class="tip" data-i18n-tip="actQaTip">؟</span></button>
      <button class="ghost" onclick="runScript('context:write')"><span data-i18n="actContext"></span><span class="tip" data-i18n-tip="actContextTip">؟</span></button>
      <button class="ghost" onclick="runScript('team:doctor')">team:doctor<span class="tip" data-i18n-tip="actDoctorTip">؟</span></button>
    </div>
    <pre id="runOutput" style="display:none;margin-top:12px;"></pre>
  </div>

  <h2 class="sec"><span data-i18n="secNewProject"></span><span class="tip" data-i18n-tip="secNewProjectTip">؟</span></h2>
  <div class="card reveal">
    <div class="row-form">
      <input id="pname" type="text" data-i18n-ph="projectName" style="unicode-bidi:plaintext;" />
      <select id="pkind"><option value="general">general</option><option value="research">research</option><option value="code">code</option><option value="content">content</option></select>
      <button onclick="newProject()" data-i18n="create"></button>
    </div>
  </div>

  <h2 class="sec"><span data-i18n="secTasks"></span><span class="tip" data-i18n-tip="secTasksTip">؟</span></h2>
  <div class="card reveal">
    <div class="row-form">
      <input id="taskSection" type="text" data-i18n-ph="taskSection" style="max-width:220px;unicode-bidi:plaintext;" />
      <input id="taskText" type="text" data-i18n-ph="taskText" style="unicode-bidi:plaintext;" />
      <button onclick="addTask()" data-i18n="addTaskBtn"></button>
    </div>
    <div id="tasksList" style="margin-top:12px;"></div>
  </div>

  <footer class="foot"><span data-i18n="footerNote"></span></footer>
</div>
</div>

<script>
var I18N_DATA = ${JSON.stringify(I18N)};
${BASE_JS}

// ═══ أدوات مساعدة ═══════════════════════════════════════════════════
async function api(path, opts) {
  const r = await fetch(path, opts);
  return r.json();
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function bdi(s) { return '<bdi>' + esc(s) + '</bdi>'; }
function pill(cls, text) { return '<span class="pill ' + cls + '">' + text + '</span>'; }
function tipIcon(text) { return '<span class="tip" data-tip="' + esc(text) + '">؟</span>'; }

var LAST = null;   // آخر رد من الـ API — بيتعاد رسمه لما اللغة تتغيّر

// ═══ التحميل والرسم ═════════════════════════════════════════════════
async function load() {
  const [data, mcp, vault, git, social, tokens, connectors, scheduledTasks, projection, workers, notifications] = await Promise.all([
    api('/api/status'), api('/api/mcp-servers'), api('/api/vault-stats'), api('/api/git'),
    api('/api/social'), api('/api/tokens'), api('/api/connectors'), api('/api/scheduled-tasks'),
    api('/api/tokens/projection'), api('/api/workers'), api('/api/notifications')
  ]);
  LAST = { data: data, mcp: mcp, vault: vault, git: git, social: social, tokens: tokens,
           connectors: connectors, scheduledTasks: scheduledTasks, projection: projection, workers: workers,
           notifications: notifications };
  render();
}

// إعادة الرسم بالبيانات المخزّنة — بيتنادى من محرك الترجمة كمان
window.__afterLangChange = function() { if (LAST) render(); };

function render() {
  if (!LAST) return;
  var s = LAST.data.status;
  document.getElementById('ts').textContent = t('lastUpdate') + ': ' + new Date().toLocaleTimeString(LANG === 'ar' ? 'ar-EG' : 'en-GB');

  renderStatus(s);
  renderWorkers(s);
  renderSocial(LAST.social);
  renderRequests(LAST.social);
  renderNotifications(LAST.notifications || {});
  renderConnectors(LAST.connectors.connectors || []);
  renderScheduledTaskPicker(LAST.connectors.connectors || []);
  renderScheduledTasks(LAST.scheduledTasks.tasks || []);
  renderMcp(LAST.mcp);
  renderVault(LAST.vault);
  renderGit(LAST.git);
  renderTokens(LAST.tokens);
  renderLevels(LAST.projection);
  renderWorkerMgmt((LAST.workers && LAST.workers.workers) || []);
  renderTasks(LAST.data.tasks);

  enableTilt();
  enableReveal();
}

function renderStatus(s) {
  var modeClass = s.mode.mode === 'team' ? 'team' : s.mode.mode === 'blocked' ? 'blocked' : 'solo';
  document.getElementById('statusGrid').innerHTML =
    '<div class="card reveal"><div class="card-title">' + t('cardMode') + pill(modeClass, esc(s.mode.mode)) + tipIcon(t('cardModeTip')) + '</div>' +
      '<div class="card-body row dim" style="unicode-bidi:plaintext;">' + esc(s.mode.reason || '') + '</div></div>' +
    '<div class="card reveal"><div class="card-title">git' + tipIcon(t('cardGitTip')) + '</div>' +
      '<div class="card-body"><div class="row"><span class="dim">' + t('branch') + '</span> <bdi class="mono">' + esc(s.git.branch) + '</bdi></div>' +
      '<div class="row"><span class="dim">' + t('changedFiles') + '</span> ' + (s.git.changed ? '<b class="warn-t">' + s.git.changed + '</b>' : '<b class="ok-t">0 — ' + t('clean') + '</b>') + '</div></div></div>' +
    '<div class="card reveal"><div class="card-title">memory/context.md' + tipIcon(t('cardContextTip')) + '</div>' +
      '<div class="card-body"><div class="stat-big">' + s.contextLines + ' <span style="font-size:12px;font-weight:600;" class="dim">' + t('lines') + '</span></div>' +
      '<div class="row">' + (s.contextOverLimit ? '<span class="warn-t">' + t('overLimit') + '</span>' : '<span class="ok-t">' + t('underLimit') + '</span>') + '</div></div></div>' +
    '<div class="card reveal"><div class="card-title">' + t('cardExecution') + tipIcon(t('cardExecutionTip')) + '</div>' +
      '<div class="card-body"><div class="row dim" style="unicode-bidi:plaintext;">' + esc(s.brain.summary) + '</div>' +
      '<div class="row-form"><select id="execSelect">' +
        ['—','idle','claude-solo','team-partial','team'].map(function(v){ return '<option' + (v===s.brain.execution?' selected':'') + '>' + v + '</option>'; }).join('') +
      '</select><button onclick="setExecution()">' + t('update') + '</button></div></div></div>' +
    '<div class="card reveal"><div class="card-title">' + t('cardProjects') + '</div><div class="card-body row" style="unicode-bidi:plaintext;">' +
      (s.projects.length ? esc(s.projects.join(' · ')) : '<span class="faint">' + t('noProjects') + '</span>') + '</div></div>';
}

function renderWorkers(s) {
  document.getElementById('workersGrid').innerHTML = s.brain.workers.map(function(w) {
    var cls = w.status === 'assigned' ? 'assigned' : w.status === 'done' ? 'done' : w.status === 'cancelled' ? 'cancelled' : 'idle';
    return '<div class="card reveal"><div class="card-title">' + bdi(w.worker) + pill(cls, esc(w.status)) + '</div>' +
      '<div class="card-body"><div class="row dim" style="unicode-bidi:plaintext;">' + esc(w.goal) + '</div>' +
      '<div class="row-form"><select id="wstat_' + esc(w.worker) + '">' +
        ['idle','assigned','done','cancelled'].map(function(v){ return '<option' + (v===w.status?' selected':'') + '>' + v + '</option>'; }).join('') +
      '</select><button onclick="setWorker(\\'' + esc(w.worker) + '\\')">' + t('update') + '</button></div></div></div>';
  }).join('');
}

function renderSocial(social) {
  var snap = social.snapshot;
  var metaEl = document.getElementById('socialMeta');
  var gridEl = document.getElementById('socialGrid');
  if (!snap) {
    metaEl.innerHTML = '<span class="faint">' + t('noSnapshot') + '</span>';
    gridEl.innerHTML = '';
    return;
  }
  var when = new Date(snap.fetchedAt).toLocaleString(LANG === 'ar' ? 'ar-EG' : 'en-GB');
  var ov = snap.statsOverview || {};
  metaEl.innerHTML =
    t('lastUpdate') + ': ' + esc(when) + tipIcon(t('snapshotTip')) +
    '<span style="margin-inline-start:14px;" class="faint">Pending: ' + ov.userPendingPosts + ' · Failed: ' + ov.userFailedPosts +
      ' · Automations: ' + ov.userAutomations + ' · ' + t('inactive') + ': ' + ov.inactiveAccounts + '</span>';

  gridEl.innerHTML = (snap.accounts || []).map(function(a) {
    var metric = a.primaryMetric
      ? '<div class="row"><span class="dim">' + esc(a.primaryMetric.label) + '</span><b>' + a.primaryMetric.value + '</b></div>'
      : '<div class="row faint">' + t('noStats') + '</div>';
    return '<div class="card reveal">' +
      '<div class="card-title">' + bdi(a.platform) + pill(a.active ? 'ok' : 'warn', a.active ? t('connectedState') : t('disconnectedState')) + '</div>' +
      '<div class="card-body">' +
        '<div class="row"><span class="dim">' + t('account') + '</span>' + bdi(a.name) + '</div>' +
        '<div class="row"><span class="dim">' + t('charLimit') + '</span><span class="mono">' + a.postMaxLength + '</span></div>' +
        metric +
        (a.note ? '<div class="faint" style="font-size:11px;margin-top:6px;unicode-bidi:plaintext;">' + esc(a.note) + '</div>' : '') +
      '</div></div>';
  }).join('') || '<div class="faint">' + t('noAccountsInSnapshot') + '</div>';
}

function renderRequests(social) {
  var el = document.getElementById('requestsGrid');
  var reqs = (social.requests || []);
  if (!reqs.length) { el.innerHTML = '<div class="faint">' + t('noRequests') + '</div>'; return; }
  var label = { pending: t('stPending'), approved: t('stApproved'), rejected: t('stRejected'), published: t('stPublished'), failed: t('stFailed') };
  el.innerHTML = reqs.map(function(r) {
    var cls = r.status === 'pending' ? 'assigned' : (r.status === 'approved' ? 'done' : (r.status === 'published' ? 'team' : (r.status === 'rejected' || r.status === 'failed' ? 'blocked' : 'idle')));
    var over = r.charLimit && r.charCount > r.charLimit;
    var mediaHtml = (r.media && r.media.length)
      ? '<div class="row faint" style="font-size:11px;">' + r.media.map(function(m){ return esc(m.note || m.url || m.type || ''); }).join('، ') + '</div>'
      : '';
    var actions = r.status === 'pending'
      ? '<div class="row-form"><button onclick="approveRequest(\\'' + esc(r.id) + '\\')">' + t('approve') + '</button>' +
        '<button class="ghost" onclick="rejectRequest(\\'' + esc(r.id) + '\\')">' + t('reject') + '</button></div>'
      : '';
    return '<div class="card reveal">' +
      '<div class="card-title">' + bdi(r.platform || 'multi') + pill(cls, label[r.status] || esc(r.status)) + '</div>' +
      '<div class="card-body">' +
        '<div class="row faint" style="font-size:11px;">' + new Date(r.createdAt).toLocaleString(LANG === 'ar' ? 'ar-EG' : 'en-GB') + '</div>' +
        '<div style="margin:6px 0;font-size:12.5px;white-space:pre-wrap;unicode-bidi:plaintext;">' + esc(r.text) + '</div>' +
        '<div class="row"><span class="dim">' + t('chars') + '</span><span class="mono ' + (over ? 'danger-t' : '') + '">' + r.charCount + (r.charLimit ? ' / ' + r.charLimit : '') + '</span></div>' +
        (r.notes ? '<div class="row dim" style="font-size:11.5px;unicode-bidi:plaintext;">' + esc(r.notes) + '</div>' : '') +
        mediaHtml +
        (r.publishError ? '<div class="row danger-t" style="font-size:11.5px;">' + t('error') + ': ' + esc(r.publishError) + '</div>' : '') +
        actions +
      '</div></div>';
  }).join('');
}

function aboutTipText(c) {
  if (c.about) {
    var a = c.about[LANG] || c.about.ar;
    return t('defWhat') + ': ' + a.what + ' — ' + t('defWhy') + ': ' + a.why + ' — ' + t('defHow') + ': ' + a.how;
  }
  return t('noDefinitionYet');
}

function renderConnectors(list) {
  var el = document.getElementById('connectorsGrid');
  if (!list.length) { el.innerHTML = '<div class="faint">' + t('noConnectors') + '</div>'; return; }
  var sorted = list.slice().sort(function(a, b) { return a.source === b.source ? a.name.localeCompare(b.name) : (a.source === 'app' ? -1 : 1); });
  el.innerHTML = sorted.map(function(c) {
    var srcPill = pill(c.source === 'app' ? 'team' : 'solo', c.source) + tipIcon(c.source === 'app' ? t('connSrcAppTip') : t('connSrcMcpTip'));
    var statusPill = pill(c.enabled ? 'ok' : 'blocked', c.enabled ? t('enabled') : t('disabled')) + tipIcon(c.enabled ? t('connEnabledTip') : t('connDisabledTip'));
    var envHtml = c.env.length ? '<div class="row faint" style="font-size:11px;">env' + tipIcon(t('connEnvTip')) + ': <bdi class="mono">' + esc(c.env.join(', ')) + '</bdi></div>' : '';
    var entryHtml = c.command
      ? '<div class="row faint" style="font-size:11px;"><bdi class="mono">' + esc(c.command) + ' ' + esc(c.entry || '') + '</bdi></div>'
      : (c.entry ? '<div class="row faint" style="font-size:11px;">' + esc(c.entry) + '</div>' : '');
    var tagsHtml = c.tags.length ? '<div class="row" style="font-size:11px;justify-content:flex-start;flex-wrap:wrap;gap:4px;">' + c.tags.map(function(x){ return pill('idle', bdi(x)); }).join('') + '</div>' : '';
    var catHtml = c.category ? '<div class="row faint" style="font-size:11px;">' + t('category') + ': ' + bdi(c.category) + '</div>' : '';
    var deleteBtn = c.source === 'app'
      ? '<button class="ghost danger" onclick="deleteConnector(\\'' + esc(c.name) + '\\')">' + t('delete') + tipIcon(t('connDeleteTip')) + '</button>'
      : '';
    return '<div class="card reveal">' +
      '<div class="card-title">' + bdi(c.name) + tipIcon(aboutTipText(c)) + srcPill + statusPill + '</div>' +
      '<div class="card-body">' +
        entryHtml + envHtml + catHtml + tagsHtml +
        '<div class="row faint" style="font-size:11px;margin-top:6px;justify-content:flex-start;">' + t('notes') + tipIcon(t('connNotesTip')) + '</div>' +
        '<textarea id="cnotes_' + esc(c.name) + '" style="width:100%;margin-top:4px;unicode-bidi:plaintext;" rows="2">' + esc(c.notes) + '</textarea>' +
        '<div class="row faint" style="font-size:11px;margin-top:6px;justify-content:flex-start;">' + t('tags') + tipIcon(t('connTagsTip')) + '</div>' +
        '<input id="ctags_' + esc(c.name) + '" type="text" value="' + esc(c.tags.join(', ')) + '" style="width:100%;margin-top:4px;direction:ltr;" />' +
        '<div class="row-form">' +
          '<button class="' + (c.enabled ? 'ghost' : '') + '" onclick="toggleConnector(\\'' + esc(c.name) + '\\', ' + !c.enabled + ')">' + (c.enabled ? t('disable') : t('enable')) + tipIcon(t('connToggleTip')) + '</button>' +
          '<button class="ghost" onclick="saveConnectorNotes(\\'' + esc(c.name) + '\\')">' + t('save') + tipIcon(t('connSaveTip')) + '</button>' +
          deleteBtn +
        '</div>' +
      '</div></div>';
  }).join('');
}

// ═══ الإشعارات ══════════════════════════════════════════════════════
var NT_KIND_ICON = { publish_request: '📣', scheduled_task: '⏰', token_budget: '🗜️', test_failure: '🔴' };

function ntKindLabel(k) {
  return k === 'publish_request' ? t('ntKindPublish')
       : k === 'scheduled_task' ? t('ntKindScheduled')
       : k === 'token_budget' ? t('ntKindTokens')
       : k === 'test_failure' ? t('ntKindTests') : k;
}

function renderNotifications(payload) {
  var list = payload.notifications || [];
  var summary = payload.summary || {};
  var cfg = payload.config || {};

  // الشارة جنب العنوان — الرقم اللي بيخلي القسم يستاهل تبص عليه
  var badge = document.getElementById('ntBadge');
  var bits = [];
  if (summary.unread) bits.push(pill('assigned', summary.unread + ' ' + t('ntUnread')));
  if (summary.pendingSlack) bits.push(pill('idle', summary.pendingSlack + ' ' + t('ntPendingSlack')) + tipIcon(t('ntPendingSlackTip')));
  if (summary.failedSlack) bits.push(pill('blocked', summary.failedSlack + ' ' + t('ntFailed')) + tipIcon(t('ntFailedTip')));
  badge.innerHTML = bits.join('');

  // الإعدادات — بتتملّى من السيرفر كل مرة، مفيش حالة محلية تسبق الملف
  var slackBox = document.getElementById('ntSlackEnabled');
  slackBox.checked = !(cfg.slack && cfg.slack.enabled === false);
  document.getElementById('ntSlackTarget').textContent = (cfg.slack && cfg.slack.targetLabel) || '';
  document.getElementById('ntThreshold').value = cfg.tokenBudgetThresholdPct || 200;
  document.getElementById('ntDedupe').value = cfg.dedupeMinutes == null ? 180 : cfg.dedupeMinutes;
  document.getElementById('ntKindPicker').innerHTML = Object.keys(cfg.kinds || {}).map(function(k) {
    return '<label class="chip-check"><input type="checkbox" class="ntKindCheck" value="' + esc(k) + '"' +
      (cfg.kinds[k] ? ' checked' : '') + ' />' + (NT_KIND_ICON[k] || '') + ' ' + esc(ntKindLabel(k)) + '</label>';
  }).join('');

  var el = document.getElementById('notificationsGrid');
  if (!list.length) { el.innerHTML = '<div class="faint">' + t('ntNone') + '</div>'; return; }

  el.innerHTML = list.map(function(n) {
    var s = (n.slack && n.slack.status) || 'pending';
    var slackPill = s === 'sent' ? pill('done', t('ntSent')) + tipIcon(t('ntSentTip'))
                  : s === 'failed' ? pill('blocked', t('ntFailed')) + tipIcon(t('ntFailedTip'))
                  : s === 'disabled' ? pill('idle', t('ntDisabled')) + tipIcon(t('ntDisabledTip'))
                  : pill('assigned', t('ntPendingSlack')) + tipIcon(t('ntPendingSlackTip'));
    var sevClass = n.severity === 'error' ? 'blocked' : (n.severity === 'warn' ? 'assigned' : 'idle');
    return '<div class="card reveal"' + (n.read ? ' style="opacity:.62;"' : '') + '>' +
      '<div class="card-title">' + (NT_KIND_ICON[n.kind] || '🔔') + ' ' + bdi(n.title) +
        pill(sevClass, esc(ntKindLabel(n.kind))) + slackPill + '</div>' +
      '<div class="card-body">' +
        '<div class="row faint" style="font-size:11px;">' + new Date(n.createdAt).toLocaleString(LANG === 'ar' ? 'ar-EG' : 'en-GB') + '</div>' +
        (n.body ? '<div style="margin:6px 0;font-size:12.5px;white-space:pre-wrap;unicode-bidi:plaintext;">' + esc(n.body) + '</div>' : '') +
        (n.slack && n.slack.error ? '<div class="row faint" style="font-size:11px;unicode-bidi:plaintext;">⚠️ ' + esc(n.slack.error) + '</div>' : '') +
        '<div class="row-form">' +
          (n.read ? '' : '<button class="ghost" onclick="setNotificationRead(\\'' + esc(n.id) + '\\', true)">' + t('ntMarkRead') + '</button>') +
          '<button class="danger" onclick="deleteNotification(\\'' + esc(n.id) + '\\')">' + t('ntDelete') + '</button>' +
        '</div>' +
      '</div></div>';
  }).join('');
}

function renderScheduledTaskPicker(connectorList) {
  var el = document.getElementById('stConnectorPicker');
  if (!connectorList.length) { el.innerHTML = '<span class="faint" style="font-size:12px;">' + t('stNoConnectors') + '</span>'; return; }
  el.innerHTML = connectorList.map(function(c) {
    var tip = aboutTipText(c);
    if (!c.enabled) tip += ' — ' + t('connDisabledTip');
    return '<label class="chip-check">' +
      '<input type="checkbox" class="stConnCheck" value="' + esc(c.name) + '" />' + bdi(c.name) + (c.enabled ? '' : ' ⚠') +
      tipIcon(tip) + '</label>';
  }).join('');
}

function renderScheduledTasks(list) {
  var el = document.getElementById('scheduledTasksGrid');
  if (!list.length) { el.innerHTML = '<div class="faint">' + t('stNoTasks') + '</div>'; return; }
  var label = { pending: t('stStatusPending'), linked: t('stStatusLinked'), paused: t('stStatusPaused'), cancelled: t('stStatusCancelled'), failed: t('stStatusFailed') };
  var stip = { pending: t('stTipPending'), linked: t('stTipLinked'), paused: t('stTipPaused'), cancelled: t('stTipCancelled'), failed: t('stTipFailed') };
  el.innerHTML = list.map(function(x) {
    var cls = x.status === 'pending' ? 'assigned' : (x.status === 'linked' ? 'done' : (x.status === 'cancelled' || x.status === 'failed' ? 'blocked' : 'idle'));
    var statusPill = pill(cls, label[x.status] || esc(x.status)) + tipIcon(stip[x.status] || '');
    var connHtml = (x.connectors && x.connectors.length)
      ? '<div class="row faint" style="font-size:11px;">connectors' + tipIcon(t('stConnTip')) + ': ' + x.connectors.map(bdi).join('، ') + '</div>' : '';
    var linkedHtml = x.linkedTaskId
      ? '<div class="row faint" style="font-size:11px;">linked id' + tipIcon(t('stLinkedIdTip')) + ': <bdi class="mono">' + esc(x.linkedTaskId) + '</bdi></div>' : '';
    var actions = (x.status === 'linked')
      ? '<div class="row-form">' +
          '<button class="ghost" onclick="setScheduledStatus(\\'' + esc(x.id) + '\\', \\'paused\\')">' + t('stPause') + tipIcon(t('stPauseTip')) + '</button>' +
          '<button class="danger" onclick="setScheduledStatus(\\'' + esc(x.id) + '\\', \\'cancelled\\')">' + t('cancel') + tipIcon(t('stCancelTip')) + '</button></div>'
      : (x.status === 'paused')
      ? '<div class="row-form">' +
          '<button onclick="setScheduledStatus(\\'' + esc(x.id) + '\\', \\'pending\\')">' + t('stRelink') + tipIcon(t('stRelinkTip')) + '</button>' +
          '<button class="danger" onclick="setScheduledStatus(\\'' + esc(x.id) + '\\', \\'cancelled\\')">' + t('cancel') + '</button></div>'
      : (x.status === 'pending')
      ? '<div class="row-form"><button class="danger" onclick="setScheduledStatus(\\'' + esc(x.id) + '\\', \\'cancelled\\')">' + t('stCancelRequest') + tipIcon(t('stCancelRequestTip')) + '</button></div>'
      : '';
    return '<div class="card reveal">' +
      '<div class="card-title">' + bdi(x.name) + statusPill + '</div>' +
      '<div class="card-body">' +
        '<div class="row faint" style="font-size:11px;">' + new Date(x.createdAt).toLocaleString(LANG === 'ar' ? 'ar-EG' : 'en-GB') + '</div>' +
        '<div class="row"><span class="dim">' + t('stSchedule').split('(')[0] + '</span><bdi class="mono">' + esc(x.schedule) + '</bdi></div>' +
        '<div style="margin:6px 0;font-size:12.5px;unicode-bidi:plaintext;">' + esc(x.description) + '</div>' +
        connHtml + linkedHtml +
        (x.lastStatusNote ? '<div class="row faint" style="font-size:11px;unicode-bidi:plaintext;">' + esc(x.lastStatusNote) + '</div>' : '') +
        actions +
      '</div></div>';
  }).join('');
}

function renderMcp(mcp) {
  document.getElementById('mcpGrid').innerHTML = (mcp.servers || []).map(function(m) {
    return '<div class="card reveal"><div class="card-title">' + bdi(m.name) + '</div>' +
      '<div class="card-body"><div class="row faint" style="font-size:11px;"><bdi class="mono">' + esc(m.entry) + '</bdi></div></div></div>';
  }).join('') || '<div class="faint">' + t('noServers') + '</div>';
}

function renderVault(vault) {
  document.getElementById('vaultGrid').innerHTML =
    '<div class="card reveal"><div class="card-title">' + t('vaultNotes') + '</div><div class="card-body stat-big">' + vault.notes + '</div></div>' +
    '<div class="card reveal"><div class="card-title">' + t('vaultProjects') + '</div><div class="card-body stat-big">' + vault.projects + '</div></div>' +
    '<div class="card reveal"><div class="card-title">' + t('vaultSessions') + '</div><div class="card-body stat-big">' + vault.sessionsLearned + '</div></div>';
}

function renderGit(git) {
  document.getElementById('gitBranch').textContent = git.branch;
  document.getElementById('gitFiles').innerHTML = git.files.length
    ? git.files.map(function(f){ return '<div>' + esc(f) + '</div>'; }).join('')
    : '<span class="ok-t" style="font-family:inherit;">' + t('noChanges') + '</span>';
  document.getElementById('gitLog').textContent = (git.recentCommits || []).join('\\n');
}

function renderTokens(x) {
  var tierLabel = { always: t('tierAlways'), session: t('tierSession'), reference: t('tierReference') };
  var pct = Math.max(0, Math.min(100, x.pct));
  document.getElementById('tokenTotal').textContent = x.totalTokens + ' ' + t('tokensApprox') + ' (' + t('target') + ': ' + x.budgetTarget + ') — ' + x.pct + '%';
  var bar = document.getElementById('tokenBar');
  bar.className = 'bar-fill ' + x.status;
  bar.style.width = pct + '%';
  document.getElementById('tokenStatusNote').textContent =
    x.status === 'green' ? t('tokenGreen') : x.status === 'yellow' ? t('tokenYellow') : t('tokenRed');

  document.getElementById('tokenFiles').innerHTML = x.files.filter(function(f){ return f.exists; }).map(function(f) {
    return '<div class="kv"><span><bdi>' + esc(f.key) + '</bdi><span class="tag">' + (tierLabel[f.tier] || f.tier) + '</span></span>' +
      '<span class="mono">' + f.tokens + ' / ' + f.lines + '</span></div>';
  }).join('') || '<div class="faint">' + t('noTrackedFiles') + '</div>';

  var sugEl = document.getElementById('tokenSuggestion');
  if (x.needsSemanticCompression && x.needsSemanticCompression.length) {
    sugEl.innerHTML = '⚠️ ' + t('needsSemantic') + ' ' + x.needsSemanticCompression.map(esc).join('، ');
  } else { sugEl.textContent = ''; }
}

function renderTasks(tasks) {
  document.getElementById('tasksList').innerHTML = tasks.map(function(x) {
    return '<div class="task"><input type="checkbox" ' + (x.checked ? 'checked' : '') +
      ' onchange="toggleTask(' + x.line + ')" />' +
      '<div style="unicode-bidi:plaintext;"><span class="sec-label">' + esc(x.section) + '</span>' + esc(x.text) + '</div></div>';
  }).join('') || '<div class="faint">' + t('tasksEmpty') + '</div>';
}

// ═══ مستويات الضغط ══════════════════════════════════════════════════
var LEVEL_META = [
  { id: 'safe',   label: 'levelSafe',   tip: 'levelSafeTip',   cls: 'ok' },
  { id: 'medium', label: 'levelMedium', tip: 'levelMediumTip', cls: 'idle' },
  { id: 'ultra',  label: 'levelUltra',  tip: 'levelUltraTip',  cls: 'assigned' },
  { id: 'max',    label: 'levelMax',    tip: 'levelMaxTip',    cls: 'blocked' }
];

function renderLevels(proj) {
  var el = document.getElementById('levelGrid');
  if (!proj || proj.error) { el.innerHTML = ''; return; }
  var base = (LAST && LAST.tokens && LAST.tokens.totalTokens) || 0;
  el.innerHTML = LEVEL_META.map(function(L) {
    var p = proj[L.id] || { totalSaved: 0 };
    var none = p.totalSaved <= 0;
    var after = base - p.totalSaved;
    var pctAfter = base ? Math.round(after / (LAST.tokens.budgetTarget || 6000) * 100) : 0;

    // بنوري كل آلية على حدة عشان تعرف التوفير جاي منين بالظبط
    var parts = [
      ['ofCompression', p.compressionSaved],
      ['ofExternalize', p.externalizeSaved],
      ['ofSessionSplit', p.sessionSplitSaved],
      ['ofDecisions', p.decisionsArchivedSaved]
    ].filter(function(x){ return x[1] > 0; }).map(function(x) {
      return '<div class="row faint" style="font-size:11px;"><span>' + t(x[0]) + '</span><span class="mono">−' + x[1] + '</span></div>';
    }).join('');

    var allMoved = (p.sectionsMoved || []).concat(p.sessionSectionsMoved || []).concat(p.decisionsMoved || []);
    var moved = allMoved.length
      ? '<details style="margin-top:6px;"><summary style="cursor:pointer;font-size:10.5px;" class="faint">' +
        t('sectionsToMove') + ' (' + allMoved.length + ')</summary>' +
        allMoved.map(function(s){ return '<div class="faint" style="font-size:10.5px;unicode-bidi:plaintext;">• ' + esc(s) + '</div>'; }).join('') +
        '</details>'
      : '';

    return '<div class="card" style="padding:14px;">' +
      '<div class="card-title">' + t(L.label) + pill(L.cls, '−' + p.totalSaved) + tipIcon(t(L.tip)) + '</div>' +
      '<div class="card-body">' +
        (none
          ? '<div class="faint" style="font-size:11.5px;">' + t('noSavingLeft') + '</div>'
          : parts + '<div class="row" style="font-size:11.5px;margin-top:6px;border-top:1px solid var(--border);padding-top:6px;">' +
            '<b>' + t('after') + '</b><span class="mono">' + after + ' (' + pctAfter + '%)</span></div>') +
        moved +
        '<div class="row-form"><button class="' + (none ? 'ghost' : '') + '" onclick="reduceTokens(\\'' + L.id + '\\')">' + t('applyLevel') + '</button></div>' +
      '</div></div>';
  }).join('');
}

// ═══ إدارة الفريق ═══════════════════════════════════════════════════
function renderWorkerMgmt(list) {
  var el = document.getElementById('workerMgmtGrid');
  if (!list.length) { el.innerHTML = ''; return; }
  el.innerHTML = list.map(function(w) {
    var badge = w.builtin ? pill('idle', t('builtinWorker')) : '';
    return '<div class="card reveal"><div class="card-title">' + bdi(w.name) + badge + '</div>' +
      '<div class="card-body">' +
        '<div class="row faint" style="font-size:11.5px;unicode-bidi:plaintext;">' + esc(w.role || '') + '</div>' +
        (w.probe ? '<div class="row faint" style="font-size:11px;">probe: <bdi class="mono">' + esc(w.probe) + '</bdi></div>' : '') +
        '<div class="row-form"><button class="ghost danger" onclick="retireWorker(\\'' + esc(w.name) + '\\')">' +
          t('retireWorker') + tipIcon(t('retireWorkerTip')) + '</button></div>' +
      '</div></div>';
  }).join('');
}

async function addWorkerUI() {
  var name = document.getElementById('wName').value.trim();
  var role = document.getElementById('wRole').value.trim();
  var probe = document.getElementById('wProbe').value.trim();
  if (!name) return alert(t('workerNeedsName'));
  var out = document.getElementById('workerOutput');
  var r = await api('/api/workers/add', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name, role: role, probe: probe }) });
  if (r.error) return alert(r.error);
  out.style.display = 'block';
  out.textContent = '✅ ' + r.worker.name + '\\n' + (r.worker.created || []).map(function(c){ return '  + ' + c; }).join('\\n');
  document.getElementById('wName').value = '';
  document.getElementById('wRole').value = '';
  document.getElementById('wProbe').value = '';
  load();
}

async function retireWorker(name) {
  if (!confirm(t('retireConfirm') + '\\n\\n' + name)) return;
  var r = await api('/api/workers/remove', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name }) });
  if (r.error) return alert(r.error);
  load();
}

// ═══ الإجراءات ══════════════════════════════════════════════════════
async function reduceTokens(level) {
  var out = document.getElementById('reduceOutput');
  out.style.display = 'block';
  out.textContent = '⏳ ' + t('compressing');
  var r = await api('/api/tokens/reduce', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ level: level || 'safe' }) });
  if (r.error) { out.textContent = '❌ ' + r.error; return; }
  var ext = r.externalized || { sections: [], tokensSaved: 0 };
  var spl = r.sessionSplit || { sections: [], tokensSaved: 0 };
  var dec = r.decisionsArchived || { sections: [], tokensSaved: 0 };
  var block = function(label, o, target) {
    return o.sections && o.sections.length
      ? t(label) + ' (−' + o.tokensSaved + ')' + (target ? ' → ' + target : '') + '\\n' +
        o.sections.map(function(s){ return '  • ' + s; }).join('\\n') + '\\n'
      : '';
  };
  out.textContent =
    t('level') + ': ' + r.level + '\\n' +
    t('before') + ': ' + r.before.totalTokens + ' (' + r.before.pct + '%)\\n' +
    t('after') + ': ' + r.after.totalTokens + ' (' + r.after.pct + '%)\\n' +
    t('saved') + ': ' + r.tokensSaved + '\\n' +
    t('filesChanged') + ': ' + (r.filesChanged.length ? r.filesChanged.join('، ') : t('noneWereCompressed')) + '\\n' +
    block('ofExternalize', ext, ext.refPath) +
    block('ofSessionSplit', spl, spl.detailPath) +
    block('ofDecisions', dec, dec.archivePath) +
    ((r.compressionFailed && r.compressionFailed.length)
      ? '⚠️ ' + r.compressionFailed.map(function(f){ return f.key + ': ' + f.error; }).join('\\n') + '\\n'
      : '') +
    t('contextArchive') + ': ' + (r.contextArchive.ok ? t('ok') : t('failed')) + (r.contextArchive.note ? ' — ' + r.contextArchive.note : '') +
    (r.needsSemanticCompression.length ? '\\n⚠️ ' + t('stillNeedsSemantic') + ': ' + r.needsSemanticCompression.join('، ') : '');
  load();
}

async function runScript(script) {
  var out = document.getElementById('runOutput');
  out.style.display = 'block';
  out.textContent = '⏳ ' + t('running') + ' — ' + script + ' …';
  var r = await api('/api/run', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ script: script }) });
  out.textContent = (r.stdout || '') + (r.stderr ? '\\n--- stderr ---\\n' + r.stderr : '') + (r.error || '');
  load();
}

async function approveRequest(id) {
  var r = await api('/api/social/requests/' + encodeURIComponent(id) + '/approve', { method: 'POST' });
  if (r.error) return alert(r.error);
  load();
}
async function rejectRequest(id) {
  var r = await api('/api/social/requests/' + encodeURIComponent(id) + '/reject', { method: 'POST' });
  if (r.error) return alert(r.error);
  load();
}
async function toggleTask(line) {
  await api('/api/tasks/toggle', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ line: line }) });
  load();
}
async function addTask() {
  var section = document.getElementById('taskSection').value.trim();
  var text = document.getElementById('taskText').value.trim();
  if (!section || !text) return alert(t('taskNeedsBoth'));
  var r = await api('/api/tasks/add', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ section: section, text: text }) });
  if (r.error) return alert(r.error);
  document.getElementById('taskText').value = '';
  load();
}
async function setExecution() {
  var v = document.getElementById('execSelect').value;
  await api('/api/brain/execution', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ execution: v }) });
  load();
}
async function setWorker(worker) {
  var v = document.getElementById('wstat_' + worker).value;
  await api('/api/brain/worker', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ worker: worker, status: v }) });
  load();
}
async function gitCommit() {
  var msg = document.getElementById('commitMsg').value.trim();
  if (!msg) return alert(t('commitNeedsMsg'));
  var r = await api('/api/git/commit', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ message: msg }) });
  if (r.error) return alert(r.error);
  document.getElementById('commitMsg').value = '';
  alert(r.ok ? t('committed') : (r.stdout || r.stderr || t('ok')));
  load();
}
async function newProject() {
  var name = document.getElementById('pname').value.trim();
  var kind = document.getElementById('pkind').value;
  if (!name) return alert(t('projectNeedsName'));
  var r = await api('/api/project/new', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name, kind: kind }) });
  alert(r.stdout || r.error || t('ok'));
  load();
}
async function toggleConnector(name, enabled) {
  await api('/api/connectors/update', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name, enabled: enabled }) });
  load();
}
async function saveConnectorNotes(name) {
  var notes = document.getElementById('cnotes_' + name).value;
  var tags = document.getElementById('ctags_' + name).value.split(',').map(function(x){ return x.trim(); }).filter(Boolean);
  var r = await api('/api/connectors/update', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name, notes: notes, tags: tags }) });
  if (r.error) return alert(r.error);
  load();
}
// ملاحظة: فورم «إضافة connector» اتشال من الواجهة — الـ connectors
// الحقيقية بتتضاف من شاشة Settings→Connectors في Cowork، وتسجيلها هنا
// بيحصل عبر Claude (dashboard_add_connector) لما يحتاج. الـ endpoint
// نفسه لسه موجود للاستخدام البرمجي.
async function deleteConnector(name) {
  if (!confirm(t('connDeleteConfirm') + '\\n\\n' + name)) return;
  var r = await api('/api/connectors/delete', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name }) });
  if (r.error) return alert(r.error);
  load();
}
async function createScheduledTask() {
  var name = document.getElementById('stName').value.trim();
  var schedule = document.getElementById('stSchedule').value.trim();
  var description = document.getElementById('stDescription').value.trim();
  var connectors = Array.prototype.slice.call(document.querySelectorAll('.stConnCheck:checked')).map(function(el){ return el.value; });
  if (!name || !schedule || !description) return alert(t('taskNeedsBoth'));
  var r = await api('/api/scheduled-tasks/create', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name: name, schedule: schedule, description: description, connectors: connectors }) });
  if (r.error) return alert(r.error);
  document.getElementById('stName').value = '';
  document.getElementById('stSchedule').value = '';
  document.getElementById('stDescription').value = '';
  load();
}
async function setScheduledStatus(id, status) {
  var r = await api('/api/scheduled-tasks/' + encodeURIComponent(id) + '/status', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ status: status }) });
  if (r.error) return alert(r.error);
  load();
}

// ═══ إجراءات الإشعارات ══════════════════════════════════════════════
async function setNotificationRead(id, read) {
  var r = await api('/api/notifications/' + encodeURIComponent(id) + '/' + (read ? 'read' : 'unread'), { method: 'POST' });
  if (r.error) return alert(r.error);
  load();
}

async function deleteNotification(id) {
  var r = await api('/api/notifications/' + encodeURIComponent(id) + '/delete', { method: 'POST' });
  if (r.error) return alert(r.error);
  load();
}

async function markAllNotificationsRead() {
  var r = await api('/api/notifications/read-all', { method: 'POST' });
  if (r.error) return alert(r.error);
  load();
}

async function saveNotifyConfig() {
  var kinds = {};
  Array.prototype.forEach.call(document.querySelectorAll('.ntKindCheck'), function(c) { kinds[c.value] = c.checked; });
  var r = await api('/api/notifications/config', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      slack: { enabled: document.getElementById('ntSlackEnabled').checked },
      kinds: kinds,
      tokenBudgetThresholdPct: Number(document.getElementById('ntThreshold').value) || 200,
      dedupeMinutes: Number(document.getElementById('ntDedupe').value) || 0
    })
  });
  if (r.error) return alert(r.error);
  load();
}

load();
setInterval(load, 15000);
</script>
</body>
</html>`;

// ─── صفحة About — دليل البداية الكامل (استاتيك، مفيش API نداءات) ────────
// معلومات الصفحة دي مصدرها ARCHITECTURE.md + config/SETUP.md +
// config/.env.example + package.json — مش مخترعة. لو أي حاجة اتغيّرت
// في الملفات دي، لازم تتحدّث هنا كمان يدوي (مفيش auto-sync).

const ABOUT_HTML = `<!doctype html>
<html lang="ar" dir="rtl" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>CAIOS — About & Setup</title>
<style>
${BASE_CSS}

  /* ═══ خاص بصفحة About ════════════════════════════════════════════ */
  #progressBar {
    position: fixed; top: 0; inset-inline-start: 0; height: 2px; width: 0%;
    background: linear-gradient(90deg, var(--accent), var(--purple), var(--pink));
    z-index: 999; transition: width .1s linear;
  }
  .about-nav { display: flex; gap: 2px; flex-wrap: wrap; }
  .about-nav a {
    color: var(--text-dim); text-decoration: none; font-size: 12px; padding: 6px 11px;
    border-radius: 8px; transition: all .15s ease; font-weight: 600;
  }
  .about-nav a:hover { color: var(--text); background: var(--surface-2); }

  /* هيرو بعمق 3D — الطبقات بتتحرك بسرعات مختلفة مع الماوس */
  .hero { position: relative; padding: 96px clamp(16px,6vw,80px) 76px; text-align: center; overflow: hidden; perspective: 1000px; }
  .hero > * { position: relative; z-index: 2; }
  .blob { position: absolute; border-radius: 50%; filter: blur(76px); z-index: 0; will-change: transform; }
  :root[data-theme="dark"] .blob { opacity: .30; }
  :root[data-theme="light"] .blob { opacity: .18; }
  .blob.b1 { width: 400px; height: 400px; background: var(--accent); top: -130px; inset-inline-end: -70px; }
  .blob.b2 { width: 340px; height: 340px; background: var(--purple); bottom: -150px; inset-inline-start: -60px; }
  .blob.b3 { width: 260px; height: 260px; background: var(--teal); top: 42%; inset-inline-start: 32%; }
  .hero-kicker {
    display: inline-flex; align-items: center; gap: 7px; background: var(--surface);
    border: 1px solid var(--border); padding: 6px 15px; border-radius: 999px;
    font-size: 11.5px; color: var(--accent-text); margin-bottom: 20px; font-weight: 650;
  }
  .hero h1 {
    font-size: clamp(30px,5.4vw,54px); margin: 0 0 8px; font-weight: 900; letter-spacing: -1.6px;
    line-height: 1.08;
  }
  .hero .h1-sub {
    font-size: clamp(15px,2vw,21px); font-weight: 750; letter-spacing: -.4px; margin-bottom: 16px;
    background: linear-gradient(135deg, var(--accent), var(--purple), var(--pink));
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
  }
  .hero p.lead { color: var(--text-dim); font-size: 14.5px; max-width: 620px; margin: 0 auto 28px; }
  .hero .cta { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
  .btn-lg {
    display: inline-flex; align-items: center; gap: 8px; text-decoration: none; cursor: pointer;
    padding: 12px 24px; border-radius: 11px; font-weight: 750; font-size: 13.5px;
    border: none; font-family: inherit; transition: all .18s ease;
  }
  .btn-lg.primary { background: linear-gradient(135deg, var(--accent), var(--purple)); color: #fff; box-shadow: var(--shadow); }
  .btn-lg.primary:hover { transform: translateY(-2px); box-shadow: var(--glow); }
  .btn-lg.ghost { background: var(--surface); color: var(--text); border: 1px solid var(--border); }
  .btn-lg.ghost:hover { border-color: var(--accent); color: var(--accent-text); transform: translateY(-2px); }

  section.about-sec { padding: 62px clamp(16px,6vw,80px); max-width: 1180px; margin: 0 auto; }
  .sec-head { text-align: center; margin-bottom: 46px; }
  .sec-head .eyebrow {
    color: var(--accent-text); font-size: 11.5px; font-weight: 800; text-transform: uppercase;
    letter-spacing: 1.2px; margin-bottom: 9px; display: block;
  }
  .sec-head h2 { font-size: clamp(22px,3.4vw,33px); margin: 0 0 11px; font-weight: 850; letter-spacing: -.8px; }
  .sec-head p { color: var(--text-dim); max-width: 580px; margin: 0 auto; font-size: 14px; }

  /* طبقات المعمارية */
  .layers { display: flex; flex-direction: column; gap: 9px; max-width: 620px; margin: 0 auto; perspective: 1100px; }
  .layer {
    background: var(--surface); border: 1px solid var(--border); border-radius: 13px;
    padding: 15px 19px; display: flex; align-items: center; gap: 14px;
    transition: transform .25s ease, border-color .2s ease, box-shadow .25s ease;
    transform-style: preserve-3d;
  }
  .layer:hover {
    border-color: var(--accent); box-shadow: var(--shadow);
    transform: translateZ(20px) rotateX(4deg);
  }
  .layer .emoji { font-size: 21px; flex-shrink: 0; }
  .layer b { display: block; font-size: 13.5px; }
  .layer span { color: var(--text-dim); font-size: 12px; }
  .layer-arrow { text-align: center; color: var(--border-strong); font-size: 15px; line-height: 1; }

  /* رحلة التركيب */
  .journey { position: relative; padding-inline-start: 56px; max-width: 780px; margin: 0 auto; }
  .journey::before {
    content: ''; position: absolute; inset-inline-start: 21px; top: 8px; bottom: 8px; width: 2px;
    background: repeating-linear-gradient(to bottom, var(--accent) 0 9px, transparent 9px 18px);
    border-radius: 4px; opacity: .5;
  }
  .step { position: relative; margin-bottom: 28px; }
  .step-num {
    position: absolute; inset-inline-start: -56px; top: 2px; width: 44px; height: 44px;
    border-radius: 14px; color: #fff; font-weight: 850; font-size: 15px;
    display: grid; place-items: center; z-index: 2;
    background: linear-gradient(135deg, var(--accent), var(--purple));
    box-shadow: 0 0 0 4px var(--bg), var(--shadow);
    transform: rotate(-5deg); transition: transform .3s cubic-bezier(.34,1.56,.64,1);
  }
  .step:nth-child(even) .step-num { background: linear-gradient(135deg, var(--purple), var(--pink)); transform: rotate(5deg); }
  .step:hover .step-num { transform: rotate(0deg) scale(1.14); }
  .step-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 17px 21px; transition: border-color .2s ease, transform .2s ease, box-shadow .2s ease;
  }
  .step:hover .step-card { border-color: var(--border-strong); transform: translateY(-3px); box-shadow: var(--shadow); }
  .step-card h3 { margin: 0 0 9px; font-size: 15px; font-weight: 750; }
  .step-card p, .step-card li { color: var(--text-dim); font-size: 13px; margin: 5px 0; }
  .step-card ul { margin: 8px 0 0; padding-inline-start: 18px; }
  .step-card code { margin: 3px 0; }
  .done-badge {
    display: inline-flex; align-items: center; gap: 5px; background: var(--ok-bg); color: var(--ok);
    padding: 4px 11px; border-radius: 999px; font-size: 11px; font-weight: 750; margin-top: 11px;
  }

  /* كروت بتتقلب — 3D حقيقي */
  .flip-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(238px, 1fr)); gap: 17px; }
  .flip-card { perspective: 1300px; height: 198px; cursor: pointer; }
  .flip-inner {
    position: relative; width: 100%; height: 100%; transform-style: preserve-3d;
    transition: transform .65s cubic-bezier(.4,.2,.2,1);
  }
  .flip-card.flipped .flip-inner, .flip-card:hover .flip-inner { transform: rotateY(180deg); }
  .flip-front, .flip-back {
    position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden;
    border-radius: 14px; padding: 20px; border: 1px solid var(--border);
    display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
    background: var(--surface); box-shadow: var(--shadow-sm);
  }
  .flip-front .fi { font-size: 32px; margin-bottom: 11px; }
  .flip-front b { font-size: 14px; font-weight: 750; }
  .flip-front span { color: var(--text-faint); font-size: 11px; margin-top: 6px; }
  .flip-back {
    transform: rotateY(180deg); font-size: 12.5px; line-height: 1.65; overflow-y: auto;
    align-items: flex-start; text-align: start; color: var(--text-dim);
    background: var(--surface-2); border-color: var(--accent);
  }
  .flip-back b { display: block; margin-bottom: 7px; color: var(--accent-text); font-size: 12.5px; }

  /* الأوامر */
  .cmd-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(268px, 1fr)); gap: 11px; }
  .cmd-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 13px 15px; display: flex; justify-content: space-between; align-items: center; gap: 10px;
    transition: border-color .16s ease, transform .16s ease;
  }
  .cmd-card:hover { border-color: var(--accent); transform: translateY(-2px); }
  .cmd-card .txt { min-width: 0; }
  .cmd-card .txt span { color: var(--text-faint); font-size: 11px; display: block; margin-top: 4px; }
  .copy-btn {
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    border-radius: 8px; padding: 6px 11px; font-size: 11px; cursor: pointer; flex-shrink: 0;
    transition: all .15s ease; font-family: inherit; font-weight: 650;
  }
  .copy-btn:hover { background: var(--accent); color: #fff; border-color: var(--accent); }
  .copy-btn.copied { background: var(--ok); color: #fff; border-color: var(--ok); }

  /* أكورديون */
  .accordion { display: flex; flex-direction: column; gap: 9px; max-width: 880px; margin: 0 auto; }
  .acc-item { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; transition: border-color .18s ease; }
  .acc-item.open { border-color: var(--accent); }
  .acc-q {
    padding: 14px 18px; display: flex; justify-content: space-between; align-items: center;
    cursor: pointer; font-size: 13.5px; font-weight: 700; gap: 12px;
  }
  .acc-q .plus { transition: transform .28s ease; color: var(--accent-text); font-size: 17px; flex-shrink: 0; }
  .acc-item.open .acc-q .plus { transform: rotate(45deg); }
  .acc-a { max-height: 0; overflow: hidden; transition: max-height .3s ease, padding .3s ease; padding: 0 18px; color: var(--text-dim); font-size: 12.5px; }
  .acc-item.open .acc-a { max-height: 300px; padding: 0 18px 16px; }

  /* الخاتمة */
  .finale { text-align: center; padding: 84px 20px 96px; position: relative; overflow: hidden; }
  .finale > * { position: relative; z-index: 2; }
  .trophy { font-size: 58px; display: inline-block; animation: bounce 2.4s ease-in-out infinite; }
  @keyframes bounce { 0%,100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-14px) rotate(4deg); } }
  .finale h2 { font-size: clamp(24px,4vw,36px); margin: 14px 0 11px; font-weight: 900; letter-spacing: -.8px; }
  .finale p { color: var(--text-dim); max-width: 560px; margin: 0 auto 26px; font-size: 14px; }
  .confetti { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 0; }
  .confetti span { position: absolute; top: -24px; animation: fall linear infinite; }
  @keyframes fall { to { transform: translateY(112vh) rotate(400deg); } }
</style>
</head>
<body>
<div id="progressBar"></div>
<canvas id="glCanvas"></canvas>
<div class="page">

<div class="topbar">
  <div class="brand">
    <div class="brand-mark">⬢</div>
    <div class="brand-txt"><b>CAIOS</b><span>Claude AI OS</span></div>
  </div>
  <nav class="about-nav">
    <a href="#overview" data-i18n="navOverview"></a>
    <a href="#journey" data-i18n="navJourney"></a>
    <a href="#features" data-i18n="navFeatures"></a>
    <a href="#commands" data-i18n="navCommands"></a>
    <a href="#trouble" data-i18n="navTrouble"></a>
  </nav>
  <div class="topbar-right">
    <a class="nav-link plain" href="/"><span>←</span> <span data-i18n="backToDashboard"></span></a>
    <button class="lang-btn" id="langBtn" onclick="toggleLang()" data-i18n-title="langToggle">EN</button>
    <button class="icon-btn" id="themeBtn" onclick="toggleTheme()" data-i18n-title="themeToggle">☀</button>
  </div>
</div>

<div class="hero">
  <div class="blob b1" data-depth="14"></div>
  <div class="blob b2" data-depth="22"></div>
  <div class="blob b3" data-depth="30"></div>
  <span class="hero-kicker">✦ <span data-i18n="heroKicker"></span></span>
  <h1>CAIOS</h1>
  <div class="h1-sub" data-i18n="heroTitle"></div>
  <p class="lead" data-i18n="heroDesc"></p>
  <div class="cta">
    <a class="btn-lg primary" href="#journey"><span data-i18n="heroCta1"></span> <span>🚀</span></a>
    <a class="btn-lg ghost" href="#features" data-i18n="heroCta2"></a>
  </div>
</div>

<section class="about-sec" id="overview">
  <div class="sec-head reveal">
    <span class="eyebrow" data-i18n="ovEyebrow"></span>
    <h2 data-i18n="ovTitle"></h2>
    <p data-i18n="ovDesc"></p>
  </div>
  <div class="layers reveal">
    <div class="layer"><span class="emoji">🧑‍💼</span><div><b data-i18n="layer1"></b><span data-i18n="layer1d"></span></div></div>
    <div class="layer-arrow">↓</div>
    <div class="layer"><span class="emoji">🔌</span><div><b data-i18n="layer2"></b><span data-i18n="layer2d"></span></div></div>
    <div class="layer-arrow">↓</div>
    <div class="layer"><span class="emoji">🧠</span><div><b data-i18n="layer3"></b><span data-i18n="layer3d"></span></div></div>
    <div class="layer-arrow">↓</div>
    <div class="layer"><span class="emoji">💾</span><div><b data-i18n="layer4"></b><span data-i18n="layer4d"></span></div></div>
  </div>
</section>

<section class="about-sec" id="journey">
  <div class="sec-head reveal">
    <span class="eyebrow" data-i18n="jEyebrow"></span>
    <h2 data-i18n="jTitle"></h2>
    <p data-i18n="jDesc"></p>
  </div>
  <div class="journey">
    <div class="step reveal"><div class="step-num">1</div><div class="step-card">
      <h3>🧰 <span data-i18n="s1t"></span></h3>
      <ul>
        <li data-i18n="s1a"></li>
        <li><span data-i18n="s1b"></span> — <code>node -v</code></li>
        <li data-i18n="s1c"></li>
        <li data-i18n="s1d"></li>
        <li data-i18n="s1e"></li>
      </ul>
    </div></div>
    <div class="step reveal"><div class="step-num">2</div><div class="step-card">
      <h3>📥 <span data-i18n="s2t"></span></h3>
      <p data-i18n="s2d"></p>
      <p><code>D:\\caios-workspace</code></p>
      <p data-i18n="s2d2"></p>
    </div></div>
    <div class="step reveal"><div class="step-num">3</div><div class="step-card">
      <h3>📦 <span data-i18n="s3t"></span></h3>
      <p data-i18n="s3d"></p>
      <p><code>cd D:\\caios-workspace</code></p>
      <p><code>npm install</code></p>
    </div></div>
    <div class="step reveal"><div class="step-num">4</div><div class="step-card">
      <h3>🔑 <span data-i18n="s4t"></span></h3>
      <p data-i18n="s4d"></p>
      <p><code>VAULT_PATH=D:\\caios-workspace\\vault</code></p>
      <p data-i18n="s4d2"></p>
    </div></div>
    <div class="step reveal"><div class="step-num">5</div><div class="step-card">
      <h3>🔗 <span data-i18n="s5t"></span></h3>
      <p data-i18n="s5d"></p>
      <p><code>"obsidian": { "command": "node", "args": ["D:/caios-workspace/mcp-servers/obsidian-mcp/index.js"], "env": { "VAULT_PATH": "D:/caios-workspace/vault" } }</code></p>
      <p data-i18n="s5d2"></p>
    </div></div>
    <div class="step reveal"><div class="step-num">6</div><div class="step-card">
      <h3>🗂️ <span data-i18n="s6t"></span></h3>
      <p data-i18n="s6d"></p>
      <p><code>D:\\caios-workspace\\vault</code></p>
    </div></div>
    <div class="step reveal"><div class="step-num">7</div><div class="step-card">
      <h3>🧪 <span data-i18n="s7t"></span></h3>
      <p data-i18n="s7d"></p>
      <p><code>npm run mode</code> — <span data-i18n="s7a"></span></p>
      <p><code>npm test</code> — <span data-i18n="s7b"></span></p>
      <p><code>npm run integration</code> — <span data-i18n="s7c"></span></p>
      <p><code>npm run qa</code> — <span data-i18n="s7d2"></span></p>
    </div></div>
    <div class="step reveal"><div class="step-num">8</div><div class="step-card">
      <h3>🖥️ <span data-i18n="s8t"></span></h3>
      <p><code>npm run dashboard:control</code></p>
      <p data-i18n="s8d"></p>
    </div></div>
    <div class="step reveal"><div class="step-num">9</div><div class="step-card">
      <h3>💬 <span data-i18n="s9t"></span></h3>
      <p data-i18n="s9d"></p>
    </div></div>
    <div class="step reveal"><div class="step-num">10</div><div class="step-card">
      <h3>🎉 <span data-i18n="s10t"></span></h3>
      <p data-i18n="s10d"></p>
      <span class="done-badge">✓ <span data-i18n="s10badge"></span></span>
    </div></div>
  </div>
</section>

<section class="about-sec" id="features">
  <div class="sec-head reveal">
    <span class="eyebrow" data-i18n="fEyebrow"></span>
    <h2 data-i18n="fTitle"></h2>
    <p data-i18n="fDesc"></p>
  </div>
  <div class="flip-grid reveal" id="flipGrid"></div>
</section>

<section class="about-sec" id="commands">
  <div class="sec-head reveal">
    <span class="eyebrow" data-i18n="cEyebrow"></span>
    <h2 data-i18n="cTitle"></h2>
    <p data-i18n="cDesc"></p>
  </div>
  <div class="cmd-grid reveal" id="cmdGrid"></div>
</section>

<section class="about-sec" id="trouble">
  <div class="sec-head reveal">
    <span class="eyebrow" data-i18n="tEyebrow"></span>
    <h2 data-i18n="tTitle"></h2>
  </div>
  <div class="accordion reveal" id="accordion"></div>
</section>

<div class="finale">
  <div class="confetti" id="confetti"></div>
  <span class="trophy">🏆</span>
  <h2 data-i18n="finTitle"></h2>
  <p data-i18n="finDesc"></p>
  <a class="btn-lg primary" href="/">🖥️ <span data-i18n="finCta"></span></a>
</div>

<footer class="foot">CAIOS · Claude AI Operating System · Personal Edition</footer>
</div>

<script>
var I18N_DATA = ${JSON.stringify({ ...I18N, ...ABOUT_I18N })};
${BASE_JS}

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

// ═══ محتوى بيتبني من القاموس — فيعيد نفسه لما اللغة تتغيّر ═══════════
var FEATURES = [
  { i:'🧠', k:'f1' }, { i:'🧑‍🤝‍🧑', k:'f2' }, { i:'🗂️', k:'f3' }, { i:'🔌', k:'f4' },
  { i:'⏰', k:'f5' }, { i:'📣', k:'f6' }, { i:'🔒', k:'f7' }, { i:'📦', k:'f8' }
];
var COMMANDS = [
  { c:'npm run mode', k:'c1' },
  { c:'npm test', k:'c2' },
  { c:'npm run integration', k:'c3' },
  { c:'npm run qa', k:'c4' },
  { c:'npm run dashboard:control', k:'c5' },
  { c:'npm run context:write', k:'c6' },
  { c:'npm run project:new', k:'c7' },
  { c:'npm run team:doctor', k:'c8' }
];
var FAQ = [ ['q1','a1'], ['q2','a2'], ['q3','a3'], ['q4','a4'], ['q5','a5'], ['q6','a6'] ];

function buildContent() {
  document.getElementById('flipGrid').innerHTML = FEATURES.map(function(f) {
    return '<div class="flip-card" onclick="this.classList.toggle(\\'flipped\\')">' +
      '<div class="flip-inner">' +
        '<div class="flip-front"><div class="fi">' + f.i + '</div><b>' + esc(t(f.k)) + '</b><span>' + esc(t(f.k + 's')) + '</span></div>' +
        '<div class="flip-back"><b>' + esc(t(f.k)) + '</b>' + esc(t(f.k + 'b')) + '</div>' +
      '</div></div>';
  }).join('');

  document.getElementById('cmdGrid').innerHTML = COMMANDS.map(function(x) {
    return '<div class="cmd-card"><div class="txt"><code>' + esc(x.c) + '</code><span>' + esc(t(x.k)) + '</span></div>' +
      '<button class="copy-btn" onclick="copyCmd(this,\\'' + esc(x.c) + '\\')">' + esc(t('copy')) + '</button></div>';
  }).join('');

  document.getElementById('accordion').innerHTML = FAQ.map(function(p) {
    return '<div class="acc-item"><div class="acc-q" onclick="this.parentElement.classList.toggle(\\'open\\')">' +
      '<span>' + esc(t(p[0])) + '</span><span class="plus">+</span></div>' +
      '<div class="acc-a">' + esc(t(p[1])) + '</div></div>';
  }).join('');

  enableReveal();
}

function copyCmd(btn, text) {
  navigator.clipboard.writeText(text).then(function() {
    btn.textContent = '✓ ' + t('copied');
    btn.classList.add('copied');
    setTimeout(function() { btn.textContent = t('copy'); btn.classList.remove('copied'); }, 1600);
  });
}

// المحتوى المبني بيتعاد بناؤه مع كل تغيير لغة
window.__afterLangChange = buildContent;

// ═══ شريط التقدّم + parallax للهيرو ═════════════════════════════════
window.addEventListener('scroll', function() {
  var h = document.documentElement;
  var pct = h.scrollTop / (h.scrollHeight - h.clientHeight) * 100;
  document.getElementById('progressBar').style.width = pct + '%';
});

var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reducedMotion) {
  document.addEventListener('mousemove', function(e) {
    var cx = (e.clientX / window.innerWidth - 0.5);
    var cy = (e.clientY / window.innerHeight - 0.5);
    document.querySelectorAll('.blob').forEach(function(b) {
      var d = parseFloat(b.getAttribute('data-depth')) || 10;
      b.style.transform = 'translate3d(' + (cx * d) + 'px,' + (cy * d) + 'px,0)';
    });
  });
}

// ═══ كونفيتي ═══════════════════════════════════════════════════════
(function() {
  var el = document.getElementById('confetti');
  var emojis = ['🎉','✨','🎊','⭐','💫'];
  for (var i = 0; i < 22; i++) {
    var s = document.createElement('span');
    s.textContent = emojis[Math.floor(Math.random() * emojis.length)];
    s.style.insetInlineStart = (Math.random() * 100) + '%';
    s.style.animationDuration = (4.5 + Math.random() * 4) + 's';
    s.style.animationDelay = (Math.random() * 6) + 's';
    s.style.fontSize = (13 + Math.random() * 14) + 'px';
    el.appendChild(s);
  }
})();

document.addEventListener('DOMContentLoaded', buildContent);
</script>
</body>
</html>`;
