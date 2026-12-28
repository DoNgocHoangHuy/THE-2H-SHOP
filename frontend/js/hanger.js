/** Smart silhouette-aware studio hanger renderer & layout engine for The 2H. */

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

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Analyze actual foreground pixels of an uploaded garment image:
 * - Tightly trims transparent or solid-studio margins while ignoring detached corner artifacts/watermarks
 * - Measures true top span, upper shoulder seam span (above flared sleeves), hollow center (neck loop / twin straps),
 *   horizontal top center offset, and neckline dip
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
    neckApexY: topKind === 'shoulders' ? 0.05 : 0.01,
    topCenterOffsetX: 0,
    hasHollowTop: topKind === 'neck_loop' || topKind === 'straps',
    topKind,
  };
}

export function analyzeLoadedImage(img, category = '') {
  const natW = img.naturalWidth || img.width || 760;
  const natH = img.naturalHeight || img.height || 1020;

  // Compact downscale (< 3ms per garment)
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

  // Detect transparent vs solid studio background from 4 corners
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

  // Extract main garment horizontal & vertical spans while discarding detached tiny corner sparkles/watermarks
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

  // Refine exact top/bottom/left/right inside the main body span (captures thin neck cords/straps cleanly)
  const isFg = (x, y) => x >= 0 && x < sw && y >= 0 && y < sh && fgMask[y * sw + x] === 1;

  // Scan slightly above minY in case a very thin horizontal neck cord had fewer pixels than minRun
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

  // Measure horizontal span & hollow-center structure at fraction t down the trimmed garment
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

  const bTop = measureRowBand(0.035);
  const bNeck = measureRowBand(0.08);
  const bUpper = measureRowBand(0.12);
  const bShoulder = measureRowBand(0.18);
  const bBody = measureRowBand(0.34);

  // Measure neckline center dip (highest foreground pixel near horizontal center of top region)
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
    // Distinguish twin-strap pinafore aprons (hollow right at top edge) from neck-cord loop aprons
    topKind = bTop.hollow && bTop.span >= 0.46 ? 'straps' : 'neck_loop';
  } else if (narrowNeckLoop) {
    topKind = 'neck_loop';
  } else if (isStrapCategory(category) || (bTop.hollow && bNeck.hollow && bTop.span >= 0.36 && bTop.span < 0.80)) {
    topKind = 'straps';
  }

  // Convert tight sample bounds back to full natural image pixels (tiny 2px anti-alias pad)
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
    neckApexY,
    topCenterOffsetX: clamp(bTop.center - 0.5, -0.16, 0.16),
    hasHollowTop,
    topKind,
  };
}

