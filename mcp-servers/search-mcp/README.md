# search-mcp — البحث على الويب

MCP server بيدّي Claude القدرة يبحث على الويب ويحفظ النتايج في الـ vault.

**بيشتغل من غير أي مفتاح API.**

---

## الأدوات

| الأداة | بتعمل إيه |
|--------|-----------|
| `web_search` | بحث عام — عنوان، لينك، وصف، مصدر، تاريخ |
| `news_search` | بحث أخبار (Brave بس هو اللي عنده بحث أخبار حقيقي) |
| `save_search_results` | يحفظ النتايج كـ note في `vault/research/` |
| `search_status` | يعرض المحركات المتاحة وإيه الناقص لتفعيل الباقي |

---

## المحركات

الترتيب: **اللي عنده مفتاح بيكسب**. آخر واحد مبيحتاجش مفتاح فبيبقى دايماً موجود.

| المحرك | محتاج | الحد | أخبار؟ | الثقة |
|--------|-------|------|--------|-------|
| Google CSE | `GOOGLE_API_KEY` + `GOOGLE_SEARCH_ENGINE_ID` | 100/يوم | ❌ | موثّق |
| Brave | `BRAVE_API_KEY` | 2000/شهر | ✅ | موثّق |
| DuckDuckGo | — | مفيش | ❌ | ⚠️ unverified |

المفاتيح بتتحط في `config/.env`. **صفر تعديل كود** — الـ server بيترقّى لوحده.

> 🏆 **Brave هو المُرشَّح.** مفتاح واحد بدل اتنين، حصة شهرية بدل يومية،
> وهو الوحيد اللي عنده بحث أخبار حقيقي.

---

## ⚠️ يعني إيه "unverified"

الـ DuckDuckGo provider بيقرا **HTML** مفيش وراه أي عقد. الـ fixture اللي
الاختبارات ماشية عليه **مكتوب من الذاكرة** — الـ sandbox اللي الكود اتكتب
فيه كان محجوب عن الإنترنت.

يعني الاختبارات بتثبت إن الـ parser بيعمل اللي إحنا متوقعينه — **مش** إن
توقّعنا صح.

### إزاي تحوّله لـ verified

```powershell
cd D:\caios-workspace\mcp-servers\search-mcp
node capture-fixtures.js
```

بينزّل صفحة حقيقية، يشغّل الـ parser عليها، ويقولك لقى كام نتيجة.
لو نجح بيكتب فوق الـ fixture. بعدها في `providers/duckduckgo.js`:

```js
export const confidence = "unverified";  // → "verified"
```

**لو فشل مبيكتبش** — بيطبّع عيّنة من الـ HTML عشان تشوف اتغيّر إيه.

---

## البنية

```
search-mcp/
├── index.js              ← الـ MCP server (wiring بس — مفيش منطق)
├── search.js             ← fetch + cache + dedupe + rank fusion
├── note.js               ← بناء الـ note للـ vault
├── render.js             ← عرض النتايج كـ markdown
├── providers/
│   ├── result.js         ← الشكل الموحّد + canonicalUrl (أدوات خالصة)
│   ├── index.js          ← اختيار الـ provider
│   ├── duckduckgo.js     ← HTML scraping
│   ├── brave.js          ← JSON API
│   └── google-cse.js     ← JSON API
├── capture-fixtures.js   ← [ويندوز] نزّل fixtures حقيقية
├── dogfood.js            ← [ويندوز] بحث حقيقي end-to-end
└── test/                 ← 120 assertion
```

### قرار التصميم الأساسي

**الـ providers مبتعملش fetch.** كل واحد بيعرّف حاجتين بس:

```js
buildRequest(query, opts) → { url, headers }
parse(body, opts)         → SearchResult[]
```

الـ fetch عايش في `search.js` لوحده. ليه:

1. **الـ parsing بيتّختبر من غير شبكة** — مهم هنا تحديداً، لأن البيئة
   اللي الكود اتكتب فيها محجوبة عن المحركات الأربعة
2. **provider جديد = ملف واحد** — مفيش تعديل في الـ server
3. **الـ fixture بيتحفظ خام** — نفس الـ body اللي الـ parser بيشوفه في الإنتاج

---

## التشغيل

```powershell
# الاختبارات (من الـ root عشان @caios/shared يبقى مربوط)
cd D:\caios-workspace
npm test -w search-mcp

# dogfooding على بحث حقيقي
npm run dogfood -w search-mcp
npm run dogfood -w search-mcp -- "كلمات من عندك"

# تنزيل fixtures حقيقية
npm run capture -w search-mcp
```

> ⚠️ الاختبارات محتاجة `@caios/shared` مربوط — يعني `npm install` من الـ root
> الأول. متحاولش تعمل `ln -s` جوا `node_modules` (بيكسر بيئة ويندوز — درس سيشن 05).

---

## ملاحظات

- الـ server **مبيلخّصش**. `save_search_results` بتاخد الملخص كـ parameter
  من الـ AI — نفس قاعدة `suggest_links` و `save_video_note`
- اسم الـ note فيه التاريخ دايماً، فبحث نفس الكلمة بعد شهر مبيدهسش القديم
- الـ cache (10 دقايق) بيمنع تكرار نفس البحث — بيوفّر حصة جوجل اليومية
- `multi: true` بيدمج كل المحركات المتاحة بـ Reciprocal Rank Fusion —
  deterministic تماماً، مفيش AI جوا الـ server
