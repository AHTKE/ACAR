/* ============================================================
   org-profile-test.js — بيانات المؤسسة وتوزيعها
   1) لوحة الإعدادات فيها كل الحقول
   2) الحفظ بيحدّث البراند وعنوان الصفحة والتخزين
   3) التوقيع وترويسة التقارير مبنيين من نفس البيانات
   4) التوزيع موصول فعلاً: واتساب (app.js) والتقارير (export.js)
   ============================================================ */
'use strict';

const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const src = fs.readFileSync('dist/org-profile.js', 'utf8');
const appSrc = fs.readFileSync('dist/app.js', 'utf8');
const exportSrc = fs.readFileSync('dist/export.js', 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
};

const FIELDS = ['orgName', 'orgTagline', 'orgAddress', 'orgPhone', 'orgPhone2', 'orgEmail', 'orgHours', 'orgFooter'];
const html = '<!doctype html><html dir="rtl"><head><title>WorkFlow — نظام الإدارة المتكامل</title></head><body>' +
  '<div id="appBootCover"><div>AMW Code</div><div id="bootOrgName">نظام الإدارة المتكامل</div><div id="bootLoading">جارٍ التحميل…</div></div>' +
  '<div class="brand"><span class="brand__text"><strong>WorkFlow</strong><small>الإصدار 1.0</small></span></div>' +
  FIELDS.map((id) => '<input id="' + id + '" />').join('') +
  '<div id="orgPreview"></div><button id="orgSaveBtn"></button><button id="orgResetBtn"></button>' +
  '<script>' + src + '</script></body></html>';

const vc = new VirtualConsole();
const errs = [];
vc.on('jsdomError', (e) => errs.push(String((e && e.message) || e)));
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://127.0.0.1:4568/', virtualConsole: vc });
const w = dom.window;
const d = w.document;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async function run() {
await wait(120);

console.log('\n[1] الوحدة اتحمّلت');
ok('NizamOrg موجود', !!(w.NizamOrg && typeof w.NizamOrg.save === 'function'));
ok('مفيش أخطاء تنفيذ', errs.length === 0, errs.join(' | '));
ok('الحقول موجودة', FIELDS.every((id) => !!d.getElementById(id)));

console.log('\n[2] الحفظ');
d.getElementById('orgName').value = 'شركة النهضة للمقاولات';
d.getElementById('orgTagline').value = 'مقاولات وتشطيبات';
d.getElementById('orgAddress').value = '١٢ ش الجلاء — المنصورة';
d.getElementById('orgPhone').value = '01012345678';
d.getElementById('orgPhone2').value = '01198765432';
d.getElementById('orgEmail').value = 'info@nahda.example';
d.getElementById('orgHours').value = 'السبت – الخميس، ٩ ص – ٥ م';
d.getElementById('orgFooter').value = 'شكرًا لثقتكم';
d.getElementById('orgSaveBtn').click();

const saved = JSON.parse(w.localStorage.getItem('app_org_profile') || '{}');
ok('التخزين محلي كامل', saved.name === 'شركة النهضة للمقاولات' && saved.phone === '01012345678', JSON.stringify(saved));
ok('البراند اتغيّر', d.querySelector('.brand__text strong').textContent === 'شركة النهضة للمقاولات');
ok('وصف البراند اتغيّر', d.querySelector('.brand__text small').textContent === 'مقاولات وتشطيبات');
ok('عنوان الصفحة اتغيّر', /شركة النهضة/.test(d.title), d.title);
ok('المعاينة فيها العنوان', /المنصورة/.test(d.getElementById('orgPreview').textContent));
ok('غطاء الإقلاع أخد اسم المؤسسة', d.getElementById('bootOrgName').textContent === 'شركة النهضة للمقاولات', d.getElementById('bootOrgName').textContent);
ok('سطر «جارٍ التحميل…» ما اتغيّرش', /جارٍ التحميل/.test(d.getElementById('bootLoading').textContent), d.getElementById('bootLoading').textContent);

console.log('\n[3] التوقيع وترويسة التقارير');
const sign = w.NizamOrg.signature();
ok('التوقيع فيه الاسم', /شركة النهضة/.test(sign), sign);
ok('التوقيع فيه الأرقام', /01012345678/.test(sign) && /01198765432/.test(sign));
ok('التوقيع فيه المواعيد والعنوان', /مواعيد العمل/.test(sign) && /المنصورة/.test(sign));
const lines = w.NizamOrg.headerLines();
ok('ترويسة فيها الاسم والنشاط', lines[0] === 'شركة النهضة للمقاولات' && lines[1] === 'مقاولات وتشطيبات');
ok('ترويسة فيها التواصل', lines.some((l) => /01012345678/.test(l)));
ok('reportLine بيرجّع الاسم', w.NizamOrg.reportLine() === 'شركة النهضة للمقاولات');

console.log('\n[4] التوزيع موصول بالواتساب والتقارير');
ok('واتساب بيفهم {المؤسسة}', appSrc.indexOf("'{المؤسسة}'") > -1);
ok('واتساب بيفهم {هاتف}/{العنوان}', appSrc.indexOf("'{هاتف}'") > -1 && appSrc.indexOf("'{العنوان}'") > -1);
ok('واتساب بيضيف التوقيع', appSrc.indexOf('orgSignature()') > -1);
ok('تقارير Excel/PDF بتاخد الاسم', exportSrc.indexOf('orgName()') > -1);
ok('ترويسة التقرير فيها سطور المؤسسة', exportSrc.indexOf('orgLines()') > -1);

console.log('\n[5] المسح');
d.getElementById('orgResetBtn').click();
ok('التخزين اتفضّى', JSON.parse(w.localStorage.getItem('app_org_profile') || '{}').name === '');
ok('البراند رجع الافتراضي', d.querySelector('.brand__text strong').textContent === 'WorkFlow');

console.log('\nPASS: ' + pass + '   FAIL: ' + fail);
process.exit(fail ? 1 : 0);
})();
