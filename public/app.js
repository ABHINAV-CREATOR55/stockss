const STORAGE_KEY = 'stockflow_inventory_v3';
const CURRENCY_SYMBOLS = { INR: '₹', USD: '$', EUR: '€' };

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

window.addEventListener('error', (ev) => {
  try { showToast('Unexpected error: ' + (ev.message || 'Check input'), 'error'); } catch (_) {}
});

function getEmptyState() {
  return {
    currency: 'INR',
    businessName: 'StockFlow Store',
    items: [],
    recipes: {},
    productionRuns: [],
    salesOrders: [],
    expenses: [],
    ads: [],
    research: [],
    activity: []
  };
}

function getInitialLaunchState() {
  return {
    currency: 'INR',
    items: [
      {
        id: 'fg-launch-1',
        sku: 'FG-BLOUSE-01',
        name: 'BLOUSE ORGANISER FOR WARDROBE',
        type: 'finished',
        supplier: 'SHRI SHYAM ENTERPRISES',
        purchaseDate: '2026-10-22',
        shipType: 'EASY SHIP',
        qtyPurchased: 100,
        qtySold: 6,
        qtyReturned: 0,
        qty: 94,
        unit: 'pcs',
        reorderLevel: 20,
        cost: 48,
        price: 0
      },
      {
        id: 'fg-launch-2',
        sku: 'FG-SAREE-01',
        name: 'SAREE HANGING COVERS FOR WARDROBE',
        type: 'finished',
        supplier: 'SHRI SHYAM ENTERPRISES',
        purchaseDate: '2026-10-22',
        shipType: 'EASY SHIP',
        qtyPurchased: 50,
        qtySold: 18,
        qtyReturned: 0,
        qty: 32,
        unit: 'pcs',
        reorderLevel: 15,
        cost: 50,
        price: 0
      }
    ],
    recipes: {},
    productionRuns: [],
    salesOrders: [],
    expenses: [
      { id: 'exp-1', category: 'PRODUCT PURCHASE', amount: 7665, month: '2026-10' },
      { id: 'exp-2', category: 'SHIPPING', amount: 1800, month: '2026-10' },
      { id: 'exp-3', category: 'CARDS', amount: 88, month: '2026-10' },
      { id: 'exp-4', category: 'ADS SPENT', amount: 5720, month: '2026-11' },
      { id: 'exp-5', category: 'HELIUM SUBSCRIPTION', amount: 19000, month: '2026-10' }
    ],
    ads: [
      {
        id: 'ad-1',
        date: '2 NOV TO 25',
        product: 'SAREE AND BLOUSE COVERS',
        adType: 'SPONSORED PRODUCTS',
        clicks: 434,
        spend: 5720,
        orders: 4,
        sales: 2286
      }
    ],
    research: [],
    activity: [
      { text: 'Loaded launch workbook: 2 products, 5 expenses, 1 ad campaign', time: 'Imported', kind: 'stock' }
    ]
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...getEmptyState(), ...parsed };
    }
  } catch (e) {}
  return getInitialLaunchState();
}

let useServerBackend = false;
let saveTimer = null;
let stateMeta = {};
let currentUser = null;
let authConfig = { googleEnabled: false };

function clearLocalState() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
}

function applyAuthConfig() {
  const section = document.getElementById('googleAuthSection');
  if (section) section.classList.toggle('hidden', !authConfig.googleEnabled);
}

async function loadAuthConfig() {
  try {
    const res = await fetch('/api/auth/config');
    if (res.ok) {
      const payload = await res.json();
      authConfig = { googleEnabled: Boolean(payload && payload.googleEnabled) };
    }
  } catch (_) {}
  applyAuthConfig();
}

function showLoginView() {
  const loginView = document.getElementById('loginView');
  const registerView = document.getElementById('registerView');
  if (loginView) loginView.classList.remove('hidden');
  if (registerView) registerView.classList.add('hidden');
  const errEl = document.getElementById('loginErrorMsg');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

function showRegisterView() {
  const loginView = document.getElementById('loginView');
  const registerView = document.getElementById('registerView');
  if (loginView) loginView.classList.add('hidden');
  if (registerView) registerView.classList.remove('hidden');
  const errEl = document.getElementById('registerErrorMsg');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

const AUTH_ERROR_MESSAGES = {
  email_exists: 'An account with this email already exists. Sign in with your password.',
  google_conflict: 'That email is linked to a different Google account.',
  google_unverified: 'Google did not return a verified email address.',
  google_failed: 'Google sign-in failed. Please try again.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_state: 'Google sign-in expired. Please try again.',
  google_unavailable: 'Google sign-in is not configured.',
  login_required: 'Please sign in again before connecting Google.',
  google_email_mismatch: 'That Google email does not match this account. Use the matching Google account.'
};

function authErrorMessage(code) {
  return AUTH_ERROR_MESSAGES[code] || 'Sign-in error. Please try again.';
}

function consumeAuthErrorFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const authError = params.get('auth');
  if (!authError) return null;
  params.delete('auth');
  const query = params.toString();
  history.replaceState({}, '', window.location.pathname + (query ? '?' + query : ''));
  return authError;
}

function showAuthErrorFromUrl() {
  const authError = consumeAuthErrorFromUrl();
  if (!authError) return;
  const errEl = document.getElementById('loginErrorMsg');
  if (errEl) {
    errEl.textContent = authErrorMessage(authError);
    errEl.classList.remove('hidden');
  }
}

function showAuthErrorToastFromUrl() {
  const authError = consumeAuthErrorFromUrl();
  if (!authError) return;
  showToast(authErrorMessage(authError), 'error');
}

function showLinkedFromUrl() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('linked') !== 'google') return;
  params.delete('linked');
  const query = params.toString();
  history.replaceState({}, '', window.location.pathname + (query ? '?' + query : ''));
  showToast('Google connected. You can now sign in with Google.');
}

function showLoginModal() {
  document.getElementById('loginModal').classList.remove('hidden');
  showLoginView();
  applyAuthConfig();
  showAuthErrorFromUrl();
  if (window.lucide) lucide.createIcons();
}

function saveState() {
  // When the server is available, the database is the source of truth. Do not
  // leave a copy of the financial data in browser storage after logout.
  if (!useServerBackend) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushStateToServer, 250);
}

async function pushStateToServer() {
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: state })
    });
    if (res.status === 401) {
      showToast('Your session expired. Please sign in again.', 'error');
      showLoginModal();
      return;
    }
    if (!res.ok) {
      showToast('Could not save changes. Please retry.', 'error');
      return;
    }
    const payload = await res.json();
    if (payload && payload.meta) {
      stateMeta = payload.meta;
      renderAll();
    }
  } catch (_) {
    showToast('Connection error. Changes may not be saved.', 'error');
  }
}

async function initAppWithBackendCheck() {
  try {
    const res = await fetch('/api/me');
    if (res.status === 404) {
      renderAll();
      return;
    }
    useServerBackend = true;
    clearLocalState();

    if (res.status === 401) {
      state = getEmptyState();
      stateMeta = {};
      renderAll();
      const workspaceBtn = document.getElementById('workspaceBtn');
      if (workspaceBtn) workspaceBtn.classList.add('hidden');
      showLoginModal();
      return;
    }
    if (res.ok) {
      const user = await res.json();
      showAuthenticatedUser(user);
      await loadServerState();
      showLinkedFromUrl();
      showAuthErrorToastFromUrl();
      return;
    }
    showLoginModal();
  } catch (e) {
    // Standalone mode (Canvas or local file)
    renderAll();
  }
}

function showAuthenticatedUser(user) {
  currentUser = user;
  const badge = document.getElementById('userRoleBadge');
  const logoutBtn = document.getElementById('logoutBtn');
  const workspaceBtn = document.getElementById('workspaceBtn');
  if (badge) {
    badge.textContent = `${user.role}: ${user.username}`;
    badge.classList.remove('hidden');
  }
  if (logoutBtn) logoutBtn.classList.remove('hidden');
  if (workspaceBtn) workspaceBtn.classList.remove('hidden');
}

async function loadServerState() {
  const res = await fetch('/api/state');
  if (!res.ok) return;
  const payload = await res.json();
  stateMeta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};
  if (payload.empty) {
    state = getInitialLaunchState();
    saveState();
  } else if (payload.data) {
    state = { ...getEmptyState(), ...payload.data };
    if (migrateState()) {
      saveState();
    }
  }
  renderAll();
}

let state = loadState();
let activeTab = 'overview';
let tabHistory = ['overview'];
let invFilter = 'all';
let invSearch = '';
let expenseMonthFilter = 'all';
let chartInstance = null;
let reportProductFilter = 'all';
let reportMonthFilter = 'all';
let reportChartInstance = null;

function fmtMoney(val) {
  const sym = CURRENCY_SYMBOLS[state.currency] || '₹';
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString(undefined, { maximumFractionDigits: 2 });
  return num < 0 ? `-${sym}${abs}` : `${sym}${abs}`;
}

function getItem(id) {
  return state.items.find(i => i.id === id);
}

const MONTH_NAME_RE = /(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)/;
const MONTH_NUMBERS = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04', jun: '06', jul: '07', aug: '08',
  sep: '09', sept: '09', oct: '10', nov: '11', dec: '12'
};

function normalizeName(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function monthOf(value) {
  const match = String(value ?? '').match(/^(\d{4})-(0[1-9]|1[0-2])/);
  return match ? `${match[1]}-${match[2]}` : '';
}

function monthFromAny(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 7);
  }
  const direct = monthOf(value);
  if (direct) return direct;
  const text = String(value ?? '');
  const yearMonth = text.match(/(\d{4})[-/](\d{1,2})/);
  if (yearMonth) {
    const month = Number(yearMonth[2]);
    if (month >= 1 && month <= 12) return `${yearMonth[1]}-${String(month).padStart(2, '0')}`;
  }
  const monthWord = text.toLowerCase().match(MONTH_NAME_RE);
  if (monthWord) {
    const year = (text.match(/(\d{4})/) || [])[1] || String(new Date().getFullYear());
    return `${year}-${MONTH_NUMBERS[monthWord[1]]}`;
  }
  return '';
}

function deriveAdMonth(ad) {
  const explicit = monthOf(ad.month);
  if (explicit) return explicit;
  const text = String(ad.date ?? '');
  const yearMonth = text.match(/(\d{4})[-/](\d{1,2})/);
  if (yearMonth) {
    const month = Number(yearMonth[2]);
    if (month >= 1 && month <= 12) return `${yearMonth[1]}-${String(month).padStart(2, '0')}`;
  }
  const monthWord = text.toLowerCase().match(MONTH_NAME_RE);
  if (monthWord) {
    const year = (text.match(/(\d{4})/) || [])[1] || String(new Date().getFullYear());
    return `${year}-${MONTH_NUMBERS[monthWord[1]]}`;
  }
  const spend = Number(ad.spend) || 0;
  if (spend > 0) {
    const matching = (state.expenses || []).filter((expense) =>
      /ad/i.test(expense.category || '') &&
      Math.abs((Number(expense.amount) || 0) - spend) < 0.01 &&
      monthOf(expense.month)
    );
    if (matching.length === 1) return monthOf(matching[0].month);
  }
  return '';
}

function inferExpenseLink(category) {
  const text = normalizeName(category);
  const prefixes = [
    ['purchase:', 'purchase'],
    ['restock:', 'restock'],
    ['auto-restock:', 'auto-restock']
  ];
  for (const [prefix, source] of prefixes) {
    if (!text.startsWith(prefix)) continue;
    const rest = text.slice(prefix.length).trim();
    let itemId = '';
    for (const item of state.items || []) {
      if (rest.startsWith(normalizeName(item.name))) {
        itemId = item.id;
        break;
      }
    }
    const qtyMatch = rest.match(/\(([\d.]+)\s+[^)]*\)\s*$/);
    return { itemId, source, qty: qtyMatch ? Number(qtyMatch[1]) : 0 };
  }
  return { itemId: '', source: '', qty: 0 };
}

function resolveExpenseProductId(expense) {
  if (expense.productId && getItem(expense.productId)) return expense.productId;
  if (expense.itemId && getItem(expense.itemId)) return expense.itemId;
  const hasLink = Object.prototype.hasOwnProperty.call(expense, 'productId') ||
    Object.prototype.hasOwnProperty.call(expense, 'itemId');
  if (hasLink) return '';
  return inferExpenseLink(expense.category).itemId;
}

function resolveAdProductId(ad) {
  if (ad.productId && getItem(ad.productId)) return ad.productId;
  if (Object.prototype.hasOwnProperty.call(ad, 'productId')) return '';
  const key = normalizeName(ad.product);
  if (!key) return '';
  const matches = (state.items || []).filter((item) =>
    normalizeName(item.name) === key || normalizeName(item.sku) === key
  );
  return matches.length === 1 ? matches[0].id : '';
}

function expenseAmount(expense) {
  if (expense.itemId) {
    const item = getItem(expense.itemId);
    if (item && ['purchase', 'restock', 'auto-restock'].includes(expense.source) && Number(expense.qty) > 0) {
      return Math.round(Number(expense.qty) * Number(item.cost) * 100) / 100;
    }
  }
  return Number(expense.amount) || 0;
}

