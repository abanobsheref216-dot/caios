/**
 * CAIOS — بناء تقرير البحث
 *
 * منفصل عن `index.js` بنفس السبب اللي فصل `note.js` في سيشن 07 و
 * `analysis.js` في سيشن 06: الاختبار من غير ما نشغّل MCP server.
 *
 * ─── الـ server مبيلخّصش (تالت مرة) ──────────────────────────────────────
 * `summary` و `conclusions` و `findings` كلهم **parameters** من الـ AI.
 * القاعدة دي اتكررت في كل server لحد دلوقتي وهي مش صدفة: tool بينادي AI
 * بيبقى بطيء، غالي، و**مش قابل للاختبار** — نفس المدخل بيدي مخرج مختلف.
 * الـ server بيجهّز، بينظّم، بيتحقق. الـ AI بيفكّر.
 */

import { buildFrontmatter, normalizeTags, isoDate, slugify, extractKeywords } from "@caios/shared";

/**
 * اقترح tags من كل المواد المجمّعة.
 *
 * بالعدّ مش بالـ AI — نفس `suggestTags` في سيشن 07 و `suggest_links` في
 * سيشن 04. الفرق هنا إن الـ corpus أوسع: عناوين الويب + عناوين الفيديوهات
 * + النص اللي اتقرا. corpus أوسع = كلمات متكررة أدل.
 */
export function suggestReportTags({ webResults = [], videos = [], pages = [] }, { limit = 6 } = {}) {
  const corpus = [
    ...webResults.map((r) => `${r.title ?? ""} ${r.snippet ?? ""}`),
    ...videos.map((v) => `${v.title ?? ""} ${v.snippet ?? ""}`),
    // النص الكامل بيغرق العناوين لو دخل كله — أول 2000 حرف من كل صفحة كفاية
    ...pages.map((p) => String(p.text ?? "").slice(0, 2000)),
  ].join(" \n ");

  return extractKeywords(corpus, { limit, minLength: 4 }).map((k) => k.word);
}

/**
 * عدّ المصادر حسب الـ domain.
 *
 * ⚠️ الرقم ده **مش تزيين**. 10 نتايج من موقع واحد و 10 نتايج من 10 مواقع
 * بيدّوا نفس الـ "10 مصادر" في الـ frontmatter — والفرق بينهم هو الفرق
 * بين بحث حقيقي وصدى لمصدر واحد. اللي هيقرا التقرير بعد شهر لازم يشوفه.
 */
