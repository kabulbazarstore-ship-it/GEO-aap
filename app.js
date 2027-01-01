'use strict';
/* ═══════════════════════════════════════════════════════════════
   GEO | app.js — Part 1/3
   Core · Utilities · Theme · Firebase Setup · Auth · Migration
   Connected to: geo-manegment-system (Firebase v10 compat)
   ═══════════════════════════════════════════════════════════════ */

// ─── Storage Keys (local UI prefs only) ──────────────────────
const K = {
  theme: 'geo_theme_v1',
  palette: 'geo_palette_v1',
  note: 'geo_note_v1',
  // Legacy keys (only used for one-time migration)
  legacyUsers: 'geo_users_v1',
  legacyCustomers: 'geo_customers_v1',
  legacyTransactions: 'geo_transactions_v1',
  legacySession: 'geo_session_v1',
  migrated: 'geo_migrated_v2'
};

// ─── Status & Transaction Maps ───────────────────────────────
const STATUS_MAP = {
  issued:     { label: 'صادر شده',      cls: 'b-issued'   },
  processing: { label: 'در حال بررسی',  cls: 'b-process'  },
  rejected:   { label: 'رد درخواست',    cls: 'b-rejected' },
  canceled:   { label: 'کنسل شده',      cls: 'b-canceled' },
  unknown:    { label: 'نامعلوم',       cls: 'b-unknown'  },
  reapply:    { label: 'درخواست مجدد',  cls: 'b-reapply'  }
};

function normalizeCustomerStatus(value) {
  const status = String(value || '').trim().replace(/\s+/g, ' ');
  const aliases = {
    'صادر': 'issued', 'صادر شده': 'issued', 'صادرشده': 'issued',
    'رد شده': 'rejected', 'رد درخواست': 'rejected', 'رد درخواست شده': 'rejected',
    'کنسل': 'canceled', 'کنسل شده': 'canceled', 'لغو شده': 'canceled',
    'در حال بررسی': 'processing', 'درحال بررسی': 'processing',
    'نامعلوم': 'unknown',
    'درخواست مجدد': 'reapply'
  };
  if (STATUS_MAP[status]) return status;
  return aliases[status] || 'unknown';
}

const TXN_TYPE_MAP = {
  received:          { label: 'دریافت از مشتری', sign: +1, cls: 'txn-amount-pos' },
  paid:              { label: 'پرداخت به مشتری', sign: -1, cls: 'txn-amount-neg' },
  withdrawal:        { label: 'برداشت', sign: -1, cls: 'txn-amount-neg' },
  office_expense:    { label: 'هزینه دفتر', sign: -1, cls: 'txn-amount-neg' },
  embassy_payment:   { label: 'پرداخت سفارت', sign: -1, cls: 'txn-amount-neg' },
  university_payment:{ label: 'پرداخت دانشگاه', sign: -1, cls: 'txn-amount-neg' },
  commission:        { label: 'کمیسیون', sign: +1, cls: 'txn-amount-pos' },
  loan_received:     { label: 'قرض دریافت‌شده', sign: +1, cls: 'txn-amount-pos' },
  loan_paid:         { label: 'قرض پرداخت‌شده', sign: -1, cls: 'txn-amount-neg' },
  refund:            { label: 'برگشت وجه', sign: -1, cls: 'txn-amount-neg' },
  settlement:        { label: 'تسویه حساب', sign:  0, cls: '' },
  transfer:          { label: 'انتقال بین حساب‌ها', sign: 0, cls: '' },
  loan:              { label: 'قرض (قدیمی)', sign: -1, cls: 'txn-amount-neg' },
  remaining:         { label: 'باقی (قدیمی)', sign: -1, cls: 'txn-amount-neg' },
  balance:           { label: 'موجودی (قدیمی)', sign: 0, cls: '' }
};

const CORE_CURRENCIES = ['USD', 'AFN', 'AED', 'TRY', 'THB'];
const LEGACY_CURRENCY_CODES = { '$': 'USD', '€': 'EUR', 'تومان': 'IRR' };

function normalizeCurrency(currency) {
  const value = String(currency || 'USD').trim().toUpperCase();
  return LEGACY_CURRENCY_CODES[currency] || value;
}

function customerImpactForTransaction(type, amount) {
  if (type === 'received' || type === 'loan') return num(amount);
  if (type === 'paid' || type === 'refund' || type === 'remaining') return -num(amount);
  return 0;
}

function getCustomCurrencies() {
  try {
    const stored = JSON.parse(localStorage.getItem('geo_custom_currencies_v1') || '[]');
    return Array.isArray(stored) ? stored.filter(code => /^[A-Z0-9]{3,8}$/.test(code)) : [];
  } catch (e) {
    return [];
  }
}

function availableCurrencies() {
  return Array.from(new Set(CORE_CURRENCIES.concat(getCustomCurrencies(), ['$', '€', 'تومان'])));
}

function populateCurrencySelect(select, selectedValue) {
  if (!select) return;
  if (select.id && choicesInstances[select.id]) {
    choicesInstances[select.id].destroy();
    delete choicesInstances[select.id];
    select.dataset.choicesInitialized = '';
  }
  const labels = { USD: 'دالر (USD)', AFN: 'افغانی (AFN)', AED: 'درهم (AED)', TRY: 'لیره ترکیه (TRY)', THB: 'بات تایلند (THB)', '$': 'دالر قدیمی ($)', '€': 'یورو قدیمی (€)', 'تومان': 'تومان قدیمی' };
  const values = Array.from(new Set(availableCurrencies().concat(selectedValue || [])));
  select.innerHTML = values.map(code =>
    '<option value="' + escHtml(code) + '">' + escHtml(labels[code] || code) + '</option>'
  ).join('');
  select.value = values.includes(selectedValue) ? selectedValue : 'USD';
}

function refreshCurrencyFilter() {
  const select = $('txn-filter-currency');
  if (!select) return;
  const current = select.value || 'all';
  if (choicesInstances[select.id]) {
    choicesInstances[select.id].destroy();
    delete choicesInstances[select.id];
    select.dataset.choicesInitialized = '';
  }
  select.innerHTML = '<option value="all">همه ارزها</option>' +
    availableCurrencies().map(currency => '<option value="' + escHtml(normalizeCurrency(currency)) + '">' +
      escHtml(normalizeCurrency(currency)) + '</option>').join('');
  select.value = current;
  initSelects();
}

function addCustomCurrency() {
  if (!isAdminUser()) { toast('افزودن ارز فقط برای مدیر مجاز است', 'error'); return; }
  const input = $('custom-currency-code');
  const code = String(input && input.value || '').trim().toUpperCase();
  if (!/^[A-Z]{3,8}$/.test(code)) {
    toast('کد ارز باید ۳ تا ۸ حرف انگلیسی باشد', 'error');
    return;
  }
  if (availableCurrencies().includes(code)) {
    toast('این ارز از قبل موجود است', 'info');
    return;
  }
  try {
    localStorage.setItem('geo_custom_currencies_v1', JSON.stringify(getCustomCurrencies().concat(code)));
  } catch (e) {
    toast('ذخیره ارز در این مرورگر ممکن نشد', 'error');
    return;
  }
  if (input) input.value = '';
  populateCurrencySelect($('t-currency'), code);
  refreshCurrencyFilter();
  initSelects();
  toast(code + ' به ارزهای این مرورگر افزوده شد', 'success');
}

function getFinanceTransactions() {
  const rangeEl = $('txn-filter-range');
  const typeEl = $('txn-filter-type');
  const currencyEl = $('txn-filter-currency');
  const range = rangeEl ? rangeEl.value : 'all';
  const typeFilter = typeEl ? typeEl.value : 'all';
  const currencyFilter = currencyEl ? currencyEl.value : 'all';
  let list = AppState.transactions.slice();
  if (typeFilter !== 'all') list = list.filter(t => t.type === typeFilter);
  if (currencyFilter !== 'all') list = list.filter(t => normalizeCurrency(t.currency) === currencyFilter);
  if (range !== 'all') {
    const now = new Date();
    const rangeStart = range === 'today'
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      : now.getTime() - ({ week: 7, month: 30, year: 365 }[range] || 0) * 86400000;
    list = list.filter(t => {
      const date = toJSDate(t.date || t.createdAt);
      return date && date.getTime() >= rangeStart;
    });
  }
  return list.sort((a, b) => {
    const timeA = (toJSDate(a.date || a.createdAt) || { getTime: () => 0 }).getTime();
    const timeB = (toJSDate(b.date || b.createdAt) || { getTime: () => 0 }).getTime();
    return timeB - timeA;
  });
}

function summarizeTransactionsByCurrency(transactions) {
  const summary = new Map();
  transactions.forEach(transaction => {
    const currency = normalizeCurrency(transaction.currency);
    if (!summary.has(currency)) summary.set(currency, { received: 0, outflow: 0, expense: 0, loansIn: 0, loansOut: 0, cashIn: 0, cashOut: 0, bankIn: 0, bankOut: 0, count: 0 });
    const totals = summary.get(currency);
    const amount = num(transaction.amount);
    const incoming = ['received', 'commission', 'loan_received'].includes(transaction.type);
    const outgoing = ['paid', 'withdrawal', 'office_expense', 'embassy_payment', 'university_payment', 'loan_paid', 'refund', 'remaining'].includes(transaction.type);
    totals.count++;
    if (incoming) totals.received += amount;
    if (outgoing) totals.outflow += amount;
    if (['office_expense', 'embassy_payment', 'university_payment'].includes(transaction.type)) totals.expense += amount;
    if (transaction.type === 'loan_received' || transaction.type === 'loan') totals.loansIn += amount;
    if (transaction.type === 'loan_paid') totals.loansOut += amount;
    const account = transaction.account === 'bank' ? 'bank' : 'cash';
    if (incoming) totals[account + 'In'] += amount;
    if (outgoing) totals[account + 'Out'] += amount;
    if (transaction.type === 'transfer') {
      const targetAccount = transaction.toAccount === 'bank' ? 'bank' : 'cash';
      totals[account + 'Out'] += amount;
      totals[targetAccount + 'In'] += amount;
    }
  });
  return summary;
}

function printTransactionReceipt(id) {
  const txn = AppState.transactions.find(item => item.id === id);
  if (!txn) { toast('تراکنش یافت نشد', 'error'); return; }
  const customer = txn.customerId ? getCustomerById(txn.customerId) : null;
  const printWindow = window.open('', '_blank');
  if (!printWindow) { toast('پنجره چاپ باز نشد؛ اجازه pop-up را بررسی کنید', 'error'); return; }
  const rows = [
    ['شماره', txn.id], ['تاریخ', txn.date || txn.createdAt || '—'], ['نوع', (TXN_TYPE_MAP[txn.type] || {}).label || txn.type],
    ['مبلغ', fmtMoney(txn.amount, txn.currency)], ['مشتری', customer ? [customer.name, customer.lastName].filter(Boolean).join(' ') : '—'],
    ['حساب', txn.account === 'bank' ? 'حساب بانکی' : 'صندوق نقدی'],
    ['حساب مقصد', txn.type === 'transfer' ? (txn.toAccount === 'bank' ? 'حساب بانکی' : 'صندوق نقدی') : '—'],
    ['روش پرداخت', txn.paymentMethod || '—'],
    ['سررسید', txn.dueDate || '—'], ['توضیحات', txn.description || '—']
  ];
  printWindow.document.write('<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>رسید تراکنش GEO</title><style>body{font-family:system-ui,sans-serif;max-width:680px;margin:32px auto;color:#17212b}h1{text-align:center;color:#0f766e}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #d5e0e0}td:first-child{font-weight:bold;width:32%}.foot{text-align:center;margin-top:30px;color:#52636b}@media print{button{display:none}}</style><h1>رسید تراکنش</h1><table>' +
    rows.map(row => '<tr><td>' + escHtml(row[0]) + '</td><td>' + escHtml(String(row[1])) + '</td></tr>').join('') +
    '</table><p class="foot">Travel Office Pro | GEO</p><script>window.onload=()=>window.print()<\\/script></html>');
  printWindow.document.close();
}

