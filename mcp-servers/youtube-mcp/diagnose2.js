/**
 * تشخيص ٢ — البدائل الواقعية، مرة واحدة
 *
 * اللي عرفناه من الجولة الأولى (بالدليل مش بالتخمين):
 *   ✅ صفحة الـ watch بترد علينا عادي — مفيش bot protection علينا
 *   ✅ الـ caption tracks موجودة ومقروءة
 *   🔴 `api/timedtext` بيرجّع **200 OK بصفر بايت** لكل الصيغ
 *   🔴 InnerTube ANDROID بيرجّع 400 Precondition check failed
 *
 * يعني يوتيوب مش حاجبنا — هو بيطلب **إثبات أصل** للـ timedtext تحديداً،
 * وبيرفض بصمت (200 فاضي) بدل ما يقول 403.
 *
 * الملف ده بيجرب كل البدائل الجدّية دفعة واحدة عشان منضيعش وقتك في
 * جولات متتالية. آخر اختبار فيه هو الأهم: هل yt-dlp متنصب؟
 *
 *     node mcp-servers/youtube-mcp/diagnose2.js
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { extractVideoId, extractPlayerResponse, extractCaptionTracks } from "./transcript.js";

const exec = promisify(execFile);
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const id = extractVideoId(process.argv[2] || "https://youtu.be/jNQXAC9IVRw");
console.log(`🔬 تشخيص ٢: ${id}\n${"=".repeat(62)}`);

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? "\x1b[32m✅" : "\x1b[31m❌"} ${name}\x1b[0m — ${detail}`);
}

/** بيرجّع true لو الرد فيه captions حقيقية */
function looksLikeCaptions(body) {
  return body.length > 50 && (body.includes("<text") || body.includes('"events"') || body.includes("<p "));
}

// ─── 1. InnerTube بعملاء مختلفين ─────────────────────────────────────────
console.log(`\n\x1b[36m▶ InnerTube — عملاء مختلفين\x1b[0m`);

const KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";

const CLIENTS = [
  { label: "WEB", client: { clientName: "WEB", clientVersion: "2.20240726.00.00", hl: "en" } },
  { label: "MWEB", client: { clientName: "MWEB", clientVersion: "2.20240726.00.00", hl: "en" } },
  {
    label: "IOS",
    client: { clientName: "IOS", clientVersion: "19.29.1", deviceModel: "iPhone16,2", hl: "en" },
  },
  {
    label: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
    client: { clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER", clientVersion: "2.0", hl: "en" },
  },
];

for (const { label, client } of CLIENTS) {
  try {
    const res = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({ videoId: id, context: { client } }),
    });
    const json = await res.json();

    if (json.error) {
      record(`InnerTube ${label}`, false, `${res.status} ${json.error.message}`);
      continue;
    }

    const tracks = json?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    if (!tracks.length) {
      record(`InnerTube ${label}`, false, `رد سليم بس من غير caption tracks`);
      continue;
    }

    // جرّب تجيب الـ captions فعلاً — الـ tracks لوحدها مش كفاية
    const r = await fetch(`${tracks[0].baseUrl}&fmt=json3`, { headers: { "User-Agent": UA } });
    const body = await r.text();
    record(
      `InnerTube ${label}`,
      looksLikeCaptions(body),
      looksLikeCaptions(body)
        ? `\x1b[32m🎉 رجّع ${body.length} بايت captions حقيقية\x1b[0m`
        : `${tracks.length} track بس الـ baseUrl رجّع ${body.length} بايت`,
    );
  } catch (e) {
    record(`InnerTube ${label}`, false, e.message);
  }
}

// ─── 2. timedtext بسياق الجلسة ───────────────────────────────────────────
console.log(`\n\x1b[36m▶ timedtext + هيدرز الجلسة\x1b[0m`);

const html = await (
  await fetch(`https://www.youtube.com/watch?v=${id}&hl=en`, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
  })
).text();

