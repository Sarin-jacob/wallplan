import { s } from '../lib/dom.js';
import { imgUrl } from '../lib/api.js';
import { placedSize } from '../lib/hanging.js';
import { CONFIG } from '../config.js';

/** SVG for one placed frame (in wall cm). The returned group is positioned at pl.x, pl.y. */
export function frameNode(project, f, pl, { shadow = true } = {}) {
  const { w, h } = placedSize(f, pl);
  const inner = pl.rot ? s('g', { transform: `translate(${w} 0) rotate(90)` }) : s('g');
  if (f.image) {
    inner.append(s('image', { href: imgUrl(project.id, f.image), width: f.w, height: f.h, preserveAspectRatio: 'none' }));
  } else {
    const t = Math.max(0.8, Math.min(f.w, f.h) * 0.07);
    inner.append(
      s('rect', { width: f.w, height: f.h, fill: f.color || 'var(--at-ink)' }),
      s('rect', { x: t, y: t, width: f.w - 2 * t, height: f.h - 2 * t, fill: CONFIG.paint.mat }),
      s('text', { x: f.w / 2, y: f.h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': Math.min(f.w, f.h) * 0.12, fill: CONFIG.paint.label, 'font-family': 'var(--at-font-display)', transform: pl.rot ? `rotate(-90 ${f.w / 2} ${f.h / 2})` : null }, f.name || ''));
  }
  return s('g', { transform: `translate(${pl.x} ${pl.y})`, filter: shadow ? 'url(#wp-shadow)' : null }, inner);
}

/** A small standalone SVG of a whole layout, for thumbnails. */
export function layoutThumb(project, layout, { W, H }) {
  const g = s('g');
  for (const pl of layout.placements) {
    const f = project.frames.find((x) => x.id === pl.fid);
    if (f) g.append(frameNode(project, f, pl, { shadow: false }));
  }
  const bg = project.wall?.image
    ? s('image', { href: imgUrl(project.id, project.wall.image), width: W, height: H, preserveAspectRatio: 'none' })
    : s('rect', { width: W, height: H, fill: CONFIG.paint.wall });
  return s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'block h-auto w-full', role: 'img', 'aria-label': layout.name }, bg, g);
}
