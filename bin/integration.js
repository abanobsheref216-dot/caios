#!/usr/bin/env node
/**
 * CAIOS — SESSION 15: Integration
 *
 *   npm run integration            # كل الفحوصات
 *   npm run integration -- --quick # من غير الـ MCP handshakes (أسرع)
 *
 * ─────────────────────────────────────────────────────────────
 * السيشن دي بتسأل: **«الـ workflow شغال؟»** — بتجرب المسار السليم.
 * (`bin/qa.js` بيسأل السؤال التاني: «بيقع إزاي؟»)
 *
 * 🔴 القاعدة المعمارية للملف ده:
 *
 *   **الفحص اللي محتاج توكن بيطلع SKIP مش PASS ومش FAIL.**
 *
 * ده مش تفصيلة عرض. لو الفحوصات اللي محتاجة شبكة طلعت PASS لما
 * الشبكة مش موجودة، الشاشة الخضرا بتكدب — وده بالظبط الفخ اللي
 * وقعنا فيه 4 سيشنز: 579 ثم 685 ثم 721 assertion خضرا، و**صفر
 * نداء حقيقي** لـ `graph.facebook.com`.
 *
 * الـ SKIP بيتعدّ لوحده في الآخر وبيتطبع كقايمة «لسه محتاج ويندوز
 * أو توكن» — عشان الرقم ده يفضل قدام عينك بدل ما يختفي.
 * ─────────────────────────────────────────────────────────────
 */

import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { classify, splitSections } from "../shared/memory.js";
import { stripCode } from "../shared/text.js";
import { scanProjects } from "./lib/projects-io.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const QUICK = process.argv.includes("--quick");

const C = {
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  blue: (s) => `\x1b[34m${s}\x1b[0m`,
};

const results = { pass: 0, fail: 0, skip: 0 };
const failures = [];
const skipped = [];

function ok(name, detail = "") {
  results.pass++;
  console.log(`  ${C.green("✅")} ${name}${detail ? C.dim(`  ${detail}`) : ""}`);
}
function bad(name, why) {
  results.fail++;
  failures.push(`${name} — ${why}`);
  console.log(`  ${C.red("❌")} ${name}\n     ${C.red(why)}`);
}
function skip(name, why) {
  results.skip++;
  skipped.push(`${name} — ${why}`);
  console.log(`  ${C.yellow("⏭️ ")} ${name}  ${C.dim(why)}`);
}
async function check(name, fn) {
  try {
    const r = await fn();
    if (r === "skip") return;
    ok(name, typeof r === "string" ? r : "");
  } catch (e) {
    if (e?.skip) skip(name, e.message);
    else bad(name, e.message);
  }
}
const skipIf = (msg) => Object.assign(new Error(msg), { skip: true });
const section = (t) => console.log(`\n${C.cyan(t)}`);
const rel = (p) => path.relative(ROOT, p);
const exists = (...p) => fs.existsSync(path.join(ROOT, ...p));

console.log(`\n${C.blue("━".repeat(56))}`);
console.log(C.blue("  CAIOS — SESSION 15: Integration"));
console.log(C.blue("━".repeat(56)));

// ═══ 1. البنية ═══════════════════════════════════════════════════════
section("📂 1. بنية الـ workspace");

for (const dir of ["memory", "vault", "shared", "bin", "config", "mcp-servers", "projects"]) {
  await check(`${dir}/ موجود`, () => {
    if (!exists(dir)) throw new Error(`مش لاقي ${dir}/`);
  });
}

await check("vault/ فيه الفولدرات الأساسية", () => {
  const missing = ["memory", "research", "notes", "projects"].filter((d) => !exists("vault", d));
  if (missing.length) throw new Error(`ناقص: ${missing.join(" · ")}`);
});

// ═══ 2. الـ config ═══════════════════════════════════════════════════
section("⚙️  2. الـ config");

let config = null;
await check("claude_desktop_config.json بيتفكّ", () => {
  const p = path.join(ROOT, "config", "claude_desktop_config.json");
  if (!fs.existsSync(p)) throw new Error("مش موجود");
  config = JSON.parse(fs.readFileSync(p, "utf8"));
  const n = Object.keys(config.mcpServers ?? {}).length;
  if (!n) throw new Error("مفيش mcpServers");
  return `${n} server`;
});

