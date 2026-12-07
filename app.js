import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence, createUserWithEmailAndPassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp, writeBatch, getDocs, setDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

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
const USERS_COL = collection(db, 'users');

const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

/* ═════════ STATE ═════════ */
const STORAGE = { settings: 'geo_settings_v4', notes: 'geo_notes_v1', theme: 'geo_theme_v1' };
const STATUS_LABELS = { issued: 'صادر شده', processing: 'در حال بررسی', rejected: 'رد شده', canceled: 'کنسلی' };
const ADMIN_EMAIL = "hussaini2060@gmail.com"; // ⚠️ مطمئن شو این ایمیل واقعی توست

let customers = [];
let filters = { search: '', status: 'all', sortKey: 'createdAt', sortDir: 'desc', page: 1, perPage: 25 };
let editingId = null, viewingId = null, currentTab = 'home';
let unsubCustomers = null;
let currentUser = null;
let clickCount = 0, clickTimer = null;
let chart1, chart2, chart3;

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
function showToast(msg, type = 'success') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
    const colors = { success: 'var(--green)', error: 'var(--red)', info: 'var(--blue)' };
    t.innerHTML = `<i class="fas ${icons[type] || icons.info}" style="color:${colors[type] || colors.info}"></i> <span>${esc(msg)}</span>`;
    $('toast-container').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '0.3s'; setTimeout(() => t.remove(), 300); }, 2800);
}
function openModal(id) { $(id).classList.add('active'); }
function closeModal(id) { $(id).classList.remove('active'); }
function confirmAction(title, msg, cb) { 
    $('confirm-title').innerText = title; 
    $('confirm-message').innerText = msg; 
    $('confirm-yes-btn').onclick = () => { closeModal('confirm-modal'); cb(); }; 
    openModal('confirm-modal'); 
}

/* ═════════ MISSING UTILS FIXED ═════════ */
function updateAgeDisplay() {
    const dob = $('e-dateOfBirth').value;
    const age = calcAge(dob);
    $('e-age-display').value = age !== null ? formatNum(age) + ' سال' : '—';
}
function onRateChange() {
    const r = parseFloat($('rate-input').value);
    if (r > 0) { convertFromAFN(); convertFromUSD(); }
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

/* ═════════ AUTH & USER ═════════ */
setPersistence(auth, browserLocalPersistence).catch(console.warn);

$('login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('login-btn');
    btn.disabled = true;
    $('login-error').innerText = '';
    try {
        await signInWithEmailAndPassword(auth, $('login-email').value, $('login-password').value);
    } catch (e) {
        $('login-error').innerText = 'ایمیل یا رمز عبور نادرست است.';
    } finally {
        btn.disabled = false;
    }
});

function logout() {
    confirmAction('خروج', 'آیا از حساب خود خارج می‌شوید؟', async () => { await signOut(auth); });
}

onAuthStateChanged(auth, user => {
    $('loading-screen').style.display = 'none';
    if (user) {
        currentUser = user;
        $('login-screen').style.display = 'none';
        $('app-container').style.display = 'flex';
        
        getDocs(query(USERS_COL)).then(snap => {
            const uDoc = snap.docs.find(d => d.data().email === user.email);
            const name = uDoc ? uDoc.data().name : (user.email === ADMIN_EMAIL ? 'مدیر سیستم' : 'کارمند');
            $('current-user-name').innerText = name;
        }).catch(() => {
             $('current-user-name').innerText = user.email.split('@')[0];
        });

        subscribeCustomers();
        initApp();
    } else {
        currentUser = null;
        $('login-screen').style.display = 'flex';
        $('app-container').style.display = 'none';
        if (unsubCustomers) { unsubCustomers(); unsubCustomers = null; }
        customers = [];
    }
});

function togglePassword() {
    const inp = $('login-password');
    const icon = $('pw-icon');
    if (inp.type === 'password') { inp.type = 'text'; icon.className = 'fas fa-eye-slash'; }
    else { inp.type = 'password'; icon.className = 'fas fa-eye'; }
}

/* ═════════ SECRET ADMIN TRIGGER ═════════ */
$('secret-trigger').addEventListener('click', () => {
    clearTimeout(clickTimer);
    clickCount++;
    clickTimer = setTimeout(() => { clickCount = 0; }, 1500);
    if (clickCount === 7) {
        clickCount = 0;
        if (currentUser && currentUser.email === ADMIN_EMAIL) {
            openAdminPanel();
        } else {
            showToast('شما دسترسی ندارید!', 'error');
        }
    }
});

