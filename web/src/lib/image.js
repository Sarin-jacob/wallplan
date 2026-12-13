// Photo handling in the browser: load (EXIF-rotated), shrink, straighten, encode.
import { CONFIG } from '../config.js';
import { homography, warpImageData, apply, weight } from './homography.js';

/** Load a File/Blob/URL into a canvas no larger than maxPx on its long side. */
export async function loadCanvas(src, maxPx = CONFIG.photoMaxPx) {
  let bmp;
  if (typeof src === 'string') {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    await img.decode();
    bmp = img;
  } else {
    bmp = await createImageBitmap(src, { imageOrientation: 'from-image' });
  }
  const w0 = bmp.naturalWidth || bmp.width, h0 = bmp.naturalHeight || bmp.height;
  const k = Math.min(1, maxPx / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k);
  c.height = Math.round(h0 * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

export function toBlob(canvas, type = 'image/jpeg', quality = CONFIG.jpegQuality) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode image'))), type, quality));
}

function canvasFromImageData(id) {
  const c = document.createElement('canvas');
  c.width = id.width;
  c.height = id.height;
  c.getContext('2d').putImageData(new ImageData(id.data, id.width, id.height), 0, 0);
  return c;
}

/** Output pixel size for a real size (cm) so the long side is maxPx. */
export function outSize(wCm, hCm, maxPx) {
  const k = maxPx / Math.max(wCm, hCm);
  return { w: Math.max(1, Math.round(wCm * k)), h: Math.max(1, Math.round(hCm * k)), pxPerCm: k };
}

/** Straighten the quad (TL, TR, BR, BL in source px) into a w x h canvas. */
export function straighten(srcCanvas, quad, w, h) {
  const src = srcCanvas.getContext('2d').getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const H = homography([[0, 0], [w, 0], [w, h], [0, h]], quad);
  return canvasFromImageData(warpImageData(src, H, w, h));
}

/**
 * Reference calibration: the quad is an object of known size (cm) on the wall.
 * Returns the whole photo mapped onto the wall plane, with pxPerCm, so the user
 * can then crop the wall area. Parts of the photo far from the object are cut
 * off where the perspective would blow them up.
 */
export function planeFromReference(srcCanvas, quad, refW, refH, maxPx = CONFIG.wallImageMaxPx) {
  const toCm = homography(quad, [[0, 0], [refW, 0], [refW, refH], [0, refH]]);
  const corners = [[0, 0], [srcCanvas.width, 0], [srcCanvas.width, srcCanvas.height], [0, srcCanvas.height]];
  const limit = 12 * Math.max(refW, refH);
  const pts = corners.filter((p) => weight(toCm, p) > 0).map((p) => apply(toCm, p))
    .map(([x, y]) => [Math.max(-limit, Math.min(refW + limit, x)), Math.max(-limit, Math.min(refH + limit, y))]);
  // Part of the photo is beyond the wall's horizon: keep a generous box around the reference instead.
  if (pts.length < 4) pts.push([-limit / 2, -limit / 2], [refW + limit / 2, refH + limit / 2]);
  const x1 = Math.min(...pts.map((p) => p[0])), x2 = Math.max(...pts.map((p) => p[0]));
  const y1 = Math.min(...pts.map((p) => p[1])), y2 = Math.max(...pts.map((p) => p[1]));
  const { w, h, pxPerCm } = outSize(x2 - x1, y2 - y1, maxPx);
  // Output px -> cm -> source px.
  const outToCm = [1 / pxPerCm, 0, x1, 0, 1 / pxPerCm, y1, 0, 0, 1];
  const cmToSrc = homography([[0, 0], [refW, 0], [refW, refH], [0, refH]], quad);
  const H = mul(cmToSrc, outToCm);
  const src = srcCanvas.getContext('2d').getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  return { canvas: canvasFromImageData(warpImageData(src, H, w, h)), pxPerCm, originCm: [x1, y1], refRect: { x: -x1, y: -y1, w: refW, h: refH } };
}

function mul(A, B) {
  const r = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]);
  return r;
}

export function crop(canvas, x, y, w, h, maxPx) {
  const k = maxPx ? Math.min(1, maxPx / Math.max(w, h)) : 1;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e9e4da';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}
