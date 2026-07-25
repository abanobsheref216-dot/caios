/**
 * CAIOS — الـ I/O بتاع البروجيكتس
 *
 * الملف ده هو **الطبقة الوسخة** — قراية وكتابة ديسك. المنطق النقي
 * كله في `shared/projects.js` والاختبارات بتضرب هناك.
 *
 * 🔴 القاعدة: `scanProjects` بيمسح الديسك، **مبيقراش سجل مخزّن.**
 * الرقم المخزّن بيقدم، الرقم المحسوب لأ — شوف القرار المعماري 2
 * في `shared/projects.js` والسبب التاريخي (MASTER_PROGRESS كان
 * بيقول 87 والحقيقي 122 لمدة 4 سيشنز).
 */

import fs from "fs";
import path from "path";
import { buildProjectsIndex } from "../../shared/projects.js";

/**
 * امسح `projects/` وارجّع كل بروجيكت فيه `project.json` صالح.
 *
 * الفولدر من غير `project.json` **مش بروجيكت** — بيتجاهل بصمت.
 * ده مقصود: بيسمح لك تحط فولدر مؤقت جنبهم من غير ما يدخل السجل.
 *
 * الـ `project.json` المكسور بيطلّع تحذير **ومبيوقفش المسح** —
 * بروجيكت واحد بايظ مش المفروض يمنعك تعمل بروجيكت جديد.
 */
export function scanProjects(root, { onWarn = () => {} } = {}) {
  const dir = path.join(root, "projects");
  if (!fs.existsSync(dir)) return [];

  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = path.join(dir, entry.name, "project.json");
    if (!fs.existsSync(manifest)) continue;

    try {
      const data = JSON.parse(fs.readFileSync(manifest, "utf8"));
      // الـ slug في الملف هو المرجع، بس لو الفولدر اتغيّر اسمه بإيد
      // بنبلّغ — النوتة في الـ vault بتبقى مربوطة بالاسم القديم
      if (data.slug && data.slug !== entry.name) {
        onWarn(`الفولدر "${entry.name}" جواه slug مختلف: "${data.slug}"`);
      }
      out.push({ ...data, slug: data.slug || entry.name, dir: entry.name });
    } catch (e) {
      onWarn(`project.json مكسور في "${entry.name}": ${e.message}`);
    }
  }
  return out;
}

/** ولّد `vault/projects/MOC-Projects.md` من مسح الديسك */
export function writeProjectsIndex(root, generatedAt) {
  const warnings = [];
  const projects = scanProjects(root, { onWarn: (w) => warnings.push(w) });
  const markdown = buildProjectsIndex({ projects, generatedAt });

  const target = path.join(root, "vault", "projects", "MOC-Projects.md");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, markdown, "utf8");

  for (const w of warnings) console.warn(`\x1b[33m⚠️  ${w}\x1b[0m`);
  return { count: projects.length, projects, target, warnings };
}