function exportFinanceExcel() {
  if (typeof XLSX === 'undefined') { toast('کتابخانه Excel بارگذاری نشده است', 'error'); return; }
  const records = getFinanceTransactions();
  const rows = records.map(t => [
    t.date || '', t.time || '', (TXN_TYPE_MAP[t.type] || {}).label || t.type,
    num(t.amount), normalizeCurrency(t.currency), t.customerId || '',
    t.account || 'cash', t.toAccount || '', t.paymentMethod || '', t.dueDate || '', t.description || ''
  ]);
  const worksheet = XLSX.utils.aoa_to_sheet([['تاریخ', 'ساعت', 'نوع', 'مبلغ', 'ارز', 'شناسه مشتری', 'حساب', 'حساب مقصد', 'روش پرداخت', 'سررسید', 'توضیحات'], ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'تراکنش‌ها');
  XLSX.writeFile(workbook, 'geo-transactions-' + todayISO() + '.xlsx');
}

// ─── App State ───────────────────────────────────────────────
const AppState = {
  customers: [],
  transactions: [],
  users: [],
  currentUser: null,
  currentPage: 1,
  perPage: 25,
  searchTerm: '',
  statusFilter: 'all',
  sortField: 'updatedAt',
  sortDir: 'desc',
  adminClicks: 0,
  charts: {},
  calc: '0',
  // Firebase runtime
  fbReady: false,
  fbUser: null,
  unsubCustomers: null,
  unsubTransactions: null,
  unsubUsers: null
};

const BOOTSTRAP_ADMIN_UIDS = new Set([
  'Ac42h5lFYiQimrlPGcw9knSjoRx2',
  'w8RYmq2E6edLbh44zBeRGaEYl5o1'
]);
const VALID_USER_ROLES = new Set(['admin', 'staff']);
let openChoicesId = null;

function isAuthorizedProfile(uid, role) {
  return VALID_USER_ROLES.has(role) &&
    (!BOOTSTRAP_ADMIN_UIDS.has(uid) || role === 'admin');
}

function isAdminUser() {
  return !!AppState.currentUser && AppState.currentUser.role === 'admin';
}

function applyRoleUI() {
  const admin = isAdminUser();
  document.querySelectorAll('[data-admin-only]').forEach(el => {
    el.hidden = !admin;
  });
  [
    '#table-body .btn-action.delete',
    '#transaction-list-body .btn-action.delete',
    '#admin-users-body .btn-action.delete'
  ].forEach(selector => {
    document.querySelectorAll(selector).forEach(button => {
      button.hidden = !admin;
    });
  });
}

// ─── Utilities ───────────────────────────────────────────────
const $  = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

function uid(prefix) {
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function safe(v) {
  return (v === undefined || v === null) ? '' : String(v);
}

function escHtml(v) {
  return safe(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function fmtNum(v) {
  return num(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtMoney(v, currency) {
  return fmtNum(v) + ' ' + (currency || '$');
}

// Convert Firestore Timestamp / Date / string → JS Date
function toJSDate(d) {
  if (!d) return null;
  try {
    if (d && typeof d.toDate === 'function') return d.toDate();
    if (d && typeof d === 'object' && typeof d.seconds === 'number') return new Date(d.seconds * 1000);
    if (d instanceof Date) return isNaN(d) ? null : d;
    const dt = new Date(d);
    return isNaN(dt) ? null : dt;
  } catch (e) { return null; }
}

// Afghan Dari names for the twelve Jalali calendar months.
const AFGHAN_JALALI_MONTHS = [
  'حمل', 'ثور', 'جوزا', 'سرطان', 'اسد', 'سنبله',
  'میزان', 'عقرب', 'قوس', 'جدی', 'دلو', 'حوت'
];

function toAsciiDigits(value) {
  return String(value).replace(/[۰-۹٠-٩]/g, ch => {
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    const ar = '٠١٢٣٤٥٦٧٨٩';
    const i = fa.indexOf(ch);
    return String(i >= 0 ? i : ar.indexOf(ch));
  });
}

function afghanJalaliParts(date) {
  const dt = toJSDate(date);
  if (!dt) return null;
  const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(dt);
  const get = type => (parts.find(part => part.type === type) || {}).value || '';
  const monthNumber = Number(toAsciiDigits(get('month')));
  return {
    year: get('year'),
    day: get('day'),
    month: AFGHAN_JALALI_MONTHS[monthNumber - 1] || get('month'),
    weekday: new Intl.DateTimeFormat('fa-IR', { weekday: 'long' }).format(dt)
  };
}

function fmtDate(d) {
  if (!d) return '—';
  try {
    const parts = afghanJalaliParts(d);
    if (!parts) return safe(d);
    return parts.day + ' ' + parts.month + ' ' + parts.year;
  } catch (e) { return safe(d); }
}

function fmtTime(d) {
  if (!d) return '—';
  try {
    const dt = toJSDate(d);
    if (!dt) return '—';
    return new Intl.DateTimeFormat('fa-IR', {
      hour: '2-digit', minute: '2-digit', hour12: false
    }).format(dt);
  } catch (e) { return '—'; }
}

function toDateInput(d) {
  const dt = toJSDate(d);
  if (!dt) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function nowISO() {
  return new Date().toISOString();
}

// ─── Toast ───────────────────────────────────────────────────
function toast(msg, type, ms) {
  type = type || 'info';
  ms = ms || 3500;
  const wrap = $('toast-container');
  if (!wrap) { console.log('[' + type + ']', msg); return; }
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  // استفاده از ایموجی به جای فونت آوسام
  const iconMap = { success: '✅', error: '❌', info: 'ℹ️' };
  el.innerHTML = '<span style="font-size:1.2rem;margin-left:5px;">' + (iconMap[type] || '') + '</span><span>' + escHtml(msg) + '</span>';
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-20px)';
    el.style.transition = '0.3s';
    setTimeout(() => el.remove(), 350);
  }, ms);
}

// ─── Confirm Dialog ──────────────────────────────────────────
function confirmAction(title, message, onYes, yesText, yesColor) {
  const titleEl = $('confirm-title');
  const msgEl = $('confirm-message');
  const yesBtn = $('confirm-yes-btn');
  if (!titleEl || !msgEl || !yesBtn) {
    if (window.confirm(title + '\n\n' + message)) {
      try { onYes(); } catch (e) { console.error(e); }
    }
    return;
  }
  titleEl.textContent = title;
  msgEl.textContent = message;
  yesBtn.textContent = yesText || 'تأیید';
  yesBtn.className = 'btn-primary ' + (yesColor || 'red');
  const fresh = yesBtn.cloneNode(true);
  yesBtn.parentNode.replaceChild(fresh, yesBtn);
  fresh.addEventListener('click', () => {
    closeModal('confirm-modal');
    try {
      const result = onYes();
      if (result && typeof result.catch === 'function') {
        result.catch(e => {
          console.error(e);
          toast('خطا: ' + (e.message || 'نامعلوم'), 'error');
        });
      }
    } catch (e) {
      console.error(e);
      toast('خطا: ' + (e.message || 'نامعلوم'), 'error');
    }
  });
  openModal('confirm-modal');
}

// ─── Modal Helpers ───────────────────────────────────────────
const choicesInstances = {}; // ذخیره نمونه‌های Choices

function initSelects() {
  if (typeof Choices === 'undefined') return;
  const selects = document.querySelectorAll('select');
  selects.forEach(select => {
    if (select.dataset.choicesInitialized) return;
    if (select.id === 'txn-filter-currency') {
      const current = select.value || 'all';
      select.innerHTML = '<option value="all">همه ارزها</option>' +
        availableCurrencies().map(currency => '<option value="' + escHtml(normalizeCurrency(currency)) + '">' +
          escHtml(normalizeCurrency(currency)) + '</option>').join('');
      select.value = current;
    }
    select.dataset.choicesInitialized = 'true';

    const choices = new Choices(select, {
      searchEnabled: false,
      itemSelectText: '',
      shouldSort: false,
      allowHTML: false,
      closeDropdownOnSelect: true,
      position: 'bottom'
    });

    if (select.id) {
      choicesInstances[select.id] = choices;
      select.addEventListener('showDropdown', () => {
        Object.entries(choicesInstances).forEach(([id, instance]) => {
          if (id !== select.id && instance && typeof instance.hideDropdown === 'function') instance.hideDropdown();
        });
        openChoicesId = select.id;
      });
      select.addEventListener('hideDropdown', () => {
        if (openChoicesId === select.id) openChoicesId = null;
      });
      select.addEventListener('change', () => closeSelectDropdowns());
    }
  });
}

function closeSelectDropdowns(exceptId) {
  Object.entries(choicesInstances).forEach(([id, instance]) => {
    if (id !== exceptId && instance && typeof instance.hideDropdown === 'function') instance.hideDropdown();
  });
  if (!exceptId) openChoicesId = null;
}

function openModal(id) {
  const el = $(id);
  if (el) {
    el.classList.add('active');
    // کمی تاخیر تا مودال باز شود و سپس منوهای داخل آن کیشو شوند
    setTimeout(initSelects, 50); 
  }
}

function closeModal(id) {
  const el = $(id);
  if (el) el.classList.remove('active');
}

// ─── Theme ───────────────────────────────────────────────────
function applyTheme(theme) {
  const t = (theme === 'dark') ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(K.theme, t); } catch (e) {}
  const icon = $('theme-icon');
  if (icon) {
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.innerHTML = t === 'dark'
      ? '<path d="M12 2a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0V3a1 1 0 0 1 1-1Zm0 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm8-7a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1ZM2 11a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2H3a1 1 0 0 1-1-1Zm15.66-5.24a1 1 0 0 1 0-1.42l.7-.7a1 1 0 1 1 1.42 1.42l-.7.7a1 1 0 0 1-1.42 0ZM4.22 18.78a1 1 0 0 1 0-1.42l.7-.7a1 1 0 0 1 1.42 1.42l-.7.7a1 1 0 0 1-1.42 0Zm13.44 0a1 1 0 0 1 1.42 0l.7.7a1 1 0 1 1-1.42 1.42l-.7-.7a1 1 0 0 1 0-1.42ZM4.22 4.22a1 1 0 0 1 1.42 0l.7.7a1 1 0 1 1-1.42 1.42l-.7-.7a1 1 0 0 1 0-1.42ZM12 20a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1Z"/>'
      : '<path d="M21.64 13A9 9 0 0 1 11 2.36 9 9 0 1 0 21.64 13Z"/>';
    icon.setAttribute('aria-hidden', 'true');
  }
  const themeButton = $('theme-toggle-btn');
  if (themeButton) {
    const label = t === 'dark' ? 'فعال‌کردن تم روشن' : 'فعال‌کردن تم تاریک';
    themeButton.title = label;
    themeButton.setAttribute('aria-label', label);
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  const colors = { red: '#7b1d2b', green: '#176b48', blue: '#245b9e', teal: '#0f766e' };
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0a0a0a' : colors[document.documentElement.dataset.palette] || colors.red);
  try { if (typeof refreshAllCharts === 'function') refreshAllCharts(); } catch (e) {}
}

function applyPalette(palette) {
  const allowed = ['red', 'green', 'blue', 'teal'];
  const selected = palette === 'purple' ? 'teal' : (allowed.includes(palette) ? palette : 'red');
  document.documentElement.setAttribute('data-palette', selected);
  try { localStorage.setItem(K.palette, selected); } catch (e) {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && (document.documentElement.getAttribute('data-theme') || 'light') === 'light') {
    const colors = { red: '#7b1d2b', green: '#176b48', blue: '#245b9e', teal: '#0f766e' };
    meta.setAttribute('content', colors[selected]);
  }
  document.querySelectorAll('[data-palette-choice]').forEach(button => {
    const active = button.dataset.paletteChoice === selected;
    button.setAttribute('aria-pressed', String(active));
  });
  const menu = $('theme-palette-menu');
  const trigger = $('theme-palette-btn');
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute('aria-expanded', 'false');
  try { if (typeof refreshAllCharts === 'function') refreshAllCharts(); } catch (e) {}
}

function togglePaletteMenu(forceOpen) {
  const menu = $('theme-palette-menu');
  const trigger = $('theme-palette-btn');
  if (!menu || !trigger) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : menu.hidden;
  if (open) {
    toggleMoreMenu(false);
    closeSelectDropdowns();
  }
  menu.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

function initTheme() {
  let stored = null;
  let storedPalette = null;
  try { stored = localStorage.getItem(K.theme); } catch (e) {}
  try { storedPalette = localStorage.getItem(K.palette); } catch (e) {}
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(stored || (prefersDark ? 'dark' : 'light'));
  applyPalette(storedPalette || 'red');
}

// ─── Firebase Detection & Helpers ────────────────────────────
function geoFbAvailable() {
  return !!(window.GEO_FIREBASE && window.GEO_FIREBASE.ready && window.GEO_FIREBASE.auth && window.GEO_FIREBASE.db);
}

function geoFbAuth() {
  if (!geoFbAvailable()) throw new Error('Firebase Auth آماده نیست');
  return window.GEO_FIREBASE.auth;
}

function geoFbDb() {
  if (!geoFbAvailable()) throw new Error('Firestore آماده نیست');
  return window.GEO_FIREBASE.db;
}

// ─── Firestore CRUD Helpers ──────────────────────────────────
async function fbSaveCustomer(customer) {
  const db = geoFbDb();
  const data = Object.assign({}, customer, { updatedAt: nowISO() });
  if (!data.status) data.status = 'unknown';
  delete data._temp;
  await db.collection('customers').doc(customer.id).set(data, { merge: true });
}

async function fbDeleteCustomer(id) {
  const db = geoFbDb();
  await db.collection('customers').doc(id).delete();
}

async function fbSaveTransaction(txn) {
  const db = geoFbDb();
  const data = Object.assign({}, txn, { updatedAt: nowISO() });
  const txnRef = db.collection('transactions').doc(txn.id);
  const customerIds = Array.from(new Set([txn.customerId, null].filter(Boolean)));
  await db.runTransaction(async transaction => {
    const oldSnap = await transaction.get(txnRef);
    const oldTxn = oldSnap.exists ? oldSnap.data() : null;
    const ids = Array.from(new Set(customerIds.concat(oldTxn && oldTxn.customerId ? [oldTxn.customerId] : [])));
    const customerSnaps = new Map();
    for (const customerId of ids) {
      customerSnaps.set(customerId, await transaction.get(db.collection('customers').doc(customerId)));
    }

    const contributions = new Map();
    const addContribution = (record, direction) => {
      if (!record || !record.customerId) return;
      const impact = typeof record.customerImpact === 'number'
        ? record.customerImpact
        : customerImpactForTransaction(record.type, record.amount);
      if (!impact) return;
      const current = contributions.get(record.customerId) || [];
      current.push({ amount: impact * direction, currency: normalizeCurrency(record.currency) });
      contributions.set(record.customerId, current);
    };
    addContribution(oldTxn, -1);
    addContribution(data, 1);

    contributions.forEach((entries, customerId) => {
      const snapshot = customerSnaps.get(customerId);
      if (!snapshot || !snapshot.exists) return;
      const customer = snapshot.data() || {};
      const customerCurrency = normalizeCurrency(customer.currency || 'USD');
      const delta = entries.reduce((sum, entry) =>
        sum + (entry.currency === customerCurrency ? entry.amount : 0), 0);
      if (!delta) return;
      transaction.set(db.collection('customers').doc(customerId), {
        paid: num(customer.paid) + delta,
        updatedAt: nowISO()
      }, { merge: true });
    });
    transaction.set(txnRef, data, { merge: true });
  });
}

async function fbDeleteTransaction(id) {
  const db = geoFbDb();
  const txnRef = db.collection('transactions').doc(id);
  await db.runTransaction(async transaction => {
    const txnSnap = await transaction.get(txnRef);
    if (!txnSnap.exists) return;
    const txn = txnSnap.data() || {};
    let customerSnap = null;
    let customerRef = null;
    if (txn.customerId) {
      customerRef = db.collection('customers').doc(txn.customerId);
      customerSnap = await transaction.get(customerRef);
    }
    if (customerSnap && customerSnap.exists) {
      const customer = customerSnap.data() || {};
      const impact = typeof txn.customerImpact === 'number'
        ? txn.customerImpact
        : customerImpactForTransaction(txn.type, txn.amount);
      if (impact && normalizeCurrency(txn.currency) === normalizeCurrency(customer.currency || 'USD')) {
        transaction.set(customerRef, {
          paid: num(customer.paid) - impact,
          updatedAt: nowISO()
        }, { merge: true });
      }
    }
    transaction.delete(txnRef);
  });
}

// Legacy no-ops (kept for backwards compatibility with Part 2/3)
function saveCustomers()    { /* superseded by fbSaveCustomer */ }
function saveTransactions() { /* superseded by fbSaveTransaction */ }
function saveUsers()        { /* superseded by direct Firestore writes */ }

// ─── Firestore Real-time Listeners ───────────────────────────
function startFirestoreListeners() {
  if (!geoFbAvailable() || !AppState.fbUser || !AppState.currentUser ||
      !isAuthorizedProfile(AppState.fbUser.uid, AppState.currentUser.role)) return;
  stopFirestoreListeners();
  const db = geoFbDb();

  AppState.unsubCustomers = db.collection('customers').onSnapshot(
    snapshot => {
      const list = [];
      snapshot.forEach(doc => {
        const data = doc.data() || {};
        data.id = doc.id;
        if (!data.status) data.status = 'unknown';
        list.push(data);
      });
      AppState.customers = list;
      try { if (typeof renderCustomerTable === 'function') renderCustomerTable(); } catch (e) {}
      try { if (typeof refreshDashboard === 'function') refreshDashboard(); } catch (e) {}
      try { if (typeof refreshFinance === 'function') refreshFinance(); } catch (e) {}
      try { if (typeof refreshReports === 'function') refreshReports(); } catch (e) {}
      try { if (typeof refreshFollowup === 'function') refreshFollowup(); } catch (e) {}
    },
    err => {
      console.error('[GEO] customers listener error:', err);
      toast('خطا در دریافت مشتریان: ' + (err.message || ''), 'error', 5000);
    }
  );

  AppState.unsubTransactions = db.collection('transactions').onSnapshot(
    snapshot => {
      const list = [];
      snapshot.forEach(doc => {
        const data = doc.data() || {};
        data.id = doc.id;
        list.push(data);
      });
      AppState.transactions = list;
      try { if (typeof refreshFinance === 'function') refreshFinance(); } catch (e) {}
      try { if (typeof refreshDashboard === 'function') refreshDashboard(); } catch (e) {}
      try { if (typeof refreshReports === 'function') refreshReports(); } catch (e) {}
    },
    err => {
      console.error('[GEO] transactions listener error:', err);
    }
  );

  if (isAdminUser()) {
    AppState.unsubUsers = db.collection('users').onSnapshot(
      snapshot => {
        const list = [];
        snapshot.forEach(doc => {
          const data = doc.data() || {};
          data.uid = doc.id;
          list.push(data);
        });
        AppState.users = list;
        try { if (typeof renderAdminUsers === 'function') renderAdminUsers(); } catch (e) {}
      },
      err => {
        console.warn('[GEO] users listener error:', err);
      }
    );
  }
}

function stopFirestoreListeners() {
  if (AppState.unsubCustomers)    { try { AppState.unsubCustomers(); } catch (e) {} AppState.unsubCustomers = null; }
  if (AppState.unsubTransactions) { try { AppState.unsubTransactions(); } catch (e) {} AppState.unsubTransactions = null; }
  if (AppState.unsubUsers)        { try { AppState.unsubUsers(); } catch (e) {} AppState.unsubUsers = null; }
}

// ─── One-time Migration from Legacy localStorage ─────────────
async function migrateLocalDataIfNeeded() {
  let alreadyMigrated = false;
  try { alreadyMigrated = localStorage.getItem(K.migrated) === '1'; } catch (e) {}
  if (alreadyMigrated) return;
  if (!geoFbAvailable() || !AppState.fbUser) return;

  try {
    const db = geoFbDb();
    const custSnap = await db.collection('customers').limit(1).get();
    const txnSnap = await db.collection('transactions').limit(1).get();
    if (!custSnap.empty || !txnSnap.empty) {
      try { localStorage.setItem(K.migrated, '1'); } catch (e) {}
      console.log('[GEO] Firestore already has data — migration skipped');
      return;
    }

    let legacyCustomers = [];
    let legacyTransactions = [];
    try { legacyCustomers = JSON.parse(localStorage.getItem(K.legacyCustomers) || '[]'); } catch (e) {}
    try { legacyTransactions = JSON.parse(localStorage.getItem(K.legacyTransactions) || '[]'); } catch (e) {}
    if (!Array.isArray(legacyCustomers)) legacyCustomers = [];
    if (!Array.isArray(legacyTransactions)) legacyTransactions = [];

    if (legacyCustomers.length === 0 && legacyTransactions.length === 0) {
      try { localStorage.setItem(K.migrated, '1'); } catch (e) {}
      return;
    }

    console.log('[GEO] Migrating', legacyCustomers.length, 'customers,', legacyTransactions.length, 'transactions');

    const batch = db.batch();
    legacyCustomers.forEach(c => {
      if (!c || !c.id) return;
      batch.set(db.collection('customers').doc(c.id), c);
    });
    legacyTransactions.forEach(t => {
      if (!t || !t.id) return;
      batch.set(db.collection('transactions').doc(t.id), t);
    });
    await batch.commit();

    try {
      localStorage.setItem(K.migrated, '1');
      localStorage.removeItem(K.legacyCustomers);
      localStorage.removeItem(K.legacyTransactions);
      localStorage.removeItem(K.legacyUsers);
      localStorage.removeItem(K.legacySession);
    } catch (e) {}
    console.log('✅ [GEO] Migration complete');
    toast('داده‌های قبلی به ابر منتقل شدند ✓', 'success', 5000);
  } catch (e) {
    console.error('[GEO] Migration error:', e);
  }
}

// ─── Auth UI ─────────────────────────────────────────────────
function showLoadingError(msg) {
  const loading = $('loading-screen');
  if (!loading) return;
  const p = loading.querySelector('p');
  if (p) {
    p.innerHTML = msg;
    p.style.color = '#dc2626';
    p.style.fontWeight = '800';
  }
}

function showLogin() {
  const loading = $('loading-screen');
  const login = $('login-screen');
  const app = $('app-container');
  if (loading) loading.style.display = 'none';
  if (app) app.style.display = 'none';
  if (login) login.style.display = 'flex';
}

async function rejectUserSession(message) {
  stopFirestoreListeners();
  AppState.fbUser = null;
  AppState.currentUser = null;
  AppState.customers = [];
  AppState.transactions = [];
  AppState.users = [];
  applyRoleUI();

  try {
    await geoFbAuth().signOut();
  } catch (e) {
    console.error('[GEO] unauthorized session sign-out error:', e);
  }

  showLogin();
  const error = $('login-error');
  if (error) error.textContent = message;
}

function showApp() {
  const loading = $('loading-screen');
  const login = $('login-screen');
  const app = $('app-container');
  if (loading) loading.style.display = 'none';
  if (login) login.style.display = 'none';
  if (app) app.style.display = 'flex';

  const nameEl = $('current-user-name');
  if (nameEl) nameEl.textContent = AppState.currentUser
    ? (AppState.currentUser.name || AppState.currentUser.email || 'کاربر')
    : 'کاربر';

  applyRoleUI();
  requestAnimationFrame(updateNavSpotlight);
  try { if (typeof updateDateBadge === 'function') updateDateBadge(); } catch (e) {}
  try { if (typeof refreshAll === 'function') refreshAll(); } catch (e) {}
}

function initAuth() {
  if (!geoFbAvailable()) {
    console.error('[GEO] Firebase unavailable for auth');
    showLoadingError('⚠️ Firebase در دسترس نیست. اینترنت را چک کنید.');
    return;
  }

  const auth = geoFbAuth();

  auth.onAuthStateChanged(async (fbUser) => {
    try {
      if (fbUser) {
        AppState.fbUser = fbUser;
        stopFirestoreListeners();
        AppState.currentUser = null;
        AppState.customers = [];
        AppState.transactions = [];
        AppState.users = [];

        let userDoc;
        try {
          userDoc = await geoFbDb().collection('users').doc(fbUser.uid).get();
        } catch (e) {
          console.error('[GEO] profile load error:', e);
          await rejectUserSession('بررسی دسترسی این حساب ممکن نشد. دوباره تلاش کنید یا با مدیر تماس بگیرید.');
          return;
        }

        if (!userDoc.exists) {
          await rejectUserSession('این حساب در سامانه مجاز نشده است. با مدیر سامانه تماس بگیرید.');
          return;
        }

        const profile = userDoc.data() || {};
        if (!isAuthorizedProfile(fbUser.uid, profile.role)) {
          await rejectUserSession('نقش این حساب معتبر یا مجاز نیست.');
          return;
        }

        AppState.currentUser = Object.assign({ uid: fbUser.uid }, profile);
        try {
          await migrateLocalDataIfNeeded();
        } catch (e) {
          console.error('[GEO] migration error:', e);
        }

        startFirestoreListeners();
        showApp();
      } else {
        AppState.fbUser = null;
        AppState.currentUser = null;
        stopFirestoreListeners();
        AppState.customers = [];
        AppState.transactions = [];
        AppState.users = [];
        applyRoleUI();
        showLogin();
      }
    } catch (e) {
      console.error('[GEO] auth state handler error:', e);
      showLoadingError('⚠️ خطا در راه‌اندازی جلسه کاربر');
    }
  });
}

async function onLoginSubmit(e) {
  if (e) e.preventDefault();
  const emailEl = $('login-email');
  const passEl  = $('login-password');
  const errEl   = $('login-error');
  const btn     = $('login-btn');
  if (!emailEl || !passEl) return;

  const email = emailEl.value.trim().toLowerCase();
  const pass  = passEl.value;
  if (errEl) errEl.textContent = '';

  if (!email || !pass) {
    if (errEl) errEl.textContent = 'لطفاً ایمیل و رمز عبور را وارد کنید';
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i><span>در حال ورود...</span>';
  }

  try {
    if (!geoFbAvailable()) throw new Error('Firebase در دسترس نیست');
    await geoFbAuth().signInWithEmailAndPassword(email, pass);
    // onAuthStateChanged handles the rest
  } catch (err) {
    console.error('[GEO] login error:', err && err.code, err && err.message);
    let msg = 'خطا در ورود به سیستم';
    const code = err && err.code;
    if (code === 'auth/user-not-found')            msg = 'کاربری با این ایمیل یافت نشد';
    else if (code === 'auth/wrong-password')       msg = 'رمز عبور اشتباه است';
    else if (code === 'auth/invalid-email')        msg = 'ایمیل نامعتبر است';
    else if (code === 'auth/invalid-credential' ||
             code === 'auth/invalid-login-credentials') msg = 'ایمیل یا رمز عبور اشتباه است';
    else if (code === 'auth/too-many-requests')    msg = 'تلاش‌های زیاد. بعداً امتحان کنید';
    else if (code === 'auth/network-request-failed') msg = 'خطای شبکه — اینترنت را بررسی کنید';
    else if (code === 'auth/user-disabled')        msg = 'این حساب غیرفعال شده است';
    else if (err && err.message)                    msg = err.message;

    if (errEl) errEl.textContent = msg;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>ورود به سیستم</span><i class="fas fa-arrow-left"></i>';
    }
  }
}

function onLogout() {
  confirmAction('خروج', 'آیا می‌خواهید از حساب کاربری خود خارج شوید؟', async () => {
    try {
      stopFirestoreListeners();
      if (geoFbAvailable()) await geoFbAuth().signOut();
    } catch (e) {
      console.error('[GEO] logout error:', e);
    }
    AppState.fbUser = null;
    AppState.currentUser = null;
    AppState.customers = [];
    AppState.transactions = [];
    AppState.users = [];
    showLogin();
    toast('خارج شدید', 'info');
  }, 'خروج', 'red');
}

function togglePassword() {
  const pw = $('login-password');
  const iconWrap = $('pw-icon'); // این همان SVG است
  if (!pw) return;
  
  if (pw.type === 'password') {
    pw.type = 'text';
    // تغییر SVG به حالت چشم باز (اگر خواستی میتونی SVG رو اینجا عوض کنی)
    // فعلا فقط نوع اینپوت رو عوض میکنیم
  } else {
    pw.type = 'password';
  }
}

// ─── Window bindings (Part 1) ────────────────────────────────
Object.assign(window, {
  openModal, closeModal, confirmAction, toast,
  toggleTheme, togglePassword,
  onLoginSubmit, onLogout,
  geoFbAvailable, fbSaveCustomer, fbDeleteCustomer,
  fbSaveTransaction, fbDeleteTransaction,
  normalizeCustomerStatus
});

console.log('%c✅ GEO app.js — Part 1/3 loaded (Firebase Core)', 'color:#2b5a45;font-weight:bold;font-size:13px;');
/* ═══════════════════════════════════════════════════════════════
   GEO | app.js — Part 2/3
   Navigation · Customer Table · Edit Modal · View · Delete
   All CRUD writes go to Firestore (listener from Part 1 syncs back)
   ═══════════════════════════════════════════════════════════════ */

// ─── Tab Titles & Navigation ─────────────────────────────────
const TAB_TITLES = {
  home: 'خانه',
  customers: 'مشتریان',
  finance: 'امور مالی',
  reports: 'گزارش‌ها',
  followup: 'پیگیری‌ها',
  whatsapp: 'ارتباط واتساپ',
  tools: 'ابزارها',
  more: 'بیشتر'
};

function switchTab(tab) {
  if (!TAB_TITLES[tab]) return;

  toggleMoreMenu(false);
  $$('.main-content').forEach(v => v.classList.remove('active'));
  const target = $('view-' + tab);
  if (target) target.classList.add('active');

  const titleEl = $('page-title');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab];

  $$('.nav-item').forEach(n => n.classList.remove('active'));
  const navEl = $('nav-' + tab) || (['finance', 'reports', 'followup', 'whatsapp', 'more'].includes(tab) ? $('nav-more') : null);
  if (navEl) navEl.classList.add('active');
  updateNavSpotlight();

  setTimeout(() => {
    try {
      if (tab === 'home'     && typeof refreshDashboard === 'function') refreshDashboard();
      if (tab === 'finance'  && typeof refreshFinance   === 'function') refreshFinance();
      if (tab === 'reports'  && typeof refreshReports   === 'function') refreshReports();
      if (tab === 'followup' && typeof refreshFollowup  === 'function') refreshFollowup();
      if (tab === 'customers'&& typeof renderCustomerTable === 'function') renderCustomerTable();
    } catch (e) { console.error('tab refresh error:', e); }
  }, 30);

  if (target) target.scrollTop = 0;
}

function updateNavSpotlight() {
  const nav = document.querySelector('.bottom-nav');
  const spotlight = $('nav-spotlight');
  const active = nav && nav.querySelector('.nav-item.active');
  if (!nav || !spotlight || !active) return;
  const navRect = nav.getBoundingClientRect();
  const itemRect = active.getBoundingClientRect();
  const offset = itemRect.left + itemRect.width / 2 - navRect.left - spotlight.offsetWidth / 2;
  spotlight.style.transform = 'translateX(' + Math.max(0, offset) + 'px)';
}

function toggleMoreMenu(forceOpen) {
  const menu = $('more-nav-menu');
  const trigger = $('nav-more');
  if (!menu || !trigger) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : menu.hidden;
  if (open) {
    togglePaletteMenu(false);
    closeSelectDropdowns();
  }
  menu.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
}

function updateDateBadge() {
  const el = $('page-date');
  if (!el) return;
  try {
    const parts = afghanJalaliParts(new Date());
    el.textContent = parts.weekday + '، ' + parts.day + ' ' + parts.month + ' ' + parts.year;
  } catch (e) { el.textContent = new Date().toLocaleDateString('fa-AF'); }
}

// ─── Customer Data Helpers ───────────────────────────────────
function getCustomerById(id) {
  return AppState.customers.find(c => c.id === id) || null;
}

function getFilteredCustomers() {
  let list = AppState.customers.slice();

  if (AppState.statusFilter && AppState.statusFilter !== 'all') {
    list = list.filter(c => c.status === AppState.statusFilter);
  }

  const q = AppState.searchTerm.trim().toLowerCase();
  if (q) {
    list = list.filter(c => {
      const hay = [
        c.name, c.lastName, c.father, c.mother, c.latinName,
        c.passport, c.tazkira, c.codeAdab,
        c.phone, c.phone2, c.email, c.address,
        c.country, c.university, c.major,
        c.contractNo, c.billNo, c.assignedEmployee,
        c.notes, c.folderName
      ].map(safe).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  const field = AppState.sortField;
  const dir = AppState.sortDir === 'asc' ? 1 : -1;
  list.sort((a, b) => {
    const av = a[field], bv = b[field];
    if (field === 'total' || field === 'paid' || field === 'duration') {
      return (num(av) - num(bv)) * dir;
    }
    if (field === 'updatedAt' || field === 'createdAt' || field === 'lastStatusUpdate' || field === 'startDate') {
      const at = toJSDate(av);
      const bt = toJSDate(bv);
      return ((at ? at.getTime() : 0) - (bt ? bt.getTime() : 0)) * dir;
    }
    return safe(av).localeCompare(safe(bv), 'fa') * dir;
  });

  return list;
}

// ─── Customer Row Renderer ───────────────────────────────────
function customerRow(c) {
  const st = STATUS_MAP[c.status] || { label: c.status || '—', cls: 'b-unknown' };
  const total = num(c.total);
  const paid = num(c.paid);
  const remaining = Math.max(0, total - paid);

  let endDate = '';
  if (c.startDate && c.duration) {
    const start = toJSDate(c.startDate);
    if (start) {
      const end = new Date(start);
      end.setDate(end.getDate() + num(c.duration));
      endDate = toDateInput(end);
    }
  }
  const durEnd = safe(c.duration) + (endDate ? ' / ' + fmtDate(endDate) : '');

  return '<tr>' +
    '<td>' + escHtml(c.name) + '</td>' +
    '<td>' + escHtml(c.lastName) + '</td>' +
    '<td>' + escHtml(c.father) + '</td>' +
    '<td>' + escHtml(c.mother) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.latinName) + '</td>' +
    '<td>' + fmtDate(c.dateOfBirth) + '</td>' +
    '<td>' + escHtml(c.age || '—') + '</td>' +
    '<td>' + escHtml(c.province) + '</td>' +
    '<td>' + escHtml(c.maritalStatus) + '</td>' +
    '<td>' + escHtml(c.militaryStatus) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.passport) + '</td>' +
    '<td>' + fmtDate(c.passportIssueDate) + '</td>' +
    '<td>' + fmtDate(c.passportExpiryDate) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.tazkira) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.codeAdab) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.phone) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.phone2) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.email) + '</td>' +
    '<td>' + escHtml(c.address) + '</td>' +
    '<td>' + escHtml(c.country) + '</td>' +
    '<td>' + escHtml(c.university) + '</td>' +
    '<td>' + escHtml(c.major) + '</td>' +
    '<td>' + escHtml(c.degree) + '</td>' +
    '<td>' + escHtml(c.semester) + '</td>' +
    '<td>' + escHtml(c.languageCert) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.contractNo) + '</td>' +
    '<td dir="ltr" style="text-align:right;">' + escHtml(c.billNo) + '</td>' +
    '<td>' + fmtDate(c.startDate) + '</td>' +
    '<td>' + escHtml(durEnd) + '</td>' +
    '<td class="money-pos">' + fmtMoney(total, c.currency) + '</td>' +
    '<td class="money-pos">' + fmtMoney(paid, c.currency) + '</td>' +
    '<td class="' + (remaining > 0 ? 'money-neg' : 'money-pos') + '">' + fmtMoney(remaining, c.currency) + '</td>' +
    '<td>' + escHtml(c.assignedEmployee) + '</td>' +
    '<td><span class="badge ' + st.cls + '">' + escHtml(st.label) + '</span></td>' +
    '<td>' + fmtDate(c.lastStatusUpdate || c.updatedAt) + '</td>' +
    '<td title="' + escHtml(c.notes) + '">' + escHtml((c.notes || '').slice(0, 40)) + '</td>' +
    '<td>' + escHtml(c.folderName) + '</td>' +
    '<td>' + escHtml(c.customField1) + '</td>' +
    '<td>' + escHtml(c.customField2) + '</td>' +
    '<td>' + escHtml(c.customField3) + '</td>' +
    '<td style="position:sticky; left:0; background:var(--bg-card); white-space:nowrap;">' +
      // دکمه مشاهده
      '<button class="btn-action view" onclick="viewCustomer(\'' + escHtml(c.id) + '\')" title="مشاهده"><svg class="svg-icon" viewBox="0 0 576 512"><path d="M288 32c-80.8 0-145.5 36.8-192.6 80.6C48.6 156 17.3 208 2.5 243.7c-3.3 7.9-3.3 16.7 0 24.6C17.3 304 48.6 356 95.4 399.4C142.5 443.2 207.2 480 288 480s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1c3.3-7.9 3.3-16.7 0-24.6c-14.9-35.7-46.2-87.7-93-131.1C433.5 68.8 368.8 32 288 32zM432 256c0 79.5-64.5 144-144 144s-144-64.5-144-144s64.5-144 144-144s144 64.5 144 144zM288 192c0 35.3-28.7 64-64 64c-11.5 0-22.3-3-31.6-8.4c-.2 2.8-.4 5.5-.4 8.4c0 53 43 96 96 96s96-43 96-96s-43-96-96-96c-2.8 0-5.6 .1-8.4 .4c5.3 9.3 8.4 20.1 8.4 31.6z"/></svg></button> ' +
      // دکمه ویرایش
      '<button class="btn-action edit" onclick="openEditModal(\'' + escHtml(c.id) + '\')" title="ویرایش"><svg class="svg-icon" viewBox="0 0 512 512"><path d="M471.6 21.7c-21.9-21.9-57.3-21.9-79.2 0L362.3 51.7l97.9 97.9 30.1-30.1c21.9-21.9 21.9-57.3 0-79.2L471.6 21.7zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L437.7 172.3 339.7 74.3 172.4 241.7zM96 64C43 64 0 107 0 160V416c0 53 43 96 96 96H352c53 0 96-43 96-96V320c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H96c-17.7 0-32-14.3-32-32V160c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32H96z"/></svg></button> ' +
      // دکمه جدید CV (به تابع exportCV متصل است)
      '<button class="btn-action cv" onclick="exportCV(\'' + escHtml(c.id) + '\')" title="دانلود CV"><svg class="svg-icon" viewBox="0 0 448 512"><path d="M224 256A128 128 0 1 0 224 0a128 128 0 1 0 0 256zm-45.7 48C79.8 304 0 383.8 0 482.3C0 498.7 13.3 512 29.7 512H418.3c16.4 0 29.7-13.3 29.7-29.7C448 383.8 368.2 304 269.7 304H178.3z"/></svg></button> ' +
      // دکمه حذف
      '<button class="btn-action delete" onclick="deleteCustomer(\'' + escHtml(c.id) + '\')" title="حذف"><svg class="svg-icon" viewBox="0 0 448 512"><path d="M135.2 17.7L128 32H32C14.3 32 0 46.3 0 64S14.3 96 32 96H416c17.7 0 32-14.3 32-32s-14.3-32-32-32H320l-7.2-14.3C307.4 6.8 296.3 0 284.2 0H163.8c-12.1 0-23.2 6.8-28.6 17.7zM416 128H32L53.2 467c1.6 25.3 22.6 45 47.9 45H346.9c25.3 0 46.3-19.7 47.9-45L416 128z"/></svg></button>' +
    '</td>' +
  '</tr>';
}

