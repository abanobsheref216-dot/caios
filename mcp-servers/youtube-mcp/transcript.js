/**
 * CAIOS — YouTube transcript engine
 *
 * ─── ليه مش الـ API الرسمي؟ ───────────────────────────────────────────────
 * YouTube Data API v3 **مش بيدي transcripts**. الـ captions.download endpoint
 * بيطلب OAuth من صاحب القناة نفسه — يعني مينفعش إلا لفيديوهاتك انت.
 * الطريقة الوحيدة لأي فيديو عام هي الـ timedtext endpoint، اللي بيشغّل
 * زرار الـ CC في المشغّل.
 *
 * ─── التصميم ──────────────────────────────────────────────────────────────
 * الـ network معزول في module واحد (`fetchPage` / `fetchTimedText`) وبيتحقن
 * من بره. النتيجة:
 *   1. كل المنطق (parsing، chunking، اختيار اللغة) يتـtest من غير إنترنت
 *   2. لو يوتيوب غيّر شكل الـ endpoint، التغيير في مكان واحد
 *
 * ─── المخاطرة المعروفة ────────────────────────────────────────────────────
 * ده endpoint غير موثّق. يوتيوب بيشدد الـ bot-protection باستمرار، ومن
 * IPs بتاعة داتا سنتر بيرجّع صفحة تحقق بدل الصفحة الحقيقية. من جهاز
 * شخصي عادةً بيشتغل. الأخطاء بترجع برسايل واضحة بتفرق بين
 * "الفيديو مالوش captions" و "يوتيوب حجبنا" — الاتنين مش نفس المشكلة.
 */

import { decodeEntities, formatTimestamp, chunkText, extractKeywords } from "@caios/shared";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export class TranscriptError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.name = "TranscriptError";
    this.code = code;
    this.hint = hint;
  }
}

// ─── استخراج الـ video ID ────────────────────────────────────────────────

/**
 * بيقبل كل الأشكال: watch?v= / youtu.be / shorts / embed / live / ID خام.
 *
 * الـ ID بتاع يوتيوب **دايماً 11 حرف** من [A-Za-z0-9_-]. بنتحقق من ده
 * بدل ما ناخد أي حاجة بعد `v=` — عشان لينك فيه `?v=` جوا مسار تاني
 * ميعديش غلط.
 */
export function extractVideoId(input) {
  const raw = String(input ?? "").trim();
  if (!raw) throw new TranscriptError("BAD_INPUT", "مفيش رابط ولا ID");

  const ID = /^[A-Za-z0-9_-]{11}$/;
  if (ID.test(raw)) return raw;

  let url;
  try {
    url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    throw new TranscriptError("BAD_INPUT", `رابط YouTube مش مفهوم: ${raw}`);
  }

  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
  const isYT = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(host) || host === "youtu.be";
  if (!isYT) throw new TranscriptError("BAD_INPUT", `الدومين ده مش يوتيوب: ${host}`);

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (ID.test(id)) return id;
  }

  const v = url.searchParams.get("v");
  if (v && ID.test(v)) return v;

  // /shorts/ID  /embed/ID  /live/ID  /v/ID
  const m = url.pathname.match(/\/(shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
  if (m) return m[2];

  throw new TranscriptError("BAD_INPUT", `مقدرتش أطلّع video ID من: ${raw}`);
}

// ─── الشبكة (قابلة للحقن في الاختبارات) ─────────────────────────────────

async function defaultFetchPage(videoId) {
  const res = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
  });
  if (!res.ok) {
    throw new TranscriptError(
      "HTTP_ERROR",
      `يوتيوب رجّع ${res.status} للفيديو ${videoId}`,
      res.status === 429 ? "معدّل الطلبات عالي — استنى شوية" : undefined,
    );
  }
  return res.text();
}

async function defaultFetchTimedText(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new TranscriptError("HTTP_ERROR", `الـ captions رجّعوا ${res.status}`);
  return res.text();
}

// ─── تحليل صفحة الفيديو ──────────────────────────────────────────────────

/**
 * بيطلّع `ytInitialPlayerResponse` من الـ HTML.
 *
 * الـ JSON مش متسيّج بـ tag واضح، فبنعد الأقواس عشان نعرف فين بيخلص.
 * الـ regex الجشع (`{.*}`) بياخد نص الصفحة، والكسول بيقطع من نص الـ JSON.
 * بنتخطى الأقواس اللي جوا strings وبنحترم الـ escapes.
 */