/* ═════════ ADMIN PANEL LOGIC ═════════ */
let adminUsers = [];

async function openAdminPanel() {
    openModal('admin-modal');
    $('user-form-box').style.display = 'none';
    loadAdminUsers();
}

async function loadAdminUsers() {
    const tbody = $('admin-users-body');
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">در حال بارگذاری...</td></tr>';
    try {
        const snap = await getDocs(query(USERS_COL, orderBy('createdAt', 'desc')));
        adminUsers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (adminUsers.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">هیچ کاربری یافت نشد.</td></tr>';
            return;
        }
        tbody.innerHTML = adminUsers.map(u => `
            <tr>
                <td>${esc(u.name)} ${u.email === ADMIN_EMAIL ? '👑' : ''}</td>
                <td dir="ltr">${esc(u.email)}</td>
                <td>${getPersianDate(u.createdAt)}</td>
                <td>
                    <button class="btn-action edit" onclick="editUser('${u.id}')"><i class="fas fa-edit"></i></button>
                    <button class="btn-action" onclick="resetUserPassword('${u.email}')" title="تغییر رمز"><i class="fas fa-key" style="color:var(--gold)"></i></button>
                    ${u.email !== ADMIN_EMAIL ? `<button class="btn-action delete" onclick="deleteUser('${u.id}')"><i class="fas fa-trash"></i></button>` : ''}
                </td>
            </tr>
        `).join('');
    } catch(e) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:var(--red);">خطا در خواندن اطلاعات</td></tr>';
    }
}

function openAddUserForm() {
    $('user-form-title').innerText = 'افزودن کاربر جدید';
    $('admin-user-uid').value = '';
    $('admin-user-name').value = '';
    $('admin-user-email').value = '';
    $('admin-user-email').disabled = false;
    $('admin-user-password').value = '';
    $('pwd-group').style.display = 'block';
    $('user-form-box').style.display = 'block';
}

function editUser(id) {
    const u = adminUsers.find(x => x.id === id);
    if(!u) return;
    $('user-form-title').innerText = 'ویرایش نام کاربر';
    $('admin-user-uid').value = u.id;
    $('admin-user-name').value = u.name;
    $('admin-user-email').value = u.email;
    $('admin-user-email').disabled = true;
    $('pwd-group').style.display = 'none';
    $('user-form-box').style.display = 'block';
}

async function saveUser() {
    const uid = $('admin-user-uid').value;
    const name = $('admin-user-name').value.trim();
    const email = $('admin-user-email').value.trim();
    const password = $('admin-user-password').value;

    if (!name || !email) return showToast('نام و ایمیل الزامی است', 'error');

    try {
        if (uid) {
            await updateDoc(doc(db, 'users', uid), { name });
            showToast('اطلاعات کاربر ویرایش شد');
        } else {
            if (password.length < 6) return showToast('رمز عبور باید حداقل ۶ کاراکتر باشد', 'error');
            const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
            const newUid = userCredential.user.uid;
            
            await setDoc(doc(db, 'users', newUid), {
                email: email,
                name: name,
                role: email === ADMIN_EMAIL ? 'admin' : 'staff',
                createdAt: serverTimestamp()
            });
            
            await signOut(secondaryAuth);
            showToast('کاربر جدید ساخته شد');
        }
        $('user-form-box').style.display = 'none';
        loadAdminUsers();
    } catch (e) {
        showToast('خطا: ' + (e.code || e.message), 'error');
    }
}

async function deleteUser(id) {
    confirmAction('حذف کاربر', 'آیا مطمئن هستید؟ این کاربر دیگر دسترسی نخواهد داشت.', async () => {
        try {
            await deleteDoc(doc(db, 'users', id));
            showToast('کاربر حذف شد');
            loadAdminUsers();
        } catch(e) { showToast('خطا در حذف', 'error'); }
    });
}

async function resetUserPassword(email) {
    try {
        await sendPasswordResetEmail(auth, email);
        showToast(`لینک تغییر رمز به ${email} ارسال شد`, 'info');
    } catch (e) { showToast('خطا: ' + e.message, 'error'); }
}

