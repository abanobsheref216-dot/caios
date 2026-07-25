/**
 * CAIOS shared — Social Dashboard renderer
 *
 * دالة **نقية**: بتاخد ردود SocialBu زي ما هي وبترجّع markdown.
 * مفيش نداءات شبكة، مفيش قراية ملفات، مفيش `new Date()` جوّه —
 * الوقت بيتمرّر من بره عشان المخرج يبقى قابل للاختبار بالظبط.
 *
 * ─────────────────────────────────────────────────────────────
 * 🔴 القاعدة اللي البناء كله قايم عليها:
 *
 *     «مش متاح» ≠ «صفر»
 *
 * لينكدإن **مش بيرجّع صف أصلاً** في `get_account_metrics`.
 * تويتر و TikTok و YouTube بيرجّعوا `value: 0` — ودي أصفار **حقيقية**
 * (حسابات جديدة). لو اتعرضوا بنفس الشكل، الداشبورد بتكذب على حالة
 * منهم: يا بتقول إن لينكدإن مالوش متابعين (وهو عنده)، يا بتخفي إن
 * الحسابات الجديدة فاضية فعلاً.
 *
 * ده درس سيشن 09 (`0` مش زي `null`) على مستوى واجهة كاملة.
 * ─────────────────────────────────────────────────────────────
 */

/**
 * خريطة المنصات.
 *
 * ⚠️ `followerMetric` = اسم المقياس اللي بيمثّل «الجمهور» على المنصة دي.
 * الأسماء **مش موحّدة** بين المنصات — فيسبوك بيقول `fans`، يوتيوب بيقول
 * `subscribers`، والباقي `followers`. لو اتقرا الاسم الغلط، الرد بيرجع
 * سليم والحقل بيبقى مفقود، فتبان المنصة «مش متاحة» وهي شغالة.
 *
 * `followerMetric: null` معناها: **المنصة دي متعرفش ترجّع الرقم ده خالص.**
 * مش «لسه مجبناهوش» — مقفول من ناحية المنصة، والسبب في `unavailableReason`.
 */
export const PLATFORM_SPEC = {
  "instagram.api": {
    label: "Instagram",
    emoji: "📸",
    followerMetric: "followers",
  },
  "facebook.page": {
    label: "Facebook",
    emoji: "👥",
    followerMetric: "fans", // 🔴 مش "followers"
  },
  "twitter.profile": {
    label: "X (Twitter)",
    emoji: "🐦",
    followerMetric: "followers",
  },
  "tiktok.profile": {
    label: "TikTok",
    emoji: "🎵",
    followerMetric: "followers",
  },
  "google.youtube": {
    label: "YouTube",
    emoji: "▶️",
    followerMetric: "subscribers", // 🔴 مش "followers"
  },
  "linkedin.profile": {
    label: "LinkedIn",
    emoji: "💼",
    followerMetric: null,
    unavailableReason:
      "الإحصائيات مقفولة — محتاجة Community Management API (كيان قانوني مسجّل)",
  },
};

/** أكواد الدول اللي ظهرت فعلاً. أي كود مش هنا بيتعرض خام — مش بيتخمّن. */
const COUNTRY_NAMES = {
  IN: "🇮🇳 الهند", EG: "🇪🇬 مصر", UZ: "🇺🇿 أوزبكستان", IQ: "🇮🇶 العراق",
  TR: "🇹🇷 تركيا", KE: "🇰🇪 كينيا", ET: "🇪🇹 إثيوبيا", PK: "🇵🇰 باكستان",
  TN: "🇹🇳 تونس", LB: "🇱🇧 لبنان", TJ: "🇹🇯 طاجيكستان", SY: "🇸🇾 سوريا",
  DZ: "🇩🇿 الجزائر", MA: "🇲🇦 المغرب", BR: "🇧🇷 البرازيل", MX: "🇲🇽 المكسيك",
  AE: "🇦🇪 الإمارات", CD: "🇨🇩 الكونغو", KG: "🇰🇬 قيرغيزستان", ID: "🇮🇩 إندونيسيا",
  UG: "🇺🇬 أوغندا", YE: "🇾🇪 اليمن", DO: "🇩🇴 الدومينيكان", RW: "🇷🇼 رواندا",
  PS: "🇵🇸 فلسطين", NP: "🇳🇵 نيبال", DE: "🇩🇪 ألمانيا",
};

