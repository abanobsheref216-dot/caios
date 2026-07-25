/**
 * CAIOS — بناء notes الـ LinkedIn للـ vault
 *
 * منفصل عن `index.js` بنفس السبب اللي فصل `note.js` في سيشن 07 و 09:
 * الاختبار من غير ما نشغّل MCP server ولا نلمس شبكة.
 *
 * ─── الـ server مبيلخّصش (سادس مرة) ──────────────────────────────────────
 * `notes` و `why` parameters من الـ AI. الـ server بيحفظ الحقايق
 * (النص اللي اتنشر، الـ URN، الوقت) — لأن دي بيانات **حتمية**.
 * التفسير («ليه المنشور ده اشتغل») شغل الـ AI مش شغل الـ server.
 *
 * ⚠️ **الفرق الجوهري عن سيشن 09:** الـ note بتاعة إنستجرام كانت بتسجّل
 * حاجة **مقروءة** — لو ضاعت، تقراها تاني. الـ note هنا بتسجّل حاجة
 * **متعملة**، وقراية المنشور تاني عن طريق الـ API **مستحيلة**
 * (`r_member_social` مقفولة).
 *
 * يعني الـ note دي **المصدر الوحيد** لسجل اللي اتنشر. لو الحفظ فشل،
 * المعلومة ضاعت للأبد. عشان كده `buildPostNote` بيحفظ **النص الخام قبل
 * الـ escaping** كمان — النسخة اللي على LinkedIn فيها backslashes
 * والخام هو اللي ينفع يتعاد استخدامه.
 */

import { buildFrontmatter, normalizeTags, isoDate, slugify } from "@caios/shared";

/** اسم ملف المنشور — آخر جزء من الـ URN بيمنع التصادم في نفس اليوم */
export function postFilename(post) {
  const date = (post?.publishedAt ?? "").slice(0, 10) || isoDate();
  const hint = slugify(firstLine(post?.text) || "post", { maxLength: 40, fallback: "post" });
  const suffix = String(post?.urn ?? "").split(":").pop()?.slice(-8) ?? "";
  return `${date}-${hint}${suffix ? `-${suffix}` : ""}.md`;
}

export function profileFilename() {
  return "profile.md";
}

function firstLine(text) {
  return String(text ?? "").split("\n").find((l) => l.trim()) ?? "";
}

/**
 * تحذيرات فوق الـ note مش تحت — نفس قاعدة سيشن 08 و 09.
 *
 * اللي هيفتح الـ note بعد 6 شهور لازم يعرف حدودها **قبل** ما يبني
 * عليها قرار، مش بعد ما يقرا كل حاجة.
 */
function warningBlock(lines) {
  if (!lines.length) return [];
  return ["> [!warning] حدود البيانات دي", ...lines.map((l) => `> - ${l}`), ""];
}

/**
 * note البروفايل.
 *
 * ⚠️ **مفيش عدد متابعين هنا — وده مش نقص.** `/v2/userinfo` بيرجّع
 * الهوية بس (اسم، صورة، إيميل). عدد المتابعين والاتصالات محتاج
 * `r_basicprofile` أو Community Management API — الاتنين مقفولين.
 *
 * لو حطينا `followers: 0` أو سيبنا الحقل فاضي، اللي هيقرا الـ note
 * هيفتكر إن الرقم ده حقيقي. الغياب **الموسوم** أصدق من رقم مخترع.
 */
