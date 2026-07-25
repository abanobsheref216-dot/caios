/**
 * CAIOS — طبقة الـ providers
 *
 * ─── قرار التصميم الأساسي في السيشن دي ───────────────────────────────────
 * كل provider **مش بيعمل fetch**. بيعرّف حاجتين بس:
 *
 *   buildRequest(query, opts) → { url, headers }
 *   parse(body, opts)         → SearchResult[]
 *
 * الـ fetch نفسه عايش في مكان واحد (`search.js`). ليه الفصل ده؟
 *
 * 1. **الـ parsing يبقى قابل للاختبار من غير شبكة.** ده مش رفاهية هنا —
 *    الـ sandbox محجوب عن جوجل و DuckDuckGo و Brave (متأكدين، `curl` = 000
 *    للأربعة). لو الـ fetch كان جوا الـ provider، الاختبارات كانت هتحتاج
 *    mock للـ `fetch` العالمي، والـ mock ده بيختبر الـ mock مش الـ parser.
 *
 * 2. **إضافة provider جديد = ملف واحد.** مفيش تعديل في الـ tools ولا الـ server.
 *
 * 3. **الـ fixture بيتحفظ خام.** `capture-fixtures.js` بينزّل الـ body زي ما هو
 *    من ويندوز ويحطه في `test/fixtures/`. نفس الـ body اللي الـ parser بيشوفه
 *    في الإنتاج بالظبط.
 *
 * ─── ⚠️ الحالة الحقيقية للـ fixtures دلوقتي ──────────────────────────────
 * fixtures الـ Brave و Google **مبنية على شكل الـ response الموثّق رسمياً** —
 * الشكل ده مستقر وموثّق، فالثقة فيه معقولة.
 *
 * fixture الـ DuckDuckGo **مش كده**: مفيش عقد رسمي، والـ markup بيتغيّر
 * من غير إعلان. الـ fixture الحالي مكتوب من الذاكرة و**متحققش من صفحة
 * حقيقية** — الـ sandbox محجوب. ده بالظبط الفخ اللي درس سيشن 06 حذّر منه
 * ("الـ fixture لازم يشبه المدخل الحقيقي، مش اللي بيخلي الاختبار يعدّي").
 *
 * مش بنتظاهر إننا حلّينا ده. بنعمل حاجتين بدل ما نتظاهر:
 *   - `capture-fixtures.js` بيجيب الصفحة الحقيقية من ويندوز ويستبدل الـ fixture
 *   - الـ parser بيرجّع `confidence: "unverified"` للـ DDG لحد ما ده يحصل
 */

import * as duckduckgo from "./duckduckgo.js";
import * as brave from "./brave.js";
import * as googleCse from "./google-cse.js";

/**
 * الأدوات الخالصة عايشة في `result.js` وبنعيد تصديرها هنا للراحة.
 *
 * ⚠️ **متـimportش منها من جوا provider.** كل provider بيـimport من
 * `./result.js` مباشرة — لأن الاستيراد من هنا بيعمل دورة (`index` بيحمّل
 * الـ provider، والـ provider بيستنى `index` يخلّص). ESM بيمرّرها بس
 * القيمة بتبقى `undefined` لو ترتيب التحميل اتغيّر.
 */
export { canonicalUrl, hostOf, makeResult } from "./result.js";

export const PROVIDERS = { duckduckgo, brave, "google-cse": googleCse };

/** ترتيب التفضيل لما المستخدم ميحددش provider */
const PREFERENCE = ["google-cse", "brave", "duckduckgo"];

/**
 * اختار الـ provider المناسب.
 *
 * القاعدة: **اللي عنده مفتاح بيكسب**، وآخر واحد في القايمة (DuckDuckGo)
 * مبيحتاجش مفتاح فبيبقى دايماً موجود كـ fallback. يعني الـ server
 * **بيشتغل من أول لحظة من غير أي setup** — وأول ما أبانوب يحط مفتاح
 * في `.env` بيترقّى لوحده من غير تعديل كود.
 *
 * @param {object} env - عادةً process.env
 * @param {string} [requested] - provider محدد بالاسم (بيرمي لو مش متظبط)
 */
export function resolveProvider(env = process.env, requested) {
  if (requested) {
    const p = PROVIDERS[requested];
    if (!p) {
      throw new Error(
        `provider مش معروف: "${requested}". المتاح: ${Object.keys(PROVIDERS).join(", ")}`,
      );
    }
    if (!p.isConfigured(env)) {
      throw new Error(`provider "${requested}" محتاج: ${p.requiredEnv.join(" و ")}`);
    }
    return p;
  }

  for (const id of PREFERENCE) {
    if (PROVIDERS[id].isConfigured(env)) return PROVIDERS[id];
  }
  // مستحيل نوصل هنا — DuckDuckGo مبيحتاجش مفاتيح — بس لو حد شال الـ provider
  throw new Error("مفيش أي provider متاح");
}

/** كل الـ providers وحالتها — للعرض على الـ AI */
export function providerStatus(env = process.env) {
  return Object.entries(PROVIDERS).map(([id, p]) => ({
    id,
    name: p.name,
    configured: p.isConfigured(env),
    requires: p.requiredEnv,
    confidence: p.confidence,
  }));
}

