/* ═════════════════════════════════════════════
   GEO — Full-Stack App (Firebase Auth + Firestore)
   ═════════════════════════════════════════════ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp, writeBatch, getDocs } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

/* ═════════ FIREBASE CONFIG ═════════ */
const firebaseConfig = {
    apiKey: "AIzaSyBS8YVUXHjTocsc6pdMmFWRqD_fHtuB1ag",
    authDomain: "geo-manegment-system.firebaseapp.com",
    projectId: "geo-manegment-system",
    storageBucket: "geo-manegment-system.firebasestorage.app",
    messagingSenderId: "890643009118",
    appId: "1:890643009118:web:e83d8e25ae23c17f776ecf"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const CUSTOMERS_COL = collection(db, 'customers');

/* ═════════ STATE ═════════ */
const STORAGE = { settings: 'geo_settings_v4', notes: 'geo_notes_v1', theme: 'geo_theme_v1' };
const STATUS_LABELS = { issued: 'صادر شده', processing: 'در حال بررسی', rejected: 'رد شده', canceled: 'کنسلی' };

let customers = [];
let settings = { usdRate: 70, perPage: 25 };
let filters = { search: '', status: 'all', sortKey: 'createdAt', sortDir: 'desc', page: 1, perPage: 25 };
let editingId = null, viewingId = null, confirmCallback = null, currentTab = 'home';
let unsubCustomers = null;
let homeStatusChart = null, homeFinanceChart = null, reportStatusChart = null;
let dataLoaded = false;

/* ═════════ UTILS ═════════ */
const $ = id => document.getElementById(id);
function esc(s) { if (s == null) return ''; return String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function formatUSD(n) { n = parseFloat(n) || 0; return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function formatNum(n) { return (parseFloat(n) || 0).toLocaleString('fa-IR'); }
function getPersianDate(input) {
    if (!input) return '—';
    const d = input instanceof Date ? input : new Date(input);
    if (isNaN(d.getTime())) return '—';
    try { return new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); }
    catch { return d.toISOString().slice(0, 10); }
}
function toISO(ts) {
    if (!ts) return null;
    if (ts.toDate) return ts.toDate().toISOString();
    if (ts instanceof Date) return ts.toISOString();
    return new Date(ts).toISOString();
}
function calcAge(dob) {
    if (!dob) return null;
    const d = new Date(dob);
    if (isNaN(d.getTime())) return null;
    const t = new Date();
    let age = t.getFullYear() - d.getFullYear();
    const m = t.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && t.getDate() < d.getDate())) age--;
    return age;
}
function isSameDayLocal(iso) {
    if (!iso) return false;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return false;
    const t = new Date();
    return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
}
function getEndDate(c) {
    if (!c.startDate || !c.duration) return null;
    const d = new Date(c.startDate);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() + parseInt(c.duration));
    return d;
}
function daysUntilEnd(c) {
    const e = getEndDate(c);
    if (!e) return null;
    return Math.ceil((e.getTime() - Date.now()) / 86400000);
}
function showToast(msg, type = 'success') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
    const colors = { success: 'var(--green)', error: 'var(--red)', info: 'var(--blue)' };
    t.innerHTML = `<i class="fas ${icons[type] || icons.info}" style="color:${colors[type] || colors.info}"></i> <span>${esc(msg)}</span>`;
    $('toast-container').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '0.3s'; setTimeout(() => t.remove(), 300); }, 2800);
}

/* ═════════ THEME & AUTH ═════════ */
function applyTheme(theme, save = true) {
    document.documentElement.setAttribute('data-theme', theme);
    const icon = $('theme-icon');
    if (icon) icon.className = 'fas ' + (theme === 'dark' ? 'fa-sun' : 'fa-moon');
    const l = $('theme-btn-light'), d = $('theme-btn-dark');
    if (l && d) { l.classList.toggle('active', theme === 'light'); d.classList.toggle('active', theme === 'dark'); }
    if (save) { try { localStorage.setItem(STORAGE.theme, theme); } catch {} }
}
function toggleTheme() { applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true); }
function setTheme(t) { applyTheme(t, true); showToast('تم اعمال شد', 'info'); }
function togglePassword() {
    const inp = $('login-password');
    const icon = $('pw-icon');
    if (inp.type === 'password') { inp.type = 'text'; icon.className = 'fas fa-eye-slash'; }
    else { inp.type = 'password'; icon.className = 'fas fa-eye'; }
}

