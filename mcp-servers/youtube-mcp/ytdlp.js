/**
 * CAIOS — yt-dlp backend
 *
 * ─── ليه yt-dlp ولا الـ scraping المباشر ─────────────────────────────────
 * التشخيص (2026-07-19) قال بالدليل:
 *
 *   ✅ صفحة الـ watch بترد عادي — الـ metadata والـ caption tracks بتتقرا
 *   🔴 `api/timedtext` بيرجّع **200 OK بصفر بايت** لكل الصيغ (json3/srv3/خام)
 *   🔴 نفس الفراغ مع Referer و Origin وكوكي CONSENT
 *   🔴 InnerTube: WEB و MWEB و TVHTML5 بيردّوا من غير caption tracks،
 *      و ANDROID و IOS بيردّوا 400 "Precondition check failed"
 *   ✅ yt-dlp شايف 274 لغة على نفس الفيديو
 *
 * والسطر اللي كشف السر في مخرجات yt-dlp:
 *
 *     [youtube] Downloading android vr player API JSON
 *
 * يعني العميل الشغّال دلوقتي هو **ANDROID_VR** — عميل نظارات الـ VR،
 * الوحيد اللي لسه بيدي captions من غير proof-of-origin token.
 *
 * ده بالظبط نوع المعرفة اللي فريق yt-dlp بيحدّثها كل كام يوم. إعادة
 * تنفيذها بإيدينا معناها إننا هنكسر كل ما يوتيوب يغيّر — وهو بيغيّر كتير.
 *
 * ─── التصميم ──────────────────────────────────────────────────────────────
 * كل نداء على yt-dlp معزول هنا، وبيرجّع **نفس شكل البيانات** اللي الـ
 * parsers الموجودة بتفهمه. يعني `parseTimedTextJson3` و `segmentsToText`
 * و `chunkText` كلهم بيشتغلوا زي ما هم — والـ 66 assertion فضلت خضرا
 * من غير ما نلمسها.
 */

import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { formatTimestamp } from "@caios/shared";

const exec = promisify(execFile);

/** الأوامر اللي بنجربها بالترتيب — winget بينصّب `yt-dlp` عادةً */
const CANDIDATES = [
  { cmd: "yt-dlp", args: [] },
  { cmd: "yt-dlp.exe", args: [] },
  { cmd: "python", args: ["-m", "yt_dlp"] },
  { cmd: "py", args: ["-m", "yt_dlp"] },
];

export class YtDlpError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.name = "YtDlpError";
    this.code = code;
    this.hint = hint;
  }
}

/**
 * دوّر على yt-dlp مرة واحدة وافتكر النتيجة.
 *
 * الـ MCP server بيفضل شغال طول الـ session، فمفيش داعي نعيد البحث
 * مع كل نداء — بس بنسيب `reset()` عشان الاختبارات.
 */
let cached;
export async function findYtDlp({ force = false } = {}) {
  if (cached !== undefined && !force) return cached;

  for (const c of CANDIDATES) {
    try {
      const { stdout } = await exec(c.cmd, [...c.args, "--version"], { timeout: 20000 });
      cached = { ...c, version: stdout.trim() };
      return cached;
    } catch {
      // مش موجود أو مش شغال — كمّل
    }
  }
  cached = null;
  return null;
}

export function resetYtDlpCache() {
  cached = undefined;
}

/** نداء yt-dlp مع رسايل خطأ مفهومة */
async function run(args, { timeout = 120000 } = {}) {
  const yt = await findYtDlp();
  if (!yt) {
    throw new YtDlpError(
      "YTDLP_NOT_FOUND",
      "yt-dlp مش متنصب",
      "نصّبه بـ: winget install yt-dlp  (أو: pip install -U yt-dlp)",
    );
  }

  try {
    const { stdout } = await exec(yt.cmd, [...yt.args, ...args], {
      timeout,
      maxBuffer: 128 * 1024 * 1024, // الـ -J بتاع فيديو طويل ممكن يبقى ضخم
      windowsHide: true,
    });
    return stdout;
  } catch (err) {
    const stderr = String(err.stderr ?? "");

    // ترجمة أخطاء yt-dlp المعروفة لأكواد بنفهمها
    if (/Private video/i.test(stderr)) {
      throw new YtDlpError("NOT_PLAYABLE", "الفيديو خاص", "محتاج تسجيل دخول صاحب القناة.");
    }
    if (/Video unavailable|has been removed/i.test(stderr)) {
      throw new YtDlpError("NOT_PLAYABLE", "الفيديو مش متاح أو اتمسح");
    }
    if (/Sign in to confirm|not a bot/i.test(stderr)) {
      throw new YtDlpError(
        "BOT_CHECK",
        "يوتيوب طلب إثبات إنك مش بوت",
        "جرّب: yt-dlp --cookies-from-browser chrome  (شوف YT_DLP_COOKIES_FROM_BROWSER)",
      );
    }
    if (err.killed || /ETIMEDOUT/.test(String(err.code))) {
      throw new YtDlpError("TIMEOUT", `yt-dlp خد أكتر من ${timeout / 1000} ثانية`);
    }

    throw new YtDlpError(
      "YTDLP_FAILED",
      `yt-dlp فشل: ${stderr.split("\n").filter(Boolean).pop() ?? err.message}`,
    );
  }
}

