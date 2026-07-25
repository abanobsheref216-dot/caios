/**
 * CAIOS — Dashboard MCP Server
 *
 * بيدّي Claude نفسه نفس التحكم اللي لوحة التحكم بتديه للمتصفح — من
 * غير ما يحتاج يعدّي عبر `bash`/`curl`. نفس المنطق بالظبط
 * (`bin/lib/dashboardControl.js`)، طبقتين واجهة بس: HTTP للمتصفح،
 * MCP tools للـ AI.
 *
 * ⚠️ مفيش تنفيذ حر لمدخل — `run_script` بيقبل بس مفاتيح من
 * `ALLOWED_SCRIPTS` (نفس whitelist لوحة التحكم). الـ tool مش بياخد
 * أمر shell حر.
 */

import path from "path";
import { fileURLToPath } from "url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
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
  createPublishRequest,
  setPublishRequestStatus,
  PUBLISH_REQUEST_STATUSES,
  getConnectors,
  setConnectorOverride,
  upsertManualConnector,
  deleteManualConnector,
  listScheduledTasks,
  createScheduledTaskRequest,
  linkScheduledTask,
  setScheduledTaskStatus,
  reportScheduledTaskRun,
  SCHEDULED_TASK_STATUSES,
  listWorkerDetails,
  addWorker,
  removeWorker,
  currentWorkers,
  ALLOWED_SCRIPTS,
} from "../../bin/lib/dashboardControl.js";
import { getTokenBudget, reduceConsumption, projectReduction } from "../../bin/lib/tokenBudget.js";
import {
  listNotifications,
  listPendingSlack,
  notificationSummary,
  createNotification,
  markNotificationRead,
  markAllRead,
  setSlackDelivery,
  formatSlackMessage,
  readNotifyConfig,
  writeNotifyConfig,
  pruneNotifications,
  NOTIFICATION_KINDS,
  DELIVERY_STATUSES,
} from "../../bin/lib/notifications.js";
import { compressFile, restoreFile, LEVELS } from "../../bin/lib/compress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.CAIOS_ROOT || path.resolve(__dirname, "..", "..");

const ok = (obj) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (err) => ({ content: [{ type: "text", text: `❌ ${err?.message ?? err}` }], isError: true });

