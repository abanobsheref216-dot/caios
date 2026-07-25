/**
 * CAIOS — عرض نتايج البحث كـ markdown
 *
 * ─── ليه ده ملف لوحده ────────────────────────────────────────────────────
 * كان جوا `index.js` في أول نسخة. المشكلة إن `index.js` فيه
 * `await server.connect(transport)` على مستوى الملف — يعني أي `import`
 * منه **بيشغّل MCP server**. الاختبار كان هيعلّق مستني stdin.
 *
 * القاعدة اللي طلعت من ده: **أي منطق عايز تختبره ميعيشش في ملف فيه
 * side effect على مستوى الـ module.** `index.js` بقى wiring بس.
 */

/**
 * الترتيب مقصود: العنوان كلينك، بعده الـ metadata في سطر واحد، بعده
 * الـ snippet كـ blockquote. الـ AI بيقرا ده كنص — فالتنسيق المتسق
 * بيخليه يقدر يشاور على "النتيجة رقم 3" من غير لبس.
 */
export function renderResults(payload, { showUrl = true } = {}) {
  const { query, results = [], providerName, provider, cached, confidence, note } = payload;

  const head = [
    `# 🔎 ${query}`,
    `**${providerName ?? provider}** · ${results.length} نتيجة` +
      (cached ? " · 💾 من الـ cache" : "") +
      (payload.providers?.length > 1 ? ` · دمج: ${payload.providers.join(" + ")}` : ""),
  ];

  /**
   * التحذير فوق خالص — قبل أي نتيجة.
   * لو حطيناه تحت، الـ AI ممكن يبني استنتاج على النتايج ويوصل للتحذير
   * بعد ما يبقى خلاص كوّن رأيه.
   */
  if (confidence === "unverified") {
    head.push(
      ``,
      `> ⚠️ الـ provider ده بيقرا HTML من غير عقد رسمي، والـ parser بتاعه`,
      `> متحققش من صفحة حقيقية لسه. راجع أي اقتباس قبل ما تعتمد عليه.`,
    );
  }
  if (note) head.push(``, `> ℹ️ ${note}`);
  if (payload.errors?.length) {
    head.push(
      ``,
      `> ⚠️ providers فشلوا: ` +
        payload.errors.map((e) => `${e.provider} (${e.message})`).join(" · "),
    );
  }

  /**
   * "مفيش نتايج" لازم تقول الخطوة الجاية.
   * البحث الفاضي أكتر حالة الـ AI بيقف عندها — فبنديله 3 حاجات يجربها
   * بدل ما يرجّع للمستخدم "ملقتش حاجة".
   */
  if (!results.length) {
    return [
      ...head,
      ``,
      `مفيش نتايج.`,
      ``,
      `💡 جرّب كلمات أعم، أو شيل الفلتر الزمني (\`freshness\`)، أو غيّر الـ provider.`,
    ].join("\n");
  }

  const body = results.map((r) => {
    const meta = [
      r.source ? `\`${r.source}\`` : null,
      r.date || null,
      r.alsoFrom?.length ? `↔︎ ${r.alsoFrom.join(", ")}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return [
      ``,
      `## ${r.rank ?? "•"}. ${r.title}`,
      meta || null,
      showUrl ? `${r.url}` : null,
      ``,
      r.snippet ? `> ${r.snippet}` : `> _(مفيش وصف)_`,
    ]
      .filter((x) => x !== null)
      .join("\n");
  });

  return [
    ...head,
    ...body,
    ``,
    `---`,
    `💡 **الخطوة الجاية:** \`save_search_results\` عشان تحفظ دول في الـ vault ` +
      `مع ملخص من عندك.`,
  ].join("\n");
}

/** حوّل args الجايه من الـ AI لـ options موحّدة (مع clamp للحدود) */
export function searchOptions(args = {}, env = process.env) {
  return {
    limit: Math.min(Math.max(Number(args.limit) || 10, 1), 20),
    freshness: args.freshness || undefined,
    region: args.region || undefined,
    safe: args.safe !== false,
    noCache: args.no_cache === true,
    env,
  };
}
