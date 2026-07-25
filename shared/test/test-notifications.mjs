// CAIOS — اختبارات طبقة الإشعارات (Dashboard + Slack)
//
// كل اختبار بيشتغل على root مؤقت في os.tmpdir — مفيش أي لمس
// لـ vault الحقيقي. السبب: الإشعارات ملفات، واختبار بيكتب في الـ
// vault الحقيقي بيسيب قمامة بتبان في الداشبورد بعدين.

import fs from "fs";
import os from "os";
import path from "path";
import {
  DEFAULT_NOTIFY_CONFIG,
  NOTIFICATION_KINDS,
  readNotifyConfig,
  writeNotifyConfig,
  createNotification,
  listNotifications,
  listPendingSlack,
  getNotification,
  notificationSummary,
  markNotificationRead,
  markAllRead,
  setSlackDelivery,
  deleteNotification,
  pruneNotifications,
  formatSlackMessage,
  notifyPublishRequest,
  notifyTokenBudget,
  notifyTestFailure,
  notifyScheduledTaskRun,
} from "../../bin/lib/notifications.js";
import { createPublishRequest, createScheduledTaskRequest, reportScheduledTaskRun } from "../../bin/lib/dashboardControl.js";

let pass = 0,
  fail = 0;
const ok = (c, m) => (c ? (pass++, console.log("  ✅", m)) : (fail++, console.log("  ❌", m)));

function tmpRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "caios-nt-"));
  fs.mkdirSync(path.join(dir, "vault", "automation"), { recursive: true });
  return dir;
}

const base = (over = {}) => ({ kind: "test_failure", title: "عنوان", ...over });

// ═══ الإعدادات ═══════════════════════════════════════════════════════
console.log("\n🔧 الإعدادات");
{
  const root = tmpRoot();
  const cfg = readNotifyConfig(root);
  ok(cfg.slack.enabled === true, "الافتراضي: سلاك مفعّل");
  ok(cfg.slack.target === DEFAULT_NOTIFY_CONFIG.slack.target, "الوجهة الافتراضية DM أبانوب");
  ok(NOTIFICATION_KINDS.every((k) => cfg.kinds[k] === true), "كل الأنواع الأربعة مفعّلة افتراضياً");

  // 🔴 الحالة اللي بتحصل فعلاً: ملف قديم ناقص مفاتيح. الدمج لازم
  // يكمّلها من غير ما يمسح اختيار أبانوب.
  fs.writeFileSync(path.join(root, "vault", "automation", "notify-config.json"), JSON.stringify({ slack: { enabled: false } }), "utf8");
  const merged = readNotifyConfig(root);
  ok(merged.slack.enabled === false, "اختيار أبانوب بيغلب الافتراضي");
  ok(merged.slack.target === DEFAULT_NOTIFY_CONFIG.slack.target, "المفاتيح الناقصة بتتكمّل من الافتراضي");
  ok(merged.kinds.publish_request === true, "kinds الناقصة بتتكمّل كمان");

  const saved = writeNotifyConfig(root, { tokenBudgetThresholdPct: 180 });
  ok(saved.tokenBudgetThresholdPct === 180, "الحفظ بيعدّل الحد");
  ok(saved.slack.enabled === false, "الحفظ الجزئي مبيرجّعش المفاتيح التانية للافتراضي");

  let threw = false;
  try {
    writeNotifyConfig(root, { tokenBudgetThresholdPct: -5 });
  } catch {
    threw = true;
  }
  ok(threw, "حد سالب بيترفض");
}

