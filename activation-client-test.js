/* ============================================================
   activation-client-test.js — منطق شاشة التفعيل في العميل
   1) الخدمة غير مفعّلة على الخادم → مفيش قفل (تجنّب حبس المستخدمين)
   2) جهاز كان مطلوب منه تفعيل والنت وقع → يفضل مقفول
   3) جهاز مفعّل قبل كده والنت وقع → يفتح عادي
   4) وسيط رجّع خطأ (رد مش رد الحالة) → ما يتعاملش كأن القفل متوقف
   5) جهاز جديد من غير اتصال → يفتح (قاعدة عدم الحبس)
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const actSrc = fs.readFileSync('dist/device-activation.js', 'utf8');
const html = '<!doctype html><html dir="rtl"><body><div id="boot"></div>' +
  '<script>' + actSrc + '</script></body></html>';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

function makeDom(opts) {
  const o = opts || {};
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errs.push(String(e && e.message || e)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://127.0.0.1:4568/',
    virtualConsole: vc,
    beforeParse(window) {
      if (o.cache !== undefined) window.localStorage.setItem('device_activation_cache', JSON.stringify(o.cache));
      if (o.token) window.localStorage.setItem('device_activation_token', o.token);
      window.fetch = function () {
        if (o.networkDown) return Promise.reject(new Error('network down'));
        const body = typeof o.body === 'string' ? o.body : JSON.stringify(o.body || {});
        return Promise.resolve({
          status: o.status || 200,
          text: function () { return Promise.resolve(body); }
        });
      };
    }
  });
  return { dom, w: dom.window, errs };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async function run() {
  console.log('\n[1] الخدمة غير مفعّلة على الخادم (NO_SECRET)');
  {
    const { w } = makeDom({ body: { ok: true, available: false, enforced: false, activated: false, reason: 'NO_SECRET' } });
    await wait(120);
    ok('مفيش شاشة قفل', !w.document.getElementById('deviceActivation'));
    ok('الحالة اتسجّلت إن الخدمة غير متاحة', w.__deviceActivation.state.available === false);
    ok('السبب محفوظ', w.__deviceActivation.state.reason === 'NO_SECRET');
  }

  console.log('\n[2] جهاز كان مقفول والنت وقع');
  {
    const { w } = makeDom({ networkDown: true, cache: { enforced: true } });
    await wait(120);
    ok('شاشة التفعيل ظهرت', !!w.document.getElementById('deviceActivation'));
    ok('الحالة enforced', w.__deviceActivation.state.enforced === true);
    ok('الحالة مش مفعّلة', w.__deviceActivation.state.activated === false);
  }

  console.log('\n[3] جهاز مفعّل والنت وقع');
  {
    const { w } = makeDom({ networkDown: true, token: 'x'.repeat(40), cache: { enforced: true, activated: true } });
    await wait(120);
    ok('مفيش شاشة قفل', !w.document.getElementById('deviceActivation'));
    ok('الحالة مفعّلة', w.__deviceActivation.state.activated === true);
  }

  console.log('\n[4] رد خطأ من الوسيط بدل رد الحالة');
  {
    const { w } = makeDom({ status: 502, body: { ok: false, error: 'تعذّر الوصول لخادم الويب' }, cache: { enforced: true } });
    await wait(120);
    ok('ما اتعاملش كأن القفل متوقف', !!w.document.getElementById('deviceActivation'));
    ok('السبب OFFLINE', w.__deviceActivation.state.reason === 'OFFLINE');
  }

  console.log('\n[5] جهاز جديد من غير اتصال');
  {
    const { w } = makeDom({ networkDown: true });
    await wait(120);
    ok('بيفتح بدون قفل (قاعدة عدم الحبس)', !w.document.getElementById('deviceActivation'));
  }

  console.log('\n[6] جهاز جديد والخدمة متاحة والقفل مطلوب');
  {
    const { w } = makeDom({ body: { ok: true, available: true, enforced: true, activated: false, serverNow: Date.now() } });
    await wait(120);
    const el = w.document.getElementById('deviceActivation');
    ok('شاشة التفعيل ظهرت', !!el);
    ok('فيها حقل كلمة المرور التشغيلية', !!(el && el.querySelector('input[type="password"], input[inputmode="numeric"]')));
  }

  console.log('\nPASS: ' + pass + '   FAIL: ' + fail);
  process.exit(fail ? 1 : 0);
})();