export function extractPlayerResponse(html) {
  const marker = /ytInitialPlayerResponse\s*=\s*\{/.exec(String(html ?? ""));
  if (!marker) return null;

  const start = marker.index + marker[0].length - 1;
  let depth = 0;
  let inStr = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (escaped) { escaped = false; continue; }
    if (ch === "\\") { escaped = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** metadata من الـ playerResponse */
export function extractVideoInfo(player) {
  const d = player?.videoDetails ?? {};
  const mf = player?.microformat?.playerMicroformatRenderer ?? {};
  const seconds = Number(d.lengthSeconds ?? mf.lengthSeconds ?? 0);

  return {
    videoId: d.videoId ?? null,
    title: d.title ?? mf.title?.simpleText ?? null,
    channel: d.author ?? mf.ownerChannelName ?? null,
    channelId: d.channelId ?? mf.externalChannelId ?? null,
    durationSeconds: seconds,
    duration: formatTimestamp(seconds),
    viewCount: d.viewCount ? Number(d.viewCount) : null,
    publishDate: mf.publishDate ?? mf.uploadDate ?? null,
    description: d.shortDescription ?? mf.description?.simpleText ?? "",
    keywords: Array.isArray(d.keywords) ? d.keywords : [],
    isLive: Boolean(d.isLiveContent && d.isLive),
  };
}

/** قايمة الـ caption tracks المتاحة */
export function extractCaptionTracks(player) {
  const tracks =
    player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  return tracks.map((t) => ({
    languageCode: t.languageCode,
    name: t.name?.simpleText ?? t.name?.runs?.[0]?.text ?? t.languageCode,
    isAutoGenerated: t.kind === "asr",
    baseUrl: t.baseUrl,
  }));
}

/**
 * اختار أنسب track.
 *
 * الترتيب: اللغة المطلوبة يدوي > تطابق تام مع المفضّلة > نفس اللغة بلهجة
 * مختلفة (en-GB لـ en) > أي track يدوي > أي track.
 * الـ manual دايماً أولى من الـ auto لأن الـ ASR بيغلط في الأسماء والمصطلحات.
 */
export function pickTrack(tracks, { language = null, preferred = ["ar", "en"] } = {}) {
  if (!tracks?.length) return null;
  const base = (c) => String(c ?? "").split("-")[0].toLowerCase();

  if (language) {
    const want = base(language);
    const exact = tracks.filter((t) => base(t.languageCode) === want);
    if (exact.length) return exact.find((t) => !t.isAutoGenerated) ?? exact[0];
    return null; // طلب لغة مش موجودة — نقول كده صراحة بدل ما نرجّع لغة تانية بالغلط
  }

  for (const pref of preferred) {
    const want = base(pref);
    const hits = tracks.filter((t) => base(t.languageCode) === want);
    if (hits.length) return hits.find((t) => !t.isAutoGenerated) ?? hits[0];
  }
  return tracks.find((t) => !t.isAutoGenerated) ?? tracks[0];
}

// ─── تحليل الـ timedtext ────────────────────────────────────────────────

/**
 * XML → segments.
 *
 * شكله: <text start="1.5" dur="3.2">النص</text>
 * الـ entities مضاعفة (`&amp;#39;`) فبنفك مرتين — سبب `&#39;` اللي بتظهر
 * في مكتبات كتير.
 */
export function parseTimedTextXml(xml) {
  const segments = [];
  const re = /<text([^>]*)>([\s\S]*?)<\/text>/g;
  let m;

  while ((m = re.exec(String(xml ?? "")))) {
    const attrs = m[1];
    const start = Number(/\bstart="([\d.]+)"/.exec(attrs)?.[1] ?? 0);
    const dur = Number(/\bdur="([\d.]+)"/.exec(attrs)?.[1] ?? 0);

    const text = decodeEntities(m[2])
      .replace(/<[^>]+>/g, "")   // تنسيقات جوا النص
      .replace(/\s+/g, " ")
      .trim();

    if (text) segments.push({ start, duration: dur, end: start + dur, text });
  }
  return segments;
}

/** JSON3 — الصيغة الأحدث لما نطلب &fmt=json3 */
export function parseTimedTextJson3(json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  const segments = [];

  for (const ev of data?.events ?? []) {
    if (!ev.segs) continue;
    const text = ev.segs.map((s) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    const dur = (ev.dDurationMs ?? 0) / 1000;
    segments.push({ start, duration: dur, end: start + dur, text: decodeEntities(text) });
  }
  return segments;
}

/**
 * segments → نص متصل.
 *
 * الـ auto-captions بترجع أسطر متداخلة ومكررة (كل سطر بيعيد آخر كلمات
 * اللي قبله). بنشيل التكرار المتتالي عشان النص ميبقاش مضروب.
 */
export function segmentsToText(segments, { withTimestamps = false, interval = 30 } = {}) {
  if (!segments?.length) return "";

  const parts = [];
  let last = null;
  let nextStamp = 0;

  for (const seg of segments) {
    if (seg.text === last) continue; // تكرار حرفي متتالي
    if (withTimestamps && seg.start >= nextStamp) {
      parts.push(`\n[${formatTimestamp(seg.start)}] `);
      nextStamp = seg.start + interval;
    }
    parts.push(seg.text);
    last = seg.text;
  }
  return parts.join(" ").replace(/\n /g, "\n").replace(/[ \t]+/g, " ").trim();
}

/**
 * أقل مدة لـ chapter عند يوتيوب — **10 ثواني**.
 *
 * الشرط ده اتنسي في أول نسخة، والـ dogfooding كشفه: "Me at the zoo"
 * (19 ثانية) طلّع 3 chapters من وصفه (00:00 / 00:05 / 00:17) — والفرق
 * بين أول اتنين 5 ثواني، يعني **يوتيوب نفسه مش بيعرضهم**.
 *
 * الاختبارات كلها كانت خضرا لأن الـ fixtures بتاعتي كانت فواصلها كبيرة.
 */
const MIN_CHAPTER_SECONDS = 10;

/**
 * chapters من وصف الفيديو.
 *
 * يوتيوب بيعتبرها chapters بـ **تلات** شروط:
 *   1. تبدأ من 00:00
 *   2. 3 على الأقل
 *   3. كل واحد 10 ثواني على الأقل   ← الشرط اللي الـ dogfooding كشف غيابه
 *
 * بنطبّق التلاتة — عشان أي أرقام وقت في الوصف متتحولش لـ chapters وهمية.
 */
export function parseChapters(description, durationSeconds = Infinity) {
  const found = [];
  const re = /^[^\S\n]*(?:[-–•*]\s*)?\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:)\]]?\s*(.+)$/gm;
  let m;

  while ((m = re.exec(String(description ?? "")))) {
    const parts = m[1].split(":").map(Number);
    const sec = parts.reduce((a, p) => a * 60 + p, 0);
    const title = m[2].trim().replace(/\s+/g, " ");
    if (title && sec <= durationSeconds) {
      found.push({ start: sec, timestamp: formatTimestamp(sec), title });
    }
  }

  if (found.length < 3 || found[0].start !== 0) return [];

  for (let i = 1; i < found.length; i++) {
    // لازم تكون تصاعدية — لو لأ يبقى دي أرقام تانية مش chapters
    if (found[i].start <= found[i - 1].start) return [];
    // وكل chapter لازم ياخد 10 ثواني على الأقل
    if (found[i].start - found[i - 1].start < MIN_CHAPTER_SECONDS) return [];
  }

  // الأخير كمان لازم ياخد 10 ثواني لحد نهاية الفيديو
  const last = found[found.length - 1].start;
  if (Number.isFinite(durationSeconds) && durationSeconds - last < MIN_CHAPTER_SECONDS) return [];

  return found;
}

/** وزّع الـ segments على الـ chapters — عشان التلخيص يبقى لكل جزء */
export function segmentsByChapter(segments, chapters) {
  if (!chapters?.length || !segments?.length) return [];
  return chapters.map((ch, i) => {
    const end = chapters[i + 1]?.start ?? Infinity;
    const segs = segments.filter((s) => s.start >= ch.start && s.start < end);
    return { ...ch, text: segmentsToText(segs), segmentCount: segs.length };
  });
}

/**
 * حوّل فشل تنزيل الترجمة لخطأ **بيفرّق بين الحالات**.
 *
 * ─── المشكلة اللي بيحلها ───────────────────────────────────────────────
 * `ytdlp.downloadSubtitles` بيرمي `NO_CAPTIONS` في حالتين مختلفتين تماماً:
 *
 *   أ) الفيديو مالوش أي ترجمة خالص  → حالة **مشروعة**، والحل تفريغ صوتي
 *   ب) عنده ترجمة بس مش باللغة المطلوبة → حالة **قابلة للإصلاح فوراً**
 *
 * الرسالة القديمة كانت بتقول "جرّب لغة تانية، أو الفيديو مالوش captions" —
 * يعني بتحوّل شغلها للمستخدم. إحنا عندنا الـ metadata، يعني عندنا الإجابة.
 *
 * الدرس ده اتكتب في سيشن 05 وطُبّق على مستوى الأكواد بس — دلوقتي بقى
 * مطبّق على مستوى **الرسالة** كمان.
 */
export function explainMissingCaptions(err, info, requested) {
  if (err?.code !== "NO_CAPTIONS") return err; // عطل تاني — عدّيه زي ما هو

  const manual = info?.subtitles ?? [];
  const auto = info?.automaticCaptions ?? [];
  const all = [...new Set([...manual, ...auto])];

  if (!all.length) {
    return new TranscriptError(
      "NO_CAPTIONS",
      `الفيديو "${info?.title ?? "—"}" مالوش أي ترجمة — لا يدوية ولا تلقائية`,
      "مفيش نص أصلاً نقراه. الحل الوحيد تفريغ صوتي (Whisper) — سيشن مستقلة. " +
        "لو محتاجه دلوقتي: get_video_info بترجّع الوصف والـ chapters على الأقل.",
    );
  }

  // فيه ترجمات — يبقى المشكلة في اللغة المطلوبة مش في الفيديو
  const base = (l) => String(l).split("-")[0].toLowerCase();
  const near = all.filter((l) => requested.some((r) => base(r) === base(l)));

  return new TranscriptError(
    "LANGUAGE_NOT_AVAILABLE",
    `الفيديو عنده ترجمات بس مش بـ [${requested.join(", ")}]`,
    near.length
      ? `فيه لهجات قريبة: ${near.join(", ")} — استخدم language: "${near[0]}"`
      : `المتاح (${all.length} لغة): ${all.slice(0, 15).join(", ")}` +
        (all.length > 15 ? " …" : "") +
        `\nمرر language بواحدة منهم.`,
  );
}

// ─── الواجهة الرئيسية ────────────────────────────────────────────────────

/**
 * عميل بيستخدم yt-dlp كمصدر للـ transcripts.
 *
 * ⚠️ الطريقة المباشرة (timedtext) **ماتت فعلياً** — التشخيص في 2026-07-19
 * أثبت إنها بترجّع 200 بصفر بايت لكل الصيغ والهيدرز. yt-dlp بيستخدم عميل
 * ANDROID_VR اللي لسه شغال. التفاصيل في `ytdlp.js`.
 *
 * سبناها موجودة (`createTranscriptClient`) لأن:
 *   1. صفحة الـ watch لسه بتشتغل للـ metadata — أسرع من subprocess
 *   2. لو يوتيوب فتح الـ endpoint تاني، بنرجّع سطر واحد
 *   3. الـ 66 assertion بتاعتها لسه بتحمي الـ parsers
 */
export function createYtDlpClient({ ytdlp } = {}) {
  const lib = ytdlp; // بيتحقن في الاختبارات

  async function loadVideo(urlOrId) {
    const videoId = extractVideoId(urlOrId);
    const info = await lib.getMetadata(videoId);
    return { videoId, info, tracks: [] };
  }

  async function getTranscript(urlOrId, { language = null, preferred = ["ar", "en"] } = {}) {
    const videoId = extractVideoId(urlOrId);
    const languages = language ? [language] : preferred;

    // الاتنين بالتوازي — نداءين منفصلين لـ yt-dlp، مفيش داعي نستنى واحد ورا التاني
    //
    // ⚠️ `allSettled` مش `all` عن قصد (SESSION_06). لو الترجمة فشلت، الـ
    // metadata اللي جنبها هي **بالظبط** اللي محتاجينها عشان نقول للمستخدم
    // ليه فشلت — بـ `all` كنا بنرمي الاتنين ونقول "مفيش ترجمة" من غير ما
    // نعرف نميّز: الفيديو مالوش captions أصلاً، ولا عنده بلغة تانية؟
    //
    // ده امتداد لدرس سيشن 05: `NO_CAPTIONS` و `NO_PLAYER_RESPONSE` لازم
    // يفضلوا مفصولين — الأولانية حالة مشروعة والتانية عطل.
    const [infoRes, subsRes] = await Promise.allSettled([
      lib.getMetadata(videoId),
      lib.downloadSubtitles(videoId, { languages }),
    ]);

    // فشل الـ metadata = عطل حقيقي، مفيش منه إنقاذ
    if (infoRes.status === "rejected") throw infoRes.reason;
    const info = infoRes.value;

    if (subsRes.status === "rejected") throw explainMissingCaptions(subsRes.reason, info, languages);
    const subs = subsRes.value;

    // نفس الـ parser بتاع الطريقة المباشرة — صيغة واحدة تدخل النظام
    const segments = subs.content.trim().startsWith("{")
      ? parseTimedTextJson3(subs.content)
      : parseTimedTextXml(subs.content);

    if (!segments.length) {
      throw new TranscriptError("EMPTY_TRANSCRIPT", "ملف الترجمة نزل بس طلع فاضي");
    }

    const text = segmentsToText(segments);

    // chapters من yt-dlp (رسمية)، ولو مفيش نرجع للاستخراج من الوصف
    const chapters = info.chapters?.length
      ? info.chapters
      : parseChapters(info.description, info.durationSeconds || Infinity);

    return {
      ...info,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      language: subs.language,
      languageName: subs.language,
      // yt-dlp بيسمّي التلقائية بلاحقة زي "ar-en" (مترجمة آلياً من الإنجليزي)
      isAutoGenerated:
        !info.subtitles?.includes(subs.language) || /^[a-z]{2}-[a-z]{2}$/i.test(subs.language),
      availableLanguages: subs.availableLanguages,
      segments,
      text,
      wordCount: text.split(/\s+/).filter(Boolean).length,
      charCount: text.length,
      chapters,
      chapterTranscripts: segmentsByChapter(segments, chapters),
      source: "yt-dlp",
    };
  }

  return { loadVideo, getTranscript };
}

export function createTranscriptClient({
  fetchPage = defaultFetchPage,
  fetchTimedText = defaultFetchTimedText,
} = {}) {
  /** بيجيب الصفحة ويطلّع منها الـ player response + info + tracks */
  async function loadVideo(urlOrId) {
    const videoId = extractVideoId(urlOrId);
    const html = await fetchPage(videoId);
    const player = extractPlayerResponse(html);

    if (!player) {
      // ده أهم فرق: مفيش playerResponse يعني الصفحة نفسها مش صفحة فيديو —
      // غالباً صفحة تحقق من الروبوتات، مش إن الفيديو مالوش captions.
      throw new TranscriptError(
        "NO_PLAYER_RESPONSE",
        "مقدرتش أقرا بيانات المشغّل من صفحة يوتيوب",
        "غالباً يوتيوب رجّع صفحة تحقق (bot protection). جرّب من شبكة تانية، " +
          "أو استنى شوية. لو الموضوع بيتكرر، الحل هو yt-dlp كـ fallback.",
      );
    }

    const status = player?.playabilityStatus?.status;
    if (status && status !== "OK") {
      throw new TranscriptError(
        "NOT_PLAYABLE",
        `الفيديو مش متاح (${status}): ${player?.playabilityStatus?.reason ?? "من غير سبب"}`,
        "فيديو خاص أو محذوف أو محجوب في بلدك؟",
      );
    }

    return { videoId, player, info: extractVideoInfo(player), tracks: extractCaptionTracks(player) };
  }

  /** الـ transcript كامل + metadata + chapters */
  async function getTranscript(urlOrId, { language = null, preferred = ["ar", "en"] } = {}) {
    const { videoId, info, tracks } = await loadVideo(urlOrId);

    if (!tracks.length) {
      throw new TranscriptError(
        "NO_CAPTIONS",
        `الفيديو "${info.title ?? videoId}" مالوش أي captions`,
        "لو الفيديو عربي وبدون CC، الحل الوحيد هو تفريغ صوتي (Whisper) — سيشن تانية.",
      );
    }

    const track = pickTrack(tracks, { language, preferred });
    if (!track) {
      throw new TranscriptError(
        "LANGUAGE_NOT_AVAILABLE",
        `مفيش captions باللغة "${language}"`,
        `المتاح: ${tracks.map((t) => t.languageCode).join(", ")}`,
      );
    }

    // json3 أنضف من الـ XML (مفيش entities مضاعفة) — بنجربه الأول
    let segments = [];
    try {
      const raw = await fetchTimedText(`${track.baseUrl}&fmt=json3`);
      segments = raw.trim().startsWith("{") ? parseTimedTextJson3(raw) : parseTimedTextXml(raw);
    } catch {
      segments = parseTimedTextXml(await fetchTimedText(track.baseUrl));
    }

    if (!segments.length) {
      throw new TranscriptError(
        "EMPTY_TRANSCRIPT",
        "الـ track موجود بس رجع فاضي",
        "أحياناً الـ baseUrl بيبوظ بسرعة — أعد المحاولة.",
      );
    }

    const text = segmentsToText(segments);
    const chapters = parseChapters(info.description, info.durationSeconds || Infinity);

    return {
      ...info,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      language: track.languageCode,
      languageName: track.name,
      isAutoGenerated: track.isAutoGenerated,
      availableLanguages: tracks.map((t) => t.languageCode),
      segments,
      text,
      wordCount: text.split(/\s+/).filter(Boolean).length,
      charCount: text.length,
      chapters,
      chapterTranscripts: segmentsByChapter(segments, chapters),
    };
  }

  return { loadVideo, getTranscript };
}
