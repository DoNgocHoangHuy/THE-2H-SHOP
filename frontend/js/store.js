/**
 * The 2H Storefront Engine (The Shed + The Looks + Editorial Sections)
 * Preserves 100% of the interactive pendulum physics, Web Worker sprite cutting,
 * flip transitions, and rising canvas tote animations — enhanced with:
 * - Youthful front & back editorial lookbook models
 * - Light / Dark (Trắng / Đen) theme switching
 * - Complete EN / VI bilingual localization
 * - Full Catalogue Grid, Craft & Size Guide, Live Reviews, and Newsletter Footer
 */
import { api } from './api.js?v=9';
import { createDrawerController } from './drawers.js?v=9';
import {
  analyzeGarmentImage,
  computeSmartHangLayout,
  createHangerLayerCanvas,
  createHangerNodes,
  fallbackSilhouette,
  loadHangerSheet,
  resolveHangerStyle,
} from './hanger.js?v=9';
import { getLang, localizeProduct, t, toggleLang } from './i18n.js?v=9';
import { createEditorialSections } from './sections.js?v=9';
import { getTheme, initTheme, toggleTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const D = document;
const B = D.body;
const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const escWithBr = (s) => esc(s).replace(/&lt;br\s*\/?&gt;/gi, '<br>');

let toastTimer = 0;
function showToast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2800);
}

initTheme();

function syncUtilButtons() {
  const langBtn = $('#langBtn');
  const themeLabel = $('#themeLabel');
  if (langBtn) langBtn.textContent = getLang() === 'en' ? 'VI' : 'EN';
  if (themeLabel) themeLabel.textContent = getTheme() === 'dark' ? t('themeLight') : t('themeDark');
}

