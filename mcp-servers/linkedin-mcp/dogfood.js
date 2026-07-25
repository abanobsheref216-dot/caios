#!/usr/bin/env node
/**
 * CAIOS — dogfooding لـ LinkedIn — SESSION_11
 *
 * ═══════════════════════════════════════════════════════════════════════
 * ⚠️ الملف ده هو الحاجة الوحيدة اللي بتلمس LinkedIn فعلاً
 * ═══════════════════════════════════════════════════════════════════════
 *
 * كل الـ 53 اختبار في `test/` على fixtures من صنعي. الشكل موثّق رسمياً
 * فالثقة معقولة — **بس التلات حاجات دي مش جزء من الشكل** ومحدش يعرفها
 * غير السيرفر:
 *
 *   1. الإصدار `202606` لسه مقبول؟ (بيرجع 426 لو لأ)
 *   2. الحروف اللي بنهرّبها هي **بالظبط** اللي LinkedIn عايزها؟
 *   3. `x-restli-id` بيرجع فعلاً في الرد؟
 *
 * درس سيشن 09 بالحرف: «fixture بيتحقق من الـ **parsing**؛ البروتوكول
 * نفسه مبيتحققش غير بنداء حقيقي».
 *
 * ─── 🔒 السلامة أولاً ───────────────────────────────────────────────────
 * الفرق بين الـ dogfood ده وكل اللي قبله إن **ده بيكتب مش بيقرا**.
 * dogfood سيشن 09 أسوأ حالة فيه كان استهلاك حصة. هنا أسوأ حالة
 * **منشور على بروفايل أبانوب الحقيقي**.
 *
 * فالضمانات:
 *   - الفحوصات اللي بتقرا بس بتشتغل افتراضياً
 *   - النشر محتاج `--publish` **صريح**
 *   - المنشور التجريبي `CONNECTIONS` مش `PUBLIC`
 *   - وبيطبع النص بالظبط وبيستنى 5 ثواني قبل ما يبعت
 */

import {
  buildUserInfoRequest,
  buildCreatePostRequest,
  parseUserInfo,
  parseCreatedPost,
  escapeCommentary,
  DEFAULT_VERSION,
} from "./api.js";
import { linkedinFetch, readConfig } from "./client.js";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

let passed = 0;
let failed = 0;
let skipped = 0;

const say = (s = "") => console.log(s);
const head = (s) => say(`\n${C.bold}${C.cyan}${s}${C.reset}\n${"─".repeat(64)}`);
const pass = (s) => (passed++, say(`  ${C.green}✅${C.reset} ${s}`));
const fail = (s) => (failed++, say(`  ${C.red}❌${C.reset} ${s}`));
const skip = (s) => (skipped++, say(`  ${C.dim}⏭️  ${s}${C.reset}`));
const warn = (s) => say(`  ${C.yellow}⚠️${C.reset}  ${s}`);
const tip = (s) => say(`  ${C.dim}${s}${C.reset}`);

const args = process.argv.slice(2);
const WANT_PUBLISH = args.includes("--publish");

const cfg = readConfig(process.env);
const version = cfg.version || DEFAULT_VERSION;

say(`\n${C.bold}💼 CAIOS — dogfooding LinkedIn${C.reset}`);
say(`${C.dim}الإصدار: ${version} · النشر: ${WANT_PUBLISH ? "مفعّل 🔴" : "مقفول 🔒"}${C.reset}`);

if (!cfg.token) {
  say("");
  fail("مفيش `LINKEDIN_ACCESS_TOKEN` — مفيش حاجة تتجرّب");
  tip("شغّل `npm run li:resolve` الأول.");
  process.exit(1);
}

// ═════════════════════════════════════════════════════════════════════════
head("1. البروفايل — والإصدار");

let profile = null;
try {
  const res = await linkedinFetch(buildUserInfoRequest({ token: cfg.token }));
  profile = parseUserInfo(res.body);
  pass(`البروفايل وصل: ${C.bold}${profile.name ?? profile.sub}${C.reset}`);

  if (profile.emailAvailable) pass("صلاحية `email` شغالة");
  else warn("صلاحية `email` ناقصة (مش مؤثرة على النشر)");
} catch (err) {
  fail(`[${err.code}] ${err.message}`);
  if (err.hint) tip(`💡 ${err.hint}`);
  say("");
  tip("مفيش فايدة نكمّل — كل الفحوصات اللي بعدها محتاجة توكن شغال.");
  process.exit(1);
}

// ═════════════════════════════════════════════════════════════════════════
head("2. الـ URN — الفخ اللي بيدي 403");

