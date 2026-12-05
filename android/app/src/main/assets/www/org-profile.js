/* ============================================================
   org-profile.js — بيانات المؤسسة (اسمها، عنوانها، أرقامها، مواعيدها)
   ------------------------------------------------------------
   الفكرة: المؤسسة بتتكتب مرة واحدة في الإعدادات، وبعد كده بتتوزّع
   تلقائيًا على كل الأماكن اللي المفروض تظهر فيها:
     • واجهة التطبيق: اسم البراند في الشريط الجانبي، عنوان الصفحة،
       شاشة الترحيب، وغطاء الإقلاع.
     • رسائل واتساب: {المؤسسة} {العنوان} {هاتف} {مواعيد} {التوقيع}
       + توقيع تلقائي في آخر الرسالة (الاسم والأرقام ومواعيد العمل).
     • التقارير: رأس وتذييل تصدير Excel/PDF (التحصيل وغيره).
   التخزين محلي بالكامل في localStorage — مفيش أي إرسال لأي مكان.
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'app_org_profile';
  var FIELDS = ['name', 'tagline', 'address', 'phone', 'phone2', 'email', 'hours', 'footer'];
  var DEFAULTS = {
    name: '', tagline: '', address: '', phone: '', phone2: '',
    email: '', hours: '', footer: ''
  };

  function clean(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 160); }

  function get() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    var out = {};
    FIELDS.forEach(function (k) { out[k] = clean(raw && raw[k]); });
    return out;
  }

  function save(patch) {
    var next = get();
    var src = patch || {};
    FIELDS.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(src, k)) next[k] = clean(src[k]);
    });
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) {}
    apply();
    return next;
  }

  /* ---------- التوزيع على الواجهة ---------- */
  function apply() {
    var o = get();
    var name = o.name;
    var tagline = o.tagline || o.hours;

    try {
      var brand = document.querySelector('.brand__text strong');
      if (brand) brand.textContent = name || 'WorkFlow';
      var brandSmall = document.querySelector('.brand__text small');
      if (brandSmall) {
        if (tagline) {
          brandSmall.textContent = tagline;
          brandSmall.setAttribute('title', tagline);
        }
      }
      var brandBtn = document.querySelector('.brand');
      if (brandBtn) brandBtn.setAttribute('title', (name ? name + ' — الصفحة الرئيسية' : 'الصفحة الرئيسية'));
    } catch (e) {}

    try {
      if (name) document.title = name + ' — نظام الإدارة';
    } catch (e) {}

    try {
      var splashTag = document.querySelector('.awm-splash__tag');
      if (splashTag && name) splashTag.textContent = name + (o.tagline ? ' — ' + o.tagline : '');
    } catch (e) {}

    try {
      var bootLine = document.querySelector('#appBootCover div:nth-of-type(3)');
      if (bootLine && name) bootLine.textContent = name;
    } catch (e) {}

    try {
      var badge = document.querySelector('.amw-badge__text span');
      if (badge) {
        badge.textContent = name
          ? ('صُمّم خصيصًا لـ' + name)
          : 'WorkFlow — نظام الإدارة المتكامل';
      }
    } catch (e) {}

    try {
      var waCountry = document.getElementById('waCountry');
      if (waCountry && !waCountry.value && o.phone) {
        var d = String(o.phone).replace(/\D/g, '');
        if (d.length > 9) waCountry.value = d.slice(0, 2);
      }
    } catch (e) {}

    paintForm(o);
    paintPreview(o);

    try { window.dispatchEvent(new CustomEvent('nizam:org', { detail: o })); } catch (e) {}
    return o;
  }

  /* ---------- التوقيع والترويسة ---------- */
  function phoneList() {
    var o = get();
    var out = [];
    if (o.phone) out.push(o.phone);
    if (o.phone2 && o.phone2 !== o.phone) out.push(o.phone2);
    return out;
  }

  function signature() {
    var o = get();
    if (!o.name) return '';
    var bits = [o.name];
    var phones = phoneList();
    if (phones.length) bits.push(phones.join(' / '));
    if (o.hours) bits.push('مواعيد العمل: ' + o.hours);
    if (o.address) bits.push(o.address);
    return bits.join(' · ');
  }

  function reportLine() {
    return get().name || 'نظام الإدارة المتكامل';
  }

  /* سطور الترويسة في التقارير: الاسم، النشاط، العنوان، التواصل، المواعيد */
  function headerLines() {
    var o = get();
    var lines = [];
    if (o.name) lines.push(o.name);
    if (o.tagline) lines.push(o.tagline);
    if (o.address) lines.push(o.address);
    var contact = [];
    var phones = phoneList();
    if (phones.length) contact.push('ت: ' + phones.join(' / '));
    if (o.email) contact.push(o.email);
    if (contact.length) lines.push(contact.join(' · '));
    if (o.hours) lines.push('مواعيد العمل: ' + o.hours);
    if (o.footer) lines.push(o.footer);
    return lines;
  }

  /* ---------- نموذج الإعدادات ---------- */
  var IDS = {
    name: 'orgName', tagline: 'orgTagline', address: 'orgAddress',
    phone: 'orgPhone', phone2: 'orgPhone2', email: 'orgEmail',
    hours: 'orgHours', footer: 'orgFooter'
  };

  function fieldEl(k) { return document.getElementById(IDS[k]); }

  function paintForm(o) {
    Object.keys(IDS).forEach(function (k) {
      var el = fieldEl(k);
      if (!el || document.activeElement === el) return;
      el.value = o[k] || '';
    });
  }

  function paintPreview(o) {
    var box = document.getElementById('orgPreview');
    if (!box) return;
    if (!o.name) {
      box.textContent = 'اكتب اسم المؤسسة عشان يظهر في واجهة التطبيق ورسائل واتساب والتقارير.';
      return;
    }
    var lines = headerLines();
    box.textContent = lines.join('\n') + '\n\n— ' + (o.tagline ? o.tagline + ' · ' : '') + 'نظام الإدارة';
  }

  function collect() {
    var out = {};
    Object.keys(IDS).forEach(function (k) {
      var el = fieldEl(k);
      out[k] = el ? el.value : '';
    });
    return out;
  }

  function bind() {
    var saveBtn = document.getElementById('orgSaveBtn');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var o = save(collect());
      try {
        if (typeof window.toast === 'function') {
          window.toast(o.name ? 'تم حفظ بيانات المؤسسة ✓ — اتوزّعت على الواجهة والواتساب والتقارير' : 'تم حفظ البيانات — اكتب اسم المؤسسة عشان يظهر في كل مكان');
        }
      } catch (e) {}
    });

    var resetBtn = document.getElementById('orgResetBtn');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      var empty = {};
      FIELDS.forEach(function (k) { empty[k] = ''; });
      save(empty);
      try { if (typeof window.toast === 'function') window.toast('تم مسح بيانات المؤسسة'); } catch (e) {}
    });

    Object.keys(IDS).forEach(function (k) {
      var el = fieldEl(k);
      if (!el) return;
      el.addEventListener('input', function () { paintPreview(collect()); });
    });
  }

  window.NizamOrg = {
    get: get,
    save: save,
    apply: apply,
    signature: signature,
    reportLine: reportLine,
    headerLines: headerLines,
    key: KEY
  };

  function boot() {
    bind();
    apply();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
