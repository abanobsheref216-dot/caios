/**
 * CAIOS — تنسيق البحث
 *
 * المكان الوحيد اللي بيعمل `fetch` في الـ server ده. كل الـ providers
 * بيدّوا request وبيفكّوا response، والتنفيذ هنا. (السبب في `providers/index.js`.)
 *
 * المسؤوليات: timeout، إعادة المحاولة، الـ cache، إزالة التكرار، الدمج.
 */

/**
 * من `result.js` مش `providers/index.js`.
 *
 * الفرق مش تجميلي: `providers/index.js` بيـimport كل الـ providers ومعاهم
 * `@caios/shared`. الملف ده محتاج دالة نصية واحدة بس — والاستيراد من الـ
 * index كان بيورّثه كل شجرة اعتماديات الـ providers، ويخلي اختبار منطق
 * الـ dedupe مستحيل في أي بيئة الـ shared مش مربوط فيها.
 */
import { canonicalUrl } from "./providers/result.js";

// ─── Cache ───────────────────────────────────────────────────────────────

/**
 * cache في الذاكرة بـ TTL.
 *
 * ليه ده مش رفاهية: Google CSE حده **100 بحث في اليوم**. الـ AI بطبعه
 * بيعيد نفس البحث وهو بيحاول يظبط سؤاله — تلات محاولات على نفس الكلمة
 * = 3% من اليوم راحت. الـ cache بيخلي التكرار مجاني.
 *
 * نفس النمط بتاع `search_vault` في سيشن 03: Map + TTL، من غير مكتبة.
 */
class TTLCache {
  constructor({ ttlMs = 10 * 60 * 1000, max = 100 } = {}) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.map = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > this.ttlMs) {
      this.map.delete(key);
      return null;
    }
    // بنعيد الإدخال عشان الترتيب في الـ Map يبقى LRU حقيقي
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key, value) {
    if (this.map.size >= this.max) {
      // أقدم مفتاح = أول مفتاح، لأن Map بيحافظ على ترتيب الإدخال
      this.map.delete(this.map.keys().next().value);
    }
    this.map.set(key, { at: Date.now(), value });
  }

  clear() {
    this.map.clear();
  }
}

export const cache = new TTLCache();

// ─── الجلب ───────────────────────────────────────────────────────────────

export class SearchError extends Error {
  /**
   * `retryable` صريح — مش مستنتج من الـ code.
   *
   * 🐛 أول نسخة كانت بتستنتجه: `if (err.code !== "HTTP_ERROR") throw err`.
   * والمنطق ده **مقلوب** — `HTTP_ERROR` هو بالظبط كود الأخطاء اللي
   * **مش** المفروض تتعاد (404، 400). فكانت بتقع في الـ catch وتتعاد 3 مرات.
   *
   * الاختبار مسكها: 404 المفروض محاولة واحدة، حصل 3. يعني كل بحث بـ URL
   * غلط كان بياخد 3 أضعاف الوقت و3 أضعاف الحصة عند جوجل.
   *
   * الدرس: **متستنتجش قرار تحكّم من قيمة موجودة لغرض تاني.** الـ code
   * موجود للرسالة، وتحميله معنى إضافي خلّى المعنيين يتعارضوا في صمت.
   */
  constructor(message, { code = "SEARCH_FAILED", hint = "", status, retryable = false } = {}) {
    super(message);
    this.name = "SearchError";
    this.code = code;
    this.hint = hint;
    this.status = status;
    this.retryable = retryable;
  }
}

/**
 * fetch بـ timeout وإعادة محاولة.
 *
 * ليه الـ timeout إجباري: `fetch` من غير `AbortController` **بيستنى للأبد**.
 * والـ MCP server بيشتغل جوا Claude Desktop — request معلّق معناه الـ tool
 * مش بيرجّع خالص والمستخدم قاعد يبصلها. 15 ثانية كافية لأي محرك بحث.
 *
 * إعادة المحاولة على 429/5xx بس — 4xx التانية بتتصلح بتغيير الطلب مش بتكراره.
 */
