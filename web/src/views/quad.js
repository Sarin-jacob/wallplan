// Corner picker: four draggable corners over a photo, with a magnifier.
// Dragging moves the nearest corner by the finger's movement (not to the
// finger), so a fingertip never hides the corner it is placing.
import { h, s } from '../lib/dom.js';

export function defaultQuad(w, h, inset = 0.15) {
  const x1 = w * inset, x2 = w * (1 - inset), y1 = h * inset, y2 = h * (1 - inset);
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
}

export function quadPicker(canvas, quad, { onChange, label = 'corner', color = 'var(--at-accent)' } = {}) {
  const W = canvas.width, H = canvas.height;
  let q = quad.map((p) => [...p]);
  const img = h('img block h-auto w-full select-none', { src: canvas.toDataURL('image/jpeg', 0.9), alt: '', draggable: 'false' });
  const poly = s('polygon', { fill: 'none', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
  const shade = s('path', { fill: '#0006', 'fill-rule': 'evenodd' });
  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  const handles = q.map((_, i) => s('g', { tabindex: 0, role: 'slider', 'aria-label': `${names[i]} ${label}` },
    s('circle', { r: 1, fill: 'transparent', stroke: '#fff', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }),
    s('circle', { r: 1, fill: 'transparent', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }),
    s('text', { 'font-size': 1, fill: '#fff', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-family': 'var(--at-font-mono)', style: 'paint-order:stroke;stroke:#000;stroke-width:3px' }, String(i + 1))));
  const svg = s('svg absolute inset-0 h-full w-full', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', style: 'touch-action:none;cursor:crosshair' }, shade, poly, ...handles);
  const loupe = h('canvas loupe', { width: 132, height: 132, style: { width: '132px', height: '132px', display: 'none', top: '8px', left: '8px' } });
  const el = h('div relative mx-auto overflow-hidden rounded-md bg-black', { style: { width: `min(100%, calc(62dvh * ${W / H}))` } }, img, svg, loupe);

  let scale = 1; // source px per display px
  const ro = new ResizeObserver(() => { scale = W / Math.max(1, el.clientWidth); draw(); });
  ro.observe(el);

  function draw() {
    poly.setAttribute('points', q.map((p) => p.join(',')).join(' '));
    shade.setAttribute('d', `M0 0H${W}V${H}H0Z M${q.map((p) => p.join(' ')).join('L')}Z`);
    handles.forEach((g, i) => {
      const [x, y] = q[i];
      const [c1, c2, t] = g.children;
      for (const c of [c1, c2]) { c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 13 * scale); }
      t.setAttribute('x', x); t.setAttribute('y', y); t.setAttribute('font-size', 11 * scale);
    });
  }

  function showLoupe(i) {
    const [x, y] = q[i];
    const ctx = loupe.getContext('2d');
    const zoom = 3, size = 132;
    const span = (size / zoom) * scale;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(canvas, x - span / 2, y - span / 2, span, span, 0, 0, size, size);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(size / 2, size / 2 - 16); ctx.lineTo(size / 2, size / 2 + 16); ctx.moveTo(size / 2 - 16, size / 2); ctx.lineTo(size / 2 + 16, size / 2); ctx.stroke();
    ctx.strokeStyle = '#d9a45a'; ctx.lineWidth = 1.2; ctx.stroke();
    loupe.style.display = 'block';
    const leftHalf = x < W / 2;
    loupe.style.left = leftHalf ? '' : '8px';
    loupe.style.right = leftHalf ? '8px' : '';
  }

  const toImg = (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, p.y];
  };
  const clamp = ([x, y]) => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];

  let drag = null;
  svg.addEventListener('pointerdown', (e) => {
    const p = toImg(e);
    let best = 0;
    q.forEach((c, i) => { if (Math.hypot(c[0] - p[0], c[1] - p[1]) < Math.hypot(q[best][0] - p[0], q[best][1] - p[1])) best = i; });
    // Tapping right on a corner grabs it; tapping elsewhere also grabs the nearest one (relative drag).
    drag = { i: best, start: p, orig: [...q[best]], id: e.pointerId };
    svg.setPointerCapture(e.pointerId);
    showLoupe(best);
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = toImg(e);
    q[drag.i] = clamp([drag.orig[0] + p[0] - drag.start[0], drag.orig[1] + p[1] - drag.start[1]]);
    draw();
    showLoupe(drag.i);
  });
  const end = () => { if (!drag) return; drag = null; loupe.style.display = 'none'; onChange?.(q); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  handles.forEach((g, i) => g.addEventListener('keydown', (e) => {
    const d = (e.shiftKey ? 10 : 1) * scale;
    const m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (!m) return;
    e.preventDefault();
    q[i] = clamp([q[i][0] + m[0], q[i][1] + m[1]]);
    draw();
    onChange?.(q);
  }));

  draw();
  return { el, get quad() { return q.map((p) => [...p]); }, destroy: () => ro.disconnect() };
}
