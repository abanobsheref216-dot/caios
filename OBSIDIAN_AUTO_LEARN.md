# 📚 Obsidian Auto-Learn System

> **ده الملف اللي Claude بيتبعه تلقائياً في آخر كل سيشن**
> مش محتاج تعمل حاجة — Claude بيعمله أوتوماتيك

---

## ⚙️ كيف بيشتغل

### في بداية كل سيشن:
```
Claude بيقرأ:
1. memory/context.md         ← إيه اللي اتعمل؟
2. memory/preferences.md     ← إيه اللي بتحبه؟
3. vault/memory/SESSION_[آخر رقم]_learned.md
```

### في آخر كل سيشن:
```
Claude بيكتب تلقائياً:
1. vault/memory/SESSION_XX_learned.md
2. يحدّث memory/context.md
3. يحدّث الـ MOC notes المرتبطة
```

---

## 📋 Template الـ Auto-Learn Note

**كل سيشن بتولّد الـ note دي تلقائياً:**

```markdown
---
title: SESSION_{{number}} Learned
tags: [session, memory, learned, auto-generated]
date: {{date}}
time: {{time}}
session_number: {{number}}
status: completed
---

# ✅ SESSION {{number}} — اللي اتعلمه

## 🎯 هدف السيشن
{{session_goal}}

## ✅ اللي اتعمل بنجاح
{{completed_tasks}}

## 🛠️ التقنيات المستخدمة
{{technologies_used}}

## ⚠️ مشاكل واجهتها وحلولها
{{problems_and_solutions}}

## 💡 اللي اتعلمه للمستقبل
{{lessons_learned}}

## 📁 الملفات اللي اتعملت
{{created_files}}

## 🔜 السيشن الجاية
{{next_session_preview}}

## 🔗 مرتبط بـ
[[memory/context]] | [[SESSION_{{prev_number}}_learned]]
```

---

## 📊 Checklist آخر كل سيشن

**قبل ما تقفل Claude، قوله:**
```
"خلص السيشن وحدّث الـ memory"
```

**Claude هيعمل:**

- [ ] يكتب SESSION_XX_learned.md في vault/memory/
- [ ] يحدّث memory/context.md
- [ ] يضيف wikilinks للـ MOC المناسب
- [ ] يحدّث vault/memory/MASTER_PROGRESS.md

---

## 🗺️ MASTER_PROGRESS.md — الخريطة الكاملة

**بيتحدث بعد كل سيشن:**

```markdown
# 🗺️ CAIOS — Master Progress Map

## 📈 الـ Progress

| Session | الهدف | الحالة | تاريخ الإنجاز |
|---------|-------|--------|--------------|
| 01 | Project Setup | ⏳ | — |
| 02 | Obsidian MCP Read | ⏳ | — |
| 03 | Obsidian MCP Write | ⏳ | — |
| 04 | Obsidian Graph | ⏳ | — |
| 05 | YouTube Transcript | ⏳ | — |
| 06 | YouTube Analysis | ⏳ | — |
| 07 | Google Search | ⏳ | — |
| 08 | Research Workflow | ⏳ | — |
| 09 | Instagram Read | ⏳ | — |
| 10 | Instagram Post | ⏳ | — |
| 11 | LinkedIn | ⏳ | — |
| 12 | Twitter/X | ⏳ | — |
| 13 | Social Dashboard | ⏳ | — |
| 14 | Memory System | ⏳ | — |
| 15 | Integration Final | ⏳ | — |

## 🛠️ MCP Servers الشغالة
- [ ] obsidian-mcp
- [ ] youtube-mcp
- [ ] search-mcp
- [ ] social-mcp

## 🔑 API Keys المتاحة
- [ ] Google Custom Search
- [ ] YouTube Data API v3
- [ ] Instagram Graph API
- [ ] LinkedIn API
- [ ] Twitter/X (browser automation)

## 📍 الحالة الحالية
{{current_status}}

## 🔜 التالي
{{next_action}}
```

---

## 🧠 Memory Layers في Obsidian

```
vault/
└── memory/
    ├── context.md              ← الحالة الحالية (بيتحدث دايماً)
    ├── preferences.md          ← تفضيلاتك الثابتة
    ├── decisions.md            ← قرارات مهمة
    ├── MASTER_PROGRESS.md      ← خريطة المشروع
    └── sessions/
        ├── SESSION_01_learned.md
        ├── SESSION_02_learned.md
        └── ...
```

---

## ⚡ الأمر السحري

**قوله في آخر كل سيشن:**
```
"حدّث الـ memory وسجّل اللي اتعمل النهارده"
```

**وهو هيعمل الباقي تلقائياً. 🎯**
