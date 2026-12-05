/* ============================================================
   help-test.js — طبقة الشرح «؟» داخل التطبيق
   1) علامة شرح جوه رأس كل قسم
   2) علامة جنب الأزرار المهمة
   3) الضغط عليها يفتح بطاقة شرح ولا يفتح/يقفل القسم
   4) الإغلاق بزر × وبـ Escape
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const mSrc = fs.readFileSync('dist/monthly.js', 'utf8');
const expSrc = fs.readFileSync('dist/export.js', 'utf8');
const perSrc = fs.readFileSync('dist/period.js', 'utf8');
const helpSrc = fs.readFileSync('dist/help.js', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

const CUSTOMERS = [
  { name: 'عميل أول', phone: '01000000001', total: 10000, down: 0, due: 10000, dueDay: 5, monthlyAmount: 1000, scheduleStart: '2026-09', payments: [{ date: '2026-10-01', amount: 1000, no: 1 }] }
];

const errs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errs.push('JSDOM: ' + (e && e.stack ? e.stack : e)));
vc.on('error', (...a) => errs.push('console.error: ' + a.join(' ')));

const html = htmlSrc
  .replace(/<script[^>]*src="export\.js"[^>]*>\s*<\/script>/, () => '<script>' + expSrc + '</script>')
  .replace(/<script[^>]*src="monthly\.js"[^>]*>\s*<\/script>/, () => '<script>' + mSrc + '</script>')
  .replace(/<script[^>]*src="period\.js"[^>]*>\s*<\/script>/, () => '<script>' + perSrc + '</script>')
  .replace(/<script[^>]*src="app\.js"[^>]*>\s*<\/script>/, () => '<script>' + appSrc + '</script>')
  .replace(/<script[^>]*src="help\.js"[^>]*>\s*<\/script>/, () => '<script>' + helpSrc + '</script>');

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://example.test/',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(window) {
    window.localStorage.setItem('app_customers', JSON.stringify(CUSTOMERS));
    window.HTMLAnchorElement.prototype.click = function () {};
    window.HTMLCanvasElement.prototype.getContext = function () { return null; };
    window.URL.createObjectURL = function () { return 'blob:test'; };
    window.URL.revokeObjectURL = function () {};
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.open = function () { return { closed: false }; };
  }
});

const w = dom.window;
const $ = (s) => w.document.querySelector(s);
const $$ = (s) => Array.from(w.document.querySelectorAll(s));
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async function run() {
  await wait(700);

  console.log('\n[1] علامة الشرح على كل الأقسام');
  const heads = $$('.acc__head');
  ok('التطبيق فيه أقسام قابلة للطي', heads.length > 20, heads.length + ' قسم');
  ok('كل قسم فيه علامة شرح «؟»', heads.length > 0 && heads.every((h) => !!h.querySelector('.help-dot')),
    heads.filter((h) => !h.querySelector('.help-dot')).length + ' قسم بدون علامة');
  const filterHead = $('[data-collapse-key="collection-filters"] .acc__head');
  ok('علامة الشرح جوه رأس القسم نفسه', !!filterHead.querySelector(':scope > .help-dot'));
  ok('علامة الشرح ليها وصف للقارئ', !!filterHead.querySelector('.help-dot') &&
    /شرح/.test(filterHead.querySelector('.help-dot').getAttribute('aria-label')));

  console.log('\n[2] الفتح والإغلاق وعدم تعارضها مع سهم القسم');
  const dot = filterHead.querySelector('.help-dot');
  const wasOpen = filterHead.parentNode.classList.contains('is-open');
  click(dot);
  await wait(60);
  const pop = $('#helpPop');
  ok('الضغط على «؟» بيفتح بطاقة الشرح', !!pop);
  ok('البطاقة فيها عنوان القسم', !!pop && pop.textContent.indexOf('البحث والتصفية') > -1,
    pop ? pop.textContent.slice(0, 80) : '—');
  ok('البطاقة فيها شرح الخطوات', !!pop && pop.querySelectorAll('.help-pop__list li').length >= 2);
  ok('الضغط على «؟» ما فتحش ولا قفلش القسم',
    filterHead.parentNode.classList.contains('is-open') === wasOpen);
  click($('#helpPop .help-pop__x'));
  await wait(40);
  ok('زر × بيقفل البطاقة', !$('#helpPop'));

  click(dot);
  await wait(40);
  ok('البطاقة بتفتح تاني', !!$('#helpPop'));
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait(40);
  ok('Escape بيقفل البطاقة', !$('#helpPop'));

  console.log('\n[3] الشرح على الأزرار المهمة');
  const sendAll = $('#waSendAllTop');
  ok('زر «إرسال واتساب للجميع» جنبه علامة شرح',
    !!sendAll && !!sendAll.nextElementSibling && sendAll.nextElementSibling.classList.contains('help-dot'));
  const sendDot = sendAll.nextElementSibling;
  click(sendDot);
  await wait(60);
  ok('شرح زر الإرسال الجماعي ظاهر', !!$('#helpPop') && /واتساب/.test($('#helpPop').textContent));
  click(w.document.body);
  await wait(40);
  ok('الضغط خارج البطاقة بيقفلها', !$('#helpPop'));

  console.log('\n[4] أقسام بتتولد بالكود');
  click($('[data-go="details"]'));
  await wait(300);
  ['2', '4', '6', '8'].forEach((k) => { const b = $('#keypad button[data-key="' + k + '"]'); if (b) click(b); });
  await wait(500);
  const dynHeads = $$('#detailsBody .acc__head');
  ok('أقسام صفحة التفاصيل اتولدت بالكود', dynHeads.length >= 3, dynHeads.length + '');
  ok('الأقسام الجديدة ليها علامة شرح', dynHeads.length > 0 && dynHeads.every((h) => !!h.querySelector('.help-dot')),
    dynHeads.filter((h) => !h.querySelector('.help-dot')).length + ' قسم بدون علامة');

  ok('لا أخطاء تشغيل', errs.length === 0, errs.slice(0, 2).join(' | '));

  console.log('\n==================================================');
  console.log(`  PASS: ${pass}   FAIL: ${fail}`);
  console.log('==================================================');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('FAIL — استثناء غير متوقع: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
