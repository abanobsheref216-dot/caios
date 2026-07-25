#!/usr/bin/env node
/**
 * CAIOS — مساعد التوكن والـ URN لـ LinkedIn — SESSION_11
 *
 * ═══════════════════════════════════════════════════════════════════════
 * ليه الملف ده موجود
 * ═══════════════════════════════════════════════════════════════════════
 *
 * درس سيشن 10 كان: «لما تكون على وشك تعدّي **بوابة إعداد يدوية**، اسأل
 * إيه اللي السيشنز الجاية هتحتاجه منها». الملف ده الخطوة اللي بعدها:
 * **شيل البوابة اليدوية من أصلها لو تقدر.**
 *
 * رحلة توكن LinkedIn فيها خطوة **مستحيلة تتعمل بالإيد بشكل معقول**:
 * لازم متصفح يفتح صفحة موافقة، و LinkedIn بيرجّع الـ `code` على
 * **redirect URI** — يعني محتاج سيرفر يستقبله. اللي بيحصل عادةً إن
 * الناس بتنسخ الـ `code` من شريط العنوان بالإيد قبل ما يخلص (صلاحيته
 * **30 ثانية**)، وبيفشلوا، وبيفتكروا إن فيه مشكلة في الإعداد.
 *
 * السكربت ده بيشغّل سيرفر مؤقت على `localhost` بيمسك الـ `code` لوحده،
 * بيبدّله بتوكن، بيجيب الـ URN، وبيطبع سطور `.env` جاهزة للصق.
 *
 * ─── وضعين ──────────────────────────────────────────────────────────────
 *
 *   node resolve-urn.js                  ← رحلة OAuth كاملة (محتاج client id/secret)
 *   node resolve-urn.js --token AQV...   ← عندك توكن بالفعل، عايز الـ URN بس
 *
 * ⚠️ **مبيكتبش في `.env` لوحده.** بيطبع السطور وأنت اللي بتلزقها.
 * الكتابة التلقائية في ملف أسرار كانت هتخفي اللي بيحصل، والملف ده
 * بالظبط اللي المفروض تبقى شايفه.
 */

import http from "http";
import { spawn } from "child_process";
import {
  buildUserInfoRequest,
  parseUserInfo,
  ALL_SCOPES,
  CLOSED_SCOPES,
  LinkedInError,
} from "./api.js";
import { linkedinFetch, readConfig } from "./client.js";

/**
 * ⚠️ **البورت ده لازم يتسجّل حرفياً في إعدادات الـ App.**
 *
 * LinkedIn بيقارن الـ `redirect_uri` **حرف بحرف**. `localhost` مش زي
 * `127.0.0.1`، والـ slash في الآخر بيفرق، و `http` مش زي `https`.
 * أي اختلاف بيدي `redirect_uri does not match` — ودي رسالة بتخلّي
 * الناس تدوّر في الصلاحيات وهي مشكلة نص حرفي.
 */
const PORT = 53682;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

const say = (s = "") => console.log(s);
const head = (s) => say(`\n${C.bold}${C.cyan}${s}${C.reset}\n${"─".repeat(64)}`);
const okLine = (s) => say(`  ${C.green}✅${C.reset} ${s}`);
const badLine = (s) => say(`  ${C.red}❌${C.reset} ${s}`);
const warnLine = (s) => say(`  ${C.yellow}⚠️${C.reset}  ${s}`);
const tip = (s) => say(`  ${C.dim}${s}${C.reset}`);

// ─── الوضع الأول: عندي توكن، عايز الـ URN ────────────────────────────────

