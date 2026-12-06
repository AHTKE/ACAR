/* ============================================================
   toast-test.js — الإشعارات: تظهر، تقفل بزر ×، وتختفي بعد 10 ثواني
   ------------------------------------------------------------
   المطلوب من العميل:
     • زر × يقفل الإشعار فوراً ونهائياً.
     • الإشعار يختفي لوحده بعد 10 ثواني.
     • نفس الرسالة المقفولة يدوياً ما ترجعش تظهر على طول.
     • تباين واضح في الوضعين الليلي والنهاري.
   ============================================================ */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push(String(e && e.message)));
vc.on('error', (...a) => errors.push(a.join(' ')));

const cssSrc = fs.readFileSync('dist/styles.css', 'utf8');
let html = fs.readFileSync('dist/index.html', 'utf8');
function inline(tag, file) {
  const code = fs.readFileSync('dist/' + file, 'utf8');
  html = html.replace(new RegExp('<script[^>]*src="' + tag + '"[^>]*>\\s*<\\/script>'), () => '<script>' + code + '</script>');
}
inline('export\\.js', 'export.js');
inline('app\\.js', 'app.js');
inline('auth-gate-addon\\.js', 'auth-gate-addon.js');
inline('splash\\.js', 'splash.js');
inline('app-lock\\.js', 'app-lock.js');
inline('period\\.js', 'period.js');

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://example.test/',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(window) {
    window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ configured: false, connected: false }) });
    window.HTMLAnchorElement.prototype.click = function () {};
    window.URL.createObjectURL = () => 'blob:test';
    window.URL.revokeObjectURL = () => {};
    window.localStorage.setItem('app_lock_session', '1');
    window.sessionStorage.setItem('app_splash_shown', '1');
    const orig = window.setTimeout;
    window.__delays = [];
    window.__timers = [];
    window.setTimeout = function (fn, ms) {
      try { window.__delays.push(Number(ms)); } catch (e) {}
      try { window.__timers.push({ fn: fn, ms: Number(ms) }); } catch (e) {}
      return orig.apply(window, arguments);
    };
  },
});

const { window } = dom;
const doc = window.document;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  PASS  ' + n); } else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); } };

(async function () {
  await wait(700);
  const t = doc.querySelector('#toast');
  const x = doc.querySelector('#toastClose');

  console.log('\n[1] الإشعار بيظهر بمدة 10 ثواني');
  window.toast('رسالة اختبار');
  ok('عنصر الإشعار موجود', !!t);
  ok('الإشعار ظاهر', !!(t && t.classList.contains('show')));
  ok('المدة 10 ثواني', window.__delays.indexOf(10000) > -1, (window.__delays.slice(-6) || []).join(','));
  ok('الألوان بقت من CSS مش inline', !!(t && !/color\s*:/i.test(t.getAttribute('style') || '')),
    t && t.getAttribute('style'));

  console.log('\n[2] زر × بيقفل فورًا ونهائيًا');
  ok('زر الإغلاق موجود', !!x);
  x.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  ok('اتقفل بالضغط على ×', !(t && t.classList.contains('show')));
  ok('الإخفاء مضمون بـ is-hidden', !!(t && t.classList.contains('is-hidden')));
  ok('الإشعار مش قابل للضغط وهو مخفي', !!(t && /\.toast\.is-hidden\{[^}]*pointer-events\s*:\s*none/.test(cssSrc)));

  console.log('\n[2ب] pointerup بيقفل فورًا (لمس الموبايل)');
  window.toast('رسالة اختبار 2');
  ok('ظهر تاني بعد إخفاء', !!(t && t.classList.contains('show')) && !t.classList.contains('is-hidden'));
  doc.querySelector('#toastClose').dispatchEvent(new window.Event('pointerup', { bubbles: true, cancelable: true }));
  ok('اتقفل بـ pointerup', !(t && t.classList.contains('show')));

  console.log('\n[2ج] نفس الرسالة ما ترجعش تظهر بعد القفل اليدوي');
  window.toast('رسالة مقفولة');
  doc.querySelector('#toastClose').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  window.toast('رسالة مقفولة');
  ok('فضلت مخفية', !!(t && !t.classList.contains('show')), t && t.className);
  window.toast('رسالة مختلفة');
  ok('الرسالة المختلفة ظهرت عادي', !!(t && t.classList.contains('show')));
  await wait(950);
  window.toast('رسالة مقفولة');
  ok('بعد المهلة ترجع تظهر لو اتنادت تاني', !!(t && t.classList.contains('show')));

  console.log('\n[3] إشعار جديد بيظهر تاني');
  window.toast('رسالة تانية');
  ok('ظهر تاني', !!(t && t.classList.contains('show')));
  ok('النص اتحدّث', ((t && t.textContent) || '').indexOf('رسالة تانية') > -1);

  console.log('\n[3ب] الاختفاء التلقائي بعد 10 ثواني');
  const hideTimers = (window.__timers || []).filter((v) => v.ms === 10000);
  ok('اتجدول مؤقّت الاختفاء', hideTimers.length > 0, String(hideTimers.length));
  if (hideTimers.length) hideTimers[hideTimers.length - 1].fn();
  ok('الإشعار اختفى لوحده', !(t && t.classList.contains('show')));
  ok('اختفى بـ is-hidden كمان', !!(t && t.classList.contains('is-hidden')));

  console.log('\n[3ج] نفس الرسالة ما بتجدّدش العدّاد');
  window.toast('رسالة مكرّرة');
  const before = (window.__timers || []).filter((v) => v.ms === 10000).length;
  window.toast('رسالة مكرّرة');
  window.toast('رسالة مكرّرة');
  const after = (window.__timers || []).filter((v) => v.ms === 10000).length;
  ok('ما اتجدّدش مؤقّت جديد', after === before, before + ' -> ' + after);
  ok('لسه ظاهر', !!(t && t.classList.contains('show')));

  console.log('\n[3د] رسالة الخطأ ليها ستايل مختلف');
  window.toast('حصل خطأ', true);
  ok('اتضاف كلاس is-error', !!(t && t.classList.contains('is-error')));
  window.toast('رسالة نجاح');
  ok('كلاس الخطأ اتشال', !!(t && !t.classList.contains('is-error')));

  console.log('\n[4] تباين الوضع النهاري واضح');
  ok('للإشعار في النهار خلفية بيضاء ونص غامق', /\[data-theme="light"\]\s*\.toast\{[^}]*color\s*:\s*#0b5d4f/.test(cssSrc),
    'قاعدة الوضع النهاري مش موجودة أو اللون مش واضح');
  ok('للإشعار الخطأ في النهار لون أحمر غامق', /\[data-theme="light"\]\s*\.toast\.is-error\{[^}]*color\s*:\s*#991b1b/.test(cssSrc));
  ok('زر × ليه ستايل واضح في النهار', /\[data-theme="light"\]\s*\.toast__x\{[^}]*color\s*:\s*#0f172a/.test(cssSrc));

  console.log('\n[5] مفيش أخطاء');
  ok('بدون أخطاء تشغيل', errors.length === 0, errors.slice(0, 2).join(' | '));

  console.log('\n==================================================');
  console.log('  PASS: ' + pass + '   FAIL: ' + fail);
  console.log('==================================================');
  process.exit(fail ? 1 : 0);
})();
