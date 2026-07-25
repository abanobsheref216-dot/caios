/**
 * CAIOS — طبقة الواجهة المشتركة (theme + i18n + 3D)
 *
 * ─────────────────────────────────────────────────────────────
 * الملف ده **نصوص بس** — مفيش `fs` ولا `process` ولا أي منطق أعمال.
 * بيصدّر CSS وJS كسلاسل نصية بتتحقن في الصفحتين (لوحة التحكم
 * وصفحة About) عشان الاتنين يبقوا بنفس الثيم ونفس محرك الترجمة
 * ونفس تأثيرات الـ 3D من غير تكرار.
 *
 * ليه سلاسل نصية مش ملفات static؟ السيرفر (`bin/dashboard-control.js`)
 * مبني عمداً على `http` بس من غير أي تبعية — مفيش طبقة static file
 * serving. حقن النص في الـ HTML بيحافظ على المبدأ ده.
 *
 * 🔴 قاعدة الـ 3D: تأثيرات CSS 3D هي **الأساس** وشغالة دايماً أوفلاين.
 *    خلفية WebGL (Three.js من CDN) **تحسين اختياري** — لو التحميل فشل
 *    (مفيش نت)، الصفحة بتفضل شغالة بالكامل بخلفية CSS متدرجة.
 *    الداشبورد أداة تشخيص محلية؛ ميصحش تعتمد على الشبكة.
 * ─────────────────────────────────────────────────────────────
 */

// ─── قاموس الترجمة ───────────────────────────────────────────────────────
// المفتاح إنجليزي وصفي، والقيمة { ar, en }. أي مفتاح ناقص بيرجع المفتاح
// نفسه (مش نص فاضي) عشان النقص يبان بدل ما يختفي بصمت.

