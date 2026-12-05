/* ============================================================
   device-activation.js — شاشة تفعيل الجهاز (محلية بالكامل)
   ------------------------------------------------------------
   الفكرة الهندسية (كلها جوه التطبيق — بدون أي سيرفر):
     • نفس الكود اللي بيتنفّذ هنا هو اللي في أداة المطوّر
       (activation-generator.html): نفس السر المدمج، ونفس الخوارزمية،
       فبيدي نفس النتيجة بالظبط.
     • 1) كلمة المرور التشغيلية: 6 أرقام = HMAC-SHA256(السر، 'pass:W')
          حيث W = رقم نافذة الـ5 دقائق الحالية. يعني بتتغيّر كل 5 دقائق
          وبتتطابق مع اللي بيطلّعه المطوّر في نفس اللحظة.
     • 2) كود التفعيل: 6 أرقام = HMAC(السر، 'act:كود-الجهاز:W3) بنافذة
          الـ3 دقائق — مربوط بكود الجهاز ده بس.
     • 3) بعد التفعيل بنحفظ «إثبات» = HMAC(السر، 'token:كود-الجهاز')
          وبنعيد التحقق منه محليًا في كل تشغيل — يعني التطبيق بيفتح
          عادي بدون نت وبدون أي طلب.
   ------------------------------------------------------------
   • الشاشة دي بتشتغل في نسخة الديسكتوب فقط. التيليفون والويب
     مالهمش أي علاقة بها (الخادم المكتبي هو اللي بيحقن العلامة
     window.__NIZAM_DESKTOP__، والموقع ما بيحقنهاش).
   • كل حاجة أوفلاين: مفيش fetch، مفيش API، مفيش تخزين على سيرفر.
   ============================================================ */