// ═══ الإنشاء ═════════════════════════════════════════════════════════
console.log("\n🔔 الإنشاء");
{
  const root = tmpRoot();
  const r = createNotification(root, base({ body: "نص", severity: "error" }));
  ok(r.created === true, "الإنشاء بينجح");
  ok(r.notification.slack.status === "pending", "سلاك بيبدأ pending");
  ok(r.notification.read === false, "بيبدأ غير مقروء");
  ok(r.notification.severity === "error", "الـ severity بيتحفظ");
  ok(r.notification.dedupeKey === "test_failure:عنوان", "dedupeKey افتراضي = النوع + العنوان");
  ok(getNotification(root, r.notification.id) !== null, "بيتقرا من القرص بالـ id");

  let threw = false;
  try {
    createNotification(root, { kind: "مش_موجود", title: "x" });
  } catch {
    threw = true;
  }
  ok(threw, "نوع غير معروف بيرمي — ده باگ في المنادي مش حالة تشغيل");

  // 🔴 النوع المتعطّل مبيرميش — بيرجّع created:false. لو رمى، كان
  // هيوقّع العملية الأصلية (طلب النشر مثلاً) بسبب إشعار.
  writeNotifyConfig(root, { kinds: { ...DEFAULT_NOTIFY_CONFIG.kinds, test_failure: false } });
  const off = createNotification(root, base({ title: "تاني" }));
  ok(off.created === false && off.reason === "kind-disabled", "النوع المقفول بيرجّع created:false مش استثناء");
  ok(listNotifications(root).length === 1, "والملف متكتبش أصلاً");
}

// ═══ منع التكرار ═════════════════════════════════════════════════════
console.log("\n🔁 منع التكرار");
{
  const root = tmpRoot();
  const a = createNotification(root, base({ dedupeKey: "same" }));
  const b = createNotification(root, base({ dedupeKey: "same" }));
  ok(b.created === false && b.reason === "deduped", "نفس المفتاح جوّه النافذة مبيعملش إشعار جديد");
  ok(b.notification.id === a.notification.id, "وبيرجّع القديم نفسه");
  ok(listNotifications(root).length === 1, "ملف واحد بس على القرص");

  // بعد ما يتقرا، الإشعار الجديد بنفس المفتاح **لازم** يعدّي — أبانوب
  // شاف القديم وقفله، فالحدث الجديد خبر جديد.
  markNotificationRead(root, a.notification.id, true);
  const c = createNotification(root, base({ dedupeKey: "same" }));
  ok(c.created === true, "بعد ما يتقرا، نفس المفتاح بيعدّي");

  writeNotifyConfig(root, { dedupeMinutes: 0 });
  const d = createNotification(root, base({ dedupeKey: "same" }));
  ok(d.created === true, "dedupeMinutes=0 بيقفل المنع خالص");
}

// ═══ سلاك مقفول ══════════════════════════════════════════════════════
console.log("\n🔕 سلاك مقفول");
{
  const root = tmpRoot();
  writeNotifyConfig(root, { slack: { enabled: false } });
  const r = createNotification(root, base());
  ok(r.notification.slack.status === "disabled", "الحالة disabled مش pending");
  ok(r.notification.slack.target === null, "مفيش وجهة متسجّلة");
  ok(listPendingSlack(root).length === 0, "ومبيظهرش في قايمة المستني إرسال");
  ok(listNotifications(root).length === 1, "بس لسه متسجّل في الداشبورد");
}

// ═══ التسليم ═════════════════════════════════════════════════════════
console.log("\n📤 التسليم");
{
  const root = tmpRoot();
  const { notification } = createNotification(root, base());
  ok(listPendingSlack(root).length === 1, "بيظهر كمستني إرسال");

  const sent = setSlackDelivery(root, notification.id, "sent", { messageTs: "1753459200.001" });
  ok(sent.slack.status === "sent", "الحالة بقت sent");
  ok(sent.slack.messageTs === "1753459200.001", "ts الرسالة اتحفظ — ده تأكيد من نداء حقيقي");
  ok(!!sent.slack.sentAt, "وقت الإرسال اتسجّل");
  ok(listPendingSlack(root).length === 0, "واختفى من المستني");

  const { notification: n2 } = createNotification(root, base({ dedupeKey: "x2" }));
  const failed = setSlackDelivery(root, n2.id, "failed", { error: "channel_not_found" });
  ok(failed.slack.status === "failed" && failed.slack.error === "channel_not_found", "الفشل بيتسجّل بالسبب");
  ok(notificationSummary(root).failedSlack === 1, "الملخص بيعدّ الفشل");

  let threw = false;
  try {
    setSlackDelivery(root, n2.id, "مش_حالة");
  } catch {
    threw = true;
  }
  ok(threw, "حالة تسليم غير معروفة بتترفض");
}

