import { h, s, btn, icon, fill } from '../lib/dom.js';
import { guideRows, fmt, HANGERS } from '../lib/hanging.js';
import { frameNode } from './frameSvg.js';
import { wallSize } from './stage.js';
import { imgUrl } from '../lib/api.js';
import { CONFIG } from '../config.js';

export async function guideView(root, project, lid) {
  const layout = project.layouts.find((l) => l.id === lid) || project.layouts[0];
  if (!layout) { root.append(h('p', 'No layout yet.')); return; }
  const { W, H, floor } = wallSize(project);
  const wall = { widthCm: W, heightCm: H, floorOffsetCm: floor };
  const rows = guideRows(project.frames, layout.placements, wall);
  let photo = true;

  const drawing = h('div');
  function paintDrawing() {
    const svg = s('svg', { viewBox: `-14 -6 ${W + 20} ${H + floor + 16}`, class: 'block h-auto w-full', role: 'img', 'aria-label': `${layout.name}, numbered in hanging order` });
    svg.append(s('defs', s('filter', { id: 'wp-shadow' }, s('feDropShadow', { dx: 0.4, dy: 0.8, stdDeviation: 0.6, 'flood-opacity': 0.3 }))));
    svg.append(photo && project.wall?.image
      ? s('image', { href: imgUrl(project.id, project.wall.image), width: W, height: H, preserveAspectRatio: 'none', opacity: 0.55 })
      : s('rect', { width: W, height: H, fill: '#fff', stroke: '#999', 'stroke-width': 0.3 }));
    if (floor > 0) svg.append(s('rect', { y: H, width: W, height: floor, fill: '#eee' }));
    svg.append(s('line', { x1: -2, x2: W + 2, y1: H + floor, y2: H + floor, stroke: '#333', 'stroke-width': 0.6 }));
    // Height scale on the left, every 10 cm from the floor.
    for (let v = 0; v <= H + floor; v += 10) {
      const y = H + floor - v;
      svg.append(s('line', { x1: -3, x2: v % 50 ? -1.5 : -0.5, y1: y, y2: y, stroke: '#666', 'stroke-width': 0.25 }));
      if (v % 50 === 0) svg.append(s('text', { x: -4, y, 'font-size': 3, 'text-anchor': 'end', 'dominant-baseline': 'central', fill: '#444', 'font-family': 'var(--at-font-mono)' }, v));
    }
    for (const r of rows) {
      svg.append(photo ? frameNode(project, r.frame, r.placement) : s('rect', { x: r.left, y: r.placement.y, width: r.size.w, height: r.size.h, fill: '#f6f3ee', stroke: '#333', 'stroke-width': 0.4 }));
      const cx = r.left + r.size.w / 2, cy = r.placement.y + r.size.h / 2, rad = Math.max(3, Math.min(r.size.w, r.size.h) * 0.14);
      svg.append(s('circle', { cx, cy, r: rad, fill: 'var(--at-accent)', stroke: '#fff', 'stroke-width': 0.5 }),
        s('text', { x: cx, y: cy, 'font-size': rad * 1.1, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#1f1708', 'font-weight': 700, 'font-family': 'var(--at-font-body)' }, r.n));
      for (const n of r.nails) svg.append(s('circle', { cx: n.x, cy: n.y, r: 0.9, fill: '#a3412f', stroke: '#fff', 'stroke-width': 0.3 }));
    }
    fill(drawing, svg);
  }
  paintDrawing();

  const nailText = (r) => (r.nails.length
    ? r.nails.map((n) => h('div whitespace-nowrap', `${fmt(n.fromLeft)} from left, ${fmt(n.fromFloor)} up`))
    : h('span text-text-muted', r.note));

  root.append(
    h('div no-print mb-4 flex flex-wrap items-center gap-2',
      h('a btn btn-ghost', { href: `#/p/${project.id}/plan/${layout.id}` }, h('span', { html: icon('back') }), 'Back to plan'),
      h('label ml-auto flex items-center gap-2 text-sm', h('input', { type: 'checkbox', checked: photo, onchange: (e) => { photo = e.target.checked; paintDrawing(); } }), 'Show photos'),
      btn('Print', 'print', { onclick: () => print() }, 'btn-primary')),
    // Always light: it is a sheet of paper, and it prints that way.
    h('article print-page card p-5 sm:p-8', { 'data-theme': 'light', style: { background: 'var(--at-surface)', color: 'var(--at-text)' } },
      h('header mb-4 flex flex-wrap items-baseline gap-x-4',
        h('h1 text-4xl', `${project.name}: ${layout.name}`),
        h('span measure text-sm text-text-muted', `Wall ${fmt(W)} × ${fmt(H)} cm · ${rows.length} frames · eye level ${CONFIG.eyeLevelCm} cm`)),
      drawing,
      h('div my-4 grid gap-1 text-sm text-text-muted sm:grid-cols-2',
        h('p', 'Measure across from the left edge of the wall area and up from the floor. Mark each nail with a pencil cross, check it with a level, then hang in the numbered order.'),
        h('p', 'Red dots are nails. Frames without hanger info show their edges only: hold the frame there and mark the hook.')),
      h('div overflow-x-auto', h('table w-full text-sm',
        h('thead', h('tr border-b border-border-strong text-left',
          ['#', 'Frame', 'Size', 'Left edge', 'Top above floor', 'Hanger', 'Nails'].map((t) => h('th px-2 py-1 font-semibold', t)))),
        h('tbody', rows.map((r) => h('tr border-b border-border align-top',
          h('td px-2 py-1 font-bold', r.n),
          h('td px-2 py-1', r.frame.name),
          h('td measure px-2 py-1', `${fmt(r.size.w)} × ${fmt(r.size.h)}`),
          h('td measure px-2 py-1', fmt(r.left)),
          h('td measure px-2 py-1', fmt(r.topFromFloor)),
          h('td px-2 py-1', r.placement.rot ? 'Turned' : HANGERS[r.frame.hanger?.type || 'none']),
          h('td measure px-2 py-1', nailText(r))))))),
      h('p mt-3 text-xs text-text-muted', 'All sizes in cm. Wallplan uses the sizes you typed: check one or two frames with a tape before drilling.')),
  );
}