async function verifyToken(token) {
  head("فحص التوكن");

  let profile;
  try {
    const res = await linkedinFetch(buildUserInfoRequest({ token }));
    profile = parseUserInfo(res.body);
  } catch (err) {
    badLine(`[${err.code ?? "?"}] ${err.message}`);
    if (err.hint) tip(`💡 ${err.hint}`);

    /**
     * ⚠️ **متفلترش الحالات «مش المفيدة» — درس سيشن 10 بالحرف.**
     *
     * تلات مشاكل مختلفة تماماً بتطلّع نفس الفشل هنا، وحلولهم مختلفة:
     * لو طبعنا «التوكن غلط» وبس، أبانوب هيعمل توكن جديد بنفس الغلطة.
     */
    if (err.code === "TOKEN_EXPIRED") {
      say("");
      warnLine("التوكن اتقبل شكلاً بس السيرفر رفضه. الاحتمالات بالترتيب:");
      tip("1. خلص — توكن LinkedIn عمره **60 يوم** ومفيش refresh للتطبيقات العادية");
      tip("2. اتلغى من صفحة الـ App");
      tip("3. اتنسخ ناقص (التوكنز طويلة وبتتقص وقت النسخ)");
      say("");
      tip("لو (1) أو (2): شغّل `node resolve-urn.js` من غير --token لرحلة جديدة.");
    }
    if (err.code === "BAD_RESPONSE") {
      say("");
      warnLine("التوكن شغال بس مفيهوش `openid` — الصلاحيات اتطلبت ناقصة.");
      tip("الصلاحيات بتتحدد **وقت عمل التوكن** ومش بتتضاف عليه بعدين.");
      tip("لازم رحلة جديدة بالأربعة كلهم — شوف تحت.");
      printScopes();
    }
    return null;
  }

  okLine(`التوكن شغال — الحساب: ${C.bold}${profile.name ?? profile.sub}${C.reset}`);
  say("");

  say(`  الـ ${C.bold}sub${C.reset} من السيرفر : ${C.dim}${profile.sub}${C.reset}`);
  say(`  الـ ${C.bold}URN${C.reset} المطلوب     : ${C.green}${profile.personUrn}${C.reset}`);
  say("");

  /**
   * الفخ الأساسي — نفس نمط سيشن 10 (Page ID مقابل Account ID) في شكل جديد.
   * الفرق بين القيمتين 15 حرف، والعقوبة على الخلط بينهم **403 غامض**.
   */
  warnLine(`الاتنين دول ${C.bold}مش نفس الحاجة${C.reset}. لو حطيت الـ sub خام، النشر بيرجّع 403`);
  tip("«Not enough permissions» — وهتدوّر في الصلاحيات والمشكلة في 15 حرف.");
  say("");

  // الصلاحيات — اللي نقدر نستنتجه من الرد نفسه
  head("الصلاحيات");
  okLine("`openid` + `profile` — شغالين (الرد وصل وفيه `sub` والاسم)");
  if (profile.emailAvailable) {
    okLine("`email` — شغالة");
  } else {
    warnLine("`email` — ناقصة (مش مشكلة للنشر، بس بتوفّر رحلة لو احتجتها بعدين)");
  }

  /**
   * ⚠️ **`w_member_social` مش بتظهر في `/v2/userinfo` خالص.**
   *
   * ومفيش endpoint بيقولك صلاحيات التوكن (مفيش مقابل لـ Access Token
   * Debugger بتاع Meta). الطريقة الوحيدة للتأكد هي **إنك تنشر فعلاً**.
   *
   * فبدل ما نقول «كل حاجة تمام» ونسيبه يكتشف بعدين، بنقول الحقيقة:
   * الجزء ده متحقّقش وهيتحقق من `dogfood.js`.
   */
  say("");
  warnLine(`\`w_member_social\` — ${C.bold}متحققش منها${C.reset}`);
  tip("مفيش endpoint في LinkedIn بيقولك صلاحيات التوكن (مفيش مقابل لـ");
  tip("Access Token Debugger بتاع Meta). الطريقة الوحيدة إنك تنشر فعلاً.");
  tip("");
  tip("شغّل `npm run dogfood:linkedin` بعد ما تلزق السطور — بينشر منشور");
  tip("تجربة `CONNECTIONS` (مش عام) ويقولك عدّت ولا لأ.");

  printEnv(profile);
  return profile;
}

// ─── الوضع التاني: رحلة OAuth كاملة ──────────────────────────────────────

