/* ============================================================
   import-pipeline-test.js — محرّك الاستيراد الشامل (ETL)
   ------------------------------------------------------------
   الهدف: أي ملف Excel/CSV/PDF — مهما كان شكله أو لغته — يتحليل
   ويتوزّع على الأقسام الصح، من غير ما يضيّع صف واحد:

     • الورقة الواحدة بتتقسّم لكتل (قسم عملاء ثم قسم موردين…)
     • صفوف الإجماليات والتذييل والعناوين ماتتحسبش سجلات
     • الخلايا المدمجة بتتعمّم على نطاقها
     • السطر اللي مالوش اسم ما يتمسحش — بيروح «قائمة مراجعة» بسببه
     • تقرير استيراد: مقروء / موزّع لكل قسم / مستبعد بسببه / مراجعة
     • كل الأوراق في ملف واحد، وكل ورقة تروح لقسمها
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
const dl = (arr) => arr.join('\n');

/* [1] ورقة واحدة فيها قسمين: عملاء ثم موردين */
console.log('\n[1] ورقة واحدة فيها قسمين — كل قسم لقسمه');
const mixedRows = Imp.parseDelimited(dl([
  'كشف حساب شركة النور',
  'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم,القسط,تاريخ البدء',
  'محمد أحمد,01001234567,120000,20000,5000,2025-01-15',
  'سارة علي,01211234567,60000,0,2500,2025-03-01',
  'الإجمالي,,180000,20000,7500,',
  'قائمة الموردين',
  'اسم المورد,التليفون,إجمالي المشتريات,المدفوع,الباقي',
  'شركة الأمل,01155556666,90000,40000,50000',
  'مؤسسة النور,01099998888,30000,30000,0',
  'إجمالي المشتريات,,120000,70000,50000'
]));
const mixed = Imp.analyze(mixedRows);
ok('الورقة اتقسمت لكتلتين', mixed.blocks.length === 2, mixed.blocks.length);
ok('الكتلة الأولى عملاء', mixed.blocks[0] && mixed.blocks[0].entity === 'customers', mixed.blocks[0] && mixed.blocks[0].entity);
ok('الكتلة التانية موردين', mixed.blocks[1] && mixed.blocks[1].entity === 'suppliers', mixed.blocks[1] && mixed.blocks[1].entity);
ok('اتقرأ عميلين', mixed.blocks[0] && mixed.blocks[0].records.length === 2, mixed.blocks[0] && mixed.blocks[0].records.length);
ok('اتقرأ موردين', mixed.blocks[1] && mixed.blocks[1].records.length === 2, mixed.blocks[1] && mixed.blocks[1].records.length);
ok('مشتريات المورد اتحسبت 90000', mixed.blocks[1] && near(mixed.blocks[1].records[0].total, 90000), mixed.blocks[1] && mixed.blocks[1].records[0].total);
ok('مفيش سجل اسمه «الإجمالي»', !mixed.blocks[0].records.some(function (r) { return /اجمالي|إجمالي/.test(r.name); }),
  mixed.blocks[0].records.map(function (r) { return r.name; }).join('|'));
ok('صفوف الإجمالي اتسجلت بسببها', (mixed.excluded['صف إجمالي/تجميع'] || 0) >= 2, JSON.stringify(mixed.excluded));
ok('صافي الداتا محفوظ (مفيش ضياع صفوف)', mixed.blocks[0].records.length + mixed.blocks[1].records.length === 4);

/* [2] السطر اللي مالوش اسم — مراجعة، مش حذف */
console.log('\n[2] سطر فيه بيانات بدون اسم');
const noName = Imp.analyze(Imp.parseDelimited(dl([
  'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم',
  'محمد أحمد,01001234567,120000,20000',
  ',01122334455,30000,0',
  'علي حسن,01099887766,45000,5000'
])));
ok('السطر بدون اسم اتسجل مستبعد بسبب', noName.excluded['سطر بدون اسم'] === 1, JSON.stringify(noName.excluded));
ok('ظهر في قائمة المراجعة', noName.review.length === 1 && /بدون اسم/.test(noName.review[0].reason), JSON.stringify(noName.review.map(function (r) { return r.reason; })));
ok('سجل المراجعة شايل بياناته', noName.review[0] && noName.review[0].record && near(noName.review[0].record.total, 30000),
  noName.review[0] && JSON.stringify(noName.review[0].record));
ok('باقي السجلات اتقرأت عادي', noName.records.length === 2, noName.records.length);

/* [3] الخلايا المدمجة */
console.log('\n[3] الخلايا المدمجة في Excel');
const mrows = [['أحمد محمود', '01001234567', '1000'], ['', '', '2000'], ['سالم', '01111111111', '500']];
Imp.applyMergedCells(mrows, [1, 2, 3], '<mergeCells count="1"><mergeCell ref="A1:A2"/></mergeCells>');
ok('الاسم المدمج اتعمّم على الصف اللي تحته', mrows[1][0] === 'أحمد محمود', mrows[1][0]);
ok('الدمج ما لمسش باقي الأعمدة', mrows[1][2] === '2000', mrows[1][2]);
ok('صف مش في نطاق الدمج ما اتغيرش', mrows[2][0] === 'سالم', mrows[2][0]);
const merges = Imp.parseMerges('<mergeCells><mergeCell ref="$B$2:$C$4"/></mergeCells>');
ok('نطاق الدمج اتقرأ صح', merges.length === 1 && merges[0].c1 === 1 && merges[0].r1 === 2 && merges[0].c2 === 2 && merges[0].r2 === 4, JSON.stringify(merges));