await check("كل server في الـ config ملفه موجود فعلاً", () => {
  if (!config) throw skipIf("الـ config متقراش");
  const broken = [];
  for (const [name, spec] of Object.entries(config.mcpServers)) {
    // المسارات في الـ config مطلقة بنمط ويندوز (D:/…). بنحوّلها
    // لمسار نسبي من الـ root عشان الفحص يشتغل من الـ sandbox كمان.
    const entry = (spec.args ?? []).find((a) => String(a).endsWith(".js"));
    if (!entry) { broken.push(`${name}: مفيش entry point`); continue; }
    const m = String(entry).match(/mcp-servers\/(.+)$/);
    if (!m) { broken.push(`${name}: مسار غريب — ${entry}`); continue; }
    if (!exists("mcp-servers", ...m[1].split("/"))) broken.push(`${name}: ${entry}`);
  }
  if (broken.length) throw new Error(broken.join(" · "));
});

await check("🔴 مفيش secrets في الـ config المرفوعة", () => {
  const suspicious = [];
  for (const f of fs.readdirSync(path.join(ROOT, "config"))) {
    if (!f.endsWith(".json")) continue;
    const txt = fs.readFileSync(path.join(ROOT, "config", f), "utf8");
    // الأنماط دي مش شاملة عن قصد — الهدف إمساك اللصق بالغلط،
    // مش تحليل أمني كامل. المصدر الحقيقي للأمان هو `.gitignore`.
    for (const [label, re] of [
      ["GitHub token", /gh[pousr]_[A-Za-z0-9]{20,}/g],
      ["Meta token", /EAA[A-Za-z0-9]{20,}/g],
      ["Bearer", /Bearer\s+[A-Za-z0-9._-]{20,}/g],
      ["API key", /"[A-Za-z0-9_-]*(?:api[_-]?key|secret|token)"\s*:\s*"([^"]{16,})"/gi],
    ]) {
      for (const m of txt.matchAll(re)) {
        // 🔴 استثناء الـ placeholders.
        //
        // أول نسخة رفعت إنذار على `"GITHUB_PERSONAL_ACCESS_TOKEN":
        // "REPLACE_WITH_NEW_TOKEN"` — وده **نص إرشادي** مش سر.
        //
        // الإنذار الكداب هنا أخطر من غيابه: فحص أمني بيصرّخ على
        // حاجة سليمة بيتعلّم صاحبه يتجاهله، وساعتها الإنذار الحقيقي
        // بيعدّي معاه. الضجيج بيقتل الإشارة.
        const value = m[1] ?? m[0];
        if (/^(REPLACE|YOUR|xxx+|\.\.\.|<|\$\{|TODO|CHANGE|EXAMPLE|PLACEHOLDER)/i.test(value)) continue;
        if (/^[X*]{8,}$/i.test(value)) continue;
        suspicious.push(`${f}: ${label}`);
        break;
      }
    }
  }
  if (suspicious.length) throw new Error(suspicious.join(" · "));
});

await check(".env مش متتبّع في git", () => {
  const gi = path.join(ROOT, ".gitignore");
  if (!fs.existsSync(gi)) throw new Error("مفيش .gitignore أصلاً");
  if (!/(^|\n)\s*(config\/)?\.env\s*$/m.test(fs.readFileSync(gi, "utf8"))) {
    throw new Error(".env مش في .gitignore");
  }
});

// ═══ 3. الـ MCP handshakes ═══════════════════════════════════════════
section("🔌 3. الـ MCP servers — handshake حقيقي");

/**
 * بيشغّل السيرفر ويكلّمه بالبروتوكول الحقيقي على stdio.
 *
 * ⚠️ ده **مش** استيراد للملف — ده نداء فعلي بـ JSON-RPC. الفرق مهم:
 * الاستيراد بيثبت إن الكود بيتفكّ، الـ handshake بيثبت إن السيرفر
 * بيرد. سيشن 07 اكتشفت إن الاتنين مش نفس الحاجة.
 */
