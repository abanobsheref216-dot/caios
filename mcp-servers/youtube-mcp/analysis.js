/**
 * CAIOS — YouTube Analysis Engine
 *
 * ─── ليه الوحدة دي موجودة أصلاً ──────────────────────────────────────────
 * سيشن 05 خلّت Claude **يقرا** الفيديو. المشكلة اللي فضلت: فيديو ساعة =
 * 60 ألف حرف من كلام متصل من غير علامات ترقيم ولا عناوين. الـ AI بيقراه
 * كله عشان يجاوب على سؤال واحد.
 *
 * الوحدة دي بتحوّل النص الخام لـ **بنية**: فين المواضيع بتتغير، فين
 * المعلومة كثيفة، فين الأرقام والادعاءات، إيه المصطلحات المتكررة.
 * الـ AI بعد كده بيقرا الجزء اللي يهمه بس.
 *
 * ─── القاعدة اللي اتثبتت في سيشن 04 و 05 ─────────────────────────────────
 * **كل دالة هنا deterministic.** مفيش ولا AI call. نفس المدخل = نفس المخرج.
 * الـ server بيجهّز المادة منظّمة، والـ AI بيقرا ويقرر.
 *
 * وكل الدوال **pure** — بتاخد segments وبترجع object. مفيش I/O ولا شبكة،
 * عشان تتـtest كلها من غير إنترنت (نفس مبدأ الحقن في `transcript.js`).
 */

import { formatTimestamp, tokenize, normalizeArabic, STOPWORDS } from "@caios/shared";

// ─── Helpers ─────────────────────────────────────────────────────────────

/** مجموع الأوزان المشتركة بين خريطتي تكرار — بسط الـ cosine */
function dot(a, b) {
  let sum = 0;
  // بنلف على الأصغر — الأكبر بيتسأل بالـ get بس
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of small) {
    const other = large.get(k);
    if (other) sum += v * other;
  }
  return sum;
}

/** طول المتجه */
function norm(m) {
  let sum = 0;
  for (const v of m.values()) sum += v * v;
  return Math.sqrt(sum);
}

/**
 * تشابه cosine بين خريطتي تكرار.
 *
 * بنستخدم cosine مش عدد الكلمات المشتركة، لأن العد الخام بيحابي البلوكات
 * الطويلة: بلوك فيه 200 كلمة هيشارك كلمات أكتر مع أي حاجة، فيبان "متماسك"
 * وهو مش أكتر من كبير.
 */
function cosine(a, b) {
  const denom = norm(a) * norm(b);
  return denom === 0 ? 0 : dot(a, b) / denom;
}

/** مصفوفة tokens → خريطة تكرار */
function freq(tokens) {
  const m = new Map();
  for (const t of tokens) m.set(t, (m.get(t) || 0) + 1);
  return m;
}

/** ادمج خرايط تكرار */
function mergeFreq(maps) {
  const out = new Map();
  for (const m of maps) {
    for (const [k, v] of m) out.set(k, (out.get(k) || 0) + v);
  }
  return out;
}

/** قرّب لـ n خانة — عشان المخرجات تبقى ثابتة ومقروءة */
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// ─── 1. تقسيم المواضيع (TextTiling) ──────────────────────────────────────

/**
 * قسّم الـ transcript لمواضيع — للفيديوهات **اللي مالهاش chapters**.
 *
 * ─── المشكلة ───────────────────────────────────────────────────────────
 * `get_chapters` بترجع فاضية لأغلب الفيديوهات (صاحب الفيديو لازم يكتبها
 * بإيده). و `get_transcript_chunks` بتقسّم على **عدد الحروف** — وده تقسيم
 * أعمى بيقطع الموضوع في نصه.
 *
 * ─── الحل: TextTiling (Hearst 1997) ────────────────────────────────────
 * الفكرة: لما المتكلم يغيّر الموضوع، **المفردات بتتغير معاه**. فلو قارنّا
 * كل بلوك كلام باللي بعده، النقط اللي التشابه فيها بيقع فجأة = حدود مواضيع.
 *
 * الخطوات:
 *   1. قسّم لـ blocks متساوية بالـ tokens
 *   2. لكل حد بين بلوكين: احسب cosine بين نافذة قبله ونافذة بعده
 *   3. لكل قاع محلي: احسب **العمق** = (قمة الشمال - القاع) + (قمة اليمين - القاع)
 *   4. اقبل الحدود اللي عمقها فوق العتبة
 *
 * ─── ليه "العمق" مش "التشابه" ──────────────────────────────────────────
 * التشابه المطلق مالوش معنى لوحده — فيديو تقني كل بلوكاته متشابهة (نفس
 * المصطلحات)، وفيديو دردشة كلها مختلفة. **العمق نسبي** لجيرانه، فبيشتغل
 * على الاتنين.
 *
 * ─── العتبة الديناميكية ────────────────────────────────────────────────
 * `mean - k*sd` بدل رقم ثابت — نفس السبب: توزيع الأعماق بيختلف من فيديو
 * لفيديو. رقم ثابت كان هيدي 40 حد في فيديو ويدي صفر في التاني.
 *
 * @param {Array} segments  [{start, end, text}]
 * @returns {{topics: Array, boundaries: Array, blockCount: number, usedFallback: boolean}}
 */