// ═══ القراءة والمسح ══════════════════════════════════════════════════
console.log("\n📖 القراءة والمسح");
{
  const root = tmpRoot();
  createNotification(root, base({ dedupeKey: "a" }));
  createNotification(root, base({ dedupeKey: "b" }));
  createNotification(root, base({ dedupeKey: "c" }));
  ok(notificationSummary(root).unread === 3, "3 غير مقروء");
  ok(markAllRead(root) === 3, "علّم الكل بيرجّع العدد");
  ok(notificationSummary(root).unread === 0, "بقى صفر");
  ok(listNotifications(root, { filter: "unread" }).length === 0, "فلتر unread فاضي");

  const first = listNotifications(root)[0];
  ok(deleteNotification(root, first.id) === true, "المسح بينجح");
  ok(deleteNotification(root, "مش_موجود") === false, "مسح إشعار مش موجود بيرجّع false مش استثناء");
  ok(listNotifications(root).length === 2, "اتنين فاضلين");
}

// ═══ التنضيف ═════════════════════════════════════════════════════════
console.log("\n🧹 التنضيف");
{
  const root = tmpRoot();
  const old = createNotification(root, base({ dedupeKey: "old" })).notification;
  const oldPending = createNotification(root, base({ dedupeKey: "oldPending" })).notification;
  const oldUnread = createNotification(root, base({ dedupeKey: "oldUnread" })).notification;

  markNotificationRead(root, old.id, true);
  setSlackDelivery(root, old.id, "sent", { messageTs: "1" });
  markNotificationRead(root, oldPending.id, true); // مقروء بس لسه pending على سلاك

  const future = Date.now() + 400 * 86_400_000;
  const removed = pruneNotifications(root, { now: future });
  ok(removed === 1, "المقروء + المُسلَّم + القديم بس هو اللي اتمسح");
  ok(getNotification(root, oldUnread.id) !== null, "غير المقروء بيفضل مهما كان عمره");
  // 🔴 ده أهم assertion في القسم: إشعار محصلش على سلاك ميضيعش —
  // وإلا بنفقد بالظبط الحاجة اللي النظام موجود عشانها.
  ok(getNotification(root, oldPending.id) !== null, "المستني إرسال سلاك بيفضل مهما كان عمره");
}

// ═══ نص سلاك ═════════════════════════════════════════════════════════
console.log("\n💬 نص سلاك");
{
  const root = tmpRoot();
  const { notification } = createNotification(root, base({ title: "عنوان", body: "تفاصيل", severity: "error" }));
  const msg = formatSlackMessage(notification);
  ok(msg.includes("*CAIOS*"), "فيه توقيع CAIOS");
  ok(msg.includes("عنوان") && msg.includes("تفاصيل"), "فيه العنوان والنص");
  ok(msg.includes(notification.id), "فيه الـ id — عشان ترجع تلاقيه في الداشبورد");
  ok(msg.includes("🔴"), "شدة error بتبان في النص");
}

