/**
 * CAIOS shared — نظام البروجيكتس
 *
 * دالة **نقية**: بتاخد وصف بروجيكت وبترجّع الملفات اللي المفروض تتكتب.
 * مفيش قراية ملفات، مفيش كتابة، مفيش `new Date()` جوّه —
 * نفس عقد `dashboard.js` و `memory.js` بالظبط.
 *
 * ─────────────────────────────────────────────────────────────
 * 🟢 القرار المعماري 1: الملفات بره الـ vault، الذاكرة جوّه
 *
 *   projects/<slug>/        →  كود، دatasets، مخرجات، أي حاجة binary
 *   vault/projects/<slug>/  →  الذاكرة والنوتات بس
 *
 * الإغراء إنك تحط كل حاجة في الـ vault عشان "كله في مكان واحد".
 * ده بيكسر حاجتين: Obsidian بيفهرس كل ملف نصي فبتلاقي CSV و log
 * داخلين في نتايج البحث، والـ graph بيتلوّث بعقد ملهاش روابط.
 * ده بالظبط اللي حصل في سيشن 05 لما الاختبارات كانت بتكتب في الـ vault
 * الحقيقي و `_test-sandbox` لوّث إحصائيات الـ graph.
 *
 * 🟢 القرار المعماري 2: السجل **بيتولّد**، مبيتخزّنش
 *
 * الإغراء التاني إنك تعمل `projects/registry.json` وتحدّثه مع كل
 * بروجيكت جديد. **متعملهاش.** ده بيخلق مصدرين للحقيقة، وأول ما
 * حد يضيف فولدر بإيده أو يمسح واحد، السجل بيكدب بصمت.
 *
 * إحنا اتلسعنا من ده بالظبط: `MASTER_PROGRESS` كان بيقول
 * instagram-mcp = 87 اختبار والحقيقي 122 — الرقم اتجمّد عند سيشن 09
 * وفضل غلط 4 سيشنز. الرقم المخزّن **بيقدم**، الرقم المحسوب لأ.
 *
 * فالمصدر الوحيد للحقيقة هو `projects/<slug>/project.json`،
 * و `MOC-Projects.md` **بيتبني من مسح الفولدرات** كل مرة.
 *
 * 🟢 القرار المعماري 3: ذاكرة البروجيكت بتستخدم **نفس** علامات الذاكرة الكبيرة
 *
 * `projects/<slug>/memory/context.md` بيتكتب بنفس العلامات
 * (🔄 🟡 🟢 📁 ⚠️ ✅) اللي في `memory/context.md`. يعني نفس
 * `buildMemory` بيشتغل عليه من غير سطر كود جديد، ونفس القاعدة بتتطبّق:
 * الدرس بيروح الأرشيف والحالة بتفضل.
 *
 * ده مش توفير كود — ده إن البروجيكت **بيرث الانضباط**. لو كان ليه
 * نظام ذاكرة تاني، كان هيتضخّم بره أي رقابة زي ما context.md عمل.
 * ─────────────────────────────────────────────────────────────
 */

import { slugify } from "./paths.js";
import { buildFrontmatter } from "./frontmatter.js";

/**
 * أنواع البروجيكتس — بتحدد الفولدرات اللي بتتعمل بس.
 * مقصودة إنها قليلة: كل نوع جديد لازم يبرر نفسه بفولدر مختلف فعلاً.
 */
export const PROJECT_KINDS = {
  research: { dirs: ["data", "sources", "output"], label: "بحث" },
  code: { dirs: ["src", "test", "output"], label: "كود" },
  content: { dirs: ["drafts", "assets", "output"], label: "محتوى" },
  general: { dirs: ["data", "output"], label: "عام" },
};

export const DEFAULT_KIND = "general";

/** الفولدرات اللي بتتعمل لكل بروجيكت مهما كان نوعه */
const ALWAYS_DIRS = ["memory"];