export function countDomains(webResults = [], pages = []) {
  const map = new Map();
  for (const r of [...webResults, ...pages]) {
    let host = r.source;
    if (!host && r.url) {
      try {
        host = new URL(r.url).hostname.replace(/^www\./, "");
      } catch {
        host = null;
      }
    }
    if (!host) continue;
    map.set(host, (map.get(host) ?? 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([source, count]) => ({ source, count }));
}

/**
 * ⚠️ إشارات لازم تبان **فوق** التقرير مش تحت.
 *
 * الدرس من سيشن 07: اللي هيقرا التقرير بعد 3 شهور لازم يعرف حدود المادة
 * **قبل** ما يبني عليها. تحذير في آخر الصفحة تحذير متأخر.
 */
export function collectWarnings({ webResults = [], pages = [], videos = [], confidence = null }) {
  const w = [];

  if (confidence === "unverified") {
    w.push(
      `نتايج الويب جت من parser HTML متحققش من صفحة حقيقية — ` +
        `راجع أي رقم أو اقتباس قبل ما تعتمد عليه.`,
    );
  }

  const empty = pages.filter((p) => p.quality === "empty");
  if (empty.length) {
    w.push(
      `${empty.length} صفحة رجعت شبه فاضية (الأغلب محتواها بيتبني بـ JavaScript) — ` +
        `اللي مكتوب عنها هنا جاي من الـ snippet بتاع البحث بس.`,
    );
  }

  const thin = pages.filter((p) => p.quality === "thin");
  if (thin.length) w.push(`${thin.length} صفحة نصّها قصير — الاستخراج ممكن يكون ناقص.`);

  const truncated = pages.filter((p) => p.truncated);
  if (truncated.length) w.push(`${truncated.length} صفحة اتقصّت — التقرير شاف أولها بس.`);

  if (!pages.length && webResults.length) {
    w.push(
      `مفيش ولا صفحة اتقرت بالكامل — التقرير مبني على عناوين و snippets البحث بس.`,
    );
  }

  const noTranscript = videos.filter((v) => v.transcriptError);
  if (noTranscript.length) {
    w.push(`${noTranscript.length} فيديو ملوش ترجمة — اتحسب من العنوان والوصف بس.`);
  }

  return w;
}

/**
 * ابني محتوى تقرير البحث.
 *
 * الشكل ماشي على template سيشن 08 بالحرف، مع إضافة قسم "حدود البحث"
 * اللي مكانش في الـ template — لأن template من غير مكان للحدود بيخلي
 * التقرير يبان أكيد أكتر مما هو.
 */
export function buildResearchReport({
  topic,
  summary = "",
  webFindings = "",
  videoFindings = "",
  conclusions = "",
  webResults = [],
  videos = [],
  pages = [],
  tags = [],
  related = [],
  confidence = null,
  provider = "",
  date = isoDate(),
}) {
  const domains = countDomains(webResults, pages);
  const warnings = collectWarnings({ webResults, pages, videos, confidence });

  const allTags = normalizeTags([
    ...tags,
    ...(tags.length ? [] : suggestReportTags({ webResults, videos, pages })),
    "research",
  ]);

  const frontmatter = buildFrontmatter({
    title: `بحث: ${topic}`,
    tags: allTags,
    date,
    source: provider || "research-mcp",
    topic,
    web_sources: webResults.length,
    pages_read: pages.length,
    videos: videos.length,
    domains_count: domains.length,
    related,
  });

  const lines = [
    frontmatter,
    ``,
    `# بحث: ${topic}`,
    ``,
    `> 📅 ${date} · 🔗 ${webResults.length} نتيجة ويب من ${domains.length} موقع · ` +
      `📄 ${pages.length} صفحة اتقرت بالكامل · 🎬 ${videos.length} فيديو`,
  ];

  for (const warn of warnings) lines.push(`>`, `> ⚠️ ${warn}`);

  lines.push(``, `## 🎯 خلاصة`, ``, summary || `_(مفيش خلاصة — الـ AI مبعتش واحدة)_`, ``);

  // ─── من المقالات ───────────────────────────────────────────────────
  lines.push(`## 📊 من المقالات (${webResults.length} مصدر)`, ``);
  lines.push(webFindings || `_(مفيش تحليل مكتوب)_`, ``);

  if (webResults.length) {
    lines.push(`<details>`, `<summary>النتايج الخام</summary>`, ``);
    for (const r of webResults) {
      const read = pages.find((p) => sameUrl(p.url, r.url));
      const meta = [
        r.source ? `\`${r.source}\`` : null,
        r.date || null,
        read ? `✅ اتقرت (${read.chars} حرف)` : null,
        read?.quality === "empty" ? `⚠️ فاضية` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      lines.push(
        `- [${escapeMd(r.title)}](${r.url})${meta ? ` — ${meta}` : ""}`,
        r.snippet ? `  > ${r.snippet}` : ``,
      );
    }
    lines.push(``, `</details>`, ``);
  }

  // ─── من الفيديوهات ──────────────────────────────────────────────────
  lines.push(`## 🎬 من الفيديوهات (${videos.length} فيديو)`, ``);
  lines.push(videoFindings || `_(مفيش تحليل مكتوب)_`, ``);

  if (videos.length) {
    for (const v of videos) {
      const meta = [
        v.channel ? `**${v.channel}**` : null,
        v.duration || null,
        v.viewCount ? `${v.viewCount.toLocaleString("en-US")} مشاهدة` : null,
        v.transcriptError ? `⚠️ مفيش ترجمة` : v.transcriptChars ? `📝 ${v.transcriptChars} حرف` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      lines.push(`- [${escapeMd(v.title)}](${v.url})`, meta ? `  ${meta}` : ``);
      if (v.topics?.length) {
        lines.push(`  - المواضيع: ${v.topics.map((t) => t.title ?? t).join(" · ")}`);
      }
    }
    lines.push(``);
  }

  // ─── الاستنتاجات ────────────────────────────────────────────────────
  lines.push(`## 💡 الاستنتاجات`, ``, conclusions || `_(مفيش استنتاجات)_`, ``);

  // ─── حدود البحث ─────────────────────────────────────────────────────
  // مش في الـ template الأصلي. اتضاف لأن تقرير من غير حدود بيبان أكيد
  // أكتر مما هو — واللي بيقرا بعد شهور مش هيعرف إيه اللي متقراش.
  if (warnings.length) {
    lines.push(`## ⚠️ حدود البحث ده`, ``, ...warnings.map((w) => `- ${w}`), ``);
  }

  // ─── المصادر ────────────────────────────────────────────────────────
  lines.push(`## 📚 المصادر`, ``);
  if (webResults.length) {
    lines.push(`**ويب:**`, ...webResults.map((r) => `- ${r.url}`), ``);
  }
  if (videos.length) {
    lines.push(`**فيديو:**`, ...videos.map((v) => `- ${v.url}`), ``);
  }
  if (!webResults.length && !videos.length) lines.push(`_مفيش مصادر._`, ``);

  if (domains.length > 1) {
    lines.push(
      `<details>`,
      `<summary>توزيع المواقع</summary>`,
      ``,
      ...domains.map((d) => `- **${d.source}** — ${d.count}`),
      ``,
      `</details>`,
      ``,
    );
  }

  // ─── مرتبط بـ ───────────────────────────────────────────────────────
  // wikilinks إجبارية — style guide بتاع CLAUDE.md
  const links = related.length ? related.map((r) => `[[${r}]]`) : ["[[MOC-Research]]"];
  lines.push(`## 🔗 مرتبط بـ`, ``, links.join(" | "), ``);

  // بنجمع وبعدين بنقلّل الأسطر الفاضية المتتالية — الأقسام الاختيارية
  // بتسيب فراغات لما تبقى فاضية، والـ frontmatter لازم يفضل ملزوق فوق
  return lines
    .filter((l) => l !== undefined)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd() + "\n";
}

/**
 * اسم ملف التقرير.
 *
 * ⚠️ التاريخ **دايماً** — نفس قرار سيشن 07. بحث نفس الموضوع بعد شهر
 * لازم يبقى ملف تاني، لأن المقارنة بين نسختين هي أنفع حاجة في حفظ البحث.
 */
export function researchFilename(topic, { date = isoDate() } = {}) {
  const base = slugify(String(topic).trim(), { maxLength: 60, fallback: "research" });
  return `${date}-${base}.md`;
}

/** مقارنة URLs متسامحة مع اختلاف الـ trailing slash و www */
function sameUrl(a, b) {
  const norm = (x) => {
    try {
      const u = new URL(String(x));
      return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`;
    } catch {
      return String(x ?? "");
    }
  };
  return norm(a) === norm(b);
}

/** escape علامات markdown اللي بتكسر اللينك */
function escapeMd(s) {
  return String(s ?? "").replace(/([[\]])/g, "\\$1");
}