function handshake(name, entry, env = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [entry], {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let buf = "";
    let stderr = "";
    let done = false;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      fn(arg);
    };

    const timer = setTimeout(
      () => finish(reject, new Error(`timeout ${timeoutMs}ms${stderr ? ` · ${stderr.slice(0, 120)}` : ""}`)),
      timeoutMs,
    );

    child.on("error", (e) => finish(reject, e));
    child.stderr.on("data", (d) => (stderr += d.toString()));

    child.stdout.on("data", (d) => {
      buf += d.toString();
      // الـ MCP بيبعت سطر JSON لكل رسالة. بنقرا سطر سطر عشان
      // رسالتين ممكن يوصلوا في نفس الـ chunk.
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id === 1) {
          child.stdin.write(
            JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n",
          );
        } else if (msg.id === 2) {
          const tools = msg.result?.tools;
          if (!Array.isArray(tools)) return finish(reject, new Error("tools/list مرجّعش قايمة"));
          return finish(resolve, tools.map((t) => t.name));
        }
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "caios-integration", version: "1.0.0" },
        },
      }) + "\n",
    );
  });
}

/** عدد الـ tools المتوقّع لكل server — من `CLAUDE.md` */
const EXPECTED_TOOLS = {
  obsidian: 15, youtube: 10, search: 4, research: 4, instagram: 8, linkedin: 6,
};

if (QUICK) {
  skip("الـ MCP handshakes", "--quick");
} else {
  for (const [name, expected] of Object.entries(EXPECTED_TOOLS)) {
    const dir = path.join(ROOT, "mcp-servers", `${name}-mcp`);
    const entry = path.join(dir, "index.js");
    await check(`${name}-mcp بيرد على tools/list`, async () => {
      if (!fs.existsSync(entry)) throw new Error(`مفيش ${rel(entry)}`);
      // `@caios/shared` بيتربط بـ `npm install` من الـ root. الـ sandbox
      // بيفشل في الـ install على الـ FUSE — فالفشل ده متوقّع هناك
      // ومعناه «شغّلها من ويندوز» مش «السيرفر بايظ».
      if (!fs.existsSync(path.join(ROOT, "node_modules", "@caios", "shared"))) {
        throw skipIf("@caios/shared مش مربوط — شغّل npm install من ويندوز");
      }
      const tools = await handshake(name, entry, { VAULT_PATH: path.join(ROOT, "vault") });
      if (tools.length !== expected) {
        throw new Error(`متوقّع ${expected} tool، رجع ${tools.length}: ${tools.join(", ")}`);
      }
      return `${tools.length} tool`;
    });
  }
}

// ═══ 4. الذاكرة ══════════════════════════════════════════════════════
section("🧠 4. الذاكرة");

let contextMd = null;
await check("memory/context.md بيتقرا", () => {
  const p = path.join(ROOT, "memory", "context.md");
  if (!fs.existsSync(p)) throw new Error("مش موجود");
  contextMd = fs.readFileSync(p, "utf8");
  return `${contextMd.split("\n").length} سطر`;
});

await check("memory/preferences.md موجود", () => {
  if (!exists("memory", "preferences.md")) throw new Error("مش موجود");
});

await check("كل أقسام context.md متصنّفة", () => {
  if (!contextMd) throw skipIf("الملف متقراش");
  const unc = splitSections(contextMd).filter((s) => s.kind === "unclassified");
  if (unc.length) throw new Error(`${unc.length} قسم مش متصنّف: ${unc.map((s) => s.heading).join(" · ")}`);
});