function recomputeInventoryAmounts() {
  for (const expense of state.expenses || []) {
    if (!expense.itemId) continue;
    const item = getItem(expense.itemId);
    if (!item) continue;
    if (['purchase', 'restock', 'auto-restock'].includes(expense.source) && Number(expense.qty) > 0) {
      expense.amount = Math.round(Number(expense.qty) * Number(item.cost) * 100) / 100;
    }
  }
}

// Bring records created by older versions of the app up to the current shape.
// Returns true when something changed and should be persisted.
function migrateState() {
  const before = JSON.stringify(state);
  const items = state.items || [];

  for (const item of items) {
    if (item.price === undefined) item.price = 0;
    if (item.cost === undefined) item.cost = 0;
    if (item.qty === undefined) item.qty = 0;
    if (item.unit === undefined) item.unit = 'pcs';
    if (item.reorderLevel === undefined) item.reorderLevel = 0;
    if (item.type === undefined) item.type = 'finished';
  }

  for (const expense of state.expenses || []) {
    const hasLink = Object.prototype.hasOwnProperty.call(expense, 'productId') ||
      Object.prototype.hasOwnProperty.call(expense, 'itemId');
    if (!hasLink) {
      const inferred = inferExpenseLink(expense.category);
      expense.productId = inferred.itemId || '';
      expense.itemId = inferred.itemId || '';
      expense.source = inferred.source || 'manual';
      expense.qty = inferred.qty || 0;
    } else {
      if (expense.productId === undefined) expense.productId = '';
      if (expense.itemId === undefined) expense.itemId = expense.productId || '';
      if (expense.source === undefined) expense.source = 'manual';
      if (expense.qty === undefined) expense.qty = 0;
      if (!expense.productId && expense.itemId) expense.productId = expense.itemId;
      if (!expense.itemId && expense.productId) expense.itemId = expense.productId;
    }
    if (expense.productId && !getItem(expense.productId)) expense.productId = '';
    if (expense.itemId && !getItem(expense.itemId)) expense.itemId = '';
  }

  for (const ad of state.ads || []) {
    if (!Object.prototype.hasOwnProperty.call(ad, 'productId')) {
      const key = normalizeName(ad.product);
      const matches = items.filter((item) =>
        normalizeName(item.name) === key || normalizeName(item.sku) === key
      );
      ad.productId = matches.length === 1 ? matches[0].id : '';
    }
    if (ad.productId && !getItem(ad.productId)) ad.productId = '';
    if (!ad.month) ad.month = deriveAdMonth(ad);
  }

  recomputeInventoryAmounts();
  return JSON.stringify(state) !== before;
}

function metaEntry(collection, id) {
  return stateMeta && stateMeta[collection] ? stateMeta[collection][id] : null;
}

function metaLast(collection, id) {
  const entry = metaEntry(collection, id);
  if (!entry) return null;
  return entry.last || (entry.fields && entry.fields['*']) || null;
}

function editorInfo(collection, id, field) {
  const entry = metaEntry(collection, id);
  if (!entry) return null;
  const fields = entry.fields || {};
  if (field && fields[field]) return fields[field];
  if (fields['*']) return fields['*'];
  return entry.last || null;
}

function editorTagFromInfo(info) {
  if (!info || !info.by) return '';
  const when = info.at ? new Date(info.at).toLocaleString() : '';
  const role = info.role ? ` <span class="editor-role">${escapeHtml(info.role)}</span>` : '';
  const title = `Edited by ${escapeHtml(info.by)}${info.role ? ` (${escapeHtml(info.role)})` : ''}${when ? ` · ${escapeHtml(when)}` : ''}`;
  return `<span class="editor-tag" title="${title}">✎ ${escapeHtml(info.by)}${role}</span>`;
}

function editorTag(collection, id, field) {
  return editorTagFromInfo(editorInfo(collection, id, field));
}

function lastEditorTag(collection, id) {
  return editorTagFromInfo(metaLast(collection, id));
}

function latestEditorInfo(infos) {
  let best = null;
  for (const info of infos) {
    if (!info || !info.at) continue;
    if (!best || new Date(info.at).getTime() > new Date(best.at).getTime()) best = info;
  }
  return best;
}

function productOptionsHtml(selectedId) {
  const selected = selectedId || '';
  const options = [`<option value=""${selected ? '' : ' selected'}>Unassigned / General</option>`];
  for (const item of state.items || []) {
    options.push(`<option value="${escapeHtml(item.id)}"${item.id === selected ? ' selected' : ''}>${escapeHtml(item.name)}</option>`);
  }
  return options.join('');
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function priceMixHtml(priceMix) {
  if (!priceMix || priceMix.length === 0) return '<span class="text-xs text-slate-400">—</span>';
  const shown = priceMix.slice(0, 5).map((entry) =>
    `<span class="price-chip">${fmtMoney(entry.price)} × ${entry.units}</span>`
  ).join(' ');
  const more = priceMix.length > 5
    ? ` <span class="text-xs text-slate-400">+${priceMix.length - 5} more</span>`
    : '';
  return shown + more;
}

function buildReportData() {
  const monthsSet = new Set();
  for (const order of state.salesOrders || []) {
    const month = monthOf(order.date);
    if (month) monthsSet.add(month);
  }
  for (const expense of state.expenses || []) {
    const month = monthOf(expense.month);
    if (month) monthsSet.add(month);
  }
  for (const ad of state.ads || []) {
    const month = deriveAdMonth(ad);
    if (month) monthsSet.add(month);
  }
  for (const item of state.items || []) {
    const month = monthOf(item.purchaseDate);
    if (month) monthsSet.add(month);
  }
  let months = Array.from(monthsSet).sort();
  if (months.length === 0) months = [new Date().toISOString().slice(0, 7)];

  const items = state.items || [];
  const itemIds = new Set(items.map((item) => item.id));

  function makeRow(productId, productName, month, orders, expenses, ads, item) {
    const units = orders.reduce((sum, order) => sum + (Number(order.qty) || 0), 0);
    const revenue = orders.reduce((sum, order) =>
      sum + (Number(order.qty) || 0) * (Number(order.unitPrice) || 0), 0);
    const priceMap = new Map();
    for (const order of orders) {
      const price = Number(order.unitPrice) || 0;
      priceMap.set(price, (priceMap.get(price) || 0) + (Number(order.qty) || 0));
    }
    const priceMix = Array.from(priceMap.entries())
      .map(([price, quantity]) => ({ price, units: quantity }))
      .sort((a, b) => b.price - a.price);
    const expenditure = expenses.reduce((sum, expense) => sum + expenseAmount(expense), 0);
    const adSpend = ads.reduce((sum, ad) => sum + (Number(ad.spend) || 0), 0);
    const adSales = ads.reduce((sum, ad) => sum + (Number(ad.sales) || 0), 0);
    const adClicks = ads.reduce((sum, ad) => sum + (Number(ad.clicks) || 0), 0);
    const adOrders = ads.reduce((sum, ad) => sum + (Number(ad.orders) || 0), 0);
    const infos = [];
    if (item) infos.push(metaLast('items', item.id));
    for (const order of orders) infos.push(metaLast('salesOrders', order.id));
    for (const expense of expenses) infos.push(metaLast('expenses', expense.id));
    for (const ad of ads) infos.push(metaLast('ads', ad.id));
    return {
      productId,
      productName,
      month,
      units,
      revenue,
      avgPrice: units > 0 ? revenue / units : 0,
      minPrice: priceMix.length ? priceMix[priceMix.length - 1].price : 0,
      maxPrice: priceMix.length ? priceMix[0].price : 0,
      priceMix,
      expenditure,
      adSpend,
      adSales,
      adClicks,
      adOrders,
      net: revenue - expenditure,
      currentCost: item ? (Number(item.cost) || 0) : 0,
      editor: latestEditorInfo(infos)
    };
  }

  const rows = [];
  for (const item of items) {
    for (const month of months) {
      const orders = (state.salesOrders || []).filter((order) =>
        order.productId === item.id && monthOf(order.date) === month && order.status === 'fulfilled');
      const expenses = (state.expenses || []).filter((expense) =>
        resolveExpenseProductId(expense) === item.id && monthOf(expense.month) === month);
      const ads = (state.ads || []).filter((ad) =>
        resolveAdProductId(ad) === item.id && deriveAdMonth(ad) === month);
      rows.push(makeRow(item.id, item.name, month, orders, expenses, ads, item));
    }
  }

  for (const month of months) {
    const orders = (state.salesOrders || []).filter((order) =>
      (!order.productId || !itemIds.has(order.productId)) &&
      monthOf(order.date) === month && order.status === 'fulfilled');
    const expenses = (state.expenses || []).filter((expense) =>
      !resolveExpenseProductId(expense) && monthOf(expense.month) === month);
    const ads = (state.ads || []).filter((ad) =>
      !resolveAdProductId(ad) && deriveAdMonth(ad) === month);
    if (orders.length || expenses.length || ads.length) {
      rows.push(makeRow('', 'Unassigned / general', month, orders, expenses, ads, null));
    }
  }

  return { months, rows };
}

function showToast(msg, type = 'success') {
  const container = document.getElementById('toastContainer');
  const colors = type === 'error'
    ? 'bg-rose-600 text-white'
    : type === 'warning'
    ? 'bg-amber-500 text-slate-950'
    : 'bg-slate-900 text-white';
  const el = document.createElement('div');
  el.className = `${colors} px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center justify-between gap-3 transition`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function addActivity(text, kind = 'stock') {
  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  state.activity.unshift({ text, time: `Today, ${time}`, kind });
  if (state.activity.length > 15) state.activity.pop();
}

function updateBackButton() {
  const btn = document.getElementById('backBtn');
  if (btn) btn.disabled = tabHistory.length <= 1;
}

function switchTab(tabName, pushHistory = true) {
  if (pushHistory && tabName !== activeTab) {
    tabHistory.push(tabName);
  }
  activeTab = tabName;
  updateBackButton();
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');
  document.querySelectorAll('.tab-btn').forEach(btn => {
    if (btn.dataset.tab === tabName) {
      btn.classList.add('active');
      btn.classList.remove('text-slate-600', 'hover:bg-slate-100');
    } else {
      btn.classList.remove('active');
      btn.classList.add('text-slate-600', 'hover:bg-slate-100');
    }
  });
  renderAll();
}

function renderAll() {
  renderBadges();
  renderOverview();
  renderInventory();
  renderProduction();
  renderSales();
  renderExpensesAndAds();
  renderResearch();
  renderReports();
  if (window.lucide) lucide.createIcons();
}

function renderBadges() {
  const lowCount = state.items.filter(i => i.qty <= i.reorderLevel).length;
  const activeProdCount = state.productionRuns.filter(r => r.status === 'in_progress').length;
  const pendingSalesCount = state.salesOrders.filter(o => o.status === 'pending').length;

  const lowEl = document.getElementById('lowStockNavBadge');
  lowEl.textContent = lowCount;
  lowEl.classList.toggle('hidden', lowCount === 0);

  const prodEl = document.getElementById('activeProdNavBadge');
  prodEl.textContent = activeProdCount;
  prodEl.classList.toggle('hidden', activeProdCount === 0);

  const salesEl = document.getElementById('pendingSalesNavBadge');
  salesEl.textContent = pendingSalesCount;
  salesEl.classList.toggle('hidden', pendingSalesCount === 0);

  document.getElementById('currencySelect').value = state.currency;
}

function renderOverview() {
  const totalVal = state.items.reduce((sum, i) => sum + ((Number(i.qty) || 0) * (Number(i.cost) || 0)), 0);
  const lowItems = state.items.filter(i => i.qty <= i.reorderLevel);
  const totalExpenses = (state.expenses || []).reduce((sum, e) => sum + expenseAmount(e), 0);
  const totalAdSpend = (state.ads || []).reduce((sum, a) => sum + (Number(a.spend) || 0), 0);
  const totalAdSales = (state.ads || []).reduce((sum, a) => sum + (Number(a.sales) || 0), 0);
  const fulfilledCount = state.salesOrders.filter(o => o.status === 'fulfilled').length;

  document.getElementById('kpiStockValue').textContent = fmtMoney(totalVal);
  document.getElementById('kpiStockCount').textContent = `${state.items.length} items tracked`;
  document.getElementById('kpiTotalExpenses').textContent = fmtMoney(totalExpenses);
  document.getElementById('kpiExpenseCount').textContent = `${(state.expenses || []).length} expense entries`;
  document.getElementById('kpiAdSpend').textContent = fmtMoney(totalAdSpend);
  document.getElementById('kpiAdSales').textContent = `${fmtMoney(totalAdSales)} ad sales`;
  document.getElementById('kpiLowStock').textContent = lowItems.length;
  document.getElementById('kpiSalesOrdersNote').textContent = `${fulfilledCount} fulfilled orders`;

  const autoRestockBtn = document.getElementById('autoRestockAllBtn');
  if (autoRestockBtn) autoRestockBtn.classList.toggle('hidden', lowItems.length === 0);
  const lowListEl = document.getElementById('lowStockList');
  if (state.items.length === 0) {
    lowListEl.innerHTML = `<div class="text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">No items added yet. Click <strong>+ Add Item</strong> above or <strong>Import .xlsx</strong>.</div>`;
  } else if (lowItems.length === 0) {
    lowListEl.innerHTML = `<div class="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-4">All items are well-stocked!</div>`;
  } else {
    lowListEl.innerHTML = lowItems.map(item => `
      <div class="flex items-center justify-between gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50/60">
        <div class="min-w-0">
          <p class="text-sm font-semibold text-slate-900 truncate">${escapeHtml(item.name)}</p>
          <p class="text-xs text-amber-800">${item.qty} ${escapeHtml(item.unit)} left (reorder at ${item.reorderLevel})</p>
        </div>
        <button type="button" data-restock-id="${escapeHtml(item.id)}" class="open-restock-btn shrink-0 text-xs font-semibold bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 px-2.5 py-1.5 rounded-lg transition">
          + Restock
        </button>
      </div>
    `).join('');
  }

  const actEl = document.getElementById('activityList');
  if (state.activity.length === 0) {
    actEl.innerHTML = `<p class="py-4 text-sm text-slate-400">No stock movements recorded yet.</p>`;
  } else {
    actEl.innerHTML = state.activity.slice(0, 6).map(a => `
      <div class="py-2.5 flex items-center justify-between gap-3 text-sm">
        <span class="text-slate-700">${escapeHtml(a.text)}</span>
        <span class="text-xs text-slate-400 shrink-0">${escapeHtml(a.time)}</span>
      </div>
    `).join('');
  }

  renderChart();
}

function renderChart() {
  const ctx = document.getElementById('inventoryChart');
  if (!ctx || typeof Chart === 'undefined') return;
  const labels = state.items.map(i => i.name);
  const values = state.items.map(i => Math.round(i.qty * i.cost));
  const bgColors = state.items.map(i => i.type === 'raw' ? '#6366f1' : '#10b981');

  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Stock Value',
        data: values,
        backgroundColor: bgColors,
        borderRadius: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (c) => `Value: ${fmtMoney(c.raw)}`
          }
        }
      },
      scales: {
        y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
        x: { grid: { display: false } }
      }
    }
  });
}