// ─── Table Render + Pagination ───────────────────────────────
function renderCustomerTable() {
  const tbody = $('table-body');
  const pgEl  = $('pagination');
  if (!tbody) return;

  const filtered = getFilteredCustomers();
  const total = filtered.length;

  const perPage = AppState.perPage === 'all' ? total : num(AppState.perPage);
  const totalPages = perPage > 0 ? Math.max(1, Math.ceil(total / perPage)) : 1;
  if (AppState.currentPage > totalPages) AppState.currentPage = totalPages;
  if (AppState.currentPage < 1) AppState.currentPage = 1;

  const start = (AppState.currentPage - 1) * perPage;
  const end = AppState.perPage === 'all' ? total : start + perPage;
  const pageItems = filtered.slice(start, end);

  if (pageItems.length === 0) {
    tbody.innerHTML = '<tr><td colspan="41" class="empty-state"><i class="fas fa-inbox" style="font-size:2rem;opacity:0.4;display:block;margin-bottom:10px;"></i>مشتری‌ای یافت نشد</td></tr>';
  } else {
    tbody.innerHTML = pageItems.map(customerRow).join('');
  }

  if (pgEl) {
    if (AppState.perPage === 'all' || totalPages <= 1) {
      pgEl.innerHTML = '<span class="page-info">مجموع: ' + fmtNum(total) + ' مشتری</span>';
    } else {
      pgEl.innerHTML =
        '<button class="page-btn" ' + (AppState.currentPage <= 1 ? 'disabled' : '') + ' onclick="gotoPage(' + (AppState.currentPage - 1) + ')">« قبلی</button>' +
        '<span class="page-info">صفحه ' + fmtNum(AppState.currentPage) + ' از ' + fmtNum(totalPages) + ' — مجموع ' + fmtNum(total) + '</span>' +
        '<button class="page-btn" ' + (AppState.currentPage >= totalPages ? 'disabled' : '') + ' onclick="gotoPage(' + (AppState.currentPage + 1) + ')">بعدی »</button>';
    }
  }
  applyRoleUI();
}

function gotoPage(p) {
  AppState.currentPage = p;
  renderCustomerTable();
}

function onSearch() {
  const s = $('search-input');
  const f = $('status-filter');
  if (s) AppState.searchTerm = s.value;
  if (f) AppState.statusFilter = f.value;
  AppState.currentPage = 1;
  renderCustomerTable();
}

function onPerPageChange() {
  const p = $('perpage-filter');
  if (!p) return;
  AppState.perPage = (p.value === 'all') ? 'all' : (num(p.value) || 25);
  AppState.currentPage = 1;
  renderCustomerTable();
}

function sortBy(field) {
  if (AppState.sortField === field) {
    AppState.sortDir = AppState.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    AppState.sortField = field;
    AppState.sortDir = 'asc';
  }
  renderCustomerTable();
}

function filterFromStat(type) {
  AppState.statusFilter = type;
  AppState.currentPage = 1;
  const f = $('status-filter');
  if (f) f.value = type;
  switchTab('customers');
  setTimeout(renderCustomerTable, 50);
}