/**
 * Resolve which hanger style to attach:
 * - 'auto': automatically fits custom uploads to the most natural studio hanger for their silhouette & category:
 *     Trousers / Shorts (waist) -> 'clip' (beechwood + twin steel clips gripping the waistband)
 *     Aprons / halter neck-cord loops (neck_loop) -> 'hook' (cohesive brushed-steel studio S-hook cradling the cord)
 *     Coats / Shirts / Dungarees / Vests / Knitwear / Twin-strap aprons -> 'wood' (fitted strictly to shoulder/strap width)
 *   Built-in studio cutouts stay untouched on 'auto'.
 * - 'wood' | 'clip' | 'hook' | 'brass': uses that exact style with real silhouette proportions.
 * - 'none': no added hanger.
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
 * Compute physically accurate hanger + garment coordinates from real pixel silhouette measurements.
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
    // Cohesive Studio Brushed-Steel S-Hook: hooks cleanly over the steel rail bar and cradles the top cord/loop
    const hgH = Math.max(24, totalH * 0.165);
    const hgW = hgH * 0.44;
    // Lower J-hook cradle wraps cleanly around the top cord at y = 0.70..0.86 * hgH (inFront: true so the tip hooks over the cord!)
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
      inFront: true,
    };
  }

  if (style === 'clip') {
    // Studio Beechwood + Twin Steel Clip Hanger: clips sit at 14% & 86% of hgW -> sized to real waistband width!
    const hgAspect = 820 / 420;
    const estHeadroom = totalH * 0.13;
    const estGarmentW = Math.max(24, totalH - estHeadroom) * aspect;
    const realWaistW = estGarmentW * clamp(topSpan, 0.38, 1.0);
    const hgW = clamp(realWaistW * 1.12, totalH * 0.22, estGarmentW * 1.06);
    const hgH = hgW / hgAspect;
    // Top edge of waistband sits cleanly inside the twin steel clip jaws (jaws span 0.72..0.96 * hgH)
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
      inFront: true,
    };
  }

  // 'wood' (studio beechwood, aspect 1.662) or 'brass' (sculpted atelier brass, aspect 1.72)
  const hgAspect = style === 'brass' ? 1.72 : 884 / 532;
  const estHeadroom = totalH * (kind === 'neck_loop' ? 0.08 : kind === 'straps' ? 0.12 : 0.10);
  const estGarmentH = Math.max(24, totalH - estHeadroom);
  const estGarmentW = estGarmentH * aspect;

  let widthFactor;
  if (kind === 'neck_loop') {
    // Narrow neck-cord apron: compact arch tucked cleanly inside/behind the cord loop & knots (never poking wide!)
    widthFactor = clamp(Math.max(topSpan * 1.24, upperSpan * 0.90), 0.38, 0.54);
  } else if (kind === 'straps') {
    // Dungarees / twin-strap pinafore: arms extend comfortably under both straps so straps drape over the slope
    widthFactor = clamp(Math.max(topSpan * 1.38, shoulderSpan * 0.92), 0.56, 0.90);
  } else if (kind === 'waist') {
    // Trousers/shorts manually placed on a shoulder hanger
    widthFactor = clamp(topSpan * 0.96, 0.52, 0.86);
  } else {
    // Coats / Shirts / Knitwear / Vests: measured at upper shoulder seams (above flared sleeves!) so tips stay tucked inside
    widthFactor = clamp(upperSpan * 0.86, 0.48, 0.78);
  }

  const minHgW = kind === 'neck_loop' ? totalH * 0.21 : totalH * 0.24;
  const hgW = clamp(estGarmentW * widthFactor, minHgW, estGarmentW * 0.92);
  const hgH = hgW / hgAspect;

  // Vertical seating: compute exact physical contact point with the hanger's arch/shoulder slope!
  // In both to.webp wood & drawBrassHanger: steel hook = 0..0.45*hgH, wooden/brass crest = 0.45*hgH, tips = 0.90*hgH
  let overlapRatio;
  if (kind === 'neck_loop') {
    // Top braided cord rests directly on top of the neck arch crest (0.44 * hgH)
    overlapRatio = 0.44;
  } else if (kind === 'straps') {
    // Calculate where the twin straps sit along the sloping shoulder arms: u = strapSpan / hgW
    const u = clamp((topSpan * estGarmentW) / Math.max(1, hgW), 0.25, 0.85);
    const ySlope = 0.45 + 0.42 * u;
    overlapRatio = clamp(ySlope - 0.05, 0.46, 0.68);
  } else if (kind === 'waist') {
    overlapRatio = 0.74;
  } else {
    // Collared shirts/coats/knitwear/vests: hook & subtle neck arch peek above/inside collar, shoulders cover arms cleanly
    overlapRatio = clamp(0.47 + neckApexY * 0.45, 0.46, 0.56);
  }

  const garmentTop = Math.max(hgH * 0.40, hgH * overlapRatio);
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
    inFront: false,
  };
}

/**
 * Paint a cohesive Studio Brushed-Steel S-Hook with a turned beechwood collar bead
 * (matches the exact brushed-steel hooks & beechwood finish of all 32 studio hangers on the rail).
 */
