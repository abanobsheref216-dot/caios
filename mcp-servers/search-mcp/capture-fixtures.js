/**
 * CAIOS — نزّل fixtures حقيقية من المحركات  [شغّله من ويندوز]
 *
 * ─── ليه السكربت ده موجود ────────────────────────────────────────────────
 * الـ sandbox اللي الكود ده اتكتب فيه محجوب عن الإنترنت (`curl` = 000
 * للأربع محركات). يعني fixture الـ DuckDuckGo مكتوب **من الذاكرة** —
 * والاختبارات اللي ماشية عليه بتثبت إن الـ parser بيعمل اللي إحنا
 * متوقعينه، مش إن توقّعنا صح.
 *
 * ده بالظبط الفخ اللي درس سيشن 06 حذّر منه. السكربت ده هو الطريقة اللي
 * بنحوّل بيها الافتراض لدليل — بدل ما نسيبه افتراض ونتظاهر إنه دليل.
 *
 * ─── التشغيل ─────────────────────────────────────────────────────────────
 *   cd D:\caios-workspace\mcp-servers\search-mcp
 *   node capture-fixtures.js
 *
 * بيعمل إيه:
 *   1. ينزّل صفحة نتايج حقيقية من DuckDuckGo
 *   2. يشغّل الـ parser عليها ويقولك لقى كام نتيجة
 *   3. لو لقى → يكتب فوق `test/fixtures/duckduckgo.html`
 *   4. لو ملقاش → **مبيكتبش**، ويطبّع عيّنة من الـ HTML عشان تشوف اتغيّر إيه
 *
 * وبيجرّب Brave و Google كمان لو مفاتيحهم في `.env`.
 *
 * ⚠️ بعد ما ينجح: غيّر `confidence` في `providers/duckduckgo.js`
 *    من "unverified" لـ "verified".
 */

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import * as ddg from "./providers/duckduckgo.js";
import * as brave from "./providers/brave.js";
import * as google from "./providers/google-cse.js";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(DIR, "test", "fixtures");

/** بحث بكلمات ليها نتايج مستقرة — مش خبر بيتغيّر كل يوم */
const QUERY = "model context protocol";

const log = (...a) => console.log(...a);
const line = () => log("─".repeat(64));

async function loadEnv() {
  // مفيش dotenv كـ dependency — الملف بسيط وقرايته يدوي أخف من مكتبة
  const envPath = path.join(DIR, "..", "..", "config", ".env");
  try {
    const raw = await fs.readFile(envPath, "utf8");
    for (const l of raw.split("\n")) {
      const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    log(`✅ اتقرا config/.env`);
  } catch {
    log(`ℹ️  مفيش config/.env — هجرّب DuckDuckGo بس`);
  }
}

async function fetchRaw(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal, redirect: "follow" });
    return { status: res.status, body: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}