if (!cfg.personUrn) {
  fail("`LINKEDIN_PERSON_URN` ناقص من `.env`");
  tip(`الصح: ${C.green}LINKEDIN_PERSON_URN=${profile.personUrn}${C.reset}`);
} else if (cfg.personUrn !== profile.personUrn) {
  fail(`الـ URN في \`.env\` مش مطابق للسيرفر`);
  tip(`في .env  : ${C.red}${cfg.personUrn}${C.reset}`);
  tip(`السيرفر  : ${C.green}${profile.personUrn}${C.reset}`);
  tip("");
  tip("ده هيدي 403 «Not enough permissions» على النشر — رسالة بتوجّهك");
  tip("للصلاحيات والمشكلة في الـ URN.");
} else {
  pass(`الـ URN مطابق: ${C.dim}${cfg.personUrn}${C.reset}`);
}

if (cfg.urnWasCoerced) {
  warn("الـ URN في `.env` مكتوب خام والـ server صلّحه — ظبطه في الملف");
}

// ═════════════════════════════════════════════════════════════════════════
head("3. الإصدار — بيمسك 426 قبل ما تحتاجه");

/**
 * ⚠️ الفحص ده **مش مكرر** مع فحص البروفايل فوق.
 *
 * `/v2/userinfo` هو OpenID **مش** versioned REST — بيشتغل من غير هيدر
 * الإصدار خالص. يعني ممكن البروفايل يعدّي تمام والنشر يفشل بـ 426،
 * وهتفتكر إن المشكلة في `w_member_social`.
 *
 * فبنجرّب endpoint من `/rest/*` عشان نتأكد إن الإصدار مقبول **قبل**
 * ما نوصل للنشر.
 */
try {
  // طلب بيفشل بـ 400/403 لو الإصدار تمام، وبـ 426 لو لأ
  await linkedinFetch({
    url: "https://api.linkedin.com/rest/posts?q=author&author=urn%3Ali%3Aperson%3Ainvalid&count=1",
    method: "GET",
    headers: {
      authorization: `Bearer ${cfg.token}`,
      "linkedin-version": version,
      "x-restli-protocol-version": "2.0.0",
    },
  });
  pass(`الإصدار \`${version}\` مقبول`);
} catch (err) {
  if (err.code === "VERSION_HEADER") {
    fail(`الإصدار \`${version}\` مرفوض — ${err.message}`);
    tip("غيّر `LINKEDIN_API_VERSION` في `.env` لإصدار أحدث بصيغة YYYYMM.");
    tip("LinkedIn بيطلّع إصدار كل شهر وبيدعمه سنة على الأقل.");
  } else if (err.code === "FORBIDDEN" || err.code === "API_ERROR") {
    // 403 هنا **متوقع ومطلوب** — معناه إن الإصدار عدّى والصلاحية هي
    // اللي وقفت الطلب (وهي فعلاً مقفولة، ده الـ read اللي مش متاح)
    pass(`الإصدار \`${version}\` مقبول ${C.dim}(الرفض جه من الصلاحية مش من الإصدار)${C.reset}`);
  } else {
    warn(`نتيجة مش قاطعة: [${err.code}] ${err.message}`);
  }
}

// ═════════════════════════════════════════════════════════════════════════
head("4. القراية مقفولة — بنتأكد إنها فعلاً مقفولة");

/**
 * الفحص ده بيثبت إن **قرار شيل `get_feed` كان صح**.
 *
 * لو طلع إن القراية شغالة (LinkedIn غيّرت سياستها)، دي معلومة كبيرة
 * تستاهل سيشن كاملة. ولو مقفولة زي المتوقع، بنبقى واثقين إن مفيش
 * tool ناقصة بالغلط.
 */
try {
  await linkedinFetch({
    url: `https://api.linkedin.com/rest/posts?q=author&author=${encodeURIComponent(profile.personUrn)}&count=1`,
    method: "GET",
    headers: {
      authorization: `Bearer ${cfg.token}`,
      "linkedin-version": version,
      "x-restli-protocol-version": "2.0.0",
    },
  });
  warn(`🎉 ${C.bold}القراية اشتغلت!${C.reset} — ده تغيّر في سياسة LinkedIn`);
  tip("لو ده حقيقي، `get_feed` و `get_analytics` بقوا ممكنين.");
  tip("سجّلها في سيشن 16 — دي تستاهل مراجعة السكوب كله.");
} catch (err) {
  if (err.code === "FORBIDDEN") {
    pass(`القراية مقفولة زي المتوقع ${C.dim}(قرار شيل get_feed كان صح)${C.reset}`);
  } else {
    warn(`القراية فشلت بسبب تاني: [${err.code}] ${err.message}`);
  }
}

// ═════════════════════════════════════════════════════════════════════════
head("5. النشر — الفحص الوحيد اللي بيكتب");