/* [4] ملف كامل: كل ورقة تروح قسمها (analyzeDocument) */
console.log('\n[4] ملف بأكثر من ورقة — توزيع تلقائي');
(async function () {
  const doc = await Imp.analyzeDocument([
    { name: 'عملاء', rows: Imp.parseDelimited(dl(['اسم العميل,الهاتف,المبلغ الإجمالي,القسط', 'محمد,01001234567,100000,4000', 'هدى,01112223334,60000,2000'])) },
    { name: 'موردين', rows: Imp.parseDelimited(dl(['اسم المورد,الهاتف,المشتريات,المدفوع', 'شركة الأمل,01155556666,50000,20000'])) },
    { name: 'شركاء', rows: Imp.parseDelimited(dl(['اسم الشريك,الحصة,رأس المال,المسحوبات', 'أحمد,40,200000,10000'])) }
  ]);
  ok('كل الأوراق اتقرأت', doc.sheets.length === 3, doc.sheets.length);
  ok('التوزيع: 2 عملاء', doc.recordsByEntity.customers.length === 2, doc.recordsByEntity.customers.length);
  ok('التوزيع: 1 مورد', doc.recordsByEntity.suppliers.length === 1, doc.recordsByEntity.suppliers.length);
  ok('التوزيع: 1 شريك', doc.recordsByEntity.partners.length === 1, doc.recordsByEntity.partners.length);
  ok('المورد اتقرأ بمشترياته', near(doc.recordsByEntity.suppliers[0].total, 50000), doc.recordsByEntity.suppliers[0] && doc.recordsByEntity.suppliers[0].total);
  ok('الشريك بحصته ورأس ماله', near(doc.recordsByEntity.partners[0].share, 40) && near(doc.recordsByEntity.partners[0].capital, 200000));
  ok('التقرير بيعدّ الصفوف المقروءة', doc.scanned >= 4, doc.scanned);
  ok('التقرير بيقول كل ورقة رايحة فين', doc.sheets[1].blocks[0].entity === 'suppliers', JSON.stringify(doc.sheets[1].blocks));

  /* [5] تطبيع الأرقام والتواريخ */
  console.log('\n[5] تطبيع الأرقام والتواريخ');
  const ar = Imp.analyze(Imp.parseDelimited(dl([
    'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم,تاريخ البدء',
    'محمود,٠١٠٠١٢٣٤٥٦٧,١٢٠٬٠٠٠,٢٠٠٠٠,٢٠٢٥/٠١/١٥'
  ])));
  ok('أرقام عربية اتحولت', ar.records.length === 1 && near(ar.records[0].total, 120000), ar.records[0] && ar.records[0].total);
  ok('الهاتف بأرقام عربية اتطبع', ar.records[0] && ar.records[0].phone === '01001234567', ar.records[0] && ar.records[0].phone);
  ok('التاريخ بأرقام عربية اتقرأ', ar.records[0] && ar.records[0].startDate === '2025-01-15', ar.records[0] && ar.records[0].startDate);

  /* [6] تصنيف الصفوف مباشرة */
  console.log('\n[6] تصنيف الصفوف');
  ok('صف الإجمالي اتصنّف', Imp.classifyRow(['الإجمالي', '', '5000']).kind === 'total');
  ok('صف فرعي (Subtotal) اتصنّف', Imp.classifyRow(['Subtotal', '', '5000']).kind === 'total');
  ok('سطر عنوان قسم اتصنّف', Imp.classifyRow(['قائمة الشركاء', '', '']).kind === 'section');
  ok('صف فاضي اتصنّف', Imp.classifyRow(['', ' ', '']).kind === 'blank');
  ok('صف بيانات عادي اتصنّف', Imp.classifyRow(['محمد أحمد', '01001234567', '5000']).kind === 'data');
  ok('صف بيانات بدون رقم كمان بيانات', Imp.classifyRow(['محمد أحمد', '', '']).kind === 'data');

  /* [7] عمود إجمالي مع تعارض أسماء متشابهة + تكرار */
  console.log('\n[7] تكرار وإجماليات وأعمدة بلا عنوان');
  const dup = Imp.analyze(Imp.parseDelimited(dl([
    'الاسم,التليفون,المبلغ',
    'محمد أحمد,01001234567,5000',
    'محمد أحمد,01001234567,5000',
    'المجموع,,5000'
  ])));
  ok('التكرار اتشال', dup.records.length === 1, dup.records.length);
  ok('المجموع مستبعد', dup.excluded['صف إجمالي/تجميع'] === 1, JSON.stringify(dup.excluded));
  ok('إجمالي المستبعد مطابق للتفاصيل', dup.skipped === Object.keys(dup.excluded).reduce(function (s, k) { return s + dup.excluded[k]; }, 0),
    dup.skipped + ' vs ' + JSON.stringify(dup.excluded));

  /* [8] أداء: ملف كبير يتحلل بسرعة ومن غير ضياع */
  console.log('\n[8] ملف كبير');
  const big = ['اسم العميل,الهاتف,المبلغ الإجمالي,القسط'];
  for (let i = 0; i < 3000; i++) big.push('عميل رقم ' + i + ',0100' + String(1000000 + i) + ',' + (10000 + i) + ',500');
  const t0 = Date.now();
  const bigRes = Imp.analyze(Imp.parseDelimited(big.join('\n')));
  const ms = Date.now() - t0;
  ok('3000 سجل اتقرأوا كلهم', bigRes.records.length === 3000, bigRes.records.length);
  ok('التحليل سريع (أقل من 8 ثوان)', ms < 8000, ms + 'ms');
  ok('مفيش استبعاد غلط في ملف نظيف', bigRes.skipped === 0, JSON.stringify(bigRes.excluded));

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  if (fail) process.exitCode = 1;
})();