setPersistence(auth, browserLocalPersistence).catch(console.warn);
$('login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('login-btn');
    const err = $('login-error');
    err.innerText = '';
    btn.disabled = true;
    try {
        await signInWithEmailAndPassword(auth, $('login-email').value, $('login-password').value);
    } catch (e) {
        err.innerText = 'ایمیل یا رمز عبور نادرست است.';
    } finally {
        btn.disabled = false;
    }
});

async function logout() {
    confirmAction('خروج', 'آیا از حساب خود خارج می‌شوید؟', async () => { await signOut(auth); });
}

onAuthStateChanged(auth, user => {
    $('loading-screen').style.display = 'none';
    if (user) {
        $('login-screen').style.display = 'none';
        $('app-container').style.display = 'flex';
        subscribeCustomers();
        initApp();
    } else {
        $('login-screen').style.display = 'flex';
        $('app-container').style.display = 'none';
        if (unsubCustomers) { unsubCustomers(); unsubCustomers = null; }
        customers = [];
    }
});

/* ═════════ FIRESTORE CRUD ═════════ */
function subscribeCustomers() {
    if (unsubCustomers) unsubCustomers();
    const q = query(CUSTOMERS_COL, orderBy('createdAt', 'desc'));
    unsubCustomers = onSnapshot(q, snapshot => {
        customers = snapshot.docs.map(d => {
            const data = d.data();
            return { ...data, id: d.id, createdAt: toISO(data.createdAt), updatedAt: toISO(data.updatedAt), history: data.history || [] };
        });
        dataLoaded = true;
        renderAll();
    }, err => {
        console.error(err);
        showToast('خطا در اتصال به دیتابیس. اینترنت را بررسی کنید.', 'error');
    });
}

function cleanCustomerData(data) {
    const out = {};
    Object.entries(data).forEach(([k, v]) => { if (v !== undefined && v !== null) out[k] = v; });
    return out;
}
async function fsAddCustomer(data) { return await addDoc(CUSTOMERS_COL, { ...cleanCustomerData(data), createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); }
async function fsUpdateCustomer(id, data) { await updateDoc(doc(db, 'customers', id), { ...cleanCustomerData(data), updatedAt: serverTimestamp() }); }
async function fsDeleteCustomer(id) { await deleteDoc(doc(db, 'customers', id)); }

/* ═════════ NAV & RENDER ═════════ */
const TAB_TITLES = { home: 'خانه', customers: 'مشتریان', reports: 'گزارش‌ها', tools: 'ابزارها' };
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.main-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    $('view-' + tab)?.classList.add('active');
    $('nav-' + tab)?.classList.add('active');
    $('page-title').innerText = TAB_TITLES[tab] || tab;
    if (tab === 'reports') renderReports();
    if (tab === 'tools') populateWaDropdown();
    if (tab === 'customers') renderTable();
    if (tab === 'home') renderHomeCharts();
}
function filterFromStat(status) { $('status-filter').value = status; switchTab('customers'); onSearch(); }
function onSearch() { filters.search = $('search-input').value.trim().toLowerCase(); filters.status = $('status-filter').value; filters.page = 1; renderTable(); }
function goPage(p) { filters.page = p; renderTable(); }
function setSort(key) { if (filters.sortKey === key) filters.sortDir = filters.sortDir === 'asc' ? 'desc' : 'asc'; else { filters.sortKey = key; filters.sortDir = 'asc'; } renderTable(); }

