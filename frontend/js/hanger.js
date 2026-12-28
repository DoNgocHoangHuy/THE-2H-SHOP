/** Shared studio hanger renderer & layout math for Storefront Rail, Catalogue & Admin previews. */

export const HANGER_SHEET_URL = '/assets/tote/to.webp?v=2';
export const HANGER_BOXES = {
  wood: ['to', 1092, 128, 1976, 660], // Real wooden coat/shirt hanger (884x532)
  clip: ['to', 1124, 820, 1944, 1240], // Real wooden trouser/shorts clip hanger (820x420)
};

export const HANGER_OPTIONS = ['auto', 'wood', 'clip', 'brass', 'none'];

const CLIP_CATEGORIES = new Set(['trousers', 'shorts', 'quần dài', 'quần đùi']);

export function isClipCategory(category) {
  return CLIP_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

/**
 * Resolve which overlay hanger to render for a garment:
 * - 'auto': automatically attaches 'clip' (Trousers/Shorts) or 'wood' (tops/all else) to custom uploads;
 *           leaves built-in studio cutouts (which already have baked hangers) untouched.
 * - 'wood' | 'clip' | 'brass': always uses that selected hanger style.
 * - 'none': never adds an overlay hanger.
 */
export function resolveHangerStyle({ hangerStyle = 'auto', category = '', isCustom = false }) {
  const mode = String(hangerStyle || 'auto').toLowerCase();
  if (mode === 'none') return null;
  if (mode === 'wood' || mode === 'clip' || mode === 'brass') return mode;
  // Default 'auto': auto-hang every custom uploaded garment by category
  if (isCustom) {
    return isClipCategory(category) ? 'clip' : 'wood';
  }
  return null;
}

/**
 * Compute natural hanger + garment proportions for a custom uploaded image (which has no baked hanger).
 */
export function computeCustomHangLayout(style, totalH, imgAspect) {
  const aspect = Math.max(0.32, Math.min(2.2, Number(imgAspect) || 0.74));
  const isClip = style === 'clip';
  const hgAspect = isClip ? 820 / 420 : style === 'brass' ? 1.78 : 884 / 532;

  // Estimate garment width first to proportion the hanger smoothly to shoulder/waistband width
  const estHeadroom = totalH * (isClip ? 0.145 : 0.125);
  const estGarmentH = Math.max(24, totalH - estHeadroom);
  const estGarmentW = estGarmentH * aspect;

  const targetHgW = isClip
    ? Math.max(totalH * 0.24, Math.min(estGarmentW * 0.88, totalH * 0.62))
    : Math.max(totalH * 0.28, Math.min(estGarmentW * 0.72, totalH * 0.68));
  const hgH = targetHgW / hgAspect;
  const hgW = targetHgW;

  // Overlap: clip jaws grip the top edge of waistband; coat/brass arms tuck behind collar/shoulders
  const headroom = isClip ? hgH * 0.72 : hgH * 0.48;
  const garmentH = Math.max(24, totalH - headroom);
  const garmentW = garmentH * aspect;
  const slotW = Math.max(garmentW, hgW);

  return {
    slotW,
    totalH,
    garmentW,
    garmentH,
    garmentTop: headroom,
    hgW,
    hgH,
    inFront: isClip,
  };
}

/**
 * Paint a refined brushed-brass minimalist hanger onto a 2D canvas context inside (x, y, w, h).
 */
export function drawBrassHanger(ctx, x, y, w, h) {
  ctx.save();
  ctx.translate(x, y);

  const cx = w * 0.5;
  const wire = Math.max(1.8, Math.min(4.2, w * 0.022));

  // Soft studio shadow behind the wire
  ctx.shadowColor = 'rgba(28, 22, 16, 0.26)';
  ctx.shadowBlur = Math.max(3, w * 0.03);
  ctx.shadowOffsetX = Math.max(1, w * 0.008);
  ctx.shadowOffsetY = Math.max(2, h * 0.03);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#8d6e39');
  grad.addColorStop(0.28, '#d9bc7a');
  grad.addColorStop(0.52, '#f0dc9e');
  grad.addColorStop(0.78, '#b59252');
  grad.addColorStop(1, '#7a5d2d');

  ctx.strokeStyle = grad;
  ctx.lineWidth = wire;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Curved hook resting on steel rail bar
  const hookR = h * 0.145;
  const hookTopY = wire * 0.8 + hookR;
  ctx.beginPath();
  ctx.arc(cx, hookTopY, hookR, Math.PI * 1.12, Math.PI * 2.52, false);
  ctx.lineTo(cx, h * 0.44);
  ctx.stroke();

  // Subtle brass collar joint
  ctx.beginPath();
  ctx.arc(cx, h * 0.43, wire * 0.9, 0, Math.PI * 2);
  ctx.fillStyle = '#c8a662';
  ctx.fill();

  // Gently arched shoulder arms + bottom crossbar
  const shoulderY = h * 0.86;
  const edgePad = w * 0.055;
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.44);
  ctx.quadraticCurveTo(cx - w * 0.22, h * 0.56, edgePad + wire, shoulderY - h * 0.04);
  ctx.quadraticCurveTo(edgePad, shoulderY + h * 0.05, edgePad + w * 0.06, shoulderY + h * 0.06);
  ctx.lineTo(w - edgePad - w * 0.06, shoulderY + h * 0.06);
  ctx.quadraticCurveTo(w - edgePad, shoulderY + h * 0.05, w - edgePad - wire, shoulderY - h * 0.04);
  ctx.quadraticCurveTo(cx + w * 0.22, h * 0.56, cx, h * 0.44);
  ctx.stroke();

  // Subtle top specular highlight along upper shoulder wire
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.55)';
  ctx.lineWidth = Math.max(0.8, wire * 0.32);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.03, h * 0.45);
  ctx.quadraticCurveTo(cx - w * 0.22, h * 0.55, edgePad + wire * 1.4, shoulderY - h * 0.05);
  ctx.stroke();

  ctx.restore();
}

/**
 * Create a standalone HiDPI canvas element displaying the brushed-brass hanger.
 */
export function createBrassHangerCanvas(w, h, dpr = Math.min(window.devicePixelRatio || 1, 2)) {
  const cv = document.createElement('canvas');
  cv.className = 'sp hg';
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.cssText = `width:${w}px;height:${h}px;margin:0`;
  cv.w = w;
  cv.h = h;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  drawBrassHanger(ctx, 0, 0, w, h);
  return cv;
}

/**
 * Paint any hanger style ('wood' | 'clip' | 'brass') onto an arbitrary canvas context (used by Admin & Thumbnail previews).
 */
export function drawHangerOnCanvas(ctx, style, toteSheetImg, x, y, w, h) {
  if (!style) return;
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

/** Small 20px SVG icon preview for Admin hanger picker buttons. */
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
  if (style === 'brass') {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a2 2 0 1 1 2 2c0 1.1-2 1.5-2 3"/><path d="M3 17.5C3 18.3 3.7 19 4.5 19h15c.8 0 1.5-.7 1.5-1.5 0-.5-.2-.9-.6-1.2L12 10 3.6 16.3c-.4.3-.6.7-.6 1.2Z"/></svg>`;
  }
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>`;
}
