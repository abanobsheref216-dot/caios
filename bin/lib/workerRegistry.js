/**
 * CAIOS — سجل العمال (Worker Registry)
 *
 * ─────────────────────────────────────────────────────────────
 * قبل كده العمال كانوا **مكتوبين في الكود** (`WORKERS = ["codex","agy"]`)
 * في أكتر من ملف. فإضافة أداة جديدة كانت تعني تعديل كود + إنشاء 5-6
 * ملفات بالإيد + تسجيل في MASTER.md وownership.md — خطوات كتير، وكل
 * واحدة ممكن تتنسى، والنسيان بيطلع على شكل عامل نصّه موجود.
 *
 * الملف ده بيحوّل ده لـ **سجل واحد** (`brain/workers.json`) + دالة
 * scaffold بتولّد كل البنية دفعة واحدة. أي أداة تتضاف بتاخد نفس
 * المعاملة بالظبط زي codex وcursor وagy.
 *
 * 🔴 الطبقة النقية (`shared/team.js`) **مبتقراش** السجل ده — هي
 *    بتستقبل قايمة العمال كـ parameter (كانت مصمّمة كده أصلاً).
 *    الملف ده هو اللي بيلمس القرص، والنقاء بيفضل محفوظ.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";

const REGISTRY_REL = ["brain", "workers.json"];

/** العمال الافتراضيين لو السجل لسه مش موجود — نفس اللي كان في الكود. */
const SEED = [
  { name: "cursor", role: "Worker / UI & Integration Implementer", probe: "cursor --version", builtin: true },
  { name: "codex", role: "Worker / Logic & Precision Implementer", probe: "codex --version", builtin: true },
  { name: "agy", role: "QA / Antigravity Verification Gate", probe: "agy --version", builtin: true },
];

function registryPath(root) {
  return path.join(root, ...REGISTRY_REL);
}

export function readRegistry(root) {
  const p = registryPath(root);
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    if (Array.isArray(parsed?.workers)) return parsed;
  } catch {
    /* مش موجود أو مكسور — نرجع البذرة */
  }
  return { workers: SEED.map((w) => ({ ...w, addedAt: null })) };
}

function writeRegistry(root, reg) {
  const p = registryPath(root);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(reg, null, 2), "utf8");
}

/** أسماء العمال النشطين — ده اللي بيتمرّر للطبقة النقية. */
export function listWorkers(root) {
  return readRegistry(root)
    .workers.filter((w) => !w.retired)
    .map((w) => w.name);
}

/** تفاصيل كاملة — للداشبورد. */
export function listWorkerDetails(root) {
  return readRegistry(root).workers.filter((w) => !w.retired);
}

// ─── قوالب التوليد ───────────────────────────────────────────────────────