function getFilteredCustomers() {
    let arr = customers.slice();
    if (filters.search) {
        const q = filters.search;
        arr = arr.filter(c => (c.name||'').toLowerCase().includes(q) || (c.lastName||'').toLowerCase().includes(q) || (c.passport||'').toLowerCase().includes(q) || (c.phone||'').toLowerCase().includes(q) || (c.contractNo||'').toLowerCase().includes(q));
    }
    if (filters.status !== 'all') arr = arr.filter(c => c.status === filters.status);
    const k = filters.sortKey, dir = filters.sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
        let av = a[k], bv = b[k];
        if (['total', 'paid'].includes(k)) { av = parseFloat(av) || 0; bv = parseFloat(bv) || 0; }
        else { av = String(av || ''); bv = String(bv || ''); }
        return av < bv ? -1 * dir : (av > bv ? 1 * dir : 0);
    });
    return arr;
}

function getBadge(status) {
    const map = { issued: ['b-issued', 'صادر شده'], processing: ['b-process', 'در حال بررسی'], rejected: ['b-rejected', 'رد شده'], canceled: ['b-canceled', 'کنسلی'] };
    const [cls, label] = map[status] || ['b-canceled', status || '—'];
    return `<span class="badge ${cls}">${label}</span>`;
}

function renderStats() {
    $('stat-total').innerText = formatNum(customers.length);
    $('stat-issued').innerText = formatNum(customers.filter(c => c.status === 'issued').length);
    $('stat-process').innerText = formatNum(customers.filter(c => c.status === 'processing').length);
    $('stat-rejected').innerText = formatNum(customers.filter(c => c.status === 'rejected').length);
    $('stat-canceled').innerText = formatNum(customers.filter(c => c.status === 'canceled').length);
}

