/**
 * CAIOS shared — أدوات نصية
 *
 * كل الدوال هنا **deterministic**: نفس المدخل بيدي نفس المخرج، من غير أي
 * AI call. القاعدة اتحطت في SESSION_04 — الـ tool جوا MCP server لازم يبقى
 * سريع وقابل للاختبار، والـ AI هو اللي بيقرا المخرجات ويقرر.
 */

/** ثواني → HH:MM:SS أو MM:SS */
export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** HH:MM:SS أو MM:SS → ثواني */
export function parseTimestamp(str) {
  const parts = String(str).trim().split(":").map(Number);
  if (parts.some(Number.isNaN)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/**
 * فك الـ HTML entities.
 *
 * الـ timedtext بتاع يوتيوب بيرجّع XML فيه entities **مضاعفة**:
 * `&amp;#39;` يعني `'`. فلازم فكّين مش واحد — وده بالظبط سبب ظهور
 * `&#39;` في نصوص كتير من المكتبات الجاهزة.
 */
export function decodeEntities(str, { rounds = 2 } = {}) {
  /**
   * ⚠️ الجدول ده كبر في سيشن 08 — ومش عشوائياً.
   *
   * النسخة الأصلية (سيشن 05) كان فيها 7 كيانات، وعاشت سليمة سنة كاملة
   * لأن مدخلها الوحيد كان **ترجمات يوتيوب** — ودي بتستخدم `&amp;` و
   * `&#39;` وخلاص. أول ما `fetch_page` دخل صفحات ويب حقيقية، `&mdash;`
   * فضل خام في العناوين.
   *
   * ده بالحرف درس سيشن 05 بيتكرر: **المحتوى الجديد بيكشف الباگ القديم.**
   * الفرق بين "شغال" و"متجرَّب" هو نطاق المدخلات اللي شافه.
   *
   * الجدول مش كامل عن قصد — الكيانات الرقمية (`&#8212;`) بتتفك برمجياً،
   * وده بيغطي الباقي. اللي هنا هو المسمّى اللي بيظهر فعلاً في صفحات الويب.
   */
  const NAMED = {
    // الأساسيات
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'",
    // الشرطات وعلامات الحذف — أكتر حاجة بتظهر في العناوين
    mdash: "—", ndash: "–", minus: "−", hellip: "…",
    // علامات الاقتباس الذكية — Word و CMS بيحطّوها في كل مكان
    lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
    laquo: "«", raquo: "»", sbquo: "‚", bdquo: "„",
    // رموز قانونية وتجارية
    copy: "©", reg: "®", trade: "™", deg: "°",
    // عملات
    euro: "€", pound: "£", yen: "¥", cent: "¢",
    // متفرقات بتظهر في المقالات
    middot: "·", bull: "•", dagger: "†", sect: "§", para: "¶",
    times: "×", divide: "÷", plusmn: "±", frac12: "½", frac14: "¼",
    ensp: " ", emsp: " ", thinsp: " ", shy: "", zwnj: "", zwj: "",
    larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔",
  };
  let out = String(str ?? "");
  for (let i = 0; i < rounds; i++) {
    const before = out;
    out = out.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, ent) => {
      if (ent[0] === "#") {
        const code = ent[1] === "x" || ent[1] === "X"
          ? parseInt(ent.slice(2), 16)
          : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : m;
      }
      return NAMED[ent.toLowerCase()] ?? m;
    });
    if (out === before) break; // مفيش تغيير — خلاص
  }
  return out;
}

/**
 * شيل الكود قبل أي تحليل نصي.
 *
 * الدرس من SESSION_04: لما تبني أداة بتحلل صيغة، اسأل نفسك الأداة الأصلية
 * بتفسّر ده إزاي. Obsidian مش بيعمل render لـ [[link]] جوا code —
 * فاستخراج الـ links لازم يشيل الكود الأول.
 * بنستبدل بمسافات مش بفراغ عشان الـ offsets متتغيرش.
 */