export function detectTopics(segments, {
  blockTokens = 60,      // حجم البلوك بالـ tokens
  windowBlocks = 2,      // كام بلوك على كل جنب في النافذة
  sensitivity = 0.5,     // k في mean - k*sd — أكبر = حدود أقل
  minTopicSeconds = 45,  // أقصر موضوع مقبول
  maxTopics = 40,
} = {}) {
  const segs = (segments ?? []).filter((s) => s?.text?.trim());
  // 🐛 كان `< 2` وبيرجع فاضي — يعني فيديو من segment واحد كان بيرجع **صفر
  // مواضيع** بدل موضوع واحد، والـ AI بيشوف transcript موجود بمخرج تحليل
  // فاضي من غير أي تفسير. الاختبار مسكها (SESSION_06).
  if (!segs.length) {
    return { topics: [], boundaries: [], blockCount: 0, usedFallback: false };
  }

  // ── 1. بلوكات: بنجمع segments لحد ما نوصل blockTokens ──
  const blocks = [];
  let cur = { tokens: [], segs: [] };
  for (const s of segs) {
    cur.segs.push(s);
    cur.tokens.push(...tokenize(s.text));
    if (cur.tokens.length >= blockTokens) {
      blocks.push(cur);
      cur = { tokens: [], segs: [] };
    }
  }
  // الباقي بينضم للأخير بدل ما يبقى بلوك قزم بيشوّه التشابه
  if (cur.segs.length) {
    if (blocks.length) {
      blocks[blocks.length - 1].segs.push(...cur.segs);
      blocks[blocks.length - 1].tokens.push(...cur.tokens);
    } else {
      blocks.push(cur);
    }
  }

  const totalStart = segs[0].start;
  const totalEnd = segs[segs.length - 1].end ?? segs[segs.length - 1].start;

  // فيديو أقصر من إنه يتقسّم — موضوع واحد وخلاص
  if (blocks.length < windowBlocks * 2 + 1) {
    return {
      topics: [buildTopic(segs, totalStart, totalEnd)],
      boundaries: [],
      blockCount: blocks.length,
      usedFallback: true,
    };
  }

  const freqs = blocks.map((b) => freq(b.tokens));

  // ── 2. درجة التماسك عند كل حد بين بلوكين ──
  const gaps = [];
  for (let i = windowBlocks; i <= blocks.length - windowBlocks; i++) {
    const left = mergeFreq(freqs.slice(i - windowBlocks, i));
    const right = mergeFreq(freqs.slice(i, i + windowBlocks));
    gaps.push({ blockIndex: i, score: cosine(left, right) });
  }
  if (gaps.length < 3) {
    return {
      topics: [buildTopic(segs, totalStart, totalEnd)],
      boundaries: [],
      blockCount: blocks.length,
      usedFallback: true,
    };
  }

  // ── 3. العمق عند كل قاع محلي ──
  const depths = gaps.map((g, i) => {
    // امشي شمال طالما بيعلى — دي قمة الشمال
    let l = i;
    while (l > 0 && gaps[l - 1].score >= gaps[l].score) l--;
    let r = i;
    while (r < gaps.length - 1 && gaps[r + 1].score >= gaps[r].score) r++;
    const depth = gaps[l].score - g.score + (gaps[r].score - g.score);
    return { ...g, depth };
  });

  // ── 4. العتبة: mean - k*sd ──
  const mean = depths.reduce((a, d) => a + d.depth, 0) / depths.length;
  const sd = Math.sqrt(
    depths.reduce((a, d) => a + (d.depth - mean) ** 2, 0) / depths.length,
  );
  const threshold = mean + sensitivity * sd;

  const candidates = depths
    .filter((d) => d.depth > 0 && d.depth >= threshold)
    .sort((a, b) => b.depth - a.depth || a.blockIndex - b.blockIndex)
    .slice(0, maxTopics - 1)
    .sort((a, b) => a.blockIndex - b.blockIndex);

  // ── 5. حدود البلوكات → segments، مع فرض أقل مدة ──
  const boundaries = [];
  let lastStart = totalStart;
  for (const c of candidates) {
    const seg = blocks[c.blockIndex].segs[0];
    if (!seg) continue;
    // ⚠️ من غير الشرط ده بيطلع "مواضيع" مدتها 8 ثواني — نفس درس الـ
    // chapters في سيشن 05: القاعدة الرياضية لوحدها مش كفاية، لازم شرط
    // معنوي على المخرج.
    if (seg.start - lastStart < minTopicSeconds) continue;
    if (totalEnd - seg.start < minTopicSeconds) continue;
    boundaries.push({ start: seg.start, depth: round(c.depth, 3) });
    lastStart = seg.start;
  }

  // ── 6. اقطع الـ segments عند الحدود ──
  const cuts = [totalStart, ...boundaries.map((b) => b.start), Infinity];
  const topics = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const slice = segs.filter((s) => s.start >= cuts[i] && s.start < cuts[i + 1]);
    if (!slice.length) continue;
    topics.push(
      buildTopic(slice, cuts[i], Math.min(cuts[i + 1], totalEnd) || totalEnd),
    );
  }

  return { topics, boundaries, blockCount: blocks.length, usedFallback: false };
}

