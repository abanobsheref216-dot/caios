// CAIOS — اختبارات سجل العمال (scaffolding)
import fs from "fs";
import os from "os";
import path from "path";
import {
  addWorker,
  removeWorker,
  listWorkers,
  listWorkerDetails,
} from "../../bin/lib/workerRegistry.js";

let pass = 0,
  fail = 0;
const ok = (c, m) => (c ? (pass++, console.log("  ✅", m)) : (fail++, console.log("  ❌", m)));

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "caios-wreg-"));
  fs.mkdirSync(path.join(root, "brain", "identity"), { recursive: true });
  fs.mkdirSync(path.join(root, "brain", "workers"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "brain", "MASTER.md"),
    "- **execution:** idle\n\n| عامل | مهمة | حالة |\n|---|---|---|\n| codex | — | idle |\n| agy | — | idle |\n\n## بعده\n",
    "utf8"
  );
  fs.writeFileSync(path.join(root, "brain", "ownership.md"), "# Ownership\n\n## codex\n", "utf8");
  return root;
}

console.log("\n🧱 التوليد الكامل لعامل جديد");
{
  const root = sandbox();
  const r = addWorker(root, { name: "gemini", role: "Worker / Research", probe: "gemini --version" });

  ok(fs.existsSync(path.join(root, "brain", "identity", "gemini.md")), "ملف الهوية اتعمل");
  ok(fs.existsSync(path.join(root, "brain", "workers", "gemini.task.md")), "ملف المهمة اتعمل");
  ok(fs.existsSync(path.join(root, "brain", "bus", "gemini")), "قناة الـ bus اتعملت");
  ok(fs.existsSync(path.join(root, "brain", "inbox")), "مجلد inbox موجود");
  ok(fs.existsSync(path.join(root, "brain", "proposals")), "مجلد proposals موجود");
  ok(fs.existsSync(path.join(root, "brain", "workers.json")), "السجل اتكتب");

  const task = fs.readFileSync(path.join(root, "brain", "workers", "gemini.task.md"), "utf8");
  ok(/^status: idle$/m.test(task), "المهمة بتبدأ idle — مش assigned");
  ok(/owner: gemini/.test(task), "المالك متسجّل صح");
  ok(/brain\/workers\/codex\.task\.md/.test(task), "ملفات العمال التانيين ممنوعة عليه");

  const id = fs.readFileSync(path.join(root, "brain", "identity", "gemini.md"), "utf8");
  ok(/IDENTITY: GEMINI/.test(id), "الهوية بتحمل اسمه");
  ok(/Worker \/ Research/.test(id), "الدور اللي اتحدد اتكتب");
  ok(/ممنوع/.test(id), "حدود الملكية مكتوبة في الدستور");

  const master = fs.readFileSync(path.join(root, "brain", "MASTER.md"), "utf8");
  ok(/\| gemini \| — \| idle \|/.test(master), "اتسجّل في جدول MASTER");
  // 🔴 الانحدار اللي اتمسك: صف جديد بعد سطر فاضي بيكسر الجدول
  ok(!/\| agy \| — \| idle \|\n\n\| gemini/.test(master), "🔴 مفيش سطر فاضي بيكسر الجدول");

  const own = fs.readFileSync(path.join(root, "brain", "ownership.md"), "utf8");
  ok(/## gemini/.test(own), "اتسجّل في ownership");

  ok(listWorkers(root).includes("gemini"), "بيظهر في قايمة العمال");
  ok(r.created.length >= 6, "التقرير بيرجّع كل اللي اتعمل");
}

console.log("\n🛑 الرفض");
{
  const root = sandbox();
  addWorker(root, { name: "gemini" });
  let threw = false;
  try {
    addWorker(root, { name: "gemini" });
  } catch {
    threw = true;
  }
  ok(threw, "بيرفض عامل مكرر");

  for (const bad of ["Bad Name", "a".repeat(40), "", "has space", "sym!bol"]) {
    let t = false;
    try {
      addWorker(root, { name: bad });
    } catch {
      t = true;
    }
    ok(t, `بيرفض الاسم غير الصالح: ${JSON.stringify(bad)}`);
  }

  // الحروف الكبيرة **بتتطبّع** مش بتترفض — أسهل على المستخدم، وبيمنع
  // إنك تضيف "Gemini" و"gemini" كعاملين مختلفين بالغلط.
  const r2 = addWorker(root, { name: "CURSOR2" });
  ok(r2.name === "cursor2", "الاسم بالحروف الكبيرة بيتحوّل صغير مش بيترفض");
  ok(listWorkers(root).includes("cursor2"), "وبيتسجّل بالاسم المطبّع");
}

console.log("\n🗄️ التقاعد مش حذف");
{
  const root = sandbox();
  addWorker(root, { name: "aider" });
  removeWorker(root, "aider");
  ok(!listWorkers(root).includes("aider"), "اتشال من القايمة النشطة");
  ok(fs.existsSync(path.join(root, "brain", "identity", "aider.md")), "🔴 ملفاته اتسابت — تقاعد مش حذف");
  let threw = false;
  try {
    removeWorker(root, "nope");
  } catch {
    threw = true;
  }
  ok(threw, "بيرفض تقاعد عامل مش موجود");
}

console.log("\n🌱 البذرة الافتراضية");
{
  const root = sandbox();
  const names = listWorkers(root);
  ok(names.includes("cursor") && names.includes("codex") && names.includes("agy"), "العمال الأصليين موجودين من غير سجل");
  ok(listWorkerDetails(root).every((w) => w.role), "كل عامل ليه دور موصوف");
}

console.log("\n" + (fail ? `❌ ${fail} فشلت` : `✅ كل الـ ${pass} نجحت`));
process.exit(fail ? 1 : 0);