export const I18N = {
  // ── عام / هيكل ──
  appTitle: { ar: "CAIOS — لوحة التحكم", en: "CAIOS — Control Dashboard" },
  appSubtitle: {
    ar: "التعديلات هنا بتتكتب فعلياً في ملفات البنية التحتية — مفيش معاينة.",
    en: "Changes here are written directly to real infrastructure files — nothing is a preview.",
  },
  appSubtitleTip: {
    ar: "اللوحة دي مش شكل بس — كل زرار وكل checkbox بيعدّل ملف حقيقي جوّه مجلد المشروع فوراً. مفيش خطوة 'حفظ' منفصلة.",
    en: "This panel is not cosmetic — every button and checkbox edits a real file inside the project folder immediately. There is no separate 'save' step.",
  },
  connected: { ar: "متصل", en: "Connected" },
  lastUpdate: { ar: "آخر تحديث", en: "Last update" },
  aboutNav: { ar: "عن المشروع", en: "About & Setup" },
  backToDashboard: { ar: "رجوع للوحة التحكم", en: "Back to dashboard" },
  themeToggle: { ar: "تبديل الوضع الليلي/النهاري", en: "Toggle light/dark mode" },
  langToggle: { ar: "Switch to English", en: "التبديل للعربية" },
  loading: { ar: "جاري التحميل…", en: "Loading…" },
  save: { ar: "حفظ", en: "Save" },
  cancel: { ar: "إلغاء", en: "Cancel" },
  delete: { ar: "حذف", en: "Delete" },
  add: { ar: "إضافة", en: "Add" },
  update: { ar: "تحديث", en: "Update" },
  enable: { ar: "تفعيل", en: "Enable" },
  disable: { ar: "تعطيل", en: "Disable" },
  enabled: { ar: "مفعّل", en: "Enabled" },
  disabled: { ar: "معطّل", en: "Disabled" },
  none: { ar: "مفيش", en: "None" },
  notes: { ar: "ملاحظات", en: "Notes" },
  tags: { ar: "تاجز", en: "Tags" },
  category: { ar: "تصنيف", en: "Category" },

  // ── الحالة العامة ──
  secOverview: { ar: "الحالة العامة", en: "System Overview" },
  secOverviewTip: {
    ar: "لقطة حية لأهم مؤشرات البنية التحتية: هل العمال شغالين، هل فيه شغل مش متسجّل في git، هل الذاكرة فاضت السقف، وحالة Brain الحالية.",
    en: "A live snapshot of the key infrastructure signals: are the workers running, is there uncommitted work in git, has memory exceeded its ceiling, and what Brain's current state is.",
  },
  cardMode: { ar: "الوضع", en: "Mode" },
  cardModeTip: {
    ar: "solo = مفيش عمال متاحين، Claude بيشتغل لوحده. team = العمال ردّوا، Claude بيوزّع بس مبيكتبش كود. blocked = المفروض فيه عمال ومش رادين — وقف وبلّغ.",
    en: "solo = no workers available, Claude works alone. team = workers responded, Claude delegates but writes no product code. blocked = workers were expected but did not respond — stop and report.",
  },
  cardGitTip: {
    ar: "عدد الملفات المعدّلة/الجديدة اللي لسه مش متسجّلة بـ commit. تفاصيل كاملة تحت في قسم git.",
    en: "How many modified/new files are not yet committed. Full details in the git section below.",
  },
  branch: { ar: "فرع", en: "Branch" },
  changedFiles: { ar: "ملفات معدّلة", en: "Changed files" },
  clean: { ar: "نضيف", en: "clean" },
  cardContextTip: {
    ar: "الملف اللي بيتقرا في بداية كل سيشن — لازم يفضل تحت 300 سطر. لو فوق، شغّل تقسيم context.md من قسم الإجراءات.",
    en: "The file read at the start of every session — it must stay under 300 lines. If it exceeds that, run the context.md split from the Actions section.",
  },
  lines: { ar: "سطر", en: "lines" },
  overLimit: { ar: "فوق سقف 300", en: "over the 300 limit" },
  underLimit: { ar: "تحت السقف", en: "under the limit" },
  cardExecution: { ar: "Brain — execution", en: "Brain — execution" },
  cardExecutionTip: {
    ar: "مين بيتحكم في التنفيذ دلوقتي: idle (مفيش مهمة)، claude-solo (Claude لوحده)، team-partial (عمال معيّنين بالاسم)، team (توزيع كامل).",
    en: "Who controls execution right now: idle (no task), claude-solo (Claude alone), team-partial (specific named workers), team (full delegation).",
  },
  cardProjects: { ar: "البروجيكتس", en: "Projects" },
  noProjects: { ar: "مفيش بروجيكتس لسه", en: "No projects yet" },

  // ── التوكنز ──
  secTokens: { ar: "استهلاك التوكنز", en: "Token Consumption" },
  secTokensTip: {
    ar: "تقدير تقريبي (مش عدّاد رسمي من Anthropic) لعدد التوكنز اللي بتتحقن مع كل رسالة/سيشن من CLAUDE.md وملفات الذاكرة اللي البروتوكول بيقول اقراها كل سيشن. الهدف: تشوف الأثر الحقيقي لأي ضغط بتعمله على طول.",
    en: "A rough estimate (not an official Anthropic counter) of the tokens injected with every message/session from CLAUDE.md and the memory files the protocol says to read each session. The point: see the real impact of any compression immediately.",
  },
  total: { ar: "الإجمالي", en: "Total" },
  tokensApprox: { ar: "توكن تقريباً", en: "tokens approx." },
  target: { ar: "هدف", en: "target" },
  tokenGreen: { ar: "تحت الهدف — تمام.", en: "Under target — all good." },
  tokenYellow: { ar: "قريب من الهدف — يستاهل ضغط.", en: "Close to target — worth compressing." },
  tokenRed: { ar: "فوق الهدف بوضوح — اضغط الزرار تحت.", en: "Clearly over target — use the button below." },
  reduceNow: { ar: "قلل الاستهلاك دلوقتي", en: "Reduce consumption now" },
  reduceTip: {
    ar: "ضغط آمن (مسافات/أسطر فاضية زيادة بس، مفيش لمس للمعنى) على CLAUDE.md وأخواتها + أرشفة الأقسام القديمة في memory/context.md. بياخد نسخة احتياطية أول مرة بس.",
    en: "Safe compression (extra whitespace/blank lines only, meaning untouched) on CLAUDE.md and siblings + archiving old sections in memory/context.md. Takes a backup on first run only.",
  },
  tierAlways: { ar: "كل رسالة", en: "every message" },
  tierSession: { ar: "كل سيشن", en: "every session" },
  tierReference: { ar: "عند الحاجة", en: "on demand" },
  noTrackedFiles: { ar: "مفيش ملفات متتبَّعة موجودة", en: "No tracked files present" },
  needsSemantic: {
    ar: "الملفات دي كبيرة أوي على ضغط المسافات لوحده — اطلب من Claude يضغطها بمعنى محفوظ:",
    en: "These files are too large for whitespace compression alone — ask Claude to compress them semantically:",
  },
  compressing: { ar: "بيضغط ويؤرشف…", en: "Compressing and archiving…" },
  before: { ar: "قبل", en: "Before" },
  after: { ar: "بعد", en: "After" },
  saved: { ar: "وفّرنا تقريباً", en: "Saved approx." },
  filesChanged: { ar: "ملفات اتغيّرت", en: "Files changed" },
  noneWereCompressed: { ar: "مفيش (كانت مضغوطة أصلاً)", en: "none (already compressed)" },
  contextArchive: { ar: "أرشفة context.md", en: "context.md archiving" },
  ok: { ar: "تمام", en: "OK" },
  failed: { ar: "فشلت", en: "failed" },
  stillNeedsSemantic: { ar: "لسه محتاج ضغط دلالي", en: "Still needs semantic compression" },

  // ── Brain ──
  secWorkers: { ar: "Brain — العمال", en: "Brain — Workers" },
  secWorkersTip: {
    ar: "Brain هو نظام تنسيق الشغل بين Claude وعمال خارجيين (Cursor، Codex، Antigravity). كل عامل ليه ملف مهمة بيوصف شغله الحالي.",
    en: "Brain coordinates work between Claude and external workers (Cursor, Codex, Antigravity). Each worker has a task file describing its current job.",
  },

  // ── السوشيال ──
  secSocial: { ar: "السوشيال ميديا — SocialBu", en: "Social Media — SocialBu" },
  secSocialTip: {
    ar: "النشر والإحصائيات الحقيقية بتمر بـ SocialBu (connector متوصّل بـ Claude مباشرة). اللقطة هنا بيكتبها Claude لما يتطلب منه يحدّثها — الداشبورد نفسه معندوش مفتاح SocialBu.",
    en: "Real publishing and stats go through SocialBu (a connector wired directly to Claude). The snapshot here is written by Claude when asked to refresh it — the dashboard itself holds no SocialBu key.",
  },
  noSnapshot: {
    ar: "مفيش لقطة SocialBu لسه — اطلب من Claude يحدّثها.",
    en: "No SocialBu snapshot yet — ask Claude to refresh it.",
  },
  snapshotTip: {
    ar: "لقطة بتتكتب لما تطلب من Claude يحدّثها — مش نداء حي كل ما تفتح الداشبورد، لأن سيرفر الداشبورد نفسه معندوش مفتاح SocialBu.",
    en: "A snapshot written when you ask Claude to refresh it — not a live call on each page load, because the dashboard server holds no SocialBu key.",
  },
  account: { ar: "الحساب", en: "Account" },
  charLimit: { ar: "حد الحروف", en: "Char limit" },
  noStats: { ar: "مفيش إحصائيات متاحة", en: "No stats available" },
  connectedState: { ar: "متصل", en: "connected" },
  disconnectedState: { ar: "غير متصل", en: "disconnected" },
  noAccountsInSnapshot: { ar: "مفيش حسابات في اللقطة", en: "No accounts in the snapshot" },
  inactive: { ar: "غير نشطة", en: "inactive" },

  // ── طلبات النشر ──
  secPublish: { ar: "طلبات النشر", en: "Publish Requests" },
  secPublishTip: {
    ar: "لما تطلب من Claude ينشر حاجة، هو بيكتب طلب كامل (النص، المنصة، الميديا، عدد الحروف) هنا بحالة معلّق — مش بينشر على طول. وافق على الطلب من هنا، وClaude هيتأكد وينشره فعلي أول ما تكلمه تاني.",
    en: "When you ask Claude to publish something, it writes a full request here (text, platform, media, character count) in pending state — it does not publish immediately. Approve it here, and Claude will verify and actually publish it next time you talk.",
  },
  noRequests: { ar: "مفيش طلبات نشر لسه.", en: "No publish requests yet." },
  approve: { ar: "موافقة", en: "Approve" },
  reject: { ar: "رفض", en: "Reject" },
  chars: { ar: "الحروف", en: "Characters" },
  error: { ar: "خطأ", en: "Error" },
  stPending: { ar: "معلّق", en: "Pending" },
  stApproved: { ar: "موافَق عليه", en: "Approved" },
  stRejected: { ar: "مرفوض", en: "Rejected" },
  stPublished: { ar: "اتنشر", en: "Published" },
  stFailed: { ar: "فشل", en: "Failed" },

  // ── MCP servers ──
  secMcp: { ar: "MCP Servers", en: "MCP Servers" },
  secMcpTip: {
    ar: "الأدوات المسجّلة في config/claude_desktop_config.json — دي اللي بتدّي Claude القدرة يتعامل مع Obsidian، يوتيوب، البحث، وأدوات الداشبورد دي نفسها.",
    en: "The tools registered in config/claude_desktop_config.json — these give Claude the ability to work with Obsidian, YouTube, search, and this dashboard's own tools.",
  },
  noServers: { ar: "مفيش servers مسجّلة", en: "No servers registered" },

  // ── Connectors ──
  secConnectors: { ar: "Connectors — التحكم والتفاصيل", en: "Connectors — Control & Details" },
  secConnectorsTip: {
    ar: "نوعين: mcp (سيرفرات محلية من ملف الإعداد) و app (connectors حساب Cowork زي Figma وGmail وNotion — بتتدار من شاشة Settings→Connectors، مفيش ملف محلي يعرضها فبتتسجّل هنا يدوي). التفعيل/التعطيل هنا تسجيل نية بس.",
    en: "Two kinds: mcp (local servers from the config file) and app (Cowork account connectors like Figma, Gmail, Notion — managed from Settings→Connectors; no local file exposes them, so they are registered here manually). Enabling/disabling here records intent only.",
  },
  addConnectorName: {
    ar: "اسم connector من شاشة Settings→Connectors (مثال: Figma)",
    en: "Connector name from Settings→Connectors (e.g. Figma)",
  },
  addConnectorNameTip: {
    ar: "اكتب الاسم بالظبط زي ما ظاهر في شاشة Settings→Connectors جوّه Cowork. ده بيسجّله كـ connector نوع app هنا للمتابعة بس.",
    en: "Type the name exactly as it appears in Cowork's Settings→Connectors screen. This registers it as an app-type connector here for tracking only.",
  },
  addConnectorCategory: {
    ar: "تصنيف (اختياري: design, dev, productivity…)",
    en: "Category (optional: design, dev, productivity…)",
  },
  addConnectorCategoryTip: {
    ar: "كلمة حرة لتصنيف الـ connector — بتساعدك تلاقيه بسرعة أو تربطه بمهام مجدولة من نفس النوع. اختياري تمامًا.",
    en: "A free-form word to classify the connector — helps you find it fast or group it with similar scheduled tasks. Entirely optional.",
  },
  addConnectorBtn: { ar: "إضافة connector", en: "Add connector" },
  addConnectorBtnTip: {
    ar: "ده بيسجّل الاسم هنا بس للمتابعة والتصنيف والربط بمهام مجدولة — مش بيضيف الاتصال الفعلي. الإضافة/الحذف الحقيقي من شاشة Settings→Connectors في Cowork.",
    en: "This registers the name here only, for tracking, classification and linking to scheduled tasks — it does not create the actual connection. Real add/remove happens in Cowork's Settings→Connectors.",
  },
  noConnectors: {
    ar: "مفيش connectors مسجّلة — ضيف واحد فوق.",
    en: "No connectors registered — add one above.",
  },
  connSrcAppTip: {
    ar: "connector حساب Cowork (زي Figma/Gmail/Notion) — متسجّل هنا يدوي للمتابعة بس، مفيش ملف محلي يعكسه.",
    en: "A Cowork account connector (like Figma/Gmail/Notion) — registered here manually for tracking only; no local file mirrors it.",
  },
  connSrcMcpTip: {
    ar: "سيرفر MCP محلي مسجّل في config/claude_desktop_config.json.",
    en: "A local MCP server registered in config/claude_desktop_config.json.",
  },
  connEnabledTip: {
    ar: "مفعّل — تسجيل نية بس. لو ده connector نوع app، التفعيل/التعطيل الفعلي من شاشة Settings→Connectors في Cowork.",
    en: "Enabled — intent only. For an app-type connector, real enable/disable happens in Cowork's Settings→Connectors.",
  },
  connDisabledTip: {
    ar: "معطّل هنا — Claude المفروض يحترم ده ومايستخدموش في مهمة جديدة إلا لو قلتله صراحة إنك عايز تستخدمه رغم كده.",
    en: "Disabled here — Claude should respect this and not use it in new work unless you explicitly say you want it anyway.",
  },
  connEnvTip: {
    ar: "أسماء متغيرات البيئة اللي السيرفر ده محتاجها — مش القيم نفسها، القيم في ملف تاني متجاهل من git.",
    en: "Names of the environment variables this server needs — not the values; those live in a separate git-ignored file.",
  },
  connNotesTip: {
    ar: "أي سياق حر تحب تفتكره عن الـ connector ده — بيتخزن في vault/automation/connectors.json.",
    en: "Any free-form context you want to remember about this connector — stored in vault/automation/connectors.json.",
  },
  connTagsTip: {
    ar: "تاجز مفصولة بفاصلة لتنظيم الـ connectors وربطها بمهام مجدولة بسهولة (مثال: social, dev).",
    en: "Comma-separated tags to organize connectors and link them to scheduled tasks easily (e.g. social, dev).",
  },
  connToggleTip: {
    ar: "بيغيّر علامة enabled هنا بس (نية محلية) — مفيش قطع/وصل اتصال فعلي.",
    en: "Flips the enabled flag here only (local intent) — no actual connect/disconnect happens.",
  },
  connSaveTip: {
    ar: "بيحفظ اللي كتبته في مربع الملاحظات وحقل التاجز فوق.",
    en: "Saves what you typed in the notes box and tags field above.",
  },
  connDeleteTip: {
    ar: "بيشيل الـ connector ده من التتبع المحلي هنا بس — مفيش قطع اتصال فعلي، ده لسه لازم من شاشة Settings→Connectors.",
    en: "Removes this connector from local tracking only — no actual disconnect; that still requires Settings→Connectors.",
  },
  connDeleteConfirm: {
    ar: "حذف الـ connector ده من القايمة هنا؟ (ده بس بيشيله من التتبع المحلي)",
    en: "Remove this connector from the list here? (This only removes local tracking.)",
  },
  noDefinitionYet: {
    ar: "مفيش تعريف جاهز للـ connector ده لسه — قول لـ Claude اسمه ووظيفته وهيضيفه هنا.",
    en: "No built-in definition for this connector yet — tell Claude its name and purpose and it will add one here.",
  },
  defWhat: { ar: "تعريفه", en: "What it is" },
  defWhy: { ar: "ليه محتاجه", en: "Why you need it" },
  defHow: { ar: "بيشتغل إزاي", en: "How it works" },

  // ── المهام المجدولة ──
  secScheduled: { ar: "مهام مجدولة", en: "Scheduled Tasks" },
  secScheduledTip: {
    ar: "تعريف مهمة هنا مبيشغّلش حاجة فورًا — ده 'طلب' بحالة معلّق. Claude بيقراه أول ما يتكلم أي سيشن عن automation، يربطه فعليًا بجدولة Cowork الحقيقية، وبيرجع يحدّث الحالة هنا. الأزرار هنا بتغيّر الحالة المحلية بس.",
    en: "Defining a task here does not run anything immediately — it is a 'request' in pending state. Claude reads it at the start of any automation conversation, links it to the real Cowork scheduler, and updates the status back here. Buttons here change local state only.",
  },
  stTaskName: { ar: "اسم المهمة…", en: "Task name…" },
  stTaskNameTip: {
    ar: "اسم قصير يميّز المهمة في القايمة تحت — مش بيتنفّذ، مجرد عنوان.",
    en: "A short name to identify the task in the list below — not executed, just a label.",
  },
  stSchedule: { ar: "الجدولة (مثال: كل يوم 8 الصبح)", en: "Schedule (e.g. every day at 8am)" },
  stScheduleTip: {
    ar: "اكتبها بأي صيغة واضحة — نص عادي أو cron expression. Claude هو اللي هيحوّلها للجدولة الفعلية لما يربط الطلب.",
    en: "Write it in any clear form — plain text or a cron expression. Claude converts it to the real schedule when linking the request.",
  },
  stDescription: {
    ar: "إيه المطلوب من Claude ينفّذه بالظبط…",
    en: "Exactly what Claude should do when it runs…",
  },
  stDescriptionTip: {
    ar: "ده الـ prompt الفعلي اللي Claude هيشغّله كل مرة المهمة تتنفّذ — اكتبه واضح ومحدد زي ما هتكلمه بيه في الشات.",
    en: "This is the actual prompt Claude runs each time the task fires — write it clearly and specifically, as you would in chat.",
  },
  stConnectorsUsed: { ar: "الـ connectors المستخدمة:", en: "Connectors used:" },
  stConnectorsUsedTip: {
    ar: "اختار أي connectors المهمة محتاجة تستخدمهم — Claude هيتأكد إنهم مفعّلين قبل ما يربط المهمة بالجدولة الحقيقية.",
    en: "Pick the connectors this task needs — Claude verifies they are enabled before linking the task to the real scheduler.",
  },
  stCreate: { ar: "إنشاء طلب جدولة", en: "Create schedule request" },
  stCreateTip: {
    ar: "ده بيكتب 'طلب' بحالة معلّق بس — مفيش تنفيذ فوري. الطلب بيفضل معلّق لحد ما تتكلم مع Claude وهو يربطه فعليًا بالجدولة الحقيقية.",
    en: "This writes a 'request' in pending state only — nothing runs yet. It stays pending until you talk to Claude and it links it to the real scheduler.",
  },
  stNoTasks: { ar: "مفيش مهام مجدولة لسه.", en: "No scheduled tasks yet." },
  stNoConnectors: { ar: "مفيش connectors متاحة", en: "No connectors available" },
  stStatusPending: { ar: "بانتظار الربط", en: "Awaiting link" },
  stStatusLinked: { ar: "مربوطة (شغالة)", en: "Linked (active)" },
  stStatusPaused: { ar: "متوقفة مؤقتًا", en: "Paused" },
  stStatusCancelled: { ar: "ملغاة", en: "Cancelled" },
  stStatusFailed: { ar: "فشل الربط", en: "Link failed" },
  stTipPending: {
    ar: "الطلب متكتب بس — Claude لسه ما ربطهوش بالجدولة الحقيقية. اتكلم معاه في أي سيشن جديدة عن automation عشان يشوفه ويربطه.",
    en: "The request is written but Claude has not linked it to the real scheduler yet. Mention automation in any new session so it picks it up and links it.",
  },
  stTipLinked: {
    ar: "الطلب مربوط فعليًا بمهمة حقيقية في جدولة Cowork وشغالة على المعاد.",
    en: "The request is linked to a real task in the Cowork scheduler and runs on schedule.",
  },
  stTipPaused: {
    ar: "موقّفة مؤقتًا. لو كانت مربوطة قبل كده، Claude محتاج يوقف المهمة الحقيقية المقابلة كمان لما يشوف الحالة دي.",
    en: "Temporarily paused. If it was linked before, Claude also needs to pause the corresponding real task when it sees this state.",
  },
  stTipCancelled: {
    ar: "ملغاة نهائيًا — لو كانت مربوطة، Claude محتاج يلغي المهمة الحقيقية المقابلة كمان.",
    en: "Permanently cancelled — if it was linked, Claude also needs to delete the corresponding real task.",
  },
  stTipFailed: {
    ar: "Claude حاول يربطها بالجدولة الحقيقية وفشل — شوف الملاحظة تحت لو فيه سبب.",
    en: "Claude tried to link it to the real scheduler and failed — check the note below for a reason.",
  },
  stConnTip: {
    ar: "الـ connectors اللي المهمة دي محتاجة تستخدمهم — Claude بيتأكد إنهم مفعّلين قبل الربط.",
    en: "The connectors this task needs — Claude verifies they are enabled before linking.",
  },
  stLinkedIdTip: {
    ar: "الـ id الحقيقي للمهمة في جدولة Cowork — ده اللي Claude بيستخدمه لو محتاج يعدّلها أو يلغيها.",
    en: "The real task id in the Cowork scheduler — this is what Claude uses to modify or delete it.",
  },
  stPause: { ar: "إيقاف مؤقت", en: "Pause" },
  stPauseTip: {
    ar: "بيغيّر الحالة هنا لموقوفة بس — لسه محتاج تتكلم مع Claude عشان يوقف المهمة الحقيقية المقابلة فعليًا.",
    en: "Changes the state here to paused only — you still need Claude to pause the actual task.",
  },
  stCancelTip: {
    ar: "بيغيّر الحالة هنا لملغاة بس — لسه محتاج تتكلم مع Claude عشان يلغي المهمة الحقيقية المقابلة فعليًا.",
    en: "Changes the state here to cancelled only — you still need Claude to delete the actual task.",
  },
  stRelink: { ar: "إعادة طلب الربط", en: "Request re-link" },
  stRelinkTip: {
    ar: "بيرجّعها معلّقة عشان Claude يشوفها تاني ويربطها (أو يعيد ربطها) بالجدولة الحقيقية.",
    en: "Sets it back to pending so Claude sees it again and links (or re-links) it to the real scheduler.",
  },
  stCancelRequest: { ar: "إلغاء الطلب", en: "Cancel request" },
  stCancelRequestTip: {
    ar: "لو غيّرت رأيك قبل ما Claude يربطها — بيلغي الطلب من غير ما يحصل ربط أصلاً.",
    en: "If you changed your mind before Claude linked it — cancels the request without any linking happening.",
  },

  // ── git ──
  secGit: { ar: "git", en: "git" },
  secGitTip: {
    ar: "حالة الفرع الحالي، الملفات المعدّلة الكاملة، آخر 8 commits، وإمكانية تعمل commit من هنا مباشرة. مفيش push من الداشبورد — ده متعمّد.",
    en: "Current branch state, the full list of modified files, the last 8 commits, and the ability to commit directly from here. No push from the dashboard — that is deliberate.",
  },
  commitPlaceholder: { ar: "رسالة الـ commit…", en: "Commit message…" },
  commitBtn: { ar: "Commit", en: "Commit" },
  commitTip: {
    ar: "بيعمل git add -A ثم git commit برسالتك. مفيش push — الكوميت بيفضل محلي على جهازك لحد ما تعمله push بنفسك.",
    en: "Runs git add -A then git commit with your message. No push — the commit stays local until you push it yourself.",
  },
  recentCommits: { ar: "آخر commits", en: "Recent commits" },
  noChanges: { ar: "نضيف — مفيش تعديلات", en: "Clean — no changes" },
  commitNeedsMsg: { ar: "اكتب رسالة commit", en: "Enter a commit message" },
  committed: { ar: "اتعمل commit", en: "Committed" },

  // ── vault ──
  secVault: { ar: "vault (Obsidian)", en: "Vault (Obsidian)" },
  secVaultTip: {
    ar: "إحصائيات سريعة على مخزن المعرفة — عدد الملاحظات، عدد بروجيكتس، وعدد ملاحظات الجلسات المتراكمة.",
    en: "Quick stats on the knowledge store — note count, project count, and accumulated session notes.",
  },
  vaultNotes: { ar: "ملاحظات", en: "Notes" },
  vaultProjects: { ar: "بروجيكتس", en: "Projects" },
  vaultSessions: { ar: "Session notes", en: "Session notes" },

  // ── إجراءات ──
  secActions: { ar: "إجراءات", en: "Actions" },
  secActionsTip: {
    ar: "سكربتات جاهزة بتتشغّل فعليًا بضغطة زرار. القايمة ثابتة (whitelist) — مفيش تنفيذ أوامر حرة من هنا حتى لو حاولت.",
    en: "Ready-made scripts that actually run on click. The list is a fixed whitelist — no arbitrary command execution from here, even if attempted.",
  },
  actMode: { ar: "فحص الوضع", en: "Check mode" },
  actModeTip: {
    ar: "بينادي العمال فعليًا ويحدد solo/team/blocked. بياخد ثانية أو اتنين لأنه نداء حقيقي مش قراية ملف.",
    en: "Actually probes the workers and decides solo/team/blocked. Takes a second or two because it is a real call, not a file read.",
  },
  actIntegrationTip: {
    ar: "يتأكد إن كل MCP server بيرد صح، وإن مفيش secrets متسربة في الملفات.",
    en: "Verifies every MCP server responds correctly and that no secrets leaked into tracked files.",
  },
  actQaTip: {
    ar: "فحوصات أمان وحالات حافة (path traversal، تصادم بيانات، إلخ).",
    en: "Security and edge-case checks (path traversal, data collisions, etc).",
  },
  actContext: { ar: "تقسيم context.md", en: "Split context.md" },
  actContextTip: {
    ar: "يقسم memory/context.md حسب علامة الحالة، ويأرشف اللي قدم.",
    en: "Splits memory/context.md by status marker and archives what has aged out.",
  },
  actDoctorTip: {
    ar: "يتأكد إن عمال CLI بيردّوا قبل أي محاولة توزيع مهام.",
    en: "Verifies the CLI workers respond before any attempt to delegate tasks.",
  },
  running: { ar: "بيشتغل", en: "Running" },

  // ── بروجيكت جديد ──
  secNewProject: { ar: "بروجيكت جديد", en: "New Project" },
  secNewProjectTip: {
    ar: "بيعمل فولدر بروجيكت (كود وداتا) + نوتة في الـ vault مربوطة بالـ graph.",
    en: "Creates a project folder (code and data) plus a note in the vault wired into the graph.",
  },
  projectName: { ar: "اسم البروجيكت", en: "Project name" },
  create: { ar: "إنشاء", en: "Create" },
  projectNeedsName: { ar: "اكتب اسم البروجيكت", en: "Enter a project name" },

  // ── TASKS ──
  secTasks: { ar: "TASKS.md", en: "TASKS.md" },
  secTasksTip: {
    ar: "قايمة المهام الحية. تعليمك على checkbox بيكتب فعليًا في الملف. تقدر كمان تضيف بند جديد تحت أي قسم موجود.",
    en: "The live task list. Ticking a checkbox writes to the file for real. You can also add a new item under any existing section.",
  },
  taskSection: { ar: "جزء من اسم القسم", en: "Part of the section name" },
  taskText: { ar: "نص البند الجديد…", en: "New item text…" },
  addTaskBtn: { ar: "إضافة بند", en: "Add item" },
  tasksEmpty: { ar: "TASKS.md فاضي أو مش موجود", en: "TASKS.md is empty or missing" },
  taskNeedsBoth: { ar: "اكتب اسم القسم ونص البند", en: "Enter both the section name and the item text" },

  footerNote: {
    ar: "لوحة تحكم CAIOS · نفس المنطق متاح لـ Claude عبر dashboard-mcp",
    en: "CAIOS Control Dashboard · the same logic is available to Claude via dashboard-mcp",
  },

  // ── مستويات الضغط ──
  level: { ar: "المستوى", en: "Level" },
  levelSafe: { ar: "آمن", en: "Safe" },
  levelMedium: { ar: "متوسط", en: "Medium" },
  levelUltra: { ar: "فائق", en: "Ultra" },
  levelSafeTip: {
    ar: "مسافات وأسطر فاضية زيادة بس. صفر تغيير في أي كلمة — أأمن حاجة، وأقل توفير.",
    en: "Extra whitespace and blank lines only. Not a single word changes — safest, smallest saving.",
  },
  levelMediumTip: {
    ar: "الآمن + نقل الأقسام المرجعية من CLAUDE.md لملف مرجع بيتقرا عند الحاجة. **مفيش أي فقدان** — كل حرف لسه موجود، بس مش بيتحمّل مع كل رسالة. ده أكبر مكسب حقيقي.",
    en: "Safe + moving reference sections out of CLAUDE.md into an on-demand reference file. **Nothing is lost** — every character still exists, it just isn't loaded with every message. This is the biggest real win.",
  },
  levelUltraTip: {
    ar: "المتوسط + شيل حشو لغوي بقواعد ثابتة + **تقسيم آخر session note**: الملخص والحالة بيفضلوا، والتفاصيل (75% من حجمها) بتروح ملف جنبها. الجوهر التقني كله محمي بالبنية.",
    en: "Medium + linguistic filler removal + **splitting the latest session note**: the summary and status stay, the details (75% of its size) move to a sibling file. All technical substance stays structurally protected.",
  },
  levelMax: { ar: "أقصى", en: "Max" },
  levelMaxTip: {
    ar: "الفائق + نقل **تفاصيل** أقسام الإجراءات من CLAUDE.md (القاعدة نفسها بتفضل مكانها، الشرح بيروح المرجع) + أرشفة القرارات المعمارية من context.md — دي موثّقة أصلاً في ARCHITECTURE.md فكنا بندفع تمنها مرتين. ⚠️ ده بيغيّر قاعدة موثّقة في CLAUDE.md عن الذاكرة، وكله قابل للعكس.",
    en: "Ultra + moving the **detail** of procedure sections out of CLAUDE.md (the rule itself stays in place, the how-to goes to the reference) + archiving architectural decisions from context.md — those are already documented in ARCHITECTURE.md, so we were paying for them twice. ⚠️ This changes a documented memory rule in CLAUDE.md, and all of it is reversible.",
  },
  ofSessionSplit: { ar: "تقسيم النوت", en: "note split" },
  ofDecisions: { ar: "أرشفة قرارات", en: "decisions archived" },
  projectedSaving: { ar: "التوفير المتوقع", en: "Projected saving" },
  ofCompression: { ar: "ضغط", en: "compression" },
  ofExternalize: { ar: "إخراج", en: "externalize" },
  sectionsToMove: { ar: "الأقسام اللي هتتنقل", en: "Sections to be moved" },
  applyLevel: { ar: "طبّق المستوى ده", en: "Apply this level" },
  reversible: {
    ar: "كل مستوى بياخد نسخة أصلية قبل أي كتابة — قابل للعكس بالكامل.",
    en: "Every level saves an original before writing — fully reversible.",
  },
  noSavingLeft: {
    ar: "مفيش توفير متبقي على المستوى ده — الملفات مضغوطة أصلاً.",
    en: "No saving left at this level — the files are already compressed.",
  },
  movedTo: { ar: "اتنقلت لـ", en: "moved to" },

  // ── إدارة العمال ──
  secWorkerMgmt: { ar: "إدارة الفريق", en: "Team Management" },
  secWorkerMgmtTip: {
    ar: "أي أداة تقدر تبقى عامل — مش بس Codex/Cursor/Antigravity. أول ما تضيف واحدة، بيتولّد ليها دستور دور، ملف مهمة، قناة تنسيق، وتسجيل في MASTER.md وownership.md — نفس معاملة العمال الأصليين بالظبط.",
    en: "Any tool can become a worker — not just Codex/Cursor/Antigravity. When you add one, it gets a role charter, a task file, a coordination channel, and registration in MASTER.md and ownership.md — exactly the same treatment as the built-in workers.",
  },
  workerName: { ar: "اسم الأداة (حروف صغيرة، مثال: gemini)", en: "Tool name (lowercase, e.g. gemini)" },
  workerNameTip: {
    ar: "حروف إنجليزي صغيرة وأرقام وشرطة بس. ده بيبقى اسم ملفاته كلها، فلازم يكون صالح كاسم ملف.",
    en: "Lowercase letters, digits and hyphens only. This becomes the name of all its files, so it must be filesystem-safe.",
  },
  workerRole: { ar: "الدور (مثال: Worker / Research)", en: "Role (e.g. Worker / Research)" },
  workerRoleTip: {
    ar: "بيتكتب في دستور الدور بتاعه وبيحدد لـ Claude يوزّع عليه إيه.",
    en: "Written into its role charter and tells Claude what kind of work to delegate to it.",
  },
  workerProbe: { ar: "أمر الفحص (مثال: gemini --version)", en: "Probe command (e.g. gemini --version)" },
  workerProbeTip: {
    ar: "الأمر اللي بيتنادى عشان نتأكد إن الأداة موجودة وبترد. لو سيبته فاضي بيبقى «<الاسم> --version».",
    en: "The command called to verify the tool exists and responds. Left empty it defaults to '<name> --version'.",
  },
  addWorkerBtn: { ar: "ضيف للفريق", en: "Add to team" },
  addWorkerBtnTip: {
    ar: "بيولّد كل ملفات Brain دفعة واحدة. مفيش خطوة يدوية بعدها.",
    en: "Generates all the Brain files in one go. No manual step afterwards.",
  },
  retireWorker: { ar: "تقاعد", en: "Retire" },
  retireWorkerTip: {
    ar: "بيشيله من الفريق النشط بس **مبيمسحش ملفاته** — تاريخه وتقاريره بيفضلوا. التقاعد تسجيل مش حذف.",
    en: "Removes it from the active team but **does not delete its files** — its history and reports remain. Retiring is a record, not a deletion.",
  },
  retireConfirm: { ar: "تقاعد الأداة دي من الفريق؟ (ملفاتها هتفضل موجودة)", en: "Retire this tool from the team? (Its files will remain.)" },
  builtinWorker: { ar: "أصلي", en: "built-in" },
  workerNeedsName: { ar: "اكتب اسم الأداة", en: "Enter the tool name" },

  // ── الإشعارات (سيشن 22) ──
  secNotifications: { ar: "الإشعارات", en: "Notifications" },
  secNotificationsTip: {
    ar: "قناتين لنفس الإشعار: الملف هنا (مصدر الحقيقة) وDM على سلاك (اللي بيوصل الموبايل). السيرفر ده مش بيبعت سلاك بنفسه — Claude بيقرا اللي حالته «مستني» ويبعته وبعدين يرجع يعلّمه هنا.",
    en: "Two channels for the same notification: the file here (source of truth) and a Slack DM (what reaches your phone). This server does not send to Slack itself — Claude reads the pending ones, sends them, then marks them here.",
  },
  ntNone: { ar: "مفيش إشعارات.", en: "No notifications." },
  ntUnread: { ar: "غير مقروء", en: "unread" },
  ntPendingSlack: { ar: "مستني سلاك", en: "pending Slack" },
  ntPendingSlackTip: {
    ar: "الإشعار اتكتب بس لسه ماتبعتش على سلاك. Claude بيبعته أول ما تفتح أي سيشن — أو قوله «ابعت الإشعارات المستنية».",
    en: "Written but not sent to Slack yet. Claude sends it at the start of any session — or just say 'send pending notifications'.",
  },
  ntSent: { ar: "اتبعت", en: "sent" },
  ntSentTip: {
    ar: "اتبعت فعلاً على سلاك ومعاه ts الرسالة — ده تأكيد من نداء حقيقي مش نية.",
    en: "Actually delivered to Slack with a message ts — confirmation from a real call, not an intention.",
  },
  ntFailed: { ar: "فشل الإرسال", en: "send failed" },
  ntFailedTip: {
    ar: "Claude حاول يبعت ووقع — السبب مكتوب تحت. الإشعار نفسه لسه هنا، مضاعش.",
    en: "Claude tried to send and it failed — the reason is below. The notification itself is still here, not lost.",
  },
  ntDisabled: { ar: "سلاك مقفول", en: "Slack off" },
  ntDisabledTip: {
    ar: "قفلت سلاك من الإعدادات تحت — الإشعار بيتسجّل في الداشبورد بس.",
    en: "You turned Slack off in the settings below — the notification is recorded in the dashboard only.",
  },
  ntMarkRead: { ar: "علّم مقروء", en: "Mark read" },
  ntMarkAllRead: { ar: "علّم الكل مقروء", en: "Mark all read" },
  ntDelete: { ar: "امسح", en: "Delete" },
  ntKindPublish: { ar: "طلب نشر", en: "publish request" },
  ntKindScheduled: { ar: "مهمة مجدولة", en: "scheduled task" },
  ntKindTokens: { ar: "ميزانية توكنز", en: "token budget" },
  ntKindTests: { ar: "فشل اختبارات", en: "test failure" },
  ntSlackOn: { ar: "إرسال سلاك", en: "Send to Slack" },
  ntSlackOnTip: {
    ar: "لو قفلتها، الإشعارات بتفضل تتسجّل هنا وبس. الوجهة الحالية DM لأبانوب — ده user_id مش قناة، عشان يوصل الموبايل من غير إعداد.",
    en: "If off, notifications are still recorded here only. The current target is a DM to Abanob — a user_id, not a channel, so it reaches the phone without setup.",
  },
  ntThreshold: { ar: "حد إشعار التوكنز %", en: "Token alert threshold %" },
  ntThresholdTip: {
    ar: "فوق النسبة دي بيتولد إشعار ميزانية. 163% كانت نقطة نهاية سيشن 21 — فـ 200% معناها «رجعنا نتدهور» مش الوضع الطبيعي.",
    en: "Above this percentage a budget notification fires. 163% was where session 21 ended — so 200% means 'we are regressing', not business as usual.",
  },
  ntDedupe: { ar: "نافذة منع التكرار (دقيقة)", en: "Dedupe window (minutes)" },
  ntDedupeTip: {
    ar: "نفس الإشعار جوّه النافذة دي مبيتعملش تاني. من غيرها كل refresh للصفحة كان هيعمل إشعار ميزانية جديد.",
    en: "The same notification inside this window is not re-created. Without it every page refresh would fire a new budget notification.",
  },
  ntSaveConfig: { ar: "احفظ الإعدادات", en: "Save settings" },
  ntKindsLabel: { ar: "الأنواع المفعّلة", en: "Enabled kinds" },
  ntKindsTip: {
    ar: "النوع المقفول مبيتعملوش إشعار من الأساس — مش بيتعمل ويتخفي.",
    en: "A disabled kind is never created at all — not created-then-hidden.",
  },
};

