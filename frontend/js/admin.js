/** The 2H Admin Ledger SPA (Dark/Light + full EN/VI + Orders Search/Filter/CSV + Stock + Promos + Customers + Reviews & Mailing) */
import { api } from './api.js';
import { CATEGORY_VI, getLang, localizeCategory, localizeProduct, t, toggleLang } from './i18n.js';
import { getTheme, initTheme, toggleTheme } from './theme.js';

const app = document.querySelector('#app');
const logoutBtn = document.querySelector('#adminLogoutBtn');
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

initTheme();

let toastTimer = 0;
function toast(msg, isErr = false) {
  const el = document.querySelector('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2600);
}

const BASE_CATEGORIES = ['Coats', 'Shirts', 'Dungarees', 'Aprons', 'Trousers', 'Vests', 'Knitwear', 'Shorts'];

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

function syncChrome() {
  document.querySelector('#admSep').textContent = t('admLedger');
  document.querySelector('#admBackLink').textContent = t('admStorefront');
  logoutBtn.textContent = t('dSignOut');
  document.querySelector('#admLangBtn').textContent = getLang() === 'en' ? 'VI' : 'EN';
  document.querySelector('#admThemeLabel').textContent = getTheme() === 'dark' ? t('themeLight') : t('themeDark');
}

document.querySelector('#admLangBtn').onclick = () => toggleLang();
document.querySelector('#admThemeBtn').onclick = () => toggleTheme();
window.addEventListener('loamy:themechange', syncChrome);
window.addEventListener('loamy:langchange', () => {
  syncChrome();
  if (state.user && state.user.role === 'admin') renderDashboard();
  else renderLogin();
});

async function loadAll() {
  syncChrome();
  const meRes = await api.me();
  state.user = meRes.user;
  if (!state.user || state.user.role !== 'admin') {
    logoutBtn.hidden = true;
    window.location.replace('/login?next=/admin&mode=admin');
    return;
  }
  logoutBtn.hidden = false;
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

function renderLogin(errMsg = '') {
  app.innerHTML = `
    <div class="login-box">
      <p class="cap">The 2H · Studio Ledger</p>
      <h1 class="headline" style="font-size:44px">${esc(t('admSignIn'))}</h1>
      ${errMsg ? `<div class="alert">${esc(errMsg)}</div>` : ''}
      <form id="adminLoginForm" style="display:flex;flex-direction:column;gap:14px">
        <div class="field"><label for="aEmail">${esc(t('dEmail'))}</label><input id="aEmail" name="email" type="email" required placeholder="admin@the2h.shop" autocomplete="email"></div>
        <div class="field"><label for="aPass">${esc(t('dPassword'))}</label><input id="aPass" name="password" type="password" required placeholder="••••••••" autocomplete="current-password"></div>
        <button type="submit" class="btn">${esc(t('admEnter'))}</button>
      </form>
    </div>
  `;
  app.querySelector('#adminLoginForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await api.login(fd.get('email'), fd.get('password'));
      if (res.user.role !== 'admin') {
        return renderLogin('Admin role required.');
      }
      toast('OK');
      await loadAll();
    } catch (err) {
      renderLogin(err.message);
    }
  };
}

const ALLOWED_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: ['pending'],
};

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
    <div class="orders-toolbar">
      <div class="orders-toolbar-left">
        <input type="search" id="admOrderSearch" class="adm-search" placeholder="${esc(t('admSearchOrders'))}" value="${esc(state.orderQuery)}">
        <select id="admOrderFilter" class="inline-select" aria-label="${esc(t('admColStatus'))}">
          <option value="all" ${state.orderStatus === 'all' ? 'selected' : ''}>${esc(t('admAllStatuses'))}</option>
          ${STATUSES.map((st) => `<option value="${st}" ${state.orderStatus === st ? 'selected' : ''}>${esc(sLabels[st] || st)}</option>`).join('')}
        </select>
      </div>
      <a href="/api/admin/orders/export.csv" download="the-2h-orders.csv" class="btn line sm" style="display:inline-grid;place-items:center;text-decoration:none">${esc(t('admExportCsv'))}</a>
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
                <div style="font-weight:700;font-size:15px">${esc(o.order_code)}</div>
                <div class="cap" style="color:var(--ink-muted);margin-top:4px">${esc(o.created_at.replace('T', ' '))}</div>
                <div class="cap" style="margin-top:4px">${esc(payLabels[o.payment_method] || o.payment_method)}</div>
              </td>
              <td>
                <div style="font-weight:700">${esc(o.full_name)}</div>
                <div style="font-size:12.5px;color:var(--ink-muted)">${esc(o.email)} · ${esc(o.phone)}</div>
                <div style="font-size:12.5px;margin-top:4px">${esc(o.address)}, ${esc(o.city)} ${esc(o.postal_code)}, ${esc(o.country)}</div>
                ${o.notes ? `<div style="font-size:12px;color:var(--accent);margin-top:4px">${esc(o.notes)}</div>` : ''}
              </td>
              <td>
                ${o.items
                  .map(
                    (it) =>
                      `<div style="margin-bottom:4px"><b>${esc(it.product_name)}</b> (${esc(it.size_label)}) &times; ${it.quantity} — €${it.unit_price_eur * it.quantity}</div>`
                  )
                  .join('')}
              </td>
              <td>
                <div>${esc(t('dSubtotal', o.items.reduce((a, x) => a + x.quantity, 0)))}: €${o.subtotal_eur}</div>
                ${o.kit_discount_eur ? `<div style="color:var(--accent)">Kit: &minus;€${o.kit_discount_eur}</div>` : ''}
                ${o.promo_discount_eur ? `<div style="color:var(--accent)">${esc(o.promo_code)}: &minus;€${o.promo_discount_eur}</div>` : ''}
                <div>${esc(t('dShipping'))}: ${o.shipping_eur ? '€' + o.shipping_eur : esc(t('dFree'))}</div>
                <div style="font-weight:700;margin-top:4px;font-size:16px">€${o.total_eur}</div>
              </td>
              <td>
                <select class="inline-select order-status-sel" data-id="${o.id}" ${(ALLOWED_STATUS_TRANSITIONS[o.status] || []).length === 0 ? 'disabled' : ''}>
                  ${[o.status, ...(ALLOWED_STATUS_TRANSITIONS[o.status] || [])]
                    .map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${esc(sLabels[st] || st)}</option>`)
                    .join('')}
                </select>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>`
        : `<p class="cap" style="color:var(--ink-muted)">${esc(t('dNoOrders'))}</p>`
    }
  `;
}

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
}

function renderImageSlot(p, side) {
  const isFront = side === 'front';
  const customUrl = isFront ? p.custom_front_url : p.custom_back_url;
  const box = isFront ? p.default_front_box || p.front_box : p.default_back_box || p.back_box;
  const sideLabel = isFront ? t('admFrontImg') : t('admBackImg');
  return `
    <div class="media-slot">
      <div class="media-slot-head">
        <span class="cap">${esc(sideLabel)}</span>
        <span class="badge ${customUrl ? 'red' : 'muted'}">${esc(customUrl ? t('admCustomBadge') : t('admStudioBadge'))}</span>
      </div>
      <div class="media-frame">
        ${
          customUrl
            ? `<img src="${esc(customUrl)}" alt="${esc(p.name)} ${esc(side)}">`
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
            ? `<button type="button" class="btn sm red reset-img-btn" data-pid="${p.id}" data-side="${side}">${esc(t('admResetImg'))}</button>`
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
    <div class="orders-toolbar">
      <div class="orders-toolbar-left">
        <input type="search" id="admProdSearch" class="adm-search" placeholder="${esc(t('admSearchProds'))}" value="${esc(state.prodQuery)}">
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
      <button type="button" class="btn ${state.createFormOpen ? 'line' : 'red'} sm" id="toggleCreateProdBtn">
        ${esc(state.createFormOpen ? t('admCloseForm') : t('admAddProduct'))}
      </button>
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
        <div class="prod-card" data-pid="${p.id}">
          <div class="prod-head">
            <div>
              <span class="cap" style="color:var(--ink-muted)">${esc(loc.category)} · #${p.id}</span>
              <h3>${esc(loc.name)}</h3>
            </div>
            <div class="prod-head-acts">
              <button type="button" class="btn sm ${p.active ? 'line' : 'red'} toggle-active-btn" data-pid="${p.id}" data-active="${p.active ? 1 : 0}">
                ${p.active ? esc(t('admActive')) : esc(t('admHidden'))}
              </button>
              <button type="button" class="btn sm ${confirmingDel ? 'red' : 'line'} del-prod-btn" data-pid="${p.id}">
                ${esc(confirmingDel ? t('admConfirmDel') : t('admDelete'))}
              </button>
            </div>
          </div>

          <div class="prod-media-box">
            <p class="cap" style="margin-bottom:8px;color:var(--ink-muted)">${esc(t('admImages'))}</p>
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
            <button type="button" class="cap link-mini toggle-details-btn" data-pid="${p.id}">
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
            <p class="cap" style="margin-bottom:8px">${esc(t('admStockLabel', p.total_stock))}</p>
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
        </div>
      `;
        })
        .join('')}
    </div>
  `;
}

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
              <td><b>${esc(pr.code)}</b></td>
              <td>${esc(pr.description)}</td>
              <td>${pr.discount_type === 'percent' ? pr.discount_value + '%' : '€' + pr.discount_value}</td>
              <td>€${pr.min_subtotal}</td>
              <td><span class="badge ${pr.active ? '' : 'muted'}">${pr.active ? esc(t('admActive')) : esc(t('admPaused'))}</span></td>
              <td><button type="button" class="btn sm line toggle-promo-btn" data-code="${esc(pr.code)}">${pr.active ? esc(t('admPause')) : esc(t('admActivate'))}</button></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderCustomersTab() {
  const roleLabels = t('admRoleLabels') || {};
  return `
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
              <td><b>${esc(u.full_name)}</b></td>
              <td>${esc(u.email)}<div style="font-size:12px;color:var(--ink-muted)">${esc(u.phone || '')}</div></td>
              <td><span class="badge ${u.role === 'admin' ? 'red' : ''}">${esc(roleLabels[u.role] || u.role)}</span></td>
              <td>${esc([u.city, u.country].filter(Boolean).join(', ') || '—')}</td>
              <td><b>${u.order_count}</b></td>
              <td><b>€${u.total_spent_eur}</b></td>
              <td class="cap" style="color:var(--ink-muted)">${esc(u.created_at.slice(0, 10))}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderCommunityTab() {
  return `
    <div style="display:flex;flex-direction:column;gap:24px">
      <div>
        <h2 class="subhead" style="margin-bottom:12px">${esc(t('notesTitle'))} (${state.reviews.length})</h2>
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
                  <td>${esc(r.author_name)}<div class="cap" style="color:var(--ink-muted)">${esc(r.author_location)}</div></td>
                  <td style="color:var(--accent);font-weight:700">${'★'.repeat(r.rating)}</td>
                  <td><b>${esc(r.title)}</b><div style="font-size:13px;color:var(--ink-muted);margin-top:3px">${esc(r.body)}</div></td>
                  <td><button type="button" class="btn sm red del-review-btn" data-rid="${r.id}">${esc(t('admDelete'))}</button></td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 class="subhead" style="margin-bottom:12px">${esc(t('newsTitle'))} (${state.subscribers.length})</h2>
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
                  <td class="cap" style="color:var(--ink-muted)">${esc(s.created_at.replace('T', ' '))}</td>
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

function renderDashboard() {
  const ov = state.overview;
  app.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px">
      <div>
        <p class="cap">${esc(t('seasonTop'))} · ${esc(t('seasonSub'))}</p>
        <h1 class="headline">${esc(t('admShedLedger'))}</h1>
      </div>
      <button type="button" class="btn line sm" id="refreshBtn">${esc(t('admRefresh'))}</button>
    </div>

    <div class="kpis">
      <div class="kpi"><span class="cap">${esc(t('admRevenue'))}</span><span class="val">€${ov.revenue_eur}</span></div>
      <div class="kpi"><span class="cap">${esc(t('admOrders'))}</span><span class="val">${ov.total_orders}</span></div>
      <div class="kpi ${ov.low_stock_count > 0 ? 'warn' : ''}"><span class="cap">${esc(t('admLowStock'))}</span><span class="val">${ov.low_stock_count}</span></div>
      <div class="kpi"><span class="cap">${esc(t('admCustomers'))}</span><span class="val">${ov.customers}</span></div>
      <div class="kpi"><span class="cap">${esc(t('admSubscribers'))}</span><span class="val">${ov.subscribers}</span></div>
    </div>

    <div class="tabs">
      <button type="button" class="cap ${state.tab === 'orders' ? 'on' : ''}" data-tab="orders">${esc(t('admTabOrders'))} (${state.orders.length})</button>
      <button type="button" class="cap ${state.tab === 'products' ? 'on' : ''}" data-tab="products">${esc(t('admTabProducts'))} (${state.products.length})</button>
      <button type="button" class="cap ${state.tab === 'promos' ? 'on' : ''}" data-tab="promos">${esc(t('admTabPromos'))} (${state.promos.length})</button>
      <button type="button" class="cap ${state.tab === 'customers' ? 'on' : ''}" data-tab="customers">${esc(t('admTabCustomers'))} (${state.customers.length})</button>
      <button type="button" class="cap ${state.tab === 'community' ? 'on' : ''}" data-tab="community">${esc(t('admTabCommunity'))} (${state.reviews.length + state.subscribers.length})</button>
    </div>

    <section id="tabContent">
      ${
        state.tab === 'orders'
          ? renderOrdersTab()
          : state.tab === 'products'
          ? renderProductsTab()
          : state.tab === 'promos'
          ? renderPromosTab()
          : state.tab === 'customers'
          ? renderCustomersTab()
          : renderCommunityTab()
      }
    </section>
  `;

  app.querySelector('#refreshBtn').onclick = () => loadAll().then(() => toast('OK'));
  app.querySelectorAll('.tabs button').forEach((b) => {
    b.onclick = () => {
      state.tab = b.dataset.tab;
      renderDashboard();
    };
  });

  const ordSearch = app.querySelector('#admOrderSearch');
  if (ordSearch) {
    ordSearch.oninput = (e) => {
      state.orderQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderDashboard();
      const fresh = app.querySelector('#admOrderSearch');
      if (fresh) {
        fresh.focus();
        fresh.setSelectionRange(pos, pos);
      }
    };
  }
  const ordFilter = app.querySelector('#admOrderFilter');
  if (ordFilter) {
    ordFilter.onchange = (e) => {
      state.orderStatus = e.target.value;
      renderDashboard();
    };
  }

  app.querySelectorAll('.order-status-sel').forEach((sel) => {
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

  app.querySelectorAll('.save-prod-btn').forEach((btn) => {
    btn.onclick = async () => {
      const pid = Number(btn.dataset.pid);
      const card = app.querySelector(`.prod-card[data-pid="${pid}"]`);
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

  app.querySelectorAll('.toggle-active-btn').forEach((btn) => {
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

  app.querySelectorAll('.del-prod-btn').forEach((btn) => {
    btn.onclick = async () => {
      const pid = Number(btn.dataset.pid);
      if (state.confirmDelPid !== pid) {
        state.confirmDelPid = pid;
        renderDashboard();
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

  app.querySelectorAll('.toggle-details-btn').forEach((btn) => {
    btn.onclick = () => {
      const pid = Number(btn.dataset.pid);
      if (state.expandedProds.has(pid)) state.expandedProds.delete(pid);
      else state.expandedProds.add(pid);
      renderDashboard();
    };
  });

  app.querySelectorAll('.save-stock-btn').forEach((btn) => {
    btn.onclick = async () => {
      const vid = Number(btn.dataset.vid);
      const input = app.querySelector(`input[data-vid="${vid}"]`);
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

  if (state.tab === 'products') {
    paintAdminSpritePreviews();

    const prodSearch = app.querySelector('#admProdSearch');
    if (prodSearch) {
      prodSearch.oninput = (e) => {
        state.prodQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderDashboard();
        const fresh = app.querySelector('#admProdSearch');
        if (fresh) {
          fresh.focus();
          fresh.setSelectionRange(pos, pos);
        }
      };
    }
    const prodCatSel = app.querySelector('#admProdCatFilter');
    if (prodCatSel) {
      prodCatSel.onchange = (e) => {
        state.prodCategory = e.target.value;
        renderDashboard();
      };
    }

    const toggleCreateBtn = app.querySelector('#toggleCreateProdBtn');
    if (toggleCreateBtn) {
      toggleCreateBtn.onclick = () => {
        state.createFormOpen = !state.createFormOpen;
        renderDashboard();
      };
    }
    const cancelCreateBtn = app.querySelector('#cancelCreateProdBtn');
    if (cancelCreateBtn) {
      cancelCreateBtn.onclick = () => {
        state.createFormOpen = false;
        renderDashboard();
      };
    }

    const createProdForm = app.querySelector('#createProductForm');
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

    app.querySelectorAll('.add-var-form').forEach((form) => {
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

    app.querySelectorAll('.del-var-btn').forEach((btn) => {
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

    app.querySelectorAll('.img-file-input').forEach((inp) => {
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

    app.querySelectorAll('.reset-img-btn').forEach((btn) => {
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

    app.querySelectorAll('.img-url-form').forEach((form) => {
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

  const createPromoForm = app.querySelector('#createPromoForm');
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

  app.querySelectorAll('.toggle-promo-btn').forEach((btn) => {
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

  app.querySelectorAll('.del-review-btn').forEach((btn) => {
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

  app.querySelectorAll('.del-sub-btn').forEach((btn) => {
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
}

logoutBtn.onclick = async () => {
  await api.logout();
  toast(t('dSignOut'));
  await loadAll();
};

loadAll().catch((err) => {
  app.innerHTML = `<div class="alert">${esc(err.message)}</div>`;
});