// ─── Edit Modal — Reset & Fill ───────────────────────────────
function updateAgeDisplay() {
  const dob = $('e-dateOfBirth');
  const ageEl = $('e-age-display');
  if (!dob || !ageEl) return;
  if (!dob.value) { ageEl.value = ''; return; }
  const birth = new Date(dob.value);
  if (isNaN(birth)) { ageEl.value = ''; return; }
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  ageEl.value = age >= 0 ? String(age) : '';
}

function toggleStatusReason() {
  const st = $('e-status');
  const grp = $('status-reason-group');
  if (!st || !grp) return;
  if (st.value === 'rejected' || st.value === 'canceled') {
    grp.style.display = '';
  } else {
    grp.style.display = 'none';
    const r = $('e-statusReason'); if (r) r.value = '';
  }
}

function openEditModal(customerId) {
  const fieldIds = [
    'edit-id', 'e-name','e-lastName','e-latinName','e-father','e-mother',
    'e-dateOfBirth','e-age-display','e-province','e-maritalStatus','e-militaryStatus',
    'e-passport','e-passportIssueDate','e-passportExpiryDate','e-tazkira','e-codeAdab',
    'e-phone','e-phone2','e-email','e-address',
    'e-country','e-university','e-major','e-degree','e-semester','e-languageCert',
    'e-contractNo','e-billNo','e-startDate','e-duration','e-currency','e-total','e-paid','e-assignedEmployee',
    'e-goal','e-status','e-statusReason','e-lastStatusUpdate','e-notes',
    'e-folderName','e-customField1','e-customField2','e-customField3'
  ];
  fieldIds.forEach(id => { const el = $(id); if (el) el.value = ''; });
  $$('.form-error').forEach(el => el.textContent = '');

  const durEl = $('e-duration');       if (durEl) durEl.value = '60';
  const statusEl = $('e-status');       if (statusEl) statusEl.value = 'processing';
  const currEl = $('e-currency');       if (currEl) currEl.value = '$';
  const startEl = $('e-startDate');     if (startEl) startEl.value = todayISO();
  const lastEl = $('e-lastStatusUpdate'); if (lastEl) lastEl.value = todayISO();

  $$('.form-tab').forEach((t, i) => i === 0 ? t.classList.add('active') : t.classList.remove('active'));
  $$('.tab-pane').forEach((p, i) => i === 0 ? p.classList.add('active') : p.classList.remove('active'));

  toggleStatusReason();

  const titleEl = $('edit-modal-title');

  if (customerId) {
    const c = getCustomerById(customerId);
    if (!c) { toast('مشتری یافت نشد', 'error'); return; }
    fillCustomerForm(c);
    if (titleEl) titleEl.textContent = 'ویرایش: ' + (c.name || '') + ' ' + (c.lastName || '');
  } else {
    if (titleEl) titleEl.textContent = 'ثبت مشتری جدید';
    updateAgeDisplay();
  }

  openModal('edit-modal');
}

function fillCustomerForm(c) {
  // این خط را به این شکل تغییر بده تا با Choices هماهنگ شود
  const set = (id, val) => { 
      const el = $(id); 
      if (el) el.value = safe(val); 
      if (choicesInstances[id]) {
          choicesInstances[id].setChoiceByValue(safe(val));
      }
  };
  
  // بقیه کدهای تابع fillCustomerForm را دقیقاً دست نزن (همان‌هایی که set('e-name'...) هستند)
  set('edit-id', c.id);
  set('e-name', c.name);
  set('e-lastName', c.lastName);
  set('e-latinName', c.latinName);
  set('e-father', c.father);
  set('e-mother', c.mother);
  set('e-dateOfBirth', toDateInput(c.dateOfBirth));
  set('e-province', c.province);
  set('e-maritalStatus', c.maritalStatus);
  set('e-militaryStatus', c.militaryStatus);
  set('e-passport', c.passport);
  set('e-passportIssueDate', toDateInput(c.passportIssueDate));
  set('e-passportExpiryDate', toDateInput(c.passportExpiryDate));
  set('e-tazkira', c.tazkira);
  set('e-codeAdab', c.codeAdab);
  set('e-phone', c.phone);
  set('e-phone2', c.phone2);
  set('e-email', c.email);
  set('e-address', c.address);
  set('e-country', c.country);
  set('e-university', c.university);
  set('e-major', c.major);
  set('e-degree', c.degree);
  set('e-semester', c.semester);
  set('e-languageCert', c.languageCert);
  set('e-contractNo', c.contractNo);
  set('e-billNo', c.billNo);
  set('e-startDate', toDateInput(c.startDate));
  set('e-duration', c.duration);
  set('e-currency', c.currency || '$');
  set('e-total', c.total);
  set('e-paid', c.paid);
  set('e-assignedEmployee', c.assignedEmployee);
  set('e-goal', c.goal);
  set('e-status', c.status || 'processing');
  set('e-statusReason', c.statusReason);
  set('e-lastStatusUpdate', toDateInput(c.lastStatusUpdate));
  set('e-notes', c.notes);
  set('e-folderName', c.folderName);
  set('e-customField1', c.customField1);
  set('e-customField2', c.customField2);
  set('e-customField3', c.customField3);
  updateAgeDisplay();
  toggleStatusReason();
}

// ─── Read Form + Validate ────────────────────────────────────
function readCustomerFromForm() {
  const get = (id) => { const el = $(id); return el ? el.value.trim() : ''; };
  return {
    name: get('e-name'),
    lastName: get('e-lastName'),
    latinName: get('e-latinName'),
    father: get('e-father'),
    mother: get('e-mother'),
    dateOfBirth: get('e-dateOfBirth'),
    age: get('e-age-display'),
    province: get('e-province'),
    maritalStatus: get('e-maritalStatus'),
    militaryStatus: get('e-militaryStatus'),
    passport: get('e-passport'),
    passportIssueDate: get('e-passportIssueDate'),
    passportExpiryDate: get('e-passportExpiryDate'),
    tazkira: get('e-tazkira'),
    codeAdab: get('e-codeAdab'),
    phone: get('e-phone'),
    phone2: get('e-phone2'),
    email: get('e-email'),
    address: get('e-address'),
    country: get('e-country'),
    university: get('e-university'),
    major: get('e-major'),
    degree: get('e-degree'),
    semester: get('e-semester'),
    languageCert: get('e-languageCert'),
    contractNo: get('e-contractNo'),
    billNo: get('e-billNo'),
    startDate: get('e-startDate'),
    duration: num(get('e-duration')) || 60,
    currency: get('e-currency') || '$',
    total: num(get('e-total')),
    paid: num(get('e-paid')),
    assignedEmployee: get('e-assignedEmployee'),
    goal: get('e-goal'),
    status: get('e-status') || 'processing',
    statusReason: get('e-statusReason'),
    lastStatusUpdate: get('e-lastStatusUpdate') || todayISO(),
    notes: get('e-notes'),
    folderName: get('e-folderName'),
    customField1: get('e-customField1'),
    customField2: get('e-customField2'),
    customField3: get('e-customField3')
  };
}

function validateCustomer(c) {
  const errors = {};
  if (!c.name) errors['err-name'] = 'نام الزامی است';
  if (!c.lastName) errors['err-lastName'] = 'تخلص الزامی است';
  if (!c.total || c.total < 0) errors['err-total'] = 'مبلغ کل الزامی است';
  if (c.paid < 0) errors['err-paid'] = 'پرداختی نمی‌تواند منفی باشد';
  if (c.duration < 1) errors['err-duration'] = 'مدت باید حداقل ۱ روز باشد';
  if ((c.status === 'rejected' || c.status === 'canceled') && !c.statusReason) {
    errors['err-statusReason'] = 'دلیل وضعیت الزامی است';
  }
  return errors;
}

// ─── Save Customer (Firestore) ───────────────────────────────
async function saveCustomer() {
  try {
    const data = readCustomerFromForm();
    const errors = validateCustomer(data);

    $$('.form-error').forEach(el => el.textContent = '');

    if (Object.keys(errors).length > 0) {
      Object.entries(errors).forEach(([id, msg]) => {
        const el = $(id);
        if (el) el.textContent = msg;
      });
      toast('لطفاً خطاها را برطرف کنید', 'error');
      return;
    }

    if (!STATUS_MAP[data.status]) {
      data.status = normalizeCustomerStatus(data.status);
    }

    if (!geoFbAvailable()) {
      toast('Firebase در دسترس نیست — اتصال را چک کنید', 'error');
      return;
    }

    const editIdEl = $('edit-id');
    const editId = editIdEl ? editIdEl.value : '';
    const now = nowISO();

    const saveBtn = document.querySelector('#edit-modal .modal-footer .btn-primary:not(.gray)');
    const originalHTML = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> در حال ذخیره...';
    }

    try {
      if (editId) {
        const existing = getCustomerById(editId);
        if (!existing) {
          toast('مشتری یافت نشد', 'error');
          return;
        }
        if (existing.status !== data.status) {
          data.lastStatusUpdate = data.lastStatusUpdate || todayISO();
        }
        const final = Object.assign({}, existing, data, {
          id: editId,
          createdAt: existing.createdAt || now,
          updatedAt: now
        });
        await fbSaveCustomer(final);
        toast('مشتری به‌روزرسانی شد ✓', 'success');
      } else {
        const final = Object.assign({}, data, {
          id: uid('cust'),
          createdAt: now,
          updatedAt: now
        });
        await fbSaveCustomer(final);
        toast('مشتری جدید ثبت شد ✓', 'success');
      }

      closeModal('edit-modal');
      // onSnapshot در Part 1 خودکار AppState.customers را آپدیت می‌کند
    } catch (err) {
      console.error('[GEO] saveCustomer firestore error:', err);
      toast('خطا در ذخیره: ' + (err.message || 'نامعلوم'), 'error', 6000);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = originalHTML;
      }
    }
  } catch (e) {
    console.error('[GEO] saveCustomer outer error:', e);
    toast('خطای نامنتظره: ' + (e.message || 'نامعلوم'), 'error', 6000);
  }
}

// ─── View Customer Modal ─────────────────────────────────────
function viewCustomer(id) {
  const c = getCustomerById(id);
  if (!c) { toast('مشتری یافت نشد', 'error'); return; }

  window.viewingId = id;

  const title = $('view-title');
  if (title) title.textContent = 'جزئیات: ' + (c.name || '') + ' ' + (c.lastName || '');

  const body = $('view-body');
  if (!body) return;

  const st = STATUS_MAP[c.status] || { label: c.status || '—', cls: 'b-unknown' };
  const total = num(c.total);
  const paid = num(c.paid);
  const remaining = Math.max(0, total - paid);
  const txnCount = AppState.transactions.filter(t => t.customerId === id).length;

  const row = (label, val) =>
    '<div class="detail-row"><span>' + escHtml(label) + '</span><span>' + (val || '—') + '</span></div>';

  let endDate = '—';
  if (c.startDate && c.duration) {
    const start = toJSDate(c.startDate);
    if (start) {
      const end = new Date(start);
      end.setDate(end.getDate() + num(c.duration));
      endDate = fmtDate(end);
    }
  }

  body.innerHTML =
    '<div class="detail-section"><h4><i class="fas fa-user"></i> مشخصات شخصی</h4>' +
      row('نام', escHtml(c.name)) +
      row('تخلص', escHtml(c.lastName)) +
      row('نام پدر', escHtml(c.father)) +
      row('نام مادر', escHtml(c.mother)) +
      row('نام لاتین', '<span dir="ltr">' + escHtml(c.latinName) + '</span>') +
      row('تاریخ تولد', fmtDate(c.dateOfBirth)) +
      row('سن', escHtml(c.age)) +
      row('ولایت', escHtml(c.province)) +
      row('تأهل', escHtml(c.maritalStatus)) +
      row('وظیفه', escHtml(c.militaryStatus)) +
    '</div>' +
    '<div class="detail-section"><h4><i class="fas fa-id-card"></i> مدارک و تماس</h4>' +
      row('پاسپورت', '<span dir="ltr">' + escHtml(c.passport) + '</span>') +
      row('صدور', fmtDate(c.passportIssueDate)) +
      row('انقضا', fmtDate(c.passportExpiryDate)) +
      row('تذکره', '<span dir="ltr">' + escHtml(c.tazkira) + '</span>') +
      row('کد ادب', '<span dir="ltr">' + escHtml(c.codeAdab) + '</span>') +
      row('تماس ۱', '<span dir="ltr">' + escHtml(c.phone) + '</span>') +
      row('تماس ۲', '<span dir="ltr">' + escHtml(c.phone2) + '</span>') +
      row('ایمیل', '<span dir="ltr">' + escHtml(c.email) + '</span>') +
      row('آدرس', escHtml(c.address)) +
    '</div>' +
    '<div class="detail-section"><h4><i class="fas fa-graduation-cap"></i> تحصیلی</h4>' +
      row('کشور', escHtml(c.country)) +
      row('دانشگاه', escHtml(c.university)) +
      row('رشته', escHtml(c.major)) +
      row('مقطع', escHtml(c.degree)) +
      row('سمستر', escHtml(c.semester)) +
      row('زبان', escHtml(c.languageCert)) +
    '</div>' +
    '<div class="detail-section"><h4><i class="fas fa-money-bill-wave"></i> مالی و قرارداد</h4>' +
      row('قرارداد', '<span dir="ltr">' + escHtml(c.contractNo) + '</span>') +
      row('نمبر بل', '<span dir="ltr">' + escHtml(c.billNo) + '</span>') +
      row('شروع', fmtDate(c.startDate)) +
      row('مدت', escHtml(c.duration) + ' روز') +
      row('پایان', endDate) +
      row('کل مبلغ', '<span class="money-pos">' + fmtMoney(total, c.currency) + '</span>') +
      row('پرداختی', '<span class="money-pos">' + fmtMoney(paid, c.currency) + '</span>') +
      row('باقی', '<span class="' + (remaining > 0 ? 'money-neg' : 'money-pos') + '">' + fmtMoney(remaining, c.currency) + '</span>') +
      row('تراکنش‌ها', txnCount + ' مورد') +
      row('کارمند', escHtml(c.assignedEmployee)) +
    '</div>' +
    '<div class="detail-section"><h4><i class="fas fa-flag"></i> وضعیت</h4>' +
      row('وضعیت', '<span class="badge ' + st.cls + '">' + escHtml(st.label) + '</span>') +
      row('هدف', escHtml(c.goal)) +
      (c.statusReason ? row('دلیل', escHtml(c.statusReason)) : '') +
      row('آخرین تغییر', fmtDate(c.lastStatusUpdate || c.updatedAt)) +
      row('توضیحات', escHtml(c.notes)) +
      row('پوشه', escHtml(c.folderName)) +
      row('فیلد ۱', escHtml(c.customField1)) +
      row('فیلد ۲', escHtml(c.customField2)) +
      row('فیلد ۳', escHtml(c.customField3)) +
    '</div>';

  openModal('view-modal');
}

function editFromView() {
  const id = window.viewingId;
  if (!id) return;
  closeModal('view-modal');
  setTimeout(() => openEditModal(id), 120);
}

// ─── Delete Customer (Firestore) ─────────────────────────────
function deleteCustomer(id) {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const c = getCustomerById(id);
  if (!c) return;
  confirmAction(
    'حذف مشتری',
    'آیا از حذف "' + (c.name || '') + ' ' + (c.lastName || '') + '" مطمئن هستید؟ این عمل قابل بازگشت نیست.',
    async () => {
      try {
        if (!geoFbAvailable()) {
          toast('Firebase در دسترس نیست', 'error');
          return;
        }
        await fbDeleteCustomer(id);
        toast('مشتری حذف شد ✓', 'success');
        // onSnapshot در Part 1 خودکار جدول را رفرش می‌کند
      } catch (e) {
        console.error('[GEO] deleteCustomer error:', e);
        toast('خطا در حذف: ' + (e.message || 'نامعلوم'), 'error', 6000);
      }
    }
  );
}

// ─── Window Bindings (Part 2) ────────────────────────────────
Object.assign(window, {
  switchTab, updateDateBadge,
  getCustomerById, getFilteredCustomers, customerRow,
  renderCustomerTable, gotoPage, onSearch, onPerPageChange,
  sortBy, filterFromStat,
  updateAgeDisplay, toggleStatusReason,
  openEditModal, fillCustomerForm, readCustomerFromForm,
  validateCustomer, saveCustomer,
  viewCustomer, editFromView, deleteCustomer
});

console.log('%c✅ GEO app.js — Part 2/3 loaded (Customer CRUD + Firestore)', 'color:#2b5a45;font-weight:bold;font-size:13px;');
/* ═══════════════════════════════════════════════════════════════
   GEO | app.js — Part 3/3 (FINAL)
   Dashboard · Finance · Reports · Followup · Tools · Exports
   Admin (Firebase Auth + Firestore) · Backup · Init & Bindings
   ═══════════════════════════════════════════════════════════════ */

// ═══════════════════════════════════════════════════════════════
// SECTION A: CHART HELPERS
// ═══════════════════════════════════════════════════════════════

function getChartColor(varName) {
  try {
    const val = getComputedStyle(document.documentElement)
      .getPropertyValue('--' + varName).trim();
    return val || '#888888';
  } catch (e) { return '#888888'; }
}

function destroyChart(key) {
  if (AppState.charts && AppState.charts[key]) {
    try { AppState.charts[key].destroy(); } catch (e) {}
    delete AppState.charts[key];
  }
}

function makeChart(key, canvasId, config) {
  const canvas = $(canvasId);
  if (!canvas) return;
  destroyChart(key);
  if (typeof Chart === 'undefined') {
    console.warn('[GEO] Chart.js not loaded');
    return;
  }
  try {
    AppState.charts[key] = new Chart(canvas, config);
  } catch (e) {
    console.error('[GEO] Chart "' + key + '" error:', e);
  }
}

function destroyAllCharts() {
  Object.keys(AppState.charts || {}).forEach(destroyChart);
  AppState.charts = {};
}

// ═══════════════════════════════════════════════════════════════
// SECTION B: DASHBOARD
// ═══════════════════════════════════════════════════════════════