function renderInventory() {
  const tbody = document.getElementById('inventoryTableBody');
  const filtered = state.items.filter(item => {
    if (invFilter === 'raw' && item.type !== 'raw') return false;
    if (invFilter === 'finished' && item.type !== 'finished') return false;
    if (invFilter === 'low' && item.qty > item.reorderLevel) return false;
    if (invSearch) {
      const q = invSearch.toLowerCase();
      return (item.name || '').toLowerCase().includes(q)
        || (item.sku || '').toLowerCase().includes(q)
        || (item.supplier || '').toLowerCase().includes(q);
    }
    return true;
  });

  const mobileCards = document.getElementById('inventoryMobileCards');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="py-8 text-center text-slate-400">No items found. Add an item or import an .xlsx workbook.</td></tr>`;
    if (mobileCards) mobileCards.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-400">No items found. Add an item or import an .xlsx workbook.</div>`;
    return;
  }

  if (mobileCards) {
    mobileCards.innerHTML = filtered.map(item => {
      const isOut = item.qty <= 0;
      const isLow = item.qty > 0 && item.qty <= item.reorderLevel;
      const statusBadge = isOut
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">Out of Stock</span>`
        : isLow
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Low Stock</span>`
        : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">In Stock</span>`;
      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="font-semibold text-slate-900 text-sm">${escapeHtml(item.name)}${editorTag('items', item.id, 'name')}</div>
              <div class="text-xs text-slate-400">${escapeHtml(item.sku)} · ${escapeHtml(item.supplier || 'No supplier')}</div>
            </div>
            ${statusBadge}
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-xl p-2.5">
            <div><span class="text-slate-400 block">Stock</span><span class="font-bold text-slate-900">${escapeHtml(item.qty)} ${escapeHtml(item.unit)}${editorTag('items', item.id, 'qty')}</span></div>
            <div><span class="text-slate-400 block">Cost</span><span class="font-semibold text-slate-800">${fmtMoney(item.cost)}${editorTag('items', item.id, 'cost')}</span></div>
            <div><span class="text-slate-400 block">Price</span><span class="font-semibold text-slate-800">${fmtMoney(item.price)}${editorTag('items', item.id, 'price')}</span></div>
            <div><span class="text-slate-400 block">Value</span><span class="font-semibold text-slate-800">${fmtMoney((Number(item.qty) || 0) * (Number(item.cost) || 0))}</span></div>
            <div><span class="text-slate-400 block">Sold / Ret</span><span class="font-semibold text-slate-800">${escapeHtml(item.qtySold ?? 0)} / ${escapeHtml(item.qtyReturned ?? 0)}</span></div>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1">
            <button type="button" data-restock-id="${escapeHtml(item.id)}" class="open-restock-btn flex-1 text-xs font-semibold bg-slate-100 hover:bg-indigo-100 text-slate-700 py-2 rounded-lg transition">+/- Stock</button>
            <button type="button" data-edit-id="${escapeHtml(item.id)}" class="open-edit-btn flex-1 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 rounded-lg transition">Edit</button>
            <button type="button" data-delete-id="${escapeHtml(item.id)}" class="delete-item-btn flex-1 inline-flex items-center justify-center gap-1 text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 py-2 rounded-lg transition"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Delete</button>
          </div>
        </div>
      `;
    }).join('');
  }

  tbody.innerHTML = filtered.map(item => {
    const isOut = item.qty <= 0;
    const isLow = item.qty > 0 && item.qty <= item.reorderLevel;
    const statusBadge = isOut
      ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">Out of Stock</span>`
      : isLow
      ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Low Stock</span>`
      : `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">In Stock</span>`;

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 px-4">
          <div class="font-semibold text-slate-900">${escapeHtml(item.name)}${editorTag('items', item.id, 'name')}</div>
          <div class="text-xs text-slate-400">${escapeHtml(item.sku)} · ${item.type === 'raw' ? 'Raw Material' : 'Finished Good'}</div>
        </td>
        <td class="py-3.5 px-4">
          <div class="text-slate-800 text-xs font-medium">${escapeHtml(item.supplier || '—')}</div>
          <div class="text-xs text-slate-400">${escapeHtml(item.purchaseDate || '—')}</div>
        </td>
        <td class="py-3.5 px-4 text-xs text-slate-600">
          <span class="font-semibold text-slate-800">${escapeHtml(item.qtyPurchased ?? item.qty)}</span> in /
          <span class="font-semibold text-emerald-700">${escapeHtml(item.qtySold ?? 0)}</span> sold /
          <span class="font-semibold text-rose-600">${escapeHtml(item.qtyReturned ?? 0)}</span> ret
        </td>
        <td class="py-3.5 px-4 font-semibold text-slate-900">${escapeHtml(item.qty)} <span class="text-xs font-normal text-slate-500">${escapeHtml(item.unit)}</span>${editorTag('items', item.id, 'qty')}</td>
        <td class="py-3.5 px-4 text-slate-700">${fmtMoney(item.cost)}${editorTag('items', item.id, 'cost')}</td>
        <td class="py-3.5 px-4 text-slate-700">${fmtMoney(item.price)}${editorTag('items', item.id, 'price')}</td>
        <td class="py-3.5 px-4 font-semibold text-slate-900">${fmtMoney((Number(item.qty) || 0) * (Number(item.cost) || 0))}</td>
        <td class="py-3.5 px-4 text-xs font-medium text-slate-600">${escapeHtml(item.shipType || '—')}</td>
        <td class="py-3.5 px-4">${statusBadge}</td>
        <td class="py-3.5 px-4 text-right space-x-1 whitespace-nowrap">
          <button type="button" data-restock-id="${escapeHtml(item.id)}" class="open-restock-btn text-xs font-semibold bg-slate-100 hover:bg-indigo-100 hover:text-indigo-700 text-slate-700 px-2.5 py-1.5 rounded-lg transition">+/- Stock</button>
          <button type="button" data-edit-id="${escapeHtml(item.id)}" class="open-edit-btn text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg transition">Edit</button>
          <button type="button" data-delete-id="${escapeHtml(item.id)}" class="delete-item-btn inline-flex items-center gap-1 text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 px-2.5 py-1.5 rounded-lg transition"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Delete</button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderProduction() {
  const finishedGoods = state.items.filter(i => i.type === 'finished');
  const selectEl = document.getElementById('prodProductSelect');
  const prevVal = selectEl.value;
  selectEl.innerHTML = finishedGoods.length
    ? finishedGoods.map(fg => `<option value="${escapeHtml(fg.id)}">${escapeHtml(fg.name)} (In stock: ${escapeHtml(fg.qty)})</option>`).join('')
    : `<option value="">No finished products yet</option>`;
  if (prevVal && finishedGoods.some(fg => fg.id === prevVal)) selectEl.value = prevVal;

  updateProdMaterialsPreview();

  const runsEl = document.getElementById('productionRunsList');
  if (state.productionRuns.length === 0) {
    runsEl.innerHTML = `<p class="text-sm text-slate-400">No production runs yet.</p>`;
  } else {
    runsEl.innerHTML = state.productionRuns.map(run => {
      const prod = getItem(run.productId);
      const name = prod ? prod.name : 'Unknown Product';
      const isRunning = run.status === 'in_progress';
      return `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border ${isRunning ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200 bg-slate-50/50'}">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-bold text-slate-500">${escapeHtml(run.id)}</span>
              <span class="text-sm font-semibold text-slate-900">${escapeHtml(run.qty)}× ${escapeHtml(name)}</span>
              <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${isRunning ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}">
                ${isRunning ? 'In Progress' : 'Completed'}
              </span>
              ${editorTag('productionRuns', run.id, 'status')}
            </div>
            <p class="text-xs text-slate-500 mt-0.5">Started: ${escapeHtml(run.date)}</p>
          </div>
          ${isRunning ? `
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" data-complete-run="${escapeHtml(run.id)}" class="complete-run-btn text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg transition">Complete Run</button>
              <button type="button" data-cancel-run="${escapeHtml(run.id)}" class="cancel-run-btn text-xs font-semibold bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-slate-600 px-2.5 py-1.5 rounded-lg transition">Cancel</button>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  const recipesEl = document.getElementById('recipesGrid');
  const recipeEntries = Object.entries(state.recipes);
  if (recipeEntries.length === 0) {
    recipesEl.innerHTML = `<p class="text-sm text-slate-400">No product recipes defined yet.</p>`;
  } else {
    recipesEl.innerHTML = recipeEntries.map(([fgId, mats]) => {
      const fg = getItem(fgId);
      if (!fg) return '';
      const listHtml = mats.map(m => {
        const rm = getItem(m.itemId);
        return `<li class="flex justify-between text-xs text-slate-600"><span>${escapeHtml(rm ? rm.name : 'Missing')}</span><span class="font-semibold">${escapeHtml(m.qty)} ${escapeHtml(rm ? rm.unit : '')}</span></li>`;
      }).join('');
      return `
        <div class="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-2">
          <div class="font-semibold text-sm text-slate-900">${escapeHtml(fg.name)}${editorTag('recipes', fgId, 'recipe')}</div>
          <p class="text-xs text-slate-400">Materials per 1 ${escapeHtml(fg.unit)}:</p>
          <ul class="space-y-1 pt-1 border-t border-slate-200">${listHtml}</ul>
        </div>
      `;
    }).join('');
  }
}

function updateProdMaterialsPreview() {
  const fgId = document.getElementById('prodProductSelect').value;
  const qty = Math.max(1, Number(document.getElementById('prodQtyInput').value) || 1);
  const previewEl = document.getElementById('prodMaterialsPreview');
  const submitBtn = document.getElementById('startProdSubmitBtn');

  const recipe = state.recipes[fgId];
  if (!recipe || recipe.length === 0) {
    previewEl.innerHTML = `<p class="text-amber-700">No recipe found for this product. Click "New Product Recipe" to set one up.</p>`;
    submitBtn.disabled = true;
    return;
  }

  let allEnough = true;
  previewEl.innerHTML = recipe.map(req => {
    const rm = getItem(req.itemId);
    const needed = req.qty * qty;
    const have = rm ? rm.qty : 0;
    const ok = have >= needed;
    if (!ok) allEnough = false;
    return `
      <div class="flex items-center justify-between">
        <span class="text-slate-700">${escapeHtml(rm ? rm.name : 'Unknown')}: <strong>${escapeHtml(needed)} ${escapeHtml(rm ? rm.unit : '')}</strong></span>
        <span class="${ok ? 'text-emerald-700' : 'text-rose-600 font-semibold'}">
          ${ok ? `✓ ${escapeHtml(have)} available` : `✗ Only ${escapeHtml(have)} available`}
        </span>
      </div>
    `;
  }).join('');

  submitBtn.disabled = !allEnough;
}

function renderSales() {
  const finishedGoods = state.items.filter(i => i.type === 'finished');
  const selectEl = document.getElementById('saleProductSelect');
  const prevVal = selectEl.value;
  selectEl.innerHTML = finishedGoods.length
    ? finishedGoods.map(fg => `<option value="${escapeHtml(fg.id)}">${escapeHtml(fg.name)} — ${fmtMoney(fg.price)}</option>`).join('')
    : `<option value="">No finished products yet</option>`;
  if (prevVal && finishedGoods.some(fg => fg.id === prevVal)) selectEl.value = prevVal;

  updateSalePreview();

  document.getElementById('salesSummaryBadge').textContent = `${state.salesOrders.length} orders`;
  const tbody = document.getElementById('salesTableBody');
  const salesMobile = document.getElementById('salesMobileCards');
  if (state.salesOrders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-slate-400">No sales orders yet.</td></tr>`;
    if (salesMobile) salesMobile.innerHTML = `<p class="py-6 text-center text-sm text-slate-400">No sales orders yet.</p>`;
    return;
  }

  if (salesMobile) {
    salesMobile.innerHTML = state.salesOrders.map(order => {
      const prod = getItem(order.productId);
      const prodName = prod ? prod.name : 'Unknown Product';
      const isPending = order.status === 'pending';
      const canFulfill = prod && prod.qty >= order.qty;
      const badge = isPending
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">Pending</span>`
        : order.status === 'returned'
        ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800">Returned</span>`
        : `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">Fulfilled</span>`;
      return `
        <div class="p-4 space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="font-semibold text-slate-900 text-sm">${escapeHtml(order.id)} · ${escapeHtml(order.customer)}</div>
              <div class="text-xs text-slate-500">${escapeHtml(order.qty)}× ${escapeHtml(prodName)} · ${fmtMoney(order.qty * order.unitPrice)}${editorTag('salesOrders', order.id, 'unitPrice')}</div>
            </div>
            <div class="text-right">${badge}${editorTag('salesOrders', order.id, 'status')}</div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" data-receipt-id="${escapeHtml(order.id)}" class="open-receipt-btn flex-1 inline-flex items-center justify-center gap-1 text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 py-2 rounded-lg transition"><i data-lucide="receipt" class="w-3.5 h-3.5"></i> Bill Receipt</button>
            ${isPending ? `<button type="button" data-fulfill-id="${escapeHtml(order.id)}" class="fulfill-order-btn flex-1 text-xs font-semibold ${canFulfill ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'} py-2 rounded-lg transition">${canFulfill ? 'Fulfill' : 'Low Stock'}</button>` : order.status === 'fulfilled' ? `<button type="button" data-return-id="${escapeHtml(order.id)}" class="return-order-btn flex-1 text-xs font-semibold bg-slate-100 text-slate-700 py-2 rounded-lg transition">Return</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  tbody.innerHTML = state.salesOrders.map(order => {
    const prod = getItem(order.productId);
    const prodName = prod ? prod.name : 'Unknown Product';
    const isPending = order.status === 'pending';
    const canFulfill = prod && prod.qty >= order.qty;

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3 px-4 font-semibold text-slate-900">${escapeHtml(order.id)}<div class="text-xs font-normal text-slate-400">${escapeHtml(order.date)}</div></td>

        <td class="py-3 px-4 text-slate-700">${escapeHtml(order.customer)}</td>
        <td class="py-3 px-4 text-slate-700">${escapeHtml(order.qty)}× ${escapeHtml(prodName)}${editorTag('salesOrders', order.id, 'qty')}</td>
        <td class="py-3 px-4 font-semibold text-slate-900">${fmtMoney(order.qty * order.unitPrice)}${editorTag('salesOrders', order.id, 'unitPrice')}</td>
        <td class="py-3 px-4">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${isPending ? 'bg-amber-100 text-amber-800' : order.status === 'returned' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}">
            ${isPending ? 'Pending' : order.status === 'returned' ? 'Returned' : 'Fulfilled'}
          </span>
          ${editorTag('salesOrders', order.id, 'status')}
        </td>
        <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
          <button type="button" data-receipt-id="${escapeHtml(order.id)}" class="open-receipt-btn inline-flex items-center gap-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-lg transition"><i data-lucide="receipt" class="w-3.5 h-3.5"></i> Receipt</button>
          ${isPending ? `
            <button type="button" data-fulfill-id="${escapeHtml(order.id)}" class="fulfill-order-btn text-xs font-semibold ${canFulfill ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-amber-100 text-amber-800 hover:bg-amber-200'} px-3 py-1.5 rounded-lg transition">
              ${canFulfill ? 'Fulfill Order' : 'Low Stock'}
            </button>
          ` : order.status === 'fulfilled' ? `<button type="button" data-return-id="${escapeHtml(order.id)}" class="return-order-btn text-xs font-semibold bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 px-2.5 py-1.5 rounded-lg transition">Return</button>` : `<span class="text-xs text-slate-400">Refunded</span>`}
        </td>
      </tr>
    `;
  }).join('');
}

function updateSalePreview() {
  const fg = getItem(document.getElementById('saleProductSelect').value);
  const qty = Math.max(1, Number(document.getElementById('saleQtyInput').value) || 1);
  const availEl = document.getElementById('saleAvailStock');
  const totalEl = document.getElementById('saleOrderTotal');
  if (!fg) {
    availEl.textContent = '0';
    totalEl.textContent = fmtMoney(0);
    return;
  }
  availEl.textContent = `${fg.qty} ${fg.unit}`;
  availEl.className = fg.qty >= qty ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700';
  totalEl.textContent = fmtMoney(fg.price * qty);
}

function formatMonthLabel(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return 'Unassigned';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function renderExpensesAndAds() {
  const expTbody = document.getElementById('expensesTableBody');
  const expenses = (state.expenses || []).map(e => ({
    ...e,
    month: e.month || new Date().toISOString().slice(0, 7)
  }));

  // Default month inputs to current month if empty
  const monthInput = document.getElementById('expMonthInput');
  if (monthInput && !monthInput.value) {
    monthInput.value = new Date().toISOString().slice(0, 7);
  }
  const adMonthInput = document.getElementById('adMonthInput');
  if (adMonthInput && !adMonthInput.value) {
    adMonthInput.value = new Date().toISOString().slice(0, 7);
  }
  const expProductSelect = document.getElementById('expProductSelect');
  if (expProductSelect) {
    expProductSelect.innerHTML = productOptionsHtml(expProductSelect.value || '');
  }
  const adProductSelect = document.getElementById('adProdSelect');
  if (adProductSelect) {
    adProductSelect.innerHTML = productOptionsHtml(adProductSelect.value || '');
  }

  // Compute monthly totals
  const byMonth = {};
  expenses.forEach(e => {
    const month = monthOf(e.month) || new Date().toISOString().slice(0, 7);
    byMonth[month] = (byMonth[month] || 0) + expenseAmount(e);
  });
  const months = Object.keys(byMonth).sort().reverse();

  const filterEl = document.getElementById('expenseMonthFilter');
  if (filterEl) {
    filterEl.innerHTML = `<option value="all">All Months</option>` +
      months.map(m => `<option value="${escapeHtml(m)}" ${expenseMonthFilter === m ? 'selected' : ''}>${escapeHtml(formatMonthLabel(m))}</option>`).join('');
  }

  const summaryEl = document.getElementById('monthlyExpenseSummary');
  if (summaryEl) {
    if (months.length === 0) {
      summaryEl.innerHTML = '';
    } else {
      summaryEl.innerHTML = months.map(m => `
        <button type="button" data-exp-month="${escapeHtml(m)}" class="exp-month-pill text-xs px-2.5 py-1 rounded-lg border transition ${expenseMonthFilter === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">
          ${escapeHtml(formatMonthLabel(m))}: <strong>${fmtMoney(byMonth[m])}</strong>
        </button>
      `).join('');
    }
  }

  const visibleExpenses = expenseMonthFilter === 'all'
    ? expenses
    : expenses.filter(e => e.month === expenseMonthFilter);

  const totalExp = visibleExpenses.reduce((s, e) => s + expenseAmount(e), 0);
  document.getElementById('expenseTotalBadge').textContent = fmtMoney(totalExp);

  if (visibleExpenses.length === 0) {
    expTbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400">No expenses logged for this period.</td></tr>`;
  } else {
    expTbody.innerHTML = visibleExpenses.map(e => `
      <tr class="hover:bg-slate-50">
        <td class="py-2.5 px-3">
          <div class="font-medium text-slate-800">${escapeHtml(e.category)}${editorTag('expenses', e.id, 'category')}</div>
          <div class="text-xs text-slate-400">${escapeHtml(formatMonthLabel(e.month))}${editorTag('expenses', e.id, 'month')}</div>
        </td>
        <td class="py-2.5 px-3">
          <select class="exp-product-select text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white max-w-[180px]" data-exp-id="${escapeHtml(e.id)}">
            ${productOptionsHtml(resolveExpenseProductId(e))}
          </select>
          ${editorTag('expenses', e.id, 'productId')}
        </td>
        <td class="py-2.5 px-3 text-right font-semibold text-slate-900">${fmtMoney(expenseAmount(e))}${editorTag('expenses', e.id, 'amount')}</td>
        <td class="py-2.5 px-3 text-right">
          <button type="button" data-del-exp="${escapeHtml(e.id)}" class="del-exp-btn text-xs text-rose-600 hover:underline">Remove</button>
        </td>
      </tr>
    `).join('');
  }

  const adsTbody = document.getElementById('adsTableBody');
  const ads = state.ads || [];
  if (ads.length === 0) {
    adsTbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-400">No ad campaigns logged yet.</td></tr>`;
  } else {
    adsTbody.innerHTML = ads.map(a => {
      const clicks = Number(a.clicks) || 0;
      const spend = Number(a.spend) || 0;
      const orders = Number(a.orders) || 0;
      const sales = Number(a.sales) || 0;
      const cpc = clicks > 0 ? (spend / clicks) : 0;
      const acos = sales > 0 ? ((spend / sales) * 100) : 0;
      const month = deriveAdMonth(a);
      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-3">
            <div class="font-semibold text-slate-900">${escapeHtml(a.product)}${editorTag('ads', a.id, 'product')}</div>
            <div class="text-xs text-slate-400">${escapeHtml(a.date)} · ${escapeHtml(a.adType)}</div>
            <select class="ad-product-select mt-1 text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white max-w-[180px]" data-ad-id="${escapeHtml(a.id)}">
              ${productOptionsHtml(resolveAdProductId(a))}
            </select>
            ${editorTag('ads', a.id, 'productId')}
          </td>
          <td class="py-2.5 px-3">
            <input type="month" value="${escapeHtml(month)}" class="ad-month-input text-xs border border-slate-200 rounded-lg px-2 py-1" data-ad-id="${escapeHtml(a.id)}" />
            ${editorTag('ads', a.id, 'month')}
          </td>
          <td class="py-2.5 px-3 text-slate-700">${escapeHtml(clicks)} clicks<div class="text-xs text-slate-400">CPC: ${fmtMoney(cpc)}</div></td>
          <td class="py-2.5 px-3 font-semibold text-slate-900">${fmtMoney(spend)}${editorTag('ads', a.id, 'spend')}</td>
          <td class="py-2.5 px-3 text-slate-700">${escapeHtml(orders)} orders<div class="text-xs text-emerald-700 font-semibold">${fmtMoney(sales)}${editorTag('ads', a.id, 'sales')}</div></td>
          <td class="py-2.5 px-3 font-semibold ${acos > 100 ? 'text-rose-600' : 'text-emerald-700'}">${acos.toFixed(1)}%</td>
          <td class="py-2.5 px-3 text-right">
            <button type="button" data-del-ad="${escapeHtml(a.id)}" class="del-ad-btn text-xs text-rose-600 hover:underline">Remove</button>
          </td>
        </tr>
      `;
    }).join('');
  }
}

function renderResearch() {
  const tbody = document.getElementById('researchTableBody');
  const rows = state.research || [];
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">No product research entries yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(r => {
    const margin = (Number(r.sellingPrice) || 0) - (Number(r.sourcingCost) || 0);
    const safeLink = r.link && /^https?:\/\//i.test(r.link) ? r.link : '';
    return `
      <tr class="hover:bg-slate-50">
        <td class="py-3 px-4">
          <div class="font-semibold text-slate-900">
            ${safeLink ? `<a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:underline">${escapeHtml(r.name)}</a>` : escapeHtml(r.name)}
          </div>
          <div class="text-xs text-slate-400">${escapeHtml(r.category || 'Uncategorized')}</div>
        </td>
        <td class="py-3 px-4 text-slate-700">${fmtMoney(r.sellingPrice)}${editorTag('research', r.id, 'sellingPrice')}</td>
        <td class="py-3 px-4 text-slate-700">${fmtMoney(r.sourcingCost)}${editorTag('research', r.id, 'sourcingCost')}</td>
        <td class="py-3 px-4 font-semibold ${margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}">${fmtMoney(margin)}</td>
        <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(r.monthlySales || 0)} / mo · ${escapeHtml(r.reviews || 0)} rev</td>
        <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(r.competition || '—')} · ${escapeHtml(r.supplier || '—')}</td>
        <td class="py-3 px-4 text-right">
          <button type="button" data-del-res="${escapeHtml(r.id)}" class="del-res-btn text-xs text-rose-600 hover:underline">Remove</button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderReports() {
  const productFilterEl = document.getElementById('reportProductFilter');
  const monthFilterEl = document.getElementById('reportMonthFilter');
  if (!productFilterEl || !monthFilterEl) return;

  const data = buildReportData();
  const months = data.months;

  if (reportProductFilter !== 'all' && reportProductFilter !== '' && !getItem(reportProductFilter)) {
    reportProductFilter = 'all';
  }
  if (reportMonthFilter !== 'all' && !months.includes(reportMonthFilter)) {
    reportMonthFilter = 'all';
  }

  const productOptions = [`<option value="all"${reportProductFilter === 'all' ? ' selected' : ''}>All products</option>`];
  for (const item of state.items || []) {
    productOptions.push(`<option value="${escapeHtml(item.id)}"${reportProductFilter === item.id ? ' selected' : ''}>${escapeHtml(item.name)}</option>`);
  }
  productOptions.push(`<option value=""${reportProductFilter === '' ? ' selected' : ''}>Unassigned / general</option>`);
  productFilterEl.innerHTML = productOptions.join('');

  monthFilterEl.innerHTML = `<option value="all"${reportMonthFilter === 'all' ? ' selected' : ''}>All months</option>` +
    months.map((month) =>
      `<option value="${escapeHtml(month)}"${reportMonthFilter === month ? ' selected' : ''}>${escapeHtml(formatMonthLabel(month))}</option>`
    ).join('');

  const filteredRows = data.rows.filter((row) => {
    if (reportProductFilter !== 'all' && row.productId !== reportProductFilter) return false;
    if (reportMonthFilter !== 'all' && row.month !== reportMonthFilter) return false;
    return true;
  });

  const totals = filteredRows.reduce((acc, row) => {
    acc.revenue += row.revenue;
    acc.expenditure += row.expenditure;
    acc.adSpend += row.adSpend;
    return acc;
  }, { revenue: 0, expenditure: 0, adSpend: 0 });

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  setText('reportKpiSales', fmtMoney(totals.revenue));
  setText('reportKpiExpenditure', fmtMoney(totals.expenditure));
  setText('reportKpiAdSpend', fmtMoney(totals.adSpend));
  setText('reportKpiNet', fmtMoney(totals.revenue - totals.expenditure));

  const matrixMonths = reportMonthFilter === 'all' ? months : [reportMonthFilter];
  let matrixItems = state.items || [];
  if (reportProductFilter !== 'all' && reportProductFilter !== '') {
    matrixItems = matrixItems.filter((item) => item.id === reportProductFilter);
  }
  const showUnassigned = (reportProductFilter === 'all' || reportProductFilter === '') &&
    data.rows.some((row) => row.productId === '');
  const rowMap = new Map(data.rows.map((row) => [`${row.productId}|${row.month}`, row]));

  const matrixHead = document.getElementById('reportMatrixHead');
  const matrixBody = document.getElementById('reportMatrixBody');
  if (matrixHead && matrixBody) {
    matrixHead.innerHTML = `<tr class="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
      <th class="py-3 px-4 sticky left-0 bg-slate-50">Product</th>
      ${matrixMonths.map((month) =>
        `<th class="py-3 px-4 text-right whitespace-nowrap">${escapeHtml(formatMonthLabel(month))}</th>`
      ).join('')}
    </tr>`;

    const matrixRows = [];
    for (const item of matrixItems) {
      const cells = matrixMonths.map((month) => {
        const row = rowMap.get(`${item.id}|${month}`) || { revenue: 0, expenditure: 0 };
        return `<td class="py-3 px-4 text-right align-top whitespace-nowrap">
          <div class="report-cell-sales text-xs">Sale: ${fmtMoney(row.revenue)}</div>
          <div class="report-cell-expense text-xs">Exp: ${fmtMoney(row.expenditure)}</div>
        </td>`;
      }).join('');
      matrixRows.push(`<tr class="border-b border-slate-100">
        <td class="py-3 px-4 sticky left-0 bg-white">
          <div class="font-semibold text-slate-900 text-sm">${escapeHtml(item.name)}</div>
          <div class="text-xs text-slate-400">${escapeHtml(item.sku || '')}</div>
        </td>${cells}</tr>`);
    }
    if (showUnassigned) {
      const cells = matrixMonths.map((month) => {
        const row = rowMap.get(`|${month}`) || { revenue: 0, expenditure: 0 };
        return `<td class="py-3 px-4 text-right align-top whitespace-nowrap">
          <div class="report-cell-sales text-xs">Sale: ${fmtMoney(row.revenue)}</div>
          <div class="report-cell-expense text-xs">Exp: ${fmtMoney(row.expenditure)}</div>
        </td>`;
      }).join('');
      matrixRows.push(`<tr class="border-b border-slate-100">
        <td class="py-3 px-4 sticky left-0 bg-white">
          <div class="font-semibold text-slate-900 text-sm">Unassigned / general</div>
          <div class="text-xs text-slate-400">Expenses &amp; ads without a product</div>
        </td>${cells}</tr>`);
    }
    matrixBody.innerHTML = matrixRows.length
      ? matrixRows.join('')
      : `<tr><td colspan="${matrixMonths.length + 1}" class="py-6 text-center text-sm text-slate-400">No products yet.</td></tr>`;
  }

  const detailBody = document.getElementById('reportDetailBody');
  const detailRows = filteredRows.filter((row) =>
    row.units > 0 || row.revenue > 0 || row.expenditure > 0 ||
    row.adSpend > 0 || row.adSales > 0 || row.adClicks > 0 || row.adOrders > 0
  );
  if (detailBody) {
    if (detailRows.length === 0) {
      detailBody.innerHTML = `<tr><td colspan="11" class="py-8 text-center text-sm text-slate-400">No sales, expenses or ad spend for the selected filters yet.</td></tr>`;
    } else {
      detailBody.innerHTML = detailRows.map((row) => `
        <tr class="border-b border-slate-100 hover:bg-slate-50">
          <td class="py-3 px-4">
            <div class="font-semibold text-slate-900 text-sm">${escapeHtml(row.productName)}</div>
            ${row.currentCost ? `<div class="text-xs text-slate-400">Cost/unit: ${fmtMoney(row.currentCost)}</div>` : ''}
          </td>
          <td class="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">${escapeHtml(formatMonthLabel(row.month))}</td>
          <td class="py-3 px-4 text-sm text-slate-700">${escapeHtml(row.units)}</td>
          <td class="py-3 px-4 text-sm font-semibold text-slate-900">${fmtMoney(row.revenue)}</td>
          <td class="py-3 px-4 text-sm text-slate-700">${fmtMoney(row.avgPrice)}</td>
          <td class="py-3 px-4">${priceMixHtml(row.priceMix)}</td>
          <td class="py-3 px-4 text-sm text-slate-700">${fmtMoney(row.adSpend)}</td>
          <td class="py-3 px-4 text-sm text-slate-700">${fmtMoney(row.adSales)}</td>
          <td class="py-3 px-4 text-sm font-semibold text-rose-700">${fmtMoney(row.expenditure)}</td>
          <td class="py-3 px-4 text-sm font-semibold ${row.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${fmtMoney(row.net)}</td>
          <td class="py-3 px-4">${editorTagFromInfo(row.editor) || '<span class="text-xs text-slate-400">—</span>'}</td>
        </tr>
      `).join('');
    }
  }

  renderReportChart(filteredRows, matrixMonths);
}

function renderReportChart(rows, months) {
  const canvas = document.getElementById('reportChart');
  if (!canvas || typeof Chart === 'undefined') return;

  const byMonth = new Map();
  for (const row of rows) {
    if (!byMonth.has(row.month)) byMonth.set(row.month, { revenue: 0, expenditure: 0, adSpend: 0 });
    const bucket = byMonth.get(row.month);
    bucket.revenue += row.revenue;
    bucket.expenditure += row.expenditure;
    bucket.adSpend += row.adSpend;
  }

  const labels = months.map((month) => formatMonthLabel(month));
  const revenue = months.map((month) => (byMonth.get(month) || {}).revenue || 0);
  const expenditure = months.map((month) => (byMonth.get(month) || {}).expenditure || 0);
  const adSpend = months.map((month) => (byMonth.get(month) || {}).adSpend || 0);

  if (reportChartInstance) reportChartInstance.destroy();
  reportChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Sales', data: revenue, backgroundColor: '#10b981', borderRadius: 6 },
        { label: 'Expenditure', data: expenditure, backgroundColor: '#f43f5e', borderRadius: 6 },
        { label: 'Ad Spend', data: adSpend, backgroundColor: '#f59e0b', borderRadius: 6 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            label: (context) => `${context.dataset.label}: ${fmtMoney(context.raw)}`
          }
        }
      },
      scales: {
        y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
        x: { grid: { display: false } }
      }
    }
  });
}

// Event Listeners
document.getElementById('backBtn').addEventListener('click', () => {
  if (tabHistory.length <= 1) return;
  tabHistory.pop();
  const prevTab = tabHistory[tabHistory.length - 1] || 'overview';
  switchTab(prevTab, false);
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('currencySelect').addEventListener('change', (e) => {
  state.currency = e.target.value;
  saveState();
  renderAll();
});

document.getElementById('quickAddStockBtn').addEventListener('click', () => openItemModal());
document.getElementById('openAddItemBtn').addEventListener('click', () => openItemModal());
document.getElementById('quickStartProdBtn').addEventListener('click', () => switchTab('production'));
document.getElementById('quickNewSaleBtn').addEventListener('click', () => switchTab('sales'));
document.getElementById('autoRestockAllBtn').addEventListener('click', () => {
  const lowItems = state.items.filter(i => i.qty <= i.reorderLevel);
  if (lowItems.length === 0) return;
  let totalRestocked = 0;
  lowItems.forEach(item => {
    const target = Math.max(item.reorderLevel * 2, item.reorderLevel + 10);
    const addQty = target - item.qty;
    if (addQty > 0) {
      item.qty += addQty;
      item.qtyPurchased = (item.qtyPurchased || 0) + addQty;
      if (item.cost > 0) {
        state.expenses.push({
          id: 'exp-' + Date.now() + '-' + item.id,
          category: `AUTO-RESTOCK: ${item.name} (${addQty} ${item.unit})`,
          amount: Number((addQty * item.cost).toFixed(2)),
          month: new Date().toISOString().slice(0, 7),
          productId: item.id,
          itemId: item.id,
          source: 'auto-restock',
          qty: addQty
        });
      }
      totalRestocked++;
    }
  });
  addActivity(`Auto-restocked ${totalRestocked} low-stock item(s) & logged expenses`, 'stock');
  showToast(`Auto-restocked ${totalRestocked} item(s)!`);
  saveState();
  renderAll();
});

document.getElementById('viewAllLowStockBtn').addEventListener('click', () => {
  invFilter = 'low';
  updateFilterButtons();
  switchTab('inventory');
});

function updateFilterButtons() {
  document.querySelectorAll('.inv-filter-btn').forEach(b => {
    if (b.dataset.filter === invFilter) {
      b.className = 'inv-filter-btn bg-slate-900 text-white px-3 py-1.5 rounded-lg text-xs font-medium transition';
    } else {
      b.className = 'inv-filter-btn bg-slate-100 text-slate-700 hover:bg-slate-200 px-3 py-1.5 rounded-lg text-xs font-medium transition';
    }
  });
}

document.getElementById('inventoryFilterGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('.inv-filter-btn');
  if (!btn) return;
  invFilter = btn.dataset.filter;
  updateFilterButtons();
  renderInventory();
});

document.getElementById('inventorySearch').addEventListener('input', (e) => {
  invSearch = e.target.value.trim();
  renderInventory();
});

function closeAllModals() {
  document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.add('hidden'));
}
document.querySelectorAll('.close-modal').forEach(btn => btn.addEventListener('click', closeAllModals));

function openItemModal(item = null) {
  document.getElementById('itemModalTitle').textContent = item ? 'Edit Item' : 'Add Inventory Item';
  document.getElementById('editItemId').value = item ? item.id : '';
  document.getElementById('itemNameInput').value = item ? item.name : '';
  document.getElementById('itemSkuInput').value = item ? item.sku : '';
  document.getElementById('itemTypeSelect').value = item ? item.type : 'finished';
  document.getElementById('itemSupplierInput').value = item ? (item.supplier || '') : '';
  document.getElementById('itemDateInput').value = item ? (item.purchaseDate || '') : new Date().toISOString().slice(0, 10);
  document.getElementById('itemShipTypeInput').value = item ? (item.shipType || '') : 'EASY SHIP';
  document.getElementById('itemPurchasedInput').value = item ? (item.qtyPurchased ?? item.qty) : 50;
  document.getElementById('itemSoldInput').value = item ? (item.qtySold ?? 0) : 0;
  document.getElementById('itemReturnedInput').value = item ? (item.qtyReturned ?? 0) : 0;
  document.getElementById('itemQtyInput').value = item ? item.qty : 50;
  document.getElementById('itemUnitInput').value = item ? item.unit : 'pcs';
  document.getElementById('itemReorderInput').value = item ? item.reorderLevel : 15;
  document.getElementById('itemCostInput').value = item ? item.cost : 50;
  document.getElementById('itemPriceInput').value = item ? item.price : 0;
  document.getElementById('modalDeleteItemBtn').classList.toggle('hidden', !item);
  document.getElementById('itemAutoExpenseRow').classList.toggle('hidden', !!item);
  document.getElementById('itemAutoExpense').checked = true;
  document.getElementById('itemModal').classList.remove('hidden');
}

function syncItemModalStock() {
  const p = Math.max(0, Number(document.getElementById('itemPurchasedInput').value) || 0);
  const s = Math.max(0, Number(document.getElementById('itemSoldInput').value) || 0);
  const r = Math.max(0, Number(document.getElementById('itemReturnedInput').value) || 0);
  document.getElementById('itemQtyInput').value = Math.max(0, p - s + r);
}
['itemPurchasedInput', 'itemSoldInput', 'itemReturnedInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', syncItemModalStock);
});

document.getElementById('itemForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('editItemId').value;
  const payload = {
    name: document.getElementById('itemNameInput').value.trim(),
    sku: document.getElementById('itemSkuInput').value.trim(),
    type: document.getElementById('itemTypeSelect').value,
    supplier: document.getElementById('itemSupplierInput').value.trim(),
    purchaseDate: document.getElementById('itemDateInput').value,
    shipType: document.getElementById('itemShipTypeInput').value.trim(),
    qtyPurchased: Math.max(0, Number(document.getElementById('itemPurchasedInput').value) || 0),
    qtySold: Math.max(0, Number(document.getElementById('itemSoldInput').value) || 0),
    qtyReturned: Math.max(0, Number(document.getElementById('itemReturnedInput').value) || 0),
    qty: Math.max(0, Number(document.getElementById('itemQtyInput').value) || 0),
    unit: document.getElementById('itemUnitInput').value.trim() || 'pcs',
    reorderLevel: Math.max(0, Number(document.getElementById('itemReorderInput').value) || 0),
    cost: Math.max(0, Number(document.getElementById('itemCostInput').value) || 0),
    price: Math.max(0, Number(document.getElementById('itemPriceInput').value) || 0)
  };
  if (id) {
    const idx = state.items.findIndex(i => i.id === id);
    if (idx !== -1) {
      const previous = state.items[idx];
      state.items[idx] = { ...previous, ...payload };
      // If the recorded purchase quantity changed, move the linked initial
      // purchase expense by the same delta. Restock expenses keep their own
      // quantities, so nothing is double counted.
      const qtyDelta = payload.qtyPurchased - (Number(previous.qtyPurchased) || 0);
      if (qtyDelta !== 0) {
        const purchaseExpenses = (state.expenses || []).filter((expense) =>
          expense.itemId === id && expense.source === 'purchase');
        if (purchaseExpenses.length === 1) {
          const expense = purchaseExpenses[0];
          expense.qty = Math.max(0, (Number(expense.qty) || 0) + qtyDelta);
        }
      }
      // Pending orders follow the current selling price; fulfilled/returned
      // orders keep their historical price so price distribution stays intact.
      if (payload.price !== (Number(previous.price) || 0)) {
        for (const order of state.salesOrders || []) {
          if (order.productId === id && order.status === 'pending') {
            order.unitPrice = payload.price;
          }
        }
      }
      recomputeInventoryAmounts();
    }
    addActivity(`Updated ${payload.name}`);
    showToast(`Updated ${payload.name}`);
  } else {
    const newId = (payload.type === 'raw' ? 'rm-' : 'fg-') + Date.now();
    state.items.push({ id: newId, ...payload });
    const autoExp = document.getElementById('itemAutoExpense').checked;
    const purchaseQty = payload.qtyPurchased > 0 ? payload.qtyPurchased : payload.qty;
    const expCost = Number((purchaseQty * payload.cost).toFixed(2));
    if (autoExp && expCost > 0) {
      const expMonth = (payload.purchaseDate || new Date().toISOString().slice(0, 10)).slice(0, 7);
      state.expenses.unshift({
        id: 'exp-' + Date.now(),
        category: `PURCHASE: ${payload.name} (${purchaseQty} ${payload.unit})`,
        amount: expCost,
        month: expMonth,
        productId: newId,
        itemId: newId,
        source: 'purchase',
        qty: purchaseQty
      });
      addActivity(`Added ${payload.name} & auto-logged ${fmtMoney(expCost)} to ${formatMonthLabel(expMonth)} expenses`);
      showToast(`Added ${payload.name} & recorded expense!`);
    } else {
      addActivity(`Added ${payload.name} (${payload.qty} ${payload.unit})`);
      showToast(`Added ${payload.name}`);
    }
    recomputeInventoryAmounts();
  }
  saveState();
  closeAllModals();
  renderAll();
});

// Delegated clicks
document.addEventListener('click', (e) => {
  const restockBtn = e.target.closest('.open-restock-btn');
  if (restockBtn) {
    const item = getItem(restockBtn.dataset.restockId);
    if (!item) return;
    document.getElementById('restockItemId').value = item.id;
    document.getElementById('restockItemLabel').textContent = `${item.name} (Currently: ${item.qty} ${item.unit})`;
    document.getElementById('restockDeltaInput').value = 20;
    document.getElementById('restockModal').classList.remove('hidden');
    return;
  }

  const editBtn = e.target.closest('.open-edit-btn');
  if (editBtn) {
    const item = getItem(editBtn.dataset.editId);
    if (item) openItemModal(item);
    return;
  }

  const delBtn = e.target.closest('.delete-item-btn');
  if (delBtn) {
    openDeleteItemModal(delBtn.dataset.deleteId);
    return;
  }

  const completeRunBtn = e.target.closest('.complete-run-btn');
  if (completeRunBtn) {
    const run = state.productionRuns.find(r => r.id === completeRunBtn.dataset.completeRun);
    if (!run || run.status !== 'in_progress') return;
    run.status = 'completed';
    const fg = getItem(run.productId);
    if (fg) fg.qty += run.qty;
    addActivity(`Completed ${run.id}: +${run.qty} ${fg ? fg.name : 'units'} added to stock`, 'prod');
    showToast(`Completed ${run.id}!`);
    saveState();
    renderAll();
    return;
  }

  const cancelRunBtn = e.target.closest('.cancel-run-btn');
  if (cancelRunBtn) {
    const runId = cancelRunBtn.dataset.cancelRun;
    const run = state.productionRuns.find(r => r.id === runId);
    if (!run || run.status !== 'in_progress') return;
    const recipe = state.recipes[run.productId] || [];
    recipe.forEach(req => {
      const rm = getItem(req.itemId);
      if (rm) rm.qty += req.qty * run.qty;
    });
    state.productionRuns = state.productionRuns.filter(r => r.id !== runId);
    addActivity(`Cancelled ${runId} and returned raw materials`, 'prod');
    showToast(`Cancelled ${runId}`, 'warning');
    saveState();
    renderAll();
    return;
  }

  const fulfillBtn = e.target.closest('.fulfill-order-btn');
  if (fulfillBtn) {
    const order = state.salesOrders.find(o => o.id === fulfillBtn.dataset.fulfillId);
    if (!order || order.status !== 'pending') return;
    const fg = getItem(order.productId);
    if (!fg || fg.qty < order.qty) {
      showToast(`Not enough ${fg ? fg.name : 'stock'}!`, 'error');
      return;
    }
    fg.qty -= order.qty;
    fg.qtySold = (fg.qtySold || 0) + order.qty;
    order.status = 'fulfilled';
    addActivity(`Fulfilled ${order.id} for ${order.customer} (-${order.qty} ${fg.name})`, 'sale');
    showToast(`Order ${order.id} fulfilled!`);
    saveState();
    renderAll();
    return;
  }

  const receiptBtn = e.target.closest('.open-receipt-btn');
  if (receiptBtn) {
    openReceiptModal(receiptBtn.dataset.receiptId);
    return;
  }

  const returnBtn = e.target.closest('.return-order-btn');
  if (returnBtn) {
    const order = state.salesOrders.find(o => o.id === returnBtn.dataset.returnId);
    if (!order || order.status !== 'fulfilled') return;
    const fg = getItem(order.productId);
    if (fg) {
      fg.qty += order.qty;
      fg.qtyReturned = (fg.qtyReturned || 0) + order.qty;
    }
    order.status = 'returned';
    addActivity(`Returned ${order.id} from ${order.customer} (+${order.qty} ${fg ? fg.name : 'units'})`, 'sale');
    showToast(`Order ${order.id} marked returned & stock restored`);
    saveState();
    renderAll();
    return;
  }

  const delExpBtn = e.target.closest('.del-exp-btn');
  if (delExpBtn) {
    state.expenses = (state.expenses || []).filter(x => x.id !== delExpBtn.dataset.delExp);
    saveState();
    renderAll();
    return;
  }

  const delAdBtn = e.target.closest('.del-ad-btn');
  if (delAdBtn) {
    state.ads = (state.ads || []).filter(x => x.id !== delAdBtn.dataset.delAd);
    saveState();
    renderAll();
    return;
  }

  const delResBtn = e.target.closest('.del-res-btn');
  if (delResBtn) {
    state.research = (state.research || []).filter(x => x.id !== delResBtn.dataset.delRes);
    saveState();
    renderAll();
  }
});

document.getElementById('restockForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('restockItemId').value;
  const delta = Number(document.getElementById('restockDeltaInput').value) || 0;
  const item = getItem(id);
  if (!item) return;
  item.qty = Math.max(0, item.qty + delta);
  if (delta > 0) {
    item.qtyPurchased = (item.qtyPurchased || 0) + delta;
    if (document.getElementById('restockAutoExpense').checked && item.cost > 0) {
      state.expenses.push({
        id: 'exp-' + Date.now(),
        category: `RESTOCK: ${item.name} (${delta} ${item.unit})`,
        amount: Number((delta * item.cost).toFixed(2)),
        month: new Date().toISOString().slice(0, 7),
        productId: item.id,
        itemId: item.id,
        source: 'restock',
        qty: delta
      });
    }
  }
  addActivity(`Adjusted ${item.name}: ${delta >= 0 ? '+' + delta : delta} ${item.unit}`, 'stock');
  showToast(`Stock updated for ${item.name}`);
  saveState();
  closeAllModals();
  renderAll();
});

// Production Form
document.getElementById('prodProductSelect').addEventListener('change', updateProdMaterialsPreview);
document.getElementById('prodQtyInput').addEventListener('input', updateProdMaterialsPreview);

document.getElementById('startProdForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const fgId = document.getElementById('prodProductSelect').value;
  const qty = Math.max(1, Number(document.getElementById('prodQtyInput').value) || 1);
  const recipe = state.recipes[fgId];
  if (!recipe) return;

  for (const req of recipe) {
    const rm = getItem(req.itemId);
    if (!rm || rm.qty < req.qty * qty) {
      showToast('Insufficient raw materials!', 'error');
      return;
    }
  }
  recipe.forEach(req => {
    const rm = getItem(req.itemId);
    rm.qty = Number((rm.qty - req.qty * qty).toFixed(2));
  });
  const fg = getItem(fgId);
  const runId = 'PR-' + (101 + state.productionRuns.length);
  state.productionRuns.unshift({ id: runId, productId: fgId, qty, status: 'in_progress', date: new Date().toISOString().slice(0, 10) });
  addActivity(`Started ${runId}: ${qty}× ${fg ? fg.name : 'product'}`, 'prod');
  showToast(`Started ${runId}!`);
  saveState();
  renderAll();
});

function addRecipeRow(selectedId = '', qty = 1) {
  const raws = state.items.filter(i => i.type === 'raw');
  const container = document.getElementById('recipeRowsContainer');
  const row = document.createElement('div');
  row.className = 'flex items-center gap-2 recipe-row';
  row.innerHTML = `
    <select class="recipe-mat-select flex-1 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
      ${raws.map(r => `<option value="${escapeHtml(r.id)}" ${r.id === selectedId ? 'selected' : ''}>${escapeHtml(r.name)} (${escapeHtml(r.unit)})</option>`).join('')}
    </select>
    <input type="number" min="0.1" step="0.1" value="${escapeHtml(qty)}" class="recipe-mat-qty w-20 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs" />
    <button type="button" class="remove-recipe-row text-rose-500 hover:text-rose-700 text-xs font-bold px-1.5">✕</button>
  `;
  row.querySelector('.remove-recipe-row').addEventListener('click', () => row.remove());
  container.appendChild(row);
}

document.getElementById('openNewRecipeBtn').addEventListener('click', () => {
  const finishedGoods = state.items.filter(i => i.type === 'finished');
  const sel = document.getElementById('recipeProductSelect');
  sel.innerHTML = finishedGoods.map(fg => `<option value="${escapeHtml(fg.id)}">${escapeHtml(fg.name)}</option>`).join('');
  document.getElementById('recipeRowsContainer').innerHTML = '';
  addRecipeRow();
  document.getElementById('recipeModal').classList.remove('hidden');
});

document.getElementById('addRecipeRowBtn').addEventListener('click', () => addRecipeRow());

document.getElementById('recipeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const fgId = document.getElementById('recipeProductSelect').value;
  const rows = Array.from(document.querySelectorAll('#recipeRowsContainer .recipe-row'));
  const mats = rows.map(r => ({
    itemId: r.querySelector('.recipe-mat-select').value,
    qty: Math.max(0.1, Number(r.querySelector('.recipe-mat-qty').value) || 1)
  }));
  if (mats.length === 0) {
    showToast('Add at least one raw material.', 'error');
    return;
  }
  state.recipes[fgId] = mats;
  showToast('Recipe saved!');
  saveState();
  closeAllModals();
  renderAll();
});

// Sales Form
document.getElementById('saleProductSelect').addEventListener('change', updateSalePreview);
document.getElementById('saleQtyInput').addEventListener('input', updateSalePreview);

document.getElementById('createSaleForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const customer = document.getElementById('saleCustomerInput').value.trim();
  const productId = document.getElementById('saleProductSelect').value;
  const qty = Math.max(1, Number(document.getElementById('saleQtyInput').value) || 1);
  const fg = getItem(productId);
  if (!fg) { showToast('Add a Finished Good in Inventory first', 'error'); return; }

  const orderId = 'SO-' + (501 + state.salesOrders.length);
  const autoFulfill = document.getElementById('saleAutoFulfill').checked;
  let status = 'pending';
  if (autoFulfill && fg.qty >= qty) {
    fg.qty -= qty;
    fg.qtySold = (fg.qtySold || 0) + qty;
    status = 'fulfilled';
  }
  state.salesOrders.unshift({
    id: orderId,
    customer,
    productId,
    qty,
    unitPrice: fg.price,
    status,
    date: new Date().toISOString().slice(0, 10)
  });
  document.getElementById('saleCustomerInput').value = '';
  if (status === 'fulfilled') {
    addActivity(`Auto-fulfilled ${orderId} for ${customer} (-${qty} ${fg.name})`, 'sale');
    showToast(`Order ${orderId} created & stock deducted automatically!`);
  } else {
    addActivity(`Created pending order ${orderId} for ${customer}`, 'sale');
    showToast(autoFulfill ? `Order ${orderId} saved as Pending (low stock)` : `Order ${orderId} created!`, autoFulfill ? 'warning' : 'success');
  }
  saveState();
  renderAll();
});

