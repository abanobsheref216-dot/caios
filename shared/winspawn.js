/**
 * CAIOS shared — بناء نداء آمن على ويندوز لبرومبت متعدد الأسطر
 *
 * دالة **نقية**: بترجع نص سكربت بس، مفيش `fs` ولا `spawn` هنا —
 * نفس عقد `team.js` و `dashboard.js`. الطبقة الوسخة (كتابة الملفات
 * المؤقتة والتشغيل) في `bin/lib/workers.js`.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 الباگ اللي الملف ده بيصلّحه (سيشن 19 — أول تشغيل حقيقي كامل)
 *
 * العاملين ردّوا exit 0 بسرعة معقولة (10-21 ثانية) بسؤال:
 * «ما المهمة التي تريدني أن أنفذها؟» — يعني وصلهم برومبت **فاضي
 * أو مبتور**، مش ملف التسليم الحقيقي (28 سطر، عربي، markdown).
 *
 * السبب: النداء بيعدّي على `cmd.exe /d /s /c <bin> ...args`. Node
 * بيبني سطر أوامر واحد ويبعته لـ `cmd.exe`، وده بيعيد تفسيره
 * **بقواعده هو** — وقواعد cmd.exe بتتعامل مع أي سطر جديد خام
 * كـ **نهاية الأمر**، حتى لو جوّه كوتيشن. يعني البرومبت اتقطع عند
 * أول `\n` (بعد "# المهمة")، والباقي اتجاهل أو اتنفّذ كأوامر cmd
 * منفصلة وفشل بصمت.
 *
 * ونفس الطبقة سبّبت باگ تاني: رد `agy` طلع فيه بايتات معطوبة
 * (`به��`) — لأن `cmd.exe` بيحوّل سطر الأوامر بـ OEM codepage
 * القديم (437 افتراضياً)، والعربي مش موجود فيه، فبيتحوّل لعلامات
 * استفهام. اتنين الأعراض ليهم **سبب واحد**: تمرير نص Unicode
 * متعدد الأسطر جوّه سطر أوامر cmd.exe.
 *
 * الحل: **البرومبت مبيدخلش سطر الأوامر خالص.** بيتكتب في ملف مؤقت
 * UTF-8، وPowerShell بيقراه بـ `Get-Content -Raw` ويبنيه كـ argv
 * بنفسه — مفيش نص خام بيتمرّر لأي مفسّر تاني.
 * ─────────────────────────────────────────────────────────────
 */

/** هل الحجة دي تستاهل تتفادى cmd.exe؟ سطر جديد أو حرف مش ASCII */
export function needsPromptFile(arg) {
  return typeof arg === "string" && /[\r\n]|[^\x00-\x7f]/.test(arg);
}

/** هرّب نص عشان يتحط جوّه كوتيشن مفردة في PowerShell (`'` → `''`) */
export function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

/**
 * ابني نص سكربت PowerShell بيشغّل `bin` بـ `args`، مع استبدال أول
 * حجة "طويلة" (اللي فيها سطر جديد أو Unicode) بمتغيّر مقروء من
 * ملف — بدل ما تتحط في السكربت نفسه.
 *
 * بيرجّع `null` لو مفيش حجة محتاجة الاستبدال ده (يبقى مفيش داعي
 * للطريقة دي أصلاً).
 */
export function buildPromptScript(input) {
  // ⚠️ مش destructuring في التوقيع — الـ default بتاعه بيشتغل مع
  // `undefined` بس، و `null` بيعدّي منه ويرمي. رابع مرة نفس الباگ
  // بيتصاد بنفس الاختبار في المشروع ده (checkOwnership · checkWorkers
  // · checkWorkspace · هنا) — مش سهو، ده نمط، وده اللي بيخلّي
  // الاختبار التافه ده أرخص اختبار وأعلى عائد.
  const src = input && typeof input === "object" ? input : {};
  const { bin, promptFilePath } = src;
  const args = Array.isArray(src.args) ? src.args : [];

  const idx = args.findIndex(needsPromptFile);
  if (idx === -1) return null;

  const rendered = args.map((a, i) => (i === idx ? "$p" : psQuote(a)));

  return [
    // ⚠️ UTF-8 صريح — من غير كده PowerShell بيقرا بالـ codepage
    // الافتراضي وبيرجع نفس عطب `به��` اللي شفناه من `agy`
    "$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
    `$p = Get-Content -Raw -Encoding UTF8 -LiteralPath ${psQuote(promptFilePath)}`,
    `& ${psQuote(bin)} ${rendered.join(" ")}`,
    "exit $LASTEXITCODE",
  ].join("\n");
}
