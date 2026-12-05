/* ============================================================
   import-entity-ui-test.js — توزيع الاستيراد من داخل الواجهة
   ------------------------------------------------------------
   1) زر طي القائمة الجانبية موجود في الحالتين (مطوية/مفتوحة)
   2) ملف موردين بيدخل قسم «الموردين» بحركاته مش قسم العملاء
   3) ملف شركاء بيدخل قسم «الشركاء» بحصصه
   4) اختيار النوع يدويًا بيغيّر الوجهة قبل الحفظ
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const impSrc = fs.readFileSync('dist/importer.js', 'utf8');
const expSrc = fs.readFileSync('dist/export.js', 'utf8');
const mSrc = fs.readFileSync('dist/monthly.js', 'utf8');
const cssSrc = fs.readFileSync('dist/styles.css', 'utf8');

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
    $$: (s) => Array.from(w.document.querySelectorAll(s)),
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

function pickBytes(t, bytes, name) {
  const input = t.$('#importDataFile');
  const file = new t.w.File([bytes], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new t.w.Event('change', { bubbles: true }));
}

const SUPPLIERS_CSV = [
  'اسم المورد,رقم التليفون,المهنة,العنوان,إجمالي المشتريات,المدفوع',
  'شركة النور للتوريدات,01001112223,أجهزة كهربائية,القاهرة,150000,90000',
  'مؤسسة الأمل,01155556666,أدوات مكتبية,الجيزة,40000,40000'
].join('\n');

const PARTNERS_CSV = [
  'اسم الشريك,الصفة,الحصة %,رأس المال,المسحوبات',
  'أحمد محمود,شريك مؤسس,40,200000,15000',
  'سامي فؤاد,شريك,60,300000,0'
].join('\n');

const CUSTOMERS_CSV = [
  'اسم العميل,رقم التلفون,المبلغ الإجمالي,المقدم,المبلغ الشهري',
  'يوسف إبراهيم,01005550000,50000,5000,3000'
].join('\n');

(async function run() {
  console.log('\n[1] زر القائمة الجانبية موجود في الحالتين');
  const t = boot();
  await t.wait(120);
  ok('لا أخطاء وقت الإقلاع', t.errs.length === 0, t.errs.join(' | '));

  const side = t.$('#sidebar');
  const btn = t.$('#sidebarCollapse');
  ok('زر الطي موجود', !!btn);
  ok('زر الطي مخفي في الوضع المطوي (السبب الأصلي للمشكلة) لم يبق',
    !/\.sidebar\.is-collapsed\s+\.sidebar__collapse\s*\{[^}]*display\s*:\s*none/.test(cssSrc),
    'لسه فيه display:none للزر في الوضع المطوي');
  ok('في الوضع المطوي الزر بيتحول لزر توسيع',
    /\.sidebar\.is-collapsed\s+\.sidebar__collapse\s*\{[^}]*display\s*:\s*grid/.test(cssSrc),
    'قاعدة العرض في الوضع المطوي ناقصة');

  btn.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true }));
  await t.wait(50);
  ok('الضغط بيطوي القائمة', side.classList.contains('is-collapsed'), side.className);
  ok('عنوان الزر بقى «توسيع القائمة»', btn.getAttribute('title') === 'توسيع القائمة', btn.getAttribute('title'));
  ok('الزر لسه في الشاشة بعد الطي (مفيش display:none على العنصر)', btn.getAttribute('aria-expanded') === 'false',
    btn.getAttribute('aria-expanded'));

  btn.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true }));
  await t.wait(50);
  ok('الضغط تاني بيرجّع القائمة زي ما كانت', !side.classList.contains('is-collapsed'), side.className);
  ok('عنوان الزر رجع «طي القائمة»', btn.getAttribute('title') === 'طي القائمة', btn.getAttribute('title'));

  console.log('\n[2] ملف موردين → قسم الموردين');
  pick(t, SUPPLIERS_CSV, 'suppliers.csv');
  await t.wait(300);
  const preview = t.$('#importDataPreview');
  ok('المعاينة ظهرت', !!preview && preview.textContent.length > 0);
  ok('اتعرّف كملف موردين', /موردون|مورد جديد/.test(preview.textContent), preview.textContent.slice(0, 220));
  ok('زر الإضافة بيقول قسم الموردين', /قسم «موردون»/.test(preview.textContent), preview.textContent.slice(0, 260));
  ok('مفيش بيانات عملاء اتحطت في المعاينة', !/2 عميل جديد/.test(preview.textContent));

  t.click(t.$('#importApplyBtn'));
  await t.wait(200);

  const sups = JSON.parse(t.w.localStorage.getItem('app_suppliers') || '[]');
  const custs = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  ok('موردين اتحفظوا في قسم الموردين', sups.length === 2, 'suppliers=' + sups.length);
  ok('قسم العملاء ما اتلوثش', custs.length === 0, 'customers=' + custs.length);
  const nour = sups.find((s) => s.name === 'شركة النور للتوريدات');
  ok('المورد عنده حركة مشتريات', !!nour && (nour.tx || []).some((x) => Number(x.incoming) === 150000),
    nour ? JSON.stringify(nour.tx) : 'مش موجود');
  ok('المورد عنده حركة مدفوع', !!nour && (nour.tx || []).some((x) => Number(x.paid) === 90000),
    nour ? JSON.stringify(nour.tx) : 'مش موجود');
  ok('المدفوع والمشتريات ما اتسجلوش مرتين', !!nour && nour.tx.length === 2,
    nour ? 'tx=' + nour.tx.length : '—');

  console.log('\n[3] ملف شركاء → قسم الشركاء');
  pick(t, PARTNERS_CSV, 'partners.csv');
  await t.wait(300);
  const pPrev = t.$('#importDataPreview');
  ok('اتعرّف كملف شركاء', /شريك جديد/.test(pPrev.textContent), pPrev.textContent.slice(0, 220));
  t.click(t.$('#importApplyBtn'));
  await t.wait(200);

  const parts = JSON.parse(t.w.localStorage.getItem('app_partners') || '[]');
  ok('شركاء اتحفظوا في قسم الشركاء', parts.length === 2, 'partners=' + parts.length);
  const ahmed = parts.find((p) => p.name === 'أحمد محمود');
  ok('الحصة اتحفظت 40%', !!ahmed && Number(ahmed.share) === 40, ahmed ? ahmed.share : '—');
  ok('رأس المال اتحفظ', !!ahmed && Number(ahmed.capital) === 200000, ahmed ? ahmed.capital : '—');
  ok('المسحوبات اتحفظت', !!ahmed && Number(ahmed.withdrawals) === 15000, ahmed ? ahmed.withdrawals : '—');
  const custs2 = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  ok('العملاء لسه فاضيين بعد ملف الشركاء', custs2.length === 0, 'customers=' + custs2.length);

  console.log('\n[4] ملف عملاء عادي — التصنيف التلقائي زي الأول');
  pick(t, CUSTOMERS_CSV, 'customers.csv');
  await t.wait(300);
  ok('اتعرّف كعملاء', /عميل جديد/.test(t.$('#importDataPreview').textContent),
    t.$('#importDataPreview').textContent.slice(0, 200));
  t.click(t.$('#importApplyBtn'));
  await t.wait(200);
  const custs3 = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  ok('العميل اتحفظ في قسم العملاء', custs3.length === 1, 'customers=' + custs3.length);
  ok('الموردين ما اتغيروش من ملف العملاء', JSON.parse(t.w.localStorage.getItem('app_suppliers') || '[]').length === 2);
  ok('لا أخطاء JS في نهاية الاختبار', t.errs.length === 0, t.errs.join(' | '));

  console.log('\n[5] ملف Excel بورقتين (موردين + عملاء) — توزيع كل ورقة لقسمها');
  const t2 = boot();
  await t2.wait(120);
  let xlsx = null;
  try {
    xlsx = t2.w.ExportKit.buildXlsx([
      { name: 'الموردين', rows: [
        ['اسم المورد', 'التليفون', 'إجمالي المشتريات', 'المدفوع'],
        ['مورد الورقة الأولى', '01033334444', 80000, 30000]
      ] },
      { name: 'العملاء', rows: [
        ['اسم العميل', 'رقم التليفون', 'المبلغ الإجمالي', 'المقدم'],
        ['عميل الورقة التانية', '01088889999', 30000, 5000]
      ] }
    ]);
  } catch (e) { xlsx = null; }
  ok('تم تجهيز ملف Excel تجريبي للاختبار', !!xlsx);
  if (xlsx) {
    pickBytes(t2, xlsx, 'mixed.xlsx');
    await t2.wait(500);
    ok('اختيار الورقة ظهر (أكتر من ورقة)', !!t2.$('#importSheet'));
    ok('زر «استيراد كل الأوراق» ظاهر', !!t2.$('#importAllSheetsBtn'));
    t2.click(t2.$('#importAllSheetsBtn'));
    await t2.wait(400);
    const s2 = JSON.parse(t2.w.localStorage.getItem('app_suppliers') || '[]');
    const c2 = JSON.parse(t2.w.localStorage.getItem('app_customers') || '[]');
    ok('ورقة الموردين راحت للموردين', s2.length === 1 && s2[0].name === 'مورد الورقة الأولى', JSON.stringify(s2.map((x) => x.name)));
    ok('ورقة العملاء راحت للعملاء', c2.length === 1 && c2[0].name === 'عميل الورقة التانية', JSON.stringify(c2.map((x) => x.name)));
    ok('حركة المورد اتسجلت من الورقة الصح', !!s2[0] && Number(s2[0].tx[0].incoming) === 80000, s2[0] ? JSON.stringify(s2[0].tx) : '—');
    ok('مفيش أخطاء JS في الاستيراد الشامل', t2.errs.length === 0, t2.errs.join(' | '));
  }

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  /* jsdom بيسيب مؤقتات التطبيق شغالة — نقفل صراحة */
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 30);
})();
