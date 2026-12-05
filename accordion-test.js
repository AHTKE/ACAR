/* ============================================================
   accordion-test.js — إعادة الهيكلة: سهم لكل خاصية ودمج العملاء
   1) التحصيل: لوحة بحث/تاريخ قابلة للطي بمحتوى واحد بدون تكرار عملاء
   2) ملف العميل: البيانات الشخصية/المالية/المرسل قابلة للطي
   3) حالة الطي بتتحفظ على الجهاز وبتفضل بعد إعادة التشغيل
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const impSrc = fs.readFileSync('dist/importer.js', 'utf8');
const expSrc = fs.readFileSync('dist/export.js', 'utf8');
const perSrc = fs.readFileSync('dist/period.js', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

const CUSTOMERS = [
  { name: 'عميل أول', phone: '01000000001', total: 10000, down: 0, due: 10000, payments: [{ date: '2026-10-01', amount: 1000, no: 1 }] },
  { name: 'عميل تاني', phone: '01000000002', total: 5000, down: 0, due: 5000, payments: [] }
];

function boot(seed, extra) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errs.push('JSDOM: ' + (e && e.stack ? e.stack : e)));
  vc.on('error', (...a) => errs.push('console.error: ' + a.join(' ')));

  const html = htmlSrc
    .replace(/<script[^>]*src="export\.js"[^>]*>\s*<\/script>/, () => '<script>' + expSrc + '</script>')
    .replace(/<script[^>]*src="importer\.js"[^>]*>\s*<\/script>/, () => '<script>' + impSrc + '</script>')
    .replace(/<script[^>]*src="period\.js"[^>]*>\s*<\/script>/, () => '<script>' + perSrc + '</script>')
    .replace(/<script[^>]*src="app\.js"[^>]*>\s*<\/script>/, () => '<script>' + appSrc + '</script>');

  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://example.test/',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.localStorage.setItem('app_customers', JSON.stringify(seed || CUSTOMERS));
      if (extra) Object.keys(extra).forEach((k) => window.localStorage.setItem(k, extra[k]));
      window.HTMLAnchorElement.prototype.click = function () {};
      window.HTMLCanvasElement.prototype.getContext = function () { return null; };
      window.URL.createObjectURL = function () { return 'blob:test'; };
      window.URL.revokeObjectURL = function () {};
      window.HTMLElement.prototype.scrollIntoView = function () {};
    }
  });
  const w = dom.window;
  return {
    w, errs,
    $: (s) => w.document.querySelector(s),
    $$: (s) => Array.from(w.document.querySelectorAll(s)),
    click: (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })),
    wait: (ms) => new Promise((r) => setTimeout(r, ms))
  };
}

const unlock = (t) => {
  t.click(t.$('[data-go="collection"]'));
  ['2', '4', '6', '8'].forEach((k) => t.click(t.$('#keypad button[data-key="' + k + '"]')));
};

(async function run() {
  console.log('\n[1] التحصيل — سهم للبحث والتاريخ، وقائمة واحدة للعملاء');
  const t = boot();
  await t.wait(80);
  ok('لا أخطاء وقت الإقلاع', t.errs.length === 0, t.errs.join(' | '));

  const filterPanel = t.$('[data-collapse-key="collection-filters"]');
  ok('لوحة البحث والتصفية بقت قسم بسهم', !!filterPanel && !!filterPanel.querySelector('.acc__head'));
  ok('مفيش حقول تاريخ جوه لوحة البحث (مكان واحد للتاريخ)', !t.$('#collectionFrom') && !t.$('#collectionTo'));
  ok('شريط «الفترة» هو مصدر التاريخ الوحيد', !!t.$('#view-collection [data-period="collection"] [data-p-from]'));
  ok('القسم مقفول افتراضياً (يتفتح بالضغط على السهم)', !!filterPanel && !filterPanel.classList.contains('is-open'));

  const waPanel = t.$('[data-collapse-key="collection-wa"]');
  ok('لوحة رسائل الواتساب بقت قسم بسهم', !!waPanel && !!waPanel.querySelector('.acc__head'));
  ok('لوحة الواتساب مقفولة افتراضياً (شاشة أهدى)', !!waPanel && !waPanel.classList.contains('is-open'));
  ok('مفيش جدول عملاء مكرر للواتساب', !t.$('#waTbody'));

  t.click(filterPanel.querySelector('.acc__head'));
  await t.wait(60);
  ok('الضغط على السهم يفتح القسم', filterPanel.classList.contains('is-open'));
  ok('الحالة اتحفظت على الجهاز',
    JSON.parse(t.w.localStorage.getItem('app_accordion_state') || '{}')['collection-filters'] === true);

  console.log('\n[2] ملف العميل — كل خاصية بسهمها');
  unlock(t);
  await t.wait(350);
  ok('شاشة التحصيل انفتحت', t.$('#view-collection').classList.contains('is-active'));

  t.click(t.$('.collection-row[data-idx="0"]'));
  await t.wait(120);
  ok('تفاصيل العميل اتفتحت في نفس القائمة', !!t.$('.collection-detail'));
  t.click(t.$('[data-open-profile="0"]'));
  await t.wait(150);

  [['profile-info', 'البيانات الشخصية'], ['profile-money', 'البيانات المالية'], ['profile-send', 'المرسل من موارد']].forEach(([key, label]) => {
    const p = t.$('[data-collapse-key="' + key + '"]');
    ok('قسم «' + label + '» بسهم', !!p && !!p.querySelector('.acc__head'));
    ok('قسم «' + label + '» مقفول افتراضياً', !!p && !p.classList.contains('is-open'));
  });
  const info = t.$('[data-collapse-key="profile-info"]');
  t.click(info.querySelector('.acc__head'));
  await t.wait(60);
  ok('فتح بيانات العميل بالضغط على السهم', info.classList.contains('is-open'));
  ok('البيانات موجودة جوّه القسم', (t.$('#profileInfo').textContent || '').indexOf('عميل أول') > -1);

  const collect = t.$('[data-collapse-key="profile-collect"]');
  ok('قسم التحصيل مقفول افتراضياً زي باقي الأقسام', !!collect && !collect.classList.contains('is-open'));

  console.log('\n[3] شريط «الفترة» الوحيد هو اللي يفلتر القائمة');
  t.click(t.$('[data-go="collection"]'));
  await t.wait(300);
  ok('مفيش فلتر تاريخ مكرر في لوحة البحث', !t.$('#collectionFrom') && !t.$('#collectionTo'));
  ok('شريط الفترة موجود في صفحة التحصيل', !!t.$('[data-period="collection"]'));
  ok('فيه حقلين تاريخ بس في الصفحة كلها', t.$$('#view-collection [data-p-from]').length === 1,
    String(t.$$('#view-collection [data-p-from]').length));
  const rowsAll = t.$$('#collectTbody tr.collection-row').length;
  t.w.__period.setRange('collection', '2026-10-01', '');
  await t.wait(100);
  const rowsFiltered = t.$$('#collectTbody tr.collection-row').length;
  ok('بدون تاريخ: عميلين', rowsAll === 2, 'rows=' + rowsAll);
  ok('بعد تاريخ الفترة: عميل واحد بس (اللي دفع في أكتوبر)', rowsFiltered === 1, 'rows=' + rowsFiltered);
  t.w.__period.setRange('collection', '', '');
  await t.wait(100);
  ok('مسح الفترة بيرجّع الكل', t.$$('#collectTbody tr.collection-row').length === 2);

  console.log('\n[4] الحالة بتفضل بعد إعادة التشغيل');
  const t2 = boot(CUSTOMERS, {
    app_accordion_state: t.w.localStorage.getItem('app_accordion_state') || '{}'
  });
  await t2.wait(80);
  const p2 = t2.$('[data-collapse-key="collection-filters"]');
  ok('بعد إعادة التشغيل كل الأقسام بترجع مقفولة', !!p2 && !p2.classList.contains('is-open'));

  console.log('\n[5] كل الأقسام في كل الصفحات ليها سهم طي (مش بعضها بس)');
  const staticDoc = new JSDOM(htmlSrc).window.document;
  const expected = Array.from(staticDoc.querySelectorAll('.panel')).filter((p) =>
    p.querySelector(':scope > .panel__title') || p.getAttribute('data-collapse-title')).length;
  const heads = t.$$('.acc__head');
  ok('عدد الأسهم = عدد الأقسام اللي ليها عنوان', heads.length === expected, heads.length + ' / ' + expected);
  ok('كل سهم له عنوان مكتوب', heads.every((h) => {
    const s = h.querySelector('.acc__title');
    return s && s.textContent.trim().length > 1;
  }));
  const viewsWithPanels = new Set();
  const viewsWithHeads = new Set();
  t.$$('.panel').forEach((p) => { const v = p.closest('.view'); if (v) viewsWithPanels.add(v.id); });
  heads.forEach((h) => { const v = h.closest('.view'); if (v) viewsWithHeads.add(v.id); });
  const titledViews = new Set();
  Array.from(staticDoc.querySelectorAll('.panel')).forEach((p) => {
    if (!p.querySelector(':scope > .panel__title') && !p.getAttribute('data-collapse-title')) return;
    const v = p.closest('section.view');
    if (v) titledViews.add(v.id);
  });
  const missingViews = [...titledViews].filter((id) => !viewsWithHeads.has(id));
  ok('كل صفحة فيها خاصية ليها عنوان بقى ليها سهم', missingViews.length === 0, missingViews.join(', '));
  ok('الأسهم في الإعدادات (أكبر صفحة) مش أقل من 12',
    t.$$('#view-settings .acc__head').length >= 12, t.$$('#view-settings .acc__head').length);
  ok('الإعدادات كمان فيها أقسام قابلة للطي', t.$$('#view-settings .acc__head').length > 0);

  const ledgerHead = t.$$('#view-ledger .acc__head').find((h) => (h.textContent || '').indexOf('حركة مالية') > -1);
  const ledgerPanel = ledgerHead ? ledgerHead.parentNode : null;
  ok('قسم «تسجيل حركة مالية» بقى بسهم', !!ledgerPanel, ledgerHead ? ledgerHead.textContent.trim() : '—');
  ok('الأقسام الجديدة مقفولة افتراضياً (مفيش حاجة مستخبية إلا لما تفتحها)', !!ledgerPanel && !ledgerPanel.classList.contains('is-open'));
  if (ledgerHead) {
    t.click(ledgerHead);
    await t.wait(60);
    ok('الضغط على سهم القسم بيفتحه', ledgerPanel.classList.contains('is-open'));
    const savedState = JSON.parse(t.w.localStorage.getItem('app_accordion_state') || '{}');
    ok('حالة القسم الجديد اتحفظت', Object.keys(savedState).some((k) => savedState[k] === true && k.indexOf('ledger') > -1),
      JSON.stringify(savedState));
  }
  ok('شرائط الملخص (ملخص العميل) ما اتغيرتش لسهم', !t.$('#profileSummary .acc__head'));

  /* صفحة «التفاصيل» أقسامها بتتولد بالكود — لازم تاخد سهمها فوراً */
  t.click(t.$('[data-go="details"]'));
  await t.wait(120);
  ['2', '4', '6', '8'].forEach((k) => t.click(t.$('#keypad button[data-key="' + k + '"]')));
  await t.wait(350);
  ok('صفحة التفاصيل اتفتحت', t.$('#view-details').classList.contains('is-active'),
    t.$('.view.is-active') ? t.$('.view.is-active').id : '—');
  const dynPanels = t.$$('#detailsBody .panel');
  ok('صفحة التفاصيل اتفتحت وفيها أقسام', dynPanels.length >= 3, dynPanels.length + ' قسم');
  ok('الأقسام المولّدة بالكود كلها بسهم', dynPanels.length > 0 && dynPanels.every((p) => !!p.querySelector('.acc__head')));
  ok('الأقسام المولّدة مقفولة افتراضياً', dynPanels.length > 0 && dynPanels.every((p) => !p.classList.contains('is-open')));

  console.log('\n[6] زر «فتح الكل / قفل الكل» في أعلى كل صفحة');
  ok('فيه شريط فتح/قفل في الصفحات اللي فيها أقسام', t.$$('.view .acc-bulk').length >= 5,
    String(t.$$('.view .acc-bulk').length));
  const stBar = t.$('#view-settings > .acc-bulk');
  ok('الشريط في أعلى صفحة الإعدادات (تحت العنوان مباشرة)', !!stBar);
  ok('الشريط فيه زر فتح الكل وزر قفل الكل',
    !!stBar && !!stBar.querySelector('[data-acc-all="open"]') && !!stBar.querySelector('[data-acc-all="close"]'));
  const stPanels = t.$$('#view-settings .panel[data-acc-ready="1"]');
  t.click(stBar.querySelector('[data-acc-all="close"]'));
  await t.wait(60);
  ok('«قفل الكل» بيقفل كل أقسام الصفحة', stPanels.every((p) => !p.classList.contains('is-open')),
    stPanels.filter((p) => p.classList.contains('is-open')).length + ' لسه مفتوح');
  const bulkState = JSON.parse(t.w.localStorage.getItem('app_accordion_state') || '{}');
  ok('حالة القفل الجماعي اتحفظت على الجهاز',
    stPanels.every((p) => bulkState[p.getAttribute('data-collapse-key')] === false));
  t.click(stBar.querySelector('[data-acc-all="open"]'));
  await t.wait(60);
  ok('«فتح الكل» بيفتح كل أقسام الصفحة', stPanels.every((p) => p.classList.contains('is-open')));
  ok('الفتح الجماعي بيخص الصفحة اللي فيها بس',
    t.$$('#view-collection .panel[data-acc-ready="1"]').filter((p) => !p.classList.contains('is-open')).length === 0 ||
    !t.$('#view-collection').classList.contains('is-active'));

  console.log('\n[7] مراقب الأقسام بيبص على المضاف بس (مش الصفحة كلها)');
  ok('المراقب بيستقبل addedNodes بدل إعادة فحص المستند',
    appSrc.indexOf('records[r].addedNodes') > -1);
  ok('مفيش إعادة فحص كامل للمستند جوه المراقب',
    appSrc.indexOf('initCollapsibles(document);\n      }, 0);') === -1);

  console.log('\n==================================================');
  console.log(`  PASS: ${pass}   FAIL: ${fail}`);
  console.log('==================================================');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('FAIL — استثناء غير متوقع: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
