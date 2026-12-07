/* ═════════════════════════════════════════════
   GEO — Full-Stack App (Firebase Auth + Firestore)
   Multi-User RBAC & Secret Admin Panel
   ═════════════════════════════════════════════ */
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

// Primary App (برای لاگین معمولی)
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const CUSTOMERS_COL = collection(db, 'customers');
const USERS_COL = collection(db, 'users');

// Secondary App (برای ساخت کاربر جدید توسط ادمین بدون اینکه ادمین لاگ‌اوت شود)
const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

/* ═════════ STATE ═════════ */
const STORAGE = { settings: 'geo_settings_v4', notes: 'geo_notes_v1', theme: 'geo_theme_v1' };
const STATUS_LABELS = { issued: 'صادر شده', processing: 'در حال بررسی', rejected: 'رد شده', canceled: 'کنسلی' };
const ADMIN_EMAIL = "admin@geo.com"; // ← ایمیل ادمین اصلی خود را اینجا قرار دهید

let customers = [];
let filters = { search: '', status: 'all', sortKey: 'createdAt', sortDir: 'desc', page: 1, perPage: 25 };
let editingId = null, viewingId = null, currentTab = 'home';
let unsubCustomers = null;
let currentUser = null;
let clickCount = 0, clickTimer = null;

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
function showToast(msg, type = 'success') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
    const colors = { success: 'var(--green)', error: 'var(--red)', info: 'var(--blue)' };
    t.innerHTML = `<i class="fas ${icons[type] || icons.info}" style="color:${colors[type] || colors.info}"></i> <span>${esc(msg)}</span>`;
    $('toast-container').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '0.3s'; setTimeout(() => t.remove(), 300); }, 2800);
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
        
        // نمایش نام کاربر (اگر در دیتابیس بود، نام کامل، وگرنه ایمیل)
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

/* ═════════ SECRET ADMIN TRIGGER (7 Clicks) ═════════ */
$('secret-trigger').addEventListener('click', () => {
    clearTimeout(clickTimer);
    clickCount++;
    
    // Reset after 1.5 seconds of inactivity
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
                    <button class="btn-action" onclick="resetUserPassword('${u.email}')" title="ارسال ایمیل تغییر رمز"><i class="fas fa-key" style="color:var(--gold)"></i></button>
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
    $('admin-user-email').disabled = true; // Email cannot be changed easily
    $('pwd-group').style.display = 'none'; // Hide password field in edit mode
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
            // Update User
            await updateDoc(doc(db, 'users', uid), { name });
            showToast('اطلاعات کاربر ویرایش شد');
        } else {
            // Add User via Secondary App
            if (password.length < 6) return showToast('رمز عبور باید حداقل ۶ کاراکتر باشد', 'error');
            const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
            const newUid = userCredential.user.uid;
            
            // Add to Firestore
            await setDoc(doc(db, 'users', newUid), {
                email: email,
                name: name,
                role: email === ADMIN_EMAIL ? 'admin' : 'staff',
                createdAt: serverTimestamp()
            });
            
            // Logout from secondary app
            await signOut(secondaryAuth);
            showToast('کاربر جدید با موفقیت ساخته شد');
        }
        $('user-form-box').style.display = 'none';
        loadAdminUsers();
    } catch (e) {
        showToast('خطا: ' + (e.code || e.message), 'error');
    }
}

async function deleteUser(id) {
    confirmAction('حذف کاربر', 'آیا مطمئن هستید؟ این کاربر دیگر نمی‌تواند وارد سیستم شود (از دیتابیس حذف می‌شود).', async () => {
        try {
            await deleteDoc(doc(db, 'users', id));
            showToast('کاربر حذف شد');
            loadAdminUsers();
        } catch(e) {
            showToast('خطا در حذف', 'error');
        }
    });
}