/* ═════════ CUSTOMERS LOGIC ═════════ */
function subscribeCustomers() {
    if (unsubCustomers) unsubCustomers();
    const q = query(CUSTOMERS_COL, orderBy('createdAt', 'desc'));
    unsubCustomers = onSnapshot(q, snapshot => {
        customers = snapshot.docs.map(d => {
            const data = d.data();
            return { ...data, id: d.id, createdAt: toISO(data.createdAt) };
        });
        renderAll();
    }, err => {
        showToast('خطا در اتصال به دیتابیس', 'error');
    });
}

function renderAll() {
    renderStats();
    renderTable();
    populateWaDropdown();
    if (currentTab === 'home') renderHomeCharts();
    if (currentTab === 'reports') renderReports();
}

function renderStats() {
    $('stat-total').innerText = formatNum(customers.length);
    $('stat-issued').innerText = formatNum(customers.filter(c => c.status === 'issued').length);
    $('stat-process').innerText = formatNum(customers.filter(c => c.status === 'processing').length);
    $('stat-rejected').innerText = formatNum(customers.filter(c => c.status === 'rejected').length);
    $('stat-canceled').innerText = formatNum(customers.filter(c => c.status === 'canceled').length);
}

function getFilteredCustomers() {
    let arr = customers.slice();
    if (filters.search) {
        const q = filters.search;
        arr = arr.filter(c => (c.name||'').toLowerCase().includes(q) || (c.lastName||'').toLowerCase().includes(q) || (c.passport||'').toLowerCase().includes(q) || (c.phone||'').toLowerCase().includes(q));
    }
    if (filters.status !== 'all') arr = arr.filter(c => c.status === filters.status);
    return arr;
}