// ─── مفاتيح صفحة About لوحدها ───────────────────────────────────────────
// منفصلة عن I18N عشان الداشبورد ميحقنش نصوص مش محتاجها. صفحة About
// بتدمج الاتنين.

export const ABOUT_I18N = {
  // ── تنقل + هيرو ──
  navOverview: { ar: "نظرة عامة", en: "Overview" },
  navJourney: { ar: "رحلة التركيب", en: "Setup" },
  navFeatures: { ar: "المميزات", en: "Features" },
  navCommands: { ar: "الأوامر", en: "Commands" },
  navTrouble: { ar: "مشاكل شائعة", en: "Troubleshooting" },
  heroKicker: { ar: "Personal Edition — Abanob Sheref", en: "Personal Edition — Abanob Sheref" },
  heroTitle: { ar: "Claude AI Operating System", en: "Claude AI Operating System" },
  heroDesc: {
    ar: "مش تطبيق واحد — نظام تشغيل كامل حوالين Claude: ذاكرة بتفضل، فريق عمال بيتنسّق بالملفات، وداشبورد بيتحكم في كل حاجة فعليًا مش معاينة. الصفحة دي بتاخدك خطوة بخطوة من أول ما تنزّل المشروع لحد ما يشتغل كامل.",
    en: "Not a single app — a full operating layer around Claude: memory that persists, a worker team coordinated through files, and a dashboard that controls everything for real rather than previewing it. This page walks you from downloading the project to a fully running setup.",
  },
  heroCta1: { ar: "ابدأ رحلة التركيب", en: "Start the setup" },
  heroCta2: { ar: "شوف المميزات الأول", en: "See the features first" },

  // ── نظرة عامة ──
  ovEyebrow: { ar: "نظرة عامة", en: "Overview" },
  ovTitle: { ar: "إيه هو CAIOS بالظبط؟", en: "What exactly is CAIOS?" },
  ovDesc: {
    ar: "4 طبقات فوق بعض، كل طبقة بتتفهم وتتختبر لوحدها — مش صندوق واحد مقفول.",
    en: "Four stacked layers, each understandable and testable on its own — not one sealed box.",
  },
  layer1: { ar: "Claude — المدير", en: "Claude — the manager" },
  layer1d: {
    ar: "Cowork / Claude Desktop / Claude Code — بياخد القرار ويوزّع",
    en: "Cowork / Claude Desktop / Claude Code — makes the call and delegates",
  },
  layer2: { ar: "MCP Servers", en: "MCP Servers" },
  layer2d: {
    ar: "7 سيرفرات بتدّي Claude أدوات فعلية — Obsidian، يوتيوب، بحث، سوشيال",
    en: "Seven servers giving Claude real tools — Obsidian, YouTube, search, social",
  },
  layer3: { ar: "Brain", en: "Brain" },
  layer3d: {
    ar: "تنسيق متعدد العملاء بالملفات — Cursor/Codex/Antigravity، مش CLI",
    en: "Multi-client coordination through files — Cursor/Codex/Antigravity, not CLI",
  },
  layer4: { ar: "الحالة", en: "State" },
  layer4d: {
    ar: "vault + memory + projects + config — كل حاجة بتفضل وبتتقرا كل سيشن",
    en: "vault + memory + projects + config — everything persists and is read each session",
  },

  // ── رحلة التركيب ──
  jEyebrow: { ar: "خطوة بخطوة", en: "Step by step" },
  jTitle: { ar: "رحلتك من الصفر لحد التشغيل الكامل", en: "From zero to a fully running setup" },
  jDesc: {
    ar: "10 محطات — كل محطة كارت لوحدها. اتبعهم بالترتيب ومتقلقش لو حاجة وقفت، فيه قسم مشاكل شائعة تحت.",
    en: "Ten stops, each its own card. Follow them in order — and if something breaks, there is a troubleshooting section below.",
  },
  s1t: { ar: "المتطلبات", en: "Prerequisites" },
  s1a: {
    ar: "ويندوز (السكربتات بتستخدم PowerShell)",
    en: "Windows (the scripts rely on PowerShell)",
  },
  s1b: { ar: "Node.js LTS — لازم يطلع 18 أو أحدث", en: "Node.js LTS — must report 18 or newer" },
  s1c: { ar: "git (اختياري بس بيسهّل النسخ الاحتياطي)", en: "git (optional but makes backups easier)" },
  s1d: { ar: "Obsidian (مجاني) — عشان تتصفح الـ vault بصريًا", en: "Obsidian (free) — to browse the vault visually" },
  s1e: {
    ar: "Claude Desktop أو Cowork — عشان تتصل بالـ MCP servers",
    en: "Claude Desktop or Cowork — to connect to the MCP servers",
  },
  s2t: { ar: "نزّل المشروع على جهازك", en: "Download the project" },
  s2d: {
    ar: "المشروع مسارّه ثابت جوّه كذا سكربت وconfig — لو بتنقله لجهاز جديد حافظ على نفس المسار بالظبط:",
    en: "The project path is hardcoded in several scripts and configs — if you move it to a new machine, keep the exact same path:",
  },
  s2d2: {
    ar: "انسخ الفولدر بالكامل (أو git clone لو عامل remote خاص بيك) على المسار ده.",
    en: "Copy the whole folder (or git clone if you set up your own remote) to that path.",
  },
  s3t: { ar: "نصّب الحزم", en: "Install dependencies" },
  s3d: {
    ar: "من روت المشروع — فيه npm workspaces، فأمر واحد بيغطي shared وكل mcp-servers:",
    en: "From the project root — it uses npm workspaces, so one command covers shared and every mcp-server:",
  },
  s4t: { ar: "جهّز متغيرات البيئة", en: "Set up environment variables" },
  s4d: {
    ar: "انسخ config/.env.example لـ .env في نفس الفولدر. المفتاح الوحيد الإجباري فعليًا هو مسار الـ vault:",
    en: "Copy config/.env.example to .env in the same folder. The only truly required value is the vault path:",
  },
  s4d2: {
    ar: "الباقي (بحث/إنستجرام/لينكدإن) اختياري — سيرفر البحث شغّال من غير أي مفتاح أصلاً.",
    en: "The rest (search/Instagram/LinkedIn) is optional — the search server works with no key at all.",
  },
  s5t: { ar: "اربط الـ config مع Claude Desktop", en: "Wire the config into Claude Desktop" },
  s5d: {
    ar: "متعملش استبدال مباشر — الملف الحقيقي فيه إعدادات تانية غير الـ servers. ادمج يدوي وحط الـ block بتاع كل سيرفر جوّه mcpServers الموجود:",
    en: "Do not overwrite it — the real file holds settings beyond the servers. Merge manually, placing each server block inside the existing mcpServers:",
  },
  s5d2: {
    ar: "وبعدها اقفل Claude Desktop بالكامل من الـ system tray وافتحه تاني.",
    en: "Then fully quit Claude Desktop from the system tray and reopen it.",
  },
  s6t: { ar: "افتح الـ vault في Obsidian", en: "Open the vault in Obsidian" },
  s6d: { ar: "استخدم Open folder as vault على:", en: "Use 'Open folder as vault' on:" },
  s7t: { ar: "شغّل الفحوصات الأولى", en: "Run the first checks" },
  s7d: {
    ar: "اتأكد إن كل حاجة متركبة صح قبل ما تكمل:",
    en: "Confirm everything installed correctly before continuing:",
  },
  s7a: { ar: "أنا solo ولا team؟", en: "Am I solo or team?" },
  s7b: { ar: "كل اختبارات كل سيرفر", en: "Every server's full test suite" },
  s7c: { ar: "الـ workflow شغال؟ (handshake حقيقي)", en: "Does the workflow run? (real handshake)" },
  s7d2: { ar: "بيقع إزاي؟ (أمان وحالات حافة)", en: "How does it fail? (security and edge cases)" },
  s8t: { ar: "شغّل لوحة التحكم", en: "Start the control dashboard" },
  s8d: {
    ar: "وافتح localhost:4590 — من هنا هتتحكم في كل حاجة: Brain، TASKS.md، git، Connectors، مهام مجدولة.",
    en: "Then open localhost:4590 — from here you control everything: Brain, TASKS.md, git, connectors, scheduled tasks.",
  },
  s9t: { ar: "جرّب مع Claude", en: "Try it with Claude" },
  s9d: {
    ar: "افتح محادثة جديدة وقوله حاجة بسيطة زي «اقرأ لي memory/context.md». لو رد بمعلومات حقيقية من الملفات — الاتصال شغال.",
    en: "Open a new conversation and ask something simple like 'read memory/context.md for me'. If it answers with real content from the files, the connection works.",
  },
  s10t: { ar: "خلصت!", en: "Done!" },
  s10d: {
    ar: "كده المشروع شغال بالكامل على جهازك. رجّع للصفحة دي في أي وقت من زرار «عن المشروع» فوق في لوحة التحكم.",
    en: "The project is now fully running on your machine. Come back to this page any time via the 'About & Setup' button in the dashboard header.",
  },
  s10badge: { ar: "جاهز للاستخدام اليومي", en: "Ready for daily use" },

  // ── المميزات ──
  fEyebrow: { ar: "جولة سريعة", en: "Quick tour" },
  fTitle: { ar: "المميزات الأساسية", en: "Core features" },
  fDesc: {
    ar: "دوس أو مرّر بالماوس على أي كارت عشان تشوف التفاصيل — كل كارت بيتقلب.",
    en: "Click or hover any card to see the details — each one flips over.",
  },
  f1: { ar: "نظام الذاكرة", en: "Memory system" },
  f1s: { ar: "context.md + session notes", en: "context.md + session notes" },
  f1b: {
    ar: "memory/context.md بيتقرا كل سيشن (سقف 300 سطر)، وكل سيشن بتسجّل درسها. العلامة أول العنوان بتحدد إيه يفضل وإيه يتأرشف.",
    en: "memory/context.md is read every session (300-line ceiling), and each session records its lesson. The marker at the start of a heading decides what stays and what gets archived.",
  },
  f2: { ar: "Brain والعمال", en: "Brain and workers" },
  f2s: { ar: "Cursor · Codex · Antigravity", en: "Cursor · Codex · Antigravity" },
  f2b: {
    ar: "تنسيق بالملفات بديل لما CLI مش بيغطيه. solo/team/blocked بيتحدد بنداء حقيقي للعمال — وblocked بيوقف Claude بدل ما يكمل بصمت.",
    en: "File-based coordination for what the CLI cannot cover. solo/team/blocked is decided by a real probe — and blocked halts Claude instead of letting it continue silently.",
  },
  f3: { ar: "نظام البروجيكتس", en: "Projects system" },
  f3s: { ar: "فولدر لكل بروجيكت", en: "A folder per project" },
  f3b: {
    ar: "أمر واحد بيعمل فولدر مستقل + نوتة في الـ vault مربوطة بالـ graph. كل بروجيكت له ذاكرة صغيرة منفصلة عن الذاكرة الكبيرة.",
    en: "One command creates an isolated folder plus a vault note wired into the graph. Each project has its own small memory, separate from the main one.",
  },
  f4: { ar: "Connectors", en: "Connectors" },
  f4s: { ar: "mcp محلي + app حساب Cowork", en: "Local mcp + Cowork account apps" },
  f4b: {
    ar: "تتبع وتصنيف لكل الـ connectors (السيرفرات المحلية + Figma/Gmail/Notion) مع تفعيل/تعطيل تنظيمي وتعريف لكل واحد يشرح وظيفته.",
    en: "Tracking and classification for every connector (local servers plus Figma/Gmail/Notion) with organizational enable/disable and a definition explaining each one.",
  },
  f5: { ar: "مهام مجدولة", en: "Scheduled tasks" },
  f5s: { ar: "ربط بجدولة Cowork الحقيقية", en: "Linked to the real Cowork scheduler" },
  f5b: {
    ar: "بتعرّف المهمة من الداشبورد، وClaude بيربطها فعليًا بالجدولة الحقيقية أول ما يتكلم في automation، ويرجّع يحدّث الحالة هنا.",
    en: "You define the task in the dashboard; Claude links it to the real scheduler at the start of any automation conversation and reports the status back here.",
  },
  f6: { ar: "النشر على السوشيال", en: "Social publishing" },
  f6s: { ar: "SocialBu + موافقة إجبارية", en: "SocialBu + mandatory approval" },
  f6b: {
    ar: "Claude يجهّز طلب نشر كامل بحالة معلّق — مفيش نشر فعلي إلا بموافقتك الصريحة من الشات أو الداشبورد.",
    en: "Claude prepares a complete publish request in pending state — nothing is actually published without your explicit approval from chat or the dashboard.",
  },
  f7: { ar: "طبقة الأمان", en: "Security layer" },
  f7s: { ar: "مسارات · secrets · حقن أوامر", en: "Paths · secrets · command injection" },
  f7b: {
    ar: "حماية من الخروج بره الـ vault، فحص آلي لأي secrets مرفوعة بالغلط، وتهريب كامل لحجج PowerShell عشان يمنع حقن أوامر.",
    en: "Protection against escaping the vault, an automatic check for accidentally committed secrets, and full escaping of PowerShell arguments to prevent command injection.",
  },
  f8: { ar: "قيود الساندبوكس", en: "Sandbox limits" },
  f8s: { ar: "Cowork بيئة محدودة عن قصد", en: "Cowork is deliberately constrained" },
  f8b: {
    ar: "Cowork بيكتب بس مبيمسحش، وشبكته محدودة. الفحوصات المعزولة بتشتغل عادي — الكاملة محتاجة تشغيل من ويندوز مباشرة.",
    en: "Cowork writes but cannot delete, and its network is restricted. Isolated checks run fine — the full suite needs to run from Windows directly.",
  },

  // ── الأوامر ──
  cEyebrow: { ar: "مرجع سريع", en: "Quick reference" },
  cTitle: { ar: "الأوامر اليومية", en: "Daily commands" },
  cDesc: { ar: "دوس نسخ وحطها في PowerShell من روت المشروع.", en: "Hit copy and paste into PowerShell from the project root." },
  copy: { ar: "نسخ", en: "Copy" },
  copied: { ar: "اتنسخ", en: "Copied" },
  c1: { ar: "أنا solo ولا team ولا blocked؟", en: "Am I solo, team, or blocked?" },
  c2: { ar: "كل اختبارات كل سيرفر", en: "Every server's tests" },
  c3: { ar: "الـ workflow شغال؟", en: "Does the workflow run?" },
  c4: { ar: "بيقع إزاي؟ أمان وحالات حافة", en: "How does it fail? Security and edge cases" },
  c5: { ar: "لوحة التحكم على localhost:4590", en: "The dashboard on localhost:4590" },
  c6: { ar: "قسّم وأرشف الذاكرة", en: "Split and archive memory" },
  c7: { ar: "بروجيكت جديد", en: "New project" },
  c8: { ar: "العمال بيردّوا؟", en: "Are the workers responding?" },

  // ── مشاكل ──
  tEyebrow: { ar: "لو حاجة وقفت", en: "If something breaks" },
  tTitle: { ar: "مشاكل شائعة وحلولها", en: "Common problems and fixes" },
  q1: { ar: "الأدوات مش ظاهرة في Claude Desktop", en: "Tools not showing in Claude Desktop" },
  a1: {
    ar: "اتأكد إنك قفلت Claude Desktop بالكامل من الـ system tray (مش بس قفلت الشباك) وفتحته تاني.",
    en: "Make sure you fully quit Claude Desktop from the system tray (not just closed the window) and reopened it.",
  },
  q2: { ar: "خطأ: Cannot find module", en: "Error: Cannot find module" },
  a2: {
    ar: "الحزم لسه ما اتنصبتش (أو التنصيب وقف في النص). ارجع لخطوة 3 وشغّل npm install من روت المشروع.",
    en: "Dependencies were not installed (or the install stopped midway). Go back to step 3 and run npm install from the project root.",
  },
  q3: { ar: "خطأ: VAULT_PATH مش موجود", en: "Error: VAULT_PATH not found" },
  a3: {
    ar: "المسار في الـ config أو .env غلط. اتأكد إن فولدر الـ vault موجود فعلاً بنفس الحروف والمسافات.",
    en: "The path in the config or .env is wrong. Verify the vault folder actually exists with the exact same spelling and spacing.",
  },
  q4: { ar: "الاختبارات بترمي ERR_MODULE_NOT_FOUND", en: "Tests throw ERR_MODULE_NOT_FOUND" },
  a4: {
    ar: "ده بيحصل بس جوّه ساندبوكس Cowork لأنه معندوش صلاحية symlink. الحل: شغّل الأوامر من PowerShell على جهازك مباشرة. لو حصلت برضه، امسح node_modules وأعد npm install.",
    en: "This only happens inside the Cowork sandbox, which lacks symlink permission. Fix: run the commands from PowerShell on your machine directly. If it persists, delete node_modules and re-run npm install.",
  },
  q5: { ar: "الوضع طالع blocked ومش team", en: "Mode reports blocked instead of team" },
  a5: {
    ar: "ده متعمّد — لو عامل واحد بس رد والباقي لأ، النظام بيوقف عشان مايكملش بصمت وكأن الفريق كامل. لو عايز تكمل بعامل واحد صراحةً استخدم allow-partial.",
    en: "That is deliberate — if only one worker responded, the system stops rather than silently proceeding as if the full team were there. To continue with one worker explicitly, use allow-partial.",
  },
  q6: { ar: "السيرفر بيقع فور ما يشتغل", en: "The server crashes on start" },
  a6: {
    ar: "غالبًا خطأ في الـ JSON بتاع الـ config — افتحه وتأكد إن مفيش فاصلة زيادة أو ناقصة.",
    en: "Usually a JSON error in the config — open it and check for a missing or extra comma.",
  },

  // ── الخاتمة ──
  finTitle: { ar: "مبروك — المشروع خلص!", en: "Congratulations — you're all set!" },
  finDesc: {
    ar: "من هنا بقى CAIOS جزء من يومك: افتح الداشبورد، كلّم Claude، وخلّي الذاكرة تكبر معاك سيشن بعد سيشن.",
    en: "From here CAIOS becomes part of your day: open the dashboard, talk to Claude, and let the memory grow with you session after session.",
  },
  finCta: { ar: "روح للوحة التحكم", en: "Go to the dashboard" },
};