async function fetchWithRetry(url, { headers, timeoutMs = 15000, retries = 2, fetchImpl } = {}) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  let lastErr;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await doFetch(url, { headers, signal: controller.signal, redirect: "follow" });
      const body = await res.text();

      if (res.ok) return body;

      // 429 و 5xx بيتصلحوا بالانتظار. باقي الـ 4xx بتتصلح بتغيير الطلب —
      // وتكرارها بيضيّع وقت وحصة من غير أي فايدة.
      const retryable = res.status === 429 || res.status >= 500;

      const httpError = new SearchError(`الطلب فشل (HTTP ${res.status})`, {
        code: res.status === 429 ? "RATE_LIMITED" : "HTTP_ERROR",
        status: res.status,
        retryable,
        hint:
          res.status === 429
            ? "تجاوزت الحد المسموح. استنى شوية أو استخدم provider تاني."
            : res.status === 401 || res.status === 403
              ? "المفتاح غلط أو مالوش صلاحية. راجع config/.env"
              : body.slice(0, 200),
      });

      if (!retryable) throw httpError; // خلاص — مفيش فايدة من إعادة المحاولة
      lastErr = httpError;
    } catch (err) {
      // القرار من `retryable` الصريح — مش مستنتج من الـ code (شوف SearchError)
      if (err instanceof SearchError && !err.retryable) throw err;

      if (err?.name === "AbortError") {
        lastErr = new SearchError(`الطلب خد أكتر من ${timeoutMs / 1000} ثانية`, {
          code: "TIMEOUT",
          retryable: false,
          hint: "الشبكة بطيئة أو المحرك مش راد. جرّب تاني.",
        });
        throw lastErr; // الـ timeout معناه المحرك مش راد — التكرار هيضاعف الانتظار
      }
      lastErr = err;
      if (attempt === retries) throw lastErr;
    } finally {
      clearTimeout(timer);
    }

    // backoff أُسّي — 400ms ثم 800ms. مش عشوائي، بس كفاية لموجة 429 قصيرة
    await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
  }

  throw lastErr;
}

// ─── إزالة التكرار والدمج ────────────────────────────────────────────────

/**
 * شيل النتايج المكررة بالـ URL المُوحَّد.
 *
 * لما نتيجة تتكرر عبر أكتر من provider، ده **إشارة مش إزعاج**: صفحة لاقاها
 * جوجل و Brave الاتنين أرجح إنها ذات صلة من صفحة لاقاها واحد بس. فبنسيب
 * أول نسخة وبنسجّل مين تاني لاقاها في `alsoFrom`، والـ AI يقدر يستخدم ده.
 *
 * بنسيب النسخة الأولى (أعلى ترتيب) وبنكمّل حقولها الناقصة من النسخ التانية —
 * ساعات provider بيدي snippet أحسن وprovider تاني بيدي تاريخ.
 */
export function dedupe(results) {
  const seen = new Map();

  for (const r of results) {
    const key = canonicalUrl(r.url);
    if (!key) continue;

    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, { ...r, alsoFrom: [] });
      continue;
    }

    if (r.provider !== prev.provider && !prev.alsoFrom.includes(r.provider)) {
      prev.alsoFrom.push(r.provider);
    }
    // كمّل الناقص بدل ما ترمي النسخة التانية
    if (!prev.snippet && r.snippet) prev.snippet = r.snippet;
    if (!prev.date && r.date) prev.date = r.date;
    if (!prev.source && r.source) prev.source = r.source;
  }

  return [...seen.values()];
}

/**
 * دمج نتايج أكتر من provider بـ Reciprocal Rank Fusion.
 *
 * الطريقة الساذجة (نلزق القوايم ورا بعض) بتخلي كل نتايج أول provider
 * فوق نتايج التاني — حتى لو النتيجة رقم 1 عند التاني أحسن من رقم 9
 * عند الأول. RRF بيحل ده: score = Σ 1/(k + rank).
 *
 * k=60 هو الرقم المعتاد في أدبيات information retrieval — بيقلّل تأثير
 * الفرق بين المركز 1 و 2 عشان مبالغة provider واحد متسيطرش.
 *
 * ⚠️ ده deterministic تماماً — نفس المدخلات تدي نفس الترتيب. نفس قاعدة
 * `suggest_links` في سيشن 04: مفيش AI جوا الـ server.
 */
