# بروتوكول Bus — تواصل بدون تداخل شغل

## الغرض

قناة كلام بين `cursor` · `codex` · `agy` · (اختياري لـ Claude عبر أبانوب).  
**التنسيق فقط.** مش لنقل باتشات كبيرة ولا لكتابة كود في ملكية غيرك.

## أين

```
brain/bus/<to>/from-<from>-<YYYYMMDD-HHMM>.md
```

أمثلة:

- `brain/bus/codex/from-cursor-20260722-1530.md`
- `brain/bus/agy/from-codex-20260722-1600.md`
- `brain/bus/cursor/from-agy-20260722-1610.md`

`<to>` = المستلم فقط هو المقصود يقرأ ويتحرك.  
المتعة: أي حد يقدر يكتب **إلى** غيره؛ محدش يمسح رسائل غيره.

## شكل الرسالة (إلزامي)

```md
---
from: cursor|codex|agy|claude
to: cursor|codex|agy|claude
mission_id: ...
type: question | request | blocker | notify | review-ask
re: optional-short-ref
---

## المطلوب
...

## السياق
...

## مسارات مرتبطة (لو فيه)
- path (owned by: ...)

## رد متوقع
- نعم/لا / قرار / تأكيد قراءة فقط
```

## قواعد

1. قرأت رسالة موجّهة ليك؟ أضف في نهايتها:

```md
## ACK
- read_by: <اسمك>
- at: YYYY-MM-DD HH:mm
- action: none | replied | will-fix-in-own-paths
```

2. **ممنوع** تعدّل ملفات المستلم «عشان تخلّص الطلب» لو مش ملكك.
3. لو الطلب يحتاج تغيير ملكية → الرسالة لازم توصل لـ Claude (عبر أبانوب أو `bus/claude/` إن استُخدم).
4. متستخدمش الـ bus لكتابة أسرار أو توكنات.
5. بعد ACK، الشغل الفعلي في مساراتك أنت + تحديث تقريرك.

## مجلدات مستهدفة

كل مجلد تحت `bus/` فيه `.gitkeep` عشان يفضل موجود فاضي.