// ─── الثيم + المتغيرات + مكونات الواجهة ─────────────────────────────────
// نظام لونين كامل. كل لون متغيّر CSS واحد، والتبديل بيغيّر `data-theme`
// على <html> بس — مفيش إعادة رسم يدوية لأي عنصر.

export const BASE_CSS = `
  /* ═══ الثيم ═══════════════════════════════════════════════════════ */
  :root[data-theme="dark"] {
    color-scheme: dark;
    --bg: #0a0c11; --bg-elev: #0f1218; --surface: #141822; --surface-2: #1a1f2b;
    --border: #242b39; --border-strong: #323b4d;
    --text: #e9ecf3; --text-dim: #98a2b6; --text-faint: #6b7488;
    --accent: #4f8cff; --accent-soft: #1c2e52; --accent-text: #8fb6ff;
    --purple: #8a5cf6; --teal: #22d3ee; --pink: #f472b6;
    --ok: #34d399; --warn: #fbbf24; --danger: #f87171;
    --ok-bg: rgba(52,211,153,.13); --warn-bg: rgba(251,191,36,.13); --danger-bg: rgba(248,113,113,.13);
    --shadow-sm: 0 1px 2px rgba(0,0,0,.4);
    --shadow: 0 8px 24px rgba(0,0,0,.45);
    --shadow-lg: 0 20px 50px rgba(0,0,0,.6);
    --glow: 0 0 0 1px rgba(79,140,255,.25), 0 8px 30px rgba(79,140,255,.18);
    --grid-line: rgba(255,255,255,.026);
    --code-bg: #070910; --code-text: #9fd0ff;
    --scrim: rgba(10,12,17,.82);
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --bg: #f6f8fc; --bg-elev: #ffffff; --surface: #ffffff; --surface-2: #f1f4fa;
    --border: #e1e7f0; --border-strong: #c9d3e2;
    --text: #101725; --text-dim: #5a6579; --text-faint: #8a94a6;
    --accent: #2563eb; --accent-soft: #e3ecfd; --accent-text: #1d4ed8;
    --purple: #7c3aed; --teal: #0891b2; --pink: #db2777;
    --ok: #059669; --warn: #b45309; --danger: #dc2626;
    --ok-bg: rgba(5,150,105,.10); --warn-bg: rgba(180,83,9,.10); --danger-bg: rgba(220,38,38,.10);
    --shadow-sm: 0 1px 2px rgba(16,23,37,.06);
    --shadow: 0 8px 24px rgba(16,23,37,.08);
    --shadow-lg: 0 20px 50px rgba(16,23,37,.14);
    --glow: 0 0 0 1px rgba(37,99,235,.2), 0 8px 30px rgba(37,99,235,.14);
    --grid-line: rgba(16,23,37,.03);
    --code-bg: #f1f4fa; --code-text: #1d4ed8;
    --scrim: rgba(246,248,252,.86);
  }

  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0; min-height: 100vh;
    font-family: "Inter", "Segoe UI", -apple-system, "Noto Sans Arabic", Tahoma, sans-serif;
    font-feature-settings: "cv02","cv03","cv04","tnum";
    background: var(--bg); color: var(--text); line-height: 1.6;
    transition: background .35s ease, color .35s ease;
    -webkit-font-smoothing: antialiased;
  }
  /* شبكة تقنية خفيفة ورا كل حاجة — بتدي إحساس "لوحة قياس" */
  body::before {
    content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
    background-image: linear-gradient(var(--grid-line) 1px, transparent 1px),
                      linear-gradient(90deg, var(--grid-line) 1px, transparent 1px);
    background-size: 44px 44px;
    mask-image: radial-gradient(ellipse 90% 60% at 50% 0%, #000 40%, transparent 100%);
  }
  #glCanvas { position: fixed; inset: 0; z-index: 0; pointer-events: none; opacity: .55; }
  .page { position: relative; z-index: 1; }

  bdi { unicode-bidi: isolate; }
  .mono, code {
    font-family: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
    direction: ltr; unicode-bidi: isolate; font-size: .92em;
  }
  code {
    background: var(--code-bg); color: var(--code-text);
    border: 1px solid var(--border); padding: 1px 7px; border-radius: 6px;
    display: inline-block; font-size: 12px;
  }
  a { color: var(--accent-text); }

  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 10px; border: 2px solid var(--bg); }
  ::-webkit-scrollbar-thumb:hover { background: var(--text-faint); }

  /* ═══ شريط علوي ══════════════════════════════════════════════════ */
  .topbar {
    position: sticky; top: 0; z-index: 60;
    background: var(--scrim); backdrop-filter: blur(14px) saturate(160%);
    border-bottom: 1px solid var(--border);
    padding: 11px clamp(14px,3.5vw,40px);
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 11px; }
  .brand-mark {
    width: 34px; height: 34px; border-radius: 10px; flex-shrink: 0;
    background: linear-gradient(135deg, var(--accent), var(--purple));
    display: grid; place-items: center; font-size: 17px;
    box-shadow: var(--glow); transform-style: preserve-3d;
    animation: markFloat 6s ease-in-out infinite;
  }
  @keyframes markFloat {
    0%,100% { transform: rotateY(0deg) rotateX(0deg); }
    50% { transform: rotateY(16deg) rotateX(-8deg); }
  }
  .brand-txt b { display: block; font-size: 14.5px; font-weight: 800; letter-spacing: -.2px; line-height: 1.25; }
  .brand-txt span { font-size: 10.5px; color: var(--text-faint); letter-spacing: .5px; text-transform: uppercase; font-weight: 600; }
  .topbar-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .icon-btn {
    width: 34px; height: 34px; border-radius: 9px; cursor: pointer;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    display: grid; place-items: center; font-size: 14px; padding: 0;
    transition: all .18s ease;
  }
  .icon-btn:hover { border-color: var(--accent); color: var(--accent-text); transform: translateY(-1px); }
  .lang-btn {
    height: 34px; padding: 0 13px; border-radius: 9px; cursor: pointer;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    font-size: 12px; font-weight: 700; font-family: inherit; transition: all .18s ease;
    display: inline-flex; align-items: center; gap: 6px;
  }
  .lang-btn:hover { border-color: var(--accent); color: var(--accent-text); transform: translateY(-1px); }
  .nav-link {
    height: 34px; padding: 0 15px; border-radius: 9px; text-decoration: none;
    background: linear-gradient(135deg, var(--accent), var(--purple)); color: #fff;
    font-size: 12.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 7px;
    box-shadow: var(--shadow-sm); transition: all .18s ease;
  }
  .nav-link:hover { transform: translateY(-1.5px); box-shadow: var(--glow); }
  .nav-link.plain { background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
  .nav-link.plain:hover { border-color: var(--accent); color: var(--accent-text); }

  .status-chip {
    display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 12px;
    background: var(--ok-bg); border: 1px solid transparent; border-radius: 999px;
    font-size: 11.5px; font-weight: 700; color: var(--ok);
  }
  .pulse-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); position: relative; }
  .pulse-dot::after {
    content: ""; position: absolute; inset: -3px; border-radius: 50%;
    background: var(--ok); opacity: .4; animation: pulse 2s ease-out infinite;
  }
  @keyframes pulse { 0% { transform: scale(.6); opacity: .6; } 100% { transform: scale(2.2); opacity: 0; } }

  /* ═══ التخطيط ════════════════════════════════════════════════════ */
  .wrap { max-width: 1400px; margin: 0 auto; padding: 24px clamp(14px,3.5vw,40px) 70px; }
  .page-head { margin-bottom: 26px; }
  .page-head h1 {
    font-size: clamp(21px,2.6vw,29px); margin: 0 0 7px; font-weight: 850; letter-spacing: -.6px;
  }
  .page-head .desc { color: var(--text-dim); font-size: 13.5px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  h2.sec {
    font-size: 11.5px; color: var(--text-faint); margin: 40px 0 14px; font-weight: 800;
    text-transform: uppercase; letter-spacing: 1.1px; display: flex; align-items: center; gap: 9px;
  }
  h2.sec::before {
    content: ""; width: 16px; height: 2px; border-radius: 2px; flex-shrink: 0;
    background: linear-gradient(90deg, var(--accent), var(--purple));
  }
  h2.sec::after { content: ""; flex: 1; height: 1px; background: var(--border); }

  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(272px, 1fr)); gap: 15px; }

  /* ═══ كروت 3D ════════════════════════════════════════════════════ */
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 16px 18px; position: relative; overflow: hidden;
    box-shadow: var(--shadow-sm);
    transition: border-color .2s ease, box-shadow .25s ease, transform .1s ease;
    transform-style: preserve-3d;
  }
  /* لمعة بتتحرك مع الماوس — بتدي إحساس إن فيه مصدر ضوء حقيقي */
  .card::before {
    content: ""; position: absolute; inset: 0; pointer-events: none; opacity: 0;
    background: radial-gradient(420px circle at var(--mx,50%) var(--my,50%), rgba(79,140,255,.10), transparent 42%);
    transition: opacity .3s ease;
  }
  .card:hover::before { opacity: 1; }
  .card:hover { border-color: var(--border-strong); box-shadow: var(--shadow); }
  .card.tilt:hover { box-shadow: var(--shadow-lg); }
  .card-title {
    font-weight: 750; font-size: 13px; display: flex; align-items: center; gap: 3px;
    flex-wrap: wrap; letter-spacing: -.1px;
  }
  .card-body { margin-top: 10px; }
  .stat-big { font-size: 26px; font-weight: 850; letter-spacing: -1px; line-height: 1.15; }

  .row { display: flex; justify-content: space-between; align-items: center; gap: 9px; margin: 5px 0; font-size: 12.5px; }
  .row-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
  .row-form input[type=text] { flex: 1; min-width: 170px; }
  .dim { color: var(--text-dim); }
  .faint { color: var(--text-faint); }
  .ok-t { color: var(--ok); } .warn-t { color: var(--warn); } .danger-t { color: var(--danger); }

  /* ═══ عناصر تحكم ═════════════════════════════════════════════════ */
  button {
    background: var(--accent); border: none; color: #fff; padding: 8px 15px;
    border-radius: 9px; cursor: pointer; font-size: 12.5px; font-weight: 650;
    font-family: inherit; margin: 3px 0; transition: all .16s ease;
    display: inline-flex; align-items: center; gap: 5px;
  }
  button:hover { filter: brightness(1.12); transform: translateY(-1px); box-shadow: var(--shadow-sm); }
  button:active { transform: translateY(0) scale(.98); }
  button.ghost { background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
  button.ghost:hover { border-color: var(--accent); color: var(--accent-text); filter: none; }
  button.danger { background: var(--danger); }
  button:disabled { opacity: .45; cursor: not-allowed; transform: none; }

  select, input[type=text], textarea {
    background: var(--bg-elev); color: var(--text); border: 1px solid var(--border);
    border-radius: 9px; padding: 8px 11px; font-size: 12.5px; font-family: inherit;
    transition: border-color .16s ease, box-shadow .16s ease;
  }
  select:focus, input:focus, textarea:focus {
    outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft);
  }
  input::placeholder, textarea::placeholder { color: var(--text-faint); }

  pre {
    background: var(--code-bg); border: 1px solid var(--border); padding: 13px;
    border-radius: 10px; max-height: 300px; overflow: auto; font-size: 11.5px;
    white-space: pre-wrap; direction: ltr; text-align: left;
    font-family: "JetBrains Mono", Consolas, monospace; color: var(--text-dim);
  }

  /* ═══ شارات ══════════════════════════════════════════════════════ */
  .pill {
    display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px;
    font-size: 10.5px; font-weight: 750; margin-inline-start: 7px;
    background: var(--surface-2); color: var(--text-dim); border: 1px solid var(--border);
    letter-spacing: .2px;
  }
  .pill.ok { background: var(--ok-bg); color: var(--ok); border-color: transparent; }
  .pill.warn, .pill.assigned { background: var(--warn-bg); color: var(--warn); border-color: transparent; }
  .pill.blocked, .pill.danger { background: var(--danger-bg); color: var(--danger); border-color: transparent; }
  .pill.solo { background: var(--accent-soft); color: var(--accent-text); border-color: transparent; }
  .pill.team, .pill.done { background: var(--ok-bg); color: var(--ok); border-color: transparent; }
  .pill.idle, .pill.cancelled { background: var(--surface-2); color: var(--text-faint); }

  /* ═══ تلميح "؟" ══════════════════════════════════════════════════ */
  /* 🔴 التلميح **مش** ::after جوّه الكارت. المحاولة دي فشلت: الكارت
     عليه overflow:hidden (عشان اللمعة تتقص عند الحواف)، فكان بيقص
     التلميح ونصه يختفي — وكمان الكروت اللي عند طرف الشاشة كان
     تلميحها بيخرج بره الشاشة. الحل: فقاعة واحدة في body بـ
     position:fixed بيحطها JS جنب العنصر وبيلزقها جوّه الشاشة. */
  .tip {
    display: inline-grid; place-items: center; width: 15px; height: 15px; border-radius: 50%;
    background: var(--surface-2); color: var(--text-faint); font-size: 9.5px; font-weight: 800;
    cursor: help; margin-inline-start: 5px; flex-shrink: 0;
    border: 1px solid var(--border); transition: all .16s ease; vertical-align: middle;
  }
  .tip:hover { background: var(--accent); color: #fff; border-color: var(--accent); transform: scale(1.15); }

  #tipBubble {
    position: fixed; z-index: 9999; pointer-events: none;
    background: var(--bg-elev); border: 1px solid var(--border-strong); color: var(--text);
    padding: 10px 13px; border-radius: 10px; font-size: 11.5px; font-weight: 400;
    line-height: 1.65; max-width: 300px; white-space: normal; unicode-bidi: plaintext;
    box-shadow: var(--shadow-lg); text-align: start;
    opacity: 0; visibility: hidden; transform: translateY(5px);
    transition: opacity .16s ease, transform .16s ease, visibility .16s;
  }
  #tipBubble.on { opacity: 1; visibility: visible; transform: translateY(0); }

  /* ═══ عناصر متنوعة ═══════════════════════════════════════════════ */
  .bar-track { background: var(--surface-2); border: 1px solid var(--border); border-radius: 999px; height: 9px; overflow: hidden; margin: 11px 0; }
  .bar-fill { height: 100%; border-radius: 999px; transition: width .6s cubic-bezier(.4,0,.2,1); }
  .bar-fill.green { background: linear-gradient(90deg, var(--ok), #6ee7b7); }
  .bar-fill.yellow { background: linear-gradient(90deg, var(--warn), #fcd34d); }
  .bar-fill.red { background: linear-gradient(90deg, var(--danger), #fca5a5); }

  .kv { display: flex; justify-content: space-between; font-size: 11.5px; padding: 5px 0; border-bottom: 1px dashed var(--border); gap: 8px; }
  .kv:last-child { border-bottom: none; }
  .kv .tag { color: var(--text-faint); font-size: 9.5px; text-transform: uppercase; margin-inline-start: 5px; letter-spacing: .4px; }

  .task { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; font-size: 12.5px; border-bottom: 1px dashed var(--border); }
  .task:last-child { border-bottom: none; }
  .task .sec-label { color: var(--text-faint); font-size: 9.5px; display: block; text-transform: uppercase; letter-spacing: .4px; margin-bottom: 2px; }
  .task input[type=checkbox] { margin-top: 3px; width: 15px; height: 15px; accent-color: var(--accent); cursor: pointer; flex-shrink: 0; }

  .file-list {
    max-height: 190px; overflow: auto; font-family: "JetBrains Mono", Consolas, monospace;
    font-size: 11px; direction: ltr; text-align: left; background: var(--code-bg);
    border: 1px solid var(--border); border-radius: 10px; padding: 9px 11px; margin-top: 9px;
  }
  .file-list div { color: var(--warn); padding: 1px 0; }

  .chip-check {
    display: inline-flex; align-items: center; gap: 5px; background: var(--surface-2);
    border: 1px solid var(--border); border-radius: 999px; padding: 4px 11px;
    font-size: 11.5px; cursor: pointer; transition: all .15s ease;
  }
  .chip-check:hover { border-color: var(--accent); }
  .chip-check input { width: 12px; height: 12px; accent-color: var(--accent); cursor: pointer; }

  footer.foot { text-align: center; color: var(--text-faint); font-size: 11px; padding: 34px 20px 10px; border-top: 1px solid var(--border); margin-top: 46px; }

  .reveal { opacity: 0; transform: translateY(20px); transition: opacity .55s ease, transform .55s ease; }
  .reveal.visible { opacity: 1; transform: none; }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
    .card.tilt { transform: none !important; }
  }
`;