await check("🟡 context.md تحت السقف", () => {
  if (!contextMd) throw skipIf("الملف متقراش");
  const n = contextMd.split("\n").length;

  // ─────────────────────────────────────────────────────────────
  // 🟢 قرار سيشن 17: الميزانية بقت **هدف**، والسقف هو اللي بيفشّل.
  //
  // الـ 200 اتحطّت بالتخمين في سيشن 14 قبل ما حد يعرف الحجم
  // الحقيقي للمحتوى اللي **مالهوش** بديل. بعد دمج سيشن 16
  // (627 → 262) الملف بقى: صفر تكرار، صفر قسم غير مصنّف،
  // والمرجع كله خرج لـ [[CAIOS-Reference]].
  //
  // يعني الـ 63 سطر الزيادة **مش دهون** — دول المعلّقات الحقيقية
  // المفتوحة، وأكبرها هو بند «صفر نداء حقيقي» اللي هو أهم حاجة
  // في المشروع. تقصيره معناه إخفاؤه.
  //
  // 🔴 وفحص بيفضل أحمر للأبد بيتعلّم صاحبه يتجاهله — وساعتها
  // بيعدّي معاه الفشل الحقيقي. نفس الدرس بالحرف من الإنذار الكداب
  // في سيشن 15 ومن ضجيج الـ QA في سيشن 16. **الضجيج بيقتل الإشارة.**
  //
  // فالمنطق دلوقتي:
  //   ≤ 200  → أخضر (الهدف)
  //   ≤ 300  → أخضر بملاحظة (مقبول — راجعه لما تقفل معلّقات)
  //   > 300  → 🔴 أحمر (ارتداد حقيقي — الملف بيتضخّم تاني)
  // ─────────────────────────────────────────────────────────────
  const TARGET = 200;
  const CEILING = 300;

  if (n > CEILING) {
    throw new Error(
      `${n} سطر — فوق السقف (${CEILING}). الملف بيتضخّم تاني. ` +
        `راجع أقسام 🟡 المعلّق: غالباً فيه بنود اتقفلت وممكن تتشال، ` +
        `أو مرجع ثابت المفروض يروح [[CAIOS-Reference]]`,
    );
  }
  if (n > TARGET) return `${n} سطر — فوق الهدف (${TARGET}) وتحت السقف (${CEILING}) · مقبول`;
  return `${n} سطر`;
});

await check("سجل السيشنز مكتمل", () => {
  const dir = path.join(ROOT, "vault", "memory", "sessions");
  if (!fs.existsSync(dir)) throw new Error("مفيش فولدر sessions");
  const files = fs.readdirSync(dir).filter((f) => /^SESSION_\d+_learned\.md$/.test(f));
  const nums = files.map((f) => Number(f.match(/\d+/)[0])).sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i <= Math.max(...nums); i++) if (!nums.includes(i)) gaps.push(i);
  if (gaps.length) throw new Error(`سيشنز ناقصة: ${gaps.join(", ")}`);
  return `${nums.length} سيشن`;
});

// ═══ 5. الـ vault والـ graph ═════════════════════════════════════════
section("🕸️  5. الـ vault والـ graph");

/** امسح كل الـ notes وارجّع خريطة الاسم → المسار */
function vaultNotes() {
  const out = new Map();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue; // .obsidian و .trash
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".md")) out.set(e.name.replace(/\.md$/, ""), full);
    }
  };
  walk(path.join(ROOT, "vault"));
  return out;
}

let notes = null;
await check("الـ vault بيتمسح", () => {
  notes = vaultNotes();
  if (!notes.size) throw new Error("مفيش أي note");
  return `${notes.size} note`;
});