/** موضوع واحد + عنوان مقترح من أكتر مصطلحاته تمييزاً */
function buildTopic(segs, start, end) {
  const text = segs.map((s) => s.text).join(" ");
  const tokens = tokenize(text);
  const counts = freq(tokens);
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([w]) => w);

  return {
    start,
    end,
    timestamp: formatTimestamp(start),
    duration: Math.max(0, Math.round(end - start)),
    keywords: top,
    // مش "عنوان" — دي كلمات مفتاحية متجمعة. التسمية الحقيقية شغل الـ AI.
    label: top.slice(0, 3).join(" · ") || "—",
    wordCount: text.split(/\s+/).filter(Boolean).length,
    text,
  };
}

// ─── 2. المصطلحات المركّبة (n-grams) ─────────────────────────────────────

/**
 * استخرج العبارات المتكررة — مش الكلمات المفردة.
 *
 * ليه ده أهم من `extractKeywords`: في فيديو عن "machine learning"، عدّ
 * الكلمات بيدي `learning` و `machine` منفصلين — وده بيضيّع إن دول مصطلح
 * واحد. العبارة أدق كـ tag وكـ مؤشر على الموضوع.
 *
 * **العبارة مبتعديش على stopword.** "the model is" مش عبارة — الوقفة
 * بتقطع الـ n-gram. ده اللي بيمنع خرج زي "of the" و "في ال".
 */