function renderTable() {
    const arr = getFilteredCustomers();
    const perPage = filters.perPage === 'all' ? arr.length : filters.perPage;
    const totalPages = Math.max(1, Math.ceil(arr.length / perPage));
    if (filters.page > totalPages) filters.page = totalPages;
    const start = (filters.page - 1) * perPage;
    const pageData = arr.slice(start, start + perPage);

    const tbody = $('table-body');
    if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="40" class="empty-state">مشتری‌ای یافت نشد.</td></tr>';
    } else {
        tbody.innerHTML = pageData.map(c => {
            const remain = (parseFloat(c.total) || 0) - (parseFloat(c.paid) || 0);
            const sid = `'${c.id}'`;
            return `<tr>
                <td style="font-weight:bold;">${esc(c.name)}</td><td>${esc(c.lastName)}</td><td>${esc(c.father)}</td><td>${esc(c.mother)}</td><td dir="ltr">${esc(c.latinName)}</td>
                <td>${c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '—'}</td><td>${calcAge(c.dateOfBirth) || '—'}</td><td>${esc(c.province)}</td><td>${esc(c.maritalStatus)}</td><td>${esc(c.militaryStatus)}</td>
                <td dir="ltr">${esc(c.passport)}</td><td>${c.passportIssueDate ? getPersianDate(c.passportIssueDate) : '—'}</td><td>${c.passportExpiryDate ? getPersianDate(c.passportExpiryDate) : '—'}</td>
                <td dir="ltr">${esc(c.tazkira)}</td><td dir="ltr">${esc(c.codeAdab)}</td><td dir="ltr">${esc(c.phone)}</td><td dir="ltr">${esc(c.phone2)}</td>
                <td dir="ltr">${esc(c.email)}</td><td>${esc(c.address)}</td><td>${esc(c.university)}</td><td>${esc(c.major)}</td><td>${esc(c.degree)}</td><td>${esc(c.semester)}</td><td>${esc(c.languageCert)}</td>
                <td>${esc(c.contractNo)}</td><td>${esc(c.billNo)}</td><td>${c.startDate ? getPersianDate(c.startDate) : '—'}</td><td>${c.duration || '—'} روز</td>
                <td>${formatUSD(c.total)}</td><td class="money-pos">${formatUSD(c.paid)}</td><td class="${remain > 0 ? 'money-neg' : 'money-pos'}">${formatUSD(remain)}</td>
                <td>${esc(c.assignedEmployee)}</td><td><span class="badge b-${c.status === 'processing' ? 'process' : c.status === 'issued' ? 'issued' : c.status === 'rejected' ? 'rejected' : 'canceled'}">${STATUS_LABELS[c.status] || c.status}</span></td>
                <td>${c.lastStatusUpdate ? getPersianDate(c.lastStatusUpdate) : '—'}</td><td>${esc(c.notes)}</td>
                <td>${esc(c.folderName)}</td><td>${esc(c.customField1)}</td><td>${esc(c.customField2)}</td><td>${esc(c.customField3)}</td>
                <td>
                    <button class="btn-action view" onclick="openView(${sid})"><i class="fas fa-eye"></i></button>
                    <button class="btn-action edit" onclick="openEditModal(${sid})"><i class="fas fa-edit"></i></button>
                    <button class="btn-action delete" onclick="deleteCustomer(${sid})"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('');
    }

    $('pagination').innerHTML = `<button class="page-btn" ${filters.page === 1 ? 'disabled' : ''} onclick="goPage(${filters.page - 1})">قبلی</button>
        <span class="page-info">صفحه ${formatNum(filters.page)} از ${formatNum(totalPages)}</span>
        <button class="page-btn" ${filters.page === totalPages ? 'disabled' : ''} onclick="goPage(${filters.page + 1})">بعدی</button>`;
}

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
    updateAgeDisplay();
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
        data.history = [...(oldC.history || []), { from: oldC.status, to: status, date: new Date().toISOString(), user: currentUser.email }];
    }

    try {
        if (editingId) await updateDoc(doc(db, 'customers', editingId), data);
        else await addDoc(CUSTOMERS_COL, { ...data, createdAt: serverTimestamp() });
        closeModal('edit-modal');
        showToast('ذخیره شد');
    } catch (e) { showToast('خطا در ذخیره‌سازی', 'error'); }
}

function deleteCustomer(id) {
    confirmAction('حذف', 'آیا مطمئن هستید؟', async () => { await deleteDoc(doc(db, 'customers', id)); showToast('حذف شد', 'error'); });
}

/* ═════════ REPORTS & CHARTS ═════════ */
function renderHomeCharts() {
    const s = $('home-status-chart'), f = $('home-finance-chart');
    if (chart1) chart1.destroy(); if (chart2) chart2.destroy();
    if(!s || !f) return;
    
    chart1 = new Chart(s, { 
        type: 'doughnut', 
        data: { 
            labels: ['صادر','بررسی','رد','کنسل'], 
            datasets: [{ data: [
                customers.filter(c=>c.status==='issued').length, 
                customers.filter(c=>c.status==='processing').length, 
                customers.filter(c=>c.status==='rejected').length, 
                customers.filter(c=>c.status==='canceled').length
            ], backgroundColor: ['#2b5a45','#c3a06c','#dc2626','#888'] }] 
        }, 
        options: { cutout: '60%', plugins: { legend: { position: 'bottom' } } } 
    });
    
    const tm = customers.reduce((a,b)=>a+(parseFloat(b.total)||0),0), pm = customers.reduce((a,b)=>a+(parseFloat(b.paid)||0),0);
    chart2 = new Chart(f, { 
        type: 'bar', 
        data: { labels: ['کل','پرداخت','باقی'], datasets: [{ data: [tm,pm,tm-pm], backgroundColor: ['#c3a06c','#2b5a45','#dc2626'], borderRadius: 6 }] }, 
        options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } 
    });
}

function renderReports() {
    const totalM = customers.reduce((s, c) => s + (parseFloat(c.total) || 0), 0);
    const paidM = customers.reduce((s, c) => s + (parseFloat(c.paid) || 0), 0);
    
    $('rep-total').innerText = formatNum(customers.length);
    $('rep-total-money').innerText = formatUSD(totalM);
    $('rep-paid-money').innerText = formatUSD(paidM);
    $('rep-remain-money').innerText = formatUSD(totalM - paidM);

    const today = new Date();
    const warnings = customers.map(c => {
        if(!c.startDate || !c.duration) return null;
        const end = new Date(c.startDate);
        end.setDate(end.getDate() + parseInt(c.duration));
        const diff = Math.ceil((end - today) / (1000 * 60 * 60 * 24));
        return { ...c, diff };
    }).filter(c => c && c.diff <= 10).sort((a,b) => a.diff - b.diff);

    const wb = $('warning-body');
    if (warnings.length === 0) {
        wb.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--green);padding:20px;">هیچ قراردادی در وضعیت هشدار نیست ✅</td></tr>';
    } else {
        wb.innerHTML = warnings.map(c => {
            const color = c.diff < 0 ? 'var(--red)' : (c.diff <= 3 ? 'var(--red)' : 'var(--gold)');
            const text = c.diff < 0 ? `منقضی (${formatNum(Math.abs(c.diff))} روز پیش)` : `${formatNum(c.diff)} روز مانده`;
            return `<tr><td>${esc(c.name)} ${esc(c.lastName)}</td><td>${esc(c.contractNo) || '—'}</td><td style="color:${color};font-weight:bold;">${text}</td></tr>`;
        }).join('');
    }

    const stx = $('report-status-chart');
    if (stx) {
        if (chart3) chart3.destroy();
        chart3 = new Chart(stx, {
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
            options: { cutout: '62%', plugins: { legend: { position: 'bottom' } } }
        });
    }
}

/* ═════════ VIEW & PDF/WORD ═════════ */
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
function editFromView() { closeModal('view-modal'); if (viewingId) openEditModal(viewingId); }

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

/* ═════════ EXCEL EXPORT/IMPORT ═════════ */
const EXPORT_COLS = [
    { key: 'name', label: 'نام' }, { key: 'lastName', label: 'تخلص' }, { key: 'father', label: 'نام پدر' }, { key: 'mother', label: 'نام مادر' },
    { key: 'latinName', label: 'نام لاتین' }, { key: 'passport', label: 'پاسپورت' }, { key: 'tazkira', label: 'تذکره' },
    { key: 'phone', label: 'تماس ۱' }, { key: 'phone2', label: 'تماس ۲' }, { key: 'email', label: 'ایمیل' },
    { key: 'university', label: 'دانشگاه' }, { key: 'major', label: 'رشته' }, { key: 'total', label: 'مبلغ کل' },
    { key: 'paid', label: 'پرداختی' }, { key: 'status', label: 'وضعیت' }, { key: 'folderName', label: 'پوشه' },
    { key: 'customField1', label: 'فیلد ۱' }, { key: 'customField2', label: 'فیلد ۲' }, { key: 'customField3', label: 'فیلد ۳' }
];

function openExportModal() {
    const div = $('export-groups');
    div.innerHTML = EXPORT_COLS.map(c => `
        <label class="checkbox-item"><input type="checkbox" value="${c.key}" checked> ${c.label}</label>
    `).join('');
    openModal('export-modal');
}
function toggleExportAll(s) { document.querySelectorAll('#export-groups input').forEach(i => i.checked = s); }
function exportExcel() {
    const selected = Array.from(document.querySelectorAll('#export-groups input:checked')).map(c => c.value);
    if (selected.length === 0) return showToast('حداقل یک ستون انتخاب کنید', 'error');

    const rows = customers.map(c => {
        const row = {};
        EXPORT_COLS.forEach(col => {
            if(selected.includes(col.key)) {
                if(col.key === 'status') row[col.label] = STATUS_LABELS[c.status] || c.status;
                else row[col.label] = c[col.key] || '';
            }
        });
        return row;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!dir'] = 'rtl';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'GEO');
    XLSX.writeFile(wb, `GEO_${new Date().toISOString().slice(0,10)}.xlsx`);
    closeModal('export-modal');
}

function backupJSON() {
    const payload = { exportedAt: new Date().toISOString(), customers };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `GEO_backup_${new Date().toISOString().slice(0, 10)}.json`; a.click();
}
function triggerRestore() { $('restore-input').click(); }
function restoreJSON(evt) {
    const file = evt.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const data = JSON.parse(e.target.result);
            if (!data.customers || !Array.isArray(data.customers)) throw new Error();
            confirmAction('بازیابی', `تمام داده‌های فعلی (${customers.length} مشتری) با ${data.customers.length} مشتری از فایل جایگزین می‌شود.`, async () => {
                const snap = await getDocs(CUSTOMERS_COL);
                const batch = writeBatch(db);
                snap.docs.forEach(d => batch.delete(d.ref));
                await batch.commit();
                
                for (let i = 0; i < data.customers.length; i += 400) {
                    const chunk = data.customers.slice(i, i + 400);
                    const b = writeBatch(db);
                    chunk.forEach(c => {
                        const { id, createdAt, ...rest } = c;
                        b.set(doc(CUSTOMERS_COL), { ...rest, createdAt: serverTimestamp() });
                    });
                    await b.commit();
                }
                showToast('بازیابی انجام شد');
            });
        } catch { showToast('فایل نامعتبر', 'error'); }
        evt.target.value = '';
    };
    reader.readAsText(file);
}
function triggerImportExcel() { $('import-input').click(); }
function importExcel(evt) {
    const file = evt.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const wb = XLSX.read(e.target.result, { type: 'binary' });
            const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
            if (!rows.length) return;
            const batch = writeBatch(db);
            let added = 0;
            rows.forEach(r => {
                if (r['نام'] && r['تخلص']) {
                    batch.set(doc(CUSTOMERS_COL), {
                        name: r['نام'], lastName: r['تخلص'], passport: r['پاسپورت'] || '', phone: r['تماس'] || '',
                        university: r['دانشگاه'] || '', total: parseFloat(r['مبلغ کل']) || 0, paid: parseFloat(r['پرداختی']) || 0,
                        status: 'processing', createdAt: serverTimestamp()
                    });
                    added++;
                }
            });
            await batch.commit();
            showToast(`${added} مشتری وارد شد`, 'success');
        } catch { showToast('خطا در خواندن فایل', 'error'); }
        evt.target.value = '';
    };
    reader.readAsBinaryString(file);
}
function confirmClearAll() {
    confirmAction('حذف همه', `${customers.length} مشتری برای همیشه حذف می‌شوند.`, async () => {
        const snap = await getDocs(CUSTOMERS_COL);
        const batch = writeBatch(db);
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
        showToast('همه حذف شدند', 'error');
    });
}

/* ═════════ WHATSAPP GENERATOR ═════════ */
const WA_FOOTER = `\n\n──────────────────\n🏢 شرکت مشاوره تحصیلی غرجستان (GEO)\n📍 آدرس: کابل، دشت برچی، قلعه نو، روبروی تالار عروسی بهار سراب، مارکیت نبوت، منزل ۳، دفتر نمبر ۵\n📞 تماس: ۰۷۰۷۸۴۶۲۹۱ | ۰۷۸۴۰۳۰۲۴۰`;
const WA_TEMPLATES = {
    issued: c => `سلام ${c.name} جان، ویزای شما برای دانشگاه ${c.university || 'موردنظر'} صادر گردید. 🎉\nشماره قرارداد: ${c.contractNo || '—'}\nلطفاً جهت تسویه و تحویل ویزا به دفتر مراجعه فرمایید.` + WA_FOOTER,
    processing: c => `سلام ${c.name} جان، پرونده شما (قرارداد ${c.contractNo || '—'}) در حال بررسی است. ⏳\nبه محض دریافت نتیجه اطلاع خواهیم داد.` + WA_FOOTER,
    rejected: c => `سلام ${c.name} جان، با تاسف پرونده شما (قرارداد ${c.contractNo || '—'}) نتیجه مطلوب دریافت نکرد. 😔\nلطفاً برای مشاوره جایگزین با ما در تماس باشید.` + WA_FOOTER,
    missing_docs: c => `سلام ${c.name} جان، جهت پیشبرد پرونده (${c.contractNo || '—'}) نیازمند تکمیل مدارک هستیم. 📄\nلطفاً به دفتر مراجعه فرمایید.` + WA_FOOTER,
    delay: c => `سلام ${c.name} جان، بابت تاخیر در روند اداری پرونده (${c.contractNo || '—'}) عذرخواهی می‌کنیم. 🙏\nپرونده شما در اولویت است.` + WA_FOOTER,
    cancelled: c => `سلام ${c.name} جان، لغو پرونده (${c.contractNo || '—'}) تایید گردید.` + WA_FOOTER,
    address_request: () => `سلام و وقت بخیر. 🌸\nآدرس دقیق دفتر ما:\n📍 کابل، دشت برچی، قلعه نو، روبروی تالار بهار سراب، مارکیت نبوت، منزل ۳.\nمنتظر حضور شما هستیم.` + WA_FOOTER,
    greeting: () => `سلام و وقت بخیر. 🌸\nبه مجموعه GEO خوش آمدید. جهت مشاوره تحصیلی، سوال خود را بفرمایید.` + WA_FOOTER
};

function populateWaDropdown() {
    const sel = $('wa-customer');
    sel.innerHTML = '<option value="custom">-- شماره غیر مشتری --</option>' + customers.map(c => `<option value="${c.id}">${c.name} ${c.lastName}</option>`).join('');
}
function onWaCustomerChange() {
    const id = $('wa-customer').value;
    if (id !== 'custom') {
        const c = customers.find(x => x.id === id);
        if (c) $('wa-phone').value = c.phone || '';
    } else $('wa-phone').value = '';
    generateWaMessage();
}
function generateWaMessage() {
    const id = $('wa-customer').value;
    const tpl = $('wa-template').value;
    if (!tpl) { $('wa-preview').value = ''; return; }
    let c = { name: 'همراه گرامی', university: '', contractNo: '' };
    if (id !== 'custom') c = customers.find(x => x.id === id) || c;
    $('wa-preview').value = WA_TEMPLATES[tpl](c);
}
function copyWaMessage() { const t = $('wa-preview'); if(t.value) { t.select(); document.execCommand('copy'); showToast('کپی شد'); } }
function sendWaMessage() {
    let phone = $('wa-phone').value.replace(/\D/g, '');
    if (phone.startsWith('0')) phone = '93' + phone.slice(1);
    if (phone && $('wa-preview').value) window.open(`https://wa.me/${phone}?text=${encodeURIComponent($('wa-preview').value)}`, '_blank');
}

/* ═════════ INIT & UTILS ═════════ */
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.main-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    $('view-' + tab)?.classList.add('active');
    $('nav-' + tab)?.classList.add('active');
    if (tab === 'customers') renderTable();
    if (tab === 'home') renderHomeCharts();
    if (tab === 'reports') renderReports();
}
function filterFromStat(s) { $('status-filter').value = s; switchTab('customers'); onSearch(); }
function onSearch() { filters.search = $('search-input').value.trim().toLowerCase(); filters.status = $('status-filter').value; filters.page = 1; renderTable(); }
function onPerPageChange() { 
    const v = $('perpage-filter').value;
    filters.perPage = v === 'all' ? 'all' : parseInt(v);
    filters.page = 1;
    renderTable();
}
function goPage(p) { filters.page = p; renderTable(); }
function toggleTheme() { const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', t); $('theme-icon').className = 'fas fa-' + (t === 'dark' ? 'sun' : 'moon'); localStorage.setItem(STORAGE.theme, t); }
function setTheme(t) { document.documentElement.setAttribute('data-theme', t); $('theme-icon').className = 'fas fa-' + (t === 'dark' ? 'sun' : 'moon'); localStorage.setItem(STORAGE.theme, t); $('theme-btn-light').classList.toggle('active', t==='light'); $('theme-btn-dark').classList.toggle('active', t==='dark'); }

let calcStr = '';
function calcKey(v) {
    const screen = $('calc-screen');
    if (v === 'C') { calcStr = ''; screen.innerText = '0'; return; }
    if (v === '=') { try { calcStr = eval(calcStr).toString(); screen.innerText = calcStr; } catch { screen.innerText = 'خطا'; } return; }
    if (v === '←') { calcStr = calcStr.slice(0, -1); screen.innerText = calcStr || '0'; return; }
    calcStr += v; screen.innerText = calcStr;
}

function initApp() {
    const t = localStorage.getItem(STORAGE.theme) || 'light';
    setTheme(t);
    renderAll();
}

// Expose to window
Object.assign(window, { switchTab, filterFromStat, onSearch, onPerPageChange, goPage, openEditModal, saveCustomer, deleteCustomer, openView, editFromView, exportPDF, exportWord, openExportModal, toggleExportAll, exportExcel, backupJSON, triggerRestore, restoreJSON, triggerImportExcel, importExcel, confirmClearAll, onWaCustomerChange, generateWaMessage, copyWaMessage, sendWaMessage, logout, toggleTheme, setTheme, togglePassword, closeModal, openModal, confirmAction, calcKey, openAddUserForm, editUser, saveUser, deleteUser, resetUserPassword, updateAgeDisplay, onRateChange, convertFromAFN, convertFromUSD });

// Event Listeners
document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
document.getElementById('theme-btn-light').addEventListener('click', () => setTheme('light'));
document.getElementById('theme-btn-dark').addEventListener('click', () => setTheme('dark'));
document.getElementById('logout-btn').addEventListener('click', logout);
document.getElementById('toggle-pw-btn').addEventListener('click', togglePassword);

document.querySelectorAll('.form-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.form-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        $('tab-' + tab.dataset.tab).classList.add('active');
    });
});