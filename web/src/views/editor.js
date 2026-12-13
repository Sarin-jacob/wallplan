import { h, s, btn, icon, toast, confirmSheet, numInput, fill } from '../lib/dom.js';
import { changed, uid } from '../lib/api.js';
import { GENERATORS, generate, placeOnWall, tooClose, bbox } from '../lib/layouts.js';
import { placedSize, fmt } from '../lib/hanging.js';
import { downloadPng } from '../lib/render.js';
import { createStage, wallSize } from './stage.js';
import { frameNode } from './frameSvg.js';
import { frameThumb } from './frames.js';
import { CONFIG } from '../config.js';

const OPTION_UI = {
  gap: { label: 'Gap (cm)', type: 'num', def: CONFIG.gapCm },
  cols: { label: 'Columns', type: 'num', def: null, placeholder: 'auto', step: 1 },
  align: { label: 'Align', type: 'select', def: 'center', options: { center: 'Centres', top: 'Top edges', bottom: 'Bottom edges' } },
  uniform: { label: 'Equal cells', type: 'check', def: false },
  aspect: { label: 'Shape', type: 'select', def: '1.6', options: { 2.2: 'Long and low', 1.6: 'Landscape', 1: 'Square', 0.7: 'Tall' } },
  order: { label: 'Order', type: 'select', def: 'mixed', options: { mixed: 'Mixed', size: 'Largest first', given: 'As in the library' } },
  spin: { label: 'Turns', type: 'select', def: 'clockwise', options: { clockwise: 'Clockwise', counter: 'Anticlockwise' } },
  direction: { label: 'Climbs', type: 'select', def: 'up-right', options: { 'up-right': 'Up to the right', 'up-left': 'Up to the left' } },
};