async function boot() {
  const catalog = await api.getCatalog();
  const HALF = catalog.half_sheets;
  const SH = catalog.sheets;

  const G = catalog.products.map((p) => ({
    id: p.id,
    n: p.name,
    cat: p.category,
    f: p.front_box,
    b: p.back_box,
    h: p.rail_height,
    big: p.is_tall ? 1 : 0,
    c: p.clip,
    p: p.price_eur,
    m: p.material_html,
    s: p.short_desc,
    t: p.long_desc_html,
    k: p.composition,
    z: p.sizes,
    stock: { ...p.stock_by_size },
    review_count: p.review_count || 0,
    avg_rating: p.avg_rating || 0,
    defaultSizeIdx: p.default_size_idx,
    bunch: p.bunch_box,
    customFront: Boolean(p.custom_front_url),
    customBack: Boolean(p.custom_back_url),
    hangerStyle: p.hanger_style || 'auto',
    frontSil: null,
    backSil: null,
  }));

  // Pre-analyze real pixel silhouettes of any custom uploaded garment photos (plus preload hanger sprite sheet)
  // so 3D dual-layer hangers tightly trim invisible margins and interlock realistically on first paint
  const hasAnyCustom = G.some((g) => g.customFront || g.customBack);
  await Promise.all([
    ...(hasAnyCustom ? [loadHangerSheet()] : []),
    ...G.flatMap((g) => {
      const tasks = [];
      if (g.customFront && SH[g.f[0]]) {
        const fk = g.f[0];
        tasks.push(
          analyzeGarmentImage(SH[fk][0], g.cat).then((sil) => {
            g.frontSil = sil;
            SH[fk][1] = sil.natW;
            SH[fk][2] = sil.natH;
            g.f = [fk, sil.minX, sil.minY, sil.maxX, sil.maxY];
          })
        );
      }
      if (g.customBack && SH[g.b[0]]) {
        const bk = g.b[0];
        tasks.push(
          analyzeGarmentImage(SH[bk][0], g.cat).then((sil) => {
            g.backSil = sil;
            SH[bk][1] = sil.natW;
            SH[bk][2] = sil.natH;
            g.b = [bk, sil.minX, sil.minY, sil.maxX, sil.maxY];
          })
        );
      }
      return tasks;
    }),
  ]);

  const idToIndex = new Map(G.map((g, idx) => [g.id, idx]));
  const BU = G.map((g) => g.bunch);

  const ALL_L = catalog.looks
    .map((lk) => ({
      id: lk.id,
      f: lk.front_box,
      b: lk.back_box,
      cx: lk.center_x,
      g: lk.garment_ids.map((gid) => idToIndex.get(gid)).filter((x) => x !== undefined),
      w: lk.who,
      a: lk.alt_text,
    }))
    .filter((lk) => lk.g.length > 0);
  let lookFilter = 'ALL';
  let L = ALL_L;

  const SM = Math.min(innerWidth, innerHeight) * Math.min(devicePixelRatio || 1, 3) < 1100 && innerWidth < 820;

  /* ---------- helpers ---------- */
  const lerp = (a, b, tVal) => a + (b - a) * tVal;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const seg = (tVal, a, b) => clamp((tVal - a) / (b - a), 0, 1);
  const bez = (x1, y1, x2, y2) => (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let a = 0, b = 1, tVal = x;
    for (let i = 0; i < 24; i++) {
      const v = 3 * (1 - tVal) * (1 - tVal) * tVal * x1 + 3 * (1 - tVal) * tVal * tVal * x2 + tVal * tVal * tVal;
      if (Math.abs(v - x) < 1e-5) break;
      v < x ? (a = tVal) : (b = tVal);
      tVal = (a + b) / 2;
    }
    return 3 * (1 - tVal) * (1 - tVal) * tVal * y1 + 3 * (1 - tVal) * tVal * tVal * y2 + tVal * tVal * tVal;
  };
  const eMove = bez(0.36, 0, 0.1, 1);
  const eOut = bez(0.2, 0.6, 0.2, 1);
  const eIn = bez(0.5, 0, 0.9, 0.6);
  const eIO = bez(0.45, 0, 0.3, 1);
  const eRise = bez(0.32, 0.06, 0.3, 1.09);
  const eDrop = bez(0.34, 0.08, 0.22, 1);

  const TW = new Set(), PH = new Set();
  let raf = 0, last = 0;
  function tick(now) {
    raf = 0;
    const dt = Math.min(0.034, (now - last) / 1000 || 0.016);
    last = now;
    for (const w of [...TW]) {
      w.t += dt;
      const k = clamp((w.t - w.d) / w.s, 0, 1);
      if (w.t >= w.d) w.f(k);
      if (k >= 1) {
        TW.delete(w);
        w.e && w.e();
      }
    }
    let live = false;
    for (const p of PH) live = p(dt) || live;
    if (TW.size || live) wake();
  }
  function wake() {
    if (!raf) {
      raf = requestAnimationFrame(tick);
      if (performance.now() - last > 100) last = performance.now();
    }
  }
  function tw(s, f, o = {}) {
    const w = { t: 0, d: RM ? 0 : o.d || 0, s: RM ? 0.001 : Math.max(s, 0.001), f, e: o.e };
    TW.add(w);
    wake();
    return w;
  }
  const kill = (w) => { w && TW.delete(w); };

  let U, C, W, H, firstCut;

  /* ---------- Web Worker image cutter ---------- */
  const BM = new Map(), WAIT = new Map(), DPR = Math.min(devicePixelRatio || 1, 2);
  function paint(e, key) {
    const b = BM.get(key);
    if (!b) {
      WAIT.has(key) ? WAIT.get(key).push(e) : WAIT.set(key, [e]);
      return;
    }
    const c = e.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.clearRect(0, 0, e.width, e.height);
    const p = e.pad * DPR;
    if (p) {
      c.shadowColor = getTheme() === 'dark' ? 'rgba(0,0,0,.55)' : 'rgba(40,28,24,.26)';
      c.shadowBlur = 11 * U * DPR;
      c.shadowOffsetX = 3 * U * DPR;
      c.shadowOffsetY = 7 * U * DPR;
    }
    c.drawImage(b, p, p, e.width - 2 * p, e.height - 2 * p);
  }
  function sprite(src, h, pad = 0) {
    const [, x0, y0, x1, y1] = src;
    const w = (h / (y1 - y0)) * (x1 - x0);
    const e = D.createElement('canvas');
    e.className = 'sp';
    e.width = Math.max(1, Math.round((w + 2 * pad) * DPR));
    e.height = Math.max(1, Math.round((h + 2 * pad) * DPR));
    e.style.cssText = `width:${w + 2 * pad}px;height:${h + 2 * pad}px;margin:${-pad}px`;
    e.w = w; e.h = h; e.pad = pad; e.key = src.join();
    paint(e, e.key);
    return e;
  }
  async function cutSheet(m, send) {
    const b = await createImageBitmap(await (m.file || fetch(m.url).then((r) => r.blob())));
    const q = b.width / m.w;
    for (const [key, x0, y0, x1, y1, h] of m.cuts) {
      const fullImg = x0 === 0 && y0 === 0 && x1 === m.w;
      const sx = fullImg ? 0 : x0 * q;
      const sy = fullImg ? 0 : y0 * q;
      const sw = fullImg ? b.width : (x1 - x0) * q;
      const sh = fullImg ? b.height : (y1 - y0) * q;
      const th = Math.max(1, Math.round(Math.min(sh, h)));
      const twW = Math.max(1, Math.round((sw * th) / sh));
      const c = new OffscreenCanvas(twW, th);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(b, sx, sy, sw, sh, 0, 0, twW, th);
      send(key, c.transferToImageBitmap());
    }
    b.close();
  }
  let wk = null;
  try {
    wk = new Worker(
      URL.createObjectURL(
        new Blob(
          [
            `${cutSheet};let p=Promise.resolve();onmessage=e=>{const m=e.data;m.file=fetch(m.url).then(r=>r.blob());m.file.catch(()=>{});p=p.then(()=>cutSheet(m,(k,b)=>postMessage([m.id,k,b],[b]))).then(()=>postMessage([m.id]),r=>postMessage([m.id,null,String(r)]))}`,
          ],
          { type: 'text/javascript' }
        )
      )
    );
  } catch {}
  const got = (key, b) => {
    const o = BM.get(key);
    BM.set(key, b);
    if (o) D.querySelectorAll('.sp').forEach((e) => e.key === key && e.height > o.height * 1.1 && paint(e, key));
    const w = WAIT.get(key);
    if (w) {
      WAIT.delete(key);
      w.forEach((e) => paint(e, key));
    }
  };
  const JOB = new Map();
  let jid = 0;
  if (wk) {
    wk.onmessage = ({ data: [id, k, b] }) => {
      if (k) got(k, b);
      else {
        JOB.get(id)?.r();
        JOB.delete(id);
      }
    };
    wk.onerror = () => {
      wk = null;
      for (const { m, r } of JOB.values()) cutSheet(m, got).catch(() => {}).then(r);
      JOB.clear();
    };
  }
  const cut = (k, list, half) => {
    const seenKeys = new Set();
    const cuts = list
      .filter(([s, h]) => {
        const key = s.join();
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        const o = BM.get(key);
        return !o || o.want < h * DPR * 0.8;
      })
      .map(([s, h]) => [s.join(), ...s.slice(1), h * DPR]);
    if (!cuts.length) return Promise.resolve();
    const m = {
      id: ++jid,
      url: new URL(HALF[k] && (half || SM) ? HALF[k] : SH[k][0], D.baseURI).href,
      w: SH[k][1],
      cuts,
    };
    const p = wk
      ? new Promise((r) => {
          JOB.set(m.id, { m, r });
          wk.postMessage(m);
        })
      : cutSheet(m, got).catch(() => {});
    return p.then(() =>
      cuts.forEach((c) => {
        const b = BM.get(c[0]);
        if (b) b.want = c[5];
      })
    );
  };

  function warm() {
    const by = (k) =>
      G.map((g, i) => [g, HB(i).h])
        .filter(([g]) => g.f[0] === k || g.b[0] === k)
        .map(([g, h]) => [g.f[0] === k ? g.f : g.b, h]);
    const lk = (k) =>
      ALL_L.filter((l) => l.f[0] === k || l.b[0] === k).map((l) => [l.f[0] === k ? l.f : l.b, geo.h]);
    const frontGarmentSheets = [...new Set(G.map((g) => g.f[0]))];
    const allGarmentSheets = [...new Set(G.flatMap((g) => [g.f[0], g.b[0]]))];
    const frontModelSheets = [...new Set(ALL_L.map((l) => l.f[0]))];
    const backModelSheets = [...new Set(ALL_L.filter((l) => l.b[0] !== l.f[0]).map((l) => l.b[0]))];
    const T = 352 * U;
    const S = C ? U * 0.78 : U;
    const first = Promise.all([
      ...frontGarmentSheets.map((k) => cut(k, G.filter((g) => g.f[0] === k).map((g) => [g.f, g.h * S]), true)),
      cut('to', [
        [HANG, T * 0.6],
        [CLIP, T * 0.4],
      ], true),
    ]);
    first
      .then(() =>
        Promise.all([
          ...frontModelSheets.map((k) => cut(k, lk(k))),
          cut('to', [[['to', ...TB], T]]),
          cut('bu', BU.map((b) => [['bu', ...b], T * 0.5])),
          ...allGarmentSheets.map((k) => cut(k, by(k))),
          ...backModelSheets.map((k) => cut(k, lk(k))),
        ])
      )
      .then(() => B.classList.add('warm'));
    return first;
  }

  function noHanger(g) {
    const [, x0, y0, x1, y1] = g.f;
    const H4 = ((y1 - y0) / (x1 - x0)) * 460;
    const P = (p) => `${p[0] / 4.6}% ${(p[1] / H4) * 100}%`;
    const c = g.c;
    if (Array.isArray(c[0])) return `polygon(${c.map(P).join()})`;
    if (c.length === 1) return `inset(${(c[0] / H4) * 100}% 0 0 0)`;
    const [l, r, lo, mid] = c, m = (l + r) / 2, q = (r - l) / 4;
    return `polygon(${[
      [0, 0], [l, 0], [l, lo - 22], [l + 3, lo], [l + q, mid + (lo - mid) * 0.4],
      [m, mid], [r - q, mid + (lo - mid) * 0.4], [r - 3, lo], [r, lo - 22],
      [r, 0], [460, 0], [460, H4], [0, H4],
    ].map(P).join()})`;
  }

  const HANG = ['to', 1092, 128, 1976, 660];
  const CLIP = ['to', 1124, 820, 1944, 1240];

  function buildHangerNode(style, hgW, hgH, isFront = false) {
    if (style === 'brass' || style === 'hook') {
      const layer = style === 'hook' ? 'full' : 'back';
      const node = createHangerLayerCanvas(style, hgW, hgH, layer, null, DPR);
      node.classList.remove('hg-visible');
      node.classList.toggle('hg-front', isFront);
      return node;
    }
    const box = style === 'clip' ? CLIP : HANG;
    const node = sprite(box, hgH);
    node.classList.add('hg');
    if (isFront) node.classList.add('hg-front');
    return node;
  }

  function buildHungThumb(g, heightPx, pad = 6) {
    const isCustom = g.customFront;
    const sil = g.frontSil || (isCustom ? fallbackSilhouette(g.f[3] - g.f[1], g.f[4] - g.f[2], g.cat) : null);
    const activeHg = resolveHangerStyle({ hangerStyle: g.hangerStyle, category: g.cat, isCustom, silhouette: sil });
    if (!activeHg) {
      const cv = sprite(g.f, heightPx, pad);
      cv.style.margin = '0';
      return cv;
    }
    const wrap = D.createElement('div');
    wrap.className = 'hung-thumb';
    if (isCustom) {
      const lay = computeSmartHangLayout(activeHg, heightPx, sil);
      const { backNode, frontNode } = createHangerNodes(activeHg, lay, DPR);
      const gt = sprite(g.f, lay.garmentH, pad);
      gt.classList.add('gt');
      gt.style.margin = '0';
      gt.style.left = lay.garmentLeft - pad + 'px';
      gt.style.top = lay.garmentTop - pad + 'px';
      wrap.style.width = lay.slotW + 'px';
      wrap.style.height = heightPx + 'px';
      if (backNode) wrap.append(backNode);
      wrap.append(gt);
      if (frontNode) wrap.append(frontNode);
      return wrap;
    }
    // Built-in studio garment with explicitly chosen replacement hanger
    const gt = sprite(g.f, heightPx, pad);
    gt.classList.add('gt');
    gt.style.margin = '0';
    gt.style.clipPath = noHanger(g);
    const hgH =
      activeHg === 'clip'
        ? gt.w * 0.775 * 0.512
        : activeHg === 'hook'
        ? heightPx * 0.165
        : heightPx * 0.28;
    const hgW =
      activeHg === 'clip'
        ? hgH * (820 / 420)
        : activeHg === 'hook'
        ? hgH * 0.44
        : activeHg === 'brass'
        ? hgH * 1.68
        : hgH * (884 / 532);
    const hgNode = buildHangerNode(activeHg, hgW, hgH, activeHg === 'clip' || activeHg === 'hook');
    hgNode.classList.add('hg-visible');
    hgNode.style.left = (gt.w - hgNode.w) / 2 + 'px';
    wrap.style.width = gt.w + 'px';
    wrap.style.height = heightPx + 'px';
    wrap.append(hgNode, gt);
    return wrap;
  }

  function slot(i, h, both) {
    const g = G[i];
    const loc = localizeProduct(g);
    const e = D.createElement('button');
    const sp = Math.round(20 * U);
    const isCustom = g.customFront || g.customBack;
    const silF = g.frontSil || (isCustom ? fallbackSilhouette(g.f[3] - g.f[1], g.f[4] - g.f[2], g.cat) : null);
    const activeHg = resolveHangerStyle({ hangerStyle: g.hangerStyle, category: g.cat, isCustom, silhouette: silF });

    let f, b, hgNodes = [], slotW;
    const s = D.createElement('div');
    s.className = 'gs';

    if (isCustom && activeHg) {
      const lay = computeSmartHangLayout(activeHg, h, silF);
      slotW = lay.slotW;
      f = sprite(g.f, lay.garmentH, sp);
      f.style.left = lay.garmentLeft + 'px';
      f.style.top = lay.garmentTop + 'px';

      if (both) {
        const silB = g.backSil || fallbackSilhouette(g.b[3] - g.b[1], g.b[4] - g.b[2], g.cat);
        const layB = g.customBack ? computeSmartHangLayout(activeHg, h, silB) : lay;
        b = sprite(g.b, layB.garmentH, sp);
        // Lock back garment's top center onto the exact same 3D hanger axis when flipping front <-> back
        const hgCenter = lay.hgLeft + lay.hgW / 2;
        b.style.left = hgCenter - b.w * (0.5 + (silB.topCenterOffsetX || 0)) + 'px';
        b.style.top = layB.garmentTop + 'px';
      } else {
        const bAspect = (g.b[3] - g.b[1]) / Math.max(1, g.b[4] - g.b[2]);
        b = Object.assign(D.createElement('i'), { w: lay.garmentH * bAspect });
        b.style.left = (slotW - b.w) / 2 + 'px';
        b.style.top = lay.garmentTop + 'px';
      }
      b.style.opacity = 0;

      const { backNode, frontNode } = createHangerNodes(activeHg, lay, DPR);
      if (backNode) hgNodes.push(backNode);
      if (frontNode) hgNodes.push(frontNode);
    } else {
      f = sprite(g.f, h, sp);
      const bh = isCustom ? h : (h * (g.b[4] - g.b[2])) / (g.f[4] - g.f[2]);
      b = both ? sprite(g.b, bh, sp) : Object.assign(D.createElement('i'), { w: f.w });
      slotW = f.w;
      const clip = g.c.length === 1;
      const strap = Array.isArray(g.c[0]);
      const hgStyle = activeHg || (clip ? 'clip' : 'wood');
      const hgH =
        hgStyle === 'clip'
          ? f.w * (g.id === 5 ? 0.72 : 0.775) * 0.512
          : hgStyle === 'hook'
          ? h * 0.165
          : strap
          ? f.w * 0.86 * 0.602
          : h * 0.3;
      const hgW =
        hgStyle === 'clip'
          ? hgH * (820 / 420)
          : hgStyle === 'hook'
          ? hgH * 0.44
          : hgStyle === 'brass'
          ? hgH * 1.68
          : hgH * (884 / 532);
      const hg = buildHangerNode(hgStyle, hgW, hgH, !isCustom && (activeHg === 'clip' || activeHg === 'hook'));
      hg.style.left = (slotW - hg.w) / 2 + 'px';
      if (!isCustom && activeHg) {
        f.style.clipPath = noHanger(g);
        if (both) b.style.clipPath = noHanger(g);
        hg.classList.add('hg-visible');
      }
      hgNodes.push(hg);
      b.style.left = (slotW - b.w) / 2 + 'px';
      b.style.opacity = 0;
    }

    e.className = 'slot';
    e.type = 'button';
    e.setAttribute('aria-label', loc.n);
    s.append(f, b);
    e.append(...hgNodes, s);
    e.style.width = slotW + 'px';
    e.style.height = h + 'px';
    Object.assign(e, { i, w: slotW, h, fr: f, bk: b, gs: s, a: 0, v: 0, x: 0, y: 0, flip: 0 });
    return e;
  }
  const put = (e) => {
    const tr = `translate(${e.x}px,${e.y}px) rotate(${e.a}deg)`;
    if (tr !== e._t) e.style.transform = e._t = tr;
  };
  function swing(e, push, dt) {
    e.v += (-68 * e.a - 7.2 * e.v + push) * dt;
    e.a = clamp(e.a + e.v * dt, -11, 11);
    return Math.abs(e.a) > 0.02 || Math.abs(e.v) > 0.1;
  }
  function flipTo(o, on) {
    if (o.flip === on) return;
    o.flip = on;
    kill(o.ftw);
    const a0 = +o.bk.style.opacity, a1 = on ? 1 : 0;
    o.ftw = tw(0.24, (k) => {
      const q = lerp(a0, a1, eIO(k)), bl = Math.sin(Math.PI * k) * 5;
      o.bk.style.opacity = q;
      o.fr.style.opacity = 1 - (q > 0.5 ? (q - 0.5) * 2 : 0);
      (o.fx || o.gs).style.filter = k < 1 ? `blur(${bl * U}px)` : '';
    });
  }

  /* ---------- Full-stack Tote & Drawer integration ---------- */
  let total = 0;
  const nEl = $('#n');
  function setToteBadge(count, animate = false) {
    total = count;
    nEl.textContent = count;
    if (animate) {
      nEl.animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 350, easing: 'ease-out' });
    }
  }

  async function refreshLiveStock() {
    try {
      const fresh = await api.getCatalog();
      fresh.products.forEach((p) => {
        const idx = idToIndex.get(p.id);
        if (idx !== undefined) {
          G[idx].p = p.price_eur;
          G[idx].stock = { ...p.stock_by_size };
          G[idx].review_count = p.review_count || 0;
          G[idx].avg_rating = p.avg_rating || 0;
        }
      });
      if (open !== null) fill(open);
      if (!mv) fillRack(cur(), 0);
      sections.renderCatalogue();
    } catch {}
  }

  const drawers = createDrawerController({
    onCartChange: (cart) => {
      if (cart && !addR.busy && !addL.busy) {
        setToteBadge(cart.item_count, false);
      }
    },
    onOrderPlaced: () => {
      refreshLiveStock();
    },
    paintThumbById: (productId, hPx) => {
      const idx = idToIndex.get(productId);
      if (idx === undefined) return null;
      return buildHungThumb(G[idx], hPx, 2);
    },
    toast: showToast,
  });

  $('#toteBtn').addEventListener('click', () => drawers.open('tote'));
  $('#accountBtn').addEventListener('click', () => drawers.open('account'));
  $('#langBtn').addEventListener('click', () => toggleLang());
  $('#themeBtn').addEventListener('click', () => toggleTheme());

  const TB = [72, 16, 976, 1324], RIM = 0.392;
  const HOLE = (() => {
    const P = (a) => a.map(([x, y]) => `${x / 9.04}% ${y / 13.08}%`).join(), o = '0% 0%';
    return `polygon(evenodd,${o},100% 0%,100% 100%,0% 100%,${o},${P([[0,425],[196,425],[191,514],[120,508],[60,497],[22,480],[0,462],[0,425]])},${o},${P([[276,510],[280,330],[288,230],[305,140],[345,75],[400,38],[452,28],[505,38],[560,75],[600,140],[622,230],[630,330],[638,510],[452,514],[276,510]])},${o},${P([[720,514],[716,425],[904,425],[904,462],[885,480],[840,497],[780,508],[720,514]])},${o})`;
  })();

  function Adder(layer, place) {
    const q = [];
    let homing = 0, state = 'idle', job = null, tote = null, hold = null;
    function build() {
      const p = place(), h = p.h, e = D.createElement('div');
      e.className = 'tote';
      const back = sprite(['to', ...TB], h), front = sprite(['to', ...TB], h), bun = D.createElement('div'), word = D.createElement('div');
      front.style.clipPath = HOLE;
      word.className = 'word';
      word.textContent = 'The 2H';
      word.style.fontSize = back.w * 0.24 + 'px';
      e.append(back, bun, front, word);
      e.style.cssText = `left:${p.x - back.w / 2}px;top:${p.floor - h}px;width:${back.w}px;height:${h}px`;
      layer.append(e);
      return Object.assign(e, { back, front, bun, word, w: back.w, h, px: p.x, top: p.floor - h });
    }
    const pose = (e, x, y, r, s, o) => {
      e.style.transform = `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`;
      e.style.opacity = o;
    };
    function run() {
      job = q.shift();
      if (!job) {
        state = 'idle';
        return;
      }
      state = 'in';
      job.got = 0;
      const tEl = (tote = build()), J = job;
      tEl.style.visibility = 'visible';
      pose(tEl, 0, tEl.h * 1.2, -13, 1, 1);
      tw(0.62, (k) => {
        const y = eRise(k);
        pose(tEl, 0, lerp(tEl.h * 1.2, 0, y), lerp(-13, 0, eOut(k)), 1, 1);
      }, { d: 0.12 });
      J.items.forEach((it, n) =>
        fly(it, tEl, 0.38 + n * 0.5, () => {
          if (++J.got === J.items.length) {
            state = 'hold';
            J.btns.forEach((b) => b.label(t('added')));
            hold = tw(q.length ? 0.3 : 1.1, () => {}, { e: leave });
          }
        })
      );
    }
    function fly(it, tEl, d, done) {
      const g = G[it.i];
      let F, sx, sy, s1, ty, h, w;
      const rim = tEl.top + tEl.h * RIM;
      tw(
        0.56,
        (k) => {
          if (!F) {
            const s = it.src, r0 = layer.getBoundingClientRect(), r = s.getBoundingClientRect();
            w = s.w; h = s.h;
            F = sprite(s.flip ? g.b : g.f, h);
            F.classList.add('flyer');
            F.style.clipPath = (s.flip ? g.customBack : g.customFront) ? '' : noHanger(g);
            sx = r.left + r.width / 2 - r0.left;
            sy = r.top - r0.top;
            s1 = Math.min(1, (tEl.w * 0.84) / w, (tEl.h * 1.05) / h);
            ty = rim + tEl.h * 0.03 - h * s1;
            F.style.left = -w / 2 + 'px';
            F.style.top = 0;
            tEl.before(F);
            layer.insertBefore(tEl, F);
            layer.append(F);
            s.classList.add('empty');
            F.r0 = it.src;
          }
          const e = eIO(k), dir = Math.sign(tEl.px - sx) || 1;
          const lift = Math.sin(Math.PI * k) * Math.min(70 * U, h * 0.16);
          F.style.transform = `translate(${lerp(sx, tEl.px, e)}px,${lerp(sy, ty, e) - lift}px) rotate(${-dir * -15 * Math.sin(Math.PI * Math.pow(k, 0.85))}deg) scale(${lerp(1, s1, e)})`;
        },
        {
          d,
          e: () => {
            tEl.insertBefore(F, tEl.front);
            F.style.left = tEl.w / 2 - w / 2 + 'px';
            const y0 = ty - tEl.top, y1 = tEl.h * RIM - tEl.h * 0.02, bot0 = y0 + h * s1, bot1 = tEl.h * 0.86;
            const at = (y, sy2, o) => {
              F.style.transform = `translate(0,${y}px) scale(${s1},${s1 * sy2})`;
              F.style.opacity = o;
            };
            at(y0, 1, 1);
            const b = sprite(['bu', ...BU[it.i]], (tEl.w * 0.74 * (BU[it.i][3] - BU[it.i][1])) / (BU[it.i][2] - BU[it.i][0]));
            b.className = 'sp bun';
            b.style.cssText += `;left:${(tEl.w - b.w) / 2}px;top:${tEl.h * 0.535 - b.h}px;opacity:0;transform-origin:50% 100%`;
            tEl.insertBefore(b, F);
            const old = [...tEl.querySelectorAll('.bun.sp')].filter((x) => x !== b);
            tw(
              0.4,
              (k) => {
                const e = eIn(k) * 0.35 + eIO(k) * 0.65;
                const y = lerp(y0, y1, e);
                const bo = Math.min(lerp(bot0, bot1, e * 1.4), bot1);
                at(y, (bo - y) / (h * s1), 1 - seg(k, 0.72, 1));
                const m = seg(k, 0.62, 1);
                b.style.opacity = m;
                b.style.transform = `scale(${lerp(0.86, 1, eOut(m))},${lerp(1.25, 1, eOut(m))})`;
                old.forEach((o) => (o.style.opacity = 1 - m));
                tEl.front.style.transform = tEl.word.style.transform = `scaleY(${1 - 0.012 * Math.sin(Math.PI * seg(k, 0.5, 1))})`;
              },
              {
                d: 0.26,
                e: () => {
                  F.remove();
                  old.forEach((o) => o.remove());
                  done();
                },
              }
            );
          },
        }
      );
    }
    function leave() {
      if (state !== 'hold') return;
      state = 'out';
      const tEl = tote, J = job, r0 = layer.getBoundingClientRect(), c = nEl.getBoundingClientRect();
      const dx = c.left + c.width / 2 - r0.left - tEl.px;
      const dy = c.top + c.height / 2 - r0.top - (tEl.top + tEl.h);
      tw(
        0.42,
        (k) => {
          const e = eIO(k);
          pose(tEl, lerp(0, dx, e), lerp(0, dy, e), 4 * Math.sin(Math.PI * k), lerp(1, 0.12, e), 1 - seg(k, 0.7, 1));
        },
        {
          e: () => {
            tEl.remove();
            const targetCount = J.nextCount !== undefined ? J.nextCount : total + J.items.length;
            setToteBadge(targetCount, true);
            home(J);
            run();
          },
        }
      );
    }
    function home(J) {
      homing++;
      J.items.forEach((it, n) => {
        const s = it.src;
        tw(
          0.45,
          (k) => {
            if (!s.classList.contains('empty') && k === 0) return;
            s.classList.remove('empty');
            s.gs.style.opacity = seg(k, 0, 0.6);
            s.gs.style.transform = `translateY(${lerp(-26 * U, 0, eOut(k))}px)`;
          },
          {
            d: q.length || n ? 0.1 * n : 0.25,
            e: () => {
              s.v += 38;
              wake();
              if (n === J.items.length - 1) {
                homing--;
                J.btns.forEach((b) => b.done());
                layer.id === 'flyLooks' && touch();
              }
            },
          }
        );
      });
    }
    return {
      add(items, btns, nextCount) {
        items = items.filter(
          (it) =>
            !it.src.classList.contains('empty') &&
            !q
              .concat(job && state !== 'idle' ? job : [])
              .some((j) => j.items.some((x) => x.src === it.src && !(j === job && state === 'out')))
        );
        if (!items.length) return;
        btns.forEach((b) => b.start());
        q.push({ items, btns, nextCount });
        if (state === 'idle') run();
        else if (state === 'hold') {
          kill(hold);
          leave();
        }
      },
      get busy() {
        return state !== 'idle' || homing > 0;
      },
    };
  }
  function button(el, getBase) {
    const o = el.firstElementChild || el;
    return {
      start() {
        el.classList.add('on');
        o.textContent = t('adding');
      },
      label(txt) {
        o.textContent = txt;
      },
      done() {
        el.classList.remove('on');
        o.textContent = typeof getBase === 'function' ? getBase() : getBase;
      },
    };
  }

  /* ---------- layout ---------- */
  const railS = $('#rail'), box = $('#rackBig'), heroBox = $('#heroBox'), bar = $('#bar');
  const piece = $('#piece'), back = $('#back'), homes = [...D.querySelectorAll('.home')];
  const stage = $('#stage'), rack = $('#rack'), cols = $('#cols');
  let slots = [], rx = 0, rxT = 0, rmin = 0, railY, open = null, hero = null, M = [], P = 0, geo = {};

  const pick = G.map((g) => {
    const pref = g.defaultSizeIdx < g.z.length ? g.defaultSizeIdx : 0;
    if ((g.stock[g.z[pref]] || 0) > 0) return pref;
    const avail = g.z.findIndex((sz) => (g.stock[sz] || 0) > 0);
    return avail >= 0 ? avail : 0;
  });

  function applyStaticLang() {
    syncUtilButtons();
    D.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    $('#toteWord').textContent = t('navTote');
    $('#shedTitle').textContent = t('shedTitle');
    if ($('#railCount')) $('#railCount').textContent = t('railCount', G.length);
    $('#railPrev')?.setAttribute('aria-label', t('railPrev'));
    $('#railNext')?.setAttribute('aria-label', t('railNext'));
    $('#lookPrev')?.setAttribute('aria-label', t('lookPrev'));
    $('#lookNext')?.setAttribute('aria-label', t('lookNext'));
    const herCnt = ALL_L.filter((l) => l.w === 'HER').length;
    const himCnt = ALL_L.filter((l) => l.w === 'HIM').length;
    if ($('#lookFiltAll')) $('#lookFiltAll').textContent = t('lookFiltAll', ALL_L.length);
    if ($('#lookFiltHer')) $('#lookFiltHer').textContent = t('lookFiltHer', herCnt);
    if ($('#lookFiltHim')) $('#lookFiltHim').textContent = t('lookFiltHim', himCnt);
    renderLookDots();
    $('#seasonText').innerHTML = `${t('seasonTop')}<span><br>${t('seasonSub')}</span>`;
    $('#shedNote').innerHTML = t('shedNote');
    $('#dragHintText').textContent = t('dragHint');
    $('#back').textContent = t('hangBack');
    $('#pSizeLabel').textContent = t('sizeLabel');
    $('#pAdd').textContent = t('addToTote');
    $('#pTurn').textContent = hero && hero.flip ? t('seeFront') : t('seeBack');
    $('#pHint').innerHTML = t('pieceHint');
    $('#allLabel').textContent = t('addWholeKit');
    slots.forEach((s, i) => s.setAttribute('aria-label', localizeProduct(G[i]).n));
    if (hero && open !== null) hero.setAttribute('aria-label', `${t('curTurn')} ${localizeProduct(G[open]).n}`);
    if (open !== null) fill(open);
    if (!mv) fillRack(cur(), 0);
  }

  function layout() {
    W = D.documentElement.clientWidth;
    H = innerHeight;
    C = W < 820 || W / H < 1 || H < 520;
    B.classList.toggle('compact', C);
    U = C ? Math.max(0.86, Math.min(W / 390, H / 780)) : Math.min(W / 1440, H / 900);

    const S = C ? U * 0.78 : U, m = (C ? 18 : 45) * U;
    railY = C ? (96 + clamp((Math.max(H / U, 700) - 700) * 0.28, 0, 60)) * U : 152 * U;
    bar.style.top = railY + 'px';

    const old = slots;
    box.textContent = '';
    slots = G.map((g, i) => {
      const e = slot(i, g.h * S);
      if (old[i]) e.flip = 0;
      return e;
    });
    const eight = slots.slice(0, 8).reduce((a, e) => a + e.w, 0);
    const gap = C ? 12 * U : Math.max(6 * U, (W - m - 48 * U - eight) / 8);
    let x = m;
    slots.forEach((e) => {
      e.x0 = x;
      e.y = railY - 4 * U;
      x += e.w + gap;
      box.append(e);
    });
    rmin = Math.min(0, W - (x - gap + m));
    rxT = rx = clamp(rxT, rmin, 0);
    $('#hint').style.top = C ? railY + 322 * U + 'px' : '';
    drawRail();

    if (open !== null) {
      const i = open;
      const wasFlipped = Boolean(hero && hero.flip);
      heroBox.textContent = '';
      hero = makeHero(i);
      if (wasFlipped) {
        hero.flip = 1;
        hero.fr.style.opacity = 0;
        hero.bk.style.opacity = 1;
      }
      hero.style.transform = `translate(${hero.x}px,${hero.y}px)`;
      slots[i].style.visibility = 'hidden';
      slots.forEach((e, j) => (e.style.opacity = dim(e, j)));
      grow();
    }

    const sw = C ? W : W - (558 + 45 + 36) * U, sh = C ? 470 * U : H;
    stage.style.width = sw + 'px';
    stage.style.height = sh + 'px';
    geo = C
      ? { fx: W / 2, dx: Math.min(W * 0.345, 190 * U), fl: 456 * U, h: 376 * U, s: 0.56, tx: W / 2 + Math.min(W * 0.26, 140 * U), th: 196 * U }
      : { fx: sw * 0.485, dx: sw * 0.336, fl: H - 54 * U, h: 742 * U, s: 0.56, tx: sw * 0.775, th: 300 * U };
    firstCut = warm();
    buildLookStage();
  }

  function buildLookStage() {
    M.forEach((e) => e.remove());
    M = L.map((l, i) => {
      const e = D.createElement('button'), full = geo.h;
      const hasBack = l.f.join() !== l.b.join();
      const f = sprite(l.f, full);
      const b = hasBack ? sprite(l.b, full * 1.012) : Object.assign(D.createElement('i'), { w: f.w });
      const r = full / (l.f[4] - l.f[2]), rb = (full * 1.012) / (l.b[4] - l.b[2]);
      const fx = D.createElement('div');
      e.type = 'button';
      e.className = 'model';
      e.setAttribute('aria-label', l.a);
      const bw = 330 * r;
      e.style.width = bw + 'px';
      e.style.height = full + 'px';
      f.style.left = bw / 2 - (l.cx[0] - l.f[1]) * r + 'px';
      if (hasBack) b.style.left = bw / 2 - (l.cx[1] - l.b[1]) * rb + 'px';
      b.classList.add('bk');
      fx.style.cssText = 'position:absolute;inset:0;pointer-events:none';
      fx.append(f, b);
      e.append(fx);
      stage.append(e);
      return Object.assign(e, { i, bw, fr: f, bk: b, fx, flip: 0, hasBack });
    });
    renderLookDots();
    drawLooks();
    fillRack(cur(), 0);
  }

  function renderLookDots() {
    const el = $('#lookDots');
    if (!el) return;
    const titles = t('lookTitles') || {};
    el.textContent = '';
    L.forEach((l, idx) => {
      const b = D.createElement('button');
      b.type = 'button';
      b.className = 'look-dot' + (idx === cur() ? ' on' : '');
      const lbl = `${String(idx + 1).padStart(2, '0')} · ${titles[l.id] || l.a}`;
      b.title = lbl;
      b.setAttribute('aria-label', lbl);
      b.onclick = () => jumpToLook(idx);
      el.append(b);
    });
  }

  function setLookFilter(who) {
    if (lookFilter === who) return;
    const filtered = who === 'ALL' ? ALL_L : ALL_L.filter((l) => l.w === who);
    if (!filtered.length) return;
    touch();
    kill(mv);
    mv = null;
    queued = 0;
    turnQ = null;
    lookFilter = who;
    L = filtered;
    P = 0;
    shown = -1;
    D.querySelectorAll('#lookFilters .look-pill').forEach((b) => {
      b.classList.toggle('on', b.dataset.who === who);
    });
    buildLookStage();
  }

  function inspectOnRail(idx) {
    const s = slots[idx];
    railS.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
    const launch = () => {
      if (s) {
        rxT = clamp(W / 2 - s.x0 - s.w / 2, rmin, 0);
        rx = rxT;
        drawRail();
      }
      takeDown(idx);
    };
    if (open === idx) return;
    if (open !== null) hangBack(() => setTimeout(launch, 120));
    else setTimeout(launch, 380);
  }

  const HB = (i) =>
    C
      ? { h: (G[i].big ? 332 : 300) * U, x: W / 2, y: (G[i].big ? 98 : 112) * U }
      : { h: (G[i].big ? 716 : 610) * U, x: W * 0.292, y: (G[i].big ? 100 : 112) * U };
  function makeHero(i) {
    const g = HB(i), e = slot(i, g.h, true);
    e.x = g.x - e.w / 2;
    e.y = g.y;
    e.setAttribute('aria-label', 'Turn ' + localizeProduct(G[i]).n);
    heroBox.append(e);
    return e;
  }
  const dim = (e, j) => (open === null ? 1 : j === open ? 1 : !C && e.x0 + rx + e.w > W - 460 * U ? 0.07 : C ? 0.1 : 0.2);
  function drawRail() {
    for (const e of slots) {
      e.x = e.x0 + rx;
      put(e);
    }
    const prevBtn = $('#railPrev'), nextBtn = $('#railNext');
    if (prevBtn) prevBtn.disabled = rxT >= -2;
    if (nextBtn) nextBtn.disabled = rxT <= rmin + 2;
  }

  /* ---------- rail physics ---------- */
  let vx = 0, drag = null;
  PH.add((dt) => {
    let live = false;
    const o = rx;
    if (drag && drag.on) rx += (rxT - rx) * (1 - Math.exp(-dt * 26));
    else {
      if (Math.abs(vx) > 4) {
        rxT = clamp(rxT + vx * dt, rmin, 0);
        vx *= Math.exp(-dt * 3.4);
      }
      rx += (rxT - rx) * (1 - Math.exp(-dt * 14));
    }
    if (Math.abs(rxT - rx) < 0.05) rx = rxT;
    const v = (rx - o) / dt / U;
    if (v) live = true;
    if (!RM) for (const e of slots) live = swing(e, clamp(v * 0.62, -520, 520), dt) || live;
    if (hero && !hero.mov) {
      live = swing(hero, 0, dt) || live;
      hero.style.transform = `translate(${hero.x}px,${hero.y}px) rotate(${hero.a}deg)`;
    }
    for (const e of rackS) {
      if (!e.mov && swing(e, 0, dt)) {
        live = true;
        put(e);
      }
    }
    drawRail();
    return live || (drag && drag.on) || Math.abs(vx) > 4;
  });
  let rackS = [];

  /* ---------- take down / hang back ---------- */
  let busy = false;
  const st = (o) => ({ visibility: o > 0.001 ? 'visible' : 'hidden', opacity: o });
  function grow() {
    railS.style.minHeight = C ? Math.max(H, piece.offsetTop + piece.offsetHeight + 24 * U) + 'px' : '';
  }

  function updateStockLabel(i) {
    const g = G[i];
    const sz = g.z[pick[i]];
    const qty = g.stock[sz] ?? 0;
    const note = $('#pStock');
    const addBtn = $('#pAdd');
    if (!note) return;
    if (qty <= 0) {
      note.textContent = t('soldOut');
      note.classList.add('low');
      addBtn.disabled = true;
    } else if (qty <= 3) {
      note.textContent = t('onlyLeft', qty);
      note.classList.add('low');
      addBtn.disabled = false;
    } else {
      note.textContent = t('inStock', qty);
      note.classList.remove('low');
      addBtn.disabled = false;
    }
  }

  function fill(i) {
    const raw = G[i];
    const g = localizeProduct(raw);
    $('#pCat').textContent = g.cat;
    $('#pName').textContent = g.n;
    $('#pMat').innerHTML = escWithBr(g.m);
    $('#pPrice').textContent = '€' + raw.p;
    const rBtn = $('#pRating');
    if (rBtn) {
      if (raw.review_count > 0) {
        rBtn.hidden = false;
        rBtn.textContent = t('ratingLink', raw.avg_rating, raw.review_count);
        rBtn.onclick = () => sections.jumpToProductReviews(raw.id);
      } else {
        rBtn.hidden = true;
      }
    }
    $('#pCopy').innerHTML = escWithBr(g.t);
    $('#pComp').textContent = g.k;
    sizes($('#pSizes'), i, () => updateStockLabel(i));
    updateStockLabel(i);
  }

  function sizes(el, i, onPick) {
    const g = G[i];
    el.textContent = '';
    g.z.forEach((z, k) => {
      const qty = g.stock[z] ?? 0;
      const b = D.createElement('button');
      b.type = 'button';
      b.textContent = z;
      b.setAttribute('aria-pressed', pick[i] === k);
      b.setAttribute('aria-label', `${t('sizeLabel')} ${z}${qty <= 0 ? ' (' + t('soldOut') + ')' : ''}`);
      if (qty <= 0) {
        b.classList.add('oos');
        b.disabled = true;
      }
      b.onclick = () => {
        pick[i] = k;
        [...el.children].forEach((c, j) => c.setAttribute('aria-pressed', j === k));
        onPick?.(k);
        sections.renderCatalogue();
      };
      el.append(b);
    });
  }

  function takeDown(i) {
    if (busy || open !== null) return;
    busy = true;
    vx = 0;
    rxT = rx;
    open = i;
    setC('');
    fill(i);
    piece.scrollTop = 0;
    const s = slots[i];
    hero = makeHero(i);
    hero.mov = 1;
    grow();
    if (C && railS.getBoundingClientRect().top < 0) scrollTo({ top: railS.offsetTop, behavior: 'smooth' });
    const k0 = s.h / hero.h, x0 = s.x + s.w / 2 - hero.w / 2, y0 = s.y, a0 = s.a;
    const pose = (e) =>
      (hero.style.transform = `translate(${lerp(x0, hero.x, e)}px,${lerp(y0, hero.y, e)}px) rotate(${lerp(a0, 0, e) + 5 * Math.sin(Math.PI * e) * Math.sign(x0 - hero.x || 1)}deg) scale(${lerp(k0, 1, e)})`);
    pose(0);
    s.style.visibility = 'hidden';
    tw(0.34, (k) => homes.forEach((h) => Object.assign(h.style, st(1 - eIO(k)))), { d: 0.02 });
    tw(0.38, (k) => {
      const e = eIO(k);
      slots.forEach((q, j) => (q.style.opacity = lerp(1, dim(q, j), e)));
      bar.style.opacity = lerp(1, 0.35, e);
    });
    tw(0.32, (k) => {
      Object.assign(piece.style, st(eIO(k)));
      Object.assign(back.style, st(eIO(k)));
    }, { d: 0.1 });
    tw(0.72, (k) => pose(eMove(k)), {
      d: 0.3,
      e: () => {
        hero.mov = 0;
        hero.v = 14;
        busy = false;
        $('#pTurn').textContent = t('seeBack');
        wake();
      },
    });
  }

  function hangBack(afterFn) {
    if (busy || open === null || addR.busy) return;
    busy = true;
    const i = open, s = slots[i], hr = hero;
    if (hr.flip) flipTo(hr, 0);
    hr.mov = 1;
    const k1 = s.h / hr.h;
    tw(0.4, (k) => {
      const e = eIO(k);
      Object.assign(piece.style, st(1 - e));
      Object.assign(back.style, st(1 - e));
      slots.forEach((q, j) => (q.style.opacity = lerp(dim(q, j), 1, e)));
      bar.style.opacity = lerp(0.35, 1, e);
    });
    tw(0.6, (k) => {
      const e = eMove(k), x1 = s.x + s.w / 2 - hr.w / 2;
      hr.style.transform = `translate(${lerp(hr.x, x1, e)}px,${lerp(hr.y, s.y, e)}px) rotate(${-5 * Math.sin(Math.PI * e) * Math.sign(x1 - hr.x || 1)}deg) scale(${lerp(1, k1, e)})`;
    }, {
      d: 0.34,
      e: () => {
        s.style.visibility = '';
        hr.remove();
        hero = null;
        open = null;
        railS.style.minHeight = '';
        s.v = 26;
        busy = false;
        wake();
        s.focus({ preventScroll: true });
        if (!kb) s.blur();
        afterFn?.();
      },
    });
    tw(0.3, (k) => homes.forEach((h) => Object.assign(h.style, st(eIO(k)))), { d: 1.02 });
  }

  const addR = Adder($('#flyRail'), () =>
    C
      ? { x: W / 2 + Math.min(W * 0.3, 130 * U), h: 176 * U, floor: 396 * U }
      : { x: W * 0.545, h: 348 * U, floor: H - 46 * U }
  );
  const turnPiece = () => {
    if (!hero || busy || hero.classList.contains('empty')) return;
    flipTo(hero, hero.flip ? 0 : 1);
    $('#pTurn').textContent = hero.flip ? t('seeFront') : t('seeBack');
  };

  $('#pAdd').onclick = async () => {
    if (!hero || busy) return;
    const g = G[open];
    const sz = g.z[pick[open]];
    try {
      const cart = await api.addCartItem(g.id, sz, 1);
      drawers.setCart(cart);
      addR.add([{ i: open, src: hero }], [button($('#pAdd'), () => t('addToTote'))], cart.item_count);
    } catch (err) {
      showToast(err.message, true);
    }
  };
  $('#pTurn').onclick = turnPiece;
  back.onclick = () => hangBack();

  /* ---------- rail input ---------- */
  let kb = false;
  addEventListener(
    'keydown',
    (e) => {
      kb = true;
      if (e.key === 'Escape') {
        if (drawers.isOpen) drawers.close();
        else if ($('#menu').classList.contains('on')) menu(false);
        else hangBack();
      }
    },
    true
  );
  addEventListener('pointerdown', () => (kb = false), true);
  railS.addEventListener('pointerdown', (e) => {
    if (drawers.isOpen || e.button || e.target.closest('#piece,#back,#railNav')) return;
    drag = {
      x: e.clientX,
      y: e.clientY,
      r: rxT,
      t: e.timeStamp,
      lx: e.clientX,
      on: false,
      hero: hero && e.target === hero,
      sl: e.target.closest('#rackBig .slot'),
    };
    vx = 0;
  });
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.on && Math.abs(dx) > 6) {
      drag.on = true;
      if (drag.hero || open !== null) {
        if (drag.hero) turnPiece();
        drag = null;
        skip = true;
        return;
      }
      railS.setPointerCapture?.(e.pointerId);
      $('#hint').style.opacity = 0;
      $('#hint').classList.remove('home');
    }
    if (drag.on) {
      rxT = clamp(drag.r + dx * 1.15, rmin, 0);
      const d = Math.max(1, e.timeStamp - drag.t);
      vx = lerp(vx, ((e.clientX - drag.lx) / d) * 1000, 0.5);
      drag.t = e.timeStamp;
      drag.lx = e.clientX;
      wake();
    }
  });
  let skip = false;
  const endDrag = (e) => {
    if (!drag) return;
    if (drag.on) {
      skip = true;
      if (e.timeStamp - drag.t > 90) vx = 0;
      setTimeout(() => (skip = false), 30);
    }
    drag = null;
    wake();
  };
  addEventListener('pointerup', endDrag);
  addEventListener('pointercancel', endDrag);
  railS.addEventListener('click', (e) => {
    if (drawers.isOpen) return;
    if (skip) {
      skip = false;
      return;
    }
    if (e.target.closest('#railNav')) return;
    if (hero && e.target === hero) return turnPiece();
    const s = e.target.closest('#rackBig .slot');
    if (s && open === null) takeDown(s.i);
    else if (open !== null && !e.target.closest('#piece,#back,#heroBox')) hangBack();
  });
  const nudgeRail = (dir) => {
    if (open !== null || busy) return;
    vx = 0;
    const stepPx = Math.max(320 * U, W * 0.55);
    rxT = clamp(rxT - dir * stepPx, rmin, 0);
    $('#hint').style.opacity = 0;
    $('#hint').classList.remove('home');
    wake();
  };
  $('#railPrev')?.addEventListener('click', () => nudgeRail(-1));
  $('#railNext')?.addEventListener('click', () => nudgeRail(1));
  railS.addEventListener('focusin', (e) => {
    const s = e.target.closest('#rackBig .slot');
    if (s && kb && open === null) {
      rxT = clamp(W / 2 - s.x0 - s.w / 2, rmin, 0);
      railS.scrollLeft = 0;
      wake();
    }
  });
  railS.addEventListener(
    'wheel',
    (e) => {
      if (!drawers.isOpen && open === null && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        vx = 0;
        rxT = clamp(rxT - e.deltaX, rmin, 0);
        wake();
      }
    },
    { passive: false }
  );

  /* ---------- looks ---------- */
  const mod = (i) => ((i % L.length) + L.length) % L.length;
  const cur = () => mod(Math.round(P));
  let mv = null, queued = 0, shown = -1, turnQ = null;
  const settle = () => {
    const q = queued, m = turnQ;
    queued = 0;
    turnQ = null;
    if (q) {
      step(q);
      return true;
    }
    if (m && m.hasBack && Math.abs(m.d) < 0.01) flipTo(m, 1);
  };
  function drawLooks() {
    const N = L.length;
    for (const e of M) {
      let d = mod(e.i - P);
      if (d > N / 2) d -= N;
      const a = Math.abs(d);
      let x, s, o = 1, bl = 0;
      if (a <= 1) {
        x = geo.fx + d * geo.dx * (d > 0 ? 0.98 : 1.02);
        s = lerp(1, geo.s, a);
      } else {
        x = geo.fx + Math.sign(d) * geo.dx * (d > 0 ? 0.98 : 1.02);
        s = geo.s;
        o = d < 0 ? 1 - seg(a, 1, 1.42) : 1 - seg(a, 1, 1.55);
      }
      if (a > 0.001 && a < 1) bl = Math.sin(Math.PI * a) * (d > 0 ? 7 : 2.4);
      else if (a > 1 && o > 0) bl = (1 - o) * 6;
      e.style.visibility = o > 0.002 ? 'visible' : 'hidden';
      e.style.opacity = o;
      e.style.transform = `translate(${x - e.bw / 2}px,${geo.fl - geo.h}px) scale(${s})`;
      const f = bl > 0.15 ? `blur(${bl * U}px)` : '';
      if (e._f !== f) e.style.filter = e._f = f;
      e.style.zIndex = 10 - Math.round(a * 4);
      e.d = d;
      e.tabIndex = a < 1.2 ? 0 : -1;
    }
  }
  function step(n) {
    if (mv) {
      queued = n;
      return;
    }
    const f = P, tVal = Math.round(P) + n;
    M.forEach((e) => e.flip && flipTo(e, 0));
    fillRack(mod(tVal), n);
    mv = tw(
      0.8,
      (k) => {
        P = lerp(f, tVal, eMove(k) * 0.6 + eIO(k) * 0.4);
        drawLooks();
      },
      {
        e: () => {
          P = mod(tVal);
          mv = null;
          drawLooks();
          if (!settle()) rest(auto ? 1000 : 2500);
        },
      }
    );
  }
  function jumpToLook(targetIdx) {
    const curIdx = cur();
    if (targetIdx === curIdx) return;
    const N = L.length;
    let diff = (targetIdx - curIdx + N) % N;
    if (diff > N / 2) diff -= N;
    touch();
    if (Math.abs(diff) <= 2 && !mv) {
      step(diff);
      return;
    }
    kill(mv);
    mv = null;
    queued = 0;
    turnQ = null;
    M.forEach((e) => e.flip && flipTo(e, 0));
    P = targetIdx;
    drawLooks();
    fillRack(targetIdx, diff > 0 ? 1 : -1);
    rest(2500);
  }
  function fillRack(i, dir) {
    const same = shown === i;
    if (dir && same) return;
    shown = i;
    const ctr = $('#lookCounter');
    if (ctr) ctr.textContent = `${String(i + 1).padStart(2, '0')} / ${String(L.length).padStart(2, '0')}`;
    D.querySelectorAll('#lookDots .look-dot').forEach((d, idx) => d.classList.toggle('on', idx === i));
    const l = L[i], old = rackS, S = C ? U * 0.82 : U, w = C ? W - 36 * U : 558 * U;
    const n = l.g.length, rh = rack.clientHeight || 260 * U, top = 14 * U;
    const text = () => {
      const numWord = t('numMap')[n] || String(n);
      const whoWord = l.w === 'HER' ? t('whoHER') : t('whoHIM');
      const titles = t('lookTitles') || {};
      const titleEl = $('#lookTitle');
      if (titleEl) titleEl.textContent = titles[l.id] || l.a;
      $('#lcap').textContent = `${t('onPlot')} · ${t('lookMeta', numWord, whoWord)}`;
      cols.classList.toggle('cols-4', n >= 4);
      cols.style.gridTemplateColumns = `repeat(${n},minmax(0,1fr))`;
      cols.textContent = '';
      l.g.forEach((gIdx, k) => {
        const gRaw = G[gIdx];
        const gLoc = localizeProduct(gRaw);
        const c = D.createElement('div');
        c.className = 'col';
        c.innerHTML = `<h3 title="${esc(t('inspectOnRail'))}">${esc(gLoc.n)}</h3><p class="copy">${esc(gLoc.s)}</p><p class="price">€${Number(gRaw.p)}</p><div class="sizes"></div><button class="btn" type="button">${esc(t('addBtn'))}</button>`;
        sizes(c.children[3], gIdx);
        const h = c.firstChild, e = rackS[k];
        h.onclick = () => inspectOnRail(gIdx);
        c.onpointerenter = () => {
          h.classList.add('hot');
          if (e && !e.mov) {
            e.v += 16;
            wake();
          }
        };
        c.onpointerleave = () => h.classList.remove('hot');
        c.lastChild.onclick = async () => {
          touch();
          const sz = gRaw.z[pick[gIdx]];
          try {
            const cart = await api.addCartItem(gRaw.id, sz, 1);
            drawers.setCart(cart);
            addL.add([{ i: gIdx, src: e }], [button(c.lastChild, () => t('addBtn'))], cart.item_count);
          } catch (err) {
            showToast(err.message, true);
          }
        };
        e.head = h;
        e.btn = c.lastChild;
        cols.append(c);
      });
      const s = l.g.reduce((a, gIdx) => a + G[gIdx].p, 0);
      const kitPrice = Math.round((s * 0.93) / 5) * 5;
      const saveAmt = Math.max(0, s - kitPrice);
      $('#sum').innerHTML = `<s>€${s}</s>€${kitPrice}${saveAmt > 0 ? `<span class="kit-save">${t('kitSaveTag', saveAmt)}</span>` : ''}`;
    };
    const cw = w / n;
    rackS = l.g.map((gIdx, k) => {
      const e = slot(
        gIdx,
        Math.min(
          G[gIdx].h * 0.9 * S,
          rh - top - 14 * U,
          (cw * 0.95 * (G[gIdx].f[4] - G[gIdx].f[2])) / (G[gIdx].f[3] - G[gIdx].f[1])
        )
      );
      e.x = cw * k + cw / 2 - e.w / 2;
      e.y = top - 3 * U;
      e.mov = 1;
      e.onclick = () => e.btn && !skipL && e.btn.click();
      e.onpointerenter = (ev) => {
        e.head && e.head.classList.add('hot');
        e.v += clamp(ev.movementX || 4, -14, 14) * 3;
        wake();
      };
      e.onpointerleave = () => e.head && e.head.classList.remove('hot');
      rack.append(e);
      return e;
    });
    $('#rackbar').style.top = top + 'px';
    if (!dir || RM) {
      old.forEach((e) => e.remove());
      text();
      rackS.forEach((e) => {
        e.mov = 0;
        put(e);
      });
      cols.style.opacity = $('#lcap').style.opacity = 1;
      if ($('#lookTitle')) $('#lookTitle').style.opacity = 1;
      return;
    }
    rackS.forEach((e, k) => {
      const y = e.y;
      e.y = -e.h - 30 * U;
      put(e);
      const y0 = e.y;
      tw(0.5, (q) => {
        e.y = lerp(y0, y, eDrop(q));
        put(e);
      }, {
        d: 0.22 + k * 0.09,
        e: () => {
          e.mov = 0;
          e.v = 20;
          wake();
        },
      });
    });
    old.forEach((e, k) => {
      e.mov = 1;
      const y = e.y, y1 = rh + 10;
      e.style.pointerEvents = 'none';
      tw(0.36, (q) => {
        e.y = lerp(y, y1, eIn(q));
        put(e);
      }, { d: 0.02 + k * 0.02, e: () => e.remove() });
    });
    let sw = false;
    const cap = $('#lcap');
    const titleEl = $('#lookTitle');
    tw(0.36, (k) => {
      if (k >= 0.3 && !sw) {
        sw = true;
        text();
      }
      const o = k < 0.3 ? 1 - k / 0.3 : seg(k, 0.3, 1);
      cols.style.opacity = cap.style.opacity = o;
      if (titleEl) titleEl.style.opacity = o;
    });
  }

  const addL = Adder($('#flyLooks'), () => ({ x: geo.tx, h: geo.th, floor: geo.fl + 4 * U }));
  $('#all').onclick = async () => {
    touch();
    const S = rackS.slice();
    const kitPayload = S.map((e) => ({
      product_id: G[e.i].id,
      size_label: G[e.i].z[pick[e.i]],
      quantity: 1,
    }));
    try {
      const cart = await api.addCartKit(kitPayload);
      drawers.setCart(cart);
      addL.add(
        S.map((e) => ({ i: e.i, src: e })),
        [button($('#all'), () => t('addWholeKit')), ...S.map((e) => button(e.btn, () => t('addBtn')))],
        cart.item_count
      );
    } catch (err) {
      showToast(err.message, true);
    }
  };

  /* ---------- Editorial Sections (Catalogue, Craft, Reviews, Footer) ---------- */
  const sections = createEditorialSections({
    getProducts: () => G,
    getPick: (idx) => pick[idx],
    setPick: (idx, k) => {
      pick[idx] = k;
      if (open === idx) fill(idx);
    },
    paintThumb: (idx, heightPx) => {
      const g = G[idx];
      if (!g) return null;
      return buildHungThumb(g, heightPx, 6);
    },
    onQuickAdd: async (idx) => {
      const g = G[idx];
      const sz = g.z[pick[idx]];
      const cart = await api.addCartItem(g.id, sz, 1);
      drawers.setCart(cart);
      setToteBadge(cart.item_count, true);
      showToast(`${localizeProduct(g).n} (${sz}) — ${t('added')}`);
    },
    onInspectOnRail: inspectOnRail,
    onOpenDrawer: (tab) => drawers.open(tab),
    onReviewPosted: () => refreshLiveStock(),
    toast: showToast,
  });

  // Navbar active section scroll-spy
  const anchorLinks = [...D.querySelectorAll('.nav-anchors a')];
  const spySections = anchorLinks
    .map((a) => ({ a, el: D.querySelector(a.getAttribute('href')) }))
    .filter((x) => x.el);
  if (spySections.length) {
    const spyObs = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            spySections.forEach((s) => s.a.classList.toggle('active', s.el === en.target));
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0.01 }
    );
    spySections.forEach((s) => spyObs.observe(s.el));
  }

  /* ---------- autoplay ---------- */
  let auto = true, timer = 0, seen = false, overPanel = false;
  function rest(ms) {
    clearTimeout(timer);
    if (RM) return;
    timer = setTimeout(() => {
      if (!seen || overPanel || drawers.isOpen || D.hidden || addL.busy || sd || M.some((e) => e.flip)) return rest(700);
      auto = true;
      step(1);
    }, ms);
  }
  function touch() {
    auto = false;
    rest(2500);
  }
  new IntersectionObserver(
    (e) => {
      seen = e[0].isIntersecting;
      seen ? rest(1000) : clearTimeout(timer);
    },
    { threshold: 0.45 }
  ).observe(stage);

  $('#panel').addEventListener('pointerenter', (e) => (overPanel = e.pointerType === 'mouse'));
  $('#panel').addEventListener('pointerleave', () => {
    overPanel = false;
    touch();
  });
  $('#panel').addEventListener('pointerdown', touch);
  $('#panel').addEventListener('focusin', () => kb && touch());

  let sd = null, skipL = false;
  stage.addEventListener('pointerdown', (e) => {
    if (drawers.isOpen || e.button) return;
    sd = { x: e.clientX, p: P, on: false, late: !!mv, dx: 0 };
  });
  addEventListener('pointermove', (e) => {
    if (!sd) return;
    const dx = (sd.dx = e.clientX - sd.x);
    if (sd.late) return;
    if (!sd.on && Math.abs(dx) > 7) {
      sd.on = true;
      stage.setPointerCapture?.(e.pointerId);
      M.forEach((m) => m.flip && flipTo(m, 0));
    }
    if (sd.on) {
      P = sd.p - clamp(dx / (geo.dx * 1.15), -1, 1);
      drawLooks();
    }
  });
  const endS = (ev) => {
    if (!sd) return;
    const s = sd;
    sd = null;
    if (s.late) {
      if (ev.type === 'pointerup' && Math.abs(s.dx) > 30) {
        skipL = true;
        setTimeout(() => (skipL = false), 30);
        touch();
        step(-Math.sign(s.dx));
      }
      return;
    }
    if (!s.on) return;
    skipL = true;
    setTimeout(() => (skipL = false), 30);
    touch();
    const f = P, dlt = P - s.p, n = Math.abs(dlt) > 0.16 ? Math.sign(dlt) : 0, tVal = s.p + n;
    if (n) fillRack(mod(tVal), n);
    mv = tw(0.55, (k) => {
      P = lerp(f, tVal, eOut(k));
      drawLooks();
    }, {
      e: () => {
        P = mod(tVal);
        mv = null;
        drawLooks();
        settle();
      },
    });
  };
  addEventListener('pointerup', endS);
  addEventListener('pointercancel', endS);
  stage.addEventListener('click', (e) => {
    if (drawers.isOpen || skipL) return;
    const m = e.target.closest('.model');
    touch();
    if (!m) return;
    const d = Math.round(m.d);
    if (!d) {
      if (m.hasBack) {
        if (mv) turnQ = m;
        else flipTo(m, m.flip ? 0 : 1);
      } else {
        step(1);
      }
    } else step(Math.sign(d));
  });
  $('#lookPrev')?.addEventListener('click', () => {
    touch();
    step(-1);
  });
  $('#lookNext')?.addEventListener('click', () => {
    touch();
    step(1);
  });
  D.querySelectorAll('#lookFilters .look-pill').forEach((btn) => {
    btn.addEventListener('click', () => setLookFilter(btn.dataset.who));
  });
  let wx = 0, wt = 0;
  stage.addEventListener(
    'wheel',
    (e) => {
      if (drawers.isOpen || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = e.timeStamp;
      if (now - wt > 180) wx = 0;
      wt = now;
      wx += e.deltaX;
      if (Math.abs(wx) > 40 && !mv) {
        touch();
        step(Math.sign(wx));
        wx = 0;
      }
    },
    { passive: false }
  );
  addEventListener('keydown', (e) => {
    if (drawers.isOpen || ['INPUT', 'TEXTAREA', 'SELECT'].includes(D.activeElement?.tagName)) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const d = e.key === 'ArrowRight' ? 1 : -1;
    if (seen) {
      touch();
      step(d);
    } else if (open === null && scrollY < H * 0.6) {
      rxT = clamp(rxT - d * 260 * U, rmin, 0);
      wake();
    }
  });

  /* ---------- menu ---------- */
  const mb = $('#menuBtn');
  const menu = (o) => {
    $('#menu').classList.toggle('on', o);
    mb.setAttribute('aria-expanded', o);
  };
  mb.onclick = (e) => {
    e.stopPropagation();
    menu(!$('#menu').classList.contains('on'));
  };
  D.addEventListener('click', () => menu(false));
  D.querySelectorAll('nav a:not([data-external]), footer a[href^="#"]').forEach((a) => {
    a.onclick = (e) => {
      const target = D.querySelector(a.getAttribute('href'));
      if (!target) return;
      e.preventDefault();
      menu(false);
      target.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
    };
  });
  D.querySelectorAll('#menu button[data-open]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      menu(false);
      drawers.open(btn.dataset.open);
    };
  });

  /* ---------- cursor label + sway on hover ---------- */
  const c = $('#cur');
  let cx = 0, cy = 0, mx = 0, my = 0, con = false, lab = '';
  const setC = (txt, red) => {
    if (txt === lab) return;
    lab = txt;
    con = !!txt;
    if (txt) {
      c.textContent = txt;
      c.style.backgroundColor = red ? 'var(--accent)' : 'var(--ink)';
      c.style.color = red ? 'var(--accent-text)' : 'var(--ink-inv)';
    }
    c.style.opacity = txt ? 0.94 : 0;
    wake();
  };
  if (matchMedia('(hover:hover)').matches) {
    PH.add((dt) => {
      if (!con && Math.hypot(mx - cx, my - cy) < 0.3) return false;
      const k = 1 - Math.exp(-dt * 13);
      cx += (mx - cx) * k;
      cy += (my - cy) * k;
      c.style.transform = `translate(${cx}px,${cy}px)`;
      return Math.hypot(mx - cx, my - cy) > 0.3;
    });
    const read = (target) => {
      if (drawers.isOpen || !target || !target.closest) return setC('');
      if (target.closest('nav,#piece,#back,#railNav,.look-top-row,.look-bar,.look-dots,#cols,#all,#drawer,#drawerBackdrop,#catalogue,#craft,#notes,#footer')) return setC('');
      if (target.closest('#heroBox .slot')) return setC(t('curTurn'));
      if (target.closest('#rackBig .slot') && open === null) return setC(t('curView'), 1);
      const m = target.closest('.model');
      if (m) return Math.abs(m.d) < 0.5 ? setC(m.hasBack ? t('curTurn') : t('curNext'), m.hasBack ? 0 : 1) : setC(t('curView'), 1);
      if (target.closest('#rack .slot')) return setC(t('curAdd'), 1);
      if (target.closest('#stage') || (target.closest('#rail') && open === null)) return setC(t('curDrag'));
      setC('');
    };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const dx = e.clientX - mx;
      if (!lab) {
        cx = e.clientX;
        cy = e.clientY;
      }
      mx = e.clientX;
      my = e.clientY;
      read(e.target);
      const s = e.target.closest && e.target.closest('#rackBig .slot');
      if (s && open === null && !drag && !drawers.isOpen) s.v += clamp(-dx, -26, 26) * 1.5;
      wake();
    });
    addEventListener('scroll', () => read(D.elementFromPoint(mx, my)), { passive: true });
    D.addEventListener('pointerleave', () => setC(''));
  }

  /* ---------- Theme & Language live listeners ---------- */
  window.addEventListener('loamy:themechange', () => {
    syncUtilButtons();
    // Repaint canvas shadows for dark/light contrast
    D.querySelectorAll('canvas.sp').forEach((cv) => cv.key && cv.pad && paint(cv, cv.key));
    sections.renderFooter();
  });

  window.addEventListener('loamy:langchange', () => {
    applyStaticLang();
    sections.renderAll();
  });

  /* ---------- start ---------- */
  let rs = 0, lw = 0, lh = 0;
  addEventListener('resize', () => {
    clearTimeout(rs);
    rs = setTimeout(() => {
      if (innerWidth === lw && Math.abs(innerHeight - lh) < (C ? 120 : 1)) return;
      lw = innerWidth;
      lh = innerHeight;
      if (busy || addR.busy || addL.busy || mv) return dispatchEvent(new Event('resize'));
      layout();
    }, 160);
  });

  function enter() {
    B.classList.remove('pre');
    if (RM) return;
    const y1 = slots[0].y;
    slots.forEach((e, k) => {
      const y0 = -e.h - 20 * U;
      e.y = y0;
      const f = (q) => {
        e.y = lerp(y0, y1, eDrop(q));
      };
      f(0);
      tw(0.9, f, {
        d: 0.1 + Math.min(k, 8) * 0.075,
        e: () => {
          e.v = 18;
          wake();
        },
      });
    });
    drawRail();
    homes.forEach((h) => (h.style.opacity = 0));
    tw(0.6, (k) => homes.forEach((h) => (h.style.opacity = eIO(k))), { d: 0.75 });
  }

  const go = (() => {
    let d = false;
    return () => {
      if (!d) {
        d = true;
        enter();
      }
    };
  })();

  layout();
  applyStaticLang();
  sections.renderAll();
  sections.loadReviews();
  lw = innerWidth;
  lh = innerHeight;
  Promise.all([
    firstCut,
    D.fonts.load('700 40px Archivo').catch(() => {}),
    drawers.refreshCart(),
    drawers.refreshUser(),
  ]).then(() => {
    go();
    const openParam = new URLSearchParams(window.location.search).get('open');
    if (openParam === 'track' || openParam === 'tote' || openParam === 'checkout') {
      drawers.open(openParam);
      history.replaceState(null, '', '/');
    }
  });
  setTimeout(go, 6000);
  D.fonts.ready.then(() => {
    if (open === null && !mv) fillRack(cur(), 0);
  });
}

boot().catch((err) => {
  console.error(err);
  B.classList.remove('pre');
  showToast('Failed to load The 2H catalog', true);
});
