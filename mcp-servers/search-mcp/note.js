/**
 * CAIOS — بناء note البحث للـ vault
 *
 * منفصل عن `index.js` عشان يتّختبر من غير ما نشغّل MCP server —
 * نفس السبب اللي خلّى `analysis.js` منفصل في سيشن 06.
 */

import { buildFrontmatter, normalizeTags, isoDate, slugify, extractKeywords } from "@caios/shared";

/**
 * اقترح tags من نتايج البحث.
 *
 * ⚠️ الاقتراح ده **بالعدّ، مش بالـ AI** — نفس قاعدة `suggest_links` في سيشن 04.
 * الـ AI اللي بينادي الـ tool هو اللي بيراجع ويقرر؛ الـ server بيديله نقطة
 * بداية ثابتة وقابلة للاختبار.
 *
 * بندوّر في العناوين والـ snippets مع بعض — العنوان لوحده قصير أوي إن
 * 10 نتايج يطلّعوا منه كلمة متكررة مرتين.
 */
export function suggestTags(results, { limit = 6 } = {}) {
  const corpus = results.map((r) => `${r.title} ${r.snippet}`).join(" \n ");
  return extractKeywords(corpus, { limit, minLength: 4 }).map((k) => k.word);
}

/**
 * جمّع النتايج حسب الـ domain.
 *
 * ليه ده مفيد للـ AI: 10 نتايج كلها من نفس الموقع معناها البحث ضيّق أوي أو
 * الموضوع عند مصدر واحد — إشارة مختلفة تماماً عن 10 نتايج من 10 مواقع.
 * الرقم ده بيبان في الـ note عشان اللي هيقرا بعد شهر يعرف كان في تنوّع ولا لأ.
 */
export function groupBySource(results) {
  const map = new Map();
  for (const r of results) {
    const key = r.source || "—";
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([source, count]) => ({ source, count }));
}

/**
 * ابني محتوى الـ note.
 *
 * الشكل ماشي على template الـ CLAUDE.md بالحرف: frontmatter → العنوان →
 * الملخص → التفاصيل → المصادر → مرتبط بـ. الـ wikilinks إجبارية
 * (الـ style guide: "كل note لازم فيها wikilinks").
 *
 * @param {object} p
 * @param {string} p.query
 * @param {Array} p.results
 * @param {string} [p.summary] - ملخص كتبه الـ AI. الـ server مبيلخّصش.
 * @param {string[]} [p.tags]
 * @param {string[]} [p.related]
 */
export function buildSearchNote({
  query,
  results = [],
  summary = "",
  tags = [],
  related = [],
  provider = "—",
  providerName = "",
  kind = "web",
  confidence = null,
  note = null,
  date = isoDate(),
}) {
  const sources = groupBySource(results);

  const allTags = normalizeTags([
    ...tags,
    ...(tags.length ? [] : suggestTags(results)), // اقترح بس لو الـ AI مبعتش
    "search",
    kind === "news" ? "news" : "research",
  ]);

  const frontmatter = buildFrontmatter({
    title: `بحث: ${query}`,
    tags: allTags,
    date,
    source: `${providerName || provider}`,
    query,
    kind,
    results_count: results.length,
    domains_count: sources.length,
    related,
  });

  const lines = [
    frontmatter,
    ``,
    `# بحث: ${query}`,
    ``,
    `> 🔎 ${providerName || provider} · ${results.length} نتيجة من ${sources.length} موقع · ${date}`,
  ];

  /**
   * التحذيرات فوق خالص — مش تحت.
   * لو الـ note دي هتتقري بعد 3 شهور، اللي هيقراها لازم يعرف إن الـ parser
   * كان "unverified" **قبل** ما يبني على النتايج، مش بعد ما يخلص.
   */
  if (confidence === "unverified") {
    lines.push(
      `>`,
      `> ⚠️ النتايج دي جت من parser HTML متحققش من صفحة حقيقية — ` +
        `راجع أي رقم أو اقتباس قبل ما تعتمد عليه.`,
    );
  }
  if (note) lines.push(`>`, `> ℹ️ ${note}`);

  lines.push(``, `## الملخص`, ``, summary || `_(مفيش ملخص — الـ AI مبعتش واحد)_`);

  lines.push(``, `## النتايج`, ``);

  if (!results.length) {
    lines.push(`_مفيش نتايج._`);
  } else {
    for (const r of results) {
      const meta = [
        r.source ? `\`${r.source}\`` : null,
        r.date || null,
        r.alsoFrom?.length ? `↔︎ لاقاه كمان: ${r.alsoFrom.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      lines.push(
        `### ${r.rank ?? "•"}. [${escapeMd(r.title)}](${r.url})`,
        ``,
        meta ? `${meta}` : "",
        ``,
        r.snippet ? `> ${r.snippet}` : `> _(مفيش وصف)_`,
        ``,
      );
    }
  }

  if (sources.length > 1) {
    lines.push(
      `## المواقع`,
      ``,
      ...sources.map((s) => `- **${s.source}** — ${s.count}`),
      ``,
    );
  }

  lines.push(`## المصادر`, ``, ...results.map((r) => `- ${r.url}`), ``);

  const links = related.length ? related.map((r) => `[[${r}]]`) : ["[[MOC-Research]]"];
  lines.push(`## مرتبط بـ`, ``, links.join(" | "), ``);

  return lines.filter((l) => l !== undefined).join("\n");
}

/**
 * عنوان الـ query → اسم ملف.
 *
 * ⚠️ بنضيف التاريخ **دايماً**. من غيره، بحث نفس الكلمة بعد شهر بيكتب فوق
 * الـ note القديمة — والمقارنة بين النتايج القديمة والجديدة هي أكتر حاجة
 * مفيدة في حفظ نتايج البحث أصلاً.
 */
export function searchNoteFilename(query, { date = isoDate() } = {}) {
  const base = slugify(String(query).trim(), { maxLength: 60, fallback: "search" });
  return `${date}-${base}.md`;
}

/** escape علامات markdown اللي بتكسر اللينك */
function escapeMd(s) {
  return String(s ?? "").replace(/([[\]])/g, "\\$1");
}
