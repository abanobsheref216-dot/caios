/**
 * فحص جودة الترجمة العربية — قبل ما نبني التلخيص فوقها
 *
 * ─── السؤال اللي بنجاوبه ─────────────────────────────────────────────────
 * `yt-dlp` بيدي 274 لغة على أي فيديو. بس دي مش لغات متساوية:
 *
 *   1. **ترجمة يدوية عربية** — كتبها بني آدم. الأدق.
 *   2. **ASR عربي** — الفيديو عربي والآلة سمعته وكتبته.
 *   3. **ar-en** — الفيديو إنجليزي، الآلة سمعته إنجليزي **وبعدين** ترجمته
 *      عربي. **غلطتين فوق بعض.**
 *
 * الـ 274 لغة أغلبها من النوع التالت. والتلخيص بيتبني فوق النص —
 * **نص بايظ بيطلّع ملخص بايظ واثق من نفسه**، وده أخطر من فشل واضح.
 *
 * ─── ليه بحث مش IDs مكتوبة ───────────────────────────────────────────────
 * نسخة أولى من `dogfood.js` كان فيها video IDs **متخترعة** طلعت
 * "Video unavailable". الملف ده بيستخدم `ytsearch` بتاع yt-dlp —
 * فالفيديوهات بتيجي من يوتيوب نفسه، مفيش حاجة متخيلة.
 *
 * ─── التشغيل ──────────────────────────────────────────────────────────────
 *     node mcp-servers/youtube-mcp/quality-check.js
 *     node mcp-servers/youtube-mcp/quality-check.js "https://youtu.be/ID"
 *
 * بعدين الزق المخرجات في المحادثة — **الأرقام بتشاور، والنص هو الدليل.**
 */

import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { parseTimedTextJson3, segmentsToText } from "./transcript.js";
import { extractKeywords } from "@caios/shared";

const exec = promisify(execFile);

async function yt(args, timeout = 120000) {
  const { stdout } = await exec("yt-dlp", args, {
    timeout,
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

// ─── مقاييس موضوعية ──────────────────────────────────────────────────────

/**
 * كل المقاييس دي **إشارات مش أحكام**.
 * الحكم النهائي بيتعمل بقراية النص — بالعين، مش بالعداد.
 */
function analyze(segments) {
  const text = segmentsToText(segments);
  const chars = [...text];

  const arabic = chars.filter((c) => /[؀-ۿ]/.test(c)).length;
  const latin = chars.filter((c) => /[A-Za-z]/.test(c)).length;

  // تكرار متتالي — بصمة الـ ASR الكلاسيكية
  let dupes = 0;
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].text === segments[i - 1].text) dupes++;
  }

  // segments قصيرة جداً = تقطيع مفتّت
  const lens = segments.map((s) => s.text.length);
  const avgLen = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
  const tiny = lens.filter((l) => l < 15).length;

  // علامات الترقيم — الـ ASR عادةً بيرجّع نص بدون ترقيم خالص
  const punct = (text.match(/[.؟!،؛:]/g) || []).length;

  return {
    text,
    chars: text.length,
    words: text.split(/\s+/).filter(Boolean).length,
    segments: segments.length,
    arabicRatio: arabic / (arabic + latin || 1),
    latinChars: latin,
    dupeRate: dupes / (segments.length || 1),
    avgSegLen: avgLen,
    tinySegRate: tiny / (segments.length || 1),
    punctPer100Words: (punct / (text.split(/\s+/).length || 1)) * 100,
    keywords: extractKeywords(text, { limit: 10 }),
  };
}

function report(label, kind, a) {
  console.log(`\n  \x1b[36m▸ ${label}\x1b[0m  (${kind})`);
  console.log(`    كلمات: ${a.words.toLocaleString("en-US")} · segments: ${a.segments} · حروف: ${a.chars.toLocaleString("en-US")}`);
  console.log(`    نسبة العربي: ${(a.arabicRatio * 100).toFixed(1)}% · حروف لاتينية: ${a.latinChars}`);
  console.log(`    تكرار متتالي: ${(a.dupeRate * 100).toFixed(1)}% · متوسط طول الـ segment: ${a.avgSegLen.toFixed(0)} حرف`);
  console.log(`    segments قصيرة (<15 حرف): ${(a.tinySegRate * 100).toFixed(1)}%`);
  console.log(`    ترقيم لكل 100 كلمة: ${a.punctPer100Words.toFixed(1)}`);
  console.log(`    كلمات مفتاحية: ${a.keywords.slice(0, 6).map((k) => `${k.word}(${k.count})`).join(" · ") || "—"}`);
  console.log(`\n    \x1b[33m📄 عينة (600 حرف) — دي الدليل الحقيقي:\x1b[0m`);
  console.log(`    ${"─".repeat(60)}`);
  console.log(
    a.text.slice(0, 600).replace(/(.{72})/g, "$1\n").split("\n").map((l) => "    " + l).join("\n"),
  );
  console.log(`    ${"─".repeat(60)}`);
}