/**
 * الأسماء اللي ممنوع تبقى slug لبروجيكت.
 *
 * مش عشان الأمان — `createSafePath` بيغطي ده. ده عشان **التصادم**:
 * `projects/memory/` هيتلغبط مع فولدر الذاكرة، و `projects/shared/`
 * هيتلغبط مع الـ workspace. الاسم اللي بيلخبط بني آدم بيلخبط سكربت.
 */
export const RESERVED_SLUGS = new Set([
  "memory", "shared", "vault", "bin", "config", "node_modules",
  "mcp-servers", "workflows", "sessions", "projects", "test", "src",
]);

/**
 * تحقق من اسم بروجيكت وحوّله لـ slug.
 *
 * بيرجّع `{ ok, slug, errors, warnings }` — **مبيرميش exception**.
 * السبب: ده بيتنادى من CLI بيعرض الأخطاء كلها مرة واحدة، ومن اختبار
 * بيتأكد إن الرفض حصل. الـ exception كان هيوقف على أول خطأ.
 */
export function validateProjectName(input, { existingSlugs = [] } = {}) {
  const errors = [];
  const warnings = [];
  const name = String(input ?? "").trim();

  if (!name) {
    return { ok: false, slug: "", name: "", errors: ["الاسم فاضي"], warnings };
  }

  // ⚠️ `slugify` بيتكفّل بالحروف الممنوعة على ويندوز والأسماء المحجوزة
  // (CON, PRN…) والـ zero-width chars. مش بنعيد المنطق ده هنا.
  // بنمرّر maxLength أقصر من الافتراضي لأن ده **اسم فولدر** هيتحط جواه
  // مسارات تانية — 80 حرف + مسار جوّاه بيقرّب من حد 260 حرف بتاع ويندوز.
  // ⚠️ المسافات بتتحوّل لـ `-` **بعد** slugify.
  //
  // السبب مش شكلي: الـ slug ده بيتحط في أوامر
  // (`npm run project:context <slug>`) وفي wikilinks. المسافة بتخلّي
  // الأمر محتاج كوتيشن، والنسيان بيخلّي PowerShell يقرا الكلمة
  // التانية كـ argument تاني — وده بيفشل بصمت مش بخطأ واضح.
  //
  // نفس قاعدة `CLAUDE.md`: kebab-case للكود، Title Case للنوتات.
  // الاسم المعروض (`name`) بيفضل بمسافاته في الـ frontmatter.
  const slug = slugify(name, { maxLength: 48, fallback: "" })
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!slug) errors.push(`"${name}" مبيسيبش أي حروف صالحة لاسم فولدر`);

  if (RESERVED_SLUGS.has(slug.toLowerCase())) {
    errors.push(`"${slug}" اسم محجوز — بيتصادم مع فولدر في الـ workspace`);
  }

  // المقارنة case-insensitive عن قصد: ويندوز مبيفرقش بين
  // `projects/Alpha` و `projects/alpha`، ولينكس بيفرّق. لو سمحنا
  // بالاتنين، الريبو بيشتغل على جهاز ويقع على التاني.
  const lower = slug.toLowerCase();
  if (existingSlugs.some((s) => String(s).toLowerCase() === lower)) {
    errors.push(`فيه بروجيكت بنفس الاسم خلاص: "${slug}"`);
  }

  if (slug !== name) {
    warnings.push(`الاسم اتحوّل لـ "${slug}" عشان يبقى صالح كاسم فولدر`);
  }

  return { ok: errors.length === 0, slug, name, errors, warnings };
}

/**
 * ابني كل ملفات البروجيكت الجديد.
 *
 * بيرجّع `{ slug, dirs, files, note }` — **وصف** لللي المفروض يتكتب،
 * مش كتابة. اللي بيكتب هو `bin/new-project.js`.
 *
 * الفصل ده مش شكلي: يعني الاختبار يقدر يتأكد من **محتوى** كل ملف
 * من غير ما يلمس ديسك، والـ CLI يقدر يعرض معاينة قبل ما يكتب.
 */
