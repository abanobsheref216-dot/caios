// CAIOS — طبقة الإشعارات (Dashboard + Slack)
//
// ─────────────────────────────────────────────────────────────────────
// السؤال اللي الملف ده بيجاوبه: **إزاي أبانوب يعرف إن حاجة حصلت وهو
// مش قدام الشات؟** (سيشن 21 قفلت من غير إجابة — Gmail المتصل بيعمل
// drafts بس، ومفيش SMS.)
//
// الإجابة المختارة (سيشن 22): **قناتين**
//   1) الداشبورد — ملف JSON لكل إشعار في vault/automation/notifications/
//      نفس نمط طلبات النشر والمهام المجدولة بالظبط. ده **مصدر الحقيقة**.
//   2) سلاك — DM لأبانوب. الإرسال الفعلي **مش من هنا**: السيرفر ده
//      معندوش وصول لأدوات MCP بتاعة سلاك (نفس قيد طلبات النشر).
//      فالمسار:
//
//        كود CAIOS ── createNotification ──▶ ملف JSON (slack.status="pending")
//                                              │
//        Claude ── listPendingSlack ───────────┘
//              └─ slack_send_message ──▶ setSlackDelivery("sent", ts)
//
// 🔴 ليه الإرسال تلقائي من غير موافقة؟ لأن دي **إشعارات نظام** عن
// حالة أبانوب نفسه، مش محتوى بينشر على الملأ. قاعدة «مفيش نشر من غير
// موافقة» في CLAUDE.md سكوبها السوشيال — ومحدش بيوافق على إشعار
// بيقول له إن فيه حاجة مستنية موافقته (ده يبقى دور).
//
// ⚠️ الفخ اللي الملف ده بيتجنّبه: إشعار بيتبعت كل مرة الداشبورد
// يتقري → سبام. الحل `dedupeKey` + نافذة زمنية: نفس المفتاح جوّه
// النافذة بيرجع الإشعار القديم من غير ما يعمل جديد.
//
// 🔴 فخ نداء سلاك (اتكشف بنداء حقيقي، سيشن 22): الـ MCP بتاع سلاك
// اسم حقل النص عنده **`message`** مش `text` — و`text` بيرجّع
// `no_text`. والـ `channel_id` بيقبل user_id (`U…`) وبيفتح الـ DM
// لوحده (بيرجع `D…` في الرد). متحوّلش الـ id بنفسك.
// ─────────────────────────────────────────────────────────────────────

import fs from "fs";
import path from "path";

// أنواع الإشعارات — اللي أبانوب اختارهم (سيشن 22)
export const NOTIFICATION_KINDS = [
  "publish_request", // طلب نشر مستني موافقة
  "scheduled_task", // نتيجة مهمة مجدولة (نجحت/فشلت)
  "token_budget", // نسبة التوكنز عدّت الحد
  "test_failure", // npm test / qa / integration وقعوا
];

export const SEVERITIES = ["info", "warn", "error"];
export const DELIVERY_STATUSES = ["pending", "sent", "failed", "disabled"];

// 🔴 الـ DM لصاحب النظام — ده user_id مش channel_id. سلاك بيقبل الاتنين
// في نفس الحقل، والـ DM هو اللي بيوصل الموبايل من غير إعداد إضافي.
// ⚠️ حط الـ user_id بتاعك هنا أو من الداشبورد (قسم الإشعارات) — الملف
// ده نسخة عامة، متتركش الافتراضي فاضي عشان الإشعارات تشتغل.
const DEFAULT_SLACK_TARGET = process.env.CAIOS_SLACK_USER_ID || "";

export const DEFAULT_NOTIFY_CONFIG = {
  slack: {
    enabled: true,
    target: DEFAULT_SLACK_TARGET,
    targetLabel: "DM — عدّل CAIOS_SLACK_USER_ID أو من الداشبورد",
  },
  kinds: {
    publish_request: true,
    scheduled_task: true,
    token_budget: true,
    test_failure: true,
  },
  // فوق النسبة دي بيتولد إشعار ميزانية. 163% هي نقطة نهاية سيشن 21،
  // فـ 200% معناها «رجعنا نتدهور» مش «الوضع الطبيعي».
  tokenBudgetThresholdPct: 200,
  // نفس dedupeKey جوّه النافذة دي مبيعملش إشعار جديد
  dedupeMinutes: 180,
  // الاحتفاظ — أقدم من كده وهو مقروء بيتشال في أول تنضيف
  retentionDays: 30,
};

