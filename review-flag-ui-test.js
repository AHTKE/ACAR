/* ============================================================
   review-flag-ui-test.js — «محتاج مراجعة» في الأقسام
   ------------------------------------------------------------
   السجلات اللي بتتحفظ من «أضف سطور المراجعة» لازم تبان:
     • بادج واضح جنب الاسم في قسم العملاء/الموردين/الشركاء
     • فلتر «محتاج مراجعة» بعدّاد، بيعرض السجلات دي بس
     • ولما المستخدم يكمّل بيانات السجل ويحفظها، العلامة بتتشال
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

const FILE = [
  'اسم العميل,الهاتف,المبلغ الإجمالي,المقدم',
  'عميل سليم,01001112222,90000,10000',
  ',01099998888,25000,0',
  'قائمة الموردين',
  'اسم المورد,التليفون,إجمالي المشتريات,المدفوع',
  'مورد سليم,01055556666,70000,20000',
  ',01033332222,15000,5000'
].join('\n');

(async function run() {
  console.log('\n[1] استيراد سطور مراجعة ثم ظهور البادج والفلتر');
  const t = boot();
  await t.wait(150);
  pick(t, FILE, 'review.csv');
  await t.wait(400);

  const box = t.$('#importIncludeReview');
  ok('خيار إضافة سطور المراجعة موجود', !!box);
  box.checked = true;
  box.dispatchEvent(new t.w.Event('change', { bubbles: true }));
  await t.wait(120);
  t.click(t.$('#importApplyBtn'));
  await t.wait(300);

  const custs = JSON.parse(t.w.localStorage.getItem('app_customers') || '[]');
  const sups = JSON.parse(t.w.localStorage.getItem('app_suppliers') || '[]');
  ok('العملاء اتحفظوا (سليم + مراجعة)', custs.length === 2, JSON.stringify(custs.map((c) => c.name)));
  ok('الموردين اتحفظوا (سليم + مراجعة)', sups.length === 2, JSON.stringify(sups.map((s) => s.name)));
  ok('سجل المراجعة معلّم needsReview', custs.some((c) => c.needsReview) && sups.some((s) => s.needsReview),
    JSON.stringify({ c: custs.map((c) => c.needsReview), s: sups.map((s) => s.needsReview) }));

  t.click(t.$$('[data-go="customers"]')[0]);
  await t.wait(200);
  const cTable = t.$('#customersTable tbody');
  ok('البادج ظاهر في جدول العملاء', /محتاج مراجعة/.test(cTable.textContent), cTable.textContent.slice(0, 200));
  const cBtn = t.$('[data-review-filter="customers"]');
  ok('فلتر العملاء ظاهر', !!cBtn && !cBtn.hidden);
  ok('عدّاد الفلتر = 1', !!t.$('[data-review-count="customers"]') && t.$('[data-review-count="customers"]').textContent.trim() === '1',
    t.$('[data-review-count="customers"]') && t.$('[data-review-count="customers"]').textContent);

  t.click(cBtn);
  await t.wait(150);
  const rowCount = t.$$('#customersTable tbody tr').length;
  ok('الفلتر بيعرض سجل المراجعة بس', rowCount === 1, 'rows=' + rowCount);
  ok('الفلتر اتعلّم إنه شغال', cBtn.getAttribute('aria-pressed') === 'true', cBtn.getAttribute('aria-pressed'));
  ok('عدّاد العملاء بيقول محتاج مراجعة', /محتاج مراجعة/.test(t.$('#customersCount').textContent), t.$('#customersCount').textContent);
  t.click(cBtn);
  await t.wait(150);
  ok('إلغاء الفلتر بيرجّع كل السجلات', t.$$('#customersTable tbody tr').length === 2, t.$$('#customersTable tbody tr').length);

  console.log('\n[2] الموردين: البادج + الفلتر');
  t.click(t.$$('[data-go="suppliers"]')[0]);
  await t.wait(200);
  const sTable = t.$('#suppliersTable tbody');
  ok('البادج ظاهر في جدول الموردين', /محتاج مراجعة/.test(sTable.textContent), sTable.textContent.slice(0, 200));
  const sBtn = t.$('[data-review-filter="suppliers"]');
  ok('فلتر الموردين ظاهر بعدّاد 1', !!sBtn && !sBtn.hidden &&
    t.$('[data-review-count="suppliers"]').textContent.trim() === '1',
    sBtn && t.$('[data-review-count="suppliers"]').textContent);

  console.log('\n[3] استكمال بيانات المورد بيشيل العلامة');
  const row = t.$$('#suppliersTable tbody tr').find((tr) => /بدون اسم/.test(tr.textContent));
  ok('صف المراجعة موجود في القائمة', !!row);
  if (row) {
    t.click(row);
    await t.wait(200);
    const editBtn = t.$('#supEditBtn');
    ok('زر تعديل المورد موجود في البروفايل', !!editBtn);
    if (editBtn) {
      t.click(editBtn);
      await t.wait(150);
      const yes = t.$('#confirmYes');
      ok('نافذة التأكيد ظهرت', !!yes);
      if (yes) { t.click(yes); await t.wait(200); }
      const form = t.$('#supplierForm');
      ok('نموذج المورد فتح في وضع التعديل', !!form && form.elements.name.value.indexOf('بدون اسم') === 0,
        form && form.elements.name.value);
      if (form) {
        form.elements.name.value = 'مورد مكتمل البيانات';
        form.elements.job.value = 'مواد بناء';
        if (!form.elements.phone.value) form.elements.phone.value = '01033332222';
        form.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true }));
        await t.wait(300);
        const after = JSON.parse(t.w.localStorage.getItem('app_suppliers') || '[]');
        const fixed = after.find((s) => s.name === 'مورد مكتمل البيانات');
        ok('التعديل اتحفظ', !!fixed, JSON.stringify(after.map((s) => s.name)));
        ok('العلامة اتشالت بعد الاستكمال', !!fixed && !fixed.needsReview, fixed && String(fixed.needsReview));
        ok('حركات المورد فضلت محفوظة', !!fixed && Array.isArray(fixed.tx) && fixed.tx.length > 0,
          fixed ? 'tx=' + (fixed.tx || []).length : '—');
      }
    }
  }

  t.click(t.$$('[data-go="suppliers"]')[0]);
  await t.wait(200);
  ok('البادج اختفى من القائمة بعد الاستكمال', !/محتاج مراجعة/.test(t.$('#suppliersTable tbody').textContent),
    t.$('#suppliersTable tbody').textContent.slice(0, 200));
  ok('عدّاد فلتر الموردين بقى صفر', t.$('[data-review-count="suppliers"]').textContent.trim() === '0',
    t.$('[data-review-count="suppliers"]').textContent);

  console.log('\n[4] سجل سليم ما بيتعلّمش عليه');
  ok('السجل السليم مالوش بادج', !/محتاج مراجعة/.test(
    (t.$$('#suppliersTable tbody tr').find((tr) => /مورد سليم/.test(tr.textContent)) || { textContent: '' }).textContent));
  ok('لا أخطاء JS', t.errs.length === 0, t.errs.join(' | '));

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل');
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 30);
})();