export function extractPhrases(text, { minN = 2, maxN = 3, limit = 20, minCount = 2 } = {}) {
  // بنمشي على الكلمات كلها ونعلّم الـ stopwords كـ فواصل
  const words = normalizeArabic(String(text ?? "").toLowerCase())
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

  const counts = new Map();
  for (let n = minN; n <= maxN; n++) {
    for (let i = 0; i + n <= words.length; i++) {
      const gram = words.slice(i, i + n);
      // ترفض لو أي كلمة stopword أو قصيرة — بدل ما نقطع، بنتخطى
      if (gram.some((w) => STOPWORDS.has(w) || w.length < 3)) continue;
      const key = gram.join(" ");
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  // ── إزالة العبارات المبتلعة ──
  // "machine learning model" لو ظهرت 5 مرات، فـ "machine learning" هتظهر
  // 5 مرات على الأقل. من غير الفلترة دي المخرج بيبقى نفس العبارة بتلات
  // أطوال — ضوضاء مش معلومة.
  const entries = [...counts.entries()].filter(([, c]) => c >= minCount);
  const byLength = entries.slice().sort((a, b) => b[0].length - a[0].length);
  const kept = [];
  for (const [phrase, count] of byLength) {
    const swallowed = kept.some(
      ([longer, longerCount]) =>
        longer.includes(phrase) && count <= longerCount,
    );
    if (!swallowed) kept.push([phrase, count]);
  }

  return kept
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([phrase, count]) => ({ phrase, count, words: phrase.split(" ").length }));
}

// ─── 3. الإيقاع والكثافة ─────────────────────────────────────────────────

/**
 * إيقاع الكلام على مدار الفيديو + فجوات الصمت.
 *
 * الفايدة العملية: **فين المعلومة**. الأجزاء اللي الكلام فيها سريع وكثيف
 * غالباً شرح، والفجوات غالباً انتقالات أو عرض شاشة. ده بيدي الـ AI
 * (والمستخدم) خريطة يقرر منها يبدأ منين.
 */
export function analyzePacing(segments, { bucketSeconds = 60, silenceGap = 3 } = {}) {
  const segs = (segments ?? []).filter((s) => s?.text?.trim());
  if (!segs.length) {
    return { buckets: [], silences: [], wordsPerMinute: 0, speakingRatio: 0, densest: null, quietest: null };
  }

  const start = segs[0].start;
  const end = segs[segs.length - 1].end ?? segs[segs.length - 1].start;
  const span = Math.max(1, end - start);

  // ── buckets ──
  const bucketCount = Math.max(1, Math.ceil(span / bucketSeconds));
  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    index: i,
    start: start + i * bucketSeconds,
    timestamp: formatTimestamp(start + i * bucketSeconds),
    words: 0,
  }));

  let totalWords = 0;
  let speakingTime = 0;
  for (const s of segs) {
    const w = s.text.split(/\s+/).filter(Boolean).length;
    totalWords += w;
    speakingTime += Math.max(0, (s.end ?? s.start) - s.start);
    const i = Math.min(bucketCount - 1, Math.floor((s.start - start) / bucketSeconds));
    buckets[i].words += w;
  }

  for (const b of buckets) {
    // آخر bucket ممكن يكون ناقص — بنقسم على مدته الحقيقية مش على الكاملة
    const bEnd = Math.min(b.start + bucketSeconds, end);
    const dur = Math.max(1, bEnd - b.start);
    b.wpm = Math.round((b.words / dur) * 60);
  }

  // ── فجوات الصمت ──
  const silences = [];
  for (let i = 1; i < segs.length; i++) {
    const prevEnd = segs[i - 1].end ?? segs[i - 1].start;
    const gap = segs[i].start - prevEnd;
    if (gap >= silenceGap) {
      silences.push({
        start: prevEnd,
        timestamp: formatTimestamp(prevEnd),
        seconds: round(gap, 1),
      });
    }
  }

  const sorted = buckets.slice().sort((a, b) => b.wpm - a.wpm || a.index - b.index);

  return {
    buckets,
    silences: silences.sort((a, b) => b.seconds - a.seconds).slice(0, 15),
    wordsPerMinute: Math.round((totalWords / span) * 60),
    speakingRatio: round(Math.min(1, speakingTime / span), 2),
    densest: sorted[0] ?? null,
    quietest: sorted[sorted.length - 1] ?? null,
    totalWords,
  };
}

// ─── 4. الجمل عالية القيمة ───────────────────────────────────────────────

/** كلمات بتبدأ سؤال — عربي وإنجليزي */
const QUESTION_STARTERS = [
  "what", "why", "how", "when", "where", "who", "which", "can", "should", "does", "is",
  "ايه", "إيه", "ليه", "ازاي", "إزاي", "امتى", "إمتى", "فين", "مين", "هل", "ليش", "كيف", "ماذا", "لماذا",
];

/** إشارات إن اللي جاي مهم — المتكلم بيعلّم بنفسه */
const EMPHASIS_MARKERS = [
  "the key", "the point", "the most important", "remember", "the trick", "the problem is",
  "in other words", "the bottom line", "note that", "keep in mind",
  "المهم", "الأهم", "الاهم", "خلي بالك", "خليك فاكر", "النقطة", "الخلاصة", "يعني ببساطة",
  "الفكرة", "المشكلة", "الحل", "لازم تعرف", "الترك", "السر",
];