async function oauthFlow({ clientId, clientSecret }) {
  head("رحلة OAuth");

  const scope = ALL_SCOPES.join(" ");
  const state = Math.random().toString(36).slice(2);
  const authUrl =
    "https://www.linkedin.com/oauth/v2/authorization?" +
    new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      state,
      scope,
    });

  say(`  الصلاحيات المطلوبة: ${C.bold}${scope}${C.reset}`);
  say(`  الـ redirect URI  : ${C.bold}${REDIRECT_URI}${C.reset}`);
  say("");
  warnLine(`الـ redirect URI لازم يكون ${C.bold}مسجّل حرفياً${C.reset} في تبويب Auth بتاع الـ App`);
  tip("LinkedIn بيقارنه حرف بحرف — `127.0.0.1` مش زي `localhost`،");
  tip("و slash زيادة في الآخر بيكسرها.");
  say("");

  const code = await catchCode(authUrl, state);
  if (!code) return null;

  okLine("الـ code وصل — بيتبدّل بتوكن…");

  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    badLine(`تبديل الـ code فشل (HTTP ${res.status})`);
    tip(JSON.stringify(body).slice(0, 300));
    say("");
    if (body.error === "invalid_redirect_uri") {
      warnLine("الـ redirect URI مش مطابق للمسجّل — دي مشكلة نص حرفي مش صلاحيات.");
    }
    return null;
  }

  const days = Math.round((body.expires_in ?? 0) / 86400);
  okLine(`التوكن وصل — صالح ${days} يوم`);

  /**
   * 🔴 **الفخ المعكوس عن سيشن 10.**
   *
   * هناك `expires_at: 0` كانت معناها «مبيخلصش»، والحساب الساذج كان
   * بيدي «انتهى من 20000 يوم» على توكن سليم.
   *
   * هنا العكس بالظبط: التوكن **بيخلص فعلاً** بعد 60 يوم، و LinkedIn
   * **مبيديش refresh token** للتطبيقات العادية (ده مقصور على شركاء
   * Marketing Developer Platform). فالإغراء إنك تفترض إن فيه تجديد
   * تلقائي زي أي OAuth عادي — ومفيش.
   *
   * لو التوكن جه ومعاه refresh (يعني الـ App بقى MDP)، ده معلومة
   * مهمة تتقال مش تتبلع.
   */
  if (body.refresh_token) {
    say("");
    okLine("🎉 جالك refresh token — يعني الـ App ده MDP partner");
    tip("ده استثناء نادر. احفظه، هيوفّر عليك رحلة كل 60 يوم.");
    say(`  ${C.dim}LINKEDIN_REFRESH_TOKEN=${body.refresh_token}${C.reset}`);
  } else {
    say("");
    warnLine(`مفيش refresh token — و${C.bold}ده متوقع${C.reset} مش مشكلة في الإعداد`);
    tip("LinkedIn بيدي refresh tokens لشركاء MDP بس. التطبيقات العادية");
    tip("بتاخد توكن 60 يوم وخلاص. لما يخلص، شغّل السكربت ده تاني.");
    const expiry = new Date(Date.now() + (body.expires_in ?? 0) * 1000);
    tip("");
    tip(`📅 التوكن ده هيخلص يوم: ${C.bold}${expiry.toISOString().slice(0, 10)}${C.reset}`);
  }

  return verifyToken(body.access_token).then((p) => (p ? { ...p, token: body.access_token } : null));
}

/**
 * شغّل سيرفر مؤقت، افتح المتصفح، امسك الـ `code`.
 *
 * ⚠️ **الـ `code` عمره 30 ثانية.** ده السبب اللي بيخلّي النسخ اليدوي
 * من شريط العنوان يفشل باستمرار — الوقت بيخلص وانت بتنسخ. السيرفر
 * بياخده في نفس اللحظة.
 */
