/**
 * CAIOS — بناء notes الـ Instagram للـ vault
 *
 * منفصل عن `index.js` بنفس السبب اللي فصل `report.js` في سيشن 08 و
 * `note.js` في سيشن 07: الاختبار من غير ما نشغّل MCP server ولا نلمس شبكة.
 *
 * ─── الـ server مبيلخّصش (خامس مرة) ──────────────────────────────────────
 * `notes` و `insights_summary` parameters من الـ AI. الـ server بيجمع
 * الأرقام وبيحسب المشتقات منها (متوسط التفاعل، أحسن منشور) — لأن دي
 * حسابات **حتمية** ونفس المدخل بيدي نفس المخرج. التفسير شغل الـ AI.
 */

import { buildFrontmatter, normalizeTags, isoDate, slugify } from "@caios/shared";

/** اسم ملف الـ post note — الـ ID بيمنع التصادم بين منشورين بنفس اليوم */
export function postFilename(post) {
  const date = (post?.timestamp ?? "").slice(0, 10) || isoDate();
  const hint = slugify(firstLine(post?.caption) || "post", { maxLength: 40, fallback: "post" });
  // آخر 6 أرقام من الـ ID كفاية للتفريق ومش بتوحّش اسم الملف
  const suffix = String(post?.id ?? "").slice(-6);
  return `${date}-${hint}${suffix ? `-${suffix}` : ""}.md`;
}

export function dashboardFilename() {
  return "dashboard.md";
}

/**
 * إحصائيات مشتقّة من المنشورات.
 *
 * ⚠️ **المنشورات اللي بياناتها ناقصة بتتشال من الحساب مش بتتعد صفر.**
 * منشور `likes: null` (التوكن مالوش صلاحية) لو دخل المتوسط كصفر
 * هيسحب المتوسط لتحت ويخلّي الحساب يبان أسوأ من الحقيقة. `counted`
 * بيرجع مع النتيجة عشان يبان إن المتوسط ده على كام منشور فعلاً.
 */
export function summarizePosts(posts = []) {
  const withData = posts.filter((p) => p.engagement !== null && p.engagement !== undefined);

  if (!withData.length) {
    return { counted: 0, total: posts.length, avgEngagement: null, avgLikes: null, best: null };
  }

  const sum = (f) => withData.reduce((a, p) => a + (f(p) ?? 0), 0);
  const best = withData.reduce((a, b) => (b.engagement > a.engagement ? b : a));

  return {
    counted: withData.length,
    total: posts.length,
    avgEngagement: Math.round(sum((p) => p.engagement) / withData.length),
    avgLikes: Math.round(sum((p) => p.likes) / withData.length),
    best,
  };
}

/**
 * تحذيرات فوق الـ note مش تحت — نفس قاعدة سيشن 08.
 *
 * اللي هيفتح الـ dashboard بعد 3 شهور لازم يعرف إن الأرقام دي جت من
 * fallback هش **قبل** ما يبني عليها قرار.
 */
export function collectWarnings({ profile, posts = [], insights = [] }) {
  const w = [];

  if (profile?.source === "public") {
    w.push(
      `الأرقام دي جت من **الصفحة العامة** مش من الـ Graph API — ` +
        `تقريبية، ممكن تكون قديمة، والـ parser بتاعها متحققش من صفحة ` +
        `حقيقية. متبنيش عليها قرار من غير ما تراجعها في التطبيق.`,
    );
  }

  const missing = posts.filter((p) => p.engagement === null);
  if (missing.length) {
    w.push(
      `${missing.length} من ${posts.length} منشور من غير بيانات تفاعل — ` +
        `المتوسطات محسوبة على الباقي بس، مش على الكل.`,
    );
  }

  if (!insights.length && profile?.source === "graph") {
    w.push(
      `مفيش insights في الـ note دي — يا إما متطلبتش، يا إما التوكن ` +
        `مالوش \`instagram_manage_insights\`.`,
    );
  }

  return w;
}

/**
 * ابني الـ dashboard.
 *
 * القالب من `CLAUDE.md`: frontmatter (title/tags/date/source/related)
 * وبعدين ملخص، تفاصيل، مصادر، ومرتبط بـ.
 */
