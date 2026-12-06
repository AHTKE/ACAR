/* ============================================================
   importer.js — قراءة ملفات العملاء القديمة (Excel / CSV / PDF)
   ------------------------------------------------------------
   الوحدة دي مسؤولة عن «القراءة والفهم» فقط:
     • فك ملف Excel (.xlsx) من غير أي مكتبة خارجية (ZIP + XML).
     • قراءة CSV / TSV بالنص.
     • استخراج نص PDF وتحويله لصفوف/أعمدة (بمحرك PDF محلي).
     • التعرف على العناوين العربية والإنجليزية وربطها بحقول العميل.
   التحويل لقاعدة البيانات نفسه بيحصل في app.js بعد تأكيد المستخدم،
   عشان ما يتكتبش أي حاجة من غير مراجعة.

   الواجهة العامة: window.NizamImport
     parseFile(fileLike)  → Promise<{name, kind, tables:[{name, rows}]}>
     analyze(rows, opts)  → {headerRow, mapping, mode, records, skipped, headers}
     FIELD_LABELS, FIELDS
   ============================================================ */
(function (global) {
  'use strict';

  var FIELDS = [
    'name', 'phone', 'phone2', 'nationalId', 'address',
    'total', 'down', 'monthly', 'duration', 'dueDay',
    'startDate', 'status', 'paid', 'rest', 'amount', 'date', 'note',
    'job', 'role', 'incoming', 'share', 'capital', 'withdrawals', 'salary'
  ];

  var FIELD_LABELS = {
    name: 'اسم العميل',
    phone: 'رقم التلفون',
    phone2: 'الرقم الاحتياطي',
    nationalId: 'الرقم القومي',
    address: 'العنوان',
    total: 'المبلغ الإجمالي',
    down: 'المقدم',
    monthly: 'المبلغ الشهري / القسط',
    duration: 'مدة السداد (شهور)',
    dueDay: 'يوم التحصيل',
    startDate: 'تاريخ البدء',
    status: 'الحالة',
    paid: 'المدفوع / إجمالي التحصيل',
    rest: 'المتبقي / الباقي',
    amount: 'مبلغ الدفعة',
    date: 'تاريخ الدفعة',
    note: 'ملاحظات',
    job: 'المهنة / التخصص',
    role: 'الصفة / الدور',
    incoming: 'قيمة المشتريات / التوريد',
    share: 'الحصة %',
    capital: 'رأس المال',
    withdrawals: 'المسحوبات',
    salary: 'الراتب / الأجر الشهري'
  };

  /* أنواع الأطراف اللي الملف ممكن يكون بيتكلم عنها. الملف بيتوزّع
     على القسم الصح حسب عنوانه/اسم الورقة/أعمدته. */
  var ENTITY_LABELS = { customers: 'عملاء', suppliers: 'موردون', partners: 'شركاء', employees: 'موظفون' };

  /* كلمات العناوين — كل ما يتطابق مع أي واحدة منها يعتبر الحقل ده.
     الترتيب مهم: الأخص قبل الأعم (المبلغ المدفوع مقدم ≠ المدفوع الكلي). */
  var HEADER_WORDS = [
    { field: 'nationalId', words: ['الرقم القومي', 'رقم قومي', 'الرقم القومى', 'رقم البطاقه', 'بطاقه الرقم القومي', 'الهويه', 'هويه', 'national id', 'nationalid', 'id number', 'ssn'] },
    { field: 'phone2', words: ['رقم احتياطي', 'الاحتياطي', 'تلفون احتياطي', 'هاتف احتياطي', 'رقم اخر', 'رقم بديل', 'phone2', 'alt phone', 'second phone', 'alternative phone'] },
    { field: 'phone', words: ['رقم التلفون', 'رقم التليفون', 'التلفون', 'التليفون', 'الهاتف', 'الموبايل', 'الموبيل', 'المحمول', 'الجوال', 'جوال', 'رقم الهاتف', 'رقم الموبايل', 'رقم الموبيل', 'رقم الجوال', 'تليفون', 'تلفون', 'موبايل', 'موبيل', 'هاتف', 'اتصال', 'phone', 'mobile', 'mobile no', 'phone number', 'tel', 'telephone', 'whatsapp', 'contact'] },
    { field: 'address', words: ['العنوان', 'عنوان', 'المنطقه', 'المنطقة', 'المحافظه', 'المحافظة', 'المدينه', 'المدينة', 'الحي', 'address', 'location', 'city', 'region'] },
    { field: 'startDate', words: ['تاريخ البدء', 'تاريخ البدايه', 'تاريخ التعاقد', 'تاريخ العقد', 'تاريخ الاضافه', 'تاريخ التسجيل', 'تاريخ اول قسط', 'بدايه التعاقد', 'تاريخ الاشتراك', 'بدايه الاشتراك', 'start date', 'startdate', 'contract date', 'date of contract', 'start'] },
    { field: 'dueDay', words: ['يوم التحصيل', 'يوم الدفع', 'يوم السداد', 'يوم القسط', 'يوم الاستحقاق', 'يوم الشهريه', 'يوم الصرف', 'يوم الراتب', 'يوم المرتب', 'يوم الاستلام', 'اسلام الراتب', 'due day', 'dueday', 'payment day', 'billing day', 'pay day', 'payday', 'salary day'] },
    /* الراتب خاص بالموظفين — قبل «الشهري» و«المبلغ» عشان ما يتلخبطوش */
    { field: 'salary', words: ['الراتب الشهري', 'الراتب', 'راتب', 'المرتب الشهري', 'المرتب', 'مرتب', 'الأجر الشهري', 'الاجر', 'الأجر', 'salary', 'monthly salary', 'basic salary', 'wage', 'wages', 'payroll'] },
    { field: 'monthly', words: ['المبلغ الشهري', 'القيمه الشهريه', 'الشهري', 'القسط الشهري', 'قيمه القسط الشهري', 'قيمه القسط', 'المبلغ المستحق شهريا', 'القسط', 'قسط', 'الشهريه', 'الاستحقاق الشهري', 'monthly', 'monthly amount', 'installment amount', 'installment', 'emi'] },
    { field: 'duration', words: ['المده', 'مده السداد', 'مده التقسيط', 'عدد الشهور', 'عدد الاشهر', 'عدد الاقساط', 'الاقساط', 'الشهور', 'مده التعاقد', 'duration', 'no of months', 'months', 'installments count'] },
    { field: 'down', words: ['المقدم المدفوع', 'المقدم', 'مقدم', 'الدفعه المقدمه', 'دفعه مقدمه', 'اول دفعه', 'دفعه اولي', 'دفعه تحت الحساب', 'down payment', 'downpayment', 'initial payment', 'advance', 'deposit'] },
    /* «paid» و«rest» لازم ياخدوا الأولوية قبل «amount» و«total»؛
       وإلا «إجمالي المدفوع» يتفسّر كدفعة، و«المبلغ المتبقي» كإجمالي. */
    { field: 'paid', words: ['اجمالي المدفوع', 'اجمالي التحصيل', 'اجمالي المسدد', 'المدفوع من العميل', 'المسدد', 'اجمالي الواصل', 'الواصل الكلي', 'total paid', 'paid total', 'amount paid', 'collected total'] },
    { field: 'rest', words: ['المتبقي للتحصيل', 'المتبقي عليه', 'المتبقي', 'المتبقى', 'الباقي للتحصيل', 'الباقي', 'الباقى', 'الرصيد المتبقي', 'الرصيد', 'المديونيه', 'المتاخر', 'متاخر', 'المتأخرات', 'remaining', 'balance', 'outstanding', 'due balance'] },
    { field: 'amount', words: ['مبلغ الدفعه', 'قيمه الدفعه', 'المبلغ المدفوع', 'المدفوع', 'الدفعه', 'دفعه', 'الواصل', 'المحصل', 'المستلم', 'مبلغ التحصيل', 'قيمه التحصيل', 'amount', 'paid amount', 'payment', 'collected', 'received'] },
    /* حقول الموردين والشركاء — لازم تيجي قبل «total» عشان
       «إجمالي المشتريات» مايتفسّرش كإجمالي تعاقد. */
    { field: 'incoming', words: ['اجمالي المشتريات', 'قيمه المشتريات', 'المشتريات', 'اجمالي التوريد', 'اجمالي التوريدات', 'قيمه التوريد', 'التوريدات', 'التوريد', 'الوارد', 'المشتريات والتوريدات', 'total purchases', 'purchases', 'supplies', 'incoming'] },
    { field: 'share', words: ['نسبه الشريك', 'نسبه المشاركه', 'حصه الشريك', 'الحصص', 'الحصه', 'النسبه المئويه', 'النسبه', 'share', 'share percent', 'percentage', 'equity share'] },
    { field: 'capital', words: ['راس المال', 'راسمال', 'راس المال المدفوع', 'capital', 'paid capital'] },
    { field: 'withdrawals', words: ['المسحوبات', 'مسحوبات', 'السحوبات', 'المسحوب', 'سحب', 'withdrawals', 'withdrawn', 'drawings'] },
    { field: 'job', words: ['المهنه', 'المهن', 'التخصص', 'النشاط', 'نوع النشاط', 'الوظيفه', 'job', 'profession', 'specialty', 'activity', 'trade'] },
    { field: 'role', words: ['الدور', 'الصفه', 'المسمي الوظيفي', 'المسمي', 'role', 'position'] },
    { field: 'total', words: ['المبلغ الاجمالي', 'القيمه الاجماليه', 'اجمالي المبلغ', 'المبلغ الكلي', 'الكلي', 'القيمه', 'قيمه التعاقد', 'قيمه العقد', 'قيمه الاجهزه', 'السعر', 'سعر البيع', 'الاجمالي', 'اجمالي', 'المجموع', 'المبلغ', 'total amount', 'grand total', 'amount due', 'contract value', 'total', 'price', 'value'] },
    { field: 'date', words: ['تاريخ الدفعه', 'تاريخ التحصيل', 'تاريخ السداد', 'تاريخ الدفع', 'تاريخ العمليه', 'تاريخ الاستحقاق', 'شهر التحصيل', 'التاريخ', 'تاريخ', 'payment date', 'date'] },
    { field: 'status', words: ['الحاله', 'الوضع', 'حاله العميل', 'حاله السداد', 'status', 'state'] },
    { field: 'note', words: ['ملاحظات', 'ملاحظه', 'الملاحظات', 'البيان', 'الوصف', 'التفاصيل', 'تفاصيل', 'note', 'notes', 'description', 'remark', 'comments', 'details'] },
    { field: 'name', words: ['اسم العميل', 'اسم صاحب العقد', 'اسم المشترك', 'اسم المستفيد', 'اسم رباعي', 'الاسم بالكامل', 'الاسم الكامل', 'اسم', 'العميل', 'الاسم', 'المشترك', 'صاحب العقد', 'customer name', 'client name', 'full name', 'customer', 'client', 'name'] }
  ];

  /* تطبيع النص العربي للمقارنة: توحيد الألف/الياء/التاء، وشيل التشكيل
     والعلامات، عشان «الأسم» و«الاسم» و«اسم» يتطابقوا. */
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\w\u0600-\u06FF]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /* مطابقة العنوان: الأولوية للكلمة الأطول المطابقة.
     مثال: «إجمالي المدفوع» لازم تبقى مدفوع (مش إجمالي)،
     و«Total Amount» لازم تبقى إجمالي (مش دفعة) لأنها أطول من «Amount». */
  /* كاش لنتيجة مطابقة العناوين — الملفات الكبيرة بتكرر نفس النصوص كتير */
  var FIELD_HEADER_CACHE = {}, FIELD_HEADER_CACHE_N = 0;

  function fieldOfHeader(raw) {
    var key = raw == null ? '' : String(raw);
    if (Object.prototype.hasOwnProperty.call(FIELD_HEADER_CACHE, key)) return FIELD_HEADER_CACHE[key];
    var res = fieldOfHeaderCompute(key);
    if (FIELD_HEADER_CACHE_N > 4000) { FIELD_HEADER_CACHE = {}; FIELD_HEADER_CACHE_N = 0; }
    FIELD_HEADER_CACHE[key] = res;
    FIELD_HEADER_CACHE_N++;
    return res;
  }

  function fieldOfHeaderCompute(raw) {
    var n = norm(raw);
    if (!n) return '';
    var i, k, j, m;
    for (i = 0; i < HEADER_WORDS.length; i++) {
      var def = HEADER_WORDS[i];
      for (k = 0; k < def.words.length; k++) {
        if (norm(def.words[k]) === n) return def.field; /* تطابق كامل = أقوى دليل */
      }
    }
    var best = '', bestLen = 0, bestOrder = 1e9;
    var padded = ' ' + n + ' ';
    for (j = 0; j < HEADER_WORDS.length; j++) {
      var d = HEADER_WORDS[j];
      for (m = 0; m < d.words.length; m++) {
        var w = norm(d.words[m]);
        if (!w) continue;
        var hit = padded.indexOf(' ' + w + ' ') > -1 || (w.length >= 4 && n.indexOf(w) > -1);
        if (!hit) continue;
        if (w.length > bestLen || (w.length === bestLen && j < bestOrder)) {
          best = d.field;
          bestLen = w.length;
          bestOrder = j;
        }
      }
    }
    return best;
  }

  /* ---------- تحديد نوع الطرف: عملاء / موردون / شركاء ----------
     الملفات القديمة مابتقولش في عمود واحد «أنا ملف موردين»؛ الدليل
     بيكون في اسم الورقة، أو سطر العنوان فوق الجدول، أو صيغة الأعمدة.
     بنجمع الأدلة ونرجّح، ومع أي شك بنرجع «عملاء» بثقة منخفضة
     والمستخدم يقدر يغيّرها من الواجهة قبل الحفظ. */
  var ENTITY_WORDS = {
    employees: ['موظف', 'الموظف', 'موظفون', 'موظفين', 'الموظفون', 'الموظفين', 'عامل', 'العمال', 'طاقم العمل', 'كشف الرواتب', 'الرواتب', 'رواتب', 'employee', 'employees', 'staff', 'payroll'],
    suppliers: ['مورد', 'المورد', 'موردون', 'موردين', 'الموردون', 'الموردين', 'مشتريات', 'المشتريات', 'توريد', 'التوريد', 'التوريدات', 'حساب مورد', 'supplier', 'suppliers', 'vendor', 'vendors', 'purchase', 'purchases'],
    partners: ['شريك', 'الشريك', 'شركاء', 'الشركاء', 'شراكه', 'الشراكه', 'حصص', 'الحصص', 'مسحوبات', 'المسحوبات', 'راس المال', 'راسمال', 'partner', 'partners', 'shareholder', 'shareholders', 'equity'],
    customers: ['عميل', 'العميل', 'عملاء', 'العملاء', 'مشترك', 'المشترك', 'المشتركين', 'customer', 'customers', 'client', 'clients', 'subscriber', 'subscribers']
  };

  function entityWordHits(text, words) {
    var n = ' ' + norm(text) + ' ';
    if (!n.trim()) return 0;
    var hits = 0;
    for (var i = 0; i < words.length; i++) {
      var w = norm(words[i]);
      if (w && n.indexOf(w) > -1) hits++;
    }
    return hits;
  }

  function detectEntity(rows, headerRow, headers, sheetName) {
    var scores = { customers: 0, suppliers: 0, partners: 0, employees: 0 };
    var signals = [];
    function add(entity, pts, why) {
      if (!pts) return;
      scores[entity] += pts;
      if (why && signals.indexOf(why) === -1) signals.push(why);
    }
    function scan(text, base, label) {
      if (!text) return;
      Object.keys(scores).forEach(function (e) {
        var h = entityWordHits(text, ENTITY_WORDS[e]);
        if (h) add(e, base + Math.min(h, 2), label + ' — ' + ENTITY_LABELS[e]);
      });
    }

    if (sheetName) scan(String(sheetName), 5, 'اسم الورقة');

    /* سطور فوق صف العناوين: عنوان التقرير أو اسم الجهة */
    var top = headerRow >= 0 ? Math.min(headerRow, 6) : Math.min(rows.length, 4);
    var titleCells = [];
    for (var i = 0; i < top; i++) {
      var r = rows[i];
      var arr = Array.isArray(r) ? r : (r == null ? [] : [r]);
      arr.forEach(function (v) {
        var s = String(v == null ? '' : v).trim();
        if (s && !/^\d/.test(s)) titleCells.push(s);
      });
    }
    if (titleCells.length) scan(titleCells.join(' — '), 3, 'عنوان الملف');

    var hs = (headers || []).filter(function (h) { return String(h || '').trim(); });
    if (hs.length) scan(hs.join(' — '), 2, 'أسماء الأعمدة');

    /* دليل قاطع من شكل الأعمدة نفسها */
    var hf = {};
    hs.forEach(function (h) { var f = fieldOfHeader(h); if (f) hf[f] = true; });
    if (hf.share || hf.capital || hf.withdrawals) add('partners', 5, 'أعمدة حصص/رأس مال/مسحوبات');
    /* «المهنة/الوظيفة» موجودة عند العملاء كمان — مش دليل موردين. */
    if (hf.incoming) add('suppliers', 5, 'أعمدة مشتريات/توريد');
    /* «الراتب» مش موجود في بيانات العملاء ولا الموردين — دليل موظفين قاطع */
    if (hf.salary) add('employees', 5, 'عمود راتب شهري');

    var entity = 'customers', best = scores.customers;
    ['employees', 'suppliers', 'partners'].forEach(function (e) {
      if (scores[e] > best) { entity = e; best = scores[e]; }
    });
    if (scores.customers >= best) { entity = 'customers'; best = scores.customers; }
    var confidence = best >= 9 ? 1 : best >= 6 ? 0.85 : best > 0 ? 0.6 : 0.3;
    return { entity: entity, scores: scores, confidence: confidence, signals: signals };
  }

  /* ---------- أدوات أرقام وتواريخ ---------- */
  var AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

  function latinDigits(s) {
    return String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, function (d) { return AR_DIGITS[d] || d; });
  }

  function toNumber(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = latinDigits(v).replace(/[^\d.,\-]/g, '');
    if (!s) return 0;
    /* 1,234.56 → 1234.56 — و1.234,56 (أوروبي) → 1234.56 */
    if (s.indexOf(',') > -1 && s.indexOf('.') > -1) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.indexOf(',') > -1) {
      var parts = s.split(',');
      s = parts.length === 2 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
    }
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  /* ملفات Excel/CSV المحفوظة على ويندوز العربي بتكون غالباً Windows-1256؛
     لو فك الترميز UTF-8 طلع حروف تالفة (؟) نجرب الترميز العربي. */
  function decodeText(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var txt = '';
    try { txt = new TextDecoder('utf-8').decode(bytes); } catch (e) { txt = ''; }
    if (txt.indexOf('\uFFFD') === -1) return txt;
    var encs = ['windows-1256', 'iso-8859-6'];
    for (var i = 0; i < encs.length; i++) {
      try {
        var alt = new TextDecoder(encs[i]).decode(bytes);
        if (alt && alt.indexOf('\uFFFD') === -1) return alt;
      } catch (e2) {}
    }
    return txt;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function dateFromSerial(n) {
    /* تاريخ Excel: رقم من 1 (1900) — نعتبره بعد 1990 فقط عشان ما نحوّلش أرقام عادية */
    if (!(n > 32000 && n < 80000)) return '';
    var ms = Math.round((n - 25569) * 86400000);
    var d = new Date(ms);
    if (!isFinite(d.getTime())) return '';
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function toISODate(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') return dateFromSerial(v);
    var raw = latinDigits(String(v)).trim();
    if (!raw) return '';
    if (/^\d+(\.\d+)?$/.test(raw)) {
      var ser = dateFromSerial(parseFloat(raw));
      if (ser) return ser;
    }
    var m = raw.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    m = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) {
      var y = +m[3];
      if (y < 100) y += y > 70 ? 1900 : 2000;
      var d1 = +m[1], d2 = +m[2];
      /* لو الأول أكبر من 12 يبقى يوم/شهر، وإلا نفترض يوم/شهر كمان (العرف المصري) */
      if (d1 > 31) return '';
      return y + '-' + pad2(d2) + '-' + pad2(d1);
    }
    var parsed = new Date(raw);
    if (isFinite(parsed.getTime())) {
      return parsed.getFullYear() + '-' + pad2(parsed.getMonth() + 1) + '-' + pad2(parsed.getDate());
    }
    return '';
  }

  /* ---------- CSV / TSV ---------- */
  function detectDelimiter(lines) {
    var cands = [',', ';', '\t', '|'];
    var best = ',', bestScore = -1;
    cands.forEach(function (d) {
      var counts = [];
      for (var i = 0; i < Math.min(lines.length, 12); i++) {
        if (!lines[i]) continue;
        var c = 0, inQ = false;
        for (var j = 0; j < lines[i].length; j++) {
          var ch = lines[i].charAt(j);
          if (ch === '"') inQ = !inQ;
          else if (ch === d && !inQ) c++;
        }
        counts.push(c);
      }
      if (!counts.length) return;
      var max = Math.max.apply(null, counts);
      var same = counts.filter(function (c) { return c === max; }).length;
      var score = max > 0 ? (same * 100 + max) : 0;
      if (score > bestScore) { bestScore = score; best = d; }
    });
    return best;
  }

  function parseDelimited(text) {
    var clean = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var lines = clean.split('\n');
    var delim = detectDelimiter(lines);
    var rows = [];
    var row = [];
    var cell = '';
    var inQuotes = false;
    for (var i = 0; i < clean.length; i++) {
      var ch = clean.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (clean.charAt(i + 1) === '"') { cell += '"'; i++; }
          else inQuotes = false;
        } else cell += ch;
        continue;
      }
      if (ch === '"') { inQuotes = true; continue; }
      if (ch === delim) { row.push(cell); cell = ''; continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += ch;
    }
    row.push(cell);
    rows.push(row);
    return rows.map(function (r) {
      return r.map(function (c) { return String(c == null ? '' : c).trim(); });
    }).filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ''; });
    });
  }

  /* ---------- فك ZIP (بدون مكتبات) ---------- */
  function readZip(buffer) {
    var buf = buffer instanceof ArrayBuffer ? buffer : buffer.buffer;
    var dv = new DataView(buf);
    var eocd = -1;
    var min = Math.max(0, buf.byteLength - 66000);
    for (var i = buf.byteLength - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('الملف ليس ملف Excel صالح (تعذّر قراءة الحاوية)');
    var count = dv.getUint16(eocd + 10, true);
    var off = dv.getUint32(eocd + 16, true);
    var entries = {};
    for (var n = 0; n < count; n++) {
      if (off + 46 > buf.byteLength || dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true);
      var compSize = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true);
      var extraLen = dv.getUint16(off + 30, true);
      var commentLen = dv.getUint16(off + 32, true);
      var localOff = dv.getUint32(off + 42, true);
      var name = new TextDecoder('utf-8').decode(new Uint8Array(buf, off + 46, nameLen));
      if (dv.getUint32(localOff, true) === 0x04034b50) {
        var lNameLen = dv.getUint16(localOff + 26, true);
        var lExtraLen = dv.getUint16(localOff + 28, true);
        var dataStart = localOff + 30 + lNameLen + lExtraLen;
        if (dataStart + compSize <= buf.byteLength) {
          entries[name] = { method: method, data: new Uint8Array(buf, dataStart, compSize) };
        }
      }
      off += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  /* ---------- فك ضغط DEFLATE خالص بـ JS (بديل لأجهزة ما فيهاش DecompressionStream) ---------- */
  var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

  function bitReader(bytes) {
    var pos = 0, buf = 0, cnt = 0;
    return {
      need: function (n) {
        while (cnt < n) {
          if (pos >= bytes.length) throw new Error('بيانات Excel المضغوطة غير مكتملة');
          buf |= (bytes[pos++] & 0xff) << cnt;
          cnt += 8;
        }
      },
      bits: function (n) {
        if (!n) return 0;
        this.need(n);
        var v = buf & ((1 << n) - 1);
        buf >>>= n; cnt -= n;
        return v;
      },
      align: function () { pos -= (cnt >> 3); buf = 0; cnt = 0; },
      byte: function () {
        if (pos >= bytes.length) throw new Error('بيانات Excel المضغوطة غير مكتملة');
        return bytes[pos++] & 0xff;
      }
    };
  }

  function buildHuffman(lengths) {
    var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var maxBits = 0, i;
    for (i = 0; i < lengths.length; i++) {
      if (!lengths[i]) continue;
      counts[lengths[i]]++;
      if (lengths[i] > maxBits) maxBits = lengths[i];
    }
    var offsets = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var total = 0;
    for (i = 1; i <= 15; i++) { offsets[i] = total; total += counts[i]; }
    var symbols = new Array(total);
    for (i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offsets[lengths[i]]++] = i;
    return { counts: counts, symbols: symbols, maxBits: maxBits };
  }

  function decodeSymbol(br, h) {
    var code = 0, first = 0, index = 0;
    for (var len = 1; len <= h.maxBits; len++) {
      code |= br.bits(1);
      var count = h.counts[len];
      if (code - first < count) return h.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('كود غير صالح داخل ملف Excel');
  }

  var FIXED_LIT = null, FIXED_DIST = null;
  function fixedTables() {
    if (FIXED_LIT) return;
    var lit = [], i;
    for (i = 0; i < 144; i++) lit.push(8);
    for (; i < 256; i++) lit.push(9);
    for (; i < 280; i++) lit.push(7);
    for (; i < 288; i++) lit.push(8);
    var dist = [];
    for (i = 0; i < 30; i++) dist.push(5);
    FIXED_LIT = buildHuffman(lit);
    FIXED_DIST = buildHuffman(dist);
  }

  function inflateRawJS(bytes) {
    var br = bitReader(bytes);
    var out = [];
    var last = 0;
    while (!last) {
      last = br.bits(1);
      var type = br.bits(2);
      if (type === 0) {
        br.align();
        var len = br.byte() | (br.byte() << 8);
        var nlen = br.byte() | (br.byte() << 8);
        if ((len ^ 0xffff) !== nlen) throw new Error('بيانات Excel المضغوطة تالفة');
        for (var s = 0; s < len; s++) out.push(br.byte());
        continue;
      }
      if (type === 3) throw new Error('بيانات Excel المضغوطة تالفة');
      var litH, distH;
      if (type === 1) {
        fixedTables();
        litH = FIXED_LIT; distH = FIXED_DIST;
      } else {
        var hlit = br.bits(5) + 257;
        var hdist = br.bits(5) + 1;
        var hclen = br.bits(4) + 4;
        var order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
        var clen = [];
        for (var i = 0; i < 19; i++) clen.push(0);
        for (var c = 0; c < hclen; c++) clen[order[c]] = br.bits(3);
        var clH = buildHuffman(clen);
        var lengths = [];
        while (lengths.length < hlit + hdist) {
          var sym = decodeSymbol(br, clH);
          if (sym < 16) { lengths.push(sym); continue; }
          var rep = 0, val = 0;
          if (sym === 16) {
            if (!lengths.length) throw new Error('بيانات Excel المضغوطة تالفة');
            val = lengths[lengths.length - 1]; rep = 3 + br.bits(2);
          } else if (sym === 17) { rep = 3 + br.bits(3); }
          else { rep = 11 + br.bits(7); }
          for (var r = 0; r < rep; r++) lengths.push(val);
        }
        litH = buildHuffman(lengths.slice(0, hlit));
        distH = buildHuffman(lengths.slice(hlit));
      }
      while (true) {
        var code = decodeSymbol(br, litH);
        if (code === 256) break;
        if (code < 256) { out.push(code); continue; }
        var li = code - 257;
        if (li >= LEN_BASE.length) throw new Error('بيانات Excel المضغوطة تالفة');
        var length = LEN_BASE[li] + br.bits(LEN_EXTRA[li]);
        var ds = decodeSymbol(br, distH);
        if (ds >= DIST_BASE.length) throw new Error('بيانات Excel المضغوطة تالفة');
        var dist = DIST_BASE[ds] + br.bits(DIST_EXTRA[ds]);
        if (dist > out.length) throw new Error('بيانات Excel المضغوطة تالفة');
        for (var k = 0; k < length; k++) out.push(out[out.length - dist]);
      }
    }
    return new TextDecoder('utf-8').decode(new Uint8Array(out));
  }

  function inflateRaw(bytes, method) {
    if (!bytes) return Promise.resolve('');
    if (method === 0) return Promise.resolve(new TextDecoder('utf-8').decode(bytes));
    if (method !== 8) return Promise.reject(new Error('طريقة ضغط غير مدعومة داخل ملف Excel'));
    var fallback = function () {
      try { return inflateRawJS(bytes); }
      catch (e) { throw new Error('تعذّر فك ضغط ملف Excel (' + (e && e.message ? e.message : e) + ') — افتح الملف واحفظه بصيغة CSV'); }
    };
    if (typeof DecompressionStream === 'undefined') {
      try { return Promise.resolve(fallback()); }
      catch (e2) { return Promise.reject(e2); }
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (out) {
      return new TextDecoder('utf-8').decode(new Uint8Array(out));
    }).catch(function () { return fallback(); });
  }

  function xmlText(s) {
    return String(s || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(parseInt(d, 10)); })
      .replace(/&amp;/g, '&');
  }

  function attr(tag, name) {
    var m = String(tag).match(new RegExp(name + '\\s*=\\s*"([^"]*)"', 'i'));
    return m ? m[1] : '';
  }

  function colFromRef(ref) {
    var letters = String(ref || '').replace(/[^A-Za-z]/g, '').toUpperCase();
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n > 0 ? n - 1 : -1;
  }

  /* رفع/تعبئة الخلية اللي اتدمجت مع غيرها: القيمة في أول خلية بس،
     وباقي نطاق الدمج فاضي — بنعمّمها على النطاق كله قبل التحليل. */
  function refParts(ref) {
    var m = String(ref || '').match(/^\$?([A-Za-z]+)\$?(\d+)$/);
    if (!m) return null;
    return { c: colFromRef(m[1]), r: parseInt(m[2], 10) };
  }

  function parseMerges(sheetXml) {
    var out = [];
    var re = /<mergeCell\b[^>]*?ref\s*=\s*["']([^"']+)["']/g;
    var m;
    while ((m = re.exec(String(sheetXml || '')))) {
      var parts = m[1].split(':');
      if (parts.length !== 2) continue;
      var a = refParts(parts[0]), b = refParts(parts[1]);
      if (!a || !b) continue;
      out.push({
        r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c),
        r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c)
      });
    }
    return out;
  }

  function applyMergedCells(rows, rowNums, sheetXml) {
    var merges = parseMerges(sheetXml);
    if (!merges.length || !rows || !rows.length) return rows;
    var byNum = {};
    for (var i = 0; i < rows.length; i++) {
      var rn = rowNums && rowNums[i] != null ? Number(rowNums[i]) : i + 1;
      if (!(rn > 0) || byNum[rn] != null) continue;
      byNum[rn] = i;
    }
    merges.forEach(function (m) {
      var r1 = byNum[m.r1];
      if (r1 == null) return;
      var src = rows[r1] || [];
      var raw = src[m.c1];
      if (raw == null || String(raw).trim() === '') return;
      for (var rn2 = m.r1; rn2 <= m.r2; rn2++) {
        var ri = byNum[rn2];
        if (ri == null) continue; /* صف غير موجود في المصفوفة (فاضي تماما) */
        var row = rows[ri];
        for (var c = m.c1; c <= m.c2; c++) {
          if (row[c] == null || String(row[c]).trim() === '') row[c] = raw;
        }
      }
    });
    return rows;
  }

  async function parseXlsx(buffer) {
    var files = readZip(buffer);
    if (!files['xl/workbook.xml']) throw new Error('الملف ليس بصيغة xlsx — لو قديم جداً احفظه بصيغة xlsx أو CSV');

    var shared = [];
    if (files['xl/sharedStrings.xml']) {
      var ssXml = await inflateRaw(files['xl/sharedStrings.xml'].data, files['xl/sharedStrings.xml'].method);
      var reSi = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
      var mSi;
      while ((mSi = reSi.exec(ssXml))) {
        var inner = mSi[1];
        var reT = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        var mT, txt = '';
        while ((mT = reT.exec(inner))) txt += xmlText(mT[1]);
        if (!txt) {
          var plain = inner.match(/<t\b[^>]*\/>/);
          if (plain) txt = '';
        }
        shared.push(txt);
      }
    }

    var wbXml = await inflateRaw(files['xl/workbook.xml'].data, files['xl/workbook.xml'].method);
    var sheetTags = [];
    var reSheet = /<sheet\b([^>]*)\/?>/g, mSheet;
    while ((mSheet = reSheet.exec(wbXml))) {
      sheetTags.push({
        name: xmlText(attr(mSheet[1], 'name')) || ('ورقة ' + (sheetTags.length + 1)),
        relId: attr(mSheet[1], 'r:id') || attr(mSheet[1], 'id')
      });
    }

    var rels = {};
    if (files['xl/_rels/workbook.xml.rels']) {
      var relXml = await inflateRaw(files['xl/_rels/workbook.xml.rels'].data, files['xl/_rels/workbook.xml.rels'].method);
      var reRel = /<Relationship\b([^>]*)\/?>/g, mRel;
      while ((mRel = reRel.exec(relXml))) {
        rels[attr(mRel[1], 'Id')] = attr(mRel[1], 'Target');
      }
    }

    var sheetPaths = [];
    sheetTags.forEach(function (s, i) {
      var target = rels[s.relId] || '';
      var path = target ? (target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '')) : '';
      if (!path || !files[path]) path = 'xl/worksheets/sheet' + (i + 1) + '.xml';
      if (files[path]) sheetPaths.push({ name: s.name, path: path });
    });
    if (!sheetPaths.length) {
      Object.keys(files).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); })
        .sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); })
        .forEach(function (k, i) { sheetPaths.push({ name: 'ورقة ' + (i + 1), path: k }); });
    }

    var tables = [];
    for (var si = 0; si < sheetPaths.length; si++) {
      var sp = sheetPaths[si];
      var sheetXml = await inflateRaw(files[sp.path].data, files[sp.path].method);
      var rows = [];
      var rowNums = [];
      var rowSeen = 0;
      var reRow = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, mRow;
      while ((mRow = reRow.exec(sheetXml))) {
        var rowInner = mRow[2] || '';
        var rowIdx = parseInt(attr(mRow[1], 'r'), 10);
        var cells = [];
        var reCell = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, mCell;
        var autoCol = 0;
        while ((mCell = reCell.exec(rowInner))) {
          var cAttrs = mCell[1] || '';
          var cBody = mCell[2] || '';
          var ref = attr(cAttrs, 'r');
          var col = ref ? colFromRef(ref) : autoCol;
          if (col < 0) col = autoCol;
          autoCol = col + 1;
          var type = attr(cAttrs, 't');
          var val = '';
          if (type === 'inlineStr') {
            var reIt = /<t\b[^>]*>([\s\S]*?)<\/t>/g, mIt;
            while ((mIt = reIt.exec(cBody))) val += xmlText(mIt[1]);
          } else {
            var mVal = cBody.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
            if (mVal) {
              val = xmlText(mVal[1]);
              if (type === 's') val = shared[parseInt(val, 10)] || '';
              else if (type === 'b') val = val === '1' ? 'نعم' : 'لا';
            } else if (type === 'str') {
              var mStr = cBody.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
              if (mStr) val = xmlText(mStr[1]);
            }
          }
          cells[col] = String(val).trim();
        }
        var arr = [];
        for (var ci = 0; ci < cells.length; ci++) arr.push(cells[ci] == null ? '' : cells[ci]);
        if (arr.some(function (v) { return v !== ''; })) { rows.push(arr); rowNums.push(rowIdx > 0 ? rowIdx : rows.length); }
        else if (rowIdx > 0 && rows.length) { rows.push([]); rowNums.push(rowIdx); }
        rowSeen++;
        /* دفعات: كل 600 صف بنرجع للواجهة عشان ما تتجمدش في الملفات الكبيرة */
        if (rowSeen % 600 === 0) await yieldToUi();
      }
      /* الخلايا المدمجة: القيمة متخزّنة في أول خلية بس — بنعمّمها قبل التحليل */
      applyMergedCells(rows, rowNums, sheetXml);
      /* نشيل الصفوف الفاضية الزيادة في الآخر */
      while (rows.length && !rows[rows.length - 1].length) rows.pop();
      if (rows.length) tables.push({ name: sp.name, rows: rows });
    }
    if (!tables.length) throw new Error('الملف لا يحتوي على بيانات في أي ورقة');
    return tables;
  }

  /* ---------- PDF (محرك محلي بدون إنترنت) ---------- */
  var pdfEnginePromise = null;
  function loadPdfEngine() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (pdfEnginePromise) return pdfEnginePromise;
    var base = '';
    try { base = new URL('./vendor/pdfjs/', document.baseURI).href; } catch (e) { base = './vendor/pdfjs/'; }
    pdfEnginePromise = import(base + 'pdf.min.mjs').then(function (mod) {
      var lib = mod && mod.getDocument ? mod : (mod.default || mod);
      try { lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; } catch (e) {}
      global.pdfjsLib = lib;
      return lib;
    }).catch(function (e) {
      pdfEnginePromise = null;
      throw new Error('محرك قراءة PDF غير متاح على هذا الجهاز — استخدم ملف Excel أو CSV (' + (e && e.message ? e.message : e) + ')');
    });
    return pdfEnginePromise;
  }

  var AR_RE = /[\u0600-\u06FF]/;

  function groupPdfLines(items) {
    var lines = [];
    items.forEach(function (it) {
      if (!it || typeof it.str !== 'string') return;
      var str = it.str;
      if (!str.trim()) return;
      var x = it.transform ? it.transform[4] : 0;
      var y = it.transform ? it.transform[5] : 0;
      var w = Number(it.width || 0);
      var line = null;
      for (var i = 0; i < lines.length; i++) {
        if (Math.abs(lines[i].y - y) <= 4) { line = lines[i]; break; }
      }
      if (!line) { line = { y: y, items: [] }; lines.push(line); }
      line.items.push({ x: x, w: w, str: str });
    });
    lines.sort(function (a, b) { return b.y - a.y; });
    var rows = [];
    lines.forEach(function (line) {
      line.items.sort(function (a, b) { return a.x - b.x; });
      var arabic = 0, total = 0;
      var cells = [];
      var cur = '';
      var prevEnd = null;
      /* عتبة فصل الأعمدة بتتظبط على السطر نفسه: المسافات العادية بين
         الكلمات صغيرة، والفرق بين عمودين أكبر بكتير. */
      var gaps = [];
      for (var gi = 1; gi < line.items.length; gi++) {
        var gPrev = line.items[gi - 1];
        var gEnd = gPrev.x + (Number(gPrev.width) || 0);
        var g = line.items[gi].x - gEnd;
        if (g > 0) gaps.push(g);
      }
      gaps.sort(function (a, b) { return a - b; });
      var medGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 4;
      var splitGap = Math.min(22, Math.max(10, medGap * 2.3));
      line.items.forEach(function (it) {
        var chars = it.str.replace(/\s/g, '');
        total += chars.length;
        if (AR_RE.test(chars)) arabic += chars.length;
        if (prevEnd != null && (it.x - prevEnd) > splitGap) {
          if (cur.trim()) cells.push(cur.trim());
          cur = it.str;
        } else {
          var needSpace = cur && !/\s$/.test(cur) && !/^\s/.test(it.str);
          cur += (needSpace ? ' ' : '') + it.str;
        }
        prevEnd = it.x + (it.w || 0);
      });
      if (cur.trim()) cells.push(cur.trim());
      if (cells.length && total && arabic / total > 0.5) cells.reverse();
      if (cells.length) rows.push(cells);
    });
    return rows;
  }

  async function parsePdf(buffer) {
    var lib = await loadPdfEngine();
    var data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var doc = await lib.getDocument({ data: data, isEvalSupported: false, useSystemFonts: true }).promise;
    var rows = [];
    var headerKey = '';
    for (var p = 1; p <= doc.numPages; p++) {
      var page = await doc.getPage(p);
      var content = await page.getTextContent();
      var pageRows = groupPdfLines(content.items || []);
      pageRows.forEach(function (r, ri) {
        var key = r.map(norm).join('|');
        /* رأس الجدول بيتكرر في أول كل صفحة — ما نضيفهوش كصف عميل */
        if (ri === 0 && headerKey && key === headerKey && r.length) return;
        rows.push(r);
      });
      if (!headerKey && rows.length > 1) headerKey = rows[0].map(norm).join('|');
    }
    try { if (doc.destroy) await doc.destroy(); } catch (e) {}
    if (!rows.length) throw new Error('الـPDF لا يحتوي على نص قابل للقراءة (غالباً صورة ممسوحة) — حوّله إلى Excel أو CSV');
    return [{ name: 'صفحات PDF', rows: rows }];
  }

  /* ---------- الواجهة: قراءة أي ملف ---------- */
  function fileExt(name) {
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  async function parseFile(file) {
    var name = (file && file.name) || '';
    var ext = fileExt(name);
    var buffer = null;
    if (file && typeof file.arrayBuffer === 'function') buffer = await file.arrayBuffer();
    else if (file && file.buffer) buffer = file.buffer;
    else throw new Error('تعذّر قراءة الملف');
    if (!buffer || !buffer.byteLength) throw new Error('الملف فاضي');

    var kind = ext === 'xlsx' || ext === 'xlsm' ? 'xlsx'
      : ext === 'pdf' ? 'pdf'
      : (ext === 'csv' || ext === 'txt' || ext === 'tsv' || ext === '') ? 'csv'
      : ext === 'xls' ? 'xls' : 'csv';

    if (kind === 'xls') {
      throw new Error('صيغة xls القديمة غير مدعومة — افتح الملف في Excel واحفظه بصيغة xlsx أو CSV');
    }
    if (kind === 'pdf') {
      return { name: name, kind: 'pdf', tables: await parsePdf(buffer) };
    }
    if (kind === 'xlsx') {
      /* بعض الملفات بتبدأ بحروف PK — نفكها، ولو فشلت نجربها كنص CSV */
      try {
        return { name: name, kind: 'xlsx', tables: await parseXlsx(buffer) };
      } catch (e) {
        var txt = decodeText(buffer);
        if (txt.indexOf(',') > -1 || txt.indexOf('\t') > -1) {
          return { name: name, kind: 'csv', tables: [{ name: 'البيانات', rows: parseDelimited(txt) }] };
        }
        throw e;
      }
    }
    var text = decodeText(buffer);
    return { name: name, kind: 'csv', tables: [{ name: 'البيانات', rows: parseDelimited(text) }] };
  }

  /* ---------- تحليل الأعمدة والربط ----------
     الهدف: أي ملف قديم — عناوينه بأي صيغة، أو من غير عناوين خالص —
     لازم يتقرأ صح. بنعمل تلات طبقات:
       1) صف العناوين: بنقيّم أول 20 صف وناخد الأعلى تطابقًا (مش بالضرورة الأول).
       2) كلمات العناوين: قاموس واسع + تطبيع عربي.
       3) نوع البيانات: لو عمود مالوش عنوان معروف، بنشوف قيمه
          (هاتف / رقم قومي / تاريخ / مبلغ / اسم) ونربطه.
     وكل ربط احتمالي بيتعلّم عليه بتنبيه للمستخدم يراجعه قبل الحفظ. */

  /* صف العناوين ممكن يكون تحت عنوان أو تاريخ تقرير أو سطر فاضي.
     بنرجّع -1 لما مفيش صف عناوين مقنع، وقتها نعتمد على نوع البيانات. */
  function detectHeaderRow(rows) {
    var limit = Math.min(rows.length, 20);
    var best = { index: -1, score: 0, matched: 0 };
    for (var i = 0; i < limit; i++) {
      var r = rows[i] || [];
      if (!r.length) continue;
      var matched = 0, textCells = 0, numericCells = 0, filled = 0;
      for (var c = 0; c < r.length; c++) {
        var v = String(r[c] == null ? '' : r[c]).trim();
        if (!v) continue;
        filled++;
        if (fieldOfHeader(v)) matched++;
        if (/^-?\d+([.,]\d+)?$/.test(latinDigits(v))) numericCells++;
        else textCells++;
      }
      if (!filled) continue;
      /* العناوين = كلمات معروفة + سطر نصي مش أرقام */
      /* حالة الملفات القديمة: عمود واحد بعنوان معروف (زي «الاسم») وباقي
         خلايا الصف أرقام بس (تليفون/مبلغ) — ده لسه صف عناوين، مش بيانات. */
      var knownPlusNumbers = matched >= 1 && numericCells >= 1 && matched + numericCells === filled;
      var score = matched * 3 + (textCells / filled >= 0.7 ? 1 : 0) + (knownPlusNumbers ? 2 : 0);
      if (score > best.score) best = { index: i, score: score, matched: matched };
      if (matched >= 3 || (knownPlusNumbers && matched >= 2)) break;
    }
    if (best.matched >= 2) return best.index;
    if (best.matched === 1 && best.score >= 4) return best.index;
    return -1;
  }

  function autoMapping(headers) {
    var map = {};
    headers.forEach(function (h, i) {
      var f = fieldOfHeader(h);
      if (f && map[f] == null) map[f] = i;
    });
    return map;
  }

  /* ---------- تنظيف القيم ---------- */
  /* أرقام الهواتف بتيجي بصيغ عبقرية: أرقام عربية، مسافات، شرطات،
     +20، 0020، أو صيغة علمية 1.00123E+10 من ملفات قديمة. */
  function normPhone(v) {
    var s = latinDigits(v).trim();
    if (!s) return '';
    var sci = s.match(/^(\d+(?:\.\d+)?)[eE]\+?(\d+)$/);
    if (sci) s = String(Math.round(parseFloat(sci[1]) * Math.pow(10, parseInt(sci[2], 10))));
    s = s.replace(/[^\d+]/g, '');
    if (s.indexOf('00') === 0) s = '+' + s.slice(2);
    if (/^\+?20\d{9,10}$/.test(s)) s = '0' + s.replace(/^\+?20/, '');
    s = s.replace(/^\+/, '');
    return /^\d{8,15}$/.test(s) ? s : '';
  }

  /* نستخدم الرقم المطبّع، ولو مش مطابق لأي صيغة معروفة نسيب الرقم كما هو
     (أرقام أرضية قديمة أو دولية) — الأهم ما نضيّعش بيانات المستخدم. */
  function phoneValue(v) {
    var raw = String(v == null ? '' : v);
    return normPhone(raw) || latinDigits(raw).replace(/\D/g, '');
  }

  /* أسماء العملاء بتيجي «السيد / محمد أحمد» أو «أ/ محمد» — نشيل اللقب */
  var NAME_PREFIX = /^(السيد|الاستاذ|الأستاذ|المهندس|الحاج|الحاجه|الحاجة|الدكتور|دكتور|كابتن|استاذ|أستاذ)\s*[\/\.\-:]?\s+/i;
  function cleanName(v) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    s = s.replace(/^(أ|ا|م|د)\s*[\/\.]\s*/, '');
    s = s.replace(NAME_PREFIX, '');
    return s.trim();
  }
  /* ============================================================
     محرّك الفهم والتوزيع
     ------------------------------------------------------------
     كل ملف بيعدّي على 4 مراحل قبل أي حفظ:
       1) استخراج: كل الأوراق + تحميل الخلايا المدمجة على نطاقها + PDF بكل صفحاته.
       2) تصنيف: كل سطر يتصنّف (بيانات / عناوين / قسم / إجمالي / ملاحظة / فاضي)
          والورقة الواحدة بتتقسّم لكتل (أقسام) كل كتلة ليها نوعها وأعمدتها.
       3) تحقق: السطر اللي مالوش اسم أو مبلغ مش بيتمسح — بيروح «قائمة مراجعة».
       4) تقرير: عدد المقروء / الموزّع على كل قسم / المستبعد وسببه / المراجعة.
     ============================================================ */

  var FOOTER_WORDS = ['اجمالي', 'اجمالى', 'الاجمالي', 'الاجمالى', 'المجموع', 'مجموع', 'كشف', 'تقرير', 'صفحه', 'page', 'فاتوره', 'الفتريه', 'total', 'sum', 'subtotal', 'grand'];

  /* صفوف الإجماليات والتجميع — أكبر سبب لسجلات وهمية مكررة في الملفات القديمة */
  var TOTAL_WORDS = ['اجمالي', 'اجمالى', 'الاجمالي', 'الاجمالى', 'المجموع', 'مجموع', 'النهائي', 'النهائيه', 'الكلي', 'كلي', 'total', 'grand total', 'sub total', 'subtotal', 'sum', 'balance'];

  /* سطور عناوين/طباعة/تواريخ التقرير — مش بيانات ولا سجلات */
  var META_WORDS = ['صفحه', 'page', 'تاريخ الطباعه', 'printed', 'print date', 'كشف حساب', 'تقرير', 'report', 'ملاحظه', 'ملاحظات', 'note', 'notes', 'فتره'];

  function filledCells(row) {
    var out = [];
    (row || []).forEach(function (v) {
      var s = String(v == null ? '' : v).trim();
      if (s) out.push(s);
    });
    return out;
  }

  function totalRowScore(text) {
    var n = norm(text);
    if (!n) return 0;
    var padded = ' ' + n + ' ';
    var score = 0;
    for (var i = 0; i < TOTAL_WORDS.length; i++) {
      var w = norm(TOTAL_WORDS[i]);
      if (!w) continue;
      if (n === w) return 3;
      if (n.indexOf(w) === 0) score = Math.max(score, 2);
      else if (padded.indexOf(' ' + w + ' ') > -1) score = Math.max(score, 1);
    }
    return score;
  }

  function isFooterRow(name) {
    var n = norm(name);
    if (!n) return true;
    for (var i = 0; i < FOOTER_WORDS.length; i++) {
      var w = norm(FOOTER_WORDS[i]);
      if (w && n.indexOf(w) === 0) return true;
    }
    if (/اجمالي|مجموع|total|grand/.test(n)) return true;
    /* صف فيه أرقام بس (ترقيم صفوف أو إجمالي) مش اسم عميل */
    return !/[a-z\u0600-\u06FF]/.test(n);
  }

  function entityScoreMap(text) {
    var s = { customers: 0, suppliers: 0, partners: 0, employees: 0 };
    Object.keys(s).forEach(function (e) { s[e] = entityWordHits(text, ENTITY_WORDS[e]); });
    return s;
  }

  /* تصنيف سطر واحد قبل أي تفسير للأعمدة */
  function classifyRow(row, ctx) {
    ctx = ctx || {};
    var filled = filledCells(row);
    if (!filled.length) return { kind: 'blank', reason: 'صف فاضي' };
    var uniq = {};
    filled.forEach(function (s) { uniq[norm(s)] = true; });
    var single = Object.keys(uniq).length === 1;
    var headerKey = ctx.headerKey || '';
    if (headerKey && row.map(norm).join('|') === headerKey) return { kind: 'header', reason: 'صف عناوين مكرر' };

    if (single) {
      var text = filled[0];
      if (totalRowScore(text) >= 2) return { kind: 'total', text: text, reason: 'سطر إجمالي/تجميع' };
      var scores = entityScoreMap(text);
      var best = '', bs = 0;
      ['employees', 'suppliers', 'partners', 'customers'].forEach(function (e) {
        if (scores[e] > bs) { best = e; bs = scores[e]; }
      });
      if (bs > 0) return { kind: 'section', entity: best, text: text, reason: 'عنوان قسم' };
      var n = norm(text);
      var looksMeta = /[:：]/.test(text) || n.length > 70 ||
        META_WORDS.some(function (w) { var nw = norm(w); return nw && n.indexOf(nw) === 0; }) ||
        /^[\d\s\/\.\,\-]+$/.test(text);
      if (looksMeta) return { kind: 'meta', text: text, reason: 'سطر عنوان أو ملاحظة' };
      return { kind: 'data' };
    }

    /* صف فيه عمود وصف + أرقام: لو أول خلية نصية إجمالي يبقى صف تجميع */
    var firstText = filled.filter(function (s) { return /[a-zA-Z\u0600-\u06FF]/.test(s); })[0] || '';
    if (firstText && totalRowScore(firstText) >= 2) return { kind: 'total', text: firstText, reason: 'سطر إجمالي/تجميع' };
    return { kind: 'data' };
  }

  /* ---------- بصمة العمود: نوع البيانات اللي جواه ---------- */
  function profileColumn(values) {
    var filled = [], cats = { phone: 0, nat: 0, numeric: 0, date: 0, text: 0, name: 0 };
    var nums = [], words = 0;
    (values || []).forEach(function (raw) {
      var s = String(raw == null ? '' : raw).trim();
      if (!s) return;
      filled.push(s);
      /* التاريخ بنعرفه من شكل الخلية نفسها (بها فاصل) — الرقم المجرّد
         ممكن يكون مبلغ، ولو اعتبرناه تاريخ Excel هنغلط في المبالغ. */
      var hasDateShape = /\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}/.test(latinDigits(s)) ||
        /\d{1,2}\s+[\u0600-\u06FF]{3,}/.test(s);
      if (hasDateShape && toISODate(s)) { cats.date++; return; }
      var lat = latinDigits(s);
      var d = lat.replace(/\D/g, '');
      var digitsOnly = /^[\d\s+\-().]+$/.test(lat);
      if (d.length === 14 && digitsOnly) { cats.nat++; return; }
      var looksPhone = digitsOnly && d.length >= 8 && d.length <= 15 &&
        (d.charAt(0) === '0' || d.indexOf('20') === 0 || lat.indexOf('+') === 0);
      if (looksPhone) { cats.phone++; return; }
      var num = toNumber(s);
      if (num > 0 && /[\d]/.test(s)) {
        cats.numeric++;
        nums.push(num);
        return;
      }
      var letters = s.replace(/[^\u0600-\u06FFa-zA-Z]/g, '');
      if (letters.length >= 3) {
        cats.text++;
        var w = s.split(/\s+/).filter(Boolean).length;
        words += w;
        if (!/\d/.test(s) && w >= 2 && w <= 5 && letters.length >= 5) cats.name++;
      }
    });
    var n = filled.length || 1;
    nums.sort(function (a, b) { return a - b; });
    return {
      count: filled.length,
      phoneRatio: cats.phone / n,
      natRatio: cats.nat / n,
      numericRatio: cats.numeric / n,
      dateRatio: cats.date / n,
      textRatio: cats.text / n,
      nameRatio: cats.name / n,
      avgWords: cats.text ? words / cats.text : 0,
      median: nums.length ? nums[Math.floor(nums.length / 2)] : 0,
      max: nums.length ? nums[nums.length - 1] : 0,
      samples: filled.slice(0, 3)
    };
  }

  function colValues(rows, start, width) {
    var cols = [];
    for (var c = 0; c < width; c++) cols.push([]);
    for (var i = Math.max(0, start); i < rows.length; i++) {
      var r = rows[i] || [];
      for (var c = 0; c < width; c++) cols[c].push(r[c] == null ? '' : r[c]);
    }
    return cols;
  }

  /* ربط الأعمدة اللي مالهاش عنوان معروف عن طريق نوع بياناتها */
  function inferFromContent(rows, headerRow, width, seed) {
    var mapping = {};
    var conf = {};
    var warnings = [];
    var cols = colValues(rows, headerRow + 1, width).map(profileColumn);
    var taken = {};
    Object.keys(seed || {}).forEach(function (k) {
      var v = seed[k];
      if (v != null && v >= 0) { mapping[k] = v; taken[v] = k; conf[k] = 1; }
    });
    function pick(key, min) {
      var best = -1, bestScore = 0;
      cols.forEach(function (p, i) {
        if (taken[i] != null || p.count < 1) return;
        if (p[key] > bestScore) { bestScore = p[key]; best = i; }
      });
      if (best < 0 || bestScore < (min == null ? 0.5 : min)) return null;
      return { index: best, score: bestScore };
    }
    function use(field, hit) {
      if (!hit) return;
      mapping[field] = hit.index;
      taken[hit.index] = field;
      conf[field] = Math.round(hit.score * 100) / 100;
    }

    if (mapping.name == null) use('name', pick('nameRatio', 0.45));
    if (mapping.phone == null) {
      use('phone', pick('phoneRatio', 0.6));
      if (mapping.phone != null) use('phone2', pick('phoneRatio', 0.6));
    }
    if (mapping.nationalId == null) use('nationalId', pick('natRatio', 0.6));
    if (mapping.date == null) use('date', pick('dateRatio', 0.6));

    /* المبالغ: الأرقام اللي مش هواتف ولا تواريخ. الأكبر = الإجمالي،
       وبعده الشهري/المدفوع/المتبقي/المقدم حسب الحجم. */
    var nums = [];
    cols.forEach(function (p, i) {
      if (taken[i] != null) return;
      if (p.numericRatio < 0.6) return;
      nums.push({ index: i, median: p.median, score: p.numericRatio });
    });
    nums.sort(function (a, b) { return b.median - a.median; });
    var order = mapping.date != null ? ['amount'] : ['total', 'monthly', 'paid', 'rest', 'down'];
    var inferredAmounts = 0;
    nums.forEach(function (col) {
      var field = null;
      for (var k = 0; k < order.length; k++) {
        if (mapping[order[k]] == null) { field = order[k]; break; }
      }
      if (!field) return;
      var totalIdx = mapping.total != null ? mapping.total : (mapping.amount != null ? mapping.amount : null);
      if (field === 'monthly' && totalIdx != null && col.median > cols[totalIdx].median * 0.95) field = 'paid';
      mapping[field] = col.index;
      conf[field] = Math.round(col.score * 100) / 100;
      inferredAmounts++;
    });

    if (headerRow < 0) {
      warnings.push('الملف مفيهوش صف عناوين واضح — الأعمدة اتعرّفت من نوع البيانات. راجع المعاينة قبل الحفظ.');
    } else {
      if (mapping.name != null && conf.name != null) warnings.push('عمود «اسم العميل» اتعرف من نوع البيانات — راجع الأسماء.');
      if (inferredAmounts) warnings.push('أعمدة المبالغ اتعرفت من نوع البيانات — راجع المبالغ دي.');
    }
    return { mapping: mapping, confidence: conf, warnings: warnings };
  }

  function cell(row, idx) {
    if (idx == null || idx < 0) return '';
    var v = row[idx];
    return v == null ? '' : String(v).trim();
  }

  /* صف العناوين ممكن يكون تحت عنوان أو تاريخ تقرير أو سطر فاضي.
     بنرجّع -1 لما مفيش صف عناوين مقنع، وقتها نعتمد على نوع البيانات. */
  function detectHeaderRow(rows) {
    var limit = Math.min(rows.length, 20);
    var best = { index: -1, score: 0, matched: 0 };
    for (var i = 0; i < limit; i++) {
      var r = rows[i] || [];
      if (!r.length) continue;
      var matched = 0, textCells = 0, numericCells = 0, filled = 0;
      for (var c = 0; c < r.length; c++) {
        var v = String(r[c] == null ? '' : r[c]).trim();
        if (!v) continue;
        filled++;
        if (fieldOfHeader(v)) matched++;
        if (/^-?\d+([.,]\d+)?$/.test(latinDigits(v))) numericCells++;
        else textCells++;
      }
      if (!filled) continue;
      /* حالة الملفات القديمة: عمود واحد بعنوان معروف (زي «الاسم») وباقي
         خلايا الصف أرقام بس (تليفون/مبلغ) — ده لسه صف عناوين، مش بيانات. */
      var knownPlusNumbers = matched >= 1 && numericCells >= 1 && matched + numericCells === filled;
      var score = matched * 3 + (textCells / filled >= 0.7 ? 1 : 0) + (knownPlusNumbers ? 2 : 0);
      if (score > best.score) best = { index: i, score: score, matched: matched };
      if (matched >= 3 || (knownPlusNumbers && matched >= 2)) break;
    }
    if (best.matched >= 2) return best.index;
    if (best.matched === 1 && best.score >= 4) return best.index;
    return -1;
  }

  function autoMapping(headers) {
    var map = {};
    headers.forEach(function (h, i) {
      var f = fieldOfHeader(h);
      if (f && map[f] == null) map[f] = i;
    });
    return map;
  }

  /* صف عناوين جوه الملف (مش الأول): لازم عمودين معروفين على الأقل،
     عشان صف بيانات فيه «اسم» + رقم مايتفسّرش كعنوان. */
  function rowHeaderInfo(row) {
    var filled = filledCells(row);
    var matched = 0, numericCells = 0, textCells = 0;
    filled.forEach(function (v) {
      var lat = latinDigits(v);
      if (/^-?\d+([.,]\d+)?$/.test(lat)) { numericCells++; return; }
      textCells++;
      /* العناوين قصيرة ومن غير أرقام — قيم البيانات ما بندوّرش عليها كلها
         عشان الملفات الكبيرة تتحلل بسرعة */
      if (v.length <= 40 && !/\d/.test(lat) && fieldOfHeader(v)) matched++;
    });
    if (!filled.length) return { matched: 0, candidate: false };
    var n = filled.length;
    var knownPlusNumbers = matched >= 1 && numericCells >= 1 && matched + numericCells === n;
    return {
      matched: matched,
      filled: n,
      candidate: matched >= 2 || (knownPlusNumbers && matched >= 2 && textCells === 0)
    };
  }

  /* ---------- تقطيع الورقة لكتل: كل قسم/جدول جوه نفس الورقة بيتقرأ لوحده ----------
     ملفات كتير بتحط «قائمة العملاء» ثم جدول، وتحته «قائمة الموردين» ثم جدول.
     التقطيع بيخلّي كل مجموعة تروح لقسمها الصح بدل ما كلهم يقعوا على قسم واحد. */
  function segmentBlocks(table, opts) {
    opts = opts || {};
    var sheetName = opts.sheetName || '';
    var probeHeader = opts.headerRow != null ? opts.headerRow : detectHeaderRow(table);
    var probeHeaders = opts.headers || [];
    if (!probeHeaders.length && probeHeader >= 0) {
      probeHeaders = (table[probeHeader] || []).map(function (x) { return String(x == null ? '' : x).trim(); });
    }
    var baseEntity = opts.entity || detectEntity(table, probeHeader, probeHeaders, sheetName).entity;
    var blocks = [];
    var cur = null;

    function headersAt(idx) {
      var h = idx >= 0 ? (table[idx] || []) : [];
      var out = [];
      for (var i = 0; i < h.length; i++) out.push(String(h[i] == null ? '' : h[i]).trim());
      return out;
    }
    function open(headerRow, headers, entity, title, start) {
      cur = {
        headerRow: headerRow,
        headers: headers || [],
        key: headerRow >= 0 ? (headers || []).map(norm).join('|') : '',
        entity: entity || baseEntity,
        title: title || '',
        start: start,
        end: table.length,
        confidence: 1,
        signals: []
      };
      blocks.push(cur);
    }

    var h0 = probeHeader != null ? Number(probeHeader) : detectHeaderRow(table);
    if (!(h0 >= 0)) h0 = -1;
    open(h0, h0 >= 0 ? headersAt(h0) : [], baseEntity, '', h0 >= 0 ? h0 + 1 : 0);

    for (var i = cur.start; i < table.length; i++) {
      var row = table[i] || [];
      var cls = classifyRow(row, { headerKey: cur.key });
      if (cls.kind === 'blank' || cls.kind === 'total' || cls.kind === 'meta') continue;
      if (cls.kind === 'header') continue;

      if (cls.kind === 'section') {
        cur.end = i;
        var nextEntity = cls.entity || cur.entity;
        open(cur.headerRow, cur.headers, nextEntity, cls.text, i + 1);
        cur.confidence = 0.9;
        cur.signals = ['عنوان القسم داخل الورقة'];
        continue;
      }

      var hi = rowHeaderInfo(row);
      if (hi.candidate) {
        var hdrs = headersAt(i);
        var key = hdrs.map(norm).join('|');
        if (key === cur.key) continue; /* نفس العناوين مكررة — تتخطى */
        cur.end = i;
        var ent = detectEntity(table.slice(0, i + 1), i, hdrs, sheetName);
        open(i, hdrs, ent.entity, '', i + 1);
        cur.confidence = ent.confidence;
        cur.signals = ent.signals || [];
      }
    }
    return blocks;
  }

  function blockWidth(table, block) {
    var w = (block.headers || []).length;
    var end = Math.min(table.length, block.end == null ? table.length : block.end);
    for (var i = Math.max(0, block.headerRow); i < end; i++) {
      var r = table[i] || [];
      if (r.length > w) w = r.length;
    }
    return w;
  }

  /* حقول معناها «السطر ده استكمال لنفس الطرف اللي فوقه» (خلية اسم مدمجة) */
  var ROW_DATA_FIELDS = ['total', 'monthly', 'down', 'paid', 'rest', 'amount', 'date', 'incoming', 'capital', 'withdrawals', 'share', 'salary'];

  /* ---------- بناء السجلات لكتلة واحدة ---------- */
  function buildRecords(ctx) {
    var table = ctx.table;
    var block = ctx.block;
    var mapping = ctx.mapping || {};
    var entity = ctx.entity;
    var mode = ctx.mode;
    var headers = block.headers || [];
    var headerRow = block.headerRow;
    var headerless = headerRow < 0;
    var headerKey = headerRow >= 0 ? headers.map(norm).join('|') : '';
    var start = Math.max(0, block.start != null ? block.start : (headerless ? 0 : headerRow + 1));
    var end = Math.min(table.length, block.end != null ? block.end : table.length);
    var records = [], review = [], excluded = {}, scanned = 0;
    var done = {};
    var prevName = '';
    var prevPhone = '';
    var prevRow = -99;

    function addEx(reason) { excluded[reason] = (excluded[reason] || 0) + 1; }
    function addReview(rowNo, reason, row, rec) {
      if (review.length >= 300) return;
      var parts = [];
      (row || []).forEach(function (v) {
        var s = String(v == null ? '' : v).trim();
        if (s) parts.push(s);
      });
      review.push({
        row: rowNo,
        reason: reason,
        raw: parts.slice(0, 6).join(' | '),
        entity: entity,
        record: rec || null,
        included: !!rec && records.indexOf(rec) > -1
      });
    }

    for (var i = start; i < end; i++) {
      var row = table[i] || [];
      var cls = classifyRow(row, { headerKey: headerKey });
      if (cls.kind === 'blank') continue;
      scanned++;
      if (cls.kind === 'header') { addEx('صف عناوين مكرر'); continue; }
      if (cls.kind === 'total') { addEx('صف إجمالي/تجميع'); continue; }
      if (cls.kind === 'section') { addEx('سطر عنوان قسم'); continue; }
      if (cls.kind === 'meta') { addEx('سطر عنوان أو ملاحظة'); continue; }

      /* صف عناوين بشكل تانى جوه نفس الجدول (ملفات مدموجة و PDF) */
      if (rowHeaderInfo(row).matched >= 2) { addEx('صف عناوين مكرر'); continue; }

      var rawName = cell(row, mapping.name);
      /* صف الإجمالي/التذييل بيتعرف من خلية الاسم نفسها قبل أي تعميم */
      if (rawName && isFooterRow(rawName)) {
        addEx('صف إجمالي/تذييل');
        continue;
      }
      var name = cleanName(rawName);
      var ownPhone = phoneValue(cell(row, mapping.phone));
      if (!name && prevName && i === prevRow + 1 && mapping.name != null) {
        /* خلية الاسم مدمجة في Excel — الاسم بيتكرر بصريًا مرة واحدة بس.
           الشرط: مايكونش معاه رقم مختلف عن اللي فوقه، وإلا يبقى طرف تاني
           من غير اسم ويروح «قائمة مراجعة» مش يتنسب للطرف الغلط. */
        var sameParty = !(ownPhone && prevPhone && ownPhone !== prevPhone);
        var hasData = ROW_DATA_FIELDS.some(function (f) {
          return mapping[f] != null && mapping[f] >= 0 && cell(row, mapping[f]) !== '';
        });
        if (sameParty && hasData) name = prevName;
      }
      if (!name) {
        /* Zero data loss: السطر مش بيتمسح — بيروح «قائمة مراجعة» بسبب واضح،
           ولو فيه بيانات كفاية بيبقى قابل للإضافة من الشاشة. */
        addEx('سطر بدون اسم');
        if (mapping.name != null) {
          var fallback = buildRecord(row, mapping, entity, mode, 'مراجعة: سطر بدون اسم');
          addReview(i + 1, 'سطر بدون اسم — فيه بيانات لكن مفيش اسم، استكمله أو أضفه يدويًا', row, fallback && hasAnyValue(fallback) ? fallback : null);
        }
        continue;
      }

      var rec = buildRecord(row, mapping, entity, mode, '');
      /* الاسم ممكن يكون جاي من خلية مدمجة فوق — نستخدم الاسم المعتمد */
      rec.name = name;
      if (mode === 'payments' && entity === 'customers') {
        var amt = Number(rec.amount || 0);
        if (!(amt > 0)) {
          addEx('دفعة بدون مبلغ');
          addReview(i + 1, 'صف دفعة مفيهوش مبلغ صالح', row, null);
          continue;
        }
      }
      if (mode === 'customers' && entity === 'customers' &&
        !rec.total && !rec.monthly && !rec.down && !rec.paid && !rec.duration) {
        rec.needsReview = 'مفيش أي مبلغ في السطر';
        rec.reviewReason = 'الاسم موجود بس مفيش أي مبلغ — اتضاف بقيمة صفر، راجعه';
      }
      if (entity === 'partners' && !rec.share && !rec.capital && !rec.withdrawals) {
        rec.needsReview = 'مفيش حصة أو رأس مال أو مسحوبات';
        rec.reviewReason = 'شريك بدون حصة/رأس مال/مسحوبات — راجع بياناته';
      }

      var dedupe = entity + '|' + mode + '|' + norm(name) + '|' + (rec.date || '') + '|' +
        (rec.amount || rec.total || rec.capital || 0) + '|' + (rec.phone || '');
      if (done[dedupe]) { addEx('سجل مكرر'); continue; }
      done[dedupe] = true;
      prevName = name;
      prevPhone = rec.phone || '';
      prevRow = i;
      records.push(rec);
      if (rec.reviewReason && review.length < 300) {
        review.push({ row: i + 1, reason: rec.reviewReason, raw: name, entity: entity, record: rec, included: true });
      }
    }

    return {
      records: records,
      review: review,
      excluded: excluded,
      scanned: scanned,
      headerless: headerless,
      headerKey: headerKey
    };
  }

  function hasAnyValue(rec) {
    if (!rec) return false;
    return Object.keys(rec).some(function (k) {
      var v = rec[k];
      if (k === 'name') return false;
      return typeof v === 'number' ? v > 0 : !!String(v || '').trim();
    });
  }

  /* تحويل سطر واحد لسجل بالشكل اللي القسم محتاجه */
  function buildRecord(row, mapping, entity, mode, notePrefix) {
    var note = cell(row, mapping.note);
    if (notePrefix) note = note ? notePrefix + ' — ' + note : notePrefix;

    if (entity === 'suppliers') {
      var supTotal = toNumber(cell(row, mapping.incoming != null && mapping.incoming >= 0 ? mapping.incoming : mapping.total));
      var supPaid = toNumber(cell(row, mapping.paid));
      var supRest = toNumber(cell(row, mapping.rest));
      if (!(supTotal > 0) && (supPaid > 0 || supRest > 0)) supTotal = supPaid + supRest;
      if (!(supRest > 0) && supTotal > 0) supRest = Math.max(supTotal - supPaid, 0);
      if (!(supPaid > 0) && supTotal > 0 && supRest > 0) supPaid = Math.max(supTotal - supRest, 0);
      return {
        name: cleanName(cell(row, mapping.name)),
        phone: phoneValue(cell(row, mapping.phone)),
        phone2: phoneValue(cell(row, mapping.phone2)),
        address: cell(row, mapping.address),
        job: cell(row, mapping.job),
        total: supTotal,
        paid: supPaid,
        rest: supRest,
        date: toISODate(cell(row, mapping.date)),
        note: note
      };
    }

    if (entity === 'partners') {
      var pShare = toNumber(cell(row, mapping.share));
      if (!(pShare > 0) || pShare > 100) pShare = 0;
      return {
        name: cleanName(cell(row, mapping.name)),
        phone: phoneValue(cell(row, mapping.phone)),
        role: cell(row, mapping.role),
        share: pShare,
        capital: toNumber(cell(row, mapping.capital != null && mapping.capital >= 0 ? mapping.capital : mapping.total)),
        withdrawals: toNumber(cell(row, mapping.withdrawals != null && mapping.withdrawals >= 0 ? mapping.withdrawals : mapping.paid)),
        date: toISODate(cell(row, mapping.date)),
        note: note
      };
    }

    if (entity === 'employees') {
      return {
        name: cleanName(cell(row, mapping.name)),
        phone: phoneValue(cell(row, mapping.phone)),
        phone2: phoneValue(cell(row, mapping.phone2)),
        nationalId: latinDigits(cell(row, mapping.nationalId)).replace(/\D/g, ''),
        address: cell(row, mapping.address),
        job: cell(row, mapping.job) || cell(row, mapping.role),
        salary: toNumber(cell(row, mapping.salary != null && mapping.salary >= 0 ? mapping.salary : mapping.total)),
        dueDay: Math.min(31, Math.max(0, Math.round(toNumber(cell(row, mapping.dueDay))))),
        status: cell(row, mapping.status),
        note: note
      };
    }

    if (mode === 'payments') {
      return {
        name: cleanName(cell(row, mapping.name)),
        phone: phoneValue(cell(row, mapping.phone)),
        date: toISODate(cell(row, mapping.date)),
        amount: toNumber(cell(row, mapping.amount != null && mapping.amount >= 0 ? mapping.amount : mapping.paid)),
        note: note
      };
    }

    var rec = {
      name: cleanName(cell(row, mapping.name)),
      phone: phoneValue(cell(row, mapping.phone)),
      phone2: phoneValue(cell(row, mapping.phone2)),
      nationalId: latinDigits(cell(row, mapping.nationalId)).replace(/\D/g, ''),
      address: cell(row, mapping.address),
      total: toNumber(cell(row, mapping.total)),
      down: toNumber(cell(row, mapping.down)),
      monthly: toNumber(cell(row, mapping.monthly)),
      duration: toNumber(cell(row, mapping.duration)),
      dueDay: Math.min(31, Math.max(0, Math.round(toNumber(cell(row, mapping.dueDay))))),
      startDate: toISODate(cell(row, mapping.startDate)),
      status: cell(row, mapping.status),
      paid: toNumber(cell(row, mapping.paid)),
      rest: toNumber(cell(row, mapping.rest)),
      note: note
    };
    return rec;
  }

  /* ---------- تحليل ورقة واحدة: كل الكتل + التقرير ---------- */
  function analyzeTable(rows, opts) {
    opts = opts || {};
    var src = Array.isArray(rows) ? rows : [];
    /* تسامح: أي صف جاي مش مصفوفة (نص خام) بيتعامل كخلية واحدة */
    var table = src.map(function (r) {
      if (Array.isArray(r)) return r;
      if (r == null) return [];
      return [String(r)];
    });
    var wanted = opts.headerRow != null ? Number(opts.headerRow) : null;
    var h0 = wanted != null ? wanted : detectHeaderRow(table);
    if (!(h0 >= 0)) h0 = -1;

    /* التقطيع بيشتغل دايمًا — حتى لو المستخدم عدّل الأعمدة يدويًا، الربط
       اليدوي بيتطبق على الجدول المعروض والباقي بيفضل يتعرف لوحده. */
    var blocks = segmentBlocks(table, { headerRow: h0, sheetName: opts.sheetName || '', entity: opts.entity || '' });

    var outBlocks = [];
    var warnings = [];
    var review = [];
    var excluded = {};
    var scanned = 0;

    blocks.forEach(function (b, bi) {
      var useManual = !!opts.mapping && bi === 0;
      var width = blockWidth(table, b);
      var headers = (b.headers || []).slice(0);
      while (headers.length < width) headers.push('');
      if (b.headerRow < 0) {
        for (var hi = 0; hi < width; hi++) if (!headers[hi]) headers[hi] = 'عمود ' + (hi + 1);
      }
      b.headers = headers;
      b.width = width;

      var mapping, confidence = {}, w2 = [];
      if (useManual) {
        mapping = {};
        Object.keys(opts.mapping).forEach(function (k) {
          var v = opts.mapping[k];
          mapping[k] = (v === '' || v == null) ? null : Number(v);
        });
      } else {
        var inferred = inferFromContent(table.slice(0, b.end), b.headerRow, width, autoMapping(headers));
        mapping = inferred.mapping;
        confidence = inferred.confidence;
        w2 = inferred.warnings || [];
      }

      /* ثقة كل عمود: عنوانه بيقول كده = مؤكد، غير كده = اتعرّف من نوع البيانات */
      var confOut = {};
      Object.keys(mapping).forEach(function (k) {
        var v = mapping[k];
        if (v == null || v < 0) return;
        var fromHeader = !useManual && b.headerRow >= 0 && fieldOfHeader(headers[v] || '') === k;
        confOut[k] = fromHeader ? 1 : (confidence[k] != null ? confidence[k] : 0.6);
      });

      var hasDate = mapping.date != null && mapping.date >= 0;
      var hasAmount = (mapping.amount != null && mapping.amount >= 0) || (mapping.paid != null && mapping.paid >= 0);
      var hasProfile = (mapping.total != null && mapping.total >= 0) ||
        (mapping.monthly != null && mapping.monthly >= 0) || (mapping.down != null && mapping.down >= 0);
      var mode = opts.mode || ((hasDate && hasAmount && !hasProfile) ? 'payments' : 'customers');
      /* الموردون والشركاء ليهم مسار واحد — مفيش «وضع دفعات» لهم */
      if (b.entity !== 'customers') mode = 'customers';
      /* في ملف بيانات العملاء عمود «المدفوع» معناه إجمالي المدفوع من العميل،
         وفي ملف الدفعات معناه مبلغ الدفعة. نطبّع الربط حسب الوضع. */
      if (mode === 'customers' && mapping.amount != null && mapping.amount >= 0) {
        if (mapping.paid == null || mapping.paid < 0) mapping.paid = mapping.amount;
        mapping.amount = null;
      }

      var built = buildRecords({ table: table, block: b, mapping: mapping, entity: b.entity, mode: mode });

      var bw = w2.slice(0);
      if (useManual) {
        var approx = Object.keys(confOut).filter(function (k) { return confOut[k] < 0.75; });
        if (approx.length) {
          bw.push('أعمدة مروّبة يدويًا عليك مراجعتها: ' +
            approx.map(function (k) { return FIELD_LABELS[k] || k; }).join('، '));
        }
      }
      if (mapping.name == null || mapping.name < 0) {
        bw.push('مفيش عمود «اسم ' + (b.entity === 'suppliers' ? 'المورد' : b.entity === 'partners' ? 'الشريك' : b.entity === 'employees' ? 'الموظف' : 'العميل') +
          '» اتعرّف عليه — اختاره بنفسك من قائمة الأعمدة تحت.');
      } else if (mode === 'customers' && b.entity === 'customers' && (mapping.phone == null || mapping.phone < 0)) {
        bw.push('مفيش عمود رقم هاتف — السجلات هتتطابق بالاسم بس، وممكن تتكرر لو الاسم مكتوب بصيغتين.');
      }
      if (!built.records.length && !built.scanned) bw.push('الجدول فاضي — مفيش صفوف بيانات فيه.');

      var mappedFields = Object.keys(mapping).filter(function (k) { return mapping[k] != null && mapping[k] >= 0; });

      var out = {
        entity: b.entity,
        title: b.title || '',
        entityConfidence: b.confidence,
        entitySignals: b.signals || [],
        headerRow: b.headerRow,
        headerless: b.headerRow < 0,
        headers: headers,
        mapping: mapping,
        confidence: confOut,
        warnings: bw,
        mode: mode,
        records: built.records,
        review: built.review,
        excluded: built.excluded,
        scanned: built.scanned,
        skipped: Object.keys(built.excluded).reduce(function (s, k) { return s + built.excluded[k]; }, 0),
        mappedFields: mappedFields,
        start: b.start,
        end: b.end
      };
      /* الكتل الفاضية (عنوان قسم فوقه عناوين على طول) مش بتتعرض */
      if (out.records.length || out.scanned || Object.keys(out.excluded).length) outBlocks.push(out);

      scanned += out.scanned;
      Object.keys(out.excluded).forEach(function (k) { excluded[k] = (excluded[k] || 0) + out.excluded[k]; });
      review = review.concat(out.review).slice(0, 300);
      warnings = warnings.concat(out.warnings);
      if (!opts.entity && out.entity !== 'customers' && out.entityConfidence < 0.85) {
        warnings.push('الجدول شكله «' + ENTITY_LABELS[out.entity] + '» — لو ده مش صح غيّر «نوع البيانات في الملف» من القائمة قبل الإضافة.');
      }
    });

    /* الجدول الأساسي = أول جدول فيه سجلات (باقي الجداول بتتعرض كلها في التقرير) */
    var primary = null;
    outBlocks.forEach(function (b) { if (!primary && b.records.length) primary = b; });
    if (!primary) primary = outBlocks[0] || {
      entity: opts.entity || 'customers', title: '', entityConfidence: 0.3, entitySignals: [],
      headerRow: h0, headerless: h0 < 0, headers: [], mapping: {}, confidence: {},
      warnings: [], mode: 'customers', records: [], review: [], excluded: {}, scanned: 0,
      skipped: 0, mappedFields: []
    };

    var skipped = Object.keys(excluded).reduce(function (s, k) { return s + excluded[k]; }, 0);
    if (!primary.records.length && !review.length) {
      warnings.push(primary.headerless
        ? 'مفيش صفوف صالحة — اختار صف العناوين يدويًا (أو اربط عمود الاسم) من الشاشة دي.'
        : 'مفيش صفوف صالحة — راجع «اسم العميل» ورقم صف العناوين تحت.');
    }

    return {
      entity: primary.entity,
      entityConfidence: primary.entityConfidence,
      entitySignals: primary.entitySignals,
      headerRow: primary.headerRow,
      headerless: primary.headerless,
      headers: primary.headers,
      mapping: primary.mapping,
      confidence: primary.confidence,
      warnings: warnings,
      mode: primary.mode,
      records: primary.records,
      review: review,
      excluded: excluded,
      scanned: scanned,
      skipped: skipped,
      mappedFields: primary.mappedFields,
      blocks: outBlocks,
      multipleBlocks: outBlocks.length > 1,
      blockCount: outBlocks.length
    };
  }

  function analyze(rows, opts) {
    return analyzeTable(rows, opts);
  }

  function yieldToUi() {
    return new Promise(function (res) {
      if (typeof setTimeout === 'function') setTimeout(res, 0);
      else res();
    });
  }

  /* ---------- تحليل ملف كامل: كل الأوراق + كل الأقسام جوه كل ورقة ----------
     بيرجّع تقرير كامل: كل قسم وعده، والمستبعد وسببه، وقائمة المراجعة.
     المعالجة على دفعات (كل ورقتين) عشان الملفات الكبيرة ما تجمّدش الواجهة. */
  async function analyzeDocument(tables, opts) {
    opts = opts || {};
    var out = {
      sheets: [],
      blocks: [],
      scanned: 0,
      rowCount: 0,
      excluded: {},
      review: [],
      warnings: [],
      recordsByEntity: { customers: [], suppliers: [], partners: [], employees: [] }
    };
    var list = Array.isArray(tables) ? tables : [];
    for (var si = 0; si < list.length; si++) {
      var t = list[si] || {};
      var rows = t.rows || [];
      out.rowCount += rows.length;
      var a = analyzeTable(rows, { sheetName: t.name || '', entity: opts.entity || '' });
      var sheetInfo = { name: t.name || ('ورقة ' + (si + 1)), headerRow: a.headerRow, entity: a.entity, scanned: a.scanned, records: 0, blocks: [] };
      a.blocks.forEach(function (b) {
        var hasRows = (b.records && b.records.length) || b.scanned;
        if (!hasRows) return;
        out.blocks.push({
          sheet: t.name || ('ورقة ' + (si + 1)),
          entity: b.entity,
          title: b.title || '',
          headerRow: b.headerRow,
          headers: b.headers,
          mapping: b.mapping,
          mode: b.mode,
          records: b.records || [],
          scanned: b.scanned || 0,
          excluded: b.excluded || {}
        });
        sheetInfo.blocks.push({ entity: b.entity, count: (b.records || []).length, title: b.title || '' });
        sheetInfo.records += (b.records || []).length;
        (b.records || []).forEach(function (r) { out.recordsByEntity[b.entity].push(r); });
      });
      out.sheets.push(sheetInfo);
      out.scanned += a.scanned || 0;
      Object.keys(a.excluded || {}).forEach(function (k) { out.excluded[k] = (out.excluded[k] || 0) + a.excluded[k]; });
      out.review = out.review.concat(a.review || []).slice(0, 300);
      (a.warnings || []).forEach(function (w) {
        if (out.warnings.length < 20) out.warnings.push((list.length > 1 ? sheetInfo.name + ': ' : '') + w);
      });
      if (si % 2 === 1) await yieldToUi();
    }
    return out;
  }

  global.NizamImport = {
    FIELDS: FIELDS,
    FIELD_LABELS: FIELD_LABELS,
    ENTITY_LABELS: ENTITY_LABELS,
    ENTITY_WORDS: ENTITY_WORDS,
    norm: norm,
    fieldOfHeader: fieldOfHeader,
    detectEntity: detectEntity,
    parseFile: parseFile,
    parseDelimited: parseDelimited,
    parseXlsx: parseXlsx,
    parseMerges: parseMerges,
    applyMergedCells: applyMergedCells,
    analyze: analyze,
    analyzeTable: analyzeTable,
    analyzeDocument: analyzeDocument,
    segmentBlocks: segmentBlocks,
    classifyRow: classifyRow,
    detectHeaderRow: detectHeaderRow,
    rowHeaderInfo: rowHeaderInfo,
    profileColumn: profileColumn,
    inferFromContent: inferFromContent,
    normPhone: normPhone,
    phoneValue: phoneValue,
    cleanName: cleanName,
    isFooterRow: isFooterRow,
    decodeText: decodeText,
    inflateRawJS: inflateRawJS,
    toNumber: toNumber,
    toISODate: toISODate
  };
})(typeof window !== 'undefined' ? window : globalThis);