const TOOLS = [
  {
    name: "dashboard_get_status",
    description:
      "حالة حقيقية للبنية التحتية دلوقتي: solo/team/blocked، حالة git، عدد سطور " +
      "memory/context.md، حالة Brain (execution + كل عامل)، قايمة البروجيكتس، وقايمة " +
      "TASKS.md كاملة. نفس البيانات اللي لوحة التحكم في المتصفح بتوريها.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_run_script",
    description:
      "شغّل سكربت مسموح وارجع الـ stdout/stderr الحقيقي. الخيارات: " +
      Object.keys(ALLOWED_SCRIPTS).join(", ") +
      ". مفيش تنفيذ حر — اسم مش في القايمة دي بيترفض.",
    inputSchema: {
      type: "object",
      properties: {
        script: { type: "string", enum: Object.keys(ALLOWED_SCRIPTS) },
      },
      required: ["script"],
    },
  },
  {
    name: "dashboard_toggle_task",
    description:
      "بدّل حالة checkbox في TASKS.md (checked/unchecked) — بالكتابة المباشرة في الملف. " +
      "استخدم dashboard_get_status الأول عشان تعرف رقم السطر (line) بتاع البند.",
    inputSchema: {
      type: "object",
      properties: { line: { type: "number", description: "رقم السطر (0-indexed) زي ما راجع من dashboard_get_status" } },
      required: ["line"],
    },
  },
  {
    name: "dashboard_set_execution",
    description:
      "غيّر وضع تنفيذ Brain في brain/MASTER.md مباشرة: —, idle, claude-solo, team-partial, team.",
    inputSchema: {
      type: "object",
      properties: { execution: { type: "string", enum: ["—", "idle", "claude-solo", "team-partial", "team"] } },
      required: ["execution"],
    },
  },
  {
    name: "dashboard_set_worker",
    description:
      "غيّر حالة عامل Brain (idle/assigned/done/cancelled) — بيكتب في " +
      "brain/workers/<عامل>.task.md وبيعمل مرآة في brain/MASTER.md (الجدول + active_workers[]).",
    inputSchema: {
      type: "object",
      properties: {
        // 🔴 مش enum ثابتة — العمال بقوا ديناميك من brain/workers.json.
        //    التحقق بيحصل في dashboardControl مقابل السجل الحالي.
        worker: { type: "string", description: "اسم عامل من dashboard_list_workers" },
        status: { type: "string", enum: ["idle", "assigned", "done", "cancelled"] },
      },
      required: ["worker", "status"],
    },
  },
  {
    name: "dashboard_new_project",
    description: "أنشئ بروجيكت جديد (projects/<slug>/ + نوتة في vault/projects/) عبر bin/new-project.js --write.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        kind: { type: "string", enum: ["general", "research", "code", "content"] },
      },
      required: ["name"],
    },
  },
  {
    name: "dashboard_get_mcp_servers",
    description: "قايمة الـ MCP servers المسجّلة في config/claude_desktop_config.json (مرجعي، من غير توكنز).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_get_vault_stats",
    description: "إحصائيات vault: عدد الـ notes، عدد بروجيكتس، عدد session notes.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_get_git_detail",
    description: "تفاصيل git أوسع من dashboard_get_status: قايمة الملفات المعدّلة كاملة + آخر 8 commits.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_git_commit",
    description:
      "git add -A ثم git commit -m <message>. مفيش push ومفيش force. الرسالة إجبارية.",
    inputSchema: {
      type: "object",
      properties: { message: { type: "string" } },
      required: ["message"],
    },
  },
  {
    name: "dashboard_add_task",
    description: "ضيف بند جديد (checkbox) في TASKS.md تحت قسم موجود بالاسم.",
    inputSchema: {
      type: "object",
      properties: {
        section: { type: "string", description: "جزء من عنوان القسم، مثال: 'معلّق' أو 'تنضيف'" },
        text: { type: "string" },
      },
      required: ["section", "text"],
    },
  },
  {
    name: "dashboard_create_publish_request",
    description:
      "🔴 اكتب طلب نشر جديد (حالة pending) — مش نشر فعلي. استخدمها لما أبانوب يطلب " +
      "منك تنشر حاجة على السوشيال ميديا: جهّز النص الكامل، المنصة، وأي تفاصيل (ميديا، " +
      "ملاحظات)، واكتب الطلب هنا. أبانوب هيوافق أو يرفض من الداشبورد بنفسه. مفيش نداء " +
      "SocialBu فعلي من الأداة دي — لو حاولت تنشر مباشرة من غير الخطوة دي أو من غير " +
      "موافقة صريحة في الشات، ده مخالفة لقاعدة النشر في CLAUDE.md.",
    inputSchema: {
      type: "object",
      properties: {
        platform: { type: "string", description: "مثال: 'Instagram Business', 'X (Twitter)', 'Facebook Page'" },
        text: { type: "string", description: "نص المنشور الكامل بالظبط زي ما هيتنشر" },
        charLimit: { type: "number", description: "حد حروف المنصة (من dashboard_get_social_snapshot) — لو مش معروف سيبه" },
        accountId: { type: "number" },
        media: {
          type: "array",
          description: "وصف أي ميديا مرفقة (صورة/فيديو) — مسار أو رابط + ملاحظة",
          items: { type: "object", properties: { type: { type: "string" }, url: { type: "string" }, note: { type: "string" } } },
        },
        scheduledFor: { type: "string", description: "ISO date لو مجدول، وإلا سيبه فاضي للنشر فوري بعد الموافقة" },
        notes: { type: "string", description: "سياق للمراجعة — ليه النص ده، أي تنبيهات" },
      },
      required: ["platform", "text"],
    },
  },
  {
    name: "dashboard_list_publish_requests",
    description:
      "قايمة كل طلبات النشر بحالاتها (pending/approved/rejected/published/failed). " +
      "🔴 استخدمها في بداية أي محادثة عن السوشيال ميديا — لو فيه طلب status=approved " +
      "ولسه مش published، ده معناه أبانوب وافق من الداشبورد وبينتظر منك تنشره فعلي عبر " +
      "أدوات SocialBu، وبعدين تعلّم الطلب published (مع socialbuPostId) أو failed " +
      "(مع publishError) عبر dashboard_set_publish_request_status.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", enum: PUBLISH_REQUEST_STATUSES, description: "فلترة اختيارية بحالة واحدة" } },
    },
  },
  {
    name: "dashboard_set_publish_request_status",
    description:
      "غيّر حالة طلب نشر. استخدمها بعد ما تنشر فعلي (published + socialbuPostId)، أو " +
      "لو النشر فشل (failed + publishError). مفيش داعي تستخدمها لـ approved/rejected — " +
      "دول بيتحطوا من زرارات الداشبورد مباشرة.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: PUBLISH_REQUEST_STATUSES },
        socialbuPostId: { type: ["string", "number"], description: "لو status=published" },
        publishError: { type: "string", description: "لو status=failed" },
      },
      required: ["id", "status"],
    },
  },
  {
    name: "dashboard_get_social_snapshot",
    description:
      "لقطة (snapshot) آخر بيانات SocialBu الحقيقية — الحسابات المتصلة، الإحصائيات " +
      "الأساسية (متابعين/فانز)، وحد الحروف لكل منصة. دي مش نداء حي لـ SocialBu API — " +
      "لقطة اتكتبت آخر مرة Claude استخدم أدوات SocialBu المتصلة فعلياً وحدّثها. " +
      "لو محتاج بيانات أحدث: استخدم أدوات SocialBu (list_accounts, get_stats_overview, " +
      "get_account_metrics) مباشرة، وبعدين اكتب اللقطة تاني في vault/social/socialbu-snapshot.json.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_get_token_budget",
    description:
      "تقدير تقريبي (مش عدّاد رسمي) لعدد التوكنز في CLAUDE.md + الملفات اللي البروتوكول " +
      "بيقول اقراها كل سيشن (memory/context.md, memory/preferences.md, brain/identity/claude.md, " +
      "brain/MASTER.md, آخر SESSION_XX_learned.md). بيرجّع نسبة مقابل هدف تقريبي وقايمة " +
      "أي ملف محتاج ضغط دلالي (مش مجرد مسافات).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_reduce_consumption",
    description:
      "قلّل استهلاك التوكنز بمستوى محدد. `safe` = مسافات بس. `medium` = + نقل الأقسام " +
      "المرجعية من CLAUDE.md لملف مرجع (مفيش فقدان — كل حرف لسه موجود، بس مش بيتحمّل " +
      "كل رسالة؛ ده أكبر مكسب). `ultra` = + شيل حشو لغوي بقواعد ثابتة. كل مستوى بياخد " +
      "نسخة أصلية قبل أي كتابة فكله قابل للعكس. استخدم dashboard_project_reduction الأول " +
      "عشان تشوف التوفير المتوقع قبل ما تختار.",
    inputSchema: {
      type: "object",
      properties: { level: { type: "string", enum: LEVELS, description: "افتراضي: safe" } },
    },
  },
  {
    name: "dashboard_project_reduction",
    description:
      "توقّع التوفير لكل مستوى ضغط **من غير أي كتابة**. بيرجّع لكل مستوى: توفير الضغط، " +
      "توفير الإخراج، الإجمالي، والأقسام اللي هتتنقل. استخدمه قبل dashboard_reduce_consumption.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_compress_file",
    description:
      "اضغط **أي** ملف نصي بمستوى محدد (safe/medium/ultra). الجوهر محمي بالبنية: كود، " +
      "روابط، مسارات، أرقام، جداول، wikilinks، علامات الحالة، frontmatter — كلها بتتشال " +
      "قبل الضغط وبترجع بعده. فيه فحص سلامة بيقارن الجوهر قبل وبعد، ولو فشل **مفيش كتابة**. " +
      "بياخد نسخة أصلية `<name>.original.<ext>` أول مرة بس. استخدم dryRun عشان تشوف " +
      "التوفير من غير تعديل.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "مسار الملف نسبةً لجذر المشروع" },
        level: { type: "string", enum: LEVELS },
        dryRun: { type: "boolean", description: "احسب بس من غير كتابة" },
      },
      required: ["path"],
    },
  },
  {
    name: "dashboard_restore_file",
    description: "رجّع ملف من نسخته الأصلية (`<name>.original.<ext>`) — عكس كامل لأي ضغط اتعمل عليه.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "مسار الملف نسبةً لجذر المشروع" } },
      required: ["path"],
    },
  },
  {
    name: "dashboard_list_workers",
    description:
      "قايمة عمال الفريق الحاليين بتفاصيلهم (الاسم، الدور، أمر الفحص). العمال بقوا " +
      "ديناميك من `brain/workers.json` — مش مكتوبين في الكود.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_add_worker",
    description:
      "ضيف أداة جديدة للفريق **وولّد كل بنيتها تلقائيًا**: brain/identity/<اسم>.md (دستور " +
      "الدور)، brain/workers/<اسم>.task.md (حالة idle)، brain/bus/<اسم>/، وتسجيل في " +
      "brain/workers.json وMASTER.md وownership.md. أي أداة تقدر تبقى عامل — مش بس " +
      "codex/cursor/agy. الاسم بيتحوّل لحروف صغيرة تلقائيًا.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "حروف إنجليزي صغيرة/أرقام/شرطة" },
        role: { type: "string", description: "مثال: 'Worker / Research Assistant'" },
        probe: { type: "string", description: "أمر التأكد إنها موجودة، افتراضي '<اسم> --version'" },
      },
      required: ["name"],
    },
  },
  {
    name: "dashboard_remove_worker",
    description:
      "قاعِد عامل من الفريق النشط. **مبيمسحش ملفاته** — بيعلّمه retired بس عشان تاريخه " +
      "وتقاريره يفضلوا (نفس منطق RETIRED_WORKERS في shared/team.js).",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "dashboard_get_connectors",
    description:
      "قايمة الـ connectors (MCP servers) مع طبقة التحكم المحلية: enabled (تفعيل/تعطيل تنظيمي — " +
      "مبيقطعش الاتصال الفعلي، بس بيسجّل نية أبانوب)، notes، tags. 🔴 لو connector معطّل هنا " +
      "(enabled=false)، احترم القرار — متستخدمهوش في مهمة جديدة أو مهمة مجدولة إلا لو أبانوب قال صراحة.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "dashboard_set_connector",
    description:
      "حدّث تفعيل/ملاحظات/تاجز/تصنيف connector معيّن — سواء نوع mcp (سيرفر محلي في " +
      "config/claude_desktop_config.json) أو نوع app (connector حساب Cowork زي Figma/Gmail/Notion " +
      "متسجّل هنا يدوي). لو الاسم مش موجود في أي منهم، هيتضاف كـ app connector جديد تلقائيًا.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        enabled: { type: "boolean" },
        notes: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        category: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "dashboard_add_connector",
    description:
      "سجّل connector من نوع 'app' (زي اللي ظاهر في شاشة Settings→Connectors جوّه Cowork — " +
      "Adobe, Airtable, Figma, Gmail, Google Drive/Calendar, Notion, Slack, GitHub...). ده تسجيل " +
      "للمتابعة والتصنيف والربط بمهام مجدولة بس — مفيش إضافة اتصال فعلي، الاتصال الحقيقي بيتضاف " +
      "من شاشة الإعدادات في التطبيق نفسه.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        category: { type: "string", description: "مثال: design, dev, productivity" },
        notes: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["name"],
    },
  },
  {
    name: "dashboard_delete_connector",
    description: "احذف connector من نوع 'app' من التتبع المحلي (مش من نوع mcp — ده مصدره config file).",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "dashboard_list_scheduled_tasks",
    description:
      "قايمة طلبات المهام المجدولة بحالاتها (pending/linked/paused/cancelled/failed). " +
      "🔴 نادِ الأداة دي في بداية أي محادثة عن automation/scheduled tasks. فيه طلب " +
      "status=pending؟ معناه أبانوب عرّف مهمة من الداشبورد وبينتظر منك تربطها فعليًا: " +
      "(1) تأكد إن أي connector مطلوب في الطلب مفعّل عبر dashboard_get_connectors، " +
      "(2) نادِ mcp__scheduled-tasks__create_scheduled_task فعليًا بنفس الاسم/الجدولة/الوصف، " +
      "(3) نادِ dashboard_link_scheduled_task بالـ id الحقيقي اللي رجع. " +
      "فيه طلب status=paused أو cancelled وليه linkedTaskId؟ يبقى محتاج توقف/تلغي المهمة " +
      "الحقيقية المقابلة عبر mcp__scheduled-tasks__update_scheduled_task أو delete_scheduled_task.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", enum: SCHEDULED_TASK_STATUSES, description: "فلترة اختيارية بحالة واحدة" } },
    },
  },
  {
    name: "dashboard_create_scheduled_task",
    description:
      "اكتب طلب مهمة مجدولة جديد (حالة pending) — مش جدولة فعلية. استخدمها لو أبانوب طلب " +
      "منك تجدول حاجة وأنت اللي بتعرّف تفاصيلها بدل ما تتعرّف من الداشبورد. بعد الكتابة هنا " +
      "كمّل بنفس مسار dashboard_list_scheduled_tasks: اربطها فعليًا بـ mcp__scheduled-tasks ثم " +
      "dashboard_link_scheduled_task.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string", description: "إيه بالظبط المطلوب تنفيذه لما المهمة تشتغل" },
        schedule: { type: "string", description: "وصف الجدولة أو cron expression" },
        connectors: { type: "array", items: { type: "string" }, description: "أسماء الـ connectors اللي المهمة هتحتاجهم" },
      },
      required: ["name", "description", "schedule"],
    },
  },
  {
    name: "dashboard_link_scheduled_task",
    description:
      "اربط طلب مهمة مجدولة (pending) بالمهمة الحقيقية اللي أنشأتها بـ " +
      "mcp__scheduled-tasks__create_scheduled_task — بيحوّل الحالة لـ linked ويخزّن الـ id الحقيقي.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "id طلب المهمة هنا في الداشبورد" },
        linkedTaskId: { type: "string", description: "الـ id الحقيقي من mcp__scheduled-tasks__create_scheduled_task" },
        note: { type: "string" },
      },
      required: ["id", "linkedTaskId"],
    },
  },
  {
    name: "dashboard_set_scheduled_task_status",
    description:
      "غيّر حالة طلب مهمة مجدولة (linked/paused/cancelled/failed) — استخدمها بعد ما تعدّل " +
      "أو تلغي المهمة الحقيقية المقابلة، عشان الداشبورد يفضل متزامن مع الواقع.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: SCHEDULED_TASK_STATUSES },
        note: { type: "string" },
      },
      required: ["id", "status"],
    },
  },
  {
    name: "dashboard_report_scheduled_task_run",
    description:
      "سجّل نتيجة تشغيلة مهمة مجدولة (نجحت/فشلت) + ولّد إشعار. ⚠️ دي مش تغيير حالة — " +
      "المهمة بتفضل linked. استخدم dashboard_set_scheduled_task_status لو الربط نفسه هو اللي فشل.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "id المهمة في الداشبورد" },
        ok: { type: "boolean", description: "التشغيلة نجحت؟" },
        summary: { type: "string", description: "ملخص قصير يظهر في الإشعار" },
      },
      required: ["id", "ok"],
    },
  },
  {
    name: "dashboard_list_notifications",
    description:
      "🔴 نادي دي أول أي سيشن. بترجّع الإشعارات + ملخص. filter='pendingSlack' بيرجّع اللي " +
      "لسه محتاج يتبعت على سلاك ومعاه نص جاهز (slackText) — ابعته زي ما هو بـ slack_send_message " +
      "وبعدين dashboard_mark_notification_sent.",
    inputSchema: {
      type: "object",
      properties: {
        filter: { type: "string", enum: ["all", "unread", "pendingSlack"], description: "الافتراضي all" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "dashboard_create_notification",
    description: "ولّد إشعار يدوي (بيظهر في الداشبورد وبيتبعت سلاك زي أي إشعار تاني).",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: NOTIFICATION_KINDS },
        title: { type: "string" },
        body: { type: "string" },
        severity: { type: "string", enum: ["info", "warn", "error"] },
        dedupeKey: { type: "string", description: "نفس المفتاح جوّه نافذة الـ dedupe مبيعملش إشعار جديد" },
      },
      required: ["kind", "title"],
    },
  },
  {
    name: "dashboard_mark_notification_sent",
    description:
      "علّم إشعار إنه اتبعت على سلاك فعلاً (بعد نداء slack_send_message الحقيقي). " +
      "مرّر ts الرسالة. لو الإرسال فشل، مرّر status='failed' مع error.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: DELIVERY_STATUSES, description: "الافتراضي sent" },
        messageTs: { type: "string" },
        error: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "dashboard_mark_notification_read",
    description: "علّم إشعار (أو الكل) مقروء.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "سيبه فاضي مع all=true" },
        all: { type: "boolean" },
        read: { type: "boolean", description: "الافتراضي true" },
      },
    },
  },
  {
    name: "dashboard_notify_config",
    description:
      "اقرا أو عدّل إعدادات الإشعارات (تفعيل سلاك، الوجهة، أنواع مفعّلة، حد التوكنز، نافذة الـ dedupe). " +
      "من غير patch = قراءة بس.",
    inputSchema: {
      type: "object",
      properties: {
        patch: { type: "object", description: "مثال: {\"slack\":{\"enabled\":false}} أو {\"tokenBudgetThresholdPct\":180}" },
      },
    },
  },
  {
    name: "dashboard_prune_notifications",
    description:
      "امسح الإشعارات المقروءة الأقدم من retentionDays. أي إشعار لسه مستني إرسال سلاك بيفضل مهما كان عمره.",
    inputSchema: { type: "object", properties: {} },
  },
];