(function () {
  'use strict';

  window.__deviceActivationLoaded = true;

  var CODE_KEY = 'device_activation_code';    /* كود الجهاز (6 أرقام) */
  var PROOF_KEY = 'device_activation_proof';  /* إثبات التفعيل المحلي */
  var PASS_WINDOW_MS = 5 * 60 * 1000;
  var CODE_WINDOW_MS = 3 * 60 * 1000;

  /* السر المشترك مدمج بشكل غير مقروء (XOR) — نفس القيمة حرفيًا في أداة
     المطوّر. تغيير القيمة دي معناه إن كل النسخ والأداة لازم تتغيّر مع بعض. */
  var _K = [21, 18, 1, 22, 118, 23, 20, 24, 26, 23, 118, 26, 24, 15, 118,
    105, 107, 105, 109, 118, 108, 61, 104, 56, 98, 57, 106, 62, 110, 63,
    99, 58, 111, 56, 109, 107];
  var SECRET = '';
  for (var _i = 0; _i < _K.length; _i++) SECRET += String.fromCharCode(_K[_i] ^ 0x5B);

  var BRAND = 'WorkFlow';
  var COMPANY = 'AMW Code';
  var LOGO_SRC = 'icons/logo-amw.png';
  var WORD_SRC = 'icons/logo-amw-word.png';
  var CONTACT_TEXT = '01013318895';
  var CONTACT_URL = 'https://wa.me/201013318895';

  var state = {
    desktop: false,
    activated: false,
    step: 'passcode',
    busy: false,
    err: '',
    deviceCode: '',
    passWin: 0,
    codeWin: 0
  };

  /* ---------- أدوات ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function lsGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* التخزين مش متاح */ }
  }
  function lsDel(k) {
    try { localStorage.removeItem(k); } catch (e) {}
  }

  function randomDigits(n) {
    var out = '';
    try {
      var buf = new Uint8Array(n * 2);
      window.crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length && out.length < n; i++) {
        if (buf[i] < 250) out += String(buf[i] % 10);
      }
    } catch (e) { out = ''; }
    while (out.length < n) out += String(Math.floor(Math.random() * 10));
    return out.slice(0, n);
  }

  function deviceCode() {
    var c = lsGet(CODE_KEY);
    if (c && /^\d{6}$/.test(c)) return c;
    c = randomDigits(6);
    lsSet(CODE_KEY, c);
    return c;
  }

  /* ---------- الخوارزمية (مطابقة لأداة المطوّر حرفيًا) ---------- */
  function enc(s) { return new TextEncoder().encode(String(s)); }
  function hexOf(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2);
    return out;
  }

  function hmacHex(msg) {
    if (!(window.crypto && window.crypto.subtle)) {
      return Promise.reject(new Error('NO_CRYPTO'));
    }
    return window.crypto.subtle.importKey('raw', enc(SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    ).then(function (key) {
      return window.crypto.subtle.sign('HMAC', key, enc(msg));
    }).then(function (sig) {
      return hexOf(new Uint8Array(sig));
    });
  }

  function sixDigits(msg) {
    return hmacHex(msg).then(function (h) {
      return String(parseInt(h.slice(0, 8), 16) % 1000000).padStart(6, '0');
    });
  }

  function passcodeAt(ts) {
    return sixDigits('pass:' + Math.floor(ts / PASS_WINDOW_MS));
  }

  function activationAt(device, ts) {
    return sixDigits('act:' + device + ':' + Math.floor(ts / CODE_WINDOW_MS));
  }

  function proofOf(device) {
    return hmacHex('token:' + device);
  }

  function nowMs() { return Date.now(); }

  /* مقارنة ثابتة الزمن (الحروف متساوية الطول) */
  function same(a, b) {
    var x = String(a || ''), y = String(b || '');
    if (x.length !== y.length || !x.length) return false;
    var d = 0;
    for (var i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
    return d === 0;
  }

  /* ---------- الوقت ---------- */
  function fmtClock(msLeft) {
    var s = Math.max(0, Math.ceil(msLeft / 1000));
    var m = Math.floor(s / 60);
    s = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function timerBoxHTML(id, label, note) {
    return '<div class="dev-act__timer">' +
      '<div class="dev-act__timer-row">' +
        '<span>' + esc(label) + '</span>' +
        '<b id="' + id + 'Val" dir="ltr">--:--</b>' +
      '</div>' +
      '<div class="dev-act__bar"><i id="' + id + 'Bar"></i></div>' +
      '<p class="dev-act__note" id="' + id + 'Note">' + esc(note) + '</p>' +
      '</div>';
  }

  function paintTimer(id, winMs, winStateKey) {
    var val = document.getElementById(id + 'Val');
    if (!val) return;
    var t = nowMs();
    var left = winMs - (t % winMs);
    val.textContent = fmtClock(left);
    val.className = left < 45000 ? 'warn' : '';
    var bar = document.getElementById(id + 'Bar');
    if (bar) bar.style.width = Math.max(0, Math.min(100, (left / winMs) * 100)) + '%';
    state[winStateKey] = Math.floor(t / winMs);
  }

  function paintTimers() {
    paintTimer('daPassTimer', PASS_WINDOW_MS, 'passWin');
    paintTimer('daCodeTimer', CODE_WINDOW_MS, 'codeWin');
  }

  /* ---------- غطاء الإقلاع ---------- */
  function bootCoverDone() {
    try { if (typeof window.__bootCoverDone === 'function') window.__bootCoverDone(); } catch (e) {}
  }

  function activationSettled() {
    try {
      if (typeof window.__bootReady === 'function') window.__bootReady('activation');
      else bootCoverDone();
    } catch (e) {}
  }

  function platformName() {
    var ua = String((navigator && navigator.userAgent) || '');
    if (/Windows/i.test(ua)) return 'ويندوز';
    if (/Mac OS X/i.test(ua)) return 'ماك';
    if (/Linux/i.test(ua)) return 'لينكس';
    if (/Android/i.test(ua)) return 'أندرويد';
    return 'كمبيوتر';
  }

  function brandName() {
    try {
      var el = $('.brand__text strong');
      var t = el ? String(el.textContent || '').trim() : '';
      if (t) return t;
    } catch (e) {}
    return BRAND;
  }

  function toastSafe(msg) {
    try {
      if (typeof window.toast === 'function') { window.toast(msg); return; }
    } catch (e) {}
  }

  function copyText(text) {
    var t = String(text || '');
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = t;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        toastSafe(ok ? 'تم النسخ ✓' : 'انسخ الرقم يدويًا');
      } catch (e) { toastSafe('انسخ الرقم يدويًا'); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { toastSafe('تم النسخ ✓'); }, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }

  /* ---------- الشاشة ---------- */
  function overlayEl() {
    var o = document.getElementById('deviceActivation');
    if (o) return o;
    o = document.createElement('div');
    o.id = 'deviceActivation';
    o.className = 'dev-act';
    o.setAttribute('dir', 'rtl');
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    document.body.appendChild(o);
    return o;
  }

  function closeOverlay() {
    var o = document.getElementById('deviceActivation');
    if (o && o.parentNode) o.parentNode.removeChild(o);
  }

  function headHTML(title, sub) {
    return '<div class="dev-act__card">' +
      '<div class="dev-act__brand">' +
        '<img class="dev-act__logo" src="' + LOGO_SRC + '" alt="' + esc(COMPANY) + '" width="52" height="52" />' +
        '<div><b class="dev-act__name">' + esc(COMPANY) + '</b>' +
        '<small class="dev-act__tag">' + esc(brandName()) + ' · تفعيل النسخة المكتبية</small></div>' +
      '</div>' +
      '<h1 class="dev-act__title">' + esc(title) + '</h1>' +
      '<p class="dev-act__sub">' + sub + '</p>';
  }

  function contactHTML(waText) {
    var href = CONTACT_URL + (waText ? '?text=' + encodeURIComponent(waText) : '');
    return '<div class="dev-act__company">' +
      '<img class="dev-act__company-img" src="' + WORD_SRC + '" alt="' + esc(COMPANY) + '" />' +
      '<div class="dev-act__company-name">' + esc(COMPANY) + ' — نظام الإدارة المتكامل</div>' +
      '<a class="dev-act__wa" href="' + href + '" target="_blank" rel="noopener">' +
        (waText ? 'اطلب من المطوّر عبر واتساب: ' : 'تواصل عبر واتساب: ') +
        '<b dir="ltr">' + esc(CONTACT_TEXT) + '</b>' +
      '</a>' +
      '<div class="dev-act__company-tag">جهازك: ' + esc(platformName()) + '</div>' +
      '</div>';
  }

  function deviceBoxHTML() {
    var code = deviceCode();
    return '<div class="dev-act__dev">' +
      '<div class="dev-act__dev-label">كود هذا الجهاز</div>' +
      '<div class="dev-act__dev-row">' +
        '<code id="daDeviceId" class="dev-act__id" dir="ltr">' + esc(code) + '</code>' +
        '<button type="button" class="dev-act__copy" id="daCopyId">نسخ</button>' +
      '</div>' +
      '<p class="dev-act__note"><b>أعطي الكود ده للمطوّر</b> عشان يطلّع لك كود التفعيل المخصّص للجهاز ده. ' +
      'التفعيل بيحصل مرة واحدة بس، وبعدها التطبيق بيفتح عادي بدون إنترنت.</p>' +
      '</div>';
  }

  function render() {
    var o = overlayEl();
    var body = '';
    if (state.step === 'passcode') {
      body = headHTML('تفعيل النسخة المكتبية',
          'النسخة دي محتاجة تفعيل مرة واحدة على الجهاز ده. اكتب كلمة المرور التشغيلية ' +
          '(6 أرقام) اللي بيطلّعها المطوّر — بتتغيّر كل 5 دقائق.') +
        timerBoxHTML('daPassTimer', 'صلاحية كلمة المرور',
          'كلمة المرور مرتبطة بالوقت — العداد بيوضّح الباقي من النافذة الحالية.') +
        '<label class="dev-act__field"><span>كلمة المرور التشغيلية</span>' +
          '<div class="dev-act__pw">' +
            '<input type="password" id="daPass" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••" dir="ltr" />' +
            '<button type="button" class="dev-act__eye" id="daEye" aria-label="إظهار كلمة المرور">👁</button>' +
          '</div>' +
        '</label>' +
        '<p class="dev-act__err" id="daErr" ' + (state.err ? '' : 'hidden') + '>' + esc(state.err) + '</p>' +
        '<button type="button" class="btn btn--primary dev-act__btn" id="daNext">' + (state.busy ? 'جارٍ التحقق…' : 'متابعة') + '</button>' +
        contactHTML('عايز كلمة مرور تفعيل لتطبيق نظام الإدارة — كود جهازي: ' + deviceCode());
    } else {
      body = headHTML('كود التفعيل',
          'تمام — كلمة المرور صحيحة. ابعت «كود الجهاز» ده للمطوّر، ' +
          'وهو هيطلّع لك كود تفعيل من 6 أرقام صالح 3 دقائق للجهاز ده بس.') +
        deviceBoxHTML() +
        timerBoxHTML('daCodeTimer', 'صلاحية كود التفعيل',
          'كود التفعيل صالح 3 دقائق ومربوط بكود جهازك ده بس.') +
        '<label class="dev-act__field"><span>كود التفعيل (6 أرقام)</span>' +
          '<input type="text" id="daCode" class="dev-act__code-input" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••" dir="ltr" />' +
        '</label>' +
        '<p class="dev-act__err" id="daErr" ' + (state.err ? '' : 'hidden') + '>' + esc(state.err) + '</p>' +
        '<button type="button" class="btn btn--primary dev-act__btn" id="daGo">' + (state.busy ? 'جارٍ التفعيل…' : 'تفعيل الجهاز') + '</button>' +
        '<button type="button" class="dev-act__link" id="daBack">رجوع لكلمة المرور</button>' +
        contactHTML('كود جهازي: ' + deviceCode() + ' — عايز كود تفعيل لتطبيق نظام الإدارة');
    }
    o.innerHTML = body + '</div>';
    if (state.step === 'passcode') paintTimers();
    else paintTimer('daCodeTimer', CODE_WINDOW_MS, 'codeWin');
    wire();
    activationSettled();
  }

  function setErr(msg) {
    state.err = msg || '';
    var box = document.getElementById('daErr');
    if (box) { box.textContent = state.err; box.hidden = !state.err; }
  }

  function wire() {
    var copy = document.getElementById('daCopyId');
    if (copy) copy.addEventListener('click', function () { copyText(deviceCode()); });

    var eye = document.getElementById('daEye');
    if (eye) eye.addEventListener('click', function () {
      var inp = document.getElementById('daPass');
      if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      eye.textContent = inp.type === 'password' ? '👁' : '🙈';
    });

    var next = document.getElementById('daNext');
    if (next) next.addEventListener('click', submitPasscode);

    var pass = document.getElementById('daPass');
    if (pass) {
      pass.addEventListener('input', function () {
        pass.value = String(pass.value || '').replace(/\D/g, '').slice(0, 6);
      });
      pass.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submitPasscode(); }
      });
      try { pass.focus(); } catch (e) {}
    }

    var go = document.getElementById('daGo');
    if (go) go.addEventListener('click', submitCode);
    var code = document.getElementById('daCode');
    if (code) {
      code.addEventListener('input', function () {
        code.value = String(code.value || '').replace(/\D/g, '').slice(0, 6);
      });
      code.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submitCode(); }
      });
      try { code.focus(); } catch (e) {}
    }
    var back = document.getElementById('daBack');
    if (back) back.addEventListener('click', function () {
      state.step = 'passcode';
      state.err = '';
      render();
    });
  }

  /* ---------- التحقق (محلي بالكامل) ---------- */
  function submitPasscode() {
    if (state.busy) return;
    var inp = document.getElementById('daPass');
    var pass = String((inp && inp.value) || '').replace(/\D/g, '');
    if (pass.length !== 6) return setErr('كلمة المرور التشغيلية 6 أرقام');
    state.busy = true;
    state.err = '';
    render();

    var t = nowMs();
    Promise.all([passcodeAt(t), passcodeAt(t - PASS_WINDOW_MS)]).then(function (codes) {
      state.busy = false;
      if (same(pass, codes[0]) || same(pass, codes[1])) {
        state.step = 'code';
        state.err = '';
        render();
        return;
      }
      render();
      setErr('كلمة المرور غير صحيحة — أو انتهت مدتها (بتتغيّر كل 5 دقائق). اطلب واحدة جديدة من المطوّر.');
    }, function () {
      state.busy = false;
      render();
      setErr('تعذّر التحقق محليًا على الجهاز ده — تأكد إن ساعة الجهاز مضبوطة وحاول تاني.');
    });
  }

  function submitCode() {
    if (state.busy) return;
    var inp = document.getElementById('daCode');
    var code = String((inp && inp.value) || '').replace(/\D/g, '');
    if (code.length !== 6) return setErr('كود التفعيل 6 أرقام');
    var dev = deviceCode();
    state.busy = true;
    state.err = '';
    render();

    var t = nowMs();
    Promise.all([activationAt(dev, t), activationAt(dev, t - CODE_WINDOW_MS)]).then(function (codes) {
      if (!(same(code, codes[0]) || same(code, codes[1]))) {
        state.busy = false;
        render();
        return setErr('كود التفعيل غلط أو انتهت مدته (3 دقائق) — اطلب كودًا جديدًا للمطوّر لنفس كود الجهاز.');
      }
      return proofOf(dev).then(function (proof) {
        state.busy = false;
        state.activated = true;
        lsSet(PROOF_KEY, 'v1:' + dev + ':' + proof);
        closeOverlay();
        activationSettled();
        toastSafe('تم تفعيل النسخة ✓ — مش هيتطلب منك كود تاني');
      });
    }).catch(function () {
      state.busy = false;
      render();
      setErr('تعذّر التحقق محليًا — تأكد إن ساعة الجهاز مضبوطة وحاول تاني.');
    });
  }

  /* ---------- فحص التشغيل ---------- */
  function storedProof() {
    var raw = String(lsGet(PROOF_KEY) || '');
    var m = /^v1:(\d{6}):([0-9a-f]{64})$/.exec(raw);
    return m ? { device: m[1], proof: m[2] } : null;
  }

  function isActivated() {
    var s = storedProof();
    if (!s || s.device !== deviceCode()) return Promise.resolve(false);
    return proofOf(s.device).then(function (proof) {
      return same(proof, s.proof);
    }, function () { return false; });
  }

  function refresh() {
    state.deviceCode = deviceCode();
    if (!state.desktop) {
      /* الويب والتيليفون: مفيش شاشة تفعيل خالص. */
      state.activated = true;
      closeOverlay();
      activationSettled();
      return Promise.resolve(state);
    }
    return isActivated().then(function (ok) {
      state.activated = !!ok;
      if (ok) {
        closeOverlay();
        activationSettled();
      } else {
        if (state.step !== 'code') state.step = 'passcode';
        render();
      }
      return state;
    });
  }

  function start() {
    state.desktop = window.__NIZAM_DESKTOP__ === true;
    state.deviceCode = deviceCode();
    if (state.desktop && !(window.crypto && window.crypto.subtle)) {
      console.warn('[activation] Web Crypto غير متاح — شاشة التفعيل مش هتشتغل هنا.');
    }
    try {
      var p = refresh();
      window.__activationReady = (p && typeof p.then === 'function') ? p : Promise.resolve(state);
    } catch (e) {
      window.__activationReady = Promise.resolve(state);
    }
    try {
      setInterval(function () {
        if (!document.hidden && document.getElementById('deviceActivation')) paintTimers();
      }, 1000);
    } catch (e) {}
  }

  window.__deviceActivation = {
    refresh: refresh,
    state: state,
    deviceCode: deviceCode,
    isActivated: isActivated,
    submitPasscode: submitPasscode,
    submitCode: submitCode,
    /* أدوات مساعدة للمطوّر/الاختبارات: نفس الخوارزمية */
    local: true,
    passcodeAt: passcodeAt,
    activationAt: activationAt,
    /* إعادة تعيين التفعيل على هذا الجهاز (للمطوّر فقط) */
    reset: function () {
      lsDel(PROOF_KEY);
      state.activated = false;
      state.step = 'passcode';
      state.err = '';
      return refresh();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