const tracks = extractCaptionTracks(extractPlayerResponse(html) ?? {});

if (tracks.length) {
  const base = tracks[0].baseUrl;
  const variants = [
    {
      label: "+ Referer و Origin",
      init: {
        headers: {
          "User-Agent": UA,
          Referer: `https://www.youtube.com/watch?v=${id}`,
          Origin: "https://www.youtube.com",
        },
      },
    },
    {
      label: "+ كوكي CONSENT",
      init: {
        headers: {
          "User-Agent": UA,
          Referer: `https://www.youtube.com/watch?v=${id}`,
          Cookie: "CONSENT=YES+cb; SOCS=CAI",
        },
      },
    },
    { label: "+ &c=WEB&cplatform=DESKTOP", url: `${base}&fmt=json3&c=WEB&cplatform=DESKTOP` },
  ];

  for (const v of variants) {
    try {
      const r = await fetch(v.url ?? `${base}&fmt=json3`, v.init ?? { headers: { "User-Agent": UA } });
      const body = await r.text();
      record(`timedtext ${v.label}`, looksLikeCaptions(body), `${r.status} · ${body.length} بايت`);
    } catch (e) {
      record(`timedtext ${v.label}`, false, e.message);
    }
  }
} else {
  console.log("  (مفيش tracks من صفحة الـ watch)");
}

// ─── 3. yt-dlp — الاختبار الحاسم ─────────────────────────────────────────
console.log(`\n\x1b[36m▶ yt-dlp\x1b[0m`);

let ytdlp = null;
for (const cmd of ["yt-dlp", "yt-dlp.exe", "python -m yt_dlp"]) {
  try {
    const parts = cmd.split(" ");
    const { stdout } = await exec(parts[0], [...parts.slice(1), "--version"], { timeout: 20000 });
    ytdlp = cmd;
    record("yt-dlp متنصب", true, `الإصدار ${stdout.trim()} (عبر \`${cmd}\`)`);
    break;
  } catch {}
}

if (!ytdlp) {
  record("yt-dlp متنصب", false, "مش موجود — التنصيب: winget install yt-dlp");
} else {
  try {
    const parts = ytdlp.split(" ");
    const { stdout } = await exec(
      parts[0],
      [...parts.slice(1), "--list-subs", "--skip-download", `https://www.youtube.com/watch?v=${id}`],
      { timeout: 60000, maxBuffer: 10 * 1024 * 1024 },
    );
    const langs = stdout.split("\n").filter((l) => /^[a-z]{2}(-[A-Za-z]+)?\s/.test(l.trim()));
    record("yt-dlp بيشوف الترجمات", langs.length > 0, `${langs.length} لغة`);
    console.log(stdout.split("\n").slice(0, 14).map((l) => "     " + l).join("\n"));
  } catch (e) {
    record("yt-dlp بيشوف الترجمات", false, String(e.stderr || e.message).split("\n")[0]);
  }
}

// ─── الخلاصة ─────────────────────────────────────────────────────────────
console.log(`\n${"=".repeat(62)}\n\x1b[1mالخلاصة\x1b[0m\n`);

const winners = results.filter((r) => r.ok && r.detail.includes("🎉"));
if (winners.length) {
  console.log(`\x1b[32m✅ في طريقة شغالة من غير أي dependency:\x1b[0m`);
  winners.forEach((w) => console.log(`   → ${w.name}`));
  console.log(`\n   يعني نغيّر fetchPage بس — الـ 66 assertion هتفضل زي ما هي.`);
} else if (ytdlp) {
  console.log(`\x1b[33m⚠️  كل الطرق المباشرة فشلت، بس yt-dlp متنصب وشغال.\x1b[0m`);
  console.log(`   → الحل: yt-dlp كـ backend للـ transcripts.`);
} else {
  console.log(`\x1b[31m🔴 كل الطرق فشلت و yt-dlp مش متنصب.\x1b[0m`);
  console.log(`   → التنصيب الأول: winget install yt-dlp`);
}