// ─── مسارات وقراءة آمنة ────────────────────────────────────────────

function notificationsDir(root) {
  return path.join(root, "vault", "automation", "notifications");
}

function configPath(root) {
  return path.join(root, "vault", "automation", "notify-config.json");
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readJson(file) {
  const raw = safeRead(file);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

// ─── الإعدادات ─────────────────────────────────────────────────────

// دمج ضحل مقصود: الملف على القرص ممكن يكون ناقص مفاتيح (نسخة أقدم)،
// والـ defaults بتكمّلها من غير ما تمسح اختيار أبانوب.
export function readNotifyConfig(root) {
  const stored = readJson(configPath(root)) || {};
  return {
    ...DEFAULT_NOTIFY_CONFIG,
    ...stored,
    slack: { ...DEFAULT_NOTIFY_CONFIG.slack, ...(stored.slack || {}) },
    kinds: { ...DEFAULT_NOTIFY_CONFIG.kinds, ...(stored.kinds || {}) },
  };
}

export function writeNotifyConfig(root, patch = {}) {
  const current = readNotifyConfig(root);
  const next = {
    ...current,
    ...patch,
    slack: { ...current.slack, ...(patch.slack || {}) },
    kinds: { ...current.kinds, ...(patch.kinds || {}) },
  };
  if (!NOTIFICATION_KINDS.every((k) => typeof next.kinds[k] === "boolean")) {
    throw new Error("kinds لازم تكون قيم boolean لكل نوع معروف");
  }
  const pct = Number(next.tokenBudgetThresholdPct);
  if (!Number.isFinite(pct) || pct <= 0) throw new Error("tokenBudgetThresholdPct لازم يكون رقم موجب");
  next.tokenBudgetThresholdPct = Math.round(pct);
  writeJson(configPath(root), next);
  return next;
}

// ─── قراءة ─────────────────────────────────────────────────────────

export function listNotifications(root, { filter = "all", limit = 0 } = {}) {
  const dir = notificationsDir(root);
  if (!fs.existsSync(dir)) return [];
  let list = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson(path.join(dir, f)))
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

  if (filter === "unread") list = list.filter((n) => !n.read);
  else if (filter === "pendingSlack") list = list.filter((n) => n.slack?.status === "pending");

  return limit > 0 ? list.slice(0, limit) : list;
}

export function getNotification(root, id) {
  return readJson(path.join(notificationsDir(root), `${String(id)}.json`));
}

// اللي Claude بيناديها أول أي سيشن: إيه اللي لسه محتاج يتبعت سلاك؟
export function listPendingSlack(root) {
  const cfg = readNotifyConfig(root);
  if (!cfg.slack.enabled) return [];
  return listNotifications(root, { filter: "pendingSlack" });
}

export function notificationSummary(root) {
  const all = listNotifications(root);
  return {
    total: all.length,
    unread: all.filter((n) => !n.read).length,
    pendingSlack: all.filter((n) => n.slack?.status === "pending").length,
    failedSlack: all.filter((n) => n.slack?.status === "failed").length,
  };
}

// ─── إنشاء ─────────────────────────────────────────────────────────

function newId() {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  return `nt_${stamp}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * بيرجّع دايماً { created: boolean, reason?, notification }.
 *
 * 🔴 مبيرميش استثناء لو النوع متعطّل أو مكرر — الإشعار حاجة **جانبية**
 * لعملية أصلية (طلب نشر، اختبار)، ولو رمى كان هيوقّع العملية الأصلية.
 * الغلط الوحيد اللي بيرميه هو نوع غير معروف — ده باگ في الكود المنادي
 * مش حالة تشغيل.
 */
export function createNotification(root, data = {}) {
  const kind = String(data.kind || "").trim();
  if (!NOTIFICATION_KINDS.includes(kind)) {
    throw new Error("نوع إشعار غير معروف: " + kind);
  }

  const title = String(data.title || "").trim();
  if (!title) throw new Error("عنوان الإشعار مطلوب");

  const cfg = readNotifyConfig(root);
  if (!cfg.kinds[kind]) {
    return { created: false, reason: "kind-disabled", notification: null };
  }

  const severity = SEVERITIES.includes(data.severity) ? data.severity : "info";
  const dedupeKey = String(data.dedupeKey || `${kind}:${title}`);

  // منع السبام: نفس المفتاح، لسه مقروش، وجوّه النافذة
  const windowMs = Math.max(0, Number(cfg.dedupeMinutes) || 0) * 60_000;
  if (windowMs > 0) {
    const now = Date.now();
    const dup = listNotifications(root).find(
      (n) => n.dedupeKey === dedupeKey && !n.read && now - Date.parse(n.createdAt || 0) < windowMs,
    );
    if (dup) return { created: false, reason: "deduped", notification: dup };
  }

  const slackEnabled = cfg.slack.enabled !== false;
  const record = {
    id: data.id || newId(),
    createdAt: new Date().toISOString(),
    kind,
    severity,
    title,
    body: String(data.body || ""),
    link: data.link || null,
    meta: data.meta && typeof data.meta === "object" ? data.meta : {},
    dedupeKey,
    read: false,
    readAt: null,
    slack: {
      // "disabled" مش "skipped": الفرق إن أبانوب قافلها بنفسه، مش إن
      // النظام فشل. الداشبورد بيفرّق بينهم في العرض.
      status: slackEnabled ? "pending" : "disabled",
      target: slackEnabled ? cfg.slack.target : null,
      messageTs: null,
      sentAt: null,
      error: null,
    },
  };

  writeJson(path.join(notificationsDir(root), `${record.id}.json`), record);
  return { created: true, notification: record };
}

// ─── تحديث ─────────────────────────────────────────────────────────

function saveRecord(root, record) {
  writeJson(path.join(notificationsDir(root), `${record.id}.json`), record);
  return record;
}

export function markNotificationRead(root, id, read = true) {
  const record = getNotification(root, id);
  if (!record) throw new Error("إشعار غير موجود: " + id);
  record.read = !!read;
  record.readAt = read ? new Date().toISOString() : null;
  return saveRecord(root, record);
}

export function markAllRead(root) {
  const unread = listNotifications(root, { filter: "unread" });
  for (const n of unread) markNotificationRead(root, n.id, true);
  return unread.length;
}

// بيناديها Claude بعد نداء slack_send_message الحقيقي.
export function setSlackDelivery(root, id, status, extra = {}) {
  if (!DELIVERY_STATUSES.includes(status)) {
    throw new Error("حالة تسليم غير معروفة: " + status);
  }
  const record = getNotification(root, id);
  if (!record) throw new Error("إشعار غير موجود: " + id);

  record.slack = {
    ...record.slack,
    status,
    messageTs: extra.messageTs ?? record.slack.messageTs,
    target: extra.target ?? record.slack.target,
    error: status === "failed" ? String(extra.error || "") : null,
    sentAt: status === "sent" ? new Date().toISOString() : record.slack.sentAt,
  };
  return saveRecord(root, record);
}

export function deleteNotification(root, id) {
  const file = path.join(notificationsDir(root), `${String(id)}.json`);
  if (!fs.existsSync(file)) return false;
  fs.unlinkSync(file);
  return true;
}

// تنضيف — المقروء والأقدم من retentionDays بس. أي حاجة لسه pending
// على سلاك بتفضل مهما كان عمرها (وإلا بنفقد إشعار محصلش).
export function pruneNotifications(root, { now = Date.now() } = {}) {
  const cfg = readNotifyConfig(root);
  const maxAge = Math.max(1, Number(cfg.retentionDays) || 30) * 86_400_000;
  let removed = 0;
  for (const n of listNotifications(root)) {
    if (!n.read) continue;
    if (n.slack?.status === "pending") continue;
    if (now - Date.parse(n.createdAt || 0) < maxAge) continue;
    if (deleteNotification(root, n.id)) removed++;
  }
  return removed;
}

// ─── صياغة نص سلاك ─────────────────────────────────────────────────

const KIND_ICON = {
  publish_request: "📣",
  scheduled_task: "⏰",
  token_budget: "🗜️",
  test_failure: "🔴",
};

const SEVERITY_ICON = { info: "", warn: "⚠️ ", error: "🔴 " };

// النص بيتبني هنا مش في Claude — عشان الشكل يفضل ثابت مهما اتغيّرت
// السيشن، والاختبار يقدر يتأكد منه.
export function formatSlackMessage(notification) {
  const icon = KIND_ICON[notification.kind] || "🔔";
  const sev = SEVERITY_ICON[notification.severity] || "";
  const lines = [`${icon} *CAIOS* — ${sev}${notification.title}`];
  if (notification.body) lines.push("", notification.body);
  if (notification.link) lines.push("", notification.link);
  lines.push("", `_${notification.kind} · ${notification.id}_`);
  return lines.join("\n");
}

// ─── محفّزات جاهزة ──────────────────────────────────────────────────
//
// الأربعة اللي أبانوب اختارهم. كل واحدة dedupeKey مختلف عن قصد:
// طلب النشر بالـ id (كل طلب إشعار)، الميزانية بالنسبة المقرّبة (مش كل
// قراءة)، الاختبارات بالسكربت + العدد.

export function notifyPublishRequest(root, request) {
  const limit = request.charLimit ? `/${request.charLimit}` : "";
  return createNotification(root, {
    kind: "publish_request",
    severity: "warn",
    title: `طلب نشر مستني موافقتك — ${request.platform}`,
    body:
      `${String(request.text || "").slice(0, 280)}${String(request.text || "").length > 280 ? "…" : ""}\n\n` +
      `${request.charCount}${limit} حرف · ${request.media?.length || 0} ميديا\n` +
      `وافق أو ارفض من الداشبورد: http://localhost:4590`,
    link: "http://localhost:4590",
    dedupeKey: `publish_request:${request.id}`,
    meta: { requestId: request.id, platform: request.platform },
  });
}

