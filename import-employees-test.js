/* ============================================================
   import-employees-test.js — استيراد الموظفين من Excel / CSV
   ------------------------------------------------------------
   • ملف رواتب عربي (اسم الموظف، الوظيفة، الراتب، يوم الصرف…)
   • كشف رواتب إنجليزي (Employee Name, Salary…)
   • التصنيف من اسم الورقة «الموظفين»
   • السقوط الآمن لمبلغ عام في خانة الراتب
   • ملفات العملاء ما اتغيرش تصنيفها
   ============================================================ */
'use strict';
require('./importer.js');
const Imp = globalThis.NizamImport;

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const dl = (a) => a.join('\n');

console.log('\n[1] ملف موظفين عربي — التصنيف والحقول');
const ar = Imp.analyze(Imp.parseDelimited(dl([
  'اسم الموظف,الوظيفة,الراتب,يوم الصرف,الحالة,الهاتف,العنوان',
  'أحمد محمود,محاسب,9000,5,على رأس العمل,01001234567,القاهرة',
  'منى سامي,مندوب مبيعات,7000,25,على رأس العمل,01112223334,الجيزة'
])));
ok('اتعرّف كملف موظفين', ar.entity === 'employees', ar.entity);
ok('عمود الراتب مربوط', ar.mapping.salary === 2, JSON.stringify(ar.mapping));
ok('يوم الصرف اتقرأ كيوم', ar.mapping.dueDay === 3, JSON.stringify(ar.mapping));
ok('سجلين موظفين', ar.records.length === 2, ar.records.length);
ok('الراتب 9000', ar.records[0] && near(ar.records[0].salary, 9000), ar.records[0] && ar.records[0].salary);
ok('يوم الصرف 5', ar.records[0] && ar.records[0].dueDay === 5, ar.records[0] && ar.records[0].dueDay);
ok('الوظيفة اتنقلت', ar.records[0] && ar.records[0].job === 'محاسب', ar.records[0] && ar.records[0].job);
ok('الهاتف اتنقل', ar.records[0] && ar.records[0].phone === '01001234567', ar.records[0] && ar.records[0].phone);
ok('مفيش وضع دفعات للموظفين', ar.mode === 'customers', ar.mode);

console.log('\n[2] كشف رواتب إنجليزي');
const en = Imp.analyze(Imp.parseDelimited(dl([
  'Employee Name,Job,Salary,Pay Day,Phone',
  'Sara Ali,Accountant,12000,1,01099887766'
])));
ok('اتعرّف موظفين من الأعمدة', en.entity === 'employees', en.entity);
ok('الراتب اتقرأ 12000', en.records[0] && near(en.records[0].salary, 12000), en.records[0] && en.records[0].salary);
ok('يوم الصرف 1', en.records[0] && en.records[0].dueDay === 1, en.records[0] && en.records[0].dueDay);

console.log('\n[3] التصنيف من اسم الورقة «الموظفين» + مبلغ عام');
const bySheet = Imp.analyze([
  ['الاسم', 'المبلغ', 'التليفون'],
  ['خالد حسن', '6500', '01055556666']
], { sheetName: 'الموظفين' });
ok('اسم الورقة كفاية للتصنيف', bySheet.entity === 'employees', bySheet.entity);
ok('المبلغ العام اتحول راتب', bySheet.records[0] && near(bySheet.records[0].salary, 6500), bySheet.records[0] && bySheet.records[0].salary);

console.log('\n[4] «الأجر» = راتب');
const ajr = Imp.analyze(Imp.parseDelimited(dl([
  'الاسم,الأجر,الوظيفة',
  'هدى علي,8000,سكرتيرة'
])));
ok('«الأجر» اتعرف كراتب', ajr.entity === 'employees' && ajr.mapping.salary === 1, ajr.entity + ' ' + JSON.stringify(ajr.mapping));

console.log('\n[5] ملف عملاء قديم — التصنيف ما اتغيرش');
const cus = Imp.analyze(Imp.parseDelimited(dl([
  'اسم العميل,رقم التليفون,المبلغ الإجمالي,المقدم,المبلغ الشهري',
  'محمد أحمد,01001234567,120000,20000,5000'
])));
ok('فضل عملاء', cus.entity === 'customers', cus.entity);
ok('الراتب مش مربوط', cus.mapping.salary == null, JSON.stringify(cus.mapping));

console.log('\n[6] ملف بأكثر من ورقة — الموظفون لوحدهم');
(async function () {
  const doc = await Imp.analyzeDocument([
    { name: 'الموظفين', rows: Imp.parseDelimited(dl(['اسم الموظف,الراتب,يوم الصرف', 'أحمد,9000,5'])) },
    { name: 'العملاء', rows: Imp.parseDelimited(dl(['اسم العميل,المبلغ الإجمالي', 'محمد,50000'])) }
  ]);
  ok('موظف واحد اتوزّع لقسم الموظفين', doc.recordsByEntity.employees.length === 1,
    JSON.stringify(Object.keys(doc.recordsByEntity).map((k) => k + ':' + doc.recordsByEntity[k].length)));
  ok('العميل راح قسم العملاء', doc.recordsByEntity.customers.length === 1);
  ok('موردين وشركاء فاضيين', doc.recordsByEntity.suppliers.length === 0 && doc.recordsByEntity.partners.length === 0);
  ok('الورقة اتسمّت موظفين', doc.sheets[0].entity === 'employees', doc.sheets[0].entity);

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  if (fail) process.exitCode = 1;
})();