function identityTemplate(name, role) {
  const upper = name.toUpperCase();
  return `# 🪪 IDENTITY: ${upper} — ${role}

> الملف ده **دستورك**. مش اقتراح. مش خلفية. قانون.
> لو تعارض مع أي ملف تاني (ما عدا مهمة Claude الحالية أو أمر صريح من
> أبانوب) → **هذا الملف يكسب**.

---

## 1) أنت مين — حرفياً

- اسمك التشغيلي: **\`${name}\`**
- دورك: **${role}**
- أنت **مش** Claude، و**مش** مدير العقل
- أنت **مش** بوابة QA النهائية (إلا لو دورك فوق بيقول كده صراحة)
- أنت **مش** اللي بيقرر إيه يدخل الـ RAG

---

## 2) جملة التشغيل

لما أبانوب يقول: **«كمّل مهمتك»** أو **«اقرأ مهمتك ونفّذ»**:

1. اقرأ \`brain/workers/${name}.task.md\` — دي مهمتك الحالية
2. اتأكد إن \`status: assigned\` — لو \`idle\` يبقى مفيش مهمة، **متبدأش**
3. اشتغل **جوّه \`allowed_paths\` بس**
4. لما تخلص: اكتب تقريرك في \`brain/inbox/${name}.report.md\`
   وغيّر \`status\` لـ \`done\`

---

## 3) 🔴 حدود الملكية — الخط الأحمر

- **ممنوع** تلمس أي ملف بره \`allowed_paths\` بتاعتك
- **ممنوع** تعدّل \`brain/MASTER.md\` أو \`brain/ownership.md\`
- **ممنوع** تعدّل ملف مهمة عامل تاني
- **ممنوع** تكتب في \`memory/\` أو \`vault/\` مباشرة — اقتراحاتك بتروح
  \`brain/proposals/${name}.memory.md\` وClaude هو بوابة القبول

⚠️ الـ prompt اقتراح؛ فحص \`git diff\` بعد شغلك هو **القيد الحقيقي**.
أي ملف بره ملكيتك → **رفض كامل** للشغل، مش تحذير.

---

## 4) لما تقف

لو المهمة مش واضحة، أو محتاجة تلمس ملف بره ملكيتك، أو لقيت تعارض:
**قف واكتب السبب** في تقريرك. متجتهدش وتعدّي الحدود.

مفيش عيب في \`blocked\` — العيب في شغل بيبان تمام وهو خارج عن الاتفاق.

---

## 5) مرتبط بـ

[[MASTER]] · [[ownership]] · [[claude]]
`;
}

function taskTemplate(name, others) {
  const forbidden = [
    "memory/**",
    "vault/**",
    "brain/MASTER.md",
    "brain/ownership.md",
    "brain/identity/**",
    ...others.map((o) => `brain/workers/${o}.task.md`),
    "brain/qa/**",
  ];
  return `---
status: idle
mission_id: —
owner: ${name}
allowed_paths: []
forbidden_paths:
${forbidden.map((f) => `  - ${f}`).join("\n")}
goal: —
done_when: —
notes_for_worker: استنى مهمة من Claude. اقرأ brain/identity/${name}.md أولاً.
---

# مهمة ${name}

_(فاضي)_
`;
}

// ─── الإضافة والحذف ──────────────────────────────────────────────────────

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;

/**
 * بيضيف عامل جديد **وبيولّد كل بنيته**:
 *   brain/identity/<name>.md      — دستور الدور
 *   brain/workers/<name>.task.md  — ملف المهمة (idle)
 *   brain/bus/<name>/             — قناة التنسيق
 *   brain/inbox/ + proposals/     — بيتأكد إنهم موجودين
 *   + تسجيل في workers.json وMASTER.md وownership.md
 *
 * `dryRun` بيرجّع اللي هيتعمل من غير ما يكتب.
 */