// Expenses & Ads Forms
document.getElementById('expenseMonthFilter').addEventListener('change', (e) => {
  expenseMonthFilter = e.target.value;
  renderExpensesAndAds();
});

document.getElementById('monthlyExpenseSummary').addEventListener('click', (e) => {
  const pill = e.target.closest('.exp-month-pill');
  if (!pill) return;
  const m = pill.dataset.expMonth;
  expenseMonthFilter = expenseMonthFilter === m ? 'all' : m;
  renderExpensesAndAds();
});

document.getElementById('addExpenseForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const month = document.getElementById('expMonthInput').value || new Date().toISOString().slice(0, 7);
  const category = document.getElementById('expCatInput').value.trim();
  const amount = Math.max(0, Number(document.getElementById('expAmtInput').value) || 0);
  const productSelect = document.getElementById('expProductSelect');
  const productId = productSelect ? productSelect.value : '';
  state.expenses.unshift({
    id: 'exp-' + Date.now(),
    category,
    amount,
    month,
    productId,
    itemId: productId,
    source: 'manual',
    qty: 0
  });
  document.getElementById('expCatInput').value = '';
  document.getElementById('expAmtInput').value = '';
  if (productSelect) productSelect.value = '';
  saveState();
  renderAll();
  showToast(`Expense added for ${formatMonthLabel(month)}`);
});