// ─── محرك الواجهة: الثيم + الترجمة + الـ 3D ────────────────────────────
// بيتحقن جوّه <script> في الصفحتين. `I18N_DATA` بيتحط من الصفحة نفسها.

export const BASE_JS = `
// ═══ الثيم ══════════════════════════════════════════════════════════
// الافتراضي بيتبع إعداد النظام؛ أول ما المستخدم يختار يدوي، اختياره
// بيتخزن ويغلب النظام. localStorage هنا آمن — الصفحة محلية على جهازك.
var THEME_KEY = 'caios.theme', LANG_KEY = 'caios.lang';

function systemTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
function currentTheme() {
  try { return localStorage.getItem(THEME_KEY) || systemTheme(); } catch (e) { return systemTheme(); }
}
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  var btn = document.getElementById('themeBtn');
  if (btn) btn.textContent = t === 'dark' ? '☀' : '☾';
  if (window.__glSetTheme) window.__glSetTheme(t);
}
function toggleTheme() {
  var next = currentTheme() === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  applyTheme(next);
}
// لو المستخدم مختارش يدوي، نفضل نتابع تغيّر إعداد النظام لايف
if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', function() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    if (!saved) applyTheme(systemTheme());
  });
}

// ═══ الترجمة ════════════════════════════════════════════════════════
function currentLang() {
  try { return localStorage.getItem(LANG_KEY) || 'ar'; } catch (e) { return 'ar'; }
}
var LANG = currentLang();
function t(key) {
  var entry = I18N_DATA[key];
  if (!entry) return key;              // المفتاح الناقص يبان، مش يختفي
  return entry[LANG] || entry.ar || key;
}
function applyLang(l) {
  LANG = l;
  var html = document.documentElement;
  html.setAttribute('lang', l);
  html.setAttribute('dir', l === 'ar' ? 'rtl' : 'ltr');
  var btn = document.getElementById('langBtn');
  if (btn) btn.textContent = l === 'ar' ? 'EN' : 'ع';
  // كل عنصر عليه data-i18n بياخد نصه، وdata-i18n-tip بياخد تلميحه،
  // وdata-i18n-ph بياخد الـ placeholder بتاعه
  document.querySelectorAll('[data-i18n]').forEach(function(el) {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-tip]').forEach(function(el) {
    el.setAttribute('data-tip', t(el.getAttribute('data-i18n-tip')));
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(function(el) {
    el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
  });
  document.querySelectorAll('[data-i18n-title]').forEach(function(el) {
    el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
  });
  if (window.__afterLangChange) window.__afterLangChange();
}
function toggleLang() {
  var next = LANG === 'ar' ? 'en' : 'ar';
  try { localStorage.setItem(LANG_KEY, next); } catch (e) {}
  applyLang(next);
}

// ═══ ميلان الكروت 3D ════════════════════════════════════════════════
// perspective على الحاوية + rotateX/Y حسب موضع الماوس جوّه الكارت.
// نفس الحساب بيغذّي --mx/--my اللي اللمعة بتستخدمهم، فمصدر الضوء
// والميلان متسقين مع بعض.
function enableTilt(root) {
  (root || document).querySelectorAll('.card, .tilt-target').forEach(function(card) {
    if (card.__tiltBound) return;
    card.__tiltBound = true;
    card.classList.add('tilt');
    card.addEventListener('mousemove', function(e) {
      var r = card.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width;
      var py = (e.clientY - r.top) / r.height;
      card.style.setProperty('--mx', (px * 100) + '%');
      card.style.setProperty('--my', (py * 100) + '%');
      var rx = (0.5 - py) * 7;
      var ry = (px - 0.5) * 7;
      card.style.transform = 'perspective(900px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg) translateZ(6px)';
    });
    card.addEventListener('mouseleave', function() {
      card.style.transform = '';
    });
  });
}

// ═══ خلفية WebGL ════════════════════════════════════════════════════
// 🔴 تحسين اختياري بحت. لو Three.js مجاش من الـ CDN (مفيش نت مثلاً)،
//    بنسيب الكانفس فاضي والصفحة بتفضل شغالة 100% — الشبكة الخلفية
//    والتدرجات كلها CSS خالص.
function initGL() {
  var canvas = document.getElementById('glCanvas');
  if (!canvas || !window.THREE) return;
  var THREE = window.THREE;
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.z = 46;
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
  } catch (e) { return; }               // كارت شاشة مش داعم — نسيبها
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  // سحابة نقط + خطوط بتوصل القريب من بعضه — شكل "شبكة بيانات"
  var COUNT = 130, SPREAD = 78;
  var positions = new Float32Array(COUNT * 3);
  var velocities = [];
  for (var i = 0; i < COUNT; i++) {
    positions[i*3]   = (Math.random() - 0.5) * SPREAD;
    positions[i*3+1] = (Math.random() - 0.5) * SPREAD * 0.6;
    positions[i*3+2] = (Math.random() - 0.5) * 34;
    velocities.push({ x: (Math.random()-0.5)*0.016, y: (Math.random()-0.5)*0.016, z: (Math.random()-0.5)*0.010 });
  }
  var pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  var pMat = new THREE.PointsMaterial({ size: 0.62, transparent: true, opacity: 0.75, sizeAttenuation: true });
  var points = new THREE.Points(pGeo, pMat);
  scene.add(points);

  var lGeo = new THREE.BufferGeometry();
  var lMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.16 });
  var lines = new THREE.LineSegments(lGeo, lMat);
  scene.add(lines);

  function themeColors(theme) {
    return theme === 'light'
      ? { p: 0x2563eb, l: 0x7c3aed, op: 0.5, lop: 0.10 }
      : { p: 0x4f8cff, l: 0x8a5cf6, op: 0.8, lop: 0.17 };
  }
  window.__glSetTheme = function(theme) {
    var c = themeColors(theme);
    pMat.color.setHex(c.p); pMat.opacity = c.op;
    lMat.color.setHex(c.l); lMat.opacity = c.lop;
  };
  window.__glSetTheme(document.documentElement.getAttribute('data-theme') || 'dark');

  var mouse = { x: 0, y: 0 };
  window.addEventListener('mousemove', function(e) {
    mouse.x = (e.clientX / window.innerWidth - 0.5) * 2;
    mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
  });
  window.addEventListener('resize', function() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LINK_DIST = 13, MAX_SEG = 900;
  function animate() {
    requestAnimationFrame(animate);
    var pos = pGeo.attributes.position.array;
    if (!reduced) {
      for (var i = 0; i < COUNT; i++) {
        pos[i*3] += velocities[i].x; pos[i*3+1] += velocities[i].y; pos[i*3+2] += velocities[i].z;
        if (Math.abs(pos[i*3])   > SPREAD/2)      velocities[i].x *= -1;
        if (Math.abs(pos[i*3+1]) > SPREAD*0.3)    velocities[i].y *= -1;
        if (Math.abs(pos[i*3+2]) > 17)            velocities[i].z *= -1;
      }
      pGeo.attributes.position.needsUpdate = true;
    }
    // نبني الخطوط كل فريم — عدد النقط صغير فالتكلفة مقبولة
    var seg = [];
    for (var a = 0; a < COUNT && seg.length < MAX_SEG*6; a++) {
      for (var b = a+1; b < COUNT; b++) {
        var dx = pos[a*3]-pos[b*3], dy = pos[a*3+1]-pos[b*3+1], dz = pos[a*3+2]-pos[b*3+2];
        if (dx*dx + dy*dy + dz*dz < LINK_DIST*LINK_DIST) {
          seg.push(pos[a*3],pos[a*3+1],pos[a*3+2], pos[b*3],pos[b*3+1],pos[b*3+2]);
        }
      }
    }
    lGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seg), 3));
    // parallax ناعم — الكاميرا بتتبع الماوس بتأخير
    camera.position.x += (mouse.x * 7 - camera.position.x) * 0.03;
    camera.position.y += (-mouse.y * 5 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  animate();
}

function loadGL() {
  var s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
  s.async = true;
  s.onload = initGL;
  s.onerror = function() { /* مفيش نت — الصفحة شغالة عادي من غيرها */ };
  document.head.appendChild(s);
}

// ═══ فقاعة التلميح ══════════════════════════════════════════════════
// فقاعة واحدة مشتركة في body. بتتحط بـ position:fixed جنب العنصر
// وبتتلزق جوّه الشاشة، فمفيش قص من overflow:hidden ولا خروج بره
// الحواف — وده كان بيحصل في النسختين اللي قبل كده.
var _tipBubble = null;
function tipBubble() {
  if (!_tipBubble) {
    _tipBubble = document.createElement('div');
    _tipBubble.id = 'tipBubble';
    document.body.appendChild(_tipBubble);
  }
  return _tipBubble;
}

function showTip(el) {
  var text = el.getAttribute('data-tip');
  if (!text) return;
  var b = tipBubble();
  b.textContent = text;
  b.style.visibility = 'hidden';
  b.classList.add('on');

  // نقيس بعد ما النص اتحط عشان الأبعاد تبقى حقيقية
  var r = el.getBoundingClientRect();
  var bw = b.offsetWidth;
  var bh = b.offsetHeight;
  var pad = 10;

  // فوق العنصر افتراضياً، وتحته لو مفيش مكان
  var top = r.top - bh - 8;
  if (top < pad) top = r.bottom + 8;

  // بنتمركز على العنصر وبنلزق جوّه الشاشة من الجنبين
  var left = r.left + r.width / 2 - bw / 2;
  if (left < pad) left = pad;
  if (left + bw > window.innerWidth - pad) left = window.innerWidth - bw - pad;

  b.style.top = Math.round(top) + 'px';
  b.style.left = Math.round(left) + 'px';
  b.style.visibility = '';
}

function hideTip() {
  if (_tipBubble) _tipBubble.classList.remove('on');
}

// تفويض على مستوى الصفحة — بيشتغل على أي عنصر .tip بيتولد بعدين كمان،
// فمفيش حاجة لإعادة ربط بعد كل render.
// ⚠️ ممنوع أي backtick في التعليقات هنا — النص ده كله جوّه template
//    literal، وأي backtick بينهيه ويكسر الملف (حصل مرتين).
document.addEventListener('mouseover', function (e) {
  var el = e.target.closest ? e.target.closest('.tip') : null;
  if (el) showTip(el);
});
document.addEventListener('mouseout', function (e) {
  if (e.target.closest && e.target.closest('.tip')) hideTip();
});
document.addEventListener('click', hideTip);
window.addEventListener('scroll', hideTip, true);

// ═══ إظهار تدريجي عند التمرير ═══════════════════════════════════════
function enableReveal(root) {
  var io = new IntersectionObserver(function(entries) {
    entries.forEach(function(e) { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } });
  }, { threshold: 0.08 });
  (root || document).querySelectorAll('.reveal:not(.visible)').forEach(function(el) { io.observe(el); });
}

// ═══ تهيئة مشتركة ═══════════════════════════════════════════════════
applyTheme(currentTheme());
document.addEventListener('DOMContentLoaded', function() {
  applyLang(currentLang());
  enableReveal();
  loadGL();
});
`;

/**
 * الشريط العلوي — مشترك بين الصفحتين.
 * `page` بيحدد شكل زرار التنقل: من الداشبورد نروح About، والعكس.
 */
export function topbarHtml(page) {
  const navLink =
    page === "about"
      ? `<a class="nav-link plain" href="/"><span>←</span> <span data-i18n="backToDashboard"></span></a>`
      : `<a class="nav-link" href="/about"><span>📖</span> <span data-i18n="aboutNav"></span></a>`;
  return `
  <div class="topbar">
    <div class="brand">
      <div class="brand-mark">⬢</div>
      <div class="brand-txt">
        <b>CAIOS</b>
        <span>Claude AI OS</span>
      </div>
    </div>
    <div class="topbar-right">
      ${navLink}
      <button class="lang-btn" id="langBtn" onclick="toggleLang()" data-i18n-title="langToggle">EN</button>
      <button class="icon-btn" id="themeBtn" onclick="toggleTheme()" data-i18n-title="themeToggle">☀</button>
    </div>
  </div>`;
}
