/* ============================================================
   activation-ui-test.js — لوحة «حماية التفعيل والجهاز» في الإعدادات
   1) اللوحة موجودة وكود الجهاز بيتعرض
   2) الخدمة غير مفعّلة على الخادم → تحذير واضح بالأسم ACTIVATION_SECRET
   3) جهاز مفعّل → حالة نجاح
   4) جهاز محتاج تفعيل → زر «فتح شاشة التفعيل» ظاهر
   5) موديول التفعيل مش محمّل → رسالة صريحة
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const htmlSrc = fs.readFileSync('dist/index.html', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

const errs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errs.push('JSDOM: ' + (e && e.stack ? e.stack : e)));
vc.on('error', (...a) => errs.push('console.error: ' + a.join(' ')));

const html = htmlSrc.replace(/<script[^>]*src="app\.js"[^>]*>\s*<\/script>/, () => '<script>' + appSrc + '</script>');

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
    window.open = function () { return { closed: false }; };
  }
});

const w = dom.window;
const $ = (s) => w.document.querySelector(s);
const text = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function stub(state) {
  w.__deviceActivation = {
    state: state,
    deviceCode: () => '417293',
    refresh: () => Promise.resolve(state)
  };
  w.__renderActivationStatus();
}

(async function run() {
  await wait(600);

  console.log('\n[1] اللوحة موجودة');
  ok('قسم «حماية التفعيل والجهاز» في الإعدادات', !!$('#activationStatusBox'));
  ok('زر تحديث الحالة', !!$('[data-act-refresh]'));
  ok('زر نسخ كود الجهاز', !!$('[data-act-copy]'));

  console.log('\n[2] خدمة التفعيل غير مفعّلة على الخادم');
  stub({ checked: true, available: false, enforced: false, activated: false, reason: 'NO_SECRET' });
  const box = $('#activationStatusBox');
  ok('اللوحة بتوضح إن الحماية مش شغالة', /الحماية مش شغالة على الخادم/.test(text(box)));
  ok('بتقول المتغيّر المطلوب صراحة', /ACTIVATION_SECRET/.test(text(box)));
  ok('كود الجهاز ظاهر', /417293/.test(text(box)));
  ok('زر «فتح شاشة التفعيل» مخفي في الحالة دي', $('[data-act-start]').hidden === true);

  console.log('\n[3] جهاز مفعّل');
  stub({ checked: true, available: true, enforced: true, activated: true, reason: '' });
  ok('الحالة نجاح', /الجهاز مفعّل/.test(text($('#activationStatusBox'))));
  ok('زر التفعيل مخفي', $('[data-act-start]').hidden === true);

  console.log('\n[4] جهاز محتاج تفعيل');
  stub({ checked: true, available: true, enforced: true, activated: false, reason: '' });
  ok('الحالة: محتاج تفعيل', /الجهاز محتاج تفعيل/.test(text($('#activationStatusBox'))));
  ok('زر «فتح شاشة التفعيل» ظاهر', $('[data-act-start]').hidden === false);

  console.log('\n[5] موديول التفعيل مش محمّل');
  delete w.__deviceActivation;
  w.localStorage.setItem('device_activation_code', '');
  w.__renderActivationStatus();
  ok('رسالة صريحة بدل شاشة فاضية', /موديول التفعيل غير محمّل/.test(text($('#activationStatusBox'))));

  console.log('\n[6] أخطاء الصفحة');
  ok('مفيش أخطاء JS أثناء الرسم', errs.length === 0, errs.slice(0, 2).join(' | '));

  console.log('\nPASS: ' + pass + '   FAIL: ' + fail);
  process.exit(fail ? 1 : 0);
})();
