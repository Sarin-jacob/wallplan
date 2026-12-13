// A pannable, zoomable SVG of the wall in cm. Used by the wall and plan views.
// One finger or mouse on empty wall pans (unless a tool claims it), two fingers
// pinch-zoom, the wheel zooms around the cursor.
import { h, s } from '../lib/dom.js';
import { imgUrl } from '../lib/api.js';
import { CONFIG } from '../config.js';

export function wallSize(project) {
  const w = project.wall;
  return w ? { W: w.widthCm, H: w.heightCm, floor: w.floorOffsetCm || 0 } : { W: CONFIG.blankWall.widthCm, H: CONFIG.blankWall.heightCm, floor: 0 };
}

export function createStage(project, { onBackgroundDown, showEye = true } = {}) {
  const { W, H, floor } = wallSize(project);
  const pad = Math.max(W, H) * 0.06;
  let view = { x: -pad, y: -pad, w: W + 2 * pad, h: H + floor + 2 * pad };

  const defs = s('defs',
    s('filter', { id: 'wp-shadow', x: '-20%', y: '-20%', width: '140%', height: '150%' },
      s('feDropShadow', { dx: 0.5, dy: 1.1, stdDeviation: 0.9, 'flood-color': '#000', 'flood-opacity': 0.35 })),
    s('pattern', { id: 'wp-hatch', width: 4, height: 4, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      s('rect', { width: 4, height: 4, fill: 'var(--at-danger)', 'fill-opacity': 0.12 }),
      s('line', { x1: 0, y1: 0, x2: 0, y2: 4, stroke: 'var(--at-danger)', 'stroke-width': 1.2, 'stroke-opacity': 0.6 })));
  const wallImg = project.wall?.image
    ? s('image', { href: imgUrl(project.id, project.wall.image), x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'none' })
    : s('rect', { x: 0, y: 0, width: W, height: H, fill: CONFIG.paint.wall });
  const floorLine = floor > 0
    ? s('g', s('rect', { x: 0, y: H, width: W, height: floor, fill: 'var(--at-surface-2)' }),
      s('text', { x: W / 2, y: H + floor / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': Math.min(8, floor * 0.4), fill: 'var(--at-text-muted)', 'font-family': 'var(--at-font-mono)' }, `${Math.round(floor)} cm below the photo`))
    : null;
  const eyeY = H + floor - CONFIG.eyeLevelCm;
  const eye = showEye ? s('g', { 'pointer-events': 'none' },
    s('line', { x1: 0, x2: W, y1: eyeY, y2: eyeY, stroke: CONFIG.paint.guide, 'stroke-width': 0.35, 'stroke-dasharray': '2 2', opacity: 0.8 }),
    s('text', { x: 2, y: eyeY - 1.5, 'font-size': 3.6, fill: CONFIG.paint.guide, 'font-family': 'var(--at-font-mono)', style: 'paint-order:stroke;stroke:var(--at-surface);stroke-width:1px' }, `eye level ${CONFIG.eyeLevelCm}`)) : null;
  const edge = s('rect', { x: 0, y: 0, width: W, height: H + floor, fill: 'none', stroke: 'var(--at-border-strong)', 'stroke-width': 0.4, 'vector-effect': 'non-scaling-stroke' });

  const below = s('g');
  const content = s('g');
  const overlay = s('g');
  const svg = s('svg', { role: 'img', 'aria-label': 'Wall', preserveAspectRatio: 'xMidYMid meet' }, defs, wallImg, floorLine, below, eye, edge, content, overlay);
  const el = h('div stage relative h-full w-full overflow-hidden', svg);

  function apply() { svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`); }
  apply();

  const toCm = (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };
  const pxPerCm = () => svg.getScreenCTM()?.a || 1;

  function zoomAt(k, cx, cy) {
    const nw = Math.min(Math.max(view.w / k, 10), Math.max(W, H) * 6);
    const kk = view.w / nw;
    view = { x: cx - (cx - view.x) / kk, y: cy - (cy - view.y) / kk, w: nw, h: view.h / kk };
    apply();
  }
  function fit(rect) {
    const r = rect || { x: 0, y: 0, w: W, h: H + floor };
    const p = Math.max(r.w, r.h) * 0.06;
    view = { x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p };
    apply();
  }

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = toCm(e);
    zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
  }, { passive: false });

  // Pointers: pan / pinch on the background.
  const pts = new Map();
  let pan = null, pinch = null;
  svg.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      pan = null;
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), view: { ...view }, mid: toCm({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) };
      stage.cancelGesture?.();
      return;
    }
    if (e.target.closest?.('[data-hit]')) return; // frames and handles do their own thing
    if (onBackgroundDown?.(e, toCm(e))) return;
    if (e.button !== 0 && e.pointerType === 'mouse' && e.button !== 1) return;
    pan = { x: e.clientX, y: e.clientY, view: { ...view }, k: 1 / pxPerCm() };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      view = { ...pinch.view };
      zoomAt(d / pinch.d, pinch.mid.x, pinch.mid.y);
      return;
    }
    if (pan) {
      view = { ...pan.view, x: pan.view.x - (e.clientX - pan.x) * pan.k, y: pan.view.y - (e.clientY - pan.y) * pan.k };
      apply();
    }
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) pan = null; };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);

  const stage = { el, svg, below, content, overlay, W, H, floor, toCm, pxPerCm, fit, zoom: (k) => zoomAt(k, view.x + view.w / 2, view.y + view.h / 2), get view() { return view; } };
  requestAnimationFrame(() => fit());
  return stage;
}