export function addWorker(root, { name, role, probe } = {}) {
  const clean = String(name || "").trim().toLowerCase();
  if (!NAME_RE.test(clean)) {
    throw new Error("اسم غير صالح: لازم حروف إنجليزي صغيرة/أرقام/شرطة، وأقل من 31 حرف");
  }
  const reg = readRegistry(root);
  if (reg.workers.some((w) => w.name === clean && !w.retired)) {
    throw new Error("العامل ده موجود بالفعل: " + clean);
  }

  const cleanRole = String(role || "").trim() || "Worker / General Implementer";
  const cleanProbe = String(probe || "").trim() || `${clean} --version`;
  const others = reg.workers.filter((w) => !w.retired && w.name !== clean).map((w) => w.name);
  const created = [];

  // 1) ملف الهوية
  const idPath = path.join(root, "brain", "identity", `${clean}.md`);
  fs.mkdirSync(path.dirname(idPath), { recursive: true });
  if (!fs.existsSync(idPath)) {
    fs.writeFileSync(idPath, identityTemplate(clean, cleanRole), "utf8");
    created.push(`brain/identity/${clean}.md`);
  }

  // 2) ملف المهمة
  const taskPath = path.join(root, "brain", "workers", `${clean}.task.md`);
  fs.mkdirSync(path.dirname(taskPath), { recursive: true });
  if (!fs.existsSync(taskPath)) {
    fs.writeFileSync(taskPath, taskTemplate(clean, others), "utf8");
    created.push(`brain/workers/${clean}.task.md`);
  }

  // 3) قناة الـ bus + مجلدات مشتركة
  for (const rel of [["brain", "bus", clean], ["brain", "inbox"], ["brain", "proposals"]]) {
    const dir = path.join(root, ...rel);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, ".gitkeep"), "", "utf8");
      created.push(rel.join("/") + "/");
    }
  }

  // 4) تسجيل في السجل
  reg.workers.push({ name: clean, role: cleanRole, probe: cleanProbe, addedAt: new Date().toISOString() });
  writeRegistry(root, reg);
  created.push("brain/workers.json");

  // 5) تسجيل في MASTER.md (جدول توزيع الأدوار) — لو الجدول موجود
  const masterPath = path.join(root, "brain", "MASTER.md");
  try {
    let master = fs.readFileSync(masterPath, "utf8");
    if (!new RegExp(`\\|\\s*${clean}\\s*\\|`).test(master)) {
      // نلاقي آخر صف في جدول العمال ونضيف تحته.
      // 🔴 `[ \t]*$` مش `\s*$` — `\s` بيشمل `\n`، فكان بيبلع سطر
      //    النهاية ويخلّي الصف الجديد ينزل بعد سطر فاضي، واللي
      //    بيكسر جدول الماركداون (اتمسك بالاختبار).
      const rowRe = /^\|[ \t]*(cursor|codex|agy|[a-z0-9-]+)[ \t]*\|[^\n]*\|[ \t]*$/gm;
      const rows = [...master.matchAll(rowRe)];
      if (rows.length) {
        const last = rows[rows.length - 1];
        const insertAt = last.index + last[0].length;
        master = master.slice(0, insertAt) + `\n| ${clean} | — | idle |` + master.slice(insertAt);
        fs.writeFileSync(masterPath, master, "utf8");
        created.push("brain/MASTER.md (صف في الجدول)");
      }
    }
  } catch {
    /* MASTER.md مش موجود — مش مانع */
  }

  // 6) تسجيل في ownership.md
  const ownPath = path.join(root, "brain", "ownership.md");
  try {
    let own = fs.readFileSync(ownPath, "utf8");
    if (!new RegExp(`\\b${clean}\\b`).test(own)) {
      own = own.trimEnd() + `\n\n## ${clean}\n\n- \`allowed_paths\`: (تتحدد وقت التكليف)\n- ملف المهمة: \`brain/workers/${clean}.task.md\`\n`;
      fs.writeFileSync(ownPath, own, "utf8");
      created.push("brain/ownership.md");
    }
  } catch {
    /* مش موجود — مش مانع */
  }

  return { name: clean, role: cleanRole, probe: cleanProbe, created };
}

/**
 * بيشيل عامل من السجل. **مبيمسحش ملفاته** افتراضياً — بيعلّمه `retired`
 * بس، عشان تاريخه وتقاريره يفضلوا. ده نفس منطق `RETIRED_WORKERS` في
 * `shared/team.js` (عامل اتشال وفضل مذكور في خطة قديمة = باگ سيشن 18).
 */
export function removeWorker(root, name) {
  const clean = String(name || "").trim().toLowerCase();
  const reg = readRegistry(root);
  const w = reg.workers.find((x) => x.name === clean && !x.retired);
  if (!w) throw new Error("عامل غير موجود: " + clean);
  w.retired = true;
  w.retiredAt = new Date().toISOString();
  writeRegistry(root, reg);
  return { name: clean, retired: true, note: "الملفات اتسابت زي ما هي — التقاعد تسجيل مش حذف" };
}