document.getElementById('addAdForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const productSelect = document.getElementById('adProdSelect');
  const productId = productSelect ? productSelect.value : '';
  const selectedItem = productId ? getItem(productId) : null;
  const productInput = document.getElementById('adProdInput').value.trim();
  const product = productInput || (selectedItem ? selectedItem.name : '');
  state.ads.unshift({
    id: 'ad-' + Date.now(),
    date: document.getElementById('adDateInput').value.trim(),
    product,
    productId,
    month: document.getElementById('adMonthInput').value || new Date().toISOString().slice(0, 7),
    adType: document.getElementById('adTypeInput').value.trim() || 'Sponsored Products',
    clicks: Math.max(0, Number(document.getElementById('adClicksInput').value) || 0),
    spend: Math.max(0, Number(document.getElementById('adSpendInput').value) || 0),
    orders: Math.max(0, Number(document.getElementById('adOrdersInput').value) || 0),
    sales: Math.max(0, Number(document.getElementById('adSalesInput').value) || 0)
  });
  e.target.reset();
  saveState();
  renderAll();
  showToast('Ad campaign added');
});

// Inline product/month assignment on existing expense and ad rows
document.addEventListener('change', (e) => {
  const expSelect = e.target.closest('.exp-product-select');
  if (expSelect) {
    const expense = (state.expenses || []).find((entry) => entry.id === expSelect.dataset.expId);
    if (!expense) return;
    const productId = expSelect.value;
    expense.productId = productId;
    expense.itemId = productId;
    saveState();
    renderAll();
    return;
  }

  const adSelect = e.target.closest('.ad-product-select');
  if (adSelect) {
    const ad = (state.ads || []).find((entry) => entry.id === adSelect.dataset.adId);
    if (!ad) return;
    ad.productId = adSelect.value;
    if (ad.productId && !ad.product) {
      const item = getItem(ad.productId);
      if (item) ad.product = item.name;
    }
    saveState();
    renderAll();
    return;
  }

  const adMonth = e.target.closest('.ad-month-input');
  if (adMonth) {
    const ad = (state.ads || []).find((entry) => entry.id === adMonth.dataset.adId);
    if (!ad) return;
    ad.month = adMonth.value || deriveAdMonth(ad);
    saveState();
    renderAll();
    return;
  }

  const adFormProduct = e.target.closest('#adProdSelect');
  if (adFormProduct) {
    const item = getItem(adFormProduct.value);
    if (item) document.getElementById('adProdInput').value = item.name;
  }
});

