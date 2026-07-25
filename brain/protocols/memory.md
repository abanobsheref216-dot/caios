# بروتوكول الذاكرة — قراءة موحّدة · كتابة باقتراح

## المبدأ

- **الكل يقرأ** الذاكرة الموحّدة: `memory/**` وغالباً `vault/**`
- **الكل ما عدا Claude ممنوع يكتب** هناك مباشرة
- أي نموذج عايز يعدّل معرفة → ملف اقتراح خاص بيه
- **Claude وحده** يقرر يدخل الـ RAG / الذاكرة الرسمية ولا لأ

## ملفات الاقتراح

| النموذج | الملف |
|---|---|
| cursor | `brain/proposals/cursor.memory.md` |
| codex | `brain/proposals/codex.memory.md` |
| agy | `brain/proposals/agy.memory.md` |

كل ملف = طابور اقتراحات (الأحدث فوق أو بأرقام). متامسحش اقتراحات غيرك.

## شكل اقتراح واحد

```md
### PROP-<agent>-<n>
- status: pending | accepted | rejected
- type: lesson | decision | open | reference | fact | correction
- proposed_target: memory/context.md | vault/... | other
- why: ...
- evidence: path أو أمر أو ملاحظة
- body: |
    النص المقترح بالظبط...
- manager_decision: (يملاه Claude)
- manager_note: ...
- written_to: (لو accepted — المسار النهائي)
```

## واجبات Claude عند المراجعة

1. يتحقق من الصحة والدليل
2. يختار مكان التخزين الصح (state قصير ≠ lesson في vault)
3. يكتب القرار على نفس الـ PROP
4. لو accepted → **هو** ينقل النص للهدف
5. متخلّيش `pending` تتكدس بلا مراجعة في نهاية المهمة

## ممنوع

- عامل ينسخ اقتراحه بنفسه إلى `memory/` أو `vault/`
- قبول جماعي من غير قراءة
- تخزين أسرار في الذاكرة
