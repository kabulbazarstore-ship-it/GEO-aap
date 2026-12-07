/* ═════════════════════════════════════════════
   GEO — Full-Stack App (Firebase Auth + Firestore)
   ═════════════════════════════════════════════ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
    getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
    getFirestore, collection, addDoc, updateDoc, deleteDoc, doc,
    onSnapshot, query, orderBy, serverTimestamp, writeBatch, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

/* ═════════ FIREBASE CONFIG ═════════ */
const firebaseConfig = {
    apiKey: "AIzaSyCJBtfatsVRxsJLnnBbiq3oUm9xNZFQLXc",
    authDomain: "my-app-dd69f.firebaseapp.com",
    databaseURL: "https://my-app-dd69f-default-rtdb.firebaseio.com",
    projectId: "my-app-dd69f",
    storageBucket: "my-app-dd69f.firebasestorage.app",
    messagingSenderId: "204375477482",
    appId: "1:204375477482:web:62477e152989da3b0e1b93",
    measurementId: "G-RDFFYH6KL9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const CUSTOMERS_COL = collection(db, 'customers');

/* ═════════ STATE ═════════ */
const STORAGE = { settings: 'geo_settings_v3', notes: 'geo_notes_v1', theme: 'geo_theme_v1' };
const STATUS_LABELS = { issued: 'صادر شده', processing: 'در حال بررسی', rejected: 'رد شده', canceled: 'کنسلی' };

let customers = [];
let settings = { usdRate: 70, perPage: 25 };
let filters = { search: '', status: 'all', sortKey: 'createdAt', sortDir: 'desc', page: 1, perPage: 25 };
let editingId = null, viewingId = null, confirmCallback = null, currentTab = 'home';
let unsubCustomers = null;
let homeStatusChart = null, homeFinanceChart = null, reportStatusChart = null, reportFinanceChart = null;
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
function getPersianDateLong(input) {
    const d = input instanceof Date ? input : new Date(input || Date.now());
    if (isNaN(d.getTime())) return '—';
    try { return new Intl.DateTimeFormat('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(d); }
    catch { return d.toLocaleDateString('en-GB'); }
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
function updateLastSavedInfo() {
    const el = $('last-saved-info');
    if (el) el.innerText = `مجموع: ${customers.length} مشتری — ${new Date().toLocaleTimeString('fa-IR')}`;
}

/* ═════════ THEME ═════════ */
function applyTheme(theme, save = true) {
    document.documentElement.setAttribute('data-theme', theme);
    const icon = $('theme-icon');
    if (icon) icon.className = 'fas ' + (theme === 'dark' ? 'fa-sun' : 'fa-moon');
    const l = $('theme-btn-light'), d = $('theme-btn-dark');
    if (l && d) { l.classList.toggle('active', theme === 'light'); d.classList.toggle('active', theme === 'dark'); }
    if (save) {
        try { localStorage.setItem(STORAGE.theme, theme); } catch {}
        setTimeout(() => { if (currentTab === 'home') renderHomeCharts(); if (currentTab === 'reports') renderReports(); }, 50);
    }
}
function setTheme(t) { applyTheme(t, true); showToast('تم ' + (t === 'dark' ? 'تاریک' : 'روشن') + ' اعمال شد', 'info'); }
function toggleTheme() { applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true); }
function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }

/* ═════════ AUTH ═════════ */
setPersistence(auth, browserLocalPersistence).catch(console.warn);

$('login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('login-email').value.trim();
    const password = $('login-password').value;
    const err = $('login-error');
    const btn = $('login-btn');
    err.innerText = '';
    btn.disabled = true;
    btn.querySelector('.btn-text').style.display = 'none';
    btn.querySelector('.btn-loader').style.display = 'inline-block';
    try {
        await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
        const map = {
            'auth/invalid-email': 'ایمیل نامعتبر است.',
            'auth/user-not-found': 'کاربری با این ایمیل یافت نشد.',
            'auth/wrong-password': 'رمز عبور نادرست است.',
            'auth/invalid-credential': 'ایمیل یا رمز عبور نادرست است.',
            'auth/too-many-requests': 'تلاش‌های زیاد. لطفاً بعداً امتحان کنید.',
            'auth/network-request-failed': 'خطای شبکه. اتصال خود را بررسی کنید.'
        };
        err.innerText = map[e.code] || 'خطا در ورود. دوباره تلاش کنید.';
    } finally {
        btn.disabled = false;
        btn.querySelector('.btn-text').style.display = 'inline-block';
        btn.querySelector('.btn-loader').style.display = 'none';
    }
});

async function logout() {
    confirmAction('خروج', 'آیا از حساب خود خارج می‌شوید؟', async () => {
        try { await signOut(auth); showToast('خارج شدید', 'info'); }
        catch (e) { showToast('خطا در خروج', 'error'); }
    });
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

/* ═════════ FIRESTORE SUBSCRIBE ═════════ */
function subscribeCustomers() {
    if (unsubCustomers) unsubCustomers();
    const q = query(CUSTOMERS_COL, orderBy('createdAt', 'desc'));
    unsubCustomers = onSnapshot(q, snapshot => {
        customers = snapshot.docs.map(d => {
            const data = d.data();
            return {
                ...data,
                id: d.id,
                createdAt: toISO(data.createdAt) || new Date().toISOString(),
                updatedAt: toISO(data.updatedAt) || new Date().toISOString(),
                history: data.history || [] // تاریخچه پرونده
            };
        });
        dataLoaded = true;
        renderAll();
    }, err => {
        console.error('Firestore error:', err);
        showToast('خطا در اتصال به دیتابیس: ' + (err.code || ''), 'error');
    });
}

/* ═════════ FIRESTORE CRUD ═════════ */
function cleanCustomerData(data) {
    const out = {};
    Object.entries(data).forEach(([k, v]) => {
        if (v !== undefined && v !== null) out[k] = v;
    });
    return out;
}

async function fsAddCustomer(data) {
    const docRef = await addDoc(CUSTOMERS_COL, {
        ...cleanCustomerData(data),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });
    return docRef.id;
}

async function fsUpdateCustomer(id, data) {
    await updateDoc(doc(db, 'customers', id), {
        ...cleanCustomerData(data),
        updatedAt: serverTimestamp()
    });
}

async function fsDeleteCustomer(id) {
    await deleteDoc(doc(db, 'customers', id));
}

async function fsClearAll() {
    const snap = await getDocs(CUSTOMERS_COL);
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
}

async function fsBatchAdd(list) {
    const BATCH = 400;
    for (let i = 0; i < list.length; i += BATCH) {
        const chunk = list.slice(i, i + BATCH);
        const batch = writeBatch(db);
        chunk.forEach(c => {
            const ref = doc(CUSTOMERS_COL);
            batch.set(ref, {
                ...cleanCustomerData(c),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        });
        await batch.commit();
    }
}

/* ═════════ NAVIGATION ═════════ */
const TAB_TITLES = { home: 'خانه', customers: 'مشتریان', reports: 'گزارش‌ها', tools: 'بیشتر و تنظیمات' };
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.main-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    $('view-' + tab)?.classList.add('active');
    $('nav-' + tab)?.classList.add('active');
    $('page-title').innerText = TAB_TITLES[tab] || tab;
    if (tab === 'reports') renderReports();
    if (tab === 'tools') { populateMessageDropdown(); updateLastSavedInfo(); }
    if (tab === 'customers') renderTable();
    if (tab === 'home') renderHomeCharts();
}

function quickAccess(action) {
    switch (action) {
        case 'customers': switchTab('customers'); break;
        case 'add': openEdit(); break;
        case 'visa': setStatusFilter('active'); switchTab('customers'); showToast('پرونده‌های فعال', 'info'); break;
        case 'finance': switchTab('customers'); filters.sortKey = 'total'; filters.sortDir = 'desc'; renderTable(); showToast('مرتب بر اساس مبلغ', 'info'); break;
        case 'contracts': switchTab('customers'); break;
        case 'followups': switchTab('reports'); break;
        case 'whatsapp': switchTab('tools'); setTimeout(() => $('whatsapp-section')?.scrollIntoView({ behavior: 'smooth' }), 150); break;
        case 'reports': switchTab('reports'); break;
        case 'tools': switchTab('tools'); break;
        case 'archive': setStatusFilter('archive'); switchTab('customers'); showToast('آرشیو', 'info'); break;
    }
}

function setStatusFilter(val) {
    filters.status = val; filters.page = 1;
    document.querySelector('#status-custom-select .cs-label').textContent = getStatusFilterLabel(val);
    document.querySelectorAll('#status-custom-select .cs-option').forEach(o => o.classList.toggle('active', o.dataset.value === val));
    renderTable();
}
function getStatusFilterLabel(v) {
    return { all: 'همه وضعیت‌ها', active: 'پرونده‌های فعال', archive: 'آرشیو', issued: 'صادر شده', processing: 'در حال بررسی', rejected: 'رد شده', canceled: 'کنسلی' }[v] || v;
}

/* ═════════ CUSTOM SELECT ═════════ */
function toggleCustomSelect(id) {
    const el = $(id);
    document.querySelectorAll('.custom-select.open').forEach(s => { if (s !== el) s.classList.remove('open'); });
    el.classList.toggle('open');
}
document.addEventListener('click', e => {
    if (!e.target.closest('.custom-select')) document.querySelectorAll('.custom-select.open').forEach(s => s.classList.remove('open'));
});
document.querySelectorAll('#status-custom-select .cs-option').forEach(opt => {
    opt.addEventListener('click', () => { document.querySelector('#status-custom-select').classList.remove('open'); setStatusFilter(opt.dataset.value); });
});
document.querySelectorAll('#perpage-custom-select .cs-option').forEach(opt => {
    opt.addEventListener('click', () => {
        document.querySelector('#perpage-custom-select').classList.remove('open');
        const v = opt.dataset.value;
        filters.perPage = v === 'all' ? 'all' : parseInt(v);
        settings.perPage = filters.perPage;
        try { localStorage.setItem(STORAGE.settings, JSON.stringify(settings)); } catch {}
        filters.page = 1;
        document.querySelector('#perpage-custom-select .cs-label').textContent = opt.textContent;
        document.querySelectorAll('#perpage-custom-select .cs-option').forEach(o => o.classList.toggle('active', o === opt));
        renderTable();
    });
});

/* ═════════ FILTERING / SORTING ═════════ */
function onSearch() { filters.search = $('search-input').value.trim().toLowerCase(); filters.page = 1; renderTable(); }
function setSort(key) {
    if (filters.sortKey === key) filters.sortDir = filters.sortDir === 'asc' ? 'desc' : 'asc';
    else { filters.sortKey = key; filters.sortDir = 'asc'; }
    renderTable();
}
function goPage(p) { filters.page = p; renderTable(); }

function getFilteredCustomers() {
    let arr = customers.slice();
    if (filters.search) {
        const q = filters.search;
        arr = arr.filter(c =>
            (c.name || '').toLowerCase().includes(q) ||
            (c.lastName || '').toLowerCase().includes(q) ||
            (c.latinName || '').toLowerCase().includes(q) ||
            (c.passport || '').toLowerCase().includes(q) ||
            (c.contractNo || '').toLowerCase().includes(q) ||
            (c.phone || '').toLowerCase().includes(q) ||
            (c.university || '').toLowerCase().includes(q)
        );
    }
    if (filters.status !== 'all') {
        if (filters.status === 'active') arr = arr.filter(c => c.status === 'issued' || c.status === 'processing');
        else if (filters.status === 'archive') arr = arr.filter(c => c.status === 'rejected' || c.status === 'canceled');
        else arr = arr.filter(c => c.status === filters.status);
    }
    const k = filters.sortKey, dir = filters.sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
        let av = a[k], bv = b[k];
        if (['total', 'paid'].includes(k)) { av = parseFloat(av) || 0; bv = parseFloat(bv) || 0; }
        else if (['startDate', 'createdAt', 'dateOfBirth', 'updatedAt', 'lastStatusUpdate', 'passportIssueDate', 'passportExpiryDate'].includes(k)) {
            av = av ? new Date(av).getTime() : 0; bv = bv ? new Date(bv).getTime() : 0;
        } else { av = String(av || ''); bv = String(bv || ''); }
        if (av < bv) return -1 * dir;
        if (av > bv) return 1 * dir;
        return 0;
    });
    return arr;
}

/* ═════════ BADGE ═════════ */
function getBadge(status) {
    const map = { issued: ['b-issued', 'صادر شده'], processing: ['b-process', 'در حال بررسی'], rejected: ['b-rejected', 'رد شده'], canceled: ['b-canceled', 'کنسلی'] };
    const [cls, label] = map[status] || ['b-canceled', status || '—'];
    return `<span class="badge ${cls}">${label}</span>`;
}

/* ═════════ STATS ═════════ */
function renderStats() {
    $('stat-total').innerText = formatNum(customers.length);
    $('stat-issued').innerText = formatNum(customers.filter(c => c.status === 'issued').length);
    $('stat-process').innerText = formatNum(customers.filter(c => c.status === 'processing').length);
    $('stat-rejected').innerText = formatNum(customers.filter(c => c.status === 'rejected' || c.status === 'canceled').length);
}

function renderHomeCharts() {
    const dark = isDark();
    const textColor = dark ? '#ccc' : '#666';
    const legendFont = { family: 'Vazirmatn', size: 10, color: textColor };

    const stx = $('home-status-chart');
    if (stx && typeof Chart !== 'undefined') {
        if (homeStatusChart) homeStatusChart.destroy();
        homeStatusChart = new Chart(stx.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['صادر شده', 'در حال بررسی', 'رد شده', 'کنسلی'],
                datasets: [{ data: [
                    customers.filter(c => c.status === 'issued').length,
                    customers.filter(c => c.status === 'processing').length,
                    customers.filter(c => c.status === 'rejected').length,
                    customers.filter(c => c.status === 'canceled').length
                ], backgroundColor: ['#2b5a45', '#c3a06c', '#dc2626', '#888888'], borderWidth: 0 }]
            },
            options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right', labels: { font: legendFont, boxWidth: 10, padding: 6 } } } }
        });
    }

    const ftx = $('home-finance-chart');
    if (ftx && typeof Chart !== 'undefined') {
        if (homeFinanceChart) homeFinanceChart.destroy();
        const totalM = customers.reduce((s, c) => s + (parseFloat(c.total) || 0), 0);
        const paidM = customers.reduce((s, c) => s + (parseFloat(c.paid) || 0), 0);
        homeFinanceChart = new Chart(ftx.getContext('2d'), {
            type: 'bar',
            data: {
                labels: ['کل', 'پرداختی', 'باقی'],
                datasets: [{ data: [totalM, paidM, totalM - paidM], backgroundColor: ['#c3a06c', '#2b5a45', '#dc2626'], borderRadius: 6, borderSkipped: false }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { color: textColor, font: { family: 'Vazirmatn', size: 10 }, callback: v => '$' + v } },
                    x: { ticks: { color: textColor, font: { family: 'Vazirmatn', size: 10 } }, grid: { display: false } }
                }
            }
        });
    }
}

