/**
 * CAIOS — اكتشاف الـ Instagram Business Account ID — SESSION_10
 *
 *     node resolve-account.js                    # بياخد التوكن من config/.env
 *     node resolve-account.js EAAxxxxx...        # أو مرّره مباشرة
 *
 * ─── ليه ده موجود ───────────────────────────────────────────────────────
 * `dogfood.js` بيفترض إنك **already** عندك التوكن والـ Account ID الصح.
 * بس أخطر خطوة في الفلو كلها هي **جيبان الـ Account ID**:
 *
 *   • مفيش endpoint بياخد `@username` ويرجّع الـ ID
 *   • لازم تعدّي على `/me/accounts` وتلاقي الصفحة المربوطة
 *   • والـ ID ده **مش** الـ Page ID و**مش** الـ Facebook User ID —
 *     وتلاتتهم أرقام طويلة شبه بعض، فالغلط بيعدّي بسهولة
 *
 * ولو حطيت الـ Page ID بالغلط، Graph API بيرجّع كود 803 ("مش موجود")
 * أو رد فاضي — مش "ده Page ID مش Account ID". فبتفضل تدوّر في التوكن
 * والصلاحيات وانت المشكلة عندك في رقم.
 *
 * ده بيشيل الخطوة دي بالكامل: بياخد التوكن لوحده، ويطبعلك سطور `.env`
 * جاهزة للصق.
 *
 * ─── ⚠️ التوكن مبيتطبعش ─────────────────────────────────────────────────
 * كل URL بيعدّي على `redact()` قبل أي طباعة، ولو مرّرت التوكن كـ argv
 * السكربت بيطبع أول 6 حروف بس عشان تتأكد إنه قرا الصح.
 */

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

import {
  buildAccountsRequest,
  buildTokenDebugRequest,
  parseAccounts,
  parseTokenDebug,
  ALL_SCOPES,
  SCOPES,
  DEFAULT_VERSION,
} from "./api.js";
import { graphFetch, redact } from "./client.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV_PATH = join(HERE, "..", "..", "config", ".env");

const log = (...a) => console.log(...a);
const good = (m) => log(`  ✅ ${m}`);
const bad = (m) => log(`  🔴 ${m}`);
const warn = (m) => log(`  🟡 ${m}`);

function section(t) {
  log(`\n${"═".repeat(64)}\n  ${t}\n${"═".repeat(64)}`);
}

/**
 * قراية `.env` بسيطة — مش هنجيب مكتبة عشان ملف key=value.
 *
 * ⚠️ بيتجاهل السطور اللي بتبدأ بـ `#` **وبيشيل الكوتيشن لو موجود**.
 * ناس بتحط التوكن بين `"` والـ Graph API بيرفضه من غير رسالة مفهومة.
 */
function readEnvFile(path) {
  let raw;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return {};
  }
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

// ─── التوكن ──────────────────────────────────────────────────────────────

const fileEnv = readEnvFile(ENV_PATH);
const token =
  process.argv[2]?.trim() ||
  process.env.INSTAGRAM_ACCESS_TOKEN?.trim() ||
  fileEnv.INSTAGRAM_ACCESS_TOKEN?.trim() ||
  null;

const version =
  process.env.IG_API_VERSION?.trim() || fileEnv.IG_API_VERSION?.trim() || DEFAULT_VERSION;

section("اكتشاف الـ Instagram Business Account ID");