const reportProductFilterEl = document.getElementById('reportProductFilter');
if (reportProductFilterEl) {
  reportProductFilterEl.addEventListener('change', (e) => {
    reportProductFilter = e.target.value;
    renderReports();
  });
}
const reportMonthFilterEl = document.getElementById('reportMonthFilter');
if (reportMonthFilterEl) {
  reportMonthFilterEl.addEventListener('change', (e) => {
    reportMonthFilter = e.target.value;
    renderReports();
  });
}

// Research Form
document.getElementById('addResearchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  state.research.unshift({
    id: 'res-' + Date.now(),
    name: document.getElementById('resNameInput').value.trim(),
    category: document.getElementById('resCatInput').value.trim(),
    link: document.getElementById('resLinkInput').value.trim(),
    sellingPrice: Math.max(0, Number(document.getElementById('resPriceInput').value) || 0),
    sourcingCost: Math.max(0, Number(document.getElementById('resCostInput').value) || 0),
    monthlySales: Math.max(0, Number(document.getElementById('resSalesInput').value) || 0),
    competition: document.getElementById('resCompInput').value.trim(),
    reviews: Math.max(0, Number(document.getElementById('resReviewsInput').value) || 0),
    supplier: document.getElementById('resSupplierInput').value.trim()
  });
  e.target.reset();
  saveState();
  renderAll();
  showToast('Research entry added');
});

