// CAIOS — اختبارات ضاغط الملفات
import { compressText, verifySubstance, estimateTokens, projectLevels } from '../../bin/lib/compress.js';
import fs2 from 'fs';
let pass=0,fail=0;
const ok=(c,m)=>c?(pass++,console.log('  ✅',m)):(fail++,console.log('  ❌',m));

const sample = `---
title: test
tags: [a, b]
---

# عنوان    رئيسي


<!-- تعليق مخفي لازم يتشال -->

ده نص فيه   مسافات كتير، واللي هو حشو، وبشكل عام كلام زيادة.

\`\`\`js
const x = {  a: 1,   b: 2 };   // مسافات الكود لازم تفضل
\`\`\`

شوف \`npm run mode\` و [[MOC-Memory]] و https://example.com/a?b=1
المسار D:\\caios-workspace\\vault والرقم 4590 و 300 سطر.

──────────────────────────────────────────

| عمود | تاني |
|---|---|
| قيمة | 42 |

🔴 علامة مهمة · 🟢 قرار · ⚠️ درس

In order to test, it is important to note that this is able to work.
`;

console.log('\n🔒 الجوهر محمي في كل المستويات');
for (const lvl of ['safe','medium','ultra']) {
  const out = compressText(sample, lvl);
  const v = verifySubstance(sample, out);
  ok(v.ok, `${lvl}: الجوهر سليم${v.ok?'':' — ضاع: '+v.lost.join(',')}`);
  ok(out.includes('const x = {  a: 1,   b: 2 };'), `${lvl}: مسافات الكود اتحفظت`);
  ok(out.includes('https://example.com/a?b=1'), `${lvl}: الرابط اتحفظ`);
  ok(out.includes('[[MOC-Memory]]'), `${lvl}: الـ wikilink اتحفظ`);
  ok(out.includes('D:\\caios-workspace\\vault'), `${lvl}: مسار ويندوز اتحفظ`);
  ok(out.includes('`npm run mode`'), `${lvl}: inline code اتحفظ`);
  ok(out.includes('| قيمة | 42 |'), `${lvl}: صف الجدول اتحفظ`);
  ok(out.includes('🔴') && out.includes('🟢') && out.includes('⚠️'), `${lvl}: علامات الحالة اتحفظت`);
  ok(out.startsWith('---\ntitle: test'), `${lvl}: الـ frontmatter اتحفظ`);
  ok(!/\u0000/.test(out), `${lvl}: 🔴 مفيش NUL متسرّب في المخرج`);
}

console.log('\n🧹 كل مستوى بيعمل اللي المفروض يعمله');
const s = compressText(sample,'safe'), m = compressText(sample,'medium'), u = compressText(sample,'ultra');
ok(s.includes('<!-- تعليق'), 'safe: مبيشلش تعليقات HTML');
ok(!m.includes('<!-- تعليق'), 'medium: بيشيل تعليقات HTML');
ok(m.includes('عنوان رئيسي'), 'medium: بيلم المسافات المتعددة');
ok(u.includes('to test') && !/in order to/i.test(u), 'ultra: بيشيل الحشو الإنجليزي');
ok(!/بشكل عام/.test(u), 'ultra: بيشيل الحشو العربي');
ok(m.includes('———'), 'medium: بيقصّر الخط الزخرفي');

console.log('\n📉 التوفير بيزيد مع المستوى');
const ts=estimateTokens(s), tm=estimateTokens(m), tu=estimateTokens(u), t0=estimateTokens(sample);
console.log(`     أصلي ${t0} → safe ${ts} → medium ${tm} → ultra ${tu}`);
ok(ts<=t0, 'safe ≤ الأصلي');
ok(tm<ts, 'medium أقل من safe');
ok(tu<tm, 'ultra أقل من medium');

console.log('\n♻️ الثبات (idempotent)');
ok(compressText(u,'ultra')===u, 'ضغط المضغوط تاني مبيغيّرش حاجة');



// ─── انحدار: حراس متداخلة (صف جدول فيه inline code) ──────────────────
// الحالة دي بالظبط هي اللي فاتت من الاختبار الأول وظهرت على CLAUDE.md
console.log('\n🪆 حراس متداخلة');
const nested = `| الأداة | الأمر |
|---|---|
| الوضع | \`npm run mode\` |
| الاختبار | \`npm test\` وبعدها [[MOC-Memory]] |

نص عادي فيه \`كود\` و https://x.com/y
`;
for (const lvl of ['safe','medium','ultra']) {
  const o = compressText(nested, lvl);
  ok(!/@@CAIOS_SLOT_/.test(o), `${lvl}: 🔴 مفيش حارس متسرّب مع التداخل`);
  ok(o.includes('`npm run mode`'), `${lvl}: الكود جوّه الجدول رجع سليم`);
  ok(o.includes('[[MOC-Memory]]'), `${lvl}: wikilink جوّه الجدول رجع سليم`);
}

// ─── انحدار: ملفات المشروع الحقيقية ─────────────────────────────────
console.log('\n📄 الملفات الحقيقية — الضغط لازم يصغّر مش يكبّر');
for (const f of ['CLAUDE.md','memory/context.md','ARCHITECTURE.md','AGENTS.md']) {
  // 🔴 memory/context.md شخصي — مش موجود في نسخة عامة طازة (كل مستخدم
  // بيبني بتاعه من memory/context.md.example). SKIP هنا مش فشل.
  const target = new URL('../../'+f, import.meta.url);
  if (!fs2.existsSync(target)) {
    console.log(`  ⏭️  ${f} مش موجود — SKIP (طبيعي في نسخة عامة طازة)`);
    continue;
  }
  const raw = fs2.readFileSync(target,'utf8');
  for (const lvl of ['safe','medium','ultra']) {
    const o = compressText(raw, lvl);
    const v = verifySubstance(raw, o);
    ok(!/@@CAIOS_SLOT_/.test(o), `${f} @${lvl}: مفيش حارس متسرّب`);
    ok(o.length <= raw.length, `${f} @${lvl}: الحجم مزادش (${raw.length}→${o.length})`);
    ok(v.ok, `${f} @${lvl}: الجوهر سليم${v.ok?'':' — ضاع: '+v.lost.join(',')}`);
  }
}

console.log('\n' + (fail?`❌ ${fail} فشلت`:`✅ كل الـ ${pass} نجحت`));
process.exit(fail?1:0);