if (!WANT_PUBLISH) {
  skip("النشر مقفول — زوّد `--publish` عشان تجرّبه");
  say("");
  tip("ده الفحص الوحيد اللي بيتأكد من `w_member_social` فعلاً،");
  tip("لأن LinkedIn مفيهوش endpoint بيقولك صلاحيات التوكن.");
  tip("");
  tip(`${C.bold}هينشر منشور تجربة على بروفايلك الحقيقي${C.reset} بـ CONNECTIONS`);
  tip("(مش PUBLIC) — تقدر تمسحه بعدها على طول.");
} else if (!cfg.personUrn) {
  skip("النشر اتخطى — الـ URN ناقص");
} else {
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  // النص فيه حروف محجوزة **عن قصد** — ده بيختبر الـ escaping فعلياً
  const text = `اختبار CAIOS (linkedin-mcp) — ${stamp}\n\nمنشور تجريبي من إعداد آلي [يتمسح].\n#CAIOS`;

  say("");
  warn(`${C.bold}${C.red}هينشر على بروفايلك الحقيقي دلوقتي${C.reset}`);
  say("");
  say(`  ${C.dim}النص:${C.reset}`);
  for (const l of text.split("\n")) say(`    ${C.dim}│${C.reset} ${l}`);
  say("");
  say(`  ${C.dim}بعد الـ escaping:${C.reset}`);
  say(`    ${C.dim}│ ${escapeCommentary(text).replace(/\n/g, " ⏎ ")}${C.reset}`);
  say("");
  say(`  ${C.yellow}Ctrl+C خلال 5 ثواني لو غيّرت رأيك…${C.reset}`);
  await new Promise((r) => setTimeout(r, 5000));

  try {
    const req = buildCreatePostRequest({
      personUrn: cfg.personUrn,
      token: cfg.token,
      version,
      text,
      visibility: "CONNECTIONS",
    });
    const res = await linkedinFetch(req);
    const created = parseCreatedPost(res);

    pass(`${C.bold}اتنشر${C.reset} — يعني \`w_member_social\` شغالة ✅`);

    if (created.urn) {
      pass(`\`x-restli-id\` رجع: ${C.dim}${created.urn}${C.reset}`);
      say("");
      say(`  ${C.cyan}${created.permalink}${C.reset}`);
      say("");
      tip("👆 افتحه وشوف الـ escaping طلع صح ولا لأ — دي الحاجة الوحيدة");
      tip("   اللي مفيش اختبار يقدر يمسكها. لو شفت backslashes ظاهرة،");
      tip("   يبقى قايمة الحروف المحجوزة في `api.js` فيها زيادة.");
    } else {
      warn("اتنشر بس `x-restli-id` مرجعش — الـ fixture بيفترض إنه بيرجع دايماً");
      tip("سجّلها في سيشن 16: `parseCreatedPost` بيتعامل مع الحالة دي صح");
      tip("(بيقول published: true) بس الافتراض في الـ fixture محتاج تعديل.");
    }

    say("");
    warn(`امسح المنشور التجريبي من على LinkedIn`);
  } catch (err) {
    fail(`[${err.code}] ${err.message}`);
    if (err.hint) tip(`💡 ${err.hint}`);

    if (err.code === "FORBIDDEN") {
      say("");
      tip("رتّب التشخيص كده — الترتيب مهم:");
      tip("1. الـ URN (اتفحص فوق ✅ لو الفحص 2 عدّى)");
      tip("2. منتج «Share on LinkedIn» متضاف للـ App؟");
      tip("3. التوكن اتعمل **بعد** ما المنتج اتضاف؟ الصلاحيات بتتحدد");
      tip("   وقت عمل التوكن — إضافة المنتج بعدين مبتأثرش على توكن قديم.");
    }
    if (err.code === "UNPROCESSABLE") {
      say("");
      tip("🔴 دي أهم نتيجة ممكن تطلع من الـ dogfood ده:");
      tip("يعني قايمة الحروف المحجوزة في `api.js` **ناقصة** —");
      tip("فيه حرف LinkedIn عايزه متهرّب وإحنا مش بنهرّبه.");
      tip("الرسالة فوق غالباً بتقول أنهي حرف.");
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════
say(`\n${"═".repeat(64)}`);
say(
  `  ${C.green}✅ ${passed}${C.reset}   ${failed ? `${C.red}❌ ${failed}${C.reset}   ` : ""}` +
    `${skipped ? `${C.dim}⏭️  ${skipped}${C.reset}` : ""}`,
);
say(`${"═".repeat(64)}\n`);

if (!WANT_PUBLISH && !failed) {
  tip("الفحوصات اللي بتقرا عدّت. `w_member_social` **لسه متحققش منها** —");
  tip("شغّل `npm run dogfood:linkedin -- --publish` عشان تقفل الفجوة دي.");
  say("");
}

process.exit(failed ? 1 : 0);
