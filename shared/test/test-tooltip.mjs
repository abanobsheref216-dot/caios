// CAIOS — اختبارات فقاعة التلميح (موضع + قص الحواف)
import { BASE_JS, I18N } from '../../bin/lib/dashboardUI.js';
let pass=0,fail=0; const ok=(c,m)=>c?(pass++,console.log('  ✅',m)):(fail++,console.log('  ❌',m));

const listeners={};
const bubble={ id:'', textContent:'', style:{}, classList:{ _s:new Set(),
  add(c){this._s.add(c);}, remove(c){this._s.delete(c);}, contains(c){return this._s.has(c);} },
  offsetWidth:300, offsetHeight:80 };
globalThis.window={ matchMedia:()=>({matches:false,addEventListener(){}}), innerWidth:1200, innerHeight:800,
  addEventListener(){} };
globalThis.localStorage={ getItem:()=>null, setItem(){} };
globalThis.IntersectionObserver=class{observe(){}unobserve(){}};
globalThis.document={
  documentElement:{ setAttribute(){}, getAttribute:()=>'dark' },
  getElementById:()=>null,
  querySelectorAll:()=>[],
  body:{ appendChild(el){ Object.assign(bubble, {id:el.id}); } },
  createElement:()=>bubble,
  head:{appendChild(){}},
  addEventListener(ev,fn){ listeners[ev]=fn; },
};

const fn=new Function('I18N_DATA', BASE_JS+'\nreturn { showTip, hideTip };');
const eng=fn(I18N);

function tipEl(rect, text='تلميح تجريبي طويل شوية عشان نقيس المكان'){
  return { getAttribute:k=>k==='data-tip'?text:null, getBoundingClientRect:()=>rect };
}

console.log('\n🎈 فقاعة التلميح');
// عنصر في النص — الفقاعة فوقه ومتمركزة
eng.showTip(tipEl({top:400,bottom:415,left:600,right:615,width:15,height:15}));
ok(bubble.classList.contains('on'),'الفقاعة بتظهر');
ok(parseInt(bubble.style.top)===400-80-8,'بتتحط فوق العنصر لما فيه مكان');
ok(parseInt(bubble.style.left)===Math.round(600+7.5-150),'متمركزة على العنصر');

// عنصر قريب من فوق — لازم تنزل تحته
eng.showTip(tipEl({top:20,bottom:35,left:600,right:615,width:15,height:15}));
ok(parseInt(bubble.style.top)===35+8,'🔴 بتنزل تحت لما مفيش مكان فوق');

// عنصر عند الحافة اليمين — لازم تتلزق جوّه الشاشة
eng.showTip(tipEl({top:400,bottom:415,left:1190,right:1205,width:15,height:15}));
ok(parseInt(bubble.style.left)===1200-300-10,'🔴 بتتلزق جوّه الشاشة من اليمين');

// عنصر عند الحافة الشمال
eng.showTip(tipEl({top:400,bottom:415,left:2,right:17,width:15,height:15}));
ok(parseInt(bubble.style.left)===10,'🔴 بتتلزق جوّه الشاشة من الشمال');

// من غير data-tip = مفيش عرض
bubble.classList.remove('on');
eng.showTip({ getAttribute:()=>null, getBoundingClientRect:()=>({}) });
ok(!bubble.classList.contains('on'),'عنصر من غير نص مبيعرضش فقاعة');

eng.showTip(tipEl({top:400,bottom:415,left:600,right:615,width:15,height:15}));
eng.hideTip();
ok(!bubble.classList.contains('on'),'بتختفي مع hideTip');

console.log('\n'+(fail?`❌ ${fail} فشلت`:`✅ كل الـ ${pass} نجحت`));
process.exit(fail?1:0);
