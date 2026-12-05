/* ============================================================
   local-activation-test.js — شاشة تفعيل الجهاز المحلية (بدون سيرفر)
   ------------------------------------------------------------
   بتتحقق من:
     1) الويب/الموبايل: مفيش شاشة تفعيل خالص (العلامة __NIZAM_DESKTOP__ مش موجودة).
     2) الديسكتوب: الشاشة بتظهر أول مرة.
     3) كلمة مرور غلط → رسالة خطأ من غير ما تعدّي.
     4) كلمة المرور الصح (بنفس خوارزمية أداة المطوّر) → خطوة كود التفعيل.
     5) كود غلط → رسالة خطأ.
     6) الكود الصح → التفعيل + إثبات محلي محفوظ.
     7) إعادة التشغيل بنفس التخزين → مفيش شاشة تاني (تفعيل مرة واحدة).
   التشغيل: NODE_PATH=/tmp/tj/node_modules node local-activation-test.js
   ============================================================ */
'use strict';

const fs = require('fs');
const nodeCrypto = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

const actSrc = fs.readFileSync('dist/device-activation.js', 'utf8');
const SECRET = 'NIZM-LOCAL-ACT-2026-7f3c9b1e5d8a4c60';
const PASS_WINDOW = 5 * 60 * 1000;
const CODE_WINDOW = 3 * 60 * 1000;

const html = '<!doctype html><html dir="rtl"><body><div class="brand__text"><strong>WorkFlow</strong></div>' +
  '<script>' + actSrc + '</script></body></html>';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 80));

async function six(msg) {
  const sig = nodeCrypto.createHmac('sha256', SECRET).update(msg).digest();
  return String(sig.readUInt32BE(0) % 1000000).padStart(6, '0');
}
const passcodeAt = (t) => six('pass:' + Math.floor(t / PASS_WINDOW));
const activationAt = (dev, t) => six('act:' + dev + ':' + Math.floor(t / CODE_WINDOW));

function makeDom(opts) {
  const o = opts || {};
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errs.push(String((e && e.message) || e)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://127.0.0.1:4568/',
    virtualConsole: vc,
    beforeParse(win) {
      try { Object.defineProperty(win, 'crypto', { value: nodeCrypto.webcrypto, configurable: true }); } catch (e) {}
      if (o.desktop) win.__NIZAM_DESKTOP__ = true;
      (o.storage || []).forEach((kv) => {
        try { win.localStorage.setItem(kv[0], kv[1]); } catch (e) {}
      });
      if (o.deviceCode) win.localStorage.setItem('device_activation_code', o.deviceCode);
      win.__fetchCalls = 0;
      win.fetch = function () { win.__fetchCalls++; return Promise.reject(new Error('NO_NETWORK_IN_ACTIVATION')); };
    }
  });
  return { dom, w: dom.window, errs };
}

function dump(win) {
  const out = [];
  for (let i = 0; i < win.localStorage.length; i++) {
    const k = win.localStorage.key(i);
    out.push([k, win.localStorage.getItem(k)]);
  }
  return out;
}