export function buildProject({
  name,
  slug,
  kind = DEFAULT_KIND,
  description = "",
  tags = [],
  generatedAt,
  session = null,
}) {
  if (!generatedAt) throw new Error("generatedAt مطلوب — الدالة نقية، مبتقراش الوقت");
  if (!slug) throw new Error("slug مطلوب");

  const spec = PROJECT_KINDS[kind] ?? PROJECT_KINDS[DEFAULT_KIND];
  const resolvedKind = PROJECT_KINDS[kind] ? kind : DEFAULT_KIND;
  const title = name || slug;

  const dirs = [...ALWAYS_DIRS, ...spec.dirs];

  // الـ tags: `project` دايماً موجودة عشان `search_vault` يقدر يجمّعهم،
  // و `normalizeTags` بيتكفّل بالـ lowercase والتكرار
  const noteTags = ["caios", "project", resolvedKind, ...tags];

  const files = [];

  // ─── 1. المصدر الوحيد للحقيقة ────────────────────────────────────
  //
  // 🔴 الملف ده هو اللي بيخلّي البروجيكت "موجود". السجل المركزي
  // بيتبني من مسح الملفات دي — فلو اتمسح، البروجيكت بيختفي من السجل
  // حتى لو الفولدر لسه موجود. ده **مقصود**: فولدر من غير project.json
  // هو فولدر مش بروجيكت.
  files.push({
    path: `projects/${slug}/project.json`,
    content: JSON.stringify(
      {
        slug,
        name: title,
        kind: resolvedKind,
        description,
        created: generatedAt,
        session,
        tags: noteTags,
        // مسار الذاكرة مكتوب صراحةً مش مستنتج — عشان لو التقسيم
        // اتغيّر في المستقبل، البروجيكتس القديمة تفضل تشتغل
        memory: `projects/${slug}/memory/context.md`,
        note: `vault/projects/${slug}/${slug}.md`,
      },
      null,
      2,
    ) + "\n",
  });

  // ─── 2. ذاكرة البروجيكت ─────────────────────────────────────────
  //
  // بنفس علامات الذاكرة الكبيرة بالظبط — عشان `buildMemory` يشتغل
  // عليها من غير أي كود جديد.
  files.push({
    path: `projects/${slug}/memory/context.md`,
    content: projectContext({ title, slug, kind: resolvedKind, description, generatedAt }),
  });

  // ─── 3. الواجهة ─────────────────────────────────────────────────
  files.push({
    path: `projects/${slug}/README.md`,
    content: projectReadme({ title, slug, kind: resolvedKind, spec, description, generatedAt }),
  });

  // ─── 4. النوتة في الـ vault — دي اللي بتدخل الـ graph ────────────
  const note = {
    path: `vault/projects/${slug}/${slug}.md`,
    content: projectNote({ title, slug, kind: resolvedKind, description, tags: noteTags, generatedAt, session }),
  };
  files.push(note);

  // ─── 5. `.gitkeep` للفولدرات الفاضية ────────────────────────────
  //
  // git مبيتتبعش فولدر فاضي. من غير ده، `git clone` بيجيب بروجيكت
  // ناقص نص فولدراته والسكربتات بتقع على مسار مش موجود.
  for (const d of dirs) {
    if (d === "memory") continue; // فيها context.md خلاص
    files.push({ path: `projects/${slug}/${d}/.gitkeep`, content: "" });
  }

  return { slug, name: title, kind: resolvedKind, dirs, files, note };
}

/**
 * ذاكرة البروجيكت الأولية.
 *
 * ⚠️ العلامات هنا **مش زينة** — هي اللي `classify` في `memory.js`
 * بيقرا منها. لو اتغيّرت، القسم بيطلع `unclassified`.
 */
