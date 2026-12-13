// Draw a layout onto a canvas (PNG export). SVG-as-image cannot load the photos,
// so this composites them directly.
import { imgUrl } from './api.js';
import { placedSize } from './hanging.js';
import { CONFIG } from '../config.js';

const cache = new Map();
function load(url) {
  if (!cache.has(url)) {
    cache.set(url, new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('image failed to load'));
      i.src = url;
    }));
  }
  return cache.get(url);
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--at-${name}`).trim() || '#888';

export async function renderLayout(project, layout, { pxPerCm = 4, maxPx = 4000 } = {}) {
  const wall = project.wall || { widthCm: CONFIG.blankWall.widthCm, heightCm: CONFIG.blankWall.heightCm };
  const k = Math.min(pxPerCm, maxPx / Math.max(wall.widthCm, wall.heightCm));
  const c = document.createElement('canvas');
  c.width = Math.round(wall.widthCm * k);
  c.height = Math.round(wall.heightCm * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = CONFIG.paint.wall;
  ctx.fillRect(0, 0, c.width, c.height);
  if (wall.image) ctx.drawImage(await load(imgUrl(project.id, wall.image)), 0, 0, c.width, c.height);

  for (const pl of layout.placements) {
    const f = project.frames.find((x) => x.id === pl.fid);
    if (!f) continue;
    const { w, h } = placedSize(f, pl);
    const x = pl.x * k, y = pl.y * k, W = w * k, H = h * k;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 1.8 * k;
    ctx.shadowOffsetX = 0.5 * k;
    ctx.shadowOffsetY = 1.1 * k;
    ctx.translate(x, y);
    if (pl.rot) { ctx.translate(W, 0); ctx.rotate(Math.PI / 2); }
    const fw = f.w * k, fh = f.h * k;
    if (f.image) {
      ctx.drawImage(await load(imgUrl(project.id, f.image)), 0, 0, fw, fh);
    } else {
      const t = Math.max(2, Math.min(fw, fh) * 0.07);
      ctx.fillStyle = f.color || css('ink');
      ctx.fillRect(0, 0, fw, fh);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = CONFIG.paint.mat;
      ctx.fillRect(t, t, fw - 2 * t, fh - 2 * t);
    }
    ctx.restore();
  }
  return c;
}

export async function downloadPng(project, layout) {
  const c = await renderLayout(project, layout);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(project.name || 'wall').replace(/[^\w-]+/g, '-')}-${(layout.name || 'layout').replace(/[^\w-]+/g, '-')}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