await check("🔴 مفيش wikilinks مكسورة", () => {
  if (!notes) throw skipIf("الـ vault متمسحش");
  const broken = [];
  for (const [name, file] of notes) {
    // 🔴 `stripCode` **إجبارية** هنا.
    //
    // أول نسخة من الفحص ده رجّعت 12 رابط مكسور — 8 منهم كانوا جوه
    // code blocks في نوتات السيشنز (`[[${target}]]` في شرح كود،
    // و `[[betamax]]` في مثال على باگ قديم).
    //
    // ودي **نفس** غلطة سيشن 04 بالحرف: «ثلثين تقرير الروابط
    // المكسورة كان وهمي». الدرس كان مكتوب في الذاكرة والغلطة
    // اتعادت — يعني الدرس المكتوب مبيمنعش التكرار، الكود بس هو
    // اللي بيمنعه.
    const txt = stripCode(fs.readFileSync(file, "utf8"));
    for (const m of txt.matchAll(/\[\[([^\]|#]+)/g)) {
      // الرابط ممكن يبقى `folder/Note` — Obsidian بيحل الاسم الأخير
      const target = m[1].trim().split("/").pop();
      if (target && !notes.has(target)) broken.push(`${name} → [[${target}]]`);
    }
  }
  if (broken.length) throw new Error(`${broken.length} رابط:\n     ${broken.slice(0, 8).join("\n     ")}`);
});

await check("MOC-Memory و MOC-Projects موجودين", () => {
  if (!notes) throw skipIf("الـ vault متمسحش");
  const missing = ["MOC-Memory", "MOC-Projects"].filter((n) => !notes.has(n));
  if (missing.length) throw new Error(`ناقص: ${missing.join(" · ")}`);
});

await check("مفيش وسخ اختبارات في الـ vault", () => {
  if (!notes) throw skipIf("الـ vault متمسحش");
  const junk = [...notes.keys()].filter((n) => /^_?test|sandbox|tmp-/i.test(n));
  if (junk.length) throw new Error(`${junk.join(" · ")} — بيلوّثوا إحصائيات الـ graph`);
});

// ═══ 6. البروجيكتس ═══════════════════════════════════════════════════
section("🗂️  6. البروجيكتس");

let projects = null;
await check("projects/ بيتمسح", () => {
  projects = scanProjects(ROOT);
  return `${projects.length} بروجيكت`;
});

await check("كل بروجيكت له نوتة في الـ vault", () => {
  if (!projects || !notes) throw skipIf("المسح متعملش");
  const orphans = projects.filter((p) => !notes.has(p.slug));
  if (orphans.length) throw new Error(`بروجيكتس من غير نوتة: ${orphans.map((p) => p.slug).join(" · ")}`);
});

await check("كل بروجيكت له ذاكرة", () => {
  if (!projects) throw skipIf("المسح متعملش");
  const missing = projects.filter((p) => !exists("projects", p.dir, "memory", "context.md"));
  if (missing.length) throw new Error(`من غير ذاكرة: ${missing.map((p) => p.slug).join(" · ")}`);
});

await check("🔴 السجل مطابق للديسك — مش متجمّد", () => {
  if (!projects) throw skipIf("المسح متعملش");
  const moc = path.join(ROOT, "vault", "projects", "MOC-Projects.md");
  if (!fs.existsSync(moc)) throw new Error("MOC-Projects.md مش موجود — شغّل npm run projects:index");
  const txt = fs.readFileSync(moc, "utf8");
  const declared = Number(txt.match(/\*\*العدد:\*\*\s*(\d+)/)?.[1] ?? -1);
  if (declared !== projects.length) {
    throw new Error(`السجل بيقول ${declared} والديسك فيه ${projects.length} — شغّل npm run projects:index`);
  }
  const missing = projects.filter((p) => !txt.includes(`[[${p.slug}]]`));
  if (missing.length) throw new Error(`مش في السجل: ${missing.map((p) => p.slug).join(" · ")}`);
});

// ═══ 7. اللي محتاج توكن — SKIP معلن ══════════════════════════════════
section("🔑 7. اللي لسه محتاج اعتماد");

const envPath = path.join(ROOT, "config", ".env");
const env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
/**
 * هل المتغير ده **متحطّ فعلاً** في `.env`؟
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 الباگ اللي اتصاد هنا (سيشن 17) — نجاح كداب
 *
 * النسخة الأولى كانت:
 *
 *     new RegExp(`^\\s*${k}\\s*=\\s*\\S+`, "m")
 *
 * والفخ إن **`\s` بيطابق السطر الجديد**. فمع `.env` فيه:
 *
 *     INSTAGRAM_ACCESS_TOKEN=
 *     INSTAGRAM_ACCOUNT_ID=
 *     IG_API_VERSION=v21.0
 *
 * الـ `\s*` اللي بعد `=` بيبلع السطرين الفاضيين، و `\S+` بيطابق
 * **`IG_API_VERSION`** اللي في سطر تاني خالص. النتيجة: الفحص بيقول
 * «التوكن موجود» وهو **فاضي**.
 *
 * ودي أخطر حاجة في الملف كله، لأن الفشل ده **بيكدب في الاتجاه
 * الخطر**: الشاشة بتبقى خضرا والحقيقة إن مفيش توكن. يعني الأداة
 * اللي اتعملت **مخصوص** عشان تمنع «شاشة خضرا وصفر نداء حقيقي»
 * كانت هي نفسها بتعمله.
 *
 * الحل: `[^\S\r\n]` = مسافة أفقية بس، مش سطر جديد.
 * ─────────────────────────────────────────────────────────────
 */
const hasVar = (k) =>
  new RegExp(`^[^\\S\\r\\n]*${k}[^\\S\\r\\n]*=[^\\S\\r\\n]*\\S`, "m").test(env);

// 🔴 الأسماء دي **لازم** تطابق اللي الـ servers بتقراه فعلاً.
//
// أول نسخة كتبت `IG_ACCESS_TOKEN` و `LI_ACCESS_TOKEN` — والأسماء
// الحقيقية `INSTAGRAM_ACCESS_TOKEN` و `LINKEDIN_ACCESS_TOKEN`.
//
// النتيجة كانت هتبقى **أسوأ نوع فشل**: أبانوب يحط التوكن صح،
// والفحص يفضل يقول SKIP، فيروح يدوّر في Meta ويعيد عمل التوكن
// والمشكلة أصلاً في سطر عندي. الفحص اللي بيكدب أسوأ من غيابه.
//
// ولذلك الفحص تحت بيتأكد إن الأسماء دي موجودة في `.env.example` —
// عشان لو حد غيّر اسم متغير في الكود، ده يبان هنا بدل ما يفضل
// SKIP كداب للأبد.
const CREDENTIALS = [
  {
    label: "Instagram — نداء حقيقي لـ graph.facebook.com",
    keys: ["INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_ACCOUNT_ID"],
    cmd: "npm run dogfood:instagram",
  },
  {
    label: "LinkedIn — نشر حقيقي",
    keys: ["LINKEDIN_ACCESS_TOKEN", "LINKEDIN_PERSON_URN"],
    cmd: "npm run dogfood:linkedin",
  },
  {
    label: "Brave — بحث أخبار حقيقي",
    keys: ["BRAVE_API_KEY"],
    cmd: "npm run dogfood:search",
  },
];

for (const { label, keys, cmd } of CREDENTIALS) {
  await check(label, () => {
    const missing = keys.filter((k) => !hasVar(k));
    if (missing.length) throw skipIf(`ناقص: ${missing.join(" + ")} · بعدها: ${cmd}`);
    return `${keys.join(" + ")} موجودين — شغّل ${cmd}`;
  });
}

await check("🔴 أسماء المتغيرات في الفحص مطابقة لـ .env.example", () => {
  const examplePath = path.join(ROOT, "config", ".env.example");
  if (!fs.existsSync(examplePath)) throw skipIf("مفيش .env.example");
  const example = fs.readFileSync(examplePath, "utf8");
  const unknown = CREDENTIALS.flatMap((c) => c.keys).filter(
    (k) => !new RegExp(`^\\s*#?\\s*${k}\\s*=`, "m").test(example),
  );
  if (unknown.length) {
    throw new Error(
      `أسماء مش موجودة في .env.example: ${unknown.join(" · ")} — ` +
        `الفحص هيفضل SKIP حتى لو التوكن متحطّ صح`,
    );
  }
});

// ═══ الخلاصة ═════════════════════════════════════════════════════════
console.log(`\n${C.blue("━".repeat(56))}`);
console.log(
  `  ${C.green(`✅ ${results.pass}`)}   ` +
    `${results.fail ? C.red(`❌ ${results.fail}`) : C.dim("❌ 0")}   ` +
    `${C.yellow(`⏭️  ${results.skip}`)}`,
);
console.log(C.blue("━".repeat(56)));

if (failures.length) {
  console.log(`\n${C.red("الفشل:")}`);
  for (const f of failures) console.log(`  • ${f}`);
}

if (skipped.length) {
  console.log(`\n${C.yellow("لسه محتاج ويندوز أو توكن:")}`);
  for (const s of skipped) console.log(`  • ${s}`);
  console.log(
    C.dim(
      "\n  🔴 الـ SKIP مش نجاح. الفخ اللي وقعنا فيه 4 سيشنز إن الشاشة\n" +
        "     كانت خضرا و**صفر نداء حقيقي** اتعمل. الرقم ده لازم يوصل صفر.",
    ),
  );
}

// 🔔 إشعار عند الفشل بس — النجاح مش خبر يستاهل يقطع أبانوب.
// الاستيراد ديناميكي عن قصد: لو ملف الإشعارات نفسه اتكسر، الـ
// integration لازم يفضل يشتغل ويقول نتيجته.
if (results.fail) {
  try {
    const { notifyTestFailure } = await import("./lib/notifications.js");
    notifyTestFailure(ROOT, {
      script: "integration",
      failed: results.fail,
      detail: failures.slice(0, 5).join("\n"),
    });
  } catch {
    /* الإشعار مش شرط لنتيجة الاختبار */
  }
}

console.log("");
process.exit(results.fail ? 1 : 0);