/**
 * استخرج الجمل اللي غالباً فيها اللب: أسئلة، أرقام، وتعليم المتكلم.
 *
 * ─── ليه دول بالذات ────────────────────────────────────────────────────
 * التلاتة دول **إشارات موضوعية** موجودة في النص نفسه، مش تخمين:
 * - **سؤال** = المتكلم بيأطّر مشكلة، واللي بعده الإجابة
 * - **رقم** = ادعاء قابل للتحقق (وده اللي بيتغلط فيه التلخيص غالباً)
 * - **تعليم** = المتكلم قال بصوته "ده المهم"
 *
 * الـ AI بيقرا دي الأول ويقرر يفتح فين — بدل ما يقرا الـ 60 ألف حرف.
 */
export function extractHighlights(segments, { limit = 40, contextChars = 220 } = {}) {
  const segs = (segments ?? []).filter((s) => s?.text?.trim());
  const questions = [];
  const claims = [];
  const emphasis = [];

  for (const s of segs) {
    const raw = s.text.trim();
    const low = raw.toLowerCase();
    const snippet = raw.length > contextChars ? raw.slice(0, contextChars) + "…" : raw;
    const at = { start: s.start, timestamp: formatTimestamp(s.start), text: snippet };

    // سؤال: علامة استفهام صريحة، أو بداية استفهامية
    // (الترجمة التلقائية **مبتحطش علامات ترقيم** — فالبداية هي المؤشر
    //  الوحيد في أغلب الفيديوهات. ده مش تحسين، ده الحالة الشائعة.)
    const firstWord = normalizeArabic(low).split(/[^\p{L}]+/u).filter(Boolean)[0];
    if (/[?؟]/.test(raw) || (firstWord && QUESTION_STARTERS.some((q) => normalizeArabic(q) === firstWord))) {
      questions.push(at);
    }

    // ادعاء رقمي: نسبة، أو عدد كبير، أو سنة، أو رقم + وحدة
    if (/\d+\s*(%|بالمية|في المية)|\b\d{4}\b|\b\d[\d,.]{2,}\b|\d+\s*(x|مرة|ضعف|times|million|billion|ألف|مليون|مليار)/i.test(raw)) {
      claims.push(at);
    }

    if (EMPHASIS_MARKERS.some((m) => low.includes(m) || raw.includes(m))) {
      emphasis.push(at);
    }
  }

  const cap = (arr) => arr.slice(0, limit);
  return {
    questions: cap(questions),
    claims: cap(claims),
    emphasis: cap(emphasis),
    counts: {
      questions: questions.length,
      claims: claims.length,
      emphasis: emphasis.length,
    },
  };
}

// ─── 5. مقارنة فيديوهين ──────────────────────────────────────────────────

/**
 * قارن transcript فيديوهين: المشترك، والمتفرد لكل واحد.
 *
 * الاستخدام: "الفيديوهين دول بيقولوا نفس الحاجة؟" أو "إيه اللي في التاني
 * ومش في الأول؟" — سؤال بيتكرر كتير في البحث، وإجابته كانت بتتطلب قراية
 * الاتنين كاملين.
 *
 * بنقارن بالـ **عبارات** مش الكلمات — نفس سبب `extractPhrases`.
 */
export function compareTranscripts(a, b, { limit = 15 } = {}) {
  const pa = extractPhrases(a?.text ?? "", { limit: 200, minCount: 2 });
  const pb = extractPhrases(b?.text ?? "", { limit: 200, minCount: 2 });

  const ma = new Map(pa.map((p) => [p.phrase, p.count]));
  const mb = new Map(pb.map((p) => [p.phrase, p.count]));

  const shared = [];
  for (const [phrase, ca] of ma) {
    const cb = mb.get(phrase);
    if (cb) shared.push({ phrase, a: ca, b: cb, total: ca + cb });
  }

  const onlyA = pa.filter((p) => !mb.has(p.phrase));
  const onlyB = pb.filter((p) => !ma.has(p.phrase));

  // Jaccard على مجموعة العبارات — رقم واحد بيلخّص التداخل
  const union = new Set([...ma.keys(), ...mb.keys()]);
  const overlap = union.size === 0 ? 0 : round(shared.length / union.size, 3);

  const by = (k) => (x, y) => y[k] - x[k] || x.phrase.localeCompare(y.phrase);

  return {
    overlap,
    shared: shared.sort(by("total")).slice(0, limit),
    onlyA: onlyA.sort(by("count")).slice(0, limit),
    onlyB: onlyB.sort(by("count")).slice(0, limit),
    counts: { a: pa.length, b: pb.length, shared: shared.length },
  };
}