function renderTable() {
    if (!dataLoaded) return;
    const arr = getFilteredCustomers();
    const totalPages = Math.max(1, Math.ceil(arr.length / filters.perPage));
    if (filters.page > totalPages) filters.page = totalPages;
    const start = (filters.page - 1) * filters.perPage;
    const pageData = arr.slice(start, start + filters.perPage);

    const tbody = $('table-body');
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="40" class="empty-state">مشتری‌ای یافت نشد.</td></tr>';
    } else {
        tbody.innerHTML = pageData.map(c => {
            const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
            const age = calcAge(c.dateOfBirth);
            const sid = `'${c.id}'`;
            return `<tr>
                <td style="font-weight:bold;">${esc(c.name)}</td><td>${esc(c.lastName)}</td><td>${esc(c.father)}</td><td>${esc(c.mother)}</td><td dir="ltr">${esc(c.latinName)}</td>
                <td>${c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '—'}</td><td>${age || '—'}</td><td>${esc(c.province)}</td><td>${esc(c.maritalStatus)}</td><td>${esc(c.militaryStatus)}</td>
                <td dir="ltr">${esc(c.passport)}</td><td>${c.passportIssueDate ? getPersianDate(c.passportIssueDate) : '—'}</td><td>${c.passportExpiryDate ? getPersianDate(c.passportExpiryDate) : '—'}</td>
                <td dir="ltr">${esc(c.tazkira)}</td><td dir="ltr">${esc(c.codeAdab)}</td><td dir="ltr">${esc(c.phone)}</td><td dir="ltr">${esc(c.phone2)}</td>
                <td dir="ltr">${esc(c.email)}</td><td>${esc(c.address)}</td><td>${esc(c.university)}</td><td>${esc(c.major)}</td><td>${esc(c.degree)}</td><td>${esc(c.semester)}</td><td>${esc(c.languageCert)}</td>
                <td>${esc(c.contractNo)}</td><td>${esc(c.billNo)}</td><td>${c.startDate ? getPersianDate(c.startDate) : '—'}</td><td>${c.duration || '—'} روز</td>
                <td>${formatUSD(c.total)}</td><td class="money-pos">${formatUSD(c.paid)}</td><td class="${remain > 0 ? 'money-neg' : 'money-pos'}">${formatUSD(remain)}</td>
                <td>${esc(c.assignedEmployee)}</td><td>${getBadge(c.status)}</td><td>${c.lastStatusUpdate ? getPersianDate(c.lastStatusUpdate) : '—'}</td><td>${esc(c.notes)}</td>
                <td>${esc(c.folderName)}</td><td>${esc(c.customField1)}</td><td>${esc(c.customField2)}</td><td>${esc(c.customField3)}</td>
                <td>
                    <button class="btn-action view" onclick="openView(${sid})"><i class="fas fa-eye"></i></button>
                    <button class="btn-action edit" onclick="openEditModal(${sid})"><i class="fas fa-edit"></i></button>
                    <button class="btn-action delete" onclick="deleteCustomer(${sid})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('');
    }

    const pag = $('pagination');
    pag.innerHTML = `<button class="page-btn" ${filters.page === 1 ? 'disabled' : ''} onclick="goPage(${filters.page - 1})">قبلی</button>
        <span class="page-info">صفحه ${formatNum(filters.page)} از ${formatNum(totalPages)}</span>
        <button class="page-btn" ${filters.page === totalPages ? 'disabled' : ''} onclick="goPage(${filters.page + 1})">بعدی</button>`;
}

/* ═════════ EDIT & SAVE ═════════ */
const EDIT_FIELDS = ['name','lastName','latinName','father','mother','dateOfBirth','province','maritalStatus','militaryStatus','passport','passportIssueDate','passportExpiryDate','tazkira','codeAdab','phone','phone2','email','address','university','major','degree','semester','languageCert','contractNo','billNo','startDate','duration','total','paid','assignedEmployee','status','lastStatusUpdate','notes','folderName','customField1','customField2','customField3'];

function openEditModal(id = null) {
    editingId = id;
    document.querySelectorAll('.form-error').forEach(el => el.innerText = '');
    if (id) {
        const c = customers.find(x => x.id === id);
        $('edit-modal-title').innerText = 'ویرایش اطلاعات مشتری';
        $('edit-id').value = c.id;
        EDIT_FIELDS.forEach(k => { const el = $('e-' + k); if (el) el.value = c[k] || ''; });
    } else {
        $('edit-modal-title').innerText = 'ثبت مشتری جدید';
        $('edit-id').value = '';
        EDIT_FIELDS.forEach(k => { const el = $('e-' + k); if (el) el.value = ''; });
        $('e-duration').value = 60;
        $('e-startDate').value = new Date().toISOString().slice(0, 10);
        $('e-lastStatusUpdate').value = new Date().toISOString().slice(0, 10);
    }
    openModal('edit-modal');
}

function validateForm() {
    let ok = true;
    const setErr = (k, m) => { const e = $('err-' + k); if (e) { e.innerText = m; ok = false; } };
    ['name','lastName','total','paid','duration','passport','tazkira','phone'].forEach(k => { const e = $('err-' + k); if(e) e.innerText=''; });

    if (!$('e-name').value.trim()) setErr('name', 'نام الزامی است');
    if (!$('e-lastName').value.trim()) setErr('lastName', 'تخلص الزامی است');
    const total = parseFloat($('e-total').value), paid = parseFloat($('e-paid').value);
    if (isNaN(total) || isNaN(paid) || paid > total) setErr('paid', 'مبالغ نامعتبر است');

    const passport = $('e-passport').value.trim();
    const tazkira = $('e-tazkira').value.trim();
    const phone = $('e-phone').value.trim();
    if (passport && customers.some(c => c.id !== editingId && c.passport === passport)) setErr('passport', 'این پاسپورت تکراری است');
    if (tazkira && customers.some(c => c.id !== editingId && c.tazkira === tazkira)) setErr('tazkira', 'این تذکره تکراری است');
    if (phone && customers.some(c => c.id !== editingId && c.phone === phone)) setErr('phone', 'این تماس تکراری است');

    return ok;
}

async function saveCustomer() {
    if (!validateForm()) { showToast('خطاهای فرم را برطرف کنید', 'error'); return; }
    const g = k => $('e-' + k).value;
    const status = g('status');
    const oldC = editingId ? customers.find(c => c.id === editingId) : null;
    
    const data = {};
    EDIT_FIELDS.forEach(k => { data[k] = ['total','paid','duration'].includes(k) ? (parseFloat(g(k)) || 0) : g(k).trim(); });

    if (oldC && oldC.status !== status) {
        data.lastStatusUpdate = new Date().toISOString().slice(0, 10);
        data.history = [...(oldC.history || []), { from: oldC.status, to: status, date: new Date().toISOString(), user: auth.currentUser?.email || 'Admin' }];
    }

    try {
        if (editingId) await fsUpdateCustomer(editingId, data);
        else await fsAddCustomer(data);
        closeModal('edit-modal');
        showToast('ذخیره شد');
    } catch (e) { showToast('خطا در ذخیره‌سازی', 'error'); }
}

function deleteCustomer(id) {
    confirmAction('حذف', 'آیا مطمئن هستید؟', async () => { await fsDeleteCustomer(id); showToast('حذف شد', 'error'); });
}

/* ═════════ VIEW & EXPORT ═════════ */
function openView(id) {
    const c = customers.find(x => x.id === id);
    viewingId = id;
    $('view-title').innerText = `${c.name} ${c.lastName}`;
    const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
    
    const sections = [
        { title: 'شخصی', rows: [['نام', c.name], ['تخلص', c.lastName], ['نام لاتین', c.latinName], ['پدر', c.father], ['مادر', c.mother], ['ولایت', c.province]] },
        { title: 'مدارک', rows: [['پاسپورت', c.passport], ['تذکره', c.tazkira], ['کد ادب', c.codeAdab], ['تماس', c.phone], ['تماس ۲', c.phone2], ['ایمیل', c.email], ['آدرس', c.address]] },
        { title: 'تحصیلی', rows: [['دانشگاه', c.university], ['رشته', c.major], ['مقطع', c.degree], ['مدرک زبان', c.languageCert]] },
        { title: 'مالی', rows: [['قرارداد', c.contractNo], ['شروع', getPersianDate(c.startDate)], ['مدت', c.duration + ' روز'], ['کل', formatUSD(c.total)], ['پرداختی', formatUSD(c.paid)], ['باقی', formatUSD(remain)]] },
        { title: 'اختصاصی', rows: [['پوشه', c.folderName], ['فیلد ۱', c.customField1], ['فیلد ۲', c.customField2], ['فیلد ۳', c.customField3]] }
    ];

    let html = sections.map(sec => `<div class="detail-section"><h4>${sec.title}</h4>${sec.rows.map(([k,v]) => `<div class="detail-row"><span>${k}</span><span>${esc(v) || '—'}</span></div>`).join('')}</div>`).join('');
    $('view-body').innerHTML = html;
    openModal('view-modal');
}

function exportPDF() {
    const c = customers.find(x => x.id === viewingId);
    html2pdf().from($('view-body')).set({ filename: `GEO_${c.name}.pdf`, jsPDF: { format: 'a4' } }).save();
}
function exportWord() {
    const c = customers.find(x => x.id === viewingId);
    const html = `<html dir="rtl"><body>${$('view-body').innerHTML}</body></html>`;
    const url = 'data:application/vnd.ms-word;charset=utf-8,' + encodeURIComponent(html);
    const a = document.createElement('a'); a.href = url; a.download = `GEO_${c.name}.doc`; a.click();
}

function openExportModal() { openModal('export-modal'); }
function toggleExportAll(s) { document.querySelectorAll('#export-groups input').forEach(i => i.checked = s); }
function exportExcel() {
    const rows = customers.map(c => ({
        'نام': c.name, 'تخلص': c.lastName, 'پاسپورت': c.passport, 'تماس': c.phone,
        'دانشگاه': c.university, 'مبلغ کل': c.total, 'پرداختی': c.paid,
        'باقی': (parseFloat(c.total)||0) - (parseFloat(c.paid)||0), 'وضعیت': STATUS_LABELS[c.status] || c.status,
        'پوشه اسناد': c.folderName, 'فیلد ۱': c.customField1, 'فیلد ۲': c.customField2, 'فیلد ۳': c.customField3
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!dir'] = 'rtl';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'GEO');
    XLSX.writeFile(wb, `GEO_${new Date().toISOString().slice(0,10)}.xlsx`);
}

/* ═════════ WHATSAPP & TOOLS ═════════ */
const WA_FOOTER = `\n\n──────────────────\n🏢 شرکت مشاوره تحصیلی غرجستان (GEO)\n📍 آدرس: کابل، دشت برچی، قلعه نو، روبروی تالار عروسی بهار سراب، مارکیت نبوت، منزل ۳، دفتر نمبر ۵\n📞 تماس: ۰۷۰۷۸۴۶۲۹۱ | ۰۷۸۴۰۳۰۲۴۰\n📢 کانال واتساپ: [لینک کانال]`;

const WA_TEMPLATES = {
    issued: c => `سلام ${c.name} جان، امیدواریم حالتان خوب باشد. 🌸\n\nبا کمال خوشحالی به اطلاع می‌رسانیم که ویزای شما برای دانشگاه ${c.university || 'موردنظر'} صادر گردید. 🎉\nشماره قرارداد شما: ${c.contractNo || '—'}\n\nجهت تکمیل نهایی پرونده، خواهشمند است مبلغ باقی‌مانده ($${(c.total - c.paid).toLocaleString()}) را تسویه فرمایید. پس از تسویه، لطفاً جهت تحویل ویزا به دفتر مراجعه نمایید.\n\nبا آرزوی موفقیت.` + WA_FOOTER,
    processing: c => `سلام ${c.name} جان، امیدواریم حالتان خوب باشد. 🌸\n\nبدینوسیله به اطلاع می‌رسانیم که پرونده شما (قرارداد شماره ${c.contractNo || '—'}) برای دانشگاه ${c.university || 'موردنظر'} در حال بررسی می‌باشد و مراحل اداری آن با جدیت در جریان است. ⏳\n\nبه محض دریافت نتیجه، بلافاصله شما را در جریان قرار خواهیم داد.\nاز صبر و اعتماد شما سپاسگزاریم.` + WA_FOOTER,
    rejected: c => `سلام ${c.name} جان، امیدواریم حالتان خوب باشد. 🌸\n\nبا کمال تأسف به اطلاع می‌رسانیم که متأسفانه پرونده شما (قرارداد شماره ${c.contractNo || '—'}) برای دانشگاه ${c.university || 'موردنظر'} نتیجه مطلوب دریافت نکرد. 😔\n\nاما نگران نباشید! تیم مشاوره ما آماده است تا بهترین گزینه‌های جایگزین (نظیر ترکیه، روسیه، قزاقستان و غیره) را برای شما بررسی نماید. لطفاً جهت مشاوره رایگان با ما در تماس باشید. 🌍` + WA_FOOTER,
    missing_docs: c => `سلام ${c.name} جان، امیدواریم حالتان خوب باشد. 🌸\n\nجهت پیشبرد سریع‌تر پرونده شما (قرارداد شماره ${c.contractNo || '—'})، نیازمند تکمیل مدارک زیر می‌باشیم: 📄\n\n✅ کپی پاسپورت معتبر\n✅ کپی تذکره\n✅ عکس پاسپورت‌سایز\n✅ مدارک تحصیلی ترجمه‌شده\n\nلطفاً در اسرع وقت مدارک فوق را به دفتر ما ارسال فرمایید.` + WA_FOOTER,
    delay: c => `سلام ${c.name} جان، امیدواریم حالتان خوب باشد. 🌸\n\nبدینوسیله عذرخواهی ما را بابت تاخیر پیش‌آمده در روند اداری پرونده شما (قرارداد شماره ${c.contractNo || '—'}) پذیرا باشید. 🙏\n\nاین تاخیر به دلیل حجم بالای بررسی‌های سفارت بوده و پرونده شما در اولویت قرار دارد. به محض دریافت وقت سفارت، بلافاصله با شما تماس خواهیم گرفت.` + WA_FOOTER,
    cancelled: c => `سلام ${c.name} جان،\n\nبا توجه به درخواست شما مبنی بر لغو پرونده (قرارداد شماره ${c.contractNo || '—'})، بدینوسیله لغو آن تایید می‌گردد. 🚫\n\nدر صورت تمایل به ادامه تحصیل در آینده، همواره در خدمت شما خواهیم بود.` + WA_FOOTER,
    address_request: () => `سلام و وقت بخیر. 🌸\n\nآدرس دقیق دفتر ما به شرح زیر است:\n📍 کابل، دشت برچی، قلعه نو، روبروی تالار عروسی بهار سراب، مارکیت نبوت، منزل ۳، دفتر نمبر ۵.\n\nمنتظر حضور شما هستیم.` + WA_FOOTER,
    greeting: () => `سلام و وقت بخیر. 🌸\n\nبه مجموعه مشاوره تحصیلی غرجستان (GEO) خوش آمدید. جهت راهنمایی درخصوص اخذ پذیرش، ویزا و مشاوره تحصیلی، لطفاً سوال خود را بفرمایید تا همکاران ما در اسرع وقت پاسخگوی شما باشند. 🙏` + WA_FOOTER
};

function populateWaDropdown() {
    const sel = $('wa-customer');
    sel.innerHTML = '<option value="custom">-- شماره غیر مشتری --</option>' + customers.map(c => `<option value="${c.id}">${c.name} ${c.lastName} - ${c.contractNo||'بدون قرارداد'}</option>`).join('');
}

function onWaCustomerChange() {
    const id = $('wa-customer').value;
    if (id !== 'custom') {
        const c = customers.find(x => x.id === id);
        if (c) $('wa-phone').value = c.phone || '';
    } else {
        $('wa-phone').value = '';
    }
    generateWaMessage();
}

function generateWaMessage() {
    const id = $('wa-customer').value;
    const tpl = $('wa-template').value;
    if (!tpl) { $('wa-preview').value = ''; return; }
    
    let c = { name: 'همراه گرامی', university: '', contractNo: '', total: 0, paid: 0 };
    if (id !== 'custom') c = customers.find(x => x.id === id) || c;
    
    $('wa-preview').value = WA_TEMPLATES[tpl](c);
}

function copyWaMessage() {
    const t = $('wa-preview');
    if (!t.value) return;
    t.select(); document.execCommand('copy');
    showToast('کپی شد');
}

function sendWaMessage() {
    let phone = $('wa-phone').value.replace(/\D/g, '');
    const msg = $('wa-preview').value;
    if (!phone || !msg) return showToast('شماره یا پیام خالی است', 'error');
    if (phone.startsWith('0')) phone = '93' + phone.slice(1);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
}

/* ═════════ UTILS & INIT ═════════ */
function openModal(id) { $(id).classList.add('active'); }
function closeModal(id) { $(id).classList.remove('active'); }
function confirmAction(title, msg, cb) { $('confirm-title').innerText = title; $('confirm-message').innerText = msg; $('confirm-yes-btn').onclick = () => { closeModal('confirm-modal'); cb(); }; openModal('confirm-modal'); }

let calcStr = '';
function calcKey(v) {
    const screen = $('calc-screen');
    if (v === 'C') { calcStr = ''; screen.innerText = '0'; return; }
    if (v === '=') { try { calcStr = eval(calcStr).toString(); screen.innerText = calcStr; } catch { screen.innerText = 'خطا'; } return; }
    calcStr += v; screen.innerText = calcStr;
}

function initApp() {
    const theme = localStorage.getItem(STORAGE.theme);
    applyTheme(theme || 'light', false);
    $('page-date').innerText = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date());
    renderAll();
    setInterval(() => { $('page-date').innerText = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date()); }, 60000);
}

function renderAll() {
    renderStats();
    renderTable();
    if (currentTab === 'home') renderHomeCharts();
}

// Global Exposure
Object.assign(window, { switchTab, filterFromStat, onSearch, goPage, setSort, openEditModal, saveCustomer, deleteCustomer, openView, exportPDF, exportWord, openExportModal, toggleExportAll, exportExcel, onWaCustomerChange, generateWaMessage, copyWaMessage, sendWaMessage, logout, toggleTheme, setTheme, togglePassword, closeModal, openModal, calcKey });