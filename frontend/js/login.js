/** Standalone Editorial Sign In & Member Registration Controller for The 2H. */
import { api } from './api.js?v=3';
import { getLang, t, toggleLang } from './i18n.js?v=3';
import { getTheme, initTheme, toggleTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

initTheme();

// Curated lookbook figures rendered directly from self-hosted RGBA WebP sheets
const FEATURED_LOOKS = [
  {
    idx: 0,
    sheet: '/assets/models/fa.webp?v=2',
    box: [72, 40, 632, 1320],
    titleEn: 'Morning Watering',
    titleVi: 'Tưới Sớm Vườn Nhà',
    piecesEn: 'Chore Coat · Striped Shirt · Canvas Trouser',
    piecesVi: 'Áo Khoác Vải Bố · Sơ Mi Kẻ Sọc · Quần Vải Bố Rộng',
  },
  {
    idx: 1,
    sheet: '/assets/models/fe.webp?v=2',
    box: [57, 130, 606, 1281],
    titleEn: 'Orchard Raincoat',
    titleVi: 'Măng Tô Mưa Vườn',
    piecesEn: 'Orchard Trench Coat · Harbour Wool Cardigan · Selvedge Pant',
    piecesVi: 'Áo Măng Tô Vườn Đá · Cardigan Len Thừng · Quần Túi Hộp',
  },
  {
    idx: 2,
    sheet: '/assets/models/fa.webp?v=2',
    box: [796, 40, 1248, 1316],
    titleEn: 'Seedling Tray',
    titleVi: 'Khay Ươm Hạt Giống',
    piecesEn: 'Allotment Dungaree · Cream Jumper',
    piecesVi: 'Quần Yếm Nhà Vườn · Áo Len Cừu Kem',
  },
  {
    idx: 3,
    sheet: '/assets/models/fe.webp?v=2',
    box: [814, 83, 1337, 1283],
    titleEn: 'Eucalyptus Prune',
    titleVi: 'Tỉa Cành Bạch Đàn',
    piecesEn: 'Fleece Garden Vest · Olive Canvas Dungaree · Striped Shirt',
    piecesVi: 'Ghi Lê Lông Cừu · Quần Yếm Vải Bố Ô-Liu · Sơ Mi Kẻ Sọc',
  },
];

const params = new URLSearchParams(window.location.search);
const rawNext = params.get('next') || '';
const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '';
const isAdminGate =
  window.location.pathname === '/admin/login' ||
  params.get('mode') === 'admin' ||
  safeNext === '/admin';

const state = {
  mode: window.location.pathname === '/register' && !isAdminGate ? 'register' : 'login',
  user: null,
  error: '',
  suggestAdminPortal: false,
  busy: false,
  lookIdx: 0,
  showPass: false,
};

const sheetCache = new Map();

function loadSheet(url) {
  if (sheetCache.has(url)) return sheetCache.get(url);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  sheetCache.set(url, p);
  return p;
}

let toastTimer = 0;
function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2800);
}

/* ---------- Editorial Lookbook Canvas ---------- */
async function drawLook(index, animate = true) {
  state.lookIdx = (index + FEATURED_LOOKS.length) % FEATURED_LOOKS.length;
  const look = FEATURED_LOOKS[state.lookIdx];
  const canvas = $('#lookCanvas');
  if (!canvas) return;

  if (animate) canvas.classList.add('fading');

  try {
    const img = await loadSheet(look.sheet);
    const [x0, y0, x1, y1] = look.box;
    const sw = x1 - x0;
    const sh = y1 - y0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetH = Math.min(620, Math.max(360, window.innerHeight * 0.64));
    const targetW = (targetH * sw) / sh;

    canvas.width = Math.round(targetW * dpr);
    canvas.height = Math.round(targetH * dpr);
    canvas.style.width = `${Math.round(targetW)}px`;
    canvas.style.height = `${Math.round(targetH)}px`;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, x0, y0, sw, sh, 0, 0, canvas.width, canvas.height);
    // Subtle edge despill removes any faint studio-key fringe against dark surfaces
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = frame.data;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a > 0 && a < 248) {
        const rb = px[i] > px[i + 2] ? px[i] : px[i + 2];
        if (px[i + 1] > rb + 10) px[i + 1] = rb + 10;
      }
    }
    ctx.putImageData(frame, 0, 0);
  } catch {
    // Keep clean stage if image unavailable
  }

  syncLookMeta();
  requestAnimationFrame(() => canvas.classList.remove('fading'));
}

