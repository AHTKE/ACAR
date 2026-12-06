/* ============================================================
   import-employees-ui-test.js — استيراد الموظفين من الواجهة
   ------------------------------------------------------------
   ملف رواتب → معاينة تقول «موظف جديد» → حفظ في قسم الموظفين
   بالراتب ويوم الصرف، ومن غير ما يلوّث باقي الأقسام.
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const impSrc = fs.readFileSync('dist/importer.js', 'utf8');
const expSrc = fs.readFileSync('dist/export.js', 'utf8');
const mSrc = fs.readFileSync('dist/monthly.js', 'utf8');
const empSrc = fs.readFileSync('dist/employees.js', 'utf8');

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
    .replace(/<script[^>]*src="employees\.js"[^>]*>\s*<\/script>/, () => '<script>' + empSrc + '</script>')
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

const EMP_CSV = [
  'اسم الموظف,الوظيفة,الراتب,يوم الصرف,الحالة,الهاتف',
  'أحمد محمود,محاسب,9000,5,على رأس العمل,01001234567',
  'منى سامي,مندوبة مبيعات,7000,25,على رأس العمل,01112223334'
].join('\n');

(async function run() {
  const t = boot();
  await t.wait(200);
  ok('لا أخطاء وقت الإقلاع', t.errs.length === 0, t.errs.join(' | '));

  console.log('\n[1] المعاينة بتعرف إنه ملف موظفين');
  pick(t, EMP_CSV, 'employees.csv');
  await t.wait(400);
  const prev = t.$('#importDataPreview');
  ok('المعاينة ظهرت', !!prev && prev.textContent.length > 0);
  ok('اتعرّف كموظفين', /موظفون|موظف جديد/.test(prev.textContent), prev.textContent.slice(0, 240));
  ok('القائمة فيها اختيار «موظفون»', !!t.$('#importEntity') &&
    Array.from(t.$('#importEntity').options).some((o) => o.value === 'employees'), 'مفيش اختيار موظفين');
  ok('عمود الراتب ظاهر في ربط الأعمدة', /الراتب/.test(prev.textContent));
  ok('زر الإضافة بيقول قسم الموظفين', /قسم «موظفون»/.test(prev.textContent), prev.textContent.slice(0, 260));

  console.log('\n[2] الحفظ في قسم الموظفين');
  t.click(t.$('#importApplyBtn'));
  await t.wait(300);
  const emps = JSON.parse(t.w.localStorage.getItem('app_employees') || '[]');
  const custs = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  ok('اتحفظ موظفين', emps.length === 2, JSON.stringify(emps.map((e) => e.name)));
  ok('قسم العملاء ما اتلوثش', custs.length === 0, 'customers=' + custs.length);
  const ahmed = emps.find((e) => e.name === 'أحمد محمود');
  ok('الراتب اتحفظ 9000', !!ahmed && Number(ahmed.salary) === 9000, ahmed && ahmed.salary);
  ok('يوم الصرف اتحفظ 5', !!ahmed && Number(ahmed.payDay) === 5, ahmed && ahmed.payDay);
  ok('الوظيفة اتحفظت', !!ahmed && ahmed.job === 'محاسب', ahmed && ahmed.job);
  ok('الحالة الافتراضية موجودة', !!ahmed && !!ahmed.status, ahmed && ahmed.status);
  ok('لكل موظف معرّف وحركات', !!ahmed && !!ahmed.id && Array.isArray(ahmed.transactions));
  ok('التقرير بيقول قسم الموظفين', /قسم «موظفون»/.test(t.$('#importDataStatus').textContent),
    t.$('#importDataStatus').textContent.slice(0, 200));

  console.log('\n[3] إعادة نفس الملف ما بتعملش تكرار');
  pick(t, EMP_CSV, 'employees.csv');
  await t.wait(350);
  t.click(t.$('#importApplyBtn'));
  await t.wait(300);
  const emps2 = JSON.parse(t.w.localStorage.getItem('app_employees') || '[]');
  ok('عدد الموظفين زي ما هو', emps2.length === 2, emps2.length);
  ok('لا أخطاء JS', t.errs.length === 0, t.errs.join(' | '));

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 30);
})();