export function buildProfileNote({ profile, notes = "", tags = [], related = [] } = {}) {
  const date = isoDate();
  const warnings = [
    "`/v2/userinfo` بيرجّع الهوية بس — **مفيش عدد متابعين ولا اتصالات**.",
    "قراية المنشورات والإحصائيات مقفولة رسمياً (`r_member_social` صلاحية مقفولة).",
  ];
  if (!profile?.emailAvailable) {
    warnings.push("الإيميل مش موجود — التوكن مالوش صلاحية `email`.");
  }

  const fm = buildFrontmatter({
    title: `LinkedIn — ${profile?.name ?? "بروفايل"}`,
    tags: normalizeTags(["linkedin", "social", "profile", ...tags]),
    date,
    source: "linkedin-api/userinfo",
    related: related.length ? related : ["MOC-Social"],
  });

  const body = [
    `# 💼 ${profile?.name ?? "بروفايل LinkedIn"}`,
    "",
    ...warningBlock(warnings),
    "| | |",
    "|---|---|",
    `| الاسم | ${profile?.name ?? "—"} |`,
    `| الـ URN | \`${profile?.personUrn ?? "—"}\` |`,
    `| اللغة | ${profile?.locale ?? "—"} |`,
    `| الإيميل | ${profile?.email ?? "🔒 مش متاح"} |`,
    `| آخر تحديث | ${date} |`,
    "",
  ];

  if (notes.trim()) body.push("## 📝 ملاحظات", "", notes.trim(), "");
  body.push("## مرتبط بـ", "", (related.length ? related : ["MOC-Social"]).map((r) => `[[${r}]]`).join(" | "), "");

  return `${fm}\n${body.join("\n")}`;
}

/**
 * note لمنشور اتنشر.
 *
 * `raw` = النص زي ما أبانوب كتبه. `sent` = النص بعد الـ escaping زي
 * ما راح LinkedIn. الاتنين بيتحفظوا لأنهم **مش نفس الحاجة**، والفرق
 * بينهم هو بالظبط اللي هيلخبط حد بيقرا الـ note بعدين ويقول «أنا
 * مكتبتش backslashes دي».
 */
export function buildPostNote({
  post,
  raw = "",
  why = "",
  notes = "",
  tags = [],
  related = [],
} = {}) {
  const date = (post?.publishedAt ?? "").slice(0, 10) || isoDate();
  const title = firstLine(raw || post?.text) || "منشور LinkedIn";

  const fm = buildFrontmatter({
    title: title.slice(0, 80),
    tags: normalizeTags(["linkedin", "social", "post", ...tags]),
    date,
    source: post?.permalink || "linkedin-api/posts",
    related: related.length ? related : ["MOC-Social"],
  });

  const warnings = [
    "**الـ note دي المصدر الوحيد لسجل المنشور** — قراية المنشورات من الـ API مقفولة، فمفيش استرجاع.",
  ];
  if (!post?.urn) {
    warnings.push(
      "الـ URN مرجعش من LinkedIn رغم إن النشر نجح — المنشور موجود بس مفيش لينك مباشر ليه.",
    );
  }

  const body = [
    `# 💼 ${title.slice(0, 100)}`,
    "",
    ...warningBlock(warnings),
    "| | |",
    "|---|---|",
    `| اتنشر | ${post?.publishedAt ?? date} |`,
    `| الـ URN | ${post?.urn ? `\`${post.urn}\`` : "—"} |`,
    `| اللينك | ${post?.permalink ? `[فتح](${post.permalink})` : "—"} |`,
    `| الظهور | ${post?.visibility ?? "—"} |`,
    "",
    "## 📄 النص (زي ما اتكتب)",
    "",
    "```",
    raw || post?.text || "",
    "```",
    "",
  ];

  if (post?.text && raw && post.text !== raw) {
    body.push(
      "<details><summary>النص بعد الـ escaping (زي ما راح LinkedIn)</summary>",
      "",
      "```",
      post.text,
      "```",
      "",
      "</details>",
      "",
    );
  }

  if (why.trim()) body.push("## 🎯 ليه المنشور ده", "", why.trim(), "");
  if (notes.trim()) body.push("## 📝 ملاحظات", "", notes.trim(), "");

  body.push(
    "## مرتبط بـ",
    "",
    (related.length ? related : ["MOC-Social"]).map((r) => `[[${r}]]`).join(" | "),
    "",
  );

  return `${fm}\n${body.join("\n")}`;
}