function projectContext({ title, slug, kind, description, generatedAt }) {
  return `# 📍 Context — ${title}

> **آخر تحديث:** ${generatedAt}
> **ذاكرة البروجيكت ده.** مربوطة بالذاكرة الكبيرة عن طريق [[MOC-Projects]].

---

## 🔄 الحالة الحالية

**البروجيكت:** ${title}
**النوع:** ${PROJECT_KINDS[kind]?.label ?? kind}
**المرحلة:** 🆕 لسه متعملش فيه حاجة
${description ? `\n${description}\n` : ""}
**التالي:** —

---

## ⏳ اللي جاي

- [ ] أول خطوة

---

## 🟡 المعلّق

_(فاضي لسه)_

---

## 🟢 القرارات المعمارية

_(فاضي لسه)_

---

## 📁 مسارات مهمة

| | |
|---|---|
| الملفات والداتا | \`projects/${slug}/\` |
| الذاكرة دي | \`projects/${slug}/memory/context.md\` |
| النوتة في الـ graph | \`vault/projects/${slug}/${slug}.md\` |

**مرتبط بـ:** [[${slug}]] | [[MOC-Projects]] | [[MOC-Memory]]

---

## ⚠️ ملاحظات مهمة

- الملف ده بيستخدم **نفس علامات** الذاكرة الكبيرة، يعني
  \`npm run project:context ${slug}\` بيقسّمه بنفس القواعد
- 🔄 حالة · 🟡 معلّق · 🟢 قرار · 📁 مرجع → بيفضلوا هنا
- ⚠️ درس مهم · ✅ تاريخ → بيروحوا الأرشيف
`;
}

function projectReadme({ title, slug, kind, spec, description, generatedAt }) {
  const dirRows = [...ALWAYS_DIRS, ...spec.dirs]
    .map((d) => `| \`${d}/\` | ${DIR_PURPOSE[d] ?? "—"} |`)
    .join("\n");

  return `# ${title}

${description || "_(مفيش وصف لسه)_"}

**النوع:** ${spec.label} · **اتعمل:** ${generatedAt}

---

## 📂 الفولدرات

| الفولدر | الدور |
|---|---|
${dirRows}

---

## 🧠 الذاكرة

ذاكرة البروجيكت في \`memory/context.md\` — وهي **مربوطة بالذاكرة
الكبيرة** عن طريق [[MOC-Projects]] في الـ vault.

\`\`\`powershell
npm run project:context ${slug}          # معاينة تقسيم الذاكرة
npm run project:context ${slug} -- --write
\`\`\`

---

## ⚠️ الملفات هنا، النوتات في الـ vault

الفولدر ده **مش** جوه الـ vault عن قصد. Obsidian بيفهرس كل ملف نصي،
فداتا خام ولوجات كانوا هيدخلوا نتايج البحث ويلوّثوا الـ graph.

النوتة اللي بتدخل الـ graph مكانها:
\`vault/projects/${slug}/${slug}.md\`
`;
}

const DIR_PURPOSE = {
  memory: "ذاكرة البروجيكت — بتتقرا أول ما تشتغل عليه",
  data: "داتا خام — **مش** في الـ vault عن قصد",
  sources: "المصادر الأصلية زي ما هي",
  output: "المخرجات النهائية",
  src: "الكود",
  test: "الاختبارات",
  drafts: "المسودّات",
  assets: "صور وميديا",
};

/**
 * النوتة اللي بتدخل الـ graph.
 *
 * الروابط هنا هي اللي بتحقق طلب «ذاكرة كل بروجيكت مربوطة بالذاكرة
 * الكبيرة». الربط بيمرّ بـ **hub واحد** ([[MOC-Projects]]) مش بربط
 * كل بروجيكت بـ [[MOC-Memory]] مباشرة.
 *
 * ليه؟ عشد 30 بروجيكت، الربط المباشر بيعمل عقدة مركزية ليها 30 خط
 * والـ graph بيبقى نجمة ملهاش معنى. الـ hub بيخلّي المسافة تفضل
 * قفزتين وبيخلّي «كل البروجيكتس» سؤال ليه إجابة واحدة.
 */
function projectNote({ title, slug, kind, description, tags, generatedAt, session }) {
  const fm = buildFrontmatter({
    title,
    tags,
    date: generatedAt,
    source: session ? `سيشن ${session}` : "CAIOS",
    related: ["MOC-Projects", "MOC-Memory"],
    project: slug,
    kind,
    status: "active",
  });

  return `${fm}

# ${title}

## الملخص

${description || "_(مفيش وصف لسه)_"}

## التفاصيل

| | |
|---|---|
| النوع | ${PROJECT_KINDS[kind]?.label ?? kind} |
| اتعمل | ${generatedAt} |
| الملفات | \`projects/${slug}/\` |
| الذاكرة | \`projects/${slug}/memory/context.md\` |

## المصادر

_(لسه)_

## مرتبط بـ

[[MOC-Projects]] | [[MOC-Memory]]
`;
}

