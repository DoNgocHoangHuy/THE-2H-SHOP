/** Full-stack slide-over drawer controller: Tote, Checkout, Order Tracking, Account Auth (EN/VI). */
import { api } from './api.js';
import { getLang, PRODUCT_VI, t } from './i18n.js';

const $ = (s) => document.querySelector(s);
const esc = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const STATUS_FLOW = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];

function pName(productId, fallbackName) {
  if (getLang() === 'vi' && PRODUCT_VI[productId]) return PRODUCT_VI[productId].name;
  return fallbackName;
}

function pCat(productId, fallbackCat) {
  if (getLang() === 'vi' && PRODUCT_VI[productId]) return PRODUCT_VI[productId].category;
  return fallbackCat;
}

export function createDrawerController({ onCartChange, onOrderPlaced, paintThumbById, toast }) {
  const backdrop = $('#drawerBackdrop');
  const drawer = $('#drawer');
  const titleEl = $('#drawerTitle');
  const kickerEl = $('#drawerKicker');
  const bodyEl = $('#drawerBody');
  const tabsEl = $('#drawerTabs');
  const closeBtn = $('#drawerClose');
  const accountBtn = $('#accountBtn');

  let isOpen = false;
  let activeView = 'tote';
  let authMode = 'login';
  let editingProfile = false;
  let state = {
    cart: null,
    user: null,
    lastOrder: null,
    trackedOrder: null,
    myOrders: [],
    paymentMethod: 'card',
  };

  function syncChromeLang() {
    if (closeBtn) closeBtn.textContent = t('dClose');
    const tabMap = { tote: t('dTabTote'), track: t('dTabTrack'), account: t('dTabAccount') };
    tabsEl.querySelectorAll('button').forEach((b) => {
      if (tabMap[b.dataset.tab]) b.textContent = tabMap[b.dataset.tab];
    });
    syncNavUser();
  }

  function syncNavUser() {
    if (!accountBtn) return;
    if (state.user) {
      const first = (state.user.full_name || t('navAccount')).split(' ')[0];
      accountBtn.textContent = state.user.role === 'admin' ? `${first} (${t('navAdmin')})` : first;
    } else {
      accountBtn.textContent = t('navAccount');
    }
  }

  async function refreshUser() {
    try {
      const res = await api.me();
      state.user = res.user;
      syncNavUser();
      if (state.user) {
        const oRes = await api.getMyOrders();
        state.myOrders = oRes.orders || [];
      } else {
        state.myOrders = [];
      }
    } catch {
      state.user = null;
      state.myOrders = [];
      syncNavUser();
    }
  }

  async function refreshCart() {
    try {
      state.cart = await api.getCart();
      onCartChange?.(state.cart);
    } catch (e) {
      toast?.(e.message, true);
    }
  }

  function setCart(cart) {
    state.cart = cart;
    onCartChange?.(cart);
    if (isOpen && activeView === 'tote') render();
  }

  function open(view = 'tote') {
    activeView = view;
    isOpen = true;
    syncChromeLang();
    backdrop.classList.add('on');
    drawer.classList.add('on');
    backdrop.setAttribute('aria-hidden', 'false');
    drawer.setAttribute('aria-hidden', 'false');
    render();
    if (view === 'tote' || view === 'checkout') {
      refreshCart().then(() => isOpen && render());
    } else if (view === 'account') {
      refreshUser().then(() => isOpen && render());
    }
  }

  function close() {
    isOpen = false;
    backdrop.classList.remove('on');
    drawer.classList.remove('on');
    backdrop.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('aria-hidden', 'true');
  }

  function setHeader(kicker, title, tabKey) {
    kickerEl.textContent = kicker;
    titleEl.textContent = title;
    tabsEl.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabKey);
    });
  }

  function renderStatusTimeline(status) {
    const labels = t('admStatusLabels') || {};
    if (status === 'cancelled') {
      return `<div class="d-alert cap">${esc(labels.cancelled || 'CANCELLED')}</div>`;
    }
    const idx = STATUS_FLOW.indexOf(status);
    return `<div class="status-steps">${STATUS_FLOW.map((st, i) => {
      const cls = i < idx ? 'done' : i === idx ? 'cur' : '';
      return `<div class="status-step ${cls}">${esc(labels[st] || st)}</div>`;
    }).join('')}</div>`;
  }

  function renderTote() {
    setHeader(t('dKickerTote'), t('dTitleTote'), 'tote');
    const c = state.cart;
    if (!c) {
      bodyEl.innerHTML = `<p class="cap">...</p>`;
      return;
    }
    if (!c.items.length) {
      bodyEl.innerHTML = `
        <div class="d-empty">
          <h3>${esc(t('dEmptyTitle'))}</h3>
          <p>${esc(t('dEmptyDesc'))}</p>
          <button type="button" class="btn d-btn-sm" id="goShopBtn">${esc(t('dBackRail'))}</button>
        </div>
      `;
      bodyEl.querySelector('#goShopBtn').onclick = close;
      return;
    }

    const shipMsg = c.free_shipping_remaining > 0 ? t('dShipNeed', c.free_shipping_remaining) : t('dShipFree');

    bodyEl.innerHTML = `
      <div class="ship-bar cap">${shipMsg}</div>
      <div class="tote-list">
        ${c.items
          .map(
            (it) => `
          <div class="tote-item" data-id="${it.id}">
            <div class="tote-thumb" data-tote-pid="${it.product_id}"></div>
            <div>
              <h4>${esc(pName(it.product_id, it.name))}</h4>
              <p class="tote-meta cap">${esc(pCat(it.product_id, it.category))} · ${esc(t('sizeLabel'))} ${esc(it.size_label)} · €${it.unit_price_eur}</p>
              <div style="margin-top:10px;display:flex;align-items:center;gap:12px">
                <div class="qty-row">
                  <button type="button" data-act="dec" aria-label="Decrease quantity">&minus;</button>
                  <span>${it.quantity}</span>
                  <button type="button" data-act="inc" aria-label="Increase quantity">+</button>
                </div>
                <button type="button" class="rm-btn cap" data-act="rm">${esc(t('dRemove'))}</button>
              </div>
            </div>
            <div class="tote-right">
              <span class="tote-price">€${it.line_total_eur}</span>
              <span class="tote-meta cap">${esc(t('inStock', it.available_stock))}</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>

      <div>
        <form class="promo-form" id="promoForm">
          <div class="field">
            <input type="text" id="promoInput" placeholder="${esc(t('dPromoPh'))}" value="${esc(c.promo_code || '')}">
          </div>
          <button type="submit" class="btn line d-btn-sm">${esc(c.promo_code ? t('dUpdate') : t('dApply'))}</button>
        </form>
        <p class="promo-hint">${t('dPromoHint')}</p>
        ${
          c.promo_code
            ? `<p class="promo-hint" style="color:var(--accent)">${esc(t('dApplied'))}: <b>${esc(c.promo_code)}</b> (${esc(c.promo_description)}) <button type="button" id="clearPromoBtn" class="rm-btn cap" style="margin-left:6px">${esc(t('dClear'))}</button></p>`
            : ''
        }
      </div>

      <div class="totals">
        <div class="tot-row"><span class="cap">${esc(t('dSubtotal', c.item_count))}</span><span>€${c.subtotal_eur}</span></div>
        ${
          c.kit_discount_eur > 0
            ? `<div class="tot-row saving"><span class="cap">${esc(t('dKitSaving', c.matched_kits.length))}</span><span>&minus;€${c.kit_discount_eur}</span></div>`
            : ''
        }
        ${
          c.promo_discount_eur > 0
            ? `<div class="tot-row saving"><span class="cap">${esc(t('dPromo'))} (${esc(c.promo_code)})</span><span>&minus;€${c.promo_discount_eur}</span></div>`
            : ''
        }
        <div class="tot-row"><span class="cap">${esc(t('dShipping'))}</span><span>${c.shipping_eur === 0 ? esc(t('dFree')) : '€' + c.shipping_eur}</span></div>
        <div class="tot-row grand"><span class="cap">${esc(t('dTotal'))}</span><span>€${c.total_eur}</span></div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px">
        <button type="button" class="btn d-btn" id="checkoutStartBtn">${esc(t('dProceedCheckout', c.total_eur))}</button>
        <button type="button" class="btn line d-btn-sm" id="clearToteBtn">${esc(t('dEmptyTote'))}</button>
      </div>
    `;

    if (paintThumbById) {
      bodyEl.querySelectorAll('[data-tote-pid]').forEach((boxEl) => {
        const cv = paintThumbById(Number(boxEl.dataset.totePid), 72);
        if (cv) boxEl.appendChild(cv);
      });
    }

    bodyEl.querySelectorAll('.tote-item').forEach((row) => {
      const id = Number(row.dataset.id);
      const item = c.items.find((x) => x.id === id);
      row.querySelector('[data-act="dec"]').onclick = async () => {
        try {
          setCart(await api.updateCartItem(id, item.quantity - 1));
        } catch (e) {
          toast?.(e.message, true);
        }
      };
      row.querySelector('[data-act="inc"]').onclick = async () => {
        try {
          setCart(await api.updateCartItem(id, item.quantity + 1));
        } catch (e) {
          toast?.(e.message, true);
        }
      };
      row.querySelector('[data-act="rm"]').onclick = async () => {
        try {
          setCart(await api.deleteCartItem(id));
        } catch (e) {
          toast?.(e.message, true);
        }
      };
    });

    bodyEl.querySelector('#promoForm').onsubmit = async (e) => {
      e.preventDefault();
      const code = bodyEl.querySelector('#promoInput').value.trim();
      try {
        setCart(await api.applyPromo(code));
        toast?.(code ? `${code.toUpperCase()} — OK` : t('dClear'));
      } catch (err) {
        toast?.(err.message, true);
      }
    };

    const clearPromoBtn = bodyEl.querySelector('#clearPromoBtn');
    if (clearPromoBtn) {
      clearPromoBtn.onclick = async () => {
        setCart(await api.applyPromo(''));
        toast?.(t('dClear'));
      };
    }

    bodyEl.querySelector('#clearToteBtn').onclick = async () => {
      setCart(await api.clearCart());
      toast?.(t('dEmptyTote'));
    };

    bodyEl.querySelector('#checkoutStartBtn').onclick = () => {
      activeView = 'checkout';
      render();
    };
  }

  function renderCheckout() {
    setHeader(t('dKickerCheckout'), t('dTitleCheckout'), 'tote');
    const c = state.cart;
    if (!c || !c.items.length) {
      activeView = 'tote';
      return renderTote();
    }
    const u = state.user || {};

    bodyEl.innerHTML = `
      <button type="button" class="rm-btn cap" id="backToTote" style="align-self:flex-start">${esc(t('dBackTote'))}</button>
      <div id="checkoutErr"></div>
      <form id="checkoutForm" style="display:flex;flex-direction:column;gap:14px">
        <div class="field">
          <label for="coName">${esc(t('dFullName'))}</label>
          <input id="coName" name="full_name" required value="${esc(u.full_name || '')}" placeholder="Arthur Meadow">
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="coEmail">${esc(t('dEmail'))}</label>
            <input id="coEmail" name="email" type="email" required value="${esc(u.email || '')}" placeholder="you@garden.co">
          </div>
          <div class="field">
            <label for="coPhone">${esc(t('dPhone'))}</label>
            <input id="coPhone" name="phone" required value="${esc(u.phone || '')}" placeholder="+44 7700 900123">
          </div>
        </div>
        <div class="field">
          <label for="coAddr">${esc(t('dAddress'))}</label>
          <input id="coAddr" name="address" required value="${esc(u.address || '')}" placeholder="2H Orchard Row">
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="coCity">${esc(t('dCity'))}</label>
            <input id="coCity" name="city" required value="${esc(u.city || '')}" placeholder="London">
          </div>
          <div class="field">
            <label for="coPost">${esc(t('dPost'))}</label>
            <input id="coPost" name="postal_code" required value="${esc(u.postal_code || '')}" placeholder="NN6 8SW">
          </div>
        </div>
        <div class="field">
          <label for="coCountry">${esc(t('dCountry'))}</label>
          <input id="coCountry" name="country" required value="${esc(u.country || 'United Kingdom')}">
        </div>
        <div class="field">
          <label>${esc(t('dPayMethod'))}</label>
          <div class="pay-opts" id="payOpts">
            <button type="button" class="pay-opt cap ${state.paymentMethod === 'card' ? 'on' : ''}" data-pay="card">${esc(t('dPayCard'))}</button>
            <button type="button" class="pay-opt cap ${state.paymentMethod === 'bank' ? 'on' : ''}" data-pay="bank">${esc(t('dPayBank'))}</button>
            <button type="button" class="pay-opt cap ${state.paymentMethod === 'cod' ? 'on' : ''}" data-pay="cod">${esc(t('dPayCod'))}</button>
          </div>
        </div>
        <div class="field">
          <label for="coNotes">${esc(t('dNotes'))}</label>
          <textarea id="coNotes" name="notes" rows="2" placeholder="..."></textarea>
        </div>

        <div class="totals">
          <div class="tot-row"><span class="cap">${esc(t('dPieceWord', c.item_count))}</span><span>€${c.subtotal_eur}</span></div>
          ${c.kit_discount_eur ? `<div class="tot-row saving"><span class="cap">${esc(t('dKitSaving', c.matched_kits.length))}</span><span>&minus;€${c.kit_discount_eur}</span></div>` : ''}
          ${c.promo_discount_eur ? `<div class="tot-row saving"><span class="cap">${esc(t('dPromo'))} (${esc(c.promo_code)})</span><span>&minus;€${c.promo_discount_eur}</span></div>` : ''}
          <div class="tot-row"><span class="cap">${esc(t('dShipping'))}</span><span>${c.shipping_eur ? '€' + c.shipping_eur : esc(t('dFree'))}</span></div>
          <div class="tot-row grand"><span class="cap">${esc(t('dPayableTotal'))}</span><span>€${c.total_eur}</span></div>
        </div>

        <button type="submit" class="btn on d-btn" id="placeOrderBtn">${esc(t('dPlaceOrder', c.total_eur))}</button>
      </form>
    `;

    bodyEl.querySelector('#backToTote').onclick = () => {
      activeView = 'tote';
      render();
    };
    bodyEl.querySelectorAll('.pay-opt').forEach((b) => {
      b.onclick = () => {
        state.paymentMethod = b.dataset.pay;
        bodyEl.querySelectorAll('.pay-opt').forEach((x) => x.classList.toggle('on', x === b));
      };
    });

    bodyEl.querySelector('#checkoutForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = bodyEl.querySelector('#placeOrderBtn');
      const errBox = bodyEl.querySelector('#checkoutErr');
      errBox.innerHTML = '';
      btn.disabled = true;
      btn.textContent = t('dPlacing');

      const fd = new FormData(e.target);
      const payload = {
        full_name: fd.get('full_name'),
        email: fd.get('email'),
        phone: fd.get('phone'),
        address: fd.get('address'),
        city: fd.get('city'),
        postal_code: fd.get('postal_code'),
        country: fd.get('country'),
        payment_method: state.paymentMethod,
        notes: fd.get('notes') || '',
      };

      try {
        const res = await api.placeOrder(payload);
        state.lastOrder = res.order;
        await refreshCart();
        if (state.user) await refreshUser();
        onOrderPlaced?.(res.order);
        activeView = 'receipt';
        render();
        toast?.(`${res.order.order_code} — OK`);
      } catch (err) {
        errBox.innerHTML = `<div class="d-alert">${esc(err.message)}</div>`;
        btn.disabled = false;
        btn.textContent = t('dPlaceOrder', c.total_eur);
      }
    };
  }

  function renderReceipt() {
    setHeader(t('dKickerReceipt'), t('dTitleReceipt'), 'tote');
    const o = state.lastOrder;
    if (!o) {
      activeView = 'tote';
      return renderTote();
    }

    bodyEl.innerHTML = `
      <div class="receipt">
        <p class="cap">${esc(t('dDispatchRef'))}</p>
        <div class="receipt-code">${esc(o.order_code)}</div>
        <p style="font-size:14px;line-height:1.5">${t('dReceiptLead', esc(o.full_name))}</p>
        ${renderStatusTimeline(o.status)}
        <div class="d-rule"></div>
        ${o.items
          .map(
            (it) => `
          <div class="tot-row">
            <span><b>${esc(pName(it.product_id, it.product_name))}</b> (${esc(it.size_label)}) &times; ${it.quantity}</span>
            <span>€${it.unit_price_eur * it.quantity}</span>
          </div>
        `
          )
          .join('')}
        <div class="d-rule"></div>
        <div class="tot-row"><span class="cap">${esc(t('dShippingTo'))}</span><span>${esc(o.address)}, ${esc(o.city)}</span></div>
        <div class="tot-row"><span class="cap">${esc(t('dPayment'))}</span><span class="cap">${esc(o.payment_method)}</span></div>
        <div class="tot-row grand"><span class="cap">${esc(t('dTotalPaid'))}</span><span>€${o.total_eur}</span></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <button type="button" class="btn line d-btn-sm" id="trackThisBtn">${esc(t('navTrack'))}</button>
        <button type="button" class="btn d-btn-sm" id="continueShopBtn">${esc(t('dContinue'))}</button>
      </div>
    `;

    bodyEl.querySelector('#trackThisBtn').onclick = () => {
      state.trackedOrder = o;
      activeView = 'track';
      render();
    };
    bodyEl.querySelector('#continueShopBtn').onclick = close;
  }

  function renderTrack() {
    setHeader(t('dKickerTrack'), t('dTitleTrack'), 'track');
    const o = state.trackedOrder;

    bodyEl.innerHTML = `
      <form id="trackForm" style="display:flex;flex-direction:column;gap:10px">
        <div class="field">
          <label for="trackInput">${esc(t('dDispatchRef'))}</label>
          <input id="trackInput" required placeholder="${esc(t('dTrackPh'))}" value="${esc(o ? o.order_code : '')}">
        </div>
        <div class="promo-form">
          <div class="field">
            <input id="trackContact" required placeholder="${esc(t('dTrackContactPh'))}" value="${esc(state.user ? state.user.email : '')}">
          </div>
          <button type="submit" class="btn d-btn-sm">${esc(t('dFind'))}</button>
        </div>
      </form>
      <p class="promo-hint">${t('dTrackHint')}</p>
      <div id="trackErr"></div>
      ${
        o
          ? `
        <div class="receipt">
          <div class="order-card-head">
            <div class="receipt-code" style="font-size:26px">${esc(o.order_code)}</div>
            <span class="badge ${o.status === 'cancelled' ? 'red' : ''}">${esc((t('admStatusLabels') || {})[o.status] || o.status)}</span>
          </div>
          <p class="tote-meta cap">${esc(o.created_at.replace('T', ' '))} · ${esc(o.city)}, ${esc(o.country)}</p>
          ${renderStatusTimeline(o.status)}
          <div class="d-rule"></div>
          ${o.items
            .map(
              (it) => `
            <div class="tot-row">
              <span><b>${esc(pName(it.product_id, it.product_name))}</b> (${esc(it.size_label)}) &times; ${it.quantity}</span>
              <span>€${it.unit_price_eur * it.quantity}</span>
            </div>
          `
            )
            .join('')}
          <div class="d-rule"></div>
          ${o.kit_discount_eur ? `<div class="tot-row saving"><span class="cap">${esc(t('dKitSaving', 1))}</span><span>&minus;€${o.kit_discount_eur}</span></div>` : ''}
          ${o.promo_discount_eur ? `<div class="tot-row saving"><span class="cap">${esc(t('dPromo'))} (${esc(o.promo_code)})</span><span>&minus;€${o.promo_discount_eur}</span></div>` : ''}
          <div class="tot-row grand"><span class="cap">${esc(t('dTotal'))}</span><span>€${o.total_eur}</span></div>
        </div>
      `
          : ''
      }
    `;

    bodyEl.querySelector('#trackForm').onsubmit = async (e) => {
      e.preventDefault();
      const code = bodyEl.querySelector('#trackInput').value.trim();
      const contact = bodyEl.querySelector('#trackContact').value.trim();
      const errEl = bodyEl.querySelector('#trackErr');
      errEl.innerHTML = '';
      try {
        const res = await api.lookupOrder(code, contact);
        state.trackedOrder = res.order;
        renderTrack();
      } catch (err) {
        state.trackedOrder = null;
        renderTrack();
        bodyEl.querySelector('#trackErr').innerHTML = `<div class="d-alert">${esc(err.message)}</div>`;
      }
    };
  }

  function renderAccount() {
    setHeader(t('dKickerAccount'), state.user ? state.user.full_name : t('dTitleAccount'), 'account');

    if (!state.user) {
      bodyEl.innerHTML = `
        <div class="auth-switch">
          <button type="button" class="cap ${authMode === 'login' ? 'on' : ''}" data-m="login">${esc(t('dSignIn'))}</button>
          <button type="button" class="cap ${authMode === 'register' ? 'on' : ''}" data-m="register">${esc(t('dCreateAcc'))}</button>
        </div>
        <div id="authErr"></div>
        ${
          authMode === 'login'
            ? `
          <form id="loginForm" style="display:flex;flex-direction:column;gap:12px">
            <div class="field"><label for="liEmail">${esc(t('dEmail'))}</label><input id="liEmail" name="email" type="email" required placeholder="you@example.com" autocomplete="email"></div>
            <div class="field"><label for="liPass">${esc(t('dPassword'))}</label><input id="liPass" name="password" type="password" required placeholder="••••••••" autocomplete="current-password"></div>
            <button type="submit" class="btn d-btn">${esc(t('dSignIn'))}</button>
          </form>
        `
            : `
          <form id="regForm" style="display:flex;flex-direction:column;gap:12px">
            <div class="field"><label for="rgName">${esc(t('dFullName'))}</label><input id="rgName" name="full_name" required placeholder="Your Name"></div>
            <div class="field"><label for="rgEmail">${esc(t('dEmail'))}</label><input id="rgEmail" name="email" type="email" required placeholder="you@example.com"></div>
            <div class="field"><label for="rgPass">${esc(t('dPassMin'))}</label><input id="rgPass" name="password" type="password" minlength="6" required></div>
            <div class="grid-2">
              <div class="field"><label for="rgPhone">${esc(t('dPhone'))}</label><input id="rgPhone" name="phone" placeholder="+44..."></div>
              <div class="field"><label for="rgCity">${esc(t('dCity'))}</label><input id="rgCity" name="city" placeholder="City"></div>
            </div>
            <button type="submit" class="btn d-btn">${esc(t('dCreateAcc'))}</button>
          </form>
        `
        }
      `;

      bodyEl.querySelectorAll('.auth-switch button').forEach((b) => {
        b.onclick = () => {
          authMode = b.dataset.m;
          renderAccount();
        };
      });

      const loginForm = bodyEl.querySelector('#loginForm');
      if (loginForm) {
        loginForm.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await api.login(fd.get('email'), fd.get('password'));
            await refreshUser();
            await refreshCart();
            toast?.(t('dSignIn'));
            renderAccount();
          } catch (err) {
            bodyEl.querySelector('#authErr').innerHTML = `<div class="d-alert">${esc(err.message)}</div>`;
          }
        };
      }

      const regForm = bodyEl.querySelector('#regForm');
      if (regForm) {
        regForm.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await api.register({
              full_name: fd.get('full_name'),
              email: fd.get('email'),
              password: fd.get('password'),
              phone: fd.get('phone') || '',
              city: fd.get('city') || '',
            });
            await refreshUser();
            await refreshCart();
            toast?.(t('dCreateAcc'));
            renderAccount();
          } catch (err) {
            bodyEl.querySelector('#authErr').innerHTML = `<div class="d-alert">${esc(err.message)}</div>`;
          }
        };
      }
      return;
    }

    const u = state.user;
    const statusLabels = t('admStatusLabels') || {};
    bodyEl.innerHTML = `
      <div class="order-card">
        <div class="order-card-head">
          <h4>${esc(u.full_name)}</h4>
          <span class="badge ${u.role === 'admin' ? 'red' : ''}">${esc(u.role)}</span>
        </div>
        <p class="tote-meta cap">${esc(u.email)}</p>
        ${u.address ? `<p style="font-size:13px">${esc(u.address)}, ${esc(u.city)} ${esc(u.postal_code)}, ${esc(u.country)}</p>` : ''}
        ${u.phone ? `<p style="font-size:12.5px;color:var(--ink-muted)">${esc(u.phone)}</p>` : ''}
        <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
          <button type="button" class="btn line d-btn-sm" id="toggleEditProfBtn">${esc(editingProfile ? t('dCancel') : t('dEditProfile'))}</button>
          ${u.role === 'admin' ? `<a href="/admin" class="btn on d-btn-sm" style="display:grid;place-items:center;text-decoration:none">${esc(t('dOpenAdmin'))}</a>` : ''}
          <button type="button" class="btn line d-btn-sm" id="logoutBtn">${esc(t('dSignOut'))}</button>
        </div>

        ${
          editingProfile
            ? `
          <form id="profileForm" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;padding-top:12px;border-top:1px solid var(--hair-soft)">
            <div class="field"><label>${esc(t('dFullName'))}</label><input name="full_name" required value="${esc(u.full_name || '')}"></div>
            <div class="field"><label>${esc(t('dPhone'))}</label><input name="phone" value="${esc(u.phone || '')}"></div>
            <div class="field"><label>${esc(t('dAddress'))}</label><input name="address" value="${esc(u.address || '')}"></div>
            <div class="grid-2">
              <div class="field"><label>${esc(t('dCity'))}</label><input name="city" value="${esc(u.city || '')}"></div>
              <div class="field"><label>${esc(t('dPost'))}</label><input name="postal_code" value="${esc(u.postal_code || '')}"></div>
            </div>
            <div class="field"><label>${esc(t('dCountry'))}</label><input name="country" value="${esc(u.country || 'United Kingdom')}"></div>
            <button type="submit" class="btn d-btn-sm">${esc(t('dSaveProfile'))}</button>
          </form>
        `
            : ''
        }
      </div>

      <div>
        <p class="cap" style="margin-bottom:10px">${esc(t('dOrderHistory', state.myOrders.length))}</p>
        ${
          state.myOrders.length
            ? `<div style="display:flex;flex-direction:column;gap:12px">${state.myOrders
                .map(
                  (o) => `
              <div class="order-card">
                <div class="order-card-head">
                  <h4>${esc(o.order_code)}</h4>
                  <span class="badge ${o.status === 'cancelled' ? 'red' : ''}">${esc(statusLabels[o.status] || o.status)}</span>
                </div>
                <p class="tote-meta cap">${esc(o.created_at.slice(0, 10))} · ${esc(t('dPieceWord', o.items.reduce((a, x) => a + x.quantity, 0)))} · €${o.total_eur}</p>
                ${o.items
                  .map((it) => `<p style="font-size:13px">${esc(pName(it.product_id, it.product_name))} (${esc(it.size_label)}) &times; ${it.quantity}</p>`)
                  .join('')}
                <button type="button" class="rm-btn cap" data-track="${esc(o.order_code)}" style="align-self:flex-start">${esc(t('dViewTimeline'))}</button>
              </div>
            `
                )
                .join('')}</div>`
            : `<p style="font-size:14px;color:var(--ink-muted)">${esc(t('dNoOrders'))}</p>`
        }
      </div>
    `;

    bodyEl.querySelector('#toggleEditProfBtn').onclick = () => {
      editingProfile = !editingProfile;
      renderAccount();
    };

    const profForm = bodyEl.querySelector('#profileForm');
    if (profForm) {
      profForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const res = await api.updateProfile({
            full_name: fd.get('full_name'),
            phone: fd.get('phone') || '',
            address: fd.get('address') || '',
            city: fd.get('city') || '',
            postal_code: fd.get('postal_code') || '',
            country: fd.get('country') || 'United Kingdom',
          });
          state.user = res.user;
          editingProfile = false;
          syncNavUser();
          toast?.(t('dProfileSaved'));
          renderAccount();
        } catch (err) {
          toast?.(err.message, true);
        }
      };
    }

    bodyEl.querySelector('#logoutBtn').onclick = async () => {
      await api.logout();
      editingProfile = false;
      await refreshUser();
      toast?.(t('dSignOut'));
      renderAccount();
    };

    bodyEl.querySelectorAll('[data-track]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const ord = state.myOrders.find((x) => x.order_code === btn.dataset.track);
          const contact = (ord && ord.email) || (state.user && state.user.email) || '';
          const res = await api.lookupOrder(btn.dataset.track, contact);
          state.trackedOrder = res.order;
          activeView = 'track';
          render();
        } catch (err) {
          toast?.(err.message, true);
        }
      };
    });
  }

  function render() {
    syncChromeLang();
    if (activeView === 'tote') renderTote();
    else if (activeView === 'checkout') renderCheckout();
    else if (activeView === 'receipt') renderReceipt();
    else if (activeView === 'track') renderTrack();
    else if (activeView === 'account') renderAccount();
  }

  backdrop.addEventListener('click', close);
  closeBtn.addEventListener('click', close);
  tabsEl.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => open(b.dataset.tab));
  });

  window.addEventListener('loamy:langchange', () => {
    syncChromeLang();
    if (isOpen) render();
  });

  syncChromeLang();

  return {
    open,
    close,
    setCart,
    refreshCart,
    refreshUser,
    get isOpen() {
      return isOpen;
    },
  };
}