function syncLookMeta() {
  const look = FEATURED_LOOKS[state.lookIdx];
  const vi = getLang() === 'vi';
  const num = String(state.lookIdx + 1).padStart(2, '0');
  const tot = String(FEATURED_LOOKS.length).padStart(2, '0');
  $('#lookLabel').textContent = vi ? `Bộ phối ${num}` : `Look ${num}`;
  $('#lookName').textContent = vi ? look.titleVi : look.titleEn;
  $('#lookPieces').textContent = vi ? look.piecesVi : look.piecesEn;
  $('#lookCounter').textContent = `${num} / ${tot}`;
  $('#stageSeason').textContent = vi ? 'Mùa Trồng Trọt, 2027' : 'Planting Out, 2027';

  const ticks = $('#lookTicks');
  ticks.innerHTML = FEATURED_LOOKS.map(
    (_, i) =>
      `<button type="button" class="look-tick ${i === state.lookIdx ? 'on' : ''}" data-lk="${i}" aria-label="Look ${i + 1}" aria-selected="${i === state.lookIdx}"></button>`
  ).join('');
  ticks.querySelectorAll('.look-tick').forEach((b) => {
    b.onclick = () => drawLook(Number(b.dataset.lk), true);
  });
}

/* ---------- Icons (16px, 1.5 stroke) ---------- */
const ICO = {
  mail: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>`,
  lock: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  user: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  phone: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
  pin: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  eye: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
  arrowRight: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`,
};

/* ---------- Chrome & Auth Rendering ---------- */
function syncChrome() {
  const vi = getLang() === 'vi';
  $('#loginLangBtn').textContent = vi ? 'EN' : 'VI';
  $('#loginThemeLabel').textContent = getTheme() === 'dark' ? t('themeLight') : t('themeDark');
  $('#backStoreText').textContent = t('loginBackStore');
  $('#footTrackLink').textContent = t('navTrack');
  $('#footAdminLink').textContent = t('navAdmin');
  $('#footCopy').textContent = vi ? 'Xưởng The 2H · 2H Orchard Row' : 'The 2H Studio · 2H Orchard Row';
  document.title = `The 2H | ${state.mode === 'register' ? t('loginTabRegister') : t('loginTabSignIn')}`;
  syncLookMeta();
}