const GENDER_LABELS = { M: "ذكر", F: "أنثى", U: "غير محدّد" };

const countryName = (code) => COUNTRY_NAMES[code] || code;

/**
 * بيحوّل `latest[]` بتاع حساب واحد لـ Map من النوع للقيمة.
 * بيحافظ على `0` كقيمة صحيحة — مفيش `||` ولا `??` هنا عن قصد.
 */
function indexLatest(latest) {
  const map = new Map();
  for (const row of latest || []) {
    if (row && typeof row.type === "string") {
      map.set(row.type, { value: row.value, timestamp: row.timestamp });
    }
  }
  return map;
}

/**
 * بيقرا مقياس الجمهور لحساب واحد ويرجّع **حالة** مش رقم.
 *
 * @returns {{state: "ok"|"unavailable", value?: number, reason?: string, timestamp?: string}}
 */
export function readFollowers(account, metricsByAccount) {
  const spec = PLATFORM_SPEC[account.type];

  // منصة معروفة بس مقفولة من ناحيتها (لينكدإن)
  if (spec && spec.followerMetric === null) {
    return { state: "unavailable", reason: spec.unavailableReason };
  }

  // منصة مش في الخريطة — منقولش رقم مش متأكدين منه
  if (!spec) {
    return { state: "unavailable", reason: `منصة مش معروفة للـ renderer: ${account.type}` };
  }

  const entry = metricsByAccount.get(account.id);

  // 🔴 الحالة دي هي بالظبط اللي القاعدة موجودة عشانها:
  // مفيش صف للحساب ده خالص في الرد — مش صفر، مفيش بيانات.
  if (!entry) {
    return { state: "unavailable", reason: "مفيش صف للحساب ده في رد الإحصائيات" };
  }

  const metric = entry.get(spec.followerMetric);
  if (!metric || typeof metric.value !== "number") {
    return {
      state: "unavailable",
      reason: `المقياس "${spec.followerMetric}" مش موجود في الرد`,
    };
  }

  // ✅ هنا `0` بتعدّي كقيمة صحيحة — ودي النقطة.
  return { state: "ok", value: metric.value, timestamp: metric.timestamp };
}

/** بيجمع صفوف الإحصائيات في Map<account_id, Map<type, {value,timestamp}>> */
function indexMetrics(metricsResponse) {
  const byAccount = new Map();
  for (const row of metricsResponse?.data || []) {
    if (row && row.account_id != null) {
      byAccount.set(row.account_id, indexLatest(row.latest));
    }
  }
  return byAccount;
}

/** بيستخرج التوزيعات (`followers_by_country/EG` → {EG: 48}) */
function extractBreakdown(entry, prefix) {
  const out = [];
  if (!entry) return out;
  for (const [type, { value }] of entry) {
    if (type.startsWith(prefix + "/")) {
      out.push({ key: type.slice(prefix.length + 1), value });
    }
  }
  return out.sort((a, b) => b.value - a.value);
}

const esc = (s) => String(s ?? "").replace(/\|/g, "\\|");

/** بيقصّ النص للعرض في جدول من غير ما يكسر السطر */
function preview(text, max = 70) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, max - 1) + "…";
}

// ─── الأقسام ──────────────────────────────────────────────────────────────

function renderFollowersTable(accounts, metricsByAccount) {
  const lines = [
    "## 📈 المتابعين",
    "",
    "| المنصة | العدد | ملاحظة |",
    "|---|---:|---|",
  ];

  let unavailableCount = 0;

  for (const acc of accounts) {
    const spec = PLATFORM_SPEC[acc.type];
    const label = `${spec?.emoji || "•"} ${spec?.label || acc.type}`;
    const res = readFollowers(acc, metricsByAccount);

    if (res.state === "unavailable") {
      unavailableCount++;
      // 🔴 شرطة مش صفر — والسبب مكتوب جنبها
      lines.push(`| ${esc(label)} | — | 🔒 ${esc(res.reason)} |`);
    } else {
      const note = res.value === 0 ? "صفر حقيقي — الحساب لسه جديد" : "";
      lines.push(`| ${esc(label)} | ${res.value} | ${esc(note)} |`);
    }
  }

  lines.push("");
  lines.push(
    `> **—** معناها *مش متاح* (مفيش بيانات)، و **0** معناها *صفر حقيقي* (فيه بيانات وبتقول صفر).`
  );
  if (unavailableCount > 0) {
    lines.push(`> ${unavailableCount} منصة مش بترجّع الرقم ده — الخانة اتسابت فاضية مش اتمليت بصفر.`);
  }

  return lines.join("\n");
}

