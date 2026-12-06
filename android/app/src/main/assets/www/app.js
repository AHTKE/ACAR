/* ============================================================
   نظام الإدارة المتكامل — منطق الواجهة
   ============================================================ */
(function () {
  'use strict';

  /* علامة تحميل app.js — بيستخدمها مراقب الإقلاع في index.html */
  try { window.__appLoaded = true; } catch (e) {}

  var DEFAULT_PASSWORD = '2468';
  var KEY_PASSWORD = 'app_password';
  var KEY_CUSTOMERS = 'app_customers';
  var KEY_SECTION_LOCKS = 'app_section_locks_v1';

  /* كل الأقسام الرئيسية القابلة للقفل من الإعدادات (للأدمن فقط) */
  var SECTION_LOCKABLE = [
    'home', 'customers', 'add-customer', 'suppliers', 'add-supplier',
    'ledger', 'collection', 'partners', 'associations', 'stores',
    'employees', 'details', 'operations'
  ];
  /* الأقسام المقفولة افتراضيًا بكلمة المرور العامة — نفس سلوك النسخة القديمة */
  var DEFAULT_LOCKED = {
    collection: true, partners: true, associations: true, operations: true, details: true
  };

  /* أسماء الشهور تُستخدم في أول رسم للتحصيل، فلازم تتعرف قبل أي رسم. */
  var AR_MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  var SECTION_NAMES = {
    home: 'الرئيسية',
    customers: 'العملاء',
    'add-customer': 'إضافة عميل',
    suppliers: 'الموردون',
    ledger: 'الدواخل والخوارج',
    collection: 'التحصيل',
    partners: 'الشركاء',
    associations: 'جمعيات',
    settings: 'الإعدادات',
    profile: 'ملف العميل',
    'add-supplier': 'إضافة مورد',
    'supplier-profile': 'كشف حساب مورد',
    details: 'التفاصيل',
    stores: 'المخازن',
    employees: 'الموظفين',
    'partner-profile': 'بروفايل شريك',
    'member-profile': 'بروفايل عضو الجمعية',
    operations: 'العمليات'
  };

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_CUSTOMERS = [];

  /* ---------- حالة التطبيق ---------- */
  var unlocked = Object.create(null); /* الأقسام المفتوحة في هذه الجلسة */
  var pendingView = null;            /* القسم بانتظار كلمة المرور */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function getPassword() {
    try { return localStorage.getItem(KEY_PASSWORD) || DEFAULT_PASSWORD; }
    catch (e) { return DEFAULT_PASSWORD; }
  }
  function setPassword(p) {
    try { localStorage.setItem(KEY_PASSWORD, p); } catch (e) {}
  }

  /* طريقة إضافة العميل والتحصيل:
     monthly  = الجديد (الافتراضي) — تكتب المبلغ الشهري والنظام يحسب عدد الأشهر.
     duration = القديم — تكتب المدة/عدد الشهور والنظام يحسب قيمة القسط.
     الرجوع للقديم من الإعدادات يحتاج كلمة مرور التطبيق. */
  var KEY_CUSTOMER_ENTRY_MODE = 'app_customer_entry_mode';
  function getCustomerEntryMode() {
    try { return localStorage.getItem(KEY_CUSTOMER_ENTRY_MODE) === 'duration' ? 'duration' : 'monthly'; }
    catch (e) { return 'monthly'; }
  }
  function saveCustomerEntryMode(mode) {
    try { localStorage.setItem(KEY_CUSTOMER_ENTRY_MODE, mode === 'duration' ? 'duration' : 'monthly'); }
    catch (e) {}
  }

  /* أقفال الأقسام: كل قسم إما مفتوح، أو true (كلمة المرور العامة)،
     أو نص (كلمة مرور خاصة). تُحفظ محليًا، ولا تُعرض إلا للأدمن. */
  function getSectionLocks() {
    try {
      var raw = localStorage.getItem(KEY_SECTION_LOCKS);
      if (raw) {
        var data = JSON.parse(raw);
        var src = data && data.locks ? data.locks : data;
        if (src && typeof src === 'object' && !Array.isArray(src)) {
          var out = {};
          SECTION_LOCKABLE.forEach(function (id) {
            if (src[id]) out[id] = src[id] === true ? true : String(src[id]);
          });
          return out;
        }
      }
    } catch (e) {}
    var seed = {};
    Object.keys(DEFAULT_LOCKED).forEach(function (id) {
      if (DEFAULT_LOCKED[id]) seed[id] = true;
    });
    return seed;
  }

  function saveSectionLocks(locks) {
    try {
      localStorage.setItem(KEY_SECTION_LOCKS, JSON.stringify({ version: 1, locks: locks || {} }));
    } catch (e) {}
  }

  function sectionPassword(id) {
    var v = getSectionLocks()[id];
    if (v === true) return getPassword();
    return (typeof v === 'string' && v) ? v : '';
  }

  function isSectionLocked(id) {
    return !!getSectionLocks()[id];
  }

  function lockedSectionCount() {
    var locks = getSectionLocks();
    return SECTION_LOCKABLE.filter(function (id) { return !!locks[id]; }).length;
  }

  function isAdminUi() {
    try {
      if (window.APP_TRUSTED_RUNTIME === true) return true;
      if (document.documentElement.getAttribute('data-viewer-mode') === '1') return false;
      var role = localStorage.getItem('app_user_role');
      if (role === 'viewer') return false;
      if (role === 'admin') return true;
    } catch (e) {}
    return true; /* مالك محلي غير مربوط */
  }
  /* قراءة قائمة سليمة من التخزين:
     - لو المحتوى مش مصفوفة نرجع الافتراضي بدل ما يقع الرسم كله
     - ولو فيه عناصر مش كائنات نتجاهلها، عشان أي عنصر تالف
       ما يوقّع الشاشة ويسيبها فاضية. */
  /* تنفيذ آمن لأي استدعاء رسم أثناء تحميل السكربت:
     لو أي رسم فشل برمجياً يتسجّل الخطأ بدل ما يقطع بقية السكربت
     (قطع السكربت كان بيمنع الإقلاع فتظهر الشاشة فاضية). */
  function safeRun(run, label) {
    try { run(); } catch (e) {
      try { console.error('فشل «' + label + '»: ' + (e && e.stack ? e.stack : (e && e.message ? e.message : e))); } catch (e2) {}
    }
  }

  function safeList(v, fallback) {
    if (!Array.isArray(v)) return JSON.parse(JSON.stringify(fallback));
    var out = [];
    for (var i = 0; i < v.length; i++) if (v[i] && typeof v[i] === 'object') out.push(v[i]);
    return out;
  }

  /* تطبيع حقول مصفوفة العميل: لو التخزين اتخزن فيه نص بدل مصفوفة
     نرجّعه مصفوفة فاضية بدل ما يقطع الرسم كله */
  function normClient(c) {
    if (c && typeof c === 'object') {
      if (c.payments != null && !Array.isArray(c.payments)) c.payments = [];
      if (c.sends != null && !Array.isArray(c.sends)) c.sends = [];
      if (c.notes != null && !Array.isArray(c.notes)) c.notes = [];
    }
    return c;
  }

  function getCustomers() {
    try {
      var raw = localStorage.getItem(KEY_CUSTOMERS);
      if (raw) return safeList(JSON.parse(raw), DEFAULT_CUSTOMERS).map(normClient);
    } catch (e) {}
    return DEFAULT_CUSTOMERS.slice().map(normClient);
  }
  function saveCustomers(list) {
    putRaw(KEY_CUSTOMERS, JSON.stringify(list));
  }

  /* حفظ مفتاح مع إظهار خطأ واضح لو التخزين مليان أو مقفول.
     قبل كده كل الأخطاء كانت بتتبلع في صمت، فالتعديل يبان اتحفظ
     وبعد إعادة التشغيل مايكونش موجود. */
  var storageWarned = false;
  function putRaw(key, raw) {
    try {
      /* حماية من فقدان آخر نسخة: لو القسم بقى فاضي (مسح آخر سجل)، بناخد
         نسخة منه في تاريخ النسخ **قبل** الكتابة، لأن الحارس بيشيل القسم
         بعد كده (مسح متعمّد). من غير كده كان آخر سجل بيتحفظ في مكان واحد
         بس ويضيع لو المسح كان بالغلط أو بفعل عطل. */
      if (isEmptyPayload(raw)) {
        try {
          if (sectionState(readRawKey(key)) === 'ok') guardHistoryPush('قبل مسح قسم ' + String(key));
        } catch (eH) {}
      }
      localStorage.setItem(key, raw);
      /* المسح المتعمّد من المستخدم معناه إن القسم ده خلص فعلاً —
         نشيله من الحارس عشان ما يرجعش لوحده في التشغيل الجاي. */
      try { if (isEmptyPayload(raw)) guardForget(key); } catch (eG) {}
      /* كل تعديل بيجدّد النسخة الداخلية (IndexedDB) بشكل مؤجّل */
      try { mirrorSchedule(); } catch (eM) {}
      return true;
    }
    catch (e) {
      if (!storageWarned) {
        storageWarned = true;
        try {
          toast('⚠ التخزين على الجهاز مليان — آخر تعديل ما اتحفظش. بياناتك القديمة موجودة زي ما هي: امسح سجل العمليات أو نزّل نسخة على جهازك.', true);
        } catch (e2) {}
        try { console.error('فشل حفظ «' + key + '»: ' + (e && e.message ? e.message : e)); } catch (e3) {}
      }
      return false;
    }
  }

  /* مكتوب آمن للوحدات التانية (الموظفون/كتالوج المخازن): نفس الحماية
     والتحديث التلقائي للنسخة الداخلية، بدل setItem صامت يفشل بدون علم. */
  try { window.__nizamPutRaw = putRaw; } catch (ePutRaw) {}

  /* ---------- الموظفون ---------- */
  var KEY_EMPLOYEES = 'app_employees';
  function getEmployees() {
    try {
      var raw = localStorage.getItem(KEY_EMPLOYEES);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return safeList(arr, []).map(function (e) {
          if (!Array.isArray(e.transactions)) e.transactions = [];
          return e;
        });
      }
    } catch (e) {}
    return [];
  }

  /* ---------- محرك التحصيل الشهري (monthly.js) ---------- */
  var MC = (typeof createMonthlyCollection === 'function') ? createMonthlyCollection({
    getCustomers: getCustomers,
    derive: derive,
    money: money,
    esc: esc,
    formatDate: formatDate,
    monthLabel: monthLabel,
    pad: pad
  }) : null;
  var monthlyPlan = MC ? MC.monthlyPlan : function () {
    return {
      active: false, day: 0, monthly: 0, count: 0, startKey: '', months: [],
      overdueMonths: [], prevUnpaid: [], current: null, requiredNow: 0,
      overdueAmount: 0, settled: false, isLate: false, hasPrev: false, status: 'none'
    };
  };
  var planPill = MC ? MC.planPill : function () { return ''; };
  var planDetailHTML = MC ? MC.planDetailHTML : function () { return ''; };
  var getDefaultDueDay = MC ? MC.getDefaultDueDay : function () { return 0; };
  var saveDefaultDueDay = MC ? MC.saveDefaultDueDay : function () {};
  var customerDueDay = MC ? MC.customerDueDay : function () { return 0; };
  var monthKeyFromISO = MC ? MC.monthKeyFromISO : function () { return ''; };
  var monthKeyOf = MC ? MC.monthKeyOf : function (y, m) { return y + '-' + pad(m + 1); };
  var paymentMonthKey = (MC && MC.paymentMonthKey) ? MC.paymentMonthKey : function (p) {
    var k = String((p && p.month) || '').slice(0, 7);
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(k) ? k : '';
  };

  /* الشهر الافتراضي في نموذج التحصيل = الشهر الحالي (لو داخل خطة العميل)،
     وإلا «تلقائي» زي الأول. المستخدم يقدر يغيّره لأي شهر تاني. */
  function defaultCollectMonthKey(c, plan) {
    var key = currentMonthKey();
    var months = (plan || monthlyPlan(c)).months || [];
    for (var i = 0; i < months.length; i++) {
      if (months[i].key === key) return key;
    }
    return '';
  }

  /* خيارات الشهر في نموذج التحصيل: المستخدم هو اللي يحدّد الشهر المدفوع */
  function collectMonthOptionsHTML(c, selected) {
    var plan = monthlyPlan(c);
    var pick = selected || defaultCollectMonthKey(c, plan);
    var out = '<option value="">تلقائي — أقدم شهر ناقص</option>';
    if (plan && plan.active) {
      plan.months.forEach(function (m) {
        var tag = m.state === 'paid' ? 'مدفوع ✓'
          : m.remaining > 0 ? 'متبقي ' + money(m.remaining) : '';
        if (m.key === currentMonthKey()) tag = tag ? 'الشهر الحالي · ' + tag : 'الشهر الحالي';
        out += '<option value="' + esc(m.key) + '"' + (pick === m.key ? ' selected' : '') + '>' +
          esc(monthLabel(m.key) + (tag ? ' — ' + tag : '')) + '</option>';
      });
    }
    return out;
  }

  /* ---------- التنقل ---------- */
  function showView(id) {
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + id); });
    var content = $('#content');
    if (content) content.scrollTop = 0;
    var status = $('#statusSection');
    if (status) status.textContent = SECTION_NAMES[id] || '';
    document.title = (SECTION_NAMES[id] ? SECTION_NAMES[id] + ' — ' : '') + 'WorkFlow';
    try { syncSidebar(id); } catch (eNav) {}
    /* كل عملية رسم مُغلّفة بـ try: لو قسم واحد فشل لأي سبب (بيانات تالفة مثلاً)
       باقي الأقسام بتتعرض عادي وبيظهر تنبيه بدل الشاشة الفاضية. */
    var renderFailed = [];
    function step(run, label) {
      try { run(); } catch (e) {
        renderFailed.push(label);
        try { console.error('فشل رسم «' + label + '»: ' + (e && e.stack ? e.stack : (e && e.message ? e.message : e))); } catch (e2) {}
      }
    }
    if (id === 'customers') step(function () { renderCustomers(); }, 'العملاء');
    if (id === 'home') step(function () { renderHomeStats(); }, 'الرئيسية');
    if (id === 'collection') step(function () { renderCollection(colFilter()); renderCollectionSummary(); }, 'التحصيل');
    if (id === 'collection') step(function () { renderWaPanel(); }, 'رسائل واتساب');
    if (id === 'ledger') step(function () { renderLedger(); renderLedgerSummary(); fillPartyLists(); }, 'الدواخل والخوارج');
    if (id === 'stores') step(function () { renderStoreChips(); renderStores(); fillStoreSuggests(); if (window.WarehouseCatalog) window.WarehouseCatalog.render(); }, 'المخازن');
    if (id === 'employees') step(function () { if (window.EmployeesUI) window.EmployeesUI.render(); }, 'الموظفين');
    if (id === 'partners') step(function () { renderPartners(); }, 'الشركاء');
    if (id === 'associations') step(function () { renderAssociations(); }, 'الجمعيات');
    if (id === 'details') step(function () { renderDetails(); }, 'التفاصيل');
    if (id === 'partner-profile') step(function () { renderPartnerProfile(); }, 'ملف الشريك');
    if (id === 'member-profile') step(function () { renderMemberProfile(); }, 'ملف العضو');
    if (id === 'operations') step(function () { renderOperations(); }, 'العمليات');
    if (id === 'settings') step(function () { renderDataSafety(); }, 'سلامة البيانات');
    if (id === 'settings') step(function () { renderImportPanel(); }, 'استبدال البيانات من ملف');
    if (id === 'settings') step(function () { renderSectionLocks(); }, 'أقفال الأقسام');
    if (id === 'supplier-profile') step(function () { fillPartyLists(); }, 'قوائم الأطراف');
    if (id === 'settings') step(function () { renderExportGrid(); refreshDriveStatus(); loadSyncFolder(); renderNetworkToggle(); renderLocalBackup(); }, 'الإعدادات');
    if (id === 'suppliers') step(function () {
      if (typeof renderSuppliers === 'function') renderSuppliers($('#supplierSearch') ? $('#supplierSearch').value : '');
    }, 'الموردين');
    if (id === 'profile') step(function () {
      if (typeof renderProfile === 'function') renderProfile();
      if (typeof renderProfileLinks === 'function') renderProfileLinks();
    }, 'ملف العميل');
    if (id === 'add-customer') step(function () {
      if (typeof prepareCustomerView === 'function') prepareCustomerView();
      if (typeof hideAlert === 'function') hideAlert();
    }, 'إضافة عميل');
    if (id === 'add-supplier') step(function () {
      if (typeof prepareSupplierView === 'function') prepareSupplierView();
    }, 'إضافة مورد');
    if (id === 'supplier-profile') step(function () {
      if (typeof renderSupplierProfile === 'function') renderSupplierProfile();
    }, 'ملف المورد');
    if (renderFailed.length) {
      toast('تعذّر عرض جزء من «' + (SECTION_NAMES[id] || id) + '»: ' + renderFailed.join('، ') +
        ' — باقي الأقسام شغالة، أعد فتح القسم.', true);
    }
  }

  function navigate(id) {
    if (isSectionLocked(id) && !unlocked[id]) { openPasswordModal(id); return; }
    showView(id);
  }

  /* ---------- نافذة كلمة المرور ---------- */
  var modal = $('#pwdModal');
  var dots = $$('#pwdDots i');
  var dotsBox = $('#pwdDots');
  var errorEl = $('#pwdError');
  var buffer = '';

  /* طول كلمة مرور القسم الحالي: 4 أرقام للخاصة، أو طول كلمة المرور العامة
     إن كانت أطول. ده يمنع قفل المستخدم خارج الأقسام لو غيّر كلمة المرور العامة. */
  function passwordLength() {
    var target = pendingView ? String(sectionPassword(pendingView)) : '';
    return Math.max(4, Math.min(8, target.length || 4));
  }

  function renderDots() {
    var need = passwordLength();
    if (dotsBox) {
      while (dots.length < need) {
        var extra = document.createElement('i');
        dotsBox.appendChild(extra);
        dots.push(extra);
      }
    }
    dots.forEach(function (d, i) {
      d.hidden = i >= need;
      d.classList.toggle('on', i < buffer.length);
    });
  }

  function openPasswordModal(view) {
    pendingView = view;
    buffer = '';
    renderDots();
    errorEl.hidden = true;
    $('#pwdSub').textContent = 'أدخل كلمة المرور لفتح «' + (SECTION_NAMES[view] || view) + '»';
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closePasswordModal(force) {
    /* قفل الرئيسية لا يُغلق بالخطأ قبل إدخال كلمة المرور، وإلا تظهر محتوياتها خلف النافذة. */
    if (!force && pendingView === 'home' && !unlocked.home) {
      toast('الرئيسية مقفولة — أدخل كلمة المرور لفتحها', true);
      return;
    }
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    pendingView = null;
    buffer = '';
    renderDots();
  }

  function shake() {
    var box = $('.modal__box', modal);
    box.classList.remove('shake');
    void box.offsetWidth;
    box.classList.add('shake');
  }

  function checkPassword() {
    if (buffer.length < 4) return;
    if (buffer === sectionPassword(pendingView)) {
      var target = pendingView;
      unlocked[target] = true;
      closePasswordModal();
      showView(target);
      toast('تم فتح قسم «' + (SECTION_NAMES[target] || target) + '» بنجاح');
    } else {
      errorEl.hidden = false;
      shake();
      buffer = '';
      renderDots();
      errorEl.textContent = 'كلمة المرور غير صحيحة، حاول مجدداً';
    }
  }

  function pressKey(key) {
    errorEl.hidden = true;
    if (key === 'clr') { buffer = ''; renderDots(); return; }
    if (key === 'ok') { checkPassword(); return; }
    if (/^[0-9]$/.test(key) && buffer.length < passwordLength()) {
      buffer += key;
      renderDots();
      if (buffer.length === passwordLength()) setTimeout(checkPassword, 160);
    }
  }

  $('#keypad').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-key]');
    if (btn) pressKey(btn.getAttribute('data-key'));
  });

  modal.addEventListener('click', function (e) {
    if (e.target.hasAttribute('data-close')) closePasswordModal();
  });

  document.addEventListener('keydown', function (e) {
    if (modal.classList.contains('is-open')) {
      if (/^[0-9]$/.test(e.key)) { pressKey(e.key); e.preventDefault(); }
      else if (e.key === 'Backspace') { pressKey('clr'); e.preventDefault(); }
      else if (e.key === 'Enter') { pressKey('ok'); e.preventDefault(); }
      else if (e.key === 'Escape') { closePasswordModal(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      navigate('customers');
      var q = $('#customerSearch');
      if (q) setTimeout(function () { q.focus(); }, 60);
      var quick = $('#quickSearch');
      if (quick && quick.value) { q.value = quick.value; renderCustomers(); }
    }
  });

  /* ---------- القوائم ---------- */
  function fmt(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  function renderHomeStats() {
    var count = getCustomers().length;
    var suppliers = 0;
    try { suppliers = getSuppliers().length; } catch (e) {}
    var locked = lockedSectionCount();
    var a = $('#statCustomers');
    var b = $('#cardCustomers');
    if (a) a.textContent = count;
    if (b) b.textContent = count;
    var supA = $('#statSuppliers');
    if (supA) supA.textContent = suppliers;
    var lockA = $('#statLocked');
    if (lockA) lockA.textContent = locked;
    refreshLockBadges();
    try { renderOverdueBell(); } catch (eBell) {}
    try { renderHomeDashboard(); } catch (eDash) {
      try { console.error('فشل رسم لوحة التحكم: ' + (eDash && eDash.stack ? eDash.stack : eDash)); } catch (e3) {}
    }
  }

  /* ---------- جرس تنبيهات التحصيل ---------- */
  function overdueItems() {
    var out = [];
    getCustomers().forEach(function (c, i) {
      if (!c || typeof c !== 'object') return;
      var plan;
      try { plan = monthlyPlan(c); } catch (e) { return; }
      if (!plan || !plan.active || !plan.isLate) return;
      var d = derive(c);
      var months = Array.isArray(plan.overdueMonths) ? plan.overdueMonths : [];
      out.push({
        idx: i, name: c.name || 'بدون اسم', phone: c.phone || '',
        months: months.length,
        monthsText: months.map(function (m) { return monthLabel(m.key); }).join('، '),
        amount: Number(plan.requiredNow || plan.overdueAmount || 0),
        rest: Number(d.rest || 0)
      });
    });
    out.sort(function (a, b) {
      return (b.months - a.months) || (b.amount - a.amount) ||
        String(a.name).localeCompare(String(b.name), 'ar');
    });
    return out;
  }

  function renderOverdueBell() {
    var badge = $('#notifBadge');
    var list = $('#notifList');
    var count = $('#notifCount');
    if (!badge || !list) return;
    var items = overdueItems();
    badge.textContent = items.length > 99 ? '99+' : String(items.length);
    badge.hidden = items.length === 0;
    var btn = $('#notifBtn');
    if (btn) {
      var title = items.length
        ? ('تنبيهات التحصيل — ' + items.length + ' عميل متأخر')
        : 'تنبيهات التحصيل — لا يوجد متأخرون';
      btn.title = title;
      btn.setAttribute('aria-label', title);
    }
    if (count) count.textContent = items.length ? (items.length + ' عميل متأخر') : 'لا يوجد متأخرون';
    if (!items.length) {
      list.innerHTML = '<div class="notif-empty"><b>كل التحصيلات منتظمة ✓</b><span>لا يوجد عملاء متأخرون في السداد الآن.</span></div>';
      return;
    }
    list.innerHTML = items.map(function (it) {
      var monthsShort = it.monthsText || '—';
      if (monthsShort.length > 64) monthsShort = monthsShort.slice(0, 62) + '…';
      return '<button type="button" class="notif-item" data-notif-idx="' + it.idx + '">' +
        '<span class="notif-item__icon">' + esc(colInitials(it.name)) + '</span>' +
        '<span class="notif-item__main">' +
          '<b>' + esc(it.name) + '</b>' +
          '<small>' + esc(it.phone || 'بدون هاتف') + ' · متأخر ' + it.months + (it.months === 1 ? ' شهر' : ' شهور') + '</small>' +
          '<em>' + esc(monthsShort) + '</em>' +
        '</span>' +
        '<span class="notif-item__amount"><b>' + money(it.amount) + '</b><small>المطلوب الآن</small>' +
          (it.rest > it.amount ? '<i>المتبقي ' + money(it.rest) + '</i>' : '') +
        '</span>' +
      '</button>';
    }).join('');
  }

  function setNotifOpen(open) {
    var pop = $('#notifPop'), btn = $('#notifBtn');
    if (!pop) return;
    pop.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  var notifBtnEl = $('#notifBtn');
  if (notifBtnEl) notifBtnEl.addEventListener('click', function (e) {
    e.stopPropagation();
    renderOverdueBell();
    var pop = $('#notifPop');
    if (pop) setNotifOpen(pop.hidden);
  });
  var notifCloseEl = $('#notifClose');
  if (notifCloseEl) notifCloseEl.addEventListener('click', function (e) {
    e.stopPropagation();
    setNotifOpen(false);
  });
  var notifAllEl = $('#notifOpenCollection');
  if (notifAllEl) notifAllEl.addEventListener('click', function () {
    setNotifOpen(false);
    navigate('collection');
  });
  document.addEventListener('click', function (e) {
    var pop = $('#notifPop');
    if (!pop || pop.hidden) return;
    if (e.target && e.target.closest && e.target.closest('#notifPop, #notifBtn')) return;
    setNotifOpen(false);
  });
  document.addEventListener('click', function (e) {
    var it = e.target && e.target.closest ? e.target.closest('[data-notif-idx]') : null;
    if (!it) return;
    var idx = Number(it.getAttribute('data-notif-idx'));
    setNotifOpen(false);
    if (isFinite(idx) && idx > -1) openProfile(idx);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var pop = $('#notifPop');
    if (pop && !pop.hidden) { setNotifOpen(false); e.preventDefault(); }
  });
  setInterval(function () {
    try { renderOverdueBell(); } catch (e) {}
  }, 60 * 1000);

  /* تحديث علامات القفل على بطاقات الرئيسية والأقسام حسب إعدادات الأدمن */
  function refreshLockBadges() {
    $$('.card[data-go], .navlink[data-go]').forEach(function (card) {
      var id = card.getAttribute('data-go');
      var locked = isSectionLocked(id);
      var isNav = card.classList.contains('navlink');
      card.classList.toggle(isNav ? 'navlink--locked' : 'card--locked', !!locked);
      if (isNav) card.title = (SECTION_NAMES[id] || id) + (locked ? ' — يحتاج كلمة مرور' : '');
      var icon = card.querySelector('.ico--lock');
      if (icon) icon.style.display = locked ? '' : 'none';
    });
    $$('.protected-pill').forEach(function (pill) {
      var view = pill.closest ? pill.closest('.view') : null;
      var id = view && view.id ? view.id.replace(/^view-/, '') : '';
      if (id) pill.hidden = !isSectionLocked(id);
    });
  }

  /* لوحة إعدادات أقفال الأقسام — للأدمن فقط */
  function renderSectionLocks() {
    var panel = $('#sectionLocksPanel');
    var list = $('#sectionLocksList');
    if (!panel || !list) return;
    if (!isAdminUi()) { panel.hidden = true; return; }
    panel.hidden = false;
    var locks = getSectionLocks();
    list.innerHTML = SECTION_LOCKABLE.map(function (id) {
      var locked = !!locks[id];
      var custom = (typeof locks[id] === 'string' && !!locks[id]);
      var note = locked ? (custom ? 'كلمة مرور خاصة' : 'كلمة المرور العامة') : 'مفتوح بدون كلمة مرور';
      return '<div class="lock-row" data-lock-row="' + id + '">' +
        '<label class="lock-row__main"><input type="checkbox" data-lock-enabled="' + id + '"' + (locked ? ' checked' : '') + ' />' +
        '<span><b>' + escapeHtml(SECTION_NAMES[id] || id) + '</b><small>' + escapeHtml(note) + '</small></span></label>' +
        '<input class="lock-row__pass" type="password" inputmode="numeric" autocomplete="new-password" maxlength="4" data-lock-pass="' + id + '" placeholder="' + (custom ? 'اتركه فارغًا للإبقاء على الخاصة' : 'اتركه فارغًا للعامة') + '"' + (locked ? '' : ' disabled') + ' />' +
        '</div>';
    }).join('');
  }

  function saveSectionLocksFromUI() {
    if (!isAdminUi()) { toast('هذه الإعدادات للأدمن فقط', true); return; }
    var old = getSectionLocks();
    var next = {};
    var bad = '';
    $$('#sectionLocksList .lock-row').forEach(function (row) {
      var cb = row.querySelector('[data-lock-enabled]');
      var input = row.querySelector('[data-lock-pass]');
      if (!cb || !cb.checked) return;
      var id = cb.getAttribute('data-lock-enabled');
      var pass = String((input && input.value) || '').trim();
      if (pass) {
        if (!/^\d{4}$/.test(pass)) { bad = 'كلمة مرور «' + (SECTION_NAMES[id] || id) + '» لازم 4 أرقام بالضبط'; return; }
        next[id] = pass;
      } else if (old[id] === true) {
        next[id] = true;
      } else if (typeof old[id] === 'string' && old[id]) {
        next[id] = old[id];
      } else {
        bad = 'اكتب كلمة مرور للقسم «' + (SECTION_NAMES[id] || id) + '»';
      }
    });
    if (bad) { toast(bad, true); return; }
    saveSectionLocks(next);
    renderSectionLocks();
    renderHomeStats();
    toast('تم حفظ أقفال الأقسام');
  }

  /* ---------- «محتاج مراجعة»: سجلات الاستيراد الناقصة أو المسماة مؤقتًا ----------
     السجل بيتعلّم عليه وقت الاستيراد (needsReview)، ويفضل ظاهر ببادج لحد
     ما المستخدم يكمّل بياناته ويحفظها — بعدها العلامة بتتشال لوحدها. */
  var reviewFilter = { customers: false, suppliers: false, partners: false };

  function needsReviewOf(rec) {
    return !!(rec && (rec.needsReview === true || (typeof rec.needsReview === 'string' && rec.needsReview) || rec.reviewReason));
  }

  function reviewBadgeHtml(rec) {
    if (!needsReviewOf(rec)) return '';
    var why = typeof rec.needsReview === 'string' ? rec.needsReview : (rec.reviewReason || '');
    return ' <span class="badge badge--review" title="' + esc(why || 'سجل مستورد محتاج استكمال بيانات') + '">محتاج مراجعة</span>';
  }

  function reviewCount(list) {
    return (list || []).filter(needsReviewOf).length;
  }

  function syncReviewFilterUI(section, list) {
    var n = reviewCount(list);
    var num = document.querySelector('[data-review-count="' + section + '"]');
    if (num) num.textContent = String(n);
    var btn = document.querySelector('[data-review-filter="' + section + '"]');
    if (btn) {
      btn.setAttribute('aria-pressed', reviewFilter[section] ? 'true' : 'false');
      if (reviewFilter[section]) btn.classList.add('is-active');
      else btn.classList.remove('is-active');
      btn.hidden = !n && !reviewFilter[section];
    }
    return n;
  }

  function renderCustomers(filter) {
    var tbody = $('#customersTable tbody');
    if (!tbody) return;
    var all = getCustomers();
    var reviewOnly = !!reviewFilter.customers;
    var list = all.map(function (c, i) { return { c: c, i: i }; });
    if (reviewOnly) list = list.filter(function (x) { return needsReviewOf(x.c); });
    var q = (filter || '').trim();
    if (q) {
      list = list.filter(function (x) {
        var c = x.c;
        return (c.name || '').indexOf(q) > -1 ||
               (c.phone || '').indexOf(q) > -1 ||
               (c.address || '').indexOf(q) > -1;
      });
    }
    tbody.innerHTML = '';
    list.forEach(function (entry, i) {
      var c = entry.c;
      var tr = document.createElement('tr');
      tr.setAttribute('data-idx', entry.i);
      /* الرصيد الحقيقي المحسوب من الإجمالي والمقدم والتحصيل والدواخل والخوارج */
      var bal = 0;
      try { bal = derive(c).rest; } catch (e) { bal = Number(c.balance || 0); }
      tr.innerHTML =
        '<td>' + (i + 1) + '</td>' +
        '<td>' + escapeHtml(c.name) + reviewBadgeHtml(c) + '</td>' +
        '<td>' + escapeHtml(c.phone || '—') + '</td>' +
        '<td>' + escapeHtml(c.address || '—') + '</td>' +
        '<td class="amount ' + (bal > 0 ? 'neg' : bal < 0 ? 'pos' : '') + '">' + fmt(bal) +
        (bal > 0 ? ' <small style="color:var(--muted)">متبقي عليه</small>' : '') + '</td>';
      tbody.appendChild(tr);
    });
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">' +
        (reviewOnly ? 'مفيش عملاء محتاجين مراجعة — كله تمام' : 'لا توجد نتائج مطابقة') + '</td></tr>';
    }
    var reviewN = syncReviewFilterUI('customers', all);
    var countEl = $('#customersCount');
    if (countEl) countEl.textContent = list.length + ' عميل' + (reviewOnly ? ' (محتاج مراجعة)' : '');
    void reviewN;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------- الأحداث العامة ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-go]');
    if (el) {
      var goId = el.getAttribute('data-go');
      try { if (el.hasAttribute('data-relock')) delete unlocked[goId]; } catch (e2) {}
      navigate(goId);
    }
  });

  /* توهج البطاقة يتبع المؤشر */
  document.addEventListener('mousemove', function (e) {
    var card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    var r = card.getBoundingClientRect();
    card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
    card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
  });

  /* فلتر «محتاج مراجعة» في العملاء والموارّد والشركاء */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-review-filter]') : null;
    if (!btn) return;
    var sec = btn.getAttribute('data-review-filter');
    if (!reviewFilter.hasOwnProperty(sec)) return;
    reviewFilter[sec] = !reviewFilter[sec];
    if (sec === 'customers') renderCustomers(($('#customerSearch') || {}).value || '');
    else if (sec === 'suppliers') renderSuppliers(($('#supplierSearch') || {}).value || '');
    else renderPartners();
    toast(reviewFilter[sec] ? 'بيت عرض السجلات المحتاجة مراجعة بس' : 'رجع عرض كل السجلات');
  });

  /* بحث العملاء */
  var customerSearch = $('#customerSearch');
  if (customerSearch) customerSearch.addEventListener('input', function () { renderCustomers(this.value); });

  var quickSearch = $('#quickSearch');
  if (quickSearch) {
    quickSearch.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        navigate('customers');
        var q = $('#customerSearch');
        if (q) { q.value = this.value; renderCustomers(this.value); }
      }
    });
  }

  /* ---------- إضافة عميل ---------- */
  var editingCustomerIdx = -1;   /* >= 0 يعني النموذج في وضع التعديل */

  var REQUIRED_FIELDS = [
    { key: 'name', label: 'اسم العميل' },
    { key: 'phone', label: 'رقم التلفون' },
    { key: 'phone2', label: 'رقم الاحتياطي' },
    { key: 'nationalId', label: 'الرقم القومي' },
    { key: 'address', label: 'العنوان' },
    { key: 'paidByUs', label: 'المبلغ المدفوع منا نحن للعميل', num: true },
    { key: 'total', label: 'المبلغ الإجمالي قبل خصم المقدم', num: true },
    { key: 'down', label: 'المبلغ المدفوع من العميل (المقدم)', num: true },
    { key: 'durationValue', wrap: 'duration', label: 'مدة السداد (كم شهر أو سنة)', num: true },
    { key: 'status', label: 'حالة العميل: مستلم أم جاري العمل' },
    { key: 'startYear', label: 'سنة البدء' }
  ];

  var form = $('#customerForm');
  var notes = [];

  /* ---------- الحقول المخصّصة: بيانات إضافية يضيفها المستخدم بنفسه ---------- */
  var KEY_CUSTOM_FIELDS = 'app_custom_fields';
  var CUSTOM_SECTIONS = {
    customers: { box: 'customerCustomFields', nameInput: 'cfName', reqName: 'cfRequired', addBtn: 'cfAddBtn', empty: 'customerCustomEmpty', label: 'بيانات العميل' },
    ledger:    { box: 'ledgerCustomFields',  nameInput: 'lfName', reqName: 'lfRequired', addBtn: 'lfAddBtn', empty: 'ledgerCustomEmpty', label: 'حركات الدواخل والخوارج' }
  };

  function getAllCustomFields() {
    try {
      var raw = localStorage.getItem(KEY_CUSTOM_FIELDS);
      if (raw) {
        var o = JSON.parse(raw) || {};
        return { customers: o.customers || [], ledger: o.ledger || [] };
      }
    } catch (e) {}
    return { customers: [], ledger: [] };
  }
  function getCustomFields(section) { return getAllCustomFields()[section] || []; }
  function saveAllCustomFields(all) { putRaw(KEY_CUSTOM_FIELDS, JSON.stringify(all)); }

  function findCustomInput(scope, name) {
    if (!scope) return null;
    var els = scope.querySelectorAll('[data-cf-input]');
    for (var i = 0; i < els.length; i++) if (els[i].getAttribute('data-cf-input') === name) return els[i];
    return null;
  }
  function collectCustomValues(section, scope) {
    var out = {};
    if (!scope) return out;
    Array.prototype.forEach.call(scope.querySelectorAll('[data-cf-input]'), function (el) {
      out[el.getAttribute('data-cf-input')] = String(el.value || '').trim();
    });
    return out;
  }
  function fillCustomValues(section, values, scope) {
    if (!scope) return;
    Array.prototype.forEach.call(scope.querySelectorAll('[data-cf-input]'), function (el) {
      var n = el.getAttribute('data-cf-input');
      el.value = (values && values[n] != null) ? String(values[n]) : '';
    });
  }
  function missingCustom(section, scope) {
    var out = [];
    getCustomFields(section).forEach(function (cf) {
      if (!cf.required) return;
      var el = findCustomInput(scope, cf.name);
      if (!el || !String(el.value || '').trim()) {
        out.push({ key: 'cf:' + section + ':' + cf.name, label: 'الحقل المخصّص «' + cf.name + '» إجباري' });
      }
    });
    return out;
  }

  function renderCustomFields(section, values) {
    var cfg = CUSTOM_SECTIONS[section];
    if (!cfg) return;
    var box = document.getElementById(cfg.box);
    var empty = document.getElementById(cfg.empty);
    var list = getCustomFields(section);
    if (box) {
      var inputs = list.map(function (cf) {
        var v = values && values[cf.name] != null ? String(values[cf.name]) : '';
        return '<label class="field cf-input" data-field="cf:' + section + ':' + esc(cf.name) + '">' +
          '<span>' + esc(cf.name) + (cf.required ? ' <i>* إجباري</i>' : '') + '</span>' +
          '<input type="text" data-cf-input="' + esc(cf.name) + '" placeholder="اكتب ' + esc(cf.name) + '…" value="' + esc(v) + '" />' +
          '</label>';
      }).join('');
      var chips = list.length
        ? '<div class="cf-chips" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%;margin-top:6px">' +
          '<small style="color:#8b98ab">الحقول المعرّفة:</small>' +
          list.map(function (cf) {
            return '<span class="cf-chip">' + esc(cf.name) + (cf.required ? ' <i>إجباري</i>' : '') +
              '<button type="button" data-cf-del="' + esc(cf.name) + '" title="حذف الحقل">&times;</button></span>';
          }).join('') + '</div>'
        : '';
      box.innerHTML = inputs + chips;
    }
    if (empty) empty.hidden = list.length > 0;
  }

  function customInfoHtml(c) {
    var list = getCustomFields('customers');
    if (!list.length) return '';
    var vals = (c && c.custom) || {};
    return list.map(function (cf) {
      return infoItem(cf.name, vals[cf.name]);
    }).join('');
  }
  function customChipsHtml(t) {
    var list = getCustomFields('ledger');
    var vals = (t && t.custom) || {};
    var out = '';
    list.forEach(function (cf) {
      var v = vals[cf.name];
      if (v == null || v === '') return;
      out += ' <span class="party-chip">' + esc(cf.name) + ': ' + esc(v) + '</span>';
    });
    return out;
  }

  Object.keys(CUSTOM_SECTIONS).forEach(function (section) {
    var cfg = CUSTOM_SECTIONS[section];
    renderCustomFields(section, null);

    var addBtn = document.getElementById(cfg.addBtn);
    if (addBtn) addBtn.addEventListener('click', function () {
      var nameEl = document.getElementById(cfg.nameInput);
      var name = nameEl ? String(nameEl.value || '').trim() : '';
      if (!name) { toast('اكتب اسم الحقل أولاً', true); if (nameEl && nameEl.focus) nameEl.focus(); return; }
      if (name.length > 40) { toast('اسم الحقل طويل — 40 حرف كحد أقصى', true); return; }
      var all = getAllCustomFields();
      var arr = all[section] || [];
      if (arr.some(function (cf) { return cf.name === name; })) { toast('الحقل «' + name + '» موجود بالفعل', true); return; }
      var required = false;
      Array.prototype.forEach.call(document.getElementsByName(cfg.reqName), function (r) {
        if (r.checked) required = r.value === '1';
      });
      arr.push({ name: name, required: required });
      all[section] = arr;
      saveAllCustomFields(all);
      if (nameEl) nameEl.value = '';
      renderCustomFields(section, null);
      toast('اتضاف حقل «' + name + '» (' + (required ? 'إجباري' : 'اختياري') + ') إلى ' + cfg.label + ' ✓');
    });

    var box = document.getElementById(cfg.box);
    if (box) box.addEventListener('click', function (e) {
      var del = e.target && e.target.closest ? e.target.closest('[data-cf-del]') : null;
      if (!del) return;
      var nm = del.getAttribute('data-cf-del');
      var all = getAllCustomFields();
      all[section] = (all[section] || []).filter(function (cf) { return cf.name !== nm; });
      saveAllCustomFields(all);
      renderCustomFields(section, null);
      toast('اتحذف تعريف الحقل «' + nm + '» — القيم المسجلة موجودة في البيانات القديمة');
    });

    var nameEl = document.getElementById(cfg.nameInput);
    if (nameEl) nameEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (addBtn) addBtn.click(); }
    });
  });
  var form = $('#customerForm');
  var notes = [];

  function money(v) {
    v = Number(v || 0);
    if (!isFinite(v)) v = 0;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  /* تقسيم الباقي على مبلغ شهري ثابت: عدد الأشهر = الباقي ÷ المبلغ الشهري (تقريب
     لأعلى)، وآخر شهر يحمل الباقي فقط (أقل من المبلغ الشهري أو مساوٍ له). */
  function monthlySplit(rest, monthlyAmount) {
    var value = Math.max(Number(rest) || 0, 0);
    var amount = Math.max(Number(monthlyAmount) || 0, 0);
    if (!(value > 0) || !(amount > 0)) return { count: 0, monthly: 0, last: 0 };
    var count = Math.max(1, Math.ceil((value - 0.005) / amount));
    var last = Math.max(value - (count - 1) * amount, 0);
    return { count: count, monthly: amount, last: last };
  }

  /* نص «قيمة القسط»: المبلغ الشهري لو العميل محدد له مبلغ، وإلا القسط القديم. */
  function customerInstallmentText(c, d) {
    d = d || derive(c);
    var m = Number((c && c.monthlyAmount) || 0);
    if (m > 0) return money(m) + ' / شهر';
    return (d && d.n > 0 && d.unit) ? money(d.rest / d.n) + ' / ' + d.unit : '';
  }

  /* --- الملاحظات المتعددة --- */
  function renderNotes() {
    var ul = $('#notesList');
    var empty = $('#notesEmpty');
    if (!ul) return;
    ul.innerHTML = '';
    notes.forEach(function (t, i) {
      var li = document.createElement('li');
      li.innerHTML = '<span>' + escapeHtml(t) + '</span><button type="button" data-rm="' + i + '" title="حذف الملاحظة">&times;</button>';
      ul.appendChild(li);
    });
    if (empty) empty.hidden = notes.length > 0;
  }

  function addNote() {
    var input = $('#noteInput');
    if (!input) return;
    var v = input.value.trim();
    if (!v) return;
    notes.push(v);
    input.value = '';
    renderNotes();
    input.focus();
  }

  var addNoteBtn = $('#addNoteBtn');
  if (addNoteBtn) addNoteBtn.addEventListener('click', addNote);
  var noteInput = $('#noteInput');
  if (noteInput) noteInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); addNote(); }
  });
  var notesList = $('#notesList');
  if (notesList) notesList.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-rm]');
    if (!b) return;
    notes.splice(Number(b.getAttribute('data-rm')), 1);
    renderNotes();
  });

  /* --- سنوات البدء والانتهاء --- */
  function fillYears() {
    if (!form) return;
    var s = form.elements.startYear, e = form.elements.endYear;
    if (!s || !e) return;
    var now = new Date().getFullYear();
    for (var y = now - 10; y <= now + 20; y++) {
      var o1 = document.createElement('option'); o1.value = y; o1.textContent = y; s.appendChild(o1);
      var o2 = document.createElement('option'); o2.value = y; o2.textContent = y; e.appendChild(o2);
    }
    var un = document.createElement('option'); un.value = ''; un.textContent = 'لم يكتمل بعد'; e.appendChild(un);
  }

  /* --- الحساب التلقائي للمبالغ --- */
  function recalc() {
    if (!form) return;
    var f = form.elements;
    var total = parseFloat(f.total.value) || 0;
    var down = parseFloat(f.down.value) || 0;
    var later = parseFloat(f.later.value) || 0;
    var due = Math.max(total - down, 0);
    var rest = Math.max(due - later, 0);
    f.due.value = money(due);
    f.rest.value = money(rest);

    /* النظام الجديد (الافتراضي): من المبلغ الشهري → عدد الأشهر وآخر شهر */
    if (getCustomerEntryMode() === 'monthly') {
      var split = monthlySplit(rest, f.monthlyAmount ? f.monthlyAmount.value : 0);
      if (f.monthlyShow) f.monthlyShow.value = split.count ? money(split.monthly) : '—';
      if (f.monthsCount) f.monthsCount.value = split.count ? String(split.count) : '—';
      if (f.lastMonthAmount) f.lastMonthAmount.value = split.count ? money(split.last) : '—';
      var hint = $('#monthlyEntryHint');
      if (hint) {
        hint.hidden = !(rest > 0);
        hint.textContent = !(rest > 0)
          ? ''
          : split.count
            ? ('التقسيم: ' + money(rest) + ' ÷ ' + money(split.monthly) + ' = ' + split.count +
              ' شهر — آخر شهر ' + money(split.last) +
              (split.last < split.monthly ? ' (أقل من المبلغ الشهري)' : '') + '.')
            : 'اكتب المبلغ الشهري، والنظام يحسب عدد الأشهر وقيمة آخر شهر تلقائياً.';
      }
      if (split.count && f.durationValue && f.durationUnit) {
        f.durationValue.value = String(split.count);
        f.durationUnit.value = 'شهر';
        f.installment.value = money(split.monthly) + ' / شهر';
      } else if (rest <= 0) {
        f.installment.value = '—';
      } else {
        f.installment.value = 'اكتب المبلغ الشهري';
      }
      return;
    }

    var n = parseFloat(f.durationValue.value) || 0;
    var unit = f.durationUnit.value;
    if (rest <= 0) f.installment.value = '—';
    else if (n > 0 && unit !== 'دفعة واحدة') f.installment.value = money(rest / n) + ' / ' + unit;
    else f.installment.value = 'دفعة واحدة';
  }

  /* إظهار/إخفاء أجزاء النموذج حسب النظام المختار في الإعدادات */
  function applyCustomerEntryModeUI() {
    var mode = getCustomerEntryMode();
    var monthlyRow = $('#monthlyEntryRow');
    var monthlyCalc = $('#monthlyEntryCalc');
    var durRow = $('#durationEntryRow');
    if (monthlyRow) monthlyRow.hidden = mode !== 'monthly';
    if (monthlyCalc) monthlyCalc.hidden = mode !== 'monthly';
    if (durRow) durRow.hidden = mode === 'monthly';
    var label = $('#installmentLabel');
    if (label) label.textContent = mode === 'monthly' ? 'المبلغ الشهري' : 'قيمة القسط';
    var hint = $('#monthlyEntryHint');
    if (hint && mode !== 'monthly') hint.hidden = true;
    recalc();
  }

  function clearMarks() {
    Array.prototype.forEach.call(document.querySelectorAll('.field.is-missing'), function (el) {
      el.classList.remove('is-missing');
    });
  }
  function hideAlert() {
    var a = $('#formAlert');
    if (a) a.hidden = true;
    clearMarks();
  }

  function collectMissing() {
    var out = [];
    if (!form) return out;
    var f = form.elements;
    /* في وضع التعديل السجل موجود بالفعل: نطلب الاسم فقط ونسمح بتعديل أي حقل
       (بعض العملاء القدامى ناقصهم حقول مش إلزامية أصلاً). */
    var required = editingCustomerIdx >= 0
      ? REQUIRED_FIELDS.filter(function (fld) { return fld.key === 'name'; })
      : REQUIRED_FIELDS;
    if (getCustomerEntryMode() === 'monthly') {
      /* في النظام الجديد الإلزامي هو المبلغ الشهري بدل مدة السداد */
      required = required.map(function (fld) {
        return fld.key === 'durationValue'
          ? { key: 'monthly', el: 'monthlyAmount', label: 'المبلغ الشهري الذي سيدفعه العميل', num: true }
          : fld;
      });
    }
    required.forEach(function (fld) {
      var el = f[fld.el || fld.key];
      var val = el ? String(el.value == null ? '' : el.value).trim() : '';
      var bad = fld.num ? !(parseFloat(val) > 0) : !val;
      if (bad) out.push({ key: fld.wrap || fld.key, label: fld.label });
    });
    var total = parseFloat(f.total.value) || 0;
    var down = parseFloat(f.down.value) || 0;
    if (total > 0 && down > total) {
      out.push({ key: 'down', label: 'المبلغ المدفوع (المقدم) لا يمكن أن يتجاوز المبلغ الإجمالي' });
    }
    missingCustom('customers', form).forEach(function (m) { out.push(m); });
    return out;
  }

  function showMissing(list) {
    var a = $('#formAlert');
    var ul = $('#missingList');
    if (!a || !ul) return;
    clearMarks();
    ul.innerHTML = '';
    list.forEach(function (m) {
      var li = document.createElement('li');
      li.textContent = '• ' + m.label;
      ul.appendChild(li);
      var w = document.querySelector('[data-field="' + m.key + '"]');
      if (w) w.classList.add('is-missing');
    });
    a.hidden = false;
    if (a.scrollIntoView) a.scrollIntoView({ block: 'center' });
  }

  function saveCustomer(skipped) {
    var f = form.elements;
    var total = parseFloat(f.total.value) || 0;
    var down = parseFloat(f.down.value) || 0;
    var later = parseFloat(f.later.value) || 0;
    var due = Math.max(total - down, 0);
    var rest = Math.max(due - later, 0);
    var entryMode = getCustomerEntryMode();
    var splitEntry = entryMode === 'monthly'
      ? monthlySplit(rest, f.monthlyAmount ? f.monthlyAmount.value : 0)
      : { count: 0, monthly: 0, last: 0 };
    var list = getCustomers();
    var dueDayNum = f.dueDay ? parseInt(f.dueDay.value, 10) : 0;
    var dueDay = (dueDayNum >= 1 && dueDayNum <= 31) ? dueDayNum : 0;
    var startDateVal = String(f.startDate.value || '');
    var nowDate = new Date();
    var scheduleStart = monthKeyFromISO(startDateVal) || monthKeyOf(nowDate.getFullYear(), nowDate.getMonth());
    if (editingCustomerIdx >= 0 && list[editingCustomerIdx] && list[editingCustomerIdx].scheduleStart) {
      scheduleStart = list[editingCustomerIdx].scheduleStart;
    }
    var entry = {
      name: String(f.name.value || '').trim(),
      phone: String(f.phone.value || '').trim(),
      phone2: String(f.phone2.value || '').trim(),
      nationalId: String(f.nationalId.value || '').trim(),
      address: String(f.address.value || '').trim(),
      notes: notes.slice(),
      total: total,
      down: down,
      later: later,
      due: due,
      rest: rest,
      duration: (String(f.durationValue.value || '').trim() + ' ' + String(f.durationUnit.value || '')).trim(),
      dueDay: dueDay,
      scheduleStart: scheduleStart,
      status: String(f.status.value || ''),
      startYear: String(f.startYear.value || ''),
      endYear: String(f.endYear.value || ''),
      startDate: startDateVal,
      endDate: String(f.endDate.value || ''),
      paidByUs: parseFloat(f.paidByUs.value) || 0,
      balance: rest,
      custom: collectCustomValues('customers', form)
    };

    /* النظام الجديد: نحفظ المبلغ الشهري وعدد الأشهر اللي اتحسب منه.
       لو مفيش مبلغ شهري (تعديل عميل قديم) منكتبش الحقل عشان يفضل زي ما هو. */
    if (entryMode === 'monthly' && splitEntry.count) {
      entry.monthlyAmount = splitEntry.monthly;
      entry.duration = splitEntry.count + ' شهر';
    }

    /* وضع التعديل: نستبدل السجل في مكانه ونحافظ على الدفعات والمرسل */
    if (editingCustomerIdx >= 0 && list[editingCustomerIdx]) {
      var old = list[editingCustomerIdx];
      entry.payments = old.payments || [];
      entry.sends = old.sends || [];
      var paidPays = 0;
      entry.payments.forEach(function (p) { paidPays += Number(p.amount || 0); });
      entry.rest = Math.max(due - later - paidPays, 0);
      entry.balance = entry.rest;
      /* نحافظ على أي بيانات مش موجودة في النموذج (المصنعية، حركات المخازن،
         الحقول الإضافية…) بدل ما تتمسح مع كل تعديل. */
      var merged = {};
      Object.keys(old).forEach(function (k) { merged[k] = old[k]; });
      Object.keys(entry).forEach(function (k) { merged[k] = entry[k]; });
      entry = merged;
      list[editingCustomerIdx] = entry;
      var backIdx = editingCustomerIdx;
      editingCustomerIdx = -1;
      saveCustomers(list);
      form.reset();
      notes = [];
      renderNotes();
      fillCustomValues('customers', {}, form);
      hideAlert();
      recalc();
      renderHomeStats();
      setCustomerFormMode(false);
      currentIdx = backIdx;
      showView('profile');
      toast('تم حفظ تعديلات العميل ✓');
      return;
    }

    list.unshift(entry);
    saveCustomers(list);
    form.reset();
    notes = [];
    renderNotes();
    fillCustomValues('customers', {}, form);
    hideAlert();
    recalc();
    renderHomeStats();
    showView('customers');
    toast(skipped ? 'تم حفظ العميل مع تخطّي الحقول الناقصة' : 'تمت إضافة العميل بنجاح');
  }

  function setCustomerFormMode(isEdit) {
    var view = $('#view-add-customer');
    if (!view || !form) return;
    var h2 = view.querySelector('h2');
    var sub = view.querySelector('.page-head__title p');
    var submit = form.querySelector('button[type="submit"]');
    if (h2) h2.textContent = isEdit ? 'تعديل عميل' : 'إضافة عميل';
    if (sub) sub.textContent = isEdit
      ? 'عدّل البيانات ثم اضغط «حفظ التعديلات»'
      : 'أدخل بيانات العميل — الحقول المعلّمة بـ * إلزامية';
    if (submit) {
      submit.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> ' +
        (isEdit ? 'حفظ التعديلات' : 'حفظ العميل');
    }
  }

  /* تجهيز شاشة الإضافة/التعديل عند فتحها */
  function prepareCustomerView() {
    if (editingCustomerIdx >= 0) { setCustomerFormMode(true); return; }
    if (form) form.reset();
    notes = [];
    renderNotes();
    fillCustomValues('customers', {}, form);
    applyCustomerEntryModeUI();
    hideAlert();
    setCustomerFormMode(false);
  }

  /* فتح نموذج الإضافة في وضع التعديل ببيانات العميل */
  function startCustomerEdit(idx) {
    var c = getCustomers()[idx];
    if (!c || !form) { toast('العميل غير موجود', true); return; }
    var f = form.elements;
    editingCustomerIdx = idx;
    fillCustomValues('customers', c.custom || {}, form);
    f.name.value = c.name || '';
    f.phone.value = c.phone || '';
    f.phone2.value = c.phone2 || '';
    f.nationalId.value = c.nationalId || '';
    f.address.value = c.address || '';
    f.paidByUs.value = (c.paidByUs != null ? c.paidByUs : '');
    f.total.value = (c.total != null ? c.total : '');
    f.down.value = (c.down != null ? c.down : '');
    f.later.value = (c.later != null ? c.later : '');
    var dur = String(c.duration || '');
    var num = dur.match(/\d+/);
    f.durationValue.value = num ? num[0] : '';
    var unit = dur.replace(/^\d+\s*/, '').trim();
    var unitOk = false;
    for (var i = 0; i < f.durationUnit.options.length; i++) {
      if (f.durationUnit.options[i].value === unit) { unitOk = true; break; }
    }
    f.durationUnit.value = unitOk ? unit : 'شهر';
    if (f.monthlyAmount) {
      var mAmt = Number(c.monthlyAmount || 0);
      f.monthlyAmount.value = mAmt > 0 ? String(mAmt) : '';
    }
    var dueDayVal = parseInt(c.dueDay, 10);
    if (f.dueDay) f.dueDay.value = (dueDayVal >= 1 && dueDayVal <= 31) ? dueDayVal : '';
    if (c.status) f.status.value = c.status;
    var radios = form.querySelectorAll('input[name="status"]');
    for (var ri = 0; ri < radios.length; ri++) {
      radios[ri].checked = (radios[ri].value === String(c.status || ''));
    }
    f.startYear.value = c.startYear || '';
    f.endYear.value = c.endYear || '';
    f.startDate.value = c.startDate || '';
    f.endDate.value = c.endDate || '';
    notes = (c.notes || []).slice();
    renderNotes();
    recalc();
    hideAlert();
    showView('add-customer');
    setCustomerFormMode(true);
    toast('وضع التعديل — عدّل البيانات ثم احفظ');
  }

  if (form) {
    fillYears();
    renderNotes();
    applyCustomerEntryModeUI();
    if (form.elements.dueDay && getDefaultDueDay()) {
      form.elements.dueDay.placeholder = 'الافتراضي: ' + getDefaultDueDay();
    }

    form.addEventListener('input', function (e) {
      recalc();
      var w = e.target.closest ? e.target.closest('.field.is-missing') : null;
      if (w) w.classList.remove('is-missing');
    });
    form.addEventListener('change', function (e) {
      recalc();
      var w = e.target.closest ? e.target.closest('.field.is-missing') : null;
      if (w) w.classList.remove('is-missing');
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var missing = collectMissing();
      if (missing.length) {
        showMissing(missing);
        toast('يوجد حقول ناقصة — أكملها أو اضغط «أنا أعلم»', true);
        return;
      }
      hideAlert();
      saveCustomer(false);
    });

    var btnSkip = $('#btnSkipMissing');
    if (btnSkip) btnSkip.addEventListener('click', function () {
      hideAlert();
      saveCustomer(true);
    });

    var btnBack = $('#btnBackFill');
    if (btnBack) btnBack.addEventListener('click', function () {
      hideAlert();
      var first = document.querySelector('[data-field].is-missing input, [data-field].is-missing select');
      var target = document.querySelector('[data-field].is-missing');
      if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center' });
      if (first) first.focus();
    });
  }

  /* ---------- ملف العميل ---------- */
  var currentIdx = -1;

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function esc(s) { return escapeHtml(s == null ? '' : s); }

  function derive(c) {
    var total = Number(c.total || 0);
    var down = Number(c.down || 0);
    var due = c.due != null ? Number(c.due) : Math.max(total - down, 0);
    var later = Number(c.later || 0);
    var pays = Array.isArray(c.payments) ? c.payments : [];
    var paidPays = 0;
    pays.forEach(function (p) { paidPays += Number(p.amount || 0); });
    var led = partyLedger('customer', c.name);
    var paid = later + paidPays + led.in;
    var rest = (total > 0 || down > 0)
      ? Math.max(due - paid, 0)
      : Math.max(Number(c.balance || 0) - led.in, 0);
    var m = String(c.duration || '').match(/\d+/);
    var n = m ? parseFloat(m[0]) : 0;
    var u = String(c.duration || '').match(/[^\d\s]+/);
    var unit = u ? u[0] : '';
    var sends = Array.isArray(c.sends) ? c.sends : [];
    var sendSum = 0;
    sends.forEach(function (s) {
      sendSum += Number(s.total != null ? s.total : (Number(s.qty || 0) * Number(s.price || 0)));
    });
    var paidByUs = Number(c.paidByUs || 0) + led.out;
    /* المصنعية وأجور العمال: تُخصم من رصيد المدفوع منا للعميل، ولا تُسجَّل في الخزنة. */
    var manu = Array.isArray(c.manufacturing) ? c.manufacturing : [];
    var manuTotal = 0;
    manu.forEach(function (x) { manuTotal += Number(x.amount || 0); });
    /* حركات المخازن المرتبطة بالعميل: خوارج/توريد له يزيد المستحق، والمرتجع يقلله */
    var storeSends = Array.isArray(c.storeSends) ? c.storeSends : [];
    var storeCharge = 0, storeReturn = 0;
    storeSends.forEach(function (s) {
      var amt = Number(s.total != null ? s.total : (Number(s.qty || 0) * Number(s.price || 0)));
      if (s.kind === 'return') storeReturn += Math.abs(amt); else storeCharge += amt;
    });
    if (storeCharge || storeReturn) rest = Math.max(rest + storeCharge - storeReturn, 0);
    return {
      total: total, down: down, due: due, later: later,
      pays: pays, paidPays: paidPays, paid: paid, rest: rest,
      n: n, unit: unit,
      sends: sends, sendSum: sendSum, paidByUs: paidByUs,
      manu: manu, manuTotal: manuTotal,
      storeSends: storeSends, storeCharge: storeCharge, storeReturn: storeReturn,
      ledIn: led.in, ledOut: led.out, ledList: led.list,
      sendBal: Math.max(paidByUs - sendSum - manuTotal, 0)
    };
  }

  function infoItem(label, value, cls) {
    return '<div class="info-item ' + (cls || '') + '"><span>' + esc(label) + '</span><b>' +
      (value ? esc(value) : '—') + '</b></div>';
  }

  function openProfile(idx) {
    currentIdx = idx;
    showView('profile');
  }

  /* ---------- نافذة التأكيد العامة (نعم / تراجع) ---------- */
  var confirmCb = null, confirmNeedPwd = false;

  function openConfirm(opts) {
    var m = $('#confirmModal');
    if (!m) { if (opts && opts.onYes) opts.onYes(); return; }
    var title = $('#confirmTitle'), msg = $('#confirmMsg');
    if (title) title.textContent = (opts && opts.title) || 'تأكيد';
    if (msg) msg.textContent = (opts && opts.message) || 'هل أنت متأكد؟';
    confirmNeedPwd = !!(opts && opts.password);
    var wrap = $('#confirmPwdWrap'), err = $('#confirmError'), inp = $('#confirmPwd');
    if (wrap) wrap.hidden = !confirmNeedPwd;
    if (err) err.hidden = true;
    if (inp) inp.value = '';
    var yes = $('#confirmYes');
    if (yes) yes.textContent = (opts && opts.yes) || 'نعم، متابعة';
    var no = $('#confirmNo');
    if (no) no.textContent = (opts && opts.no) || 'تراجع';
    confirmCb = (opts && opts.onYes) || null;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    if (confirmNeedPwd && inp) setTimeout(function () { if (inp.focus) inp.focus(); }, 80);
  }

  function closeConfirm() {
    confirmCb = null;
    confirmNeedPwd = false;
    var m = $('#confirmModal');
    if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  /* متاح للوحدات المنفصلة (شريط المشاهد) لتستخدم نفس نافذة التأكيد */
  try { window.nizamConfirm = openConfirm; } catch (eConfirm) {}

  function shakeConfirm() {
    var m = $('#confirmModal');
    if (!m) return;
    var box = $('.modal__box', m);
    if (!box) return;
    box.classList.remove('shake');
    void box.offsetWidth;
    box.classList.add('shake');
  }

  var confirmYesBtn = $('#confirmYes');
  if (confirmYesBtn) confirmYesBtn.addEventListener('click', function () {
    if (confirmNeedPwd) {
      var inp = $('#confirmPwd'), err = $('#confirmError');
      var val = inp ? String(inp.value || '').trim() : '';
      if (val !== String(getPassword())) {
        if (err) { err.textContent = 'كلمة المرور غير صحيحة — حاول مجدداً'; err.hidden = false; }
        if (inp) inp.value = '';
        shakeConfirm();
        return;
      }
    }
    var cb = confirmCb;
    closeConfirm();
    if (cb) cb();
  });

  var confirmNoBtn = $('#confirmNo');
  if (confirmNoBtn) confirmNoBtn.addEventListener('click', closeConfirm);

  var confirmModalEl = $('#confirmModal');
  if (confirmModalEl) confirmModalEl.addEventListener('click', function (e) {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-close')) closeConfirm();
  });
  document.addEventListener('keydown', function (e) {
    var m = $('#confirmModal');
    if (!m || !m.classList.contains('is-open')) return;
    if (e.key === 'Escape') { closeConfirm(); e.preventDefault(); }
    else if (e.key === 'Enter') { var y = $('#confirmYes'); if (y) y.click(); e.preventDefault(); }
  });

  /* ---------- تعديل / حذف العميل من ملفه ---------- */
  var profileEditBtn = $('#profileEditBtn');
  if (profileEditBtn) profileEditBtn.addEventListener('click', function () {
    var c = getCustomers()[currentIdx];
    if (!c) { toast('العميل غير موجود', true); return; }
    openConfirm({
      title: 'تعديل بيانات العميل',
      message: 'هل أنت متأكد من أنك تريد تعديل بيانات العميل «' + (c.name || '') + '»؟',
      yes: 'نعم، تعديل',
      no: 'تراجع',
      onYes: function () { startCustomerEdit(currentIdx); }
    });
  });

  var profileDeleteBtn = $('#profileDeleteBtn');
  if (profileDeleteBtn) {
    profileDeleteBtn.addEventListener('click', function () {
      var c = getCustomers()[currentIdx];
      if (!c) { toast('العميل غير موجود', true); return; }
      openConfirm({
        title: 'حذف العميل',
        message: 'هل تريد حذف العميل «' + (c.name || '') + '»؟ الحذف نهائي ولن يمكن التراجع عنه — سيُطلب كلمة المرور.',
        yes: 'نعم، حذف نهائي',
        no: 'تراجع',
        password: true,
        onYes: function () {
          var list = getCustomers();
          var target = list[currentIdx];
          if (!target) { toast('العميل غير موجود', true); return; }
          var name = target.name || '';
          list.splice(currentIdx, 1);
          saveCustomers(list);
          collectionOpen = null;
          renderHomeStats();
          renderCustomers();
          renderCollection(colFilter());
          renderCollectionSummary();
          showView('customers');
          toast('تم حذف العميل «' + name + '» وكل بياناته');
        }
      });
    });
  }

  /* ---------- تحميل بيانات العميل كاملة (Excel / PDF) ---------- */
  function safeFileName(n) {
    return String(n || 'عميل').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30) || 'عميل';
  }

  function customerProfileSheets(c) {
    var d = derive(c);
    var info = [
      ['البيان', 'القيمة'],
      ['اسم العميل', c.name || ''],
      ['الحالة', c.status || ''],
      ['رقم التلفون', c.phone || ''],
      ['رقم الاحتياطي', c.phone2 || ''],
      ['الرقم القومي', c.nationalId || ''],
      ['العنوان', c.address || ''],
      ['مدة السداد', c.duration || ''],
      ['المبلغ الشهري', Number(c.monthlyAmount || 0) > 0 ? Number(c.monthlyAmount) : ''],
      ['سنة البدء', c.startYear || ''],
      ['سنة الانتهاء', c.endYear || '']
    ];
    getCustomFields('customers').forEach(function (cf) {
      info.push([cf.name, (c.custom && c.custom[cf.name]) || '']);
    });
    var moneyRows = [
      ['البند', 'المبلغ'],
      ['المبلغ الإجمالي قبل خصم المقدم', d.total],
      ['المدفوع من العميل (مقدم + تحصيل)', d.down + d.paid],
      ['المدفوع منا نحن للعميل', Number(c.paidByUs || 0)],
      ['المطلوب بعد خصم المقدم', d.due],
      ['إجمالي التحصيل', d.paid],
      ['المبلغ المتبقي', d.rest]
    ];
    var pays = [['التاريخ', 'المبلغ قبل الدفعة', 'المدفوع', 'المرة', 'المتبقي', 'ملاحظة']];
    var running = d.due - d.later;
    d.pays.forEach(function (p, i) {
      var before = running;
      running = Math.max(running - Number(p.amount || 0), 0);
      pays.push([formatDate(p.date), before, Number(p.amount || 0), p.no || (i + 1), running, p.note || '']);
    });
    var sends = [['الشغلانة', 'التاريخ', 'المرسل / البيان', 'الكمية', 'السعر', 'الإجمالي', 'المصدر']];
    mergedSendEntries(c, d).forEach(function (e) {
      var x = e.x;
      sends.push([x.work || '', formatDate(x.date), x.desc || '',
        x.qty === '' || x.qty == null ? '—' : x.qty,
        x.price === '' || x.price == null ? '—' : x.price,
        Number(x.total || 0),
        e.linked ? ('توريد مورد: ' + (x.supplier || '')) : 'مرسل من موارد']);
    });
    var noteRows = [['ملاحظات العميل']];
    if ((c.notes || []).length) (c.notes || []).forEach(function (t) { noteRows.push([t]); });
    else noteRows.push(['لا توجد ملاحظات لهذا العميل']);

    var who = c.name || '';
    return [
      { name: 'البيانات الشخصية', title: 'بيانات العميل', subtitle: who, rows: info, widths: [34, 44] },
      { name: 'ملخص مالي', title: 'الملخص المالي', subtitle: who, rows: moneyRows, widths: [42, 22], moneyCols: [1], totalRow: false },
      { name: 'التحصيل', title: 'سجل التحصيل', subtitle: who + ' — ' + d.pays.length + ' دفعة', rows: pays, widths: [18, 20, 16, 10, 18, 30], moneyCols: [1, 2, 4], totalRow: false },
      { name: 'المرسل من موارد', title: 'المرسل من موارد', subtitle: who, rows: sends, widths: [26, 16, 34, 10, 14, 16, 28], moneyCols: [5], totalRow: false },
      { name: 'الملاحظات', title: 'ملاحظات العميل', subtitle: who, rows: noteRows, widths: [60], totalRow: false }
    ];
  }

  function customerProfileReport(c) {
    var d = derive(c);
    return {
      title: 'ملف العميل: ' + (c.name || ''),
      subtitle: orgReportName() + ' — ' + new Date().toLocaleDateString('ar-EG'),
      columns: ['البند', 'القيمة'],
      moneyCols: [1],
      totalRow: false,
      rows: [
        ['اسم العميل', c.name || ''],
        ['الحالة', c.status || ''],
        ['رقم التلفون', c.phone || ''],
        ['العنوان', c.address || ''],
        ['المبلغ الإجمالي قبل خصم المقدم', d.total],
        ['المدفوع من العميل (مقدم + تحصيل)', d.down + d.paid],
        ['المدفوع منا نحن للعميل', Number(c.paidByUs || 0)],
        ['المطلوب بعد خصم المقدم', d.due],
        ['عدد دفعات التحصيل', d.pays.length],
        ['عدد عمليات المرسل', mergedSendEntries(c, d).length],
        ['المبلغ المتبقي', d.rest]
      ],
      summary: [
        { label: 'الإجمالي', value: money(d.total) },
        { label: 'المدفوع', value: money(d.down + d.paid) },
        { label: 'المتبقي', value: money(d.rest) }
      ]
    };
  }

  var profileExcelBtn = $('#profileExcelBtn');
  if (profileExcelBtn) profileExcelBtn.addEventListener('click', function () {
    var c = getCustomers()[currentIdx];
    if (!c) { toast('العميل غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    try {
      var bytes = ExportKit.buildXlsx(customerProfileSheets(c));
      openExportModal('customer-' + safeFileName(c.name) + '-' + exportStamp() + '.xlsx', MIME_XLSX, bytes);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var profilePdfBtn = $('#profilePdfBtn');
  if (profilePdfBtn) profilePdfBtn.addEventListener('click', function () {
    var c = getCustomers()[currentIdx];
    if (!c) { toast('العميل غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    if (!ExportKit.hasCanvas()) { toast('تصدير PDF يحتاج متصفحاً حقيقياً', true); return; }
    try {
      var pdf = sheetsToPdf(customerProfileSheets(c));
      if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
      openExportModal('customer-' + safeFileName(c.name) + '-' + exportStamp() + '.pdf', MIME_PDF, pdf);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  /* حذف دفعة تحصيل من ملف العميل */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-del-pay]') : null;
    if (!btn) return;
    var i = Number(btn.getAttribute('data-del-pay'));
    var list = getCustomers();
    var c = list[currentIdx];
    if (!c || !c.payments || !c.payments[i]) return;
    var amt = Number(c.payments[i].amount || 0);
    c.payments.splice(i, 1);
    var d = derive(c);
    c.rest = d.rest;
    c.balance = d.rest;
    saveCustomers(list);
    renderProfile();
    renderHomeStats();
    toast('تم حذف دفعة بقيمة ' + money(amt) + ' — المتبقي: ' + money(d.rest));
  });

  /* حذف دفعة من تفاصيل التحصيل الرئيسي */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-del-colpay]') : null;
    if (!btn) return;
    var ci = Number(btn.getAttribute('data-cidx'));
    var pi = Number(btn.getAttribute('data-del-colpay'));
    var list = getCustomers();
    var c = list[ci];
    if (!c || !c.payments || !c.payments[pi]) return;
    c.payments.splice(pi, 1);
    var d = derive(c);
    c.rest = d.rest;
    c.balance = d.rest;
    saveCustomers(list);
    renderCollection(colFilter());
    renderCollectionSummary();
    renderHomeStats();
    toast('تم حذف الدفعة — المتبقي: ' + money(d.rest));
  });

  /* حذف مرسل من موارد */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-del-send]') : null;
    if (!btn) return;
    var si = Number(btn.getAttribute('data-del-send'));
    var list = getCustomers();
    var c = list[currentIdx];
    if (!c || !c.sends || !c.sends[si]) return;
    var label = c.sends[si].work || '';
    c.sends.splice(si, 1);
    saveCustomers(list);
    renderProfile();
    toast('تم حذف مرسل «' + label + '»');
  });

  function updateCollectCalc() {
    var c = getCustomers()[currentIdx];
    if (!c) return;
    var d = derive(c);
    var el = $('#collectForm').elements;
    var amt = parseFloat(el.amount.value) || 0;
    $('#collectRest').value = money(d.rest);
    var target = null;
    var mKey = paymentMonthKey({ month: el.month ? el.month.value : '' });
    if (mKey) {
      var plan = monthlyPlan(c);
      (plan.months || []).forEach(function (m) { if (m.key === mKey) target = m; });
    }
    $('#collectAfter').value = target
      ? money(Math.max(target.remaining - amt, 0)) + ' في ' + monthLabel(target.key)
      : money(Math.max(d.rest - amt, 0));
  }

  function renderProfile() {
    var list = getCustomers();
    var c = list[currentIdx];
    if (!c) { showView('customers'); return; }
    var d = derive(c);

    $('#profileTitle').textContent = c.name || 'ملف العميل';
    $('#profileSubtitle').textContent = 'كل بيانات العميل بالتفصيل';

    var st = c.status || 'غير محدد';
    var pill = $('#profileStatus');
    pill.textContent = st;
    var palette = st === 'مستلم' ? ['rgba(16,185,129,.15)', 'rgba(16,185,129,.45)', '#6ee7b7']
      : st === 'جاري العمل' ? ['rgba(245,158,11,.15)', 'rgba(245,158,11,.45)', '#fcd34d']
      : ['rgba(147,197,253,.15)', 'rgba(147,197,253,.45)', '#bfdbfe'];
    pill.style.background = palette[0];
    pill.style.borderColor = palette[1];
    pill.style.color = palette[2];

    /* ملخص الحساب */
    var pct = d.due > 0 ? Math.min(100, Math.round((d.paid / d.due) * 100)) : (d.rest > 0 ? 0 : 100);
    $('#profileSummary').innerHTML =
      '<div class="summary-top">' +
        '<div><h3>ملخص الحساب</h3><p>' + esc(c.name || '') + ' — ' + esc(c.address || 'بدون عنوان') + '</p></div>' +
        '<div class="stat"><b>' + pct + '%</b><small>نسبة السداد</small></div>' +
      '</div>' +
      '<div class="summary">' +
        '<div class="summary__box"><small>المبلغ الإجمالي قبل خصم المقدم</small><b>' + money(d.total) + '</b></div>' +
        '<div class="summary__box summary__box--in"><small>إجمالي المدفوع (مقدم + تحصيل)</small><b>' + money(d.down + d.paid) + '</b></div>' +
        '<div class="summary__box summary__box--out"><small>المبلغ الاجمالي المتبقي</small><b>' + money(d.rest) + '</b></div>' +
      '</div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="progress-label"><span>مدفوع: ' + money(d.paid) + '</span><span>متبقي: ' + money(d.rest) + '</span></div>';

    /* حالة التحصيل الشهري — تفضل ظاهرة في البروفايل للمتأخر، وتتحدث بعد كل دفعة */
    var profilePlanEl = $('#profilePlan');
    if (profilePlanEl) profilePlanEl.innerHTML = planDetailHTML(c, currentIdx);

    /* البيانات الشخصية */
    $('#profileInfo').innerHTML =
      infoItem('اسم العميل', c.name) +
      infoItem('الحالة', c.status) +
      infoItem('رقم التلفون', c.phone) +
      infoItem('رقم الاحتياطي', c.phone2) +
      infoItem('الرقم القومي', c.nationalId) +
      infoItem('مدة السداد', c.duration) +
      infoItem('يوم التحصيل في الشهر', customerDueDay(c) ? (customerDueDay(c) + ' من كل شهر') : 'غير محدد') +
      infoItem('العنوان', c.address, 'info-item--wide') +
      infoItem('سنة البدء', c.startYear) +
      infoItem('سنة الانتهاء', c.endYear || 'لم يكتمل بعد') +
      infoItem('تاريخ البدء', c.startDate ? formatDate(c.startDate) : '') +
      infoItem('تاريخ الانتهاء', c.endDate ? formatDate(c.endDate) : 'لم يكتمل بعد') + customInfoHtml(c);

    /* الملاحظات */
    var notesUl = $('#profileNotes');
    notesUl.innerHTML = (c.notes || []).map(function (t) {
      return '<li><span>' + esc(t) + '</span></li>';
    }).join('');

    /* البيانات المالية */
    $('#profileMoney').innerHTML =
      infoItem('المبلغ الإجمالي قبل خصم المقدم', money(d.total)) +
      infoItem('المبلغ المدفوع من العميل (المقدم)', money(d.down)) +
      infoItem('المبلغ المدفوع منا نحن للعميل', money(c.paidByUs)) +
      infoItem('إجمالي المصنعية وأجور العمال', money(d.manuTotal)) +
      infoItem('المطلوب سداده بعد خصم المقدم', money(d.due)) +
      infoItem('دفعات مسجّلة عند الإضافة', money(d.later)) +
      infoItem('إجمالي التحصيل من الملف', money(d.paidPays)) +
      infoItem('إجمالي المدفوعات', money(d.paid)) +
      infoItem('قيمة القسط', customerInstallmentText(c, d)) +
      infoItem('المبلغ الاجمالي المتبقي', money(d.rest), 'info-item--wide info-item--warn');

    /* جدول التحصيل */
    var tbody = $('#collectTable tbody');
    var rows = '';
    var running = d.due - d.later;
    d.pays.forEach(function (p, i) {
      var before = running;
      running = Math.max(running - Number(p.amount || 0), 0);
      rows += '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(formatDate(p.date)) + '</td>' +
        '<td class="amount">' + money(before) + '</td>' +
        '<td class="amount pos">' + money(p.amount) + '</td>' +
        '<td>' + esc(p.no || (i + 1)) + '</td>' +
        '<td class="amount">' + money(running) + '</td>' +
        '<td>' + (p.note ? esc(p.note) : '—') + '</td>' +
        '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-pay="' + i + '">حذف</button></td>' +
        '</tr>';
    });
    (d.ledList || []).forEach(function (o, k) {
      rows += '<tr>' +
        '<td>' + (d.pays.length + k + 1) + '</td>' +
        '<td>' + esc(formatDate(o.date)) + '</td>' +
        '<td class="amount">—</td>' +
        '<td class="amount ' + (o.type === 'out' ? 'neg' : 'pos') + '">' + money(o.amount) + '</td>' +
        '<td><span class="tag ' + (o.type === 'out' ? 'tag--out' : 'tag--in') + '">دواخل/خوارج</span></td>' +
        '<td class="amount">—</td>' +
        '<td>' + esc(o.desc || 'حركة من الدواخل والخوارج') + '</td>' +
        '<td class="col-cell"><span class="cell-note">من الشاشة الأخرى</span></td>' +
        '</tr>';
    });
    if (!rows) {
      rows = '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px">لا توجد عمليات تحصيل بعد — أضف أول عملية من النموذج أعلاه.</td></tr>';
    }
    tbody.innerHTML = rows;

    /* ملخص وجدول المرسل من موارد (مع توريدات الموردين المرتبطة) */
    var mergedX = mergedSendEntries(c, d).map(function (e) { return e.x; });
    var pSum = profileSendSum(c, d), pBal = profileSendBal(c, d);
    $('#sendSummary').innerHTML =
      '<div class="summary__box"><small>المبلغ المدفوع منا نحن للعميل (الرصيد الأصلي)</small><b>' + money(d.paidByUs) + '</b></div>' +
      '<div class="summary__box summary__box--in"><small>إجمالي المرسل (منا + توريدات الموردين)</small><b>' + money(pSum) + '</b></div>' +
      '<div class="summary__box summary__box--out"><small>المبلغ المتبقي بعد الطرح</small><b>' + money(pBal) + '</b></div>' +
      '<div class="summary__box summary__box--net"><small>عدد العمليات</small><b>' + mergedX.length + '</b><span>' + worksCount(d.sends) + '</span></div>';

    fillSendDatalists({ sends: mergedX });
    sendView.filter = '';
    sendView.grouped = false;
    var fi = $('#sendFilter');
    if (fi) fi.value = '';
    var gb = $('#groupAllBtn');
    if (gb) gb.textContent = 'فرز الكل';
    refreshSendTable();

    /* نموذج إضافة تحصيل */
    var cf = $('#collectForm');
    cf.elements.date.value = todayISO();
    cf.elements.no.value = String(d.pays.length + 1);
    cf.elements.amount.value = '';
    cf.elements.note.value = '';
    if (cf.elements.month) {
      cf.elements.month.innerHTML = collectMonthOptionsHTML(c, '');
      cf.elements.month.value = defaultCollectMonthKey(c);
    }
    $('#collectError').hidden = true;
    updateCollectCalc();

    var sf = $('#sendForm');
    sf.elements.date.value = todayISO();
    sf.elements.work.value = '';
    sf.elements.desc.value = '';
    sf.elements.qty.value = '';
    sf.elements.price.value = '';
    sf.elements.note.value = '';
    $('#sendError').hidden = true;
    updateSendCalc();
    try { document.dispatchEvent(new CustomEvent('nizam:profile-rendered')); } catch (e) {}
  }

  function formatDate(v) {
    if (!v) return '';
    var parts = String(v).split('-');
    if (parts.length !== 3) return v;
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  var collectForm = $('#collectForm');
  if (collectForm) {
    collectForm.addEventListener('input', updateCollectCalc);
    collectForm.addEventListener('change', updateCollectCalc);

    collectForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#collectError');
      var fail = function (msg) { errEl.textContent = msg; errEl.hidden = false; };
      var el = collectForm.elements;
      var date = el.date.value;
      var amt = parseFloat(el.amount.value);
      var no = parseInt(el.no.value, 10);
      var list = getCustomers();
      var c = list[currentIdx];
      if (!c) return;
      var d = derive(c);

      var miss = [];
      if (!date) miss.push('التاريخ');
      if (!(amt > 0)) miss.push('المبلغ المدفوع');
      if (!(no > 0)) miss.push('المرة في الدفع');
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));
      if (amt > d.rest) return fail('المبلغ المدفوع أكبر من المتبقي (' + money(d.rest) + ')');

      var pays = d.pays.slice();
      var newPay = { date: date, amount: amt, no: no, note: String(el.note.value || '').trim() };
      var payMonth = paymentMonthKey({ month: el.month ? el.month.value : '' });
      if (payMonth) newPay.month = payMonth;
      pays.push(newPay);
      pays.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      c.payments = pays;
      c.rest = Math.max(d.rest - amt, 0);
      c.balance = c.rest;
      if (c.due == null) c.due = d.due;
      saveCustomers(list);
      markPickedMonth('profile', '');

      renderProfile();
      renderHomeStats();
      toast('تمت إضافة تحصيل بقيمة ' + money(amt) + ' — المتبقي: ' + money(c.rest));
    });
  }

  /* ---------- المرسل من موارد ---------- */
  function worksCount(sends) {
    var kinds = {};
    var n = 0;
    sends.forEach(function (s) {
      var w = String(s.work || '').trim();
      if (w && !kinds[w]) { kinds[w] = 1; n++; }
    });
    if (n === 0) return 'لا توجد أنواع بعد';
    if (n === 1) return 'نوع واحد';
    if (n === 2) return 'نوعان';
    if (n <= 10) return n + ' أنواع';
    return n + ' نوعاً';
  }

  function opsCount(n) {
    if (n === 1) return 'عملية واحدة';
    if (n === 2) return 'عمليتان';
    if (n <= 10) return n + ' عمليات';
    return n + ' عملية';
  }

  var WORK_SUGGESTIONS = ['بلاط محارة', 'خشب', 'حديد', 'دهانات', 'سباكة', 'كهرباء', 'نقشات', 'أبواب ونوافذ', 'محارة'];

  /* ---------- توريدات الموردين المرتبطة بهذا العميل ----------
     تظهر داخل «المرسل من موارد» وتُحتسب وتُخصم من رصيد المدفوع منا،
     وتُعرض كصفوف مرتبطة (بدون زر حذف) حتى لا تُسجّل مرتين. */
  function linkedSuppliesFor(c) {
    var out = [];
    if (!c || typeof isNetworkOn !== 'function' || !isNetworkOn()) return out;
    var name = String(c.name || '').trim();
    if (!name) return out;
    getSuppliers().forEach(function (s) {
      (s.tx || []).forEach(function (t) {
        var inc = Number(t.incoming || 0);
        if (inc > 0 && String(t.to || '').trim() === name) {
          out.push({
            work: String(t.work || '').trim() || String(t.desc || '').trim() || 'توريد مورد',
            date: t.date || '',
            desc: String(t.desc || '').trim() || ('توريد من المورد: ' + (s.name || '')),
            qty: '', price: '', total: inc,
            note: t.note || '', supplier: s.name || ''
          });
        }
      });
    });
    return out;
  }

  function mergedSendEntries(c, d) {
    var own = ((d && d.sends) || []).map(function (x, i) { return { x: x, i: i, linked: false }; });
    var linked = linkedSuppliesFor(c).map(function (x) { return { x: x, i: -1, linked: true }; });
    var all = own.concat(linked);
    return all.map(function (e, k) { return { e: e, k: k }; })
      .sort(function (a, b) {
        var da = String(a.e.x.date || ''), db = String(b.e.x.date || '');
        if (da === db) return a.k - b.k;
        return da < db ? -1 : 1;
      })
      .map(function (o) { return o.e; });
  }

  /* إجمالي المرسل ورصيده: الخاص + توريدات الموردين المرتبطة */
  function profileSendSum(c, d) {
    var sum = Number((d && d.sendSum) || 0);
    linkedSuppliesFor(c).forEach(function (x) { sum += Number(x.total || 0); });
    return sum;
  }
  function profileSendBal(c, d) {
    return Math.max(Number((d && d.paidByUs) || 0) - profileSendSum(c, d) - Number((d && d.manuTotal) || 0), 0);
  }
  var sendView = { filter: '', grouped: false };

  function uniqueWorks(sends) {
    var out = [];
    sends.forEach(function (s) {
      var w = String(s.work || '').trim();
      if (w && out.indexOf(w) === -1) out.push(w);
    });
    return out;
  }

  function fillSendDatalists(d) {
    var types = uniqueWorks(d.sends);
    var all = types.concat(WORK_SUGGESTIONS).filter(function (v, i, a) { return a.indexOf(v) === i; });
    var wdl = $('#workTypes');
    if (wdl) {
      wdl.innerHTML = all.map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join('');
    }
    var fdl = $('#filterTypes');
    if (fdl) {
      fdl.innerHTML = types.map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join('');
    }
  }

  function annotateEntries(entries, paidByUs) {
    var cum = 0;
    return entries.map(function (e) {
      var t = e.x.total != null ? Number(e.x.total)
        : Number(e.x.qty || 0) * Number(e.x.price || 0);
      var before = Math.max(paidByUs - cum, 0);
      cum += t;
      return { x: e.x, i: e.i, linked: e.linked, before: before, after: Math.max(paidByUs - cum, 0) };
    });
  }

  function sendRowHtml(e) {
    var x = e.x;
    var workCell = esc(x.work || '—') + (e.linked && x.supplier
      ? ' <span class="party-chip">مورد: ' + esc(x.supplier) + '</span>' : '');
    return '<tr>' +
      '<td>' + workCell + '</td>' +
      '<td>' + esc(formatDate(x.date)) + '</td>' +
      '<td>' + esc(x.desc) + '</td>' +
      '<td>' + esc(x.qty) + '</td>' +
      '<td class="amount">' + money(x.price) + '</td>' +
      '<td class="amount">' + money(x.total) + '</td>' +
      '<td class="amount">' + money(e.before) + '</td>' +
      '<td class="amount pos">' + money(e.after) + '</td>' +
      '<td>' + (x.note ? esc(x.note) : '—') + '</td>' +
      '<td class="col-cell">' + (e.linked
        ? '<span class="tag tag--warn" title="توريد مورد مرتبط بهذا العميل — يُحتسب ويُخصم تلقائياً">مرتبط</span>'
        : '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-send="' + e.i + '">حذف</button>') + '</td>' +
      '</tr>';
  }

  function buildSendRows(c, d) {
    var entries = annotateEntries(mergedSendEntries(c, d), Number(d.paidByUs || 0));
    if (sendView.filter) {
      entries = entries.filter(function (e) {
        return String(e.x.work || '').indexOf(sendView.filter) > -1;
      });
    }
    if (!entries.length) {
      var msg = d.sends.length === 0
        ? 'لا توجد عمليات مرسل من الموارد — أضف أول عملية من النموذج أعلاه.'
        : 'لا توجد عمليات مطابقة للشغلانة «' + esc(sendView.filter) + '».';
      return '<tr><td colspan="10" style="text-align:center;color:var(--muted);padding:24px">' + msg + '</td></tr>';
    }
    if (!sendView.grouped) return entries.map(sendRowHtml).join('');

    var groups = [], index = {};
    entries.forEach(function (e) {
      var w = String(e.x.work || '').trim() || '—';
      if (!index[w]) { index[w] = { name: w, items: [], total: 0 }; groups.push(index[w]); }
      index[w].items.push(e);
      index[w].total += Number(e.x.total || 0);
    });
    return groups.map(function (g) {
      var head = '<tr class="group-row"><td colspan="10"><b>' + esc(g.name) + '</b>' +
        '<span>' + opsCount(g.items.length) + '</span>' +
        '<span class="group-total">الإجمالي: ' + money(g.total) + '</span></td></tr>';
      return head + g.items.map(sendRowHtml).join('');
    }).join('');
  }

  function refreshSendTable() {
    var c = getCustomers()[currentIdx];
    if (!c) return;
    $('#sendTable tbody').innerHTML = buildSendRows(c, derive(c));
  }

  function updateSendCalc() {
    var c = getCustomers()[currentIdx];
    if (!c) return;
    var d = derive(c);
    var f = $('#sendForm').elements;
    var qty = parseFloat(f.qty.value) || 0;
    var price = parseFloat(f.price.value) || 0;
    var total = qty * price;
    var bal = profileSendBal(c, d);
    f.sendTotal.value = money(total);
    f.beforeBal.value = money(bal);
    f.afterBal.value = money(Math.max(bal - total, 0));
  }

  var sendForm = $('#sendForm');
  if (sendForm) {
    sendForm.addEventListener('input', updateSendCalc);
    sendForm.addEventListener('change', updateSendCalc);

    sendForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#sendError');
      var fail = function (msg) { errEl.textContent = msg; errEl.hidden = false; };
      var f = sendForm.elements;
      var date = f.date.value;
      var work = String(f.work.value || '').trim();
      var desc = String(f.desc.value || '').trim();
      var qty = parseFloat(f.qty.value);
      var price = parseFloat(f.price.value);
      var list = getCustomers();
      var c = list[currentIdx];
      if (!c) return;
      var d = derive(c);

      var miss = [];
      if (!work) miss.push('الشغلانة');
      if (!date) miss.push('التاريخ');
      if (!desc) miss.push('المرسل / البيان');
      if (!(qty > 0)) miss.push('الكمية');
      if (!(price > 0)) miss.push('السعر');
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));

      var total = qty * price;
      var bal = profileSendBal(c, d);
      if (d.paidByUs > 0 && total > bal) {
        return fail('الرصيد غير كافٍ — المتبقي من المبلغ المدفوع منا للعميل: ' + money(bal));
      }

      var sends = d.sends.slice();
      sends.push({
        work: work, date: date, desc: desc, qty: qty, price: price, total: total,
        note: String(f.note.value || '').trim()
      });
      c.sends = sends;
      saveCustomers(list);

      renderProfile();
      toast('تمت إضافة مرسل بقيمة ' + money(total) + ' — المتبقي بعد الطرح: ' + money(Math.max(profileSendBal(c, d) - total, 0)));
    });
  }

  /* ---------- اقتراح الشغلانات أثناء الكتابة + درج الشغلانات ---------- */
  var filterEl2 = $('#sendFilter');

  function currentRecordedWorks() {
    var c = getCustomers()[currentIdx];
    if (!c) return [];
    var xs = mergedSendEntries(c, derive(c)).map(function (e) { return e.x; });
    return uniqueWorks(xs);
  }
  function currentAllWorks() {
    return currentRecordedWorks().concat(WORK_SUGGESTIONS)
      .filter(function (v, i, a) { return a.indexOf(v) === i; });
  }
  function worksMatching(q, pool) {
    q = String(q || '').trim();
    var all = pool || currentAllWorks();
    if (!q) return all.slice(0, 12);
    return all.filter(function (v) { return v.indexOf(q) > -1; }).slice(0, 12);
  }
  function renderSuggest(pop, items, onPick, query) {
    if (!pop) return;
    if (!items.length) {
      pop.innerHTML = '<div class="suggest-empty">' +
        (query ? 'لا توجد شغلانة مطابقة — اكتبها واضغط Enter عشان تضيفها كجديدة' : 'لا توجد شغلانات بعد') +
        '</div>';
      return;
    }
    pop.innerHTML = items.map(function (v, i) {
      return '<button type="button" data-suggest="' + i + '">' + esc(v) + '<small>اختيار</small></button>';
    }).join('');
    Array.prototype.forEach.call(pop.querySelectorAll('button[data-suggest]'), function (b) {
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () {
        onPick(items[Number(b.getAttribute('data-suggest'))]);
      });
    });
  }

  var sendWorkEl = $('#sendWork'), workPop = $('#workSuggest');
  if (sendWorkEl && workPop) {
    var showWorkSuggest = function () {
      var q = sendWorkEl.value;
      if (!String(q).trim()) { workPop.hidden = true; return; }
      var items = worksMatching(q, null);
      renderSuggest(workPop, items, function (v) {
        sendWorkEl.value = v;
        workPop.hidden = true;
        updateSendCalc();
      }, q);
      if (!items.some(function (v) { return v === q.trim(); })) {
        var add = document.createElement('button');
        add.type = 'button';
        add.className = 'suggest-add';
        add.innerHTML = '＋ إضافة «' + esc(q.trim()) + '» كشغلانة جديدة';
        add.addEventListener('mousedown', function (e) { e.preventDefault(); });
        add.addEventListener('click', function () { workPop.hidden = true; sendWorkEl.focus(); });
        workPop.appendChild(add);
      }
      workPop.hidden = false;
    };
    sendWorkEl.addEventListener('input', showWorkSuggest);
    sendWorkEl.addEventListener('focus', showWorkSuggest);
    sendWorkEl.addEventListener('blur', function () {
      setTimeout(function () { workPop.hidden = true; }, 160);
    });
    sendWorkEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') workPop.hidden = true;
    });
  }

  var drawerBtn = $('#worksDrawerBtn'), drawerEl = $('#worksDrawer');
  if (drawerBtn && drawerEl) {
    drawerBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!drawerEl.hidden) { drawerEl.hidden = true; return; }
      renderSuggest(drawerEl, currentAllWorks(), function (v) {
        var wi = $('#sendWork');
        if (wi) {
          wi.value = v;
          updateSendCalc();
          if (wi.focus) wi.focus();
        }
        drawerEl.hidden = true;
        toast('اتاخت الشغلانة «' + v + '»');
      }, '');
      drawerEl.hidden = false;
    });
    document.addEventListener('click', function (e) {
      if (drawerEl.hidden) return;
      if (!drawerEl.contains(e.target) && e.target !== drawerBtn) drawerEl.hidden = true;
    });
  }

  var filterSuggestEl = $('#filterSuggest');
  if (filterEl2 && filterSuggestEl) {
    filterEl2.addEventListener('focus', function () {
      renderSuggest(filterSuggestEl, worksMatching('', currentRecordedWorks()), function (v) {
        filterEl2.value = v;
        sendView.filter = v;
        if (sendView.grouped) {
          sendView.grouped = false;
          var g = $('#groupAllBtn');
          if (g) g.textContent = 'فرز الكل';
        }
        filterSuggestEl.hidden = true;
        refreshSendTable();
      }, '');
      filterSuggestEl.hidden = false;
    });
    filterEl2.addEventListener('blur', function () {
      setTimeout(function () { filterSuggestEl.hidden = true; }, 160);
    });
  }

  /* فرز وفرز العمليات حسب الشغلانة */
  var sendFilterEl = $('#sendFilter');
  if (sendFilterEl) {
    sendFilterEl.addEventListener('input', function () {
      sendView.filter = this.value.trim();
      if (sendView.filter && sendView.grouped) {
        sendView.grouped = false;
        var g = $('#groupAllBtn');
        if (g) g.textContent = 'فرز الكل';
      }
      refreshSendTable();
    });
  }

  var groupBtn = $('#groupAllBtn');
  if (groupBtn) {
    groupBtn.addEventListener('click', function () {
      sendView.grouped = !sendView.grouped;
      if (sendView.grouped) {
        sendView.filter = '';
        var f = $('#sendFilter');
        if (f) f.value = '';
      }
      this.textContent = sendView.grouped ? 'إلغاء الفرز' : 'فرز الكل';
      refreshSendTable();
    });
  }

  /* فتح ملف العميل عند الضغط على صفّه */
  var customersBody = document.querySelector('#customersTable tbody');
  if (customersBody) {
    customersBody.addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-idx]');
      if (tr) openProfile(Number(tr.getAttribute('data-idx')));
    });
  }

  /* ---------- الموردون ---------- */
  var KEY_SUPPLIERS = 'app_suppliers';
  var currentSupIdx = -1;

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_SUPPLIERS = [];

  function getSuppliers() {
    try {
      var raw = localStorage.getItem(KEY_SUPPLIERS);
      if (raw) return safeList(JSON.parse(raw), DEFAULT_SUPPLIERS);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_SUPPLIERS));
  }
  function saveSuppliers(list) {
    putRaw(KEY_SUPPLIERS, JSON.stringify(list));
  }

  /* ---------- مبالغ الطرف المسجّلة في «الدواخل والخوارج» ----------
     أي حركة نقدية مرتبطة بطرف (عميل / مورد / شريك) تظهر في بروفايله
     وتُضاف إلى إجمالياته — بدون تسجيل مزدوج لأن المصدر واحد. */
  function partyLedger(type, name) {
    var res = { list: [], in: 0, out: 0, count: 0 };
    var nm = String(name || '').trim();
    if (!nm || !type) return res;
    var own = type === 'customer' ? getCustomers()
      : type === 'supplier' ? getSuppliers()
        : type === 'partner' ? getPartners() : [];
    var exists = own.some(function (x) { return String(x.name || '').trim() === nm; });
    var rows = [];
    try { rows = getLedger() || []; } catch (e) { rows = []; }
    rows.forEach(function (t, i) {
      var p = t.party || {};
      var pName = String(p.name || '').trim();
      if (pName !== nm) return;
      if (p.type && p.type !== type) return;
      if (!p.type && !exists) return;
      var amt = Number(t.amount || 0);
      if (!(amt > 0)) return;
      var isOut = t.type === 'out';
      res.list.push({
        key: 'led:' + i, date: t.date || '', desc: t.desc || '',
        note: t.note || '', amount: amt, type: isOut ? 'out' : 'in'
      });
      if (isOut) res.out += amt; else res.in += amt;
      res.count++;
    });
    res.list.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    return res;
  }

  function deriveSup(s) {
    var tx = s.tx || [];
    var incoming = 0, paid = 0, workSum = 0, paySum = 0, workCount = 0, payCount = 0;
    tx.forEach(function (t) {
      var inc = Number(t.incoming || 0);
      var pd = Number(t.paid || 0);
      incoming += inc;
      paid += pd;
      if (inc > 0) { workSum += inc; workCount++; }
      if (pd > 0) { paySum += pd; payCount++; }
    });
    var led = partyLedger('supplier', s.name);
    return {
      tx: tx,
      incoming: incoming + led.in,
      paid: paid + led.out,
      rest: (incoming + led.in) - (paid + led.out),
      txIn: incoming, txPaid: paid,
      workSum: workSum, workCount: workCount,
      paySum: paySum, payCount: payCount,
      ledIn: led.in, ledOut: led.out, ledList: led.list
    };
  }

  function signed(v) {
    v = Number(v || 0);
    return v < 0 ? '-' + money(Math.abs(v)) : money(v);
  }

  function renderSuppliers(filter) {
    var tbody = $('#suppliersTable tbody');
    if (!tbody) return;
    var all = getSuppliers();
    var reviewOnly = !!reviewFilter.suppliers;
    var list = all.map(function (s, i) { return { s: s, i: i }; });
    if (reviewOnly) list = list.filter(function (x) { return needsReviewOf(x.s); });
    var q = (filter || '').trim();
    if (q) {
      list = list.filter(function (x) {
        return (x.s.name || '').indexOf(q) > -1 ||
               (x.s.job || '').indexOf(q) > -1 ||
               (x.s.phone || '').indexOf(q) > -1;
      });
    }
    tbody.innerHTML = '';
    list.forEach(function (entry, n) {
      var s = entry.s, d = deriveSup(s);
      var tr = document.createElement('tr');
      tr.setAttribute('data-sup-idx', entry.i);
      tr.innerHTML =
        '<td>' + (n + 1) + '</td>' +
        '<td>' + esc(s.name) + reviewBadgeHtml(s) + '</td>' +
        '<td>' + esc(s.job || '—') + '</td>' +
        '<td>' + esc(s.phone || '—') + '</td>' +
        '<td class="amount">' + money(d.incoming) + '</td>' +
        '<td class="amount">' + money(d.paid) + '</td>' +
        '<td class="amount">' + signed(d.rest) + '</td>';
      tbody.appendChild(tr);
    });
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px">' +
        (reviewOnly ? 'مفيش موردين محتاجين مراجعة' : 'لا يوجد مورد مطابق للبحث') + '</td></tr>';
    }
    syncReviewFilterUI('suppliers', all);
    var c = $('#suppliersCount');
    if (c) c.textContent = list.length + ' مورد' + (reviewOnly ? ' (محتاج مراجعة)' : '');
  }

  function openSupplierProfile(i) {
    currentSupIdx = i;
    showView('supplier-profile');
  }

  function startSupplierEdit(idx) {
    var s = getSuppliers()[idx];
    if (!s || !supplierForm) { toast('المورد غير موجود', true); return; }
    var f = supplierForm.elements;
    supplierEditIdx = idx;
    f.name.value = s.name || '';
    f.job.value = s.job || '';
    f.phone.value = s.phone || '';
    f.address.value = s.address || '';
    f.note.value = s.note || '';
    showView('add-supplier');
    setSupplierFormMode(true);
    toast('وضع التعديل — عدّل البيانات ثم احفظ');
  }

  var supEditBtn = $('#supEditBtn');
  if (supEditBtn) supEditBtn.addEventListener('click', function () {
    var s = getSuppliers()[currentSupIdx];
    if (!s) { toast('المورد غير موجود', true); return; }
    openConfirm({
      title: 'تعديل بيانات المورد',
      message: 'هل أنت متأكد من أنك تريد تعديل بيانات المورد «' + (s.name || '') + '»؟',
      yes: 'نعم، تعديل',
      no: 'تراجع',
      onYes: function () { startSupplierEdit(currentSupIdx); }
    });
  });

  function updateSupTxCalc() {
    var list = getSuppliers();
    var s = list[currentSupIdx];
    if (!s) return;
    var d = deriveSup(s);
    var f = $('#supTxForm').elements;
    var inc = parseFloat(f.incoming.value) || 0;
    var pd = parseFloat(f.paid.value) || 0;
    f.tIn.value = money(d.incoming + inc);
    f.tPaid.value = money(d.paid + pd);
    f.tRest.value = signed(d.rest + inc - pd);
  }

  function renderSupplierProfile() {
    var list = getSuppliers();
    var s = list[currentSupIdx];
    if (!s) { showView('suppliers'); return; }
    var d = deriveSup(s);

    $('#supProfileTitle').textContent = 'كشف حساب: ' + (s.name || '');
    $('#supProfileSub').textContent = (s.job || '—') + (s.address ? ' • ' + s.address : '');
    var pill = $('#supProfilePhone');
    pill.textContent = s.phone || '—';
    pill.style.background = 'rgba(34,211,238,.14)';
    pill.style.borderColor = 'rgba(34,211,238,.45)';
    pill.style.color = '#67e8f9';

    $('#supProfileSummary').innerHTML =
      '<div class="summary-top">' +
        '<div><h3>ملخص كشف الحساب</h3><p>' + esc(s.name || '') + ' — ' + d.tx.length + ' حركة مسجّلة</p></div>' +
        '<div class="stat"><b>' + signed(d.rest) + '</b><small>' + (d.rest >= 0 ? 'مستحق للمورد' : 'متحصل / زائد') + '</small></div>' +
      '</div>' +
      '<div class="summary">' +
        '<div class="summary__box summary__box--in"><small>إجمالي المشتريات (الوارد)</small><b>' + money(d.incoming) + '</b></div>' +
        '<div class="summary__box summary__box--out"><small>إجمالي المدفوع للمورد</small><b>' + money(d.paid) + '</b></div>' +
        '<div class="summary__box summary__box--net"><small>الباقي / المستحق</small><b>' + signed(d.rest) + '</b></div>' +
      '</div>';

    renderSupTxTable(d);

    var f = $('#supTxForm');
    f.elements.date.value = todayISO();
    f.elements.no.value = String(d.tx.length + 1);
    f.elements.desc.value = '';
    f.elements.incoming.value = '';
    f.elements.paid.value = '';
    f.elements.note.value = '';
    if (f.elements.to) f.elements.to.value = '';
    if (f.elements.storeItemName) f.elements.storeItemName.value = '';
    if (f.elements.storeQty) f.elements.storeQty.value = '';
    if (f.elements.storePrice) f.elements.storePrice.value = '';
    if (typeof fillStoreSuggests === 'function') { try { fillStoreSuggests(); } catch (e) {} }
    fillPartyLists();
    $('#supTxError').hidden = true;
    updateSupTxCalc();

    var pf = $('#supPayForm');
    if (pf) {
      pf.elements.date.value = todayISO();
      pf.elements.amount.value = '';
      pf.elements.no.value = '';
      pf.elements.note.value = '';
    }
    var pe = $('#supPayError');
    if (pe) pe.hidden = true;
    updateSupPayCalc();
    renderSupLedger(d);
  }

  /* ---------- جدول حركات المورد مع التصنيف ---------- */
  function renderSupTxTable(d) {
    var rows = '', running = 0;
    (d.tx || []).forEach(function (t, i) {
      running += Number(t.incoming || 0) - Number(t.paid || 0);
      var isWork = Number(t.incoming || 0) > 0;
      var isPay = Number(t.paid || 0) > 0;
      if (supTxFilter === 'work' && !isWork) return;
      if (supTxFilter === 'pay' && !isPay) return;
      rows += '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(formatDate(t.date)) + '</td>' +
        '<td>' + esc(t.no || '—') + '</td>' +
        '<td>' + esc(t.desc || '—') +
          (isWork ? ' <span class="tag tag--in">شغل</span>' : '') +
          (isPay && !isWork ? ' <span class="tag tag--out">دفعة</span>' : '') +
        '</td>' +
        '<td>' + (t.to ? esc(t.to) : '—') + '</td>' +
        '<td>' + (t.work ? esc(t.work) : '—') + '</td>' +
        '<td class="amount">' + money(t.incoming) + '</td>' +
        '<td class="amount">' + money(t.paid) + '</td>' +
        '<td class="amount">' + signed(running) + '</td>' +
        '<td>' + (t.note ? esc(t.note) : '—') + '</td>' +
        '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-suptx="' + i + '">حذف</button></td>' +
        '</tr>';
    });
    if (!rows) {
      rows = '<tr><td colspan="11" style="text-align:center;color:var(--muted);padding:24px">' +
        (supTxFilter === 'work' ? 'لا توجد حركات شغل/توريد مسجّلة على هذا المورد.'
          : supTxFilter === 'pay' ? 'لا توجد دفعات مسجّلة على هذا المورد.'
            : 'لا توجد حركات على هذا المورد — أضف أول حركة من النموذج أعلاه.') + '</td></tr>';
    }
    var tb = $('#supTxTable tbody');
    if (tb) tb.innerHTML = rows;
    $$('#supTxFilter [data-sup-filter]').forEach(function (b) {
      var on = b.getAttribute('data-sup-filter') === supTxFilter;
      b.className = 'btn btn--sm ' + (on ? 'btn--primary' : 'btn--ghost');
    });
  }

  /* ---------- حساب الدفعة قبل الحفظ ---------- */
  function updateSupPayCalc() {
    var form = $('#supPayForm');
    if (!form) return;
    var s = getSuppliers()[currentSupIdx];
    if (!s) return;
    var d = deriveSup(s);
    var amt = parseFloat(form.elements.amount.value) || 0;
    form.elements.pRest.value = signed(Math.max(d.rest, 0));
    form.elements.pPaid.value = money(d.paid + amt);
    form.elements.pAfter.value = signed(d.rest - amt);
  }

  /* ---------- حركات الدواخل والخوارج المرتبطة بالمورد ---------- */
  function renderSupLedger(d) {
    var body = $('#supLedgerBody');
    if (!body) return;
    var list = (d && d.ledList) || [];
    if (!list.length) {
      body.innerHTML = '<p class="panel__hint">لا توجد حركات مرتبطة. أي مبلغ تسجّله في «الدواخل والخوارج» وتختار الطرف «مورد» وتكتب اسمه، يظهر هنا ويُحتسب في كشف الحساب.</p>';
      return;
    }
    var ops = list.map(function (o) {
      return {
        date: o.date, desc: o.desc || 'حركة من الدواخل والخوارج',
        src: 'الدواخل والخوارج', dir: o.type === 'out' ? 'out' : 'in',
        amount: o.amount, cash: true
      };
    });
    var supName = (currentSupIdx > -1 && getSuppliers()[currentSupIdx]) ? String(getSuppliers()[currentSupIdx].name || '').trim() : '';
    var stOps = supName ? storeOpsFor('supplier', supName) : [];
    var stHtml = stOps.length
      ? '<h4 class="link-sub" style="margin:14px 0 6px">حركات المخازن المرتبطة بهذا المورد (دواخل)</h4>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>التاريخ</th><th>البضاعة</th><th>الكمية</th><th>السعر للوحدة</th><th>الإجمالي</th><th>ملاحظة</th></tr></thead><tbody>' +
        stOps.map(function (o, i) {
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(formatDate(o.date)) + '</td><td>' + esc(o.item) + '</td><td>' + esc(o.qty) + '</td><td>' + money(o.price) + '</td><td class="amount pos">' + money(o.total) + '</td><td>' + esc(o.note || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '';
    body.innerHTML = '<p class="panel__note">إجمالي الحركات المرتبطة: دخل ' + money(d.ledIn) +
      ' — خارج ' + money(d.ledOut) + ' (' + list.length + ' حركة) — محتسبة داخل كشف الحساب أعلاه بدون تكرار.</p>' +
      opsTable(ops) + stHtml;
  }

  var supTxForm = $('#supTxForm');
  if (supTxForm) {
    supTxForm.addEventListener('input', updateSupTxCalc);
    supTxForm.addEventListener('change', updateSupTxCalc);
    supTxForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#supTxError');
      var fail = function (m) { errEl.textContent = m; errEl.hidden = false; };
      var f = supTxForm.elements;
      var date = f.date.value;
      var desc = String(f.desc.value || '').trim();
      var inc = parseFloat(f.incoming.value) || 0;
      var pd = parseFloat(f.paid.value) || 0;      var destType = f.destType ? f.destType.value : 'customer';
      var toName = String((f.to && f.to.value) || '').trim();
      var workName = String((f.work && f.work.value) || '').trim();
      var supStore = f.store ? String(f.store.value || '').trim() : '';
      var supItem = String((f.storeItemName && f.storeItemName.value) || '').trim();
      var supQty = parseFloat(f.storeQty ? f.storeQty.value : 0) || 0;
      var supPrice = parseFloat(f.storePrice ? f.storePrice.value : 0) || 0;

      if (!date) fail('الرجاء إدخال التاريخ');
      else if (!desc) fail('الرجاء إدخال البيان');
      else if (destType === 'store' && !supStore) fail('اختر المخزن اللي هتدخله البضاعة');
      else if (destType === 'store' && !supItem) fail('اكتب اسم البضاعة');
      else if (destType === 'store' && !(supQty > 0)) fail('أدخل كمية صحيحة أكبر من صفر');
      else if (!(inc > 0) && !(pd > 0) && destType !== 'store') fail('أدخل مبلغاً في الوارد أو المدفوع');
      else if (destType === 'customer' && toName && !workName) fail('الشغلانة إجبارية مع العميل — اخترها من شغلاناته أو اكتبها');
      else {
        var list = getSuppliers();
        var s = list[currentSupIdx];
        if (!s) return;
        var tx = (s.tx || []).slice();
        var storeTot = Math.round(supQty * supPrice);
        var isIncoming = destType === 'store' ? (inc > 0 ? inc : storeTot) : inc;
        tx.push({
          date: date,
          no: String(f.no.value || '').trim(),
          desc: desc,
          incoming: isIncoming,
          paid: pd,
          to: destType === 'store' ? '' : toName,
          work: destType === 'store' ? ('مخزن: ' + supStore) : workName,
          store: destType === 'store' ? supStore : '',
          note: String(f.note.value || '').trim()
        });
        tx.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
        s.tx = tx;
        saveSuppliers(list);

        /* ورد لمخزن: انشئ حركة دواخل في المخزن نفسه */
        if (destType === 'store') {
          var v = getStores();
          var docs = v.docs;
          docs.push({
            date: date, type: 'in', item: supItem, qty: supQty,
            price: supPrice, total: storeTot,
            partyType: 'supplier', partyName: s.name || '', work: '', note: desc,
            store: supStore, paid: 0, refund: 0
          });
          saveStores(v);
          if (typeof renderStores === 'function') { try { renderStores(); } catch (e2) {} }
        }
        renderSupplierProfile();
        toast(destType === 'store'
          ? 'اتسجّلت البضاعة «' + supItem + '» في «' + supStore + '» واتضافت لحساب المورد — الباقي: ' + signed(deriveSup(s).rest)
          : 'تمت إضافة الحركة — الباقي: ' + signed(deriveSup(s).rest));
      }
    });

    /* إظهار/إخفاء حقول الوجهة (عميل / مخزن) */
    var supDestSel = $('#supDestType');
    if (supDestSel) supDestSel.addEventListener('change', function () {
      var isStore = this.value === 'store';
      var tw = $('#supToWrap'), ww = $('#supWorkWrap'), sw = $('#supStoreWrap'), pr = $('#supStorePriceRow');
      if (tw) tw.hidden = isStore;
      if (ww) ww.hidden = isStore;
      if (sw) sw.hidden = !isStore;
      if (pr) pr.hidden = !isStore;
      if (isStore && typeof fillStoreSuggests === 'function') { try { fillStoreSuggests(); } catch (e) {} }
    });
    supDestSel && supDestSel.dispatchEvent(new Event('change'));
  }

  /* ---------- تصنيف حركات المورد (الكل / الشغل / الدفعات) ---------- */
  var supTxFilter = 'all';

  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-sup-filter]') : null;
    if (!b) return;
    supTxFilter = b.getAttribute('data-sup-filter') || 'all';
    var s = getSuppliers()[currentSupIdx];
    if (s) renderSupTxTable(deriveSup(s));
  });

  /* ---------- حفظ دفعة للمورد (بدون توريد) ---------- */
  var supPayForm = $('#supPayForm');
  if (supPayForm) {
    supPayForm.addEventListener('input', function () {
      var pe = $('#supPayError');
      if (pe) pe.hidden = true;
      updateSupPayCalc();
    });
    supPayForm.addEventListener('change', updateSupPayCalc);
    supPayForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#supPayError');
      var fail = function (m) { if (errEl) { errEl.textContent = m; errEl.hidden = false; } };
      var f = supPayForm.elements;
      var date = f.date.value;
      var amt = parseFloat(f.amount.value);
      var note = String(f.note.value || '').trim();
      if (!date) return fail('الرجاء إدخال تاريخ الدفعة');
      if (!(amt > 0)) return fail('أدخل مبلغاً صحيحاً أكبر من صفر');
      if (errEl) errEl.hidden = true;

      var list = getSuppliers();
      var s = list[currentSupIdx];
      if (!s) return;
      var tx = (s.tx || []).slice();
      tx.push({
        date: date,
        no: String(f.no.value || '').trim(),
        desc: note || 'دفعة نقدية للمورد',
        incoming: 0,
        paid: amt,
        kind: 'payment',
        to: '',
        work: '',
        note: note
      });
      tx.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      s.tx = tx;
      saveSuppliers(list);
      renderSupplierProfile();
      toast('تم تسجيل دفعة ' + money(amt) + ' للمورد — الباقي: ' + signed(deriveSup(s).rest));
    });
  }

  /* ---------- شغلانات العميل المحدّد في توريد المورد ---------- */
  function customerWorksNamed(name) {
    name = String(name || '').trim();
    if (!name) return [];
    var c = getCustomers().filter(function (x) { return String(x.name || '').trim() === name; })[0];
    if (!c) return [];
    return uniqueWorks(c.sends || []).concat(WORK_SUGGESTIONS)
      .filter(function (v, i, a) { return a.indexOf(v) === i; });
  }

  var supToEl = $('#supToInput'), supWorkEl = $('#supWorkInput'), supWorkPop = $('#supWorkSuggest');
  if (supWorkEl && supWorkPop) {
    var showSupWorkSuggest = function () {
      var to = supToEl ? supToEl.value : '';
      var q = String(supWorkEl.value || '').trim();
      var pool = customerWorksNamed(to);
      if (!pool.length) pool = WORK_SUGGESTIONS.slice();
      var items = worksMatching(q, pool);
      renderSuggest(supWorkPop, items, function (v) {
        supWorkEl.value = v;
        supWorkPop.hidden = true;
      }, q);
      if (q && !items.some(function (v) { return v === q; })) {
        var add = document.createElement('button');
        add.type = 'button';
        add.className = 'suggest-add';
        add.innerHTML = '＋ إضافة «' + esc(q) + '» كشغلانة جديدة';
        add.addEventListener('mousedown', function (e) { e.preventDefault(); });
        add.addEventListener('click', function () { supWorkPop.hidden = true; if (supWorkEl.focus) supWorkEl.focus(); });
        supWorkPop.appendChild(add);
      }
      supWorkPop.hidden = false;
    };
    supWorkEl.addEventListener('input', showSupWorkSuggest);
    supWorkEl.addEventListener('focus', showSupWorkSuggest);
    supWorkEl.addEventListener('blur', function () { setTimeout(function () { supWorkPop.hidden = true; }, 160); });
    if (supToEl) supToEl.addEventListener('change', function () {
      if (document.activeElement === supWorkEl) showSupWorkSuggest();
    });
  }

  /* إضافة مورد */
  var supplierEditIdx = -1;   /* >= 0 يعني النموذج في وضع التعديل */

  function setSupplierFormMode(isEdit) {
    var view = $('#view-add-supplier');
    if (!view || !supplierForm) return;
    var h2 = view.querySelector('h2');
    var sub = view.querySelector('.page-head__title p');
    var submit = supplierForm.querySelector('button[type="submit"]');
    if (h2) h2.textContent = isEdit ? 'تعديل مورد' : 'إضافة مورد';
    if (sub) sub.textContent = isEdit
      ? 'عدّل البيانات ثم اضغط «حفظ التعديلات»'
      : 'أدخل بيانات المورد — الحقول المعلّمة بـ * إلزامية';
    if (submit) {
      submit.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> ' +
        (isEdit ? 'حفظ التعديلات' : 'حفظ المورد');
    }
  }

  function prepareSupplierView() {
    if (supplierEditIdx >= 0) { setSupplierFormMode(true); return; }
    if (supplierForm) supplierForm.reset();
    var err = $('#supplierFormError');
    if (err) err.hidden = true;
    setSupplierFormMode(false);
  }

  var supplierForm = $('#supplierForm');
  if (supplierForm) {
    supplierForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#supplierFormError');
      var f = supplierForm.elements;
      var miss = [];
      [['name', 'sname', 'اسم المورد'], ['job', 'job', 'المهنة / التخصص'], ['phone', 'sphone', 'رقم التلفون']]
        .forEach(function (x) {
          var w = document.querySelector('[data-field="' + x[1] + '"]');
          if (!String(f[x[0]].value || '').trim()) {
            miss.push(x[2]);
            if (w) w.classList.add('is-missing');
          } else if (w) {
            w.classList.remove('is-missing');
          }
        });
      if (miss.length) {
        errEl.textContent = 'الرجاء إكمال الحقول التالية: ' + miss.join('، ');
        errEl.hidden = false;
        return;
      }
      errEl.hidden = true;
      var list = getSuppliers();
      var entry = {
        name: String(f.name.value).trim(),
        job: String(f.job.value).trim(),
        phone: String(f.phone.value).trim(),
        address: String(f.address.value || '').trim(),
        note: String(f.note.value || '').trim(),
        tx: []
      };

      /* وضع التعديل: نستبدل في مكانه مع الحفاظ على الحركات */
      if (supplierEditIdx >= 0 && list[supplierEditIdx]) {
        entry.tx = list[supplierEditIdx].tx || [];
        list[supplierEditIdx] = entry;
        var backIdx = supplierEditIdx;
        supplierEditIdx = -1;
        saveSuppliers(list);
        supplierForm.reset();
        setSupplierFormMode(false);
        currentSupIdx = backIdx;
        showView('supplier-profile');
        toast('تم حفظ تعديلات المورد ✓');
        return;
      }

      list.unshift(entry);
      saveSuppliers(list);
      supplierForm.reset();
      showView('suppliers');
      toast('تمت إضافة المورد «' + list[0].name + '» بنجاح');
    });
    supplierForm.addEventListener('input', function (e) {
      var w = e.target.closest ? e.target.closest('.field.is-missing') : null;
      if (w) w.classList.remove('is-missing');
      var err = $('#supplierFormError');
      if (err) err.hidden = true;
    });
  }

  var supDeleteBtn = $('#supDeleteBtn');
  if (supDeleteBtn) {
    supDeleteBtn.addEventListener('click', function () {
      var s = getSuppliers()[currentSupIdx];
      if (!s) { toast('المورد غير موجود', true); return; }
      openConfirm({
        title: 'حذف المورد',
        message: 'هل تريد حذف المورد «' + (s.name || '') + '»؟ الحذف نهائي وسيُحذف كشف حسابه كاملاً — سيُطلب كلمة المرور.',
        yes: 'نعم، حذف نهائي',
        no: 'تراجع',
        password: true,
        onYes: function () {
          var list = getSuppliers();
          if (!list[currentSupIdx]) { toast('المورد غير موجود', true); return; }
          var name = list[currentSupIdx].name || '';
          list.splice(currentSupIdx, 1);
          saveSuppliers(list);
          renderSuppliers($('#supplierSearch') ? $('#supplierSearch').value : '');
          showView('suppliers');
          toast('تم حذف المورد «' + name + '» وكل حركاته');
        }
      });
    });
  }

  /* ---------- تصدير كشف حساب المورد (Excel / PDF) ---------- */
  function supplierProfileSheets(s) {
    var d = deriveSup(s);
    var info = [
      ['البيان', 'القيمة'],
      ['اسم المورد', s.name || ''],
      ['المهنة', s.job || ''],
      ['رقم التلفون', s.phone || ''],
      ['العنوان', s.address || ''],
      ['عدد الحركات', d.tx.length]
    ];
    var sum = [
      ['البند', 'المبلغ'],
      ['إجمالي المشتريات (الوارد)', d.incoming],
      ['إجمالي المدفوع للمورد', d.paid],
      ['الباقي / المستحق', d.rest]
    ];
    var tx = [['التاريخ', 'رقم الإيصال', 'البيان', 'الشغلانة', 'ورّد إلى', 'الوارد', 'المدفوع', 'الباقي', 'ملاحظات']];
    var running = 0;
    d.tx.forEach(function (t) {
      running += Number(t.incoming || 0) - Number(t.paid || 0);
      tx.push([formatDate(t.date), t.no || '', t.desc || '', t.work || '', t.to || '',
        Number(t.incoming || 0), Number(t.paid || 0), running, t.note || '']);
    });
    (d.ledList || []).forEach(function (o) {
      var amt = Number(o.amount || 0);
      running += (o.type === 'out' ? -amt : amt);
      tx.push([formatDate(o.date), '', o.desc || 'حركة من الدواخل والخوارج', '', '',
        o.type === 'in' ? amt : 0, o.type === 'out' ? amt : 0, running, 'الدواخل والخوارج']);
    });
    var who = s.name || '';
    return [
      { name: 'بيانات المورد', title: 'بيانات المورد', subtitle: who, rows: info, widths: [28, 46] },
      { name: 'الملخص', title: 'الملخص المالي', subtitle: who, rows: sum, widths: [40, 22], moneyCols: [1], totalRow: false },
      { name: 'الحركات', title: 'كشف حركات المورد', subtitle: who + ' — ' + d.tx.length + ' حركة', rows: tx, widths: [16, 12, 34, 22, 24, 16, 16, 16, 30], moneyCols: [5, 6, 7], totalRow: false }
    ];
  }

  function supplierProfileReport(s) {
    var d = deriveSup(s);
    var rows = [
      ['اسم المورد', s.name || ''],
      ['المهنة', s.job || ''],
      ['الهاتف', s.phone || ''],
      ['العنوان', s.address || ''],
      ['عدد الحركات', d.tx.length],
      ['إجمالي المشتريات (الوارد)', d.incoming],
      ['إجمالي المدفوع للمورد', d.paid],
      ['الباقي / المستحق', signed(d.rest)]
    ];
    d.tx.forEach(function (t, i) {
      rows.push(['حركة ' + (i + 1) + ' — ' + (t.desc || ''), Number(t.incoming || 0), Number(t.paid || 0)]);
    });
    return {
      title: 'كشف حساب مورد: ' + (s.name || ''),
      subtitle: orgReportName() + ' — ' + new Date().toLocaleDateString('ar-EG'),
      columns: ['البند', 'الوارد', 'المدفوع'],
      moneyCols: [1, 2],
      totalRow: false,
      rows: rows,
      summary: [
        { label: 'الوارد', value: money(d.incoming) },
        { label: 'المدفوع', value: money(d.paid) },
        { label: 'الباقي', value: signed(d.rest) }
      ]
    };
  }

  var supExcelBtn = $('#supExcelBtn');
  if (supExcelBtn) supExcelBtn.addEventListener('click', function () {
    var s = getSuppliers()[currentSupIdx];
    if (!s) { toast('المورد غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    try {
      var bytes = ExportKit.buildXlsx(supplierProfileSheets(s));
      openExportModal('supplier-' + safeFileName(s.name) + '-' + exportStamp() + '.xlsx', MIME_XLSX, bytes);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var supPdfBtn = $('#supPdfBtn');
  if (supPdfBtn) supPdfBtn.addEventListener('click', function () {
    var s = getSuppliers()[currentSupIdx];
    if (!s) { toast('المورد غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    if (!ExportKit.hasCanvas()) { toast('تصدير PDF يحتاج متصفحاً حقيقياً', true); return; }
    try {
      var pdf = sheetsToPdf(supplierProfileSheets(s));
      if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
      openExportModal('supplier-' + safeFileName(s.name) + '-' + exportStamp() + '.pdf', MIME_PDF, pdf);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  /* حذف حركة من كشف حساب المورد */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-del-suptx]') : null;
    if (!btn) return;
    var i = Number(btn.getAttribute('data-del-suptx'));
    var list = getSuppliers();
    var s = list[currentSupIdx];
    if (!s || !s.tx || !s.tx[i]) return;
    s.tx.splice(i, 1);
    saveSuppliers(list);
    renderSupplierProfile();
    toast('تم حذف الحركة — الباقي: ' + signed(deriveSup(s).rest));
  });

  /* بحث الموردين */
  var supplierSearch = $('#supplierSearch');
  if (supplierSearch) {
    supplierSearch.addEventListener('input', function () { renderSuppliers(this.value); });
  }

  /* فتح كشف حساب المورد */
  var suppliersBody = $('#suppliersTable tbody');
  if (suppliersBody) {
    suppliersBody.addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-sup-idx]');
      if (tr) openSupplierProfile(Number(tr.getAttribute('data-sup-idx')));
    });
  }

  /* ---------- الإعدادات: تغيير كلمة المرور ---------- */
  var pwdForm = $('#passwordForm');
  if (pwdForm) {
    pwdForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#pwdFormError');
      var data = new FormData(pwdForm);
      var current = String(data.get('current') || '');
      var next = String(data.get('next') || '');
      var confirm = String(data.get('confirm') || '');

      function fail(msg) { err.textContent = msg; err.hidden = false; }

      if (current !== getPassword()) return fail('كلمة المرور الحالية غير صحيحة');
      if (!/^\d{4,8}$/.test(next)) return fail('كلمة المرور الجديدة يجب أن تكون من 4 إلى 8 أرقام');
      if (next !== confirm) return fail('كلمتا المرور الجديدتان غير متطابقتين');

      setPassword(next);
      err.hidden = true;
      pwdForm.reset();
      renderSectionLocks();
      toast('تم تحديث كلمة المرور بنجاح');
    });

    pwdForm.addEventListener('input', function () { $('#pwdFormError').hidden = true; });
  }

  var relock = $('#relockBtn');
  if (relock) {
    relock.addEventListener('click', function () {
      Object.keys(unlocked).forEach(function (k) { delete unlocked[k]; });
      toast('تم قفل الأقسام المحمية مرة أخرى');
    });
  }

  var sectionLocksListEl = $('#sectionLocksList');
  if (sectionLocksListEl) {
    sectionLocksListEl.addEventListener('change', function (e) {
      var cb = e.target && e.target.closest ? e.target.closest('[data-lock-enabled]') : null;
      if (!cb) return;
      var row = cb.closest ? cb.closest('.lock-row') : null;
      var input = row ? row.querySelector('[data-lock-pass]') : null;
      if (input) input.disabled = !cb.checked;
    });
  }
  var saveSectionLocksBtn = $('#saveSectionLocks');
  if (saveSectionLocksBtn) saveSectionLocksBtn.addEventListener('click', saveSectionLocksFromUI);
  var resetSectionLocksBtn = $('#resetSectionLocks');
  if (resetSectionLocksBtn) {
    resetSectionLocksBtn.addEventListener('click', function () {
      saveSectionLocks(JSON.parse(JSON.stringify(DEFAULT_LOCKED)));
      renderSectionLocks();
      renderHomeStats();
      toast('تمت استعادة أقفال الأقسام الافتراضية');
    });
  }

  /* ---------- تنبيهات (قابلة للإغلاق بـ × والسحب للجنب) ---------- */
  var toastTimer = null;
  var toastClosedMsg = '', toastClosedAt = 0;
  /* الإخفاء مضمون: نشيل show ونضيف is-hidden (visibility:hidden) كمان،
     عشان أي قاعدة CSS تانية أو ثيم مختلف ما يخلّيش الإشعار ظاهر بالغلط. */
  function hideToast(manual) {
    var el = $('#toast');
    if (!el) return;
    clearTimeout(toastTimer);
    var span = el.querySelector('span');
    if (manual) { toastClosedMsg = span ? span.textContent : ''; toastClosedAt = Date.now(); }
    el.classList.remove('show', 'is-dragging', 'is-error');
    el.classList.add('is-hidden');
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--tx', '0px');
    el.style.setProperty('--ty', '0px');
  }
  var TOAST_MS = 10000;   /* الإشعار يختفي لوحده بعد 10 ثواني */
  function toast(msg, isError) {
    var el = $('#toast');
    if (!el) return;
    var span = el.querySelector('span');
    /* لو المستخدم قفل نفس الرسالة بنفسه دلوقتي، ما نرجّعهاش تاني فوراً
       (كان بيحصل إن زر × يقفلها ويرجع يعرضها نفس الحدث) */
    if (msg === toastClosedMsg && Date.now() - toastClosedAt < 900) return;
    var showing = el.classList.contains('show');
    var same = showing && span && span.textContent === msg;
    if (span) span.textContent = msg;
    /* الألوان من CSS حسب الثيم (ليل/نهار) — مش inline، عشان التباين يفضل واضح */
    if (isError) el.classList.add('is-error'); else el.classList.remove('is-error');
    el.classList.remove('is-hidden');
    el.style.setProperty('--tx', '0px');
    el.style.setProperty('--ty', '0px');
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    /* نفس الرسالة وهي ظاهرة ما بتجدّدش العدّاد — عشان تختفي بعد 10ث مهما اتكررت */
    if (!same) {
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { hideToast(false); }, TOAST_MS);
    }
  }
  /* متاحة للمكوّنات المستقلة (بوابة الدخول، فترة التصدير) */
  try { window.toast = toast; } catch (e) {}

  (function wireToast() {
    var el = $('#toast');
    if (!el) return;
    var close = $('#toastClose');
    function closeToast(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      hideToast(true);
    }
    if (close) {
      close.addEventListener('click', closeToast);
      /* على الموبايل ممكن الـclick يتلغي بعد لمسة/سحب؛ نقفل برضه على pointerup و touchend */
      close.addEventListener('pointerup', closeToast);
      close.addEventListener('touchend', closeToast);
      /* نمنع السحب/الضغط على الإشعار نفسه لما نضغط زر × */
      close.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      close.addEventListener('touchstart', function (e) { e.stopPropagation(); });
    }
    el.addEventListener('click', function (e) {
      if (e.target.closest('#toastClose, .toast__x')) { closeToast(e); return; }
      if (el.dataset.dragged === '1') { el.dataset.dragged = ''; return; }
      hideToast(false);
    });
    var startX = 0, startY = 0, tx = 0, ty = 0, dragging = false;
    el.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.toast__x')) return;
      dragging = true;
      startX = e.clientX - tx; startY = e.clientY - ty;
      el.classList.add('is-dragging');
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      tx = e.clientX - startX; ty = e.clientY - startY;
      el.style.setProperty('--tx', tx + 'px');
      el.style.setProperty('--ty', ty + 'px');
      if (Math.abs(tx) + Math.abs(ty) > 8) el.dataset.dragged = '1';
    });
    function endDrag() {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      /* سحب بعيد = إخفاء، وإلا يرجع مكانه */
      var far = Math.abs(tx) > 140 || Math.abs(ty) > 140;
      if (far) {
        hideToast(false);
        tx = 0; ty = 0;
        el.style.setProperty('--tx', '0px');
        el.style.setProperty('--ty', '0px');
      } else {
        tx = 0; ty = 0;
        el.style.setProperty('--tx', '0px');
        el.style.setProperty('--ty', '0px');
      }
      setTimeout(function () { el.dataset.dragged = ''; }, 60);
    }
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    /* طبقة إغلاق مبكرة: × تقفل الإشعار قبل أي معالج آخر (بوابة المشاهد
       أو أي كود تاني) ممكن يعيد فتحه بنفس الرسالة. */
    function captureClose(e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('#toastClose, .toast__x')) return;
      if (e.preventDefault) e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      hideToast(true);
    }
    document.addEventListener('click', captureClose, true);
    document.addEventListener('pointerup', captureClose, true);
    document.addEventListener('touchend', captureClose, true);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') hideToast(true);
    });
  })();

  /* ---------- الساعة والتواريخ (12 ساعة + هجري وميلادي) ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }

  var TZ_CAIRO = 'Africa/Cairo';

  function fmt12(d) {
    try {
      return new Intl.DateTimeFormat('ar-EG', {
        timeZone: TZ_CAIRO, hour: 'numeric', minute: '2-digit', hour12: true
      }).format(d);
    } catch (e) {}
    var h = d.getHours();
    var ap = h < 12 ? 'ص' : 'م';
    h = h % 12;
    if (h === 0) h = 12;
    return h + ':' + pad(d.getMinutes()) + ' ' + ap;
  }

  /* تاريخ ميلادي وهجري بتوقيت القاهرة */
  function cairoParts(d) {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ_CAIRO, year: 'numeric', month: '2-digit', day: '2-digit'
      }).format(d);
    } catch (e) {
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    }
  }

  function fmtHijri(d) {
    var opts = { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: TZ_CAIRO };
    var tries = ['ar-SA-u-ca-islamic-umalqura-nu-latn', 'ar-SA-u-ca-islamic-nu-latn'];
    for (var i = 0; i < tries.length; i++) {
      try {
        var t = new Intl.DateTimeFormat(tries[i], opts).format(d);
        return /هـ$/.test(t) ? t : t + ' هـ';
      } catch (e) {}
    }
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' هـ';
  }

  function fmtGreg(d) {
    var opts = { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ_CAIRO };
    var tries = ['ar-IQ-u-ca-gregory-nu-latn', 'ar-u-ca-gregory-nu-latn'];
    for (var i = 0; i < tries.length; i++) {
      try {
        var t = new Intl.DateTimeFormat(tries[i], opts).format(d);
        return /م$/.test(t) ? t : t + ' م';
      } catch (e) {}
    }
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' م';
  }

  function tick() {
    var d = new Date();
    var c = $('#clockTop') || $('#clock');
    if (c) c.textContent = fmt12(d);
    var g = $('#dateTop') || $('#dateGreg');
    if (g) g.textContent = fmtGreg(d);
    var h = $('#hijriTop') || $('#dateHijri');
    if (h) h.textContent = fmtHijri(d);
  }
  tick();
  setInterval(tick, 20000);

  /* ---------- الوضع الليلي / النهاري ---------- */
  var KEY_THEME = 'app_theme';
  function applyTheme(theme) {
    var t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    var ic = $('#themeIcon');
    if (ic) ic.setAttribute('href', t === 'light' ? '#ic-sun' : '#ic-moon');
    var btn = $('#themeBtn');
    if (btn) btn.title = t === 'light' ? 'الوضع نهاري — اضغط لليل' : 'الوضع ليلي — اضغط للنهار';
    /* لون شريط المتصفح/الجوال يتبع الوضع عشان ما يبقاش إطار داكن فوق شاشة فاتحة */
    var metaColor = document.querySelector('meta[name="theme-color"]');
    if (metaColor) metaColor.setAttribute('content', t === 'light' ? '#f4f6fb' : '#0b1220');
    var metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) metaScheme.setAttribute('content', t === 'light' ? 'light' : 'dark');
  }
  try { applyTheme(localStorage.getItem(KEY_THEME) || 'dark'); } catch (e) { applyTheme('dark'); }
  var themeBtn = $('#themeBtn');
  if (themeBtn) themeBtn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    try { localStorage.setItem(KEY_THEME, next); } catch (e) {}
    applyTheme(next);
    toast(next === 'light' ? 'الوضع النهاري ✓' : 'الوضع الليلي ✓');
  });

  /* ============================================================
     القائمة الجانبية — تنقل دائم مع حالة نشطة وطي على الكمبيوتر
     وقائمة منسدلة على الموبايل. الاختيار محفوظ على الجهاز.
     ============================================================ */
  var KEY_SIDEBAR = 'app_sidebar_state';

  function sidebarCollapsedPref() {
    try { return localStorage.getItem(KEY_SIDEBAR) === 'collapsed'; } catch (e) { return false; }
  }

  function setSidebarCollapsed(collapsed) {
    var side = $('#sidebar');
    if (!side) return;
    side.classList.toggle('is-collapsed', !!collapsed);
    document.documentElement.setAttribute('data-sidebar', collapsed ? 'collapsed' : 'expanded');
    var btn = $('#sidebarCollapse');
    if (btn) {
      btn.title = collapsed ? 'توسيع القائمة' : 'طي القائمة';
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
    try { localStorage.setItem(KEY_SIDEBAR, collapsed ? 'collapsed' : 'expanded'); } catch (e) {}
  }

  function setSidebarMobile(open) {
    var side = $('#sidebar'), ov = $('#sidebarOverlay'), btn = $('#sidebarToggle');
    if (!side) return;
    side.classList.toggle('is-mobile-open', !!open);
    if (ov) ov.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function syncSidebar(id) {
    if (!$('#sidebar')) return;
    /* الصفحات الفرعية بتنوّر القسم الأب بتاعها */
    var parent = {
      profile: 'customers',
      'supplier-profile': 'suppliers',
      'partner-profile': 'partners',
      'member-profile': 'associations'
    };
    var active = parent[id] || id;
    $$('.navlink[data-nav]').forEach(function (b) {
      var on = b.getAttribute('data-nav') === active;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  safeRun(function () {
    var side = $('#sidebar');
    if (!side) return;
    setSidebarCollapsed(sidebarCollapsedPref());
    var collapseBtn = $('#sidebarCollapse');
    if (collapseBtn) collapseBtn.addEventListener('click', function () {
      setSidebarCollapsed(!side.classList.contains('is-collapsed'));
    });
    var toggle = $('#sidebarToggle');
    if (toggle) toggle.addEventListener('click', function () {
      setSidebarMobile(!side.classList.contains('is-mobile-open'));
    });
    var ov = $('#sidebarOverlay');
    if (ov) ov.addEventListener('click', function () { setSidebarMobile(false); });
    var closeBtn = $('#sidebarClose');
    if (closeBtn) closeBtn.addEventListener('click', function () { setSidebarMobile(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setSidebarMobile(false);
    });
    syncSidebar('home');
  }, 'القائمة الجانبية');

  /* ============================================================
     لوحة التحكم — مؤشرات سريعة + حركة مالية + مخازن + أحدث العمليات
     كل الأرقام محسوبة من نفس بيانات التطبيق (بدون بيانات تجريبية).
     ============================================================ */
  var DASH_MONTHS = 6;

  function dashPad(n) { return (n < 10 ? '0' : '') + n; }

  function dashMonthKeys(count) {
    var out = [], now = new Date(), y = now.getFullYear(), m = now.getMonth();
    for (var i = count - 1; i >= 0; i--) {
      var d = new Date(y, m - i, 1);
      out.push(d.getFullYear() + '-' + dashPad(d.getMonth() + 1));
    }
    return out;
  }

  function dashLedgerList() {
    var list = [];
    try { list = getLedger(); } catch (e) { list = []; }
    try { if (ledgerAutoOn()) list = list.concat(autoCashOps() || []); } catch (e2) {}
    return list;
  }

  function dashTotals() {
    var customers = [];
    try { customers = getCustomers(); } catch (e) { customers = []; }
    var collected = 0, dues = 0, lateCount = 0;
    customers.forEach(function (c) {
      try {
        var d = derive(c);
        collected += Number(d.down || 0) + Number(d.paid || 0);
        dues += Math.max(Number(d.rest || 0), 0);
      } catch (e) {}
    });
    customers.forEach(function (c) { try { if (Number(derive(c).rest || 0) > 0) lateCount++; } catch (e) {} });
    var ledger = { inc: 0, out: 0 };
    try { ledger = ledgerTotals(); } catch (e) {}
    var suppliers = 0;
    try { suppliers = getSuppliers().length; } catch (e) {}
    return { customers: customers.length, suppliers: suppliers, collected: collected, dues: dues, dueCount: lateCount, inc: ledger.inc, out: ledger.out };
  }

  function renderDashKpis() {
    var box = $('#dashKpis');
    if (!box) return;
    var t = dashTotals();
    var kpis = [
      { go: 'customers', tone: 'blue', icon: '#ic-users', label: 'إجمالي العملاء', value: fmt(t.customers), hint: t.suppliers + ' مورد مسجل' },
      { go: 'collection', tone: 'green', icon: '#ic-coins', label: 'إجمالي التحصيلات', value: money(t.collected), hint: 'مقدم + تحصيل' },
      { go: 'ledger', tone: 'red', icon: '#ic-wallet', label: 'إجمالي المصروفات', value: money(t.out), hint: 'دواخل وخوارج' },
      { go: 'collection', tone: 'amber', icon: '#ic-alert', label: 'إجمالي المستحقات', value: money(t.dues), hint: t.dueCount ? (t.dueCount + ' عميل عليه متبقي') : 'لا يوجد متبقي' }
    ];
    box.innerHTML = kpis.map(function (k) {
      return '<button type="button" class="kpi kpi--' + k.tone + '" data-go="' + k.go + '">' +
        '<span class="kpi__icon"><svg viewBox="0 0 24 24" class="ico"><use href="' + k.icon + '"/></svg></span>' +
        '<span class="kpi__body"><span class="kpi__label">' + k.label + '</span>' +
        '<b class="kpi__value">' + k.value + '</b>' +
        '<span class="kpi__hint">' + esc(k.hint) + '</span></span>' +
        '</button>';
    }).join('');
  }

  function dashSeries() {
    var keys = dashMonthKeys(DASH_MONTHS);
    var map = {};
    keys.forEach(function (k) { map[k] = { in: 0, out: 0 }; });
    try {
      getCustomers().forEach(function (c) {
        (Array.isArray(c.payments) ? c.payments : []).forEach(function (p) {
          var k = String(p && p.date || '').slice(0, 7);
          if (map[k]) map[k].in += Number(p.amount || 0);
        });
      });
    } catch (e) {}
    dashLedgerList().forEach(function (t) {
      var k = String(t && t.date || '').slice(0, 7);
      if (!map[k]) return;
      var a = Number(t.amount || 0);
      if (t.type === 'out') map[k].out += a; else map[k].in += a;
    });
    return keys.map(function (k) { return { key: k, label: monthLabel(k), in: map[k].in, out: map[k].out }; });
  }

  function renderDashChart() {
    var box = $('#dashChart');
    if (!box) return;
    var data = dashSeries();
    var max = 0;
    data.forEach(function (d) { max = Math.max(max, d.in, d.out); });
    if (!(max > 0)) max = 1;
    var W = 640, H = 210, padT = 14, padB = 26;
    var innerH = H - padT - padB;
    var groupW = W / data.length;
    var barW = Math.min(24, Math.max(10, groupW / 3.6));
    var grid = '', bars = '', labels = '';
    for (var g = 0; g <= 3; g++) {
      var y = padT + innerH - (innerH * g / 3);
      grid += '<line x1="0" y1="' + y.toFixed(1) + '" x2="' + W + '" y2="' + y.toFixed(1) + '" class="chart__grid"/>';
    }
    data.forEach(function (d, i) {
      var cx = groupW * i + groupW / 2;
      var hIn = innerH * (d.in / max);
      var hOut = innerH * (d.out / max);
      bars += '<g class="chart__group"><title>' + esc(d.label) + ' — داخل ' + money(d.in) + ' · خارج ' + money(d.out) + '</title>' +
        '<rect x="' + (cx - barW - 3).toFixed(1) + '" y="' + (padT + innerH - hIn).toFixed(1) + '" width="' + barW.toFixed(1) +
          '" height="' + Math.max(hIn, 2).toFixed(1) + '" rx="' + Math.min(6, barW / 2).toFixed(1) + '" class="chart__bar chart__bar--in"/>' +
        '<rect x="' + (cx + 3).toFixed(1) + '" y="' + (padT + innerH - hOut).toFixed(1) + '" width="' + barW.toFixed(1) +
          '" height="' + Math.max(hOut, 2).toFixed(1) + '" rx="' + Math.min(6, barW / 2).toFixed(1) + '" class="chart__bar chart__bar--out"/>' +
        '</g>';
      labels += '<text x="' + cx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="chart__label">' + esc(d.label) + '</text>';
    });
    var empty = !data.some(function (d) { return d.in > 0 || d.out > 0; });
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart__svg" role="presentation">' + grid + bars + labels + '</svg>' +
      (empty ? '<p class="chart__empty">لا توجد حركات مالية بعد — أول ما تضيف تحصيلاً أو حركة مالية يظهر الرسم هنا.</p>' : '');
  }

  function renderDashStores() {
    var box = $('#dashStores');
    if (!box) return;
    var data = { stores: [], docs: [] };
    try { data = getStores(); } catch (e) {}
    var docs = Array.isArray(data.docs) ? data.docs : [];
    var names = Array.isArray(data.stores) ? data.stores : [];
    if (!docs.length) {
      box.innerHTML = '<div class="empty-state"><span class="empty-state__icon"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-box"/></svg></span>' +
        '<b>لا توجد حركات مخزن بعد</b><p>سجّل أول توريد أو صرف من صفحة المخازن.</p>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-go="stores">فتح المخازن</button></div>';
      return;
    }
    var items = {};
    docs.forEach(function (d) { if (d && d.item) items[String(d.item).trim()] = 1; });
    var rows = names.map(function (name) {
      var t = { inQty: 0, outQty: 0, netQty: 0, count: 0 };
      try { t = storeTotals(name); } catch (e) {}
      return '<div class="store-row"><span class="store-row__name">' + esc(name) + '</span>' +
        '<span class="store-row__meta">' + t.count + ' حركة</span>' +
        '<b class="store-row__qty' + (t.netQty < 0 ? ' neg' : '') + '">' + fmt(t.netQty) + '</b></div>';
    }).join('');
    box.innerHTML = '<div class="store-kpis">' +
      '<div><small>المخازن</small><b>' + names.length + '</b></div>' +
      '<div><small>الأصناف</small><b>' + Object.keys(items).length + '</b></div>' +
      '<div><small>الحركات</small><b>' + docs.length + '</b></div>' +
      '</div><div class="store-list">' + rows + '</div>';
  }

  function renderDashRecent() {
    var tbody = $('#dashRecent');
    if (!tbody) return;
    var rows = [];
    try {
      getCustomers().forEach(function (c) {
        (Array.isArray(c.payments) ? c.payments : []).forEach(function (p) {
          rows.push({
            date: String(p && p.date || ''),
            title: 'تحصيل من ' + (c.name || 'عميل'),
            type: 'in',
            amount: Number(p.amount || 0),
            go: 'collection'
          });
        });
      });
    } catch (e) {}
    dashLedgerList().forEach(function (t) {
      rows.push({
        date: String(t && t.date || ''),
        title: String(t && t.desc || 'حركة مالية'),
        type: t && t.type === 'out' ? 'out' : 'in',
        amount: Number(t && t.amount || 0),
        go: 'ledger'
      });
    });
    rows.sort(function (a, b) { return b.date.localeCompare(a.date); });
    rows = rows.slice(0, 7);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="table__empty">لا توجد عمليات بعد — أضف عميلاً أو حركة مالية وستظهر هنا.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (r) {
      return '<tr data-go="' + r.go + '" class="recent-row">' +
        '<td class="recent-row__date">' + esc(formatDate(r.date)) + '</td>' +
        '<td>' + esc(r.title) + '</td>' +
        '<td><span class="tag ' + (r.type === 'out' ? 'tag--out' : 'tag--in') + '">' + (r.type === 'out' ? 'خارج' : 'داخل') + '</span></td>' +
        '<td class="amount ' + (r.type === 'out' ? 'neg' : 'pos') + '">' + (r.type === 'out' ? '- ' : '+ ') + money(r.amount) + '</td>' +
        '</tr>';
    }).join('');
  }

  function renderHomeDashboard() {
    renderDashKpis();
    renderDashChart();
    renderDashStores();
    renderDashRecent();
  }

  /* ============================================================
     جداول: ترتيب بالضغط على عنوان العمود (بدون لمس البيانات)
     + لافتة على رأس العرض. الجداول القابلة للترتيب فقط — جداول
     التحصيل المجمّعة والصفوف group-row بتتساب زي ما هي.
     ============================================================ */
  document.addEventListener('click', function (e) {
    var th = e.target && e.target.closest ? e.target.closest('.table thead th') : null;
    if (!th) return;
    var table = th.closest('table');
    if (!table || table.classList.contains('table--nosort')) return;
    if (table.querySelector('.collection-detail, .group-row, tr > td[colspan]')) return;
    var head = th.parentNode;
    var cells = Array.prototype.slice.call(head.children);
    var idx = cells.indexOf(th);
    var tbody = table.tBodies && table.tBodies[0];
    if (idx < 0 || !tbody) return;
    var dir = th.getAttribute('data-sort') === 'asc' ? 'desc' : 'asc';
    cells.forEach(function (h) { h.classList.remove('is-sort-asc', 'is-sort-desc'); h.removeAttribute('data-sort'); });
    th.setAttribute('data-sort', dir);
    th.classList.add(dir === 'asc' ? 'is-sort-asc' : 'is-sort-desc');
    var rows = Array.prototype.slice.call(tbody.rows);
    var valueOf = function (row) {
      var cell = row.cells[idx];
      if (!cell) return '';
      var raw = cell.getAttribute('data-sort-value');
      if (raw === null) raw = cell.textContent || '';
      var num = Number(String(raw).replace(/[^\d.\-]/g, ''));
      return (String(raw).trim() !== '' && isFinite(num)) ? num : String(raw).trim();
    };
    rows.sort(function (a, b) {
      var x = valueOf(a), y = valueOf(b);
      if (typeof x === 'number' && typeof y === 'number') return dir === 'asc' ? x - y : y - x;
      return dir === 'asc' ? String(x).localeCompare(String(y), 'ar') : String(y).localeCompare(String(x), 'ar');
    });
    rows.forEach(function (row) { tbody.appendChild(row); });
  });

  /* ============================================================
     الأقسام القابلة للطي — سهم لكل خاصية بدل صفحة مليانة بيانات
     الضغط على رأس القسم يفتح/يقفل محتواه، والاختيار محفوظ على
     الجهاز عشان ما يحتاجش المستخدم يعيد ضبطه كل مرة.
     ============================================================ */
  var KEY_ACC = 'app_accordion_state';
  function accState() {
    try { var v = JSON.parse(localStorage.getItem(KEY_ACC) || '{}'); return (v && typeof v === 'object') ? v : {}; }
    catch (e) { return {}; }
  }
  function saveAccState(o) {
    try { localStorage.setItem(KEY_ACC, JSON.stringify(o)); } catch (e) {}
  }

  function accTitleChild(panel) {
    var kids = panel.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains('panel__title')) return kids[i];
    }
    return null;
  }

  /* رأس القسم المباشر (مش رأس قسم متداخل جوّه جسمه) */
  function accHeadChild(panel) {
    var kids = panel.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains('acc__head')) return kids[i];
    }
    return null;
  }

  function accDirectChild(parent, cls) {
    if (!parent || !parent.children) return null;
    var kids = parent.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains(cls)) return kids[i];
    }
    return null;
  }

  /* مفتاح ثابت لكل لوحة (id لو موجود، وإلا المسار جوه الصفحة) عشان الحالة
     المحفوظة ترجع لنفس القسم بعد أي إعادة رسم أو ترتيب. */
  function accKeyFor(panel) {
    var key = panel.getAttribute('data-collapse-key');
    if (key) return key;
    if (panel.id) key = 'p-' + panel.id;
    else {
      var parts = [], el = panel;
      while (el && el.classList && !el.classList.contains('view')) {
        var i = 0, s = el;
        while ((s = s.previousElementSibling)) {
          if (s.classList && s.classList.contains('panel')) i++;
        }
        parts.unshift(i);
        el = el.parentElement;
      }
      key = 'p-' + (el && el.id ? el.id : 'root') + (parts.length ? '-' + parts.join('-') : '');
    }
    panel.setAttribute('data-collapse-key', key);
    return key;
  }

        /* فتح/قفل لوحة من الكود (التحصيل السريع مثلًا) مع حفظ الحالة.
         الفتح من الكود بيحصل وقت الحاجة بس (شهر مختار/تعديل دفعة). */
  function accOpenPanel(panel, open) {
    if (!panel || !panel.classList) return;
    panel.classList.toggle('is-open', !!open);
    var head = accHeadChild(panel);
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
    var key = panel.getAttribute('data-collapse-key');
    if (key) { var st = accState(); st[key] = !!open; saveAccState(st); }
  }

  /* شريط «فتح الكل / قفل الكل» في أعلى كل صفحة فيها أقسام قابلة للطي.
     بيتحط مرة واحدة لكل صفحة تحت العنوان مباشرة. */
  function accMountBar(view) {
    if (!view || !view.children || accDirectChild(view, 'acc-bulk')) return;
    if (!view.querySelector('.panel[data-acc-ready="1"]')) return;
    var bar = document.createElement('div');
    bar.className = 'acc-bulk';
    bar.innerHTML =
      '<span class="acc-bulk__label">أقسام الصفحة</span>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-acc-all="open">فتح الكل</button>' +
      '<button type="button" class="btn btn--ghost btn--sm" data-acc-all="close">قفل الكل</button>';
    var head = accDirectChild(view, 'page-head');
    view.insertBefore(bar, head ? head.nextSibling : view.firstChild);
  }

  /* كل لوحة (.panel) في التطبيق بتاخد سهم طي/فتح تلقائي:
     - اللوحات اللي معهاش عنوان ولا data-collapse-title بتتسيب زي ما هي (مافيش سهم بلا اسم).
     - كل اللوحات تبدأ مقفولة؛ تفتح بالضغط على السهم أو «فتح الكل» أو من الكود عند الحاجة.
     - عشان تمنع سهم قسري: data-collapse="off" أو data-acc-skip. */
  function initCollapsibles(scope) {
    var root = scope || document;
    if (!root || !root.querySelectorAll) return;
    /* العنصر نفسه لو هو قسم + كل الأقسام اللي جوّه (querySelectorAll مش بتشمل الجذر) */
    var nodes = [];
    if (root.nodeType === 1 && root.matches && root.matches('.panel, [data-collapse]')) nodes.push(root);
    Array.prototype.push.apply(nodes, root.querySelectorAll('.panel, [data-collapse]'));
    if (!nodes.length) return;
    var views = [];
    Array.prototype.forEach.call(nodes, function (panel) {
      if (!panel || !panel.getAttribute) return;
      var view = panel.closest ? panel.closest('.view') : null;
      if (view && views.indexOf(view) < 0) views.push(view);
      if (panel.getAttribute('data-acc-ready') === '1') return;
      var mode = panel.getAttribute('data-collapse');
      if (mode === 'off' || panel.getAttribute('data-acc-skip') !== null) return;
      var titleEl = accTitleChild(panel);
      var customTitle = panel.getAttribute('data-collapse-title');
      if (!titleEl && !customTitle) return;          /* مافيش عنوان → مافيش سهم */
      if (mode === null) {
        panel.setAttribute('data-collapse', 'auto');
        panel.setAttribute('data-acc-auto', '1');
        mode = 'auto';
      }
      panel.setAttribute('data-acc-ready', '1');
      var key = accKeyFor(panel);
      var titleHTML;
      if (titleEl) {
        titleHTML = titleEl.innerHTML;
        panel.removeChild(titleEl);
      } else {
        titleHTML = esc(customTitle || 'التفاصيل');
        var ic = panel.getAttribute('data-collapse-icon');
        if (ic) titleHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#' + esc(ic) + '"/></svg> ' + titleHTML;
      }
      var body = document.createElement('div');
      body.className = 'acc__body';
      while (panel.firstChild) body.appendChild(panel.firstChild);
      var head = document.createElement('button');
      head.type = 'button';
      head.className = 'acc__head';
      head.innerHTML = '<span class="acc__title">' + titleHTML + '</span>' +
        '<span class="acc__chev"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-arrow"/></svg></span>';
      panel.appendChild(head);
      panel.appendChild(body);
      /* كل الأقسام تبدأ مقفولة عند فتح التطبيق — المستخدم هو اللي يفتح
         اللي يحتاجه بالضغط على السهم أو «فتح الكل». الحالة المحفوظة
         بتُستخدم لأزرار الفتح/القفل الجماعي جوه نفس الجلسة فقط. */
      var open = false;
      panel.classList.toggle('is-open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    views.forEach(accMountBar);
  }

  document.addEventListener('click', function (e) {
    var head = e.target && e.target.closest ? e.target.closest('.acc__head') : null;
    if (!head) return;
    var panel = head.parentNode;
    if (!panel || !panel.getAttribute || panel.getAttribute('data-collapse') === null) return;
    if (panel.getAttribute('data-collapse') === 'off') return;
    accOpenPanel(panel, !panel.classList.contains('is-open'));
  });

  /* فتح الكل / قفل الكل لصفحة واحدة */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-acc-all]') : null;
    if (!btn) return;
    var view = btn.closest('.view');
    if (!view) return;
    var open = btn.getAttribute('data-acc-all') === 'open';
    var st = accState();
    Array.prototype.forEach.call(view.querySelectorAll('.panel[data-acc-ready="1"]'), function (panel) {
      panel.classList.toggle('is-open', open);
      var head = accHeadChild(panel);
      if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
      var key = panel.getAttribute('data-collapse-key');
      if (key) st[key] = open;
    });
    saveAccState(st);
    toast(open ? 'تم فتح كل الأقسام ✓' : 'تم قفل كل الأقسام ✓');
  });

  safeRun(function () { initCollapsibles(document); }, 'الأقسام القابلة للطي');

  /* أي قسم بيتولد بالكود بعد كده (صفحة التفاصيل، بروفايلات، جداول) بياخد
     سهمه تلقائي. المراقب بيبص على العناصر المضافة بس — مش بيعيد فحص
     الصفحة كلها — فالصفحات الكبيرة ما بتتقلش، والتغييرات اللي بيعملها
     initCollapsibles نفسه مش بتشغّل دورة تانية. */
  safeRun(function () {
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    var queue = [], timer = null;
    function flush() {
      timer = null;
      var roots = queue;
      queue = [];
      roots.forEach(function (root) {
        if (!root || root.isConnected === false) return;
        try { initCollapsibles(root); } catch (e) {}
      });
    }
    var mo = new MutationObserver(function (records) {
      for (var r = 0; r < records.length; r++) {
        var added = records[r].addedNodes;
        for (var i = 0; i < added.length; i++) {
          var n = added[i];
          if (!n || n.nodeType !== 1) continue;
          var hit = (n.matches && n.matches('.panel, [data-collapse]')) ||
            (n.querySelector && n.querySelector('.panel:not([data-acc-ready]), [data-collapse]:not([data-acc-ready])'));
          if (!hit) continue;
          if (queue.indexOf(n) < 0) queue.push(n);
        }
      }
      if (!queue.length || timer) return;
      timer = setTimeout(flush, 0);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }, 'مراقب الأقسام الجديدة');

  /* ============================================================
     التحصيل الرئيسي — قائمة عملاء قابلة للتوسيع (أكورديون)
     الضغط على اسم العميل يفتح تفاصيل تحصيله أسفل السطر مباشرة
     ============================================================ */
  var collectionOpen = null;   /* فهرس العميل المفتوح حالياً — null يعني لا أحد */

  /* الشهر المختار للتحصيل — بيفضل بارز بلونه عشان تعرف بتسدد عن إيه.
     scope: collection (صفحة التحصيل) أو profile (ملف العميل). */
  var pickedMonth = { collection: '', collectionIdx: null, profile: '' };
  try { window.__nizamPickedMonth = pickedMonth; } catch (e) {}

  /* idx بيميز عميل عن عميل في صفحة التحصيل — عشان ما يتعلّمش نفس الشهر
     عند كل العملاء، بل الشهر المختار عند العميل المفتوح بس. */
  function markPickedMonth(scope, key, idx) {
    scope = scope === 'profile' ? 'profile' : 'collection';
    if (scope === 'profile') {
      pickedMonth.profile = key || '';
    } else {
      pickedMonth.collection = key || '';
      pickedMonth.collectionIdx = key ? idx : null;
    }
    var nodes = document.querySelectorAll('[data-month-pay]');
    Array.prototype.forEach.call(nodes, function (el) {
      var sc = el.getAttribute('data-month-scope') === 'profile' ? 'profile' : 'collection';
      if (sc !== scope) return;
      if (scope === 'collection') {
        var mIdx = el.getAttribute('data-midx');
        if (String(mIdx) !== String(pickedMonth.collectionIdx)) {
          el.classList.remove('is-selected');
          el.setAttribute('aria-pressed', 'false');
          return;
        }
      }
      var on = !!key && el.getAttribute('data-month-pay') === key;
      el.classList.toggle('is-selected', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function colFilter() {
    var el = $('#collectionSearch');
    return el ? String(el.value || '') : '';
  }

  /* فترة التحصيل: مصدر واحد للحقيقة — شريط «الفترة» اللي بيحكم القائمة
     والملخص والتقرير والتصدير مع بعض. لو period.js مش محمّل، بنرجع للفلاتر القديمة. */
  function collectionRange() {
    try {
      if (window.__period && typeof window.__period.range === 'function') {
        var r = window.__period.range('collection');
        if (r) return { from: r.from || '', to: r.to || '' };
      }
    } catch (e) {}
    var f = $('#collectionFrom'), t = $('#collectionTo');
    return { from: f ? String(f.value || '') : '', to: t ? String(t.value || '') : '' };
  }

  function colInitials(name) {
    var parts = String(name || '').trim().split(/\s+/);
    if (!parts[0]) return '؟';
    return parts[0].charAt(0) + (parts[1] ? ' ' + parts[1].charAt(0) : '');
  }

  function colTotals() {
    var total = 0, paid = 0, rest = 0;
    getCustomers().forEach(function (c) {
      var d = derive(c);
      total += d.total;
      paid += d.down + d.paid;
      rest += d.rest;
    });
    return { total: total, paid: paid, rest: rest };
  }

  function renderCollectionSummary() {
    var box = $('#collectionSummary');
    if (!box) return;
    var t = colTotals();
    box.innerHTML =
      '<div class="summary__box"><small>المبلغ الإجمالي قبل خصم المقدم</small><b>' + money(t.total) + '</b></div>' +
      '<div class="summary__box summary__box--in"><small>إجمالي المدفوع (مقدم + تحصيل)</small><b>' + money(t.paid) + '</b></div>' +
      '<div class="summary__box summary__box--out"><small>المبلغ الاجمالي المتبقي للتحصيل</small><b>' + money(t.rest) + '</b></div>';
    renderCollectionGlance();
  }

  function collectionDetailHTML(c, idx) {
    var d = derive(c);
    var plan = monthlyPlan(c);
    var paidTotal = d.down + d.paid;
    var pct = d.total > 0 ? Math.min(100, Math.round((paidTotal / d.total) * 100)) : (d.rest > 0 ? 0 : 100);

    var rows = '';
    var running = d.due - d.later;
    d.pays.forEach(function (p, i) {
      var before = running;
      running = Math.max(running - Number(p.amount || 0), 0);
      rows += '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(formatDate(p.date)) + '</td>' +
        '<td class="amount">' + money(before) + '</td>' +
        '<td class="amount pos">' + money(p.amount) + '</td>' +
        '<td>' + esc(p.no || (i + 1)) + '</td>' +
        '<td class="amount">' + money(running) + '</td>' +
        '<td>' + (p.note ? esc(p.note) : ((Array.isArray(p.months) && p.months.length) ? ('شهور: ' + esc(p.months.map(monthLabel).join('، '))) : '—')) + '</td>' +
        '<td class="col-cell"><div class="col-actions">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-edit-colpay="' + i + '" data-cidx="' + idx + '">تعديل</button>' +
          '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-colpay="' + i + '" data-cidx="' + idx + '">حذف</button>' +
        '</div></td>' +
        '</tr>';
    });
    (d.ledList || []).forEach(function (o, k) {
      rows += '<tr>' +
        '<td>' + (d.pays.length + k + 1) + '</td>' +
        '<td>' + esc(formatDate(o.date)) + '</td>' +
        '<td class="amount">—</td>' +
        '<td class="amount ' + (o.type === 'out' ? 'neg' : 'pos') + '">' + money(o.amount) + '</td>' +
        '<td><span class="tag ' + (o.type === 'out' ? 'tag--out' : 'tag--in') + '">دواخل/خوارج</span></td>' +
        '<td class="amount">—</td>' +
        '<td>' + esc(o.desc || 'حركة من الدواخل والخوارج') + '</td>' +
        '<td class="col-cell"><span class="cell-note">من الشاشة الأخرى</span></td>' +
        '</tr>';
    });
    if (!rows) {
      rows = '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:22px">لا توجد عمليات تحصيل بعد — أضف أول دفعة من النموذج أعلاه.</td></tr>';
    }

    return '<div class="col-detail">' +
      '<div class="col-detail__head">' +
        '<div class="col-detail__id">' +
          '<span class="avatar">' + esc(colInitials(c.name)) + '</span>' +
          '<div><b>' + esc(c.name || 'بدون اسم') + '</b>' +
          '<small>' + esc(c.phone || 'بدون هاتف') + (c.address ? ' · ' + esc(c.address) : '') + '</small></div>' +
        '</div>' +
        '<div class="col-detail__tools">' +
          '<span class="status-pill">' + esc(c.status || 'غير محدد') + '</span>' +
          '<button type="button" class="btn btn--ghost" data-open-profile="' + idx + '">فتح الملف الكامل</button>' +
        '</div>' +
      '</div>' +

      '<div class="summary">' +
        '<div class="summary__box"><small>المبلغ الإجمالي قبل خصم المقدم</small><b>' + money(d.total) + '</b></div>' +
        '<div class="summary__box summary__box--in"><small>إجمالي المدفوع (مقدم + تحصيل)</small><b>' + money(paidTotal) + '</b></div>' +
        '<div class="summary__box summary__box--out"><small>المبلغ الاجمالي المتبقي</small><b>' + money(d.rest) + '</b></div>' +
      '</div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="progress-label"><span>نسبة السداد: ' + pct + '%</span>' +
        '<span>قيمة القسط: ' + (customerInstallmentText(c, d) || '—') + '</span></div>' +

      planDetailHTML(c, idx, 'collection') +

      '<form class="form" id="mainCollectForm" data-idx="' + idx + '" novalidate>' +
        '<p class="collect-edit-note" data-edit-note hidden></p>' +
        '<p class="collect-pick-note" data-pick-month-note hidden></p>' +
        '<div class="form__row form__row--3">' +
          '<label class="field"><span>التاريخ *</span><input type="date" name="date" value="' + todayISO() + '" required /></label>' +
          '<label class="field"><span>المبلغ المدفوع *</span><input type="number" name="amount" min="0" step="any" required placeholder="' + (plan.requiredNow > 0 ? money(plan.requiredNow) : '0') + '" /></label>' +
          '<label class="field"><span>المرة الكام في الدفع *</span><input type="number" name="no" min="1" step="1" required value="' + (d.pays.length + 1) + '" /></label>' +
        '</div>' +
        '<div class="form__row">' +
          '<label class="field field--full"><span>الشهر اللي بتسدد عنه</span><select name="month">' +
            collectMonthOptionsHTML(c, '') +
          '</select><small class="field__hint">الافتراضي هو الشهر الحالي — الدفعة بتتخصم من أقدم شهر ناقص أولاً لحد الشهر اللي تختاره، وأي زيادة تكمّل على الشهور اللي بعده.</small></label>' +
        '</div>' +
        '<div class="form__row">' +
          '<label class="field field--full"><span>ملاحظة (اختياري)</span><input type="text" name="note" placeholder="ملاحظة حول هذه الدفعة…" /></label>' +
        '</div>' +
        '<div class="calc-grid">' +
          '<div class="calc-box"><span>المبلغ الاجمالي المتبقي</span><input type="text" name="restBefore" readonly tabindex="-1" value="' + money(d.rest) + '" /></div>' +
          '<div class="calc-box calc-box--accent"><span>المتبقي بعد هذه الدفعة</span><input type="text" name="restAfter" readonly tabindex="-1" value="' + money(d.rest) + '" /></div>' +
        '</div>' +
        '<p class="form__error" hidden></p>' +
        '<div class="form__actions">' +
          (plan.requiredNow > 0 ? '<button type="button" class="btn btn--ghost" data-fill-required="' + plan.requiredNow + '">دفع المطلوب الآن (' + money(plan.requiredNow) + ')</button>' : '') +
          '<button type="button" class="btn btn--ghost" data-cancel-edit hidden>إلغاء التعديل</button>' +
          '<button type="submit" class="btn btn--primary"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-plus"></use></svg> إضافة تحصيل</button>' +
        '</div>' +
      '</form>' +

      waInlineHTML(c, idx) +

      '<div class="table-wrap">' +
        '<table class="table">' +
          '<thead><tr><th>#</th><th>التاريخ</th><th>المبلغ قبل الدفعة</th><th>المبلغ المدفوع</th><th>المرة في الدفع</th><th>المتبقي بعد الدفعة</th><th>ملاحظات</th><th style="width:150px">الإجراءات</th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
      '</div>' +
    '</div>';
  }

  function updateMainCalc(form) {
    var c = getCustomers()[Number(form.getAttribute('data-idx'))];
    if (!c) return;
    var d = derive(c);
    var amt = parseFloat(form.elements.amount.value) || 0;
    var editAttr = form.getAttribute('data-edit-pay');
    var editPi = (editAttr !== null && editAttr !== '') ? Number(editAttr) : -1;
    var oldAmt = 0;
    if (editPi > -1 && Array.isArray(c.payments) && c.payments[editPi]) {
      oldAmt = Number(c.payments[editPi].amount || 0);
    }
    form.elements.restBefore.value = money(d.rest);
    var target = null;
    var mKey = paymentMonthKey({ month: form.elements.month ? form.elements.month.value : '' });
    var plan = monthlyPlan(c);
    if (mKey) {
      (plan.months || []).forEach(function (m) { if (m.key === mKey) target = m; });
    }
    if (target) {
      /* نفس ترتيب المحرك: أقدم شهر ناقص لحد الشهر المختار، والباقي بعده.
         عشان المعاينة تطابق اللي هيتحفظ فعلاً. */
      var older = 0;
      (plan.months || []).forEach(function (m) { if (m.key < target.key) older += m.remaining; });
      var extra = Math.max(amt - oldAmt, 0);
      var applied = Math.max(extra - older, 0);
      form.elements.restAfter.value = money(Math.max(target.remaining - applied, 0)) + ' في ' + monthLabel(target.key);
    } else {
      form.elements.restAfter.value = money(Math.max(d.rest + oldAmt - amt, 0));
    }
  }

  function resetMainCollectForm(form) {
    if (!form) return;
    var c = getCustomers()[Number(form.getAttribute('data-idx'))];
    var d = c ? derive(c) : null;
    form.removeAttribute('data-edit-pay');
    form.classList.remove('is-editing');
    var note = form.querySelector('[data-edit-note]');
    if (note) { note.hidden = true; note.textContent = ''; }
    var cancel = form.querySelector('[data-cancel-edit]');
    if (cancel) cancel.hidden = true;
    var pickNote = form.querySelector('[data-pick-month-note]');
    if (pickNote) { pickNote.hidden = true; pickNote.textContent = ''; }
    var submit = form.querySelector('button[type="submit"]');
    if (submit) submit.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-plus"></use></svg> إضافة تحصيل';
    if (form.elements.date) form.elements.date.value = todayISO();
    if (form.elements.amount) form.elements.amount.value = '';
    if (form.elements.note) form.elements.note.value = '';
    if (form.elements.no) form.elements.no.value = d ? String(d.pays.length + 1) : '1';
    if (form.elements.month && c) {
      form.elements.month.innerHTML = collectMonthOptionsHTML(c, '');
      form.elements.month.value = defaultCollectMonthKey(c);
    }
    var err = form.querySelector('.form__error');
    if (err) err.hidden = true;
    markPickedMonth('collection', '');
    if (c) updateMainCalc(form);
  }

  /* تعديل دفعة قائمة: نستخدم نفس نموذج الإضافة بدل نموذج جديد */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-edit-colpay]') : null;
    if (!btn) return;
    var ci = Number(btn.getAttribute('data-cidx'));
    var pi = Number(btn.getAttribute('data-edit-colpay'));
    var list = getCustomers();
    var c = list[ci];
    var p = c && Array.isArray(c.payments) ? c.payments[pi] : null;
    if (!p) { toast('الدفعة غير موجودة — أعد فتح القائمة', true); return; }
    if (collectionOpen !== ci) {
      collectionOpen = ci;
      renderCollection(colFilter());
    }
    var form = $('#mainCollectForm');
    if (!form) return;
    form.setAttribute('data-edit-pay', String(pi));
    form.classList.add('is-editing');
    if (form.elements.date) form.elements.date.value = p.date || todayISO();
    if (form.elements.amount) form.elements.amount.value = String(Number(p.amount || 0));
    if (form.elements.no) form.elements.no.value = String(p.no || (pi + 1));
    if (form.elements.note) form.elements.note.value = p.note || '';
    if (form.elements.month) {
      form.elements.month.innerHTML = collectMonthOptionsHTML(c, paymentMonthKey(p));
      form.elements.month.value = paymentMonthKey(p);
    }
    var note = form.querySelector('[data-edit-note]');
    if (note) {
      note.hidden = false;
      note.textContent = 'تعديل الدفعة رقم ' + (p.no || (pi + 1)) + ' — عدّل القيم ثم اضغط «حفظ التعديل».';
    }
    var cancel = form.querySelector('[data-cancel-edit]');
    if (cancel) cancel.hidden = false;
    var submit = form.querySelector('button[type="submit"]');
    if (submit) submit.textContent = 'حفظ التعديل';
    updateMainCalc(form);
    try { form.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e2) {}
  });

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-cancel-edit]') : null;
    if (!btn) return;
    resetMainCollectForm($('#mainCollectForm'));
  });

  /* شريط شهور مختصر يظهر في صف العميل: أخضر مدفوع، أحمر غير مدفوع،
     أصفر مستحق الآن — عشان تعرف الشهر المتأخر من نظرة واحدة. */
  function monthStripHTML(plan, idx) {
    if (!plan || !plan.active) return '<span class="month-strip__none">بدون يوم تحصيل</span>';
    var months = Array.isArray(plan.months) ? plan.months : [];
    if (!months.length) return '<span class="month-strip__none">لا توجد شهور</span>';
    var paid = 0, late = 0;
    var cells = months.map(function (m) {
      var cls = m.state === 'paid' ? (m.latePaid ? 'is-paid is-late-paid' : 'is-paid')
        : m.state === 'overdue' ? 'is-overdue'
          : m.state === 'due' ? 'is-due' : 'is-upcoming';
      if (m.partial) cls += ' is-partial';
      var stateText = m.state === 'paid' ? (m.latePaid ? 'مدفوع بعد التأخير' : 'مدفوع')
        : m.state === 'overdue' ? (m.partial ? 'دفع جزئي — متأخر' : 'غير مدفوع — متأخر')
          : m.state === 'due' ? (m.partial ? 'دفع جزئي — مستحق' : 'مستحق الآن')
            : (m.partial ? 'دفع جزئي' : 'لم يحن بعد');
      if (m.state === 'paid') paid++;
      if (m.state === 'overdue') late++;
      var tip = monthLabel(m.key) + ' — ' + stateText;
      if (m.state !== 'paid') tip += ' · المتبقي ' + money(m.remaining || m.amount || 0);
      var current = plan.current && plan.current.key === m.key;
      var selected = idx != null && pickedMonth.collection === m.key &&
        String(pickedMonth.collectionIdx) === String(idx);
      var clsAll = 'mcell ' + cls + (current ? ' is-current' : '') + (selected ? ' is-selected' : '');
      var label = esc(String(m.key || '').slice(5));
      if (idx == null) {
        return '<span class="' + clsAll + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '">' + label + '</span>';
      }
      /* كل شهر زرار: ضغطة واحدة تفتح العميل وتجهّز تحصيل الشهر بتاريخ اليوم */
      return '<button type="button" class="' + clsAll + ' is-pick" data-month-pay="' + esc(m.key) + '" data-midx="' + idx +
        '" aria-pressed="' + (selected ? 'true' : 'false') +
        '" title="' + esc(tip + ' — اضغط للتحصيل عن هذا الشهر') + '" aria-label="' + esc(tip) + '">' + label + '</button>';
    }).join('');
    return '<div class="month-strip">' +
      '<div class="month-strip__meta"><span class="' + (late ? 'neg' : 'pos') + '">' +
        (late ? late + ' شهر غير مدفوع' : 'كل الشهور مدفوعة') + '</span>' +
        '<small>' + paid + '/' + months.length + ' مدفوع</small></div>' +
      '<div class="month-strip__cells">' + cells + '</div></div>';
  }

  /* ملخص سريع أعلى التحصيل: أرقام قابلة للنقر تفلتر الجدول فورًا */
  function renderCollectionGlance() {
    var box = $('#collectionGlance');
    if (!box) return;
    var list = getCustomers();
    var total = list.length, active = 0, late = 0, paid = 0, noPlan = 0, overdueMonths = 0;
    list.forEach(function (c) {
      var p = monthlyPlan(c);
      if (!p.active) { noPlan++; return; }
      active++;
      overdueMonths += p.overdueMonths.length;
      if (p.isLate) late++;
      else if (p.settled || (p.current && p.current.state === 'paid')) paid++;
    });
    var regular = Math.max(active - late - paid, 0);
    box.innerHTML = '<div class="glance-row">' +
      '<button type="button" class="glance-chip" data-col-quick="all"><b>' + total + '</b><span>كل العملاء</span></button>' +
      '<button type="button" class="glance-chip is-late" data-col-quick="late"><b>' + late + '</b><span>متأخرون</span></button>' +
      '<button type="button" class="glance-chip is-paid" data-col-quick="paid"><b>' + (paid + regular) + '</b><span>دفعوا / منتظمون</span></button>' +
      '<button type="button" class="glance-chip is-due" data-col-quick="prev"><b>' + overdueMonths + '</b><span>شهور غير مدفوعة</span></button>' +
      '</div><p class="glance-note">اضغط على أي رقم لعرض الفئة فورًا' +
      (noPlan ? ' · ' + noPlan + ' عميل بدون يوم تحصيل' : '') + '</p>';
  }

  function renderCollection(filter) {
    var tbody = $('#collectTbody');
    if (!tbody) return;

    var q = String(filter || '').trim();
    var list = getCustomers().map(function (c, i) { return { c: c, i: i }; });
    if (q) {
      list = list.filter(function (x) {
        var c = x.c;
        return (c.name || '').indexOf(q) > -1 ||
               (c.phone || '').indexOf(q) > -1 ||
               (c.address || '').indexOf(q) > -1;
      });
    }

    /* فلتر الفئة: متأخرون / شهور سابقة / دفعوا */
    var sfEl = $('#collectionStatusFilter');
    var sf = sfEl ? sfEl.value : 'all';
    if (sf !== 'all') {
      list = list.filter(function (x) {
        var p = monthlyPlan(x.c);
        if (!p.active) return false;
        if (sf === 'late') return p.isLate;
        if (sf === 'prev') return p.hasPrev;
        if (sf === 'paid') return !p.isLate;
        return true;
      });
    }

    /* الفترة الوحيدة للصفحة (شريط «الفترة»): بتفلتر القائمة على تاريخ آخر
       تحصيل، وبنفس القيمة بيتحسب التقرير والتصدير. */
    var range = collectionRange();
    var fromDate = range.from;
    var toDate = range.to;
    if (fromDate || toDate) {
      list = list.filter(function (x) {
        var last = waLastPayment(x.c);
        var d = last ? String(last.date || '') : '';
        if (!d) return false;
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      });
    }

    /* لو العميل المفتوح اختفى من نتائج البحث نغلقه */
    if (collectionOpen != null && !list.some(function (x) { return x.i === collectionOpen; })) {
      collectionOpen = null;
    }

    /* حالة رسالة واتساب لكل عميل — نحسبها مرة واحدة ونعرضها في السطر
       عشان تعرف «اتبعت ولا لأ» قبل ما تفتح حد. */
    var waMap = {};
    try {
      waRows().forEach(function (r) { waMap[r.i] = r; });
    } catch (eWa) {}

    var html = '';
    list.forEach(function (entry, n) {
      var c = entry.c;
      var d = derive(c);
      var plan = monthlyPlan(c);
      var open = collectionOpen === entry.i;
      html += '<tr class="collection-row' + (open ? ' is-open' : '') + '" data-idx="' + entry.i + '">' +
        '<td>' + (n + 1) + '</td>' +
        '<td class="col-name">' + esc(c.name || 'بدون اسم') + '</td>' +
        '<td>' + esc(c.phone || '—') + '</td>' +
        '<td>' + esc(c.address || '—') + '</td>' +
        '<td class="amount' + (d.rest > 0 ? ' neg' : '') + '">' + money(d.rest) + '</td>' +
        '<td class="col-months">' + monthStripHTML(plan, entry.i) + '</td>' +
        '<td class="col-status">' + planPill(plan) + '</td>' +
        '<td class="col-wa">' + waRowCellHTML(waMap[entry.i], entry.i) + '</td>' +
        '<td class="col-arrow"><span class="chev"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-arrow"></use></svg></span></td>' +
        '</tr>';
      if (open) {
        html += '<tr class="collection-detail"><td colspan="9">' + collectionDetailHTML(c, entry.i) + '</td></tr>';
      }
    });

    if (!list.length) {
      var dateFilterOn = !!(fromDate || toDate);
      html = '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:26px">' +
        (q ? 'لا توجد نتائج مطابقة للبحث'
          : dateFilterOn ? 'مفيش عملاء آخر تحصيل لهم في الفترة دي — وسّع الفترة أو اضغط «مسح التاريخ»'
            : 'لا يوجد عملاء بعد — أضف عميلاً أولاً') + '</td></tr>';
    }

    tbody.innerHTML = html;

    var countEl = $('#collectionCount');
    if (countEl) {
      var rangeTxt = (fromDate || toDate)
        ? ' · ' + (fromDate ? 'من ' + formatDate(fromDate) : 'من البداية') +
          (toDate ? ' إلى ' + formatDate(toDate) : '')
        : '';
      countEl.textContent = list.length + ' عميل' + rangeTxt;
    }

    /* عدّاد زر «إرسال واتساب للجميع» في أعلى القائمة يتبع نفس الصفوف المعروضة */
    var topSend = $('#waSendAllTop');
    if (topSend) {
      var pendingNow = 0;
      list.forEach(function (x) {
        var r = waMap[x.i];
        if (r && !r.sent && r.phone) pendingNow++;
      });
      topSend.textContent = 'إرسال واتساب للجميع (' + pendingNow + ')';
      topSend.disabled = pendingNow === 0;
    }

    var openForm = $('#mainCollectForm');
    if (openForm) updateMainCalc(openForm);
  }

  /* زر واتساب في سطر العميل: حالة الرسالة + إرسال بضغطة واحدة
     من غير ما يفتح تفاصيل العميل. */
  function waRowCellHTML(r, idx) {
    if (!r) return '<span class="cell-note">لا توجد رسالة</span>';
    if (r.sent) {
      return '<button type="button" class="btn btn--ghost btn--sm is-done" data-wa-send="' + idx + '"' +
        ' disabled title="رسالة هذا التحصيل اتبعتت بالفعل — مش هتتكرر">تم الإرسال ✓</button>';
    }
    if (!r.phone) {
      return '<button type="button" class="btn btn--ghost btn--sm" data-wa-send="' + idx + '"' +
        ' disabled title="العميل بدون رقم هاتف — أضف رقمًا من ملفه">بدون رقم</button>';
    }
    return '<button type="button" class="btn btn--primary btn--sm" data-wa-send="' + idx + '"' +
      ' title="فتح واتساب ورسالة التحصيل جاهزة">إرسال</button>';
  }

  /* شارة سريعة جوّه سطر العميل: اتبعت / جاهزة / مفيش رقم */
  function waBadgeHTML(r) {
    if (!r) return '';
    if (r.sent) return '<span class="wa-badge is-sent" title="رسالة التحصيل اتبعتت لهذا العميل">واتساب ✓</span>';
    if (!r.phone) return '<span class="wa-badge is-nophone" title="مفيش رقم هاتف للإرسال">بدون رقم</span>';
    return '<span class="wa-badge is-ready" title="رسالة واتساب جاهزة — افتح العميل للإرسال">واتساب</span>';
  }

  /* تحصيل سريع: تجهيز نموذج الدفعة لشهر محدد بتاريخ اليوم */
  function quickCollectForMonth(idx, key) {
    var c = getCustomers()[idx];
    var form = $('#mainCollectForm');
    if (!c || !form) return;
    resetMainCollectForm(form);
    markPickedMonth('collection', key, idx);
    if (form.elements.date) form.elements.date.value = todayISO();
    if (form.elements.month) {
      form.elements.month.innerHTML = collectMonthOptionsHTML(c, key);
      form.elements.month.value = key;
    }
    var plan = monthlyPlan(c);
    var target = null;
    (plan.months || []).forEach(function (m) { if (m.key === key) target = m; });
    var need = target ? Math.max(Number(target.remaining || 0), 0) : 0;
    if (!(need > 0)) need = Math.max(Number(plan.monthly || 0), 0);
    /* خانة المبلغ بتفضل فاضية — المستخدم هو اللي يكتب المبلغ */
    if (form.elements.amount) form.elements.amount.value = '';
    var pickNote = form.querySelector('[data-pick-month-note]');
    if (pickNote) {
      pickNote.hidden = false;
      pickNote.innerHTML = 'تحصيل سريع لشهر <b>' + esc(monthLabel(key)) + '</b>' +
        (need > 0 ? ' — المطلوب لهذا الشهر <b>' + money(need) + '</b>' : '') +
        ' · التاريخ ' + esc(formatDate(todayISO())) + '. اكتب مبلغ التحصيل واضغط «إضافة تحصيل».';
    }
    updateMainCalc(form);
    try { form.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e1) {}
    try { if (form.elements.amount) { form.elements.amount.focus(); form.elements.amount.select(); } } catch (e2) {}
    form.classList.add('is-picked');
    setTimeout(function () { form.classList.remove('is-picked'); }, 1400);
  }

  /* نفس التحصيل السريع لكن من كروت الشهور اللي جوه ملف العميل */
  function quickCollectForProfile(key) {
    var c = getCustomers()[currentIdx];
    var form = $('#collectForm');
    if (!c || !form) return;
    markPickedMonth('profile', key);
    var panel = $('#collectPanel');
    if (panel && !panel.classList.contains('is-open')) accOpenPanel(panel, true);
    if (form.elements.date) form.elements.date.value = todayISO();
    if (form.elements.month) {
      form.elements.month.innerHTML = collectMonthOptionsHTML(c, key);
      form.elements.month.value = key;
    }
    var plan = monthlyPlan(c);
    var target = null;
    (plan.months || []).forEach(function (m) { if (m.key === key) target = m; });
    var need = target ? Math.max(Number(target.remaining || 0), 0) : 0;
    if (!(need > 0)) need = Math.max(Number(plan.monthly || 0), 0);
    /* خانة المبلغ بتفضل فاضية — المستخدم هو اللي يكتب المبلغ */
    if (form.elements.amount) form.elements.amount.value = '';
    if (form.elements.no && !(parseInt(form.elements.no.value, 10) > 0)) form.elements.no.value = '1';
    var note = form.querySelector('[data-pick-month-note]');
    if (note) {
      note.hidden = false;
      note.innerHTML = 'تحصيل سريع لشهر <b>' + esc(monthLabel(key)) + '</b>' +
        (need > 0 ? ' — المطلوب لهذا الشهر <b>' + money(need) + '</b>' : '') +
        ' · التاريخ ' + esc(formatDate(todayISO())) + '. اكتب مبلغ التحصيل واضغط «إضافة تحصيل».';
    }
    updateCollectCalc();
    try { form.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e1) {}
    try { if (form.elements.amount) { form.elements.amount.focus(); form.elements.amount.select(); } } catch (e2) {}
    form.classList.add('is-picked');
    setTimeout(function () { form.classList.remove('is-picked'); }, 1400);
  }

  document.addEventListener('click', function (e) {
    var chip = e.target && e.target.closest ? e.target.closest('[data-month-pay]') : null;
    if (!chip) return;
    if (e.preventDefault) e.preventDefault();
    var midx = Number(chip.getAttribute('data-midx'));
    var mkey = String(chip.getAttribute('data-month-pay') || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mkey)) return;
    /* كروت الشهور جوه ملف العميل: تجهّز نموذج التحصيل بتاع الملف نفسه */
    if (chip.getAttribute('data-month-scope') === 'profile') { quickCollectForProfile(mkey); return; }
    if (isNaN(midx)) return;
    collectionOpen = midx;
    renderCollection(colFilter());
    quickCollectForMonth(midx, mkey);
  });

  document.addEventListener('click', function (e) {
    var openBtn = e.target && e.target.closest ? e.target.closest('[data-open-profile]') : null;
    if (openBtn) {
      openProfile(Number(openBtn.getAttribute('data-open-profile')));
      return;
    }
    var row = e.target && e.target.closest ? e.target.closest('.collection-row') : null;
    if (!row) return;
    /* ضغطة الشهر أو زر واتساب ليها سلوكها الخاص — ما تقفلش تفاصيل العميل */
    if (e.target.closest('[data-month-pay], [data-wa-send]')) return;
    var idx = Number(row.getAttribute('data-idx'));
    collectionOpen = (collectionOpen === idx) ? null : idx;
    renderCollection(colFilter());
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.id !== 'mainCollectForm') return;
    e.preventDefault();

    var err = form.querySelector('.form__error');
    var fail = function (msg) { if (err) { err.textContent = msg; err.hidden = false; } };

    var list = getCustomers();
    var c = list[Number(form.getAttribute('data-idx'))];
    if (!c) return;
    var d = derive(c);
    var el = form.elements;
    var date = el.date.value;
    var amt = parseFloat(el.amount.value);
    var no = parseInt(el.no.value, 10);
    var editAttr = form.getAttribute('data-edit-pay');
    var editPi = (editAttr !== null && editAttr !== '') ? Number(editAttr) : -1;
    var oldPay = editPi > -1 && Array.isArray(c.payments) ? c.payments[editPi] : null;
    if (editPi > -1 && !oldPay) {
      resetMainCollectForm(form);
      return fail('الدفعة المطلوب تعديلها غير موجودة — أعد فتح القائمة');
    }

    var miss = [];
    if (!date) miss.push('التاريخ');
    if (!(amt > 0)) miss.push('المبلغ المدفوع');
    if (!(no > 0)) miss.push('المرة في الدفع');
    if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));
    var maxAllowed = d.rest + (oldPay ? Number(oldPay.amount || 0) : 0);
    if (amt > maxAllowed + 0.005) return fail('المبلغ المدفوع أكبر من المتاح (' + money(maxAllowed) + ')');
    if (err) err.hidden = true;

    if (!c.scheduleStart) {
      c.scheduleStart = monthKeyFromISO(c.startDate) || monthKeyOf(new Date().getFullYear(), new Date().getMonth());
    }

    /* حفظ التعديل: نفس الدفعة تُستبدل، والرصيد يُحسب من جديد */
    if (editPi > -1) {
      var paysEdit = d.pays.slice();
      var payEdit = {};
      Object.keys(oldPay).forEach(function (k) { payEdit[k] = oldPay[k]; });
      payEdit.date = date;
      payEdit.amount = amt;
      payEdit.no = no;
      payEdit.note = String(el.note.value || '').trim();
      var editMonth = paymentMonthKey({ month: el.month ? el.month.value : '' });
      if (editMonth) payEdit.month = editMonth; else delete payEdit.month;
      delete payEdit.months;
      paysEdit[editPi] = payEdit;
      paysEdit.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      c.payments = paysEdit;
      var dEdit = derive(c);
      c.rest = dEdit.rest;
      c.balance = dEdit.rest;
      if (c.due == null) c.due = dEdit.due;
      saveCustomers(list);
      markPickedMonth('collection', '');
      renderCollection(colFilter());
      renderCollectionSummary();
      renderHomeStats();
      toast('تم تعديل الدفعة — المتبقي: ' + money(dEdit.rest));
      return;
    }

    var planBefore = monthlyPlan(c);
    var pays = d.pays.slice();
    var pay = { date: date, amount: amt, no: no, note: String(el.note.value || '').trim() };
    var payMonth = paymentMonthKey({ month: el.month ? el.month.value : '' });
    if (payMonth) pay.month = payMonth;
    pays.push(pay);
    pays.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    c.payments = pays;
    c.rest = Math.max(d.rest - amt, 0);
    c.balance = c.rest;
    if (c.due == null) c.due = d.due;

    /* الشهور التي سدّدتها هذه الدفعة — الأقدم أولاً */
    var planAfter = monthlyPlan(c);
    var paidBefore = {};
    planBefore.months.forEach(function (m) { if (m.paid) paidBefore[m.key] = true; });
    var coveredMonths = [];
    planAfter.months.forEach(function (m) {
      if (m.paid && !paidBefore[m.key]) coveredMonths.push(m.key);
    });
    if (payMonth) {
      pay.months = [payMonth];
      if (!pay.note) pay.note = 'سداد شهر: ' + monthLabel(payMonth);
    } else if (coveredMonths.length) {
      pay.months = coveredMonths;
      if (!pay.note) pay.note = 'سداد شهور: ' + coveredMonths.map(monthLabel).join('، ');
    }
    saveCustomers(list);
    markPickedMonth('collection', '');

    renderCollection(colFilter());
    renderCollectionSummary();
    renderHomeStats();
    toast(coveredMonths.length
      ? 'تم التحصيل — سُدّدت شهور: ' + coveredMonths.map(monthLabel).join('، ')
      : ('تمت إضافة تحصيل بقيمة ' + money(amt) + ' — المتبقي: ' + money(c.rest)));
  });

  function mainCollectRecalc(e) {
    var form = e.target && e.target.closest ? e.target.closest('#mainCollectForm') : null;
    if (form) updateMainCalc(form);
  }
  document.addEventListener('input', mainCollectRecalc);
  document.addEventListener('change', mainCollectRecalc);

  /* لو المستخدم غيّر «الشهر اللي بتسدد عنه» من الاختيار: الشهر المقابل
     بيطلع بارز بلونه هو كمان (قائمة التحصيل أو ملف العميل). */
  document.addEventListener('change', function (e) {
    var sel = e.target;
    if (!sel || sel.name !== 'month' || !sel.closest) return;
    var form = sel.closest('#mainCollectForm, #collectForm');
    if (!form) return;
    markPickedMonth(form.id === 'collectForm' ? 'profile' : 'collection', sel.value,
      form.id === 'collectForm' ? null : Number(form.getAttribute('data-idx')));
  });

  var collectionSearch = $('#collectionSearch');
  if (collectionSearch) {
    collectionSearch.addEventListener('input', function () {
      renderCollection(this.value);
    });
  }

  var collectionStatusFilter = $('#collectionStatusFilter');
  if (collectionStatusFilter) collectionStatusFilter.addEventListener('change', function () {
    collectionOpen = null;
    renderCollection(colFilter());
  });

  /* شريط «الفترة» هو المكان الوحيد للتاريخ في التحصيل: أي تغيير فيه
     (اختيار تاريخ أو زر هذا الشهر/الشهر الماضي/الكل) بيحدّث القائمة فورًا
     وبيقفل العميل المفتوح لو خرج من النتائج. */
  document.addEventListener('nizam:period', function (e) {
    var d = e && e.detail;
    if (!d || d.id !== 'collection') return;
    collectionOpen = null;
    renderCollection(colFilter());
  });

  document.addEventListener('click', function (e) {
    var q = e.target && e.target.closest ? e.target.closest('[data-col-quick]') : null;
    if (!q) return;
    var f = $('#collectionStatusFilter');
    if (f) f.value = q.getAttribute('data-col-quick') || 'all';
    collectionOpen = null;
    renderCollection(colFilter());
  });

  /* زر «دفع المطلوب الآن» داخل تفاصيل العميل */
  document.addEventListener('click', function (e) {
    var fill = e.target && e.target.closest ? e.target.closest('[data-fill-required]') : null;
    if (!fill) return;
    e.preventDefault();
    var cf = $('#mainCollectForm');
    if (!cf) return;
    var need = Number(fill.getAttribute('data-fill-required')) || 0;
    if (need > 0) {
      cf.elements.amount.value = String(need);
      updateMainCalc(cf);
      if (cf.elements.amount.focus) cf.elements.amount.focus();
    }
  });

  /* اليوم الافتراضي للتحصيل من الإعدادات */
  var defaultDueDayEl = $('#defaultDueDay');
  if (defaultDueDayEl) defaultDueDayEl.value = getDefaultDueDay() || '';
  var saveDefaultDueDayBtn = $('#saveDefaultDueDay');
  if (saveDefaultDueDayBtn) saveDefaultDueDayBtn.addEventListener('click', function () {
    var el = $('#defaultDueDay');
    var v = el ? parseInt(el.value, 10) : 0;
    if (el && String(el.value).trim() && !(v >= 1 && v <= 31)) {
      toast('يوم التحصيل يجب أن يكون من 1 إلى 31', true);
      return;
    }
    saveDefaultDueDay(v);
    toast((v >= 1 && v <= 31) ? ('تم حفظ يوم التحصيل الافتراضي: ' + v) : 'تم إلغاء اليوم الافتراضي');
    safeRun(function () { renderCollection(colFilter()); }, 'التحصيل بعد حفظ اليوم');
    safeRun(function () { renderWaPanel(); }, 'رسائل واتساب');
  });

  /* طريقة إضافة العميل والتحصيل — النظام الجديد (المبلغ الشهري) أو القديم (المدة) */
  var entryModeEl = $('#customerEntryMode');
  var entryModePassWrap = $('#entryModePassField');
  var entryModePassEl = $('#customerEntryModePass');
  function fillEntryModeForm() {
    var saved = getCustomerEntryMode();
    if (entryModeEl) entryModeEl.value = saved;
    if (entryModePassWrap) entryModePassWrap.hidden = saved !== 'duration';
    var state = $('#entryModeState');
    if (state) state.textContent = saved === 'monthly'
      ? 'المفعّل الآن: النظام الجديد — تكتب المبلغ الشهري والنظام يحسب عدد الأشهر وآخر شهر تلقائياً (وهو الافتراضي).'
      : 'المفعّل الآن: النظام القديم — تكتب المدة/عدد الشهور والنظام يحسب قيمة القسط.';
  }
  fillEntryModeForm();
  if (entryModeEl) entryModeEl.addEventListener('change', function () {
    if (entryModePassWrap) entryModePassWrap.hidden = entryModeEl.value !== 'duration';
  });
  var saveEntryModeBtn = $('#saveCustomerEntryMode');
  if (saveEntryModeBtn) saveEntryModeBtn.addEventListener('click', function () {
    if (!entryModeEl) return;
    var target = entryModeEl.value === 'duration' ? 'duration' : 'monthly';
    if (target === 'duration') {
      var typed = entryModePassEl ? String(entryModePassEl.value || '') : '';
      if (!typed) { toast('اكتب كلمة مرور التطبيق لتفعيل النظام القديم', true); return; }
      if (typed !== getPassword()) { toast('كلمة المرور غير صحيحة — النظام القديم لم يُفعّل', true); return; }
    }
    saveCustomerEntryMode(target);
    if (entryModePassEl) entryModePassEl.value = '';
    fillEntryModeForm();
    safeRun(function () { applyCustomerEntryModeUI(); }, 'واجهة إضافة العميل بعد تغيير النظام');
    toast(target === 'duration'
      ? 'تم تفعيل النظام القديم (المدة وعدد الشهور) ✓'
      : 'تم تفعيل النظام الجديد (المبلغ الشهري) ✓ — وهو الافتراضي');
  });

  safeRun(function () { renderCollection(''); renderCollectionSummary(); }, 'التحصيل');

  /* ============================================================
     الدواخل والخوارج — حركة مالية حقيقية محفوظة في localStorage
     ============================================================ */
  var KEY_LEDGER = 'app_ledger';

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_LEDGER = [];

  function getLedger() {
    try {
      var raw = localStorage.getItem(KEY_LEDGER);
      if (raw) return safeList(JSON.parse(raw), DEFAULT_LEDGER);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_LEDGER));
  }
  function saveLedger(list) {
    putRaw(KEY_LEDGER, JSON.stringify(list));
  }

  function ledgerTotals(includeAuto) {
    var list = getLedger().slice();
    if (includeAuto === undefined ? ledgerAutoOn() : includeAuto) list = list.concat(autoCashOps());
    var inc = 0, out = 0;
    list.forEach(function (t) {
      var a = Number(t.amount || 0);
      if (t.type === 'out') out += a; else inc += a;
    });
    return { inc: inc, out: out, net: inc - out, count: list.length };
  }

  function renderLedgerSummary() {
    var box = $('#ledgerSummary');
    if (!box) return;
    var t = ledgerTotals();
    box.innerHTML =
      '<div class="summary__box summary__box--in"><small>إجمالي الدواخل</small><b>' + money(t.inc) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--out"><small>إجمالي الخوارج</small><b>' + money(t.out) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--net"><small>الرصيد الصافي</small><b>' + money(t.net) + '</b><span>هـ.د</span></div>';
  }

  function renderLedger() {
    var tbody = $('#ledgerTbody');
    if (!tbody) return;

    var qEl = $('#ledgerSearch');
    var tfEl = $('#ledgerTypeFilter');
    var q = qEl ? String(qEl.value || '').trim() : '';
    var tf = tfEl ? tfEl.value : '';

    var showAuto = ledgerAutoOn();
    var list = getLedger().map(function (t, i) { return { t: t, i: i, auto: false }; });
    if (showAuto) autoCashOps().forEach(function (o) { list.push({ t: o, i: -1, auto: true }); });
    if (tf) list = list.filter(function (x) { return x.t.type === tf; });
    if (q) {
      list = list.filter(function (x) {
        return String(x.t.desc || '').indexOf(q) > -1 || String(x.t.note || '').indexOf(q) > -1;
      });
    }
    /* الأحدث أولاً */
    list.sort(function (a, b) {
      return String(b.t.date || '').localeCompare(String(a.t.date || '')) || (b.i - a.i);
    });

    var html = '';
    list.forEach(function (entry, n) {
      var t = entry.t;
      var isIn = t.type !== 'out';
      html += '<tr' + (entry.auto ? ' data-ledger-auto="1"' : ' data-ledger-idx="' + entry.i + '"') + '>' +
        '<td>' + (n + 1) + '</td>' +
        '<td>' + esc(formatDate(t.date)) + '</td>' +
        '<td class="cell-desc">' + esc(t.desc || '—') + partyChip(t) + customChipsHtml(t) +
          (entry.auto ? ' <span class="tag tag--warn" title="حركة تلقائية من مصدرها: تحصيل أو مدفوع فعلي">تلقائي</span>' : '') + '</td>' +
        '<td><span class="tag ' + (isIn ? 'tag--in' : 'tag--out') + '">' + (isIn ? 'دخل' : 'خرج') + '</span></td>' +
        '<td class="amount ' + (isIn ? 'pos' : 'neg') + '">' + (isIn ? '+ ' : '- ') + money(t.amount) + '</td>' +
        '<td class="cell-note">' + (t.note ? esc(t.note) : '—') + '</td>' +
        '<td class="col-cell">' + (entry.auto
          ? '<span class="cell-note">من المصدر</span>'
          : '<button type="button" class="btn btn--ghost btn--sm" data-edit-ledger="' + entry.i + '">تعديل</button>' +
            '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-ledger="' + entry.i + '">حذف</button>') + '</td>' +
        '</tr>';
    });

    if (!list.length) {
      html = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:26px">' +
        ((q || tf) ? 'لا توجد حركات مطابقة' : 'لا توجد حركات مالية بعد — أضف أول حركة من النموذج أعلاه') +
        '</td></tr>';
    }

    tbody.innerHTML = html;

    var countEl = $('#ledgerCount');
    if (countEl) countEl.textContent = list.length + ' حركة';
    var at = $('#ledgerAutoToggle');
    if (at) at.checked = showAuto;
  }

  /* ---------- العمليات النقدية التلقائية ---------- */
  var KEY_LEDGER_AUTO = 'app_ledger_auto';

  function ledgerAutoOn() {
    try { var v = localStorage.getItem(KEY_LEDGER_AUTO); return v === null ? true : v === '1'; }
    catch (e) { return true; }
  }

  /* كل عملية دفع أو قبض فعلي تظهر تلقائياً هنا: تحصيل من عميل، مقدم،
     مدفوع منا للعميل، مدفوع للمورد، أرباح مستلمة للشريك — مش ديون. */
  function autoCashOps() {
    var ops = [];
    getCustomers().forEach(function (c, ci) {
      var name = String(c.name || '').trim();
      var base = { auto: true, src: 'تلقائي' };
      (c.payments || []).forEach(function (p, k) {
        var amt = Number(p.amount || 0);
        if (amt > 0) ops.push(Object.assign({}, base, {
          key: 'auto:cus:' + ci + ':' + k, type: 'in', amount: amt, date: p.date || '',
          desc: 'تحصيل من العميل: ' + name, note: p.note || '',
          party: { type: 'customer', name: name }
        }));
      });
      var down = Number(c.down || 0);
      if (down > 0) ops.push(Object.assign({}, base, {
        key: 'auto:cus:' + ci + ':down', type: 'in', amount: down, date: c.startDate || '',
        desc: 'مقدم مدفوع من العميل: ' + name, note: '',
        party: { type: 'customer', name: name }
      }));
      /* المبلغ المدفوع منا للعميل لا يُسجَّل تلقائيًا هنا:
         لم يخرج نقدًا من الخزنة بعد، ويُستهلك مع الوقت بالمرسل والمصنعية. */
    });
    getEmployees().forEach(function (e2, ei) {
      var en = String(e2.name || '').trim();
      (e2.transactions || []).forEach(function (t, k) {
        var amt = Number(t.amount || 0);
        if (!(amt > 0)) return;
        var isRefund = t.type === 'refund';
        var lbl = t.type === 'salary' ? 'مرتب موظف'
          : t.type === 'advance' ? 'سلفة موظف'
          : t.type === 'bonus' ? 'مكافأة موظف' : 'استرداد من موظف';
        ops.push({
          auto: true, src: 'تلقائي', key: 'auto:emp:' + ei + ':' + k,
          type: isRefund ? 'in' : 'out', amount: amt, date: t.date || '',
          desc: lbl + ': ' + en, note: t.note || '',
          party: null
        });
      });
    });
    getSuppliers().forEach(function (s, si) {
      var name = String(s.name || '').trim();
      (s.tx || []).forEach(function (t, k) {
        var inc = Number(t.incoming || 0);
        var pd = Number(t.paid || 0);
        /* مرتجع بفلوس: المورد رجّع لنا مبلغ فيبقى دخل */
        if (inc < 0) ops.push({
          auto: true, src: 'تلقائي', key: 'auto:sup:' + si + ':' + k + ':ref',
          type: 'in', amount: Math.abs(inc), date: t.date || '',
          desc: 'مرتجع بفلوس من مورد: ' + name, note: t.desc || '',
          party: { type: 'supplier', name: name }
        });
        if (pd > 0) ops.push({
          auto: true, src: 'تلقائي', key: 'auto:sup:' + si + ':' + k,
          type: 'out', amount: pd, date: t.date || '',
          desc: 'مدفوع للمورد: ' + name, note: t.desc || '',
          party: { type: 'supplier', name: name }
        });
      });
    });
    getPartners().forEach(function (p, pi) {
      var name = String(p.name || '').trim();
      (p.profits || []).forEach(function (f, k) {
        var amt = Number(f.amount || 0);
        if (amt > 0) ops.push({
          auto: true, src: 'تلقائي', key: 'auto:prt:' + pi + ':' + k,
          type: 'out', amount: amt, date: f.date || '',
          desc: 'ربح مستلم للشريك: ' + name, note: f.note || '',
          party: { type: 'partner', name: name }
        });
      });
    });
    return ops;
  }

  /* اقتراح اسم الطرف حسب النوع المختار (بدل datalist اللي مش شغال على الموبايل) */
  function partyNamesFor(type) {
    var names = [];
    if (!type || type === 'customer') names = names.concat(getCustomers().map(function (c) { return c.name; }));
    if (!type || type === 'supplier') names = names.concat(getSuppliers().map(function (s) { return s.name; }));
    if (!type || type === 'partner') names = names.concat(getPartners().map(function (p) { return p.name; }));
    return names.filter(Boolean).filter(function (v, i, a) { return a.indexOf(v) === i; });
  }

  var partyInput = $('#ledgerPartyName'), partyPop = $('#partySuggest'), partyTypeSel = $('#ledgerPartyType');
  if (partyInput && partyPop) {
    var showPartySuggest = function () {
      var type = partyTypeSel ? partyTypeSel.value : '';
      var q = String(partyInput.value || '').trim();
      var items = partyNamesFor(type).filter(function (n) { return !q || n.indexOf(q) > -1; }).slice(0, 12);
      if (!items.length) {
        partyPop.innerHTML = '<div class="suggest-empty">' +
          (q ? 'مفيش اسم مسجّل مطابق — تقدر تسيب اللي كتبته وتكمل' : 'لا توجد أسماء مسجّلة لهذا النوع') + '</div>';
      } else {
        renderSuggest(partyPop, items, function (v) {
          partyInput.value = v;
          partyPop.hidden = true;
        }, q);
      }
      partyPop.hidden = false;
    };
    partyInput.addEventListener('input', showPartySuggest);
    partyInput.addEventListener('focus', showPartySuggest);
    partyInput.addEventListener('blur', function () { setTimeout(function () { partyPop.hidden = true; }, 160); });
    if (partyTypeSel) partyTypeSel.addEventListener('change', showPartySuggest);
  }

  /* مبدّل عرض العمليات التلقائية */
  var ledgerAutoToggle = $('#ledgerAutoToggle');
  if (ledgerAutoToggle) {
    ledgerAutoToggle.checked = ledgerAutoOn();
    ledgerAutoToggle.addEventListener('change', function () {
      try { localStorage.setItem(KEY_LEDGER_AUTO, this.checked ? '1' : '0'); } catch (e) {}
      renderLedger();
      renderLedgerSummary();
      toast(this.checked
        ? 'اتعرضت العمليات التلقائية (تحصيل ومدفوعات فعلية) ✓'
        : 'اتخفت العمليات التلقائية — الجدول بيعرض الحركات المنسوخة يدوياً بس');
    });
  }

  var ledgerForm = $('#ledgerForm');  var ledgerForm = $('#ledgerForm');
  if (ledgerForm) {
    ledgerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#ledgerError');
      var fail = function (m) { if (errEl) { errEl.textContent = m; errEl.hidden = false; } };
      var f = ledgerForm.elements;
      var date = f.date.value;
      var type = f.type.value === 'out' ? 'out' : 'in';
      var amount = parseFloat(f.amount.value);
      var desc = String(f.desc.value || '').trim();
      var note = String(f.note.value || '').trim();
      var party = readLedgerParty();

      var miss = [];
      if (!date) miss.push('التاريخ');
      if (!desc) miss.push('البيان');
      if (!(amount > 0)) miss.push('المبلغ');
      missingCustom('ledger', ledgerForm).forEach(function (m) { miss.push(m.label); });
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));
      if (errEl) errEl.hidden = true;

      var list = getLedger();
      if (ledgerEditIdx >= 0 && list[ledgerEditIdx]) {
        list[ledgerEditIdx] = { date: date, type: type, desc: desc, amount: amount, note: note, party: party, custom: collectCustomValues('ledger', ledgerForm) };
        saveLedger(list);
        endLedgerEdit();
        ledgerForm.reset();
        f.date.value = todayISO();
        fillCustomValues('ledger', {}, ledgerForm);
        f.type.value = type;
        renderLedger();
        renderLedgerSummary();
        toast('تم حفظ تعديل الحركة ✓');
        return;
      }
      list.push({ date: date, type: type, desc: desc, amount: amount, note: note, party: party, custom: collectCustomValues('ledger', ledgerForm) });
      saveLedger(list);

      ledgerForm.reset();
      f.date.value = todayISO();
      fillCustomValues('ledger', {}, ledgerForm);
      f.type.value = type;
      renderLedger();
      renderLedgerSummary();
      toast((type === 'out' ? 'تم تسجيل خرج' : 'تم تسجيل دخل') + ' بقيمة ' + money(amount));
    });

    ledgerForm.addEventListener('input', function () {
      var er = $('#ledgerError');
      if (er) er.hidden = true;
    });
    ledgerForm.addEventListener('change', function () {
      var er = $('#ledgerError');
      if (er) er.hidden = true;
    });
  }

  var ledgerSearch = $('#ledgerSearch');
  if (ledgerSearch) ledgerSearch.addEventListener('input', function () { renderLedger(); });

  var ledgerTypeFilter = $('#ledgerTypeFilter');
  if (ledgerTypeFilter) ledgerTypeFilter.addEventListener('change', function () { renderLedger(); });

  /* تعديل حركة */
  var ledgerEditIdx = -1;
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-edit-ledger]') : null;
    if (!btn) return;
    var idx = Number(btn.getAttribute('data-edit-ledger'));
    var list = getLedger();
    var t = list[idx];
    if (!t || !ledgerForm) return;
    ledgerEditIdx = idx;
    var f = ledgerForm.elements;
    f.date.value = t.date || todayISO();
    f.type.value = t.type === 'out' ? 'out' : 'in';
    f.amount.value = t.amount != null ? t.amount : '';
    f.desc.value = t.desc || '';
    f.note.value = t.note || '';
    fillCustomValues('ledger', t.custom || {}, ledgerForm);
    var submit = ledgerForm.querySelector('button[type="submit"]');
    if (submit) submit.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> حفظ التعديل';
    var cancel = $('#ledgerCancelEdit');
    if (cancel) cancel.hidden = false;
    if (ledgerForm.scrollIntoView) ledgerForm.scrollIntoView({ block: 'center' });
    toast('وضع التعديل — عدّل الحركة ثم احفظ');
  });

  function endLedgerEdit() {
    ledgerEditIdx = -1;
    if (!ledgerForm) return;
    var submit = ledgerForm.querySelector('button[type="submit"]');
    if (submit) submit.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> حفظ';
    var cancel = $('#ledgerCancelEdit');
    if (cancel) cancel.hidden = true;
  }

  var ledgerCancelEdit = $('#ledgerCancelEdit');
  if (ledgerCancelEdit) ledgerCancelEdit.addEventListener('click', function () {
    endLedgerEdit();
    if (ledgerForm) { ledgerForm.reset(); ledgerForm.elements.date.value = todayISO(); }
    toast('أُلغي التعديل');
  });

  /* حذف حركة */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-del-ledger]') : null;
    if (!btn) return;
    var idx = Number(btn.getAttribute('data-del-ledger'));
    var list = getLedger();
    if (!list[idx]) return;
    var label = list[idx].desc;
    list.splice(idx, 1);
    saveLedger(list);
    renderLedger();
    renderLedgerSummary();
    toast('تم حذف الحركة «' + label + '»');
  });

  if (ledgerForm) ledgerForm.elements.date.value = todayISO();

  /* ============================================================
     الشركاء — الحصص ورؤوس الأموال والأرباح والمسحوبات
     نصيب كل شريك = صافي أرباح السنة × الحصة ÷ 100  (محسوب تلقائياً)
     ============================================================ */
  var KEY_PARTNERS = 'app_partners';
  var KEY_PARTNER_PROFIT = 'app_partner_profit';

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_PARTNERS = [];
  var DEFAULT_PARTNER_PROFIT = 0;

  var AVATAR_CLASSES = ['avatar', 'avatar avatar--2', 'avatar avatar--3'];

  function getPartners() {
    try {
      var raw = localStorage.getItem(KEY_PARTNERS);
      if (raw) return safeList(JSON.parse(raw), DEFAULT_PARTNERS);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_PARTNERS));
  }
  function savePartners(list) {
    putRaw(KEY_PARTNERS, JSON.stringify(list));
  }

  function getPartnerProfit() {
    try {
      var raw = localStorage.getItem(KEY_PARTNER_PROFIT);
      if (raw !== null && raw !== '') { var n = Number(raw); if (isFinite(n)) return n; }
    } catch (e) {}
    return DEFAULT_PARTNER_PROFIT;
  }
  function setPartnerProfit(v) {
    try { localStorage.setItem(KEY_PARTNER_PROFIT, String(v)); } catch (e) {}
  }

  function derivePartner(p) {
    var share = Number(p.share || 0);
    var cut = Math.round((getPartnerProfit() * share) / 100);
    var withdrawals = Number(p.withdrawals || 0);
    /* حركاته من «الدواخل والخوارج» تُحسب في ملفه مباشرة:
       خرج له من الشركة = مسحوبة من رصيده، ودخل منه = عطى/أودع. */
    var pLed = null;
    try { pLed = partyLedger('partner', p.name); } catch (e2) {}
    var ledOut = pLed ? Number(pLed.out || 0) : 0;
    var ledIn = pLed ? Number(pLed.in || 0) : 0;
    return {
      share: share,
      capital: Number(p.capital || 0),
      cut: cut,
      withdrawals: withdrawals,
      ledOut: ledOut,
      ledIn: ledIn,
      net: cut + ledIn - (withdrawals + ledOut)
    };
  }

  function partnerTotals() {
    var t = { capital: 0, share: 0, cut: 0, withdrawals: 0, net: 0, count: 0 };
    getPartners().forEach(function (p) {
      var d = derivePartner(p);
      t.capital += d.capital;
      t.share += d.share;
      t.cut += d.cut;
      t.withdrawals += d.withdrawals;
      t.net += d.net;
      t.count++;
    });
    return t;
  }

  function renderPartnersSummary() {
    var box = $('#partnersSummary');
    if (!box) return;
    var t = partnerTotals();
    box.innerHTML =
      '<div class="summary__box summary__box--net"><small>إجمالي رأس المال</small><b>' + money(t.capital) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--in"><small>إجمالي النصيب من الأرباح</small><b>' + money(t.cut) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--out"><small>إجمالي المسحوبات</small><b>' + money(t.withdrawals) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--net"><small>إجمالي الصافي المستحق</small><b>' + money(t.net) + '</b><span>هـ.د</span></div>';
  }

  function renderPartnerCards() {
    var box = $('#partnerCards');
    if (!box) return;
    var list = getPartners();
    if (!list.length) {
      box.innerHTML = '<p class="panel__hint" style="grid-column:1/-1;margin:0">لا يوجد شركاء بعد — أضف أول شريك من النموذج أعلاه.</p>';
      return;
    }
    var html = '';
    list.forEach(function (p, i) {
      var d = derivePartner(p);
      html += '<div class="mini-card">' +
        '<div class="mini-card__top"><span class="' + AVATAR_CLASSES[i % 3] + '">' + esc(colInitials(p.name)) + '</span>' +
        '<div><b>' + esc(p.name || 'بدون اسم') + '</b><small>' + esc(p.role || 'شريك') + '</small></div></div>' +
        '<div class="mini-card__row"><span>الحصة</span><b>' + money(d.share) + '%</b></div>' +
        '<div class="mini-card__row"><span>رأس المال</span><b>' + money(d.capital) + '</b></div>' +
        '<div class="mini-card__row"><span>نصيبه من الأرباح</span><b class="pos">' + money(d.cut) + '</b></div>' +
        '<div class="bar"><i style="width:' + Math.min(100, Math.max(0, d.share)) + '%"></i></div>' +
        '</div>';
    });
    box.innerHTML = html;
  }

  function renderPartners() {
    var qEl = $('#partnerSearch');
    var q = qEl ? String(qEl.value || '').trim() : '';
    var allPartners = getPartners();
    var reviewOnly = !!reviewFilter.partners;
    var list = allPartners.map(function (p, i) { return { p: p, i: i }; });
    if (reviewOnly) list = list.filter(function (x) { return needsReviewOf(x.p); });
    if (q) {
      list = list.filter(function (x) {
        return String(x.p.name || '').indexOf(q) > -1 || String(x.p.role || '').indexOf(q) > -1;
      });
    }

    var tbody = $('#partnersTbody');
    if (tbody) {
      var html = '';
      list.forEach(function (entry, n) {
        var p = entry.p, d = derivePartner(p);
        html += '<tr>' +
          '<td>' + (n + 1) + '</td>' +
          '<td><div class="p-name"><span class="' + AVATAR_CLASSES[entry.i % 3] + '">' + esc(colInitials(p.name)) + '</span>' +
            '<div><b>' + esc(p.name || 'بدون اسم') + reviewBadgeHtml(p) + '</b>' +
            '<small>' + esc(p.role || '—') + (p.note ? ' · ' + esc(p.note) : '') + '</small></div></div></td>' +
          '<td><span class="share-pill">' + money(d.share) + '%</span></td>' +
          '<td class="amount pos">' + money(d.cut) + '</td>' +
          '<td class="amount">' + money(d.withdrawals) + '</td>' +
          '<td class="amount ' + (d.net >= 0 ? 'pos' : 'neg') + '">' + money(d.net) + '</td>' +
          '<td><span class="p-actions">' +
            '<button type="button" class="btn btn--primary btn--sm" data-partner-profile="' + entry.i + '">البروفايل</button>' +
            '<button type="button" class="btn btn--ghost btn--sm" data-edit-partner="' + entry.i + '">تعديل</button>' +
            '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-partner="' + entry.i + '">حذف</button>' +
          '</span></td>' +
          '</tr>';
      });
      if (!list.length) {
        html = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:26px">' +
          (reviewOnly ? 'مفيش شركاء محتاجين مراجعة'
            : q ? 'لا يوجد شريك مطابق' : 'لا يوجد شركاء بعد — أضف أول شريك من النموذج أعلاه') + '</td></tr>';
      }
      tbody.innerHTML = html;
    }

    syncReviewFilterUI('partners', allPartners);
    var cnt = $('#partnersCount');
    if (cnt) cnt.textContent = list.length + ' شريك' + (reviewOnly ? ' (محتاج مراجعة)' : '');

    var t = partnerTotals();
    var pill = $('#sharePill');
    if (pill) {
      var withShare = getPartners().filter(function (p) { return Number(p.share) > 0; }).length;
      var noShare = getPartners().length - withShare;
      var over = t.share > 100.0001;
      var incomplete = noShare === 0 && Math.abs(t.share - 100) >= 0.001;
      var sharesOk = !over && !incomplete;
      pill.textContent = over ? ('مجموع الحصص ' + money(t.share) + '% — تجاوز 100%')
        : (incomplete ? ('مجموع الحصص ' + money(t.share) + '% — لازم 100%')
        : (noShare ? ('مجموع الحصص المحدَّدة ' + money(t.share) + '% — الحصة اختيارية') : 'مجموع الحصص 100%'));
      pill.className = 'count-pill ' + (sharesOk ? 'count-pill--ok' : 'count-pill--warn');
    }

    var wt = $('#withdrawalsTotal');
    if (wt) wt.value = money(t.withdrawals);

    renderPartnerCards();
    renderPartnersSummary();
  }

  var profitForm = $('#profitForm');
  if (profitForm) {
    profitForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#profitError');
      var v = parseFloat(profitForm.elements.profit.value);
      if (!(v >= 0)) {
        if (errEl) { errEl.textContent = 'أدخل مبلغاً صحيحاً (صفر أو أكبر)'; errEl.hidden = false; }
        return;
      }
      if (errEl) errEl.hidden = true;
      setPartnerProfit(v);
      renderPartners();
      toast('تم تحديث صافي أرباح السنة — أُعيد توزيع النصيب على الشركاء');
    });
    profitForm.addEventListener('input', function () {
      var er = $('#profitError');
      if (er) er.hidden = true;
    });
  }

  var partnerForm = $('#partnerForm');

  function resetPartnerForm() {
    if (!partnerForm) return;
    partnerForm.reset();
    partnerForm.elements.idx.value = '-1';
    var btn = $('#partnerSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-plus"></use></svg> إضافة شريك';
    var cancel = $('#partnerCancelBtn');
    if (cancel) cancel.hidden = true;
    var er = $('#partnerError');
    if (er) er.hidden = true;
  }

  function startEditPartner(i) {
    var p = getPartners()[i];
    if (!p || !partnerForm) return;
    var f = partnerForm.elements;
    f.idx.value = String(i);
    f.name.value = p.name || '';
    f.role.value = p.role || 'شريك';
    f.share.value = p.share != null ? p.share : '';
    f.capital.value = p.capital != null ? p.capital : '';
    f.withdrawals.value = p.withdrawals != null ? p.withdrawals : '';
    f.note.value = p.note || '';
    var btn = $('#partnerSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> حفظ التعديل';
    var cancel = $('#partnerCancelBtn');
    if (cancel) cancel.hidden = false;
    var er = $('#partnerError');
    if (er) er.hidden = true;
    if (partnerForm.scrollIntoView) partnerForm.scrollIntoView({ block: 'center' });
    if (f.name.focus) f.name.focus();
  }

  if (partnerForm) {
    partnerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#partnerError');
      var fail = function (m) { if (errEl) { errEl.textContent = m; errEl.hidden = false; } };
      var f = partnerForm.elements;
      var name = String(f.name.value || '').trim();
      var role = f.role.value || 'شريك';
      var share = parseFloat(f.share.value);
      var capital = parseFloat(f.capital.value);
      var withdrawals = parseFloat(f.withdrawals.value) || 0;
      var note = String(f.note.value || '').trim();

      var miss = [];
      if (!name) miss.push('اسم الشريك');
      /* الحصة غير إجبارية — النسب تُحسب فقط إذا حُدّدت */
      if (share > 100) return fail('الحصة لا يمكن أن تتجاوز 100%');
      if (!(capital >= 0)) miss.push('رأس المال');
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));
      if (errEl) errEl.hidden = true;

      var list = getPartners();
      var idx = parseInt(f.idx.value, 10);
      var editing = idx >= 0 && !!list[idx];
      var rec = {
        name: name, role: role, share: isNaN(share) ? null : share,
        capital: capital, withdrawals: withdrawals, note: note,
        /* أرباح هذا الشريك المضافة يدوياً بالتاريخ والمبلغ */
        profits: (editing && list[idx] && list[idx].profits) ? list[idx].profits : []
      };
      if (editing) list[idx] = rec; else list.push(rec);
      savePartners(list);
      resetPartnerForm();
      renderPartners();
      toast(editing ? 'تم تعديل بيانات الشريك «' + name + '»' : 'تمت إضافة الشريك «' + name + '»');
    });

    partnerForm.addEventListener('input', function () {
      var er = $('#partnerError');
      if (er) er.hidden = true;
    });
    partnerForm.addEventListener('change', function () {
      var er = $('#partnerError');
      if (er) er.hidden = true;
    });
  }

  var partnerCancelBtn = $('#partnerCancelBtn');
  if (partnerCancelBtn) partnerCancelBtn.addEventListener('click', resetPartnerForm);

  var partnerSearch = $('#partnerSearch');
  if (partnerSearch) partnerSearch.addEventListener('input', function () { renderPartners(); });

  /* تعديل / حذف شريك */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var del = t.closest('[data-del-partner]');
    if (del) {
      var di = Number(del.getAttribute('data-del-partner'));
      var dl = getPartners();
      if (!dl[di]) return;
      var dname = dl[di].name;
      dl.splice(di, 1);
      savePartners(dl);
      if (partnerForm) {
        var cur = parseInt(partnerForm.elements.idx.value, 10);
        if (cur === di) resetPartnerForm();
        else if (cur > di) partnerForm.elements.idx.value = String(cur - 1);
      }
      renderPartners();
      toast('تم حذف الشريك «' + dname + '»');
      return;
    }

    var ed = t.closest('[data-edit-partner]');
    if (ed) startEditPartner(Number(ed.getAttribute('data-edit-partner')));
  });

  if (profitForm) profitForm.elements.profit.value = getPartnerProfit();
  safeRun(renderPartners, 'الشركاء');

  /* ============================================================
     الجمعيات — الجمعيات والأعضاء والاشتراكات
     حالة العضو تُحسب تلقائياً من المدفوع مقابل المطلوب
     ============================================================ */
  var KEY_ASSOCIATIONS = 'app_associations';
  var KEY_MEMBERS = 'app_members';

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_ASSOCIATIONS = [];

  /* لا بيانات افتراضية — كل قائمة تبدأ فاضية ويضيفها المستخدم. */
  var DEFAULT_MEMBERS = [];

  var ASSOC_ICON_COLORS = ['card__icon--blue', 'card__icon--pink', 'card__icon--amber'];

  function getAssociations() {
    try {
      var raw = localStorage.getItem(KEY_ASSOCIATIONS);
      if (raw) return safeList(JSON.parse(raw), DEFAULT_ASSOCIATIONS);
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_ASSOCIATIONS));
  }
  function saveAssociations(list) {
    putRaw(KEY_ASSOCIATIONS, JSON.stringify(list));
  }
  /* يضمن أن مجموع الدفعات = المدفوع (المدفوع هو المصدر الصحيح) */
  function normalizeMember(m) {
    if (!m || typeof m !== 'object') return m;
    if (!Array.isArray(m.payments)) m.payments = [];
    var sum = 0;
    m.payments.forEach(function (p) { sum += Number(p.amount || 0); });
    var diff = Math.round((Number(m.paid || 0) - sum) * 100) / 100;
    if (diff > 0.004) {
      m.payments.push({ month: currentMonthKey(), amount: diff, date: todayISO(), note: 'رصيد مُرحّل' });
    } else if (diff < -0.004) {
      for (var i = m.payments.length - 1; i >= 0 && diff < -0.004; i--) {
        var a = Number(m.payments[i].amount || 0);
        if (a <= -diff) { m.payments[i].amount = Math.round((a + diff) * 100) / 100; diff = 0; }
        else { diff = Math.round((diff + a) * 100) / 100; m.payments.splice(i, 1); }
      }
      if (diff < -0.004) m.payments.push({ month: currentMonthKey(), amount: diff, date: todayISO(), note: 'تسوية' });
    }
    return m;
  }
  function getMembers() {
    var list = null;
    try {
      var raw = localStorage.getItem(KEY_MEMBERS);
      if (raw) list = JSON.parse(raw);
    } catch (e) {}
    if (!Array.isArray(list)) list = JSON.parse(JSON.stringify(DEFAULT_MEMBERS));
    list.forEach(normalizeMember);
    return list;
  }
  function saveMembers(list) {
    putRaw(KEY_MEMBERS, JSON.stringify(list));
  }

  function deriveMember(m) {
    var fee = Number(m.fee || 0);
    var paid = Number(m.paid || 0);
    var status = (fee <= 0 || paid >= fee) ? 'مسدّد' : (paid > 0 ? 'معلّق' : 'متأخر');
    return { fee: fee, paid: paid, rest: Math.max(fee - paid, 0), status: status };
  }

  function assocStatusTag(status) {
    return status === 'مسدّد' ? 'tag--in' : (status === 'معلّق' ? 'tag--warn' : 'tag--out');
  }

  /* ----------------------------------------------------------
     نظام الدور: الجمعية تاخد وتبدي فلوس
     • كل عضو يدفع قيمة السهم كل شهر
     • حصيلة الشهر = قيمة السهم × عدد الأعضاء وتُقبض لصاحب الدور
     • الدور يُحدَّد من ترتيب الأعضاء وشهر بداية الدورة
     ---------------------------------------------------------- */

  function currentMonthKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  function monthKeyParts(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    return m ? { y: Number(m[1]), m: Number(m[2]) } : null;
  }

  function monthLabel(key) {
    var p = monthKeyParts(key);
    if (!p || p.m < 1 || p.m > 12) return '—';
    return AR_MONTH_NAMES[p.m - 1] + ' ' + p.y;
  }

  function monthLabelShort(key) {
    var p = monthKeyParts(key);
    if (!p || p.m < 1 || p.m > 12) return '—';
    return AR_MONTH_NAMES[p.m - 1] + ' ' + String(p.y).slice(2);
  }

  function shiftMonth(key, delta) {
    var p = monthKeyParts(key);
    if (!p) { p = monthKeyParts(currentMonthKey()); }
    var total = (p.y * 12) + (p.m - 1) + Number(delta || 0);
    if (total < 0) total = 0;
    return Math.floor(total / 12) + '-' + pad((total % 12) + 1);
  }

  function monthsBetween(fromKey, toKey) {
    var a = monthKeyParts(fromKey), b = monthKeyParts(toKey);
    if (!a || !b) return 0;
    return ((b.y * 12 + b.m) - (a.y * 12 + a.m));
  }

  function assocMonths(a) {
    var n = parseInt(a && a.months, 10);
    return (isFinite(n) && n >= 1) ? Math.min(n, 120) : 12;
  }
  function assocPayoutDay(a) {
    var n = parseInt(a && a.payoutDay, 10);
    return (isFinite(n) && n >= 1 && n <= 30) ? n : 1;
  }
  function assocStart(a) {
    return (a && monthKeyParts(a.startMonth)) ? a.startMonth : currentMonthKey();
  }
  function assocByName(name) {
    var found = null;
    getAssociations().forEach(function (a) { if (String(a.name) === String(name)) found = a; });
    return found;
  }
  /* مؤشرات الأعضاء (بالفهرس العام) تابعين لجمعية */
  function assocMemberIdxs(name) {
    var list = getMembers(), out = [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].assoc || '') === String(name)) out.push(i);
    }
    return out;
  }
  /* رقم الدور = ترتيب الإضافة داخل الجمعية (أو القيمة المحفوظة صراحة) */
  function memberOrderByIdx(globalIdx) {
    var list = getMembers();
    var m = list[globalIdx];
    if (!m) return 0;
    if (m.order != null && m.order !== '' && isFinite(Number(m.order))) return Number(m.order);
    var name = String(m.assoc || ''), pos = 0;
    for (var i = 0; i < list.length; i++) {
      if (i === globalIdx) return pos;
      if (String(list[i].assoc || '') === name) pos++;
    }
    return pos;
  }
  function nextOrderFor(assocName) {
    var idxs = assocMemberIdxs(assocName), max = -1;
    idxs.forEach(function (i) {
      var o = memberOrderByIdx(i);
      if (o > max) max = o;
    });
    return max + 1;
  }
  /* الحصيلة الشهرية = قيمة السهم × عدد الأعضاء (اللي بتقبضه الجمعية) */
  function assocPot(a) {
    if (!a) return 0;
    return Math.round(Number(a.fee || 0) * assocMemberIdxs(a.name).length);
  }
  /* مَن يقبض في رقم الدور index */
  function collectorAt(a, index) {
    var idxs = assocMemberIdxs(a.name);
    if (!idxs.length) return null;
    var M = assocMonths(a);
    var want = ((Number(index) % M) + M) % M;
    var list = getMembers();
    for (var i = 0; i < idxs.length; i++) {
      if (memberOrderByIdx(idxs[i]) === want) return list[idxs[i]];
    }
    return list[idxs[0]];
  }
  /* مَن يقبض في شهر معيّن */
  function collectorForMonth(a, monthKey) {
    if (!a) return null;
    var idx = monthsBetween(assocStart(a), monthKey);
    if (idx < 0) return null;
    return collectorAt(a, idx);
  }
  /* الشهر الذي يقع فيه دور العضو */
  function memberTurnMonth(globalIdx) {
    var m = getMembers()[globalIdx];
    if (!m) return null;
    var a = assocByName(m.assoc);
    if (!a) return null;
    return shiftMonth(assocStart(a), memberOrderByIdx(globalIdx));
  }
  /* مدة الدورة: بالأشهر والسنين */
  function cycleText(a) {
    var M = assocMonths(a);
    var y = Math.floor(M / 12), r = M % 12, parts = [];
    if (y) parts.push(y === 1 ? 'سنة' : (y === 2 ? 'سنتان' : y + ' سنوات'));
    if (r) parts.push(r === 1 ? 'شهر' : (r === 2 ? 'شهران' : r + ' أشهر'));
    return M + ' شهر (' + (parts.join(' و ') || '—') + ')';
  }
  /* دفعات العضو في شهر معيّن */
  function paidInMonth(m, monthKey) {
    var sum = 0;
    (m.payments || []).forEach(function (p) {
      if (String(p.month || '') === String(monthKey)) sum += Number(p.amount || 0);
    });
    return sum;
  }
  /* حالة العضو في شهر: مستقبلي = لم يحن، وإلّا مسدّد / معلّق / متأخر */
  function statusInMonth(m, monthKey, required) {
    if (String(monthKey) > currentMonthKey()) return 'لم يحن';
    var paid = paidInMonth(m, monthKey);
    if (required <= 0) return 'مسدّد';
    if (paid >= required) return 'مسدّد';
    if (paid > 0) return 'معلّق';
    return 'متأخر';
  }

  function assocTotals() {
    var t = { assocs: 0, members: 0, fee: 0, paid: 0, rest: 0 };
    t.assocs = getAssociations().length;
    getMembers().forEach(function (m) {
      var d = deriveMember(m);
      t.members++;
      t.fee += d.fee;
      t.paid += d.paid;
      t.rest += d.rest;
    });
    return t;
  }

  function renderAssocSummary() {
    var box = $('#assocSummary');
    if (!box) return;
    var t = assocTotals();
    box.innerHTML =
      '<div class="summary__box summary__box--net"><small>إجمالي الأعضاء</small><b>' + t.members + '</b><span>عضو</span></div>' +
      '<div class="summary__box summary__box--net"><small>إجمالي المستحق (اشتراكات)</small><b>' + money(t.fee) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--in"><small>إجمالي المحصّل</small><b>' + money(t.paid) + '</b><span>هـ.د</span></div>' +
      '<div class="summary__box summary__box--out"><small>المتبقي للتحصيل</small><b>' + money(t.rest) + '</b><span>هـ.د</span></div>';
  }

  function renderAssocCards() {
    var box = $('#assocCards');
    if (!box) return;
    var assocs = getAssociations();
    var members = getMembers();
    if (!assocs.length) {
      box.innerHTML = '<p class="panel__hint" style="grid-column:1/-1;margin:0">لا توجد جمعيات بعد — أضف أول جمعية من النموذج أعلاه.</p>';
      return;
    }
    var html = '';
    assocs.forEach(function (a, i) {
      var mine = members.filter(function (m) { return String(m.assoc || '') === a.name; });
      var feeSum = 0, paidSum = 0;
      mine.forEach(function (m) { var d = deriveMember(m); feeSum += d.fee; paidSum += d.paid; });
      var pct = feeSum > 0 ? Math.min(100, Math.round((paidSum / feeSum) * 100)) : 0;
      html += '<div class="mini-card">' +
        '<div class="mini-card__top"><span class="card__icon ' + ASSOC_ICON_COLORS[i % 3] + ' sm">' +
        '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-group"></use></svg></span>' +
        '<div><b>' + esc(a.name) + '</b><small>' + mine.length + ' عضو</small></div></div>' +
        '<div class="mini-card__row"><span>قيمة السهم / شهر</span><b>' + money(a.fee) + '</b></div>' +
        '<div class="mini-card__row"><span>الحصيلة الشهرية</span><b class="pos">' + money(assocPot(a)) + '</b></div>' +
        '<div class="mini-card__row"><span>مدّة الدورة</span><b>' + cycleText(a) + '</b></div>' +
        '<div class="mini-card__row"><span>يوم القبض</span><b>يوم ' + assocPayoutDay(a) + ' من كل شهر</b></div>' +
        '<div class="mini-card__row"><span>أول شهر</span><b>' + monthLabel(assocStart(a)) + '</b></div>' +
        '<div class="mini-card__row"><span>دور الشهر الحالي</span><b>' +
          esc((function () { var c = collectorForMonth(a, currentMonthKey()); return c ? (c.name || '—') : '—'; })()) + '</b></div>' +
        '<div class="mini-card__row"><span>المحصّل</span><b class="pos">' + money(paidSum) + '</b></div>' +
        '<div class="mini-card__row"><span>المتبقي</span><b class="neg">' + money(Math.max(feeSum - paidSum, 0)) + '</b></div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="assoc-card__actions">' +
          '<button type="button" class="btn btn--ghost btn--sm" data-edit-assoc="' + i + '">تعديل</button>' +
          '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-assoc="' + i + '">حذف</button>' +
        '</div>' +
        '</div>';
    });
    box.innerHTML = html;
  }

  function fillAssocSelects() {
    var assocs = getAssociations();
    var opts = assocs.map(function (a) {
      return '<option value="' + esc(a.name) + '">' + esc(a.name) + '</option>';
    }).join('');

    var sel = $('#memberAssoc');
    if (sel) {
      var keep = sel.value;
      sel.innerHTML = opts || '<option value="">— لا توجد جمعيات —</option>';
      if (keep && assocs.some(function (a) { return a.name === keep; })) sel.value = keep;
    }

    var f = $('#assocFilter');
    if (f) {
      var keepF = f.value;
      f.innerHTML = '<option value="">كل الجمعيات</option>' + opts;
      if (keepF && assocs.some(function (a) { return a.name === keepF; })) f.value = keepF;
    }
  }

  function renderAssociations() {
    fillAssocSelects();

    var qEl = $('#memberSearch');
    var afEl = $('#assocFilter');
    var q = qEl ? String(qEl.value || '').trim() : '';
    var af = afEl ? afEl.value : '';

    var list = getMembers().map(function (m, i) { return { m: m, i: i }; });
    if (af) list = list.filter(function (x) { return String(x.m.assoc || '') === af; });
    if (q) {
      list = list.filter(function (x) {
        return String(x.m.name || '').indexOf(q) > -1 || String(x.m.assoc || '').indexOf(q) > -1;
      });
    }

    var tbody = $('#membersTbody');
    if (tbody) {
      var html = '';
      list.forEach(function (entry, n) {
        var m = entry.m, d = deriveMember(m);
        html += '<tr>' +
          '<td>' + (n + 1) + '</td>' +
          '<td>' + esc(m.assoc || '—') + '</td>' +
          '<td><div class="p-name"><span class="' + AVATAR_CLASSES[entry.i % 3] + '">' + esc(colInitials(m.name)) + '</span>' +
            '<div><b>' + esc(m.name || 'بدون اسم') + '</b>' +
            (m.note ? '<small class="cell-sub">' + esc(m.note) + '</small>' : '') + '</div></div></td>' +
          '<td>' + esc(m.type || '—') + '</td>' +
          '<td class="amount">' + money(d.fee) + '</td>' +
          '<td class="amount pos">' + money(d.paid) + '</td>' +
          '<td class="amount ' + (d.rest > 0 ? 'neg' : 'pos') + '">' + money(d.rest) + '</td>' +
          '<td><span class="tag ' + assocStatusTag(d.status) + '">' + d.status + '</span></td>' +
          '<td>' + esc((function () { var t = memberTurnMonth(entry.i); return t ? monthLabel(t) : '—'; })()) + '</td>' +
          '<td><span class="p-actions">' +
            '<button type="button" class="btn btn--primary btn--sm" data-member-profile="' + entry.i + '" title="فتح بروفايل العضو">البروفايل</button>' +
            '<button type="button" class="btn btn--ghost btn--sm" data-edit-member="' + entry.i + '">تعديل</button>' +
            '<button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-member="' + entry.i + '">حذف</button>' +
          '</span></td>' +
          '</tr>';
      });
      if (!list.length) {
        html = '<tr><td colspan="10" style="text-align:center;color:var(--muted);padding:26px">' +
          ((q || af) ? 'لا يوجد عضو مطابق' : 'لا يوجد أعضاء بعد — أضف أول عضو من النموذج أعلاه') + '</td></tr>';
      }
      tbody.innerHTML = html;
    }

    var mc = $('#membersCount');
    if (mc) mc.textContent = list.length + ' عضو';
    var ac = $('#assocsCount');
    if (ac) ac.textContent = getAssociations().length + ' جمعية';

    renderAssocCards();
    renderAssocSummary();
    renderAssocMatrix();
  }

  /* ---------- جدول الأدوار الشهرية (مين بيقبض فين) ---------- */
  function assocStatusClass(st) {
    return st === 'مسدّد' ? 'tag--in' : (st === 'معلّق' ? 'tag--warn' : (st === 'متأخر' ? 'tag--out' : ''));
  }

  function renderAssocMatrix() {
    var head = $('#matrixHead'), body = $('#matrixTbody'), wrap = $('#matrixWrap');
    var hint = $('#matrixHint'), note = $('#matrixNote');
    if (!head || !body || !wrap) return;
    var af = $('#assocFilter');
    var selName = af ? af.value : '';
    var assocs = getAssociations();
    var a = selName ? assocByName(selName) : (assocs[0] || null);
    if (!a) {
      wrap.hidden = true;
      if (note) note.hidden = true;
      if (hint) { hint.hidden = false; hint.textContent = 'لا توجد جمعيات بعد — أضف جمعية أولاً.'; }
      return;
    }
    if (hint) hint.hidden = true;

    var M = assocMonths(a), shown = Math.min(M, 14), start = assocStart(a);
    var idxs = assocMemberIdxs(a.name), list = getMembers();
    var cols = [];
    for (var c = 0; c < shown; c++) cols.push(shiftMonth(start, c));

    head.innerHTML = '<tr><th style="width:52px">#</th><th>العضو</th>' +
      cols.map(function (k) {
        var col = collectorForMonth(a, k);
        return '<th style="min-width:118px">' + monthLabelShort(k) +
          '<br><span class="cell-sub">' + esc(col ? (col.name || '—') : '—') + '</span></th>';
      }).join('') + '</tr>';

    body.innerHTML = idxs.map(function (gi, n) {
      var m = list[gi];
      var required = Number(m.fee || 0);
      var turn = memberTurnMonth(gi);
      var cells = cols.map(function (k) {
        var st = statusInMonth(m, k, required);
        return '<td><span class="tag ' + assocStatusClass(st) + '">' + st +
          (turn && k === turn ? ' ★' : '') + '</span></td>';
      }).join('');
      return '<tr><td>' + (n + 1) + '</td><td><b>' + esc(m.name || '—') + '</b></td>' + cells + '</tr>';
    }).join('') ||
      '<tr><td colspan="' + (shown + 2) + '" style="text-align:center;color:var(--muted);padding:20px">' +
      'لا يوجد أعضاء في هذه الجمعية</td></tr>';

    wrap.hidden = false;
    if (note) {
      var now = collectorForMonth(a, currentMonthKey());
      note.hidden = false;
      note.innerHTML = '<b>' + esc(a.name) + '</b> — الحصيلة الشهرية <b>' + money(assocPot(a)) +
        '</b> • يوم القبض <b>يوم ' + assocPayoutDay(a) + '</b> • الدورة <b>' + cycleText(a) +
        '</b> • أول شهر <b>' + monthLabel(start) + '</b> • دور الشهر الحالي <b>' +
        esc(now ? (now.name || '—') : '—') + '</b>' +
        (M > shown ? ' — الجدول معروض لأول ' + shown + ' شهر من ' + M + ' شهر' : '') +
        ' — ★ تعني الشهر الذي يقبض فيه العضو.';
    }
  }

  /* ---------- إضافة / تعديل جمعية ---------- */
  var assocForm = $('#assocForm');

  function resetAssocForm() {
    if (!assocForm) return;
    assocForm.reset();
    assocForm.elements.idx.value = '-1';
    var btn = $('#assocSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-plus"></use></svg> إضافة جمعية';
    var cancel = $('#assocCancelBtn');
    if (cancel) cancel.hidden = true;
    var er = $('#assocError');
    if (er) er.hidden = true;
  }

  function startEditAssoc(i) {
    var a = getAssociations()[i];
    if (!a || !assocForm) return;
    var f = assocForm.elements;
    f.idx.value = String(i);
    f.name.value = a.name || '';
    f.fee.value = a.fee != null ? a.fee : '';
    if (f.months) f.months.value = a.months != null ? a.months : '';
    if (f.payoutDay) f.payoutDay.value = a.payoutDay != null ? a.payoutDay : '';
    if (f.startMonth) f.startMonth.value = a.startMonth || '';
    var btn = $('#assocSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> حفظ التعديل';
    var cancel = $('#assocCancelBtn');
    if (cancel) cancel.hidden = false;
    var er = $('#assocError');
    if (er) er.hidden = true;
    if (assocForm.scrollIntoView) assocForm.scrollIntoView({ block: 'center' });
    if (f.name.focus) f.name.focus();
  }

  if (assocForm) {
    assocForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#assocError');
      var fail = function (m) { if (errEl) { errEl.textContent = m; errEl.hidden = false; } };
      var f = assocForm.elements;
      var name = String(f.name.value || '').trim();
      var fee = parseFloat(f.fee.value);
      var monthsRaw = f.months ? parseInt(f.months.value, 10) : NaN;
      var dayRaw = f.payoutDay ? parseInt(f.payoutDay.value, 10) : NaN;
      var startRaw = f.startMonth ? String(f.startMonth.value || '').trim() : '';

      var miss = [];
      if (!name) miss.push('اسم الجمعية');
      if (!(fee >= 0)) miss.push('قيمة الاشتراك السنوي');
      if (f.months && f.months.value !== '' && !(monthsRaw >= 1)) miss.push('عدد شهور الدورة (1 على الأقل)');
      if (f.payoutDay && f.payoutDay.value !== '' && !(dayRaw >= 1 && dayRaw <= 30)) miss.push('يوم القبض بين 1 و30');
      if (startRaw && !monthKeyParts(startRaw)) miss.push('أول شهر بصيغة سنة-شهر مثال 2026-11');
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));

      var months = isFinite(monthsRaw) && monthsRaw >= 1 ? Math.min(monthsRaw, 120) : 12;
      var payoutDay = isFinite(dayRaw) && dayRaw >= 1 && dayRaw <= 30 ? dayRaw : 1;
      var startMonth = monthKeyParts(startRaw) ? startRaw : currentMonthKey();

      var list = getAssociations();
      var idx = parseInt(f.idx.value, 10);
      var editing = idx >= 0 && !!list[idx];
      if (editing) {
        if (list.some(function (a, j) { return j !== idx && a.name === name; })) {
          return fail('فيه جمعية بنفس الاسم');
        }
        var oldName = list[idx].name;
        list[idx] = { name: name, fee: fee, months: months, payoutDay: payoutDay, startMonth: startMonth };
        saveAssociations(list);
        if (oldName !== name) {
          var mem = getMembers();
          var touched = false;
          mem.forEach(function (m) { if (m.assoc === oldName) { m.assoc = name; touched = true; } });
          if (touched) saveMembers(mem);
        }
      } else {
        if (list.some(function (a) { return a.name === name; })) return fail('فيه جمعية بنفس الاسم');
        list.push({ name: name, fee: fee, months: months, payoutDay: payoutDay, startMonth: startMonth });
        saveAssociations(list);
      }
      if (errEl) errEl.hidden = true;
      resetAssocForm();
      renderAssociations();
      toast(editing ? 'تم تعديل الجمعية «' + name + '»' : 'تمت إضافة الجمعية «' + name + '»');
    });

    assocForm.addEventListener('input', function () {
      var er = $('#assocError');
      if (er) er.hidden = true;
    });
    assocForm.addEventListener('change', function () {
      var er = $('#assocError');
      if (er) er.hidden = true;
    });
  }

  var assocCancelBtn = $('#assocCancelBtn');
  if (assocCancelBtn) assocCancelBtn.addEventListener('click', resetAssocForm);

  /* ---------- إضافة / تعديل عضو ---------- */
  var memberForm = $('#memberForm');

  function resetMemberForm() {
    if (!memberForm) return;
    memberForm.reset();
    memberForm.elements.idx.value = '-1';
    var btn = $('#memberSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-plus"></use></svg> إضافة عضو';
    var cancel = $('#memberCancelBtn');
    if (cancel) cancel.hidden = true;
    var er = $('#memberError');
    if (er) er.hidden = true;
    /* رجّع قيمة الاشتراك لافتراضي الجمعية المختارة */
    var assocs = getAssociations();
    var a = memberForm.elements.assoc.value;
    var found = null;
    assocs.forEach(function (x) { if (x.name === a) found = x; });
    if (found) memberForm.elements.fee.value = found.fee;
  }

  function startEditMember(i) {
    var m = getMembers()[i];
    if (!m || !memberForm) return;
    var f = memberForm.elements;
    f.idx.value = String(i);
    f.assoc.value = m.assoc || '';
    f.name.value = m.name || '';
    f.type.value = m.type || 'سنوي';
    f.fee.value = m.fee != null ? m.fee : '';
    f.paid.value = m.paid != null ? m.paid : '';
    f.note.value = m.note || '';
    var btn = $('#memberSubmitBtn');
    if (btn) btn.innerHTML = '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"></use></svg> حفظ التعديل';
    var cancel = $('#memberCancelBtn');
    if (cancel) cancel.hidden = false;
    var er = $('#memberError');
    if (er) er.hidden = true;
    if (memberForm.scrollIntoView) memberForm.scrollIntoView({ block: 'center' });
    if (f.name.focus) f.name.focus();
  }

  if (memberForm) {
    memberForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#memberError');
      var fail = function (m) { if (errEl) { errEl.textContent = m; errEl.hidden = false; } };
      var f = memberForm.elements;
      var assoc = f.assoc.value;
      var name = String(f.name.value || '').trim();
      var type = f.type.value || 'سنوي';
      var fee = parseFloat(f.fee.value);
      var paid = parseFloat(f.paid.value) || 0;
      var note = String(f.note.value || '').trim();

      var miss = [];
      if (!assoc) miss.push('الجمعية');
      if (!name) miss.push('اسم العضو');
      if (!(fee > 0)) miss.push('قيمة الاشتراك');
      if (miss.length) {
        if (!getAssociations().length) return fail('لا توجد جمعيات بعد — أضف جمعية أولاً');
        return fail('الرجاء إدخال: ' + miss.join('، '));
      }
      if (errEl) errEl.hidden = true;

      var list = getMembers();
      var idx = parseInt(f.idx.value, 10);
      var editing = idx >= 0 && !!list[idx];
      var rec = {
        assoc: assoc, name: name, type: type, fee: fee, paid: paid, note: note,
        order: (editing && list[idx].assoc === assoc) ? list[idx].order : nextOrderFor(assoc),
        payments: (editing && list[idx].payments) ? list[idx].payments : []
      };
      normalizeMember(rec);
      if (editing) list[idx] = rec; else list.push(rec);
      saveMembers(list);
      resetMemberForm();
      renderAssociations();
      toast(editing ? 'تم تعديل بيانات العضو «' + name + '»' : 'تمت إضافة العضو «' + name + '»');
    });

    memberForm.addEventListener('input', function () {
      var er = $('#memberError');
      if (er) er.hidden = true;
    });
    memberForm.addEventListener('change', function () {
      var er = $('#memberError');
      if (er) er.hidden = true;
    });
  }

  var memberCancelBtn = $('#memberCancelBtn');
  if (memberCancelBtn) memberCancelBtn.addEventListener('click', resetMemberForm);

  var memberSearch = $('#memberSearch');
  if (memberSearch) memberSearch.addEventListener('input', function () { renderAssociations(); });

  var assocFilter = $('#assocFilter');
  if (assocFilter) assocFilter.addEventListener('change', function () { renderAssociations(); });

  /* قيمة الاشتراك تتبع الجمعية المختارة */
  if (memberForm) {
    memberForm.elements.assoc.addEventListener('change', function () {
      if (String(memberForm.elements.idx.value) !== '-1') return; /* وقت التعديل لا نلمس الحقول */
      var assocs = getAssociations();
      var a = this.value;
      assocs.forEach(function (x) { if (x.name === a) memberForm.elements.fee.value = x.fee; });
    });
  }

  /* تعديل / حذف (جمعية أو عضو) */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var da = t.closest('[data-del-assoc]');
    if (da) {
      var ai = Number(da.getAttribute('data-del-assoc'));
      var alist = getAssociations();
      var a = alist[ai];
      if (!a) return;
      var linked = getMembers().filter(function (m) { return String(m.assoc || '') === a.name; }).length;
      if (linked > 0) {
        toast('لا يمكن حذف «' + a.name + '» — فيها ' + linked + ' عضو. امسحهم أولاً', true);
        return;
      }
      alist.splice(ai, 1);
      saveAssociations(alist);
      if (assocForm) {
        var ca = parseInt(assocForm.elements.idx.value, 10);
        if (ca === ai) resetAssocForm();
        else if (ca > ai) assocForm.elements.idx.value = String(ca - 1);
      }
      renderAssociations();
      toast('تم حذف الجمعية «' + a.name + '»');
      return;
    }

    var ea = t.closest('[data-edit-assoc]');
    if (ea) { startEditAssoc(Number(ea.getAttribute('data-edit-assoc'))); return; }

    var dm = t.closest('[data-del-member]');
    if (dm) {
      var mi = Number(dm.getAttribute('data-del-member'));
      var mlist = getMembers();
      if (!mlist[mi]) return;
      var mname = mlist[mi].name;
      mlist.splice(mi, 1);
      saveMembers(mlist);
      if (memberForm) {
        var cm = parseInt(memberForm.elements.idx.value, 10);
        if (cm === mi) resetMemberForm();
        else if (cm > mi) memberForm.elements.idx.value = String(cm - 1);
      }
      renderAssociations();
      toast('تم حذف العضو «' + mname + '»');
      return;
    }

    var em = t.closest('[data-edit-member]');
    if (em) startEditMember(Number(em.getAttribute('data-edit-member')));
  });

  safeRun(renderAssociations, 'الجمعيات');

  /* ============================================================
     التصدير (Excel / PDF) + ربط Google Drive
     الملفات بتتبنى محلياً في export.js — من غير أي مكتبة خارجية
     ============================================================ */
  var EXPORT_SECTIONS = [
    { key: 'customers',    label: 'العملاء',          icon: 'ic-users' },
    { key: 'suppliers',    label: 'الموردون',         icon: 'ic-truck' },
    { key: 'collection',   label: 'التحصيل',          icon: 'ic-coins' },
    { key: 'ledger',       label: 'الدواخل والخوارج', icon: 'ic-exchange' },
    { key: 'partners',     label: 'الشركاء',          icon: 'ic-link' },
    { key: 'associations', label: 'الجمعيات',         icon: 'ic-group' },
    { key: 'stores',       label: 'المخازن',          icon: 'ic-truck' }
  ];

  var MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var MIME_PDF = 'application/pdf';

  function exportStamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      '-' + pad(d.getHours()) + pad(d.getMinutes());
  }

  /* ---------- بناء التقارير ---------- */
  function reportCustomers() {
    var list = getCustomers();
    var rows = [], tTotal = 0, tPaid = 0, tRest = 0;
    list.forEach(function (c, i) {
      var d = derive(c);
      var paid = d.down + d.paid;
      tTotal += d.total; tPaid += paid; tRest += d.rest;
      rows.push([i + 1, c.name || '', c.phone || '', c.address || '', c.status || '',
        d.total, d.down, d.due, paid, d.rest]);
    });
    return {
      title: 'العملاء',
      subtitle: 'عدد العملاء: ' + list.length,
      columns: ['#', 'اسم العميل', 'الهاتف', 'العنوان', 'الحالة', 'الإجمالي', 'المقدم', 'المطلوب', 'المدفوع', 'المتبقي'],
      moneyCols: [5, 6, 7, 8, 9],
      rows: rows,
      summary: [
        { label: 'عدد العملاء', value: String(list.length) },
        { label: 'الإجمالي', value: money(tTotal) },
        { label: 'المدفوع', value: money(tPaid) },
        { label: 'المتبقي', value: money(tRest) }
      ]
    };
  }

  function reportSuppliers() {
    var list = getSuppliers();
    var rows = [], ti = 0, tp = 0, tr = 0;
    list.forEach(function (s, i) {
      var d = deriveSup(s);
      ti += d.incoming; tp += d.paid; tr += d.rest;
      rows.push([i + 1, s.name || '', s.job || '', s.phone || '', s.address || '', d.incoming, d.paid, d.rest]);
    });
    return {
      title: 'الموردون',
      subtitle: 'عدد الموردين: ' + list.length,
      columns: ['#', 'المورد', 'المهنة', 'الهاتف', 'العنوان', 'الوارد', 'المدفوع', 'الباقي'],
      moneyCols: [5, 6, 7],
      rows: rows,
      summary: [
        { label: 'عدد الموردين', value: String(list.length) },
        { label: 'الوارد', value: money(ti) },
        { label: 'المدفوع', value: money(tp) },
        { label: 'الباقي', value: money(tr) }
      ]
    };
  }

  function reportCollection() {
    var list = getCustomers();
    var rows = [], count = 0, paidSum = 0, restSum = 0;
    list.forEach(function (c) {
      var d = derive(c);
      restSum += d.rest;
      var running = d.due - d.later;
      if (!d.pays.length) {
        rows.push([c.name || '', '—', running, 0, '—', running, 'لا توجد دفعات']);
      } else {
        d.pays.forEach(function (p, i) {
          var before = running;
          var amt = Number(p.amount || 0);
          running = Math.max(running - amt, 0);
          count++;
          paidSum += amt;
          rows.push([c.name || '', formatDate(p.date), before, amt, p.no || (i + 1), running, p.note || '']);
        });
      }
    });
    return {
      title: 'التحصيل',
      subtitle: 'عدد الدفعات المسجّلة: ' + count,
      columns: ['العميل', 'التاريخ', 'المبلغ قبل الدفعة', 'المدفوع', 'المرة', 'المتبقي بعد الدفعة', 'ملاحظة'],
      moneyCols: [2, 3, 5],
      totalCols: [3],
      rows: rows,
      summary: [
        { label: 'عدد الدفعات', value: String(count) },
        { label: 'إجمالي الدفعات', value: money(paidSum) },
        { label: 'المتبقي للتحصيل', value: money(restSum) }
      ]
    };
  }

  function reportLedger() {
    var list = getLedger().slice();
    if (ledgerAutoOn()) list = list.concat(autoCashOps());
    list.sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    var rows = [], inc = 0, out = 0;
    list.forEach(function (t, i) {
      var a = Number(t.amount || 0);
      if (t.type === 'out') out += a; else inc += a;
      rows.push([i + 1, formatDate(t.date), t.desc || '', t.type === 'out' ? 'خرج' : 'دخل', a, t.note || '']);
    });
    return {
      title: 'الدواخل والخوارج',
      subtitle: 'عدد الحركات: ' + list.length,
      columns: ['#', 'التاريخ', 'البيان', 'النوع', 'المبلغ', 'ملاحظة'],
      moneyCols: [4],
      totalRow: false,   /* الدخل والخرج بيتجمّعوا في بطاقات الملخص لا في صف واحد */
      rows: rows,
      summary: [
        { label: 'عدد الحركات', value: String(list.length) },
        { label: 'الداخلات', value: money(inc) },
        { label: 'الخوارج', value: money(out) },
        { label: 'الرصيد الصافي', value: money(inc - out) }
      ]
    };
  }

  function reportPartners() {
    var list = getPartners();
    var rows = [], tc = 0, tw = 0, tn = 0;
    list.forEach(function (p, i) {
      var d = derivePartner(p);
      tc += d.capital; tw += d.withdrawals; tn += d.net;
      rows.push([i + 1, p.name || '', p.role || '', d.share, d.capital, d.cut, d.withdrawals, d.net]);
    });
    return {
      title: 'الشركاء',
      subtitle: 'عدد الشركاء: ' + list.length,
      columns: ['#', 'الشريك', 'الصفة', 'الحصة %', 'رأس المال', 'نصيبه من الأرباح', 'مسحوبات', 'الصافي المستحق'],
      moneyCols: [4, 5, 6, 7],
      totalCols: [4, 5, 6, 7],
      rows: rows,
      summary: [
        { label: 'رأس المال', value: money(tc) },
        { label: 'صافي أرباح السنة', value: money(getPartnerProfit()) },
        { label: 'المسحوبات', value: money(tw) },
        { label: 'الصافي المستحق', value: money(tn) }
      ]
    };
  }

  function reportAssociations() {
    var members = getMembers();
    var rows = [], fee = 0, paid = 0, rest = 0;
    members.forEach(function (m, i) {
      var d = deriveMember(m);
      fee += d.fee; paid += d.paid; rest += d.rest;
      var turn = memberTurnMonth(i);
      var asc = assocByName(m.assoc);
      rows.push([i + 1, m.assoc || '', m.name || '', m.type || '', d.fee, d.paid, d.rest, d.status,
        turn ? monthLabel(turn) : '—',
        asc ? assocPot(asc) : 0,
        asc ? ('يوم ' + assocPayoutDay(asc) + ' من كل شهر') : '—',
        m.note || '']);
    });
    return {
      title: 'الجمعيات',
      subtitle: 'عدد الجمعيات: ' + getAssociations().length + ' — عدد الأعضاء: ' + members.length,
      columns: ['#', 'الجمعية', 'العضو', 'نوع الاشتراك', 'المستحق', 'المدفوع', 'المتبقي', 'الحالة',
        'موعد قبضه', 'الحصيلة الشهرية', 'يوم القبض', 'ملاحظة'],
      moneyCols: [4, 5, 6, 9],
      rows: rows,
      summary: [
        { label: 'الجمعيات', value: String(getAssociations().length) },
        { label: 'الأعضاء', value: String(members.length) },
        { label: 'المستحق', value: money(fee) },
        { label: 'المحصّل', value: money(paid) },
        { label: 'المتبقي', value: money(rest) }
      ]
    };
  }

  function numOrText(v) {
    var n = Number(String(v == null ? '' : v).replace(/,/g, ''));
    return isFinite(n) ? n : (v == null ? '' : v);
  }

  function reportAll() {
    var cust = reportCustomers(), sup = reportSuppliers(), col = reportCollection();
    var led = reportLedger(), par = reportPartners(), asc = reportAssociations();
    var rows = [
      ['العملاء', getCustomers().length, cust.summary[1].value, cust.summary[3].value],
      ['الموردون', getSuppliers().length, sup.summary[1].value, sup.summary[3].value],
      ['التحصيل', Number(col.summary[0].value), col.summary[1].value, col.summary[2].value],
      ['الدواخل والخوارج', Number(led.summary[0].value), led.summary[1].value, led.summary[3].value],
      ['الشركاء', getPartners().length, par.summary[0].value, par.summary[3].value],
      ['الجمعيات', getMembers().length, asc.summary[2].value, asc.summary[4].value]
    ];
    /* قيم رقمية حقيقية عشان Excel ينسّقها بالفواصل تلقائياً */
    rows = rows.map(function (r) {
      return [r[0], r[1], numOrText(r[2]), numOrText(r[3])];
    });
    return {
      title: 'ملخّص التطبيق',
      subtitle: orgReportName() + ' — ' + new Date().toLocaleDateString('ar-EG'),
      columns: ['القسم', 'العدد', 'الإجمالي / المستحق', 'المتبقي / الصافي'],
      moneyCols: [2, 3],
      totalRow: false,
      rows: rows,
      summary: [
        { label: 'الأقسام', value: String(EXPORT_SECTIONS.length) },
        { label: 'العملاء', value: String(getCustomers().length) },
        { label: 'الشركاء', value: String(getPartners().length) },
        { label: 'أعضاء الجمعيات', value: String(getMembers().length) }
      ]
    };
  }

  function buildReport(key) {
    switch (key) {
      case 'customers': return reportCustomers();
      case 'suppliers': return reportSuppliers();
      case 'collection': return reportCollection();
      case 'ledger': return reportLedger();
      case 'partners': return reportPartners();
      case 'associations': return reportAssociations();
      case 'stores': return reportStores();
      default: return reportAll();
    }
  }

  function reportWidths(report) {
    var n = report.columns.length, out = [];
    var money = report.moneyCols || [];
    for (var i = 0; i < n; i++) {
      var max = String(report.columns[i] == null ? '' : report.columns[i]).length;
      report.rows.forEach(function (r) {
        var v = r[i];
        var str;
        if (money.indexOf(i) !== -1 && typeof v === 'number' && isFinite(v)) {
          str = v.toLocaleString('en-US', { maximumFractionDigits: 2 });
        } else {
          str = v == null ? '' : String(v);
        }
        if (str.length > max) max = str.length;
      });
      out.push(Math.max(14, Math.round(max * 2.0) + 6));
    }
    return out;
  }

  function reportToSheet(report) {
    return {
      name: report.title,
      title: report.title,
      subtitle: report.subtitle || '',
      columns: report.columns,
      rows: report.rows,
      widths: reportWidths(report),
      moneyCols: report.moneyCols || [],
      summary: report.summary || [],
      totalRow: true
    };
  }

  /* ورقة ملف (صف رأس + صفوف) → تقرير للـPDF بنفس التفصيل */
  function sheetToReport(sh) {
    var rows = sh.rows || [];
    var header = (rows[0] || []).slice();
    var body = rows.slice(1).map(function (r) { return (r || []).slice(); });
    return {
      title: sh.title || sh.name || '',
      subtitle: sh.subtitle || '',
      columns: header,
      rows: body,
      moneyCols: sh.moneyCols || [],
      totalRow: sh.totalRow !== false
    };
  }

  /* كل أوراق الملف في PDF واحد — تفصيل كامل زي الشاشة، مش اختصار */
  function sheetsToPdf(sheets) {
    if (typeof ExportKit === 'undefined' || !ExportKit.hasCanvas || !ExportKit.hasCanvas()) return null;
    var reports = (sheets || []).map(sheetToReport);
    var canvases = [];
    if (typeof ExportKit.drawReportsPages === 'function') {
      /* كل الأوراق في تدفّق واحد: الأقسام الصغيرة تتشارك الصفحة بدل
         صفحة شبه فاضية لكل قسم. */
      canvases = ExportKit.drawReportsPages(reports) || [];
    } else {
      reports.forEach(function (r) {
        var pages = ExportKit.drawReportPages(r);
        if (pages && pages.length) canvases = canvases.concat(pages);
      });
    }
    if (!canvases.length) return null;
    return ExportKit.canvasesToPdf(canvases);
  }

  /* تفصيل إضافي مع تقرير القسم: نفس بيانات الشاشة سطر بسطر */
  function reportCustomerSends() {
    var rows = [['العميل', 'الشغلانة', 'التاريخ', 'المرسل / البيان', 'الكمية', 'السعر', 'الإجمالي', 'المصدر']];
    getCustomers().forEach(function (c) {
      var d = derive(c);
      mergedSendEntries(c, d).forEach(function (e) {
        var x = e.x;
        rows.push([c.name || '', x.work || '', formatDate(x.date), x.desc || '',
          x.qty === '' || x.qty == null ? '—' : x.qty,
          x.price === '' || x.price == null ? '—' : x.price,
          Number(x.total || 0),
          e.linked ? ('توريد مورد: ' + (x.supplier || '')) : 'مرسل من موارد']);
      });
    });
    return {
      title: 'تفصيل المرسل من موارد (كل العملاء)',
      subtitle: 'كل بند مرسل على حدة — زي شاشة ملف العميل',
      columns: rows[0], rows: rows.slice(1),
      moneyCols: [6], totalRow: true,
      summary: [{ label: 'عدد البنود', value: String(rows.length - 1) }]
    };
  }

  function reportSupplierTx() {
    var rows = [['المورد', 'التاريخ', 'رقم الإيصال', 'البيان', 'الشغلانة', 'ورّد إلى', 'الوارد', 'المدفوع', 'الباقي', 'ملاحظات']];
    getSuppliers().forEach(function (s) {
      var d = deriveSup(s);
      var running = 0;
      d.tx.forEach(function (t) {
        running += Number(t.incoming || 0) - Number(t.paid || 0);
        rows.push([s.name || '', formatDate(t.date), t.no || '', t.desc || '', t.work || '', t.to || '',
          Number(t.incoming || 0), Number(t.paid || 0), running, t.note || '']);
      });
    });
    return {
      title: 'تفصيل حركات الموردين',
      subtitle: 'كل حركة على حدة — زي كشف حساب المورد',
      columns: rows[0], rows: rows.slice(1),
      moneyCols: [6, 7, 8], totalRow: true,
      summary: [{ label: 'عدد الحركات', value: String(rows.length - 1) }]
    };
  }

  function detailSheets(key) {
    if (key === 'customers') return [reportToSheet(reportCollection()), reportToSheet(reportCustomerSends())];
    if (key === 'suppliers') return [reportToSheet(reportSupplierTx())];
    return [];
  }

  /* ملف «كامل» = ورقة ملخص + ورقة لكل قسم */
  function allSheets() {
    var sheets = [reportToSheet(reportAll())];
    EXPORT_SECTIONS.forEach(function (s) { sheets.push(reportToSheet(buildReport(s.key))); });
    /* إعادة هيكلة الورقة: رصيد كل بضاعة مستقل وواضح */
    try {
      var st = reportStoresItems();
      if (st.rows.length) {
        var itemSheet = {
          name: st.title, title: st.title, subtitle: st.subtitle || '',
          columns: st.columns, rows: st.rows,
          widths: reportWidths(st), moneyCols: st.moneyCols || [],
          summary: st.summary || [], totalRow: true
        };
        sheets.push(itemSheet);
      }
    } catch (e3) {}
    /* تفصيل إضافي: كل الدفعات وكل الحركات سطر بسطر */
    try {
      ['customers', 'suppliers'].forEach(function (k) {
        detailSheets(k).forEach(function (sh) { sheets.push(sh); });
      });
    } catch (eDet) {}
    /* فهرس واضح: أسماء الأوراق وعدد صفوف كل واحدة */
    try {
      var idxRows = sheets.map(function (sh, i) {
        return [i + 1, String(sh.name || ''), Number((sh.rows || []).length)];
      });
      var idx = {
        title: 'الفهرس', subtitle: 'محتويات ملف Excel — كل قسم في ورقة مستقلة',
        columns: ['#', 'الورقة', 'عدد الصفوف'], moneyCols: [], totalRow: false,
        rows: idxRows,
        summary: [
          { label: 'عدد الأوراق', value: String(sheets.length) },
          { label: 'إجمالي الصفوف', value: String(idxRows.reduce(function (a, r) { return a + r[2]; }, 0)) }
        ]
      };
      sheets.unshift(reportToSheet(idx));
    } catch (eIdx) {}
    return sheets;
  }

  /* ---------- تنفيذ التصدير ---------- */
  var exportPending = null;   /* الملف المجهّز بانتظار اختيار الوجهة */

  function exportFolderMode() {
    try { return localStorage.getItem('app_export_dest') || 'folder'; } catch (e) { return 'folder'; }
  }

  function closeExportModal() {
    var m = $('#exportModal');
    if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  function openExportModal(fname, mime, bytes) {
    var m = $('#exportModal');
    if (!m) { /* بدون نافذة: ننزّل مباشرة كما كان */
      ExportKit.downloadBytes(bytes, fname, mime);
      return;
    }
    exportPending = { fname: fname, mime: mime, bytes: bytes };
    var el = $('#exportFileName');
    if (el) el.textContent = fname;
    var dBtn = $('#exportToDrive');
    var hint = $('#exportDriveHint');
    if (dBtn) {
      dBtn.disabled = !driveState.connected;
      dBtn.textContent = driveState.connected ? '☁️ رفع إلى Google Drive' : '☁️ الرفع يحتاج ربط حساب Google';
    }
    if (hint) {
      hint.hidden = false;
      hint.textContent = driveState.connected
        ? 'الوجهة على الدرايف: ' + (exportFolderMode() === 'folder'
          ? 'مجلد «ملفات ال PDF و EXCEL تابع تطبيق نظام الاداره»'
          : 'بدون مجلد محدّد') + ' — تغيّرها من إعدادات التصدير.'
        : 'اربط حساب Google من قسم «ربط Google Drive» عشان يظهر خيار الرفع.';
    }
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
  }

  function runExportDownload() {
    if (!exportPending) return;
    var p = exportPending;
    if (!ExportKit.downloadBytes(p.bytes, p.fname, p.mime)) {
      toast('تعذّر بدء التحميل في هذه البيئة', true);
      return;
    }
    toast('تم تجهيز ' + p.fname + ' للتحميل ✓');
    exportPending = null;
  }

  function runExportUpload() {
    if (!exportPending) return;
    var p = exportPending;
    exportPending = null;
    autoUpload(p.fname, p.mime, p.bytes);
  }

  /* «كل التطبيق (PDF)»: ملف واحد فيه الملخص + كل أقسام التطبيق */
  function exportAppPdf() {
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    if (!ExportKit.hasCanvas()) { toast('تصدير PDF يحتاج متصفحاً حقيقياً', true); return; }
    try {
      var reports = [reportAll()];
      EXPORT_SECTIONS.forEach(function (s) { reports.push(buildReport(s.key)); });
      /* تفصيل كل دفعة وكل حركة سطر بسطر — نفس بيانات الشاشة */
      try {
        detailSheets('customers').concat(detailSheets('suppliers')).forEach(function (sh) {
          reports.push(sheetToReport(sh));
        });
      } catch (eDet) {}
      /* كل بيانات المخازن: رصيد كل بضاعة على حدة (مش موجودة في تقرير المخازن العادي) */
      try {
        var stItemsRep = reportStoresItems();
        if (stItemsRep && stItemsRep.rows && stItemsRep.rows.length) reports.push(stItemsRep);
      } catch (eSt) {}
      var canvases = [];
      if (typeof ExportKit.drawReportsPages === 'function') {
        /* تدفّق مضغوط: كل الأقسام ورا بعضها بدون صفحة لكل قسم */
        canvases = ExportKit.drawReportsPages(reports) || [];
      } else {
        reports.forEach(function (r) {
          var ps = (ExportKit.drawReportPages ? ExportKit.drawReportPages(r) : null);
          if (ps && ps.length) canvases = canvases.concat(ps);
        });
      }
      if (!canvases.length) { toast('تعذّر إنشاء ملف PDF', true); return; }
      var pdf = ExportKit.canvasesToPdf(canvases);
      if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
      openExportModal('nizam-full-' + exportStamp() + '.pdf', MIME_PDF, pdf);
      toast('تم تجهيز «كل التطبيق PDF» — ' + canvases.length + ' صفحة ✓');
    } catch (e) {
      toast('خطأ في تصدير PDF: ' + (e && e.message ? e.message : e), true);
    }
  }

  function doExport(key, kind) {
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    try {
      if (kind === 'xlsx') {
        var sheets = key === 'all' ? allSheets()
          : [reportToSheet(buildReport(key))].concat(detailSheets(key));
        var bytes = ExportKit.buildXlsx(sheets);
        var fname = 'nizam-' + (key === 'all' ? 'full' : key) + '-' + exportStamp() + '.xlsx';
        openExportModal(fname, MIME_XLSX, bytes);
      } else {
        if (!ExportKit.hasCanvas()) {
          toast('تصدير PDF يحتاج متصفحاً حقيقياً', true);
          return;
        }
        var reports = [buildReport(key)].concat(detailSheets(key).map(sheetToReport));
        var canvases = [];
        if (typeof ExportKit.drawReportsPages === 'function') {
          canvases = ExportKit.drawReportsPages(reports) || [];
        } else {
          reports.forEach(function (r) {
            var ps = ExportKit.drawReportPages(r);
            if (ps && ps.length) canvases = canvases.concat(ps);
          });
        }
        var pdf = canvases.length ? ExportKit.canvasesToPdf(canvases) : null;
        if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
        var pf = 'nizam-' + (key === 'all' ? 'summary' : key) + '-' + exportStamp() + '.pdf';
        openExportModal(pf, MIME_PDF, pdf);
      }
    } catch (e) {
      toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true);
    }
  }

  function renderExportGrid() {
    var g = $('#exportGrid');
    if (!g || g.getAttribute('data-built') === '1') return;
    g.innerHTML = EXPORT_SECTIONS.map(function (s) {
      return '<div class="export-item">' +
        '<div class="export-item__top"><span class="card__icon card__icon--violet sm">' +
        '<svg viewBox="0 0 24 24" class="ico"><use href="#' + s.icon + '"></use></svg></span><b>' + s.label + '</b></div>' +
        '<div class="form__actions">' +
        '<button type="button" class="btn btn--primary btn--sm" data-export="' + s.key + '" data-kind="xlsx">Excel</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-export="' + s.key + '" data-kind="pdf">PDF</button>' +
        '</div></div>';
    }).join('');
    g.setAttribute('data-built', '1');
  }

  /* ---------- Google Drive ---------- */
  var driveState = { configured: false, connected: false };

  function setDriveStatus(cls, text) {
    var box = $('#driveStatus');
    if (box) box.className = 'drive-status' + (cls ? ' ' + cls : '');
    var t = $('#driveStatusText');
    if (t) t.textContent = text;
  }

  /* ترجمة نتيجة الفحص من الخادم إلى نص عربي واضح */
  function googleVerdictText(verdict) {
    switch (verdict) {
      case 'missing_keys': return 'الخادم لا يرى المتغيّرين أصلاً';
      case 'bad_client_id_format': return 'قيمة GOOGLE_CLIENT_ID غير صحيحة الصيغة';
      case 'bad_client_secret_format': return 'قيمة GOOGLE_CLIENT_SECRET غير صحيحة الصيغة';
      case 'client_id_not_found': return 'Google لا يعرف هذا الـClient ID';
      case 'bad_client_secret': return 'الـClient Secret لا يطابق الـClient ID';
      case 'client_deleted': return 'عميل OAuth ده محذوف من Google Cloud (deleted_client) — لازم عميل جديد';
      case 'redirect_uri_mismatch': return 'رابط الإرجاع غير مسجّل في Google Cloud';
      case 'keys_ok': return 'المفاتيح صحيحة ومطابقة لـ Google';
      default: return 'الحالة غير معروفة — شغّل الفحص';
    }
  }

  function renderGoogleDiag(j) {
    if (!j) return '<b>لا توجد نتيجة</b>';
    var ok = j.verdict === 'keys_ok';
    var cls = ok ? 'drive-diag is-ok' : (j.verdict === 'missing_keys' || j.verdict === 'bad_client_id_format' ? 'drive-diag is-bad' : 'drive-diag is-warn');
    var ip = j.idProbe || {};
    var sp = j.secretProbe || {};
    var h = '<div class="' + cls + '">';
    h += '<b>نتيجة الفحص: ' + esc(googleVerdictText(j.verdict)) + '</b>';
    if (j.advice) h += '<span class="diag-step">' + esc(j.advice) + '</span>';
    h += '<span class="diag-step">Client ID على الخادم: ' +
      (j.clientId ? '<code>' + esc(j.clientId) + '</code>' : '<b>غير موجود</b>') +
      ' — الصيغة ' + (j.clientIdValid ? '✅ صحيحة' : '❌ غير صحيحة') + '</span>';
    h += '<span class="diag-step">Client Secret: ' +
      (j.secretPresent ? 'موجود' : 'غير موجود') + ' — ' + (j.secretValid ? '✅ صيغته سليمة' : '❌ صيغته غير سليمة') + '</span>';
    h += '<span class="diag-step">رابط الإرجاع المستخدم: <code>' + esc(j.redirectUri || '') + '</code></span>';
    if (ip.status !== undefined) {
      h += '<span class="diag-step">فحص Google للـClient ID: ' +
        (ip.clientNotFound ? '❌ غير معروف' : ip.redirectUriMismatch ? '⚠️ صحيح لكن رابط الإرجاع غير مسجّل' :
          ip.redirected ? '✅ معروف' : (ip.network ? 'تعذّر الفحص (شبكة)' : 'حالة ' + ip.status)) + '</span>';
    }
    if (sp.error) {
      h += '<span class="diag-step">فحص الـSecret: ' +
        (sp.error === 'invalid_grant' ? '✅ مطابق (Google قبل المفتاحين)' :
          sp.error === 'invalid_client' ? '❌ غير مطابق' : esc(sp.error)) + '</span>';
    }
    h += '</div>';
    return h;
  }

  function applyDriveState(cfg, conn, email, backendDown, diag) {
    driveState.configured = !!cfg;
    driveState.connected = !!conn;
    driveState.backendDown = !!backendDown;
    driveState.diag = diag || {};
    var verdict = driveState.diag.verdict || (cfg ? 'keys_ready' : 'missing_keys');
    var tail = driveState.diag.clientIdTail || '';
    /* الربط عبر الموقع الرسمي (نسخة الديسكتوب) — منعرضش تعليمات المفاتيح */
    var viaSite = driveState.diag.mode === 'site';
    var siteLink = driveState.diag.siteLink === true;
    /* نسخة سطح المكتب: المفاتيح جوّه النسخة، فتعليمات Vercel/Secrets مش مكانها */
    var isDesktop = driveState.diag.desktop === true;
    var setup = $('#driveSetup'), connect = $('#driveConnect'),
        disconnect = $('#driveDisconnect'), upload = $('#driveUploadLabel'), note = $('#driveNote');
    if (setup) setup.hidden = !!cfg || !!backendDown || isDesktop;

    /* الزر دايم ظاهر — ومعطّل بس لو السيرفر نفسه قال «المفاتيح ناقصة».
       لو السيرفر مش رادّ خالص (نشر من غير مسار /api) مبنقولش «المفاتيح
       ناقصة»: دي مشكلة في النشر مش في المفاتيح. */
    if (connect) {
      /* الزر يبقى ظاهراً دائماً حتى لو السيرفر مش رادّ — لا علاقة له بتوفر المفاتيح */
      connect.hidden = false;
      connect.disabled = backendDown ? false : !(cfg && !conn);
      connect.title = backendDown
        ? 'تعذّر الوصول لخادم الربط — اضغط للتجربة'
        : (cfg && !conn)
          ? 'اضغط لاختيار حساب Google وتفويضه'
          : verdict === 'bad_client_id_format'
            ? 'GOOGLE_CLIENT_ID غير صحيح الصيغة — لازم ينتهي بـ .apps.googleusercontent.com'
            : isDesktop
              ? 'مفاتيح Google مش موجودة جوّه النسخة — أعد البناء بملف desktop/google-client.json'
              : 'أضف المفتاحين GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Sites/Vercel ← Secrets ثم أعد النشر';
    }
    if (disconnect) disconnect.hidden = !conn;
    if (upload) upload.hidden = !conn;
    var toField = $('#driveNotifyField');
    if (toField) toField.hidden = !conn;

    /* المزامنة: تبدأ المؤقّتات أول ما يتأكد الاتصال */
    var syncBox = $('#syncState');
    if (!conn) {
      if (syncTimerPush) { clearInterval(syncTimerPush); syncTimerPush = null; }
      if (syncTimerCheck) { clearInterval(syncTimerCheck); syncTimerCheck = null; }
      if (syncBox) syncSetState(cfg ? '' : 'is-warn',
        cfg ? 'اربط حساب Google لتفعيل المزامنة' : 'المزامنة تتطلّب ربط حساب Google');
      var pend = $('#syncPending');
      if (pend) pend.hidden = true;
      pendingSync = null;
    } else if (syncBox && !syncBusy && $('#syncStateText') && $('#syncStateText').textContent.indexOf('آخر رفع') !== 0) {
      syncSetState('', 'المزامنة جاهزة — تقدر ترفع نسخة أو تفحص الدرايف');
      try { loadSyncFolder(); } catch (eLF) {}
      startSyncTimers();
      if (!driveSyncStarted) { driveSyncStarted = true; setTimeout(function () { syncCheck(true); }, 800); }
    }

    if (note) {
      if (conn) {
        note.hidden = false;
        note.textContent = 'أي ملف تصدير هيتنزّل ويترفع على Drive تلقائياً.';
      } else if (siteLink) {
        note.hidden = false;
        note.textContent = 'الربط بيبدأ من الموقع الرسمي: هيتفتح المتصفح على حسابك في الموقع، تختار حساب Google وتضغط «السماح»، وبعدها التطبيق بيكمل لوحده.';
      } else if (backendDown) {
        note.hidden = false;
        note.textContent = isDesktop
          ? 'تعذّر قراءة حالة الربط من الخادم المحلي — اقفل التطبيق وافتحه تاني.'
          : 'خادم الربط مش متاح على هذا النشر: مسار /api/google/status ما ردّش. لو التطبيق منشور على Vercel لازم مجلد api/ ومعاه vercel.json يكونوا مرفوعين، وإلا مفيش حاجة تقدر تربط Google.';
      } else if (!cfg) {
        note.hidden = false;
        note.textContent = isDesktop
          ? 'مفاتيح Google مش موجودة جوّه النسخة — ضع desktop/google-client.json وأعد البناء.'
          : 'الزر معطّل مؤقتاً: حطّ GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Sites ← Secrets (أو Vercel ← Environment Variables) وأعد النشر، وهيتشغّل فوراً. ' +
            'مهم على Vercel: المتغيّرات تُطبَّق على النشر الجديد فقط — اعمل Redeploy بعد إضافتها، وتأكد إنها مضافة على Production و Preview.';
      } else if (verdict === 'bad_client_id_format' || verdict === 'bad_client_secret_format') {
        note.hidden = false;
        note.textContent = 'المفاتيح موجودة لكن صيغتها غير صحيحة: ' +
          (verdict === 'bad_client_id_format'
            ? 'GOOGLE_CLIENT_ID لازم ينتهي بـ .apps.googleusercontent.com (القيمة الحالية تنتهي بـ ' + (tail || '—') + ').'
            : 'GOOGLE_CLIENT_SECRET لازم يكون بالشكل GOCSPX-... من Google Cloud ← Clients.') +
          (isDesktop
            ? ' حدّث desktop/google-client.json وأعد البناء.'
            : ' انسخ القيمة كاملة من Google Cloud وأعد النشر (Redeploy) على Vercel.');
      } else {
        note.hidden = false;
        note.textContent = 'مفتاح Google جوّه النسخة: ' + (tail || '—');
      }
      /* آخر خطأ حقيقي من Google في محاولة الربط — يظهر هنا بدل ما يضيع */
      var lastErr = String(driveState.diag.lastError || '').trim();
      if (lastErr && !conn) {
        note.hidden = false;
        note.textContent = 'آخر محاولة ربط فشلت: ' + lastErr;
      }
    }

    if (backendDown) setDriveStatus('is-warn', isDesktop
      ? 'تعذّر قراءة حالة الربط من الخادم المحلي — أعد فتح التطبيق'
      : 'تعذّر الوصول لخادم الربط (/api/google/status) — مش خطأ في المفاتيح، راجع نشر مجلد api/');
    else if (!cfg) setDriveStatus('is-warn', isDesktop
      ? 'مفاتيح Google مش موجودة جوّه النسخة — أعد البناء بملف desktop/google-client.json'
      : 'ناقص مفتاحين: GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET — اضيفهم في Sites/Vercel ← Secrets ثم اعمل Redeploy');
    else if (verdict === 'bad_client_id_format' || verdict === 'bad_client_secret_format') {
      setDriveStatus('is-warn', 'المفاتيح موجودة لكن ' + googleVerdictText(verdict) +
        (tail ? ' — القيمة الحالية تنتهي بـ ' + tail + ')' : '') + ' — اضغط «فحص المفاتيح»');
    } else if (conn) {
      var admin = /^(gstsyusudg@gmail\.com|mahmoed181186@gmail\.com|shrkhalnhdhllmqawlat@gmail\.com)$/i.test(String(email || '').trim());
      setDriveStatus('is-ok', 'متصل بحساب Google Drive' + (email ? ' — ' + email : '') +
        ' — الدور: ' + (admin ? 'أدمن (صلاحيات كاملة)' : 'مشاهد (تصفح فقط)') +
        (viaSite ? ' (الربط عبر الموقع)' : ''));
    } else if (siteLink) {
      setDriveStatus('', 'الربط بيتم من الموقع الرسمي — اضغط «ربط حساب Google» وهيفتح المتصفح');
    } else setDriveStatus('', 'المفاتيح مضبوطة — لم يتم ربط حساب بعد' + (tail ? ' (Client ID ينتهي بـ ' + tail + ')' : ''));
  }

  function refreshDriveStatus() {
    var redir = $('#driveRedirect');
    var origin = (typeof location !== 'undefined' && location.origin) ? location.origin : '';
    if (redir) redir.textContent = origin + '/api/google/callback';
    var redirV = $('#driveRedirectVercel');
    if (redirV) redirV.textContent = 'https://<اسم-مشروعك>.vercel.app/api/google/callback';

    if (typeof fetch !== 'function') {
      applyDriveState(false, false, '');
      return;
    }
    fetch('/api/google/status', { credentials: 'same-origin' })
      .then(function (r) {
        if (!r || typeof r.json !== 'function' || !r.ok) {
          var e = new Error('status ' + (r && r.status));
          e.backendDown = true;
          throw e;
        }
        return r.json().then(function (sc) {
          if (!sc || typeof sc.configured === 'undefined') {
            var e2 = new Error('bad payload');
            e2.backendDown = true;
            throw e2;
          }
          return sc;
        });
      })
      .then(function (sc) { applyDriveState(sc.configured, sc.connected, sc.email, false, sc); })
      .catch(function () {
        /* فشل الاتصال أو الرد مش JSON: السيرفر مش متاح — ده مش معناه إن المفاتيح ناقصة */
        applyDriveState(false, false, '', true);
      });
  }

  /* ---------- فحص المفاتيح فعلياً مع Google ---------- */
  function runGoogleCheck(btn, box) {
    if (!box) return;
    box.hidden = false;
    box.className = 'drive-diag';
    box.innerHTML = '<b>جارٍ فحص المفاتيح مع Google…</b>';
    if (btn) btn.disabled = true;
    fetch('/api/google/check', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        box.innerHTML = renderGoogleDiag(j);
        box.hidden = false;
        var reload = $('#driveReload');
        if (reload) reload.hidden = j.verdict !== 'keys_ok';
        if (j.verdict === 'keys_ok') toast('المفاتيح صحيحة ومطابقة لـ Google ✓');
        else toast('نتيجة الفحص: ' + googleVerdictText(j.verdict), true);
      })
      .catch(function () {
        box.className = 'drive-diag is-bad';
        box.innerHTML = '<b>تعذّر الوصول لمسار الفحص /api/google/check</b>' +
          '<span class="diag-step">تأكد إن مجلد api/ منشور على نفس الدومين، وإن التطبيق معمول له Redeploy بعد آخر تعديل.</span>';
      })
      .then(function () { if (btn) btn.disabled = false; });
  }

  var driveCheckBtn = $('#driveCheck');
  if (driveCheckBtn) driveCheckBtn.addEventListener('click', function () {
    runGoogleCheck(driveCheckBtn, $('#driveDiagBox'));
  });

  var driveReloadBtn = $('#driveReload');
  if (driveReloadBtn) driveReloadBtn.addEventListener('click', function () {
    try { location.reload(); } catch (e) {}
  });

  /* ---------- تنبيهات البريد (أدمن) ---------- */
  var notifyPanel = $('#notifyPanel');
  var notifyData = { linked: [], extras: [] };

  function renderNotifyList() {
    var box = $('#notifyLinkedList');
    if (!box) return;
    var linked = notifyData.linked || [], extras = notifyData.extras || [];
    box.innerHTML = '<b>مسجّلين ومربوطين (' + linked.length + '):</b> ' +
      (linked.length ? linked.map(escapeHtml).join(' · ') : 'لا يوجد') +
      '<br><b>إيميلات إضافية (' + extras.length + '):</b> ' +
      (extras.length ? extras.map(escapeHtml).join(' · ') : 'لا يوجد');
  }

  function notifyNote(text, isError) {
    var el = $('#notifyResult');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.className = 'panel__note' + (isError ? ' is-error' : '');
  }

  function loadNotify() {
    if (!notifyPanel || typeof fetch !== 'function') return;
    fetch('/api/notify-list', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) { notifyPanel.hidden = true; return; }
        notifyPanel.hidden = false;
        notifyData.linked = j.linked || [];
        notifyData.extras = j.extras || [];
        renderNotifyList();
        var ex = $('#notifyExtras');
        if (ex && !ex.value) ex.value = notifyData.extras.join('\n');
      })
      .catch(function () { notifyPanel.hidden = true; });
  }

  var notifySaveBtn = $('#notifySave');
  if (notifySaveBtn) notifySaveBtn.addEventListener('click', function () {
    var el = $('#notifyExtras');
    notifySaveBtn.disabled = true;
    fetch('/api/notify-emails', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails: el ? el.value : '' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      notifySaveBtn.disabled = false;
      if (!j || !j.ok) { notifyNote((j && j.error) || 'تعذّر الحفظ', true); return; }
      notifyData.extras = j.extras || [];
      if (el) el.value = notifyData.extras.join('\n');
      renderNotifyList();
      notifyNote('اتحفظت ' + notifyData.extras.length + ' إيميل إضافي ✓', false);
      toast('اتحفظت الإيميلات ✓');
    }).catch(function () {
      notifySaveBtn.disabled = false;
      notifyNote('تعذّر الحفظ — راجع الاتصال', true);
    });
  });

  var notifySendBtn = $('#notifySend');
  if (notifySendBtn) notifySendBtn.addEventListener('click', function () {
    var msg = $('#notifyMessage'), subj = $('#notifySubject'), ex = $('#notifyExtras');
    var text = msg ? String(msg.value || '').trim() : '';
    if (!text) { notifyNote('اكتب نص الرسالة الأول', true); return; }
    notifySendBtn.disabled = true;
    notifyNote('جارٍ الإرسال…', false);
    fetch('/api/notify-send', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: subj ? subj.value : '',
        message: text,
        extraEmails: ex ? ex.value : ''
      })
    }).then(function (r) { return r.json(); }).then(function (j) {
      notifySendBtn.disabled = false;
      if (!j || !j.ok) { notifyNote((j && j.error) || 'تعذّر الإرسال', true); return; }
      var line = 'اتبعت لـ ' + j.sent + ' من ' + j.total + ' إيميل';
      if (j.failed) line += ' — فشل ' + j.failed;
      if (j.skipped) line += ' — اتخطّى ' + j.skipped + ' (الحد 40 في المرة)';
      var fails = (j.results || []).filter(function (x) { return !x.ok; });
      if (fails.length) {
        line += '\n' + fails.map(function (x) { return x.email + ': ' + (x.error || 'فشل'); }).join('\n');
      }
      notifyNote(line, !!(j.failed || j.skipped));
      toast('تم إرسال التنبيه ✓');
      if (msg) msg.value = '';
    }).catch(function () {
      notifySendBtn.disabled = false;
      notifyNote('تعذّر الإرسال — راجع الاتصال', true);
    });
  });

  window.runGoogleCheck = runGoogleCheck;
  window.renderGoogleDiag = renderGoogleDiag;

  /* ربط Google بايظ أو متشال؟ ننزّل الملف على الجهاز فورًا بدل ما يضيع + نعرض تجديد الربط */
  function handleDriveReauth(e, bytes, name, mime) {
    if (!e || !(e.reauth || e.needsConnect)) return false;
    driveState.connected = false;
    try {
      if (typeof ExportKit !== 'undefined' && ExportKit.downloadBytes) ExportKit.downloadBytes(bytes, name, mime);
    } catch (e2) { /* التنزيل اختياري */ }
    toast('انتهت صلاحية ربط Google — نزّلنا الملف على جهازك. اربط الحساب من جديد من «ربط Google Drive»', true);
    try {
      if (confirm('ربط Google محتاج تجديد. تفتح صفحة الربط الآن؟ (الملف اتنزّل على جهازك بالفعل)')) {
        location.href = e.loginUrl || '/api/google/login';
      }
    } catch (e3) { /* المتصفح رفض confirm */ }
    return true;
  }

  function uploadToDrive(name, mime, b64) {
    return fetch('/api/google/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, mime: mime, b64: b64, dest: exportFolderMode() })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || !j.ok) {
          var err = new Error((j && j.error) || 'فشل الرفع');
          err.reauth = !!(j && j.reauth);
          err.needsConnect = !!(j && j.needsConnect);
          err.loginUrl = (j && j.loginUrl) || '/api/google/login';
          if (err.reauth || err.needsConnect) driveState.connected = false;
          throw err;
        }
        return j;
      });
    });
  }

  function notifyUploaded(name, mime, b64, link) {
    if (!driveState.connected || typeof fetch !== 'function') return Promise.resolve(null);
    var el = $('#driveNotifyTo');
    var to = el ? String(el.value || '').trim() : '';
    try { localStorage.setItem('app_drive_notify_to', to); } catch (e) {}

    return fetch('/api/google/notify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, mime: mime, b64: b64, to: to, link: link || '' })
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || !j.ok) throw new Error((j && j.error) || 'فشل إرسال التنبيه');
        return j;
      });
    });
  }

  /* واجهة موحّدة للوحدات المستقلة (تصدير الفترة) — تنزيل أو رفع على Drive */
  try {
    window.NizamDrive = {
      isConnected: function () { return !!driveState.connected; },
      save: function (name, mime, bytes) {
        if (typeof ExportKit === 'undefined') return Promise.reject(new Error('محرك التصدير غير محمّل'));
        var b64 = ExportKit.bytesToBase64(bytes);
        return uploadToDrive(name, mime, b64).then(function (r) {
          toast('تم الرفع إلى Google Drive ✓');
          try { notifyUploaded(name, mime, b64, r && r.link); } catch (e) {}
          return r;
        }).catch(function (e) {
          handleDriveReauth(e, bytes, name, mime);
          throw e;
        });
      },
      goSettings: function () {
        var b = document.querySelector('[data-go="settings"]');
        if (b) b.click();
      }
    };
  } catch (e) {}

  function autoUpload(name, mime, bytes) {
    if (!driveState.connected || typeof ExportKit === 'undefined') {
      /* بدون اتصال: ننزّل الملف على الجهاز بدل الرفع */
      if (typeof ExportKit !== 'undefined') ExportKit.downloadBytes(bytes, name, mime);
      toast('الحساب غير مربوط — اتحمّل الملف على الجهاز', true);
      return;
    }
    var b64 = ExportKit.bytesToBase64(bytes);
    uploadToDrive(name, mime, b64)
      .then(function (r) {
        toast('تم الرفع إلى Google Drive ✓' + (exportFolderMode() === 'folder' ? ' (مجلد التصدير)' : ''));
        return notifyUploaded(name, mime, b64, r && r.link);
      })
      .then(function (r) { if (r) toast('وصل تنبيه البريد إلى ' + (r.to || 'بريدك') + ' ✓'); })
      .catch(function (e) {
        if (handleDriveReauth(e, bytes, name, mime)) return;
        toast('فشل الرفع: ' + (e && e.message ? e.message : e), true);
      });
  }

  /* أزرار نافذة اختيار وجهة التصدير */
  var expToDeviceBtn = $('#exportToDevice');
  if (expToDeviceBtn) expToDeviceBtn.addEventListener('click', function () {
    closeExportModal();
    runExportDownload();
  });

  var expToDriveBtn = $('#exportToDrive');
  if (expToDriveBtn) expToDriveBtn.addEventListener('click', function () {
    closeExportModal();
    runExportUpload();
  });

  var expModal = $('#exportModal');
  if (expModal) {
    expModal.addEventListener('click', function (e) {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-close')) {
        closeExportModal();
        exportPending = null;
      }
    });
  }

  /* إعداد وجهة الرفع على الدرايف */
  var expFolderSel = $('#exportFolderMode');
  if (expFolderSel) {
    expFolderSel.value = exportFolderMode();
    expFolderSel.addEventListener('change', function () {
      try { localStorage.setItem('app_export_dest', this.value); } catch (e) {}
      toast(this.value === 'folder'
        ? 'الملفات هترفع في مجلد «ملفات ال PDF و EXCEL تابع تطبيق نظام الاداره»'
        : 'الملفات هترفع على الدرايف بدون مجلد محدّد');
    });
  }

  /* نجرّب مسار الربط الأول — لو مش موجود (استضافة ثابتة بلا خادم) نقولها بدل صفحة 404 */
  /* الربط في الديسكتوب بيكتمل في المتصفح الخارجي — نتابع حالة الربط
     لحد ما يوصل للتطبيق بدل ما المستخدم يفضل شايف «غير مربوط». */
  var drivePollTimer = null, drivePollUntil = 0, drivePollSaid = false;
  function stopDrivePoll() {
    if (drivePollTimer) { clearInterval(drivePollTimer); drivePollTimer = null; }
  }
  function watchDriveConnect() {
    stopDrivePoll();
    drivePollSaid = !!driveState.connected;
    drivePollUntil = Date.now() + 3 * 60 * 1000;
    drivePollTimer = setInterval(function () {
      if (driveState.connected && !drivePollSaid) {
        drivePollSaid = true;
        toast('تم ربط حساب Google بنجاح ✓');
        stopDrivePoll();
        return;
      }
      if (Date.now() > drivePollUntil) { stopDrivePoll(); return; }
      refreshDriveStatus();
    }, 3000);
  }
  try {
    window.addEventListener('focus', function () {
      if (!driveState.connected) refreshDriveStatus();
    });
  } catch (eF) {}

  function startGoogleLogin(e) {
    if (e && e.preventDefault) e.preventDefault();
    watchDriveConnect();
    /* توجيه مباشر لصفحة اختيار حساب Google.
       ممنوع نعمل أي طلب /status قبل كده: أي تعطّل مؤقت كان بيمنع
       المستخدم من الوصول لصفحة Google ويحبسه في «إعادة المحاولة». */
    if (typeof location !== 'undefined') location.href = '/api/google/login';
  }
  window.startGoogleLogin = startGoogleLogin;

  var driveConnectBtn = $('#driveConnect');
  if (driveConnectBtn) driveConnectBtn.addEventListener('click', function () {
    startGoogleLogin();
  });

  function disconnectDriveNow() {
    if (typeof fetch !== 'function') return;
    fetch('/api/google/disconnect', { method: 'POST', credentials: 'same-origin' })
      .then(function (r) {
        if (!r || !r.ok) throw new Error('disconnect ' + (r && r.status));
        return r.json().catch(function () { return {}; });
      })
      .then(function (j) {
        if (j && j.ok === false) throw new Error(j.error || 'disconnect');
        try { localStorage.removeItem('app_drive_conn'); } catch (eL) {}
        toast('تم فصل الربط — تقدر تربط حساب Google تاني');
        applyDriveState(driveState.configured, false, '');
        try { window.dispatchEvent(new CustomEvent('nizam:drive-disconnected')); } catch (eD2) {}
      })
      .catch(function () { toast('تعذّر فصل الربط', true); });
  }

  var driveDisconnectBtn = $('#driveDisconnect');
  if (driveDisconnectBtn) driveDisconnectBtn.addEventListener('click', function () {
    openConfirm({
      title: 'فصل ربط Google Drive',
      message: 'هل أنت متأكد من فصل الربط بالحساب ده؟ تقدر تربط حساب Google تاني في أي وقت.',
      yes: 'موافق',
      no: 'تراجع',
      onYes: disconnectDriveNow
    });
  });

  /* فصل الربط من شريط المشاهد يحدّث نفس واجهة الإعدادات فوراً */
  try {
    window.addEventListener('nizam:drive-disconnected', function () {
      try {
        driveState.connected = false;
        applyDriveState(driveState.configured, false, '');
      } catch (eD) {}
    });
  } catch (eEv) {}

  var driveFile = $('#driveFile');
  if (driveFile) driveFile.addEventListener('change', function () {
    var input = this;
    var f = input.files && input.files[0];
    if (!f) return;
    if (typeof FileReader === 'undefined') { toast('قراءة الملف غير مدعومة هنا', true); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var b64 = String(reader.result).split(',')[1] || '';
      uploadToDrive(f.name, f.type || 'application/octet-stream', b64)
        .then(function (r) {
          toast('تم رفع «' + f.name + '» إلى Google Drive');
          return notifyUploaded(f.name, f.type || 'application/octet-stream', b64, r && r.link);
        })
        .then(function (r) { if (r) toast('وصل تنبيه البريد إلى ' + (r.to || 'بريدك') + ' ✓'); })
        .catch(function (e) { toast('فشل الرفع: ' + (e && e.message ? e.message : e), true); })
        .then(function () { input.value = ''; });
    };
    reader.onerror = function () { toast('تعذّر قراءة الملف', true); };
    reader.readAsDataURL(f);
  });

  /* أزرار التصدير */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var b = t.closest('[data-export]');
    if (b) { doExport(b.getAttribute('data-export'), b.getAttribute('data-kind')); return; }
    if (t.closest('#exportAllXlsx')) { doExport('all', 'xlsx'); return; }
    if (t.closest('#exportAllPdf') || t.closest('[data-export-all-pdf]')) { exportAppPdf(); return; }
  });

  /* العودة من OAuth */
  try {
    if (typeof location !== 'undefined' && location.search && typeof URLSearchParams === 'function') {
      var gq = new URLSearchParams(location.search);
      if (gq.get('g')) {
        var gState = gq.get('g');
        var gMsg = gq.get('m') || '';
        /* نحتفظ بالرسالة للمكوّنات اللي بتشتغل بعد تنظيف الرابط */
        try { window.__googleOAuth = { g: gState, m: gMsg }; } catch (e) {}
        if (gState === 'ok') toast('تم ربط حساب Google بنجاح ✓');
        else if (gState === 'err') {
          toast('تعذّر ربط Google: ' + gMsg, true);
          /* رسالة واضحة فوق شاشة الربط نفسها بدل صفحة خطأ Google */
          var gBox = document.getElementById('gateError');
          if (gBox && gMsg) { gBox.textContent = gMsg; gBox.style.display = 'block'; }
        }
        if (history && history.replaceState) history.replaceState(null, '', location.pathname);
      }
    }
  } catch (e) {}

  try {
    var notifyEl = $('#driveNotifyTo');
    if (notifyEl) notifyEl.value = localStorage.getItem('app_drive_notify_to') || '';
  } catch (e) {}

  safeRun(function () { renderExportGrid(); refreshDriveStatus(); }, 'التصدير والربط');

  /* ============================================================
     المزامنة السحابية (Google Drive)
     رفع نسخة كاملة + فحص دوري + استبدال بأمان + نسخة احتياطية
     ============================================================ */
  var SYNC_LABELS = {
    app_customers: 'العملاء',
    app_suppliers: 'الموردون',
    app_ledger: 'الدواخل والخوارج',
    app_partners: 'الشركاء',
    app_partner_profit: 'أرباح الشركاء',
    app_associations: 'الجمعيات',
    app_members: 'أعضاء الجمعيات',
    app_wa_settings: 'رسائل التحصيل (واتساب) — الإعدادات',
    app_wa_log: 'رسائل التحصيل (واتساب) — سجل الإرسال',
    app_default_due_day: 'التحصيل الشهري — يوم التحصيل الافتراضي',
    app_employees: 'الموظفون',
    app_store_catalog: 'تصنيف المخازن والأصناف',
    app_stores: 'حركات المخازن',
    app_custom_fields: 'تعريفات الحقول المخصصة'
  };
  var SYNC_KEYS = Object.keys(SYNC_LABELS);
  var SYNC_PUSH_MS = 60 * 60 * 1000;    /* رفع تلقائي كل ساعة */
  var SYNC_CHECK_MS = 10 * 60 * 1000;   /* فحص تلقائي كل ١٠ دقائق */
  var pendingSync = null;
  var syncBusy = false;
  var driveSyncStarted = false;
  var syncTimerPush = null, syncTimerCheck = null;

  function syncPolicy() {
    try { return localStorage.getItem('app_sync_policy') || 'ask'; } catch (e) { return 'ask'; }
  }

  /* وضع المشاهد (غير المصرح له): لا يرفع أي شيء ويطبّق أحدث نسخة دائماً */
  function isViewerMode() {
    try { return localStorage.getItem('app_user_role') === 'viewer'; } catch (e) { return false; }
  }

  function setSyncPolicy(v) {
    try { localStorage.setItem('app_sync_policy', String(v || 'ask')); } catch (e) {}
  }

  function countOf(key) {
    try { return countOfFromRaw(localStorage.getItem(key)); } catch (e) { return 0; }
  }
  function countOfFromRaw(raw) {
    try {
      if (raw === null || raw === undefined) return 0;
      var v = JSON.parse(raw);
      return Array.isArray(v) ? v.length : (v === null || v === undefined ? 0 : 1);
    } catch (e) { return 0; }
  }

  function syncCounts() {
    var o = {};
    SYNC_KEYS.forEach(function (k) { o[k] = countOf(k); });
    return o;
  }

  function collectSnapshot() {
    var sections = {};
    SYNC_KEYS.forEach(function (k) {
      var raw = localStorage.getItem(k);
      if (raw !== null) sections[k] = raw;   /* نحتفظ بالنص الخام لتجنّب أي فقد في التحويل */
    });
    return {
      schema: 1,
      updatedAt: new Date().toISOString(),
      device: (typeof navigator !== 'undefined' && navigator.platform) ? navigator.platform : 'جهاز',
      counts: syncCounts(),
      sections: sections
    };
  }

  function diffCounts(oldCounts, newCounts) {
    var out = [];
    SYNC_KEYS.forEach(function (k) {
      if (!oldCounts || oldCounts[k] == null) return;
      var d = Number(newCounts[k] || 0) - Number(oldCounts[k]);
      if (d > 0) out.push(SYNC_LABELS[k] + ': +' + d + ' سجل جديد');
      else if (d < 0) out.push(SYNC_LABELS[k] + ': ' + d + ' سجل');
    });
    return out;
  }

  function backupLocal(reason) {
    var b = { at: new Date().toISOString(), reason: reason || '', sections: {} };
    SYNC_KEYS.forEach(function (k) { var v = localStorage.getItem(k); if (v !== null) b.sections[k] = v; });
    try { localStorage.setItem('app_sync_backup', JSON.stringify(b)); } catch (e) {}
    return b;
  }

  function hasLocalBackup() {
    try { return !!localStorage.getItem('app_sync_backup'); } catch (e) { return false; }
  }

  function restoreLocalBackup() {
    try {
      var raw = localStorage.getItem('app_sync_backup');
      if (!raw) return false;
      var b = JSON.parse(raw);
      if (!b || !b.sections) return false;
      /* نحفظ نسخة من الحالة الحالية قبل التراجع عشان التراجع نفسه يرجع */
      var current = backupLocal('قبل التراجع');
      SYNC_KEYS.forEach(function (k) {
        if (typeof b.sections[k] === 'string') localStorage.setItem(k, b.sections[k]);
      });
      try { localStorage.setItem('app_sync_backup', JSON.stringify(current)); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }

  /* ============================================================
     استبدال البيانات من فولدر/ملف JSON على الجهاز
     ------------------------------------------------------------
     المستخدم بيختار فولدر من جهازه فيه ملف نسخة (JSON)، والتطبيق
     بيقرا الملف ويستبدل بيه الأقسام اللي فيه. قبل الاستبدال
     بيتحفظ نسخة كاملة من الحالة الحالية في مفتاح مستقل، فيقدر
     يرجع لها بضغطة واحدة — والعملية محمية بكلمة المرور.
     ============================================================ */
  var IMPORT_BACKUP_KEY = 'app_pre_replace_backup';
  var IMPORT_MAX_FILE = 20 * 1024 * 1024;   /* أقصى حجم للملف الواحد */
  var IMPORT_MAX_FILES = 400;               /* أقصى عدد ملفات نقراها من الفولدر */
  var importPending = null;                 /* الملف اللي اتقرأ ومستني التأكيد */
  var importReading = false;
  var importStatus = '';

  function importBackupInfo() {
    try {
      var b = JSON.parse(localStorage.getItem(IMPORT_BACKUP_KEY) || 'null');
      if (!b || typeof b !== 'object' || !b.sections) return null;
      return b;
    } catch (e) { return null; }
  }

  /* الملفات اللي ممكن تيجي من الجهاز بأشكال مختلفة:
     ① ملف مزامنة: { sections: {...} }
     ② نسخة فولدر الجهاز: { snapshot:{ sections:{...} }, data:{ key: raw } }
     ③ نسخة الرجوع: { backup:{ sections } } أو { sections } مع updatedAt
     فبندوّر على أي كائن جواه مفاتيح أقسام معروفة، وده اللي كان ناقص
     فملفات الباك أب بتاعة الفولدر ما كانتش تتعرف. */
  function importPickSections(obj) {
    var cands = [
      obj && obj.sections,
      obj && obj.snapshot && obj.snapshot.sections,
      obj && obj.backup && obj.backup.sections,
      obj && obj.data,
      obj
    ];
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
      for (var j = 0; j < SYNC_KEYS.length; j++) {
        if (Object.prototype.hasOwnProperty.call(c, SYNC_KEYS[j])) return c;
      }
    }
    return null;
  }

  function importMetaAt(obj) {
    if (!obj) return '';
    return String(
      obj.updatedAt || obj.savedAt || obj.at ||
      (obj.snapshot && (obj.snapshot.updatedAt || obj.snapshot.savedAt)) || ''
    );
  }

  /* يقرا نص JSON ويرجّع الأقسام المعروفة بس، أو null لو مفيش بيانات */
  function importParseText(text, fileName) {
    var obj;
    try { obj = JSON.parse(String(text || '')); } catch (e) { return null; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    var src = importPickSections(obj);
    if (!src) return null;
    var sections = {}, found = 0, total = 0;
    SYNC_KEYS.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) return;
      var v = src[k], raw = null;
      if (typeof v === 'string') {
        try { JSON.parse(v); raw = v; } catch (e) { return; }
      } else if (v !== null && typeof v === 'object') {
        raw = JSON.stringify(v);
      } else { return; }
      sections[k] = raw;
      found++;
      if (sectionState(raw) === 'ok') total += countOfFromRaw(raw);
    });
    if (!found) return null;
    return {
      sections: sections,
      found: found,
      total: total,
      fileName: String(fileName || ''),
      at: importMetaAt(obj),
      note: String(obj.reason || obj.note || ''),
      source: String(fileName || '')
    };
  }

  /* الفولدر ممكن يكون فيه أكتر من ملف — نختار أغنى ملف بالبيانات */
  function importPickBest(cands) {
    var best = null, bestScore = -1, bestAt = '';
    (cands || []).forEach(function (p) {
      var score = p.total * 1000 + p.found;
      var at = p.at || '';
      if (score > bestScore || (score === bestScore && at > bestAt)) {
        best = p; bestScore = score; bestAt = at;
      }
    });
    return best;
  }

  /* ---------- نسخ Google Drive (بجانب الفولدر/الملف على الجهاز) ---------- */
  var importDrive = { versions: [], latest: null, busy: false, error: '' };

  /* نسخة الدرايف → نفس المعاينة والاستبدال والرجوع بالظبط */
  function importFromSnapshot(snap, label, at) {
    if (!snap || !snap.sections) return null;
    var p = importParseText(JSON.stringify({
      sections: snap.sections,
      updatedAt: at || snap.updatedAt || '',
      device: snap.device || ''
    }), label || 'نسخة Google Drive');
    if (!p) return null;
    p.source = 'Google Drive';
    return p;
  }

  function importUseDriveSnapshot(snap, label, at) {
    var p = importFromSnapshot(snap, label, at);
    if (!p) { toast('النسخة دي مفيهاش أقسام معروفة', true); return false; }
    importPending = p;
    importStatus = 'تم تحميل «' + label + '» من Google Drive — راجع الأقسام واضغط استبدال.';
    renderImportPanel();
    toast('النسخة جاهزة — راجع الأقسام واضغط استبدال');
    return true;
  }

  function importDriveFmt(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleString('ar-EG'); } catch (e) { return String(iso); }
  }

  function importDriveRender() {
    var box = $('#importDriveList');
    if (!box) return;
    box.hidden = false;
    if (importDrive.busy) {
      box.className = 'drive-diag';
      box.innerHTML = '<b>جارٍ تحميل نسخ Google Drive…</b>';
      return;
    }
    if (importDrive.error) {
      box.className = 'drive-diag is-bad';
      box.innerHTML = '<b>تعذّر تحميل نسخ Google Drive</b>' +
        '<span class="diag-step">' + esc(importDrive.error) + '</span>';
      return;
    }
    box.className = 'drive-diag';
    var rows = [];
    if (importDrive.latest) {
      rows.push('<li style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        '<span><b>أحدث نسخة على الدرايف</b>' +
        (importDrive.latest.modifiedTime ? ' — ' + esc(importDriveFmt(importDrive.latest.modifiedTime)) : '') +
        '</span><button type="button" class="btn btn--ghost btn--sm" data-import-latest="1">تحميل ومعاينة</button></li>');
    }
    (importDrive.versions || []).forEach(function (v, i) {
      rows.push('<li style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        '<span>' + esc(v.name || 'نسخة') +
        (v.modifiedTime ? ' — ' + esc(importDriveFmt(v.modifiedTime)) : '') +
        (v.size ? ' — ' + Math.max(1, Math.round(v.size / 1024)) + ' KB' : '') +
        '</span><button type="button" class="btn btn--ghost btn--sm" data-import-drive="' + i + '">تحميل ومعاينة</button></li>');
    });
    if (!rows.length) {
      box.innerHTML = '<b>مفيش نسخ محفوظة على Google Drive</b>' +
        '<span class="diag-step">اربط الحساب من «ربط Google Drive» أو ارفع نسخة مزامنة الأول — أو استخدم الفولدر/الملف على جهازك من الأزرار فوق.</span>';
      return;
    }
    box.innerHTML = '<b>نسخ Google Drive المتاحة (' + rows.length + ')</b>' +
      '<ul style="list-style:none;padding:0;margin:8px 0 0;display:grid;gap:6px">' + rows.join('') + '</ul>';
  }

  function importDriveLoad() {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    importDrive.busy = true;
    importDrive.error = '';
    importDriveRender();
    return fetch('/api/sync/versions', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        importDrive.busy = false;
        if (!j || !j.ok) {
          importDrive.error = (j && j.error) || 'تعذّر قراءة نسخ الدرايف';
          importDriveRender();
          return null;
        }
        importDrive.versions = j.versions || [];
        importDrive.latest = j.latest || null;
        importDriveRender();
        return j;
      })
      .catch(function () {
        importDrive.busy = false;
        importDrive.error = 'تعذّر الوصول لخدمة المزامنة — راجع ربط Google Drive أو الاتصال بالإنترنت.';
        importDriveRender();
        return null;
      });
  }

  function importDriveLatest(btn) {
    if (importDrive.busy) return;
    importDrive.busy = true;
    importDriveRender();
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التحميل…'; }
    fetch('/api/sync/pull', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        importDrive.busy = false;
        if (!j || !j.ok || !j.exists || !j.snapshot) throw new Error((j && j.error) || 'مفيش نسخة حالية على الدرايف');
        importDriveRender();
        importUseDriveSnapshot(j.snapshot, 'أحدث نسخة على Google Drive', j.updatedAt || j.modifiedTime);
      })
      .catch(function (e) {
        importDrive.busy = false;
        importDriveRender();
        toast('تعذّر تحميل نسخة الدرايف: ' + (e && e.message ? e.message : e), true);
      });
  }

  function importDriveVersion(i, btn) {
    var v = (importDrive.versions || [])[Number(i)];
    if (!v || !v.id) { toast('النسخة غير موجودة', true); return; }
    if (importDrive.busy) return;
    importDrive.busy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التحميل…'; }
    fetch('/api/sync/version?id=' + encodeURIComponent(v.id), { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        importDrive.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'تحميل ومعاينة'; }
        if (!j || !j.ok || !j.snapshot) throw new Error((j && j.error) || 'تعذّر قراءة النسخة');
        importDriveRender();
        importUseDriveSnapshot(j.snapshot, v.name || 'نسخة Google Drive', v.modifiedTime);
      })
      .catch(function (e) {
        importDrive.busy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'تحميل ومعاينة'; }
        importDriveRender();
        toast('تعذّر تحميل النسخة: ' + (e && e.message ? e.message : e), true);
      });
  }

  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { reject(new Error('تعذّر قراءة الملف')); };
        fr.readAsText(file);
      } catch (e) { reject(e); }
    });
  }

  /* قراءة الفولدر/الملف اللي اختاره المستخدم وتجهيز المعاينة */
  function handleImportFiles(fileList, sourceLabel) {
    if (importReading) return;
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if (files.length > IMPORT_MAX_FILES) files = files.slice(0, IMPORT_MAX_FILES);
    importReading = true;
    importPending = null;
    importStatus = 'جارٍ قراءة الملفات…';
    renderImportPanel();
    var cands = [], bad = 0, read = 0, idx = 0;

    function next() {
      if (idx >= files.length) {
        importReading = false;
        var best = importPickBest(cands);
        if (!best) {
          importStatus = 'مفيش ملف JSON فيه بيانات معروفة في اللي اخترته' +
            (read ? ' — اتقرأ ' + read + ' ملف' : '') + (bad ? ' وفشل ' + bad : '') + '.';
          renderImportPanel();
          toast('مفيش ملف بيانات صالح في اللي اخترته', true);
          return;
        }
        importPending = best;
        best.source = sourceLabel;
        importStatus = 'تم قراءة «' + best.fileName + '» من ' + sourceLabel +
          (cands.length > 1 ? ' (اختارنا أغنى ملف من ' + cands.length + ' ملف فيه بيانات)' : '') +
          ' — راجع الأقسام واضغط استبدال.';
        renderImportPanel();
        toast('الملف جاهز — راجع الأقسام وطبّق الاستبدال');
        return;
      }
      var f = files[idx++];
      if (!f) { next(); return; }
      var nm = String(f.name || '');
      if (!/\.json$/i.test(nm)) { next(); return; }
      if (f.size && f.size > IMPORT_MAX_FILE) { bad++; next(); return; }
      readFileText(f).then(function (txt) {
        read++;
        var p = importParseText(txt, nm);
        if (p) cands.push(p); else bad++;
        next();
      }).catch(function () { bad++; next(); });
    }
    next();
  }

  /* نسخة كاملة من الحالة الحالية — نقطة الرجوع قبل الاستبدال */
  function saveImportBackup(meta) {
    var b = {
      at: new Date().toISOString(),
      source: (meta && meta.source) || '',
      fileName: (meta && meta.fileName) || '',
      sections: {}
    };
    SYNC_KEYS.forEach(function (k) { var raw = readRawKey(k); if (raw !== null) b.sections[k] = raw; });
    try { localStorage.setItem(IMPORT_BACKUP_KEY, JSON.stringify(b)); return true; }
    catch (e) { return false; }
  }

  /* تطبيق الاستبدال بعد تأكيد كلمة المرور */
  function applyImport() {
    var p = importPending;
    if (!p || !p.sections) { toast('اختار الملف الأول', true); return false; }
    var keys = Object.keys(p.sections);
    if (!keys.length) { toast('الملف مفيهوش بيانات', true); return false; }

    /* ١) نسخة الرجوع — لو مفيش مساحة نوقف قبل أي تغيير */
    if (!saveImportBackup({ source: p.source || 'فولدر/ملف من الجهاز', fileName: p.fileName })) {
      toast('مساحة التخزين مش كفاية لحفظ نسخة الرجوع — البيانات ما اتغيرتش', true);
      importStatus = 'فشل: مساحة التخزين مش كفاية لحفظ نسخة الرجوع. البيانات ما اتغيرتش خالص.';
      renderImportPanel();
      return false;
    }
    guardHistoryPush('قبل استبدال البيانات من ملف');

    /* ٢) الاستبدال — مع رجوع تلقائي لو أي كتابة فشلت */
    var before = {};
    SYNC_KEYS.forEach(function (k) { before[k] = readRawKey(k); });
    var applied = 0, failed = 0;
    opBusy = true;
    try {
      keys.forEach(function (k) {
        try { localStorage.setItem(k, p.sections[k]); applied++; }
        catch (e) { failed++; }
      });
    } finally { opBusy = false; }

    if (failed) {
      opBusy = true;
      try {
        keys.forEach(function (k) {
          try {
            if (before[k] === null) localStorage.removeItem(k);
            else localStorage.setItem(k, before[k]);
          } catch (e) {}
        });
      } finally { opBusy = false; }
      importStatus = 'فشل الاستبدال (مساحة التخزين مش كفاية) — رجّعنا بياناتك زي ما كانت.';
      renderImportPanel();
      toast('فشل الاستبدال — بياناتك رجعت زي ما كانت', true);
      return false;
    }

    /* ٣) نزامن الحارس مع البيانات الجديدة عشان ما يرجّعش القديم */
    try {
      var g = guardRead();
      if (!g.sections) g.sections = {};
      keys.forEach(function (k) {
        if (sectionState(p.sections[k]) === 'ok') g.sections[k] = p.sections[k];
        else delete g.sections[k];
      });
      g.at = new Date().toISOString();
      guardWrite(g);
    } catch (e) {}

    importPending = null;
    importStatus = 'تم استبدال ' + applied + ' قسم من «' + p.fileName + '» ✓ — تقدر ترجع للنسخة القديمة بزر «رجوع للنسخة قبل الاستبدال».';
    try { refreshAllViews(); } catch (e) {}
    try { renderDataSafety(); } catch (e) {}
    renderImportPanel();
    toast('تم استبدال البيانات ✓ (' + applied + ' أقسام)');
    return true;
  }

  /* الرجوع للحالة اللي كانت قبل الاستبدال — ونحتفظ بالحالة الحالية كمان */
  function restoreBeforeReplace() {
    var b = importBackupInfo();
    if (!b) { toast('مفيش نسخة محفوظة قبل الاستبدال', true); return false; }
    var current = { at: new Date().toISOString(), source: 'قبل الرجوع للنسخة السابقة', fileName: 'الحالة الحالية', sections: {} };
    SYNC_KEYS.forEach(function (k) { var r = readRawKey(k); if (r !== null) current.sections[k] = r; });
    guardHistoryPush('قبل الرجوع للنسخة السابقة');

    var applied = 0, failed = 0;
    opBusy = true;
    try {
      SYNC_KEYS.forEach(function (k) {
        if (typeof b.sections[k] !== 'string') return;
        try { localStorage.setItem(k, b.sections[k]); applied++; }
        catch (e) { failed++; }
      });
    } finally { opBusy = false; }
    if (failed) { toast('فشل الرجوع — مساحة التخزين مش كفاية', true); return false; }

    try {
      var g = guardRead();
      if (!g.sections) g.sections = {};
      SYNC_KEYS.forEach(function (k) {
        if (typeof b.sections[k] !== 'string') return;
        if (sectionState(b.sections[k]) === 'ok') g.sections[k] = b.sections[k];
        else delete g.sections[k];
      });
      g.at = new Date().toISOString();
      guardWrite(g);
    } catch (e) {}

    try { localStorage.setItem(IMPORT_BACKUP_KEY, JSON.stringify(current)); } catch (e) {}
    importPending = null;
    importStatus = 'تم الرجوع للنسخة اللي قبل الاستبدال ✓ (' + applied + ' أقسام). الحالة اللي كانت قبل الرجوع محفوظة كمان لو حبيت ترجع لها.';
    try { refreshAllViews(); } catch (e) {}
    try { renderDataSafety(); } catch (e) {}
    renderImportPanel();
    toast('تم الرجوع للنسخة السابقة ✓');
    return true;
  }

  function importRowsHTML(sections) {
    var rows = Object.keys(sections || {}).map(function (k) {
      var n = sectionState(sections[k]) === 'ok' ? countOfFromRaw(sections[k]) : 0;
      return '<tr><td>' + esc(SYNC_LABELS[k] || k) + '</td>' +
        '<td class="amount">' + (n ? n + ' سجل' : 'فاضي (٠)') + '</td></tr>';
    }).join('');
    if (!rows) return '';
    return '<div class="table-wrap" style="margin-top:10px"><table class="table"><thead><tr>' +
      '<th>القسم</th><th>السجلات اللي هتتحط</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderImportPanel() {
    var box = $('#importBody');
    if (!box) return;
    var b = importBackupInfo();
    var undo = $('#importUndoBtn');
    if (undo) {
      undo.hidden = !b;
      if (b) {
        var at = '';
        try { at = b.at ? new Date(b.at).toLocaleString('ar-EG') : ''; } catch (e) { at = b.at || ''; }
        undo.textContent = 'رجوع للنسخة قبل الاستبدال' + (at ? ' (' + at + ')' : '');
      }
    }

    var html = '';
    if (importStatus) html += '<p class="panel__note">' + esc(importStatus) + '</p>';

    if (importPending) {
      var p = importPending;
      html += '<div class="panel__note" style="margin-top:10px"><b>المصدر:</b> ' +
        esc(p.source || 'فولدر/ملف من الجهاز') + ' — <b>الملف:</b> ' + esc(p.fileName) +
        (p.at ? ' — تاريخ النسخة: ' + esc(p.at) : '') +
        '<br />هيتم استبدال <b>' + p.found + '</b> قسم فيها <b>' + p.total + '</b> سجل بالبيانات اللي في الملف ده.</div>' +
        importRowsHTML(p.sections) +
        '<div class="form__actions" style="margin-top:12px">' +
          '<button type="button" class="btn btn--primary" data-import-apply="1">استبدال البيانات بالنسخة دي</button>' +
          '<button type="button" class="btn btn--ghost" data-import-cancel="1">إلغاء</button>' +
        '</div>';
    } else if (b) {
      var bn = 0;
      Object.keys(b.sections || {}).forEach(function (k) { if (sectionState(b.sections[k]) === 'ok') bn += countOfFromRaw(b.sections[k]); });
      var bat = '';
      try { bat = b.at ? new Date(b.at).toLocaleString('ar-EG') : ''; } catch (e) { bat = b.at || ''; }
      html += '<p class="panel__note" style="margin-top:10px">نسخة الرجوع محفوظة' +
        (bat ? ' من ' + esc(bat) : '') + ' — فيها ' + bn + ' سجل' +
        (b.fileName ? ' (الملف: ' + esc(b.fileName) + ')' : '') + '.</p>';
    } else {
      html += '<p class="panel__note" style="margin-top:10px">لسه ما اتعملش استبدال من ملف على الجهاز ده. أول ما تستبدل، نسخة بياناتك القديمة هتتحفظ هنا تلقائيًا.</p>';
    }

    box.innerHTML = html;
  }

  /* هل القيمة الخام تمثّل بيانات فارغة؟ — لمنع استبدال بيانات ببيانات فاضية */
  function isEmptyPayload(raw) {
    if (raw == null || raw === '') return true;
    try {
      var v = JSON.parse(raw);
      if (Array.isArray(v)) return v.length === 0;
      if (v !== null && typeof v === 'object') return Object.keys(v).length === 0;
      if (v === null) return true;
      return false;
    } catch (e) { return false; }
  }
  function readRawKey(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  var lastApplySkipped = 0;
  var lastApplyReduced = 0;
  var lastApplyFailed = 0;

  /* ============================================================
     حارس البيانات — شبكة أمان ضد «البيانات اتمسحت لوحدها»
     ------------------------------------------------------------
     المشكلة اللي حصلت عند العميل: قسم زي العملاء يبقى فاضي
     ("٠") من غير ما هو يمسحه. الأسباب الممكنة كلها بتوصل لنفس
     النتيجة: التخزين بقى فيه [] أو قيمة تالفة. الحارس ده بيحتفظ
     بآخر حالة سليمة (غير فاضية) لكل قسم، ويرجّعها تلقائيًا وقت
     الإقلاع قبل أي رسم — وما بيكتبش فوق النسخة السليمة بقيمة
     فاضية أبدًا، فمستحيل يضيع الأصل.
     ============================================================ */
  var GUARD_KEY = 'app_data_guard';
  var GUARD_HISTORY = 'app_data_history';
  var GUARD_HISTORY_MAX = 4;
  var GUARD_HISTORY_BYTES = 1200 * 1024;   /* سقف حجم تاريخ النسخ */
  /* كل مفاتيح بيانات المستخدم — من غير تكرار لو مفتاح بقى جو SYNC_KEYS */
  var GUARD_KEYS = SYNC_KEYS.slice();
  ['app_stores'].forEach(function (k) {
    if (GUARD_KEYS.indexOf(k) === -1) GUARD_KEYS.push(k);
  });
  var guardHealed = [];

  function sectionState(raw) {
    if (raw === null || raw === undefined || raw === '') return 'missing';
    try {
      var v = JSON.parse(raw);
      if (Array.isArray(v)) return v.length ? 'ok' : 'empty';
      if (v !== null && typeof v === 'object') return Object.keys(v).length ? 'ok' : 'empty';
      return 'ok';
    } catch (e) { return 'bad'; }
  }

  function guardRead() {
    try {
      var g = JSON.parse(localStorage.getItem(GUARD_KEY) || 'null');
      if (!g || typeof g !== 'object' || !g.sections) return { at: '', sections: {} };
      return g;
    } catch (e) { return { at: '', sections: {} }; }
  }

  function guardWrite(g) {
    try { localStorage.setItem(GUARD_KEY, JSON.stringify(g)); return true; }
    catch (e) { return false; }
  }

  function guardHistoryPush(note) {
    try {
      var sections = {};
      GUARD_KEYS.forEach(function (k) {
        var raw = readRawKey(k);
        if (sectionState(raw) === 'ok') sections[k] = raw;
      });
      if (!Object.keys(sections).length) return;
      var hist = [];
      try { hist = JSON.parse(localStorage.getItem(GUARD_HISTORY) || '[]') || []; } catch (e) { hist = []; }
      if (!Array.isArray(hist)) hist = [];
      hist.unshift({ at: new Date().toISOString(), note: note || '', sections: sections });
      /* نقصّم من الأقدم لحد ما ندخل في السقف */
      var size = function () {
        var n = 0;
        hist.forEach(function (h) { try { n += JSON.stringify(h).length; } catch (e) {} });
        return n;
      };
      while (hist.length > GUARD_HISTORY_MAX || (hist.length > 1 && size() > GUARD_HISTORY_BYTES)) hist.pop();
      localStorage.setItem(GUARD_HISTORY, JSON.stringify(hist));
    } catch (e) { /* الحارس ما يكسرش التطبيق لو التخزين مليان */ }
  }

  /* الفحص الأساسي: بيرجّع الأقسام اللي اترجعت من الحارس */
  function guardBoot() {
    var g = guardRead();
    var healed = [], changed = false;
    GUARD_KEYS.forEach(function (k) {
      var raw = readRawKey(k);
      var st = sectionState(raw);
      var savedRaw = g.sections ? g.sections[k] : null;
      var savedOk = sectionState(savedRaw) === 'ok';
      if (st === 'ok') {
        /* بنحدّث الحارس بالحالة الحالية بس لو مش أقل من اللي محفوظ.
           لو العدد قل (مسح/استبدال/تلف) بنسيب النسخة الأكبر كأمان. */
        var savedCount = savedOk ? countOfFromRaw(savedRaw) : -1;
        if (!savedOk || countOfFromRaw(raw) >= savedCount) { g.sections[k] = raw; changed = true; }
        return;
      }
      /* القسم فاضي أو تالف — نرجّعه من آخر حالة سليمة */
      if (savedOk) {
        try { localStorage.setItem(k, savedRaw); healed.push(SYNC_LABELS[k] || k); changed = true; } catch (e) {}
      }
    });
    if (changed) { g.at = new Date().toISOString(); guardWrite(g); }
    guardHealed = healed;
    if (healed.length) guardHistoryPush('استرجاع تلقائي: ' + healed.join('، '));
    return healed;
  }

  function guardForget(key) {
    try {
      var g = guardRead();
      if (g.sections && Object.prototype.hasOwnProperty.call(g.sections, key)) {
        delete g.sections[key];
        g.at = new Date().toISOString();
        guardWrite(g);
      }
    } catch (e) {}
  }

  /* استرجاع يدوي من الحارس (زر في «سلامة البيانات») */
  function guardRestoreAll() {
    var g = guardRead();
    var n = 0;
    GUARD_KEYS.forEach(function (k) {
      var raw = g.sections ? g.sections[k] : null;
      if (sectionState(raw) !== 'ok') return;
      try { localStorage.setItem(k, raw); n++; } catch (e) {}
    });
    return n;
  }

  function guardHistoryList() {
    try {
      var h = JSON.parse(localStorage.getItem(GUARD_HISTORY) || '[]');
      return Array.isArray(h) ? h : [];
    } catch (e) { return []; }
  }

  /* نسخة دورية كل ١٠ دقايق + قبل إغلاق التطبيق، عشان يبقى فيه دايمًا
     نقطة رجوع حتى بعد أي مسح مفاجئ. */
  try {
    if (typeof setInterval === 'function') {
      setInterval(function () { try { guardHistoryPush('نسخة دورية'); } catch (e) {} }, 10 * 60 * 1000);
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
      function beforeExit() {
        try { guardHistoryPush('قبل الإغلاق'); } catch (e) {}
        try { mirrorSaveNow('قبل الإغلاق'); } catch (eM) {}
        try { lbSaveNow(false); } catch (eL) {}
      }
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') beforeExit();
      });
      /* الإغلاق المباشر (تبويب/نافذة/تطبيق أندرويد) ممكن ما يطلقش
         visibilitychange — pagehide بيغطي الحالة دي. */
      window.addEventListener('pagehide', beforeExit);
    }
  } catch (eGuardTimer) {}

  /* ============================================================
     النسخة الداخلية الثانية (IndexedDB) — الويب والأندرويد
     ------------------------------------------------------------
     localStorage هو المخزن الأساسي، لكن المتصفح أو WebView ممكن
     يمسحه (ضغط مساحة / تحديث WebView / تلف الملف). هنا بنحتفظ بنسخة
     كاملة في IndexedDB (مخزن مستقل تمامًا)، ووقت الإقلاع بنرجّع أي
     قسم ضاع أو بقى فاضي — من غير ما نلمس الأقسام السليمة. النسخة
     دي كمان هي اللي بتخلّي زر «استرجاع من النسخة الداخلية» شغّال.
     ============================================================ */
  var MIRROR_DB = 'nizam_data_mirror';
  var MIRROR_STORE = 'snapshots';
  var MIRROR_KEY = 'latest';
  var mirrorTimer = null;
  var mirrorBusy = false;

  function mirrorOpen() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined' || !indexedDB) return reject(new Error('no idb'));
      var r = indexedDB.open(MIRROR_DB, 1);
      r.onupgradeneeded = function () { try { r.result.createObjectStore(MIRROR_STORE); } catch (e) {} };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('idb')); };
    });
  }
  function mirrorWrite(rec) {
    return mirrorOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(MIRROR_STORE, 'readwrite');
        tx.objectStore(MIRROR_STORE).put(rec, MIRROR_KEY);
        tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(true); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }
  function mirrorRead() {
    return mirrorOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(MIRROR_STORE, 'readonly');
        var q = tx.objectStore(MIRROR_STORE).get(MIRROR_KEY);
        q.onsuccess = function () { try { db.close(); } catch (e) {} resolve(q.result || null); };
        q.onerror = function () { reject(q.error); };
      });
    });
  }
  function mirrorSaveNow(reason) {
    if (mirrorBusy) return Promise.resolve(false);
    var sections = {}, n = 0;
    GUARD_KEYS.forEach(function (k) {
      var raw = readRawKey(k);
      if (raw === null || sectionState(raw) !== 'ok') return;
      sections[k] = raw; n++;
    });
    if (!n) return Promise.resolve(false);
    mirrorBusy = true;
    return mirrorWrite({ at: new Date().toISOString(), reason: reason || '', sections: sections })
      .then(function (r) { mirrorBusy = false; return r; })
      .catch(function () { mirrorBusy = false; return false; });
  }
  function mirrorSchedule() {
    if (typeof indexedDB === 'undefined' || !indexedDB) return;
    if (mirrorTimer) clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(function () { mirrorTimer = null; mirrorSaveNow('تحديث تلقائي'); }, 4000);
  }
  /* ترجيع أي قسم ضاع أو بقى أقل من اللي في النسخة الداخلية */
  function mirrorRecover(manual) {
    var g = guardRead();
    return mirrorRead().then(function (rec) {
      if (!rec || !rec.sections) {
        if (manual) toast('مفيش نسخة داخلية محفوظة بعد', true);
        return 0;
      }
      var healed = [];
      GUARD_KEYS.forEach(function (k) {
        var mir = rec.sections[k];
        if (typeof mir !== 'string' || sectionState(mir) !== 'ok') return;
        var cur = readRawKey(k);
        if (sectionState(cur) === 'ok' && countOfFromRaw(cur) >= countOfFromRaw(mir)) return;
        try { localStorage.setItem(k, mir); healed.push(k); } catch (e) {}
        if (!g.sections) g.sections = {};
        g.sections[k] = mir;
      });
      if (healed.length) {
        g.at = new Date().toISOString();
        guardWrite(g);
        try { refreshAllViews(); } catch (e) {}
        try { renderDataSafety(); } catch (e) {}
        toast('اترجّعت من النسخة الداخلية: ' +
          healed.map(function (k) { return SYNC_LABELS[k] || k; }).join('، ') + ' ✓', false);
      } else if (manual) {
        toast('النسخة الداخلية مطابقة — مفيش حاجة ضايعة', false);
      }
      return healed.length;
    }).catch(function () { return 0; });
  }
  function mirrorInfoText() {
    return mirrorRead().then(function (rec) {
      if (!rec || !rec.sections) return 'النسخة الداخلية (IndexedDB): لسه ما اتحفظتش نسخة.';
      var n = 0;
      Object.keys(rec.sections).forEach(function (k) {
        if (sectionState(rec.sections[k]) === 'ok') n += countOfFromRaw(rec.sections[k]);
      });
      var at = '';
      try { at = rec.at ? new Date(rec.at).toLocaleString('ar-EG') : ''; } catch (e) { at = rec.at || ''; }
      return 'نسخة داخلية (IndexedDB): ' + n + ' سجل' + (at ? ' — آخر تحديث ' + at : '');
    }).catch(function () { return ''; });
  }
  /* إقلاع: تخزين دائم + ترجيع المفقود + كتابة نسخة جديدة */
  function mirrorBoot() {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
        navigator.storage.persisted().then(function (p) {
          if (!p) return navigator.storage.persist();
        }).catch(function () {});
      }
    } catch (eP) {}
    if (typeof indexedDB === 'undefined' || !indexedDB) return;
    mirrorRecover(false).then(function () { mirrorSaveNow('إقلاع'); });
  }


  function restoreHistoryAt(i) {
    var h = guardHistoryList();
    var snap = h[i];
    if (!snap || !snap.sections) return 0;
    backupLocal('قبل استرجاع نسخة محفوظة');
    var n = 0;
    GUARD_KEYS.forEach(function (k) {
      if (typeof snap.sections[k] === 'string' && sectionState(snap.sections[k]) === 'ok') {
        try { localStorage.setItem(k, snap.sections[k]); n++; } catch (e) {}
      }
    });
    return n;
  }

  function applySnapshot(snap, opts) {
    var force = !!(opts && opts.force);
    backupLocal('قبل استبدال المزامنة');
    guardHistoryPush('قبل تطبيق نسخة من الدرايف');
    var secs = (snap && snap.sections) || {};
    var applied = 0;
    lastApplySkipped = 0;
    lastApplyReduced = 0;
    lastApplyFailed = 0;
    SYNC_KEYS.forEach(function (k) {
      if (typeof secs[k] !== 'string') return;
      /* الحماية ١: ما نستبدلش بيانات موجودة على الجهاز ببيانات فارغة من بُعد */
      if (isEmptyPayload(secs[k]) && !isEmptyPayload(readRawKey(k))) { lastApplySkipped++; return; }
      /* الحماية ٢: ما نستبدلش قسم فيه سجلات أكتر بنسخة فيها سجلات أقل
         (ده اللي بيخلي إضافة عميل تختفي بعد شوية لما نسخة قديمة
         من الدرايف تتطبّق تلقائيًا) */
      if (!force && countOf(k) > 0 && countOfFromRaw(secs[k]) < countOf(k)) { lastApplyReduced++; return; }
      /* كل قسم لوحده: فشل كتابة قسم (مساحة) ما يوقفش باقي الأقسام
         وما يسيبش الحالة نص-مطبّقة من غير رجوع. */
      try { localStorage.setItem(k, secs[k]); applied++; }
      catch (e) { lastApplyFailed++; }
    });
    /* بعد التطبيق: أي قسم بقى فاضي/تالف يترجّع من الحارس فورًا */
    guardBoot();
    try {
      localStorage.setItem('app_sync_meta', JSON.stringify({
        at: new Date().toISOString(),
        device: (snap && snap.device) || '',
        updatedAt: (snap && snap.updatedAt) || ''
      }));
    } catch (e) {}
    return applied;
  }

  function syncSetState(cls, text) {
    var box = $('#syncState');
    if (box) box.className = 'drive-status' + (cls ? ' ' + cls : '');
    var t = $('#syncStateText');
    if (t) t.textContent = text;
  }

  function syncShowNote(text, isError) {
    var n = $('#syncNote');
    if (!n) return;
    n.hidden = !text;
    n.textContent = text || '';
    n.className = 'panel__note' + (isError ? ' is-error' : '');
  }

  function syncApi(path, payload) {
    var opts = { credentials: 'same-origin' };
    if (payload) {
      opts.method = 'POST';
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(payload);
    }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || !j.ok) {
          var err = new Error((j && j.error) || 'فشلت عملية المزامنة');
          err.code = (j && j.code) || '';
          throw err;
        }
        return j;
      });
    });
  }

  /* ---------- رفع نسخة الآن ---------- */
  function syncPush(auto) {
    if (syncBusy) return Promise.resolve(null);
    if (isViewerMode()) return Promise.resolve(null);   /* المشاهد لا يرفع شيئاً */
    if (!driveState.connected) {
      if (!auto) toast('اربط حساب Google أولاً', true);
      return Promise.resolve(null);
    }
    /* صفر فقدان: جهاز فاضي ما يرفعش فوق نسخة فيها بيانات */
    var localRecords = 0;
    SYNC_KEYS.forEach(function (k) { localRecords += countOf(k); });
    if (!localRecords) {
      if (!auto) {
        syncShowNote('الرفع اتمنع: مفيش بيانات على الجهاز (٠ سجل). لو الجهاز جديد، حمّل نسخة من الدرايف الأول — الرفع الفاضي بيمسح نسخة السحابة.', true);
        toast('الرفع اتمنع: مفيش بيانات على الجهاز', true);
      }
      return Promise.resolve(null);
    }
    syncBusy = true;
    if (!auto) syncSetState('', 'جارٍ رفع النسخة…');

    var snap = collectSnapshot();
    var prevRaw = null;
    try { prevRaw = localStorage.getItem('app_sync_meta'); } catch (e) {}
    var prev = null;
    try { prev = prevRaw ? JSON.parse(prevRaw) : null; } catch (e) {}
    var changes = diffCounts(prev && prev.counts, snap.counts);

    var el = $('#driveNotifyTo');
    var to = el ? String(el.value || '').trim() : '';

    return syncApi('/api/sync/push', {
      snapshot: snap,
      sendEmail: true,
      to: to,
      changes: changes
    }).then(function (r) {
      try {
        localStorage.setItem('app_sync_meta', JSON.stringify({
          at: new Date().toISOString(), device: snap.device,
          updatedAt: snap.updatedAt, counts: snap.counts
        }));
      } catch (e) {}
      savePushedFingerprint();
      syncSetState('is-ok', 'آخر رفع: ' + new Date().toLocaleString('ar-EG') +
        (r.emailed ? ' — وصل التنبيه إلى ' + r.emailedTo : ''));
      syncShowNote('اترفع ' + (changes.length ? changes.join(' · ') : 'بدون تغييرات مسجّلة') +
        (r && r.merged ? ' — السحابة كان فيها ' + r.merged + ' قسم ناقص على الجهاز، فاتحفظ زي ما هو' : '') + '.', false);
      if (!auto) toast('تم رفع نسخة المزامنة ✓');
      return r;
    }).catch(function (e) {
      if (!auto) {
        syncShowNote('فشل الرفع: ' + (e && e.message ? e.message : e), true);
        toast(e && e.code === 'PERM'
          ? 'الحساب الحالي صلاحيته مشاهدة فقط على المجلد — الحل مكتوب بالأسفل'
          : (e && e.code === 'EMPTY_OVERWRITE'
            ? 'الرفع اتمنع لحماية بياناتك: النسخة اللي على الدرايف فيها بيانات أكتر'
            : 'فشل رفع المزامنة: ' + (e && e.message ? e.message : e)), true);
      }
      return null;
    }).then(function (r) { syncBusy = false; return r; });
  }

  /* ---------- فحص وتحميل ---------- */
  function syncShowPending(pull) {
    var snap = pull && pull.snapshot;
    if (!snap || !snap.sections) return;
    var box = $('#syncPending'), head = $('#syncPendingHead'),
        list = $('#syncPendingList'), meta = $('#syncPendingMeta');
    if (!box) return;

    var localCounts = syncCounts();
    var changes = diffCounts(localCounts, snap.counts || {});
    if (head) head.textContent = 'توجد نسخة أحدث على الدرايف' + (pull.device ? ' — من: ' + pull.device : '');
    if (list) {
      list.innerHTML = changes.length
        ? changes.map(function (c) { return '<li>' + escapeHtml(c) + '</li>'; }).join('')
        : '<li>لا توجد فروقات في عدد السجلات — قد يكون التعديل داخل السجلات نفسها.</li>';
    }
    if (meta) meta.textContent = 'تاريخ النسخة البعيدة: ' +
      (pull.updatedAt ? new Date(pull.updatedAt).toLocaleString('ar-EG') : 'غير معروف') +
      ' — وستُحفظ نسخة احتياطية من بياناتك الحالية قبل الاستبدال.';
    box.hidden = false;
    pendingSync = snap;
  }

  function syncCheck(auto) {
    if (syncBusy) return Promise.resolve(null);
    if (!driveState.connected) {
      if (!auto) toast('اربط حساب Google أولاً', true);
      return Promise.resolve(null);
    }
    syncBusy = true;
    if (!auto) syncSetState('', 'جارٍ فحص فولدر المزامنة…');

    return syncApi('/api/sync/pull').then(function (pull) {
      if (!pull.exists) {
        syncSetState('', 'فولدر المزامنة فاضي — اضغط «رفع نسخة الآن» لأول مرة');
        if (!auto) toast('مفيش نسخة على الدرايف بعد');
        syncBusy = false;
        return pull;
      }

      var remoteAt = pull.updatedAt || pull.modifiedTime || '';
      var metaRaw = null;
      try { metaRaw = localStorage.getItem('app_sync_meta'); } catch (e) {}
      var meta = null;
      try { meta = metaRaw ? JSON.parse(metaRaw) : null; } catch (e) {}

      /* نسخة مطابقة لآخر مزامنة → لا شيء جديد */
      if (meta && meta.updatedAt && remoteAt && meta.updatedAt === remoteAt) {
        syncSetState('is-ok', 'المزامنة محدّثة — لا توجد نسخة أحدث');
        if (!auto) toast('لا توجد نسخة أحدث');
        syncBusy = false;
        return pull;
      }

      if (meta && meta.updatedAt && remoteAt && remoteAt < meta.updatedAt && !isViewerMode()) {
        syncSetState('is-warn', 'نسختك المحلية أحدث من البعيدة — ارفع نسخة لتحديثها');
        syncBusy = false;
        return pull;
      }

      var policy = isViewerMode() ? 'auto' : syncPolicy();
      if (policy === 'manual') {
        syncSetState('is-warn', 'توجد نسخة أحدث على الدرايف — التحميل يدوي من زر «فحص وتحميل»');
        syncBusy = false;
        return pull;
      }

      if (policy === 'ask') {
        syncSetState('is-warn', 'توجد نسخة أحدث على الدرايف — راجع التفاصيل وقرر');
        syncShowPending(pull);
        if (!auto) toast('توجد نسخة أحدث — راجع التفاصيل');
        syncBusy = false;
        return pull;
      }

      /* auto */
      return syncApply(pull.snapshot).then(function () {
        syncBusy = false;
        return pull;
      });
    }).catch(function (e) {
      if (!auto) {
        syncShowNote('فشل الفحص: ' + (e && e.message ? e.message : e), true);
        toast(e && e.code === 'PERM'
          ? 'تعذّر الوصول للمجلد — الحساب صلاحيته مشاهدة فقط، الحل بالأسفل'
          : 'فشل فحص المزامنة: ' + (e && e.message ? e.message : e), true);
      }
      syncBusy = false;
      return null;
    });
  }

  function syncApply(snap, force) {
    if (!snap || !snap.sections) { toast('النسخة البعيدة غير صالحة', true); return Promise.resolve(false); }
    var applied = applySnapshot(snap, { force: !!force });
    var box = $('#syncPending');
    if (box) box.hidden = true;
    pendingSync = null;
    var rb = $('#syncRestore');
    if (rb) rb.hidden = false;
    syncSetState('is-ok', 'اتطبّقت نسخة ' + (snap.updatedAt ? new Date(snap.updatedAt).toLocaleString('ar-EG') : 'الدرايف') +
      ' — ' + applied + ' أقسام');
    syncShowNote('اتحفظت نسخة احتياطية من بياناتك القديمة. لو رجعت غلط، اضغط «تراجع عن آخر استبدال».' +
      (lastApplySkipped ? ' — تم تجاهل ' + lastApplySkipped + ' قسم فارغ في النسخة البعيدة عشان ما نمسحش بياناتك.' : '') +
      (lastApplyReduced ? ' — وتم الاحتفاظ بـ ' + lastApplyReduced + ' قسم عندك فيه سجلات أكتر من النسخة البعيدة.' : '') +
      (lastApplyFailed ? ' — تعذّر حفظ ' + lastApplyFailed + ' قسم (مساحة التخزين) والنسخة القديمة محفوظة بزر «تراجع».' : ''), false);
    toast((lastApplySkipped || lastApplyReduced)
      ? 'تم تحديث البيانات ✓ (وتم حماية ' + (lastApplySkipped + lastApplyReduced) + ' قسم من المسح)'
      : 'تم تحديث البيانات من الدرايف ✓');
    /* نعيد بناء الأقسام المعروضة */
    try {
      renderHomeStats();
      if (typeof renderCustomers === 'function') renderCustomers($('#customerSearch') ? $('#customerSearch').value : '');
      if (typeof renderSuppliers === 'function') renderSuppliers($('#supplierSearch') ? $('#supplierSearch').value : '');
      /* الموظفون بيتعرضوا من employees.js — لازم يتحدّثوا بعد أي استيراد */
      try { if (window.EmployeesUI && window.EmployeesUI.render) window.EmployeesUI.render(); } catch (eEmp) {}
      renderLedger(); renderLedgerSummary();
      renderPartners(); renderAssociations();
      renderCollection(colFilter()); renderCollectionSummary();
    } catch (e) { /* إعادة البناء تكمّلي */ }
    return Promise.resolve(true);
  }

  /* ---------- ربط الداتا على قرص الجهاز (نسخة محلية بجانب Drive) ---------- */
  var lbState = { mode: '', folder: '', lastAt: '', timer: null, dirHandle: null, busy: null };
  var LB_LAST_KEY = 'app_local_backup_last';
  var LB_IDB = 'nizam_local_backup';

  function lbBridge() {
    return (typeof window !== 'undefined' && window.NizamLocalFolder) ? window.NizamLocalFolder : null;
  }
  function lbFmtDate(iso) {
    try { return iso ? new Date(iso).toLocaleString('ar-EG') : ''; } catch (e) { return iso || ''; }
  }
  function lbReady() {
    return !!(lbState.mode === 'electron' || (lbState.mode === 'web' && lbState.dirHandle));
  }
  function renderLocalBackup() {
    var st = document.getElementById('localFolderStateText');
    var box = document.getElementById('localFolderState');
    var pick = document.getElementById('localFolderPick');
    var save = document.getElementById('localFolderSave');
    var clear = document.getElementById('localFolderClear');
    var note = document.getElementById('localFolderNote');
    var ready = lbReady() || lbState.mode === 'download';
    if (box) box.className = 'drive-status' + (ready ? ' is-ok' : ' is-warn');
    if (st) {
      if (!ready) st.textContent = 'لم يتم اختيار فولدر بعد — البيانات محفوظة داخل التطبيق فقط.';
      else if (lbState.mode === 'download') st.textContent = 'نسخة الجهاز: بتنزيل ملف JSON في مجلد التنزيلات (المتصفح ما بيدعمش اختيار فولدر).';
      else st.textContent = 'فولدر الجهاز: ' + (lbState.folder || 'مختار') +
        (lbState.lastAt ? ' — آخر نسخة: ' + lbFmtDate(lbState.lastAt) : ' — لسه ما اتحفظتش نسخة');
    }
    if (pick) pick.textContent = ready ? '📁 تغيير الفولدر' : '📁 اختيار فولدر من الجهاز';
    if (save) save.hidden = !ready;
    if (clear) clear.hidden = !(lbState.mode === 'electron' || lbState.mode === 'web');
    if (note) {
      note.innerHTML = ready
        ? 'كل تعديل في البيانات بيتحفظ تلقائيًا في الفولدر كملف JSON (بجانب نسخة Google Drive)، وملفات PDF/Excel اللي تصدّرها تقدر تحفظها هناك. آخر ٦٠ نسخة بتتحفظ.'
        : (lbBridge()
          ? 'هيفتحلك نافذة تختار منها فولدر على جهازك وتتحفظ فيه نسخة JSON من كل بياناتك تلقائيًا + ملفات التصدير — بجانب Google Drive.'
          : 'المتصفح ده ما بيدعمش اختيار فولدر مباشر — اضغط «اختيار فولدر» لتنزيل نسخة JSON في مجلد التنزيلات.');
    }
  }
  function lbIdbOpen() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('no idb'));
      var r = indexedDB.open(LB_IDB, 1);
      r.onupgradeneeded = function () { try { r.result.createObjectStore('kv'); } catch (e) {} };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('idb')); };
    });
  }
  function lbIdbSet(val) {
    return lbIdbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, 'dir');
        tx.oncomplete = function () { res(val); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function lbIdbGet() {
    return lbIdbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('kv', 'readonly');
        var q = tx.objectStore('kv').get('dir');
        q.onsuccess = function () { res(q.result || null); };
        q.onerror = function () { rej(q.error); };
      });
    });
  }
  function lbIdbDel() {
    return lbIdbOpen().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete('dir');
        tx.oncomplete = function () { res(true); };
      });
    });
  }
  function lbDump() {
    var data = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k) data[k] = localStorage.getItem(k);
      }
    } catch (e) {}
    return {
      app: 'nizam-idara',
      version: 1,
      savedAt: new Date().toISOString(),
      device: (typeof navigator !== 'undefined' && navigator.platform) ? navigator.platform : '',
      snapshot: collectSnapshot(),
      data: data
    };
  }
  function lbStamp() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function lbWriteText(name, text) {
    var br = lbBridge();
    if (br && br.saveText) return br.saveText(name, text);
    if (lbState.dirHandle) {
      return lbState.dirHandle.getFileHandle(name, { create: true })
        .then(function (fh) { return fh.createWritable(); })
        .then(function (w) { return w.write(text).then(function () { return w.close(); }); });
    }
    if (typeof ExportKit !== 'undefined' && ExportKit.downloadBytes && typeof TextEncoder === 'function') {
      ExportKit.downloadBytes(new TextEncoder().encode(text), name, 'application/json');
      return Promise.resolve({ downloaded: true });
    }
    return Promise.reject(new Error('مفيش طريقة للحفظ'));
  }
  function lbWriteBytes(name, mime, bytes) {
    var br = lbBridge();
    if (br && br.saveBinary) return br.saveBinary(name, ExportKit.bytesToBase64(bytes));
    if (lbState.dirHandle) {
      return lbState.dirHandle.getFileHandle(name, { create: true })
        .then(function (fh) { return fh.createWritable(); })
        .then(function (w) { return w.write(bytes).then(function () { return w.close(); }); });
    }
    if (typeof ExportKit !== 'undefined' && ExportKit.downloadBytes) {
      ExportKit.downloadBytes(bytes, name, mime || 'application/octet-stream');
      return Promise.resolve({ downloaded: true });
    }
    return Promise.reject(new Error('مفيش طريقة للحفظ'));
  }
  function lbSaveNow(manual) {
    if (!lbReady() && lbState.mode !== 'download') {
      if (manual) toast('اختار فولدر الجهاز الأول', true);
      return Promise.resolve(null);
    }
    if (lbState.busy) return lbState.busy;
    var json = JSON.stringify(lbDump());
    var name = 'nizam-backup-' + lbStamp() + '.json';
    lbState.busy = lbWriteText(name, json)
      .then(function () { return lbWriteText('nizam-backup-latest.json', json); })
      .then(function (r) {
        lbState.lastAt = new Date().toISOString();
        try { localStorage.setItem(LB_LAST_KEY, lbState.lastAt); } catch (e) {}
        renderLocalBackup();
        if (manual) toast('اتحفظت نسخة على فولدر الجهاز ✓');
        return r;
      })
      .catch(function (e) {
        if (manual) toast('تعذّر الحفظ في فولدر الجهاز: ' + (e && e.message ? e.message : e), true);
        return null;
      });
    lbState.busy.then(function () { lbState.busy = null; });
    return lbState.busy;
  }
  function lbSchedule() {
    if (!lbReady()) return;
    if (lbState.timer) clearTimeout(lbState.timer);
    lbState.timer = setTimeout(function () {
      lbState.timer = null;
      lbSaveNow(false);
    }, 6000);
  }
  function lbPick() {
    var br = lbBridge();
    if (br && br.pick) {
      return br.pick().then(function (info) {
        if (!info || !info.folder) return null;
        lbState.mode = 'electron';
        lbState.folder = info.folder;
        lbState.lastAt = info.lastAt || '';
        renderLocalBackup();
        toast('تم ربط فولدر الجهاز: ' + info.folder);
        return lbSaveNow(true);
      }).catch(function (e) {
        toast('تعذّر اختيار الفولدر: ' + (e && e.message ? e.message : e), true);
      });
    }
    if (window.showDirectoryPicker) {
      return window.showDirectoryPicker({ mode: 'readwrite' }).then(function (h) {
        lbState.dirHandle = h;
        lbState.mode = 'web';
        lbState.folder = h.name || 'فولدر الجهاز';
        try { lbIdbSet(h).catch(function () {}); } catch (e) {}
        renderLocalBackup();
        toast('تم ربط فولدر الجهاز: ' + lbState.folder);
        return lbSaveNow(true);
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return null;
        lbState.mode = 'download';
        renderLocalBackup();
        toast('المتصفح ما بيدعمش اختيار فولدر — هننزّل نسخة JSON في التنزيلات', true);
        return lbSaveNow(true);
      });
    }
    lbState.mode = 'download';
    renderLocalBackup();
    return lbSaveNow(true);
  }
  function lbInit() {
    try { lbState.lastAt = localStorage.getItem(LB_LAST_KEY) || ''; } catch (e) {}
    var br = lbBridge();
    if (br && br.info) {
      br.info().then(function (info) {
        if (info && info.folder) {
          lbState.mode = 'electron';
          lbState.folder = info.folder;
          lbState.lastAt = info.lastAt || lbState.lastAt;
        }
      }).catch(function () {}).then(renderLocalBackup);
      return;
    }
    if (window.showDirectoryPicker && window.indexedDB) {
      lbIdbGet().then(function (h) {
        if (!h) return;
        lbState.dirHandle = h;
        lbState.mode = 'web';
        lbState.folder = h.name || 'فولدر الجهاز';
      }).catch(function () {}).then(renderLocalBackup);
      return;
    }
    renderLocalBackup();
  }

  try {
    window.NizamLocalBackup = {
      isReady: lbReady,
      folder: function () { return lbState.folder || ''; },
      saveNow: function () { return lbSaveNow(true); },
      saveFile: function (name, mime, bytes) { return lbWriteBytes(name, mime, bytes); }
    };
  } catch (e) {}

  try {
    if (!window.__nizamLocalBackupHooked) {
      window.__nizamLocalBackupHooked = true;
      var __lbOrigSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        var res = __lbOrigSet.apply(this, arguments);
        try {
          if (this === window.localStorage && String(k).indexOf('app_') === 0 &&
              String(k).indexOf('app_local_backup') !== 0) lbSchedule();
        } catch (e) {}
        return res;
      };
    }
  } catch (e) {}

  var lbPickBtn = $('#localFolderPick');
  if (lbPickBtn) lbPickBtn.addEventListener('click', function () { lbPick(); });
  var lbSaveBtn = $('#localFolderSave');
  if (lbSaveBtn) lbSaveBtn.addEventListener('click', function () { lbSaveNow(true); });
  var lbClearBtn = $('#localFolderClear');
  if (lbClearBtn) lbClearBtn.addEventListener('click', function () {
    var br = lbBridge();
    var done = (br && br.clear) ? br.clear() : Promise.resolve(true);
    done.then(function () {
      if (lbState.dirHandle) { try { lbIdbDel().catch(function () {}); } catch (e) {} }
      lbState.mode = '';
      lbState.folder = '';
      lbState.dirHandle = null;
      lbState.lastAt = '';
      try { localStorage.removeItem(LB_LAST_KEY); } catch (e) {}
      renderLocalBackup();
      toast('تم إلغاء ربط فولدر الجهاز — Google Drive زي ما هو');
    }).catch(function () {});
  });
  lbInit();
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { try { lbSaveNow(false); } catch (e) {} }
    });
  }

  /* ---------- أزرار ولوحة ---------- */
  var syncPushBtn = $('#syncPush');
  if (syncPushBtn) syncPushBtn.addEventListener('click', function () { syncPush(false); });

  var quickSaveBtn = $('#quickSaveBtn');
  if (quickSaveBtn) quickSaveBtn.addEventListener('click', function () { syncPush(false); });

  var syncCheckBtn = $('#syncCheck');
  if (syncCheckBtn) syncCheckBtn.addEventListener('click', function () { syncCheck(false); });

  var syncApplyBtn = $('#syncApply');
  if (syncApplyBtn) syncApplyBtn.addEventListener('click', function () {
    if (pendingSync) syncApply(pendingSync, true);
  });

  var syncIgnoreBtn = $('#syncIgnore');
  if (syncIgnoreBtn) syncIgnoreBtn.addEventListener('click', function () {
    var box = $('#syncPending');
    if (box) box.hidden = true;
    pendingSync = null;
    syncSetState('', 'تم تجاهل النسخة البعيدة — تقدر تحمّلها في أي وقت');
  });

  var syncRestoreBtn = $('#syncRestore');
  if (syncRestoreBtn) syncRestoreBtn.addEventListener('click', function () {
    if (!hasLocalBackup()) { toast('مفيش نسخة احتياطية للتراجع إليها', true); return; }
    restoreLocalBackup();
    syncSetState('', 'اترجّعت البيانات للحالة السابقة');
    syncShowNote('اترجّعت نسخة ما قبل الاستبدال. لو رجعت غلط تاني، اضغط تراجع مرة أخرى.', false);
    toast('تم التراجع ✓');
    try {
      renderHomeStats();
      renderLedger(); renderLedgerSummary(); renderPartners(); renderAssociations();
    } catch (e) {}
  });

  var syncPolicySel = $('#syncPolicy');
  if (syncPolicySel) {
    syncPolicySel.value = syncPolicy();
    syncPolicySel.addEventListener('change', function () {
      setSyncPolicy(this.value);
      toast('اتحفظت سياسة المزامنة');
    });
  }

  /* ---------- اختيار النسخة القديمة ---------- */
  var syncVersionsBox = $('#syncVersions');
  var syncVersionsList = $('#syncVersionsList');
  var syncVersionsHead = $('#syncVersionsHead');
  var currentVersions = [];   /* آخر لائحة نسخ تم جلبها */

  function versionLabel(name, modifiedTime) {
    var d = modifiedTime ? new Date(modifiedTime) : null;
    var when = d && !isNaN(d) ? d.toLocaleString('ar-EG') : '';
    var m = String(name).match(/نسخة (\d{4}-\d{2}-\d{2}) (\d{2}\.\d{2}\.\d{2})/);
    var pretty = m ? (m[1] + ' — ' + m[2].replace(/\./g, ':')) : name;
    return pretty + (when ? ' (' + when + ')' : '');
  }

  function renderVersionsList(j) {
    if (!syncVersionsList) return;
    currentVersions = j.versions || [];
    if (syncVersionsHead) {
      syncVersionsHead.textContent = 'النسخ المحفوظة على الدرايف — ' +
        currentVersions.length + ' من ' + (j.max || 50) + ' (الأقدم يُحذف تلقائياً)';
    }
    if (!currentVersions.length) {
      syncVersionsList.innerHTML = '<li>لا توجد نسخ مؤرشفة بعد — اضغط «رفع نسخة الآن».</li>';
    } else {
      syncVersionsList.innerHTML = currentVersions.map(function (v, i) {
        return '<li style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
          '<span>' + escapeHtml(versionLabel(v.name, v.modifiedTime)) +
          (v.size ? ' — ' + Math.max(1, Math.round(v.size / 1024)) + ' KB' : '') + '</span>' +
          '<button type="button" class="btn btn--ghost btn--sm" data-ver-idx="' + i + '">عرض وتطبيق</button>' +
          '</li>';
      }).join('');
    }
    syncVersionsBox.hidden = false;
  }

  function loadVersions() {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    if (syncVersionsHead) syncVersionsHead.textContent = 'جارٍ تحميل لائحة النسخ…';
    if (syncVersionsBox) syncVersionsBox.hidden = false;
    return fetch('/api/sync/versions', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || 'تعذّر جلب النسخ');
        renderVersionsList(j);
        return j;
      })
      .catch(function (e) {
        if (syncVersionsList) {
          syncVersionsList.innerHTML = '<li>' + escapeHtml('فشل التحميل: ' +
            (e && e.message ? e.message : e)) + '</li>';
        }
        return null;
      });
  }

  var syncPickBtn = $('#syncPick');
  if (syncPickBtn) syncPickBtn.addEventListener('click', loadVersions);

  var syncVersionsRefresh = $('#syncVersionsRefresh');
  if (syncVersionsRefresh) syncVersionsRefresh.addEventListener('click', loadVersions);

  var syncVersionsClose = $('#syncVersionsClose');
  if (syncVersionsClose) syncVersionsClose.addEventListener('click', function () {
    if (syncVersionsBox) syncVersionsBox.hidden = true;
  });

  /* الضغط على «عرض وتطبيق» لنسخة قديمة */
  if (syncVersionsList) {
    syncVersionsList.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-ver-idx]') : null;
      if (!b) return;
      var v = currentVersions[Number(b.getAttribute('data-ver-idx'))];
      if (!v) return;
      b.disabled = true;
      b.textContent = 'جارٍ التحميل…';
      fetch('/api/sync/version?id=' + encodeURIComponent(v.id), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          b.disabled = false;
          b.textContent = 'عرض وتطبيق';
          if (!j.ok) throw new Error(j.error || 'تعذّر قراءة النسخة');
          syncApply(j.snapshot, true);   /* اختيار المستخدم الصريح = تطبيق كامل */
          syncShowNote('اتطبّقت النسخة القديمة «' + versionLabel(v.name, v.modifiedTime) +
            '». اضغط «العودة للنسخة الحالية» ترجع لأحدث نسخة.', false);
          toast('اتطبّقت النسخة القديمة ✓');
        })
        .catch(function (e) {
          b.disabled = false;
          b.textContent = 'عرض وتطبيق';
          toast('فشل: ' + (e && e.message ? e.message : e), true);
        });
    });
  }

  /* العودة للنسخة الحالية (آخر ما على الدرايف) */
  var syncVersionsBack = $('#syncVersionsBack');
  if (syncVersionsBack) syncVersionsBack.addEventListener('click', function () {
    syncVersionsBack.disabled = true;
    syncApi('/api/sync/pull').then(function (pull) {
      syncVersionsBack.disabled = false;
      if (!pull || !pull.exists || !pull.snapshot) {
        toast('لا توجد نسخة حالية على الدرايف', true);
        return;
      }
      syncApply(pull.snapshot, true);
      if (syncVersionsBox) syncVersionsBox.hidden = true;
      syncShowNote('رجعت للنسخة الحالية من الدرايف.', false);
      toast('رجعت للنسخة الحالية ✓');
    }).catch(function (e) {
      syncVersionsBack.disabled = false;
      toast('فشل: ' + (e && e.message ? e.message : e), true);
    });
  });

  /* ---------- الفولدر المشترك ---------- */
  var syncFolderInput = $('#syncFolderUrl');
  var syncFolderStatus = $('#syncFolderStatus');
  var syncFolderClear = $('#syncFolderClear');

  function syncFolderShow(msg, ok) {
    if (!syncFolderStatus) return;
    syncFolderStatus.textContent = msg;
    syncFolderStatus.style.color = ok ? 'var(--ok)' : 'var(--muted)';
    syncFolderStatus.hidden = false;
  }

  function localFolderUrl() {
    try { return localStorage.getItem('app_sync_custom_folder') || ''; } catch (e) { return ''; }
  }

  function showCustomFolder(url) {
    if (syncFolderInput) syncFolderInput.value = url;
    if (syncFolderClear) syncFolderClear.hidden = false;
    syncFolderShow('الفولدر المشترك مضبوط: ' + url, true);
  }

  function showAutoFolder() {
    if (syncFolderInput) syncFolderInput.value = '';
    if (syncFolderClear) syncFolderClear.hidden = true;
    syncFolderShow('الفولدر التلقائي مضبوط — «نظام الإدارة — المزامنة»', true);
  }

  function loadSyncFolder() {
    var localUrl = localFolderUrl();
    /* غير مربوط: نعرض الفولدر المحفوظ محلياً فقط — بدون طلب سيرفر (كان بيرجّع 503) */
    if (!driveState.connected) {
      if (localUrl) showCustomFolder(localUrl);
      return Promise.resolve();
    }
    if (typeof fetch !== 'function') {
      if (localUrl) showCustomFolder(localUrl);
      return Promise.resolve();
    }
    return fetch('/api/sync/folder', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.ok && j.customFolder) {
          /* الرابط المحفوظ محلياً هو الأصلي اللي المستخدم لصقه */
          showCustomFolder(localUrl || j.customFolder);
          if (!localUrl) {
            try { localStorage.setItem('app_sync_custom_folder', j.customFolder); } catch (e) {}
          }
        } else if (j.ok && localUrl) {
          /* السيرفر فاقد الرابط (لو كان الحفظ فشل) — نعيد حفظه من النسخة المحلية */
          fetch('/api/sync/folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folderId: localUrl })
          }).then(function (r2) { return r2.json(); }).then(function (jj) {
            if (jj.ok) showCustomFolder(localUrl);
            else if (j.autoFolder) showAutoFolder();
          }).catch(function () { showCustomFolder(localUrl); });
        } else if (j.ok && j.autoFolder) {
          showAutoFolder();
        }
      })
      .catch(function () {
        /* فشل الاتصال — نعرض الرابط المحلي على أي حال */
        if (localUrl) showCustomFolder(localUrl);
      });
  }
  safeRun(loadSyncFolder, 'مجلد المزامنة');
  safeRun(loadNotify, 'تنبيهات البريد');

  var syncFolderSave = $('#syncFolderSave');
  if (syncFolderSave) {
    syncFolderSave.addEventListener('click', function () {
      var v = syncFolderInput ? syncFolderInput.value.trim() : '';
      if (!v) { toast('الصق رابط الفولدر أولاً', true); return; }
      /* الحفظ المحلي أولاً — لازم ينجح حتى لو الموقع/الـAPI مش متاح. */
      try {
        localStorage.setItem('app_sync_custom_folder', v);
        localStorage.setItem('app_shared_folder_url', v);
      } catch (e) {}
      showCustomFolder(v);
      syncFolderSave.disabled = true;
      fetch('/api/sync/folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: v })
      }).then(function (r) { return r.json(); }).then(function (j) {
        syncFolderSave.disabled = false;
        if (j && j.ok) {
          toast('اتحفظ الفولدر المشترك ✓');
          showCustomFolder(v);
        } else {
          toast('اتحفظ الفولدر على جهازك ✓ — هيتزامن مع السحابة أول ما الاتصال يرجع', true);
        }
      }).catch(function () {
        syncFolderSave.disabled = false;
        toast('اتحفظ الفولدر على جهازك ✓ — هيتزامن مع السحابة أول ما الاتصال يرجع', true);
      });
    });
  }

  if (syncFolderClear) {
    syncFolderClear.addEventListener('click', function () {
      try {
        localStorage.removeItem('app_sync_custom_folder');
        localStorage.removeItem('app_shared_folder_url');
      } catch (e) {}
      if (syncFolderInput) syncFolderInput.value = '';
      syncFolderClear.hidden = true;
      syncFolderShow('اترجع للفولدر التلقائي', true);
      fetch('/api/sync/folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: '' })
      }).then(function (r) { return r.json(); }).then(function () {
        toast('اتحذف الفولدر المشترك');
      }).catch(function () {
        toast('اتحذف الفولدر من جهازك — هيتزامن الحذف أول ما الاتصال يرجع', true);
      });
    });
  }

  function syncAutoMode() {
    try { return localStorage.getItem('app_sync_auto_mode') || 'interval'; } catch (e) { return 'interval'; }
  }
  function setSyncAutoMode(v) {
    try { localStorage.setItem('app_sync_auto_mode', String(v || 'interval')); } catch (e) {}
  }
  function syncAutoHours() {
    try {
      var h = parseInt(localStorage.getItem('app_sync_auto_hours'), 10);
      return (h >= 1 && h <= 24) ? h : 1;
    } catch (e) { return 1; }
  }
  function setSyncAutoHours(h) {
    try { localStorage.setItem('app_sync_auto_hours', String(h)); } catch (e) {}
  }

  /* بصمة بسيطة للبيانات — تتغير مع أي تعديل داخلي */
  function dataFingerprint() {
    var parts = [];
    SYNC_KEYS.forEach(function (k) {
      var v = '';
      try { v = localStorage.getItem(k) || ''; } catch (e) {}
      parts.push(k + ':' + v.length);
    });
    return parts.join('|');
  }
  function lastPushedFingerprint() {
    try { return localStorage.getItem('app_sync_fp') || ''; } catch (e) { return ''; }
  }
  function savePushedFingerprint() {
    try { localStorage.setItem('app_sync_fp', dataFingerprint()); } catch (e) {}
  }

  function startSyncTimers() {
    if (typeof setInterval !== 'function') return;
    /* فحص الدرايف يبقى كل ١٠ دقائق مهما كان النمط */
    if (!syncTimerCheck) syncTimerCheck = setInterval(function () { syncCheck(true); },
      isViewerMode() ? 60 * 1000 : SYNC_CHECK_MS);
    /* إعادة بناء مؤقت الرفع حسب النمط المختار */
    if (syncTimerPush) { clearInterval(syncTimerPush); syncTimerPush = null; }
    var mode = syncAutoMode();
    if (mode === 'off') return;
    if (mode === 'interval') {
      syncTimerPush = setInterval(function () { syncPush(true); }, Math.max(1, syncAutoHours()) * 60 * 60 * 1000);
    } else if (mode === 'change') {
      /* كل دقيقتين: لو البيانات اتغيرت عن آخر رفع — ارفع */
      syncTimerPush = setInterval(function () {
        if (dataFingerprint() !== lastPushedFingerprint()) syncPush(true);
      }, 2 * 60 * 1000);
    } else if (mode === 'daily') {
      /* كل ٥ دقائق: أول تحقق بعد منتصف الليل يرفع مرة واحدة */
      syncTimerPush = setInterval(function () {
        var today = new Date().toDateString();
        var lastDay = '';
        try { lastDay = localStorage.getItem('app_sync_lastday') || ''; } catch (e) {}
        if (today !== lastDay && dataFingerprint() !== lastPushedFingerprint()) {
          syncPush(true).then(function (r) {
            if (r) { try { localStorage.setItem('app_sync_lastday', today); } catch (e) {} }
          });
        }
      }, 5 * 60 * 1000);
    }
  }

  /* واجهة إعداد الرفع التلقائي */
  var syncAutoSel = $('#syncAutoMode');
  var syncAutoHoursField = $('#syncAutoHoursField');
  var syncAutoHoursInput = $('#syncAutoHours');
  if (syncAutoSel) {
    syncAutoSel.value = syncAutoMode();
    if (syncAutoHoursField) syncAutoHoursField.hidden = (syncAutoSel.value !== 'interval');
    if (syncAutoHoursInput) syncAutoHoursInput.value = syncAutoHours();
    syncAutoSel.addEventListener('change', function () {
      setSyncAutoMode(this.value);
      if (syncAutoHoursField) syncAutoHoursField.hidden = (this.value !== 'interval');
      startSyncTimers();
      var labels = {
        interval: 'الرفع التلقائي: كل ' + syncAutoHours() + ' ساعة',
        change: 'الرفع التلقائي: عند أي تعديل',
        daily: 'الرفع التلقائي: نهاية كل يوم',
        off: 'الرفع التلقائي: متوقف'
      };
      toast(labels[this.value] || 'تم الحفظ');
    });
  }
  if (syncAutoHoursInput) {
    syncAutoHoursInput.addEventListener('change', function () {
      var v = parseInt(this.value, 10);
      if (!(v >= 1 && v <= 24)) { v = 1; this.value = 1; }
      setSyncAutoHours(v);
      startSyncTimers();
      toast('الرفع التلقائي كل ' + v + ' ساعة');
    });
  }

/* ============================================================
     الشبكة المربوطة — كل الخصائص مترابطة بدون تكرار
     القاعدة: كل عملية تُسجَّل مرّة واحدة وتُنسب إلى صنف واحد فقط،
     والتوريد غير نقدي فلا يدخل «المبلغ الخارج» أبداً.
     ============================================================ */
  var KEY_NETWORK = 'app_network';

  function isNetworkOn() {
    try {
      var v = localStorage.getItem(KEY_NETWORK);
      return v === null ? true : v === '1';
    } catch (e) { return true; }
  }
  function setNetworkOn(on) { try { localStorage.setItem(KEY_NETWORK, on ? '1' : '0'); } catch (e) {} }

  var PARTY_LABELS = { customer: 'عميل', supplier: 'مورد', partner: 'شريك', general: 'عام' };

  /* تحديد نوع الطرف من اسمه مقابل قوائم العملاء والموردين والشركاء */
  function partyOfName(name) {
    name = String(name || '').trim();
    if (!name) return { type: 'general', name: '' };
    if (getCustomers().some(function (c) { return String(c.name || '').trim() === name; })) return { type: 'customer', name: name };
    if (getSuppliers().some(function (s) { return String(s.name || '').trim() === name; })) return { type: 'supplier', name: name };
    if (getPartners().some(function (p) { return String(p.name || '').trim() === name; })) return { type: 'partner', name: name };
    return { type: 'general', name: name };
  }

  function readLedgerParty() {
    var tEl = $('#ledgerPartyType'), nEl = $('#ledgerPartyName');
    var type = tEl ? tEl.value : '';
    var name = nEl ? String(nEl.value || '').trim() : '';
    if (!type && !name) return null;
    if (name && !type) type = partyOfName(name).type;
    return { type: type || 'general', name: name };
  }

  /* شارة الطرف داخل خلية البيان في جدول الدواخل والخوارج */
  function partyChip(t) {
    var p = t && t.party;
    if (!p || (!p.name && !p.type)) return '';
    var lbl;
    if (p.name && p.type && PARTY_LABELS[p.type]) lbl = PARTY_LABELS[p.type] + ': ' + p.name;
    else if (p.name) lbl = p.name;
    else lbl = PARTY_LABELS[p.type] || '';
    if (!lbl) return '';
    return ' <span class="party-chip">' + esc(lbl) + '</span>';
  }

  /* تعبئة قوائم الاقتراح بالأسماء حسب النوع المختار */
  function fillPartyLists() {
    var ld = $('#ledgerPartyNames');
    if (ld) {
      var type = $('#ledgerPartyType') ? $('#ledgerPartyType').value : '';
      var names = [];
      if (!type || type === 'customer') names = names.concat(getCustomers().map(function (c) { return c.name; }));
      if (!type || type === 'supplier') names = names.concat(getSuppliers().map(function (s) { return s.name; }));
      if (!type || type === 'partner') names = names.concat(getPartners().map(function (p) { return p.name; }));
      ld.innerHTML = names.filter(Boolean).map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('');
    }
    var ln = $('#linkedNames');
    if (ln) {
      ln.innerHTML = getCustomers().map(function (c) { return '<option value="' + esc(c.name) + '"></option>'; }).join('');
    }
  }

  /* ---------- تجميع العمليات: كل سجل مرة واحدة فقط ---------- */
  function collectOps() {
    var ops = [];

    /* 1) الدواخل والخوارج — نقد */
    getLedger().forEach(function (t, i) {
      var out = t.type === 'out';
      var p = (t.party && (t.party.name || t.party.type)) ? t.party : null;
      ops.push({
        key: 'led:' + i, src: 'الدواخل والخوارج',
        kind: out ? 'out' : 'in', cash: true, dir: out ? 'out' : 'in',
        partyType: (p && p.type) || 'general', partyName: (p && p.name) || '',
        amount: Number(t.amount || 0), date: t.date || '', desc: t.desc || ''
      });
    });

    /* 2) الموردون — الوارد توريد (غير نقدي) والمدفوع نقد خارج */
    getSuppliers().forEach(function (s, si) {
      (s.tx || []).forEach(function (t, ti) {
        var inc = Number(t.incoming || 0);
        if (inc > 0) {
          var to = t.to ? partyOfName(t.to) : null;
          ops.push({
            key: 'sup:' + si + ':' + ti + ':in', src: 'الموردون',
            kind: 'supply', cash: false, dir: 'none',
            partyType: 'supplier', partyName: s.name || '',
            toType: to ? to.type : '', toName: to ? to.name : '',
            amount: inc, date: t.date || '', desc: t.desc || ''
          });
        }
        var pd = Number(t.paid || 0);
        if (pd > 0) {
          ops.push({
            key: 'sup:' + si + ':' + ti + ':paid', src: 'الموردون',
            kind: 'payment', cash: true, dir: 'out',
            partyType: 'supplier', partyName: s.name || '',
            amount: pd, date: t.date || '', desc: t.desc || ''
          });
        }
      });
    });

    /* 3) العملاء — المدفوع منا نقد خارج، المرسل غير نقدي، المقدم والتحصيل نقد داخل */
    getCustomers().forEach(function (c, ci) {
      var adv = Number(c.paidByUs || 0);
      if (adv > 0) {
        ops.push({ key: 'cus:' + ci + ':adv', src: 'العملاء', kind: 'advance', cash: true, dir: 'out',
          partyType: 'customer', partyName: c.name || '', amount: adv, date: '',
          desc: 'المبلغ المدفوع منا نحن للعميل' });
      }
      (c.sends || []).forEach(function (s, k) {
        var amt = Number(s.total != null ? s.total : (Number(s.qty || 0) * Number(s.price || 0)));
        if (amt > 0) {
          ops.push({ key: 'cus:' + ci + ':snd:' + k, src: 'العملاء', kind: 'supply', cash: false, dir: 'none',
            partyType: 'customer', partyName: c.name || '', amount: amt, date: s.date || '',
            desc: s.desc || 'مرسل من موارد' });
        }
      });
      var down = Number(c.down || 0);
      if (down > 0) {
        ops.push({ key: 'cus:' + ci + ':down', src: 'العملاء', kind: 'collection', cash: true, dir: 'in',
          partyType: 'customer', partyName: c.name || '', amount: down, date: '', desc: 'مقدم مدفوع من العميل' });
      }
      (c.payments || []).forEach(function (p, k) {
        var amt = Number(p.amount || 0);
        if (amt > 0) {
          ops.push({ key: 'cus:' + ci + ':pay:' + k, src: 'التحصيل', kind: 'collection', cash: true, dir: 'in',
            partyType: 'customer', partyName: c.name || '', amount: amt, date: p.date || '',
            desc: 'تحصيل من العميل' });
        }
      });
    });

    /* 4) الشركاء — الأرباح المستلمة والمسحوبات نقد خارج */
    getPartners().forEach(function (p, pi) {
      (p.profits || []).forEach(function (f, k) {
        var amt = Number(f.amount || 0);
        if (amt > 0) {
          ops.push({ key: 'prt:' + pi + ':prof:' + k, src: 'الشركاء', kind: 'profit', cash: true, dir: 'out',
            partyType: 'partner', partyName: p.name || '', amount: amt, date: f.date || '', desc: 'ربح مستلم' });
        }
      });
      var w = Number(p.withdrawals || 0);
      if (w > 0) {
        ops.push({ key: 'prt:' + pi + ':wd', src: 'الشركاء', kind: 'withdraw', cash: true, dir: 'out',
          partyType: 'partner', partyName: p.name || '', amount: w, date: '', desc: 'مسحوبات الشريك' });
      }
    });

    return ops;
  }

  /* تجنّب احتساب التوريد مرتين: وُرّد عند المورد لعميل وأُعيد تسجيله عند العميل */
  function markSupplyDuplicates(ops) {
    var seen = Object.create(null);
    ops.forEach(function (o) {
      if (o.kind === 'supply' && o.partyType === 'supplier' && o.toName) {
        seen['s|' + o.toName + '|' + o.date + '|' + o.amount] = true;
      }
    });
    var dup = 0;
    ops.forEach(function (o) {
      if (o.kind !== 'supply' || o.partyType !== 'customer') return;
      if (seen['s|' + o.partyName + '|' + o.date + '|' + o.amount]) { o.dup = true; dup++; }
    });
    return dup;
  }

  /* الصنف = مكان العملية. كل عملية تنتمي لصنف واحد حصراً فلا تتكرر */
  function bucketOf(o) {
    if (!o.cash) return null;
    if (o.dir === 'out') {
      if (o.partyType === 'customer') return 'outCustomer';
      if (o.partyType === 'supplier') return 'outSupplier';
      if (o.partyType === 'partner') return 'outPartner';
      return 'outGeneral';
    }
    if (o.dir === 'in') return o.partyType === 'customer' ? 'inCustomer' : 'inGeneral';
    return null;
  }

  function detailsTotals() {
    var ops = collectOps();
    var dupSupply = markSupplyDuplicates(ops);
    var t = {
      outCustomer: 0, outSupplier: 0, outPartner: 0, outGeneral: 0,
      nOutCustomer: 0, nOutSupplier: 0, nOutPartner: 0, nOutGeneral: 0,
      inCustomer: 0, inGeneral: 0, nInCustomer: 0, nInGeneral: 0,
      supply: 0, supplyCount: 0, dupSupply: dupSupply
    };
    ops.forEach(function (o) {
      if (o.kind === 'supply') {
        if (!o.dup) { t.supply += o.amount; t.supplyCount++; }
        return;
      }
      var b = bucketOf(o);
      if (!b) return;
      t[b] += o.amount;
      var nc = 'n' + b.charAt(0).toUpperCase() + b.slice(1);
      t[nc] = (t[nc] || 0) + 1;
    });
    t.outTotal = t.outCustomer + t.outSupplier + t.outPartner + t.outGeneral;
    t.nOut = t.nOutCustomer + t.nOutSupplier + t.nOutPartner + t.nOutGeneral;
    t.inTotal = t.inCustomer + t.inGeneral;
    t.nIn = t.nInCustomer + t.nInGeneral;

    t.capital = 0; t.profitReceived = 0;
    getPartners().forEach(function (p) {
      t.capital += Number(p.capital || 0);
      (p.profits || []).forEach(function (f) { t.profitReceived += Number(f.amount || 0); });
    });

    var paidByUs = 0, owedToUs = 0;
    getCustomers().forEach(function (c) {
      var d = derive(c);
      paidByUs += d.paidByUs;
      owedToUs += d.rest;
    });
    t.paidByUs = paidByUs;
    t.owedToUs = owedToUs;
    t.profit = paidByUs - owedToUs;
    return t;
  }

  /* ---------- عرض جدول عمليات ---------- */
  function opsTable(list) {
    if (!list.length) return '';
    var rows = list.map(function (o, i) {
      var src = o.src;
      if (o.kind === 'supply' && o.partyType === 'supplier') {
        src = 'المورد: ' + (o.partyName || '—') + (o.toName ? ' ← العميل: ' + o.toName : '');
      }
      return '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(o.date ? formatDate(o.date) : '—') + '</td>' +
        '<td>' + esc(o.desc || '—') + '</td>' +
        '<td>' + esc(src) + '</td>' +
        '<td class="amount ' + (o.dir === 'in' ? 'pos' : (o.dir === 'out' ? 'neg' : '')) + '">' +
          (o.dir === 'in' ? '+ ' : (o.dir === 'out' ? '- ' : '')) + money(o.amount) + '</td>' +
        '<td>' + (o.cash ? 'نقدي' : 'غير نقدي') + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>#</th><th>التاريخ</th><th>البيان</th><th>المصدر</th><th>المبلغ</th><th>النوع</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function dBox(label, value, cls, raw) {
    return '<div class="summary__box ' + (cls || '') + '"><small>' + label + '</small><b>' +
      (raw ? value : money(value)) + '</b></div>';
  }

  /* ---------- شاشة التفاصيل ---------- */
  function renderDetails() {
    var on = isNetworkOn();
    var pill = $('#networkPill');
    if (pill) {
      pill.textContent = on ? 'الشبكة: مفعّلة' : 'الشبكة: متوقفة';
      pill.className = 'count-pill ' + (on ? 'count-pill--ok' : 'count-pill--warn');
    }
    var note = $('#detailsNote'), body = $('#detailsBody');
    if (!body) return;

    if (!on) {
      if (note) {
        note.hidden = false;
        note.innerHTML = '<b>الشبكة المربوطة متوقفة.</b><br />' +
          'فعّلها من الإعدادات ← «جعل التطبيق شبكة مربوطة» لعرض الإجماليات المرتبطة وربط البروفايلات ببعضها.' +
          '<div class="form__actions" style="margin-top:12px"><button type="button" class="btn btn--primary btn--sm" data-go="settings">فتح الإعدادات</button></div>';
      }
      body.innerHTML = '';
      return;
    }

    var t = detailsTotals();
    if (note) {
      note.hidden = false;
      note.innerHTML = '<b>قاعدة عدم التكرار:</b> كل عملية تُسجَّل مرّة واحدة وتُنسب إلى صنف واحد فقط ' +
        '(عملاء / موردون / شركاء / عام)، والتوريد <b>غير نقدي</b> فلا يدخل «المبلغ الخارج». ' +
        'بهذا يكون الإجمالي العام = مجموع الأصناف بالضبط.';
    }

    var h = '';

    /* النقد الخارجي */
    h += '<div class="panel"><h3 class="panel__title"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-exchange"/></svg> المدفوع منا — مفصّل حسب الصنف</h3>' +
      '<div class="summary summary--4">' +
        dBox('المبلغ المستثمر (رأس المال)', t.capital, 'summary__box--net') +
        dBox('المدفوع للعملاء منا نحن', t.outCustomer, 'summary__box--out') +
        dBox('المدفوع للموردين', t.outSupplier, 'summary__box--out') +
        dBox('المدفوع للشركاء (ربح + مسحوبات)', t.outPartner, 'summary__box--out') +
      '</div>' +
      '<div class="summary">' +
        dBox('الخارج العام (إيجار، رواتب…)', t.outGeneral, 'summary__box--out') +
        dBox('إجمالي المبلغ الخارج (نقدي)', t.outTotal, 'summary__box--net') +
        dBox('إجمالي المبلغ الداخل (نقدي)', t.inTotal, 'summary__box--in') +
      '</div>' +
      '<p class="panel__note">' + t.nOut + ' عملية صادرة مرّة واحدة فقط — المجموع العام = مجموع الأصناف الأربعة.</p>' +
      '</div>';

    /* غير النقدي */
    h += '<div class="panel"><h3 class="panel__title"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-truck"/></svg> التوريدات (غير نقدية) — لا تُجمع مع المبلغ الخارج</h3>' +
      '<div class="summary">' +
        dBox('إجمالي التوريدات والمرسلات', t.supply, 'summary__box--in') +
        dBox('عدد عمليات التوريد', t.supplyCount, '', true) +
        dBox('عمليات مكرّرة أُستبعدت', t.dupSupply, '', true) +
      '</div>' +
      (t.dupSupply > 0
        ? '<p class="panel__note">وجدنا ' + t.dupSupply + ' عملية وردت عند المورد وعند العميل بنفس التاريخ والمبلغ — احتُسبت مرّة واحدة فقط.</p>'
        : '<p class="panel__note">الوارد من الموردين لا يُحسب نقداً: هو التزام يظهر في البروفايلات ويُخصم من أرصدة العملاء، ولا يدخل «المبلغ الخارج» إلا عند الدفع الفعلي.</p>') +
      '</div>';

    /* الأرباح */
    h += '<div class="panel"><h3 class="panel__title"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-coins"/></svg> الأرباح</h3>' +
      '<div class="summary summary--4">' +
        dBox('المبلغ المدفوع منا للعملاء', t.paidByUs, 'summary__box--out') +
        dBox('المطلوب دفعه لنا من العملاء', t.owedToUs, 'summary__box--in') +
        dBox('إجمالي الأرباح (المدفوع منا − المطلوب لينا)', t.profit, 'summary__box--net') +
        dBox('إجمالي الأرباح المستلمة من الشركاء', t.profitReceived, 'summary__box--in') +
      '</div></div>';

    /* جدول الأصناف */
    var rows = [
      ['مدفوع للعملاء منا نحن', 'العملاء + الدواخل المرتبطة', t.nOutCustomer, t.outCustomer],
      ['مدفوع للموردين', 'الموردون + الدواخل المرتبطة', t.nOutSupplier, t.outSupplier],
      ['مدفوع للشركاء', 'أرباح مستلمة + مسحوبات', t.nOutPartner, t.outPartner],
      ['خارج عام', 'الدواخل والخوارج', t.nOutGeneral, t.outGeneral],
      ['داخل من العملاء', 'مقدم + تحصيل', t.nInCustomer, t.inCustomer],
      ['داخل عام', 'الدواخل والخوارج', t.nInGeneral, t.inGeneral],
      ['توريدات (غير نقدي)', 'الموردون + المرسل من موارد', t.supplyCount, t.supply]
    ].map(function (r) {
      return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td class="amount">' + money(r[3]) + '</td></tr>';
    }).join('');

    h += '<div class="panel"><h3 class="panel__title"><svg viewBox="0 0 24 24" class="ico"><use href="#ic-save"/></svg> تفصيل الأصناف ومصادرها</h3>' +
      '<div class="table-wrap"><table class="table"><thead><tr>' +
      '<th>الصنف</th><th>المصدر</th><th>عدد العمليات</th><th>المبلغ</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="panel__note">الصنف الأول حتى الرابع يشكّل «المبلغ الخارج»، والخامس والسادس يشكّلان «المبلغ الداخل»، والسابع خارج الحساب النقدي.</p></div>';

    body.innerHTML = h;
    initCollapsibles(body);   /* أقسام صفحة التفاصيل بتتولد بالكود — بتاخد سهمها فوراً */
  }

  /* ---------- مفتاح الشبكة في الإعدادات ---------- */
  function renderNetworkToggle() {
    var el = $('#networkToggle');
    if (!el) return;
    el.checked = isNetworkOn();
    var st = $('#networkState');
    if (st) {
      st.textContent = el.checked
        ? 'مفعّلة — العمليات تُربط وتظهر عند كل الأطراف المعنية بدون تكرار'
        : 'متوقفة — كل قسم يعمل بشكل مستقل';
    }
    el.onchange = function () {
      setNetworkOn(el.checked);
      renderNetworkToggle();
      toast(el.checked ? 'تم تفعيل الشبكة المربوطة ✓' : 'تم إيقاف الشبكة المربوطة');
    };
  }

  /* ---------- ربط بروفايل العميل ---------- */
  function renderProfileLinks() {
    var panel = $('#linkPanel'), body = $('#linkBody');
    if (!panel || !body) return;
    var c = getCustomers()[currentIdx];
    var name = c ? String(c.name || '').trim() : '';
    if (!c || !name || !isNetworkOn()) { panel.hidden = true; body.innerHTML = ''; return; }
    panel.hidden = false;

    var ops = collectOps();
    var supplies = ops.filter(function (o) {
      return o.kind === 'supply' && o.partyType === 'supplier' && o.toName === name;
    });
    var led = ops.filter(function (o) {
      return o.src === 'الدواخل والخوارج' && o.partyType === 'customer' && o.partyName === name;
    });

    var h = '<h4 class="link-sub">توريدات وردت لك من الموردين</h4>';
    h += supplies.length
      ? opsTable(supplies)
      : '<p class="panel__hint">لا توجد توريدات موردين مربوطة بهذا العميل. سجّلها من كشف حساب المورد ← حقل «ورّد إلى» واكتب اسمه.</p>';
    var stC = storeOpsFor('customer', name);
    h += '<h4 class="link-sub">حركات المخازن المرتبطة بالعميل (خوارج / مرتجع)</h4>';
    h += stC.length
      ? '<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>التاريخ</th><th>النوع</th><th>البضاعة</th><th>الكمية</th><th>الإجمالي</th><th>الشغلانة</th><th>ملاحظة</th></tr></thead><tbody>' +
        stC.map(function (o, i) {
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(formatDate(o.date)) + '</td><td><span class="tag ' +
            (o.type === 'out' ? 'tag--out' : 'tag--in') + '">' +
            (o.type === 'in' ? 'دواخل' : (o.type === 'out' ? 'خوارج' : 'مرتجع')) + '</span></td>' +
            '<td>' + esc(o.item) + '</td><td>' + esc(o.qty) + '</td>' +
            '<td class="amount ' + (o.type === 'out' ? 'neg' : 'pos') + '">' + (o.type === 'out' ? '- ' : '+ ') + money(o.total) + '</td>' +
            '<td>' + esc(o.work || '—') + '</td><td>' + esc(o.note || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<p class="panel__hint">لا توجد حركات مخازن لهذا العميل. أي «خوارج» أو «مرتجع» في قسم المخازن باسمه هتظهر هنا.</p>';
    h += '<h4 class="link-sub">حركة الدواخل والخوارج المرتبطة</h4>';
    h += led.length
      ? opsTable(led)
      : '<p class="panel__hint">لا توجد حركات مرتبطة. اختر «الطرف = عميل» واكتب اسمه من قسم الدواخل والخوارج.</p>';
    body.innerHTML = h;
  }

  /* ---------- بروفايل الشريك ---------- */
  var currentPartnerIdx = -1;

  function renderPartnerProfile() {
    var p = getPartners()[currentPartnerIdx];
    if (!p) { showView('partners'); return; }
    var d = derivePartner(p);
    var profits = p.profits || [];
    var profitSum = 0;
    profits.forEach(function (f) { profitSum += Number(f.amount || 0); });

    var title = $('#pfpTitle'); if (title) title.textContent = p.name || 'شريك';
    var sub = $('#pfpSub'); if (sub) sub.textContent = (p.role || 'شريك') + (p.note ? ' • ' + p.note : '');
    var role = $('#pfpRole');
    if (role) role.textContent = (p.share != null && p.share !== '') ? ('الحصة ' + money(p.share) + '%') : 'بدون نسبة محددة';

    var sum = $('#pfpSummary');
    if (sum) {
      sum.innerHTML =
        '<div class="summary-top">' +
          '<div><h3>ملخص حساب الشريك</h3><p>' + esc(p.name || '') + ' — ' + profits.length + ' عملية ربح مسجّلة</p></div>' +
          '<div class="stat"><b>' + money(profitSum) + '</b><small>إجمالي أرباحه المستلمة</small></div>' +
        '</div>' +
        '<div class="summary summary--4">' +
          '<div class="summary__box summary__box--net"><small>رأس المال (المستثمر)</small><b>' + money(d.capital) + '</b></div>' +
          '<div class="summary__box summary__box--in"><small>إجمالي الأرباح المضافة</small><b>' + money(profitSum) + '</b></div>' +
          '<div class="summary__box summary__box--out"><small>المسحوبات — يدوي ' + money(d.withdrawals) + ' (وهنا مضاف: من الدواخل ' + money(d.ledOut) + ')</small><b>' + money(d.withdrawals + d.ledOut) + '</b></div>' +
          '<div class="summary__box summary__box--net"><small>الصافي المستحق (بالحصة)</small><b>' + money(d.net) + '</b></div>' +
        '</div>';
    }

    var rows = '';
    profits.forEach(function (f, i) {
      rows += '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td>' + esc(formatDate(f.date)) + '</td>' +
        '<td class="amount pos">' + money(f.amount) + '</td>' +
        '<td>' + (f.note ? esc(f.note) : '—') + '</td>' +
        '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-profit="' + i + '">حذف</button></td>' +
        '</tr>';
    });
    if (!rows) {
      rows = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:24px">لا توجد أرباح مسجّلة لهذا الشريك بعد — أضف أول ربح من النموذج أعلاه.</td></tr>';
    }
    var tb = $('#pfpTable tbody'); if (tb) tb.innerHTML = rows;

    var links = $('#pfpLinks');
    if (links) {
      var nmP = String(p.name || '').trim();
      var pLed = partyLedger('partner', p.name);
      var stOps = storeOpsFor('partner', nmP);
      var rowsP = pLed.list.map(function (t, i) {
        var out = t.type === 'out';
        return '<tr><td>' + (i + 1) + '</td><td>' + esc(formatDate(t.date)) + '</td><td>' + esc(t.desc || '—') +
          '</td><td><span class="tag ' + (out ? 'tag--out' : 'tag--in') + '">' +
          (out ? 'خرج (سحب)' : 'دخل (عطى/أودع)') + '</span></td>' +
          '<td class="amount ' + (out ? 'neg' : 'pos') + '">' + (out ? '- ' : '+ ') + money(t.amount) + '</td>' +
          '<td class="cell-note">' + esc(t.note || '') + '</td></tr>';
      });
      stOps.forEach(function (o, i) {
        var out = o.type === 'out';
        var lbl = o.type === 'in' ? 'دواخل' : (o.type === 'out' ? 'خوارج' : 'مرتجع');
        rowsP.push('<tr><td>' + (i + 1) + '</td><td>' + esc(formatDate(o.date)) + '</td><td>' +
          esc('مخازن: ' + (o.item || '—') + ' — كمية ' + o.qty + (o.work ? ' — شغلانة: ' + o.work : '')) +
          '</td><td><span class="tag ' + (out ? 'tag--out' : 'tag--in') + '">' + lbl + '</span></td>' +
          '<td class="amount ' + (out ? 'neg' : 'pos') + '">' + (out ? '- ' : '+ ') + money(o.total) + '</td>' +
          '<td class="cell-note">' + esc(o.note || '') + '</td></tr>');
      });
      var opsP = collectOps().filter(function (o) {
        return o.partyType === 'partner' && o.partyName === nmP && o.src !== 'الدواخل والخوارج';
      });
      links.innerHTML =
        '<p class="panel__note">حركات «الدواخل والخوارج» المرتبطة بهذا الشريك: داخل ' + money(pLed.in) +
        ' — خارج ' + money(pLed.out) + ' — تُحسب مباشرة في ملفه أعلاه (المسحوبات والصافي) بدون تكرار.</p>' +
        '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th style="width:52px">#</th><th>التاريخ</th><th>البيان</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th></tr></thead><tbody>' +
        (rowsP.length ? rowsP.join('') : '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:22px">لا توجد حركات مرتبطة بعد — اختره «الطرف» في الدواخل والخوارج أو في المخازن وهتظهر هنا وبتُحسب.</td></tr>') +
        '</tbody></table></div>' +
        (opsP.length ? '<p class="panel__hint">عمليات أخرى مرتبطة به:</p>' + opsTable(opsP) : '');
    }

    var f = $('#pfpForm');
    if (f) {
      f.elements.date.value = todayISO();
      f.elements.amount.value = '';
      f.elements.note.value = '';
      var er = $('#pfpError'); if (er) er.hidden = true;
    }
  }

  function partnerProfileReport(p) {
    var d = derivePartner(p);
    var profits = p.profits || [];
    var profitSum = 0;
    profits.forEach(function (f) { profitSum += Number(f.amount || 0); });
    var base = [
      ['اسم الشريك', p.name || ''],
      ['الصفة', p.role || ''],
      ['الحصة %', d.share],
      ['رأس المال (المستثمر)', d.capital],
      ['نصيبه من أرباح السنة', d.cut],
      ['المسحوبات — يدوي', d.withdrawals],
      ['المسحوبات من الدواخل والخوارج', d.ledOut],
      ['ما قدمه للشركة (دواخل)', d.ledIn],
      ['الصافي المستحق', d.net],
      ['أرباح مسجّلة يدوياً', profitSum],
      ['ملاحظات', p.note || '']
    ];
    base.push(['', '']);
    base.push(['سجل الأرباح (التاريخ — المبلغ)', '']);
    profits.forEach(function (f) { base.push([formatDate(f.date), Number(f.amount || 0)]); });
    return {
      title: 'بروفايل شريك: ' + (p.name || ''),
      subtitle: (p.role || 'شريك') + ' — صافي أرباح السنة ' + money(getPartnerProfit()),
      columns: ['البند', 'القيمة'],
      moneyCols: [1],
      totalRow: false,
      rows: base,
      summary: [
        { label: 'رأس المال', value: money(d.capital) },
        { label: 'الحصة', value: money(d.share) + '%' },
        { label: 'المسحوبات', value: money(d.withdrawals) },
        { label: 'الصافي المستحق', value: money(d.net) }
      ]
    };
  }

  function partnerProfileSheets(p) {
    var d = derivePartner(p);
    var profits = p.profits || [];
    var profitSum = 0;
    profits.forEach(function (f) { profitSum += Number(f.amount || 0); });
    var info = [
      ['البيان', 'القيمة'],
      ['اسم الشريك', p.name || ''],
      ['الصفة', p.role || ''],
      ['الحصة %', d.share],
      ['ملاحظات', p.note || '']
    ];
    var moneyRows = [
      ['البند', 'المبلغ'],
      ['رأس المال (المستثمر)', d.capital],
      ['صافي أرباح السنة (الشركة)', getPartnerProfit()],
      ['نصيبه من الأرباح', d.cut],
      ['أرباح مسجّلة يدوياً', profitSum],
      ['المسحوبات — يدوي', d.withdrawals],
      ['المسحوبات من الدواخل والخوارج', d.ledOut],
      ['ما قدمه للشركة (دواخل)', d.ledIn],
      ['الصافي المستحق', d.net]
    ];
    var prof = [['التاريخ', 'الربح', 'ملاحظة']];
    profits.forEach(function (f) {
      prof.push([formatDate(f.date), Number(f.amount || 0), f.note || '']);
    });
    return [
      { name: 'البيانات', title: 'بيانات الشريك', subtitle: p.name || '', rows: info, widths: [34, 46] },
      { name: 'الملخص المالي', title: 'الملخص المالي', subtitle: p.name || '', rows: moneyRows, widths: [44, 24], moneyCols: [1], totalRow: false },
      { name: 'الأرباح', title: 'سجل الأرباح', subtitle: p.name || '', rows: prof, widths: [22, 22, 40], moneyCols: [1], totalRow: false }
    ];
  }

  var pfpExcelBtn = $('#pfpExcelBtn');
  if (pfpExcelBtn) pfpExcelBtn.addEventListener('click', function () {
    var p = getPartners()[currentPartnerIdx];
    if (!p) { toast('الشريك غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    try {
      var bytes = ExportKit.buildXlsx(partnerProfileSheets(p));
      openExportModal('partner-' + safeFileName(p.name) + '-' + exportStamp() + '.xlsx', MIME_XLSX, bytes);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var pfpPdfBtn = $('#pfpPdfBtn');
  if (pfpPdfBtn) pfpPdfBtn.addEventListener('click', function () {
    var p = getPartners()[currentPartnerIdx];
    if (!p) { toast('الشريك غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    if (!ExportKit.hasCanvas()) { toast('تصدير PDF يحتاج متصفحاً حقيقياً', true); return; }
    try {
      var pdf = sheetsToPdf(partnerProfileSheets(p));
      if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
      openExportModal('partner-' + safeFileName(p.name) + '-' + exportStamp() + '.pdf', MIME_PDF, pdf);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var pfpEditBtn = $('#pfpEditBtn');
  if (pfpEditBtn) pfpEditBtn.addEventListener('click', function () {
    var p = getPartners()[currentPartnerIdx];
    if (!p) return;
    openConfirm({
      title: 'تعديل بيانات الشريك',
      message: 'هل أنت متأكد من أنك تريد تعديل بيانات الشريك «' + (p.name || '') + '»؟',
      yes: 'نعم، تعديل', no: 'تراجع',
      onYes: function () {
        startEditPartner(currentPartnerIdx);
        showView('partners');
      }
    });
  });

  var pfpDeleteBtn = $('#pfpDeleteBtn');
  if (pfpDeleteBtn) pfpDeleteBtn.addEventListener('click', function () {
    var p = getPartners()[currentPartnerIdx];
    if (!p) return;
    openConfirm({
      title: 'حذف الشريك',
      message: 'هل تريد حذف الشريك «' + (p.name || '') + '»؟ الحذف نهائي — سيُطلب كلمة المرور.',
      yes: 'نعم، حذف نهائي', no: 'تراجع', password: true,
      onYes: function () {
        var list = getPartners();
        var target = list[currentPartnerIdx];
        if (!target) { toast('الشريك غير موجود', true); return; }
        var name = target.name || '';
        list.splice(currentPartnerIdx, 1);
        savePartners(list);
        renderPartners();
        showView('partners');
        toast('تم حذف الشريك «' + name + '»');
      }
    });
  });

  var pfpForm = $('#pfpForm');
  if (pfpForm) {
    pfpForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#pfpError');
      var fail = function (m) { if (err) { err.textContent = m; err.hidden = false; } };
      var date = pfpForm.elements.date.value;
      var amt = parseFloat(pfpForm.elements.amount.value);
      var note = String(pfpForm.elements.note.value || '').trim();
      if (!date) return fail('الرجاء إدخال التاريخ');
      if (!(amt > 0)) return fail('أدخل مبلغاً صحيحاً أكبر من صفر');
      if (err) err.hidden = true;

      var list = getPartners();
      var p = list[currentPartnerIdx];
      if (!p) return;
      if (!p.profits) p.profits = [];
      p.profits.push({ date: date, amount: amt, note: note });
      p.profits.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      savePartners(list);
      renderPartnerProfile();
      toast('تمت إضافة ربح ' + money(amt) + ' للشريك «' + (p.name || '') + '» ✓');
    });
    pfpForm.addEventListener('input', function () {
      var er = $('#pfpError'); if (er) er.hidden = true;
    });
  }

  /* فتح البروفايل وحذف الأرباح */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var dp = t.closest('[data-del-profit]');
    if (dp) {
      var i = Number(dp.getAttribute('data-del-profit'));
      var list = getPartners();
      var p = list[currentPartnerIdx];
      if (!p || !p.profits || !p.profits[i]) return;
      p.profits.splice(i, 1);
      savePartners(list);
      renderPartnerProfile();
      toast('تم حذف عملية الربح');
      return;
    }

    var bp = t.closest('[data-partner-profile]');
    if (bp) {
      currentPartnerIdx = Number(bp.getAttribute('data-partner-profile'));
      navigate('partner-profile');
    }
  });

  /* ---------- بروفايل عضو الجمعية ---------- */
  var currentMemberIdx = -1;

  function memberProfileReport(m) {
    var a = assocByName(m.assoc);
    var d = deriveMember(m);
    var order = memberOrderByIdx(currentMemberIdx);
    var turn = memberTurnMonth(currentMemberIdx);
    var pot = a ? assocPot(a) : 0;
    var M = a ? assocMonths(a) : 0;
    var base = [
        ['اسم العضو', m.name || ''],
        ['الجمعية', m.assoc || ''],
        ['نوع الاشتراك', m.type || ''],
        ['رقم الدور', order + 1],
        ['موعد قبضه', turn ? monthLabel(turn) : '—'],
        ['قيمة السهم (يدفع كل شهر)', d.fee],
        ['الحصيلة اللي هيقبضها', pot],
        ['إجمالي اللي يدفعه في الدورة', d.fee * M],
        ['مدّة الدورة', a ? cycleText(a) : '—'],
        ['يوم القبض', a ? 'يوم ' + assocPayoutDay(a) + ' من كل شهر' : '—'],
        ['المدفوع', d.paid],
        ['المتبقي', d.rest],
        ['الحالة', d.status],
        ['ملاحظات', m.note || '']
    ];
    base.push(['', '']);
    base.push(['سجل الدفعات (الشهر — المبلغ — التاريخ)', '']);
    (m.payments || []).forEach(function (p) {
      base.push([monthLabel(p.month), Number(p.amount || 0)]);
    });
    return {
      title: 'بروفايل عضو الجمعية: ' + (m.name || ''),
      subtitle: (m.assoc || '') + ' — دوره رقم ' + (order + 1),
      columns: ['البند', 'القيمة'],
      moneyCols: [1],
      totalRow: false,
      rows: base,
      summary: [
        { label: 'قيمة السهم', value: money(d.fee) },
        { label: 'الحصيلة اللي يقبضها', value: money(pot) },
        { label: 'المدفوع', value: money(d.paid) },
        { label: 'المتبقي', value: money(d.rest) }
      ]
    };
  }

  function memberProfileSheets(m) {
    var a = assocByName(m.assoc);
    var d = deriveMember(m);
    var order = memberOrderByIdx(currentMemberIdx);
    var turn = memberTurnMonth(currentMemberIdx);
    var pot = a ? assocPot(a) : 0;
    var M = a ? assocMonths(a) : 0;
    var info = [
      ['البيان', 'القيمة'],
      ['اسم العضو', m.name || ''],
      ['الجمعية', m.assoc || ''],
      ['نوع الاشتراك', m.type || ''],
      ['رقم الدور', order + 1],
      ['موعد قبضه', turn ? monthLabel(turn) : '—'],
      ['يوم القبض', a ? 'يوم ' + assocPayoutDay(a) + ' من كل شهر' : '—'],
      ['أول شهر في الدورة', a ? monthLabel(assocStart(a)) : '—'],
      ['مدّة الدورة', a ? cycleText(a) : '—'],
      ['ملاحظات', m.note || '']
    ];
    var moneyRows = [
      ['البند', 'المبلغ'],
      ['قيمة السهم (يدفع كل شهر)', d.fee],
      ['الحصيلة الشهرية للجمعية (هيقبضها)', pot],
      ['إجمالي اللي يدفعه في الدورة', d.fee * M],
      ['المدفوع', d.paid],
      ['المتبقي', d.rest]
    ];
    var pays = [['الشهر', 'المبلغ', 'التاريخ', 'ملاحظة']];
    (m.payments || []).forEach(function (p) {
      pays.push([monthLabel(p.month), Number(p.amount || 0), formatDate(p.date), p.note || '']);
    });
    var sched = [['#', 'الشهر', 'القبّاض', 'المطلوب', 'المدفوع', 'المتبقي', 'الحالة']];
    if (a) {
      for (var k = 0; k < M; k++) {
        var key = shiftMonth(assocStart(a), k);
        var col = collectorAt(a, k);
        var paid = paidInMonth(m, key);
        sched.push([k + 1, monthLabel(key), col ? (col.name || '—') : '—',
          d.fee, paid, Math.max(d.fee - paid, 0), statusInMonth(m, key, d.fee)]);
      }
    }
    return [
      { name: 'البيانات', title: 'بيانات العضو', subtitle: m.name || '', rows: info, widths: [38, 46] },
      { name: 'الملخص المالي', title: 'الملخص المالي', subtitle: m.name || '', rows: moneyRows, widths: [44, 24], moneyCols: [1], totalRow: false },
      { name: 'الدفعات', title: 'سجل الدفعات', subtitle: m.name || '', rows: pays, widths: [22, 18, 20, 34], moneyCols: [1], totalRow: false },
      { name: 'جدول الأقساط', title: 'جدول الأقساط شهراً بشهر', subtitle: m.name || '', rows: sched, widths: [8, 20, 26, 16, 16, 16, 14], moneyCols: [3, 4, 5], totalRow: false }
    ];
  }

  function renderMemberProfile() {
    var list = getMembers();
    var m = list[currentMemberIdx];
    if (!m) { showView('associations'); return; }
    var a = assocByName(m.assoc);
    var d = deriveMember(m);
    var order = memberOrderByIdx(currentMemberIdx);
    var turn = memberTurnMonth(currentMemberIdx);
    var pot = a ? assocPot(a) : 0;
    var M = a ? assocMonths(a) : 0;

    var t = $('#mfpTitle'); if (t) t.textContent = m.name || 'عضو';
    var s = $('#mfpSub'); if (s) s.textContent = (m.assoc || '—') + (m.note ? ' • ' + m.note : '');
    var st = $('#mfpStatus'); if (st) st.textContent = d.status;

    var sum = $('#mfpSummary');
    if (sum) {
      sum.innerHTML =
        '<div class="summary-top">' +
          '<div><h3>ملخص حساب العضو</h3><p>' + esc(m.name || '') + ' — دوره رقم ' + (order + 1) +
          (turn ? ' • يقبض في ' + monthLabel(turn) : '') + '</p></div>' +
          '<div class="stat"><b>' + money(pot) + '</b><small>الحصيلة اللي هيقبضها</small></div>' +
        '</div>' +
        '<div class="summary summary--4">' +
          '<div class="summary__box summary__box--net"><small>قيمة السهم (يدفع كل شهر)</small><b>' + money(d.fee) + '</b></div>' +
          '<div class="summary__box summary__box--in"><small>الحصيلة اللي هيقبضها</small><b>' + money(pot) + '</b></div>' +
          '<div class="summary__box summary__box--net"><small>إجمالي اللي يدفعه في الدورة</small><b>' + money(d.fee * M) + '</b></div>' +
          '<div class="summary__box summary__box--net"><small>مدّة الدورة</small><b>' + (a ? cycleText(a) : '—') + '</b></div>' +
        '</div>' +
        '<div class="summary summary--4">' +
          '<div class="summary__box summary__box--in"><small>المدفوع</small><b>' + money(d.paid) + '</b></div>' +
          '<div class="summary__box summary__box--out"><small>المتبقي</small><b>' + money(d.rest) + '</b></div>' +
          '<div class="summary__box summary__box--net"><small>الحالة</small><b>' + d.status + '</b></div>' +
          '<div class="summary__box summary__box--net"><small>يوم القبض</small><b>' + (a ? 'يوم ' + assocPayoutDay(a) : '—') + '</b></div>' +
        '</div>';
    }

    var hint = $('#mfpCycleHint');
    if (hint) {
      hint.innerHTML = a
        ? 'العضو بيدفع <b>' + money(d.fee) + '</b> كل شهر على <b>' + cycleText(a) +
          '</b> — والجمعية بتقبض في <b>يوم ' + assocPayoutDay(a) + '</b> من كل شهر — أول شهر <b>' +
          monthLabel(assocStart(a)) + '</b> — صاحب دور الشهر الحالي <b>' +
          esc((function () { var c = collectorForMonth(a, currentMonthKey()); return c ? (c.name || '—') : '—'; })()) + '</b>.'
        : 'هذا العضو غير مرتبط بجمعية — أضفه من نموذج الأعضاء داخل الجمعية.';
    }

    var tb = $('#mfpTable tbody');
    if (tb) {
      var rows = '';
      for (var k = 0; k < M; k++) {
        var key = shiftMonth(assocStart(a), k);
        var col = collectorAt(a, k);
        var paid = paidInMonth(m, key);
        var ms = statusInMonth(m, key, d.fee);
        rows += '<tr' + (key === turn ? ' style="background:rgba(79,70,255,.10)"' : '') + '>' +
          '<td>' + (k + 1) + '</td>' +
          '<td>' + monthLabel(key) + (key === currentMonthKey() ? ' <span class="tag tag--warn">الحالي</span>' : '') + '</td>' +
          '<td>' + esc(col ? (col.name || '—') : '—') + '</td>' +
          '<td class="amount">' + money(d.fee) + '</td>' +
          '<td class="amount pos">' + money(paid) + '</td>' +
          '<td class="amount ' + (d.fee - paid > 0 ? 'neg' : 'pos') + '">' + money(Math.max(d.fee - paid, 0)) + '</td>' +
          '<td><span class="tag ' + assocStatusClass(ms) + '">' + ms + '</span></td>' +
          '</tr>';
      }
      tb.innerHTML = rows || '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px">لا توجد جمعية مرتبطة بهذا العضو</td></tr>';
    }

    var links = $('#mfpLinks');
    if (links) {
      var pays = (m.payments || []).slice().sort(function (x, y) {
        return String(y.month || '').localeCompare(String(x.month || ''));
      });
      var pRows = pays.map(function (p, i) {
        return '<tr><td>' + (i + 1) + '</td><td>' + monthLabel(p.month) + '</td>' +
          '<td class="amount pos">' + money(p.amount) + '</td>' +
          '<td>' + esc(formatDate(p.date)) + '</td>' +
          '<td>' + (p.note ? esc(p.note) : '—') + '</td>' +
          '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-mpay="' + i + '">حذف</button></td></tr>';
      }).join('');
      links.innerHTML = '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th>#</th><th>الشهر</th><th>المبلغ</th><th>التاريخ</th><th>ملاحظة</th><th style="width:70px"><span class="sr-only">حذف</span></th>' +
        '</tr></thead><tbody>' + (pRows ||
        '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:24px">لا توجد دفعات مسجّلة بعد</td></tr>') +
        '</tbody></table></div>' +
        '<p class="panel__note">إجمالي المدفوع <b>' + money(d.paid) + '</b> — المتبقي <b>' + money(d.rest) + '</b>.</p>';
      /* ربط صفوف الجدول بالدفعات الأصلية (الترتيب مقلوب) */
      var order2 = pays.map(function (p) { return (m.payments || []).indexOf(p); });
      var delBtns = links.querySelectorAll('[data-del-mpay]');
      for (var q = 0; q < delBtns.length; q++) {
        delBtns[q].setAttribute('data-del-mpay', String(order2[q]));
      }
    }

    var pf = $('#mfpPayForm');
    if (pf) {
      var sel = $('#mfpMonth');
      if (sel) {
        var opts = '';
        for (var z = 0; z < M; z++) {
          var mk = shiftMonth(assocStart(a), z);
          opts += '<option value="' + mk + '">' + monthLabel(mk) + '</option>';
        }
        sel.innerHTML = opts || '<option value="' + currentMonthKey() + '">' + monthLabel(currentMonthKey()) + '</option>';
        if (turn && M) sel.value = turn;
        else if (currentMonthKey()) sel.value = currentMonthKey();
      }
      pf.elements.amount.value = '';
      var pd = $('#mfpPayDate');
      if (pd) pd.value = todayISO();
      var er = $('#mfpError'); if (er) er.hidden = true;
    }
  }

  var mfpPayForm = $('#mfpPayForm');
  if (mfpPayForm) {
    mfpPayForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#mfpError');
      var fail = function (msg) { if (err) { err.textContent = msg; err.hidden = false; } };
      var f = mfpPayForm.elements;
      var month = f.month.value;
      var amt = parseFloat(f.amount.value);
      var date = f.date.value || todayISO();
      if (!monthKeyParts(month)) return fail('اختر الشهر أولاً');
      if (!(amt > 0)) return fail('أدخل مبلغاً صحيحاً أكبر من صفر');
      if (err) err.hidden = true;

      var list = getMembers();
      var m = list[currentMemberIdx];
      if (!m) return;
      if (!Array.isArray(m.payments)) m.payments = [];
      m.payments.push({ month: month, amount: amt, date: date, note: '' });
      m.paid = Math.round(m.payments.reduce(function (s, p) { return s + Number(p.amount || 0); }, 0) * 100) / 100;
      saveMembers(list);
      renderMemberProfile();
      renderAssociations();
      toast('تم تسجيل دفعة ' + money(amt) + ' لشهر ' + monthLabel(month) + ' ✓');
    });
    mfpPayForm.addEventListener('input', function () {
      var er = $('#mfpError'); if (er) er.hidden = true;
    });
  }

  var mfpExcelBtn = $('#mfpExcelBtn');
  if (mfpExcelBtn) mfpExcelBtn.addEventListener('click', function () {
    var m = getMembers()[currentMemberIdx];
    if (!m) { toast('العضو غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    try {
      var bytes = ExportKit.buildXlsx(memberProfileSheets(m));
      openExportModal('member-' + safeFileName(m.name) + '-' + exportStamp() + '.xlsx', MIME_XLSX, bytes);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var mfpPdfBtn = $('#mfpPdfBtn');
  if (mfpPdfBtn) mfpPdfBtn.addEventListener('click', function () {
    var m = getMembers()[currentMemberIdx];
    if (!m) { toast('العضو غير موجود', true); return; }
    if (typeof ExportKit === 'undefined') { toast('محرك التصدير غير محمّل', true); return; }
    if (!ExportKit.hasCanvas()) { toast('تصدير PDF يحتاج متصفحاً حقيقياً', true); return; }
    try {
      var pdf = sheetsToPdf(memberProfileSheets(m));
      if (!pdf) { toast('تعذّر إنشاء ملف PDF', true); return; }
      openExportModal('member-' + safeFileName(m.name) + '-' + exportStamp() + '.pdf', MIME_PDF, pdf);
    } catch (e) { toast('خطأ في التصدير: ' + (e && e.message ? e.message : e), true); }
  });

  var mfpEditBtn = $('#mfpEditBtn');
  if (mfpEditBtn) mfpEditBtn.addEventListener('click', function () {
    var m = getMembers()[currentMemberIdx];
    if (!m) return;
    openConfirm({
      title: 'تعديل بيانات العضو',
      message: 'هل أنت متأكد من أنك تريد تعديل بيانات العضو «' + (m.name || '') + '»؟',
      yes: 'نعم، تعديل', no: 'تراجع',
      onYes: function () {
        startEditMember(currentMemberIdx);
        showView('associations');
      }
    });
  });

  var mfpDeleteBtn = $('#mfpDeleteBtn');
  if (mfpDeleteBtn) mfpDeleteBtn.addEventListener('click', function () {
    var m = getMembers()[currentMemberIdx];
    if (!m) return;
    openConfirm({
      title: 'حذف العضو',
      message: 'هل تريد حذف العضو «' + (m.name || '') + '» من الجمعية؟ الحذف نهائي — سيُطلب كلمة المرور.',
      yes: 'نعم، حذف نهائي', no: 'تراجع', password: true,
      onYes: function () {
        var list = getMembers();
        var target = list[currentMemberIdx];
        if (!target) { toast('العضو غير موجود', true); return; }
        var name = target.name || '';
        list.splice(currentMemberIdx, 1);
        saveMembers(list);
        renderAssociations();
        showView('associations');
        toast('تم حذف العضو «' + name + '»');
      }
    });
  });

  /* فتح بروفايل العضو + حذف دفعة */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var bp = t.closest('[data-member-profile]');
    if (bp) {
      currentMemberIdx = Number(bp.getAttribute('data-member-profile'));
      navigate('member-profile');
      return;
    }

    var dp = t.closest('[data-del-mpay]');
    if (dp) {
      var i = Number(dp.getAttribute('data-del-mpay'));
      var list = getMembers();
      var m = list[currentMemberIdx];
      if (!m || !m.payments || !m.payments[i]) return;
      var amt = Number(m.payments[i].amount || 0);
      m.payments.splice(i, 1);
      m.paid = Math.round(m.payments.reduce(function (s, p) { return s + Number(p.amount || 0); }, 0) * 100) / 100;
      saveMembers(list);
      renderMemberProfile();
      renderAssociations();
      toast('تم حذف دفعة بقيمة ' + money(amt) + ' — المدفوع الحالي ' + money(m.paid));
    }
  });


  /* ============================================================
     العمليات — سجل كل تغيير في البيانات + تراجع عن أي عملية
     بيراقب كل كتابة في localStorage لأقسام البيانات المعروفة،
     وينشئ سجلاً بالعملية والوقت والوصف + قيمة قبل/بعد للتراجع.
     ============================================================ */
  var KEY_OPS = 'app_operations';
  var OPS_MAX = 100;              /* أقصى عدد عمليات نحتفظ بها */
  var OPS_UNDO_MAX = 5;           /* آخر كام عملية نحتفظ بقيمهم الكاملة */
  var OPS_MAX_BYTES = 200000;     /* أقصى حجم لقيمة تُحفظ للتراجع */
  var opHooked = false;
  var opBusy = false;
  var rawSetItem = null;

  function opsWatched(key) {
    if (!key || key === KEY_OPS) return false;
    if (key === 'app_sync_backup' || key.indexOf('app_sync_') === 0) return false;
    if (typeof SYNC_LABELS === 'object' && SYNC_LABELS[key]) return true;
    return key === 'app_password';
  }

  function getOps() {
    try {
      var raw = localStorage.getItem(KEY_OPS);
      if (raw) {
        var v = JSON.parse(raw);
        if (Array.isArray(v)) return v;
      }
    } catch (e) {}
    return [];
  }

  function saveOps(list) {
    try { localStorage.setItem(KEY_OPS, JSON.stringify(list)); return true; }
    catch (e) {
      /* لو الحجم زاد عن حد التخزين: نشيل قيم التراجع من الأقدم ونحاول تاني */
      try {
        var slim = list.map(function (o, i) {
          if (i < OPS_UNDO_MAX && o.undoable) return o;
          var c = {};
          for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; }
          c.undoable = false; c.before = null; c.after = null;
          return c;
        });
        localStorage.setItem(KEY_OPS, JSON.stringify(slim));
        return true;
      } catch (e2) { return false; }
    }
  }

  function tryParse(raw) { try { return JSON.parse(raw); } catch (e) { return null; } }

  function opNameOf(v) {
    if (v && typeof v === 'object') return String(v.name || v.desc || v.title || v.label || '');
    return '';
  }

  function formatOpsTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function opSummary(key, oldRaw, newRaw) {
    if (key === 'app_password') return 'تغيير كلمة المرور';
    var label = (typeof SYNC_LABELS === 'object' && SYNC_LABELS[key]) ? SYNC_LABELS[key] : 'الإعدادات';
    var a = tryParse(oldRaw), b = tryParse(newRaw);
    if (oldRaw === null && Array.isArray(b)) return label + ' — أول تسجيل (' + b.length + ' سجل)';
    if (newRaw === null && Array.isArray(a)) return label + ' — مسح القسم';
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length === b.length) {
        var same = true;
        for (var i = 0; i < a.length; i++) {
          if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { same = false; break; }
        }
        if (same) return label + ' — بلا تغيير';
        var changed = 0;
        for (var j = 0; j < Math.min(a.length, b.length); j++) {
          if (JSON.stringify(a[j]) !== JSON.stringify(b[j])) changed++;
        }
        return label + ' — تعديل بيانات' + (changed ? ' (' + changed + ' سجل)' : '');
      }
      var head = label + ': ' + a.length + ' ← ' + b.length;
      var added = b.filter(function (x) {
        return !a.some(function (y) { return JSON.stringify(y) === JSON.stringify(x); });
      });
      var removed = a.filter(function (x) {
        return !b.some(function (y) { return JSON.stringify(y) === JSON.stringify(x); });
      });
      var det = [];
      added.slice(0, 2).forEach(function (x) { det.push('+ ' + (opNameOf(x) || 'سجل')); });
      removed.slice(0, 2).forEach(function (x) { det.push('− ' + (opNameOf(x) || 'سجل')); });
      return head + (det.length ? ' — ' + det.join('، ') : '');
    }
    if (key === 'app_partner_profit') {
      return 'صافي أرباح السنة: ' + (oldRaw || '—') + ' ← ' + (newRaw || '—');
    }
    if (Array.isArray(b) && a === null) return label + ' — استعادة/إصلاح من نسخة احتياطية';
    if (a !== null && b !== null && typeof a === 'object') return label + ' — تعديل البيانات';
    return label + ' — تغيير الإعداد';
  }

  function pushOp(key, oldRaw, newRaw) {
    var entry = {
      id: 'op_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      at: new Date().toISOString(),
      key: key,
      label: (typeof SYNC_LABELS === 'object' && SYNC_LABELS[key]) ? SYNC_LABELS[key] : 'الإعدادات',
      desc: opSummary(key, oldRaw, newRaw),
      undoable: false,
      before: null,
      after: null
    };
    if (key !== 'app_password' &&
        typeof oldRaw === 'string' && typeof newRaw === 'string' &&
        oldRaw.length <= OPS_MAX_BYTES && newRaw.length <= OPS_MAX_BYTES) {
      entry.undoable = true;
      entry.before = oldRaw;
      entry.after = newRaw;
    }
    var list = getOps();
    list.unshift(entry);
    for (var i = OPS_UNDO_MAX; i < list.length; i++) {
      if (list[i].undoable) { list[i].undoable = false; list[i].before = null; list[i].after = null; }
    }
    if (list.length > OPS_MAX) list.length = OPS_MAX;
    saveOps(list);
    return entry;
  }

  function installOpsHook() {
    if (opHooked) return false;
    var proto = null;
    try { proto = window.Storage && window.Storage.prototype; } catch (e) {}
    if (!proto || typeof proto.setItem !== 'function') return false;
    var orig = proto.setItem;
    try {
      proto.setItem = function (k, v) {
        var isLS = false;
        try { isLS = (this === window.localStorage); } catch (e) {}
        var before = null;
        if (isLS) { try { before = this.getItem(k); } catch (e) {} }
        orig.call(this, k, v);
        if (!isLS || opBusy || !opsWatched(k)) return;
        var after = String(v);
        if (before === after) return;
        try { pushOp(k, before, after); } catch (e) {}
      };
      rawSetItem = function (k, v) { orig.call(window.localStorage, k, v); };
      opHooked = true;
      return true;
    } catch (e) { return false; }
  }

  function undoOpById(id) {
    var list = getOps(), op = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { op = list[i]; break; }
    if (!op) { toast('العملية غير موجودة', true); return false; }
    if (!op.undoable || op.before === null || op.before === undefined) {
      toast('هذه العملية خارج حد التراجع — استخدم «تراجع عن آخر استبدال» من المزامنة', true);
      return false;
    }
    var current = readRawKey(op.key);
    try { backupLocal('قبل تراجع عن عملية'); } catch (e) {}
    opBusy = true;
    try { rawSetItem(op.key, op.before); }
    finally { opBusy = false; }
    if (current !== null && current !== op.before) pushOp(op.key, current, op.before);
    refreshAllViews();
    toast('تم التراجع ✓ — ' + (op.desc || 'عملية'));
    return true;
  }

  function undoLastOp() {
    var list = getOps();
    for (var i = 0; i < list.length; i++) {
      if (list[i].undoable) return undoOpById(list[i].id);
    }
    toast('مفيش عملية قابلة للتراجع حالياً', true);
    return false;
  }

  function refreshAllViews() {
    try {
      renderHomeStats();
      if (typeof renderCustomers === 'function') renderCustomers($('#customerSearch') ? $('#customerSearch').value : '');
      if (typeof renderSuppliers === 'function') renderSuppliers($('#supplierSearch') ? $('#supplierSearch').value : '');
      /* الموظفون بيتعرضوا من employees.js — لازم يتحدّثوا بعد أي استيراد */
      try { if (window.EmployeesUI && window.EmployeesUI.render) window.EmployeesUI.render(); } catch (eEmp) {}
      renderLedger(); renderLedgerSummary();
      renderPartners(); renderAssociations();
      renderCollection(colFilter()); renderCollectionSummary();
      if (typeof renderDetails === 'function') renderDetails();
      if (typeof renderOperations === 'function') renderOperations();
      if (typeof renderDataSafety === 'function') renderDataSafety();
    } catch (e) { /* إعادة البناء تكمّلي */ }
  }

  /* ---------- شاشة العمليات ---------- */
  function renderOperations() {
    var list = getOps();
    var cnt = $('#opsCount');
    if (cnt) cnt.textContent = list.length + ' عملية';

    var undoable = 0;
    list.forEach(function (o) { if (o.undoable) undoable++; });
    var last = list[0];

    var sum = $('#opsSummary');
    if (sum) {
      sum.innerHTML =
        '<div class="summary__box summary__box--net"><small>عدد العمليات المسجّلة</small><b>' + list.length + '</b></div>' +
        '<div class="summary__box summary__box--in"><small>عمليات قابلة للتراجع</small><b>' + undoable + '</b></div>' +
        '<div class="summary__box summary__box--net"><small>آخر قسم تغيّر</small><b style="font-size:14px">' +
          esc(last ? (last.label || '—') : '—') + '</b></div>' +
        '<div class="summary__box summary__box--out"><small>وقت آخر عملية</small><b style="font-size:14px">' +
          esc(last ? formatOpsTime(last.at) : '—') + '</b></div>';
    }

    var tb = $('#opsTbody');
    if (tb) {
      var rows = list.map(function (o, i) {
        return '<tr>' +
          '<td>' + (i + 1) + '</td>' +
          '<td>' + esc(formatOpsTime(o.at)) + '</td>' +
          '<td>' + esc(o.label || o.key || '') + '</td>' +
          '<td>' + esc(o.desc || '') + '</td>' +
          '<td>' + (o.undoable
            ? '<span class="tag tag--in">قابل للتراجع</span>'
            : '<span class="tag tag--warn">سجل فقط</span>') + '</td>' +
          '<td class="col-cell">' + (o.undoable
            ? '<button type="button" class="btn btn--ghost btn--sm" data-undo-op="' + esc(o.id) + '">تراجع</button>'
            : '—') + '</td>' +
          '</tr>';
      }).join('');
      tb.innerHTML = rows ||
        '<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:26px">' +
        'لا توجد عمليات بعد — كل تعديل أو إضافة أو حذف في التطبيق بيتسجّل هنا تلقائياً.</td></tr>';
    }

    var ub = $('#opsUndoLast');
    if (ub) ub.disabled = !(last && last.undoable);
  }

  /* ---------- فحص سلامة التخزين ---------- */
  function storageReport() {
    var rows = [], bad = [], missing = [];
    SYNC_KEYS.forEach(function (k) {
      var raw = readRawKey(k);
      var state = 'سليم', ok = true;
      if (raw === null) { state = 'لم يُحفظ بعد'; ok = false; missing.push(k); }
      else { try { JSON.parse(raw); } catch (e) { state = 'تالف'; ok = false; bad.push(k); } }
      rows.push({ key: k, label: SYNC_LABELS[k] || k, state: state, ok: ok, bytes: raw ? raw.length : 0 });
    });
    return { rows: rows, bad: bad, missing: missing };
  }

  /* إصلاح القيم التالفة من النسخة الاحتياطية عند الإقلاع */
  function repairStorage() {
    var fixed = [];
    var bak = tryParse(readRawKey('app_sync_backup'));
    SYNC_KEYS.forEach(function (k) {
      var raw = readRawKey(k);
      if (raw === null) return;
      try { JSON.parse(raw); return; } catch (e) {}
      var cand = (bak && bak.sections) ? bak.sections[k] : null;
      if (typeof cand !== 'string') return;
      try { JSON.parse(cand); } catch (e2) { return; }
      try { localStorage.setItem(k, cand); fixed.push(k); } catch (e3) {}
    });
    return fixed;
  }

  function renderDataSafety() {
    var box = $('#dataSafetyBody');
    if (!box) return;
    var rep = storageReport();
    var list = getOps();
    var undoable = 0;
    list.forEach(function (o) { if (o.undoable) undoable++; });

    var rows = rep.rows.map(function (r) {
      return '<tr><td>' + esc(r.label) + '</td>' +
        '<td><span class="tag ' + (r.ok ? 'tag--in' : 'tag--warn') + '">' + esc(r.state) + '</span></td>' +
        '<td class="amount">' + (r.bytes ? money(r.bytes) + ' بايت' : '—') + '</td></tr>';
    }).join('');

    box.innerHTML =
      '<div class="summary summary--4">' +
        '<div class="summary__box summary__box--in"><small>أقسام سليمة</small><b>' +
          (rep.rows.length - rep.bad.length) + ' / ' + rep.rows.length + '</b></div>' +
        '<div class="summary__box summary__box--net"><small>عمليات مسجّلة</small><b>' + list.length + '</b></div>' +
        '<div class="summary__box summary__box--in"><small>قابلة للتراجع</small><b>' + undoable + '</b></div>' +
        '<div class="summary__box summary__box--net"><small>آخر فحص</small><b style="font-size:14px">' +
          esc(formatOpsTime(new Date().toISOString())) + '</b></div>' +
      '</div>' +
      '<div class="table-wrap"><table class="table"><thead><tr>' +
        '<th>القسم</th><th>الحالة</th><th>الحجم</th></tr></thead><tbody>' + rows +
      '</tbody></table></div>' +
      '<p class="panel__note">' +
        (rep.bad.length
          ? '⚠ اتُكتشف أقسام تالفة واتصلحت تلقائياً من النسخة الاحتياطية: ' + esc(rep.bad.join('، '))
          : '✓ مفيش أقسام تالفة — البيانات محفوظة ومتطابقة.') +
        ' — مفيش أي عملية بتمسح بياناتك من تلقائها: أي استبدال من المزامنة لقسم فارغ بيتجاهل تلقائياً.' +
      '</p>' +
      guardBoxHTML();

    /* نسخة داخلية ثانية في IndexedDB — معلوماتها بتتحمّل بشكل غير متزامن */
    safeRun(function () {
      mirrorInfoText().then(function (t) {
        var el = document.getElementById('mirrorState');
        if (el) el.textContent = t || '';
      });
    }, 'معلومات النسخة الداخلية');
  }

  /* قسم «حارس البيانات» — آخر حالة سليمة + النسخ المحفوظة */
  function guardBoxHTML() {
    var g = guardRead();
    var hist = guardHistoryList();
    var kept = 0;
    GUARD_KEYS.forEach(function (k) { if (sectionState(g.sections ? g.sections[k] : null) === 'ok') kept++; });
    var when = '';
    try { when = g.at ? new Date(g.at).toLocaleString('ar-EG') : ''; } catch (e) { when = g.at || ''; }

    var histRows = hist.map(function (h, i) {
      var at = '';
      try { at = h.at ? new Date(h.at).toLocaleString('ar-EG') : ''; } catch (e) { at = h.at || ''; }
      var cnt = 0;
      if (h.sections) {
        Object.keys(h.sections).forEach(function (k) {
          if (sectionState(h.sections[k]) === 'ok') cnt += countOfFromRaw(h.sections[k]);
        });
      }
      return '<li>' + esc(at) + (h.note ? ' — ' + esc(h.note) : '') +
        ' <button type="button" class="btn btn--ghost btn--sm" data-guard-hist="' + i + '">استرجاع النسخة دي</button>' +
        ' <small class="panel__hint">(' + cnt + ' سجل)</small></li>';
    }).join('');

    return '<div class="panel__note" style="margin-top:14px">' +
      '<b>حارس البيانات:</b> ' + kept + ' قسم محفوظ كنسخة سليمة' +
      (when ? ' — آخر تحديث: ' + esc(when) : ' — لسه ما اتسجلش') + '.<br />' +
      'لو أي قسم بقى صفر أو ضاع، التطبيق بيرجّعه لوحده أول ما يفتح. ولو حصل مسح بالغلط، استخدم ' +
      '«استعادة آخر حالة سليمة» أو ارجع لأي نسخة من اللستة تحت.' +
      '</div>' +
      '<div class="form__actions" style="margin-top:10px">' +
        '<button type="button" class="btn btn--primary" data-guard-restore="1">استعادة آخر حالة سليمة</button>' +
      '</div>' +
      (histRows ? '<div class="panel__note" style="margin-top:12px"><b>نسخ محفوظة على الجهاز:</b>' +
        '<ul class="sync-diff">' + histRows + '</ul></div>' : '');
  }

  /* ---------- أزرار العمليات ---------- */
  /* زر «تراجع عن آخر عملية» بيتعامل معاه المُوزِّع تحت عشان ما ينفّذش مرتين */

  var opsClearBtn = $('#opsClear');
  if (opsClearBtn) opsClearBtn.addEventListener('click', function () {
    openConfirm({
      title: 'تفريغ سجل العمليات',
      message: 'هل تريد مسح سجل العمليات بالكامل؟ البيانات نفسها لن تُمسح — سيُطلب كلمة المرور.',
      yes: 'نعم، تفريغ السجل', no: 'تراجع', password: true,
      onYes: function () {
        saveOps([]);
        renderOperations();
        toast('تم تفريغ سجل العمليات — بياناتك لم تتأثر');
      }
    });
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var u = t.closest('[data-undo-op]');
    if (!u) return;
    var id = u.getAttribute('data-undo-op');
    var op = null;
    if (id === '__last__') {
      var all = getOps();
      for (var i = 0; i < all.length; i++) if (all[i].undoable) { op = all[i]; break; }
      if (!op) { toast('مفيش عملية قابلة للتراجع حالياً', true); return; }
    } else {
      getOps().forEach(function (o) { if (o.id === id) op = o; });
      if (!op) { toast('العملية غير موجودة', true); return; }
    }
    openConfirm({
      title: 'تراجع عن عملية',
      message: 'هل تريد التراجع عن: «' + (op.desc || 'عملية') + '»؟ سيتم إرجاع القسم لحالته السابقة.',
      yes: 'نعم، تراجع', no: 'تراجع',
      onYes: function () { undoOpById(op.id); }
    });
  });


  /* ---------- رسائل التحصيل عبر واتساب ---------- */
  var KEY_WA = 'app_wa_settings';
  var KEY_WA_LOG = 'app_wa_log';
  var WA_DEFAULT_TEMPLATE =
    'مرحبًا {الاسم}،' + '\n' +
    'إشعار تحصيل بتاريخ {التاريخ}' + '\n' +
    '• المبلغ قبل التحصيل: {قبل}' + '\n' +
    '• المدفوع: {المدفوع}' + '\n' +
    '• المتبقي: {المتبقي}' + '\n' +
    '• يوم التحصيل: {اليوم} من كل شهر' + '\n' +
    '• الشهور غير المدفوعة: {الشهور}' + '\n' +
    '• المطلوب الآن: {المطلوب}' + '\n' +
    'شكرًا لكم — نظام الإدارة';
  var waBusy = false;

  function waSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY_WA) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') s = {};
    return {
      template: (typeof s.template === 'string' && s.template) ? s.template : WA_DEFAULT_TEMPLATE,
      phonePref: (s.phonePref === 'backup' || s.phonePref === 'both') ? s.phonePref : 'primary',
      country: /^\d{1,4}$/.test(String(s.country || '')) ? String(s.country) : '20'
    };
  }

  function saveWaSettings(s) {
    try {
      localStorage.setItem(KEY_WA, JSON.stringify({
        template: String(s.template || WA_DEFAULT_TEMPLATE),
        phonePref: s.phonePref === 'backup' || s.phonePref === 'both' ? s.phonePref : 'primary',
        country: /^\d{1,4}$/.test(String(s.country || '')) ? String(s.country) : '20'
      }));
    } catch (e) {}
  }

  function waLog() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY_WA_LOG) || '[]');
      return safeList(v, []);
    } catch (e) { return []; }
  }

  function saveWaLog(list) {
    try { localStorage.setItem(KEY_WA_LOG, JSON.stringify(list)); } catch (e) {}
  }

  function waLastPayment(c) {
    var pays = (c && Array.isArray(c.payments)) ? c.payments : [];
    for (var i = pays.length - 1; i >= 0; i--) if (pays[i] && typeof pays[i] === 'object') return pays[i];
    return null;
  }

  /* مفتاح فريد لكل عملية تحصيل: أول ما يحصل تحصيل جديد المفتاح يتغير
     فيسمح الإرسال مرة تانية — غير كده نفس التحصيل ما يترسلش تاني. */
  function waKey(c, i, last, plan) {
    var pays = Array.isArray(c.payments) ? c.payments : [];
    var base = [i, c.name || '', pays.length, last ? (last.date || '') : '', last ? Number(last.amount || 0) : 0].join('|');
    if (plan && plan.active && plan.overdueMonths.length) {
      base += '|due:' + plan.overdueMonths.map(function (m) { return m.key; }).join(',');
    }
    return base;
  }

  function waPhone(c) {
    var pref = waSettings().phonePref;
    var p1 = String(c.phone || '').replace(/[^\d+]/g, '');
    var p2 = String(c.phone2 || '').replace(/[^\d+]/g, '');
    if (pref === 'backup') return p2;
    if (pref === 'both') return p1 || p2;
    return p1;
  }

  /* الرقم بصيغة واتساب الدولية: كود الدولة + الرقم بدون صفر أو علامات */
  function waDigits(n) {
    var cc = waSettings().country;
    var d = String(n || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.indexOf('00') === 0) d = d.slice(2);
    if (cc) {
      if (d.indexOf(cc) === 0 && d.length > cc.length + 6) return d;
      if (d.charAt(0) === '0') d = d.slice(1);
      if (d.indexOf(cc) !== 0) d = cc + d;
    } else if (d.charAt(0) === '0') {
      d = d.slice(1);
    }
    return d;
  }

  /* بيانات المؤسسة: مصدر واحد للحقيقة في org-profile.js */
  function orgInfo() {
    try {
      if (window.NizamOrg && typeof window.NizamOrg.get === 'function') return window.NizamOrg.get();
    } catch (e) {}
    return { name: '', tagline: '', address: '', phone: '', phone2: '', email: '', hours: '', footer: '' };
  }

  function orgSignature() {
    try {
      if (window.NizamOrg && typeof window.NizamOrg.signature === 'function') return window.NizamOrg.signature();
    } catch (e) {}
    return '';
  }

  function orgReportName() {
    try {
      if (window.NizamOrg && typeof window.NizamOrg.reportLine === 'function') return window.NizamOrg.reportLine();
    } catch (e) {}
    return 'نظام الإدارة المتكامل';
  }

  function waFill(tpl, c, info) {
    var d = derive(c);
    var plan = monthlyPlan(c);
    var monthsTxt = plan.overdueMonths.length
      ? plan.overdueMonths.map(function (m) { return monthLabel(m.key); }).join('، ')
      : 'لا يوجد';
    var org = orgInfo();
    var sign = orgSignature();
    var map = {
      '{الاسم}': c.name || '', '{name}': c.name || '',
      '{التاريخ}': formatDate(info.date), '{date}': formatDate(info.date),
      '{قبل}': money(info.before), '{before}': money(info.before),
      '{المدفوع}': money(info.paid), '{paid}': money(info.paid),
      '{المتبقي}': money(d.rest), '{rest}': money(d.rest),
      '{اليوم}': plan.day ? String(plan.day) : '—', '{day}': plan.day ? String(plan.day) : '—',
      '{القسط}': money(plan.monthly || 0), '{monthly}': money(plan.monthly || 0),
      '{الشهور}': monthsTxt, '{months}': monthsTxt,
      '{المطلوب}': money(plan.requiredNow || 0), '{required}': money(plan.requiredNow || 0),
      '{المؤسسة}': org.name || '', '{org}': org.name || '', '{المؤسسه}': org.name || '',
      '{النشاط}': org.tagline || '', '{tagline}': org.tagline || '',
      '{العنوان}': org.address || '', '{address}': org.address || '',
      '{هاتف}': org.phone || '', '{phone}': org.phone || '',
      '{هاتف٢}': org.phone2 || '', '{phone2}': org.phone2 || '',
      '{مواعيد}': org.hours || '', '{hours}': org.hours || '',
      '{التوقيع}': sign, '{signature}': sign
    };
    var out = String(tpl == null ? '' : tpl);
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) out = out.split(k).join(map[k]);
    /* التوقيع الرسمي بيتضاف مرة واحدة في آخر الرسالة لو اسم المؤسسة مكتوب
       ومش موجود أصلًا في النص — عشان توقيع كل رسالة بيتوافق مع الإعدادات. */
    if (sign && out.indexOf(sign) < 0) out = out.replace(/\s+$/, '') + '\n\n— ' + sign;
    return out;
  }

  function waRows() {
    var s = waSettings();
    var log = waLog();
    var out = [];
    getCustomers().forEach(function (c, i) {
      if (!c || typeof c !== 'object') return;
      var last = waLastPayment(c);
      var plan = monthlyPlan(c);
      if (!last && !plan.active) return;
      var d = derive(c);
      var paid = last ? Number(last.amount || 0) : 0;
      var info = {
        date: last ? (last.date || todayISO()) : todayISO(),
        paid: paid,
        before: last ? Math.max(d.rest + paid, 0) : d.rest
      };
      var key = waKey(c, i, last, plan);
      out.push({
        i: i, c: c, info: info, key: key, phone: waPhone(c), plan: plan,
        sent: log.some(function (e) { return e && e.key === key; }),
        text: waFill(s.template, c, info)
      });
    });
    return out;
  }

  function waRowsFiltered() {
    var el = $('#waStatusFilter');
    var f = el ? el.value : 'all';
    var rows = waRows();
    if (f === 'all') return rows;
    return rows.filter(function (r) {
      var p = r.plan;
      if (!p || !p.active) return false;
      if (f === 'late') return p.isLate;
      if (f === 'prev') return p.hasPrev;
      if (f === 'paid') return !p.isLate;
      return true;
    });
  }

  function renderWaPanel() {
    var tplEl = $('#waTemplate'), prefEl = $('#waPhonePref'), tb = $('#waTbody');
    if (!tplEl || !prefEl) return;
    var s = waSettings();
    if (document.activeElement !== tplEl) tplEl.value = s.template;
    if (prefEl.value !== s.phonePref) prefEl.value = s.phonePref;
    var ccEl = $('#waCountry');
    if (ccEl && document.activeElement !== ccEl) ccEl.value = s.country;

    var rows = waRowsFiltered();
    function statusOf(r) {
      return r.sent
        ? '<span class="tag tag--in">تم الإرسال ✓</span>'
        : (r.phone ? '<span class="tag tag--warn">جاهز للإرسال</span>'
          : '<span class="tag tag--out">لا يوجد رقم</span>');
    }

    var html = '';
    var queue = '';
    rows.forEach(function (r) {
      html += '<tr><td>' + (r.i + 1) + '</td>' +
        '<td>' + esc(r.c.name || 'بدون اسم') + '</td>' +
        '<td>' + esc(r.phone || '—') + '</td>' +
        '<td>' + esc(formatDate(r.info.date)) + ' · ' + money(r.info.paid) + '</td>' +
        '<td>' + planPill(r.plan) + '</td>' +
        '<td>' + statusOf(r) + '</td>' +
        '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm" data-wa-send="' + r.i + '"' +
          ((!r.phone || r.sent) ? ' disabled' : '') + '>' + (r.sent ? 'تم الإرسال' : 'إرسال') + '</button></td>' +
        '</tr>';

      /* قائمة إرسال مختصرة: اسم + حالة + زر — عشان تعرف مين اتبعت
         ومين لسه، من غير ما تكرر جدول العملاء بالكامل مرة تانية. */
      queue += '<div class="wa-queue__row' + (r.sent ? ' is-sent' : '') + '">' +
        '<div class="wa-queue__who"><b>' + esc(r.c.name || 'بدون اسم') + '</b>' +
          '<small>' + esc(r.phone || 'لا يوجد رقم') + ' · ' + esc(formatDate(r.info.date)) +
          ' · ' + money(r.info.paid) + '</small></div>' +
        statusOf(r) +
        '<button type="button" class="btn btn--ghost btn--sm" data-wa-send="' + r.i + '"' +
          ((!r.phone || r.sent) ? ' disabled' : '') + '>' + (r.sent ? 'تم الإرسال ✓' : 'إرسال') + '</button>' +
        '</div>';
    });
    if (!rows.length) {
      html = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:22px">' +
        'مفيش عملاء مطابقين للفئة المختارة — جرّب «الكل» أو أضف يوم تحصيل/دفعة أولاً.</td></tr>';
      queue = '<p class="wa-queue__empty">مفيش عملاء مطابقين للفئة المختارة — جرّب «الكل» أو أضف يوم تحصيل/دفعة أولاً.</p>';
    }
    if (tb) tb.innerHTML = html;
    var qbox = $('#waQueue');
    if (qbox) qbox.innerHTML = queue;

    var cnt = $('#waCount');
    var sent = rows.filter(function (r) { return r.sent; }).length;
    var pending = rows.filter(function (r) { return !r.sent && r.phone; }).length;
    if (cnt) {
      cnt.textContent = rows.length + ' عميل · تم ' + sent + ' · متبقٍ ' + pending;
    }
    $$('#waSendAllBtn, [data-wa-send-all]').forEach(function (b) {
      if (b.id === 'waSendAllTop') b.textContent = 'إرسال واتساب للجميع (' + pending + ')';
      else b.textContent = 'إرسال للجميع (' + pending + ')';
    });
    var prev = $('#waPreview');
    if (prev) {
      var sample = null;
      rows.forEach(function (r) { if (!sample && !r.sent && r.phone) sample = r; });
      if (!sample && rows.length) sample = rows[0];
      var pv = sample ? sample.text : '—';
      try { prev.value = pv; } catch (e) {}
      prev.textContent = pv;
    }
  }

  /* أي تغيير في بيانات المؤسسة يعيد بناء رسائل واتساب فورًا */
  try {
    window.addEventListener('nizam:org', function () {
      try { renderWaPanel(); } catch (e) {}
    });
  } catch (eOrg) {}

  function waLink(text, phone) {
    var digits = waDigits(phone);
    if (!digits) return '';
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text || '');
  }

  function waOpen(text, phone) {
    var url = waLink(text, phone);
    if (!url) return false;
    try {
      var w = window.open(url, '_blank');
      return !!w;
    } catch (e) { return false; }
  }

  function waSendOne(i) {
    var r = null;
    waRows().forEach(function (x) { if (x.i === i) r = x; });
    if (!r) { toast('العميل غير موجود', true); return; }
    if (r.sent) { toast('تم إرسال هذا التحصيل من قبل — يُسمح بإعادة الإرسال عند حدوث تحصيل جديد', true); return; }
    if (!r.phone) { toast('لا يوجد رقم هاتف مسجّل لهذا العميل', true); return; }
    if (!waOpen(r.text, r.phone)) {
      toast('تعذّر فتح واتساب — اسمح بالنوافذ المنبثقة في المتصفح', true);
      return;
    }
    var log = waLog();
    log.push({ key: r.key, cid: r.i, name: r.c.name || '', phone: r.phone, at: new Date().toISOString(), text: r.text });
    saveWaLog(log);
    renderWaPanel();
    safeRun(function () { renderCollection(colFilter()); }, 'التحصيل بعد إرسال واتساب');
    toast('تم فتح واتساب للعميل ' + (r.c.name || ''));
  }

  /* رسالة واتساب الجاهزة لعميل واحد — بتُعرض جوّه تفاصيله في التحصيل */
  function waRowFor(i) {
    var rows = waRows();
    for (var k = 0; k < rows.length; k++) if (rows[k].i === i) return rows[k];
    return null;
  }

  function waInlineHTML(c, idx) {
    var r = null;
    try { r = waRowFor(idx); } catch (e) { r = null; }
    if (!r) {
      return '<div class="wa-inline wa-inline--empty">رسالة واتساب جاهزة بتظهر هنا أول ما يكون للعميل يوم تحصيل أو دفعة مسجّلة.</div>';
    }
    var tag = r.sent ? '<span class="tag tag--in">تم الإرسال ✓</span>'
      : (r.phone ? '<span class="tag tag--warn">جاهزة للإرسال</span>'
        : '<span class="tag tag--out">لا يوجد رقم هاتف</span>');
    return '<div class="wa-inline">' +
      '<div class="wa-inline__head"><b>رسالة التحصيل عبر واتساب</b>' + tag +
        (r.phone ? '<span class="cell-note">' + esc(r.phone) + '</span>' : '') + '</div>' +
      '<textarea class="wa-inline__text" readonly tabindex="-1" rows="4">' + esc(r.text) + '</textarea>' +
      '<div class="form__actions">' +
        '<button type="button" class="btn btn--primary btn--sm" data-wa-send="' + idx + '"' +
          ((!r.phone || r.sent) ? ' disabled' : '') + '>' + (r.sent ? 'تم الإرسال ✓' : 'إرسال واتساب') + '</button>' +
        '<button type="button" class="btn btn--ghost btn--sm" data-wa-copy="' + idx + '">نسخ الرسالة</button>' +
      '</div>' +
    '</div>';
  }

  /* ---- شريط تقدّم الإرسال الجماعي ---- */
  var waSendState = null;

  function renderWaRunner() {
    var box = $('#waRunner');
    if (!box) return;
    var st = waSendState;
    if (!st) { box.hidden = true; box.innerHTML = ''; return; }
    var total = st.list.length;
    var pct = total ? Math.round((st.done / total) * 100) : 0;
    var nextRow = st.done < total ? st.list[st.done] : null;
    box.hidden = false;
    box.innerHTML =
      '<div class="wa-runner__head"><b>إرسال جماعي — ' + st.done + ' من ' + total + '</b>' +
        '<span class="tag tag--warn">' + (st.done >= total ? 'خلصت ✓' : 'جاري الإرسال…') + '</span></div>' +
      '<div class="wa-runner__bar"><i style="width:' + pct + '%"></i></div>' +
      '<p class="wa-runner__now">' + (nextRow
        ? 'بيفتح واتساب للعميل: <b>' + esc((nextRow.c && nextRow.c.name) || 'بدون اسم') + '</b>' +
          (nextRow.phone ? ' · ' + esc(nextRow.phone) : '')
        : 'كل رسائل القائمة اتفتحت ✓') + '</p>' +
      '<p class="wa-runner__note">واتساب بيفتح المحادثة والرسالة جاهزة — دوس «إرسال» جوه واتساب، والتطبيق بيسجّل العميل «تم الإرسال ✓» وينتقل للي بعده لوحده.</p>' +
      '<div class="form__actions"><button type="button" class="btn btn--ghost btn--sm" id="waRunStop">إيقاف الإرسال</button></div>';
  }

  function waRunStop() {
    var st = waSendState;
    if (!st) return;
    try { if (st.win && !st.win.closed) st.win.close(); } catch (e) {}
    if (typeof st.finish === 'function') {
      st.finish('تم إيقاف الإرسال — اتبعت ' + st.added.length + ' من ' + st.list.length);
    }
  }

  function waSendAll() {
    if (waBusy) return;
    var list = waRowsFiltered().filter(function (r) { return !r.sent && r.phone; });
    if (!list.length) {
      toast('مفيش رسائل جديدة — الكل تم إرساله أو بدون رقم هاتف', true);
      return;
    }
    var btns = $$('#waSendAllBtn, [data-wa-send-all]');
    waBusy = true;
    btns.forEach(function (b) { b.disabled = true; });

    /* نافذة إرسال واحدة بس: بنفتحها بأول عميل، وبعدها بنغيّر عنوانها لكل
       عميل. السبب: المتصفح بيعتبر أي window.open بعد الأول نافذة منبثقة
       ويحجبها، فكان الإرسال بيقف عند أول عميل. */
    var st = { list: list, done: 0, win: null, added: [], timer: 0, finish: null };
    waSendState = st;
    renderWaRunner();

    function finish(msg, bad) {
      if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
      if (st.added.length) {
        var log = waLog();
        st.added.forEach(function (e) {
          if (!log.some(function (x) { return x && x.key === e.key; })) log.push(e);
        });
        saveWaLog(log);
      }
      if (waSendState === st) waSendState = null;
      waBusy = false;
      btns.forEach(function (b) { b.disabled = false; });
      renderWaRunner();
      renderWaPanel();
      safeRun(function () { renderCollection(colFilter()); }, 'التحصيل بعد إرسال واتساب');
      if (msg) toast(msg, !!bad);
    }
    st.finish = finish;

    function step() {
      st.timer = 0;
      if (waSendState !== st) return;
      if (st.done >= st.list.length) {
        finish('تم إرسال ' + st.added.length + ' من ' + st.list.length + ' — لن يتكرر أي منهم');
        return;
      }
      var r = st.list[st.done];
      var url = waLink(r.text, r.phone);
      var opened = false;
      if (st.win && !st.win.closed && st.win.location) {
        try { st.win.location.href = url; opened = true; } catch (e) { opened = false; }
      }
      if (!opened) {
        try {
          var w = window.open(url, 'nizam_wa_sender');
          if (w) { st.win = w; opened = true; }
        } catch (e2) { opened = false; }
      }
      if (!opened) {
        finish('المتصفح حجب نافذة واتساب — اسمح بالنوافذ المنبثقة وأعد المحاولة (تم ' +
          st.added.length + ' من ' + st.list.length + ')', true);
        return;
      }
      st.added.push({ key: r.key, cid: r.i, name: r.c.name || '', phone: r.phone, at: new Date().toISOString(), text: r.text });
      st.done++;
      renderWaPanel();
      renderWaRunner();
      st.timer = setTimeout(step, 1600);
    }
    step();
  }

  /* أزرار لوحة رسائل التحصيل */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var s = t.closest('[data-wa-send]');
    if (s) { waSendOne(Number(s.getAttribute('data-wa-send'))); return; }
    if (t.closest('#waSaveBtn')) {
      var tpl = $('#waTemplate'), pref = $('#waPhonePref'), ccEl = $('#waCountry');
      saveWaSettings({
        template: tpl ? tpl.value : waSettings().template,
        phonePref: pref ? pref.value : waSettings().phonePref,
        country: ccEl ? ccEl.value : waSettings().country
      });
      renderWaPanel();
      toast('تم حفظ إعدادات رسائل التحصيل');
      return;
    }
    var cp = t.closest('[data-wa-copy]');
    if (cp) {
      var row = waRowFor(Number(cp.getAttribute('data-wa-copy')));
      if (!row) { toast('لا توجد رسالة لهذا العميل', true); return; }
      var done = function () { toast('تم نسخ الرسالة ✓'); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(row.text).then(done, function () { toast('تعذّر النسخ — حدّد النص وانسخه يدوياً', true); });
        } else { toast('النسخ غير متاح في هذا المتصفح — حدّد النص وانسخه يدوياً', true); }
      } catch (eCp) { toast('تعذّر النسخ — حدّد النص وانسخه يدوياً', true); }
      return;
    }
    if (t.closest('#waRunStop')) { waRunStop(); return; }
    if (t.closest('#waSendAllBtn') || t.closest('[data-wa-send-all]')) { waSendAll(); return; }
  });

  document.addEventListener('change', function (e) {
    if (!e.target || !e.target.id) return;
    if (e.target.id === 'waStatusFilter') { renderWaPanel(); return; }
    if (e.target.id === 'waPhonePref' || e.target.id === 'waCountry') {
      var s = waSettings();
      if (e.target.id === 'waPhonePref') s.phonePref = e.target.value;
      else s.country = e.target.value;
      saveWaSettings(s);
      renderWaPanel();
    }
  });

  document.addEventListener('focusout', function (e) {
    if (e.target && e.target.id === 'waTemplate') {
      var s = waSettings();
      var v = e.target.value;
      if (v !== s.template) { s.template = v; saveWaSettings(s); renderWaPanel(); }
    }
  });


  /* ============================================================
     استيراد بيانات العملاء — Excel / CSV / PDF
     قراءة الملف في importer.js، والمراجعة والتحويل هنا: معاينة
     قبل الحفظ + دمج العميل الموجود بدل تكراره + منع تكرار الدفعات.
     ============================================================ */
  var importState = null;

  function importStatusHTML(msg, kind) {
    var el = $('#importDataStatus');
    if (!el) return;
    if (!msg) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.className = 'import-status' + (kind === 'error' ? ' is-error' : kind === 'busy' ? ' is-busy' : '');
    el.innerHTML = msg;
  }

  function importDigits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }

  function importIndex(list) {
    var idx = { phones: {}, names: {} };
    function add(c) {
      if (!c) return;
      var p = importDigits(c.phone);
      if (p.length >= 7 && !idx.phones[p]) idx.phones[p] = c;
      var p2 = importDigits(c.phone2);
      if (p2.length >= 7 && !idx.phones[p2]) idx.phones[p2] = c;
      var n = NizamImport.norm(c.name);
      if (n && !idx.names[n]) idx.names[n] = c;
    }
    (list || []).forEach(add);
    return { phones: idx.phones, names: idx.names, add: add };
  }

  function importFind(idx, rec) {
    var p = importDigits(rec.phone);
    if (p.length >= 7) return idx.phones[p] || null;
    var n = NizamImport.norm(rec.name);
    return n ? (idx.names[n] || null) : null;
  }

  function refreshImportedTotals(c) {
    if (c.due == null) c.due = Math.max(Number(c.total || 0) - Number(c.down || 0), 0);
    var d = derive(c);
    c.rest = d.rest;
    c.balance = d.rest;
    if (!c.scheduleStart) {
      c.scheduleStart = monthKeyFromISO(c.startDate) || monthKeyOf(new Date().getFullYear(), new Date().getMonth());
    }
  }

  function importRound2(n) { return Math.round(Number(n || 0) * 100) / 100; }

  /* تاريخ استحقاق شهر معيّن بيوم التحصيل (لو اليوم أكبر من أيام الشهر ناخد آخر يوم) */
  function importMonthDueISO(key, day) {
    var p = monthKeyParts(key);
    if (!p) return '';
    var dim = new Date(p.y, p.m, 0).getDate();
    var d = Math.min(Math.max(parseInt(day, 10) || 1, 1), dim);
    return p.y + '-' + pad(p.m) + '-' + pad(d);
  }

  /* توزيع المبلغ المدفوع القديم على شهوره بدل ما يتحط كله على تاريخ واحد —
     عشان حالة الشهور في التحصيل تطلع صح بعد الاستيراد. */
  function importedPayments(r, monthly) {
    var paid = importRound2(r && r.paid);
    if (!(paid > 0)) return [];
    var startDate = (r && r.startDate) || '';
    /* شهر البداية من تاريخ البدء نفسه (ISO) — من غير الاعتماد على محرك الشهور */
    var startKey = /^\d{4}-\d{2}/.test(startDate) ? startDate.slice(0, 7) : currentMonthKey();
    var out = [];
    if (!(monthly > 0)) {
      out.push({ date: startDate || todayISO(), amount: paid, no: 1, month: startKey, note: 'مدفوع مستورد من الملف' });
      return out;
    }
    var left = paid;
    var key = startKey;
    var guard = 0;
    while (left > 0.005 && guard < 600) {
      var amt = Math.min(monthly, left);
      out.push({
        date: (out.length === 0 && startDate) ? startDate : importMonthDueISO(key, (r && r.dueDay) || 1),
        amount: importRound2(amt),
        no: out.length + 1,
        month: key,
        note: 'مدفوع مستورد — ' + monthLabel(key)
      });
      left = importRound2(left - amt);
      key = shiftMonth(key, 1);
      guard++;
    }
    return out;
  }

  /* ---------- الموردون والشركاء: كل صف في الملف بيتحول لكيان حقيقي ----------
     الملف فيه «مشتريات/مدفوع/باقي»؛ بنحوّلها لحركات في كشف حساب المورد
     عشان الباقي يتحسب من محرك الحسابات نفسه مش من رقم مكتوب في الملف. */
  function importSupplierAmounts(r) {
    var total = Number(r.total || 0);
    var paid = Number(r.paid || 0);
    var rest = Number(r.rest || 0);
    if (!(total > 0) && (paid > 0 || rest > 0)) total = paid + rest;
    if (!(paid > 0) && total > 0 && rest > 0) paid = Math.max(total - rest, 0);
    if (!(rest > 0) && total > 0) rest = Math.max(total - paid, 0);
    return { total: importRound2(total), paid: importRound2(paid), rest: importRound2(rest) };
  }

  function importSupplierTx(s, r) {
    var a = importSupplierAmounts(r);
    s.tx = Array.isArray(s.tx) ? s.tx : [];
    var date = r.date || todayISO();
    function push(desc, inc, pd) {
      inc = importRound2(inc);
      pd = importRound2(pd);
      if (!(inc > 0) && !(pd > 0)) return;
      var dup = s.tx.some(function (t) {
        return String(t.date || '') === String(date) &&
          Math.abs(Number(t.incoming || 0) - inc) < 0.005 &&
          Math.abs(Number(t.paid || 0) - pd) < 0.005;
      });
      if (dup) return;
      s.tx.push({ date: date, no: '', desc: desc, incoming: inc, paid: pd });
    }
    push('مشتريات مستوردة من ملف', a.total, 0);
    push('مدفوع مستورد من ملف', 0, a.paid);
  }

  function buildImportedSupplier(r) {
    var s = {
      name: r.name,
      job: r.job || '',
      phone: r.phone || '',
      address: r.address || '',
      note: r.note || '',
      needsReview: !!r.needsReview,
      tx: []
    };
    importSupplierTx(s, r);
    return s;
  }

  function mergeImportedSupplier(s, r) {
    if (r.needsReview) s.needsReview = true;
    if (!s.phone && r.phone) s.phone = r.phone;
    if (!s.address && r.address) s.address = r.address;
    if (!s.job && r.job) s.job = r.job;
    if (r.note && s.note !== r.note) s.note = s.note ? s.note + ' — ' + r.note : r.note;
    importSupplierTx(s, r);
  }

  function buildImportedPartner(r) {
    var share = Number(r.share || 0);
    return {
      name: r.name,
      role: r.role || 'شريك',
      share: share > 0 && share <= 100 ? share : null,
      capital: importRound2(r.capital),
      withdrawals: importRound2(r.withdrawals),
      note: r.note || '',
      needsReview: !!r.needsReview,
      profits: []
    };
  }

  function mergeImportedPartner(p, r) {
    if (r.needsReview) p.needsReview = true;
    if (!p.role && r.role) p.role = r.role;
    var share = Number(r.share || 0);
    if (!(Number(p.share || 0) > 0) && share > 0 && share <= 100) p.share = share;
    if (!(Number(p.capital || 0) > 0) && Number(r.capital || 0) > 0) p.capital = importRound2(r.capital);
    if (!(Number(p.withdrawals || 0) > 0) && Number(r.withdrawals || 0) > 0) p.withdrawals = importRound2(r.withdrawals);
    if (r.note && p.note !== r.note) p.note = p.note ? p.note + ' — ' + r.note : r.note;
  }

  /* تحويل سجلات ملف واحد إلى القسم الصح + دمج الموجود بدل تكراره */
  function importApplyEntity(entity, records, mode) {
    var out = { entity: entity, created: 0, merged: 0, pays: 0, unmatched: 0, dupPays: 0, names: [] };

    if (entity === 'suppliers') {
      var sups = getSuppliers();
      var sidx = importIndex(sups);
      records.forEach(function (r) {
        var found = importFind(sidx, r);
        if (found) { mergeImportedSupplier(found, r); out.merged++; }
        else {
          var entry = buildImportedSupplier(r);
          sups.unshift(entry);
          sidx.add(entry);
          out.created++;
        }
      });
      if (out.created || out.merged) saveSuppliers(sups);
      return out;
    }

    if (entity === 'partners') {
      var pts = getPartners();
      var pidx = importIndex(pts);
      records.forEach(function (r) {
        var found = importFind(pidx, r);
        if (found) { mergeImportedPartner(found, r); out.merged++; }
        else {
          var entry = buildImportedPartner(r);
          pts.push(entry);
          pidx.add(entry);
          out.created++;
        }
      });
      if (out.created || out.merged) savePartners(pts);
      return out;
    }

    if (entity === 'employees') {
      var emps = getEmployeesForImport();
      var emidx = importIndex(emps);
      records.forEach(function (r) {
        var found = importFind(emidx, r);
        if (found) { mergeImportedEmployee(found, r); out.merged++; }
        else {
          var entry = buildImportedEmployee(r);
          emps.push(entry);
          emidx.add(entry);
          out.created++;
        }
      });
      if (out.created || out.merged) saveEmployeesForImport(emps);
      return out;
    }

    /* عملاء */
    var list = getCustomers();
    var idx = importIndex(list);
    records.forEach(function (r) {
      if (mode === 'payments') {
        var target = importFind(idx, r);
        if (!target) { out.unmatched++; if (out.names.length < 5) out.names.push(r.name); return; }
        target.payments = Array.isArray(target.payments) ? target.payments : [];
        var d = String(r.date || '');
        var isDup = target.payments.some(function (p) {
          return String(p.date || '') === d && Math.abs(Number(p.amount || 0) - Number(r.amount || 0)) < 0.005;
        });
        if (isDup) { out.dupPays++; return; }
        target.payments.push({ date: d || todayISO(), amount: Number(r.amount || 0), no: target.payments.length + 1, note: r.note || 'استيراد من ملف' });
        refreshImportedTotals(target);
        out.pays++;
        return;
      }
      var found = importFind(idx, r);
      if (found) { mergeImportedCustomer(found, r); out.merged++; }
      else {
        var entry = buildImportedCustomer(r);
        list.unshift(entry);
        idx.add(entry);
        out.created++;
      }
    });
    if (out.created || out.merged || out.pays) saveCustomers(list);
    return out;
  }

  /* ---------- الموظفون: القراءة والحفظ من نفس مكان employees.js ----------
     employees.js بيعرّف EmployeesData عالميًا — نستخدمه لو موجود عشان
     نضمن نفس الشكل (id, transactions, custom…) ونفس الحفظ الآمن. */
  function getEmployeesForImport() {
    try {
      if (window.EmployeesData && typeof window.EmployeesData.getEmployees === 'function') return window.EmployeesData.getEmployees();
    } catch (e) {}
    return getEmployees();
  }

  function saveEmployeesForImport(list) {
    try {
      if (window.EmployeesData && typeof window.EmployeesData.saveEmployees === 'function') {
        window.EmployeesData.saveEmployees(list);
        return;
      }
    } catch (e) {}
    putRaw(KEY_EMPLOYEES, JSON.stringify(list || []));
  }

  function employeeUid() {
    return 'emp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function buildImportedEmployee(r) {
    return {
      id: employeeUid(),
      name: r.name,
      phone: r.phone || '',
      job: r.job || r.role || '',
      address: r.address || '',
      status: r.status || 'على رأس العمل',
      notes: r.note || '',
      salary: importRound2(r.salary),
      payDay: Math.min(31, Math.max(0, Number(r.dueDay || 0))),
      custom: {},
      needsReview: !!r.needsReview,
      transactions: []
    };
  }

  function mergeImportedEmployee(e, r) {
    if (r.needsReview) e.needsReview = true;
    if (!e.phone && r.phone) e.phone = r.phone;
    if (!e.job && (r.job || r.role)) e.job = r.job || r.role;
    if (!e.address && r.address) e.address = r.address;
    if (!(Number(e.salary || 0) > 0) && Number(r.salary || 0) > 0) e.salary = importRound2(r.salary);
    if (!Number(e.payDay || 0) && Number(r.dueDay || 0)) e.payDay = Math.min(31, Math.max(0, Number(r.dueDay || 0)));
    if (!e.status && r.status) e.status = r.status;
    if (r.note && e.notes !== r.note) e.notes = e.notes ? e.notes + ' — ' + r.note : r.note;
    if (!Array.isArray(e.transactions)) e.transactions = [];
  }

  /* تطبيق تحليل كامل: كل كتلة (قسم) جوه الملف بتتحول لقسمها الصح */
  function importApplyAnalysis(analysis) {
    var out = { entity: 'mixed', created: 0, merged: 0, pays: 0, unmatched: 0, dupPays: 0, names: [], parts: {}, reviewImported: 0 };
    var blocks = (analysis && analysis.blocks) || [];
    blocks.forEach(function (b) {
      if (!b || !b.records || !b.records.length) return;
      var r = importApplyEntity(b.entity, b.records, b.mode);
      out.created += r.created; out.merged += r.merged; out.pays += r.pays;
      out.unmatched += r.unmatched; out.dupPays += r.dupPays;
      if (r.names && r.names.length) out.names = out.names.concat(r.names).slice(0, 8);
      var lbl = NizamImport.ENTITY_LABELS[b.entity] || b.entity;
      var p = out.parts[lbl] || (out.parts[lbl] = { created: 0, merged: 0, pays: 0 });
      p.created += r.created; p.merged += r.merged; p.pays += r.pays;
    });
    return out;
  }

  /* سطور «قائمة المراجعة» مش بتترمي: لو المستخدم طلب إضافتها بتتحفظ
     باسم مؤقت من الرقم أو رقم الصف وتفضل ظاهرة للمراجعة بعد كده. */
  function importReviewRecords(analysis) {
    var groups = { customers: [], suppliers: [], partners: [], employees: [] };
    (analysis && analysis.review || []).forEach(function (item) {
      if (!item || item.included || !item.record) return;
      var rec = item.record;
      if (!rec.name) rec.name = 'بدون اسم — ' + (rec.phone || ('صف ' + item.row));
      var reason = 'مراجعة: ' + (item.reason || 'سجل ناقص');
      if (item.raw) reason += ' — ' + String(item.raw).slice(0, 120);
      rec.note = rec.note ? rec.note + ' — ' + reason : reason;
      rec.needsReview = true;
      var ent = item.entity === 'suppliers' || item.entity === 'partners' || item.entity === 'employees'
        ? item.entity : 'customers';
      groups[ent].push(rec);
    });
    var out = { created: 0, merged: 0, pays: 0, unmatched: 0, dupPays: 0, names: [], parts: {} };
    Object.keys(groups).forEach(function (ent) {
      if (!groups[ent].length) return;
      var r = importApplyEntity(ent, groups[ent], 'customers');
      out.created += r.created; out.merged += r.merged; out.pays += r.pays;
      out.unmatched += r.unmatched; out.dupPays += r.dupPays;
      if (r.names && r.names.length) out.names = out.names.concat(r.names).slice(0, 8);
      var lbl = NizamImport.ENTITY_LABELS[ent] || ent;
      out.parts[lbl] = r;
    });
    return out;
  }

  /* أعداد المعاينة قبل الحفظ — على مستوى كل كتل/أقسام الملف */
  function importPreviewCounts(analysis) {
    var res = { created: 0, merged: 0, pays: 0, unmatched: 0, distributed: 0, total: 0, byEntity: {} };
    var blocks = analysis && analysis.blocks && analysis.blocks.length
      ? analysis.blocks
      : [{ entity: (analysis && analysis.entity) || 'customers', records: (analysis && analysis.records) || [], mode: analysis && analysis.mode }];
    blocks.forEach(function (b) {
      var ent = b.entity || 'customers';
      if (!res.byEntity[ent]) res.byEntity[ent] = { created: 0, merged: 0, pays: 0, unmatched: 0, total: 0 };
      var agg = res.byEntity[ent];
      var list = ent === 'suppliers' ? getSuppliers()
        : ent === 'partners' ? getPartners()
        : ent === 'employees' ? getEmployeesForImport()
        : getCustomers();
      var idx = importIndex(list);
      (b.records || []).forEach(function (r) {
        res.total++; agg.total++;
        if (ent !== 'customers') {
          if (importFind(idx, r)) { res.merged++; agg.merged++; } else { res.created++; agg.created++; }
          return;
        }
        if (b.mode === 'payments') {
          if (importFind(idx, r)) { res.pays++; agg.pays++; } else { res.unmatched++; agg.unmatched++; }
          return;
        }
        if (importFind(idx, r)) { res.merged++; agg.merged++; } else { res.created++; agg.created++; }
        res.distributed += importedPayments({ paid: Number(r.paid || 0), startDate: r.startDate, dueDay: r.dueDay }, Number(r.monthly || 0)).length;
      });
    });
    return res;
  }

  function buildImportedCustomer(r) {
    var total = Number(r.total || 0);
    var down = Number(r.down || 0);
    var months = Number(r.duration || 0);
    var monthly = Number(r.monthly || 0);
    var paid = Number(r.paid || 0);
    var rest = Number(r.rest || 0);
    /* بعض الملفات فيها «المتبقي» بدل «المدفوع» أو الاثنين مع بعض —
       نكمّل الناقص من التاني بدل ما نستورد أصفار غلط. */
    if (!(total > 0) && (down > 0 || paid > 0 || rest > 0)) total = down + paid + rest;
    if (!(paid > 0) && total > 0 && rest > 0) paid = Math.max(total - down - rest, 0);
    if (!(rest > 0) && total > 0 && paid > 0) rest = Math.max(total - down - paid, 0);
    if (!(total > 0) && monthly > 0 && months > 0) total = down + monthly * months;
    if (!(monthly > 0) && months > 0 && total > down) monthly = Math.ceil((total - down) / months);
    if (!(months > 0) && monthly > 0 && total > down) months = Math.ceil((total - down) / monthly);
    var due = Math.max(total - down, 0);
    var startDate = r.startDate || '';
    var now = new Date();
    var entry = {
      name: r.name,
      phone: r.phone || '',
      phone2: r.phone2 || '',
      nationalId: r.nationalId || '',
      address: r.address || '',
      notes: r.note ? [r.note] : [],
      total: total,
      down: down,
      later: 0,
      due: due,
      rest: due,
      duration: months > 0 ? months + ' شهر' : '',
      dueDay: r.dueDay || 0,
      scheduleStart: monthKeyFromISO(startDate) || monthKeyOf(now.getFullYear(), now.getMonth()),
      status: r.status || 'جاري العمل',
      startYear: startDate ? String(startDate).slice(0, 4) : '',
      endYear: '',
      startDate: startDate,
      endDate: '',
      paidByUs: 0,
      balance: due,
      custom: {},
      payments: [],
      sends: [],
      needsReview: !!r.needsReview,
      importedAt: new Date().toISOString()
    };
    if (monthly > 0) entry.monthlyAmount = monthly;
    var importedPays = importedPayments({ paid: paid, startDate: startDate, dueDay: r.dueDay || 0 }, monthly);
    if (importedPays.length) entry.payments = importedPays;
    refreshImportedTotals(entry);
    return entry;
  }

  function mergeImportedCustomer(c, r) {
    if (r.needsReview) c.needsReview = true;
    var rTotal = Number(r.total || 0);
    var rDown = Number(r.down || 0);
    var rPaid = Number(r.paid || 0);
    var rRest = Number(r.rest || 0);
    if (!(rTotal > 0) && (rDown > 0 || rPaid > 0 || rRest > 0)) rTotal = rDown + rPaid + rRest;
    if (!(rPaid > 0) && rTotal > 0 && rRest > 0) rPaid = Math.max(rTotal - rDown - rRest, 0);

    if (!c.phone && r.phone) c.phone = r.phone;
    if (!c.phone2 && r.phone2) c.phone2 = r.phone2;
    if (!c.nationalId && r.nationalId) c.nationalId = r.nationalId;
    if (!c.address && r.address) c.address = r.address;
    if (!(Number(c.total || 0) > 0) && rTotal > 0) {
      c.total = rTotal;
      c.due = Math.max(c.total - Number(c.down || 0), 0);
    }
    if (!(Number(c.down || 0) > 0) && Number(r.down || 0) > 0) {
      c.down = Number(r.down);
      c.due = Math.max(Number(c.total || 0) - c.down, 0);
    }
    if (!(Number(c.monthlyAmount || 0) > 0) && Number(r.monthly || 0) > 0) c.monthlyAmount = Number(r.monthly);
    if (!c.dueDay && r.dueDay) c.dueDay = r.dueDay;
    if (!c.startDate && r.startDate) { c.startDate = r.startDate; c.startYear = String(r.startDate).slice(0, 4); }
    if (!c.status && r.status) c.status = r.status;
    if (r.note) {
      c.notes = Array.isArray(c.notes) ? c.notes : [];
      if (c.notes.indexOf(r.note) === -1) c.notes.push(r.note);
    }
    if (rPaid > 0) {
      c.payments = Array.isArray(c.payments) ? c.payments : [];
      var monthlyForMerge = Number(c.monthlyAmount || r.monthly || 0);
      importedPayments({
        paid: rPaid,
        startDate: c.startDate || r.startDate || '',
        dueDay: c.dueDay || r.dueDay || 0
      }, monthlyForMerge).forEach(function (p) {
        var dup = c.payments.some(function (x) {
          return String(x.date || '') === String(p.date || '') && Math.abs(Number(x.amount || 0) - Number(p.amount || 0)) < 0.005;
        });
        if (dup) return;
        var copy = {};
        Object.keys(p).forEach(function (k) { copy[k] = p[k]; });
        copy.no = c.payments.length + 1;
        c.payments.push(copy);
      });
    }
    refreshImportedTotals(c);
  }

  function importColsFromMapping(mapping) {
    var cols = {};
    Object.keys(mapping || {}).forEach(function (f) {
      var c = mapping[f];
      if (c != null && c >= 0) cols[c] = f;
    });
    return cols;
  }

  function importMappingFromCols(cols) {
    var mapping = {};
    Object.keys(cols || {}).forEach(function (c) {
      var f = cols[c];
      if (!f) return;
      if (mapping[f] == null) mapping[f] = Number(c);
    });
    return mapping;
  }

  /* أسماء الأقسام بحروف عربية للاستخدام في الرسائل */
  function importEntityNoun(ent) {
    return ent === 'suppliers' ? 'مورد' : ent === 'partners' ? 'شريك' : ent === 'employees' ? 'موظف' : 'عميل';
  }

  function importFieldOptions(selected) {
    var html = '<option value="">— تجاهل —</option>';
    NizamImport.FIELDS.forEach(function (f) {
      html += '<option value="' + f + '"' + (f === selected ? ' selected' : '') + '>' + esc(NizamImport.FIELD_LABELS[f]) + '</option>';
    });
    return html;
  }

  function renderImportPreview() {
    var box = $('#importDataPreview');
    if (!box) return;
    if (!importState) { box.innerHTML = ''; return; }
    var st = importState;
    var table = st.tables[st.tableIndex] || { name: '', rows: [] };
    var mapping = importMappingFromCols(st.colFields);
    /* الربط اليدوي بيتطبق بس لو المستخدم عدّل الأعمدة بنفسه — غير كده
       نسيب المحرك يقطّع الورقة لكتل ويعرف كل قسم لوحده. */
    var aopts = { headerRow: st.headerRow, sheetName: table.name || '' };
    if (st.mapEdited) aopts.mapping = mapping;
    if (st.entityOverride) aopts.entity = st.entityOverride;
    if (st.modeOverride) aopts.mode = st.modeOverride;
    var analysis = NizamImport.analyze(table.rows, aopts);
    st.analysis = analysis;

    var ent = analysis.entity || 'customers';
    var counts = importPreviewCounts(analysis);
    var created = counts.created, merged = counts.merged, pays = counts.pays;
    var unmatched = counts.unmatched, distributed = counts.distributed;
    var reviewItems = (analysis.review || []).filter(function (r) { return !r.included; });
    var applyCount = counts.total + (st.includeReview ? reviewItems.length : 0);
    var entKeys = Object.keys(counts.byEntity || {}).filter(function (k) { return counts.byEntity[k].total > 0; });
    var multiEntity = entKeys.length > 1;
    var mappedLabels = (analysis.mappedFields || Object.keys(mapping || {})).map(function (f) { return NizamImport.FIELD_LABELS[f] || f; });

    var sheetSel = '';
    if (st.tables.length > 1) {
      sheetSel = '<label class="field"><span>الورقة داخل الملف</span><select id="importSheet">' +
        st.tables.map(function (t, i) {
          return '<option value="' + i + '"' + (i === st.tableIndex ? ' selected' : '') + '>' + esc(t.name || ('ورقة ' + (i + 1))) + '</option>';
        }).join('') + '</select></label>';
    }

    var headerInput = '<label class="field"><span>رقم صف العناوين' + (analysis.headerRow < 0 ? ' — مفيش عناوين (0)' : '') +
      '</span><input type="number" id="importHeaderRow" min="0" step="1" value="' + (analysis.headerRow + 1) + '" /></label>';

    var modeSel = ent === 'customers'
      ? '<label class="field"><span>شكل الصفوف في الملف</span><select id="importMode">' +
          '<option value="">تلقائي — ' + (analysis.mode === 'payments' ? 'دفعات تحصيل' : 'بيانات عملاء') + '</option>' +
          '<option value="customers"' + (st.modeOverride === 'customers' ? ' selected' : '') + '>بيانات عملاء (كل صف عميل كامل)</option>' +
          '<option value="payments"' + (st.modeOverride === 'payments' ? ' selected' : '') + '>دفعات تحصيل (كل صف دفعة لعميل)</option>' +
          '</select></label>'
      : '';

    var entitySel = '<label class="field"><span>نوع البيانات في هذا الملف</span><select id="importEntity">' +
      '<option value="">تلقائي — ' + esc(NizamImport.ENTITY_LABELS[ent] || 'عملاء') + '</option>' +
      '<option value="customers"' + (st.entityOverride === 'customers' ? ' selected' : '') + '>عملاء</option>' +
      '<option value="suppliers"' + (st.entityOverride === 'suppliers' ? ' selected' : '') + '>موردون</option>' +
      '<option value="partners"' + (st.entityOverride === 'partners' ? ' selected' : '') + '>شركاء</option>' +
      '<option value="employees"' + (st.entityOverride === 'employees' ? ' selected' : '') + '>موظفون</option>' +
      '</select></label>';

    var entityNote = ent === 'customers'
      ? ''
      : '<p class="import-note"><b>اتعرّف عليه كـ«' + esc(NizamImport.ENTITY_LABELS[ent]) + '»</b>' +
        (analysis.entitySignals && analysis.entitySignals.length ? ' (' + esc(analysis.entitySignals.slice(0, 2).join('، ')) + ')' : '') +
        ' — السجلات دي هتتحفظ في قسم «' + esc(NizamImport.ENTITY_LABELS[ent]) + '» مش قسم العملاء. غيّر النوع من القائمة لو مش صح.</p>';

    var mapHtml = '<p class="import-note import-map__label">ربط أعمدة الملف بحقول التطبيق — غيّر أي ربط غلط من القوائم دي:</p>' +
      analysis.headers.map(function (h, i) {
      var conf = analysis.confidence && analysis.confidence[st.colFields[i]];
      var approx = conf != null && conf < 0.75 ? ' <b title="اتعرّف عليه من نوع البيانات — راجعه">≈ تقريبي</b>' : '';
      return '<label class="field"><span>عمود ' + (i + 1) + (String(h || '').trim() ? ': ' + esc(h) : ' — بدون عنوان') + approx + '</span>' +
        '<select data-import-map="' + i + '">' + importFieldOptions(st.colFields[i] || '') + '</select></label>';
    }).join('');

    var fieldOrder = ent === 'suppliers'
      ? ['name', 'phone', 'address', 'job', 'total', 'paid', 'rest', 'date', 'note']
      : ent === 'partners'
        ? ['name', 'phone', 'role', 'share', 'capital', 'withdrawals', 'note']
        : ent === 'employees'
          ? ['name', 'phone', 'job', 'salary', 'dueDay', 'status', 'address', 'note']
          : ['name', 'phone', 'total', 'down', 'monthly', 'duration', 'dueDay', 'startDate', 'paid', 'rest', 'date', 'amount', 'note', 'status', 'address'];
    var showFields = fieldOrder.filter(function (f) { return mapping[f] != null && mapping[f] >= 0; });
    var previewRows = analysis.records.slice(0, 10).map(function (r, i) {
      return '<tr><td>' + (i + 1) + '</td>' + showFields.map(function (f) {
        var v = r[f];
        return '<td>' + esc(typeof v === 'number' ? money(v) : (v == null ? '' : String(v))) + '</td>';
      }).join('') + '</tr>';
    }).join('');

    var previewTable = analysis.records.length
      ? '<div class="table-wrap import-table-wrap"><table class="table"><thead><tr><th>#</th>' +
        showFields.map(function (f) { return '<th>' + esc(NizamImport.FIELD_LABELS[f]) + '</th>'; }).join('') +
        '</tr></thead><tbody>' + previewRows + '</tbody></table></div>' +
        (analysis.records.length > 10 ? '<p class="import-note">معروض أول 10 صفوف من ' + analysis.records.length + ' صف — كلهم هيتضافوا عند التأكيد.</p>' : '')
      : '<p class="import-note">لا توجد صفوف صالحة — راجع «عمود اسم العميل» ورقم صف العناوين.' +
        (mappedLabels.length ? ' الأعمدة المربوطة حاليًا: ' + esc(mappedLabels.join('، ')) + '.' : ' مفيش أي عمود اتعرّف عليه.') +
        ' لو ده ملف PDF قد يكون صورة ممسوحة (مش نص) — حوّله لـ Excel.</p>';

    var noun = importEntityNoun(ent);
    var chipsInner = '';
    if (ent === 'customers' && analysis.mode === 'payments') {
      chipsInner = '<span class="import-chip import-chip--in"><b>' + pays + '</b> دفعة هتتضاف لعملاء موجودين</span>' +
        '<span class="import-chip import-chip--out"><b>' + unmatched + '</b> دفعة لعملاء غير موجودين (هتتجاهل)</span>';
    } else {
      chipsInner = '<span class="import-chip import-chip--in"><b>' + created + '</b> ' + noun + ' جديد</span>' +
        '<span class="import-chip import-chip--warn"><b>' + merged + '</b> ' + noun + ' موجود هيتم دمج بياناته</span>' +
        (ent === 'customers' && distributed ? '<span class="import-chip import-chip--in"><b>' + distributed + '</b> دفعة قديمة هتتوزع على شهورها</span>' : '');
    }
    var chips = '<div class="import-summary">' + chipsInner +
      '<span class="import-chip"><b>' + analysis.skipped + '</b> صف مستبعد (عنوان/إجمالي/مكرر)</span>' +
      '<span class="import-chip"><b>' + counts.total + '</b> صف صالح</span>' +
      '<span class="import-chip"><b>' + mappedLabels.length + '</b> عمود اتعرف عليه</span>' +
      '</div>';

    var warnHtml = (analysis.warnings && analysis.warnings.length)
      ? '<div class="import-warn">' + analysis.warnings.map(function (w) { return '<p>' + esc(w) + '</p>'; }).join('') + '</div>'
      : '';

    /* تقرير التوزيع: الملف الواحد ممكن يكون فيه أكتر من جدول/قسم */
    var splitHtml = multiEntity
      ? '<p class="import-note"><b>التوزيع على الأقسام:</b> ' + entKeys.map(function (k) {
          return esc(NizamImport.ENTITY_LABELS[k] || k) + ' — <b>' + counts.byEntity[k].total + '</b> سجل';
        }).join('، ') + '</p>'
      : '';
    var blockHtml = (analysis.blocks && analysis.blocks.length > 1)
      ? '<div class="import-warn"><p><b>الملف اتقسم لـ' + analysis.blocks.length + ' جدول/قسم:</b></p><ul class="import-audit-list">' +
        analysis.blocks.map(function (b, i) {
          return '<li>الجدول ' + (i + 1) + (b.title ? ' — ' + esc(b.title) : '') + ': <b>' +
            esc(NizamImport.ENTITY_LABELS[b.entity] || b.entity) + '</b> — ' + (b.records || []).length + ' سجل' +
            (b.headerRow >= 0 ? ' (العناوين من الصف ' + (b.headerRow + 1) + ')' : ' (بدون عناوين)') + '</li>';
        }).join('') + '</ul></div>'
      : '';
    var exKeys = Object.keys(analysis.excluded || {}).filter(function (k) { return analysis.excluded[k] > 0; });
    var excludedHtml = exKeys.length
      ? '<p class="import-note"><b>صفوف استبعدت (' + analysis.skipped + '):</b> ' +
        exKeys.map(function (k) { return esc(k) + ' (' + analysis.excluded[k] + ')'; }).join('، ') + '</p>'
      : '';
    var reviewHtml = reviewItems.length
      ? '<div class="import-warn"><p><b>' + reviewItems.length + ' سطر محتاج مراجعة</b> — مش هيتحذف، وبينه سبب واضح:</p>' +
        '<div class="table-wrap import-table-wrap"><table class="table"><thead><tr><th>الصف</th><th>السبب</th><th>البيانات</th></tr></thead><tbody>' +
        reviewItems.slice(0, 12).map(function (r) {
          return '<tr><td>' + (r.row || '') + '</td><td>' + esc(r.reason || '') + '</td><td>' + esc(String(r.raw || '').slice(0, 90)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<label class="field"><span><input type="checkbox" id="importIncludeReview"' + (st.includeReview ? ' checked' : '') +
          ' /> أضف سطور المراجعة كمان (باسم مؤقت لحد ما تراجعها)</span></label></div>'
      : '';

    box.innerHTML =
      warnHtml +
      '<div class="import-toolbar">' + sheetSel + headerInput + entitySel + modeSel + '</div>' +
      entityNote + splitHtml + blockHtml +
      '<div class="import-map">' + mapHtml + '</div>' +
      chips + excludedHtml + reviewHtml + previewTable +
      '<p class="import-note">' +
        (ent === 'suppliers'
          ? 'وضع الموردين: كل صف بيتحول لحركة في كشف حساب المورد — «مشتريات» بقيمة التعاقد/التوريد و«مدفوع» بالمبلغ المسدد، والباقي بيتحسب تلقائي. المورد الموجود بنفس الهاتف أو الاسم هيتم دمج حركاته بدل تكراره. '
            : ent === 'partners'
              ? 'وضع الشركاء: كل صف بيتحول لشريك بحصته ورأس ماله ومسحوباته. الشريك الموجود بنفس الاسم هيتم تحديث بياناته بدل تكراره. '
              : ent === 'employees'
                ? 'وضع الموظفين: كل صف بيتحول لموظف براتبه ويوم صرفه ومهنته وحالته. الموظف الموجود بنفس الهاتف أو الاسم هيتم استكمال بياناته الناقصة بدل تكراره — والحركات (مرتب/سلفة/مكافأة) بتتسجل من قسم الموظفين. '
                : (analysis.mode === 'payments'
                ? 'وضع الدفعات: كل صف بيتضاف كدفعة بعميل موجود بنفس رقم الهاتف (أو الاسم لو مفيش رقم) — والعميل غير الموجود مش هيتعمل لوحده من دفعة. '
                : 'وضع العملاء: العميل الموجود بنفس رقم الهاتف (أو الاسم لو مفيش رقم) هيتم استكمال بياناته الناقصة بدل تكراره. ' +
                  'والمبلغ المدفوع القديم بيتوزع على شهوره بدءًا من «تاريخ البدء» ويوم التحصيل، عشان حالة الشهور تطلع مضبوطة. ')) +
        'الاستيراد بيسجل نسخة رجوع قبل الحفظ، ويقدر ترجع من «سجل العمليات».' +
      '</p>' +
      '<div class="form__actions">' +
        '<button type="button" class="btn btn--primary" id="importApplyBtn"' + (applyCount ? '' : ' disabled') + '>' +
          '<svg viewBox="0 0 24 24" class="ico"><use href="#ic-check"/></svg> ' +
          (multiEntity ? 'إضافة السجلات لأقسامها الصح (' + applyCount + ')' : 'إضافة إلى قسم «' + esc(NizamImport.ENTITY_LABELS[ent] || 'العملاء') + '» (' + applyCount + ')') +
        '</button>' +
        (st.tables.length > 1
          ? '<button type="button" class="btn btn--ghost" id="importAllSheetsBtn">استيراد كل أوراق الملف وتوزيعها تلقائياً</button>'
          : '') +
      '</div>';
  }

  function importClearPreview() {
    importState = null;
    var reset = $('#importDataReset');
    if (reset) reset.hidden = true;
    var prev = $('#importDataPreview');
    if (prev) prev.innerHTML = '';
  }

  /* تقرير الاستيراد الشفاف: مقروء / موزّع لكل قسم / مستبعد بسببه / مراجعة */
  function importSummaryMsg(out, analysis) {
    var ex = (analysis && analysis.excluded) || {};
    var exKeys = Object.keys(ex).filter(function (k) { return ex[k] > 0; });
    var skipped = analysis && analysis.skipped != null ? analysis.skipped
      : exKeys.reduce(function (s, k) { return s + ex[k]; }, 0);
    var reviewN = (analysis && analysis.review) ? analysis.review.length : 0;
    var rows = [];
    rows.push('<li>صفوف اتفحصت في الملف: <b>' + ((analysis && analysis.scanned) || 0) + '</b></li>');

    var parts = Object.keys(out.parts || {}).map(function (k) {
      var p = out.parts[k] || {};
      var n = (p.created || 0) + (p.merged || 0) + (p.pays || 0);
      return '<li>قسم «' + esc(k) + '»: <b>' + n + '</b> سجل (جديد ' + (p.created || 0) + '، مدمج ' + (p.merged || 0) +
        ((p.pays || 0) ? '، دفعات ' + p.pays : '') + ')</li>';
    }).join('');
    if (parts) rows.push(parts);

    rows.push('<li>صفوف استبعدت: <b>' + skipped + '</b>' +
      (exKeys.length ? ' — ' + exKeys.map(function (k) { return esc(k) + ' (' + ex[k] + ')'; }).join('، ') : '') + '</li>');
    if (reviewN) rows.push('<li>سطور محتاجة مراجعة: <b>' + reviewN + '</b>' +
      (out.reviewImported ? ' — اتضاف منهم <b>' + out.reviewImported + '</b> باسم مؤقت' : '') + '</li>');
    if (out.unmatched) rows.push('<li>دفعات لأطراف غير موجودة: <b>' + out.unmatched + '</b></li>');
    if (out.dupPays) rows.push('<li>سجلات مكررة اتجاهلت: <b>' + out.dupPays + '</b></li>');

    var nouns = { 'عملاء': 'عميل', 'موردون': 'مورد', 'شركاء': 'شريك', 'موظفون': 'موظف' };
    var head = Object.keys(out.parts || {}).map(function (k) {
      var p = out.parts[k] || {};
      var bits = [];
      if (p.created) bits.push(p.created + ' ' + (nouns[k] || 'سجل') + ' جديد');
      if (p.merged) bits.push(p.merged + ' ' + (nouns[k] || 'سجل') + ' مدمج');
      if (p.pays) bits.push(p.pays + ' دفعة تحصيل');
      return bits.length ? '«' + k + '»: ' + bits.join('، ') : '';
    }).filter(Boolean).join(' · ');

    var html = (head ? '<p><b>' + esc(head) + '</b></p>' : '') +
      '<b>تقرير الاستيراد</b><ul class="import-audit-list">' + rows.join('') + '</ul>';
    if (out.names && out.names.length) {
      html += '<div class="import-note">غير موجودين: ' + esc(out.names.join('، ')) +
        (out.unmatched > out.names.length ? ' وآخرين' : '') + '</div>';
    }
    return html;
  }

  function runImport() {
    var st = importState;
    var res = st && st.analysis;
    var hasRows = res && (((res.blocks || []).some(function (b) { return b.records && b.records.length; })) ||
      (res.records && res.records.length));
    if (!hasRows) { toast('لا توجد صفوف صالحة للاستيراد', true); return; }

    try { guardHistoryPush('قبل استيراد بيانات من ملف'); } catch (eH) {}

    var out = importApplyAnalysis(res);
    if (st.includeReview) {
      var rev = importReviewRecords(res);
      out.reviewImported = rev.created + rev.merged + rev.pays;
      out.created += rev.created; out.merged += rev.merged; out.pays += rev.pays;
      out.unmatched += rev.unmatched; out.dupPays += rev.dupPays;
      Object.keys(rev.parts || {}).forEach(function (k) {
        var p = out.parts[k] || (out.parts[k] = { created: 0, merged: 0, pays: 0 });
        var q = rev.parts[k] || {};
        p.created += q.created || 0; p.merged += q.merged || 0; p.pays += q.pays || 0;
      });
    }

    if (!out.created && !out.merged && !out.pays) {
      importStatusHTML('مفيش أي صف اتضاف — ' +
        (out.unmatched ? '(' + out.unmatched + ' سجل غير مرتبط بطرف موجود: ' + esc((out.names || []).join('، ')) + ') ' : '') +
        (out.dupPays ? '(' + out.dupPays + ' سجل موجود بالفعل) ' : '') +
        'راجع اختيار الأعمدة أو نوع البيانات.', 'error');
      return;
    }

    try { renderHomeStats(); } catch (e1) {}
    safeRun(function () { refreshAllViews(); }, 'تحديث الشاشات بعد الاستيراد');

    var msg = importSummaryMsg(out, res);
    if (out.pays) {
      msg += '<br /><button type="button" class="btn btn--ghost btn--sm" data-go="collection" style="margin-top:8px">فتح شاشة التحصيل</button>';
    }

    importClearPreview();
    importStatusHTML('تم الاستيراد ✓ ' + msg, 'ok');
    toast('تم استيراد ' + (out.created + out.merged + out.pays) + ' سجل وكل قسم أخد بياناته ✓');
  }

  /* ملف كامل: كل الأوراق + كل الأقسام جوه كل ورقة، بتحليل واحد وتقرير واحد */
  function runImportAllSheets() {
    var st = importState;
    if (!st || !st.tables || !st.tables.length) return;
    if (typeof NizamImport === 'undefined' || !NizamImport.analyzeDocument) return;

    importStatusHTML('جارٍ تحليل كل الأوراق والأقسام وتوزيعها على أقسامها…', 'busy');
    var tables = st.tables.slice(0);
    var includeReview = !!st.includeReview;

    NizamImport.analyzeDocument(tables).then(function (doc) {
      var hasRows = (doc.blocks || []).some(function (b) { return b.records && b.records.length; });
      if (!hasRows) {
        importStatusHTML('مفيش أي صف اتضاف من أوراق الملف — راجع الأعمدة أو نوع البيانات.', 'error');
        return;
      }

      try { guardHistoryPush('قبل استيراد كل أوراق الملف'); } catch (eH) {}

      var out = importApplyAnalysis(doc);
      if (includeReview) {
        var rev = importReviewRecords(doc);
        out.reviewImported = rev.created + rev.merged + rev.pays;
        out.created += rev.created; out.merged += rev.merged; out.pays += rev.pays;
        out.unmatched += rev.unmatched; out.dupPays += rev.dupPays;
        Object.keys(rev.parts || {}).forEach(function (k) {
          var p = out.parts[k] || (out.parts[k] = { created: 0, merged: 0, pays: 0 });
          var q = rev.parts[k] || {};
          p.created += q.created || 0; p.merged += q.merged || 0; p.pays += q.pays || 0;
        });
      }

      if (!out.created && !out.merged && !out.pays) {
        importStatusHTML('مفيش أي صف اتضاف من أوراق الملف — راجع الأعمدة أو نوع البيانات.', 'error');
        return;
      }

      try { renderHomeStats(); } catch (e1) {}
      safeRun(function () { refreshAllViews(); }, 'تحديث الشاشات بعد الاستيراد');

      var sheetsLine = '<p><b>' + doc.sheets.length + '</b> ورقة، <b>' + doc.scanned + '</b> صف اتفحص، و<b>' +
        (doc.blocks || []).length + '</b> جدول/قسم اتوزّعوا على أقسامهم.</p>';
      importClearPreview();
      importStatusHTML('تم التوزيع ✓ ' + sheetsLine + importSummaryMsg(out, doc), 'ok');
      toast('تم استيراد ' + (out.created + out.merged + out.pays) + ' سجل من ' + doc.sheets.length + ' ورقة ✓');
    }).catch(function (e) {
      importStatusHTML('تعذّر تحليل الملف: ' + esc(e && e.message ? e.message : e), 'error');
    });
  }

  function importSampleFile() {
    if (typeof ExportKit === 'undefined' || !ExportKit.buildXlsx) { toast('محرك التصدير غير محمّل', true); return; }
    var rows = [
      ['اسم العميل', 'رقم التلفون', 'الرقم الاحتياطي', 'العنوان', 'المبلغ الإجمالي', 'المقدم', 'المبلغ الشهري', 'يوم التحصيل', 'تاريخ البدء', 'الحالة', 'ملاحظات'],
      ['محمد أحمد', '01001234567', '01109876543', 'القاهرة - مدينة نصر', 120000, 20000, 5000, 19, '2025-01-15', 'جاري العمل', 'عميل قديم'],
      ['سارة علي', '01211234567', '', 'الجيزة - الدقي', 60000, 0, 2500, 5, '2025-03-01', 'جاري العمل', ''],
      ['خالد حسن', '01098765432', '', 'الإسكندرية', 90000, 10000, '', 1, '2024-11-20', 'مستلم', 'تم التعاقد']
    ];
    try {
      var bytes = ExportKit.buildXlsx([{
        name: 'نموذج العملاء',
        title: 'نموذج استيراد بيانات العملاء',
        subtitle: 'استبدل الصفوف ببياناتك ولا تغيّر أسماء الأعمدة',
        rows: rows,
        widths: [26, 16, 16, 30, 16, 14, 16, 12, 16, 16, 26],
        moneyCols: [4, 5, 6],
        totalRow: false
      }]);
      openExportModal('نموذج-استيراد-العملاء.xlsx', MIME_XLSX, bytes);
    } catch (e) { toast('تعذّر تجهيز النموذج: ' + (e && e.message ? e.message : e), true); }
  }

  var importFileInput = $('#importDataFile');
  if (importFileInput) importFileInput.addEventListener('change', function () {
    var input = this;
    var f = input.files && input.files[0];
    if (!f) return;
    if (typeof NizamImport === 'undefined') {
      importStatusHTML('وحدة قراءة الملفات غير محمّلة — أعد تحميل الصفحة ثم حاول تاني', 'error');
      return;
    }
    importStatusHTML('جارٍ قراءة الملف وتحليل الأعمدة… (' + esc(f.name) + ')', 'busy');
    NizamImport.parseFile(f).then(function (res) {
      /* نختار الورقة اللي فيها جدول عملاء حقيقي — مش أول ورقة بالضرورة */
      var bestIndex = 0, bestScore = -1, bestAuto = null;
      res.tables.forEach(function (t, i) {
        var a = NizamImport.analyze((t && t.rows) || [], { sheetName: (t && t.name) || '' });
        var score = a.records.length + (a.mapping.name != null ? 100 : 0) + (a.mapping.phone != null ? 10 : 0);
        if (score > bestScore) { bestScore = score; bestIndex = i; bestAuto = a; }
      });
      var rows = (res.tables[bestIndex] && res.tables[bestIndex].rows) || [];
      var auto = bestAuto || NizamImport.analyze(rows, { sheetName: (res.tables[bestIndex] && res.tables[bestIndex].name) || '' });
      importState = {
        name: res.name,
        kind: res.kind,
        tables: res.tables,
        tableIndex: bestIndex,
        headerRow: auto.headerRow,
        colFields: importColsFromMapping(auto.mapping),
        modeOverride: '',
        entityOverride: '',
        includeReview: false,
        mapEdited: false,
        result: null,
        analysis: null
      };
      importStatusHTML('تم قراءة <b>' + esc(f.name) + '</b> — ' + res.tables.length + ' ورقة، ' + (rows.length || 0) + ' صف. راجع الأعمدة والمعاينة تحت قبل الإضافة.', 'ok');
      var reset = $('#importDataReset');
      if (reset) reset.hidden = false;
      renderImportPreview();
    }).catch(function (e) {
      importState = null;
      importStatusHTML('تعذّر قراءة الملف: ' + esc(e && e.message ? e.message : e), 'error');
      renderImportPreview();
    }).then(function () { try { input.value = ''; } catch (e2) {} });
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !importState) return;
    if (t.id === 'importSheet') {
      importState.tableIndex = Number(t.value) || 0;
      importState.mapEdited = false;
      var rows = (importState.tables[importState.tableIndex] || {}).rows || [];
      var sheetName = (importState.tables[importState.tableIndex] || {}).name || '';
      var auto = NizamImport.analyze(rows, { sheetName: sheetName });
      if (importState.entityOverride) auto = NizamImport.analyze(rows, { sheetName: sheetName, entity: importState.entityOverride });
      importState.headerRow = auto.headerRow;
      importState.colFields = importColsFromMapping(auto.mapping);
      renderImportPreview();
      return;
    }
    if (t.id === 'importEntity') {
      importState.entityOverride = t.value === 'customers' || t.value === 'suppliers' || t.value === 'partners' ? t.value : '';
      importState.mapEdited = false;
      var eRows = (importState.tables[importState.tableIndex] || {}).rows || [];
      var eName = (importState.tables[importState.tableIndex] || {}).name || '';
      var eOpts = { sheetName: eName };
      if (importState.entityOverride) eOpts.entity = importState.entityOverride;
      var ea = NizamImport.analyze(eRows, eOpts);
      importState.colFields = importColsFromMapping(ea.mapping);
      importState.modeOverride = '';
      renderImportPreview();
      return;
    }
    if (t.id === 'importHeaderRow') {
      var n = parseInt(t.value, 10);
      if (!(n >= 0)) return;
      importState.headerRow = n >= 1 ? n - 1 : -1;
      importState.mapEdited = false;
      var tRows = (importState.tables[importState.tableIndex] || {}).rows || [];
      var hOpts = { headerRow: importState.headerRow, sheetName: (importState.tables[importState.tableIndex] || {}).name || '' };
      if (importState.entityOverride) hOpts.entity = importState.entityOverride;
      var a2 = NizamImport.analyze(tRows, hOpts);
      importState.colFields = importColsFromMapping(a2.mapping);
      renderImportPreview();
      return;
    }
    if (t.id === 'importMode') {
      importState.modeOverride = t.value === 'customers' || t.value === 'payments' ? t.value : '';
      renderImportPreview();
      return;
    }
    if (t.id === 'importIncludeReview') {
      importState.includeReview = !!t.checked;
      renderImportPreview();
      return;
    }
    if (t.getAttribute && t.getAttribute('data-import-map') !== null) {
      var col = Number(t.getAttribute('data-import-map'));
      if (t.value) importState.colFields[col] = t.value;
      else delete importState.colFields[col];
      importState.mapEdited = true;
      renderImportPreview();
    }
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#importApplyBtn')) { runImport(); return; }
    if (t.closest('#importAllSheetsBtn')) { runImportAllSheets(); return; }
    if (t.closest('#importDataSample')) { importSampleFile(); return; }
    if (t.closest('#importDataReset')) {
      importState = null;
      var reset = $('#importDataReset');
      if (reset) reset.hidden = true;
      var prev = $('#importDataPreview');
      if (prev) prev.innerHTML = '';
      importStatusHTML('', 'ok');
    }
  });

  /* ============================================================
     المخازن — دواخل (وارد) / خوارج (صادر) / مرتجع + رصيد كل بضاعة + إشعار نقص
     مرتبطة: المورد يتسجل حركته في بروفايله، والعميل والشريك كذلك.
     ============================================================ */
  var KEY_STORES = 'app_stores';

  var DEFAULT_STORE_NAME = 'المخزن الأساسي';

  /* تطبيع البيانات: مخازن بأسماء + حركات كل حركة ليها مخزن */
  function normStores(v) {
    var docs = [], names = [];
    if (Array.isArray(v)) docs = safeList(v, []);
    else if (v && typeof v === 'object') {
      docs = safeList(v.docs, []);
      if (Array.isArray(v.stores)) {
        v.stores.forEach(function (n) {
          n = String(n || '').trim();
          if (n && names.indexOf(n) === -1) names.push(n);
        });
      }
    }
    if (!names.length) {
      docs.forEach(function (d) {
        var s = String(d.store || '').trim();
        if (s && names.indexOf(s) === -1) names.push(s);
      });
    }
    if (!names.length) names = [DEFAULT_STORE_NAME];
    docs.forEach(function (d, i) {
      var s = String(d.store || '').trim();
      if (!s || names.indexOf(s) === -1) d.store = names[0];
      /* معرّف ثابت لكل حركة — الحذف بيه ما يتلغبطش مع الفلترة */
      if (!d.id) d.id = 'st' + String(d.date || '') + '|' + i + '|' + String(d.item || '').slice(0, 8);
    });
    return { stores: names, docs: docs };
  }

  function getStores() {
    try {
      var raw = localStorage.getItem(KEY_STORES);
      var v = raw ? JSON.parse(raw) : null;
      return normStores(v);
    } catch (e) {}
    return { stores: [DEFAULT_STORE_NAME], docs: [] };
  }
  function saveStores(v) {
    putRaw(KEY_STORES, JSON.stringify(normStores(v)));
  }
  function getStoreNames() { return getStores().stores; }
  /* حركات مخزن معيّن — أو كل المخازن لو مفيش تحديد */
  function storeDocs(store) {
    var s = String(store || '').trim();
    var all = getStores().docs;
    if (!s || s === 'all') return all;
    return all.filter(function (d) { return String(d.store || '').trim() === s; });
  }

  function storeTotals(store) {
    var res = { inQty: 0, outQty: 0, retQty: 0, amtIn: 0, amtOut: 0, amtRet: 0, count: 0 };
    storeDocs(store).forEach(function (d) {
      var q = Number(d.qty || 0), a = Number(d.total || 0);
      res.count++;
      if (d.type === 'in') { res.inQty += q; res.amtIn += a; }
      else if (d.type === 'out') { res.outQty += q; res.amtOut += a; }
      else { res.retQty += q; res.amtRet += a; }
    });
    res.netQty = res.inQty + res.retQty - res.outQty;
    res.netAmt = res.amtIn + res.amtRet - res.amtOut;
    return res;
  }

  function storeItemBalance(name, store) {
    var b = 0;
    var nm = String(name || '').trim();
    storeDocs(store).forEach(function (d) {
      if (String(d.item || '').trim() !== nm) return;
      var q = Number(d.qty || 0);
      if (d.type === 'out') b -= q; else b += q;
    });
    return b;
  }

  function storeItems(store) {
    var seen = {}, out = [];
    storeDocs(store).forEach(function (d) {
      var nm = String(d.item || '').trim();
      if (nm && !seen[nm]) { seen[nm] = true; out.push(nm); }
    });
    return out;
  }

  function storeShortages(store) {
    var bad = [];
    storeItems(store).forEach(function (nm) {
      var b = storeItemBalance(nm, store);
      if (b <= 0) bad.push({ item: nm, bal: b });
    });
    return bad;
  }

  /* حركات المخازن المرتبطة بطرف معيّن — تظهر في بروفايله */
  function storeOpsFor(partyType, partyName) {
    var nm = String(partyName || '').trim();
    if (!nm) return [];
    return storeDocs().filter(function (d) {
      return d.partyType === partyType && String(d.partyName || '').trim() === nm;
    }).map(function (d) {
      return {
        date: d.date, type: d.type, item: d.item, qty: Number(d.qty || 0),
        price: Number(d.price || 0), total: Number(d.total || 0),
        work: d.work || '', note: d.note || ''
      };
    }).sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
  }

  var STORE_LABEL = { in: 'دواخل', out: 'خوارج', return: 'مرتجع' };

  var storeFilter = 'all';   /* المخزن المُختار للعرض */

  /* شرائح المخازن + قوائم الاختيار (الفلتر / نموذج الحركة / وجهة المورد) */
  function renderStoreChips() {
    var names = getStoreNames();
    var box = $('#storeChips');
    if (box) {
      box.innerHTML = names.map(function (nm) {
        var cnt = storeDocs(nm).length;
        return '<span class="store-chip' + (storeFilter === nm ? ' is-on' : '') + '" data-store-pick="' + esc(nm) + '">' +
          esc(nm) + ' <small>(' + cnt + ')</small>' +
          '<button type="button" data-store-del="' + esc(nm) + '" title="حذف المخزن">&times;</button></span>';
      }).join('');
    }
    var opts = names.map(function (nm) { return '<option value="' + esc(nm) + '">' + esc(nm) + '</option>'; }).join('');
    var flt = $('#storeFilter');
    if (flt) {
      var cur = storeFilter;
      flt.innerHTML = '<option value="all">كل المخازن</option>' + opts;
      flt.value = (cur && (cur === 'all' || names.indexOf(cur) > -1)) ? cur : 'all';
      storeFilter = flt.value;
    }
    ['#storePick', '#supStorePick'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      var keep = el.value;
      el.innerHTML = opts;
      if (keep && names.indexOf(keep) > -1) el.value = keep;
    });
  }

  /* إضافة مخزن جديد بالاسم */
  function addStore(name) {
    name = String(name || '').trim();
    if (!name) { toast('اكتب اسم المخزن الأول', true); return false; }
    if (name.length > 40) { toast('اسم المخزن طويل — 40 حرف كحد أقصى', true); return false; }
    var v = getStores();
    if (v.stores.indexOf(name) > -1) { toast('المخزن «' + name + '» موجود بالفعل', true); return false; }
    v.stores.push(name);
    saveStores(v);
    storeFilter = name;
    renderStoreChips();
    renderStores();
    toast('اتضاف المخزن «' + name + '» ✓ — اختاره في نموذج الحركة');
    try { document.dispatchEvent(new CustomEvent('nizam:stores-changed', { detail: { type: 'add', name: name } })); } catch (e) {}
    return true;
  }

  /* حذف مخزن: حركاته تتنقل لأول مخزن متبقي حتى لا تضيع */
  function deleteStore(name) {
    var v = getStores();
    if (v.stores.length <= 1) { toast('لازم يفضل مخزن واحد على الأقل', true); return; }
    var idx = v.stores.indexOf(name);
    if (idx === -1) return;
    v.stores.splice(idx, 1);
    var move = v.stores[0];
    v.docs.forEach(function (d) { if (String(d.store || '').trim() === name) d.store = move; });
    saveStores(v);
    if (storeFilter === name) storeFilter = 'all';
    renderStoreChips();
    renderStores();
    toast('اتحذف مخزن «' + name + '» — حركاته اتنقلت لـ «' + move + '»');
    try { document.dispatchEvent(new CustomEvent('nizam:stores-changed', { detail: { type: 'delete', name: name, target: move } })); } catch (e) {}
  }

  function renderStoreSummary() {
    var box = $('#storeSummary');
    if (!box) return;
    var t = storeTotals(storeFilter);
    var inStore = storeFilter && storeFilter !== 'all';
    box.innerHTML =
      '<div class="summary__box summary__box--in"><small>إجمالي الدواخل (وارد)</small><b>' + money(t.amtIn) + '</b><span>' + t.inQty + ' كمية</span></div>' +
      '<div class="summary__box summary__box--out"><small>إجمالي الخوارج (صادر)</small><b>' + money(t.amtOut) + '</b><span>' + t.outQty + ' كمية</span></div>' +
      '<div class="summary__box"><small>إجمالي المرتجع</small><b>' + money(t.amtRet) + '</b><span>' + t.retQty + ' كمية</span></div>' +
      '<div class="summary__box summary__box--net"><small>المتبقي ' + (inStore ? 'في «' + esc(storeFilter) + '»' : 'في كل المخازن') + '</small><b>' + money(t.netAmt) + '</b><span>' + t.netQty + ' كمية</span></div>';
  }

  function renderStoreTable() {
    var tbody = $('#storeTbody');
    if (!tbody) return;
    var docs = storeDocs(storeFilter).slice().reverse();  /* الأحدث أولاً */
    var html = docs.map(function (d, n) {
      var lbl = STORE_LABEL[d.type] || d.type;
      var clsIn = d.type === 'in' ? 'tag--in' : 'tag--out';
      if (d.type === 'return') clsIn = 'tag--in';
      return '<tr>' +
        '<td>' + (n + 1) + '</td>' +
        '<td>' + esc(formatDate(d.date)) + '</td>' +
        '<td>' + esc(d.store || '—') + '</td>' +
        '<td><span class="tag ' + clsIn + '">' + esc(lbl) + '</span></td>' +
        '<td>' + esc(d.item || '—') + '</td>' +
        '<td>' + esc(d.qty) + '</td>' +
        '<td>' + money(d.price) + '</td>' +
        '<td class="amount ' + (d.type === 'out' ? 'neg' : 'pos') + '">' + (d.type === 'out' ? '- ' : '+ ') + money(d.total) + '</td>' +
        '<td>' + esc(d.partyName || '—') + '<small style="color:var(--muted)"> (' + esc(d.partyType === 'supplier' ? 'مورد' : d.partyType === 'customer' ? 'عميل' : 'شريك') + ')</small></td>' +
        '<td>' + esc(d.work || '—') + '</td>' +
        '<td class="cell-note">' + esc(d.note || '—') + '</td>' +
        '<td class="col-cell"><button type="button" class="btn btn--ghost btn--sm btn--danger" data-del-store="' + esc(d.id || '') + '">حذف</button></td>' +
        '</tr>';
    });
    if (!docs.length) {
      html = ['<tr><td colspan="12" style="text-align:center;color:var(--muted);padding:26px">لا توجد حركات ' +
        (storeFilter && storeFilter !== 'all' ? 'في «' + esc(storeFilter) + '»' : 'مخزن') +
        ' بعد — أضف أول حركة من النموذج أعلاه (دواخل للبضاعة الجديدة، خوارج للبيع، مرتجع للإرجاع).</td></tr>'];
    }
    tbody.innerHTML = html;
    var cnt = $('#storeCount');
    if (cnt) cnt.textContent = docs.length + ' حركة';
  }

  /* كل الحساب للصفحة: الملخص + الجدول + إشعار النقص */
  function renderStores() {
    renderStoreSummary();
    renderStoreTable();
    renderStoreChips();
    var sup = $('#storeShortagePanel');
    var txt = $('#storeShortageText');
    if (sup && txt) {
      var bad = storeShortages(storeFilter);
      if (bad.length) {
        sup.hidden = false;
        txt.innerHTML = '<b>في نقص في عناصر المخزون دي:</b> ' +
          bad.map(function (x) {
            return esc(x.item) + ' (المتبقي: ' + x.bal + ')';
          }).join('، ') +
          ' — انتبه لأن الخوارج كانت أعلى من الدواخل على الصنف. أضف «دواخل» جديدة أو راجع الخوارج.';
      } else {
        sup.hidden = true;
        txt.textContent = '';
      }
    }
  }

  function storePartyNames(type) {
    if (type === 'supplier') return getSuppliers().map(function (s) { return s.name; });
    if (type === 'customer') return getCustomers().map(function (c) { return c.name; });
    return getPartners().map(function (p) { return p.name; });
  }

  /* شغلانات الطرف المختار — تختار من الموجود أو تكتب شغلانة جديدة */
  function partyWorks(type, name) {
    var nm = String(name || '').trim();
    var out = [], seen = {};
    var add = function (w) {
      w = String(w || '').trim();
      if (!w || seen[w]) return;
      seen[w] = true; out.push(w);
    };
    if (!nm) return out;
    var byName = function (list) {
      return (list || []).filter(function (x) { return String(x.name || '').trim() === nm; })[0];
    };
    if (type === 'customer') {
      var c = byName(getCustomers());
      if (c) {
        (c.sends || []).forEach(function (s) { add(s.work); });
        (c.storeSends || []).forEach(function (s) { add(s.work); });
        (c.works || []).forEach(function (w) { add(typeof w === 'string' ? w : (w && w.name)); });
      }
    } else if (type === 'supplier') {
      var s = byName(getSuppliers());
      if (s) (s.tx || []).forEach(function (t) { add(t.work); });
    } else {
      var p = byName(getPartners());
      if (p) (p.storeTakes || []).forEach(function (t) { add(t.work); });
    }
    return out;
  }

  /* تسجيل الشغلانة الجديدة عند الطرف حتى تظهر له بعد كده */
  function registerPartyWork(doc) {
    try {
      var w = String(doc.work || '').trim();
      if (!w || !doc.partyName || doc.partyType !== 'customer') return;
      var cs = getCustomers();
      var i = cs.map(function (c) { return String(c.name || '').trim(); }).indexOf(String(doc.partyName).trim());
      if (i === -1) return;
      var ws = Array.isArray(cs[i].works) ? cs[i].works.slice() : [];
      if (ws.indexOf(w) === -1) {
        ws.push(w);
        cs[i].works = ws;
        saveCustomers(cs);
      }
    } catch (e) {}
  }

  function fillStoreWorkList() {
    var wl = $('#storeWorkList');
    if (!wl) return;
    var pt = $('#storePartyType'), pn = $('#storePartyName');
    var list = partyWorks(pt ? pt.value : 'customer', pn ? pn.value : '');
    wl.innerHTML = list.map(function (w) { return '<option value="' + esc(w) + '"></option>'; }).join('');
  }

  function fillStoreSuggests() {
    var sel = $('#storePartyType');
    var t = sel ? sel.value : 'supplier';
    var dl = $('#storePartyList');
    if (dl) {
      dl.innerHTML = storePartyNames(t).filter(Boolean).map(function (nm) {
        return '<option value="' + esc(nm) + '"></option>';
      }).join('');
    }
    var it = $('#storeItemList');
    if (it) {
      it.innerHTML = storeItems($('#storePick') ? $('#storePick').value : '').map(function (nm) {
        return '<option value="' + esc(nm) + '"></option>';
      }).join('');
    }
    var it2 = $('#storeItemListStore');
    if (it2) {
      it2.innerHTML = storeItems($('#supStorePick') ? $('#supStorePick').value : '').map(function (nm) {
        return '<option value="' + esc(nm) + '"></option>';
      }).join('');
    }
    if (window.WarehouseCatalog) {
      try {
        var storeNow = $('#storePick') ? $('#storePick').value : '';
        var storeNow2 = $('#supStorePick') ? $('#supStorePick').value : '';
        if (it) it.innerHTML += window.WarehouseCatalog.itemOptions(storeNow);
        if (it2) it2.innerHTML += window.WarehouseCatalog.itemOptions(storeNow2);
        [it, it2].forEach(function (dl) {
          if (!dl) return;
          var seen = {};
          Array.prototype.slice.call(dl.querySelectorAll('option')).forEach(function (op) {
            if (seen[op.value]) { if (op.parentNode) op.parentNode.removeChild(op); }
            else seen[op.value] = 1;
          });
        });
      } catch (e) {}
    }
    fillStoreWorkList();
    renderStoreChips();
  }

  /* إظهار/إخفاء حقول الدفع حسب النوع والطرف */
  function toggleStorePayFields() {
    var f = $('#storeForm');
    if (!f) return;
    var typ = f.elements.type.value;
    var party = f.elements.partyType.value;
    var pw = $('#storePaidWrap'), rw = $('#storeRefundWrap');
    if (pw) pw.hidden = !(typ === 'in' && party === 'supplier');
    if (rw) rw.hidden = !(typ === 'return' && party === 'supplier');
  }

  function updateStoreCalc() {
    var f = $('#storeForm');
    if (!f) return;
    var qty = parseFloat(f.elements.qty.value) || 0;
    var price = parseFloat(f.elements.price.value) || 0;
    f.elements.storeTotal.value = money(qty * price);
    var item = String(($('#storeItem') || {}).value || '').trim();   /* f.elements.item دالة مش حقل! */
    var store = f.elements.store ? f.elements.store.value : '';
    var bal = item ? storeItemBalance(item, store) : 0;
    var typ = f.elements.type.value;
    if (item && typ === 'in') bal = bal + qty;
    else if (item && (typ === 'out' || typ === 'return')) bal = bal - qty;
    f.elements.storeItemBalance.value = bal + (item ? ' كمية من «' + item + '»' : '');
  }

  /* حركة يفعلها كل نوع: هي تحسب على المورد أو العميل والشريك في بروفايله تلقائياً */
  function storeLinkToParty(doc) {
    try {
      /* مرتجع بضاعة للعميل: يقلل المستحق عليه في بروفايله */
      if (doc.type === 'return' && doc.partyType === 'customer' && doc.partyName) {
        var crs = getCustomers();
        var cri = crs.map(function (c) { return String(c.name || '').trim(); }).indexOf(String(doc.partyName).trim());
        if (cri > -1) {
          crs[cri].storeSends = (crs[cri].storeSends || []).concat([{
            date: doc.date, item: doc.item, qty: doc.qty, price: doc.price, total: doc.total,
            work: doc.work || '', note: doc.note || '', via: 'stores',
            kind: 'return', storeDocId: doc.id || ''
          }]);
          saveCustomers(crs);
        }
      }
      /* مرتجع بضاعة لمورد: يقلل اللي علينا له */
      if (doc.type === 'return' && doc.partyType === 'supplier' && doc.partyName) {
        var srs = getSuppliers();
        var sri = srs.map(function (s) { return String(s.name || '').trim(); }).indexOf(String(doc.partyName).trim());
        if (sri > -1) {
          srs[sri].tx = (srs[sri].tx || []).concat([{
            date: doc.date, no: '',
            desc: 'مرتجع بضاعة (المخازن): ' + doc.item + ' — كمية ' + doc.qty,
            incoming: -Math.abs(Number(doc.total || 0)), paid: 0, via: 'stores', storeDocId: doc.id || ''
          }]);
          saveSuppliers(srs);
        }
      }
      if (doc.type === 'in' && doc.partyType === 'supplier' && doc.partyName) {
        var sups = getSuppliers();
        var si = sups.map(function (s) { return String(s.name || '').trim(); }).indexOf(String(doc.partyName).trim());
        if (si > -1) {
          sups[si].tx = (sups[si].tx || []).concat([{
            date: doc.date, no: '',
            desc: 'توريد بضاعة (المخازن): ' + doc.item + ' — كمية ' + doc.qty,
            incoming: Number(doc.total || 0), paid: 0, via: 'stores', storeDocId: doc.id || ''
          }]);
          saveSuppliers(sups);
        }
      }
      if (doc.type === 'out' && doc.partyType === 'customer' && doc.partyName) {
        var cs = getCustomers();
        var ci = cs.map(function (c) { return String(c.name || '').trim(); }).indexOf(String(doc.partyName).trim());
        if (ci > -1) {
          cs[ci].storeSends = (cs[ci].storeSends || []).concat([{
            date: doc.date, item: doc.item, qty: doc.qty, total: doc.total,
            work: doc.work || '', note: doc.note || '', via: 'stores', storeDocId: doc.id || ''
          }]);
          saveCustomers(cs);
        }
      }
      if (doc.type === 'out' && doc.partyType === 'partner' && doc.partyName) {
        var pts = getPartners();
        var pi = pts.map(function (p) { return String(p.name || '').trim(); }).indexOf(String(doc.partyName).trim());
        if (pi > -1) {
          pts[pi].storeTakes = (pts[pi].storeTakes || []).concat([{
            date: doc.date, item: doc.item, qty: doc.qty, total: doc.total,
            work: doc.work || '', note: doc.note || '', via: 'stores', storeDocId: doc.id || ''
          }]);
          savePartners(pts);
        }
      }
    } catch (e) {}
  }

  /* حذف حركة مخزن: يشيل أثرها من حساب الطرف المربوط بها (مايفضلش قيد يتيمه) */
  function unlinkStoreFromParty(doc) {
    if (!doc || !doc.partyName) return;
    var name = String(doc.partyName).trim();
    var item = String(doc.item || '').trim();
    var date = String(doc.date || '');
    var same = function (r) {
      if (doc.id && r.storeDocId) return String(r.storeDocId) === String(doc.id);
      return String(r.date || '') === date && String(r.desc || '').indexOf(item) > -1;
    };
    if (doc.partyType === 'supplier') {
      var sups = getSuppliers();
      var si = sups.map(function (s) { return String(s.name || '').trim(); }).indexOf(name);
      if (si > -1) {
        sups[si].tx = (sups[si].tx || []).filter(function (t) { return t.via !== 'stores' || !same(t); });
        saveSuppliers(sups);
      }
    } else if (doc.partyType === 'customer') {
      var cs = getCustomers();
      var ci = cs.map(function (c) { return String(c.name || '').trim(); }).indexOf(name);
      if (ci > -1) {
        cs[ci].storeSends = (cs[ci].storeSends || []).filter(function (r) {
          if (doc.id && r.storeDocId) return String(r.storeDocId) !== String(doc.id);
          return !(String(r.date || '') === date && String(r.item || '') === item);
        });
        saveCustomers(cs);
      }
    } else if (doc.partyType === 'partner') {
      var pts = getPartners();
      var pi = pts.map(function (p) { return String(p.name || '').trim(); }).indexOf(name);
      if (pi > -1) {
        pts[pi].storeTakes = (pts[pi].storeTakes || []).filter(function (r) {
          if (doc.id && r.storeDocId) return String(r.storeDocId) !== String(doc.id);
          return !(String(r.date || '') === date && String(r.item || '') === item);
        });
        savePartners(pts);
      }
    }
  }

  /* أثر المبلغ على الحساب: دفع للمورد يقلّل الباقي، والمرتجع النقدي يرجّع فلوس */
  function applyStoreMoney(doc) {
    try {
      if (doc.partyType !== 'supplier' || !doc.partyName) return;
      var paid = Number(doc.paid || 0), refund = Number(doc.refund || 0);
      if (!(paid > 0) && !(refund > 0)) return;
      var sups = getSuppliers();
      var si = sups.map(function (s) { return String(s.name || '').trim(); }).indexOf(String(doc.partyName).trim());
      if (si === -1) return;
      var tx = (sups[si].tx || []).slice();
      if (paid > 0) {
        tx.push({ date: doc.date, no: '', desc: 'دفعة مع بضاعة «' + doc.item + '» (المخازن)', incoming: 0, paid: paid, via: 'stores', storeDocId: doc.id || '' });
      }
      if (refund > 0) {
        tx.push({ date: doc.date, no: '', desc: 'مرتجع بفلوس مع «' + doc.item + '» (المخازن)', incoming: -refund, paid: 0, via: 'stores', storeDocId: doc.id || '' });
      }
      tx.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
      sups[si].tx = tx;
      saveSuppliers(sups);
    } catch (e) {}
  }

  var storeForm = $('#storeForm');
  if (storeForm) {
    storeForm.addEventListener('input', updateStoreCalc);
    storeForm.addEventListener('change', function () {
      fillStoreSuggests();
      updateStoreCalc();
    });
    storeForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#storeError');
      var fail = function (m) { if (err) { err.textContent = m; err.hidden = false; } };
      var f = storeForm.elements;
      var date = f.date.value;
      var type = ['in', 'out', 'return'].indexOf(f.type.value) > -1 ? f.type.value : 'in';
      var item = String(($('#storeItem') || {}).value || '').trim();   /* الحقل اسمه item و f.item دالة HTMLCollection */
      var qty = parseFloat(f.qty.value);
      var price = parseFloat(f.price.value);
      var store = f.store ? String(f.store.value || '').trim() : '';
      var paid = f.paid ? (parseFloat(f.paid.value) || 0) : 0;
      var refund = f.refund ? (parseFloat(f.refund.value) || 0) : 0;
      var partyType = f.partyType.value;
      var partyName = String(f.partyName.value || '').trim();
      var work = String(f.work.value || '').trim();
      var note = String(f.note.value || '').trim();

      var miss = [];
      if (!date) miss.push('التاريخ');
      if (!store) miss.push('المخزن');
      if (!item) miss.push('اسم البضاعة');
      if (!(qty > 0)) miss.push('الكمية');
      if (!(price >= 0)) miss.push('السعر');
      if (!partyName) miss.push('اسم الطرف');
      if (paid < 0) miss.push('المبلغ المدفوع');
      if (refund < 0) miss.push('مبلغ المرتجع');
      if (paid > 0 && type !== 'in') miss.push('الدفع بس مع «دواخل»');
      if (refund > 0 && type !== 'return') miss.push('المرتجع النقدي بس مع «مرتجع»');
      if (miss.length) return fail('الرجاء إدخال: ' + miss.join('، '));
      if (err) err.hidden = true;

      var total = Math.round(qty * price);
      var v = getStores();
      var docs = v.docs;
      var doc = {
        id: 'st' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        date: date, type: type, item: item, qty: qty, price: price, total: total,
        partyType: partyType, partyName: partyName, work: work, note: note,
        store: store, paid: paid, refund: refund
      };
      docs.push(doc);
      saveStores(v);
      storeLinkToParty(doc);
      applyStoreMoney(doc);
      registerPartyWork(doc);

      storeForm.reset();
      f.date.value = todayISO();
      f.type.value = type;
      fillStoreSuggests();
      toggleStorePayFields();
      updateStoreCalc();
      renderStores();
      try { document.dispatchEvent(new CustomEvent('nizam:store-data-changed')); } catch (e) {}
      var lbl = STORE_LABEL[type] || type;
      var extra = '';
      if (paid > 0) extra = ' — واتسجّل دفع ' + money(paid) + ' للمورد';
      if (refund > 0) extra = ' — واتسجّل مرتجع نقدي ' + money(refund);
      toast('تم تسجيل ' + lbl + ' «' + item + '» في «' + store + '» بكمية ' + qty + ' وبتتعلق بـ ' + partyName + ' في بروفايله' + extra + ' ✓');
    });

    /* إظهار/إخفاء حقول الدفع مع تغيير النوع أو الطرف أو المخزن */
    storeForm.addEventListener('change', toggleStorePayFields);
    toggleStorePayFields();
  }

  /* أزرار: إضافة مخزن / فلتر من الشريط / حذف مخزن */
  var addStoreBtn = $('#addStoreBtn');
  if (addStoreBtn) addStoreBtn.addEventListener('click', function () {
    var inp = $('#newStoreName');
    if (addStore(inp ? inp.value : '')) { if (inp) inp.value = ''; }
  });
  var newStoreName = $('#newStoreName');
  if (newStoreName) newStoreName.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); if (addStoreBtn) addStoreBtn.click(); }
  });
  var storeFilterSel = $('#storeFilter');
  if (storeFilterSel) storeFilterSel.addEventListener('change', function () {
    storeFilter = this.value || 'all';
    renderStoreChips();
    renderStores();
  });
  document.addEventListener('click', function (e) {
    var pick = e.target && e.target.closest ? e.target.closest('[data-store-pick]') : null;
    if (pick && !e.target.closest('[data-store-del]')) {
      storeFilter = pick.getAttribute('data-store-pick') || 'all';
      renderStoreChips();
      renderStores();
      return;
    }
    var del = e.target && e.target.closest ? e.target.closest('[data-store-del]') : null;
    if (del) {
      var nm = del.getAttribute('data-store-del');
      if (!nm) return;
      openConfirm({
        title: 'حذف مخزن',
        message: 'هل تريد حذف المخزن «' + nm + '»؟ حركاته هتتنقل لمخزن تاني وما هتضيعش.',
        yes: 'نعم، حذف', no: 'تراجع',
        onYes: function () { deleteStore(nm); }
      });
    }
  });

  /* حذف حركة مخزن — بتفسخ كذلك الرابط عند الطرف إن وجد */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-del-store]');
    if (!b) return;
    var id = b.getAttribute('data-del-store');
    var vv = getStores();
    var idx = -1;
    vv.docs.forEach(function (d, i) { if (String(d.id || '') === String(id)) idx = i; });
    if (idx === -1) return;
    var target = vv.docs[idx];
    openConfirm({
      title: 'حذف حركة مخزن',
      message: 'هل تريد حذف حركة «' + (target.item || '') + '» نهائياً؟ هيتشال أثرها من حساب الطرف كذلك.',
      yes: 'نعم، حذف', no: 'تراجع', password: true,
      onYes: function () {
        var v2 = getStores();
        var gi = -1;
        v2.docs.forEach(function (d, i) { if (String(d.id || '') === String(id)) gi = i; });
        if (gi === -1) return;
        var gone = v2.docs[gi];
        v2.docs.splice(gi, 1);
        saveStores(v2);
        try { unlinkStoreFromParty(gone); } catch (e) {}
        renderStores();
        try { document.dispatchEvent(new CustomEvent('nizam:store-data-changed')); } catch (e) {}
        toast('تم حذف حركة المخزن مع أثرها في حساب الطرف');
      }
    });
  });

  /* أعمدة الحساب في المخزن مع تنبيهاً بالأعلى عندما يكون العنصر ناقصاً */

  /* ---------- 6) التصدير: تقارير المخازن + إصدار إعادة الهيكلة ---------- */
  function reportStores() {
    var docs = storeDocs().slice().reverse();
    var rows = docs.map(function (d) {
      return [
        formatDate(d.date),
        STORE_LABEL[d.type] || d.type,
        d.item || '',
        Number(d.qty || 0),
        Number(d.price || 0),
        Number(d.total || 0),
        (d.partyName || '') + ' (' + (d.partyType === 'supplier' ? 'مورد' : d.partyType === 'customer' ? 'عميل' : 'شريك') + ')',
        d.work || '',
        d.note || ''
      ];
    });
    var t = storeTotals();
    var short = storeShortages();
    /* ملخص إجمالي + الأصناف تقريباً مع الرصيد */
    var items = storeItems().map(function (nm) {
      var b = storeItemBalance(nm);
      var hi = 0, lo = 0;
      storeDocs().forEach(function (d) {
        if (String(d.item || '').trim() !== nm) return;
        if (d.type === 'in') hi += Number(d.qty || 0); else lo += Number(d.qty || 0);
      });
      return [nm, b > 0 ? 'متوفر' : (b === 0 ? 'رجع صفر' : 'نقص!'), b, hi, lo];
    });
    rows.push(['—', '—', '—', '—', '—', '—', '—', '—', '—']);
    rows.push(['إجمالي الدواخل', '', '', t.inQty, '', t.amtIn, '', '', '']);
    rows.push(['إجمالي الخوارج', '', '', t.outQty, '', t.amtOut, '', '', '']);
    rows.push(['إجمالي المرتجع', '', '', t.retQty, '', t.amtRet, '', '', '']);
    rows.push(['المتبقي في المخزن', '', '', t.netQty, '', t.netAmt, '', '', '']);
    if (short.length) rows.push(['تنبيه نقص في: ' + short.map(function (s) { return s.item; }).join('، '), '', '', '', '', '', '', '', '']);
    return {
      title: 'المخازن — دواخل وخوارج ومرتجع',
      subtitle: (docs.length) + ' حركة — المتبقي في المخزن ' + money(t.netAmt) + ' (' + t.netQty + ' كمية)',
      columns: ['التاريخ', 'النوع', 'البضاعة', 'الكمية', 'السعر للوحدة', 'الإجمالي', 'الطرف', 'الشغلانة', 'ملاحظة'],
      rows: rows,
      moneyCols: [4, 5],
      totalRow: false,
      summary: [
        { label: 'المتبقي في المخزن', value: money(t.netAmt) },
        { label: 'إجمالي الدواخل', value: money(t.amtIn) },
        { label: 'إجمالي الخوارج', value: money(t.amtOut) },
        { label: 'إجمالي المرتجع', value: money(t.amtRet) }
      ]
    };
  }

  /* ورقة إجمالي الأصناف (رصيد كل بضاعة) — للتصدير المنظّم */
  function reportStoresItems() {
    var items = storeItems();
    var rows = items.map(function (nm) {
      var b = storeItemBalance(nm);
      var hi = 0, lo = 0;
      storeDocs().forEach(function (d) {
        if (String(d.item || '').trim() !== nm) return;
        if (d.type === 'in') hi += Number(d.qty || 0); else lo += Number(d.qty || 0);
      });
      return [nm, hi, lo, b, b <= 0 ? '⚠ نقص' : 'متوفر'];
    });
    return {
      title: 'رصيد المخازن لكل بضاعة',
      subtitle: 'كمية الدواخل والخوارج لكل صنف مع الرصيد المتبقي والحالة',
      columns: ['البضاعة', 'دخلت', 'خرجت', 'متبقٍ', 'الحالة'],
      rows: rows,
      moneyCols: [],
      totalRow: false,
      summary: [
        { label: 'عدد الأصناف', value: String(items.length) },
        { label: 'المتبقي إجمالي', value: String(storeTotals().netQty) + ' كمية' }
      ]
    };
  }

  /* ---------- الإقلاع ---------- */
  /* كل خطوة في try: فشل أي رسم أولي ما يمنعش فتح الشاشة الرئيسية
     (دي كانت سبب «الشاشة الفاضية» — خطوة واحدة بتوقّع الباقي كله). */
  var bootFailed = [];
  function bootStep(run, label) {
    try { run(); } catch (e) {
      bootFailed.push(label);
      try { console.error('فشل الإقلاع في «' + label + '»: ' + (e && e.message ? e.message : e)); } catch (e2) {}
    }
  }
  bootStep(function () { installOpsHook(); }, 'سجل العمليات');
  bootStep(function () { guardBoot(); }, 'حارس البيانات');
  bootStep(function () { repairStorage(); }, 'فحص التخزين');
  bootStep(function () { mirrorBoot(); }, 'النسخة الداخلية');
  bootStep(function () {
    renderHomeStats();
    renderCustomers();
    renderLedger();
    renderLedgerSummary();
  }, 'الرسم الأولي');
  try {
    showView('home');
  } catch (e) {
    try { console.error('فشل فتح الرئيسية: ' + (e && e.message ? e.message : e)); } catch (e2) {}
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-home'); });
  }
  /* لو الأدمن قفل الرئيسية نفسها، نطلب كلمة مرورها عند الإقلاع */
  try {
    if (isSectionLocked('home') && !unlocked.home) openPasswordModal('home');
  } catch (eLockHome) {}
  /* علامة للمراقب: الإقلاع وصل للنهاية */
  try { window.__appBooted = true; } catch (e) {}
  if (guardHealed.length) {
    toast('تم استرجاع بيانات كانت اختفت: ' + guardHealed.join('، ') + ' ✓', false);
  }
  if (bootFailed.length) {
    toast('تعذّر تحميل: ' + bootFailed.join('، ') + ' — بياناتك سليمة، أعد تشغيل التطبيق.', true);
  }

  /* أي خطأ غير متوقع يظهر رسالة بدل شاشة صامتة */
  try {
    window.addEventListener('error', function (ev) {
      var m = ev && ev.message ? ev.message : 'خطأ غير معروف';
      try { toast('حدث خطأ غير متوقع: ' + m, true); } catch (e) {}
    });
  } catch (e) {}

  /* إعادة رسم لوحة الأقفال لو تغيّر دور الحساب بعد فحص Google */
  try {
    window.addEventListener('nizam:role', function () {
      safeRun(renderSectionLocks, 'أقفال الأقسام بعد تغيّر الدور');
      safeRun(renderHomeStats, 'إحصاءات الرئيسية بعد تغيّر الدور');
    });
  } catch (eRole) {}

  /* ---------- أزرار حارس البيانات ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-mirror-restore]')) {
      mirrorRecover(true);
      return;
    }
    if (t.closest('[data-guard-restore]')) {
      var n = guardRestoreAll();
      guardHistoryPush('قبل الاستعادة اليدوية');
      try {
        renderHomeStats();
        if (typeof renderCustomers === 'function') renderCustomers($('#customerSearch') ? $('#customerSearch').value : '');
        if (typeof renderSuppliers === 'function') renderSuppliers($('#supplierSearch') ? $('#supplierSearch').value : '');
        renderLedger(); renderLedgerSummary(); renderPartners(); renderAssociations();
        renderDataSafety();
      } catch (e2) {}
      toast(n ? 'اترجّعت ' + n + ' أقسام من آخر حالة سليمة ✓' : 'مفيش نسخة سليمة محفوظة بعد', !n);
      return;
    }
    var hb = t.closest('[data-guard-hist]');
    if (hb) {
      var i = Number(hb.getAttribute('data-guard-hist'));
      var m = restoreHistoryAt(i);
      try {
        renderHomeStats();
        if (typeof renderCustomers === 'function') renderCustomers($('#customerSearch') ? $('#customerSearch').value : '');
        renderLedger(); renderLedgerSummary(); renderPartners(); renderAssociations();
        renderDataSafety();
      } catch (e3) {}
      toast(m ? 'اترجّعت ' + m + ' أقسام من النسخة المحفوظة ✓' : 'النسخة دي فاضية', !m);
    }
  });

  /* ---------- استبدال البيانات من فولدر/ملف JSON ---------- */
  var importFolderInput = $('#importFolderInput');
  if (importFolderInput) importFolderInput.addEventListener('change', function () {
    var files = this.files;
    try { handleImportFiles(files, 'فولدر على الجهاز'); } finally { try { this.value = ''; } catch (e) {} }
  });

  var importFileInput = $('#importFileInput');
  if (importFileInput) importFileInput.addEventListener('change', function () {
    var files = this.files;
    try { handleImportFiles(files, 'ملف على الجهاز'); } finally { try { this.value = ''; } catch (e) {} }
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('[data-import-apply]')) {
      if (!importPending) { toast('اختار الملف الأول', true); return; }
      var p = importPending;
      openConfirm({
        title: 'استبدال البيانات من ملف',
        message: 'هيتم استبدال بيانات ' + p.found + ' قسم (' + p.total + ' سجل) باللي في الملف «' +
          p.fileName + '». نسخة بياناتك الحالية هتتحفظ تلقائيًا وتقدر ترجع لها. سيُطلب كلمة المرور.',
        yes: 'نعم، استبدال',
        no: 'تراجع',
        password: true,
        onYes: function () { applyImport(); }
      });
      return;
    }

    if (t.closest('[data-import-cancel]')) {
      importPending = null;
      importStatus = 'اتلغى الاستبدال — البيانات ما اتغيرتش.';
      renderImportPanel();
      return;
    }

    var driveRow = t.closest('[data-import-drive]');
    if (driveRow) { importDriveVersion(driveRow.getAttribute('data-import-drive'), driveRow); return; }

    var driveLatest = t.closest('[data-import-latest]');
    if (driveLatest) { importDriveLatest(driveLatest); return; }
  });

  var importDriveBtn = $('#importDriveBtn');
  if (importDriveBtn) importDriveBtn.addEventListener('click', function () {
    importDriveLoad();
  });

  var importUndoBtn = $('#importUndoBtn');
  if (importUndoBtn) importUndoBtn.addEventListener('click', function () {
    var b = importBackupInfo();
    if (!b) { toast('مفيش نسخة محفوظة قبل الاستبدال', true); return; }
    var n = 0;
    Object.keys(b.sections || {}).forEach(function (k) { if (sectionState(b.sections[k]) === 'ok') n += countOfFromRaw(b.sections[k]); });
    openConfirm({
      title: 'رجوع للنسخة قبل الاستبدال',
      message: 'هل تريد إرجاع البيانات لحالتها قبل الاستبدال؟ (' + n + ' سجل محفوظ). سيُطلب كلمة المرور.',
      yes: 'نعم، رجوع',
      no: 'تراجع',
      password: true,
      onYes: function () { restoreBeforeReplace(); }
    });
  });

  /* جسر بسيط للوحدات المنفصلة (الموظفون / المصنعية / تصنيف المخازن) */
  window.NizamApp = {
    getCustomers: getCustomers,
    saveCustomers: saveCustomers,
    getCurrentCustomer: function () { return getCustomers()[currentIdx] || null; },
    getCurrentIdx: function () { return currentIdx; },
    deriveCustomer: derive,
    getEmployees: getEmployees,
    refreshProfile: function () {
      if (currentIdx > -1) { try { renderProfile(); } catch (e) {} }
    },
    refreshLedger: function () {
      try { renderLedger(); renderLedgerSummary(); } catch (e) {}
    },
    renderHomeStats: renderHomeStats,
    renderOverdueBell: renderOverdueBell,
    overdueItems: overdueItems,
    getSectionLocks: getSectionLocks,
    renderSectionLocks: renderSectionLocks,
    isSectionLocked: isSectionLocked,
    lockedSectionCount: lockedSectionCount,
    toast: toast,
    guardBoot: guardBoot,
    guardRestoreAll: guardRestoreAll,
    guardHistoryList: guardHistoryList,
    restoreHistoryAt: restoreHistoryAt,
    money: money,
    esc: esc,
    formatDate: formatDate,
    todayISO: todayISO,
    getStores: getStores,
    saveStores: saveStores,
    getStoreNames: getStoreNames,
    storeItemBalance: storeItemBalance,
    storeItems: storeItems,
    addStore: addStore,
    renderStores: renderStores,
    fillStoreSuggests: fillStoreSuggests,
    profileSendBal: function (c) { return profileSendBal(c, derive(c)); }
  };

  window.syncApi = syncApi;
  window.syncApply = syncApply;
  window.syncCheck = syncCheck;
  window.isViewerMode = isViewerMode;
})();