/**
 * كوكيز من المتصفح — للفيديوهات اللي بتطلب تسجيل دخول.
 *
 * مش مفعّلة افتراضياً: قراية كوكيز المتصفح تدخّل حساس، ولازم يبقى
 * قرار صريح منك مش سلوك ضمني.
 */
function cookieArgs() {
  const browser = process.env.YT_DLP_COOKIES_FROM_BROWSER;
  return browser ? ["--cookies-from-browser", browser] : [];
}

/**
 * فكّ رد `ytsearchN:` لنتايج بحث.
 *
 * ⚠️ **مفصولة عن النداء عن قصد.** الـ sandbox محجوب عن يوتيوب، والدرس
 * اللي اتعلمناه في سيشن 07: لما متقدرش تتحقق من الشبكة، على الأقل خلّي
 * الـ parser يتّختبر لوحده على fixture. `searchVideos` بتنادي yt-dlp،
 * والدالة دي بتاخد الـ JSON اللي رجع — فالاختبار مبيلمسش شبكة.
 *
 * ⚠️ **الحقول الناقصة في `--flat-playlist` مش باگ.** yt-dlp بيرجّع
 * `duration` و `view_count` بس لكل نتيجة — من غير `upload_date` ولا
 * `description` كاملة. لو عايز الباقي، نادي `getMetadata` على الـ id.
 * بنرجّع `null` صراحةً بدل ما نسيب الحقل — عشان اللي بيقرا يعرف إن
 * القيمة **مش متاحة** مش إنها **صفر**.
 */
export function parseSearchPayload(json, { limit = 5 } = {}) {
  let d;
  try {
    d = typeof json === "string" ? JSON.parse(json) : json;
  } catch {
    throw new YtDlpError("BAD_JSON", "رد yt-dlp مش JSON صالح");
  }

  const entries = Array.isArray(d?.entries) ? d.entries : [];

  return entries
    // الـ playlist بيرجّع أحياناً entries فاضية (نتيجة اتشالت وقت البحث)
    .filter((e) => e && (e.id || e.url))
    .slice(0, limit)
    .map((e, i) => {
      const seconds = Number(e.duration ?? 0) || 0;
      const id = e.id ?? String(e.url ?? "").split("v=")[1] ?? null;
      return {
        rank: i + 1,
        videoId: id,
        url: id ? `https://www.youtube.com/watch?v=${id}` : (e.url ?? null),
        title: e.title ?? "(بدون عنوان)",
        channel: e.uploader ?? e.channel ?? null,
        durationSeconds: seconds,
        duration: seconds ? formatTimestamp(seconds) : null,
        viewCount: e.view_count ?? null,
        // `--flat-playlist` بيرجّع أول سطرين بس من الوصف — مش الوصف كله
        snippet: String(e.description ?? "").slice(0, 300) || null,
        isLive: Boolean(e.is_live),
      };
    });
}

/**
 * ابحث في يوتيوب بـ yt-dlp.
 *
 * ─── ليه yt-dlp ولا YouTube Data API ────────────────────────────────────
 * الـ Data API بيدي `search.list` — بس حصته **100 بحث في اليوم** والبحث
 * الواحد بيتكلّف 100 وحدة من الـ 10,000 اليومية. يعني بحث الـ workflow
 * الواحد (فيديوهات + مقالات) بياكل 1% من اليوم.
 *
 * وأهم من كده: ده نفس فخ سيشن 05 بالظبط — نروح نجيب مفتاح، ونكتشف بعد
 * كل ده إن الـ backend اللي بنستخدمه أصلاً (`yt-dlp`) كان بيعمل نفس
 * الحاجة من غير مفتاح ولا حصة. `ytsearchN:` موجود جوا نفس الـ binary
 * اللي بينزّل الترجمات.
 *
 * `--flat-playlist` مهمة: من غيرها yt-dlp بيفتح **كل** فيديو في النتايج
 * عشان يجيب الـ metadata الكاملة — 5 نتايج = 5 نداءات، والوقت بيوصل
 * دقيقة. معاها نداء واحد.
 */