(async function run() {
  console.log('\n[1] الويب/الموبايل — مفيش شاشة تفعيل');
  {
    const { w } = makeDom({ desktop: false });
    await wait(120);
    ok('مفيش overlay', !w.document.getElementById('deviceActivation'));
    ok('الحالة مفعّلة تلقائيًا على غير الديسكتوب', w.__deviceActivation.state.activated === true);
    ok('وعد الإقلاع متحل', !!(w.__activationReady && typeof w.__activationReady.then === 'function'));
  }

  console.log('\n[2] الديسكتوب — شاشة التفعيل أول مرة');
  const first = makeDom({ desktop: true });
  let w = first.w;
  await wait(160);
  ok('الشاشة ظهرت', !!w.document.getElementById('deviceActivation'));
  ok('فيها حقل كلمة المرور', !!w.document.getElementById('daPass'));
  ok('كود الجهاز اتولّد ومحفوظ', /^\d{6}$/.test(w.__deviceActivation.deviceCode()));
  ok('فيها عدّاد صلاحية', /^\d{2}:\d{2}$/.test((w.document.getElementById('daPassTimerVal') || {}).textContent || ''));

  const device = w.__deviceActivation.deviceCode();

  console.log('\n[3] كلمة مرور غلط');
  {
    w.document.getElementById('daPass').value = '000000';
    w.document.getElementById('daNext').click();
    await wait(160);
    const err = w.document.getElementById('daErr');
    ok('فضل في خطوة كلمة المرور', !!w.document.getElementById('daPass'));
    ok('ظهرت رسالة خطأ', !!(err && !err.hidden && /كلمة المرور/.test(err.textContent)), err && err.textContent);
    ok('لسه مش مفعّل', w.__deviceActivation.state.activated === false);
  }

  console.log('\n[4] كلمة المرور الصح');
  {
    const correct = await passcodeAt(Date.now());
    w.document.getElementById('daPass').value = correct;
    w.document.getElementById('daNext').click();
    await wait(200);
    ok('انتقل لخطوة كود التفعيل', !!w.document.getElementById('daCode'));
    ok('كود الجهاز معروض', (w.document.getElementById('daDeviceId') || {}).textContent === device);
    ok('عدّاد كود التفعيل شغّال', !!(w.document.getElementById('daCodeTimerVal')));
  }

  console.log('\n[5] كود تفعيل غلط');
  {
    w.document.getElementById('daCode').value = '000001';
    w.document.getElementById('daGo').click();
    await wait(200);
    const err = w.document.getElementById('daErr');
    ok('لسه مش مفعّل', w.__deviceActivation.state.activated === false);
    ok('ظهرت رسالة خطأ', !!(err && !err.hidden), err && err.textContent);
    ok('مفيش إثبات محفوظ', !w.localStorage.getItem('device_activation_proof'));
  }

  console.log('\n[6] كود التفعيل الصح');
  {
    const correct = await activationAt(device, Date.now());
    w.document.getElementById('daCode').value = correct;
    w.document.getElementById('daGo').click();
    await wait(300);
    ok('الشاشة قفلت', !w.document.getElementById('deviceActivation'));
    ok('الجهاز مفعّل', w.__deviceActivation.state.activated === true);
    const proof = w.localStorage.getItem('device_activation_proof') || '';
    ok('إثبات التفعيل محفوظ محليًا', /^v1:\d{6}:[0-9a-f]{64}$/.test(proof), proof.slice(0, 20));
    ok('مفيش أي طلب شبكة (fetch ما اتلمسش)', first.w.__fetchCalls === 0, first.w.__fetchCalls);
  }

  console.log('\n[7] إعادة التشغيل بنفس التخزين — مرة واحدة بس');
  {
    const second = makeDom({ desktop: true, storage: dump(w), deviceCode: device });
    await wait(220);
    ok('مفيش شاشة تاني', !second.w.document.getElementById('deviceActivation'));
    ok('الحالة مفعّلة', second.w.__deviceActivation.state.activated === true);
  }

  console.log('\n[8] التخزين اتنسخ (كود جهاز مختلف) → التفعيل يترجع يطلب');
  {
    const other = makeDom({ desktop: true, storage: [['device_activation_proof', w.localStorage.getItem('device_activation_proof')]], deviceCode: '123123' });
    await wait(220);
    ok('إثبات جهاز تاني مش بيشتغل', !!other.w.document.getElementById('deviceActivation'));
  }

  console.log('\n[9] الشاشة بتوصل نفس أرقام أداة المطوّر');
  {
    const t = Date.now();
    const local = await w.__deviceActivation.passcodeAt(t);
    const tool = await passcodeAt(t);
    ok('كلمة المرور متطابقة مع الأداة', local === tool, local + ' vs ' + tool);
    const c1 = await w.__deviceActivation.activationAt(device, t);
    const c2 = await activationAt(device, t);
    ok('كود التفعيل متطابق مع الأداة', c1 === c2, c1 + ' vs ' + c2);
  }

  console.log('\nPASS: ' + pass + '   FAIL: ' + fail);
  process.exit(fail ? 1 : 0);
})();
