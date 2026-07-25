/**
 * CAIOS — dogfooding للبحث  [شغّله من ويندوز]
 *
 * ─── ليه ده مش اختبار تاني ──────────────────────────────────────────────
 * الاختبارات بتثبت إن الكود بيعمل اللي إحنا متوقعينه.
 * الـ dogfooding بيثبت إن **توقّعاتنا نفسها صح**.
 *
 * الفرق ده مسك باگ في أربع سيشنز على التوالي:
 *   سيشن 04 — الـ graph عدّى كل اختباراته وطلّع 3 بَقّات على الـ vault
 *   سيشن 05 — الـ chapters عدّت 66 assertion وطلّعت chapters وهمية
 *   سيشن 06 — الـ stopwords العربية عدّت 294 assertion وطلّعت "علي الاقل"
 *   سيشن 07 — ؟  ← ده اللي السكربت ده بيجاوب عليه
 *
 * ─── التشغيل ─────────────────────────────────────────────────────────────
 *   cd D:\caios-workspace\mcp-servers\search-mcp
 *   node dogfood.js
 *   node dogfood.js "كلمات بحث من عندك"
 *
 * ⚠️ متشغّلوش على كلمة إنجليزية بسيطة بس. الفخاخ الحقيقية بتظهر في:
 *   - العربي (الترميز، اتجاه النص، الـ stopwords)
 *   - الكلمات اللي فيها علامات (نقطتين، كوتيشن، أقواس)
 *   - البحث اللي نتايجه من مواقع كتير مختلفة
 * فالسكربت بيجرّب الحالات دي بنفسه.
 */

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { resolveProvider, providerStatus } from "./providers/index.js";
import { runSearch } from "./search.js";
import { buildSearchNote, searchNoteFilename, suggestTags } from "./note.js";
import { renderResults } from "./render.js";
import { parseFrontmatter } from "@caios/shared";

const DIR = path.dirname(fileURLToPath(import.meta.url));

const log = (...a) => console.log(...a);
const line = (c = "─") => log(c.repeat(68));