// ═══ المحفّزات الأربعة ═══════════════════════════════════════════════
console.log("\n⚡ المحفّزات");
{
  const root = tmpRoot();

  // 1) طلب نشر — بيتولد من createPublishRequest نفسها مش بنداء منفصل
  const req = createPublishRequest(root, { platform: "X (Twitter)", text: "نص تجريبي", charLimit: 280 });
  const notes = listNotifications(root);
  ok(notes.length === 1 && notes[0].kind === "publish_request", "طلب النشر بيولّد إشعار تلقائي");
  ok(notes[0].meta.requestId === req.id, "الإشعار مربوط بالـ id بتاع الطلب");
  ok(notes[0].body.includes("280"), "الحد بيظهر في نص الإشعار");

  // 2) الميزانية — تحت الحد مبيعملش حاجة
  const under = notifyTokenBudget(root, { pct: 150, totalTokens: 9000, budgetTarget: 6000, needsSemanticCompression: [] });
  ok(under.created === false && under.reason === "under-threshold", "تحت الحد مفيش إشعار");
  const over = notifyTokenBudget(root, { pct: 245, totalTokens: 14700, budgetTarget: 6000, needsSemanticCompression: ["CLAUDE.md"] });
  ok(over.created === true && over.notification.kind === "token_budget", "فوق الحد بيتعمل إشعار");
  ok(over.notification.title.includes("245"), "النسبة في العنوان");
  // التقريب لأقرب 10% — قراءتين متقاربتين إشعار واحد
  const again = notifyTokenBudget(root, { pct: 247, totalTokens: 14800, budgetTarget: 6000, needsSemanticCompression: [] });
  ok(again.created === false && again.reason === "deduped", "قراءة تانية قريبة مبتعملش إشعار تاني");

  // 3) الاختبارات
  const tf = notifyTestFailure(root, { script: "integration", failed: 3, detail: "x" });
  ok(tf.created === true && tf.notification.meta.script === "integration", "فشل الاختبارات بيولّد إشعار");
  ok(tf.notification.severity === "error", "شدته error");

  // 4) المهام المجدولة
  const task = createScheduledTaskRequest(root, { name: "الاختبار اليومي", description: "d", schedule: "9 مساءً" });
  const run = reportScheduledTaskRun(root, task.id, { ok: false, summary: "3 connectors وقعوا" });
  ok(run.task.lastRun.ok === false, "نتيجة التشغيلة اتسجّلت على المهمة");
  ok(run.task.runs.length === 1, "تاريخ التشغيلات بيتخزّن");
  ok(run.task.status === "pending", "⚠️ التشغيلة الفاشلة مبتغيّرش حالة الربط");
  ok(run.notification && run.notification.severity === "error", "وبيتولّد إشعار error");

  const okRun = notifyScheduledTaskRun(root, task, { ok: true, summary: "تمام" });
  ok(okRun.notification.severity === "info", "التشغيلة الناجحة info مش error");
}

// ═══ عزل الأخطاء ═════════════════════════════════════════════════════
console.log("\n🛡️ عزل الأخطاء");
{
  // 🔴 السيناريو: طبقة الإشعارات مقفولة بالكامل. طلب النشر **لازم**
  // يفضل يشتغل — الإشعار حاجة جانبية مش شرط.
  const root = tmpRoot();
  writeNotifyConfig(root, { kinds: { ...DEFAULT_NOTIFY_CONFIG.kinds, publish_request: false } });
  const req = createPublishRequest(root, { platform: "Facebook Page", text: "نص" });
  ok(req.id.startsWith("pr_"), "طلب النشر بينجح حتى لو الإشعار متعطّل");
  ok(listNotifications(root).length === 0, "ومفيش إشعار اتعمل");
}

// ═══ الواجهة — الـ JS الجوّاني بيتفسّر؟ ══════════════════════════════
console.log("\n🖥️ الواجهة");
{
  // الـ JS بتاع الصفحة عايش جوّه template literal — `node --check`
  // مبيشوفوش. الفخ ده كسر الداشبورد قبل كده: الملف بيعدّي، والصفحة
  // بتفضل بيضا في المتصفح.
  const src = fs.readFileSync(path.resolve("bin/dashboard-control.js"), "utf8");
  for (const fn of [
    "renderNotifications",
    "saveNotifyConfig",
    "markAllNotificationsRead",
    "setNotificationRead",
  ]) {
    ok(src.includes("function " + fn), `الواجهة فيها ${fn}`);
  }
  ok(src.includes("api('/api/notifications')"), "الصفحة بتنادي /api/notifications مع التحميل");
  ok(src.includes("renderNotifications(LAST.notifications"), "والرسم متوصّل بـ render()");
}

// ═══ الخلاصة ═════════════════════════════════════════════════════════
console.log(`\n${"━".repeat(50)}`);
console.log(`  ✅ ${pass}   ${fail ? "❌ " + fail : "❌ 0"}`);
console.log("━".repeat(50) + "\n");
process.exit(fail ? 1 : 0);