function catchCode(authUrl, expectedState) {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      badLine("عدّت 5 دقايق من غير رد — اتلغى");
      server.close();
      resolve(null);
    }, 300000);

    const server = http.createServer((req, res) => {
      const u = new URL(req.url, `http://localhost:${PORT}`);
      if (!u.pathname.startsWith("/callback")) {
        res.writeHead(404).end();
        return;
      }

      const code = u.searchParams.get("code");
      const err = u.searchParams.get("error");
      const state = u.searchParams.get("state");

      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<html dir="rtl"><body style="font-family:system-ui;text-align:center;padding:60px">
         <h1>${code ? "✅ تمام" : "❌ فشل"}</h1>
         <p>${code ? "ارجع للـ terminal" : err ?? "مفيش code"}</p>
         </body></html>`,
      );

      clearTimeout(timeout);
      server.close();

      if (err) {
        badLine(`LinkedIn رفض: ${err} — ${u.searchParams.get("error_description") ?? ""}`);
        if (err === "unauthorized_scope_error") {
          say("");
          warnLine("صلاحية مرفوضة — غالباً منتج ناقص من الـ App:");
          tip("`openid`/`profile`/`email` → محتاجة منتج «Sign In with LinkedIn using OpenID Connect»");
          tip("`w_member_social` → محتاجة منتج «Share on LinkedIn»");
          tip("");
          tip("زوّدهم من تبويب Products وجرّب تاني (بياخدوا دقايق للتفعيل).");
        }
        return resolve(null);
      }

      // ⚠️ فحص الـ state مش شكليات — بيمنع CSRF على رحلة التوكن نفسها
      if (state !== expectedState) {
        badLine("الـ state مش مطابق — الرد ده مش من الرحلة دي. اتلغى.");
        return resolve(null);
      }

      resolve(code);
    });

    server.listen(PORT, () => {
      okLine(`السيرفر شغال على ${REDIRECT_URI}`);
      say("");
      say(`  ${C.bold}افتح اللينك ده لو المتصفح مفتحش لوحده:${C.reset}`);
      say(`  ${C.cyan}${authUrl}${C.reset}`);
      say("");
      tip("مستني الموافقة… (5 دقايق)");
      openBrowser(authUrl);
    });

    server.on("error", (e) => {
      clearTimeout(timeout);
      if (e.code === "EADDRINUSE") {
        badLine(`البورت ${PORT} مشغول — اقفل اللي شغال عليه وجرّب تاني`);
      } else {
        badLine(`السيرفر فشل: ${e.message}`);
      }
      resolve(null);
    });
  });
}

function openBrowser(url) {
  const cmd =
    process.platform === "win32" ? "start" : process.platform === "darwin" ? "open" : "xdg-open";
  try {
    spawn(cmd, [url], { shell: true, stdio: "ignore", detached: true }).unref();
  } catch {
    /* اللينك مطبوع فوق — مش مشكلة */
  }
}

// ─── المخرجات ────────────────────────────────────────────────────────────

function printScopes() {
  say("");
  say(`  ${C.bold}اطلب الأربعة دول ${C.red}مرة واحدة${C.reset}${C.bold}:${C.reset}`);
  for (const s of ALL_SCOPES) say(`    ${C.green}•${C.reset} ${s}`);
  say("");
  warnLine("صلاحيات LinkedIn بتتحدد **وقت عمل التوكن** ومش بتتضاف عليه بعدين");
  tip("(نفس درس سيشن 10 مع Meta). نسيان واحدة = إعادة الرحلة كاملة.");
  say("");
  say(`  ${C.dim}ومتضيّعش وقت على دول — مقفولين رسمياً:${C.reset}`);
  for (const [s, why] of Object.entries(CLOSED_SCOPES)) {
    say(`    ${C.red}✗${C.reset} ${C.dim}${s.padEnd(24)} ${why}${C.reset}`);
  }
}

function printEnv(profile) {
  head("الصق ده في config/.env");
  say(`${C.green}LINKEDIN_PERSON_URN=${profile.personUrn}${C.reset}`);
  say("");
  tip("(التوكن نفسه مطبوعش هنا عن قصد — مبيتطبعش في terminal ولا log.");
  tip(" انسخه من المكان اللي جبته منه مباشرةً.)");
  say("");
}

// ─── main ────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(n);
  return i !== -1 ? args[i + 1] : null;
};

say(`\n${C.bold}💼 CAIOS — مساعد LinkedIn${C.reset}`);

const cliToken = flag("--token");
const envCfg = readConfig(process.env);
const token = cliToken || envCfg.token;

if (args.includes("--help") || args.includes("-h")) {
  say(`
${C.bold}الاستخدام:${C.reset}

  node resolve-urn.js                  رحلة OAuth كاملة
  node resolve-urn.js --token AQV...   فحص توكن موجود واستخراج الـ URN

${C.bold}للرحلة الكاملة محتاج في البيئة:${C.reset}

  LINKEDIN_CLIENT_ID=...
  LINKEDIN_CLIENT_SECRET=...

${C.dim}من صفحة الـ App → تبويب Auth. وسجّل ${REDIRECT_URI} كـ redirect URL.${C.reset}
`);
  process.exit(0);
}

if (token) {
  const p = await verifyToken(token);
  process.exit(p ? 0 : 1);
}

const clientId = process.env.LINKEDIN_CLIENT_ID?.trim();
const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim();

if (!clientId || !clientSecret) {
  head("مفيش توكن ولا بيانات App");
  badLine("محتاج `LINKEDIN_CLIENT_ID` و `LINKEDIN_CLIENT_SECRET` في `config/.env`");
  say("");
  say(`  ${C.bold}الرحلة كاملة — كلها self-serve، مفيش موافقة شراكة:${C.reset}`);
  say("");
  say("   1. https://www.linkedin.com/developers/apps → Create app");
  say(`      ${C.yellow}⚠️  محتاج LinkedIn Page وتكون أدمن عليها${C.reset}`);
  say(`      ${C.dim}(اعمل واحدة لو مفيش — دقيقتين، ومش لازم تنشر عليها حاجة)${C.reset}`);
  say("");
  say("   2. تبويب Products → زوّد الاتنين:");
  say(`      ${C.green}•${C.reset} Sign In with LinkedIn using OpenID Connect`);
  say(`      ${C.green}•${C.reset} Share on LinkedIn`);
  say(`      ${C.dim}(بياخدوا دقايق للتفعيل — استنى لحد ما يبقوا Added)${C.reset}`);
  say("");
  say("   3. تبويب Auth → Redirect URLs → زوّد بالظبط:");
  say(`      ${C.cyan}${REDIRECT_URI}${C.reset}`);
  say("");
  say("   4. من نفس التبويب انسخ Client ID و Client Secret لـ `config/.env`");
  say("");
  say("   5. شغّل السكربت ده تاني");
  printScopes();
  process.exit(1);
}

const result = await oauthFlow({ clientId, clientSecret });
process.exit(result ? 0 : 1);