export function notifyScheduledTaskRun(root, task, { ok, summary = "" } = {}) {
  return createNotification(root, {
    kind: "scheduled_task",
    severity: ok ? "info" : "error",
    title: `${ok ? "خلصت" : "فشلت"}: ${task.name}`,
    body: summary || (ok ? "المهمة اشتغلت من غير أخطاء." : "المهمة وقعت من غير تفاصيل."),
    dedupeKey: `scheduled_task:${task.id}:${new Date().toISOString().slice(0, 10)}:${ok ? "ok" : "fail"}`,
    meta: { taskId: task.id, ok: !!ok },
  });
}

export function notifyTokenBudget(root, budget) {
  const cfg = readNotifyConfig(root);
  const threshold = cfg.tokenBudgetThresholdPct;
  if (!(budget?.pct > threshold)) {
    return { created: false, reason: "under-threshold", notification: null };
  }
  // التقريب لأقرب 10% بيمنع إشعار جديد مع كل تغيير تافه في الملفات
  const bucket = Math.floor(budget.pct / 10) * 10;
  return createNotification(root, {
    kind: "token_budget",
    severity: budget.pct > threshold * 1.25 ? "error" : "warn",
    title: `ميزانية التوكنز ${budget.pct}% (الحد ${threshold}%)`,
    body:
      `${budget.totalTokens} توكن بيتحمّلوا كل سيشن مقابل هدف ${budget.budgetTarget}.\n` +
      (budget.needsSemanticCompression?.length
        ? `أكبر الملفات: ${budget.needsSemanticCompression.join("، ")}\n`
        : "") +
      "«قلل الاستهلاك» في الداشبورد: http://localhost:4590",
    link: "http://localhost:4590",
    dedupeKey: `token_budget:${bucket}`,
    meta: { pct: budget.pct, totalTokens: budget.totalTokens, threshold },
  });
}

export function notifyTestFailure(root, { script, failed = 0, detail = "" } = {}) {
  return createNotification(root, {
    kind: "test_failure",
    severity: "error",
    title: `${script}: ${failed} فشل`,
    body: detail || "شوف المخرج الكامل في التيرمنال.",
    dedupeKey: `test_failure:${script}:${failed}`,
    meta: { script, failed },
  });
}
