# 🧠 CAIOS Brain — العقل المشترك

> نظام تشغيل رباعي داخل CAIOS: Claude مدير · Cursor منفّذ · Codex منفّذ · Antigravity QA.
> **مش** بديل لـ `npm run team` (CLI). ده مسار ملفات: كل أداة بتتفتح لوحدها وتقرا دورها.

## أول ملف تقرأه = هويتك

| أنت مين | اقرأ **فوراً** قبل أي شغل |
|---|---|
| Claude (Desktop / Code) | `brain/identity/claude.md` |
| Cursor | `brain/identity/cursor.md` |
| Codex | `brain/identity/codex.md` |
| Antigravity (`agy`) | `brain/identity/agy.md` |

لو مش متأكد مين أنت → اسأل أبانوب. **ممنوع** تقرأ هوية غيرك وتتصرف بيها.

## الخريطة

```
brain/
├── README.md                 ← أنت هنا
├── MASTER.md                 ← Claude فقط يكتب: المهمة الكبرى والحالة
├── ownership.md              ← مين يملك أي مسار دلوقتي
├── identity/                 ← دساتير الأدوار (تُشرَب حرفياً)
├── protocols/                ← قوانين الـ bus والذاكرة والـ QA
├── workers/                  ← مهام Claude لكل عامل
├── proposals/                ← اقتراحات ذاكرة من العمال (مش كتابة رسمية)
├── inbox/                    ← تقارير إنجاز العمال
├── bus/                      ← رسائل بين النماذج (تنسيق فقط)
└── qa/                       ← مخرجات Antigravity فقط
```

## دورة مختصرة

1. أبانوب → Claude: الهدف
2. Claude يملأ `MASTER.md` + `ownership.md` + `workers/*.task.md`
3. أبانوب يفتح كل أداة ويقول: **كمّل مهمتك**
4. كل عامل يقرأ هويته → ملف مهمته → ينفّذ داخل ملكيته فقط
5. تواصل عبر `bus/` · اقتراح ذاكرة عبر `proposals/` · QA عبر `qa/`
6. Claude يراجع · يقبل/يرفض الذاكرة · يحدّث المهام

التفاصيل الكاملة في `brain/protocols/`.
