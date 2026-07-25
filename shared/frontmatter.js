/**
 * CAIOS shared — YAML frontmatter
 *
 * القاعدة اللي اتعلمناها في SESSION_03:
 *   **parse للقراية، مش للكتابة.**
 * لما نـparse ونعيد بناء الـ YAML بنضيّع التعليقات والترتيب. فالـ parse
 * بيرجّع الـ `raw` كمان عشان أي update يقدر يكتبه زي ما هو.
 */

import YAML from "yaml";

/**
 * ابني كتلة frontmatter من object.
 *
 * ⚠️ الإصدار القديم كان بيكتب `${k}: ${v}` للنصوص على طول — وده بيكسر الـ YAML
 * أول ما القيمة تحتوي على `:` أو `#` أو تبدأ بـ `-` أو `[`.
 * عناوين اليوتيوب بالذات مليانة نقطتين ("Node.js: The Complete Guide").
 * دلوقتي بنسيب مكتبة yaml هي اللي تقرر الـ quoting.
 */
export function buildFrontmatter(meta) {
  const lines = ["---"];

  for (const [k, v] of Object.entries(meta ?? {})) {
    if (v === null || v === undefined) {
      lines.push(`${k}:`);
    } else if (Array.isArray(v)) {
      // flow style (`tags: ["a", "b"]`) — ده الشكل المستخدم في الـ vault
      // والـ template بتاع CLAUDE.md. Obsidian بيقبل الشكلين بس التوحيد أنضف.
      lines.push(`${k}: [${v.map(quotedScalar).join(", ")}]`);
    } else if (typeof v === "object") {
      lines.push(`${k}: ${YAML.stringify(v, { lineWidth: 0 }).trim()}`);
    } else {
      lines.push(`${k}: ${scalar(v)}`);
    }
  }

  lines.push("---");
  return lines.join("\n");
}

/**
 * حوّل قيمة بسيطة لـ YAML scalar آمن.
 *
 * ⚠️ الباگ اللي بنصلحه هنا: الإصدار القديم كان بيكتب `${k}: ${v}` على طول،
 * فأي قيمة فيها `:` أو `#` أو بتبدأ بـ `-`/`[`/`{` كانت بتكسر الـ YAML.
 * عناوين اليوتيوب مليانة نقطتين ("Node.js: The Complete Guide") — يعني
 * كل note فيديو كانت هتطلع frontmatter بايظ.
 *
 * مكتبة yaml هي اللي بتقرر الـ quoting، مش إحنا. lineWidth: 0 بيمنع
 * الـ wrapping اللي بيكسر العناوين الطويلة لسطرين.
 */
function scalar(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return String(v);

  // 🔴 باگ اتصاد في SESSION_16 (الاختبار العدائي):
  //
  // القيمة اللي فيها سطر جديد كانت بتطلع block scalar:
  //
  //     title: |-
  //     سطر
  //     تاني
  //
  // والـ block scalar **لازم** تكون أسطره متزحزحة. `YAML.stringify`
  // بيطلّعها من غير زحزحة لأنه بيـstringify قيمة لوحدها مش map.
  // النتيجة: الـ frontmatter كله بيتكسر و `parseFrontmatter` بيرجّع
  // `meta` **فاضية** — يعني العنوان والـ tags والـ related كلهم بيضيعوا.
  //
  // وده مش مدخل نظري: عناوين اليوتيوب والأوصاف بتيجي بأسطر جديدة.
  //
  // الحل: أي نص فيه سطر جديد بيتكتب double-quoted — الـ `\n` بيتهرّب
  // وبيفضل في سطر واحد، فمفيش زحزحة محتاجة أصلاً.
  if (typeof v === "string" && /[\r\n]/.test(v)) {
    return YAML.stringify(v, { lineWidth: 0, defaultStringType: "QUOTE_DOUBLE" }).trim();
  }

  // القيم اللي مش primitive (دوال، Symbols) — `yaml` بيرمي عليها.
  // بنحوّلها لنص بدل ما نوقّع بناء الـ note كله بسبب حقل واحد غريب.
  try {
    return YAML.stringify(v, { lineWidth: 0 }).trim();
  } catch {
    return YAML.stringify(String(v), { lineWidth: 0, defaultStringType: "QUOTE_DOUBLE" }).trim();
  }
}

/**
 * زي scalar بس بيجبر الـ double quotes على النصوص.
 *
 * ليه الإجبار جوا الـ arrays بالذات؟ عشان الشكل يفضل ثابت
 * (`tags: ["ai", "mcp"]` مش `tags: [ai, mcp]`) — ومن غير التوحيد ده
 * كنا هنخرج شكلين مختلفين حسب محتوى الـ tag، و tag زي `no` أو `on`
 * كان YAML هيقراه boolean.
 */
function quotedScalar(v) {
  if (v === null || v === undefined) return '""';
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return YAML.stringify(String(v), { lineWidth: 0, defaultStringType: "QUOTE_DOUBLE" }).trim();
}

/**
 * استخرج الـ frontmatter من محتوى note.
 *
 * بيرجّع { meta, body, raw }:
 *   meta — القيم بأنواعها الصح (arrays arrays، أرقام أرقام)
 *   body — باقي الـ note
 *   raw  — نص الـ YAML الأصلي بحاله، عشان الكتابة من غير خسارة
 *
 * لو الـ YAML مكسور بنرجّع meta فاضية بدل ما نرمي exception — الـ tool
 * ميقعش بسبب note واحدة بايظة في الـ vault.
 */
export function parseFrontmatter(content) {
  const match = String(content ?? "").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return { meta: {}, body: String(content ?? ""), raw: "" };

  let meta = {};
  try {
    const parsed = YAML.parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) meta = parsed;
  } catch {
    // YAML مكسور — نسيب الـ raw عشان الـ update ميضيّعوش
  }

  return {
    meta,
    body: String(content).slice(match[0].length).trim(),
    raw: match[1],
  };
}

/**
 * نضّف قايمة tags.
 *
 * الباگ اللي اتصاد في SESSION_04: `tags: [{{tags}}]` في الـ templates —
 * YAML بيقرا `{{tags}}` كـ nested map، و `String(obj)` بيطلّع
 * "[object Object]" فبيدخل قايمة أشهر الـ tags. الحل: أي عنصر مش
 * primitive بيترمي.
 */
export function normalizeTags(raw, { split = false } = {}) {
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const out = [];
  for (const item of list) {
    if (item == null) continue;
    const t = typeof item;
    if (t !== "string" && t !== "number" && t !== "boolean") continue; // ← الحماية
    // split: للقراية من frontmatter كتبه بني آدم — `tags: youtube video`
    // بيتقري كـ string واحد. الكتابة **مبتستخدموش** عشان tag فيه مسافة
    // متتشقّش لتلات tags من ورا ظهر اللي كتبه.
    const pieces = split && t === "string" ? String(item).split(/[,\s]+/) : [item];
    for (const p of pieces) {
      const tag = String(p).trim().replace(/^#/, "").toLowerCase();
      if (tag && !out.includes(tag)) out.push(tag); // lowercase + kebab حسب الـ style guide
    }
  }
  return out;
}