export async function searchVideos(query, { limit = 5, timeout = 60000 } = {}) {
  const n = Math.max(1, Math.min(20, Math.floor(limit) || 5));
  const q = String(query ?? "").trim();

  if (!q) {
    throw new YtDlpError("BAD_QUERY", "كلمات البحث فاضية", "ابعت query فيه كلام.");
  }

  const stdout = await run(
    [
      "-J",
      "--flat-playlist",
      "--skip-download",
      "--no-warnings",
      ...cookieArgs(),
      // ⚠️ الـ query بيتبعت كـ argument منفصل في array — مفيش shell،
      // فمفيش injection حتى لو فيه علامات اقتباس أو `;`
      `ytsearch${n}:${q}`,
    ],
    { timeout },
  );

  return parseSearchPayload(stdout, { limit: n });
}

/**
 * metadata الفيديو — نداء واحد بيرجّع كل حاجة.
 *
 * ميزة مهمة: yt-dlp بيطلّع الـ **chapters** بنفسه، وده أدق بكتير من
 * الـ regex بتاعنا على الوصف — لأنه بيقرا التقسيم الرسمي من يوتيوب
 * مش بيخمّنه من أرقام في النص.
 */
export async function getMetadata(videoId) {
  const stdout = await run([
    "-J",              // ارمي JSON
    "--skip-download",
    "--no-warnings",
    ...cookieArgs(),
    `https://www.youtube.com/watch?v=${videoId}`,
  ]);

  let d;
  try {
    d = JSON.parse(stdout);
  } catch {
    throw new YtDlpError("BAD_JSON", "رد yt-dlp مش JSON صالح");
  }

  const seconds = Number(d.duration ?? 0);

  return {
    videoId: d.id ?? videoId,
    title: d.title ?? null,
    channel: d.uploader ?? d.channel ?? null,
    channelId: d.channel_id ?? null,
    durationSeconds: seconds,
    duration: formatTimestamp(seconds),
    viewCount: d.view_count ?? null,
    // yt-dlp بيرجّع YYYYMMDD — بنحوّلها لـ YYYY-MM-DD حسب الـ style guide
    publishDate: d.upload_date
      ? `${d.upload_date.slice(0, 4)}-${d.upload_date.slice(4, 6)}-${d.upload_date.slice(6, 8)}`
      : null,
    description: d.description ?? "",
    keywords: Array.isArray(d.tags) ? d.tags : [],
    isLive: Boolean(d.is_live),

    // ✅ chapters رسمية من يوتيوب — مش تخمين من الوصف
    chapters: (d.chapters ?? []).map((c) => ({
      start: Math.floor(c.start_time ?? 0),
      timestamp: formatTimestamp(c.start_time ?? 0),
      title: String(c.title ?? "").trim(),
    })),

    subtitles: Object.keys(d.subtitles ?? {}),
    automaticCaptions: Object.keys(d.automatic_captions ?? {}),
    _raw: d,
  };
}

/**
 * نزّل ملف الترجمة واقراه.
 *
 * بنطلب `json3` عشان نعدّيه على `parseTimedTextJson3` الموجودة —
 * صيغة واحدة تدخل النظام مهما كان مصدرها.
 *
 * yt-dlp بيكتب على الديسك (مبيدعمش stdout للترجمات)، فبنستخدم مجلد
 * مؤقت وبننضّفه في `finally` مهما حصل.
 */
export async function downloadSubtitles(videoId, { languages = ["ar", "en"], auto = true } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "caios-yt-"));

  try {
    const args = [
      "--skip-download",
      "--write-subs",
      ...(auto ? ["--write-auto-subs"] : []),
      "--sub-langs", languages.join(","),
      "--sub-format", "json3",
      "--no-warnings",
      ...cookieArgs(),
      "-o", path.join(dir, "%(id)s.%(ext)s"),
      `https://www.youtube.com/watch?v=${videoId}`,
    ];

    await run(args);

    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json3"));
    if (!files.length) {
      throw new YtDlpError(
        "NO_CAPTIONS",
        `مفيش ترجمات باللغات: ${languages.join(", ")}`,
        "جرّب لغة تانية، أو الفيديو ده فعلاً مالوش captions.",
      );
    }

    // الاسم: <id>.<lang>.json3 — بنطلّع اللغة منه
    const parsed = files.map((file) => {
      const m = file.match(/\.([A-Za-z0-9-]+)\.json3$/);
      return { file, lang: m?.[1] ?? "unknown" };
    });

    // رتّب حسب أفضلية اللغات اللي طلبناها
    const base = (l) => l.split("-")[0].toLowerCase();
    parsed.sort((a, b) => {
      const ia = languages.findIndex((l) => base(l) === base(a.lang));
      const ib = languages.findIndex((l) => base(l) === base(b.lang));
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const chosen = parsed[0];
    const content = await fs.readFile(path.join(dir, chosen.file), "utf8");

    return {
      language: chosen.lang,
      content,
      availableLanguages: parsed.map((p) => p.lang),
    };
  } finally {
    // ننضّف دايماً — حتى لو رمينا exception
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