function renderAudience(accounts, metricsByAccount) {
  const blocks = [];

  for (const acc of accounts) {
    const entry = metricsByAccount.get(acc.id);
    const countries = extractBreakdown(entry, "followers_by_country");
    const ages = extractBreakdown(entry, "followers_by_gender_age");
    if (countries.length === 0 && ages.length === 0) continue;

    const spec = PLATFORM_SPEC[acc.type];
    const name = `${spec?.emoji || "•"} ${spec?.label || acc.type}`;
    blocks.push(`### ${name} — توزيع الجمهور`);

    if (countries.length) {
      const total = countries.reduce((s, c) => s + c.value, 0);
      blocks.push("");
      blocks.push("| الدولة | العدد | % |");
      blocks.push("|---|---:|---:|");
      for (const c of countries.slice(0, 10)) {
        const pct = total > 0 ? ((c.value / total) * 100).toFixed(1) : "—";
        blocks.push(`| ${esc(countryName(c.key))} | ${c.value} | ${pct}% |`);
      }
      if (countries.length > 10) {
        const rest = countries.slice(10).reduce((s, c) => s + c.value, 0);
        blocks.push(`| *…${countries.length - 10} دولة تانية* | ${rest} | |`);
      }
      blocks.push("");
    }

    if (ages.length) {
      // بنجمع على الفئة العمرية عبر الأجناس — التفصيل الكامل تحت
      const byAge = new Map();
      for (const a of ages) {
        const [bracket, gender] = a.key.split("_");
        if (!byAge.has(bracket)) byAge.set(bracket, { total: 0, genders: {} });
        const slot = byAge.get(bracket);
        slot.total += a.value;
        slot.genders[gender] = (slot.genders[gender] || 0) + a.value;
      }
      const sorted = [...byAge.entries()].sort((a, b) => b[1].total - a[1].total);

      blocks.push("| الفئة العمرية | العدد | التفصيل |");
      blocks.push("|---|---:|---|");
      for (const [bracket, slot] of sorted) {
        const detail = Object.entries(slot.genders)
          .map(([g, v]) => `${GENDER_LABELS[g] || g}: ${v}`)
          .join(" · ");
        blocks.push(`| ${esc(bracket)} | ${slot.total} | ${esc(detail)} |`);
      }
      blocks.push("");
      blocks.push(
        "> ⚠️ إنستجرام بيرجّع الجنس **غير محدّد** لجزء كبير من المتابعين — " +
          "مجموع الأجناس مش لازم يساوي إجمالي المتابعين."
      );
      blocks.push("");
    }
  }

  if (blocks.length === 0) return "";
  return ["## 🌍 الجمهور", "", ...blocks].join("\n");
}

/**
 * جدول حدود النشر — **بيتقرا من `list_accounts` الحي**، مش مكتوب بالإيد.
 * لو SocialBu غيّر حد، الجدول بيتغيّر لوحده.
 */
function renderLimits(accounts) {
  const lines = [
    "## ✍️ حدود النشر",
    "",
    "| المنصة | أقصى حروف | ميديا إجبارية | أقصى مرفقات |",
    "|---|---:|---|---:|",
  ];

  const sorted = [...accounts].sort(
    (a, b) => (a.post_maxlength ?? 0) - (b.post_maxlength ?? 0)
  );

  for (const acc of sorted) {
    const spec = PLATFORM_SPEC[acc.type];
    const label = `${spec?.emoji || "•"} ${spec?.label || acc.type}`;
    const len = typeof acc.post_maxlength === "number" ? acc.post_maxlength : "—";
    const media = acc.post_media_required ? "🔴 آه" : "❌";
    const att = typeof acc.max_attachments === "number" ? acc.max_attachments : "—";
    lines.push(`| ${esc(label)} | ${len} | ${media} | ${att} |`);
  }

  // تحذير تويتر بيتولّد من البيانات مش مكتوب ثابت
  const x = accounts.find((a) => a.type === "twitter.profile");
  if (x) {
    const sub = x.extra_data?.subscription_type;
    if (sub === "None" || sub == null) {
      lines.push("");
      lines.push(
        `> 🔴 **تويتر: ${x.post_maxlength} حرف حقيقي ومفيش تمديد** ` +
          `(\`subscription_type: ${sub === "None" ? '"None"' : "مش موجود"}\`). ` +
          "أي محتوى أطول لازم `threaded_replies`."
      );
    }
  }

  const shortest = sorted.find((a) => typeof a.post_maxlength === "number");
  if (shortest) {
    lines.push("");
    lines.push(
      `> **يعني «نفس البوست على كل المنصات» مستحيل كنص واحد** — ` +
        `أقصر حد هو ${shortest.post_maxlength} حرف، وفيه منصات بترفض النشر من غير ميديا.`
    );
  }

  return lines.join("\n");
}

