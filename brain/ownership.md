# 🔒 Ownership — ملكية المسارات

> **كاتب وحيد أثناء المهمة:** Claude
> العمال يلتزمون حرفياً. لو المسار مش في جدولك → **متلمسهوش**.

---

## قواعد عامة (دائمة)

| المسار | المالك |
|---|---|
| `brain/MASTER.md` | Claude فقط |
| `brain/ownership.md` | Claude فقط |
| `brain/workers/*.task.md` | Claude فقط (كتابة) · العامل المعني (قراءة) |
| `brain/identity/**` | Claude فقط (أي تغيير على الدستور) |
| `brain/protocols/**` | Claude فقط |
| `memory/**` | Claude فقط (كتابة رسمية) · الكل يقرأ |
| `vault/**` | Claude فقط لقبول RAG · الكل يقرأ |
| `brain/proposals/<agent>.memory.md` | `<agent>` فقط |
| `brain/inbox/<agent>.report.md` | `<agent>` فقط |
| `brain/bus/<to>/` | أي حد يكتب **إلى** `<to>` · `<to>` يقرأ ويعلّم قرأ |
| `brain/qa/**` | `agy` فقط |
| `shared/` · `bin/` · `config/` · `package.json` | **حسّاس** — ممنوع من غير مهمة Claude صريحة |

---

## ملكية المهمة الحالية

> تتحرّك مع كل مهمة. لما `MASTER.status = idle` الجدول تحت فاضي.

| المسار / الـ glob | المالك | ملاحظات |
|---|---|---|
| — | — | مفيش مهمة نشطة |

---

## تعارض

لو محتاج تغيّر ملف مش في ملكيتك:

1. **متعدّلوش**
2. اكتب رسالة في `brain/bus/<المالك>/` تطلب التغيير أو التنسيق
3. استنى رد المالك أو تحديث ملكية من Claude
