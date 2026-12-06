/* ============================================================
   import-entity-test.js — هل الملف بيتوزّع على القسم الصح؟
   ------------------------------------------------------------
   الهدف: أي ملف Excel/CSV/PDF قديم يتقرأ ويعرف نوعه من:
     • اسم الورقة داخل الملف
     • سطر العنوان فوق الجدول
     • أسماء الأعمدة (مشتريات/توريد، حصة/رأس مال/مسحوبات)
   ويتحول لسجلات بالشكل اللي كل قسم محتاجه:
     • عميل: تعاقد/مقدم/قسط/مدفوع/متبقي
     • مورد: مشتريات/مدفوع/باقي  (تتحول لحركات في app.js)
     • شريك: حصة/رأس مال/مسحوبات
   والتأكيد إن ملفات العملاء القديمة ما اتغيرش تصنيفها.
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

console.log('\n[1] ملف موردين — التصنيف من الأعمدة');
const supCsv = [
  'اسم المورد,رقم التليفون,المهنة,العنوان,إجمالي المشتريات,المدفوع,الباقي,ملاحظات',
  'شركة النور للتوريدات,01001112223,أجهزة كهربائية,القاهرة,150000,90000,60000,مورد أساسي',
  'مؤسسة الأمل,01155556666,أدوات مكتبية,الجيزة,40000,40000,0,'
].join('\n');
const supRows = Imp.parseDelimited(supCsv);
const sup = Imp.analyze(supRows);
ok('اتعرّف كملف موردين', sup.entity === 'suppliers', sup.entity);
ok('ثقة التصنيف عالية', sup.entityConfidence >= 0.85, sup.entityConfidence);
ok('عمود الاسم مربوط', sup.mapping.name === 0, JSON.stringify(sup.mapping));
ok('عمود المشتريات مربوط بـ incoming', sup.mapping.incoming === 4, JSON.stringify(sup.mapping));
ok('سجلين موردين', sup.records.length === 2, sup.records.length);
ok('المشتريات اتقرأت 150000', near(sup.records[0].total, 150000), sup.records[0] && sup.records[0].total);
ok('المدفوع اتقرأ 90000', near(sup.records[0].paid, 90000), sup.records[0] && sup.records[0].paid);
ok('الباقي اتقرأ 60000', near(sup.records[0].rest, 60000), sup.records[0] && sup.records[0].rest);
ok('المهنة اتنقلت', sup.records[0].job === 'أجهزة كهربائية', sup.records[0].job);
ok('مفيش وضع دفعات للموردين', sup.mode === 'customers', sup.mode);

console.log('\n[2] ملف موردين — التصنيف من اسم الورقة لو الأعمدة مبهمة');
const supRows2 = [
  ['كشف حساب الموردين', '', ''],
  ['الاسم', 'التليفون', 'المبلغ'],
  ['مورد الخير', '01099998888', '25000']
];
const sup2 = Imp.analyze(supRows2, { sheetName: 'الموردين' });
ok('اسم الورقة «الموردين» كفاية للتصنيف', sup2.entity === 'suppliers', sup2.entity);
ok('المبلغ اتقرأ كمشتريات', sup2.records.length === 1 && near(sup2.records[0].total, 25000), sup2.records[0] && sup2.records[0].total);

console.log('\n[3] ملف شركاء — حصة ورأس مال ومسحوبات');
const parCsv = [
  'اسم الشريك,الصفة,الحصة %,رأس المال,المسحوبات,ملاحظات',
  'أحمد محمود,شريك مؤسس,40,200000,15000,شريك من 2020',
  'سامي فؤاد,شريك,60,300000,0,'
].join('\n');
const par = Imp.analyze(Imp.parseDelimited(parCsv));
ok('اتعرّف كملف شركاء', par.entity === 'partners', par.entity);
ok('عمود الحصة مربوط', par.mapping.share === 2, JSON.stringify(par.mapping));
ok('عمود رأس المال مربوط', par.mapping.capital === 3, JSON.stringify(par.mapping));
ok('عمود المسحوبات مربوط', par.mapping.withdrawals === 4, JSON.stringify(par.mapping));
ok('سجلين شركاء', par.records.length === 2, par.records.length);
ok('الحصة 40%', near(par.records[0].share, 40), par.records[0] && par.records[0].share);
ok('رأس المال 200000', near(par.records[0].capital, 200000), par.records[0] && par.records[0].capital);
ok('المسحوبات 15000', near(par.records[0].withdrawals, 15000), par.records[0] && par.records[0].withdrawals);
ok('الصفة اتقرأت', par.records[0].role === 'شريك مؤسس', par.records[0].role);

console.log('\n[4] ملف عملاء قديم — التصنيف ما اتغيرش');
const cusCsv = [
  'اسم العميل,رقم التليفون,المبلغ الإجمالي,المقدم,المبلغ الشهري,المتبقي',
  'محمد أحمد,01001234567,120000,20000,5000,100000'
].join('\n');
const cus = Imp.analyze(Imp.parseDelimited(cusCsv));
ok('اتعرّف كملف عملاء', cus.entity === 'customers', cus.entity);
ok('السجل بشكل العميل', cus.records.length === 1 && near(cus.records[0].total, 120000), JSON.stringify(cus.records[0] || {}));

console.log('\n[5] ملف دفعات — يفضل عملاء ويفضل وضع الدفعات');
const payCsv = [
  'التاريخ,اسم العميل,المبلغ المدفوع,ملاحظات',
  '2025-05-01,محمد أحمد,3000,دفعة مايو'
].join('\n');
const pay = Imp.analyze(Imp.parseDelimited(payCsv));
ok('اتعرّف عملاء', pay.entity === 'customers', pay.entity);
ok('اتعرّف وضع دفعات', pay.mode === 'payments', pay.mode);
ok('الدفعة اتقرأت', pay.records.length === 1 && near(pay.records[0].amount, 3000), JSON.stringify(pay.records[0] || {}));

console.log('\n[6] اختيار المستخدم بيغلب التلقائي');
const forced = Imp.analyze(Imp.parseDelimited(cusCsv), { entity: 'suppliers' });
ok('العنوان اليدوي اتطاع (موردون)', forced.entity === 'suppliers', forced.entity);
ok('الثقة 1 عند الاختيار اليدوي', forced.entityConfidence === 1, forced.entityConfidence);
ok('المبلغ اتحول لمشتريات', near(forced.records[0].total, 120000), forced.records[0] && forced.records[0].total);

console.log('\n[7] عنوان تقرير فوق الجدول بيفرّق');
const titled = [
  'شركة النور — كشف حساب موردين',
  'من 2025-01-01 إلى 2025-06-30',
  'الاسم,التليفون,الوارد,المدفوع له',
  'مورد الصفا,01012345678,70000,70000'
];
const tres = Imp.analyze(Imp.parseDelimited(titled.join('\n')));
ok('العنوان فوق الجدول كفاية', tres.entity === 'suppliers', tres.entity);
ok('«الوارد» = مشتريات', tres.mapping.incoming === 2, JSON.stringify(tres.mapping));
ok('«المدفوع له» = مدفوع', tres.mapping.paid === 3, JSON.stringify(tres.mapping));

console.log('\n[8] ملف موظفين — يتصنّف موظفين مش عملاء');
const emp = [
  'اسم الموظف,الوظيفة,الراتب,تاريخ التعيين',
  'خالد سامي,محاسب,9000,2024-03-01'
];
const eres = Imp.analyze(Imp.parseDelimited(emp.join('\n')));
ok('اتصنّف موظفين', eres.entity === 'employees', eres.entity);
ok('الراتب اتقرأ', eres.records[0] && Number(eres.records[0].salary) === 9000, eres.records[0] && eres.records[0].salary);

console.log('\n[9] أدلة متعادلة — الأولوية للعملاء');
const tie = [['العملاء والموردون'], ['الاسم', 'المبلغ'], ['شركة', '1000']];
const tieRes = Imp.analyze(Imp.parseDelimited(tie.map(function (r) { return r.join(','); }).join('\n')));
ok('التعادل بيرجع عملاء', tieRes.entity === 'customers', tieRes.entity);

console.log('\n[10] دالة detectEntity مباشرة');
const d1 = Imp.detectEntity([['الاسم', 'الكمية']], 0, ['اسم المورد', 'قيمة التوريد'], '');
ok('detectEntity: موردون', d1.entity === 'suppliers', JSON.stringify(d1.scores));
const d2 = Imp.detectEntity([['الاسم']], -1, ['اسم الشريك', 'الحصة'], 'شركاء');
ok('detectEntity: شركاء', d2.entity === 'partners', JSON.stringify(d2.scores));
ok('detectEntity بترجّع الأدلة', Array.isArray(d2.signals) && d2.signals.length > 0, JSON.stringify(d2.signals));

console.log('\n──────────────────────────────');
console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
if (fail) process.exitCode = 1;
