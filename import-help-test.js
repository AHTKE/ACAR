/* ============================================================
   import-help-test.js — علامات «؟» على كل عناصر خاصية الاستيراد
   ------------------------------------------------------------
   كل زر/قائمة في خاصية الاستيراد لازم يكون جنبه «؟» يشرح
   بيعمل إيه بالظبط، والضغط عليه يفتح شرح مقروء.
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const files = {
  'export.js': fs.readFileSync('dist/export.js', 'utf8'),
  'importer.js': fs.readFileSync('dist/importer.js', 'utf8'),
  'help.js': fs.readFileSync('dist/help.js', 'utf8'),
  'app.js': fs.readFileSync('dist/app.js', 'utf8')
};

let pass = 0, fail = 0, skip = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};
const skipped = (name) => { skip++; console.log('  SKIP  ' + name); };

let html = htmlSrc;
Object.keys(files).forEach(function (f) {
  const re = new RegExp('<script[^>]*src="' + f.replace('.', '\\.') + '"[^>]*>\\s*<\\/script>');
  html = html.replace(re, () => '<script>' + files[f] + '</script>');
});

const errs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errs.push(String(e && e.message)));
vc.on('error', (...a) => errs.push(a.join(' ')));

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
const doc = w.document;
const $$ = (s) => Array.from(doc.querySelectorAll(s));
const $ = (s) => doc.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

function dotOf(el) {
  if (!el) return null;
  const nx = el.nextElementSibling;
  if (nx && nx.classList.contains('help-dot')) return nx;
  /* جوه label أو حاوية: النقطة ممكن تكون جنب العنصر الداخلي */
  const inner = el.querySelector ? el.querySelector('.help-dot') : null;
  return inner || null;
}

function pickCsv(text, name) {
  const input = $('#importDataFile');
  const file = new w.File([text], name, { type: 'text/csv' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new w.Event('change', { bubbles: true }));
}

(async function () {
  await wait(1500);   // help.js بيركّب النقط على مراحل

  console.log('\n[1] «؟» على كل عناصر الاستيراد الثابتة');
  const panel = $('#importDataPanel');
  ok('لوحة الاستيراد موجودة', !!panel);
  ok('«؟» على رأس القسم', !!panel.querySelector('.acc__head .help-dot'));
  ['#importDataSample', '#importDataReset', 'label[for="importDataFile"]'].forEach(function (s) {
    const el = $(s);
    ok('«؟» جنب ' + s, !!dotOf(el), el ? el.outerHTML.slice(0, 90) : 'العنصر نفسه مش موجود');
  });

  console.log('\n[2] «؟» على عناصر المعاينة (بتتولد بعد اختيار الملف)');
  const dyn = ['#importEntity', '#importHeaderRow', '#importApplyBtn',
    '#importMode', '#importSheet', '#importAllSheetsBtn', '#importIncludeReview'];
  /* عناصر بشرط: #importMode للعملاء بس، #importSheet و#importAllSheetsBtn للملف متعدد الأوراق،
     #importIncludeReview لما يكون فيه سطور مراجعة. لازم يكون ليها شرح جاهز في help.js
     عشان تظهر بالنقطة أول ما تظهر. */
  pickCsv(['اسم الموظف,الراتب,يوم الصرف', 'أحمد,9000,5'].join('\n'), 'emp.csv');
  await wait(1200);
  dyn.forEach(function (s) {
    const el = $(s);
    if (!el) { ok('«؟» مجهّز لـ ' + s + ' (شرط الظهور)', files['help.js'].indexOf("'" + s + "'") > -1); return; }
    ok('«؟» جنب ' + s, !!dotOf(el), el.outerHTML.slice(0, 90));
  });
  ok('«؟» على ربط الأعمدة', !!dotOf($('.import-map__label')));

  console.log('\n[3] «؟» بيظهر مع كل حالة استخدام');
  pickCsv(['اسم العميل,المبلغ الإجمالي,المقدم', 'محمد,50000,10000'].join('\n'), 'cust.csv');
  await wait(1100);
  ok('وضع الصفوف ظهر لملف العملاء', !!$('#importMode'));
  ok('«؟» جنب وضع الصفوف', !!dotOf($('#importMode')));

  pickCsv(['اسم العميل,المبلغ الإجمالي', ',25000'].join('\n'), 'review.csv');
  await wait(1100);
  const inc = $('#importIncludeReview');
  if (inc) ok('«؟» جنب سطور المراجعة', !!dotOf(inc));
  else skipped('سطور المراجعة مش ظاهرة في الحالة دي');

  console.log('\n[4] عدد النقط كفاية لكل الأزرار');
  pickCsv(['اسم الموظف,الراتب,يوم الصرف', 'أحمد,9000,5'].join('\n'), 'emp.csv');
  await wait(900);
  const dots = $$('#importDataPanel .help-dot').length;
  ok('نقط كفاية في اللوحة (>= 8)', dots >= 8, 'عدد النقط=' + dots);

  console.log('\n[5] الضغط على «؟» بيفتح شرح مفهوم');
  const dot = dotOf($('#importApplyBtn'));
  click(dot);
  await wait(60);
  const pop = $('.help-pop');
  ok('الشرح فتح', !!pop);
  const t2 = (pop && pop.textContent) || '';
  ok('فيه عنوان الزر', t2.indexOf('إضافة السجلات للأقسام') > -1, t2.slice(0, 120));
  ok('بيوضّح الحفظ ونسخة الرجوع', /نسخة رجوع/.test(t2));
  ok('بيوضّح الدمج بدل التكرار', /الموجود/.test(t2));
  ok('النقط عليها aria-label', $$('.help-dot[aria-label]').length === $$('.help-dot').length);
  const x = pop && pop.querySelector('.help-pop__x');
  if (x) click(x);
  await wait(40);
  ok('الشرح بيتقفل من ×', !$('.help-pop'));

  console.log('\n[6] شرح رأس القسم بيشرح الفكرة');
  const head = panel.querySelector('.acc__head .help-dot');
  click(head);
  await wait(60);
  const p2 = $('.help-pop');
  const t3 = (p2 && p2.textContent) || '';
  ok('شرح القسم اتفتح', !!p2);
  ok('بيقول بيعمل إيه', /استيراد/.test(t3));
  ok('بيتكلم عن الأقسام الأربعة', /موظفين/.test(t3) && /عملاء/.test(t3));
  ok('بيوضّح إنه مفيش حفظ قبل التأكيد', /قبل ما تراجع|مفيش أي حاجة بتتحفظ/.test(t3));

  console.log('\n[7] مفيش أخطاء');
  ok('بدون أخطاء تشغيل', errs.length === 0, errs.slice(0, 2).join(' | '));

  console.log('\n──────────────────────────────');
  console.log('النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل' + (skip ? ' / ' + skip + ' متخطي' : ''));
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 30);
})();