function renderAuth() {
  syncChrome();
  const root = $('#authRoot');

  // Case 1: Already signed in (and either not admin gate, or already an admin)
  if (state.user && (!isAdminGate || state.user.role === 'admin')) {
    const u = state.user;
    root.innerHTML = `
      <div class="context-row"><span class="stitch-dot" aria-hidden="true"></span><span>${esc(t('loginSignedInCtx'))}</span></div>
      <h1 class="auth-title">${esc(u.full_name)}</h1>
      <p class="auth-sub">${esc(t('loginSignedInSub'))}</p>

      <div class="member-card">
        <div class="member-head">
          <div>
            <p class="member-name">${esc(u.full_name)}</p>
            <p class="member-email">${esc(u.email)}</p>
          </div>
          <span class="role-tag ${u.role === 'admin' ? 'admin' : ''}">${esc(u.role)}</span>
        </div>
        <div class="member-actions">
          ${
            u.role === 'admin'
              ? `<a href="/admin" class="submit-btn">${esc(t('dOpenAdmin'))} ${ICO.arrowRight}</a>`
              : ''
          }
          <a href="${esc(safeNext || '/')}" class="${u.role === 'admin' ? 'secondary-btn' : 'submit-btn'}">${esc(t('loginContinueStore'))}</a>
          <button type="button" class="secondary-btn" id="signOutBtn">${esc(t('dSignOut'))}</button>
        </div>
      </div>
    `;

    root.querySelector('#signOutBtn').onclick = async () => {
      if (isAdminGate) await api.adminLogout();
      else await api.logout();
      state.user = null;
      state.error = '';
      state.suggestAdminPortal = false;
      toast(t('dSignOut'));
      renderAuth();
    };
    return;
  }

  // Case 2: Signed in as customer, but visiting /admin gate
  const nonAdminNotice =
    state.user && isAdminGate && state.user.role !== 'admin'
      ? `<div class="auth-alert">
          ${esc(t('loginAdminRoleNeed'))}
          <div style="margin-top:10px">
            <button type="button" class="secondary-btn" id="switchAccBtn" style="height:36px;font-size:13px">${esc(t('loginSwitchAcc'))}</button>
          </div>
        </div>`
      : '';

  const isCheckoutGate = !isAdminGate && safeNext.includes('open=checkout');
  const contextLabel = isAdminGate ? t('loginAdminCtx') : t('loginMemberCtx');
  const titleText = isAdminGate
    ? t('loginAdminTitle')
    : state.mode === 'register'
      ? t('loginRegTitle')
      : t('loginTitle');
  const subText = isAdminGate
    ? t('loginAdminSub')
    : isCheckoutGate
      ? t('loginCheckoutSub')
      : state.mode === 'register'
        ? t('loginRegSub')
        : t('loginSub');

  root.innerHTML = `
    <div class="context-row"><span class="stitch-dot" aria-hidden="true"></span><span>${esc(contextLabel)}</span></div>
    <h1 class="auth-title">${esc(titleText)}</h1>
    <p class="auth-sub">${esc(subText)}</p>

    ${
      !isAdminGate
        ? `<div class="seg-switch" role="tablist" aria-label="Account mode">
            <button type="button" role="tab" class="seg-btn ${state.mode === 'login' ? 'on' : ''}" data-mode="login" aria-selected="${state.mode === 'login'}">${esc(t('loginTabSignIn'))}</button>
            <button type="button" role="tab" class="seg-btn ${state.mode === 'register' ? 'on' : ''}" data-mode="register" aria-selected="${state.mode === 'register'}">${esc(t('loginTabRegister'))}</button>
          </div>`
        : ''
    }

    ${nonAdminNotice}
    ${
      state.error
        ? `<div class="auth-alert" role="alert">
            ${esc(state.error)}
            ${
              state.suggestAdminPortal
                ? `<div style="margin-top:10px"><a href="/admin/login" class="secondary-btn" style="height:36px;font-size:13px">${esc(t('loginGoAdminPortal'))}</a></div>`
                : ''
            }
          </div>`
        : ''
    }

    ${
      state.mode === 'login' || isAdminGate
        ? `
      <form id="loginForm" class="auth-form" novalidate>
        <div class="field">
          <label for="liEmail">${esc(t('loginEmailLabel'))}</label>
          <div class="input-wrap">
            <span class="input-ico" aria-hidden="true">${ICO.mail}</span>
            <input id="liEmail" name="email" type="email" required autocomplete="email" placeholder="${isAdminGate ? 'admin@the2h.shop' : 'you@example.com'}">
          </div>
        </div>

        <div class="field">
          <label for="liPass">${esc(t('loginPassLabel'))}</label>
          <div class="input-wrap has-end">
            <span class="input-ico" aria-hidden="true">${ICO.lock}</span>
            <input id="liPass" name="password" type="${state.showPass ? 'text' : 'password'}" required autocomplete="current-password" placeholder="••••••••">
            <button type="button" class="eye-btn" id="togglePassBtn" aria-label="${esc(state.showPass ? t('loginHidePass') : t('loginShowPass'))}">
              ${state.showPass ? ICO.eyeOff : ICO.eye}
            </button>
          </div>
        </div>

        <button type="submit" class="submit-btn" ${state.busy ? 'disabled' : ''}>
          <span>${esc(state.busy ? t('loginWorking') : isAdminGate ? t('loginAdminBtn') : t('loginTabSignIn'))}</span>
          ${ICO.arrowRight}
        </button>
      </form>
      ${
        !isAdminGate
          ? `<p class="mode-hint">${esc(t('loginNoAcc'))} <button type="button" data-mode="register">${esc(t('loginTabRegister'))}</button></p>`
          : `<p class="mode-hint"><a href="/login" style="text-decoration:underline;text-underline-offset:3px">${esc(t('loginMemberPortalLink'))}</a></p>`
      }
    `
        : `
      <form id="regForm" class="auth-form" novalidate>
        <div class="field">
          <label for="rgName">${esc(t('loginFullNameLabel'))}</label>
          <div class="input-wrap">
            <span class="input-ico" aria-hidden="true">${ICO.user}</span>
            <input id="rgName" name="full_name" required autocomplete="name" placeholder="${esc(t('loginNamePh'))}">
          </div>
        </div>

        <div class="field">
          <label for="rgEmail">${esc(t('loginEmailLabel'))}</label>
          <div class="input-wrap">
            <span class="input-ico" aria-hidden="true">${ICO.mail}</span>
            <input id="rgEmail" name="email" type="email" required autocomplete="email" placeholder="you@example.com">
          </div>
        </div>

        <div class="field">
          <label for="rgPass">${esc(t('loginPassMinLabel'))}</label>
          <div class="input-wrap has-end">
            <span class="input-ico" aria-hidden="true">${ICO.lock}</span>
            <input id="rgPass" name="password" type="${state.showPass ? 'text' : 'password'}" minlength="6" required autocomplete="new-password" placeholder="••••••••">
            <button type="button" class="eye-btn" id="togglePassBtn" aria-label="${esc(state.showPass ? t('loginHidePass') : t('loginShowPass'))}">
              ${state.showPass ? ICO.eyeOff : ICO.eye}
            </button>
          </div>
        </div>

        <div class="field-row-2">
          <div class="field">
            <label for="rgPhone">${esc(t('loginPhoneLabel'))}</label>
            <div class="input-wrap">
              <span class="input-ico" aria-hidden="true">${ICO.phone}</span>
              <input id="rgPhone" name="phone" autocomplete="tel" placeholder="+84 909…">
            </div>
          </div>
          <div class="field">
            <label for="rgCity">${esc(t('loginCityLabel'))}</label>
            <div class="input-wrap">
              <span class="input-ico" aria-hidden="true">${ICO.pin}</span>
              <input id="rgCity" name="city" autocomplete="address-level2" placeholder="${esc(t('loginCityPh'))}">
            </div>
          </div>
        </div>

        <button type="submit" class="submit-btn" ${state.busy ? 'disabled' : ''}>
          <span>${esc(state.busy ? t('loginWorking') : t('loginTabRegister'))}</span>
          ${ICO.arrowRight}
        </button>
      </form>
      <p class="mode-hint">${esc(t('loginHaveAcc'))} <button type="button" data-mode="login">${esc(t('loginTabSignIn'))}</button></p>
    `
    }
  `;

  // Bindings
  root.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.onclick = () => {
      state.mode = btn.dataset.mode;
      state.error = '';
      state.showPass = false;
      renderAuth();
    };
  });

  const switchBtn = root.querySelector('#switchAccBtn');
  if (switchBtn) {
    switchBtn.onclick = async () => {
      await api.logout();
      state.user = null;
      state.error = '';
      renderAuth();
    };
  }

  const eyeBtn = root.querySelector('#togglePassBtn');
  if (eyeBtn) {
    eyeBtn.onclick = () => {
      state.showPass = !state.showPass;
      const inp = root.querySelector('#liPass, #rgPass');
      if (inp) {
        inp.type = state.showPass ? 'text' : 'password';
        eyeBtn.innerHTML = state.showPass ? ICO.eyeOff : ICO.eye;
        eyeBtn.setAttribute('aria-label', state.showPass ? t('loginHidePass') : t('loginShowPass'));
        inp.focus();
      }
    };
  }

  const loginForm = root.querySelector('#loginForm');
  if (loginForm) {
    loginForm.onsubmit = async (e) => {
      e.preventDefault();
      if (!loginForm.reportValidity()) return;
      const fd = new FormData(loginForm);
      state.busy = true;
      state.error = '';
      state.suggestAdminPortal = false;
      renderAuth();
      try {
        const email = String(fd.get('email') || '').trim();
        const password = String(fd.get('password') || '');
        const res = isAdminGate
          ? await api.adminLogin(email, password)
          : await api.login(email, password);
        state.user = res.user;
        toast(t('loginSuccess'));
        const dest = isAdminGate ? (safeNext || '/admin') : (safeNext && safeNext !== '/admin' ? safeNext : '/');
        setTimeout(() => {
          window.location.href = dest;
        }, 260);
      } catch (err) {
        state.busy = false;
        if (!isAdminGate && err.status === 403) {
          state.error = t('loginAdminPortalOnly');
          state.suggestAdminPortal = true;
        } else if (isAdminGate && err.status === 403) {
          state.error = t('loginAdminRoleNeed');
        } else {
          state.error = err.message || 'Sign in failed';
        }
        renderAuth();
      }
    };
  }

  const regForm = root.querySelector('#regForm');
  if (regForm) {
    regForm.onsubmit = async (e) => {
      e.preventDefault();
      if (!regForm.reportValidity()) return;
      const fd = new FormData(regForm);
      state.busy = true;
      state.error = '';
      renderAuth();
      try {
        const res = await api.register({
          full_name: String(fd.get('full_name') || '').trim(),
          email: String(fd.get('email') || '').trim(),
          password: String(fd.get('password') || ''),
          phone: String(fd.get('phone') || '').trim(),
          city: String(fd.get('city') || '').trim(),
        });
        state.user = res.user;
        toast(t('loginRegSuccess'));
        const dest = safeNext || '/';
        setTimeout(() => {
          window.location.href = dest;
        }, 260);
      } catch (err) {
        state.busy = false;
        state.error = err.message || 'Registration failed';
        renderAuth();
      }
    };
  }
}

$('#loginLangBtn').onclick = () => toggleLang();
$('#loginThemeBtn').onclick = () => toggleTheme();
$('#lookPrev').onclick = () => drawLook(state.lookIdx - 1, true);
$('#lookNext').onclick = () => drawLook(state.lookIdx + 1, true);

window.addEventListener('loamy:themechange', syncChrome);
window.addEventListener('loamy:langchange', renderAuth);

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => drawLook(state.lookIdx, false), 140);
});

async function boot() {
  drawLook(0, false);
  // Preload second sheet quietly for smooth look cycling
  loadSheet(FEATURED_LOOKS[1].sheet).catch(() => {});
  try {
    const me = isAdminGate ? await api.adminMe() : await api.me();
    state.user = me.user;
  } catch {
    state.user = null;
  }
  renderAuth();
}

boot();
