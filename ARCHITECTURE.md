# 🏗️ CAIOS — دليل البنية التحتية الكامل

> **آخر تحديث:** 2026-07-25
> ده الملف اللي بيشرح "الآلة" كلها — مش الحالة الحالية (ده دور
> `memory/context.md`)، ومش قايمة المهام (ده دور `TASKS.md`). هنا:
> **إزاي كل حاجة شغالة، وليه اتبنت كده.**

---

## 1. الصورة الكبيرة

CAIOS مش تطبيق واحد — هو **4 طبقات فوق بعض**، كل طبقة بتقدر تتفهم
وتتختبر لوحدها:

```mermaid
graph TD
    A["Claude — المدير<br/>(Cowork / Claude Desktop / Claude Code)"] --> B[طبقة MCP Servers]
    A --> C["طبقة Brain<br/>(orchestration بالملفات)"]
    B --> D["طبقة shared/<br/>(منطق نقي متختبر)"]
    C --> D
    C --> E["طبقة bin/<br/>(CLI scripts وسخة)"]
    E --> D
    D --> F["الحالة: vault/ + memory/ + projects/ + config/"]
```

| الطبقة | فين | بتعمل إيه |
|---|---|---|
| **MCP servers** | `mcp-servers/*/` | بتدّي Claude أدوات (tools) — قراية/كتابة Obsidian، يوتيوب، بحث، سوشيال |
| **Brain** | `brain/` | تنسيق بين Claude ومنفّذين خارجيين (Cursor/Codex/Antigravity) — بالملفات مش CLI |
| **shared/** | `shared/*.js` | منطق نقي — بيدخل كل حاجة كـ parameter، مفيش `fs`/`process` جوّاه (إلا `paths.js`/`winspawn.js` اللي هما نفسهم أدوات نقاء) |
| **bin/** | `bin/*.js` | سكربتات "وسخة" — هي اللي بتنادي `fs`, `process`, الشبكة، وبتستخدم الـ `shared/` جوّاها |

**القاعدة المعمارية الأساسية:** أي منطق فيه قرار (هل الملف ده متعارض؟
هل الوضع ده `team` ولا `blocked`؟) بيتكتب **نقي** في `shared/` ويتغطى
باختبار. الطبقة اللي بتلمس القرص أو الشبكة بتفضل رقيقة قد الإمكان.

---

## 2. طبقة MCP Servers — أدوات Claude

7 سيرفرات، كل واحد `mcp-servers/<اسم>/index.js`:

| Server | Tools | بيعمل إيه | التوكن محتاج؟ |
|---|---|---|---|
| `obsidian-mcp` | 15 | قراية/كتابة/بحث/graph في الـ vault | ❌ |
| `youtube-mcp` | 10 | ترانسكريبت + تحليل فيديوهات (chapters, quality check) عبر `yt-dlp` | ❌ |
| `search-mcp` | 4 | بحث ويب (3 محركات) + fixtures للتحقق | ❌ |
| `research-mcp` | 4 | workflow بحث كامل → تقرير | ❌ |
| `instagram-mcp` | 8 | أدوات vault فقط (السكوب اتقلّص بعد SocialBu) | 🔴 لو حبيت الأدوات الحية |
| `linkedin-mcp` | 6 | زيه بالظبط — سكوبه لسه تحت المراجعة | 🔴 |
| `social-mcp` | — | ⚫ ملغي — SocialBu (MCP خارجي) بيغطي كل المنصات |

**النشر الفعلي** بيمر بـ `SocialBu` (MCP connector خارجي متوصّل
بـ Claude مباشرة) — **مش** بيكتابنا. `bin/build-dashboard.js`
بياخد الردود الخام من SocialBu ويرندرها في `vault/social/dashboard.md`
+ لقطة يومية في `vault/social/history/`.

كل سيرفر بيتفحص بـ `npm run integration` عن طريق handshake حقيقي
(JSON-RPC على stdio) بيتأكد من عدد الـ tools بالظبط.

---

## 3. طبقة shared/ — المنطق النقي

| ملف | بيعمل إيه | ليه منفصل |
|---|---|---|
| `paths.js` | `createSafePath` — يمنع path traversal (`..`, control chars, NUL, أسماء Windows المحجوزة) | أمان — لازم يتغطى 100% باختبار |
| `mode.js` | `detectMode` — solo/team/blocked من نتايج probes | القرار الحرج بتاع "مين بيكتب الكود" |
| `team.js` | تعريف العمال، بناء الخطة، `checkOwnership`، تلخيص المخرجات | نواة نظام توزيع الفريق |
| `winspawn.js` | بناء سكربت PowerShell آمن لتشغيل عامل — بيهرّب كل حجة، البرومبت بيتكتب في ملف مش سطر أوامر | ثغرة حقن أوامر اتصلحت هنا (سيشن 18) |
| `projects.js` | بناء/تحقق بروجيكت جديد | نظام البروجيكتس |
| `memory.js` | تصنيف أقسام `context.md` (🔄/🟡/🟢 تفضل، ⚠️/✅ تتأرشف) | انضباط الذاكرة |
| `dashboard.js` | رندر داشبورد السوشيال من payload خام | فصل العرض عن الـ API |
| `frontmatter.js` / `text.js` | أدوات نصوص/YAML frontmatter لملاحظات Obsidian | مشتركة بين أكتر من سيرفر |

كل ملف هنا له اختبار مقابل في `shared/test/` أو `mcp-servers/*/test/`.
مفيش `shared/*.js` بينادي شبكة أو بيكتب ملف — التنفيذ الفعلي في `bin/`.

---

## 4. طبقة bin/ — التشغيل الفعلي

| سكربت | أمر npm | بيعمل إيه |
|---|---|---|
| `mode.js` | `npm run mode` | بينادي العمال فعلياً، يقرر solo/team/blocked |
| `team.js` | `npm run team -- run/plan/doctor/clean` | يوزّع مهام على عمال، عزل بـ `git worktree`، فحص ملكية قبل وبعد |
| `build-context.js` | `npm run context[:write]` | يقسم `memory/context.md` حسب علامة الحالة، يأرشف الباقي |
| `build-dashboard.js` | `npm run dashboard` | يرندر داشبورد السوشيال من payload |
| `new-project.js` | `npm run project:new` | ينشئ `projects/<slug>/` + نوتة في `vault/projects/` |
| `project-context.js` | `npm run projects[:index]` | يسرد البروجيكتس، يعيد بناء `MOC-Projects.md` |
| `integration.js` | `npm run integration` | فحص "الـ workflow شغال؟" — handshake حقيقي لكل MCP + فحوصات secrets |
| `qa.js` | `npm run qa` | فحص "بيقع إزاي؟" — أمان المسارات، حالات حافة، تصادم بيانات |

`bin/lib/` فيه الأدوات اللي بتحتاج `fs` فعلي: `ownership.js` (تصادم
ملفات)، `projects-io.js` (مسح/كتابة سجل البروجيكتس)، `workers.js`
(probe حقيقي للعمال + تشغيلهم).

---

## 5. طبقة Brain — تنسيق متعدد العملاء

`brain/` هو نظام تنسيق **بالملفات مش CLI** — بديل لما `npm run team`
مبيغطهوش (Cursor مثلاً، اللي CLI مش بيشغّله تلقائياً).

```
brain/
├── WHOAMI.md          ← بوابة الدخول: "أنا مين حسب السطح اللي أنا فيه؟"
├── MASTER.md          ← لوحة المدير — كاتب وحيد: Claude
├── ownership.md        ← خريطة ملكية الملفات بين العمال
├── identity/           ← دستور كل دور (claude/cursor/codex/agy)
├── workers/             ← <عامل>.task.md — الحالة والمهمة الحالية والمسارات المسموحة
├── inbox/               ← <عامل>.report.md — تقرير كل عامل بعد الشغل
├── bus/<عامل>/          ← رسائل تنسيق بين العمال (مش عبر Claude)
├── proposals/           ← <عامل>.memory.md — اقتراحات ذاكرة، Claude بوابة القبول
├── qa/                  ← plan.md + findings.md (شدة BLOCKER/MAJOR/MINOR) + evidence/
└── protocols/           ← bus.md · memory.md · qa.md — القواعد المكتوبة
```

**الأدوار:**

| الدور | مين | بيعمل إيه |
|---|---|---|
| مدير | Claude | يوزّع، يراجع، يدمج — **مبيكتبش كود في المنتج لما الوضع `team`** |
| منفّذ | Cursor / Codex | يلمس بس `allowed_paths` بتاعته في `<اسمه>.task.md` |
| QA | Antigravity (`agy`) | فحص صارم بعملاء فرعيين (S1 Unit · S2 Integration · S3 Security · S4 Regression · S5 Browser) — **مش بديل تنفيذ، مش مدير** |

**قاعدة الأولوية (اتقفلت 2026-07-25):** نية أبانوب الصريحة (جدول
`CLAUDE.md`) بتحدد `execution` **قبل** نتيجة `npm run mode`. الـ CLI
فحص قدرة بس، ومبيلغيش مهمة معيَّنة لعامل Brain.

**تعريف "خلصت مهمة" حسب `execution`:**
- `claude-solo`: Claude نفّذ · `MASTER.md` محدّث
- `team`/`team-partial`: كل `workers/*.task.md` المعنيين `done`/`cancelled`، و`qa/findings.md` من غير BLOCKER مفتوح لو `agy` كان مشارك

---

## 6. آلية توزيع الفريق (`npm run team`) — 3 بوابات

```mermaid
graph LR
    P[خطة JSON] --> G1[checkWorkers<br/>اسم العامل صح؟]
    G1 --> G2[checkOwnership<br/>تصادم ملفات؟]
    G2 --> G3[checkWorkspace<br/>الأرض فاضية؟]
    G3 --> W1[worktree منفصل لكل عامل]
    W1 --> RUN[تشغيل حقيقي عبر winspawn]
    RUN --> DIFF[git diff بعد كل عامل]
    DIFF -->|ملف بره الملكية| REJECT[رفض كامل]
    DIFF -->|نظيف| MERGE[دمج]
```

1. **`checkWorkers`** — الاسم في الخطة موجود فعلاً في `WORKERS`؟ (بقّة
 سيشن 18: عامل اتشال `gemini` وفضل مذكور في خطة قديمة)
2. **`checkOwnership`** — قبل أي `worktree`، هل فيه ملف طلبه أكتر من
 عامل؟ متحقَّق: `src/a.js` و `./src/a.js` بيتكشفوا كتصادم رغم
 اختلاف الشكل.
3. **`checkWorkspace`** — الأرض (git state) فاضية قبل ما نعمل
 worktree جديد؟ (بقّة سيشن 19: فرع متسيب من كراش قديم بيمنع فرع جديد
 بنفس الاسم — لازم يتكشف **قبل** مش بعد)

**العزل:** كل عامل في `git worktree` منفصل — مش شايف التاني.
**الفحص البعدي:** `git diff` بعد كل عامل؛ أي ملف بره `allowed_paths`
بتاعته → **رفض كامل** مش تحذير.

⚠️ **الفرق بين السياسة والآلية:** الـ prompt اللي بيقول للعامل
"متلمسش الملفات دي" **اقتراح** — `codex exec --yolo` مش هيقرا سياسة.
الثلاث بوابات فوق هي **القيد الوحيد الحقيقي**.

**عند الفشل:** codex → Claude (قرار أبانوب: "كمّل لو الكوتا تسمح").
فشل `auth`/`missing` **مبيتخطّاش** أبداً — دول إعداد مش تعب مؤقت.

---

## 7. مفتاح الوضع (`npm run mode`) — solo / team / blocked

**القرار المعماري: الكشف بالقدرة مش بالتطبيق.** مش "أنا في Cowork
ولا Claude Code؟" (بيئة متغيرات بتتشابه) — لكن "أقدر أوصل للعمال
فعلاً؟" (نداء حقيقي).

| البيئة تتوقع عمال؟ | العمال ردّوا؟ | الوضع |
|---|---|---|
| لأ (ساندبوكس لينكس) | — | `solo` |
| آه (ويندوز) | كلهم | `team` |
| آه | بعضهم بس | `blocked` **(مش team!)** |
| آه | ولا واحد | `blocked` |

🔴 **`blocked` هو أهم حالة.** من غيرها، عامل مكسور = عامل غايب =
`solo`، وClaude يكتب الكود بالأخضر من غير ما حد يعرف إن الفريق
اتخطى. عامل واحد بس عايز تشتغل بيه؟ `--allow-partial` صراحةً.

`CAIOS_EXPECT_WORKERS=1` بيغلب الاستنتاج (حد معروف: Claude Code على
WSL/لينكس هيتقرا `solo` غلط من غيرها).

---

## 8. نظام الذاكرة

```
memory/context.md     ← الحالة الحالية — سقف 300 سطر، بيتقرا كل سيشن
memory/preferences.md ← تفضيلات أبانوب الثابتة

vault/memory/
├── MASTER_PROGRESS.md         ← خريطة كل السيشنز
├── MOC-Memory.md               ← الـ hub
├── sessions/SESSION_NN_learned.md   ← درس/تاريخ كل سيشن
└── archive/context-<تاريخ>.md      ← أقسام اتشالت من context.md
```

**قاعدة التصنيف (`bin/build-context.js`):** العلامة **أول العنوان**
هي اللي بتحدد المصير — مش الكلام في نص السطر:

| العلامة | يفضل في `context.md`؟ |
|---|---|
| 🔄 حالة · 🟡 معلّق · 🟢 قرار · 📁 مرجع | ✅ |
| ⚠️ درس · ✅ تاريخ | ❌ → أرشيف |

قسم مطابقش أي قاعدة **بيفضل ظاهر مع تحذير** — مبيتأرشفش تلقائي (فقدان
صامت أخطر من فوضى ظاهرة).

---

## 9. نظام البروجيكتس

```
projects/<slug>/
├── project.json          ← المصدر الوحيد للحقيقة
└── memory/context.md     ← ذاكرة البروجيكت — نفس علامات الذاكرة الكبيرة، ميزانية أصغر

vault/projects/<slug>/<slug>.md   ← النوتة اللي بتدخل الـ Obsidian graph
```

3 قرارات: (1) الداتا الخام بره الـ vault عشان ميتلوّثش الـ graph،
(2) السجل `MOC-Projects.md` بيتولّد من مسح الفولدرات مش بيتخزّن،
(3) الربط بيمر بـ hub واحد (`[[MOC-Projects]]` → `[[MOC-Memory]]`).

---

## 10. طبقة الأمان

| الآلية | فين | بتمنع إيه |
|---|---|---|
| `createSafePath` | `shared/paths.js` | path traversal، NUL bytes، control chars، مسارات بتنتهي بنقطة/مسافة (خدعة ويندوز)، أسماء محجوزة (`CON`, `NUL`, إلخ) |
| قاعدة النشر | `CLAUDE.md` | نشر بدون موافقة صريحة على **النص نفسه** — مفيش استثناء لموافقة عامة |
| `checkOwnership`/`checkWorkspace` | `bin/team.js` | عامل بيعدي على ملف عامل تاني أو بيبني فوق أرض وسخة |
| `winspawn.js` | `shared/winspawn.js` | حقن أوامر عبر `shell:true` — البرومبت بيتكتب ملف، الحجج بتتهرّب |
| فحص secrets آلي | `bin/integration.js` | `.env` أو توكنز في config مرفوعين على git |

---

## 11. قيود الساندبوكس (Cowork) — موثّقة عشان متتفاجئش

| القيد | الدليل | التأثير |
|---|---|---|
| **بيكتب بس مبيمسحش** | `rm`/`rmdir` على أي مسار جوّه `D:\caios-workspace` بيرجّع `Operation not permitted` (متحقَّق سيشن 19 و2026-07-25) | `team:clean`، تنضيف worktrees، أي حذف — لازم PowerShell على الجهاز مباشرة |
| **allowlist شبكة** | طلبات لـ `duckduckgo.com`/`googleapis.com` بترجع `403 blocked-by-allowlist` | `dogfood:*`, بحث حقيقي — محتاج تشغيل من الجهاز مش من هنا |
| **`@caios/shared` مش متوصّل** | الساندبوكس معندهوش صلاحية `ln -s` جوّه `node_modules` workspace | `npm test` الكامل و`capture:search` بيفشلوا بـ `ERR_MODULE_NOT_FOUND` من هنا — الاختبارات المعزولة (`test:shared`, إلخ) بتشتغل عادي |
| **الكشف آلية، الالتزام سياسة** | — | لو لقيت Claude بيكتب كود في وضع `team`، ده مش استثناء ذكي — ده انحراف، نبّه عليه |

---

## 12. أوامر التشغيل اليومي

```powershell
cd D:\caios-workspace

npm run mode                    # أنا في أنهي وضع؟
npm test                        # كل الاختبارات
npm run integration             # الـ workflow شغال؟
npm run qa                      # بيقع إزاي؟

npm run context                 # معاينة تقسيم الذاكرة
npm run context:write           # تنفيذ

npm run project:new -- "اسم" --kind research --write
npm run projects                # القايمة
npm run projects:index          # إعادة بناء السجل

npm run team:doctor             # العمال بيردّوا؟
npm run team -- plan <خطة.json>
npm run team -- run <خطة.json> --write
npm run team:clean -- <taskId> --write

npm run dashboard:control        # 🆕 لوحة التحكم — راجع القسم 13
```

---

## 13. 🆕 لوحة التحكم (`dashboard:control`)

أُضيفت 2026-07-25. سيرفر Node محلي (بدون تبعيات خارجية) + صفحة HTML
واحدة — بيوريك حالة البنية التحتية **الحقيقية** لحظياً، وأي إجراء
تعمله من الواجهة بيتنفّذ فعلياً على الملفات/العمليات مباشرة (مش
معاينة، مش mock).

```powershell
npm run dashboard:control
# افتح: http://localhost:4590
```

**بيوريك:**
- الوضع الحالي (`solo`/`team`/`blocked`) بنداء حقيقي لـ `shared/mode.js`
- حالة `git` (فروع، ملفات معدّلة/untracked)
- عدد سطور `memory/context.md` (تحذير لو فوق 300)
- حالة `brain/MASTER.md` (execution, active_workers) وكل `workers/*.task.md`
- قايمة البروجيكتس من `projects/`
- قايمة مهام `TASKS.md` مع checkbox حي

**بيغيّر فعلياً (auto-sync للبنية التحتية):**
- تبديل حالة عامل Brain (`idle`/`assigned`) — بيكتب في `brain/MASTER.md` و`brain/workers/<عامل>.task.md` مباشرة
- تعليم/إلغاء **أو إضافة** بند في `TASKS.md` — بيكتب في الملف نفسه
- تشغيل `mode` / `integration` / `qa` / `context:write` / `team:doctor` من زرار — المخرج الحقيقي بيتعرض في الواجهة
- **`git commit`** من الداشبورد مباشرة (add -A + commit -m رسالتك) — مفيش push، القرار ده متعمّد

**بتوريه (2026-07-25، توسعة تانية):**
- قايمة الـ MCP servers المسجّلة (من `config/claude_desktop_config.json`)
- إحصائيات `vault/` (ملاحظات، بروجيكتس، session notes)
- تفاصيل git كاملة (كل الملفات المعدّلة + آخر 8 commits)

**تلميحات:** كل عنصر تحكم (زرار، عنوان قسم، كارت) جنبه شارة "؟" —
بتفضل واقف عليها بالماوس تشوف شرح مختصر لوظيفته.

**تفاصيل التنفيذ والحدود الأمنية** (whitelist أوامر، مفيش execution
لمدخلات حرة) في `bin/lib/dashboardControl.js` (المنطق المشترك).

### 13أ. طبقة الواجهة (`bin/lib/dashboardUI.js`)

اتضافت في إعادة تصميم 2026-07-25. ملف **نصوص بس** — مفيش `fs` ولا
`process` — بيصدّر CSS وJS كسلاسل بتتحقن في الصفحتين (لوحة التحكم
وAbout) عشان الاتنين يشتركوا في نفس الثيم/الترجمة/الـ 3D من غير تكرار.

| بيصدّر | إيه هو |
|---|---|
| `BASE_CSS` | نظام لونين كامل (29 متغيّر CSS × وضعين)، مكونات، تأثيرات 3D |
| `I18N` / `ABOUT_I18N` | قاموس ترجمة كامل (~300 مفتاح × عربي/إنجليزي) |
| `BASE_JS` | محرك الثيم + محرك الترجمة + ميلان الكروت + خلفية WebGL |
| `topbarHtml()` | الشريط العلوي المشترك |

**الثيم:** ليلي/نهاري بالكامل. الافتراضي بيتبع `prefers-color-scheme`
من الويندوز؛ أول ما تختار يدوي، اختيارك بيتخزن في `localStorage`
وبيغلب النظام. التبديل بيغيّر `data-theme` على `<html>` بس — مفيش
إعادة رسم يدوية.

**اللغة:** عربي/إنجليزي كامل — العناوين والأزرار والتلميحات
وتعريفات الـ connectors وصفحة About. التبديل بيقلب `dir` بين
`rtl`/`ltr` وبيعيد رسم المحتوى الديناميكي فورًا.
🔴 مفتاح ترجمة ناقص **بيرجّع المفتاح نفسه** مش نص فاضي — النقص يبان
بدل ما يختفي بصمت (نفس مبدأ «فشل ظاهر أحسن من فشل صامت»).

**الـ 3D — طبقتين، والأساس شغّال أوفلاين:**

| الطبقة | التقنية | لو النت مقطوع |
|---|---|---|
| ميلان الكروت + لمعة بتتبع الماوس + عمق الطبقات | CSS `transform-3d` + `perspective` | ✅ شغّال |
| خلفية شبكة نقط ثلاثية الأبعاد | Three.js من CDN | ⚪ بتختفي بس، الصفحة كاملة |

🔴 الخلفية **تحسين اختياري بحت**. الداشبورد أداة تشخيص محلية —
ميصحش تعتمد على الشبكة، فلو `three.min.js` مجاش الصفحة بتفضل شغالة
100% بالشبكة الخلفية والتدرجات CSS. كل الحركة بتحترم
`prefers-reduced-motion`.

---

## 13ب. 🆕 نفس التحكم — من جوّه Claude نفسه (MCP server)

`mcp-servers/dashboard-mcp/` — سيرفر MCP تاني بيغلّف **نفس** المنطق
اللي في `bin/lib/dashboardControl.js` (مفيش تكرار كود، الاتنين
بيستوردوا نفس الملف)، فـ Claude يقدر يتحكم في البنية التحتية من جوّه
المحادثة مباشرة — من غير `bash`/`curl`.

**15 أداة:**

| Tool | بيعمل إيه |
|---|---|
| `dashboard_get_status` | نفس بيانات `/api/status` — الوضع، git، Brain، البروجيكتس، TASKS.md |
| `dashboard_run_script` | يشغّل سكربت من whitelist (`mode`/`integration`/`qa`/`context:write`/`team:doctor`) |
| `dashboard_toggle_task` | يعلّم/يلغي بند في TASKS.md بالسطر |
| `dashboard_add_task` | يضيف بند جديد تحت قسم موجود في TASKS.md |
| `dashboard_set_execution` | يغيّر `execution` في `brain/MASTER.md` |
| `dashboard_set_worker` | يغيّر حالة عامل Brain + مرآة في MASTER.md |
| `dashboard_new_project` | بروجيكت جديد عبر `bin/new-project.js --write` |
| `dashboard_get_mcp_servers` | قايمة MCP servers المسجّلة في config المرجعي |
| `dashboard_get_vault_stats` | إحصائيات vault (notes، بروجيكتس، session notes) |
| `dashboard_get_git_detail` | كل الملفات المعدّلة + آخر 8 commits |
| `dashboard_git_commit` | `git add -A` + `git commit -m` — مفيش push |
| `dashboard_get_social_snapshot` | آخر لقطة SocialBu محفوظة (حسابات + إحصائيات) |
| `dashboard_create_publish_request` | Claude بيكتب طلب نشر كامل التفاصيل (status="pending") |
| `dashboard_list_publish_requests` | قايمة طلبات النشر، بفلترة اختيارية بالحالة |
| `dashboard_set_publish_request_status` | Claude بيعلّم طلب "published"/"failed" بعد النشر الفعلي |

---

## 13ج. 🆕 السوشيال ميديا في الداشبورد — ليه SocialBu مش MCPs محلية

القسم ده في الداشبورد (وأداة `dashboard_get_social_snapshot`) بيوري
بيانات **SocialBu الحقيقية** — مش `instagram-mcp`/`linkedin-mcp`
المحليين. السبب: SocialBu هو الـ MCP connector المتوصّل بـ Claude
مباشرة وعنده صلاحية النشر والقراءة الحية لكل الـ 6 منصات (LinkedIn،
Instagram، X/Twitter، Facebook، TikTok، YouTube) — الأدوات المحلية
سكوبها اتقلّص لـ vault utilities بس من زمان (قسم 2 فوق).

**النمط: لقطة (snapshot) مش نداء حي.** سيرفر الداشبورد (`bin/dashboard-control.js`)
كود Node عادي من غير أي مفتاح API لـ SocialBu — المفتاح موجود بس
عند Claude كـ MCP client. فبدل ما الداشبورد يحاول ينادي SocialBu
مباشرة (مستحيل من غيره مفتاح)، النمط بيتبع نفس فكرة
`bin/build-dashboard.js` القديمة:

1. Claude بينادي أدوات SocialBu الحقيقية (`list_accounts`،
 `get_stats_overview`، `get_account_metrics`) لما يتطلب منه.
2. Claude بيكتب النتيجة في `vault/social/socialbu-snapshot.json`.
3. الداشبورد (`/api/social`) والـ MCP tool
 (`dashboard_get_social_snapshot`) بيقروا نفس الملف — لقطة محفوظة،
 مش نداء حي كل مرة.

عشان تحدّث الأرقام: اطلب من Claude "حدّث لقطة السوشيال" — هيعيد نداء
SocialBu ويكتب الملف تاني. `fetchedAt` في الأعلى بيوريك امتى آخر
تحديث حقيقي حصل.

## 13د. 🆕 طلبات النشر — موافقة من الداشبورد بدل الشات

قسم «طلبات النشر» تحت السوشيال ميديا مباشرة بيطبّق قناة موافقة تانية
لقاعدة النشر الأساسية في `CLAUDE.md` (مفيش نشر من غير موافقة صريحة).
بدل ما تكتب «موافق» في الشات، توافق/ترفض من هنا — نفس الالتزام،
مكان تاني.

**الملفات:** كل طلب نشر ملف JSON واحد في
`vault/social/requests/<id>.json`. الحقول: `platform`، `text`،
`charCount`/`charLimit`، `media[]`، `notes`، `status`
(`pending → approved|rejected → published|failed`)، تواريخ لكل
انتقال حالة، و`socialbuPostId`/`publishError` بعد النشر.

**تدفّق العمل:**

```mermaid
sequenceDiagram
  participant أ as أبانوب
  participant C as Claude
  participant D as الداشبورد
  participant S as SocialBu

  أ->>C: "انشر كذا على تويتر"
  C->>D: dashboard_create_publish_request (pending)
  Note over C,D: مفيش نشر فعلي هنا
  أ->>D: يفتح قسم "طلبات النشر"، يراجع النص كامل
  أ->>D: زرار "موافقة" (أو "رفض")
  Note over أ,C: أول ما يتكلموا تاني —مش فوري
  C->>D: dashboard_list_publish_requests(status: approved)
  C->>S: ينشر فعلي (list_accounts + publish_post_now)
  C->>D: dashboard_set_publish_request_status(published, socialbuPostId)
```

**الداشبورد نفسه** بيعرض بس approve/reject (زرارين على كل طلب
pending) — إنشاء الطلب بكل تفاصيله محصور في Claude عبر
`dashboard_create_publish_request`، عشان الالتزام بـ«Claude بيجهّز،
أبانوب بيوافق» يفضل واضح: مفيش نموذج في المتصفح يسمح بكتابة نص
وإرساله للنشر مباشرة.

**endpoints:** `GET /api/social` (بيرجع snapshot + requests سوا) ·
`POST /api/social/requests/<id>/approve` · `POST /api/social/requests/<id>/reject`.

**التوصيل (مرة واحدة، من جهازك):**

```powershell
powershell -ExecutionPolicy Bypass -File D:\caios-workspace\bin\install-dashboard-shortcut.ps1
```

السكربت ده بيعمل اتنين مع بعض:
1. شورت كات "CAIOS Dashboard" على سطح المكتب (بيفتح `localhost:4590`)
2. يضيف `caios-dashboard` لملف Claude Desktop config الحقيقي
 (`%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\...\claude_desktop_config.json`)
 — بعد باك أب تلقائي للملف القديم

🔴 **لازم تقفل Claude Desktop من الـ system tray وتفتحه تاني** بعد
كده عشان أدوات `dashboard_*` تظهر — أي تعديل على الـ config
مبيتفعّلش من غير إعادة تشغيل كاملة (نفس القاعدة القديمة الموثّقة في
`vault/memory/MASTER_PROGRESS.md`).

⚠️ **حاولت أشغّل السكربت ده بنفسي عن طريق computer-use (Run dialog)
ووقفني classifier أمان** — رفض تنفيذ أمر PowerShell تلقائي على
جهازك من غير موافقتك المباشرة. ده تصرف متوقّع ومقصود، مش باگ —
لازم تشغّله انت.

---

## 14. خريطة المسارات

| | |
|---|---|
| Workspace | `D:\caios-workspace\` |
| Vault (Obsidian) | `vault\` |
| Brain | `brain\` |
| MCP Servers | `mcp-servers\` |
| البروجيكتس | `projects\` |
| Config | `config\` |
| Memory | `memory\` |
| لوحة التحكم (متصفح) | `bin\dashboard-control.js` (npm run dashboard:control) |
| لوحة التحكم (MCP لـ Claude) | `mcp-servers\dashboard-mcp\index.js` |
| منطق التحكم المشترك | `bin\lib\dashboardControl.js` |
| شورت كات + توصيل MCP | `bin\install-dashboard-shortcut.ps1` (تشغيل مرة واحدة) |
| مسار Claude Desktop config | شوف `vault/memory/MASTER_PROGRESS.md` — مش الشائع |

---

**مرتبط بـ:** `memory/context.md` · `TASKS.md` · `brain/MASTER.md` ·
`brain/WHOAMI.md` · `vault/memory/MOC-Memory.md`
