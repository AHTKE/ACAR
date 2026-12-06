/* ============================================================
   import-pipeline-ui-test.js — محرّك الاستيراد من داخل الواجهة
   ------------------------------------------------------------
   1) ورقة واحدة فيها قسم عملاء وقسم موردين:
      المعاينة بتقول التوزيع، وزر الإضافة بيحفظ كل مجموعة في قسمها.
   2) صفوف الإجماليات ما بتتحسبش سجلات.
   3) سطر بدون اسم: بيظهر في «قائمة مراجعة» وممكن يتحفظ باسم مؤقت.
   4) تقرير الاستيراد بيظهر بعد الحفظ (مقروء / موزّع / مستبعد / مراجعة).
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const impSrc = fs.readFileSync('dist/importer.js', 'utf8');
const expSrc = fs.readFileSync('dist/export.js', 'utf8');
const mSrc = fs.readFileSync('dist/monthly.js', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

function boot() {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errs.push('JSDOM: ' + (e && e.stack ? e.stack : e)));
  vc.on('error', (...a) => errs.push('console.error: ' + a.join(' ')));

  let html = htmlSrc
    .replace(/<script[^>]*src="export\.js"[^>]*>\s*<\/script>/, () => '<script>' + expSrc + '</script>')
    .replace(/<script[^>]*src="monthly\.js"[^>]*>\s*<\/script>/, () => '<script>' + mSrc + '</script>')
    .replace(/<script[^>]*src="importer\.js"[^>]*>\s*<\/script>/, () => '<script>' + impSrc + '</script>')
    .replace(/<script[^>]*src="app\.js"[^>]*>\s*<\/script>/, () => '<script>' + appSrc + '</script>');

  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://example.test/',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.HTMLAnchorElement.prototype.click = function () {};
      window.HTMLCanvasElement.prototype.getContext = function () { return null; };
      window.URL.createObjectURL = function () { return 'blob:test'; };
      window.URL.revokeObjectURL = function () {};
      window.HTMLElement.prototype.scrollIntoView = function () {};
    }
  });
  const w = dom.window;
  return {
    w, doc: w.document, errs,
    $: (s) => w.document.querySelector(s),
    click: (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })),
    wait: (ms) => new Promise((r) => setTimeout(r, ms))
  };
}

function pick(t, text, name) {
  const input = t.$('#importDataFile');
  const file = new t.w.File([text], name, { type: 'text/csv' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new t.w.Event('change', { bubbles: true }));
}

const MIXED = [
  'كشف حساب شركة النور',
  'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم',
  'عميل أول,01001112222,90000,10000',
  'عميل تاني,01003334444,60000,0',
  'الإجمالي,,150000,10000',
  'قائمة الموردين',
  'اسم المورد,التليفون,إجمالي المشتريات,المدفوع',
  'مورد أول,01055556666,70000,20000',
  'مورد تاني,01077778888,30000,30000',
  'إجمالي المشتريات,,100000,50000'
].join('\n');

const NO_NAME = [
  'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم',
  'عميل موجود,01001112222,90000,10000',
  ',01099998888,25000,0'
].join('\n');

(async function run() {
  console.log('\n[1] ورقة واحدة فيها قسمين — توزيع من الواجهة');
  const t = boot();
  await t.wait(150);
  ok('لا أخطاء وقت الإقلاع', t.errs.length === 0, t.errs.join(' | '));

  pick(t, MIXED, 'mixed.csv');
  await t.wait(400);
  const prev = t.$('#importDataPreview');
  ok('المعاينة ظهرت', !!prev && prev.textContent.length > 0);
  ok('المعاينة بتقول التوزيع على الأقسام', /التوزيع على الأقسام/.test(prev.textContent), prev.textContent.slice(0, 300));
  ok('المعاينة بتفصل الأقسام (عملاء/موردون)', /عملاء/.test(prev.textContent) && /موردون/.test(prev.textContent));
  ok('المعاينة بتوضح إن الملف اتقسم لجدولين', /جدول\/قسم/.test(prev.textContent), prev.textContent.slice(0, 400));
  ok('المعاينة بتقول صفوف الإجمالي اتستبعدت', /صفوف استبعدت/.test(prev.textContent), prev.textContent.slice(0, 500));
  ok('زر الإضافة بيقول «لأقسامها»', /لأقسامها/.test(prev.textContent), prev.textContent.slice(0, 300));

  t.click(t.$('#importApplyBtn'));
  await t.wait(300);
  const custs = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  const sups = JSON.parse(t.w.localStorage.getItem('app_suppliers') || '[]');
  ok('العملاء اتحفظوا في قسم العملاء', custs.length === 2, JSON.stringify(custs.map((c) => c.name)));
  ok('الموردين اتحفظوا في قسم الموردين', sups.length === 2, JSON.stringify(sups.map((s) => s.name)));
  ok('مفيش عميل اسمه «الإجمالي»', !custs.some((c) => /اجمالي|إجمالي/.test(c.name)), JSON.stringify(custs.map((c) => c.name)));
  ok('مفيش مورد اسمه «إجمالي المشتريات»', !sups.some((s) => /اجمالي|إجمالي/.test(s.name)), JSON.stringify(sups.map((s) => s.name)));
  const sup1 = sups.find((s) => s.name === 'مورد أول');
  ok('المورد عنده حركة مشتريات 70000', !!sup1 && (sup1.tx || []).some((x) => Number(x.incoming) === 70000),
    sup1 ? JSON.stringify(sup1.tx) : 'مش موجود');
  ok('المورد عنده حركة مدفوع 20000', !!sup1 && (sup1.tx || []).some((x) => Number(x.paid) === 20000),
    sup1 ? JSON.stringify(sup1.tx) : 'مش موجود');
  const status = t.$('#importDataStatus');
  ok('تقرير الاستيراد ظهر', !!status && /تقرير الاستيراد/.test(status.textContent), status && status.textContent.slice(0, 300));
  ok('التقرير بيقول صفوف اتفحصت', !!status && /صفوف اتفحصت/.test(status.textContent));
  ok('التقرير بيوزّع على الأقسام', !!status && /قسم «عملاء»/.test(status.textContent) && /قسم «موردون»/.test(status.textContent),
    status && status.textContent.slice(0, 400));
  ok('لا أخطاء JS في التوزيع', t.errs.length === 0, t.errs.join(' | '));

  console.log('\n[2] سطر بدون اسم — قائمة مراجعة مش حذف');
  const t2 = boot();
  await t2.wait(150);
  pick(t2, NO_NAME, 'noname.csv');
  await t2.wait(400);
  const p2 = t2.$('#importDataPreview');
  ok('المعاينة فيها قائمة مراجعة', /سطر محتاج مراجعة/.test(p2.textContent), p2.textContent.slice(0, 400));
  ok('سبب السطر مكتوب', /بدون اسم/.test(p2.textContent), p2.textContent.slice(0, 400));
  ok('فيه اختيار إضافة سطور المراجعة', !!t2.$('#importIncludeReview'));

  t2.click(t2.$('#importApplyBtn'));
  await t2.wait(250);
  const c2a = JSON.parse(t2.w.localStorage.getItem('app_customers') || '[]');
  ok('الحفظ العادي بيحفظ السجل السليم بس', c2a.length === 1, JSON.stringify(c2a.map((c) => c.name)));

  console.log('\n[3] إضافة سطور المراجعة باسم مؤقت');
  const t3 = boot();
  await t3.wait(150);
  pick(t3, NO_NAME, 'noname.csv');
  await t3.wait(400);
  const box = t3.$('#importIncludeReview');
  box.checked = true;
  box.dispatchEvent(new t3.w.Event('change', { bubbles: true }));
  await t3.wait(150);
  t3.click(t3.$('#importApplyBtn'));
  await t3.wait(250);
  const c3 = JSON.parse(t3.w.localStorage.getItem('app_customers') || '[]');
  ok('السجل الناقص اتحفظ باسم مؤقت', c3.length === 2, JSON.stringify(c3.map((c) => c.name)));
  const temp = c3.find((c) => /بدون اسم/.test(c.name));
  ok('الاسم المؤقت جواه رقم الهاتف', !!temp && /01099998888/.test(temp.name), temp && temp.name);
  const notes = temp && Array.isArray(temp.notes) ? temp.notes.join(' ') : String(temp && temp.notes || '');
  ok('معلّم إنه محتاج مراجعة', !!temp && !!temp.needsReview, temp && String(temp.needsReview));
  ok('سبب المراجعة مسجّل في ملاحظاته', /مراجعة/.test(notes) || /مراجعة/.test(String(temp && temp.needsReview)), notes);
  ok('قيمة السجل محفوظة (25000)', !!temp && Number(temp.total) === 25000, temp && temp.total);
  ok('لا أخطاء JS في المراجعة', t3.errs.length === 0, t3.errs.join(' | '));

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 30);
})();