export async function editorView(root, project, lid) {
  if (!project.layouts.length) {
    project.layouts.push({ id: uid('l'), name: 'Layout 1', placements: [], createdAt: new Date().toISOString() });
    changed();
  }
  let layout = project.layouts.find((l) => l.id === lid);
  if (!layout) {
    layout = project.layouts.find((l) => !l.asIs) || project.layouts[0];
    history.replaceState(null, '', `#/p/${project.id}/plan/${layout.id}`);
  }
  layout.gen ||= { kind: 'salon', opts: { gap: CONFIG.gapCm, seed: 1 } };

  const { W, H, floor } = wallSize(project);
  const eyeY = H + floor - CONFIG.eyeLevelCm;
  const frameOf = (id) => project.frames.find((f) => f.id === id);
  let selected = null, showMeasures = true, stage = null;
  const undo = [], redo = [];
  const snap = () => JSON.stringify(layout.placements);
  const remember = () => { undo.push(snap()); if (undo.length > 100) undo.shift(); redo.length = 0; paintToolbar(); };
  const restore = (from, to) => {
    if (!from.length) return;
    to.push(snap());
    layout.placements = JSON.parse(from.pop());
    changed(); paint(); paintSide(); paintToolbar();
  };

  const rectOf = (pl) => ({ ...placedSize(frameOf(pl.fid), pl), x: pl.x, y: pl.y, pl });
  const placed = () => layout.placements.filter((p) => frameOf(p.fid));
  const obstacles = () => (project.wall?.items || []).filter((i) => i.kind === 'obstacle');

  // ---------- layout ----------
  const hdr = document.querySelector('header');
  root.className = 'flex flex-col lg:flex-row';
  root.style.height = `calc(100dvh - ${hdr?.offsetHeight || 96}px)`;
  const toolbar = h('div no-print flex flex-wrap items-center gap-1 border-b border-border bg-surface px-2 py-1.5');
  const stageBox = h('div relative min-h-0 flex-1');
  const warn = h('div pointer-events-none absolute left-2 top-2 flex flex-col gap-1');
  const side = h('aside no-print flex max-h-[46dvh] flex-col gap-4 overflow-auto border-t border-border bg-surface p-3 lg:max-h-none lg:w-80 lg:border-l lg:border-t-0');
  root.append(h('div flex min-h-0 min-w-0 flex-1 flex-col', toolbar, h('div relative flex min-h-0 flex-1', stageBox, warn)), side);

  // ---------- stage ----------
  stage = createStage(project, { onBackgroundDown: () => { select(null); return false; } });
  stageBox.append(stage.el);
  const guides = s('g', { 'pointer-events': 'none' });
  stage.overlay.append(guides);
  // Obstacles and old nail holes from the wall view.
  for (const it of project.wall?.items || []) {
    if (it.kind === 'hole') stage.below.append(s('circle', { cx: it.x, cy: it.y, r: 1, fill: 'var(--at-danger)', stroke: 'var(--at-surface)', 'stroke-width': 0.3 }));
    else stage.below.append(s('rect', { x: it.x, y: it.y, width: it.w, height: it.h, fill: 'url(#wp-hatch)', stroke: 'var(--at-danger)', 'stroke-width': 0.3 }));
  }

  function problems() {
    const rs = placed().map(rectOf);
    const bad = new Set();
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) if (tooClose(rs[i], rs[j], 0)) { bad.add(rs[i].pl); bad.add(rs[j].pl); }
      if (obstacles().some((o) => tooClose(rs[i], o, 0))) bad.add(rs[i].pl);
    }
    const off = rs.filter((r) => r.x < -0.01 || r.y < -0.01 || r.x + r.w > W + 0.01 || r.y + r.h > H + 0.01).map((r) => r.pl);
    return { bad, off: new Set(off) };
  }

  function paint() {
    const hadFocus = stage.content.contains(document.activeElement);
    fill(stage.content);
    const { bad, off } = problems();
    for (const pl of placed()) {
      const f = frameOf(pl.fid);
      const { w, h: hh } = placedSize(f, pl);
      const on = pl === selected;
      const g = s('g frame', { 'data-hit': '', tabindex: 0, role: 'button', 'aria-label': `${f.name}, ${fmt(w)} by ${fmt(hh)} cm`, class: pl.locked ? 'is-locked' : '' }, frameNode(project, f, pl));
      if (bad.has(pl) || off.has(pl)) g.append(s('rect', { x: pl.x - 0.6, y: pl.y - 0.6, width: w + 1.2, height: hh + 1.2, fill: 'none', stroke: 'var(--at-danger)', 'stroke-width': 0.8, 'stroke-dasharray': '2 1' }));
      if (on) g.append(s('rect', { x: pl.x - 1, y: pl.y - 1, width: w + 2, height: hh + 2, fill: 'none', stroke: 'var(--at-accent)', 'stroke-width': 0.7, 'vector-effect': 'non-scaling-stroke' }));
      if (pl.locked) g.append(s('g', { transform: `translate(${pl.x + w - 5.5} ${pl.y + 1}) scale(0.2)` }, s('rect', { width: 24, height: 24, rx: 4, fill: 'var(--at-surface)' }), s('path', { d: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', fill: 'none', stroke: 'var(--at-text)', 'stroke-width': 2 })));
      g.addEventListener('pointerdown', (e) => frameDown(e, pl));
      g.addEventListener('keydown', (e) => frameKey(e, pl));
      if (on && hadFocus) queueMicrotask(() => g.focus({ preventScroll: true }));
      stage.content.append(g);
    }
    paintMeasures();
    fill(warn, 
      bad.size ? h('span chip', { style: { background: 'var(--at-danger-soft)', color: 'var(--at-danger)', borderColor: 'var(--at-danger)' } }, `${bad.size} overlapping`) : null,
      off.size ? h('span chip', { style: { background: 'var(--at-warning-soft)', color: 'var(--at-text)' } }, `${off.size} off the wall`) : null,
      !layout.placements.length && project.frames.length
        ? h('span card max-w-xs p-3 text-sm', 'Empty layout. Tap frames in the Frames list to put them up one by one and drag them where you like, or pick an arrangement.')
        : null);
  }

  // Distances from the selected frame to its nearest neighbour on each side.
  function paintMeasures(extra = []) {
    fill(guides, ...extra);
    if (!selected || !showMeasures) return;
    const r = rectOf(selected);
    const k = 1 / stage.pxPerCm();
    const fs = 11 * k;
    const others = placed().filter((p) => p !== selected).map(rectOf);
    const label = (x, y, t) => s('text', { x, y, 'font-size': fs, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: 'var(--at-accent-fg)', 'font-family': 'var(--at-font-mono)', style: `paint-order:stroke;stroke:var(--at-accent);stroke-width:${4 * k}px;stroke-linejoin:round` }, t);
    const line = (x1, y1, x2, y2) => s('line', { x1, y1, x2, y2, stroke: 'var(--at-accent)', 'stroke-width': 1.4 * k });
    const near = (dir) => {
      let best = null;
      for (const o of others) {
        const overlapY = o.y < r.y + r.h && r.y < o.y + o.h, overlapX = o.x < r.x + r.w && r.x < o.x + o.w;
        const d = dir === 'L' && overlapY ? r.x - (o.x + o.w) : dir === 'R' && overlapY ? o.x - (r.x + r.w) : dir === 'U' && overlapX ? r.y - (o.y + o.h) : dir === 'D' && overlapX ? o.y - (r.y + r.h) : null;
        if (d !== null && d >= -0.01 && (!best || d < best.d)) best = { d, o };
      }
      return best;
    };
    const cy = r.y + r.h / 2, cx = r.x + r.w / 2;
    const L = near('L'), R = near('R'), U = near('U'), D = near('D');
    if (L) { guides.append(line(r.x - L.d, cy, r.x, cy), label(r.x - L.d / 2, cy, fmt(L.d))); }
    if (R) { guides.append(line(r.x + r.w, cy, r.x + r.w + R.d, cy), label(r.x + r.w + R.d / 2, cy, fmt(R.d))); }
    if (U) { guides.append(line(cx, r.y - U.d, cx, r.y), label(cx, r.y - U.d / 2, fmt(U.d))); }
    // Below: to the next frame, or to the floor.
    if (D) guides.append(line(cx, r.y + r.h, cx, r.y + r.h + D.d), label(cx, r.y + r.h + D.d / 2, fmt(D.d)));
    else guides.append(line(cx, r.y + r.h, cx, H + floor), label(cx, Math.min(r.y + r.h + 6 * fs, (r.y + r.h + H + floor) / 2), `${fmt(H + floor - r.y - r.h)} to floor`));
  }

  // ---------- dragging and snapping ----------
  function snapTo(r, alt) {
    if (alt) return { dx: 0, dy: 0, marks: [] };
    const thr = CONFIG.snapPx / stage.pxPerCm();
    const gap = Number(layout.gen.opts.gap) || CONFIG.gapCm;
    const others = placed().filter((p) => p !== selected).map(rectOf);
    const xsT = [{ v: W / 2, src: 'c', kind: 'wall' }], ysT = [{ v: eyeY, src: 'c', kind: 'eye' }];
    for (const o of others) {
      xsT.push({ v: o.x, src: 'l', o }, { v: o.x + o.w, src: 'r', o }, { v: o.x + o.w / 2, src: 'c', o }, { v: o.x + o.w + gap, src: 'l', o, gap: true }, { v: o.x - gap, src: 'r', o, gap: true },
        { v: o.x + o.w, src: 'l2', o }, { v: o.x, src: 'r2', o });
      ysT.push({ v: o.y, src: 't', o }, { v: o.y + o.h, src: 'b', o }, { v: o.y + o.h / 2, src: 'c', o }, { v: o.y + o.h + gap, src: 't', o, gap: true }, { v: o.y - gap, src: 'b', o, gap: true },
        { v: o.y + o.h, src: 't2', o }, { v: o.y, src: 'b2', o });
    }
    const mine = { l: r.x, r: r.x + r.w, c: r.x + r.w / 2, l2: r.x, r2: r.x + r.w };
    const mineY = { t: r.y, b: r.y + r.h, c: r.y + r.h / 2, t2: r.y, b2: r.y + r.h };
    const best = (targets, m) => {
      let b = null;
      for (const t of targets) {
        const d = t.v - m[t.src];
        if (Math.abs(d) < thr && (!b || Math.abs(d) < Math.abs(b.d) - 1e-9 || (Math.abs(Math.abs(d) - Math.abs(b.d)) < 1e-9 && t.gap))) b = { ...t, d };
      }
      return b;
    };
    const bx = best(xsT, mine), by = best(ysT, mineY);
    const k = 1 / stage.pxPerCm();
    const marks = [];
    const stroke = { stroke: CONFIG.paint.guide, 'stroke-width': 1.2 * k, 'stroke-dasharray': `${4 * k} ${3 * k}` };
    if (bx) {
      const x = bx.v;
      if (bx.kind === 'wall') marks.push(s('line', { x1: x, x2: x, y1: 0, y2: H, ...stroke }));
      else if (bx.gap) {
        const yy = Math.max(r.y + (by?.d || 0), bx.o.y) + Math.min(r.h, bx.o.h) / 2;
        const x1 = bx.src === 'l' ? bx.o.x + bx.o.w : x, x2 = bx.src === 'l' ? x : bx.o.x;
        marks.push(s('line', { x1, x2, y1: yy, y2: yy, stroke: CONFIG.paint.guide, 'stroke-width': 2 * k }));
      } else {
        const y1 = Math.min(r.y, bx.o.y), y2 = Math.max(r.y + r.h, bx.o.y + bx.o.h);
        marks.push(s('line', { x1: x, x2: x, y1, y2, ...stroke }));
      }
    }
    if (by) {
      const y = by.v;
      if (by.kind === 'eye') marks.push(s('line', { x1: 0, x2: W, y1: y, y2: y, ...stroke }));
      else if (by.gap) {
        const xx = Math.max(r.x + (bx?.d || 0), by.o.x) + Math.min(r.w, by.o.w) / 2;
        const y1 = by.src === 't' ? by.o.y + by.o.h : y, y2 = by.src === 't' ? y : by.o.y;
        marks.push(s('line', { x1: xx, x2: xx, y1, y2, stroke: CONFIG.paint.guide, 'stroke-width': 2 * k }));
      } else {
        const x1 = Math.min(r.x, by.o.x), x2 = Math.max(r.x + r.w, by.o.x + by.o.w);
        marks.push(s('line', { x1, x2, y1: y, y2: y, ...stroke }));
      }
    }
    return { dx: bx?.d || 0, dy: by?.d || 0, marks };
  }

  let dragging = null;
  function frameDown(e, pl) {
    e.stopPropagation();
    select(pl);
    if (pl.locked || e.button > 0) return;
    const p0 = stage.toCm(e);
    dragging = { pl, p0, o: { x: pl.x, y: pl.y }, moved: false, id: e.pointerId, g: e.currentTarget };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.classList.add('is-dragging');
  }
  stage.svg.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const p = stage.toCm(e);
    const dx = p.x - dragging.p0.x, dy = p.y - dragging.p0.y;
    if (!dragging.moved && Math.hypot(dx, dy) * stage.pxPerCm() < 3) return;
    if (!dragging.moved) { remember(); dragging.moved = true; }
    const pl = dragging.pl;
    pl.x = dragging.o.x + dx; pl.y = dragging.o.y + dy;
    const sn = snapTo(rectOf(pl), e.altKey);
    pl.x += sn.dx; pl.y += sn.dy;
    paint();
    paintMeasures(sn.marks);
    paintSelected();
  });
  const endDrag = (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const moved = dragging.moved;
    dragging = null;
    if (moved) { changed(); paint(); paintSide(); }
  };
  stage.svg.addEventListener('pointerup', endDrag);
  stage.svg.addEventListener('pointercancel', endDrag);
  stage.cancelGesture = () => { if (dragging) { Object.assign(dragging.pl, dragging.o); dragging = null; paint(); } };

  function frameKey(e, pl) {
    const step = e.shiftKey ? CONFIG.nudgeBigCm : CONFIG.nudgeCm;
    const m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (m && !pl.locked) {
      e.preventDefault();
      e.stopPropagation();
      remember();
      pl.x += m[0]; pl.y += m[1];
      changed(); paint(); paintSelected();
    } else if ((e.key === 'Enter' || e.key === ' ') && selected !== pl) {
      e.preventDefault();
      select(pl);
    }
  }

  function onKey(e) {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? restore(redo, undo) : restore(undo, redo); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); restore(redo, undo); return; }
    if (!selected) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
    else if (e.key.toLowerCase() === 'r' && !mod) rotateSel();
    else if (e.key === 'Escape') select(null);
    else if (e.key.startsWith('Arrow') && document.activeElement?.closest?.('.stage') == null) frameKey(e, selected);
  }
  document.addEventListener('keydown', onKey);

  function select(pl) {
    selected = pl;
    paint();
    paintSelected();
  }

  function rotateSel() {
    if (!selected || selected.locked) return;
    remember();
    const f = frameOf(selected.fid);
    const before = placedSize(f, selected);
    selected.rot = selected.rot ? 0 : 90;
    const after = placedSize(f, selected);
    selected.x += (before.w - after.w) / 2; selected.y += (before.h - after.h) / 2;
    changed(); paint(); paintSelected();
  }
  function removeSel() {
    if (!selected) return;
    remember();
    layout.placements = layout.placements.filter((p) => p !== selected);
    selected = null;
    changed(); paint(); paintSide();
  }

  // ---------- generate ----------
  function runGenerate(newSeed = false) {
    const g = layout.gen;
    if (newSeed) g.opts.seed = (Number(g.opts.seed) || 1) + 1;
    const locked = placed().filter((p) => p.locked);
    let movable = placed().filter((p) => !p.locked);
    if (!movable.length) {
      // Nothing on this layout yet: use every frame not already locked here.
      const lockedIds = new Set(locked.map((p) => p.fid));
      movable = project.frames.filter((f) => !lockedIds.has(f.id)).map((f) => ({ fid: f.id, x: 0, y: 0, rot: 0 }));
    }
    if (!movable.length) { toast('Add frames first'); return; }
    remember();
    const boxes = movable.map((p) => ({ id: p.fid, ...placedSize(frameOf(p.fid), p), rot: p.rot || 0 }));
    const opts = { ...g.opts, gap: Number(g.opts.gap) || 0, cols: Number(g.opts.cols) || undefined, aspect: Number(g.opts.aspect) || 1.6, rise: CONFIG.stairRise, run: CONFIG.stairRun };
    const group = generate(g.kind, boxes, opts);
    const gb = bbox(group);
    const cur = placed().filter((p) => !p.locked);
    const cx = cur.length ? (() => { const b = bbox(cur.map(rectOf)); return b.x + b.w / 2; })() : W / 2;
    // Centre at eye level, but keep the whole hang on the wall when it is tall.
    const cy = Math.min(Math.max(eyeY, gb.h / 2 + 2), H - gb.h / 2 - 2);
    const obs = [...obstacles(), ...locked.map(rectOf)];
    const res = placeOnWall(group, { cx: Math.min(Math.max(cx, gb.w / 2), W - gb.w / 2), cy, wallW: W, wallH: H, obstacles: obs });
    layout.placements = [...locked, ...res.boxes.map((b) => ({ fid: b.id, x: b.x, y: b.y, rot: b.rot, locked: false }))];
    selected = null;
    changed(); paint(); paintSide(); paintToolbar();
    if (res.tooBig) toast(`This hang is ${fmt(gb.w)} × ${fmt(gb.h)} cm, bigger than the wall. Try a smaller gap, more columns or fewer frames.`, 4500);
    else if (res.blocked) toast('No clear spot for the whole hang: some frames cover things you marked.');
    else if (res.moved) toast('Moved the hang to keep clear of marked items.');
  }

  function clearLayout() {
    if (!placed().some((p) => !p.locked)) return;
    remember();
    layout.placements = layout.placements.filter((p) => p.locked);
    selected = null;
    changed(); paint(); paintSide(); paintToolbar();
  }

  function centreHang(axis) {
    const ms = placed().filter((p) => !p.locked);
    if (!ms.length) return;
    remember();
    const b = bbox(ms.map(rectOf));
    const dx = axis === 'x' ? W / 2 - (b.x + b.w / 2) : 0, dy = axis === 'y' ? eyeY - (b.y + b.h / 2) : 0;
    for (const p of ms) { p.x += dx; p.y += dy; }
    changed(); paint(); paintSelected();
  }

  // ---------- toolbar ----------
  function paintToolbar() {
    const sel = h('select input w-auto max-w-48 py-1', { 'aria-label': 'Layout', onchange: (e) => { location.hash = `#/p/${project.id}/plan/${e.target.value}`; } },
      project.layouts.map((l) => h('option', { value: l.id, selected: l === layout ? 'selected' : null }, l.name)));
    const name = h('input input w-36 py-1', { value: layout.name, 'aria-label': 'Layout name', onchange: (e) => { layout.name = e.target.value.trim() || 'Layout'; changed(); paintToolbar(); } });
    fill(toolbar, 
      sel, name,
      btn('New layout', 'plus', { iconOnly: true, onclick: () => newLayout(false) }, 'btn-ghost btn-sm'),
      btn('Duplicate layout', 'copy', { iconOnly: true, onclick: () => newLayout(true) }, 'btn-ghost btn-sm'),
      btn('Delete layout', 'trash', { iconOnly: true, onclick: delLayout }, 'btn-ghost btn-sm'),
      h('span mx-1 h-5 w-px bg-border'),
      btn('Undo', 'undo', { iconOnly: true, disabled: !undo.length, onclick: () => restore(undo, redo) }, 'btn-ghost btn-sm'),
      btn('Redo', 'redo', { iconOnly: true, disabled: !redo.length, onclick: () => restore(redo, undo) }, 'btn-ghost btn-sm'),
      h('span mx-1 h-5 w-px bg-border'),
      btn('Zoom out', 'zoomOut', { iconOnly: true, onclick: () => stage.zoom(1 / 1.3) }, 'btn-ghost btn-sm'),
      btn('Zoom in', 'zoomIn', { iconOnly: true, onclick: () => stage.zoom(1.3) }, 'btn-ghost btn-sm'),
      btn('Fit wall', 'fit', { iconOnly: true, onclick: () => stage.fit() }, 'btn-ghost btn-sm'),
      btn('Measurements', 'ruler', { iconOnly: true, class: showMeasures ? 'is-on' : '', onclick: () => { showMeasures = !showMeasures; paintToolbar(); paintMeasures(); } }, 'btn-ghost btn-sm'),
      h('span ml-auto'),
      btn('PNG', 'download', { onclick: () => downloadPng(project, layout).catch((e) => toast(e.message)) }, 'btn-sm'),
      h('a btn btn-sm btn-accent', { href: `#/p/${project.id}/guide/${layout.id}` }, h('span', { html: icon('print') }), 'Hanging guide'),
    );
  }

  function newLayout(copy) {
    const l = copy
      ? { ...structuredClone(layout), id: uid('l'), name: `${layout.name} copy`, asIs: false, createdAt: new Date().toISOString() }
      : { id: uid('l'), name: `Layout ${project.layouts.length + 1}`, placements: [], gen: structuredClone(layout.gen), createdAt: new Date().toISOString() };
    project.layouts.push(l);
    changed();
    location.hash = `#/p/${project.id}/plan/${l.id}`;
  }
  async function delLayout() {
    if (!(await confirmSheet('Delete this layout?', `“${layout.name}” will be removed. Frames stay in your library.`))) return;
    project.layouts = project.layouts.filter((l) => l !== layout);
    changed();
    location.hash = `#/p/${project.id}/plan`;
  }

  // ---------- side panel ----------
  const genBox = h('section flex flex-col gap-2');
  const selBox = h('section');
  const trayBox = h('section flex flex-col gap-2');
  side.append(selBox, genBox, trayBox);

  function paintGen() {
    const g = layout.gen;
    const def = GENERATORS[g.kind];
    const fields = def.options.filter((o) => o !== 'seed').map((o) => {
      const u = OPTION_UI[o];
      g.opts[o] ??= u.def;
      let input;
      if (u.type === 'num') input = numInput(g.opts[o], (v) => { g.opts[o] = v; changed(); }, { label: u.label, step: u.step || 0.5, placeholder: u.placeholder, min: 0 });
      else if (u.type === 'check') input = h('input h-5 w-5', { type: 'checkbox', checked: g.opts[o], onchange: (e) => { g.opts[o] = e.target.checked; changed(); } });
      else input = h('select input', { onchange: (e) => { g.opts[o] = e.target.value; changed(); } }, Object.entries(u.options).map(([v, t]) => h('option', { value: v, selected: String(g.opts[o]) === v ? 'selected' : null }, t)));
      return h('label flex flex-col', h('span label', u.label), input);
    });
    const kinds = h('div grid grid-cols-2 gap-1', Object.entries(GENERATORS).map(([k, v]) =>
      h('button btn btn-sm justify-start', { type: 'button', class: g.kind === k ? 'is-on' : '', onclick: () => { g.kind = k; Object.assign(g.opts, v.defaults || {}); changed(); paintGen(); runGenerate(); } }, v.label)));
    fill(genBox, 
      h('h2 text-2xl', 'Arrange'),
      kinds,
      h('div grid grid-cols-2 gap-2', fields),
      h('div flex gap-2', btn('Arrange', 'wand', { onclick: () => runGenerate(false) }, 'btn-primary flex-1'), btn('Shuffle', 'shuffle', { onclick: () => runGenerate(true) }, 'flex-1')),
      h('div flex gap-2', btn('Centre on wall', 'fit', { onclick: () => centreHang('x') }, 'btn-sm flex-1'), btn('Centre at eye level', 'eye', { onclick: () => centreHang('y') }, 'btn-sm flex-1')),
      btn('Clear: arrange by hand', 'trash', { onclick: clearLayout, title: 'Take every unlocked frame off this layout, then place them yourself from the frames list' }, 'btn-sm btn-ghost'),
      h('p text-xs text-text-muted', `Arranges the frames on this layout (all frames if it is empty) around eye level, ${CONFIG.eyeLevelCm} cm. Locked frames stay put.`));
  }

  function paintSelected() {
    if (!selected) { fill(selBox); return; }
    const pl = selected, f = frameOf(pl.fid);
    const { w, h: hh } = placedSize(f, pl);
    const set = (fn) => (v) => { if (v === null) return; remember(); fn(v); changed(); paint(); paintSelected(); };
    fill(selBox, h('div card flex flex-col gap-2 p-3', { style: { borderColor: 'var(--at-accent)' } },
      h('div flex items-center gap-2',
        h('div h-10 w-10 flex items-center justify-center', frameThumb(project, f, 'max-h-10')),
        h('div min-w-0 flex-1', h('div truncate font-medium', f.name), h('div measure text-xs text-text-muted', `${fmt(w)} × ${fmt(hh)} cm`)),
        btn('Deselect', 'x', { iconOnly: true, onclick: () => select(null) }, 'btn-ghost btn-sm')),
      h('div grid grid-cols-2 gap-2',
        h('label', h('span label', 'From left'), numInput(+pl.x.toFixed(1), set((v) => { pl.x = v; }), { label: 'Left edge from wall left, cm' })),
        h('label', h('span label', 'Top above floor'), numInput(+(H + floor - pl.y).toFixed(1), set((v) => { pl.y = H + floor - v; }), { label: 'Top edge above floor, cm' }))),
      h('div flex flex-wrap gap-1',
        btn('Turn', 'rotate', { onclick: rotateSel, disabled: pl.locked, title: 'Turn 90° (R)' }, 'btn-sm'),
        btn(pl.locked ? 'Unlock' : 'Lock', pl.locked ? 'unlock' : 'lock', { onclick: () => { pl.locked = !pl.locked; changed(); paint(); paintSelected(); } }, 'btn-sm'),
        btn('Take off', 'trash', { onclick: removeSel, title: 'Remove from this layout (Delete)' }, 'btn-sm btn-danger')),
      h('p text-xs text-text-muted', 'Drag to move. Arrow keys nudge (Shift for more). Hold Alt while dragging to stop snapping.')));
  }

  function paintTray() {
    const on = new Set(layout.placements.map((p) => p.fid));
    const off = project.frames.filter((f) => !on.has(f.id));
    const addFrame = (f) => {
      remember();
      const { w, h: hh } = { w: f.w, h: f.h };
      const v = stage.view;
      const group = [{ id: f.id, x: -w / 2, y: -hh / 2, w, h: hh }];
      const res = placeOnWall(group, { cx: Math.min(Math.max(v.x + v.w / 2, w / 2), W - w / 2), cy: Math.min(Math.max(v.y + v.h / 2, hh / 2), H - hh / 2), wallW: W, wallH: H, obstacles: [...obstacles(), ...placed().map(rectOf)], margin: Number(layout.gen.opts.gap) || 2 });
      const pl = { fid: f.id, x: res.boxes[0].x, y: res.boxes[0].y, rot: 0, locked: false };
      layout.placements.push(pl);
      changed(); select(pl); paintSide();
    };
    fill(trayBox, 
      h('div flex items-center justify-between', h('h2 text-2xl', 'Frames'), off.length ? btn('Add all', 'plus', { onclick: () => { for (const f of off) addFrame(f); } }, 'btn-sm btn-ghost') : null),
      !project.frames.length ? h('p text-sm text-text-muted', h('a underline', { href: `#/p/${project.id}/frames` }, 'Add frames'), ' to start.') : null,
      off.length ? h('p label', `Not on this layout (${off.length})`) : null,
      h('div grid grid-cols-4 gap-1.5', off.map((f) => h('button flex aspect-square items-center justify-center rounded-md border border-border bg-surface-2 p-1', {
        type: 'button', title: `Add ${f.name} (${fmt(f.w)} × ${fmt(f.h)} cm)`, 'aria-label': `Add ${f.name}`, onclick: () => addFrame(f),
      }, frameThumb(project, f, 'max-h-full max-w-full')))),
      layout.placements.length ? h('p label mt-2', `On this layout (${layout.placements.length})`) : null,
      h('div flex flex-col', placed().map((pl) => {
        const f = frameOf(pl.fid);
        return h('div flex items-center gap-2 rounded-md px-1 py-0.5', { class: pl === selected ? 'bg-accent-soft' : '' },
          h('button flex min-w-0 flex-1 items-center gap-2 text-left text-sm', { type: 'button', onclick: () => select(pl) },
            h('span flex h-7 w-7 items-center justify-center', frameThumb(project, f, 'max-h-7')), h('span truncate', f.name), h('span measure ml-auto text-xs text-text-muted', `${fmt(placedSize(f, pl).w)}×${fmt(placedSize(f, pl).h)}`)),
          h('button btn btn-ghost btn-sm btn-icon', { type: 'button', 'aria-label': pl.locked ? 'Unlock' : 'Lock', title: pl.locked ? 'Unlock' : 'Lock', html: icon(pl.locked ? 'lock' : 'unlock'), onclick: () => { pl.locked = !pl.locked; changed(); paint(); paintSide(); } }));
      })));
  }

  function paintSide() { paintSelected(); paintGen(); paintTray(); }

  paintToolbar();
  paint();
  paintSide();
  requestAnimationFrame(() => { const ps = placed(); if (ps.length) { const b = bbox(ps.map(rectOf)); stage.fit({ x: Math.min(0, b.x), y: Math.min(0, b.y), w: Math.max(W, b.x + b.w) - Math.min(0, b.x), h: Math.max(H + floor, b.y + b.h) - Math.min(0, b.y) }); } });

  return () => { document.removeEventListener('keydown', onKey); };
}