if (!token) {
  bad("مفيش توكن.");
  log("");
  log("  حطه في `config/.env`:");
  log("      INSTAGRAM_ACCESS_TOKEN=EAAxxxx...");
  log("");
  log("  أو مرّره مباشرة:");
  log("      node resolve-account.js EAAxxxx...");
  log("");
  log("  ─── إزاي تجيبه ──────────────────────────────────────────");
  log("  1. حوّل حساب انستجرام لـ Business/Creator من التطبيق");
  log("  2. اربطه بصفحة فيسبوك (Settings → Account → Linked accounts)");
  log("  3. developers.facebook.com → My Apps → Create App → نوع Business");
  log("  4. ضيف منتج «Instagram Graph API»");
  log("  5. Tools → Graph API Explorer → اختار الـ App بتاعك");
  log("  6. Add permissions — اطلب دول كلهم:");
  for (const s of ALL_SCOPES) log(`       · ${s}`);
  log("  7. Generate Access Token → وافق على الصلاحيات");
  log("  8. ⚠️ حوّله لطويل المدى — القصير بيموت في ساعة:");
  log("       Tools → Access Token Debugger → الصق التوكن → Extend");
  log("");
  process.exit(1);
}

good(`التوكن اتقرا (${token.slice(0, 6)}…${token.length} حرف)`);
log(`     الإصدار: ${version}`);

// ─── 1. صلاحية التوكن والصلاحيات ────────────────────────────────────────

section("1. التوكن والصلاحيات");

let dbg = null;
try {
  const { url } = buildTokenDebugRequest({ token, version });
  const body = await graphFetch(url);
  dbg = parseTokenDebug(body);
} catch (err) {
  bad(`${err.code}: ${err.message}`);
  if (err.hint) log(`     💡 ${err.hint}`);
  log("");
  log("  التوكن مش شغال أصلاً — مفيش فايدة نكمّل. اعمل واحد جديد.");
  process.exit(1);
}

/**
 * 🔴 الواجهة الغلط بتتفحص **قبل** أي حاجة تانية.
 *
 * التوكن ده ممكن يكون `valid: true` وصلاحياته كاملة — وبرضه مش هيشتغل
 * ولا مرة، لأنه لواجهة تانية على سيرفر تاني. لو فحصنا الصلاحيات الأول،
 * الرسالة هتبقى "ناقصك instagram_basic" وهو مش ناقصه حاجة.
 */
if (dbg.wrongApi) {
  bad(dbg.wrongApi.message);
  log("");
  log(`     الصلاحيات اللي على التوكن: ${dbg.wrongApi.scopes.join(", ")}`);
  log("");
  log(`     💡 ${dbg.wrongApi.hint}`);
  log("");
  process.exit(1);
}

if (!dbg.valid) {
  bad("التوكن مش صالح — غالباً انتهى أو اتلغى.");
  log("     اعمل واحد جديد من Graph API Explorer.");
  process.exit(1);
}
good("التوكن صالح · وعلى الواجهة الصح (Facebook Login)");

if (dbg.type) log(`     النوع: ${dbg.type}`);
if (dbg.neverExpires) {
  good("مبيخلصش (توكن دايم)");
} else if (dbg.daysLeft === null) {
  warn("مدة الصلاحية مش واضحة في الرد");
} else if (dbg.daysLeft < 7) {
  bad(`باقي ${dbg.daysLeft} يوم بس — ده توكن قصير المدى.`);
  log("     ⚠️ حوّله لطويل المدى: Tools → Access Token Debugger → Extend");
  log("        من غير كده هتعيد الإعداد كل شوية.");
} else {
  good(`باقي ${dbg.daysLeft} يوم`);
}

log("");
log("  الصلاحيات:");
const groups = [
  ["قراية (لازمة)", SCOPES.read, dbg.missing.read, true],
  ["إحصائيات", SCOPES.insights, dbg.missing.insights, true],
  ["نشر (سيشن 10)", SCOPES.publish, dbg.missing.publish, false],
];
let blocking = 0;
for (const [label, want, missing, required] of groups) {
  if (missing.length === 0) {
    good(`${label}: ${want.join(", ")}`);
  } else if (required) {
    blocking++;
    bad(`${label}: ناقص ${missing.join(", ")}`);
  } else {
    warn(`${label}: ناقص ${missing.join(", ")}`);
    log("       مش هيوقّف حاجة دلوقتي، بس النشر مش هيشتغل من غيرها.");
    log("       ⚠️ الصلاحيات بتتطلب وقت عمل التوكن — مش بتتضاف بعدين.");
    log("       يعني هتعيد الرحلة كلها. اطلبها دلوقتي وانت هناك.");
  }
}