function refreshDashboard() {
  const stats = { issued: 0, rejected: 0, canceled: 0, processing: 0, unknown: 0, reapply: 0 };
  AppState.customers.forEach(c => {
    if (stats[c.status] !== undefined) stats[c.status]++;
    else stats.unknown++;
  });

  const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };
  setText('stat-total',    fmtNum(AppState.customers.length));
  setText('stat-issued',   fmtNum(stats.issued));
  setText('stat-rejected', fmtNum(stats.rejected));
  setText('stat-canceled', fmtNum(stats.canceled));
  setText('stat-process',  fmtNum(stats.processing));
  setText('stat-unknown',  fmtNum(stats.unknown));
  setText('stat-reapply',  fmtNum(stats.reapply));

  renderHomeStatusChart();
  renderHomeFinanceChart();
}

function renderHomeStatusChart() {
  const counts = {};
  Object.keys(STATUS_MAP).forEach(k => counts[k] = 0);
  AppState.customers.forEach(c => {
    if (counts[c.status] !== undefined) counts[c.status]++;
    else counts.unknown = (counts.unknown || 0) + 1;
  });

  const palette = {
    issued: '#2b5a45', processing: '#c3a06c', rejected: '#dc2626',
    canceled: '#888888', unknown: '#4a6572', reapply: '#7b1d2b'
  };
  const labels = [], data = [], colors = [];
  Object.keys(STATUS_MAP).forEach(k => {
    if (counts[k] > 0) {
      labels.push(STATUS_MAP[k].label);
      data.push(counts[k]);
      colors.push(palette[k] || '#888888');
    }
  });
  if (data.length === 0) { labels.push('داده‌ای نیست'); data.push(1); colors.push('#dddddd'); }

  makeChart('homeStatus', 'home-status-chart', {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderColor: getChartColor('bg-card'),
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      rtl: true,
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: getChartColor('text-main'),
            font: { family: 'Vazirmatn', size: 11 },
            padding: 8,
            boxWidth: 12
          }
        },
        tooltip: {
          rtl: true,
          bodyFont: { family: 'Vazirmatn' },
          titleFont: { family: 'Vazirmatn' }
        }
      }
    }
  });
}

function renderHomeFinanceChart() {
  const summaries = summarizeTransactionsByCurrency(AppState.transactions);
  const labels = [];
  const data = [];
  Array.from(summaries.entries()).forEach(([currency, totals]) => {
    labels.push(currency + ' دریافت', currency + ' خروجی');
    data.push(totals.received, totals.outflow);
  });

  makeChart('homeFinance', 'home-finance-chart', {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: labels.map((_, index) => index % 2 ? '#dc2626' : getComputedStyle(document.documentElement).getPropertyValue('--maroon').trim()),
        borderRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      rtl: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { color: getChartColor('text-muted'), font: { family: 'Vazirmatn', size: 10 } },
          grid: { color: getChartColor('border-color') }
        },
        x: {
          ticks: { color: getChartColor('text-main'), font: { family: 'Vazirmatn', size: 11 } },
          grid: { display: false }
        }
      }
    }
  });
}

// ═══════════════════════════════════════════════════════════════
// SECTION C: TRANSACTIONS (Firestore-backed, race-condition safe)
// ═══════════════════════════════════════════════════════════════

async function fbGetCustomer(id) {
  if (!id) return null;
  try {
    const snap = await geoFbDb().collection('customers').doc(id).get();
    if (!snap.exists) return null;
    const data = snap.data() || {};
    data.id = snap.id;
    return data;
  } catch (e) {
    console.error('[GEO] fbGetCustomer error:', e);
    return null;
  }
}

function populateCustomerDropdown(selectedId) {
  const sel = $('t-customer');
  if (!sel) return;

  // پاک کردن نمونه قبلی Choices در صورت وجود
  if (choicesInstances['t-customer']) {
      choicesInstances['t-customer'].destroy();
      delete choicesInstances['t-customer'];
      sel.dataset.choicesInitialized = '';
  }

  sel.innerHTML = '<option value="">-- بدون اتصال به مشتری --</option>';
  AppState.customers.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    const label = (safe(c.name) + ' ' + safe(c.lastName)).trim() || '(بدون نام)';
    const phone = c.phone ? ' — ' + c.phone : '';
    opt.textContent = label + phone;
    if (selectedId && c.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  });
  if (selectedId && !AppState.customers.find(c => c.id === selectedId)) {
    sel.value = '';
  }
  setTimeout(initSelects, 50); // منو را مجددا کیشو کن
}

function calculateImpact(type, amount) {
  return customerImpactForTransaction(type, amount);
}

function getStoredImpact(txn) {
  if (typeof txn.customerImpact === 'number') return txn.customerImpact;
  return calculateImpact(txn.type, txn.amount);
}

function openTransactionModal(txnId) {
  try {
    const fieldIds = ['t-id', 't-name', 't-amount', 't-recipient', 't-sender-name',
                      't-recipient2', 't-sender2', 't-description'];
    fieldIds.forEach(id => { const el = $(id); if (el) el.value = ''; });

    const typeEl = $('t-type');     if (typeEl) typeEl.value = 'received';
    const currEl = $('t-currency'); populateCurrencySelect(currEl, 'USD');
    ['t-account', 't-target-account', 't-payment-method', 't-due-date', 't-installment'].forEach(id => {
      const field = $(id);
      if (field) field.value = '';
    });
    ['err-t-name', 'err-t-amount'].forEach(id => {
      const el = $(id); if (el) el.textContent = '';
    });

    const titleEl = $('transaction-modal-title');
    const selectValue = (id, value) => {
      const select = $(id);
      if (!select) return;
      select.value = value;
      if (choicesInstances[id]) choicesInstances[id].setChoiceByValue(value);
    };
    selectValue('t-type', 'received');
    selectValue('t-account', 'cash');
    selectValue('t-target-account', 'bank');
    selectValue('t-payment-method', 'cash');

    if (txnId) {
      const t = AppState.transactions.find(x => x.id === txnId);
      if (!t) { toast('تراکنش یافت نشد', 'error'); return; }

      const setVal = (id, v) => { const el = $(id); if (el) el.value = v; };
      setVal('t-id', t.id);
      setVal('t-name', t.name || '');
      selectValue('t-type', t.type || 'received');
      populateCurrencySelect(currEl, t.currency || '$');
      selectValue('t-account', t.account || 'cash');
      selectValue('t-payment-method', t.paymentMethod || 'cash');
      setVal('t-amount', t.amount != null ? t.amount : '');
      setVal('t-recipient', t.recipient || '');
      setVal('t-sender-name', t.senderName || '');
      setVal('t-recipient2', t.recipient2 || '');
      setVal('t-sender2', t.sender2 || '');
      setVal('t-description', t.description || '');
      selectValue('t-target-account', t.toAccount || 'bank');
      setVal('t-due-date', t.dueDate || '');
      setVal('t-installment', t.installment || '');

      populateCustomerDropdown(t.customerId || '');
      if (titleEl) titleEl.textContent = 'ویرایش تراکنش';
    } else {
      populateCustomerDropdown('');
      if (titleEl) titleEl.textContent = 'تراکنش جدید';
    }

    openModal('transaction-modal');
    setTimeout(() => { const el = $('t-name'); if (el) el.focus(); }, 100);
  } catch (e) {
    console.error('[GEO] openTransactionModal error:', e);
    toast('خطا در باز کردن فرم تراکنش', 'error');
  }
}

async function saveTransaction() {
  try {
    // 1) Read fields
    const nameEl   = $('t-name');
    const typeEl   = $('t-type');
    const currEl   = $('t-currency');
    const amtEl    = $('t-amount');
    const custEl   = $('t-customer');
    const recEl    = $('t-recipient');
    const sendEl   = $('t-sender-name');
    const rec2El   = $('t-recipient2');
    const send2El  = $('t-sender2');
    const descEl   = $('t-description');
    const accountEl = $('t-account');
    const methodEl = $('t-payment-method');
    const dueEl = $('t-due-date');
    const installmentEl = $('t-installment');
    const idEl     = $('t-id');

    const name        = nameEl ? nameEl.value.trim() : '';
    const type        = typeEl ? typeEl.value : 'received';
    const currency    = currEl ? currEl.value : '$';
    const amount      = num(amtEl ? amtEl.value : 0);
    const customerId  = custEl ? custEl.value : '';
    const recipient   = recEl ? recEl.value.trim() : '';
    const senderName  = sendEl ? sendEl.value.trim() : '';
    const recipient2  = rec2El ? rec2El.value.trim() : '';
    const sender2     = send2El ? send2El.value.trim() : '';
    const description = descEl ? descEl.value.trim() : '';
    const account = accountEl ? accountEl.value : 'cash';
    const targetAccountEl = $('t-target-account');
    const toAccount = targetAccountEl ? targetAccountEl.value : '';
    const paymentMethod = methodEl ? methodEl.value : 'cash';
    const dueDate = dueEl ? dueEl.value : '';
    const installment = installmentEl ? installmentEl.value.trim() : '';
    const editingId   = idEl ? idEl.value : '';
    const customer = customerId ? getCustomerById(customerId) : null;
    if (customer && normalizeCurrency(currency) !== normalizeCurrency(customer.currency || 'USD') &&
        ['received', 'paid', 'refund', 'loan'].includes(type)) {
      toast('ارز تراکنش باید با ارز پرونده مشتری یکسان باشد تا مانده به‌درستی به‌روزرسانی شود', 'error');
      return;
    }

    // 2) Clear errors
    const errName = $('err-t-name');
    const errAmt = $('err-t-amount');
    if (errName) errName.textContent = '';
    if (errAmt) errAmt.textContent = '';

    // 3) Validate
    let hasError = false;
    if (!name) { if (errName) errName.textContent = 'نام تراکنش الزامی است'; hasError = true; }
    if (!amount || amount <= 0) { if (errAmt) errAmt.textContent = 'مقدار باید بزرگتر از صفر باشد'; hasError = true; }
    if (type === 'transfer' && account === toAccount) { toast('حساب مبدأ و مقصد باید متفاوت باشند', 'error'); return; }
    if (!TXN_TYPE_MAP[type]) { toast('نوع تراکنش نامعتبر است', 'error'); return; }
    if (hasError) { toast('لطفاً خطاها را برطرف کنید', 'error'); return; }

    if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }

    // 4) Disable save button
    const saveBtn = document.querySelector('#transaction-modal .modal-footer .btn-primary.green');
    const originalHTML = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) { saveBtn.disabled = true; saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> در حال ثبت...'; }

    try {
      // The transaction record and linked customer balance are saved atomically below.
      const now = new Date();
      const dateStr = toDateInput(now);
      const timeStr = String(now.getHours()).padStart(2, '0') + ':' +
                      String(now.getMinutes()).padStart(2, '0');

      const oldTxnForCreatedAt = editingId
        ? (AppState.transactions.find(t => t.id === editingId) || {})
        : {};
      const newImpact = customerId ? customerImpactForTransaction(type, amount) : 0;

      const txn = {
        id: editingId || uid('txn'),
        name: name, type: type, currency: currency, amount: amount,
        customerId: customerId,
        recipient: recipient, senderName: senderName,
        recipient2: recipient2, sender2: sender2,
        description: description,
        account: account,
        toAccount: type === 'transfer' ? toAccount : '',
        paymentMethod: paymentMethod,
        dueDate: dueDate || '',
        installment: installment || '',
        date: dateStr, time: timeStr,
        customerImpact: newImpact,
        createdAt: oldTxnForCreatedAt.createdAt || nowISO(),
        updatedAt: nowISO()
      };

      await fbSaveTransaction(txn);

      closeModal('transaction-modal');
      toast(editingId ? 'تراکنش ویرایش شد ✓' : 'تراکنش ثبت شد ✓', 'success');
      // Listeners in Part 1 auto-refresh UI
    } catch (err) {
      console.error('[GEO] saveTransaction error:', err);
      toast('خطا در ذخیره تراکنش: ' + (err.message || 'نامعلوم'), 'error', 6000);
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = originalHTML; }
    }
  } catch (outerErr) {
    console.error('[GEO] saveTransaction outer error:', outerErr);
    toast('خطای نامنتظره: ' + (outerErr.message || 'نامعلوم'), 'error', 6000);
  }
}

function deleteTransaction(id) {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const t = AppState.transactions.find(x => x.id === id);
  if (!t) { toast('تراکنش یافت نشد', 'error'); return; }

  confirmAction(
    'حذف تراکنش',
    'آیا از حذف تراکنش "' + safe(t.name) + '" مطمئن هستید؟ تأثیر آن روی مشتری برگشت داده می‌شود.',
    async () => {
      try {
        if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }

        await fbDeleteTransaction(id);
        toast('تراکنش حذف شد ✓', 'success');
      } catch (e) {
        console.error('[GEO] deleteTransaction error:', e);
        toast('خطا در حذف: ' + (e.message || 'نامعلوم'), 'error', 6000);
      }
    }
  );
}

function renderTransactions() {
  const tbody = $('transaction-list-body');
  if (!tbody) return;

  const list = getFinanceTransactions();

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">' +
      '<i class="fas fa-inbox" style="font-size:1.5rem;opacity:0.4;display:block;margin-bottom:8px;"></i>' +
      'تراکنشی ثبت نشده</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(t => {
    const typeInfo = TXN_TYPE_MAP[t.type] || { label: t.type || '—', cls: '' };
    const customer = t.customerId ? getCustomerById(t.customerId) : null;
    const custName = customer
      ? (safe(customer.name) + ' ' + safe(customer.lastName)).trim()
      : '—';

    const amountCls = typeInfo.cls || '';
    const sign = typeInfo.sign > 0 ? '+' : (typeInfo.sign < 0 ? '−' : '');

    const party = t.senderName || t.recipient || '—';
    const descShort = (t.description || '').slice(0, 30);

    return '<tr>' +
      '<td>' + fmtDate(t.date || t.createdAt) + '</td>' +
      '<td dir="ltr" style="text-align:right;font-family:monospace;">' + escHtml(t.time || '—') + '</td>' +
      '<td>' + escHtml(typeInfo.label) + '</td>' +
      '<td class="' + amountCls + '">' + sign + fmtMoney(num(t.amount), t.currency) + '</td>' +
      '<td>' + escHtml(custName) + '</td>' +
      '<td>' + escHtml(party) + '</td>' +
      '<td title="' + escHtml(t.description || '') + '">' + escHtml(descShort || '—') + '</td>' +
      '<td>' +
        '<button class="btn-action edit" onclick="openTransactionModal(\'' + escHtml(t.id) + '\')" title="ویرایش"><i class="fas fa-pen"></i></button> ' +
        '<button class="btn-action view" onclick="printTransactionReceipt(\'' + escHtml(t.id) + '\')" title="چاپ رسید"><i class="fas fa-print"></i></button> ' +
        '<button class="btn-action delete" data-admin-only onclick="deleteTransaction(\'' + escHtml(t.id) + '\')" title="حذف"><i class="fas fa-trash"></i></button>' +
      '</td>' +
    '</tr>';
  }).join('');
  applyRoleUI();
}

// ═══════════════════════════════════════════════════════════════
// SECTION D: FINANCE VIEW
// ═══════════════════════════════════════════════════════════════

function refreshFinance() {
  const sumEl = $('finance-summary');
  if (sumEl) {
    const summaries = summarizeTransactionsByCurrency(AppState.transactions);
    sumEl.innerHTML = Array.from(summaries.entries()).map(([currency, totals]) =>
      '<div class="currency-summary-card">' +
        '<h4>' + escHtml(currency) + '</h4>' +
        '<div><span>دریافت و درآمد</span><strong class="money-pos">' + fmtNum(totals.received) + '</strong></div>' +
        '<div><span>خروجی</span><strong class="money-neg">' + fmtNum(totals.outflow) + '</strong></div>' +
        '<div><span>هزینه‌ها</span><strong>' + fmtNum(totals.expense) + '</strong></div>' +
        '<div><span>صندوق ورودی / خروجی</span><strong>' + fmtNum(totals.cashIn) + ' / ' + fmtNum(totals.cashOut) + '</strong></div>' +
        '<div><span>بانک ورودی / خروجی</span><strong>' + fmtNum(totals.bankIn) + ' / ' + fmtNum(totals.bankOut) + '</strong></div>' +
        '<div><span>قرض دریافتی/پرداختی</span><strong>' + fmtNum(totals.loansIn) + ' / ' + fmtNum(totals.loansOut) + '</strong></div>' +
        '<div><span>تعداد تراکنش</span><strong>' + fmtNum(totals.count) + '</strong></div>' +
      '</div>'
    ).join('') || '<div class="report-mini">هنوز تراکنشی ثبت نشده است</div>';
  }

  renderFinancePeriodSummary();
  renderFinanceDueSummary();
  renderFinanceDebtSummary();
  renderFinanceChart();
  renderTransactions();
}

function renderFinancePeriodSummary() {
  const root = $('finance-period-summary');
  if (!root) return;
  const now = new Date();
  const year = now.getFullYear();
  const records = AppState.transactions;
  const periods = [
    { label: 'امروز', start: new Date(year, now.getMonth(), now.getDate()).getTime(), end: now.getTime() },
    { label: 'ماه جاری', start: new Date(year, now.getMonth(), 1).getTime(), end: now.getTime() },
    { label: 'سال جاری', start: new Date(year, 0, 1).getTime(), end: now.getTime() }
  ];
  root.innerHTML = periods.map(period => {
    const totals = summarizeTransactionsByCurrency(records.filter(transaction => {
      const date = toJSDate(transaction.date || transaction.createdAt);
      return date && date.getTime() >= period.start && date.getTime() <= period.end;
    }));
    return '<div class="period-summary-card"><h4>' + period.label + '</h4>' +
      (Array.from(totals.entries()).map(([currency, value]) =>
        '<p><strong>' + escHtml(currency) + '</strong> — دریافت ' + fmtNum(value.received) + '، خروجی ' + fmtNum(value.outflow) + '</p>'
      ).join('') || '<p>تراکنشی نیست</p>') + '</div>';
  }).join('');
}

function renderFinanceDueSummary() {
  const root = $('finance-due-summary');
  if (!root) return;
  const today = toDateInput(new Date());
  const dueItems = AppState.transactions
    .filter(transaction => transaction.dueDate && transaction.dueDate <= today && num(transaction.amount) > 0)
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  root.innerHTML = dueItems.length ? '<div class="table-responsive"><table style="min-width:100%"><thead><tr><th>سررسید</th><th>نوع</th><th>مبلغ</th><th>حساب</th><th>قسط</th></tr></thead><tbody>' +
    dueItems.map(transaction => '<tr><td>' + escHtml(transaction.dueDate) + '</td><td>' +
      escHtml((TXN_TYPE_MAP[transaction.type] || {}).label || transaction.type) + '</td><td>' +
      escHtml(fmtMoney(transaction.amount, transaction.currency)) + '</td><td>' +
      (transaction.account === 'bank' ? 'بانک' : 'صندوق') + '</td><td>' +
      escHtml(transaction.installment || '—') + '</td></tr>').join('') + '</tbody></table></div>'
    : '<p class="text-muted">سررسید ثبت‌شده‌ای برای امروز یا گذشته وجود ندارد.</p>';
}