const server = new Server({ name: "dashboard-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  try {
    switch (name) {
      case "dashboard_get_status": {
        const status = await getStatus(ROOT);
        const { items } = parseTasks(ROOT);
        return ok({ status, tasks: items });
      }
      case "dashboard_run_script": {
        const result = await runAllowed(ROOT, args.script);
        return ok(result);
      }
      case "dashboard_toggle_task": {
        toggleTask(ROOT, Number(args.line));
        return ok(parseTasks(ROOT).items);
      }
      case "dashboard_set_execution": {
        setExecution(ROOT, args.execution);
        return ok({ ok: true, execution: args.execution });
      }
      case "dashboard_set_worker": {
        setWorkerStatus(ROOT, args.worker, args.status);
        return ok({ ok: true, worker: args.worker, status: args.status });
      }
      case "dashboard_new_project": {
        const result = await newProject(ROOT, args.name, args.kind);
        return ok(result);
      }
      case "dashboard_get_mcp_servers":
        return ok(getMcpServers(ROOT));
      case "dashboard_get_vault_stats":
        return ok(getVaultStats(ROOT));
      case "dashboard_get_git_detail":
        return ok(await getGitDetail(ROOT));
      case "dashboard_git_commit": {
        const result = await gitCommitAll(ROOT, args.message);
        return ok(result);
      }
      case "dashboard_add_task": {
        addTask(ROOT, args.section, args.text);
        return ok(parseTasks(ROOT).items);
      }
      case "dashboard_get_token_budget":
        return ok(getTokenBudget(ROOT));
      case "dashboard_reduce_consumption":
        return ok(await reduceConsumption(ROOT, args.level || "safe"));
      case "dashboard_project_reduction":
        return ok(projectReduction(ROOT));
      case "dashboard_compress_file": {
        const target = path.resolve(ROOT, args.path);
        // منع الخروج بره جذر المشروع
        if (!target.startsWith(path.resolve(ROOT))) return fail(new Error("مسار بره المشروع مرفوض"));
        return ok(compressFile(target, args.level || "safe", { dryRun: !!args.dryRun }));
      }
      case "dashboard_restore_file": {
        const target = path.resolve(ROOT, args.path);
        if (!target.startsWith(path.resolve(ROOT))) return fail(new Error("مسار بره المشروع مرفوض"));
        return ok(restoreFile(target));
      }
      case "dashboard_list_workers":
        return ok({ workers: listWorkerDetails(ROOT), active: currentWorkers(ROOT) });
      case "dashboard_add_worker":
        return ok(addWorker(ROOT, args));
      case "dashboard_remove_worker":
        return ok(removeWorker(ROOT, args.name));
      case "dashboard_get_social_snapshot":
        return ok(getSocialSnapshot(ROOT) || { note: "مفيش لقطة لسه — استخدم أدوات SocialBu وابني vault/social/socialbu-snapshot.json." });
      case "dashboard_create_publish_request": {
        const result = createPublishRequest(ROOT, args);
        return ok(result);
      }
      case "dashboard_list_publish_requests": {
        const all = listPublishRequests(ROOT);
        return ok(args.status ? all.filter((r) => r.status === args.status) : all);
      }
      case "dashboard_set_publish_request_status": {
        const extra = {};
        if (args.socialbuPostId !== undefined) extra.socialbuPostId = args.socialbuPostId;
        if (args.publishError !== undefined) extra.publishError = args.publishError;
        const result = setPublishRequestStatus(ROOT, args.id, args.status, extra);
        return ok(result);
      }
      case "dashboard_get_connectors":
        return ok(getConnectors(ROOT));
      case "dashboard_set_connector": {
        const patch = { enabled: args.enabled, notes: args.notes, tags: args.tags, category: args.category };
        const isMcp = getMcpServers(ROOT).some((s) => s.name === args.name);
        const result = isMcp ? setConnectorOverride(ROOT, args.name, patch) : upsertManualConnector(ROOT, args.name, patch);
        return ok(result);
      }
      case "dashboard_add_connector": {
        const result = upsertManualConnector(ROOT, args.name, { category: args.category, notes: args.notes, tags: args.tags, enabled: true });
        return ok(result);
      }
      case "dashboard_delete_connector": {
        deleteManualConnector(ROOT, args.name);
        return ok({ ok: true });
      }
      case "dashboard_list_scheduled_tasks": {
        const all = listScheduledTasks(ROOT);
        return ok(args.status ? all.filter((t) => t.status === args.status) : all);
      }
      case "dashboard_create_scheduled_task": {
        const result = createScheduledTaskRequest(ROOT, args);
        return ok(result);
      }
      case "dashboard_link_scheduled_task": {
        const result = linkScheduledTask(ROOT, args.id, args.linkedTaskId, args.note || "");
        return ok(result);
      }
      case "dashboard_set_scheduled_task_status": {
        const result = setScheduledTaskStatus(ROOT, args.id, args.status, { lastStatusNote: args.note || "" });
        return ok(result);
      }
      case "dashboard_report_scheduled_task_run": {
        const result = reportScheduledTaskRun(ROOT, args.id, { ok: args.ok, summary: args.summary || "" });
        return ok(result);
      }
      case "dashboard_list_notifications": {
        const filter = args.filter || "all";
        const list = filter === "pendingSlack" ? listPendingSlack(ROOT) : listNotifications(ROOT, { filter, limit: args.limit || 0 });
        // 🔴 النص بيتبني هنا مش عند Claude — الشكل يفضل ثابت مهما
        // اتغيّرت السيشن، والاختبار يقدر يتأكد منه.
        return ok({
          summary: notificationSummary(ROOT),
          config: readNotifyConfig(ROOT),
          notifications: list.map((n) => ({ ...n, slackText: formatSlackMessage(n) })),
        });
      }
      case "dashboard_create_notification": {
        const result = createNotification(ROOT, args);
        return ok(result.created ? { ...result, slackText: formatSlackMessage(result.notification) } : result);
      }
      case "dashboard_mark_notification_sent": {
        const status = args.status || "sent";
        const result = setSlackDelivery(ROOT, args.id, status, { messageTs: args.messageTs, error: args.error });
        return ok(result);
      }
      case "dashboard_mark_notification_read": {
        if (args.all) return ok({ ok: true, count: markAllRead(ROOT) });
        return ok(markNotificationRead(ROOT, args.id, args.read !== false));
      }
      case "dashboard_notify_config": {
        if (!args.patch) return ok(readNotifyConfig(ROOT));
        return ok(writeNotifyConfig(ROOT, args.patch));
      }
      case "dashboard_prune_notifications":
        return ok({ removed: pruneNotifications(ROOT) });
      default:
        return fail(new Error(`tool غير معروف: ${name}`));
    }
  } catch (e) {
    return fail(e);
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