// ─── 2. الصفحات والحسابات ────────────────────────────────────────────────

section("2. الصفحات المربوطة");

let pages = [];
try {
  const { url } = buildAccountsRequest({ token, version });
  const body = await graphFetch(url);
  pages = parseAccounts(body);
} catch (err) {
  bad(`${err.code}: ${err.message}`);
  if (err.hint) log(`     💡 ${err.hint}`);
  process.exit(1);
}

if (pages.length === 0) {
  bad("التوكن مش شايف أي صفحة فيسبوك.");
  log("");
  log("  الأسباب المحتملة:");
  log("   · التوكن مالوش صلاحية `pages_show_list`");
  log("   · حسابك مش أدمن على أي صفحة");
  log("   · اخترت «Opt in to selected pages» ومختارتش الصفحة الصح");
  process.exit(1);
}

good(`لقيت ${pages.length} صفحة`);
log("");
for (const p of pages) {
  if (p.linked) {
    log(`  ✅ ${p.pageName ?? "(بدون اسم)"}`);
    log(`       Page ID     : ${p.pageId}`);
    log(`       Account ID  : ${p.accountId}   ← ده اللي محتاجه`);
    log(`       انستجرام    : @${p.username ?? "?"}`);
  } else {
    log(`  ⚪ ${p.pageName ?? "(بدون اسم)"} — مفيش حساب انستجرام مربوط`);
    log(`       Page ID     : ${p.pageId}`);
  }
  log("");
}

const linked = pages.filter((p) => p.linked);

// ─── 3. النتيجة ──────────────────────────────────────────────────────────

section("3. النتيجة");

if (linked.length === 0) {
  bad("مفيش ولا صفحة مربوطة بحساب انستجرام Business.");
  log("");
  log("  ده أشهر سبب للفشل، ومش مشكلة توكن. الربط بيتعمل من **التطبيق**:");
  log("   1. انستجرام → Settings → Account type → Switch to Professional");
  log("   2. اختار Business (مش Creator — Creator صلاحياته أقل)");
  log("   3. Settings → Linked accounts → Facebook → اختار الصفحة");
  log("   4. ارجع شغّل السكربت ده تاني");
  log("");
  log("  ⚠️ الربط من إعدادات **الصفحة** على فيسبوك مش كفاية أحياناً.");
  log("     اعمله من تطبيق انستجرام نفسه.");
  process.exit(1);
}

if (linked.length > 1) {
  warn(`فيه ${linked.length} حسابات مربوطة — اختار اللي انت عايزه.`);
  log("     السكربت مش هيختار بدالك، وده مقصود: اختيار غلط هنا معناه");
  log("     إن كل سيشن جاية هتشتغل على الحساب الغلط في صمت.");
  log("");
}

for (const p of linked) {
  log(`  ┌─ @${p.username ?? "?"} ${linked.length > 1 ? `(${p.pageName})` : ""}`);
  log(`  │`);
  log(`  │  الصق دول في config/.env :`);
  log(`  │`);
  log(`  │      INSTAGRAM_ACCESS_TOKEN=${token.slice(0, 6)}…  ← اللي عندك أصلاً`);
  log(`  │      INSTAGRAM_ACCOUNT_ID=${p.accountId}`);
  log(`  │      IG_API_VERSION=${version}`);
  log(`  └─`);
  log("");
}

if (blocking > 0) {
  bad(`لسه فيه ${blocking} مجموعة صلاحيات ناقصة — شوف القسم 1 فوق.`);
} else {
  good("الصلاحيات المطلوبة كلها موجودة.");
}

log("");
log("  الخطوة الجاية:");
log("      npm run dogfood:instagram");
log("");
log("  ⚠️ ده أول نداء حقيقي في المشروع كله. متوقع يمسك حاجات —");
log("     خصوصاً **أسماء المقاييس**، اللي لسه مخمّنة من التوثيق.");
log("");