function renderFinanceDebtSummary() {
  const root = $('finance-debt-summary');
  if (!root) return;
  const byCurrency = new Map();
  AppState.customers.forEach(customer => {
    const currency = normalizeCurrency(customer.currency || 'USD');
    const remaining = num(customer.total) - num(customer.paid);
    if (!byCurrency.has(currency)) byCurrency.set(currency, { receivable: 0, payable: 0, receivableCount: 0, payableCount: 0 });
    const totals = byCurrency.get(currency);
    if (remaining > 0) { totals.receivable += remaining; totals.receivableCount++; }
    if (remaining < 0) { totals.payable += Math.abs(remaining); totals.payableCount++; }
  });
  root.innerHTML = Array.from(byCurrency.entries()).map(([currency, totals]) =>
    '<div class="currency-summary-card"><h4>' + escHtml(currency) + '</h4>' +
    '<p>مطالبات از مشتریان: <strong>' + fmtNum(totals.receivable) + '</strong> (' + fmtNum(totals.receivableCount) + ' مشتری)</p>' +
    '<p>بستانکاری مشتریان: <strong>' + fmtNum(totals.payable) + '</strong> (' + fmtNum(totals.payableCount) + ' مشتری)</p></div>'
  ).join('') || '<p class="text-muted">داده مالی مشتری موجود نیست.</p>';
}

function printFinanceReport() {
  const records = getFinanceTransactions();
  const printWindow = window.open('', '_blank');
  if (!printWindow) { toast('پنجره چاپ باز نشد؛ اجازه pop-up را بررسی کنید', 'error'); return; }
  const rows = records.map(transaction => '<tr><td>' + escHtml(transaction.date || '') + '</td><td>' +
    escHtml((TXN_TYPE_MAP[transaction.type] || {}).label || transaction.type) + '</td><td>' +
    escHtml(fmtMoney(transaction.amount, transaction.currency)) + '</td><td>' +
    escHtml(transaction.account === 'bank' ? 'بانک' : 'صندوق') + '</td><td>' +
    escHtml(transaction.description || '') + '</td></tr>').join('');
  printWindow.document.write('<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>گزارش مالی GEO</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#17212b}h1{color:#0f766e}table{width:100%;border-collapse:collapse}th,td{padding:8px;border:1px solid #d5e0e0;text-align:right}th{background:#e6f4f1}@media print{body{margin:8mm}}</style><h1>گزارش مالی GEO</h1><p>تراکنش‌ها: ' +
    fmtNum(records.length) + '</p><table><thead><tr><th>تاریخ</th><th>نوع</th><th>مبلغ</th><th>حساب</th><th>توضیحات</th></tr></thead><tbody>' +
    rows + '</tbody></table><script>window.onload=()=>window.print()<\\/script></html>');
  printWindow.document.close();
}

function renderFinanceChart() {
  const now = new Date();
  const months = [], receivedData = [];

  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    let label = '';
    try {
      const jalali = afghanJalaliParts(d);
      label = jalali.month + ' ' + jalali.year;
    } catch (e) {
      label = (d.getMonth() + 1) + '/' + d.getFullYear();
    }
    months.push(label);

    const totalsByCurrency = summarizeTransactionsByCurrency(AppState.transactions.filter(t => {
      const dt = toJSDate(t.date);
      return dt && dt.getFullYear() === d.getFullYear() && dt.getMonth() === d.getMonth();
    }));
    receivedData.push(totalsByCurrency);
  }

  const chartCurrencies = Array.from(new Set(AppState.transactions.map(t => normalizeCurrency(t.currency))));
  const chartDatasets = chartCurrencies.flatMap((currency, index) => {
    const color = index === 0 ? getComputedStyle(document.documentElement).getPropertyValue('--maroon').trim() : ['#0f766e', '#245b9e', '#b45309', '#6b7280'][index % 4];
    return [
      { label: 'دریافت ' + currency, data: receivedData.map(totals => {
        const bucket = totals.get(currency);
        return bucket ? bucket.received : 0;
      }), backgroundColor: color, borderRadius: 4 },
      { label: 'خروجی ' + currency, data: receivedData.map(totals => {
        const bucket = totals.get(currency);
        return bucket ? bucket.outflow : 0;
      }), backgroundColor: 'rgba(220,38,38,0.65)', borderRadius: 4 }
    ];
  });
  makeChart('finance', 'finance-chart', {
    type: 'bar',
    data: {
      labels: months,
      datasets: chartDatasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      rtl: true,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            color: getChartColor('text-main'),
            font: { family: 'Vazirmatn', size: 12 },
            boxWidth: 14
          }
        },
        tooltip: { rtl: true, bodyFont: { family: 'Vazirmatn' } }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { color: getChartColor('text-muted'), font: { family: 'Vazirmatn', size: 10 } },
          grid: { color: getChartColor('border-color') }
        },
        x: {
          ticks: { color: getChartColor('text-main'), font: { family: 'Vazirmatn', size: 11 } },
          grid: { display: false }
        }
      }
    }
  });
}

// ═══════════════════════════════════════════════════════════════
// SECTION E: REPORTS
// ═══════════════════════════════════════════════════════════════

function refreshReports() {
  const sumEl = $('financial-breakdown');
  if (sumEl) {
    const summaries = summarizeTransactionsByCurrency(AppState.transactions);
    sumEl.innerHTML = Array.from(summaries.entries()).map(([currency, totals]) =>
      '<div class="currency-summary-card"><h4>' + escHtml(currency) + '</h4>' +
      '<p>دریافت/درآمد: <strong class="money-pos">' + fmtNum(totals.received) + '</strong></p>' +
      '<p>خروجی: <strong class="money-neg">' + fmtNum(totals.outflow) + '</strong></p>' +
      '<p>هزینه‌ها: <strong>' + fmtNum(totals.expense) + '</strong></p>' +
      '<p>صندوق ورودی/خروجی: ' + fmtNum(totals.cashIn) + ' / ' + fmtNum(totals.cashOut) + '</p>' +
      '<p>بانک ورودی/خروجی: ' + fmtNum(totals.bankIn) + ' / ' + fmtNum(totals.bankOut) + '</p></div>'
    ).join('') || '<div class="report-mini">هنوز تراکنشی ثبت نشده است</div>';
  }

  const warnBody = $('warning-body');
  if (warnBody) {
    const now = new Date();
    const warnings = [];
    AppState.customers.forEach(c => {
      if (!c.startDate || !c.duration) return;
      const start = toJSDate(c.startDate);
      if (!start) return;
      const end = new Date(start);
      end.setDate(end.getDate() + num(c.duration));
      const daysLeft = Math.ceil((end.getTime() - now.getTime()) / 86400000);
      if (daysLeft >= 0 && daysLeft <= 10) {
        warnings.push({ c: c, end: end, daysLeft: daysLeft });
      }
    });

    warnings.sort((a, b) => a.daysLeft - b.daysLeft);

    if (warnings.length === 0) {
      warnBody.innerHTML = '<tr><td colspan="3" class="empty-state">' +
        '<i class="fas fa-check-circle" style="color:var(--green);font-size:1.5rem;display:block;margin-bottom:8px;"></i>' +
        'هیچ قراردادی در ۱۰ روز آینده منقضی نمی‌شود</td></tr>';
    } else {
      warnBody.innerHTML = warnings.map(w =>
        '<tr>' +
          '<td>' + escHtml((safe(w.c.name) + ' ' + safe(w.c.lastName)).trim()) + '</td>' +
          '<td>' + fmtDate(w.c.startDate) + ' / ' + escHtml(w.c.duration) + ' روز</td>' +
          '<td><span class="badge b-rejected">' + w.daysLeft + ' روز مانده</span></td>' +
        '</tr>'
      ).join('');
    }
  }

  renderReportStatusChart();
}

function renderReportStatusChart() {
  const counts = {};
  Object.keys(STATUS_MAP).forEach(k => counts[k] = 0);
  AppState.customers.forEach(c => {
    if (counts[c.status] !== undefined) counts[c.status]++;
    else counts.unknown = (counts.unknown || 0) + 1;
  });

  const palette = {
    issued: '#2b5a45', processing: '#c3a06c', rejected: '#dc2626',
    canceled: '#888888', unknown: '#4a6572', reapply: '#7b1d2b'
  };
  const labels = [], data = [], colors = [];
  Object.keys(STATUS_MAP).forEach(k => {
    if (counts[k] > 0) {
      labels.push(STATUS_MAP[k].label);
      data.push(counts[k]);
      colors.push(palette[k] || '#888888');
    }
  });
  if (data.length === 0) { labels.push('داده‌ای نیست'); data.push(1); colors.push('#dddddd'); }

  makeChart('reportStatus', 'report-status-chart', {
    type: 'pie',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderColor: getChartColor('bg-card'),
        borderWidth: 2
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      rtl: true,
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: getChartColor('text-main'),
            font: { family: 'Vazirmatn', size: 11 },
            padding: 8,
            boxWidth: 12
          }
        },
        tooltip: { rtl: true, bodyFont: { family: 'Vazirmatn' } }
      }
    }
  });
}

// ═══════════════════════════════════════════════════════════════
// SECTION F: FOLLOW-UP
// ═══════════════════════════════════════════════════════════════

function refreshFollowup() {
  const tbody = $('followup-body');
  if (!tbody) return;

  const now = Date.now();
  const DAY = 86400000;

  const list = AppState.customers
    .map(c => {
      const last = toJSDate(c.updatedAt || c.createdAt);
      if (!last) return null;
      const days = Math.floor((now - last.getTime()) / DAY);
      if (days <= 7) return null;
      return { c: c, days: days, last: last };
    })
    .filter(Boolean)
    .sort((a, b) => b.days - a.days);

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">' +
      '<i class="fas fa-check-circle" style="color:var(--green);font-size:1.5rem;display:block;margin-bottom:8px;"></i>' +
      'همه مشتریان اخیراً پیگیری شده‌اند</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(x => {
    const st = STATUS_MAP[x.c.status] || { label: x.c.status || '—', cls: 'b-unknown' };
    const badgeCls = x.days > 30 ? 'b-rejected' : 'b-process';
    return '<tr>' +
      '<td>' + escHtml((safe(x.c.name) + ' ' + safe(x.c.lastName)).trim()) + '</td>' +
      '<td><span class="badge ' + st.cls + '">' + escHtml(st.label) + '</span></td>' +
      '<td>' + fmtDate(x.last) + '</td>' +
      '<td><span class="badge ' + badgeCls + '">' + x.days + ' روز</span></td>' +
      '<td>' +
        '<button class="btn-action view" onclick="viewCustomer(\'' + escHtml(x.c.id) + '\')" title="مشاهده"><i class="fas fa-eye"></i></button> ' +
        '<button class="btn-action edit" onclick="openEditModal(\'' + escHtml(x.c.id) + '\')" title="ویرایش"><i class="fas fa-pen"></i></button>' +
      '</td>' +
    '</tr>';
  }).join('');
}

// ═══════════════════════════════════════════════════════════════
// SECTION G: REFRESH ALL
// ═══════════════════════════════════════════════════════════════

function refreshAllCharts() {
  try { renderHomeStatusChart(); }   catch (e) {}
  try { renderHomeFinanceChart(); }  catch (e) {}
  try { renderFinanceChart(); }      catch (e) {}
  try { renderReportStatusChart(); } catch (e) {}
}

function refreshAll() {
  try { refreshDashboard(); } catch (e) {}
  try { refreshFinance(); } catch (e) {}
  try { refreshReports(); } catch (e) {}
  try { refreshFollowup(); } catch (e) {}
  try { renderCustomerTable(); } catch (e) {}
}

// ═══════════════════════════════════════════════════════════════
// SECTION H: CV PARSER
// ═══════════════════════════════════════════════════════════════

const CV_FIELD_MAP = {
  'نام': 'e-name', 'تخلص': 'e-lastName', 'نام خانوادگی': 'e-lastName',
  'نام پدر': 'e-father', 'پدر': 'e-father',
  'نام مادر': 'e-mother', 'مادر': 'e-mother',
  'نام لاتین': 'e-latinName', 'لاتین': 'e-latinName',
  'تاریخ تولد': 'e-dateOfBirth', 'تولد': 'e-dateOfBirth',
  'ولایت': 'e-province', 'شهر': 'e-province',
  'تأهل': 'e-maritalStatus', 'تاهل': 'e-maritalStatus', 'وضعیت تأهل': 'e-maritalStatus',
  'وظیفه': 'e-militaryStatus', 'وضعیت وظیفه': 'e-militaryStatus',
  'پاسپورت': 'e-passport', 'شماره پاسپورت': 'e-passport',
  'صدور': 'e-passportIssueDate', 'تاریخ صدور': 'e-passportIssueDate',
  'انقضا': 'e-passportExpiryDate', 'تاریخ انقضا': 'e-passportExpiryDate',
  'تذکره': 'e-tazkira', 'شماره تذکره': 'e-tazkira',
  'ادب': 'e-codeAdab', 'کد ادب': 'e-codeAdab',
  'تماس': 'e-phone', 'تماس ۱': 'e-phone', 'تلفن': 'e-phone', 'موبایل': 'e-phone',
  'تماس ۲': 'e-phone2', 'ایمیل': 'e-email', 'آدرس': 'e-address',
  'کشور': 'e-country', 'دانشگاه': 'e-university', 'رشته': 'e-major',
  'مقطع': 'e-degree', 'سمستر': 'e-semester', 'زبان': 'e-languageCert',
  'قرارداد': 'e-contractNo', 'شماره قرارداد': 'e-contractNo',
  'بل': 'e-billNo', 'نمبر بل': 'e-billNo',
  'شروع': 'e-startDate', 'تاریخ شروع': 'e-startDate',
  'مدت': 'e-duration', 'کل مبلغ': 'e-total', 'مبلغ': 'e-total', 'پرداختی': 'e-paid',
  'کارمند': 'e-assignedEmployee', 'هدف': 'e-goal', 'وضعیت': 'e-status', 'توضیحات': 'e-notes'
};

function parseCVText(text) {
  const result = {};
  if (!text) return result;
  String(text).split(/\r?\n/).forEach(line => {
    const t = line.trim();
    if (!t) return;
    const m = t.match(/^([^:：=\-]+?)\s*[:：=\-]\s*(.+)$/);
    if (!m) return;
    const key = m[1].trim(), val = m[2].trim();
    const fid = CV_FIELD_MAP[key];
    if (fid) result[fid] = val;
  });
  return result;
}

function jalaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days = -355668 + (365 * jy) + (Math.floor(jy / 33) * 8) +
             Math.floor(((jy % 33) + 3) / 4) + jd +
             ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0));
  const sal = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 1; gm <= 12; gm++) {
    if (gd <= sal[gm]) break;
    gd -= sal[gm];
  }
  return [gy, gm, gd];
}

function tryParseDate(str) {
  if (!str) return '';
  const pd = '۰۱۲۳۴۵۶۷۸۹', ad = '٠١٢٣٤٥٦٧٨٩';
  const s = String(str)
    .replace(/[۰-۹]/g, d => pd.indexOf(d))
    .replace(/[٠-٩]/g, d => ad.indexOf(d));
  const m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (!m) return '';
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y >= 1300 && y <= 1500) {
    const g = jalaliToGregorian(y, mo, d);
    return g[0] + '-' + String(g[1]).padStart(2, '0') + '-' + String(g[2]).padStart(2, '0');
  }
  if (y >= 1900 && y <= 2100) {
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  return '';
}

function parsedToCustomer(parsed) {
  const c = {};
  Object.entries(parsed).forEach(([fid, val]) => {
    if (!fid.startsWith('e-')) return;
    const key = fid.slice(2);
    if (key === 'age-display' || key === 'statusReason') return;
    if (val === undefined || val === null || val === '') return;

    if (['dateOfBirth', 'passportIssueDate', 'passportExpiryDate', 'startDate', 'lastStatusUpdate'].includes(key)) {
      const d = tryParseDate(val);
      c[key] = d || val;
    } else if (['total', 'paid', 'duration'].includes(key)) {
      c[key] = num(String(val).replace(/[^0-9.]/g, ''));
    } else {
      c[key] = val;
    }
  });
  return c;
}

function parseToForm() {
  const input = $('cv-parser-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) { toast('متنی برای استخراج نیست', 'error'); return; }
  const parsed = parseCVText(text);
  if (Object.keys(parsed).length === 0) {
    toast('هیچ فیلدی شناسایی نشد — فرمت "نام: مقدار" را رعایت کنید', 'error');
    return;
  }

  openEditModal();
  setTimeout(() => {
    Object.entries(parsed).forEach(([fid, val]) => {
      const el = $(fid);
      if (!el) return;
      if (el.type === 'date') {
        const d = tryParseDate(val);
        if (d) el.value = d;
      } else if (el.tagName === 'SELECT') {
        const opts = Array.from(el.options);
        const match = opts.find(o => o.value === val || o.text === val);
        if (match) el.value = match.value;
      } else {
        el.value = val;
      }
    });
    updateAgeDisplay();
    toggleStatusReason();
    toast('فرم پر شد — بازبینی و ذخیره کنید', 'success');
  }, 200);
}

async function parseAndSaveDirect() {
  const input = $('cv-parser-input');
  if (!input) return;
  const parsed = parseCVText(input.value);
  if (Object.keys(parsed).length === 0) {
    toast('هیچ فیلدی شناسایی نشد', 'error');
    return;
  }

  if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }

  const now = nowISO();
  const parsedData = parsedToCustomer(parsed);
  const c = Object.assign({
    id: uid('cust'),
    name: '', lastName: '',
    status: 'processing', currency: '$',
    duration: 60, total: 0, paid: 0,
    createdAt: now, updatedAt: now,
    lastStatusUpdate: todayISO()
  }, parsedData);

  if (!c.name || !c.lastName) {
    toast('نام و تخلص در متن پیدا نشد', 'error', 5000);
    return;
  }

  try {
    await fbSaveCustomer(c);
    input.value = '';
    toast('مشتری ثبت شد: ' + c.name + ' ' + c.lastName, 'success');
  } catch (e) {
    console.error('[GEO] parseAndSaveDirect error:', e);
    toast('خطا در ذخیره: ' + (e.message || 'نامعلوم'), 'error', 6000);
  }
}

