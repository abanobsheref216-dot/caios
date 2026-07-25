# research-mcp — الـ Research Workflow

الـ server اللي بيربط `search-mcp` و `youtube-mcp` و الـ vault مع بعض.

```
research_topic("موضوع")
        ↓  (بالتوازي)
بحث ويب  ·  بحث يوتيوب  ·  قراية أول 3 صفحات
        ↓
الـ AI بيقرا المادة الخام ويحلل
        ↓
save_research_report(summary, web_findings, video_findings, conclusions)
        ↓
vault/research/YYYY-MM-DD-الموضوع.md  →  [[MOC-Research]]
```

## الـ Tools

| Tool | بيعمل إيه |
|------|-----------|
| `research_topic` | بحث ويب + فيديوهات + قراية صفحات في نداء واحد |
| `fetch_page` | صفحة ويب → نص نضيف، مع تقييم جودة |
| `save_research_report` | التقرير في الـ vault بتحذيرات وحدود |
| `research_status` | وصلت لفين وإيه اللي فشل |

## ⚠️ حاجات لازم تعرفها

**الـ server مبيلخّصش.** `summary` و `conclusions` parameters من الـ AI.
نفس القاعدة في كل server في CAIOS: tool بينادي AI بيبقى بطيء، غالي،
ومش قابل للاختبار.

**الصفحات اللي محتواها JavaScript بترجع `quality: "empty"`.** ده مش باگ —
الـ fetch بيشوف الـ HTML الأولي بس. الفرق بين "مقدرتش أوصل" (error)
و"وصلت ومفيش حاجة" (empty) بيوصل للـ AI صراحةً.

**الفشل الجزئي مش بيوقّع الباقي.** صفحة بترجّع 403 أو yt-dlp مش متنصب
مبيوقّعوش البحث — بيتكتبوا في قسم "حدود البحث" في التقرير.

**حماية SSRF.** `fetch_page` بترفض `localhost` والشبكات الخاصة و
`169.254.169.254` **قبل** ما تعمل أي طلب.

## التشغيل

```powershell
cd D:\caios-workspace
npm install                # لازم — ده workspace جديد
npm run test:research      # 69 assertion
npm run dogfood:research   # ⚠️ من ويندوز بس — محتاج إنترنت
```

## الاعتماديات

بنستورد **ملفات داخلية** من الـ servers التانية:

```js
import { runSearch } from "search-mcp/search.js";
import * as ytdlp from "youtube-mcp/ytdlp.js";
```

مش `import "search-mcp"` — الـ `main` بتاعهم بيشغّل MCP server على stdio
أول ما يتحمّل، وده كان هيخرّب البروتوكول على نفس الـ stdout.
