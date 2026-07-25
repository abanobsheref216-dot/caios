/**
 * CAIOS — dogfooding الـ research workflow (SESSION_08)
 *
 * ⚠️ **لازم يتشغّل من ويندوز.** الـ sandbox محجوب عن كل محركات البحث
 * وعن معظم المواقع — تشغيله هناك بيدي "كله فشل" وده مش نتيجة.
 *
 *     node dogfood.js                     # الحالات الافتراضية
 *     node dogfood.js "موضوع من عندك"
 *
 * ─── ليه ده موجود أصلاً ──────────────────────────────────────────────────
 * درس سيشن 04 اللي اتكرر في 05 و 06 و 07: **الـ tests بتثبت إن الكود
 * بيعمل اللي انت متوقعه — الـ dogfooding بيثبت إن توقعاتك نفسها صح.**
 *
 * كل اختبارات `fetch.js` ماشية على fixtures مكتوبة بإيدي. صفحة ويب
 * حقيقية واحدة ممكن تكسر الـ parser بطريقة ملهاش أي وجود في الـ fixture.
 *
 * الحالات مختارة عشان تضرب الفخاخ المعروفة مش عشان تعدّي:
 *   1. موضوع عربي — الـ tokenizer والـ slug
 *   2. موضوع فيه نقطتين وكوتيشن — كسر الـ YAML (باگ سيشن 05)
 *   3. موضوع تقني إنجليزي — الحالة السهلة، للمقارنة
 *   4. موضوع نادر — بحث بصفر نتايج أو نتيجة واحدة
 */

import { runSearch } from "search-mcp/search.js";
import { resolveProvider, providerStatus } from "search-mcp/providers/index.js";
import * as ytdlp from "youtube-mcp/ytdlp.js";
import { fetchPage } from "./fetch.js";
import { buildResearchReport, researchFilename, countDomains } from "./report.js";
import { parseFrontmatter } from "@caios/shared";

const CASES = [
  "الذكاء الاصطناعي في التعليم",
  'MCP: إزاي تبني server بالـ "Node.js"',
  "model context protocol specification",
  "زغلول دامور طريقة تحضير نادرة جداً 2026",
];

const topics = process.argv.slice(2).length ? process.argv.slice(2) : CASES;

const provider = resolveProvider(process.env);
const status = providerStatus(process.env).find((s) => s.configured);

console.log(`\n🔬 dogfooding الـ research workflow`);
console.log(`   المحرك: ${provider.name} (ثقة: ${provider.confidence})`);
if (provider.confidence === "unverified") {
  console.log(`   ⚠️ الـ parser متحققش من صفحة حقيقية — شغّل capture-fixtures.js في search-mcp`);
}
console.log(`   yt-dlp: ${(await ytdlp.findYtDlp()) ? "✅ موجود" : "🔴 مش متنصب"}\n`);

let problems = 0;

for (const topic of topics) {
  console.log(`${"═".repeat(70)}`);
  console.log(`📌 ${topic}`);
  console.log(`${"═".repeat(70)}`);

  // ─── 1) البحث ───────────────────────────────────────────────────────
  let payload;
  try {
    payload = await runSearch(provider, topic, { limit: 8, kind: "web", safe: true });
    console.log(`  🔎 ${payload.results.length} نتيجة من ${countDomains(payload.results).length} موقع`);
    if (!payload.results.length) {
      console.log(`     ⚠️ صفر نتايج — ده متوقع للموضوع النادر، ومشكلة لأي حاجة تانية`);
    }
  } catch (err) {
    problems++;
    console.log(`  🔴 البحث فشل: [${err.code ?? "?"}] ${err.message}`);
    continue;
  }

  // ─── 2) الفيديوهات ──────────────────────────────────────────────────
  let videos = [];
  try {
    videos = await ytdlp.searchVideos(topic, { limit: 3 });
    console.log(`  🎬 ${videos.length} فيديو`);
  } catch (err) {
    console.log(`  ⚠️ يوتيوب: [${err.code ?? "?"}] ${err.message}`);
  }

  // ─── 3) قراية الصفحات — هنا بيقع الكلام عادةً ───────────────────────
  const targets = payload.results.slice(0, 3);
  const settled = await Promise.allSettled(targets.map((r) => fetchPage(r.url)));
  const pages = [];

  settled.forEach((s, i) => {
    if (s.status === "fulfilled") {
      const p = s.value;
      pages.push({ ...p, source: targets[i].source });
      const flag = p.quality === "ok" ? "✅" : p.quality === "thin" ? "🟡" : "🔴";
      console.log(
        `  ${flag} ${targets[i].source} — ${p.chars} حرف · ${p.quality} · من الـ ${p.extractedFrom}`,
      );
      // ⚠️ ده اللي بيكشف كسر الـ parser: صفحة فيها HTML كتير ونص قليل
      if (p.quality !== "empty" && p.fullLength > 5000 && p.chars < 500) {
        problems++;
        console.log(`     🔴 الصفحة كبيرة (${p.fullLength}) والمستخرَج قزم — الاستخراج مكسور؟`);
      }
    } else {
      console.log(`  ⚪ ${targets[i].source} — [${s.reason?.code ?? "?"}] ${s.reason?.message}`);
    }
  });

  const emptyRate = pages.length ? pages.filter((p) => p.quality === "empty").length / pages.length : 0;
  if (pages.length >= 2 && emptyRate === 1) {
    problems++;
    console.log(`  🔴 **كل** الصفحات رجعت فاضية — ده مش صدفة، راجع htmlToText`);
  }

  // ─── 4) التقرير ─────────────────────────────────────────────────────
  const md = buildResearchReport({
    topic,
    summary: "(dogfooding — مفيش ملخص من AI)",
    webResults: payload.results,
    videos,
    pages,
    confidence: payload.confidence,
    provider: payload.providerName,
  });

  const fm = parseFrontmatter(md);
  const file = researchFilename(topic);

  // ⚠️ الفحص ده هو الأهم: الـ YAML بيتكسر بصمت، والـ note بتبان سليمة
  //    في الـ terminal وبتبقى مكسورة في Obsidian
  if (!fm.meta.title) {
    problems++;
    console.log(`  🔴 الـ frontmatter متقراش — الـ YAML اتكسر على الموضوع ده`);
    console.log(md.split("\n").slice(0, 12).join("\n"));
  } else {
    console.log(`  📄 ${file} — ${md.length} حرف · frontmatter سليم`);
  }

  if (/[<>:"/\\|?*]/.test(file)) {
    problems++;
    console.log(`  🔴 اسم الملف فيه حرف ممنوع على ويندوز: ${file}`);
  }

  console.log("");
}

console.log(`${"═".repeat(70)}`);
console.log(problems === 0 ? `✅ عدّى من غير مشاكل` : `🔴 ${problems} مشكلة محتاجة نظرة`);
console.log(`${"═".repeat(70)}\n`);

process.exit(problems === 0 ? 0 : 1);