/**
 * ابني السجل المركزي من قايمة البروجيكتس.
 *
 * 🔴 المدخل هنا لازم يكون **نتيجة مسح فولدرات**، مش ملف مخزّن.
 * شوف القرار المعماري 2 فوق — ده مش تفصيلة أسلوب.
 */
export function buildProjectsIndex({ projects = [], generatedAt }) {
  if (!generatedAt) throw new Error("generatedAt مطلوب — الدالة نقية");

  // 🔴 تنضيف المدخل — اتصاد في SESSION_16.
  //
  // `null` جوه القايمة كان بيوقّع الترتيب بـ
  // «Cannot read properties of null». والمدخل هنا جاي من **مسح
  // الديسك**، يعني `project.json` واحد بايظ كان كفاية يمنع توليد
  // السجل كله — والسجل هو اللي بيربط كل البروجيكتس بالذاكرة الكبيرة.
  //
  // بروجيكت واحد بايظ ميوقّعش الخريطة كلها.
  const clean = (projects ?? []).filter((p) => p && typeof p === "object" && p.slug);

  const sorted = [...clean].sort((a, b) => {
    // الأحدث فوق. لو نفس التاريخ، بالاسم عشان الترتيب يفضل ثابت
    // بين التشغيلات (وإلا الـ git diff بيتلخبط من غير سبب)
    const d = String(b.created ?? "").localeCompare(String(a.created ?? ""));
    return d !== 0 ? d : String(a.slug).localeCompare(String(b.slug));
  });

  const fm = buildFrontmatter({
    title: "MOC — البروجيكتس",
    tags: ["caios", "project", "moc"],
    date: generatedAt,
    source: "بيتولّد من مسح projects/ — متعدّلوش بإيدك",
    related: ["MOC-Memory", "MASTER_PROGRESS"],
  });

  const rows = sorted.length
    ? sorted
        .map(
          (p) =>
            `| [[${p.slug}]] | ${PROJECT_KINDS[p.kind]?.label ?? p.kind ?? "—"} | ${p.created ?? "—"} | ${p.status ?? "active"} |`,
        )
        .join("\n")
    : "| _(مفيش بروجيكتس لسه)_ | | | |";

  return `${fm}

# 🗂️ MOC — البروجيكتس

> 🔴 **الملف ده بيتولّد.** أي تعديل بإيدك هيتمسح في أول
> \`npm run projects:index\`. لو عايز تغيّر بيانات بروجيكت، غيّر
> \`projects/<slug>/project.json\`.

**العدد:** ${sorted.length}

| البروجيكت | النوع | اتعمل | الحالة |
|---|---|---|---|
${rows}

---

## 🧠 إزاي الذاكرة مربوطة

\`\`\`
memory/context.md          ← الذاكرة الكبيرة (بتتقرا كل سيشن)
        ↕
[[MOC-Memory]] ←→ [[MOC-Projects]]   ← الملف ده
                        ↕
        projects/<slug>/memory/context.md
\`\`\`

كل بروجيكت بيربط بالـ hub ده، والـ hub بيربط بـ [[MOC-Memory]].
**قفزتين ثابتين** مهما بقى عدد البروجيكتس — الربط المباشر كان
هيعمل نجمة ملهاش معنى في الـ graph.

## ➕ بروجيكت جديد

\`\`\`powershell
npm run project:new -- "اسم البروجيكت"              # معاينة
npm run project:new -- "اسم البروجيكت" --write      # تنفيذ
npm run project:new -- "اسم" --kind research --write
\`\`\`

## مرتبط بـ

[[MOC-Memory]] | [[MASTER_PROGRESS]]
`;
}