// ═══════════════════════════════════════════════════════════════
// SECTION I: CV WORD & PDF EXPORTS
// ═══════════════════════════════════════════════════════════════

function buildCVHtml(c) {
  const row = (label, val) => {
    if (!val) return '';
    return '<tr>' +
      '<td style="border:1px solid #ccc;padding:6px 10px;font-weight:600;background:#f9f9f9;width:35%;font-size:10pt;">' + escHtml(label) + '</td>' +
      '<td style="border:1px solid #ccc;padding:6px 10px;font-size:10pt;">' + escHtml(val) + '</td>' +
    '</tr>';
  };
  const dt = (v) => (fmtDate(v) !== '—' ? fmtDate(v) : safe(v));

  return '<html><head><meta charset="utf-8">' +
    '<title>CV - ' + escHtml((c.name || '') + ' ' + (c.lastName || '')) + '</title>' +
    '<style>' +
      'body{font-family:Tahoma,Arial,sans-serif;direction:rtl;padding:30px;color:#333;}' +
      'h1{color:#7b1d2b;text-align:center;border-bottom:3px solid #7b1d2b;padding-bottom:8px;margin-bottom:20px;}' +
      'h2{color:#7b1d2b;font-size:12pt;margin-top:22px;margin-bottom:8px;border-right:4px solid #c3a06c;padding-right:8px;}' +
      'table{width:100%;border-collapse:collapse;margin-bottom:12px;}' +
      '.footer{text-align:center;margin-top:30px;font-size:9pt;color:#777;border-top:1px dashed #ccc;padding-top:10px;}' +
    '</style></head><body>' +
    '<h1>' + escHtml((c.name || '') + ' ' + (c.lastName || '')) + '</h1>' +
    '<h2>مشخصات شخصی</h2><table>' +
      row('نام', c.name) + row('تخلص', c.lastName) +
      row('نام پدر', c.father) + row('نام مادر', c.mother) +
      row('نام لاتین', c.latinName) +
      row('تاریخ تولد', dt(c.dateOfBirth)) +
      row('ولایت', c.province) + row('تأهل', c.maritalStatus) +
      row('وضعیت وظیفه', c.militaryStatus) +
    '</table>' +
    '<h2>مدارک شناسایی</h2><table>' +
      row('پاسپورت', c.passport) +
      row('تاریخ صدور', dt(c.passportIssueDate)) +
      row('تاریخ انقضا', dt(c.passportExpiryDate)) +
      row('تذکره', c.tazkira) + row('کد ادب', c.codeAdab) +
    '</table>' +
    '<h2>اطلاعات تماس</h2><table>' +
      row('تلفن ۱', c.phone) + row('تلفن ۲', c.phone2) +
      row('ایمیل', c.email) + row('آدرس', c.address) +
    '</table>' +
    '<h2>سابقه تحصیلی</h2><table>' +
      row('کشور مقصد', c.country) + row('دانشگاه', c.university) +
      row('رشته', c.major) + row('مقطع', c.degree) +
      row('سمستر', c.semester) + row('مدرک زبان', c.languageCert) +
    '</table>' +
    '<div class="footer">GEO — دفتر مشاوره تحصیلی غرجستان &nbsp;|&nbsp; ' + escHtml(fmtDate(new Date())) + '</div>' +
    '</body></html>';
}

function downloadAsWord(html, filename) {
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  toast('فایل Word دانلود شد ✓', 'success');
}

function generateWordCV() {
  const input = $('cv-parser-input');
  const text = input ? input.value.trim() : '';
  let html = '';

  if (text) {
    const data = parsedToCustomer(parseCVText(text));
    html = buildCVHtml(data);
  } else if (window.viewingId) {
    const c = getCustomerById(window.viewingId);
    if (c) html = buildCVHtml(c);
  } else if (AppState.customers.length > 0) {
    html = buildCVHtml(AppState.customers[AppState.customers.length - 1]);
  }

  if (!html) { toast('داده‌ای برای ساخت CV نیست', 'error'); return; }
  downloadAsWord(html, 'CV-' + todayISO() + '.doc');
}

function exportWord() {
  const id = window.viewingId;
  if (!id) { toast('مشتری انتخاب نشده', 'error'); return; }
  const c = getCustomerById(id);
  if (!c) { toast('مشتری یافت نشد', 'error'); return; }
  downloadAsWord(buildCVHtml(c), 'customer-' + (c.passport || c.id) + '.doc');
}

function exportCV(id) {
  const cid = id || window.viewingId;
  const c = getCustomerById(cid);
  if (!c) { toast('مشتری یافت نشد', 'error'); return; }
  downloadAsWord(buildCVHtml(c), 'CV-' + (c.passport || c.id) + '.doc');
}

function exportPDF() {
  const id = window.viewingId;
  if (!id) { toast('مشتری انتخاب نشده', 'error'); return; }
  const c = getCustomerById(id);
  if (!c) return;
  const body = $('view-body');
  if (!body) return;

  if (typeof html2pdf === 'undefined') {
    toast('کتابخانه PDF لود نشده — اینترنت را چک کنید', 'error');
    return;
  }

  const wrap = document.createElement('div');
  wrap.style.cssText = 'background:#fff;color:#333;padding:30px;font-family:Vazirmatn,Tahoma,sans-serif;direction:rtl;';
  wrap.innerHTML =
    '<h1 style="text-align:center;color:#7b1d2b;border-bottom:3px solid #7b1d2b;padding-bottom:8px;">' +
      escHtml((c.name || '') + ' ' + (c.lastName || '')) +
    '</h1>' + body.innerHTML;

  html2pdf().set({
    margin: 10,
    filename: 'customer-' + (c.passport || c.id) + '.pdf',
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
  }).from(wrap).save()
    .then(() => toast('PDF دانلود شد ✓', 'success'))
    .catch(err => {
      console.error('[GEO] exportPDF error:', err);
      toast('خطا در ساخت PDF', 'error');
    });
}

// ═══════════════════════════════════════════════════════════════
// SECTION J: EXCEL EXPORT
// ═══════════════════════════════════════════════════════════════

const EXPORT_GROUPS = {
  personal: {
    label: 'شخصی',
    fields: [
      { key: 'name', label: 'نام' }, { key: 'lastName', label: 'تخلص' },
      { key: 'father', label: 'پدر' }, { key: 'mother', label: 'مادر' },
      { key: 'latinName', label: 'نام لاتین' },
      { key: 'dateOfBirth', label: 'تاریخ تولد', transform: v => fmtDate(v) },
      { key: 'age', label: 'سن' }, { key: 'province', label: 'ولایت' },
      { key: 'maritalStatus', label: 'تأهل' }, { key: 'militaryStatus', label: 'وظیفه' }
    ]
  },
  docs: {
    label: 'مدارک',
    fields: [
      { key: 'passport', label: 'پاسپورت' },
      { key: 'passportIssueDate', label: 'تاریخ صدور', transform: v => fmtDate(v) },
      { key: 'passportExpiryDate', label: 'تاریخ انقضا', transform: v => fmtDate(v) },
      { key: 'tazkira', label: 'تذکره' }, { key: 'codeAdab', label: 'کد ادب' }
    ]
  },
  contact: {
    label: 'تماس',
    fields: [
      { key: 'phone', label: 'تماس ۱' }, { key: 'phone2', label: 'تماس ۲' },
      { key: 'email', label: 'ایمیل' }, { key: 'address', label: 'آدرس' }
    ]
  },
  edu: {
    label: 'تحصیلی',
    fields: [
      { key: 'country', label: 'کشور' }, { key: 'university', label: 'دانشگاه' },
      { key: 'major', label: 'رشته' }, { key: 'degree', label: 'مقطع' },
      { key: 'semester', label: 'سمستر' }, { key: 'languageCert', label: 'زبان' }
    ]
  },
  finance: {
    label: 'مالی',
    fields: [
      { key: 'contractNo', label: 'قرارداد' }, { key: 'billNo', label: 'نمبر بل' },
      { key: 'startDate', label: 'شروع', transform: v => fmtDate(v) },
      { key: 'duration', label: 'مدت (روز)' }, { key: 'currency', label: 'ارز' },
      { key: 'total', label: 'کل مبلغ' }, { key: 'paid', label: 'پرداختی' },
      { key: 'remaining', label: 'باقی', transform: (v, c) => Math.max(0, num(c.total) - num(c.paid)) }
    ]
  },
  status: {
    label: 'وضعیت',
    fields: [
      { key: 'assignedEmployee', label: 'کارمند' },
      { key: 'status', label: 'وضعیت', transform: v => (STATUS_MAP[v] && STATUS_MAP[v].label) || v },
      { key: 'lastStatusUpdate', label: 'آخرین تغییر', transform: v => fmtDate(v) },
      { key: 'notes', label: 'توضیحات' }
    ]
  },
  custom: {
    label: 'اختصاصی',
    fields: [
      { key: 'folderName', label: 'پوشه' },
      { key: 'customField1', label: 'فیلد ۱' },
      { key: 'customField2', label: 'فیلد ۲' },
      { key: 'customField3', label: 'فیلد ۳' }
    ]
  }
};

function openExportModal() {
  const wrap = $('export-groups');
  if (!wrap) return;
  wrap.innerHTML = Object.entries(EXPORT_GROUPS).map(([k, g]) =>
    '<label class="checkbox-item">' +
      '<input type="checkbox" class="export-group-cb" data-group="' + k + '" checked>' +
      '<span>' + escHtml(g.label) + '</span>' +
    '</label>'
  ).join('');
  openModal('export-modal');
}

function toggleExportAll(checked) {
  $$('.export-group-cb').forEach(cb => { cb.checked = !!checked; });
}

function exportExcel() {
  if (typeof XLSX === 'undefined') {
    toast('کتابخانه Excel لود نشده', 'error');
    return;
  }

  const enabled = Array.from($$('.export-group-cb'))
    .filter(cb => cb.checked)
    .map(cb => cb.getAttribute('data-group'));

  if (enabled.length === 0) { toast('حداقل یک گروه انتخاب کنید', 'error'); return; }
  if (AppState.customers.length === 0) { toast('مشتری‌ای برای خروجی نیست', 'error'); return; }

  const headers = [];
  const fields = [];
  enabled.forEach(gk => {
    const g = EXPORT_GROUPS[gk];
    if (!g) return;
    g.fields.forEach(f => { headers.push(f.label); fields.push(f); });
  });

  const rows = AppState.customers.map(c => fields.map(f => {
    const raw = c[f.key];
    return f.transform ? f.transform(raw, c) : safe(raw);
  }));

  try {
    const ws = XLSX.utils.aoa_to_sheet([headers].concat(rows));
    ws['!cols'] = headers.map(() => ({ wch: 18 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'مشتریان');
    XLSX.writeFile(wb, 'customers-' + todayISO() + '.xlsx');
    closeModal('export-modal');
    toast('فایل اکسل دانلود شد ✓', 'success');
  } catch (e) {
    console.error('[GEO] exportExcel error:', e);
    toast('خطا در ساخت اکسل: ' + e.message, 'error');
  }
}

// ═══════════════════════════════════════════════════════════════
// SECTION K: TOOLS — CALCULATOR & NOTES
// ═══════════════════════════════════════════════════════════════

function calcKey(k) {
  const screen = $('calc-screen');
  if (!screen) return;
  let s = AppState.calc || '0';

  if (k === 'C') {
    s = '0';
  } else if (k === '←') {
    s = s.length > 1 ? s.slice(0, -1) : '0';
  } else if (k === '=') {
    try {
      if (!/^[0-9+\-*/.() ]+$/.test(s)) throw new Error('invalid');
      const r = Function('return (' + s + ')')();
      if (!isFinite(r)) throw new Error('invalid');
      s = String(Number(r.toFixed(8)));
    } catch (e) {
      s = 'خطا';
    }
  } else {
    if (s === 'خطا') s = k;
    else if (s === '0' && /[0-9.]/.test(k)) s = k;
    else s += k;
  }

  AppState.calc = s;
  screen.textContent = s;
}

function saveUniversalNote() {
  const el = $('universal-note');
  if (!el) return;
  try { localStorage.setItem(K.note, el.value); } catch (e) {}
}

function clearUniversalNote() {
  const el = $('universal-note');
  if (!el) return;
  if (!window.confirm('یادداشت پاک شود؟')) return;
  el.value = '';
  try { localStorage.removeItem(K.note); } catch (e) {}
  toast('یادداشت پاک شد ✓', 'success');
}

function loadUniversalNote() {
  const el = $('universal-note');
  if (!el) return;
  let note = '';
  try { note = localStorage.getItem(K.note) || ''; } catch (e) {}
  el.value = note;
}

// ═══════════════════════════════════════════════════════════════
// SECTION L: COPY / SHARE
// ═══════════════════════════════════════════════════════════════

function copyText(id) {
  const el = $(id);
  if (!el) return;
  const text = (el.value !== undefined && el.value !== null) ? el.value : el.textContent;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text)
      .then(() => toast('کپی شد ✓', 'success'))
      .catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('کپی شد ✓', 'success');
  } catch (e) { toast('کپی نشد', 'error'); }
}

