/** The 2H Studio Ledger SPA (Sidebar Shell + Dark/Light + EN/VI + Full CRUD & Analytics) */
import { api } from './api.js?v=10';
import {
  analyzeLoadedImage,
  computeSmartHangLayout,
  drawHangerLayer,
  HANGER_OPTIONS,
  HANGER_SHEET_URL,
  hangerMiniIcon,
  resolveHangerStyle,
} from './hanger.js?v=10';
import { getLang, localizeCategory, localizeProduct, t, toggleLang } from './i18n.js?v=10';
import { getTheme, initTheme, toggleTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const sidebar = $('#sidebar');
const sideBackdrop = $('#sideBackdrop');
const sideNav = $('#sideNav');
const logoutBtn = $('#adminLogoutBtn');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

initTheme();

let toastTimer = 0;
function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

const BASE_CATEGORIES = ['Coats', 'Shirts', 'Dungarees', 'Aprons', 'Trousers', 'Vests', 'Knitwear', 'Shorts'];

const STATUS_FLOW = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];
const ALLOWED_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'packed', 'shipped', 'delivered', 'cancelled'],
  confirmed: ['packed', 'shipped', 'delivered', 'cancelled'],
  packed: ['shipped', 'delivered', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: ['pending'],
};

// Clean 16x16 1.5-stroke line icons
const ICO = {
  orders: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
  products: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>`,
  promos: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>`,
  customers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  community: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  account: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="M12 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/><path d="M8.5 16.5c.8-1.4 2.1-2 3.5-2s2.7.6 3.5 2"/></svg>`,
  eye: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
  search: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
  refresh: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>`,
  download: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>`,
  plus: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`,
};

const state = {
  user: null,
  tab: 'orders',
  orderQuery: '',
  orderStatus: 'all',
  prodQuery: '',
  prodCategory: 'all',
  createFormOpen: false,
  expandedProds: new Set(),
  confirmDelPid: null,
  overview: null,
  orders: [],
  products: [],
  sheets: {},
  halfSheets: {},
  promos: [],
  customers: [],
  reviews: [],
  subscribers: [],
};

function fmtDate(iso) {
  if (!iso) return '—';
  const clean = String(iso).replace('T', ' ').slice(0, 16);
  return clean;
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts[0]?.[0] || '?').toUpperCase();
}

function closeMobileNav() {
  sidebar.classList.remove('open');
  sideBackdrop.classList.remove('open');
}

function syncChrome() {
  const vi = getLang() === 'vi';
  $('#admSep').textContent = vi ? 'Sổ Quản Trị Xưởng' : 'Studio Ledger';
  $('#sideNavLabel').textContent = vi ? 'Quản lý' : 'Workspace';
  $('#admBackText').textContent = vi ? 'Về cửa hàng' : 'Storefront';
  const langLabel = vi ? 'EN' : 'VI';
  $('#admLangBtn').textContent = langLabel;
  if ($('#mbLangBtn')) $('#mbLangBtn').textContent = langLabel;
  $('#admThemeLabel').textContent = getTheme() === 'dark' ? t('themeLight') : t('themeDark');
  if (logoutBtn) {
    logoutBtn.title = t('dSignOut');
    logoutBtn.setAttribute('aria-label', t('dSignOut'));
  }

  const userCard = $('#adminUserCard');
  if (state.user && userCard) {
    userCard.hidden = false;
    $('#adminAvatar').textContent = initials(state.user.full_name);
    $('#adminUserName').textContent = state.user.full_name || 'Admin';
    $('#adminUserEmail').textContent = state.user.email || '';
  } else if (userCard) {
    userCard.hidden = true;
  }
}

function renderSidebarNav() {
  const items = [
    { key: 'orders', icon: ICO.orders, label: t('admTabOrders'), count: state.orders.length },
    { key: 'products', icon: ICO.products, label: t('admTabProducts'), count: state.products.length },
    { key: 'promos', icon: ICO.promos, label: t('admTabPromos'), count: state.promos.length },
    { key: 'customers', icon: ICO.customers, label: t('admTabCustomers'), count: state.customers.length },
    { key: 'community', icon: ICO.community, label: t('admTabCommunity'), count: state.reviews.length + state.subscribers.length },
    { key: 'account', icon: ICO.account, label: t('admTabAccount'), count: null },
  ];

  sideNav.innerHTML = items
    .map(
      (it) => `
      <button type="button" role="tab" class="nav-item ${state.tab === it.key ? 'on' : ''}" data-tab="${it.key}" aria-selected="${state.tab === it.key}">
        ${it.icon}
        <span class="nav-text">${esc(it.label)}</span>
        ${it.count !== null ? `<span class="nav-cnt">${it.count}</span>` : ''}
      </button>
    `
    )
    .join('');

  sideNav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      if (state.tab === btn.dataset.tab) return closeMobileNav();
      state.tab = btn.dataset.tab;
      closeMobileNav();
      renderSidebarNav();
      renderTabSection();
    };
  });
}

$('#admLangBtn').onclick = () => toggleLang();
$('#admThemeBtn').onclick = () => toggleTheme();
if ($('#mbLangBtn')) $('#mbLangBtn').onclick = () => toggleLang();
if ($('#mbThemeBtn')) $('#mbThemeBtn').onclick = () => toggleTheme();
if ($('#mobileMenuBtn')) {
  $('#mobileMenuBtn').onclick = () => {
    sidebar.classList.toggle('open');
    sideBackdrop.classList.toggle('open');
  };
}
if (sideBackdrop) sideBackdrop.onclick = closeMobileNav;

window.addEventListener('loamy:themechange', syncChrome);
window.addEventListener('loamy:langchange', () => {
  syncChrome();
  if (state.user && state.user.role === 'admin') renderDashboard();
});

async function loadAll() {
  syncChrome();
  const meRes = await api.adminMe();
  state.user = meRes.user;
  if (!state.user || state.user.role !== 'admin') {
    window.location.replace('/admin/login');
    return;
  }
  syncChrome();
  const [ov, ord, prod, prm, cust, rev, sub] = await Promise.all([
    api.adminOverview(),
    api.adminOrders(),
    api.adminProducts(),
    api.adminPromos(),
    api.adminCustomers(),
    api.adminReviews(),
    api.adminSubscribers(),
  ]);
  state.overview = ov;
  state.orders = ord.orders;
  state.products = prod.products;
  state.sheets = prod.sheets || {};
  state.halfSheets = prod.half_sheets || {};
  state.promos = prm.promos;
  state.customers = cust.customers;
  state.reviews = rev.reviews;
  state.subscribers = sub.subscribers;
  renderDashboard();
}

/* ---------- Orders Tab ---------- */
function renderOrdersTab() {
  const STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
  const sLabels = t('admStatusLabels') || {};
  const payLabels = t('admPayLabels') || {};
  const q = state.orderQuery.trim().toLowerCase();
  const filtered = state.orders.filter((o) => {
    if (state.orderStatus !== 'all' && o.status !== state.orderStatus) return false;
    if (q) {
      const hay = `${o.order_code} ${o.full_name} ${o.email} ${o.city} ${o.phone}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="panel">
      <div class="panel-toolbar">
        <div class="toolbar-left">
          <div class="search-wrap">
            ${ICO.search}
            <input type="search" id="admOrderSearch" class="adm-search" placeholder="${esc(t('admSearchOrders'))}" value="${esc(state.orderQuery)}">
          </div>
          <select id="admOrderFilter" class="inline-select" aria-label="${esc(t('admColStatus'))}">
            <option value="all" ${state.orderStatus === 'all' ? 'selected' : ''}>${esc(t('admAllStatuses'))}</option>
            ${STATUSES.map((st) => `<option value="${st}" ${state.orderStatus === st ? 'selected' : ''}>${esc(sLabels[st] || st)}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-right">
          <a href="/api/admin/orders/export.csv" download="the-2h-orders.csv" class="btn line sm">
            ${ICO.download}
            <span>${esc(t('admExportCsv'))}</span>
          </a>
        </div>
      </div>

      ${
        filtered.length
          ? `<div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${esc(t('admOrders'))}</th>
              <th>${esc(t('admColCustomer'))}</th>
              <th>${esc(t('admColGarments'))}</th>
              <th>${esc(t('admColTotals'))}</th>
              <th>${esc(t('admColStatus'))}</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (o) => `
              <tr>
                <td>
                  <div class="order-code">${esc(o.order_code)}</div>
                  <div class="cell-meta">${esc(fmtDate(o.created_at))}</div>
                  <span class="pay-chip">${esc(payLabels[o.payment_method] || o.payment_method)}</span>
                </td>
                <td>
                  <div style="font-weight:600;color:var(--ink)">${esc(o.full_name)}</div>
                  <div class="cell-meta">${esc(o.email)} · ${esc(o.phone)}</div>
                  <div class="cell-meta" style="color:var(--ink-2)">${esc(o.address)}, ${esc(o.city)} ${esc(o.postal_code)}, ${esc(o.country)}</div>
                  ${o.notes ? `<div class="cell-note">${esc(o.notes)}</div>` : ''}
                </td>
                <td>
                  ${o.items
                    .map(
                      (it) =>
                        `<div class="garment-line"><span><b>${esc(it.product_name)}</b> · ${esc(it.size_label)}</span><span class="g-qty">&times;${it.quantity} · €${it.unit_price_eur * it.quantity}</span></div>`
                    )
                    .join('')}
                </td>
                <td>
                  <div class="totals-col">
                    <span>${esc(t('dSubtotal', o.items.reduce((a, x) => a + x.quantity, 0)))}: €${o.subtotal_eur}</span>
                    ${o.kit_discount_eur ? `<span class="disc">Kit: &minus;€${o.kit_discount_eur}</span>` : ''}
                    ${o.promo_discount_eur ? `<span class="disc">${esc(o.promo_code)}: &minus;€${o.promo_discount_eur}</span>` : ''}
                    <span>${esc(t('dShipping'))}: ${o.shipping_eur ? '€' + o.shipping_eur : esc(t('dFree'))}</span>
                    <span class="grand">€${o.total_eur}</span>
                  </div>
                </td>
                <td>
                  <div class="status-cell">
                    <span class="status-pill st-${esc(o.status)}"><i></i>${esc(sLabels[o.status] || o.status)}</span>
                    <div class="order-progress ${o.status === 'cancelled' ? 'cancelled' : ''}" aria-label="Order progress">
                      ${STATUS_FLOW.map((step, idx) => {
                        const curIdx = STATUS_FLOW.indexOf(o.status);
                        const cls = o.status === 'cancelled' ? '' : idx < curIdx ? 'done' : idx === curIdx ? 'cur' : '';
                        return `<span class="${cls}" title="${esc(sLabels[step] || step)}"></span>`;
                      }).join('')}
                    </div>
                    <select class="inline-select order-status-sel" data-id="${o.id}" ${(ALLOWED_STATUS_TRANSITIONS[o.status] || []).length === 0 ? 'disabled' : ''}>
                      ${STATUSES.map((st) => {
                        const allowed = st === o.status || (ALLOWED_STATUS_TRANSITIONS[o.status] || []).includes(st);
                        return `<option value="${st}" ${o.status === st ? 'selected' : ''} ${allowed ? '' : 'disabled'}>${esc(sLabels[st] || st)}</option>`;
                      }).join('')}
                    </select>
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>`
          : `<div class="empty-state">${esc(t('dNoOrders'))}</div>`
      }
    </div>
  `;
}

/* ---------- Sprite Preview Painting ---------- */
const sheetImgCache = new Map();
function loadSheetImg(url) {
  if (!sheetImgCache.has(url)) {
    sheetImgCache.set(
      url,
      new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      })
    );
  }
  return sheetImgCache.get(url);
}

function paintAdminSpritePreviews() {
  const paintBar = (ctx, w, y) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(120,124,132,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(w - 8, y);
    ctx.stroke();
    ctx.restore();
  };

  // 1. Built-in studio sprites
  app.querySelectorAll('canvas.sprite-preview').forEach((cv) => {
    const key = cv.dataset.sheet;
    const x0 = Number(cv.dataset.x0);
    const y0 = Number(cv.dataset.y0);
    const x1 = Number(cv.dataset.x1);
    const y1 = Number(cv.dataset.y1);
    const sheetMeta = state.sheets[key];
    if (!sheetMeta) return;
    const url = state.halfSheets[key] || sheetMeta[0];
    const origW = sheetMeta[1];
    loadSheetImg(url)
      .then((img) => {
        const ctx = cv.getContext('2d');
        const q = img.naturalWidth / origW;
        const sx = x0 * q;
        const sy = y0 * q;
        const sw = (x1 - x0) * q;
        const sh = (y1 - y0) * q;
        ctx.clearRect(0, 0, cv.width, cv.height);
        const pad = 10;
        const scale = Math.min((cv.width - pad * 2) / sw, (cv.height - pad * 2) / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        const dx = (cv.width - dw) / 2;
        const dy = (cv.height - dh) / 2;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
      })
      .catch(() => {});
  });

  // 2. Custom uploaded images — silhouette-aware 1:1 live composite matching storefront rail
  app.querySelectorAll('canvas.custom-hang-preview').forEach((cv) => {
    const imgUrl = cv.dataset.url;
    const rawStyle = cv.dataset.hangerStyle || 'auto';
    const cat = cv.dataset.cat || '';
    if (!imgUrl) return;
    loadSheetImg(imgUrl)
      .then(async (img) => {
        const sil = analyzeLoadedImage(img, cat);
        const activeHg = resolveHangerStyle({
          hangerStyle: rawStyle,
          category: cat,
          isCustom: true,
          silhouette: sil,
        });
        const toteImg =
          activeHg === 'wood' || activeHg === 'clip'
            ? await loadSheetImg(HANGER_SHEET_URL).catch(() => null)
            : null;

        const ctx = cv.getContext('2d');
        const cw = cv.width;
        const ch = cv.height;
        ctx.clearRect(0, 0, cw, ch);
        ctx.imageSmoothingQuality = 'high';
        const pad = 10;
        const availH = ch - pad * 2;
        const availW = cw - pad * 2;
        const srcX = sil.minX;
        const srcY = sil.minY;
        const srcW = Math.max(1, sil.maxX - sil.minX);
        const srcH = Math.max(1, sil.maxY - sil.minY);

        if (!activeHg) {
          const scale = Math.min(availW / srcW, availH / srcH);
          const dw = srcW * scale;
          const dh = srcH * scale;
          ctx.drawImage(img, srcX, srcY, srcW, srcH, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
          return;
        }

        // Fit silhouette-matched hanging garment cleanly inside preview frame
        let lay = computeSmartHangLayout(activeHg, availH, sil);
        if (lay.slotW > availW) {
          const shrink = availW / lay.slotW;
          lay = computeSmartHangLayout(activeHg, availH * shrink, sil);
        }
        const topY = (ch - lay.totalH) / 2;
        const offX = (cw - lay.slotW) / 2;
        const hgX = offX + lay.hgLeft;
        const gX = offX + lay.garmentLeft;
        const gY = topY + lay.garmentTop;

        paintBar(ctx, cw, topY + Math.max(4, lay.hgH * 0.10));
        if (lay.hasBackLayer) {
          drawHangerLayer(ctx, activeHg, toteImg, hgX, topY, lay.hgW, lay.hgH, 'back', lay.frontOverlay);
        }
        ctx.drawImage(img, srcX, srcY, srcW, srcH, gX, gY, lay.garmentW, lay.garmentH);
        if (lay.frontOverlay) {
          drawHangerLayer(ctx, activeHg, toteImg, hgX, topY, lay.hgW, lay.hgH, 'front', lay.frontOverlay);
        }
      })
      .catch(() => {});
  });
}

function renderImageSlot(p, side) {
  const isFront = side === 'front';
  const customUrl = isFront ? p.custom_front_url : p.custom_back_url;
  const box = isFront ? p.default_front_box || p.front_box : p.default_back_box || p.back_box;
  const sideLabel = isFront ? t('admFrontImg') : t('admBackImg');
  return `
    <div class="media-slot">
      <div class="media-slot-head">
        <span>${esc(sideLabel)}</span>
        <span class="badge ${customUrl ? 'red' : 'muted'}">${esc(customUrl ? t('admCustomBadge') : t('admStudioBadge'))}</span>
      </div>
      <div class="media-frame">
        ${
          customUrl
            ? `<canvas class="custom-hang-preview" width="220" height="260" data-url="${esc(customUrl)}" data-hanger-style="${esc(p.hanger_style || 'auto')}" data-cat="${esc(p.category || '')}"></canvas>`
            : `<canvas class="sprite-preview" width="160" height="190" data-sheet="${esc(box[0])}" data-x0="${box[1]}" data-y0="${box[2]}" data-x1="${box[3]}" data-y1="${box[4]}"></canvas>`
        }
      </div>
      <div class="media-actions">
        <label class="btn sm line upload-label">
          <span>${esc(t('admUploadImg'))}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="img-file-input" data-pid="${p.id}" data-side="${side}" hidden>
        </label>
        ${
          customUrl
            ? `<button type="button" class="btn sm soft-red reset-img-btn" data-pid="${p.id}" data-side="${side}">${esc(t('admResetImg'))}</button>`
            : ''
        }
      </div>
    </div>
  `;
}

function parseVariantsInput(str) {
  const out = [];
  for (const part of String(str || '').split(',')) {
    const clean = part.trim();
    if (!clean) continue;
    const [szRaw, qtyRaw] = clean.split(':');
    const size_label = (szRaw || '').trim().toUpperCase();
    if (!size_label) continue;
    const stock = qtyRaw !== undefined && qtyRaw.trim() !== '' ? Math.max(0, Number(qtyRaw) || 0) : 10;
    out.push({ size_label, stock });
  }
  return out;
}

/* ---------- Products & Stock Tab ---------- */
function renderProductsTab() {
  const allCats = [...new Set([...BASE_CATEGORIES, ...state.products.map((p) => p.category)])];
  const pq = state.prodQuery.trim().toLowerCase();
  const filteredProds = state.products.filter((p) => {
    if (state.prodCategory !== 'all' && p.category !== state.prodCategory) return false;
    if (pq) {
      const loc = localizeProduct(p);
      const hay = `#${p.id} ${p.name} ${loc.name} ${p.category} ${loc.category} ${p.short_desc}`.toLowerCase();
      if (!hay.includes(pq)) return false;
    }
    return true;
  });

  return `
    <div class="prod-bar">
      <div class="toolbar-left">
        <div class="search-wrap">
          ${ICO.search}
          <input type="search" id="admProdSearch" class="adm-search" placeholder="${esc(t('admSearchProds'))}" value="${esc(state.prodQuery)}">
        </div>
        <select id="admProdCatFilter" class="inline-select" aria-label="${esc(t('admCategory'))}">
          <option value="all" ${state.prodCategory === 'all' ? 'selected' : ''}>${esc(t('admAllCats'))} (${state.products.length})</option>
          ${allCats
            .map((cat) => {
              const cnt = state.products.filter((x) => x.category === cat).length;
              return `<option value="${esc(cat)}" ${state.prodCategory === cat ? 'selected' : ''}>${esc(localizeCategory(cat))} (${cnt})</option>`;
            })
            .join('')}
        </select>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn ${state.createFormOpen ? 'line' : ''} sm" id="toggleCreateProdBtn">
          ${state.createFormOpen ? '' : ICO.plus}
          <span>${esc(state.createFormOpen ? t('admCloseForm') : t('admAddProduct').replace(/^\+\s*/, ''))}</span>
        </button>
      </div>
    </div>

    ${
      state.createFormOpen
        ? `
      <form id="createProductForm" class="prod-create-card">
        <div class="prod-head">
          <h3>${esc(t('admCreateProdTitle'))}</h3>
        </div>
        <div class="prod-create-grid">
          <div class="field">
            <label>${esc(t('admProdName'))}</label>
            <input name="name" required placeholder="Greenhouse Smock">
          </div>
          <div class="field">
            <label>${esc(t('admCategory'))}</label>
            <select name="category" required>
              ${allCats.map((cat) => `<option value="${esc(cat)}">${esc(localizeCategory(cat))}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>${esc(t('admPriceEur'))}</label>
            <input name="price_eur" type="number" min="1" max="10000" required value="165">
          </div>
          <div class="field">
            <label>${esc(t('admComposition'))}</label>
            <input name="composition" required value="100% cotton">
          </div>
        </div>
        <div class="prod-create-grid-2">
          <div class="field">
            <label>${esc(t('admShortDesc'))}</label>
            <input name="short_desc" required placeholder="Heavyweight cotton canvas. Relaxed cut, deep tool pockets.">
          </div>
          <div class="field">
            <label>${esc(t('admSizesInput'))}</label>
            <input name="variants_text" required value="XS:5, S:8, M:12, L:6">
          </div>
        </div>
        <div class="prod-create-grid-2">
          <div class="field">
            <label>${esc(t('admMaterialDesc'))}</label>
            <input name="material_html" placeholder="Dense cotton canvas, horn buttons, roomy cut">
          </div>
          <div class="field">
            <label>${esc(t('admLongDesc'))}</label>
            <input name="long_desc_html" placeholder="Cut wide for layering through damp mornings in the garden.">
          </div>
        </div>
        <div class="prod-create-grid-2">
          <div class="field">
            <label>${esc(t('admFrontPhotoOpt'))}</label>
            <input type="file" name="front_file" accept="image/png,image/jpeg,image/webp,image/gif" class="file-box">
          </div>
          <div class="field">
            <label>${esc(t('admBackPhotoOpt'))}</label>
            <input type="file" name="back_file" accept="image/png,image/jpeg,image/webp,image/gif" class="file-box">
          </div>
        </div>
        <div class="field">
          <label>${esc(t('admHangerLabel'))} — <span style="font-weight:400">${esc(t('admHangerAutoHint'))}</span></label>
          <select name="hanger_style">
            ${HANGER_OPTIONS.map((opt) => {
              const labels = t('admHangerOpts') || {};
              return `<option value="${opt}" ${opt === 'auto' ? 'selected' : ''}>${esc(labels[opt] || opt)}</option>`;
            }).join('')}
          </select>
        </div>
        <div style="display:flex;gap:10px;justify-content:flex-end">
          <button type="button" class="btn line sm" id="cancelCreateProdBtn">${esc(t('dCancel'))}</button>
          <button type="submit" class="btn sm" id="submitCreateProdBtn">${esc(t('admCreateBtn'))}</button>
        </div>
      </form>
    `
        : ''
    }

    <div class="prod-grid">
      ${filteredProds
        .map((p) => {
          const loc = localizeProduct(p);
          const isExp = state.expandedProds.has(p.id);
          const confirmingDel = state.confirmDelPid === p.id;
          return `
        <article class="prod-card" data-pid="${p.id}">
          <div class="prod-head">
            <div>
              <span class="prod-cat">${esc(loc.category)} · #${p.id}</span>
              <h3>${esc(loc.name)}</h3>
            </div>
            <div class="prod-head-acts">
              <button type="button" class="btn sm ${p.active ? 'line' : 'soft-red'} toggle-active-btn" data-pid="${p.id}" data-active="${p.active ? 1 : 0}">
                ${p.active ? esc(t('admActive')) : esc(t('admHidden'))}
              </button>
              <button type="button" class="btn sm ${confirmingDel ? 'red' : 'line'} del-prod-btn" data-pid="${p.id}">
                ${esc(confirmingDel ? t('admConfirmDel') : t('admDelete'))}
              </button>
            </div>
          </div>

          <div class="prod-media-box">
            <p class="section-mini-label">${esc(t('admImages'))}</p>
            <div class="prod-media">
              ${renderImageSlot(p, 'front')}
              ${renderImageSlot(p, 'back')}
            </div>
            <form class="img-url-form" data-pid="${p.id}">
              <select class="inline-select img-url-side" aria-label="Side">
                <option value="front">${esc(t('admFrontImg'))}</option>
                <option value="back">${esc(t('admBackImg'))}</option>
              </select>
              <input type="text" class="img-url-input" placeholder="${esc(t('admImgUrlPh'))}" value="">
              <button type="submit" class="btn sm line">${esc(t('admApplyUrl'))}</button>
            </form>
            <div class="hanger-picker">
              <div class="hanger-picker-head">
                <span class="section-mini-label" style="margin:0">${esc(t('admHangerLabel'))}</span>
                <span class="hanger-hint">${esc(t('admHangerAutoHint'))}</span>
              </div>
              <div class="hanger-pills" role="group" aria-label="${esc(t('admHangerLabel'))}">
                ${HANGER_OPTIONS.map((opt) => {
                  const curHg = p.hanger_style || 'auto';
                  const labels = t('admHangerOpts') || {};
                  return `<button type="button" class="hanger-pill ${curHg === opt ? 'on' : ''}" data-pid="${p.id}" data-hanger="${opt}">${hangerMiniIcon(opt)}<span>${esc(labels[opt] || opt)}</span></button>`;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="prod-edit-full">
            <div class="prod-edit-row">
              <div class="field">
                <label>${esc(t('admProdName'))}</label>
                <input type="text" class="p-name" value="${esc(p.name)}">
              </div>
              <div class="field">
                <label>${esc(t('admCategory'))}</label>
                <select class="p-cat">
                  ${allCats.map((cat) => `<option value="${esc(cat)}" ${p.category === cat ? 'selected' : ''}>${esc(localizeCategory(cat))}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label>${esc(t('admPriceEur'))}</label>
                <input type="number" class="p-price" min="1" value="${p.price_eur}">
              </div>
            </div>
            <div class="prod-edit">
              <div class="field">
                <label>${esc(t('admShortDesc'))}</label>
                <input type="text" class="p-desc" value="${esc(p.short_desc)}">
              </div>
              <div class="field">
                <label>${esc(t('admComposition'))}</label>
                <input type="text" class="p-comp" value="${esc(p.composition)}">
              </div>
              <button type="button" class="btn save-prod-btn" data-pid="${p.id}">${esc(t('admSave'))}</button>
            </div>
            <button type="button" class="link-mini toggle-details-btn" data-pid="${p.id}">
              ${esc(isExp ? t('admHideDetails') : t('admEditDetails'))}
            </button>
            ${
              isExp
                ? `
              <div class="prod-extra-fields">
                <div class="field">
                  <label>${esc(t('admMaterialDesc'))}</label>
                  <input type="text" class="p-mat" value="${esc(p.material_html)}">
                </div>
                <div class="field">
                  <label>${esc(t('admLongDesc'))}</label>
                  <input type="text" class="p-long" value="${esc(p.long_desc_html)}">
                </div>
              </div>
            `
                : ''
            }
          </div>

          <div>
            <p class="section-mini-label">${esc(t('admStockLabel', p.total_stock))}</p>
            <div class="stock-list">
              ${p.variants
                .map(
                  (v) => `
                <div class="stock-chip ${v.stock <= 3 ? 'low' : ''}">
                  <span>${esc(v.size_label)}</span>
                  <input type="number" min="0" value="${v.stock}" data-vid="${v.id}">
                  <button type="button" class="save-stock-btn" data-vid="${v.id}">${esc(t('admSet'))}</button>
                  ${p.variants.length > 1 ? `<button type="button" class="del-var-btn" data-vid="${v.id}" title="${esc(t('admDelete'))}">&times;</button>` : ''}
                </div>
              `
                )
                .join('')}
            </div>
            <form class="add-var-form" data-pid="${p.id}">
              <input type="text" class="v-size-in" maxlength="12" required placeholder="${esc(t('admAddSizePh'))}">
              <input type="number" class="v-stock-in" min="0" value="8" required>
              <button type="submit" class="btn sm line">${esc(t('admAddSizeBtn'))}</button>
            </form>
          </div>
        </article>
      `;
        })
        .join('')}
    </div>
  `;
}

/* ---------- Promos Tab ---------- */
function renderPromosTab() {
  return `
    <form id="createPromoForm" class="promo-create">
      <div class="field"><label>${esc(t('admColCode'))}</label><input name="code" required placeholder="SPRING25"></div>
      <div class="field"><label>${esc(t('admColDesc'))}</label><input name="description" required placeholder="${esc(t('admPromoDescPh'))}"></div>
      <div class="field">
        <label>${esc(t('admColDiscount'))}</label>
        <select name="discount_type" id="promoTypeSel">
          <option value="percent">${esc(t('admTypePercent'))}</option>
          <option value="fixed">${esc(t('admTypeFixed'))}</option>
        </select>
      </div>
      <div class="field"><label>${esc(t('admValue'))}</label><input id="promoValueInput" name="discount_value" type="number" min="1" max="100" required value="10"></div>
      <div class="field"><label>${esc(t('admColMin'))}</label><input name="min_subtotal" type="number" min="0" value="0"></div>
      <button type="submit" class="btn">${esc(t('admAddPromo'))}</button>
    </form>

    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${esc(t('admColCode'))}</th>
              <th>${esc(t('admColDesc'))}</th>
              <th>${esc(t('admColDiscount'))}</th>
              <th>${esc(t('admColMin'))}</th>
              <th>${esc(t('admColStatus'))}</th>
              <th>${esc(t('admColAction'))}</th>
            </tr>
          </thead>
          <tbody>
            ${state.promos
              .map(
                (pr) => `
              <tr>
                <td><b style="font-variant-numeric:tabular-nums">${esc(pr.code)}</b></td>
                <td>${esc(pr.description)}</td>
                <td style="font-variant-numeric:tabular-nums;font-weight:500">${pr.discount_type === 'percent' ? pr.discount_value + '%' : '€' + pr.discount_value}</td>
                <td style="font-variant-numeric:tabular-nums">€${pr.min_subtotal}</td>
                <td><span class="badge ${pr.active ? 'ok' : 'muted'}">${pr.active ? esc(t('admActive')) : esc(t('admPaused'))}</span></td>
                <td><button type="button" class="btn sm line toggle-promo-btn" data-code="${esc(pr.code)}">${pr.active ? esc(t('admPause')) : esc(t('admActivate'))}</button></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ---------- Customers Tab ---------- */
function renderCustomersTab() {
  const roleLabels = t('admRoleLabels') || {};
  return `
    <div class="panel">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${esc(t('dFullName'))}</th>
              <th>${esc(t('dEmail'))}</th>
              <th>${esc(t('admColRole'))}</th>
              <th>${esc(t('admColCity'))}</th>
              <th>${esc(t('admColOrdersCount'))}</th>
              <th>${esc(t('admColTotalSpent'))}</th>
              <th>${esc(t('admColJoined'))}</th>
            </tr>
          </thead>
          <tbody>
            ${state.customers
              .map(
                (u) => `
              <tr>
                <td>
                  <div class="cust-cell">
                    <span class="cust-av">${esc(initials(u.full_name))}</span>
                    <b>${esc(u.full_name)}</b>
                  </div>
                </td>
                <td>${esc(u.email)}<div class="cell-meta">${esc(u.phone || '')}</div></td>
                <td><span class="badge ${u.role === 'admin' ? 'red' : ''}">${esc(roleLabels[u.role] || u.role)}</span></td>
                <td>${esc([u.city, u.country].filter(Boolean).join(', ') || '—')}</td>
                <td style="font-variant-numeric:tabular-nums;font-weight:600">${u.order_count}</td>
                <td style="font-variant-numeric:tabular-nums;font-weight:600">€${u.total_spent_eur}</td>
                <td class="cell-meta">${esc(u.created_at.slice(0, 10))}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ---------- Reviews & Subscribers Tab ---------- */
function renderCommunityTab() {
  return `
    <div class="community-stack">
      <div class="panel">
        <div class="panel-toolbar">
          <h2 class="panel-head-title">${esc(t('notesTitle'))} (${state.reviews.length})</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${esc(t('admColGarments'))}</th>
                <th>${esc(t('admColAuthor'))}</th>
                <th>${esc(t('admColRating'))}</th>
                <th>${esc(t('admColReview'))}</th>
                <th>${esc(t('admColAction'))}</th>
              </tr>
            </thead>
            <tbody>
              ${state.reviews
                .map(
                  (r) => `
                <tr>
                  <td><b>${esc(r.product_name)}</b></td>
                  <td>${esc(r.author_name)}<div class="cell-meta">${esc(r.author_location)}</div></td>
                  <td><span class="stars-txt">${'★'.repeat(r.rating)}</span></td>
                  <td><b>${esc(r.title)}</b><div class="cell-meta" style="color:var(--ink-2)">${esc(r.body)}</div></td>
                  <td><button type="button" class="btn sm soft-red del-review-btn" data-rid="${r.id}">${esc(t('admDelete'))}</button></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-toolbar">
          <h2 class="panel-head-title">${esc(t('newsTitle'))} (${state.subscribers.length})</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${esc(t('dEmail'))}</th>
                <th>${esc(t('admColLang'))}</th>
                <th>${esc(t('admColJoined'))}</th>
                <th>${esc(t('admColAction'))}</th>
              </tr>
            </thead>
            <tbody>
              ${state.subscribers
                .map(
                  (s) => `
                <tr>
                  <td><b>${esc(s.email)}</b></td>
                  <td><span class="badge">${esc(s.lang.toUpperCase())}</span></td>
                  <td class="cell-meta">${esc(fmtDate(s.created_at))}</td>
                  <td><button type="button" class="btn sm line del-sub-btn" data-sid="${s.id}">${esc(t('admDelete'))}</button></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

/* ---------- Account & Security Tab ---------- */
function renderAccountTab() {
  const u = state.user || {};
  const roleLabels = t('admRoleLabels') || {};
  const sessions = Number(u.active_sessions || 1);

  return `
    <div class="account-grid">
      <div class="settings-card">
        <div class="settings-head">
          <div class="profile-banner">
            <span class="profile-av-lg">${esc(initials(u.full_name))}</span>
            <div>
              <h2 class="settings-title">${esc(t('admProfileTitle'))}</h2>
              <p class="settings-sub">${esc(t('admProfileSub'))}</p>
            </div>
          </div>
          <span class="badge red">${esc(roleLabels[u.role] || 'Admin')}</span>
        </div>

        <div id="admProfileErr"></div>

        <form id="adminProfileForm" class="settings-form">
          <div class="form-row-2">
            <div class="field">
              <label for="admProfName">${esc(t('dFullName'))}</label>
              <input id="admProfName" name="full_name" required minlength="2" value="${esc(u.full_name || '')}">
            </div>
            <div class="field">
              <label for="admProfEmail">${esc(t('dEmail'))}</label>
              <input id="admProfEmail" name="email" type="email" required value="${esc(u.email || '')}">
            </div>
          </div>

          <div class="form-row-2">
            <div class="field">
              <label for="admProfPhone">${esc(t('dPhone'))}</label>
              <input id="admProfPhone" name="phone" value="${esc(u.phone || '')}" placeholder="+84 ...">
            </div>
            <div class="field">
              <label for="admProfCountry">${esc(t('dCountry'))}</label>
              <input id="admProfCountry" name="country" value="${esc(u.country || 'United Kingdom')}">
            </div>
          </div>

          <div class="field">
            <label for="admProfAddr">${esc(t('dAddress'))}</label>
            <input id="admProfAddr" name="address" value="${esc(u.address || '')}">
          </div>

          <div class="form-row-2">
            <div class="field">
              <label for="admProfCity">${esc(t('dCity'))}</label>
              <input id="admProfCity" name="city" value="${esc(u.city || '')}">
            </div>
            <div class="field">
              <label for="admProfPost">${esc(t('dPost'))}</label>
              <input id="admProfPost" name="postal_code" value="${esc(u.postal_code || '')}">
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:4px">
            <span class="cell-meta">${esc(t('admMemberSince'))}: ${esc((u.created_at || '').slice(0, 10))}</span>
            <button type="submit" class="btn" id="admSaveProfileBtn">${esc(t('admSaveProfile'))}</button>
          </div>
        </form>
      </div>

      <div class="account-col">
        <div class="settings-card">
          <div class="settings-head">
            <div>
              <h2 class="settings-title">${esc(t('admSecurityTitle'))}</h2>
              <p class="settings-sub">${esc(t('admSecuritySub'))}</p>
            </div>
          </div>

          <div id="admPwErr"></div>

          <form id="adminPasswordForm" class="settings-form">
            <div class="field">
              <label for="admCurPw">${esc(t('admCurPass'))}</label>
              <div class="pw-wrap">
                <input id="admCurPw" name="current_password" type="password" required autocomplete="current-password" placeholder="••••••••">
                <button type="button" class="pw-eye" data-pw-target="admCurPw" aria-label="Toggle visibility">${ICO.eye}</button>
              </div>
            </div>

            <div class="field">
              <label for="admNewPw">${esc(t('admNewPass'))}</label>
              <div class="pw-wrap">
                <input id="admNewPw" name="new_password" type="password" required minlength="8" autocomplete="new-password" placeholder="••••••••">
                <button type="button" class="pw-eye" data-pw-target="admNewPw" aria-label="Toggle visibility">${ICO.eye}</button>
              </div>
            </div>

            <div class="field">
              <label for="admConfPw">${esc(t('admConfirmPass'))}</label>
              <div class="pw-wrap">
                <input id="admConfPw" name="confirm_password" type="password" required minlength="8" autocomplete="new-password" placeholder="••••••••">
                <button type="button" class="pw-eye" data-pw-target="admConfPw" aria-label="Toggle visibility">${ICO.eye}</button>
              </div>
            </div>

            <div style="display:flex;justify-content:flex-end;padding-top:4px">
              <button type="submit" class="btn" id="admChangePwBtn">${esc(t('admChangePassBtn'))}</button>
            </div>
          </form>
        </div>

        <div class="settings-card">
          <div class="settings-head">
            <div>
              <h2 class="settings-title">${esc(t('admSessionsTitle'))}</h2>
              <p class="settings-sub">${esc(t('admSessionsSub'))}</p>
            </div>
          </div>

          <div class="session-row">
            <span class="session-count">${esc(t('admSessionsCount', sessions))}</span>
            <button type="button" class="btn line sm" id="revokeSessionsBtn">${esc(t('admRevokeOthers'))}</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

/* ---------- Workspace Shell & Smooth Tab Rendering ---------- */
function renderDashboard() {
  const ov = state.overview;
  renderSidebarNav();

  app.innerHTML = `
    <header class="page-head">
      <div>
        <p class="page-context">${esc(t('seasonTop'))} · ${esc(t('seasonSub'))}</p>
        <h1 class="page-title">${esc(t('admShedLedger'))}</h1>
      </div>
      <div class="head-actions">
        <button type="button" class="btn line sm" id="refreshBtn">
          ${ICO.refresh}
          <span>${esc(t('admRefresh'))}</span>
        </button>
      </div>
    </header>

    <section class="kpis" aria-label="Key metrics">
      <div class="kpi primary">
        <div class="kpi-top"><span class="kpi-label">${esc(t('admRevenue'))}</span><span class="kpi-dot" aria-hidden="true"></span></div>
        <span class="kpi-val">€${ov.revenue_eur}</span>
      </div>
      <div class="kpi">
        <div class="kpi-top"><span class="kpi-label">${esc(t('admOrders'))}</span><span class="kpi-dot" aria-hidden="true"></span></div>
        <span class="kpi-val">${ov.total_orders}</span>
      </div>
      <div class="kpi ${ov.low_stock_count > 0 ? 'warn' : ''}">
        <div class="kpi-top"><span class="kpi-label">${esc(t('admLowStock'))}</span><span class="kpi-dot" aria-hidden="true"></span></div>
        <span class="kpi-val">${ov.low_stock_count}</span>
      </div>
      <div class="kpi">
        <div class="kpi-top"><span class="kpi-label">${esc(t('admCustomers'))}</span><span class="kpi-dot" aria-hidden="true"></span></div>
        <span class="kpi-val">${ov.customers}</span>
      </div>
      <div class="kpi">
        <div class="kpi-top"><span class="kpi-label">${esc(t('admSubscribers'))}</span><span class="kpi-dot" aria-hidden="true"></span></div>
        <span class="kpi-val">${ov.subscribers}</span>
      </div>
    </section>

    <section id="tabContent"></section>
  `;

  app.querySelector('#refreshBtn').onclick = () => loadAll().then(() => toast('OK'));
  renderTabSection();
}

function renderTabSection() {
  const container = app.querySelector('#tabContent');
  if (!container) return;

  container.innerHTML =
    state.tab === 'orders'
      ? renderOrdersTab()
      : state.tab === 'products'
      ? renderProductsTab()
      : state.tab === 'promos'
      ? renderPromosTab()
      : state.tab === 'customers'
      ? renderCustomersTab()
      : state.tab === 'account'
      ? renderAccountTab()
      : renderCommunityTab();

  bindTabEvents(container);
}

function bindTabEvents(scope) {
  const ordSearch = scope.querySelector('#admOrderSearch');
  if (ordSearch) {
    ordSearch.oninput = (e) => {
      state.orderQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderTabSection();
      const fresh = app.querySelector('#admOrderSearch');
      if (fresh) {
        fresh.focus();
        fresh.setSelectionRange(pos, pos);
      }
    };
  }
  const ordFilter = scope.querySelector('#admOrderFilter');
  if (ordFilter) {
    ordFilter.onchange = (e) => {
      state.orderStatus = e.target.value;
      renderTabSection();
    };
  }

  scope.querySelectorAll('.order-status-sel').forEach((sel) => {
    sel.onchange = async () => {
      try {
        await api.adminUpdateOrderStatus(Number(sel.dataset.id), sel.value);
        toast(`Status -> ${sel.value}`);
        await loadAll();
      } catch (err) {
        toast(err.message, true);
        await loadAll();
      }
    };
  });

  if (state.tab === 'products') {
    paintAdminSpritePreviews();

    const prodSearch = scope.querySelector('#admProdSearch');
    if (prodSearch) {
      prodSearch.oninput = (e) => {
        state.prodQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderTabSection();
        const fresh = app.querySelector('#admProdSearch');
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      };
    }
    const prodCatSel = scope.querySelector('#admProdCatFilter');
    if (prodCatSel) {
      prodCatSel.onchange = (e) => {
        state.prodCategory = e.target.value;
        renderTabSection();
      };
    }

    const toggleCreateBtn = scope.querySelector('#toggleCreateProdBtn');
    if (toggleCreateBtn) {
      toggleCreateBtn.onclick = () => {
        state.createFormOpen = !state.createFormOpen;
        renderTabSection();
      };
    }
    const cancelCreateBtn = scope.querySelector('#cancelCreateProdBtn');
    if (cancelCreateBtn) {
      cancelCreateBtn.onclick = () => {
        state.createFormOpen = false;
        renderTabSection();
      };
    }

    const createProdForm = scope.querySelector('#createProductForm');
    if (createProdForm) {
      createProdForm.onsubmit = async (e) => {
        e.preventDefault();
        const submitBtn = createProdForm.querySelector('#submitCreateProdBtn');
        const fd = new FormData(createProdForm);
        const variants = parseVariantsInput(fd.get('variants_text'));
        if (!variants.length) {
          toast('Enter at least one size (e.g. S:8, M:12)', true);
          return;
        }
        submitBtn.disabled = true;
        try {
          const res = await api.adminCreateProduct({
            name: String(fd.get('name') || '').trim(),
            category: String(fd.get('category') || 'Shirts'),
            price_eur: Number(fd.get('price_eur')),
            composition: String(fd.get('composition') || '100% cotton').trim(),
            short_desc: String(fd.get('short_desc') || '').trim(),
            material_html: String(fd.get('material_html') || '').trim(),
            long_desc_html: String(fd.get('long_desc_html') || '').trim(),
            hanger_style: String(fd.get('hanger_style') || 'auto'),
            variants,
            active: true,
          });
          const newId = res.product.id;
          const frontFile = createProdForm.querySelector('input[name="front_file"]')?.files?.[0];
          const backFile = createProdForm.querySelector('input[name="back_file"]')?.files?.[0];
          if (frontFile) await api.adminUploadProductImage(newId, 'front', frontFile);
          if (backFile) await api.adminUploadProductImage(newId, 'back', backFile);
          state.createFormOpen = false;
          toast(t('admProdCreated'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
          submitBtn.disabled = false;
        }
      };
    }

    scope.querySelectorAll('.save-prod-btn').forEach((btn) => {
      btn.onclick = async () => {
        const pid = Number(btn.dataset.pid);
        const card = scope.querySelector(`.prod-card[data-pid="${pid}"]`);
        const payload = {
          name: card.querySelector('.p-name').value.trim(),
          category: card.querySelector('.p-cat').value,
          price_eur: Number(card.querySelector('.p-price').value),
          short_desc: card.querySelector('.p-desc').value.trim(),
          composition: card.querySelector('.p-comp').value.trim(),
        };
        const matEl = card.querySelector('.p-mat');
        const longEl = card.querySelector('.p-long');
        if (matEl) payload.material_html = matEl.value.trim();
        if (longEl) payload.long_desc_html = longEl.value.trim();
        try {
          await api.adminUpdateProduct(pid, payload);
          toast(t('admProdSaved'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.toggle-active-btn').forEach((btn) => {
      btn.onclick = async () => {
        const pid = Number(btn.dataset.pid);
        const nextActive = btn.dataset.active !== '1';
        try {
          await api.adminUpdateProduct(pid, { active: nextActive });
          toast('Updated');
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.del-prod-btn').forEach((btn) => {
      btn.onclick = async () => {
        const pid = Number(btn.dataset.pid);
        if (state.confirmDelPid !== pid) {
          state.confirmDelPid = pid;
          renderTabSection();
          return;
        }
        try {
          await api.adminDeleteProduct(pid);
          state.confirmDelPid = null;
          toast(t('admProdDeleted'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.toggle-details-btn').forEach((btn) => {
      btn.onclick = () => {
        const pid = Number(btn.dataset.pid);
        if (state.expandedProds.has(pid)) state.expandedProds.delete(pid);
        else state.expandedProds.add(pid);
        renderTabSection();
      };
    });

    scope.querySelectorAll('.save-stock-btn').forEach((btn) => {
      btn.onclick = async () => {
        const vid = Number(btn.dataset.vid);
        const input = scope.querySelector(`input[data-vid="${vid}"]`);
        const stock = Number(input.value);
        try {
          await api.adminUpdateStock(vid, stock);
          toast('Stock saved');
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.add-var-form').forEach((form) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const pid = Number(form.dataset.pid);
        const sz = form.querySelector('.v-size-in').value.trim();
        const stk = Number(form.querySelector('.v-stock-in').value || 0);
        if (!sz) return;
        try {
          await api.adminAddVariant(pid, sz, stk);
          toast(t('admSizeAdded'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.del-var-btn').forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api.adminDeleteVariant(Number(btn.dataset.vid));
          toast(t('admSizeDeleted'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.img-file-input').forEach((inp) => {
      inp.onchange = async () => {
        const file = inp.files && inp.files[0];
        if (!file) return;
        const pid = Number(inp.dataset.pid);
        const side = inp.dataset.side;
        const lbl = inp.closest('.upload-label')?.querySelector('span');
        if (lbl) lbl.textContent = t('admUploading');
        try {
          await api.adminUploadProductImage(pid, side, file);
          toast(t('admImgSaved'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
          if (lbl) lbl.textContent = t('admUploadImg');
        }
      };
    });

    scope.querySelectorAll('.reset-img-btn').forEach((btn) => {
      btn.onclick = async () => {
        const pid = Number(btn.dataset.pid);
        const side = btn.dataset.side;
        try {
          await api.adminResetProductImage(pid, side);
          toast(t('admImgReset'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.hanger-pill').forEach((btn) => {
      btn.onclick = async () => {
        const pid = Number(btn.dataset.pid);
        const hanger_style = btn.dataset.hanger;
        try {
          await api.adminUpdateProduct(pid, { hanger_style });
          toast(t('admHangerSaved'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });

    scope.querySelectorAll('.img-url-form').forEach((form) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const pid = Number(form.dataset.pid);
        const side = form.querySelector('.img-url-side').value;
        const url = form.querySelector('.img-url-input').value.trim();
        if (!url) return;
        try {
          await api.adminSetProductImageUrl(pid, side, url);
          toast(t('admImgSaved'));
          await loadAll();
        } catch (err) {
          toast(err.message, true);
        }
      };
    });
  }

  const createPromoForm = scope.querySelector('#createPromoForm');
  if (createPromoForm) {
    const typeSel = createPromoForm.querySelector('#promoTypeSel');
    const valInput = createPromoForm.querySelector('#promoValueInput');
    if (typeSel && valInput) {
      const syncMax = () => {
        if (typeSel.value === 'percent') valInput.max = '100';
        else valInput.removeAttribute('max');
      };
      syncMax();
      typeSel.onchange = syncMax;
    }
    createPromoForm.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.adminCreatePromo({
          code: fd.get('code'),
          description: fd.get('description'),
          discount_type: fd.get('discount_type'),
          discount_value: Number(fd.get('discount_value')),
          min_subtotal: Number(fd.get('min_subtotal') || 0),
          active: true,
        });
        toast('Promo created');
        await loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    };
  }

  scope.querySelectorAll('.toggle-promo-btn').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api.adminTogglePromo(btn.dataset.code);
        toast('Updated');
        await loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    };
  });

  scope.querySelectorAll('.del-review-btn').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api.adminDeleteReview(Number(btn.dataset.rid));
        toast('Review removed');
        await loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    };
  });

  scope.querySelectorAll('.del-sub-btn').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api.adminDeleteSubscriber(Number(btn.dataset.sid));
        toast('Subscriber removed');
        await loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    };
  });

  // Account & Security tab bindings
  const profileForm = scope.querySelector('#adminProfileForm');
  if (profileForm) {
    profileForm.onsubmit = async (e) => {
      e.preventDefault();
      const errBox = scope.querySelector('#admProfileErr');
      const btn = scope.querySelector('#admSaveProfileBtn');
      errBox.innerHTML = '';
      btn.disabled = true;
      const fd = new FormData(profileForm);
      try {
        const res = await api.adminUpdateProfile({
          full_name: String(fd.get('full_name') || '').trim(),
          email: String(fd.get('email') || '').trim(),
          phone: String(fd.get('phone') || '').trim(),
          address: String(fd.get('address') || '').trim(),
          city: String(fd.get('city') || '').trim(),
          postal_code: String(fd.get('postal_code') || '').trim(),
          country: String(fd.get('country') || 'United Kingdom').trim(),
        });
        state.user = res.user;
        syncChrome();
        toast(t('admProfileSaved'));
        await loadAll();
      } catch (err) {
        errBox.innerHTML = `<div class="alert">${esc(err.message)}</div>`;
        btn.disabled = false;
      }
    };
  }

  scope.querySelectorAll('.pw-eye').forEach((btn) => {
    btn.onclick = () => {
      const inp = scope.querySelector(`#${btn.dataset.pwTarget}`);
      if (!inp) return;
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      btn.innerHTML = showing ? ICO.eye : ICO.eyeOff;
    };
  });

  const pwForm = scope.querySelector('#adminPasswordForm');
  if (pwForm) {
    pwForm.onsubmit = async (e) => {
      e.preventDefault();
      const errBox = scope.querySelector('#admPwErr');
      const btn = scope.querySelector('#admChangePwBtn');
      errBox.innerHTML = '';
      const fd = new FormData(pwForm);
      const current_password = String(fd.get('current_password') || '');
      const new_password = String(fd.get('new_password') || '');
      const confirm_password = String(fd.get('confirm_password') || '');
      if (new_password !== confirm_password) {
        errBox.innerHTML = `<div class="alert">${esc(t('admPassMismatch'))}</div>`;
        return;
      }
      btn.disabled = true;
      try {
        await api.adminChangePassword({ current_password, new_password, confirm_password });
        pwForm.reset();
        toast(t('admPassChanged'));
        await loadAll();
      } catch (err) {
        errBox.innerHTML = `<div class="alert">${esc(err.message)}</div>`;
        btn.disabled = false;
      }
    };
  }

  const revokeBtn = scope.querySelector('#revokeSessionsBtn');
  if (revokeBtn) {
    revokeBtn.onclick = async () => {
      try {
        const res = await api.adminRevokeOtherSessions();
        toast(t('admRevokedDone', res.revoked || 0));
        await loadAll();
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
}

const adminUserCard = $('#adminUserCard');
if (adminUserCard) {
  adminUserCard.onclick = (e) => {
    if (e.target.closest('#adminLogoutBtn')) return;
    state.tab = 'account';
    closeMobileNav();
    renderSidebarNav();
    renderTabSection();
  };
}

logoutBtn.onclick = async (e) => {
  e.stopPropagation();
  await api.adminLogout();
  toast(t('dSignOut'));
  window.location.replace('/admin/login');
};

loadAll().catch((err) => {
  app.innerHTML = `<div class="alert">${esc(err.message)}</div>`;
});
