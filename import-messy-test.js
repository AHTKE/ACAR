/* ============================================================
   import-messy-test.js — ملفات عملاء قديمة ومكتوبة بأي شكل
   ------------------------------------------------------------
   الهدف: نتأكد إن المحرك بيقرأ ملفات مش من تصدير التطبيق:
   1) عنوان فوق الجدول + صف إجمالي في الآخر + خلايا اسم مدمجة
   2) عناوين إنجليزية كاملة
   3) ملف من غير صف عناوين خالص (ربط من نوع البيانات)
   4) أرقام بصيغ مختلفة (+20، مسافات، أرقام عربية، صيغة علمية)
   5) تكرار الصفوف والإجماليات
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

console.log('\n[1] ملف فوضوي: عنوان فوق، صف إجمالي، خلية اسم مدمجة');
const messy = [
  'كشف حساب عملاء - شركة النور,,,',
  'بتاريخ 2025-01-01,,,',
  'الاسم,التليفون,قيمة التعاقد,المقدم,القسط,المتبقي,ملاحظة',
  'السيد / محمد أحمد,+20 100 123 4567,"120,000",20000,5000,100000,',
  'سارة علي,,"60,000 ج.م",0,2500,57500,عميلة قديمة',
  ',01122334455,30,000,0,1500,28500,قسط متأخر',
  'الاجمالي,,210000,20000,9000,,'
].join('\n');
const mrows = Imp.parseDelimited(messy);
const mres = Imp.analyze(mrows);
ok('صف العناوين اتعرف (مش الأول)', mres.headerRow === 2, 'headerRow=' + mres.headerRow);
ok('عمود الاسم مربوط', mres.mapping.name === 0, JSON.stringify(mres.mapping));
ok('اللقب «السيد /» اتشال من الاسم', mres.records[0] && mres.records[0].name === 'محمد أحمد', mres.records[0] && mres.records[0].name);
ok('رقم +20 اتحوّل لصيغة محلية', mres.records[0] && mres.records[0].phone === '01001234567', mres.records[0] && mres.records[0].phone);
ok('المبلغ بفاصلة = 120000', mres.records[0] && near(mres.records[0].total, 120000), mres.records[0] && mres.records[0].total);
ok('«60,000 ج.م» = 60000', mres.records[1] && near(mres.records[1].total, 60000), mres.records[1] && mres.records[1].total);
ok('الاسم المدمج اتكرر للصف اللي بعده', mres.records[2] && mres.records[2].name === 'سارة علي', mres.records[2] && mres.records[2].name);
ok('صف الإجمالي اتجاهل', !mres.records.some((r) => /اجمالي/i.test(r.name)), mres.records.map((r) => r.name).join('|'));
ok('3 عملاء صالحين', mres.records.length === 3, 'records=' + mres.records.length);
ok('المقدم والقسط والمتبقي اتقرأوا', near(mres.records[0].down, 20000) && near(mres.records[0].monthly, 5000) && near(mres.records[0].rest, 100000),
  JSON.stringify(mres.records[0]));

console.log('\n[2] عناوين إنجليزية كاملة');
const en = [
  'Customer Name,Mobile,Total Amount,Down Payment,Monthly,Remaining,Notes',
  'Ahmed Ali,+201001234567,120000,20000,5000,100000,old contract'
].join('\n');
const enres = Imp.analyze(Imp.parseDelimited(en));
ok('الاسم الإنجليزي اتقرأ', enres.records.length === 1 && enres.records[0].name === 'Ahmed Ali', JSON.stringify(enres.records));
ok('الموبايل الإنجليزي بصيغة محلية', enres.records[0] && enres.records[0].phone === '01001234567', enres.records[0] && enres.records[0].phone);
ok('Total Amount = 120000', enres.records[0] && near(enres.records[0].total, 120000), enres.records[0] && enres.records[0].total);
ok('Down Payment = 20000', enres.records[0] && near(enres.records[0].down, 20000), enres.records[0] && enres.records[0].down);
ok('Remaining = 100000', enres.records[0] && near(enres.records[0].rest, 100000), enres.records[0] && enres.records[0].rest);

console.log('\n[3] ملف من غير صف عناوين — الربط من نوع البيانات');
const raw = [
  ['محمد أحمد', '01001234567', '120000'],
  ['سارة علي', '01122334455', '60000'],
  ['خالد حسن', '01233445566', '90000']
];
const rres = Imp.analyze(raw);
ok('اتعلّم إنه بدون عناوين', rres.headerless === true, String(rres.headerless));
ok('الاسم اتعرف من البيانات', rres.mapping.name === 0, JSON.stringify(rres.mapping));
ok('الهاتف اتعرف من البيانات', rres.mapping.phone === 1, JSON.stringify(rres.mapping));
ok('المبلغ اتعرف من البيانات (مش تاريخ)', rres.mapping.total === 2, JSON.stringify(rres.mapping));
ok('3 صفوف كلها اتقرأت', rres.records.length === 3, 'records=' + rres.records.length);
ok('المبلغ صح لكل صف', near(rres.records[2].total, 90000), rres.records[2].total);
ok('فيه تنبيه يراجع المستخدم', rres.warnings.some((w) => /بدون|مفيهوش|اتعرّفت/.test(w)) || rres.warnings.length > 0, JSON.stringify(rres.warnings));

console.log('\n[4] صيغ أرقام مرعبة');
ok('صيغة علمية 1.00123E+10', Imp.normPhone('1.00123E+10') === '10012300000', Imp.normPhone('1.00123E+10'));
ok('رقم بمسافات وشرطات', Imp.normPhone('0100-123-4567') === '01001234567', Imp.normPhone('0100-123-4567'));
ok('رقم 0020', Imp.normPhone('00201001234567') === '01001234567', Imp.normPhone('00201001234567'));
ok('رقم بأرقام عربية', Imp.normPhone('٠١٠٠١٢٣٤٥٦٧') === '01001234567', Imp.normPhone('٠١٠٠١٢٣٤٥٦٧'));
ok('مبلغ بأرقام عربية', Imp.toNumber('١٢٠٬٠٠٠') === 120000, Imp.toNumber('١٢٠٬٠٠٠'));
ok('رقم أرضي غريب ما بيضيعش', Imp.phoneValue('2345678') === '2345678', Imp.phoneValue('2345678'));

console.log('\n[5] تكرار وأسماء ناقصة');
const dup = [
  'اسم العميل,الموبايل,اجمالي',
  'أحمد,01000000000,5000',
  'أحمد,01000000000,5000',
  '1,,5000',
  'المجموع,,5000',
  'سامي,01111111111,7000'
].join('\n');
const dres = Imp.analyze(Imp.parseDelimited(dup));
ok('الصف المكرر اتشال', dres.records.filter((r) => r.name === 'أحمد').length === 1, JSON.stringify(dres.records.map((r) => r.name)));
ok('صف الأرقام والإجمالي اتجاهلوا', dres.records.length === 2, 'records=' + dres.records.length);
ok('عمود «اجمالي» اتعرف كإجمالي', dres.mapping.total === 2, JSON.stringify(dres.mapping));

console.log('\n[6] أعمدة بدون عناوين جوه ملف فيه عناوين');
const partial = Imp.parseDelimited([
  'اسم العميل,01001234567,120000',
  'محمد أحمد,01122334455,60000'
].join('\n'));
const pres = Imp.analyze(partial);
ok('الملف اتقرأ كبيانات من غير تخمين عمود الاسم بالغلط',
  pres.mapping.name === 0, JSON.stringify(pres.mapping));

console.log('\n[7] صف عناوين بكلمة واحدة معروفة والباقي أرقام');
const oneWord = Imp.parseDelimited([
  'الاسم,0100,5000',
  'محمد أحمد,01001234567,120000',
  'سارة علي,01122334455,60000'
].join('\n'));
const wres = Imp.analyze(oneWord);
ok('اتعامل معاه كصف عناوين مش بدون عناوين', wres.headerRow === 0, 'headerRow=' + wres.headerRow);
ok('headerless = false', wres.headerless === false, String(wres.headerless));
ok('عمود الاسم مربوط من العنوان', wres.mapping.name === 0, JSON.stringify(wres.mapping));
ok('صف العناوين ما اتحسبش عميل', wres.records.length === 2, 'records=' + wres.records.length);
ok('أول عميل اسمه صح', wres.records[0].name === 'محمد أحمد', wres.records[0] && wres.records[0].name);
ok('الهاتف اتعرف من نوع البيانات', wres.records[0].phone === '01001234567', wres.records[0] && wres.records[0].phone);
ok('المبلغ اتعرف من نوع البيانات', near(wres.records[0].total, 120000), wres.records[0] && wres.records[0].total);

/* صف بيانات عادي مايتعاملش كعنوان: أول خلية اسم مش كلمة عنوان والباقي أرقام */
const notHeader = Imp.analyze([
  ['محمد أحمد', '01001234567', '120000'],
  ['سارة علي', '01122334455', '60000']
]);
ok('صف البيانات ماتعاملش كعنوان', notHeader.headerless === true, 'headerless=' + notHeader.headerless);
ok('الصفوف كلها فضلت بيانات', notHeader.records.length === 2, 'records=' + notHeader.records.length);

console.log('\n==================================================');
console.log(`  PASS: ${pass}   FAIL: ${fail}`);
console.log('==================================================');
process.exit(fail ? 1 : 0);