export function stripCode(text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return String(text ?? "")
    .replace(/```[\s\S]*?```/g, blank) // fenced
    .replace(/~~~[\s\S]*?~~~/g, blank) // fenced (tilde)
    // ⚠️ الـ double لازم **قبل** الـ single. العكس بيماتش أول علامتين
    // كـ span فاضي فيسيب محتوى الـ ``span`` مكشوف. الترتيب ده مش تجميلي.
    .replace(/``[^\n]*?``/g, blank) // inline (double)
    .replace(/`[^`\n]*`/g, blank); // inline (single)
}

/**
 * كلمات وقف — عربي وإنجليزي. بتتشال قبل عدّ الكلمات المفتاحية.
 *
 * ⚠️ القايمة دي بتتوسّع تحت بالأشكال الـ **normalized** كمان. متستخدمش
 * `STOPWORDS_RAW` مباشرة — التفاصيل تحت الـ Set.
 */
const STOPWORDS_RAW = [
  // English
  "the","a","an","and","or","but","if","then","this","that","these","those","is","are","was",
  "were","be","been","being","to","of","in","on","at","for","with","from","by","as","it","its",
  "you","your","we","our","they","their","he","she","his","her","i","me","my","so","not","no",
  "do","does","did","have","has","had","will","would","can","could","should","just","like","get",
  "got","what","when","where","which","who","how","all","any","some","one","two","about","up",
  "out","very","really","gonna","okay","ok","yeah","right","know","think","going","want","see",
  "here","there","now","because","also","more","most","much","many","thing","things","way",
  // عربي
  "في","من","على","الى","إلى","عن","مع","هذا","هذه","ذلك","التي","الذي","ان","أن","إن","كان",
  "كانت","يكون","هو","هي","هم","نحن","انا","أنا","انت","أنت","ما","لا","لم","لن","قد","كل",
  "بعد","قبل","عند","حتى","او","أو","ثم","بس","يعني","كده","علشان","عشان","دي","ده","اللي",
  "احنا","انتم","دلوقتي","كمان","برضه","خالص","اوي","أوي","حاجة","حاجات","فيه","مش","بقى",
];

/**
 * القايمة + أشكالها بعد الـ normalization.
 *
 * ─── 🐛 الباگ اللي الـ dogfooding صاده (SESSION_06) ─────────────────────
 * `tokenize` بيعمل `normalizeArabic` **قبل** ما يفلتر بالقايمة دي.
 * يعني `على` بتتحول `علي` — و `علي` **مش** في القايمة الخام.
 *
 * النتيجة: أشهر حرف جر في العربي كان بيعدّي كـ "كلمة مفتاحية". أول تشغيل
 * على نص عربي حقيقي طلّع عبارة اسمها **"علي الاقل"** ككلمة مفتاحية،
 * وعنوان موضوع اسمه "علي · chapters".
 *
 * نفس الباگ بالحرف كنت شايفه ومصلّحه في `graph.js` وأنا بوحّد الكود —
 * وسبته هنا. **الوعي بالباگ في مكان مبيمنعوش في المكان التاني.**
 *
 * الاختبارات كلها كانت خضرا: مفيش fixture عربي فيه `على` أصلاً.
 * رابع سيشن على التوالي الـ dogfooding يمسك اللي الاختبارات فوّتته.
 */
export const STOPWORDS = new Set([
  ...STOPWORDS_RAW,
  ...STOPWORDS_RAW.map((w) => normalizeArabic(w)),
]);

/**
 * استخرج أشهر الكلمات المفتاحية من نص — بالعدّ، من غير AI.
 *
 * الغرض: نـseed الـ tags بتاعت الـ note. الـ AI بيراجعها ويظبطها،
 * بس الـ server بيديه نقطة بداية ثابتة وقابلة للاختبار.
 */
export function extractKeywords(text, { limit = 12, minLength = 3 } = {}) {
  const words = String(text ?? "")
    .toLowerCase()
    .replace(/[ـ]/g, "") // تطويل عربي
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= minLength && !STOPWORDS.has(w) && !/^\d+$/.test(w));

  const counts = new Map();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);

  return [...counts.entries()]
    .filter(([, c]) => c > 1) // كلمة مرة واحدة مش موضوع
    // ترتيب ثابت: العدد تنازلي، وبعدين أبجدي — عشان نفس المدخل يدي نفس الترتيب
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

/**
 * قسّم نص طويل لـ chunks على حدود الجُمل.
 *
 * ليه؟ transcript فيديو ساعة ممكن يبقى 60k+ حرف — لو رجّعناه دفعة واحدة
 * هياكل الـ context window كله. الـ chunking بيخلي الـ AI يلخّص جزء جزء.
 * بنقسم على حدود الجمل مش الحروف عشان الجملة متتقطعش في نصها.
 */
export function chunkText(text, { maxChars = 4000, overlap = 0 } = {}) {
  const src = String(text ?? "").trim();
  if (!src) return [];
  if (src.length <= maxChars) return [src];

  // حدود الجمل: نقطة/سؤال/تعجب لاتيني، أو علامات عربية (؟ ،) أو سطر جديد
  const pieces = src.split(/(?<=[.!?؟…]|\n)\s+/);
  const chunks = [];
  let cur = "";

  for (const piece of pieces) {
    if (cur && cur.length + piece.length + 1 > maxChars) {
      chunks.push(cur.trim());
      cur = overlap > 0 ? cur.slice(-overlap) + " " + piece : piece;
    } else {
      cur = cur ? `${cur} ${piece}` : piece;
    }
    // جملة واحدة أطول من الحد (نادر بس بيحصل في transcripts من غير ترقيم)
    while (cur.length > maxChars) {
      chunks.push(cur.slice(0, maxChars).trim());
      cur = cur.slice(maxChars - overlap);
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

/**
 * توحيد شكل الحروف العربية قبل أي مقارنة.
 *
 * ليه ده مش تجميل: `أحمد` و `احمد` **مش نفس الـ token** عند الـ JS، فأي عدّ
 * أو تشابه بيشوفهم كلمتين. نفس المشكلة مع `ة`/`ه` و `ى`/`ي` — واللي بيكتب
 * الترجمة التلقائية بتاعت يوتيوب مش ثابت على شكل واحد.
 *
 * ⚠️ ده **بيخسّر معلومات** (بيمسح التشكيل ويوحّد الهمزات) فهو للـ **مقارنة**
 * بس — متستخدموش على نص هيتعرض للمستخدم.
 */
export function normalizeArabic(str) {
  return String(str ?? "")
    .replace(/[ً-ٰٟ]/g, "") // تشكيل
    .replace(/ـ/g, "") // تطويل
    .replace(/[آأإٱ]/g, "ا") // آ أ إ ٱ → ا
    .replace(/ى/g, "ي") // ى → ي
    .replace(/ة/g, "ه") // ة → ه
    .replace(/[ؤئ]/g, "ء"); // ؤ ئ → ء
}

/**
 * نص → tokens دلالية (من غير stopwords).
 *
 * الوحدة الأساسية لكل التحليل. كانت متكررة في `graph.js` و `text.js` بنسختين
 * مختلفتين شوية — اتوحّدت هنا في SESSION_06.
 */
export function tokenize(str, { minLength = 3, keepStopwords = false } = {}) {
  if (!str) return [];
  return normalizeArabic(String(str).toLowerCase())
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= minLength && (keepStopwords || !STOPWORDS.has(w)));
}