async function captureDuckDuckGo() {
  line();
  log("🦆 DuckDuckGo");
  line();

  const { url, headers } = ddg.buildRequest(QUERY);
  log(`   GET ${url}`);

  let res;
  try {
    res = await fetchRaw(url, headers);
  } catch (err) {
    log(`   ❌ الطلب فشل: ${err.message}`);
    return false;
  }

  log(`   HTTP ${res.status} · ${res.body.length.toLocaleString("en-US")} حرف`);

  if (res.status !== 200) {
    log(`   ❌ مش 200 — مش هكتب الـ fixture`);
    return false;
  }

  let results;
  try {
    results = ddg.parse(res.body, { limit: 10 });
  } catch (err) {
    log(`   ❌ الـ parser رمى: [${err.code}] ${err.message}`);
    log(`\n   عيّنة من الـ HTML عشان تشوف اتغيّر إيه:\n`);
    log(res.body.slice(0, 1200).replace(/^/gm, "   │ "));
    return false;
  }

  if (!results.length) {
    log(`   ❌ الـ parser طلّع صفر نتايج من صفحة 200 OK.`);
    log(`      يا إما الـ markup اتغيّر، يا إما DuckDuckGo رجّع صفحة تحقّق.`);
    log(`\n   عيّنة:\n`);
    log(res.body.slice(0, 1200).replace(/^/gm, "   │ "));
    return false;
  }

  log(`   ✅ ${results.length} نتيجة اتقرت من صفحة حقيقية:\n`);
  for (const r of results.slice(0, 5)) {
    log(`      ${r.rank}. ${r.title.slice(0, 62)}`);
    log(`         ${r.url.slice(0, 76)}`);
    log(`         ${(r.snippet || "(مفيش وصف)").slice(0, 76)}`);
  }

  /**
   * ─── فحوصات الجودة ──────────────────────────────────────────────────
   * وجود نتايج **مش كفاية**. الفحوصات دي بتمسك الحالة اللي الـ parser
   * فيها "شغال" بس بيطلّع زبالة — زي إنه يرجّع لينكات duckduckgo.com
   * لأن فك الـ uddg اتكسر. النتايج هتبان في العدد، والمشكلة تظهر بعدين
   * لما حد يفتح لينك.
   */
  const problems = [];
  const ddgLinks = results.filter((r) => /duckduckgo\.com/i.test(r.url));
  if (ddgLinks.length) problems.push(`${ddgLinks.length} نتيجة لسه لينكها duckduckgo (فك الـ uddg اتكسر)`);

  const noSnippet = results.filter((r) => !r.snippet).length;
  if (noSnippet > results.length / 2) {
    problems.push(`${noSnippet}/${results.length} من غير snippet — الـ selector اتغيّر على الأغلب`);
  }

  const entityLeaks = results.filter((r) => /&(amp|#\d+|quot|lt|gt);/.test(r.title + r.snippet));
  if (entityLeaks.length) problems.push(`${entityLeaks.length} نتيجة لسه فيها HTML entities`);

  if (problems.length) {
    log(`\n   ⚠️  الـ parser طلّع نتايج بس فيها مشاكل:`);
    for (const p of problems) log(`      - ${p}`);
    log(`\n   مش هكتب الـ fixture. صلّح الـ parser الأول.`);
    return false;
  }

  const out = path.join(FIXTURES, "duckduckgo.html");
  const header =
    `<!--\n` +
    `  ✅ FIXTURE حقيقي — متنزّل من DuckDuckGo\n\n` +
    `  التاريخ : ${new Date().toISOString()}\n` +
    `  البحث   : ${QUERY}\n` +
    `  النتايج : ${results.length}\n\n` +
    `  اتنزّل بـ: node capture-fixtures.js\n` +
    `  لو الاختبارات وقعت بعد فترة، شغّل السكربت تاني — DuckDuckGo\n` +
    `  بيغيّر الـ markup من غير إعلان.\n` +
    `-->\n`;

  await fs.writeFile(out, header + res.body, "utf8");
  log(`\n   💾 اتكتب: test/fixtures/duckduckgo.html`);
  log(`\n   👉 الخطوة الأخيرة: في providers/duckduckgo.js غيّر`);
  log(`      export const confidence = "unverified";  →  "verified";`);
  return true;
}

async function captureJson(provider, label, kind = "web") {
  line();
  log(`${label}`);
  line();

  if (!provider.isConfigured(process.env)) {
    log(`   ⏭  متخطّي — محتاج ${provider.requiredEnv.join(" و ")} في config/.env`);
    return null;
  }

  const { url, headers } = provider.buildRequest(QUERY, { env: process.env, kind, limit: 5 });
  log(`   GET ${url.replace(/(key|token)=[^&]+/gi, "$1=***")}`);

  let res;
  try {
    res = await fetchRaw(url, headers);
  } catch (err) {
    log(`   ❌ ${err.message}`);
    return false;
  }
  log(`   HTTP ${res.status}`);

  let results;
  try {
    results = provider.parse(res.body, { limit: 5, kind });
  } catch (err) {
    log(`   ❌ الـ parser رمى: ${err.message}`);
    return false;
  }

  if (!results.length) {
    log(`   ⚠️  صفر نتايج. عيّنة من الـ response:`);
    log(res.body.slice(0, 600).replace(/^/gm, "   │ "));
    return false;
  }

  log(`   ✅ ${results.length} نتيجة:`);
  for (const r of results.slice(0, 3)) log(`      ${r.rank}. ${r.title.slice(0, 62)}`);

  const name = `${provider.id}-${kind}.real.json`;
  await fs.writeFile(path.join(FIXTURES, name), res.body, "utf8");
  log(`   💾 اتكتب: test/fixtures/${name}`);
  log(`      (باسم .real عشان ميدهسش الـ fixture المستقر — قارنهم بإيدك)`);
  return true;
}

// ─── main ────────────────────────────────────────────────────────────────

log(`\n🔎 CAIOS — تنزيل fixtures حقيقية`);
log(`   البحث: "${QUERY}"\n`);

await loadEnv();

const ddgOk = await captureDuckDuckGo();
await captureJson(brave, "🦁 Brave Search API", "web");
await captureJson(brave, "🦁 Brave Search API — أخبار", "news");
await captureJson(google, "🔵 Google Custom Search", "web");

line();
log(ddgOk ? `✅ خلص — شغّل \`npm test\` دلوقتي` : `⚠️  خلص بمشاكل — اقرا فوق`);
line();
process.exit(ddgOk ? 0 : 1);
