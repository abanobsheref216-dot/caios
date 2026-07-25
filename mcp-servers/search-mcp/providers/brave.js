/**
 * Provider: Brave Search API
 *
 * ليه ده أحسن ترقية من Google CSE لأبانوب:
 *   - مفتاح **واحد** (جوجل عايز API key + CSE ID + project + تفعيل API)
 *   - 2000 بحث/شهر مجاناً
 *   - عنده endpoint أخبار حقيقي
 *   - JSON بعقد موثّق — مش HTML بيتغيّر
 *
 * التسجيل: https://api.search.brave.com/app/keys
 */

import { decodeEntities } from "@caios/shared";
import { makeResult } from "./result.js"; // مش من index.js — بيعمل دورة

/**
 * 🐛 اكتشفتها dogfood.js أول نداء حقيقي لـ Brave (2026-07-25) — الـ fixture
 * الاصطناعي كان نضيف فمخفّاها سنة كاملة (نفس درس decodeEntities فوق).
 *
 * Brave بيرجّع `title`/`description` فيهم `<strong>` حوالين الكلمات
 * المتطابقة مع البحث، وHTML entities زي `&#39;`. لو سبناهم زي ما هم،
 * الـ AI بيشوف `<strong>Model</strong>` في النص بدل "Model" نضيفة.
 * نفس المشكلة بالظبط اللي DuckDuckGo provider اتصلحت له (`toText` هناك) —
 * أي provider بيرجّع نص "معروض" (مش JSON نضيف) لازم يعدّي على نفس المصفاة.
 */
function toText(raw) {
  return decodeEntities(String(raw ?? "").replace(/<[^>]*>/g, "")).trim();
}

export const id = "brave";
export const name = "Brave Search API";
export const requiredEnv = ["BRAVE_API_KEY"];
export const confidence = "documented"; // JSON بعقد رسمي

export function isConfigured(env = process.env) {
  return Boolean(env.BRAVE_API_KEY);
}

/** الحد الأقصى عند Brave هو 20 لكل نداء */
const MAX_COUNT = 20;

export function buildRequest(query, opts = {}) {
  const env = opts.env ?? process.env;
  const kind = opts.kind === "news" ? "news" : "web";

  const params = new URLSearchParams({
    q: String(query ?? "").trim(),
    count: String(Math.min(opts.limit ?? 10, MAX_COUNT)),
  });

  // Brave بيستخدم حروف مختلفة عن DuckDuckGo لنفس المعنى — الترجمة هنا
  // مش في الـ tool، عشان الـ tool يفضل شايف مفردات واحدة.
  const FRESHNESS = { d: "pd", w: "pw", m: "pm", y: "py" };
  if (opts.freshness && FRESHNESS[opts.freshness]) {
    params.set("freshness", FRESHNESS[opts.freshness]);
  }
  if (opts.region) params.set("country", String(opts.region).slice(0, 2).toUpperCase());
  params.set("safesearch", opts.safe === false ? "off" : "moderate");

  return {
    url: `https://api.search.brave.com/res/v1/${kind}/search?${params}`,
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip",
      "X-Subscription-Token": env.BRAVE_API_KEY,
    },
  };
}

/**
 * الـ response بيلفّ النتايج في مكانين مختلفين حسب النوع:
 *   web  → { web: { results: [...] } }
 *   news → { results: [...] }
 *
 * الفرق ده مش واضح من الاسم — ولو افترضنا واحد منهم، النوع التاني
 * بيرجّع صفر نتايج بالسكوت.
 */
export function parse(body, { limit = 10, kind = "web" } = {}) {
  const data = typeof body === "string" ? JSON.parse(body) : body;

  // ✅ الخطأ بيرجع 200 أحياناً مع body فيه error — نتحقق قبل ما ندوّر على نتايج
  if (data?.error || data?.message === "Unauthorized") {
    throw new Error(
      `Brave رفض الطلب: ${data.error?.detail ?? data.error ?? data.message}. ` +
        `اتأكد إن BRAVE_API_KEY صح ولسه شغال.`,
    );
  }

  const raw = kind === "news" ? (data?.results ?? []) : (data?.web?.results ?? []);

  return raw.slice(0, limit).map((r, i) =>
    makeResult({
      title: toText(r.title),
      url: r.url,
      /**
       * 🐛 `||` مش `??` — مقصودة.
       *
       * Brave مبيشيلش `description` لما ميلاقيش وصف، بيبعته **نص فاضي**.
       * و `??` بيرجع للبديل على null/undefined بس — النص الفاضي عنده قيمة
       * صالحة. فالنتيجة كانت بتطلع بـ snippet فاضي رغم إن `extra_snippets`
       * فيها وصف كويس.
       *
       * الاختبار مسكها. الفخ ده بيتكرر في أي API بيرجّع "" بدل ما يشيل
       * الحقل — راجع كل `??` بعد حقل نصي جاي من الشبكة.
       */
      snippet: toText(r.description || r.extra_snippets?.[0] || ""),
      // page_age صيغة ISO كاملة — بناخد التاريخ بس عشان يطابق باقي الـ providers
      date: r.page_age ? String(r.page_age).slice(0, 10) : (r.age ?? null),
      source: r.profile?.name ?? r.meta_url?.hostname ?? null,
      provider: id,
      rank: i + 1,
    }),
  );
}

export const news = { supported: true };
