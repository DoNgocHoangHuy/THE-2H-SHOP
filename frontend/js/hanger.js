/** Universal 3D silhouette-aware studio hanger renderer & layout engine for The 2H. */

export const HANGER_SHEET_URL = '/assets/tote/to.webp?v=2';
export const HANGER_BOXES = {
  wood: ['to', 1092, 128, 1976, 660], // Real studio beechwood coat/shirt hanger (884x532)
  clip: ['to', 1124, 820, 1944, 1240], // Real studio beechwood trouser/shorts clip hanger (820x420)
};

export const HANGER_OPTIONS = ['auto', 'wood', 'clip', 'hook', 'brass', 'none'];

const CLIP_CATEGORIES = new Set(['trousers', 'shorts', 'quần dài', 'quần đùi']);
const LOOP_CATEGORIES = new Set(['aprons', 'tạp dề']);
const STRAP_CATEGORIES = new Set(['dungarees', 'quần yếm']);

export function isClipCategory(category) {
  return CLIP_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

export function isLoopCategory(category) {
  return LOOP_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

export function isStrapCategory(category) {
  return STRAP_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

const silCache = new Map();
let hangerSheetPromise = null;

function loadRawImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

export function loadHangerSheet() {
  if (!hangerSheetPromise) {
    hangerSheetPromise = loadRawImage(HANGER_SHEET_URL).catch(() => null);
  }
  return hangerSheetPromise;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function median(arr, fallback) {
  if (!arr.length) return fallback;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Analyze actual foreground pixels of any uploaded garment image:
 * - Tightly trims transparent or solid-studio margins while discarding detached corner sparkles/watermarks
 * - Detects outer front strap inner boundaries (`innerLeftFrac`, `innerRightFrac`) for BOTH cross-back straps
 *   and neck-loop cords so inner back straps/bridges always thread BEHIND the hanger while outer straps wrap IN FRONT
 * - Detects collar opening width (`collarSpan`) & neckline dip (`neckApexY`) for coats, shirts, vests, knitwear
 */
export function analyzeGarmentImage(url, category = '') {
  const key = `${url}::${category}`;
  if (silCache.has(key)) return silCache.get(key);

  const task = loadRawImage(url)
    .then((img) => analyzeLoadedImage(img, category))
    .catch(() => fallbackSilhouette(760, 1020, category));

  silCache.set(key, task);
  return task;
}

export function fallbackSilhouette(w, h, category = '') {
  const topKind = isClipCategory(category)
    ? 'waist'
    : isLoopCategory(category)
    ? 'neck_loop'
    : isStrapCategory(category)
    ? 'straps'
    : 'shoulders';
  return {
    natW: Math.max(1, w),
    natH: Math.max(1, h),
    minX: 0,
    minY: 0,
    maxX: Math.max(1, w),
    maxY: Math.max(1, h),
    fgAspect: Math.max(1, w) / Math.max(1, h),
    topSpan: topKind === 'neck_loop' ? 0.34 : topKind === 'waist' ? 0.88 : 0.66,
    upperSpan: topKind === 'neck_loop' ? 0.42 : topKind === 'waist' ? 0.88 : 0.72,
    shoulderSpan: topKind === 'neck_loop' ? 0.50 : 0.82,
    collarSpan: 0.32,
    collarCenter: 0.5,
    innerLeftFrac: topKind === 'neck_loop' ? 0.36 : 0.30,
    innerRightFrac: topKind === 'neck_loop' ? 0.64 : 0.70,
    hasSplitStraps: topKind === 'neck_loop' || topKind === 'straps',
    neckApexY: topKind === 'shoulders' ? 0.05 : 0.01,
    topCenterOffsetX: 0,
    hasHollowTop: topKind === 'neck_loop' || topKind === 'straps',
    topKind,
  };
}

export function analyzeLoadedImage(img, category = '') {
  const natW = img.naturalWidth || img.width || 760;
  const natH = img.naturalHeight || img.height || 1020;

  const maxDim = 220;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const sw = Math.max(16, Math.round(natW * scale));
  const sh = Math.max(16, Math.round(natH * scale));

  const cv = document.createElement('canvas');
  cv.width = sw;
  cv.height = sh;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, sw, sh);

  let data;
  try {
    data = ctx.getImageData(0, 0, sw, sh).data;
  } catch {
    return fallbackSilhouette(natW, natH, category);
  }

  const corners = [
    0,
    (sw - 1) * 4,
    (sh - 1) * sw * 4,
    ((sh - 1) * sw + (sw - 1)) * 4,
  ];
  const transparentBg = corners.some((idx) => data[idx + 3] < 40);
  let bgR = 255, bgG = 255, bgB = 255;
  if (!transparentBg) {
    bgR = Math.round(corners.reduce((a, i) => a + data[i], 0) / 4);
    bgG = Math.round(corners.reduce((a, i) => a + data[i + 1], 0) / 4);
    bgB = Math.round(corners.reduce((a, i) => a + data[i + 2], 0) / 4);
  }

  const fgMask = new Uint8Array(sw * sh);
  const colCounts = new Int32Array(sw);
  const rowCounts = new Int32Array(sh);
  let fgTotal = 0;

  for (let y = 0; y < sh; y++) {
    const rowOff = y * sw;
    for (let x = 0; x < sw; x++) {
      const i = (rowOff + x) * 4;
      const a = data[i + 3];
      let on = false;
      if (transparentBg) {
        on = a >= 32;
      } else if (a >= 32) {
        const dr = data[i] - bgR;
        const dg = data[i + 1] - bgG;
        const db = data[i + 2] - bgB;
        on = dr * dr + dg * dg + db * db > 780;
      }
      if (on) {
        fgMask[rowOff + x] = 1;
        colCounts[x]++;
        rowCounts[y]++;
        fgTotal++;
      }
    }
  }

  if (fgTotal < 16) return fallbackSilhouette(natW, natH, category);

  const findMainSpan = (counts, len) => {
    let peak = 0;
    let peakIdx = Math.floor(len / 2);
    for (let i = 0; i < len; i++) {
      if (counts[i] > peak) {
        peak = counts[i];
        peakIdx = i;
      }
    }
    const minRun = Math.max(2, Math.round(peak * 0.025));
    let bestStart = peakIdx;
    let bestEnd = peakIdx;
    let bestMass = 0;

    let i = 0;
    while (i < len) {
      if (counts[i] < minRun) {
        i++;
        continue;
      }
      const start = i;
      let mass = 0;
      let gap = 0;
      let end = i;
      while (i < len) {
        if (counts[i] >= minRun) {
          mass += counts[i];
          end = i;
          gap = 0;
        } else {
          gap++;
          if (gap > 4) break;
        }
        i++;
      }
      if (mass > bestMass) {
        bestMass = mass;
        bestStart = start;
        bestEnd = end;
      }
    }
    return [bestStart, bestEnd];
  };

  let [minX, maxX] = findMainSpan(colCounts, sw);
  let [minY, maxY] = findMainSpan(rowCounts, sh);
  const isFg = (x, y) => x >= 0 && x < sw && y >= 0 && y < sh && fgMask[y * sw + x] === 1;

  for (let y = Math.max(0, minY - 12); y < minY; y++) {
    let hits = 0;
    for (let x = minX; x <= maxX; x++) {
      if (isFg(x, y)) hits++;
    }
    if (hits >= 3) {
      minY = y;
      break;
    }
  }

  if (maxX <= minX || maxY <= minY) return fallbackSilhouette(natW, natH, category);

  const fgW = maxX - minX + 1;
  const fgH = maxY - minY + 1;

  const measureRowBand = (tCenter, bandHalf = 0.018) => {
    const y0 = Math.max(minY, Math.round(minY + (tCenter - bandHalf) * fgH));
    const y1 = Math.min(maxY, Math.round(minY + (tCenter + bandHalf) * fgH));
    let l = maxX + 1, r = minX - 1;
    let centerEmptyRows = 0;
    let validRows = 0;

    for (let y = y0; y <= y1; y++) {
      let rl = maxX + 1, rr = minX - 1;
      for (let x = minX; x <= maxX; x++) {
        if (isFg(x, y)) {
          if (x < rl) rl = x;
          if (x > rr) rr = x;
        }
      }
      if (rr > rl + 3) {
        validRows++;
        if (rl < l) l = rl;
        if (rr > r) r = rr;
        const mid = Math.round((rl + rr) / 2);
        const span = rr - rl;
        let holeCount = 0;
        const checkHalf = Math.max(2, Math.round(span * 0.22));
        for (let cx = mid - checkHalf; cx <= mid + checkHalf; cx++) {
          if (!isFg(cx, y)) holeCount++;
        }
        if (holeCount > checkHalf * 1.1) centerEmptyRows++;
      }
    }

    if (r <= l) return { span: 0.5, center: 0.5, hollow: false };
    return {
      span: (r - l + 1) / fgW,
      center: ((l + r) / 2 - minX) / fgW,
      hollow: validRows > 0 && centerEmptyRows / validRows >= 0.5,
    };
  };

  const bCollar = measureRowBand(0.025, 0.014);
  const bTop = measureRowBand(0.035);
  const bNeck = measureRowBand(0.08);
  const bUpper = measureRowBand(0.12);
  const bShoulder = measureRowBand(0.18);
  const bBody = measureRowBand(0.34);

  // Universal horizontal run scanner across the upper strap/cord band (t = 0.055 .. 0.115):
  // Finds the EXACT inner edges of the outer-left & outer-right front straps/cords —
  // works seamlessly for 2-cord neck loops (prod_32), 4-leg cross-back straps (prod_33), AND dungaree straps!
  const leftInnerSamples = [];
  const rightInnerSamples = [];
  const yScan0 = Math.max(minY, Math.round(minY + 0.055 * fgH));
  const yScan1 = Math.min(maxY, Math.round(minY + 0.115 * fgH));

  for (let y = yScan0; y <= yScan1; y++) {
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = minX; x <= maxX; x++) {
      if (isFg(x, y)) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        if (x - rStart >= 2) runs.push([rStart, x - 1]);
      }
    }
    if (inRun && maxX - rStart + 1 >= 2) runs.push([rStart, maxX]);

    // Merge tiny <=2px anti-alias holes within a single strap
    const merged = [];
    for (const run of runs) {
      if (merged.length && run[0] - merged[merged.length - 1][1] <= 2) {
        merged[merged.length - 1][1] = run[1];
      } else {
        merged.push([run[0], run[1]]);
      }
    }

    if (merged.length >= 2) {
      const first = merged[0];
      const last = merged[merged.length - 1];
      if (last[0] - first[1] > fgW * 0.14) {
        leftInnerSamples.push((first[1] + 1 - minX) / fgW);
        rightInnerSamples.push((last[0] - minX) / fgW);
      }
    }
  }

  const hasSplitStraps = leftInnerSamples.length >= 2;
  const fallbackLeft = clamp(bTop.center - bTop.span * 0.42, 0.12, 0.44);
  const fallbackRight = clamp(bTop.center + bTop.span * 0.42, 0.56, 0.88);
  const innerLeftFrac = clamp(median(leftInnerSamples, fallbackLeft), 0.08, 0.47);
  const innerRightFrac = clamp(median(rightInnerSamples, fallbackRight), 0.53, 0.92);

  const cxSample = Math.round(minX + bTop.center * fgW);
  let neckY = minY;
  for (let y = minY; y <= Math.min(maxY, minY + Math.round(fgH * 0.26)); y++) {
    let hit = false;
    for (let dx = -2; dx <= 2; dx++) {
      const xx = clamp(cxSample + dx, minX, maxX);
      if (isFg(xx, y)) {
        hit = true;
        break;
      }
    }
    if (hit) {
      neckY = y;
      break;
    }
  }
  const neckApexY = clamp((neckY - minY) / fgH, 0, 0.24);

  const hasHollowTop = bNeck.hollow || bUpper.hollow || (bTop.hollow && bShoulder.hollow);
  const narrowNeckLoop =
    (bTop.span < 0.45 && bUpper.span < 0.56) ||
    (bTop.span < 0.48 && hasHollowTop && bBody.span > bTop.span * 1.4);

  let topKind = 'shoulders';
  if (isClipCategory(category)) {
    topKind = 'waist';
  } else if (isLoopCategory(category)) {
    topKind = bTop.hollow && bTop.span >= 0.44 ? 'straps' : 'neck_loop';
  } else if (narrowNeckLoop) {
    topKind = 'neck_loop';
  } else if (isStrapCategory(category) || (bTop.hollow && hasSplitStraps && bTop.span >= 0.36 && bTop.span < 0.84)) {
    topKind = 'straps';
  }

  const invX = natW / sw;
  const invY = natH / sh;
  const padPx = 2;
  const pxMinX = Math.max(0, Math.floor(minX * invX) - padPx);
  const pxMinY = Math.max(0, Math.floor(minY * invY) - padPx);
  const pxMaxX = Math.min(natW, Math.ceil((maxX + 1) * invX) + padPx);
  const pxMaxY = Math.min(natH, Math.ceil((maxY + 1) * invY) + padPx);

  return {
    natW,
    natH,
    minX: pxMinX,
    minY: pxMinY,
    maxX: pxMaxX,
    maxY: pxMaxY,
    fgAspect: (pxMaxX - pxMinX) / Math.max(1, pxMaxY - pxMinY),
    topSpan: clamp(bTop.span, 0.16, 1),
    upperSpan: clamp(bUpper.span, 0.22, 1),
    shoulderSpan: clamp(Math.max(bUpper.span, bShoulder.span), 0.26, 1),
    collarSpan: clamp(bCollar.span, 0.18, 0.60),
    collarCenter: clamp(bCollar.center, 0.35, 0.65),
    innerLeftFrac,
    innerRightFrac,
    hasSplitStraps,
    neckApexY,
    topCenterOffsetX: clamp(bTop.center - 0.5, -0.16, 0.16),
    hasHollowTop,
    topKind,
  };
}

/**
 * Resolve which hanger style to attach.
 */
export function resolveHangerStyle({ hangerStyle = 'auto', category = '', isCustom = false, silhouette = null }) {
  const mode = String(hangerStyle || 'auto').toLowerCase();
  if (mode === 'none') return null;
  if (mode === 'wood' || mode === 'clip' || mode === 'hook' || mode === 'brass') return mode;
  if (!isCustom) return null;

  const kind = silhouette?.topKind;
  if (kind === 'waist' || isClipCategory(category)) return 'clip';
  if (kind === 'neck_loop' || (isLoopCategory(category) && kind !== 'straps')) return 'hook';
  return 'wood';
}

/**
 * Compute physically accurate 3D hanger + garment layout & foreground interlocking mask
 * for EVERY garment silhouette (neck loops, cross-back straps, twin dungaree straps,
 * collared coats/shirts/vests/knitwear, and waistbands).
 */
export function computeSmartHangLayout(style, totalH, sil) {
  const aspect = clamp(sil?.fgAspect || 0.72, 0.30, 2.0);
  const kind = sil?.topKind || 'shoulders';
  const topSpan = sil?.topSpan ?? 0.65;
  const upperSpan = sil?.upperSpan ?? 0.74;
  const shoulderSpan = sil?.shoulderSpan ?? 0.82;
  const neckApexY = sil?.neckApexY ?? 0.04;
  const topShift = sil?.topCenterOffsetX ?? 0;

  if (style === 'hook') {
    const hgH = Math.max(24, totalH * 0.165);
    const hgW = hgH * 0.44;
    const garmentTop = hgH * 0.70;
    const garmentH = Math.max(24, totalH - garmentTop);
    const garmentW = garmentH * aspect;
    const slotW = Math.max(garmentW, hgW);
    const gLeft = (slotW - garmentW) / 2;
    const hgLeft = gLeft + garmentW * (0.5 + topShift) - hgW / 2;
    return {
      slotW,
      totalH,
      garmentW,
      garmentH,
      garmentLeft: gLeft,
      garmentTop,
      hgW,
      hgH,
      hgLeft,
      hasBackLayer: true,
      frontOverlay: { mode: 'hook_front' },
    };
  }

  if (style === 'clip') {
    const hgAspect = 820 / 420;
    const estHeadroom = totalH * 0.13;
    const estGarmentW = Math.max(24, totalH - estHeadroom) * aspect;
    const realWaistW = estGarmentW * clamp(topSpan, 0.38, 1.0);
    const hgW = clamp(realWaistW * 1.12, totalH * 0.22, estGarmentW * 1.06);
    const hgH = hgW / hgAspect;
    const garmentTop = hgH * 0.78;
    const garmentH = Math.max(24, totalH - garmentTop);
    const garmentW = garmentH * aspect;
    const slotW = Math.max(garmentW, hgW);
    const gLeft = (slotW - garmentW) / 2;
    const hgLeft = gLeft + garmentW * (0.5 + topShift) - hgW / 2;
    return {
      slotW,
      totalH,
      garmentW,
      garmentH,
      garmentLeft: gLeft,
      garmentTop,
      hgW,
      hgH,
      hgLeft,
      hasBackLayer: false,
      frontOverlay: { mode: 'full' },
    };
  }

  // 'wood' (studio beechwood, 1.662) or 'brass' (sculpted brushed-brass atelier hanger, 1.68)
  const hgAspect = style === 'brass' ? 1.68 : 884 / 532;
  const estHeadroom = totalH * (kind === 'neck_loop' ? 0.095 : kind === 'straps' ? 0.12 : 0.10);
  const estGarmentH = Math.max(24, totalH - estHeadroom);
  const estGarmentW = estGarmentH * aspect;

  let widthFactor;
  if (kind === 'neck_loop') {
    widthFactor = clamp(Math.max(topSpan * 1.44, upperSpan * 1.02), 0.44, 0.58);
  } else if (kind === 'straps') {
    widthFactor = clamp(Math.max(topSpan * 1.38, shoulderSpan * 0.92), 0.56, 0.90);
  } else if (kind === 'waist') {
    widthFactor = clamp(topSpan * 0.96, 0.52, 0.86);
  } else {
    widthFactor = clamp(upperSpan * 0.86, 0.48, 0.78);
  }

  const minHgW = totalH * 0.24;
  const hgW = clamp(estGarmentW * widthFactor, minHgW, estGarmentW * 0.92);
  const hgH = hgW / hgAspect;

  let overlapRatio;
  if (kind === 'neck_loop') {
    overlapRatio = 0.50;
  } else if (kind === 'straps') {
    const u = clamp((topSpan * estGarmentW) / Math.max(1, hgW), 0.25, 0.85);
    const ySlope = 0.45 + 0.42 * u;
    overlapRatio = clamp(ySlope - 0.05, 0.46, 0.68);
  } else if (kind === 'waist') {
    overlapRatio = 0.74;
  } else {
    overlapRatio = clamp(0.47 + neckApexY * 0.45, 0.46, 0.56);
  }

  const garmentTop = Math.max(hgH * 0.42, hgH * overlapRatio);
  const garmentH = Math.max(24, totalH - garmentTop);
  const garmentW = garmentH * aspect;
  const slotW = Math.max(garmentW, hgW);
  const gLeft = (slotW - garmentW) / 2;
  const hgLeft = gLeft + garmentW * (0.5 + topShift) - hgW / 2;

  // Universal 3D foreground interlocking for ALL wood/brass garments:
  // - neck_loop & straps (cross-back aprons, neck-cord aprons, dungarees, overalls):
  //     Draw the hanger's central neck & inner shoulder arch IN FRONT strictly between the exact inner edges
  //     of the left & right outer front straps (`innerLeftFrac` .. `innerRightFrac`).
  //     Outer front straps stay IN FRONT of outer arms; top strap curves wrap OVER the transparent top edge;
  //     inner diagonal X-straps & top horizontal neck cords genuinely thread BEHIND the hanger!
  // - shoulders (coats, shirts, overshirts, vests, cardigans, sweaters):
  //     Draw the steel/brass hook + top collar crest IN FRONT strictly inside the collar opening and gently
  //     feathered above the front neckline (`maxYRatio: 0.63`) so the hook & wooden arch emerge naturally from
  //     INSIDE the collar (in front of the back collar wall, behind the front collar flaps & shoulders)!
  let frontOverlay = null;
  if (kind === 'neck_loop' || kind === 'straps') {
    const innerL = sil?.innerLeftFrac ?? (0.5 + topShift - topSpan * 0.38);
    const innerR = sil?.innerRightFrac ?? (0.5 + topShift + topSpan * 0.38);
    const slotInnerL = gLeft + innerL * garmentW;
    const slotInnerR = gLeft + innerR * garmentW;
    const bridgeLeftRatio = clamp((slotInnerL - hgLeft) / Math.max(1, hgW), 0.12, 0.44);
    const bridgeRightRatio = clamp((slotInnerR - hgLeft) / Math.max(1, hgW), 0.56, 0.88);
    frontOverlay = {
      mode: 'neck_bridge',
      bridgeLeftRatio,
      bridgeRightRatio,
      maxYRatio: 1.0,
    };
  } else if (kind === 'shoulders') {
    const cCenter = sil?.collarCenter ?? (0.5 + topShift);
    const cHalf = clamp((sil?.collarSpan ?? 0.30) * 0.34, 0.08, 0.18);
    const slotInnerL = gLeft + (cCenter - cHalf) * garmentW;
    const slotInnerR = gLeft + (cCenter + cHalf) * garmentW;
    const bridgeLeftRatio = clamp((slotInnerL - hgLeft) / Math.max(1, hgW), 0.24, 0.44);
    const bridgeRightRatio = clamp((slotInnerR - hgLeft) / Math.max(1, hgW), 0.56, 0.76);
    frontOverlay = {
      mode: 'collar_crest',
      bridgeLeftRatio,
      bridgeRightRatio,
      // Smoothly fades above front buttons/zippers while sitting cleanly in front of back collar rim
      maxYRatio: clamp(overlapRatio + 0.14, 0.58, 0.68),
    };
  }

  return {
    slotW,
    totalH,
    garmentW,
    garmentH,
    garmentLeft: gLeft,
    garmentTop,
    hgW,
    hgH,
    hgLeft,
    hasBackLayer: true,
    frontOverlay,
  };
}

/**
 * Draw Studio Brushed-Steel S-Hook split cleanly into 3D 'back' and 'front' layers
 * so a braided neck cord literally threads THROUGH the hook!
 */
export function drawNeckHookLayer(ctx, x, y, w, h, layer = 'full') {
  ctx.save();
  ctx.translate(x, y);

  const cx = w * 0.5;
  const wire = clamp(w * 0.084, 1.8, 4.0);
  const topR = Math.min(w * 0.31, h * 0.16);
  const topCy = wire * 0.75 + topR;
  const lowR = Math.min(w * 0.24, h * 0.125);
  const lowCy = h * 0.76;

  const steelGrad = ctx.createLinearGradient(cx - w * 0.35, 0, cx + w * 0.35, h);
  steelGrad.addColorStop(0, '#555a61');
  steelGrad.addColorStop(0.26, '#cfd4da');
  steelGrad.addColorStop(0.50, '#f5f7f9');
  steelGrad.addColorStop(0.76, '#848a94');
  steelGrad.addColorStop(1, '#464b52');

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (layer === 'full' || layer === 'back') {
    ctx.save();
    ctx.shadowColor = 'rgba(22, 24, 28, 0.26)';
    ctx.shadowBlur = Math.max(2.5, w * 0.08);
    ctx.shadowOffsetX = Math.max(0.8, w * 0.025);
    ctx.shadowOffsetY = Math.max(1.5, h * 0.022);

    ctx.strokeStyle = steelGrad;
    ctx.lineWidth = wire;
    ctx.beginPath();
    ctx.arc(cx, topCy, topR, Math.PI * 1.08, Math.PI * 2.48, false);
    ctx.lineTo(cx, lowCy + lowR * 0.52);
    ctx.stroke();

    ctx.shadowColor = 'transparent';
    const beadW = wire * 2.25;
    const beadH = Math.max(wire * 2.4, h * 0.088);
    const beadY = h * 0.53;
    const woodGrad = ctx.createLinearGradient(cx - beadW / 2, beadY, cx + beadW / 2, beadY);
    woodGrad.addColorStop(0, '#9a7653');
    woodGrad.addColorStop(0.45, '#e0bfa2');
    woodGrad.addColorStop(1, '#a67f5a');
    ctx.fillStyle = woodGrad;
    ctx.beginPath();
    ctx.roundRect(cx - beadW / 2, beadY - beadH / 2, beadW, beadH, beadW * 0.45);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = Math.max(0.7, wire * 0.28);
    ctx.beginPath();
    ctx.arc(cx, topCy, topR, Math.PI * 1.25, Math.PI * 2.05, false);
    ctx.stroke();
    ctx.restore();
  }

  if (layer === 'full' || layer === 'front') {
    ctx.save();
    ctx.shadowColor = 'rgba(18, 16, 14, 0.42)';
    ctx.shadowBlur = Math.max(2.5, w * 0.09);
    ctx.shadowOffsetX = -Math.max(0.6, w * 0.02);
    ctx.shadowOffsetY = Math.max(1.2, h * 0.018);

    const cradleCx = cx + lowR * 0.62;
    const cradleR = lowR * 0.78;
    ctx.strokeStyle = steelGrad;
    ctx.lineWidth = wire * 1.05;
    ctx.beginPath();
    ctx.arc(cradleCx, lowCy, cradleR, Math.PI * 0.72, -Math.PI * 0.14, true);
    ctx.stroke();

    const tipX = cradleCx + Math.cos(-Math.PI * 0.14) * cradleR;
    const tipY = lowCy + Math.sin(-Math.PI * 0.14) * cradleR;
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#dde2e8';
    ctx.beginPath();
    ctx.arc(tipX, tipY, wire * 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(0.7, wire * 0.28);
    ctx.beginPath();
    ctx.arc(cradleCx, lowCy, cradleR, Math.PI * 0.42, -Math.PI * 0.05, true);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Paint a solid sculpted brushed-brass boutique coat hanger (contoured solid neck arch matching real wooden
 * studio hanger depth — NO awkward floating bottom crossbar, rich 3D bevels & natural shoulder slope).
 */
export function drawBrassHanger(ctx, x, y, w, h, withShadow = true) {
  ctx.save();
  ctx.translate(x, y);

  const cx = w * 0.5;
  const wire = clamp(w * 0.024, 1.8, 4.0);

  if (withShadow) {
    ctx.shadowColor = 'rgba(28, 22, 16, 0.28)';
    ctx.shadowBlur = Math.max(3, w * 0.032);
    ctx.shadowOffsetX = Math.max(1, w * 0.008);
    ctx.shadowOffsetY = Math.max(2, h * 0.028);
  }

  const hookGrad = ctx.createLinearGradient(cx - w * 0.15, 0, cx + w * 0.15, h * 0.48);
  hookGrad.addColorStop(0, '#785a29');
  hookGrad.addColorStop(0.35, '#dfc27e');
  hookGrad.addColorStop(0.55, '#f5e4aa');
  hookGrad.addColorStop(0.85, '#a88342');
  hookGrad.addColorStop(1, '#684c20');

  const hookR = h * 0.15;
  const hookTopY = wire * 0.75 + hookR;
  ctx.strokeStyle = hookGrad;
  ctx.lineWidth = wire;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(cx, hookTopY, hookR, Math.PI * 1.08, Math.PI * 2.48, false);
  ctx.lineTo(cx, h * 0.46);
  ctx.stroke();

  const bodyGrad = ctx.createLinearGradient(0, h * 0.42, w, h * 0.94);
  bodyGrad.addColorStop(0, '#8d6c34');
  bodyGrad.addColorStop(0.22, '#cfa963');
  bodyGrad.addColorStop(0.46, '#edd594');
  bodyGrad.addColorStop(0.62, '#c8a25b');
  bodyGrad.addColorStop(0.84, '#a68140');
  bodyGrad.addColorStop(1, '#755726');

  const edgeL = w * 0.032;
  const edgeR = w - edgeL;

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(edgeL, h * 0.875);
  ctx.bezierCurveTo(w * 0.07, h * 0.79, w * 0.24, h * 0.67, w * 0.36, h * 0.54);
  ctx.bezierCurveTo(w * 0.42, h * 0.465, w * 0.46, h * 0.44, cx, h * 0.44);
  ctx.bezierCurveTo(w * 0.54, h * 0.44, w * 0.58, h * 0.465, w * 0.64, h * 0.54);
  ctx.bezierCurveTo(w * 0.76, h * 0.67, w * 0.93, h * 0.79, edgeR, h * 0.875);
  ctx.quadraticCurveTo(w * 0.985, h * 0.925, w * 0.945, h * 0.945);
  ctx.bezierCurveTo(w * 0.84, h * 0.845, w * 0.68, h * 0.745, w * 0.57, h * 0.655);
  ctx.quadraticCurveTo(cx, h * 0.605, w * 0.43, h * 0.655);
  ctx.bezierCurveTo(w * 0.32, h * 0.745, w * 0.16, h * 0.845, w * 0.055, h * 0.945);
  ctx.quadraticCurveTo(w * 0.015, h * 0.925, edgeL, h * 0.875);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = 'transparent';

  ctx.strokeStyle = 'rgba(72, 50, 18, 0.45)';
  ctx.lineWidth = Math.max(1.0, h * 0.014);
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h * 0.935);
  ctx.bezierCurveTo(w * 0.16, h * 0.838, w * 0.32, h * 0.738, w * 0.43, h * 0.648);
  ctx.quadraticCurveTo(cx, h * 0.598, w * 0.57, h * 0.648);
  ctx.bezierCurveTo(w * 0.68, h * 0.738, w * 0.84, h * 0.838, w * 0.94, h * 0.935);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 249, 224, 0.58)';
  ctx.lineWidth = Math.max(0.85, h * 0.013);
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h * 0.862);
  ctx.bezierCurveTo(w * 0.16, h * 0.76, w * 0.29, h * 0.64, w * 0.38, h * 0.53);
  ctx.bezierCurveTo(w * 0.435, h * 0.468, w * 0.47, h * 0.45, cx, h * 0.45);
  ctx.bezierCurveTo(w * 0.53, h * 0.45, w * 0.565, h * 0.468, w * 0.62, h * 0.53);
  ctx.stroke();

  ctx.fillStyle = '#c49d56';
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.445, wire * 1.15, wire * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawWoodOrClipRaw(ctx, style, toteSheetImg, x, y, w, h, withShadow = false) {
  const box = HANGER_BOXES[style];
  if (!box || !toteSheetImg) return;
  const [, sx0, sy0, sx1, sy1] = box;
  const q = toteSheetImg.naturalWidth / 2048;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  if (withShadow) {
    ctx.shadowColor = 'rgba(22, 18, 14, 0.34)';
    ctx.shadowBlur = Math.max(2.5, h * 0.045);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1.5, h * 0.025);
  }
  ctx.drawImage(
    toteSheetImg,
    sx0 * q,
    sy0 * q,
    (sx1 - sx0) * q,
    (sy1 - sy0) * q,
    x,
    y,
    w,
    h
  );
  ctx.restore();
}

/**
 * Paint a specific 3D layer ('back' or 'front') of any hanger style onto an arbitrary canvas context.
 * Used identically by Storefront and Admin live preview so 3D interlocking matches 1:1 on ALL garment types.
 */
export function drawHangerLayer(ctx, style, toteSheetImg, x, y, w, h, layer = 'back', overlaySpec = null) {
  if (!style) return;

  if (style === 'hook') {
    drawNeckHookLayer(ctx, x, y, w, h, layer);
    return;
  }

  if (style === 'clip') {
    if (layer === 'front' || !overlaySpec) {
      drawWoodOrClipRaw(ctx, 'clip', toteSheetImg, x, y, w, h, true);
    }
    return;
  }

  // 'wood' or 'brass'
  if (layer === 'back') {
    if (style === 'brass') drawBrassHanger(ctx, x, y, w, h, true);
    else drawWoodOrClipRaw(ctx, 'wood', toteSheetImg, x, y, w, h, false);
    return;
  }

  if (layer === 'front' && (overlaySpec?.mode === 'neck_bridge' || overlaySpec?.mode === 'collar_crest')) {
    const leftRatio = clamp(overlaySpec.bridgeLeftRatio ?? 0.24, 0.06, 0.45);
    const rightRatio = clamp(overlaySpec.bridgeRightRatio ?? 0.76, 0.55, 0.94);
    const maxYRatio = overlaySpec.maxYRatio ?? 1.0;

    const pad = Math.max(6, Math.ceil(h * 0.08));
    const ow = Math.max(2, Math.ceil(w + pad * 2));
    const oh = Math.max(2, Math.ceil(h + pad * 2));
    const hiDpr = Math.min(window.devicePixelRatio || 1, 2);

    const off = document.createElement('canvas');
    off.width = Math.max(2, Math.ceil(ow * hiDpr));
    off.height = Math.max(2, Math.ceil(oh * hiDpr));
    const octx = off.getContext('2d');
    octx.setTransform(hiDpr, 0, 0, hiDpr, 0, 0);
    octx.imageSmoothingQuality = 'high';

    if (style === 'brass') {
      drawBrassHanger(octx, pad, pad, w, h, false);
    } else {
      drawWoodOrClipRaw(octx, 'wood', toteSheetImg, pad, pad, w, h, false);
    }

    // Horizontal feathered mask strictly inside [leftRatio, rightRatio] (between outer front straps / collar walls)
    const bx0 = pad + w * leftRatio;
    const bx1 = pad + w * rightRatio;
    const bw = Math.max(4, bx1 - bx0);
    const hFeather = Math.max(2, Math.min(bw * 0.07, w * 0.022));
    const hStop = clamp(hFeather / bw, 0.02, 0.14);

    const hGrad = octx.createLinearGradient(bx0, 0, bx1, 0);
    hGrad.addColorStop(0, 'rgba(0,0,0,0)');
    hGrad.addColorStop(hStop, 'rgba(0,0,0,1)');
    hGrad.addColorStop(1 - hStop, 'rgba(0,0,0,1)');
    hGrad.addColorStop(1, 'rgba(0,0,0,0)');

    octx.globalCompositeOperation = 'destination-in';
    octx.fillStyle = hGrad;
    octx.fillRect(0, 0, ow, oh);

    // Optional soft vertical feather for collared shirts/coats/vests so front collar/buttons remain untouched
    if (maxYRatio < 0.99) {
      const byEnd = pad + h * maxYRatio;
      const vFeather = Math.max(3, h * 0.08);
      const vGrad = octx.createLinearGradient(0, byEnd - vFeather, 0, byEnd);
      vGrad.addColorStop(0, 'rgba(0,0,0,1)');
      vGrad.addColorStop(1, 'rgba(0,0,0,0)');
      octx.globalCompositeOperation = 'destination-in';
      octx.fillStyle = vGrad;
      octx.fillRect(0, 0, ow, oh);
    }

    // Stamp onto destination with realistic contact drop-shadow cast onto the back straps / back cord / back collar!
    ctx.save();
    ctx.shadowColor = 'rgba(18, 14, 10, 0.38)';
    ctx.shadowBlur = Math.max(2.5, h * 0.045);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1.5, h * 0.025);
    ctx.drawImage(off, x - pad, y - pad, ow, oh);
    ctx.restore();
  }
}

/**
 * Create a standalone HiDPI canvas element for either the 'back' or 'front' 3D hanger layer.
 */
export function createHangerLayerCanvas(style, w, h, layer, overlaySpec, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
  const cv = document.createElement('canvas');
  cv.className = layer === 'front' ? 'sp hg hg-visible hg-front' : 'sp hg hg-visible';
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.cssText = `width:${w}px;height:${h}px;margin:0`;
  cv.w = w;
  cv.h = h;

  const paintLayer = (toteImg) => {
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawHangerLayer(ctx, style, toteImg, 0, 0, w, h, layer, overlaySpec);
  };

  if (style === 'brass' || style === 'hook') {
    paintLayer(null);
  } else {
    loadHangerSheet().then((img) => {
      if (img) paintLayer(img);
    });
  }

  return cv;
}

/**
 * Create paired 3D hanger DOM elements (`backNode` behind garment + optional `frontNode` interlocking in front).
 */
export function createHangerNodes(style, lay, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
  const backNode = lay.hasBackLayer
    ? createHangerLayerCanvas(style, lay.hgW, lay.hgH, 'back', lay.frontOverlay, dpr)
    : null;
  const frontNode = lay.frontOverlay
    ? createHangerLayerCanvas(style, lay.hgW, lay.hgH, 'front', lay.frontOverlay, dpr)
    : null;
  if (backNode) backNode.style.left = lay.hgLeft + 'px';
  if (frontNode) frontNode.style.left = lay.hgLeft + 'px';
  return { backNode, frontNode };
}

/** Small 15px SVG icon preview for Admin hanger picker buttons. */
export function hangerMiniIcon(style) {
  if (style === 'auto') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a2 2 0 1 1 2 2c0 1.2-2 1.5-2 3"/><path d="M3 18.5a1.5 1.5 0 0 0 1.5 1.5h15a1.5 1.5 0 0 0 .9-2.7L12 10 3.6 17.3A1.5 1.5 0 0 0 3 18.5Z"/></svg>`;
  }
  if (style === 'wood') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a2 2 0 1 1 2 2c0 1.2-2 1.5-2 3"/><path d="M2.5 18.5 12 11l9.5 7.5"/><path d="M4 18.5h16"/></svg>`;
  }
  if (style === 'clip') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a2 2 0 1 1 2 2c0 1.2-2 1.5-2 3v3"/><path d="M4 12h16"/><rect x="6" y="12" width="3" height="6" rx="1"/><rect x="15" y="12" width="3" height="6" rx="1"/></svg>`;
  }
  if (style === 'hook') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a2.5 2.5 0 1 1 2.5 2.5C14.5 8 12 8.5 12 10.5V16a2.5 2.5 0 0 0 5 0"/></svg>`;
  }
  if (style === 'brass') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a2 2 0 1 1 2 2c0 1.1-2 1.5-2 3"/><path d="M3 18c3-4.5 6-7 9-8 3 1 6 3.5 9 8"/></svg>`;
  }
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>`;
}