async function loadEnv() {
  const envPath = path.join(DIR, "..", "..", "config", ".env");
  try {
    const raw = await fs.readFile(envPath, "utf8");
    for (const l of raw.split("\n")) {
      const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
}

let issues = [];
const flag = (msg) => {
  issues.push(msg);
  log(`   🚩 ${msg}`);
};

/**
 * الفحوصات اللي بتمسك "شغال بس بيطلّع زبالة".
 *
 * وجود نتايج مش دليل على الصحة — النتيجة ممكن تكون لينك مكسور أو
 * عنوان فيه entities أو snippet فاضي. الفحوصات دي بتدوّر على الأنماط دي.
 */
function inspect(payload, { label }) {
  const rs = payload.results;
  log(`\n   📊 ${label}: ${rs.length} نتيجة من ${payload.providerName}`);

  if (!rs.length) {
    flag(`"${payload.query}" رجّع صفر نتايج — لو ده بحث معقول يبقى في مشكلة`);
    return;
  }

  for (const r of rs.slice(0, 4)) {
    log(`      ${r.rank}. ${r.title.slice(0, 60)}`);
    log(`         ${r.url.slice(0, 74)}`);
  }

  // 1. لينكات لسه ملفوفة في redirect المحرك
  const wrapped = rs.filter((r) => /duckduckgo\.com|bing\.com\/ck/i.test(r.url));
  if (wrapped.length) flag(`${wrapped.length} لينك لسه ملفوف في redirect — مش هيودّي لحتة`);

  // 2. URLs مش كاملة
  const badUrl = rs.filter((r) => !/^https?:\/\/.+\..+/.test(r.url));
  if (badUrl.length) flag(`${badUrl.length} URL مش صالح: ${badUrl.map((r) => r.url).join(", ")}`);

  // 3. HTML entities مسرّبة في النص
  const leaks = rs.filter((r) => /&(amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(r.title + r.snippet));
  if (leaks.length) flag(`${leaks.length} نتيجة فيها HTML entities: "${leaks[0].title.slice(0, 50)}"`);

  // 4. tags مسرّبة
  const tags = rs.filter((r) => /<[a-z/]/i.test(r.title + r.snippet));
  if (tags.length) flag(`${tags.length} نتيجة فيها HTML tags`);

  // 5. أغلبها من غير وصف
  const noSnip = rs.filter((r) => !r.snippet).length;
  if (noSnip > rs.length / 2) flag(`${noSnip}/${rs.length} من غير snippet — الـ selector اتغيّر؟`);

  // 6. تكرار عدّى من الـ dedupe
  const urls = rs.map((r) => r.url);
  if (new Set(urls).size !== urls.length) flag(`في URLs مكررة — الـ dedupe فوّت حاجة`);

  // 7. كل النتايج من موقع واحد
  const hosts = new Set(rs.map((r) => r.source));
  if (rs.length > 3 && hosts.size === 1) {
    flag(`كل النتايج من "${[...hosts][0]}" — تنوّع مشبوه`);
  }

  // 8. عناوين فاضية
  const empty = rs.filter((r) => r.title === "(بدون عنوان)").length;
  if (empty) flag(`${empty} نتيجة من غير عنوان`);

  log(`      ✓ ${hosts.size} موقع مختلف`);
}

// ─── main ────────────────────────────────────────────────────────────────

await loadEnv();

log(`\n🔎 CAIOS — dogfooding البحث`);
line("═");

const status = providerStatus(process.env);
for (const s of status) {
  log(`   ${s.configured ? "✅" : "🔴"} ${s.name.padEnd(26)} ${s.confidence}`);
}

const provider = resolveProvider(process.env);
log(`\n   المحرك المستخدم: ${provider.name}`);
if (provider.confidence === "unverified") {
  log(`   ⚠️  ثقته "unverified" — شغّل capture-fixtures.js الأول لو ينفع`);
}

const custom = process.argv[2];

/**
 * الحالات دي **مش عشوائية**. كل واحدة بتضرب فخ معروف:
 *   - عربي خالص      → الترميز والـ stopwords (باگ سيشن 06)
 *   - نقطتين          → كسر الـ YAML (باگ سيشن 05)
 *   - كوتيشن وأقواس   → كسر الـ frontmatter واللينكات
 *   - كلمة نادرة      → مسار "صفر نتايج"
 */
const CASES = custom
  ? [{ q: custom, label: "بحث من عندك" }]
  : [
      { q: "model context protocol", label: "إنجليزي عادي" },
      { q: "شرح البرمجة بالذكاء الاصطناعي", label: "عربي خالص" },
      { q: "Node.js: أفضل الممارسات", label: "نقطتين + خليط لغتين" },
      { q: 'ما هو "MCP" [شرح]', label: "كوتيشن وأقواس" },
      { q: "zzqqxx-كلمة-مش-موجودة-خالص-9182", label: "متوقع صفر نتايج" },
    ];

for (const c of CASES) {
  line();
  log(`🔍 ${c.label}: "${c.q}"`);
  try {
    const payload = await runSearch(provider, c.q, { limit: 8, noCache: true, env: process.env });
    inspect(payload, { label: c.label });

    // ─── جرّب بناء الـ note على النتايج الحقيقية ────────────────────
    // مش بنكتبها على الديسك — بنتحقق إن الـ YAML بيتقري، لأن ده بالظبط
    // اللي اتكسر في سيشن 05 أول ما دخلت عناوين حقيقية
    if (payload.results.length) {
      const note = buildSearchNote({
        query: c.q,
        results: payload.results,
        summary: "ملخص تجريبي للـ dogfooding.",
        provider: payload.provider,
        providerName: payload.providerName,
        confidence: payload.confidence,
        kind: payload.kind,
      });

      const { meta } = parseFrontmatter(note);
      if (!meta || !Object.keys(meta).length) {
        flag(`الـ frontmatter مقريش على "${c.q}" — الـ YAML اتكسر`);
      } else if (meta.query !== c.q) {
        flag(`الـ query اتكسر في الـ YAML: "${meta.query}" بدل "${c.q}"`);
      } else if (meta.results_count !== payload.results.length) {
        flag(`العداد غلط: ${meta.results_count} بدل ${payload.results.length}`);
      } else {
        log(`      ✓ الـ note اتبنت والـ YAML سليم (${meta.tags.length} tags)`);
      }

      const fname = searchNoteFilename(c.q);
      if (/[<>:"/\\|?*]/.test(fname.replace(/\.md$/, ""))) {
        flag(`اسم الملف فيه حرف ممنوع على ويندوز: ${fname}`);
      }

      const st = suggestTags(payload.results);
      log(`      ✓ tags مقترحة: ${st.join(", ") || "—"}`);
      for (const bad of ["على", "علي", "في", "من", "the", "and"]) {
        if (st.includes(bad)) flag(`stopword عدّى كـ tag: "${bad}"`);
      }
    }
  } catch (err) {
    if (c.label === "متوقع صفر نتايج") {
      log(`   ℹ️  رمى: ${err.message} (متوقع نوعاً ما)`);
    } else {
      flag(`رمى على "${c.q}": [${err.code ?? "?"}] ${err.message}`);
    }
  }
}

// ─── عيّنة من العرض النهائي ─────────────────────────────────────────────
line();
log(`📄 شكل المخرجات اللي الـ AI هيشوفها:\n`);
try {
  const p = await runSearch(provider, CASES[0].q, { limit: 3, env: process.env });
  log(renderResults(p).split("\n").slice(0, 22).map((l) => `   │ ${l}`).join("\n"));
} catch (err) {
  log(`   ❌ ${err.message}`);
}

// ─── الخلاصة ─────────────────────────────────────────────────────────────
line("═");
if (issues.length) {
  log(`🚩 ${issues.length} مشكلة اتصادت:\n`);
  issues.forEach((i, n) => log(`   ${n + 1}. ${i}`));
  log(`\n   ابعت الناتج ده لـ Claude في سيشن 07.`);
} else {
  log(`✅ مفيش مشاكل. البحث شغال على نتايج حقيقية.`);
  log(`\n   لو DuckDuckGo هو المحرك، شغّل capture-fixtures.js كمان`);
  log(`   عشان الـ fixture يبقى حقيقي والاختبارات تبقى دليل.`);
}
line("═");
process.exit(issues.length ? 1 : 0);