// Import Excel (.xlsx)
document.getElementById('importXlsxInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('Excel parser still loading, please retry', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const wb = XLSX.read(new Uint8Array(evt.target.result), { type: 'array', cellDates: true });
      let importedCount = 0;

      wb.SheetNames.forEach(name => {
        const upper = name.trim().toUpperCase();
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: '' });
        if (upper.includes('INVENTORY')) {
          rows.forEach((r, idx) => {
            const norm = {};
            Object.keys(r).forEach(k => norm[k.trim().toUpperCase()] = r[k]);
            const pName = norm['PRODUCT NAME'] || norm['NAME'];
            if (!pName) return;
            const d = norm['PURCHASE DATE'];
            const dateStr = d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10);
            state.items.push({
              id: 'imp-' + Date.now() + '-' + idx,
              sku: 'SKU-' + (state.items.length + 1),
              name: String(pName).trim(),
              type: 'finished',
              supplier: String(norm['SUPPLIER'] || '').trim(),
              purchaseDate: dateStr,
              shipType: String(norm['SHIP TYPE'] || '').trim(),
              qtyPurchased: Number(norm['OTY PURCHASED'] || norm['QTY PURCHASED'] || 0),
              qtySold: Number(norm['OTY SOLD'] || norm['QTY SOLD'] || 0),
              qtyReturned: Number(norm['QTY RETURNED'] || 0),
              qty: Number(norm['CURRENT STOCK'] || 0),
              unit: 'pcs',
              reorderLevel: 15,
              cost: Number(norm['COST PER UNIT'] || 0),
              price: Number(norm['PRICE'] || norm['SELLING PRICE'] || norm['SALE PRICE'] || 0)
            });
            importedCount++;
          });
        } else if (upper.includes('EXPENSE')) {
          rows.forEach((r, idx) => {
            const norm = {};
            Object.keys(r).forEach(k => norm[k.trim().toUpperCase()] = r[k]);
            const cat = norm['CATEGORY'];
            const amt = Number(norm['AMOUNT']);
            if (cat && amt) {
              state.expenses.push({
                id: 'imp-exp-' + Date.now() + '-' + idx,
                category: String(cat).trim(),
                amount: amt,
                month: monthFromAny(norm['MONTH'] || norm['DATE'] || '') || new Date().toISOString().slice(0, 7)
              });
              importedCount++;
            }
          });
        } else if (upper.includes('ADS')) {
          rows.forEach((r, idx) => {
            const norm = {};
            Object.keys(r).forEach(k => norm[k.trim().toUpperCase()] = r[k]);
            const prod = norm['PRODUCT NAME'];
            if (!prod) return;
            state.ads.push({
              id: 'imp-ad-' + Date.now() + '-' + idx,
              date: norm['DATE'] instanceof Date ? norm['DATE'].toISOString().slice(0, 10) : String(norm['DATE'] || ''),
              product: String(prod).trim(),
              month: monthFromAny(norm['MONTH'] || norm['DATE'] || ''),
              adType: String(norm['AD TYPE'] || 'Sponsored Products'),
              clicks: Number(norm['CLICKS'] || 0),
              spend: Number(norm['SPEND'] || 0),
              orders: Number(norm['ORDERS'] || 0),
              sales: Number(norm['SALES'] || 0)
            });
            importedCount++;
          });
        }
      });

      migrateState();
      addActivity(`Imported ${importedCount} rows from ${file.name}`);
      saveState();
      renderAll();
      showToast(`Imported ${importedCount} records from Excel`);
    } catch (err) {
      showToast('Could not read Excel file', 'error');
    }
    e.target.value = '';
  };
  reader.readAsArrayBuffer(file);
});

// Export CSV
document.getElementById('exportCsvBtn').addEventListener('click', () => {
  const headers = ['SKU', 'Name', 'Supplier', 'PurchaseDate', 'Purchased', 'Sold', 'Returned', 'CurrentStock', 'CostPerUnit', 'Price', 'StockValue', 'ShipType'];
  const rows = state.items.map(i => [
    i.sku, i.name || '', i.supplier || '', i.purchaseDate || '',
    i.qtyPurchased ?? i.qty, i.qtySold ?? 0, i.qtyReturned ?? 0, i.qty,
    i.cost, i.price || 0,
    (Number(i.qty) || 0) * (Number(i.cost) || 0),
    i.shipType || ''
  ].map(csvCell).join(','));
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'stockflow_inventory.csv';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Inventory exported to CSV');
});

// Backup & Restore JSON
document.getElementById('backupJsonBtn').addEventListener('click', () => {
  const payload = { version: 4, exportedAt: new Date().toISOString(), data: state };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stockflow_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Full JSON backup downloaded');
});

document.getElementById('restoreJsonInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const candidate = parsed && parsed.data ? parsed.data : parsed;
      if (!candidate || !Array.isArray(candidate.items)) throw new Error('Invalid');
      state = { ...getEmptyState(), ...candidate };
      stateMeta = {};
      migrateState();
      saveState();
      renderAll();
      showToast('Backup restored successfully');
    } catch (err) {
      showToast('Restore failed: invalid backup file', 'error');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
});

function openDeleteItemModal(id) {
  const item = getItem(id);
  if (!item) return;
  document.getElementById('deleteTargetId').value = id;
  document.getElementById('deleteItemMessage').textContent = `Permanently delete "${item.name}" (${item.sku}) and its recipe from your inventory?`;
  document.getElementById('deleteItemModal').classList.remove('hidden');
}

document.getElementById('modalDeleteItemBtn').addEventListener('click', () => {
  const id = document.getElementById('editItemId').value;
  closeAllModals();
  if (id) openDeleteItemModal(id);
});

document.getElementById('confirmDeleteItemBtn').addEventListener('click', () => {
  const id = document.getElementById('deleteTargetId').value;
  const item = getItem(id);
  state.items = state.items.filter(i => i.id !== id);
  delete state.recipes[id];
  // Keep historical expense rows, but detach them from the deleted product so
  // the server does not try to re-price them against a missing item.
  for (const expense of state.expenses || []) {
    if (expense.itemId === id || expense.productId === id) {
      expense.itemId = '';
      expense.productId = '';
      expense.source = 'manual';
    }
  }
  recomputeInventoryAmounts();
  addActivity(`Deleted ${item ? item.name : 'item'} from inventory`);
  showToast(`Deleted ${item ? item.name : 'item'}`);
  saveState();
  closeAllModals();
  renderAll();
});

let currentReceiptOrderId = null;