function shareText(text) {
  if (navigator.share) {
    navigator.share({ text: text }).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

// ═══════════════════════════════════════════════════════════════
// SECTION M: BACKUP / RESTORE / CLEAR ALL
// ═══════════════════════════════════════════════════════════════

function backupJSON() {
  const data = {
    version: 2,
    exportedAt: nowISO(),
    projectId: window.GEO_FIREBASE_CONFIG ? window.GEO_FIREBASE_CONFIG.projectId : 'geo-manegment-system',
    customers: AppState.customers,
    transactions: AppState.transactions,
    users: AppState.users.map(u => ({ uid: u.uid, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt })),
    note: (function () { try { return localStorage.getItem(K.note) || ''; } catch (e) { return ''; } })()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'geo-backup-' + todayISO() + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  toast('پشتیبان دانلود شد ✓', 'success');
}

function triggerRestore() {
  const el = $('restore-input');
  if (el) el.click();
}

async function deleteCollectionChunked(collectionName) {
  const db = geoFbDb();
  const snap = await db.collection(collectionName).get();
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
}

async function batchSetChunked(collectionName, items) {
  const db = geoFbDb();
  for (let i = 0; i < items.length; i += 400) {
    const batch = db.batch();
    items.slice(i, i + 400).forEach(item => {
      if (!item || !item.id) return;
      batch.set(db.collection(collectionName).doc(item.id), item);
    });
    await batch.commit();
  }
}

function restoreJSON(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data || typeof data !== 'object') throw new Error('ساختار نامعتبر');

      confirmAction(
        'بازیابی داده‌ها',
        'همه داده‌های فعلی (Firestore) با پشتیبان جایگزین می‌شوند. ادامه؟',
        async () => {
          try {
            if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }
            toast('در حال بازیابی...', 'info', 3000);

            if (Array.isArray(data.customers)) {
              await deleteCollectionChunked('customers');
              await batchSetChunked('customers', data.customers);
            }
            if (Array.isArray(data.transactions)) {
              await deleteCollectionChunked('transactions');
              await batchSetChunked('transactions', data.transactions);
            }

            if (typeof data.note === 'string') {
              try { localStorage.setItem(K.note, data.note); } catch (e) {}
              loadUniversalNote();
            }

            toast('بازیابی موفق ✓', 'success', 5000);
          } catch (err) {
            console.error('[GEO] restore error:', err);
            toast('خطا در بازیابی: ' + (err.message || 'نامعلوم'), 'error', 6000);
          }
        }
      );
    } catch (err) {
      toast('خطا در خواندن فایل: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
  if (event && event.target) event.target.value = '';
}

function confirmClearAll() {
  confirmAction(
    'حذف همه داده‌ها',
    'همه مشتری‌ها و تراکنش‌ها از Firestore حذف می‌شوند. این عمل قابل بازگشت نیست!',
    async () => {
      try {
        if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }
        toast('در حال پاک‌سازی...', 'info', 3000);
        await deleteCollectionChunked('customers');
        await deleteCollectionChunked('transactions');
        toast('همه داده‌ها پاک شدند ✓', 'success');
      } catch (e) {
        console.error('[GEO] clearAll error:', e);
        toast('خطا در پاک‌سازی: ' + (e.message || 'نامعلوم'), 'error', 6000);
      }
    },
    'حذف همه', 'red'
  );
}

// ═══════════════════════════════════════════════════════════════
// SECTION N: ADMIN PANEL — User CRUD (Firebase Auth + Firestore)
// ═══════════════════════════════════════════════════════════════

function openAdminPanel() {
  if (!isAdminUser()) {
    toast('دسترسی مدیر لازم است', 'error');
    return;
  }
  renderAdminUsers();
  openModal('admin-modal');
  toast('پنل مدیریت باز شد', 'info');
}

function renderAdminUsers() {
  const tbody = $('admin-users-body');
  if (!tbody) return;
  if (!isAdminUser()) {
    tbody.innerHTML = '';
    return;
  }

  if (!AppState.users || AppState.users.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="empty-state">کاربری وجود ندارد</td></tr>';
    return;
  }

  tbody.innerHTML = AppState.users.map(u =>
    '<tr>' +
      '<td>' + escHtml(u.name || '—') + '</td>' +
      '<td dir="ltr">' + escHtml(u.email || '—') + '</td>' +
      '<td>' + fmtDate(u.createdAt) + '</td>' +
      '<td>' +
        '<button class="btn-action edit" onclick="editUser(\'' + escHtml(u.uid) + '\')" title="ویرایش"><i class="fas fa-pen"></i></button> ' +
        '<button class="btn-action view" onclick="sendUserPasswordReset(\'' + escHtml(u.uid) + '\')" title="ارسال ایمیل تغییر رمز"><i class="fas fa-key"></i></button> ' +
        (BOOTSTRAP_ADMIN_UIDS.has(u.uid)
          ? ''
          : '<button class="btn-action delete" onclick="deleteUser(\'' + escHtml(u.uid) + '\')" title="حذف کاربر" aria-label="حذف کاربر"><i class="fas fa-trash"></i></button>') +
      '</td>' +
    '</tr>'
  ).join('');
  applyRoleUI();
}

function openAddUserForm() {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const box = $('user-form-box');
  if (!box) return;
  const uidEl = $('admin-user-uid'); if (uidEl) uidEl.value = '';
  const nameEl = $('admin-user-name'); if (nameEl) nameEl.value = '';
  const emailEl = $('admin-user-email'); if (emailEl) { emailEl.value = ''; emailEl.disabled = false; }
  const pwEl = $('admin-user-password'); if (pwEl) pwEl.value = '';
  const roleEl = $('admin-user-role');
  if (roleEl) { roleEl.value = 'staff'; roleEl.disabled = false; }
  const titleEl = $('user-form-title'); if (titleEl) titleEl.textContent = 'افزودن کاربر';
  const pwdGrp = $('pwd-group'); if (pwdGrp) pwdGrp.style.display = '';
  box.style.display = 'block';
}

function editUser(uid) {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const u = AppState.users.find(x => x.uid === uid);
  if (!u) { toast('کاربر یافت نشد', 'error'); return; }
  const uidEl = $('admin-user-uid'); if (uidEl) uidEl.value = u.uid;
  const nameEl = $('admin-user-name'); if (nameEl) nameEl.value = u.name || '';
  const emailEl = $('admin-user-email'); if (emailEl) { emailEl.value = u.email || ''; emailEl.disabled = true; }
  const pwEl = $('admin-user-password'); if (pwEl) pwEl.value = '';
  const roleEl = $('admin-user-role');
  if (roleEl) {
    roleEl.value = u.role || '';
    roleEl.disabled = BOOTSTRAP_ADMIN_UIDS.has(uid);
  }
  const titleEl = $('user-form-title'); if (titleEl) titleEl.textContent = 'ویرایش کاربر';
  const pwdGrp = $('pwd-group'); if (pwdGrp) pwdGrp.style.display = 'none';
  const box = $('user-form-box'); if (box) box.style.display = 'block';
}

async function createFirebaseUser(email, password, displayName) {
  const secondaryName = 'geo-admin-secondary';
  let secondaryApp;
  try {
    secondaryApp = firebase.app(secondaryName);
  } catch (e) {
    secondaryApp = firebase.initializeApp(window.GEO_FIREBASE_CONFIG, secondaryName);
  }
  const secondaryAuth = secondaryApp.auth();

  try {
    const cred = await secondaryAuth.createUserWithEmailAndPassword(email, password);
    const newUid = cred.user.uid;
    try {
      if (displayName) await cred.user.updateProfile({ displayName: displayName });
    } catch (e) { /* non-critical */ }
    try { await secondaryAuth.signOut(); } catch (e) {}
    return newUid;
  } catch (err) {
    try { await secondaryAuth.signOut(); } catch (e) {}
    throw err;
  }
}

async function saveUser() {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const uidEl = $('admin-user-uid');
  const nameEl = $('admin-user-name');
  const emailEl = $('admin-user-email');
  const pwEl = $('admin-user-password');
  const roleEl = $('admin-user-role');

  const editUid = uidEl ? uidEl.value : '';
  const name = nameEl ? nameEl.value.trim() : '';
  const email = emailEl ? emailEl.value.trim().toLowerCase() : '';
  const password = pwEl ? pwEl.value : '';
  const role = roleEl ? roleEl.value : '';

  if (!name) { toast('نام الزامی است', 'error'); return; }
  if (!VALID_USER_ROLES.has(role) || (BOOTSTRAP_ADMIN_UIDS.has(editUid) && role !== 'admin')) {
    toast('نقش انتخاب‌شده معتبر نیست', 'error');
    return;
  }
  if (!editUid && !email) { toast('ایمیل الزامی است', 'error'); return; }
  if (!editUid && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    toast('ایمیل نامعتبر', 'error');
    return;
  }

  const dup = AppState.users.find(u => safe(u.email).toLowerCase() === email && u.uid !== editUid);
  if (dup) { toast('این ایمیل قبلاً ثبت شده', 'error'); return; }

  if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }

  const saveBtn = document.querySelector('#user-form-box .btn-primary:not(.gray)');
  const originalHTML = saveBtn ? saveBtn.innerHTML : '';
  if (saveBtn) { saveBtn.disabled = true; saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> در حال ذخیره...'; }

  try {
    if (editUid) {
      // Edit: update Firestore only (email immutable)
      const db = geoFbDb();
      const userRef = db.collection('users').doc(editUid);
      await userRef.set({ name: name, role: role, updatedAt: nowISO() }, { merge: true });
      toast('کاربر ویرایش شد ✓', 'success');
    } else {
      // Create new user via Firebase Auth secondary app
      if (!password || password.length < 6) {
        toast('رمز حداقل ۶ کاراکتر', 'error');
        return;
      }
      const newUid = await createFirebaseUser(email, password, name);
      const db = geoFbDb();
      await db.collection('users').doc(newUid).set({
        name: name,
        email: email,
        role: role,
        createdAt: nowISO(),
        updatedAt: nowISO()
      });
      toast('کاربر جدید اضافه شد ✓', 'success');
    }

    const box = $('user-form-box');
    if (box) box.style.display = 'none';
    renderAdminUsers();
  } catch (err) {
    console.error('[GEO] saveUser error:', err);
    let msg = 'خطا در ذخیره کاربر';
    const code = err && err.code;
    if (code === 'auth/email-already-in-use') msg = 'این ایمیل قبلاً در Firebase Auth ثبت شده';
    else if (code === 'auth/invalid-email') msg = 'ایمیل نامعتبر';
    else if (code === 'auth/weak-password') msg = 'رمز ضعیف است (حداقل ۶ کاراکتر)';
    else if (code === 'permission-denied') msg = 'دسترسی رد شد — Firestore Rules را چک کنید';
    else if (err && err.message) msg = err.message;
    toast(msg, 'error', 6000);
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = originalHTML; }
  }
}

async function sendUserPasswordReset(uid) {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  const u = AppState.users.find(x => x.uid === uid);
  if (!u || !u.email) { toast('ایمیل کاربر یافت نشد', 'error'); return; }

  confirmAction(
    'ارسال ایمیل تغییر رمز',
    'یک ایمیل تغییر رمز به "' + u.email + '" ارسال شود؟',
    async () => {
      try {
        if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }
        await geoFbAuth().sendPasswordResetEmail(u.email);
        toast('ایمیل تغییر رمز ارسال شد ✓', 'success', 5000);
      } catch (err) {
        console.error('[GEO] sendPasswordResetEmail error:', err);
        toast('خطا: ' + (err.message || 'نامعلوم'), 'error', 6000);
      }
    },
    'ارسال', 'green'
  );
}

function deleteUser(uid) {
  if (!isAdminUser()) { toast('دسترسی مدیر لازم است', 'error'); return; }
  if (BOOTSTRAP_ADMIN_UIDS.has(uid)) {
    toast('حذف مدیر اصلی مجاز نیست', 'error');
    return;
  }
  const u = AppState.users.find(x => x.uid === uid);
  if (!u) return;

  if (AppState.fbUser && AppState.fbUser.uid === uid) {
    toast('نمی‌توانید خودتان را حذف کنید', 'error');
    return;
  }

  if (AppState.users.length <= 1) {
    toast('آخرین کاربر را نمی‌توان حذف کرد', 'error');
    return;
  }

  confirmAction(
    'حذف کاربر',
    'کاربر "' + u.name + '" از لیست حذف شود؟\n\n' +
    '⚠️ این عملیات فقط سند Firestore را حذف می‌کند؛ حساب Firebase Authentication از مرورگر حذف نمی‌شود و باید جداگانه از Firebase Console یا ابزار مدیریتی امن حذف شود. ' +
    'پس از حذف سند، قواعد دسترسی مبتنی بر نقش باید دسترسی این حساب را رد کنند.',
    async () => {
      try {
        if (!geoFbAvailable()) { toast('Firebase در دسترس نیست', 'error'); return; }
        await geoFbDb().collection('users').doc(uid).delete();
        toast('کاربر از لیست حذف شد ✓', 'success');
        renderAdminUsers();
      } catch (e) {
        console.error('[GEO] deleteUser error:', e);
        toast('خطا در حذف: ' + (e.message || 'نامعلوم'), 'error', 6000);
      }
    }
  );
}

// ═══════════════════════════════════════════════════════════════
// SECTION O: EVENT BINDINGS & INIT
// ═══════════════════════════════════════════════════════════════

function bindSecretTrigger() {
  const el = $('secret-trigger');
  if (!el) return;
  let count = 0;
  let timer = null;
  el.addEventListener('click', () => {
    if (!isAdminUser()) return;
    count++;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { count = 0; }, 1500);
    if (count >= 7) {
      count = 0;
      openAdminPanel();
    }
  });
}

function isVisibleFormField(el) {
  if (!el || el.disabled || el.readOnly || el.type === 'hidden') return false;
  if (el.matches('input[type=button],input[type=submit],input[type=reset],input[type=image],input[type=checkbox],input[type=radio],input[type=file],input[type=range],input[type=color]')) return false;
  return !!(el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
}

function focusNextFormField(current) {
  const modal = current.closest('.modal-content');
  const activeModal = modal && modal.closest('.modal-overlay.active');
  const root = activeModal ? modal : (current.closest('.tool-card') || current.closest('form') || current.closest('.main-content') || document);
  const selector = 'input, select, textarea';
  const fields = Array.from(root.querySelectorAll(selector)).filter(isVisibleFormField);
  const index = fields.indexOf(current);
  const next = index >= 0 ? fields[index + 1] : null;
  if (next) {
    next.focus();
    if (typeof next.select === 'function' && /^(text|search|tel|url|email|number)$/i.test(next.type || '')) next.select();
    return true;
  }

  // In the customer editor, continue to the first field of the next tab.
  if (activeModal && modal) {
    const activeTab = modal.querySelector('.form-tab.active');
    const tabs = Array.from(modal.querySelectorAll('.form-tab'));
    const tabIndex = tabs.indexOf(activeTab);
    for (let i = tabIndex + 1; i < tabs.length; i++) {
      const tab = tabs[i];
      const pane = modal.querySelector('#tab-' + tab.getAttribute('data-tab'));
      if (!pane) continue;
      tab.click();
      const first = Array.from(pane.querySelectorAll(selector)).find(isVisibleFormField);
      if (first) { first.focus(); return true; }
    }
  }
  return false;
}

function installEnterFieldNavigation() {
  if (document.documentElement.dataset.geoEnterNavigation === '1') return;
  document.documentElement.dataset.geoEnterNavigation = '1';
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    const current = event.target;
    if (!(current instanceof HTMLElement)) return;
    if (!current.matches('input, select')) return;
    if (current.tagName === 'SELECT') return; // Let the browser commit the selected option first.
    if (current.closest('#login-form') || current.closest('[contenteditable="true"]')) return;
    if (current.type === 'button' || current.type === 'submit' || current.type === 'reset') return;
    // Leave search boxes and standalone command fields to their own Enter behavior.
    if (current.type === 'search' && !current.closest('.modal-content')) return;
    if (!current.closest('.form-group') && !current.closest('.modal-content') && !current.closest('.tool-card') && !current.closest('form')) return;
    event.preventDefault();
    focusNextFormField(current);
  }, true);
  document.addEventListener('keyup', function (event) {
    if (event.key !== 'Enter') return;
    const current = event.target;
    if (!(current instanceof HTMLElement) || current.tagName !== 'SELECT') return;
    if (current.closest('#login-form')) return;
    if (!current.closest('.form-group') && !current.closest('.modal-content') && !current.closest('.tool-card') && !current.closest('form')) return;
    focusNextFormField(current);
  }, true);
}

function bindEvents() {
  installEnterFieldNavigation();
  const loginForm = $('login-form');
  if (loginForm) loginForm.addEventListener('submit', onLoginSubmit);

  const pwBtn = $('toggle-pw-btn');
  if (pwBtn) pwBtn.addEventListener('click', togglePassword);

  const themeBtn = $('theme-toggle-btn');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  const paletteBtn = $('theme-palette-btn');
  if (paletteBtn) paletteBtn.addEventListener('click', () => togglePaletteMenu());
  $$('[data-palette-choice]').forEach(button => {
    button.addEventListener('click', () => applyPalette(button.dataset.paletteChoice));
  });

  const moreBtn = $('nav-more');
  if (moreBtn) moreBtn.addEventListener('click', () => toggleMoreMenu());
  $$('.more-nav-option').forEach(button => {
    button.addEventListener('click', () => switchTab(button.dataset.tabTarget));
  });

  const logoutBtn = $('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', onLogout);

  // Form tabs
  $$('.form-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-tab');
      $$('.form-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      $$('.tab-pane').forEach(p => p.classList.remove('active'));
      const pane = $('tab-' + target);
      if (pane) pane.classList.add('active');
    });
  });

  bindSecretTrigger();
  loadUniversalNote();

  // Modal overlay click-to-close
  $$('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && overlay.id !== 'confirm-modal') {
        overlay.classList.remove('active');
      }
    });
  });

  // ESC key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      toggleMoreMenu(false);
      togglePaletteMenu(false);
      closeSelectDropdowns();
      $$('.modal-overlay.active').forEach(m => {
        if (m.id !== 'confirm-modal') m.classList.remove('active');
      });
    }
  });

  document.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('.theme-palette-wrap')) togglePaletteMenu(false);
    if (!target.closest('.more-nav-wrap')) toggleMoreMenu(false);
    const activeChoices = Object.entries(choicesInstances).find(([, instance]) =>
      instance && instance.containerOuter && instance.containerOuter.element.contains(target));
    closeSelectDropdowns(activeChoices ? activeChoices[0] : null);
  });

  initSelects();
  window.addEventListener('resize', updateNavSpotlight);
  requestAnimationFrame(updateNavSpotlight);

  // Column sort
  const tableHead = document.querySelector('#view-customers table thead tr');
  if (tableHead) {
    const fieldMap = ['name', 'lastName', 'father', 'mother', 'latinName',
      'dateOfBirth', 'age', 'province', 'maritalStatus', 'militaryStatus',
      'passport', 'passportIssueDate', 'passportExpiryDate', 'tazkira', 'codeAdab',
      'phone', 'phone2', 'email', 'address',
      'country', 'university', 'major', 'degree', 'semester', 'languageCert',
      'contractNo', 'billNo', 'startDate', 'duration',
      'total', 'paid', 'remaining',
      'assignedEmployee', 'status', 'lastStatusUpdate', 'notes',
      'folderName', 'customField1', 'customField2', 'customField3', 'actions'];
    Array.from(tableHead.children).forEach((th, i) => {
      const field = fieldMap[i];
      if (field && field !== 'actions' && field !== 'remaining') {
        th.style.cursor = 'pointer';
        th.addEventListener('click', () => sortBy(field));
      }
    });
  }
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('[GEO] SW registration failed:', err);
    });
  });
}

function init() {
  console.log('🚀 GEO App initializing...');
  try { initTheme(); } catch (e) { console.error('initTheme:', e); }
  try { bindEvents(); } catch (e) { console.error('bindEvents:', e); }

  // Wait for Firebase-ready event, or init auth directly if already ready
  if (geoFbAvailable()) {
    try { initAuth(); } catch (e) { console.error('initAuth:', e); }
  } else {
    // Listen for the geo:firebase-ready event from index.html inline script
    document.addEventListener('geo:firebase-ready', function onReady() {
      document.removeEventListener('geo:firebase-ready', onReady);
      try { initAuth(); } catch (e) { console.error('initAuth (deferred):', e); }
    });

    // Also poll as fallback
    let tries = 0;
    const poll = setInterval(() => {
      tries++;
      if (geoFbAvailable()) {
        clearInterval(poll);
        try { initAuth(); } catch (e) { console.error('initAuth (polled):', e); }
      } else if (tries > 20) {
        clearInterval(poll);
        console.error('[GEO] Firebase never became ready');
        showLoadingError('⚠️ Firebase لود نشد — اتصال به gstatic.com را بررسی کنید');
      }
    }, 500);
  }

  try { registerSW(); } catch (e) {}
  console.log('✅ GEO App ready');
}

// ═══════════════════════════════════════════════════════════════
// SECTION P: WINDOW BINDINGS & AUTO-INIT
// ═══════════════════════════════════════════════════════════════

Object.assign(window, {
  // Dashboard & Finance
  refreshDashboard, refreshFinance, refreshReports, refreshFollowup,
  refreshAll, refreshAllCharts,
  // Transactions
  openTransactionModal, saveTransaction, deleteTransaction, renderTransactions,
  populateCustomerDropdown, calculateImpact, getStoredImpact,
  addCustomCurrency, printTransactionReceipt, exportFinanceExcel, printFinanceReport,
  // CV Parser
  parseToForm, parseAndSaveDirect, generateWordCV,
  // Exports
  openExportModal, toggleExportAll, exportExcel,
  exportPDF, exportWord, exportCV,
  // Tools
  copyText, shareText,
  saveUniversalNote, clearUniversalNote, calcKey,
  // Backup
  backupJSON, triggerRestore, restoreJSON, confirmClearAll,
  // Admin
  openAdminPanel, renderAdminUsers, openAddUserForm, saveUser,
  editUser, deleteUser, sendUserPasswordReset,
  // Init
  init
});

// ─── Single, safe application initializer ─────────────────────
window.AppState = AppState;

function safeInit() {
  try {
    init();
  } catch (e) {
    console.error('[GEO] init() failed:', e);
    showLoadingError('خطا در راه‌اندازی برنامه. لطفاً صفحه را دوباره بارگذاری کنید.');
  }

  // Watchdog: show login only if Firebase initialization has not completed.
  setTimeout(function () {
    const loading = document.getElementById('loading-screen');
    const login = document.getElementById('login-screen');
    const app = document.getElementById('app-container');
    if (loading && loading.style.display !== 'none' &&
        login && login.style.display === 'none' &&
        app && app.style.display === 'none') {
      showLoadingError('اتصال کامل نشد. اینترنت و تنظیمات Firebase را بررسی کنید.');
    }
  }, 10000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', safeInit, { once: true });
} else {
  safeInit();
}

window.init = init;
window.safeInit = safeInit;

console.log('%c✅ GEO app.js loaded', 'color:#2b5a45;font-weight:bold;font-size:14px;');