/* ═════════ TABLE ═════════ */
function renderTable() {
    if (!dataLoaded) {
        $('table-body').innerHTML = '<tr><td colspan="36" class="empty-state">در حال بارگذاری…</td></tr>';
        $('card-list').innerHTML = '<p style="text-align:center;padding:20px;color:var(--text-muted);">در حال بارگذاری…</p>';
        return;
    }
    const arr = getFilteredCustomers();
    const perPage = filters.perPage === 'all' ? arr.length : filters.perPage;
    const totalPages = Math.max(1, Math.ceil(arr.length / perPage));
    if (filters.page > totalPages) filters.page = totalPages;
    const start = (filters.page - 1) * perPage;
    const pageData = arr.slice(start, start + perPage);

    const tbody = $('table-body');
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="36" class="empty-state">مشتری‌ای یافت نشد.</td></tr>';
    } else {
        tbody.innerHTML = pageData.map(c => {
            const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
            const days = daysUntilEnd(c);
            const warn = (days !== null && days <= 10) ? '<i class="fas fa-triangle-exclamation warn-dot"></i>' : '';
            const age = calcAge(c.dateOfBirth);
            const endD = getEndDate(c);
            const durEnd = c.duration ? `${c.duration}روز${endD ? ' — ' + getPersianDate(endD) : ''}` : '—';
            const sid = `'${c.id}'`;
            return `<tr>
                <td><span class="name-link" onclick="openView(${sid})">${esc(c.name)}</span> ${warn}</td>
                <td>${esc(c.lastName)}</td><td>${esc(c.father)}</td><td>${esc(c.mother)}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.latinName)}</td>
                <td>${c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '—'}</td>
                <td>${age !== null ? formatNum(age) : '—'}</td>
                <td>${esc(c.province) || '—'}</td><td>${esc(c.maritalStatus) || '—'}</td><td>${esc(c.militaryStatus) || '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.passport) || '—'}</td>
                <td>${c.passportIssueDate ? getPersianDate(c.passportIssueDate) : '—'}</td>
                <td>${c.passportExpiryDate ? getPersianDate(c.passportExpiryDate) : '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.tazkira) || '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.codeAdab) || '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.phone) || '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.phone2) || '—'}</td>
                <td dir="ltr" style="text-align:right;">${esc(c.email) || '—'}</td>
                <td>${esc(c.address) || '—'}</td>
                <td>${esc(c.university) || '—'}</td><td>${esc(c.major) || '—'}</td>
                <td>${esc(c.degree) || '—'}</td><td>${esc(c.semester) || '—'}</td>
                <td>${esc(c.languageCert) || '—'}</td>
                <td>${esc(c.contractNo) || '—'}</td><td>${esc(c.billNo) || '—'}</td>
                <td>${c.startDate ? getPersianDate(c.startDate) : '—'}</td>
                <td>${durEnd}</td>
                <td>${formatUSD(c.total)}</td>
                <td class="money-pos">${formatUSD(c.paid)}</td>
                <td class="${remain > 0 ? 'money-neg' : 'money-pos'}">${formatUSD(remain)}</td>
                <td>${esc(c.assignedEmployee) || '—'}</td>
                <td>${getBadge(c.status)}</td>
                <td>${c.lastStatusUpdate ? getPersianDate(c.lastStatusUpdate) : '—'}</td>
                <td>${esc(c.notes) || '—'}</td>
                <td>
                    <button class="btn-action view" onclick="openView(${sid})" title="مشاهده"><i class="fas fa-eye"></i></button>
                    <button class="btn-action edit" onclick="openEdit(${sid})" title="ویرایش"><i class="fas fa-edit"></i></button>
                    <button class="btn-action delete" onclick="deleteCustomer(${sid})" title="حذف"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('');
    }

    const cardList = $('card-list');
    if (pageData.length === 0) {
        cardList.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:20px;">مشتری‌ای یافت نشد.</p>';
    } else {
        cardList.innerHTML = pageData.map(c => {
            const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
            const days = daysUntilEnd(c);
            const warn = (days !== null && days <= 10) ? '⚠ ' : '';
            const sid = `'${c.id}'`;
            return `<div class="customer-card">
                <div class="cc-head"><span class="cc-name" onclick="openView(${sid})">${warn}${esc(c.name)} ${esc(c.lastName)}</span>${getBadge(c.status)}</div>
                <div class="cc-row"><span>قرارداد</span><b>${esc(c.contractNo) || '—'}</b></div>
                <div class="cc-row"><span>دانشگاه / رشته</span><b>${esc(c.university) || '—'} / ${esc(c.major) || '—'}</b></div>
                <div class="cc-row"><span>پاسپورت</span><b dir="ltr">${esc(c.passport) || '—'}</b></div>
                <div class="cc-row"><span>تماس</span><b dir="ltr">${esc(c.phone) || '—'}</b></div>
                <div class="cc-row"><span>کل / پرداخت</span><b>${formatUSD(c.total)} / ${formatUSD(c.paid)}</b></div>
                <div class="cc-row"><span>باقی‌مانده</span><b class="${remain > 0 ? 'money-neg' : 'money-pos'}">${formatUSD(remain)}</b></div>
                <div class="cc-actions">
                    <button class="btn-action view" onclick="openView(${sid})"><i class="fas fa-eye"></i> مشاهده</button>
                    <button class="btn-action edit" onclick="openEdit(${sid})"><i class="fas fa-edit"></i> ویرایش</button>
                    <button class="btn-action delete" onclick="deleteCustomer(${sid})"><i class="fas fa-trash"></i></button>
                </div>
            </div>`;
        }).join('');
    }

    const pag = $('pagination');
    if (filters.perPage === 'all' || arr.length === 0) {
        pag.innerHTML = `<span class="page-info">نمایش ${formatNum(arr.length)} از ${formatNum(arr.length)} مشتری</span>`;
    } else {
        const pages = [];
        for (let i = 1; i <= totalPages; i++) {
            if (i === 1 || i === totalPages || Math.abs(i - filters.page) <= 1) pages.push(i);
            else if (pages[pages.length - 1] !== '...') pages.push('...');
        }
        pag.innerHTML = `
            <span class="page-info">نمایش ${formatNum(start + 1)} تا ${formatNum(Math.min(start + perPage, arr.length))} از ${formatNum(arr.length)}</span>
            <div class="page-btns">
                <button ${filters.page === 1 ? 'disabled' : ''} onclick="goPage(${filters.page - 1})">قبلی</button>
                ${pages.map(p => p === '...' ? '<button disabled>…</button>' : `<button class="${p === filters.page ? 'active' : ''}" onclick="goPage(${p})">${formatNum(p)}</button>`).join('')}
                <button ${filters.page === totalPages ? 'disabled' : ''} onclick="goPage(${filters.page + 1})">بعدی</button>
            </div>`;
    }

    document.querySelectorAll('th[data-sort]').forEach(th => {
        const icon = th.querySelector('.sort-icon');
        if (!icon) return;
        if (th.dataset.sort === filters.sortKey) {
            icon.className = 'fas ' + (filters.sortDir === 'asc' ? 'fa-sort-up' : 'fa-sort-down') + ' sort-icon';
            icon.style.opacity = '1'; icon.style.color = 'var(--maroon)';
        } else {
            icon.className = 'fas fa-sort sort-icon'; icon.style.opacity = '0.55'; icon.style.color = '';
        }
    });
}

/* ═════════ REPORTS ═════════ */
function renderReports() {
    const totalM = customers.reduce((s, c) => s + (parseFloat(c.total) || 0), 0);
    const paidM = customers.reduce((s, c) => s + (parseFloat(c.paid) || 0), 0);
    $('rep-total').innerText = formatNum(customers.length);
    $('rep-total-money').innerText = formatUSD(totalM);
    $('rep-paid-money').innerText = formatUSD(paidM);
    $('rep-remain-money').innerText = formatUSD(totalM - paidM);
    $('rep-today').innerText = formatNum(customers.filter(c => isSameDayLocal(c.createdAt)).length);

    const warnings = customers.map(c => ({ c, days: daysUntilEnd(c) }))
        .filter(x => x.days !== null && x.days <= 10).sort((a, b) => a.days - b.days);
    $('rep-warnings').innerText = formatNum(warnings.length);

    const wb = $('warning-body');
    if (warnings.length === 0) {
        wb.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--green);padding:20px;">هیچ قراردادی در وضعیت هشدار نیست ✅</td></tr>';
    } else {
        wb.innerHTML = warnings.map(({ c, days }) => {
            const color = days < 0 ? 'var(--red)' : (days <= 3 ? 'var(--red)' : 'var(--gold)');
            const text = days < 0 ? `منقضی (${formatNum(Math.abs(days))} روز پیش)` : `${formatNum(days)} روز مانده`;
            return `<tr><td>${esc(c.name)} ${esc(c.lastName)}</td><td>${esc(c.contractNo) || '—'}</td><td style="color:${color};font-weight:bold;">${text}</td></tr>`;
        }).join('');
    }

    const dark = isDark();
    const textColor = dark ? '#ccc' : '#666';

    const stx = $('report-status-chart');
    if (stx && typeof Chart !== 'undefined') {
        if (reportStatusChart) reportStatusChart.destroy();
        reportStatusChart = new Chart(stx.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['صادر شده', 'در حال بررسی', 'رد شده', 'کنسلی'],
                datasets: [{ data: [
                    customers.filter(c => c.status === 'issued').length,
                    customers.filter(c => c.status === 'processing').length,
                    customers.filter(c => c.status === 'rejected').length,
                    customers.filter(c => c.status === 'canceled').length
                ], backgroundColor: ['#2b5a45', '#c3a06c', '#dc2626', '#888888'], borderWidth: 0 }]
            },
            options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { font: { family: 'Vazirmatn', size: 12, color: textColor } } } } }
        });
    }

    const ftx = $('report-finance-chart');
    if (ftx && typeof Chart !== 'undefined') {
        if (reportFinanceChart) reportFinanceChart.destroy();
        reportFinanceChart = new Chart(ftx.getContext('2d'), {
            type: 'bar',
            data: {
                labels: ['کل قراردادها', 'پرداخت شده', 'باقی‌مانده'],
                datasets: [{ data: [totalM, paidM, totalM - paidM], backgroundColor: ['#c3a06c', '#2b5a45', '#dc2626'], borderRadius: 8, borderSkipped: false }]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { color: textColor, font: { family: 'Vazirmatn', size: 11 }, callback: v => '$' + v } },
                    x: { ticks: { color: textColor, font: { family: 'Vazirmatn', size: 11 } }, grid: { display: false } }
                }
            }
        });
    }
}

/* ═════════ EDIT FORM ═════════ */
document.querySelectorAll('.form-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.form-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        $('tab-' + tab.dataset.tab).classList.add('active');
    });
});

function updateAgeDisplay() {
    const dob = $('e-dateOfBirth').value;
    const age = calcAge(dob);
    $('e-age-display').value = age !== null ? formatNum(age) + ' سال' : '—';
}

const EDIT_FIELDS = ['name', 'lastName', 'latinName', 'father', 'mother', 'dateOfBirth', 'province', 'maritalStatus', 'militaryStatus', 'passport', 'passportIssueDate', 'passportExpiryDate', 'tazkira', 'codeAdab', 'phone', 'phone2', 'email', 'address', 'university', 'major', 'degree', 'semester', 'languageCert', 'contractNo', 'billNo', 'startDate', 'duration', 'total', 'paid', 'assignedEmployee', 'status', 'lastStatusUpdate', 'notes'];

function openEdit(id = null) {
    editingId = id;
    document.querySelectorAll('.form-error').forEach(el => el.innerText = '');
    document.querySelectorAll('.form-group input').forEach(el => el.classList.remove('invalid'));
    document.querySelectorAll('.form-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    document.querySelector('.form-tab[data-tab="personal"]').classList.add('active');
    $('tab-personal').classList.add('active');

    if (id) {
        const c = customers.find(x => x.id === id);
        if (!c) return;
        $('edit-modal-title').innerText = 'ویرایش اطلاعات مشتری';
        $('edit-id').value = c.id;
        EDIT_FIELDS.forEach(k => { const el = $('e-' + k); if (el) el.value = c[k] !== undefined && c[k] !== null ? c[k] : ''; });
    } else {
        $('edit-modal-title').innerText = 'ثبت مشتری جدید';
        $('edit-id').value = '';
        EDIT_FIELDS.forEach(k => { const el = $('e-' + k); if (el) el.value = ''; });
        $('e-duration').value = 60;
        $('e-status').value = 'processing';
        $('e-startDate').value = new Date().toISOString().slice(0, 10);
        $('e-lastStatusUpdate').value = new Date().toISOString().slice(0, 10);
    }
    updateAgeDisplay();
    openModal('edit-modal');
    setTimeout(() => $('e-name').focus(), 100);
}

function validateForm() {
    let ok = true;
    const clearErr = k => { const e = $('err-' + k); if (e) e.innerText = ''; $('e-' + k)?.classList.remove('invalid'); };
    const setErr = (k, m) => { const e = $('err-' + k); if (e) e.innerText = m; $('e-' + k)?.classList.add('invalid'); ok = false; };
    ['name', 'lastName', 'total', 'paid', 'duration', 'passport', 'tazkira', 'phone'].forEach(clearErr);

    if (!$('e-name').value.trim()) setErr('name', 'نام الزامی است');
    if (!$('e-lastName').value.trim()) setErr('lastName', 'تخلص الزامی است');
    const total = parseFloat($('e-total').value), paid = parseFloat($('e-paid').value), dur = parseInt($('e-duration').value);
    if (isNaN(total) || total < 0) setErr('total', 'مبلغ نامعتبر');
    if (isNaN(paid) || paid < 0) setErr('paid', 'مبلغ نامعتبر');
    if (!isNaN(total) && !isNaN(paid) && paid > total) setErr('paid', 'بیشتر از مبلغ کل');
    if (isNaN(dur) || dur <= 0) setErr('duration', 'مدت باید > 0');

    // بررسی تکراری بودن
    const passport = $('e-passport').value.trim();
    const tazkira = $('e-tazkira').value.trim();
    const phone = $('e-phone').value.trim();
    if (passport && customers.some(c => c.id !== editingId && c.passport === passport)) setErr('passport', 'این شماره پاسپورت قبلاً ثبت شده است');
    if (tazkira && customers.some(c => c.id !== editingId && c.tazkira === tazkira)) setErr('tazkira', 'این شماره تذکره قبلاً ثبت شده است');
    if (phone && customers.some(c => c.id !== editingId && c.phone === phone)) setErr('phone', 'این شماره تماس قبلاً ثبت شده است');

    if (!ok) {
        const tabs = { name: 'personal', lastName: 'personal', total: 'finance', paid: 'finance', duration: 'finance', passport: 'docs', tazkira: 'docs', phone: 'docs' };
        const firstErr = Object.keys(tabs).find(k => $('err-' + k)?.innerText);
        if (firstErr) {
            document.querySelectorAll('.form-tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
            document.querySelector(`.form-tab[data-tab="${tabs[firstErr]}"]`)?.classList.add('active');
            $('tab-' + tabs[firstErr])?.classList.add('active');
        }
    }
    return ok;
}

async function saveCustomer() {
    if (!validateForm()) { showToast('لطفاً خطاهای فرم را برطرف کنید', 'error'); return; }
    const g = k => $('e-' + k).value;
    const status = g('status');
    const oldC = editingId ? customers.find(c => c.id === editingId) : null;
    const statusChanged = oldC && oldC.status !== status;

    const data = {
        name: g('name').trim(), lastName: g('lastName').trim(),
        latinName: g('latinName').trim(), father: g('father').trim(), mother: g('mother').trim(),
        dateOfBirth: g('dateOfBirth'), province: g('province').trim(),
        maritalStatus: g('maritalStatus'), militaryStatus: g('militaryStatus'),
        passport: g('passport').trim(), passportIssueDate: g('passportIssueDate'), passportExpiryDate: g('passportExpiryDate'),
        tazkira: g('tazkira').trim(), codeAdab: g('codeAdab').trim(),
        phone: g('phone').trim(), phone2: g('phone2').trim(), email: g('email').trim(), address: g('address').trim(),
        university: g('university').trim(), major: g('major').trim(),
        degree: g('degree'), semester: g('semester').trim(), languageCert: g('languageCert').trim(),
        contractNo: g('contractNo').trim(), billNo: g('billNo').trim(),
        startDate: g('startDate'), duration: parseInt(g('duration')) || 0,
        total: parseFloat(g('total')) || 0, paid: parseFloat(g('paid')) || 0,
        assignedEmployee: g('assignedEmployee').trim(),
        status: status,
        lastStatusUpdate: statusChanged ? new Date().toISOString().slice(0, 10) : g('lastStatusUpdate'),
        notes: g('notes')
    };

    // ثبت تاریخچه تغییر وضعیت
    if (statusChanged) {
        if (!data.history) data.history = [];
        data.history.push({
            from: oldC.status,
            to: status,
            date: new Date().toISOString(),
            user: auth.currentUser?.email || 'نامشخص'
        });
    }

    try {
        if (editingId) {
            await fsUpdateCustomer(editingId, data);
            showToast('اطلاعات به‌روزرسانی شد', 'success');
        } else {
            await fsAddCustomer(data);
            showToast('مشتری ثبت شد', 'success');
        }
        closeModal('edit-modal');
        editingId = null;
    } catch (e) {
        console.error(e);
        showToast('خطا در ذخیره: ' + (e.code || e.message), 'error');
    }
}

function deleteCustomer(id) {
    const c = customers.find(x => x.id === id);
    if (!c) return;
    confirmAction('حذف مشتری', `آیا از حذف "${c.name} ${c.lastName}" مطمئن هستید؟`, async () => {
        try { await fsDeleteCustomer(id); showToast('حذف شد', 'error'); }
        catch (e) { showToast('خطا در حذف', 'error'); }
    });
}

/* ═════════ VIEW DETAIL & PDF/WORD ═════════ */
function openView(id) {
    const c = customers.find(x => x.id === id);
    if (!c) return;
    viewingId = id;
    $('view-title').innerText = `${c.name} ${c.lastName}`;
    const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
    const endD = getEndDate(c);
    const days = daysUntilEnd(c);
    const daysText = days === null ? '—' : (days < 0 ? `منقضی (${formatNum(Math.abs(days))} روز پیش)` : `${formatNum(days)} روز`);
    const age = calcAge(c.dateOfBirth);

    const sections = [
        { title: 'اطلاعات هویتی', rows: [['نام', c.name], ['تخلص', c.lastName], ['نام لاتین', c.latinName], ['نام پدر', c.father], ['نام مادر', c.mother], ['تاریخ تولد', c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '—'], ['سن', age !== null ? formatNum(age) + ' سال' : '—'], ['ولایت / شهر', c.province], ['وضعیت تأهل', c.maritalStatus], ['وضعیت وظیفه', c.militaryStatus]] },
        { title: 'مدارک و تماس', rows: [['پاسپورت', c.passport], ['تاریخ صدور', c.passportIssueDate ? getPersianDate(c.passportIssueDate) : '—'], ['تاریخ انقضا', c.passportExpiryDate ? getPersianDate(c.passportExpiryDate) : '—'], ['تذکره', c.tazkira], ['کد ادب', c.codeAdab], ['تماس ۱', c.phone], ['تماس ۲', c.phone2], ['ایمیل', c.email], ['آدرس', c.address]] },
        { title: 'تحصیلی', rows: [['دانشگاه', c.university], ['رشته', c.major], ['مقطع', c.degree], ['سمستر', c.semester], ['مدرک زبان', c.languageCert]] },
        { title: 'قرارداد و مالی', rows: [['شماره قرارداد', c.contractNo], ['نمبر بل', c.billNo], ['تاریخ شروع', getPersianDate(c.startDate)], ['مدت', c.duration ? formatNum(c.duration) + ' روز' : '—'], ['تاریخ پایان', endD ? getPersianDate(endD) : '—'], ['مبلغ کل', formatUSD(c.total)], ['پرداختی', formatUSD(c.paid)], ['باقی‌مانده', formatUSD(remain)], ['کارمند مسئول', c.assignedEmployee]] },
        { title: 'وضعیت پرونده', rows: [['وضعیت', STATUS_LABELS[c.status] || c.status], ['آخرین تغییر', c.lastStatusUpdate ? getPersianDate(c.lastStatusUpdate) : '—'], ['وضعیت زمانی', daysText], ['تاریخ ثبت', getPersianDateLong(c.createdAt)], ['آخرین ویرایش', getPersianDateLong(c.updatedAt)], ['توضیحات', c.notes]] }
    ];

    let historyHTML = '';
    if (c.history && c.history.length > 0) {
        historyHTML = `<div class="detail-section"><h4>تاریخچه وضعیت</h4>
            ${c.history.map(h => `<div class="detail-row"><span>${getPersianDate(h.date)}</span><span>${STATUS_LABELS[h.from] || h.from} ← ${STATUS_LABELS[h.to] || h.to} (${h.user})</span></div>`).join('')}
        </div>`;
    }

    $('view-body').innerHTML = sections.map(sec => `
        <div class="detail-section">
            <h4>${esc(sec.title)}</h4>
            ${sec.rows.map(([k, v]) => `<div class="detail-row"><span>${esc(k)}</span><span>${esc(v) || '—'}</span></div>`).join('')}
        </div>
    `).join('') + historyHTML;
    openModal('view-modal');
}

function editFromView() { closeModal('view-modal'); if (viewingId) openEdit(viewingId); }

function exportPDF() {
    if (!viewingId) return;
    const c = customers.find(x => x.id === viewingId);
    if (!c) return;
    const element = $('view-body');
    const opt = {
        margin: 10,
        filename: `GEO_${c.name}_${c.lastName}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };
    html2pdf().set(opt).from(element).save();
    showToast('در حال آماده‌سازی PDF...', 'info');
}

function exportWord() {
    if (!viewingId) return;
    const c = customers.find(x => x.id === viewingId);
    if (!c) return;
    const header = "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Customer</title><style>body{font-family:Tahoma; direction:rtl;}</style></head><body>";
    const footer = "</body></html>";
    const sourceHTML = header + $('view-body').innerHTML + footer;
    const source = 'data:application/vnd.ms-word;charset=utf-8,' + encodeURIComponent(sourceHTML);
    const fileDownload = document.createElement("a");
    document.body.appendChild(fileDownload);
    fileDownload.href = source;
    fileDownload.download = `GEO_${c.name}_${c.lastName}.doc`;
    fileDownload.click();
    document.body.removeChild(fileDownload);
    showToast('فایل Word دانلود شد');
}

/* ═════════ MODALS ═════════ */
function openModal(id) { $(id).classList.add('active'); document.body.style.overflow = 'hidden'; }
function closeModal(id) {
    $(id).classList.remove('active');
    if (!document.querySelector('.modal-overlay.active')) document.body.style.overflow = '';
}
function confirmAction(title, message, cb) {
    $('confirm-title').innerText = title;
    $('confirm-message').innerText = message;
    confirmCallback = cb;
    $('confirm-yes-btn').onclick = () => { closeModal('confirm-modal'); if (confirmCallback) confirmCallback(); confirmCallback = null; };
    openModal('confirm-modal');
}

/* ═════════ CALCULATOR ═════════ */
let calcExpr = '', calcDone = false;
function calcKey(k) {
    const screen = $('calc-screen');
    if (k === 'C') { calcExpr = ''; calcDone = false; screen.innerText = '0'; return; }
    if (k === '←') {
        if (calcDone) { calcExpr = ''; calcDone = false; } else calcExpr = calcExpr.slice(0, -1);
        screen.innerText = calcExpr || '0'; return;
    }
    if (k === '=') {
        if (!calcExpr) return;
        try {
            if (!/^[\d+\-*/().\s]+$/.test(calcExpr)) throw new Error();
            const r = Function('"use strict";return (' + calcExpr + ')')();
            if (!isFinite(r)) throw new Error();
            calcExpr = String(r); calcDone = true; screen.innerText = calcExpr;
        } catch { screen.innerText = 'خطا'; calcExpr = ''; calcDone = false; }
        return;
    }
    if (calcDone && /[\d.]/.test(k)) { calcExpr = ''; calcDone = false; }
    else if (calcDone) calcDone = false;
    if (/[+\-*/]/.test(k) && /[+\-*/]$/.test(calcExpr)) calcExpr = calcExpr.slice(0, -1);
    calcExpr += k;
    screen.innerText = calcExpr;
}

/* ═════════ CURRENCY ═════════ */
function onRateChange() {
    const r = parseFloat($('rate-input').value);
    if (r > 0) { settings.usdRate = r; try { localStorage.setItem(STORAGE.settings, JSON.stringify(settings)); } catch {} }
    convertFromAFN(); convertFromUSD();
}
function convertFromAFN() {
    const afn = parseFloat($('afn-input').value) || 0;
    const rate = parseFloat($('rate-input').value) || 70;
    $('usd-output').value = afn > 0 ? (afn / rate).toFixed(2) + ' USD' : '';
}
function convertFromUSD() {
    const usd = parseFloat($('usd-input').value) || 0;
    const rate = parseFloat($('rate-input').value) || 70;
    $('afn-output').value = usd > 0 ? (usd * rate).toFixed(2) + ' AFN' : '';
}

/* ═════════ WHATSAPP GENERATOR ═════════ */
const WA_FOOTER = '\n\n──────────────────\n🏢 شرکت مشاوره تحصیلی غرجستان (GEO)\n📍 آدرس: کابل، دشت برچی، قلعه نو، روبروی تالار عروسی بهار سراب، مارکیت نبوت، منزل ۳، دفتر نمبر ۵\n📞 تماس: ۰۷۰۷۸۴۶۲۹۱ | ۰۷۸۴۰۳۰۲۴۰\n📢 کانال واتساپ: [لینک کانال]';

const WA_TEMPLATES = {
    issued: {
        label: 'ویزا صادر شد',
        build: c => {
            const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
            const remainText = remain > 0 ? formatUSD(remain) : 'تسویه شده';
            return `سلام ${c.name} جان،
امیدواریم حالتان خوب باشد. 🌸

با کمال خوشحالی به اطلاع می‌رسانیم که ویزای شما برای دانشگاه ${c.university || 'موردنظر'} صادر گردید. 🎉
شماره قرارداد شما: ${c.contractNo || '—'}

${remain > 0
    ? `جهت تکمیل نهایی پرونده و ارسال مدارک، خواهشمند است مبلغ باقی‌مانده به مبلغ ${remainText} را تسویه فرمایید.`
    : 'خوشبختانه تمام مبالغ مربوط به پرونده شما تسویه شده است.'}

با آرزوی موفقیت روزافزون برای شما.` + WA_FOOTER;
        }
    },
    processing: {
        label: 'در حال بررسی',
        build: c => `سلام ${c.name} جان،
امیدواریم حالتان خوب باشد. 🌸

بدینوسیله به اطلاع می‌رسانیم که پرونده شما (قرارداد شماره ${c.contractNo || '—'}) برای دانشگاه ${c.university || 'موردنظر'} در حال بررسی می‌باشد و مراحل اداری آن با جدیت در جریان است. ⏳

به محض دریافت نتیجه، بلافاصله شما را در جریان قرار خواهیم داد.
از صبر و اعتماد شما سپاسگزاریم. 🙏` + WA_FOOTER
    },
    rejected: {
        label: 'رد شده',
        build: c => `سلام ${c.name} جان،
امیدواریم حالتان خوب باشد. 🌸

با کمال تأسف به اطلاع می‌رسانیم که متأسفانه پرونده شما (قرارداد شماره ${c.contractNo || '—'}) برای دانشگاه ${c.university || 'موردنظر'} نتیجه مطلوب دریافت نکرد. 😔

اما نگران نباشید! تیم مشاوره ما آماده است تا بهترین گزینه‌های جایگزین را برای شما بررسی نماید. کشورهایی نظیر ترکیه 🇹🇷، روسیه 🇷🇺، قزاقستان 🇰🇿، قرقیزستان 🇰🇬، هند 🇮🇳 و مالزی 🇲🇾 از گزینه‌های عالی برای ادامه تحصیل شما می‌باشند.

لطفاً برای مشاوره رایگان با ما در تماس باشید. 🌍` + WA_FOOTER
    },
    missing: {
        label: 'مدارک ناقص',
        build: c => `سلام ${c.name} جان،
امیدواریم حالتان خوب باشد. 🌸

جهت پیشبرد سریع‌تر پرونده شما (قرارداد شماره ${c.contractNo || '—'}) برای دانشگاه ${c.university || 'موردنظر'}، نیازمند تکمیل مدارک زیر می‌باشیم: 📄

✅ کپی پاسپورت معتبر
✅ کپی تذکره
✅ عکس پاسپورت‌سایز
✅ مدارک تحصیلی ترجمه‌شده
✅ مدرک زبان (در صورت وجود)

لطفاً در اسرع وقت مدارک فوق را به دفتر ما ارسال فرمایید تا مراحل اداری بدون تأخیر ادامه یابد.

با تشکر از همکاری شما 🙏` + WA_FOOTER
    }
};

function populateMessageDropdown() {
    const select = $('msg-client');
    if (!select) return;
    const cur = select.value;
    select.innerHTML = '<option value="">انتخاب مشتری…</option>' +
        customers.map(c => `<option value="${c.id}">${esc(c.name)} ${esc(c.lastName)}${c.contractNo ? ' — ' + esc(c.contractNo) : ''}</option>`).join('');
    if (cur) select.value = cur;
}

function onMsgCustomerChange() {
    const id = $('msg-client').value;
    const infoEl = $('msg-customer-info');
    const c = customers.find(x => x.id === id);
    if (!c) { infoEl.style.display = 'none'; $('msg-output').value = ''; return; }
    infoEl.style.display = 'block';
    const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
    infoEl.innerHTML = `
        <div class="msg-info-row"><span>وضعیت:</span> ${getBadge(c.status)}</div>
        <div class="msg-info-row"><span>باقی‌مانده:</span> <b class="${remain > 0 ? 'money-neg' : 'money-pos'}">${formatUSD(remain)}</b></div>
        <div class="msg-info-row"><span>دانشگاه:</span> <b>${esc(c.university) || '—'}</b></div>
    `;
    generateMessage();
}

function generateMessage() {
    const id = $('msg-client').value;
    const tplKey = $('msg-template').value;
    if (!id || !tplKey) { $('msg-output').value = ''; return; }
    const c = customers.find(x => x.id === id);
    if (!c) return;
    const tpl = WA_TEMPLATES[tplKey];
    if (!tpl) return;
    $('msg-output').value = tpl.build(c);
}

function copyMessage() {
    const t = $('msg-output');
    if (!t.value) { showToast('اول پیام را بسازید', 'error'); return; }
    t.select();
    navigator.clipboard?.writeText(t.value).then(() => showToast('کپی شد')).catch(() => { document.execCommand('copy'); showToast('کپی شد'); });
}

function toInternational(phone) {
    const d = (phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('93')) return d;
    if (d.startsWith('0')) return '93' + d.slice(1);
    return d;
}

function sendWhatsApp() {
    const id = $('msg-client').value;
    const c = customers.find(x => x.id === id);
    const msg = $('msg-output').value;
    if (!msg) { showToast('اول پیام را بسازید', 'error'); return; }
    const phone = toInternational(c?.phone || '');
    window.open(phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
}

/* ═════════ NOTES ═════════ */
let notesTimer = null;
function onNotesInput() {
    $('notes-status').innerText = 'در حال ذخیره...';
    clearTimeout(notesTimer);
    notesTimer = setTimeout(() => saveNotes(true), 800);
}
function saveNotes(silent = false) {
    try {
        localStorage.setItem(STORAGE.notes, $('notes-area').value);
        $('notes-status').innerText = 'ذخیره شد در ' + new Date().toLocaleTimeString('fa-IR');
        if (!silent) showToast('یادداشت ذخیره شد');
    } catch { showToast('خطا', 'error'); }
}
function clearNotes() { $('notes-area').value = ''; saveNotes(); }

/* ═════════ EXCEL EXPORT ═════════ */
const EXCEL_GROUPS = [
    { title: '۱. اطلاعات هویتی و شخصی', fields: [
        { key: 'name', label: 'نام', get: c => c.name },
        { key: 'lastName', label: 'تخلص', get: c => c.lastName },
        { key: 'father', label: 'نام پدر', get: c => c.father },
        { key: 'mother', label: 'نام مادر', get: c => c.mother },
        { key: 'latinName', label: 'نام لاتین', get: c => c.latinName },
        { key: 'dateOfBirth', label: 'تاریخ تولد', get: c => c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '' },
        { key: 'age', label: 'سن', get: c => { const a = calcAge(c.dateOfBirth); return a !== null ? a : ''; } },
        { key: 'province', label: 'ولایت / شهر', get: c => c.province },
        { key: 'maritalStatus', label: 'وضعیت تاهل', get: c => c.maritalStatus },
        { key: 'militaryStatus', label: 'وضعیت وظیفه / سربازی', get: c => c.militaryStatus }
    ]},
    { title: '۲. مدارک و اطلاعات تماس', fields: [
        { key: 'passport', label: 'شماره پاسپورت', get: c => c.passport },
        { key: 'passportIssueDate', label: 'تاریخ صدور پاسپورت', get: c => c.passportIssueDate ? getPersianDate(c.passportIssueDate) : '' },
        { key: 'passportExpiryDate', label: 'تاریخ انقضای پاسپورت', get: c => c.passportExpiryDate ? getPersianDate(c.passportExpiryDate) : '' },
        { key: 'tazkira', label: 'شماره تذکره', get: c => c.tazkira },
        { key: 'codeAdab', label: 'کد ادب', get: c => c.codeAdab },
        { key: 'phone', label: 'شماره تماس ۱', get: c => c.phone },
        { key: 'phone2', label: 'شماره تماس ۲', get: c => c.phone2 },
        { key: 'email', label: 'ایمیل', get: c => c.email },
        { key: 'address', label: 'آدرس دقیق', get: c => c.address }
    ]},
    { title: '۳. اطلاعات تحصیلی', fields: [
        { key: 'university', label: 'دانشگاه', get: c => c.university },
        { key: 'major', label: 'رشته تحصیلی', get: c => c.major },
        { key: 'degree', label: 'مقطع تحصیلی', get: c => c.degree },
        { key: 'semester', label: 'سمستر / سال تحصیلی', get: c => c.semester },
        { key: 'languageCert', label: 'مدرک زبان', get: c => c.languageCert }
    ]},
    { title: '۴. اطلاعات قرارداد و مالی', fields: [
        { key: 'contractNo', label: 'شماره قرارداد', get: c => c.contractNo },
        { key: 'billNo', label: 'نمبر بل / شماره فاکتور', get: c => c.billNo },
        { key: 'startDate', label: 'تاریخ شروع قرارداد', get: c => c.startDate ? getPersianDate(c.startDate) : '' },
        { key: 'duration', label: 'مدت قرارداد (روز)', get: c => c.duration || '' },
        { key: 'total', label: 'مبلغ کل قرارداد', get: c => parseFloat(c.total) || 0 },
        { key: 'paid', label: 'مبلغ پرداخت‌شده', get: c => parseFloat(c.paid) || 0 },
        { key: 'remain', label: 'مبلغ باقی‌مانده', get: c => (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0) },
        { key: 'assignedEmployee', label: 'نام کارمند مسئول پرونده', get: c => c.assignedEmployee }
    ]},
    { title: '۵. وضعیت پرونده', fields: [
        { key: 'status', label: 'وضعیت فعلی', get: c => STATUS_LABELS[c.status] || c.status },
        { key: 'lastStatusUpdate', label: 'تاریخ آخرین تغییر وضعیت', get: c => c.lastStatusUpdate ? getPersianDate(c.lastStatusUpdate) : '' },
        { key: 'notes', label: 'توضیحات پرونده', get: c => c.notes }
    ]}
];

function openExportModal() {
    $('export-groups').innerHTML = EXCEL_GROUPS.map((grp, gi) => `
        <div class="excel-group">
            <h5>${esc(grp.title)}</h5>
            <div class="excel-fields">
                ${grp.fields.map(f => `<label class="checkbox-item"><input type="checkbox" value="${f.key}" ${gi < 2 || f.key === 'status' || f.key === 'total' || f.key === 'paid' ? 'checked' : ''}> ${esc(f.label)}</label>`).join('')}
            </div>
        </div>
    `).join('');
    openModal('export-modal');
}
function toggleExportAll(sel) { document.querySelectorAll('#export-groups input[type=checkbox]').forEach(cb => cb.checked = sel); }

function exportExcel() {
    const selected = Array.from(document.querySelectorAll('#export-groups input[type=checkbox]:checked')).map(cb => cb.value);
    if (selected.length === 0) { showToast('حداقل یک ستون انتخاب کنید', 'error'); return; }
    const scope = document.querySelector('input[name="export-scope"]:checked').value;
    const source = scope === 'all' ? customers : getFilteredCustomers();
    if (source.length === 0) { showToast('داده‌ای نیست', 'error'); return; }

    const fields = [];
    EXCEL_GROUPS.forEach(g => g.fields.forEach(f => { if (selected.includes(f.key)) fields.push(f); }));
    const rows = source.map(c => { const r = {}; fields.forEach(f => { r[f.label] = f.get(c); }); return r; });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!dir'] = 'rtl';
    ws['!cols'] = fields.map(f => ({ wch: Math.max(12, Math.min(35, f.label.length + 6)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'GEO');
    XLSX.writeFile(wb, `GEO_${new Date().toISOString().slice(0, 10)}.xlsx`);
    closeModal('export-modal');
    showToast(`${source.length} ردیف ذخیره شد`, 'success');
}

/* ═════════ EXCEL IMPORT ═════════ */
function triggerImportExcel() { $('import-input').click(); }
function importExcel(evt) {
    const file = evt.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const wb = XLSX.read(e.target.result, { type: 'binary' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
            if (!rows.length) { showToast('فایل خالی است', 'error'); return; }

            const headerMap = {};
            EXCEL_GROUPS.forEach(g => g.fields.forEach(f => { headerMap[f.label] = f.key; }));
            headerMap['پدر'] = 'father'; headerMap['مادر'] = 'mother';

            const toAdd = [];
            let skipped = 0;
            rows.forEach(r => {
                const c = { status: 'processing' };
                Object.entries(r).forEach(([k, v]) => {
                    const key = headerMap[String(k).trim()];
                    if (!key) return;
                    if (key === 'status') { const inv = Object.entries(STATUS_LABELS).find(([_, l]) => l === v); c.status = inv ? inv[0] : 'processing'; }
                    else if (['total', 'paid', 'duration'].includes(key)) c[key] = parseFloat(v) || 0;
                    else if (key === 'age' || key === 'remain') { /* skip */ }
                    else c[key] = String(v || '');
                });
                if (c.name && c.lastName) toAdd.push(c); else skipped++;
            });
            await fsBatchAdd(toAdd);
            showToast(`${toAdd.length} مشتری وارد شد${skipped ? ` — ${skipped} رد شد` : ''}`, 'success');
        } catch (err) { console.error(err); showToast('خطا در خواندن فایل', 'error'); }
        evt.target.value = '';
    };
    reader.readAsBinaryString(file);
}

/* ═════════ BACKUP / RESTORE ═════════ */
function backupJSON() {
    const payload = { version: 3, exportedAt: new Date().toISOString(), customers, settings, notes: localStorage.getItem(STORAGE.notes) || '' };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `GEO_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
    showToast('پشتیبان ذخیره شد');
}
function triggerRestore() { $('restore-input').click(); }
function restoreJSON(evt) {
    const file = evt.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
        try {
            const data = JSON.parse(e.target.result);
            if (!data.customers || !Array.isArray(data.customers)) throw new Error();
            confirmAction('بازیابی', `تمام داده‌های فعلی (${customers.length} مشتری) حذف و با ${data.customers.length} مشتری از فایل جایگزین می‌شود.`, async () => {
                try {
                    await fsClearAll();
                    const cleanList = data.customers.map(c => {
                        const { id, createdAt, updatedAt, ...rest } = c;
                        return rest;
                    });
                    await fsBatchAdd(cleanList);
                    if (data.settings) settings = { ...settings, ...data.settings };
                    if (data.notes !== undefined) localStorage.setItem(STORAGE.notes, data.notes);
                    $('notes-area').value = localStorage.getItem(STORAGE.notes) || '';
                    showToast('بازیابی انجام شد');
                } catch (e) { console.error(e); showToast('خطا در بازیابی', 'error'); }
            });
        } catch { showToast('فایل نامعتبر', 'error'); }
        evt.target.value = '';
    };
    reader.readAsText(file);
}
function confirmClearAll() {
    confirmAction('حذف همه داده‌ها', `${customers.length} مشتری برای همیشه حذف می‌شوند. توصیه می‌شود ابتدا پشتیبان بگیرید.`, async () => {
        try { await fsClearAll(); showToast('همه حذف شدند', 'error'); }
        catch (e) { showToast('خطا در حذف', 'error'); }
    });
}

/* ═════════ RENDER ALL ═════════ */
function renderAll() {
    renderStats();
    renderTable();
    populateMessageDropdown();
    updateLastSavedInfo();
    if (currentTab === 'home') renderHomeCharts();
    if (currentTab === 'reports') renderReports();
    if (currentTab === 'tools' && $('msg-client').value) onMsgCustomerChange();
}

/* ═════════ INIT APP ═════════ */
function initApp() {
    try {
        const s = localStorage.getItem(STORAGE.settings);
        if (s) settings = { ...settings, ...JSON.parse(s) };
        const theme = localStorage.getItem(STORAGE.theme);
        if (theme) applyTheme(theme, false);
    } catch {}
    $('page-date').innerText = getPersianDateLong(new Date());
    $('rate-input').value = settings.usdRate || 70;
    $('notes-area').value = localStorage.getItem(STORAGE.notes) || '';
    $('notes-status').innerText = localStorage.getItem(STORAGE.notes) ? 'بازیابی‌شده' : 'خالی';
    filters.perPage = settings.perPage || 25;
    document.querySelector('#perpage-custom-select .cs-label').textContent = filters.perPage === 'all' ? 'همه' : filters.perPage + ' در صفحه';
    document.querySelectorAll('#perpage-custom-select .cs-option').forEach(o => o.classList.toggle('active', o.dataset.value === String(filters.perPage)));
    renderAll();
    setInterval(() => { $('page-date').innerText = getPersianDateLong(new Date()); }, 60000);
}

/* ═════════ GLOBAL EVENTS ═════════ */
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const o = document.querySelector('.modal-overlay.active'); if (o) { closeModal(o.id); return; } }
    const tag = (e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ($('view-tools').classList.contains('active')) {
        if (/^[0-9]$/.test(e.key) || ['+', '-', '*', '/', '.', '(', ')'].includes(e.key)) { calcKey(e.key); e.preventDefault(); }
        else if (e.key === 'Enter' || e.key === '=') { calcKey('='); e.preventDefault(); }
        else if (e.key === 'Backspace') { calcKey('←'); e.preventDefault(); }
        else if (e.key.toLowerCase() === 'c') calcKey('C');
    }
    if (e.key.toLowerCase() === 'n' && !document.querySelector('.modal-overlay.active')) { e.preventDefault(); openEdit(); }
});
document.querySelectorAll('.modal-overlay').forEach(m => { m.addEventListener('click', e => { if (e.target === m) closeModal(m.id); }); });
document.querySelectorAll('th[data-sort]').forEach(th => { th.addEventListener('click', () => setSort(th.dataset.sort)); });

function togglePassword() {
    const inp = $('login-password');
    const icon = $('pw-icon');
    if (inp.type === 'password') { inp.type = 'text'; icon.className = 'fas fa-eye-slash'; }
    else { inp.type = 'password'; icon.className = 'fas fa-eye'; }
}

/* ═════════ EXPOSE TO GLOBAL ═════════ */
Object.assign(window, {
    switchTab, quickAccess, toggleTheme, setTheme, logout,
    toggleCustomSelect, setStatusFilter, onSearch, setSort, goPage,
    openEdit, saveCustomer, deleteCustomer, openView, editFromView, exportPDF, exportWord,
    closeModal, confirmAction, calcKey, onRateChange, convertFromAFN, convertFromUSD,
    populateMessageDropdown, onMsgCustomerChange, generateMessage, copyMessage, sendWhatsApp,
    saveNotes, clearNotes, onNotesInput, updateAgeDisplay,
    openExportModal, toggleExportAll, exportExcel, triggerImportExcel, importExcel,
    backupJSON, triggerRestore, restoreJSON, confirmClearAll, togglePassword
});

/* ═════════ PWA SERVICE WORKER ═════════ */
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('service-worker.js')
            .then(r => console.log('SW registered:', r.scope))
            .catch(e => console.warn('SW registration failed:', e));
    });
}