export function fuseRanks(lists, { k = 60 } = {}) {
  const scores = new Map();

  for (const list of lists) {
    for (const r of list) {
      const key = canonicalUrl(r.url);
      if (!key) continue;
      const entry = scores.get(key) ?? { result: { ...r, alsoFrom: [] }, score: 0 };
      entry.score += 1 / (k + (r.rank ?? 1));
      if (
        entry.result.provider !== r.provider &&
        !entry.result.alsoFrom.includes(r.provider)
      ) {
        entry.result.alsoFrom.push(r.provider);
      }
      if (!entry.result.snippet && r.snippet) entry.result.snippet = r.snippet;
      if (!entry.result.date && r.date) entry.result.date = r.date;
      scores.set(key, entry);
    }
  }

  return [...scores.values()]
    // فاصل التعادل بالـ URL — عشان الترتيب يفضل ثابت بين التشغيلات
    .sort((a, b) => b.score - a.score || a.result.url.localeCompare(b.result.url))
    .map((e, i) => ({ ...e.result, rank: i + 1, fusionScore: Number(e.score.toFixed(6)) }));
}

// ─── الواجهة الرئيسية ────────────────────────────────────────────────────

/**
 * نفّذ بحث على provider واحد.
 *
 * @param {object} provider - module من providers/
 * @param {string} query
 * @param {object} opts - { limit, freshness, region, safe, kind, env, fetchImpl, noCache }
 */
export async function runSearch(provider, query, opts = {}) {
  const q = String(query ?? "").trim();
  if (!q) throw new SearchError("الـ query فاضي", { code: "EMPTY_QUERY" });

  const kind = opts.kind === "news" ? "news" : "web";
  const cacheKey = JSON.stringify([
    provider.id, q, kind, opts.limit ?? 10, opts.freshness ?? "", opts.region ?? "", opts.safe,
  ]);

  if (!opts.noCache) {
    const hit = cache.get(cacheKey);
    if (hit) return { ...hit, cached: true };
  }

  const { url, headers } = provider.buildRequest(q, { ...opts, kind });
  const body = await fetchWithRetry(url, {
    headers,
    timeoutMs: opts.timeoutMs,
    fetchImpl: opts.fetchImpl,
  });

  const results = provider.parse(body, { limit: opts.limit ?? 10, kind });

  const payload = {
    query: q,
    kind,
    provider: provider.id,
    providerName: provider.name,
    confidence: provider.confidence,
    results: dedupe(results),
    // لو الـ provider مبيدعمش أخبار حقيقية، الملاحظة بتوصل للـ AI مع النتايج
    note: kind === "news" && !provider.news?.supported ? provider.news?.fallbackNote : null,
    cached: false,
  };

  if (!opts.noCache) cache.set(cacheKey, payload);
  return payload;
}

/**
 * نفّذ نفس البحث على أكتر من provider ودمّج.
 *
 * بالتوازي — النداءات مستقلة، والانتظار المتسلسل بيضاعف الوقت.
 * `allSettled` مش `all`: فشل provider واحد **مش** سبب لضياع نتايج التاني.
 */
export async function runMultiSearch(providers, query, opts = {}) {
  const settled = await Promise.allSettled(
    providers.map((p) => runSearch(p, query, opts)),
  );

  const ok = [];
  const errors = [];

  settled.forEach((s, i) => {
    if (s.status === "fulfilled") ok.push(s.value);
    else errors.push({ provider: providers[i].id, message: s.reason?.message ?? String(s.reason) });
  });

  if (!ok.length) {
    throw new SearchError(
      `كل الـ providers فشلوا:\n${errors.map((e) => `- ${e.provider}: ${e.message}`).join("\n")}`,
      { code: "ALL_PROVIDERS_FAILED" },
    );
  }

  return {
    query: String(query).trim(),
    kind: opts.kind === "news" ? "news" : "web",
    providers: ok.map((r) => r.provider),
    results: fuseRanks(ok.map((r) => r.results)).slice(0, opts.limit ?? 10),
    errors,
    cached: ok.every((r) => r.cached),
  };
}