export function drawNeckHook(ctx, x, y, w, h) {
  ctx.save();
  ctx.translate(x, y);

  const cx = w * 0.5;
  const wire = clamp(w * 0.082, 1.8, 4.0);

  // Subtle realistic studio drop shadow
  ctx.shadowColor = 'rgba(22, 24, 28, 0.28)';
  ctx.shadowBlur = Math.max(2.5, w * 0.08);
  ctx.shadowOffsetX = Math.max(0.8, w * 0.025);
  ctx.shadowOffsetY = Math.max(1.5, h * 0.022);

  // Brushed stainless steel metallic gradient matching to.webp hooks
  const steelGrad = ctx.createLinearGradient(cx - w * 0.35, 0, cx + w * 0.35, h);
  steelGrad.addColorStop(0, '#5a5f66');
  steelGrad.addColorStop(0.26, '#cfd4da');
  steelGrad.addColorStop(0.50, '#f3f5f7');
  steelGrad.addColorStop(0.76, '#878d96');
  steelGrad.addColorStop(1, '#4a4f56');

  ctx.strokeStyle = steelGrad;
  ctx.lineWidth = wire;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Upper steel rail hook (exact same orientation & curve as to.webp studio hangers)
  const topR = Math.min(w * 0.31, h * 0.16);
  const topCy = wire * 0.75 + topR;
  ctx.beginPath();
  ctx.arc(cx, topCy, topR, Math.PI * 1.08, Math.PI * 2.48, false);
  // Straight vertical brushed-steel shaft down to the lower cradle
  ctx.lineTo(cx, h * 0.64);
  ctx.stroke();

  // 2. Lower sculpted J-hook cradle wrapping cleanly around & supporting the top garment cord
  const lowR = Math.min(w * 0.24, h * 0.125);
  const lowCy = h * 0.77;
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.62);
  ctx.lineTo(cx, lowCy);
  // Curves smoothly down under the braided cord and curls gently up in front with a rounded end
  ctx.arc(cx + lowR * 0.72, lowCy, lowR * 0.78, Math.PI, Math.PI * 0.12, true);
  ctx.stroke();

  // Rounded steel finial tip at the end of the front cradle lip
  const tipX = cx + lowR * 0.72 + Math.cos(Math.PI * 0.12) * lowR * 0.78;
  const tipY = lowCy + Math.sin(Math.PI * 0.12) * lowR * 0.78;
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#d4d9df';
  ctx.beginPath();
  ctx.arc(tipX, tipY, wire * 0.62, 0, Math.PI * 2);
  ctx.fill();

  // 3. Tiny turned natural beechwood ferrule bead on the stem (ties into the beechwood studio rack)
  const beadW = wire * 2.2;
  const beadH = Math.max(wire * 2.4, h * 0.085);
  const beadY = h * 0.54;
  const woodGrad = ctx.createLinearGradient(cx - beadW / 2, beadY, cx + beadW / 2, beadY);
  woodGrad.addColorStop(0, '#9c7856');
  woodGrad.addColorStop(0.45, '#debda0');
  woodGrad.addColorStop(1, '#a9825d');
  ctx.fillStyle = woodGrad;
  ctx.beginPath();
  ctx.roundRect(cx - beadW / 2, beadY - beadH / 2, beadW, beadH, beadW * 0.45);
  ctx.fill();

  // Crisp bright metallic specular highlight on upper hook curve & cradle front
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = Math.max(0.7, wire * 0.28);
  ctx.beginPath();
  ctx.arc(cx, topCy, topR, Math.PI * 1.25, Math.PI * 2.05, false);
  ctx.stroke();

  ctx.restore();
}

/**
 * Paint a sleek brushed-brass atelier shoulder hanger (sculpted curved shoulders, NO floating horizontal crossbar).
 */
