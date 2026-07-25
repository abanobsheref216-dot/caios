# 🧠 MASTER — لوحة المدير

> **كاتب وحيد:** Claude (`brain/identity/claude.md`)
> **الباقي:** قراءة فقط. أي تعديل من غير Claude = خرق نظام.

---

## الحالة

- **status:** `idle`
- **execution:** —

- **mission_id:** —
- **active_workers:** []
- **updated:** 2026-07-25 06:44
- **summary:** مفيش مهمة نشطة. استنى هدف من أبانوب.

---

## الهدف

_(فاضي لحد ما Claude يكتب مهمة جديدة)_

---

## الخطة

_(فاضي)_

---

## توزيع الأدوار الحالي

| عامل | المهمة | الحالة |
|---|---|---|
| cursor | — | idle |
| codex | — | idle |
| agy | — | idle |

---

## قرارات المدير

_(تُضاف كتاريخ مختصر أثناء المهمة)_

---

## تعريف «خلصت»

حسب `execution`:

- **`claude-solo`:** الشغل اتنفّذ · MASTER محدّث · لو مفيش عمال متعيّنين لاحقاً → مفيش اشتراط تقارير عمال/QA
- **`team` / `team-partial`:** كل `workers/*.task.md` للـ `active_workers` = `done` أو `cancelled`
- لو `agy` كان ضمن `active_workers`: `qa/findings.md` من غير `BLOCKER` مفتوح
- اقتراحات الذاكرة اتراجعت (accept/reject) إن وُجدت
- أبانوب وافق على الإغلاق إن لزم