async function resetUserPassword(email) {
    try {
        await sendPasswordResetEmail(auth, email);
        showToast(`لینک تغییر رمز به ${email} ارسال شد`, 'info');
    } catch (e) {
        showToast('خطا: ' + e.message, 'error');
    }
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
            const sid = `'${c.id}'`;
            return `<tr>
                <td style="font-weight:bold;">${esc(c.name)}</td><td>${esc(c.lastName)}</td><td>${esc(c.father)}</td><td>${esc(c.mother)}</td><td dir="ltr">${esc(c.latinName)}</td>
                <td>${c.dateOfBirth ? getPersianDate(c.dateOfBirth) : '—'}</td><td>${c.age || '—'}</td><td>${esc(c.province)}</td><td>${esc(c.maritalStatus)}</td><td>${esc(c.militaryStatus)}</td>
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

function openEditModal(id = null) {
    editingId = id;
    document.querySelectorAll('.form-error').forEach(el => el.innerText = '');
    if (id) {
        const c = customers.find(x => x.id === id);
        $('edit-modal-title').innerText = 'ویرایش اطلاعات مشتری';
        $('edit-id').value = c.id;
        ['name','lastName','latinName','father','mother','dateOfBirth','province','maritalStatus','militaryStatus','passport','passportIssueDate','passportExpiryDate','tazkira','codeAdab','phone','phone2','email','address','university','major','degree','semester','languageCert','contractNo','billNo','startDate','duration','total','paid','assignedEmployee','status','lastStatusUpdate','notes','folderName','customField1','customField2','customField3'].forEach(k => { const el = $('e-' + k); if (el) el.value = c[k] || ''; });
    } else {
        $('edit-modal-title').innerText = 'ثبت مشتری جدید';
        $('edit-id').value = '';
        document.querySelectorAll('#edit-modal input, #edit-modal select, #edit-modal textarea').forEach(el => el.value = '');
        $('e-duration').value = 60;
        $('e-status').value = 'processing';
    }
    openModal('edit-modal');
}

async function saveCustomer() {
    const g = k => $('e-' + k).value;
    if (!g('name').trim() || !g('lastName').trim()) return showToast('نام و تخلص الزامی است', 'error');
    
    const data = {
        name: g('name').trim(), lastName: g('lastName').trim(), latinName: g('latinName').trim(),
        father: g('father').trim(), mother: g('mother').trim(), dateOfBirth: g('dateOfBirth'), province: g('province').trim(),
        maritalStatus: g('maritalStatus'), militaryStatus: g('militaryStatus'), passport: g('passport').trim(),
        passportIssueDate: g('passportIssueDate'), passportExpiryDate: g('passportExpiryDate'), tazkira: g('tazkira').trim(),
        codeAdab: g('codeAdab').trim(), phone: g('phone').trim(), phone2: g('phone2').trim(), email: g('email').trim(),
        address: g('address').trim(), university: g('university').trim(), major: g('major').trim(), degree: g('degree'),
        semester: g('semester').trim(), languageCert: g('languageCert').trim(), contractNo: g('contractNo').trim(),
        billNo: g('billNo').trim(), startDate: g('startDate'), duration: parseInt(g('duration')) || 60,
        total: parseFloat(g('total')) || 0, paid: parseFloat(g('paid')) || 0, assignedEmployee: g('assignedEmployee').trim(),
        status: g('status'), lastStatusUpdate: g('lastStatusUpdate'), notes: g('notes'),
        folderName: g('folderName'), customField1: g('customField1'), customField2: g('customField2'), customField3: g('customField3'),
        updatedAt: serverTimestamp()
    };

    try {
        if (editingId) await updateDoc(doc(db, 'customers', editingId), data);
        else await addDoc(CUSTOMERS_COL, { ...data, createdAt: serverTimestamp() });
        closeModal('edit-modal');
        showToast('ذخیره شد');
    } catch(e) { showToast('خطا در ذخیره‌سازی', 'error'); }
}

function deleteCustomer(id) {
    confirmAction('حذف', 'آیا مطمئن هستید؟', async () => { await deleteDoc(doc(db, 'customers', id)); showToast('حذف شد', 'error'); });
}

/* ═════════ WHATSAPP & MISC ═════════ */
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
function openModal(id) { $(id).classList.add('active'); }
function closeModal(id) { $(id).classList.remove('active'); }
function confirmAction(title, msg, cb) { $('confirm-title').innerText = title; $('confirm-message').innerText = msg; $('confirm-yes-btn').onclick = () => { closeModal('confirm-modal'); cb(); }; openModal('confirm-modal'); }
function switchTab(tab) {
    currentTab = tab;
    document.querySelectorAll('.main-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    $('view-' + tab)?.classList.add('active');
    $('nav-' + tab)?.classList.add('active');
    if (tab === 'customers') renderTable();
    if (tab === 'home') renderHomeCharts();
}
function filterFromStat(s) { $('status-filter').value = s; switchTab('customers'); onSearch(); }
function onSearch() { filters.search = $('search-input').value.trim().toLowerCase(); filters.status = $('status-filter').value; filters.page = 1; renderTable(); }
function goPage(p) { filters.page = p; renderTable(); }
function toggleTheme() { const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', t); $('theme-icon').className = 'fas fa-' + (t === 'dark' ? 'sun' : 'moon'); localStorage.setItem(STORAGE.theme, t); }
function setTheme(t) { document.documentElement.setAttribute('data-theme', t); $('theme-icon').className = 'fas fa-' + (t === 'dark' ? 'sun' : 'moon'); localStorage.setItem(STORAGE.theme, t); $('theme-btn-light').classList.toggle('active', t==='light'); $('theme-btn-dark').classList.toggle('active', t==='dark'); }

let chart1, chart2;
function renderHomeCharts() {
    const s = $('home-status-chart'), f = $('home-finance-chart');
    if (chart1) chart1.destroy(); if (chart2) chart2.destroy();
    if(!s || !f) return;
    chart1 = new Chart(s, { type: 'doughnut', data: { labels: ['صادر','بررسی','رد','کنسل'], datasets: [{ data: [customers.filter(c=>c.status==='issued').length, customers.filter(c=>c.status==='processing').length, customers.filter(c=>c.status==='rejected').length, customers.filter(c=>c.status==='canceled').length], backgroundColor: ['#2b5a45','#c3a06c','#dc2626','#888'] }] }, options: { cutout: '60%' } });
    const tm = customers.reduce((a,b)=>a+(parseFloat(b.total)||0),0), pm = customers.reduce((a,b)=>a+(parseFloat(b.paid)||0),0);
    chart2 = new Chart(f, { type: 'bar', data: { labels: ['کل','پرداخت','باقی'], datasets: [{ data: [tm,pm,tm-pm], backgroundColor: ['#c3a06c','#2b5a45','#dc2626'] }] }, options: { plugins: { legend: { display: false } } } });
}

function initApp() {
    const t = localStorage.getItem(STORAGE.theme) || 'light';
    setTheme(t);
    renderAll();
}
Object.assign(window, { switchTab, filterFromStat, onSearch, goPage, openEditModal, saveCustomer, deleteCustomer, openView, exportPDF, exportWord, openExportModal, toggleExportAll, exportExcel, onWaCustomerChange, generateWaMessage, copyWaMessage, sendWaMessage, logout, toggleTheme, setTheme, togglePassword, closeModal, openModal, calcKey, openAddUserForm, editUser, saveUser, deleteUser, resetUserPassword });