export function buildDashboard({
  profile,
  posts = [],
  insights = [],
  notes = "",
  tags = [],
  related = [],
  date = isoDate(),
}) {
  if (!profile) throw new Error("مفيش بيانات حساب — نادي get_profile الأول");

  const stats = summarizePosts(posts);
  const warnings = collectWarnings({ profile, posts, insights });
  const handle = profile.username ? `@${profile.username}` : "(بدون اسم مستخدم)";

  const fm = buildFrontmatter({
    title: `Instagram — ${handle}`,
    tags: normalizeTags([...tags, "instagram", "social", "dashboard"]),
    date,
    source: profile.source === "public" ? "instagram-public" : "instagram-graph",
    account: profile.username ?? null,
    followers: profile.followers,
    posts_tracked: posts.length,
    confidence: profile.confidence ?? "verified",
    related: uniq([...related, "MOC-Social"]),
  });

  const lines = [fm, ``, `# Instagram — ${handle}`, ``];

  if (warnings.length) {
    lines.push(`> [!warning] حدود البيانات`, ...warnings.map((x) => `> - ${x}`), ``);
  }

  lines.push(
    `## الملخص`,
    ``,
    profile.name ? `**${profile.name}**` : ``,
    profile.biography ? `\n${profile.biography}\n` : ``,
    `| | |`,
    `|---|---|`,
    `| 👥 المتابعين | ${fmtNum(profile.followers)} |`,
    `| ➡️ بيتابع | ${fmtNum(profile.following)} |`,
    `| 🖼️ المنشورات | ${fmtNum(profile.mediaCount)} |`,
    stats.counted
      ? `| ❤️ متوسط اللايكات | ${fmtNum(stats.avgLikes)} _(على ${stats.counted} منشور)_ |`
      : ``,
    stats.counted ? `| 🔥 متوسط التفاعل | ${fmtNum(stats.avgEngagement)} |` : ``,
    profile.website ? `| 🔗 الموقع | ${profile.website} |` : ``,
    ``,
  );

  if (notes.trim()) lines.push(`## التفاصيل`, ``, notes.trim(), ``);

  if (insights.length) {
    lines.push(`## 📊 الإحصائيات`, ``, `| المقياس | الإجمالي | الفترة |`, `|---|---|---|`);
    for (const i of insights) {
      lines.push(`| ${i.title ?? i.metric} | ${fmtNum(i.total)} | ${i.period ?? "—"} |`);
    }
    lines.push(``);
  }

  if (posts.length) {
    lines.push(
      `## 🖼️ آخر المنشورات`,
      ``,
      `| التاريخ | النوع | ❤️ | 💬 | المنشور |`,
      `|---|---|---|---|---|`,
    );
    for (const p of posts) {
      const cap = truncate(firstLine(p.caption) || "_(بدون كابشن)_", 60);
      const link = p.permalink ? `[${cap}](${p.permalink})` : cap;
      lines.push(
        `| ${(p.timestamp ?? "").slice(0, 10) || "—"} | ${p.type ?? "—"} | ` +
          `${fmtNum(p.likes)} | ${fmtNum(p.comments)} | ${link} |`,
      );
    }
    lines.push(``);

    if (stats.best) {
      lines.push(
        `**أعلى منشور تفاعلاً:** ` +
          (stats.best.permalink
            ? `[${truncate(firstLine(stats.best.caption) || "منشور", 60)}](${stats.best.permalink})`
            : truncate(firstLine(stats.best.caption) || "منشور", 60)) +
          ` — ${fmtNum(stats.best.engagement)} تفاعل`,
        ``,
      );
    }
  }

  lines.push(
    `## المصادر`,
    ``,
    profile.source === "graph"
      ? `- Instagram Graph API${profile.id ? ` — حساب \`${profile.id}\`` : ""}`
      : `- الصفحة العامة لـ instagram.com/${profile.username ?? ""} ⚠️ غير متحقق منه`,
    `- اتجمعت: ${date}`,
    ``,
    `## مرتبط بـ`,
    uniq([...related, "MOC-Social"]).map((r) => `[[${r}]]`).join(" | "),
    ``,
  );

  return lines.filter((l) => l !== undefined).join("\n").replace(/\n{3,}/g, "\n\n");
}

/** note لمنشور واحد بتحليله وتعليقاته */
export function buildPostNote({
  post,
  comments = [],
  insights = [],
  analysis = "",
  tags = [],
  related = [],
  date = isoDate(),
}) {
  if (!post?.id) throw new Error("مفيش منشور");

  const title = truncate(firstLine(post.caption) || `منشور ${post.id}`, 70);

  const fm = buildFrontmatter({
    title,
    tags: normalizeTags([...tags, "instagram", "post"]),
    date: (post.timestamp ?? "").slice(0, 10) || date,
    source: post.permalink ?? "instagram",
    post_id: post.id,
    media_type: post.type,
    likes: post.likes,
    comments: post.comments,
    related: uniq([...related, "MOC-Social"]),
  });

  const lines = [
    fm,
    ``,
    `# ${title}`,
    ``,
    `## الملخص`,
    ``,
    `${post.permalink ?? ""}`,
    `📅 ${(post.timestamp ?? "").slice(0, 10) || "—"} · ` +
      `${post.type ?? "—"} · ❤️ ${fmtNum(post.likes)} · 💬 ${fmtNum(post.comments)}`,
    ``,
  ];

  if (post.caption) lines.push(`## التفاصيل`, ``, `### الكابشن`, ``, quote(post.caption), ``);

  if (analysis.trim()) lines.push(`### التحليل`, ``, analysis.trim(), ``);

  if (insights.length) {
    lines.push(`### 📊 الإحصائيات`, ``, `| المقياس | القيمة |`, `|---|---|`);
    for (const i of insights) lines.push(`| ${i.title ?? i.metric} | ${fmtNum(i.total)} |`);
    lines.push(``);
  }

  if (comments.length) {
    lines.push(`### 💬 التعليقات (${comments.length})`, ``);
    for (const c of comments) {
      lines.push(
        `- **@${c.username ?? "?"}**${c.likes ? ` (${c.likes} ❤️)` : ""}: ` +
          truncate(String(c.text ?? "").replace(/\n+/g, " "), 200),
      );
    }
    lines.push(``);
  }

  lines.push(
    `## المصادر`,
    ``,
    `- ${post.permalink ?? `Instagram — منشور ${post.id}`}`,
    ``,
    `## مرتبط بـ`,
    uniq([...related, "MOC-Social"]).map((r) => `[[${r}]]`).join(" | "),
    ``,
  );

  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

// ─── Utils ───────────────────────────────────────────────────────────────

/**
 * ⚠️ `null` معناها "معرفناش" و `0` معناها "صفر". الاتنين بيتعرضوا مختلف.
 * `||` كان هيبلع الصفر ويعرضه `—` — وده كذب على منشور فعلاً مجابش لايك.
 */
function fmtNum(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  return Number(n).toLocaleString("en-US");
}

function firstLine(s) {
  return String(s ?? "").split("\n").find((l) => l.trim()) ?? "";
}

function truncate(s, max) {
  const t = String(s ?? "").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function quote(s) {
  return String(s ?? "")
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
}

function uniq(arr) {
  return [...new Set(arr.filter(Boolean))];
}