function renderPosts(title, items, emptyNote) {
  const lines = [`## ${title}`, ""];

  if (!items || items.length === 0) {
    lines.push(`*${emptyNote}*`);
    return lines.join("\n");
  }

  lines.push("| التاريخ | المنصة | المحتوى | رابط |");
  lines.push("|---|---|---|---|");
  for (const p of items) {
    const when = p.published_at || p.publish_at || "—";
    const platform = p.account_type || "—";
    const link = p.permalink ? `[فتح](${p.permalink})` : "—";
    lines.push(
      `| ${esc(when)} | ${esc(platform)} | ${esc(preview(p.content))} | ${link} |`
    );
  }
  return lines.join("\n");
}

// ─── المخرج الرئيسي ───────────────────────────────────────────────────────

/**
 * @param {object} input
 * @param {Array}  input.accounts   رد `list_accounts` زي ما هو
 * @param {object} input.metrics    رد `get_account_metrics` زي ما هو
 * @param {Array}  [input.published] رد `list_posts type:"published"` → `.items`
 * @param {Array}  [input.scheduled] رد `list_posts type:"scheduled"` → `.items`
 * @param {string} input.generatedAt  الوقت — بيتمرّر عشان الدالة تفضل نقية
 * @param {string} [input.range]      مدى تاريخ الإحصائيات
 * @returns {string} markdown
 */
export function buildDashboard({
  accounts = [],
  metrics = {},
  published = [],
  scheduled = [],
  generatedAt,
  range,
}) {
  if (!generatedAt) {
    throw new Error("generatedAt مطلوب — الدالة نقية ومبتقراش الساعة لوحدها");
  }

  const metricsByAccount = indexMetrics(metrics);
  const active = accounts.filter((a) => a.active !== false);

  const header = [
    "# 📊 Social Media Dashboard",
    "",
    `*آخر تحديث: ${generatedAt}*`,
    range ? `*مدى الإحصائيات: ${range}*` : null,
    "",
    `**${active.length} منصة نشطة** · ${published.length} منشور متنشور · ${scheduled.length} مجدول`,
  ]
    .filter((l) => l !== null)
    .join("\n");

  /**
   * ⚠️ الأقسام الفاضية بتتشال **هي والفاصل بتاعها**.
   * لو سبنا الفاصل، الداشبورد بيبقى فيها `---` ورا `---` من غير محتوى —
   * وده بيبان كأنه قسم اتكسر مش قسم مش موجود.
   */
  const blocks = [
    header,
    renderFollowersTable(active, metricsByAccount),
    renderAudience(active, metricsByAccount),
    renderLimits(active),
    renderPosts("📮 سجل النشر", published, "مفيش منشورات متنشورة من SocialBu."),
    renderPosts("📅 المجدول", scheduled, "مفيش حاجة مجدولة."),
    ["## 🔗 مرتبط بـ", "", "[[MOC-Social]] | [[SESSION_13_learned]] | [[SESSION_12_learned]]"].join("\n"),
  ].filter((b) => typeof b === "string" && b.trim() !== "");

  // السطور الفاضية جوّه كل block **مقصودة** — CommonMark بيطلب سطر فاضي
  // قبل أي جدول وبعد أي header، ومن غيره Obsidian بيرندره كنص عادي.
  return blocks.join("\n\n---\n\n") + "\n";
}
