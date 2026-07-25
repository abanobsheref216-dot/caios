#!/usr/bin/env node
/**
 * CAIOS — إشعار من سطر الأوامر
 *
 *   node bin/notify.js test-failure --script qa --failed 3 --detail "..."
 *   node bin/notify.js pending          # اللي لسه مستني إرسال سلاك
 *
 * ─────────────────────────────────────────────────────────────
 * ليه CLI أصلاً؟ عشان أي سكربت في المشروع (qa · integration · حتى
 * hook من ويندوز) يقدر يولّد إشعار **من غير ما يستورد الطبقة**، ومن
 * غير ما يعرف حاجة عن سلاك. السكربت بيقول «حصل كذا» وخلاص.
 *
 * 🔴 بيخرج بصفر دايماً. إشعار فشل مبيصحش يفشّل السكربت اللي بيبلّغ
 * عن الفشل — ده كان هيخلي `qa` يرجّع كود غلط لسبب مالوش علاقة.
 * ─────────────────────────────────────────────────────────────
 */

import path from "path";
import { fileURLToPath } from "url";
import { notifyTestFailure, listPendingSlack, formatSlackMessage } from "./lib/notifications.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function flag(name, fallback = "") {
  const i = process.argv.indexOf("--" + name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const cmd = process.argv[2];

try {
  if (cmd === "test-failure") {
    const r = notifyTestFailure(ROOT, {
      script: flag("script", "test"),
      failed: Number(flag("failed", "1")) || 1,
      detail: flag("detail", ""),
    });
    console.log(r.created ? `🔔 إشعار: ${r.notification.id}` : `⏭️  متعملش (${r.reason})`);
  } else if (cmd === "pending") {
    const list = listPendingSlack(ROOT);
    if (!list.length) console.log("✅ مفيش إشعارات مستنية إرسال");
    for (const n of list) console.log(`\n── ${n.id} ──\n${formatSlackMessage(n)}`);
  } else {
    console.log("الاستخدام: node bin/notify.js test-failure --script <اسم> --failed <رقم> [--detail <نص>]");
    console.log("           node bin/notify.js pending");
  }
} catch (e) {
  console.error("⚠️  الإشعار فشل (والسكربت بيكمل عادي):", e.message);
}

process.exit(0);