function openReceiptModal(orderId) {
  const order = state.salesOrders.find(o => o.id === orderId);
  if (!order) return;
  currentReceiptOrderId = orderId;
  const prod = getItem(order.productId);
  const prodName = prod ? prod.name : 'Product';
  const total = order.qty * order.unitPrice;
  const bizName = state.businessName || 'StockFlow Store';

  document.getElementById('receiptBizNameInput').value = bizName;
  document.getElementById('recBizTitle').textContent = bizName;
  document.getElementById('recOrderId').textContent = order.id;
  document.getElementById('recDate').textContent = order.date;
  document.getElementById('recCustomer').textContent = order.customer;
  document.getElementById('recStatus').textContent = (order.status || 'pending').toUpperCase();
  document.getElementById('recStatus').className = order.status === 'fulfilled'
    ? 'font-bold text-emerald-700'
    : order.status === 'returned'
    ? 'font-bold text-rose-600'
    : 'font-bold text-amber-700';
  document.getElementById('recItemName').textContent = prodName;
  document.getElementById('recItemMeta').textContent = `${order.qty} × ${fmtMoney(order.unitPrice)}`;
  document.getElementById('recLineTotal').textContent = fmtMoney(total);
  document.getElementById('recGrandTotal').textContent = fmtMoney(total);
  document.getElementById('receiptModal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

document.getElementById('receiptBizNameInput').addEventListener('input', (e) => {
  const val = e.target.value.trim() || 'StockFlow Store';
  state.businessName = val;
  document.getElementById('recBizTitle').textContent = val;
  saveState();
});

document.getElementById('printReceiptBtn').addEventListener('click', () => {
  window.print();
});

function buildReceiptText(order) {
  const prod = getItem(order.productId);
  const total = fmtMoney(order.qty * order.unitPrice);
  return [
    `*${state.businessName || 'StockFlow Store'} — BILL RECEIPT*`,
    `Receipt No: ${order.id}`,
    `Date: ${order.date}`,
    `Billed To: ${order.customer}`,
    `Status: ${(order.status || 'pending').toUpperCase()}`,
    `--------------------------`,
    `${prod ? prod.name : 'Product'} (${order.qty} × ${fmtMoney(order.unitPrice)}) = ${total}`,
    `--------------------------`,
    `*Grand Total: ${total}*`,
    `Thank you for your business!`
  ].join('\n');
}

function buildReceiptPngBlob(order) {
  return new Promise((resolve) => {
    const prod = getItem(order.productId);
    const prodName = prod ? prod.name : 'Product';
    const total = fmtMoney(order.qty * order.unitPrice);
    const bizName = (state.businessName || 'StockFlow Store').toUpperCase();
    const status = (order.status || 'pending').toUpperCase();

    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 760;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 32, 736, 696);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bizName, 400, 100);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 18px Inter, sans-serif';
    ctx.fillText('OFFICIAL BILL RECEIPT', 400, 134);

    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(64, 165); ctx.lineTo(736, 165); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b'; ctx.font = '18px Inter, sans-serif';
    ctx.fillText('Receipt No.', 68, 210);
    ctx.fillText('Billed To', 68, 280);
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 22px Inter, sans-serif';
    ctx.fillText(order.id, 68, 240);
    ctx.fillText(order.customer, 68, 310);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b'; ctx.font = '18px Inter, sans-serif';
    ctx.fillText('Date', 732, 210);
    ctx.fillText('Status', 732, 280);
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 22px Inter, sans-serif';
    ctx.fillText(order.date, 732, 240);
    ctx.fillStyle = status === 'FULFILLED' ? '#047857' : status === 'RETURNED' ? '#e11d48' : '#b45309';
    ctx.fillText(status, 732, 310);

    ctx.beginPath(); ctx.moveTo(64, 350); ctx.lineTo(736, 350); ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b'; ctx.font = 'bold 18px Inter, sans-serif';
    ctx.fillText('ITEM', 68, 392);
    ctx.textAlign = 'right';
    ctx.fillText('AMOUNT', 732, 392);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 24px Inter, sans-serif';
    ctx.fillText(prodName.slice(0, 38), 68, 442);
    ctx.fillStyle = '#64748b'; ctx.font = '20px Inter, sans-serif';
    ctx.fillText(`${order.qty} × ${fmtMoney(order.unitPrice)}`, 68, 476);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 26px Inter, sans-serif';
    ctx.fillText(total, 732, 448);

    ctx.beginPath(); ctx.moveTo(64, 525); ctx.lineTo(736, 525); ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 30px Inter, sans-serif';
    ctx.fillText('Grand Total', 68, 590);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#047857'; ctx.font = 'bold 34px Inter, sans-serif';
    ctx.fillText(total, 732, 592);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8'; ctx.font = '18px Inter, sans-serif';
    ctx.fillText('Thank you for your business!', 400, 680);

    canvas.toBlob(resolve, 'image/png');
  });
}

document.getElementById('whatsappReceiptBtn').addEventListener('click', () => {
  const order = state.salesOrders.find(o => o.id === currentReceiptOrderId);
  if (!order) return;
  const text = encodeURIComponent(buildReceiptText(order));
  window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
});

document.getElementById('downloadReceiptPngBtn').addEventListener('click', async () => {
  const order = state.salesOrders.find(o => o.id === currentReceiptOrderId);
  if (!order) return;
  const blob = await buildReceiptPngBlob(order);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `receipt_${order.id}.png`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Receipt image saved!');
});

document.getElementById('shareReceiptBtn').addEventListener('click', async () => {
  const order = state.salesOrders.find(o => o.id === currentReceiptOrderId);
  if (!order) return;
  const text = buildReceiptText(order);
  try {
    const blob = await buildReceiptPngBlob(order);
    const file = blob ? new File([blob], `receipt_${order.id}.png`, { type: 'image/png' }) : null;
    if (navigator.share) {
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: `Receipt ${order.id}`, text, files: [file] });
        return;
      }
      await navigator.share({ title: `Receipt ${order.id}`, text });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  // Fallback: download PNG and copy text
  document.getElementById('downloadReceiptPngBtn').click();
  fallbackCopy(text);
});

document.getElementById('copyReceiptBtn').addEventListener('click', () => {
  const order = state.salesOrders.find(o => o.id === currentReceiptOrderId);
  if (!order) return;
  const text = buildReceiptText(order);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast('Receipt copied to clipboard!')).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
});

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); showToast('Receipt copied to clipboard!'); } catch (_) { showToast('Copy failed', 'error'); }
  ta.remove();
}

// Clear All
document.getElementById('resetDemoBtn').addEventListener('click', () => {
  document.getElementById('resetConfirmModal').classList.remove('hidden');
});

document.getElementById('confirmResetBtn').addEventListener('click', () => {
  state = getEmptyState();
  stateMeta = {};
  saveState();
  closeAllModals();
  showToast('All data cleared');
  renderAll();
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('loginErrorMsg');
  errEl.classList.add('hidden');
  const username = document.getElementById('loginUserInput').value.trim();
  const password = document.getElementById('loginPassInput').value;
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (!res.ok) {
      errEl.textContent = res.status === 429
        ? 'Too many login attempts. Please wait and try again.'
        : res.status >= 500
        ? 'Sign-in service is unavailable. Try again.'
        : 'Invalid email/username or password';
      errEl.classList.remove('hidden');
      return;
    }
    const user = await res.json();
    document.getElementById('loginModal').classList.add('hidden');
    document.getElementById('loginPassInput').value = '';
    stateMeta = {};
    showAuthenticatedUser(user);
    await loadServerState();
    showToast(`Signed in as ${user.role}`);
  } catch (err) {
    errEl.textContent = 'Connection error. Try again.';
    errEl.classList.remove('hidden');
  }
});

document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('registerErrorMsg');
  errEl.classList.add('hidden');
  const payload = {
    name: document.getElementById('registerNameInput').value.trim(),
    email: document.getElementById('registerEmailInput').value.trim(),
    password: document.getElementById('registerPassInput').value,
    inviteCode: document.getElementById('registerInviteInput').value.trim()
  };
  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      errEl.textContent = res.status === 429
        ? 'Too many account creations. Please wait and try again.'
        : (data && data.error) || 'Could not create the account.';
      errEl.classList.remove('hidden');
      return;
    }
    const user = data;
    document.getElementById('loginModal').classList.add('hidden');
    document.getElementById('registerForm').reset();
    stateMeta = {};
    showAuthenticatedUser(user);
    await loadServerState();
    showToast(`Welcome, ${user.username}!`);
  } catch (err) {
    errEl.textContent = 'Connection error. Try again.';
    errEl.classList.remove('hidden');
  }
});

document.getElementById('showRegisterBtn').addEventListener('click', showRegisterView);
document.getElementById('showLoginBtn').addEventListener('click', showLoginView);

function renderWorkspaceModal() {
  if (!currentUser) return;
  const current = currentUser.workspace || { id: '', name: 'Workspace' };
  const currentNameEl = document.getElementById('workspaceCurrentName');
  if (currentNameEl) currentNameEl.textContent = `${current.name} · ${currentUser.role}`;

  const inviteSection = document.getElementById('workspaceInviteSection');
  const inviteCodeEl = document.getElementById('workspaceInviteCode');
  if (inviteSection && inviteCodeEl) {
    if (currentUser.inviteCode) {
      inviteSection.classList.remove('hidden');
      inviteCodeEl.textContent = currentUser.inviteCode;
    } else {
      inviteSection.classList.add('hidden');
      inviteCodeEl.textContent = '';
    }
  }

  const listEl = document.getElementById('workspaceList');
  if (listEl) {
    const workspaces = currentUser.workspaces || [];
    listEl.innerHTML = workspaces.map((workspace) => {
      const active = workspace.id === current.id;
      return `<button type="button" data-workspace-id="${escapeHtml(workspace.id)}" class="w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition ${active ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'}">
        <span class="text-sm font-medium text-slate-800">${escapeHtml(workspace.name)}</span>
        <span class="text-[11px] font-semibold ${active ? 'text-indigo-700' : 'text-slate-500'}">${escapeHtml(workspace.role)}${active ? ' · current' : ''}</span>
      </button>`;
    }).join('') || '<p class="text-xs text-slate-400">No workspaces found.</p>';
  }

  const accountText = document.getElementById('workspaceAccountText');
  if (accountText) {
    const parts = [];
    if (currentUser.email) parts.push(currentUser.email);
    if (currentUser.hasPassword) parts.push('Email/password sign-in');
    if (currentUser.googleLinked) parts.push('Google connected');
    accountText.textContent = parts.join(' · ') || 'Account ready';
  }

  const linkBtn = document.getElementById('linkGoogleBtn');
  if (linkBtn) {
    linkBtn.classList.toggle('hidden', !(currentUser.googleEnabled && !currentUser.googleLinked));
  }

  const joinError = document.getElementById('workspaceJoinError');
  if (joinError) joinError.classList.add('hidden');
}

function openWorkspaceModal() {
  if (!currentUser) return;
  const joinInput = document.getElementById('workspaceJoinInput');
  if (joinInput) joinInput.value = '';
  renderWorkspaceModal();
  document.getElementById('workspaceModal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

async function switchWorkspace(workspaceId) {
  try {
    const res = await fetch('/api/workspace/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast((data && data.error) || 'Could not switch workspace.', 'error');
      return;
    }
    window.location.reload();
  } catch (_) {
    showToast('Connection error. Try again.', 'error');
  }
}

async function joinWorkspace() {
  const input = document.getElementById('workspaceJoinInput');
  const errEl = document.getElementById('workspaceJoinError');
  const code = input ? input.value.trim() : '';
  if (errEl) errEl.classList.add('hidden');
  if (!code) {
    if (errEl) {
      errEl.textContent = 'Enter an invite code.';
      errEl.classList.remove('hidden');
    }
    return;
  }
  try {
    const res = await fetch('/api/workspace/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (errEl) {
        errEl.textContent = (data && data.error) || 'Could not join that workspace.';
        errEl.classList.remove('hidden');
      }
      return;
    }
    window.location.reload();
  } catch (_) {
    if (errEl) {
      errEl.textContent = 'Connection error. Try again.';
      errEl.classList.remove('hidden');
    }
  }
}

async function rotateInviteCode() {
  try {
    const res = await fetch('/api/workspace/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast((data && data.error) || 'Could not create a new invite code.', 'error');
      return;
    }
    currentUser = data;
    renderWorkspaceModal();
    showToast('New invite code created');
  } catch (_) {
    showToast('Connection error. Try again.', 'error');
  }
}

function copyInviteCode() {
  const code = currentUser && currentUser.inviteCode;
  if (!code) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(() => showToast('Invite code copied!')).catch(() => showToast(code));
  } else {
    showToast(code);
  }
}

document.getElementById('workspaceBtn').addEventListener('click', openWorkspaceModal);
document.getElementById('workspaceJoinBtn').addEventListener('click', joinWorkspace);
document.getElementById('rotateInviteCodeBtn').addEventListener('click', rotateInviteCode);
document.getElementById('copyInviteCodeBtn').addEventListener('click', copyInviteCode);
document.getElementById('workspaceList').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-workspace-id]');
  if (!btn) return;
  if (!currentUser || btn.dataset.workspaceId === currentUser.workspace.id) return;
  await switchWorkspace(btn.dataset.workspaceId);
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  closeAllModals();
  currentUser = null;
  stateMeta = {};
  state = getEmptyState();
  clearLocalState();
  renderAll();
  document.getElementById('userRoleBadge').classList.add('hidden');
  document.getElementById('logoutBtn').classList.add('hidden');
  document.getElementById('workspaceBtn').classList.add('hidden');
  document.getElementById('loginPassInput').value = '';
  showLoginModal();
});

window.addEventListener('DOMContentLoaded', () => {
  loadAuthConfig();
  initAppWithBackendCheck();
});