export function drawBrassHanger(ctx, x, y, w, h) {
  ctx.save();
  ctx.translate(x, y);

  const cx = w * 0.5;
  const wire = clamp(w * 0.025, 1.9, 4.2);

  ctx.shadowColor = 'rgba(28, 22, 16, 0.26)';
  ctx.shadowBlur = Math.max(2.5, w * 0.03);
  ctx.shadowOffsetX = Math.max(1, w * 0.008);
  ctx.shadowOffsetY = Math.max(2, h * 0.028);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#7a5d2c');
  grad.addColorStop(0.28, '#d9bb78');
  grad.addColorStop(0.52, '#f2dfa3');
  grad.addColorStop(0.78, '#b08c4b');
  grad.addColorStop(1, '#6c5023');

  ctx.strokeStyle = grad;
  ctx.lineWidth = wire;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Upper rail hook (matching to.webp orientation & rail seat)
  const hookR = h * 0.15;
  const hookTopY = wire * 0.75 + hookR;
  ctx.beginPath();
  ctx.arc(cx, hookTopY, hookR, Math.PI * 1.08, Math.PI * 2.48, false);
  ctx.lineTo(cx, h * 0.44);
  ctx.stroke();

  // Sculpted brass neck collar joint
  ctx.beginPath();
  ctx.arc(cx, h * 0.45, wire * 0.95, 0, Math.PI * 2);
  ctx.fillStyle = '#c8a662';
  ctx.fill();

  // Contoured atelier shoulder arms (arch crest at 0.45 * h, rounded tips at 0.88 * h — ZERO crossbar!)
  const shoulderY = h * 0.88;
  const edgePad = w * 0.055;
  ctx.lineWidth = wire * 1.35;
  ctx.beginPath();
  ctx.moveTo(edgePad, shoulderY);
  ctx.bezierCurveTo(
    w * 0.18, h * 0.76,
    cx - w * 0.18, h * 0.49,
    cx, h * 0.45
  );
  ctx.bezierCurveTo(
    cx + w * 0.18, h * 0.49,
    w * 0.82, h * 0.76,
    w - edgePad, shoulderY
  );
  ctx.stroke();

  // Rounded boutique brass shoulder finials
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#b48f4e';
  ctx.beginPath();
  ctx.arc(edgePad, shoulderY, wire * 0.78, 0, Math.PI * 2);
  ctx.arc(w - edgePad, shoulderY, wire * 0.78, 0, Math.PI * 2);
  ctx.fill();

  // Subtle top specular highlight along upper shoulder slope
  ctx.strokeStyle = 'rgba(255, 249, 226, 0.58)';
  ctx.lineWidth = Math.max(0.75, wire * 0.3);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.03, h * 0.455);
  ctx.quadraticCurveTo(cx - w * 0.24, h * 0.57, edgePad + wire * 1.5, shoulderY - h * 0.03);
  ctx.stroke();

  ctx.restore();
}

/**
 * Create a standalone HiDPI canvas element for vector-rendered studio hangers ('brass' or 'hook').
 */
export function createCustomHangerCanvas(style, w, h, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
  const cv = document.createElement('canvas');
  cv.className = 'sp hg';
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.cssText = `width:${w}px;height:${h}px;margin:0`;
  cv.w = w;
  cv.h = h;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  if (style === 'hook') drawNeckHook(ctx, 0, 0, w, h);
  else drawBrassHanger(ctx, 0, 0, w, h);
  return cv;
}

/**
 * Paint any hanger style ('wood' | 'clip' | 'hook' | 'brass') onto an arbitrary canvas context.
 */
export function drawHangerOnCanvas(ctx, style, toteSheetImg, x, y, w, h) {
  if (!style) return;
  if (style === 'hook') {
    drawNeckHook(ctx, x, y, w, h);
    return;
  }
  if (style === 'brass') {
    drawBrassHanger(ctx, x, y, w, h);
    return;
  }
  const box = HANGER_BOXES[style];
  if (!box || !toteSheetImg) return;
  const [, sx0, sy0, sx1, sy1] = box;
  const q = toteSheetImg.naturalWidth / 2048;
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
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