/** نزّل لغة معينة وحلّلها */
async function fetchLang(videoId, lang, { auto }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "caios-q-"));
  try {
    await yt([
      "--skip-download",
      auto ? "--write-auto-subs" : "--write-subs",
      "--sub-langs", lang,
      "--sub-format", "json3",
      "--no-warnings",
      "-o", path.join(dir, "%(id)s.%(ext)s"),
      `https://www.youtube.com/watch?v=${videoId}`,
    ]);
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json3"));
    if (!files.length) return null;
    const raw = await fs.readFile(path.join(dir, files[0]), "utf8");
    const segs = parseTimedTextJson3(raw);
    return segs.length ? analyze(segs) : null;
  } catch {
    return null;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** الفيديوهات: من البحث مش من مخيلتي */
async function findVideos() {
  const QUERIES = [
    { q: "شرح البرمجة بايثون", why: "محتوى عربي تقني" },
    { q: "شرح الذكاء الاصطناعي", why: "محتوى عربي تقني" },
  ];
  const found = [];

  for (const { q, why } of QUERIES) {
    try {
      // --flat-playlist أسرع بكتير: بيجيب الـ IDs من غير استخراج كامل
      const out = await yt(["--flat-playlist", "-J", "--no-warnings", `ytsearch2:${q}`], 90000);
      for (const e of JSON.parse(out).entries ?? []) {
        if (e.id) found.push({ id: e.id, title: e.title ?? e.id, why });
      }
    } catch (err) {
      console.log(`  ⚠️ البحث عن "${q}" فشل: ${String(err.stderr || err.message).split("\n")[0]}`);
    }
  }
  return found;
}

// ─── main ────────────────────────────────────────────────────────────────

console.log("🔍 فحص جودة الترجمة العربية\n" + "=".repeat(64));

try {
  await yt(["--version"], 20000);
} catch {
  console.log("❌ yt-dlp مش متنصب — winget install yt-dlp");
  process.exit(1);
}

const arg = process.argv[2];
let videos;

if (arg) {
  const m = arg.match(/([A-Za-z0-9_-]{11})/);
  videos = m ? [{ id: m[1], title: "(من الأمر)", why: "اختيارك" }] : [];
} else {
  console.log("\n🔎 بندوّر على فيديوهات عربية تقنية (من يوتيوب مش من مخيلتي)…");
  videos = await findVideos();
}

if (!videos.length) {
  console.log("❌ مفيش فيديوهات. مرّر لينك بنفسك:  node quality-check.js \"https://youtu.be/ID\"");
  process.exit(1);
}

for (const v of videos) {
  console.log(`\n${"=".repeat(64)}`);
  console.log(`📺 ${v.title}`);
  console.log(`   https://youtu.be/${v.id}  ·  ${v.why}`);

  let meta;
  try {
    meta = JSON.parse(await yt(["-J", "--skip-download", "--no-warnings", `https://www.youtube.com/watch?v=${v.id}`]));
  } catch (e) {
    console.log(`   ❌ ${String(e.stderr || e.message).split("\n")[0]}`);
    continue;
  }

  const manual = Object.keys(meta.subtitles ?? {});
  const auto = Object.keys(meta.automatic_captions ?? {});
  console.log(`   المدة: ${Math.round((meta.duration ?? 0) / 60)} دقيقة · اللغة المعلنة: ${meta.language ?? "—"}`);
  console.log(`   يدوية: ${manual.length ? manual.slice(0, 8).join(", ") : "مفيش"}`);
  console.log(`   تلقائية: ${auto.length} لغة`);

  // الحالات التلاتة — كل واحدة لها مستوى ثقة مختلف
  if (manual.some((l) => l.startsWith("ar"))) {
    const a = await fetchLang(v.id, manual.find((l) => l.startsWith("ar")), { auto: false });
    if (a) report("عربي يدوي", "🥇 الأدق — كتبها إنسان", a);
  } else {
    console.log(`   ℹ️ مفيش ترجمة عربية يدوية`);
  }

  if (auto.includes("ar")) {
    const a = await fetchLang(v.id, "ar", { auto: true });
    if (a) report("عربي ASR", "🥈 الآلة سمعت عربي وكتبته", a);
  }

  const arEn = auto.find((l) => /^ar-/.test(l));
  if (arEn) {
    const a = await fetchLang(v.id, arEn, { auto: true });
    if (a) report(`مترجم آلياً (${arEn})`, "🥉 ASR إنجليزي + ترجمة — غلطتين فوق بعض", a);
  }
}

console.log(`\n${"=".repeat(64)}`);
console.log("📋 الزق كل ده في المحادثة — الأرقام بتشاور، بس **النص هو الدليل**.");
console.log("   السؤال مش «النص مفهوم؟» — السؤال «المصطلحات التقنية والأسماء صح؟»");
