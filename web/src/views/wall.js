import { h, s, btn, sheet, confirmSheet, toast, numInput, icon, fill } from '../lib/dom.js';
import { api, imgUrl, changed, uid, refresh } from '../lib/api.js';
import { loadCanvas, toBlob, straighten, outSize, planeFromReference, crop } from '../lib/image.js';
import { fmt } from '../lib/hanging.js';
import { quadPicker, defaultQuad } from './quad.js';
import { createStage } from './stage.js';
import { CONFIG } from '../config.js';

const KINDS = {
  obstacle: { label: 'Keep clear', hint: 'Switches, sockets, shelves, a TV, anything frames must not cover', icon: 'square' },
  frame: { label: 'Frame already here', hint: 'Becomes a frame in your library, at the spot it hangs now', icon: 'frame' },
  hole: { label: 'Nail hole', hint: 'Old holes you may want to reuse or cover', icon: 'dot' },
};

export async function wallView(root, project) {
  if (!project.wall) return emptyWall(root, project);

  const w = project.wall;
  let tool = 'select', selected = null, stage = null;
  const stageBox = h('div card overflow-hidden', { style: { height: 'min(70dvh, 720px)' } });
  const list = h('div flex flex-col gap-1');
  const toolbar = h('div flex flex-wrap gap-1');

  function setTool(t) {
    tool = t;
    paintToolbar();
  }
  function paintToolbar() {
    fill(toolbar, 
      btn('Move', 'hand', { onclick: () => setTool('select'), class: tool === 'select' ? 'is-on' : '' }, 'btn-sm'),
      ...Object.entries(KINDS).map(([k, v]) => btn(v.label, v.icon, { onclick: () => setTool(k), class: tool === k ? 'is-on' : '', title: v.hint }, 'btn-sm')),
    );
    hint.textContent = tool === 'select' ? 'Drag to pan, pinch or scroll to zoom. Tap a marked item to select it.' : tool === 'hole' ? 'Tap each old nail hole.' : `Drag a box around it. ${KINDS[tool].hint}.`;
  }
  const hint = h('p text-xs text-text-muted');

  const toWall = (r) => ({ x: Math.max(0, Math.min(w.widthCm, r.x)), y: Math.max(0, Math.min(w.heightCm, r.y)) });

  function render() {
    stage = createStage(project, {
      onBackgroundDown: (e, p) => {
        if (tool === 'select') { select(null); return false; }
        if (tool === 'hole') {
          const q = toWall(p);
          w.items.push({ id: uid('i'), kind: 'hole', x: q.x, y: q.y });
          changed(); paintItems(); paintList();
          return true;
        }
        startBox(e, toWall(p));
        return true;
      },
    });
    fill(stageBox, stage.el);
    paintItems();
  }

  let draft = null;
  function startBox(e, p0) {
    const r = s('rect', { fill: 'var(--at-accent)', 'fill-opacity': 0.15, stroke: 'var(--at-accent)', 'stroke-width': 0.5, 'stroke-dasharray': '2 1.5' });
    stage.overlay.append(r);
    draft = { p0, r, id: e.pointerId };
    stage.svg.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (ev.pointerId !== draft?.id) return;
      const p = toWall(stage.toCm(ev));
      Object.assign(draft, { x: Math.min(p.x, p0.x), y: Math.min(p.y, p0.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) });
      for (const k of ['x', 'y']) r.setAttribute(k, draft[k]);
      r.setAttribute('width', draft.w); r.setAttribute('height', draft.h);
    };
    const end = async (ev) => {
      if (ev.pointerId !== draft?.id) return;
      stage.svg.removeEventListener('pointermove', move);
      stage.svg.removeEventListener('pointerup', end);
      const d = draft; draft = null; r.remove();
      if (!(d.w > 2 && d.h > 2)) return;
      if (tool === 'frame') await addExistingFrame(d);
      else {
        w.items.push({ id: uid('i'), kind: 'obstacle', label: 'Keep clear', x: d.x, y: d.y, w: d.w, h: d.h });
        select(w.items.at(-1).id);
      }
      changed(); paintItems(); paintList();
    };
    stage.svg.addEventListener('pointermove', move);
    stage.svg.addEventListener('pointerup', end);
  }

  async function addExistingFrame(d) {
    const n = project.frames.filter((f) => f.fromWall).length + 1;
    const f = { id: uid('f'), name: `On the wall ${n}`, w: +d.w.toFixed(1), h: +d.h.toFixed(1), hanger: { type: 'none' }, tags: [], fromWall: true };
    try {
      const img = await loadCanvas(imgUrl(project.id, w.image), 99999);
      const k = img.width / w.widthCm;
      const { w: ow, h: oh } = outSize(d.w, d.h, CONFIG.frameImageMaxPx);
      const c = crop(img, d.x * k, d.y * k, d.w * k, d.h * k);
      const out = document.createElement('canvas');
      out.width = ow; out.height = oh;
      out.getContext('2d').drawImage(c, 0, 0, ow, oh);
      f.image = await api.upload(project.id, await toBlob(out));
    } catch (e) {
      toast(`Kept the frame without a picture: ${e.message}`);
    }
    project.frames.push(f);
    // Keep a layout of the wall as it is now, so it can be compared and kept.
    let now = project.layouts.find((l) => l.asIs);
    if (!now) {
      now = { id: uid('l'), name: 'As it is now', asIs: true, placements: [], createdAt: new Date().toISOString() };
      project.layouts.unshift(now);
    }
    now.placements.push({ fid: f.id, x: d.x, y: d.y, rot: 0, locked: false });
    toast(`Added “${f.name}” to your frames (${fmt(f.w)} × ${fmt(f.h)} cm). Check its size with a tape.`, 4200);
  }

  function select(id) {
    selected = id;
    paintItems();
    paintList();
  }

  function paintItems() {
    if (!stage) return;
    fill(stage.content);
    const k = 1;
    for (const f of project.layouts.find((l) => l.asIs)?.placements || []) {
      const fr = project.frames.find((x) => x.id === f.fid);
      if (!fr) continue;
      stage.content.append(s('rect', { x: f.x, y: f.y, width: fr.w, height: fr.h, fill: 'none', stroke: 'var(--at-primary)', 'stroke-width': 0.6, 'stroke-dasharray': '3 1.5', 'pointer-events': 'none' }),
        s('text', { x: f.x + 1, y: f.y + 4.5, 'font-size': 3.6, fill: 'var(--at-primary)', 'font-family': 'var(--at-font-mono)', 'pointer-events': 'none', style: 'paint-order:stroke;stroke:var(--at-surface);stroke-width:1px' }, fr.name));
    }
    for (const it of w.items) {
      const on = it.id === selected;
      let g;
      if (it.kind === 'hole') {
        g = s('g', { 'data-hit': '' },
          s('circle', { cx: it.x, cy: it.y, r: 3.5 * k, fill: 'transparent' }),
          s('circle', { cx: it.x, cy: it.y, r: 1.1, fill: 'var(--at-danger)', stroke: on ? 'var(--at-accent)' : 'var(--at-surface)', 'stroke-width': on ? 0.8 : 0.4 }));
      } else {
        g = s('g', { 'data-hit': '' },
          s('rect', { x: it.x, y: it.y, width: it.w, height: it.h, fill: 'url(#wp-hatch)', stroke: on ? 'var(--at-accent)' : 'var(--at-danger)', 'stroke-width': on ? 0.8 : 0.4 }),
          s('text', { x: it.x + 1, y: it.y - 1.2, 'font-size': 3.4, fill: 'var(--at-danger)', 'font-family': 'var(--at-font-mono)', style: 'paint-order:stroke;stroke:var(--at-surface);stroke-width:1px' }, it.label || 'Keep clear'));
        if (on) g.append(s('rect', { 'data-resize': '', x: it.x + it.w - 2, y: it.y + it.h - 2, width: 4, height: 4, fill: 'var(--at-accent)', style: 'cursor:nwse-resize' }));
      }
      g.addEventListener('pointerdown', (e) => itemDown(e, it));
      stage.content.append(g);
    }
  }

  function itemDown(e, it) {
    e.stopPropagation();
    if (selected !== it.id) select(it.id);
    const resize = e.target.hasAttribute('data-resize');
    const p0 = stage.toCm(e), o = { ...it };
    const g = e.currentTarget;
    g.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const p = stage.toCm(ev);
      if (resize) { it.w = Math.max(2, o.w + p.x - p0.x); it.h = Math.max(2, o.h + p.y - p0.y); }
      else { it.x = o.x + p.x - p0.x; it.y = o.y + p.y - p0.y; }
      paintItems();
    };
    const up = () => { stage.svg.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); changed(); paintList(); };
    stage.svg.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function paintList() {
    fill(list);
    if (!w.items.length) list.append(h('p text-sm text-text-muted', 'Nothing marked yet.'));
    w.items.forEach((it, i) => {
      const on = it.id === selected;
      list.append(h('div flex items-center gap-2 rounded-md px-2 py-1', { class: on ? 'bg-accent-soft' : '' },
        h('span', { html: icon(it.kind === 'hole' ? 'dot' : 'square') }),
        it.kind === 'hole'
          ? h('button flex-1 text-left text-sm', { type: 'button', onclick: () => select(it.id) }, `Nail hole ${i + 1}`)
          : h('input input flex-1 py-0.5', { value: it.label || '', 'aria-label': 'Label', onfocus: () => select(it.id), onchange: (e) => { it.label = e.target.value; changed(); paintItems(); } }),
        h('span measure text-xs text-text-muted', it.kind === 'hole' ? `${fmt(it.x)}, ${fmt(w.heightCm + (w.floorOffsetCm || 0) - it.y)} up` : `${fmt(it.w)}×${fmt(it.h)}`),
        btn('Remove', 'trash', { iconOnly: true, onclick: () => { w.items = w.items.filter((x) => x !== it); changed(); select(null); } }, 'btn-ghost btn-sm')));
    });
  }

  root.append(
    h('div mb-3 flex flex-wrap items-end gap-2',
      h('div mr-auto',
        h('h1 text-4xl', 'Wall'),
        h('p measure text-sm text-text-muted', `${fmt(w.widthCm)} × ${fmt(w.heightCm)} cm${w.floorOffsetCm ? `, ${fmt(w.floorOffsetCm)} cm above the floor` : ''}${w.image ? '' : ', no photo'}`)),
      btn('Redo calibration', 'ruler', { onclick: async () => { if (await calibrateSheet(project, null)) refresh(); } }),
      btn('New photo', 'camera', { onclick: () => pick.click() })),
    h('div grid gap-4 lg:grid-cols-[1fr_300px]',
      h('div flex flex-col gap-2', toolbar, hint, stageBox),
      h('aside card flex flex-col gap-3 p-3',
        h('h2 text-2xl', 'Marked on the wall'),
        list,
        h('div border-t border-border pt-3',
          h('label label', 'Photo bottom above the floor (cm)'),
          numInput(w.floorOffsetCm || 0, (v) => { w.floorOffsetCm = Math.max(0, v || 0); changed(); render(); }, { label: 'Photo bottom above the floor', min: 0 }),
          h('p mt-1 text-xs text-text-muted', '0 when the marked wall area ends at the floor. Used for heights in the hanging guide.')))),
  );
  const pick = h('input hidden', { type: 'file', accept: 'image/*', onchange: async (e) => { if (e.target.files[0] && await calibrateSheet(project, e.target.files[0])) refresh(); } });
  root.append(pick);

  paintToolbar();
  render();
  paintList();
  const onKey = (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) {
      w.items = w.items.filter((x) => x.id !== selected);
      changed(); select(null);
    }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

function emptyWall(root, project) {
  const pick = h('input hidden', { type: 'file', accept: 'image/*', onchange: async (e) => { if (e.target.files[0] && await calibrateSheet(project, e.target.files[0])) refresh(); } });
  const cam = h('input hidden', { type: 'file', accept: 'image/*', capture: 'environment', onchange: async (e) => { if (e.target.files[0] && await calibrateSheet(project, e.target.files[0])) refresh(); } });
  let bw = CONFIG.blankWall.widthCm, bh = CONFIG.blankWall.heightCm;
  root.append(
    h('h1 text-4xl mb-1', 'Wall'),
    h('p mb-5 max-w-2xl text-text-muted', 'Stand back and take the photo as straight on as you can, with the whole area in view. Then you mark a rectangle whose size you know, so everything is drawn to scale.'),
    h('div grid gap-4 md:grid-cols-2',
      h('div card flex flex-col gap-3 p-5',
        h('h2 text-2xl', 'Use a photo'),
        h('ul list-disc pl-5 text-sm text-text-muted',
          h('li', 'Easiest: measure the wall width and height (or the part you will use) and mark its corners.'),
          h('li', 'Furniture in the way? Tape an A4 sheet to the wall and mark its corners instead.')),
        h('div mt-auto flex gap-2', btn('Take photo', 'camera', { onclick: () => cam.click() }, 'btn-primary'), btn('Choose photo', 'image', { onclick: () => pick.click() })),
        pick, cam),
      h('div card flex flex-col gap-3 p-5',
        h('h2 text-2xl', 'Plain wall'),
        h('p text-sm text-text-muted', 'No photo, just the size. You can add a photo later.'),
        h('div flex items-center gap-2', numInput(bw, (v) => (bw = v), { label: 'Wall width cm' }), h('span', '×'), numInput(bh, (v) => (bh = v), { label: 'Wall height cm' }), h('span text-sm text-text-muted', 'cm')),
        h('div mt-auto', btn('Use plain wall', 'check', {
          onclick: () => {
            if (!(bw > 0 && bh > 0)) return toast('Enter the wall size');
            project.wall = { image: null, widthCm: bw, heightCm: bh, floorOffsetCm: 0, items: [] };
            changed();
            refresh();
          },
        })))));
}

/** Calibrate from a photo (new file, or the stored photo when file is null). Resolves true when saved. */
export function calibrateSheet(project, file) {
  return new Promise(async (resolve) => {
    let saved = false;
    const old = project.wall || {};
    const sh = sheet({ title: 'Set the scale', wide: true, onClose: () => resolve(saved) });
    const src = file || (old.photo ? imgUrl(project.id, old.photo) : null);
    if (!src) { sh.body.append(h('p', 'Add a photo first.')); return; }
    sh.body.append(h('p text-text-muted', 'Loading photo…'));
    let photo;
    try { photo = await loadCanvas(src, CONFIG.photoMaxPx); } catch (e) { fill(sh.body, h('p text-danger', `Could not read that image: ${e.message}`)); return; }

    let method = old.method || 'corners';
    const st = {
      w: old.method === 'corners' ? old.widthCm : null, h: old.method === 'corners' ? old.heightCm : null,
      floor: old.method === 'corners' ? old.floorOffsetCm || 0 : 0,
      ref: old.ref || { ...CONFIG.references[0], floorCm: null },
    };
    const sameQuad = !file && old.corners;
    let picker = quadPicker(photo, sameQuad ? old.corners : defaultQuad(photo.width, photo.height, 0.08), { label: 'corner' });
    const err = h('p text-sm text-danger', { role: 'alert' });
    const side = h('div flex flex-col gap-3');
    const tabs = h('div flex gap-1');

    function paint() {
      fill(tabs, 
        btn('Wall corners', 'wall', { onclick: () => { method = 'corners'; paint(); }, class: method === 'corners' ? 'is-on' : '' }, 'btn-sm'),
        btn('Reference sheet', 'ruler', { onclick: () => { method = 'reference'; paint(); }, class: method === 'reference' ? 'is-on' : '' }, 'btn-sm'));
      if (method === 'corners') {
        fill(side, 
          h('p text-sm text-text-muted', 'Put the four corners on a rectangle you have measured: the whole wall, or the part between a skirting board and the ceiling.'),
          h('div', h('label label', 'Its size (cm)'), h('div flex items-center gap-2',
            numInput(st.w, (v) => (st.w = v), { label: 'Width cm', placeholder: 'width' }), h('span', '×'), numInput(st.h, (v) => (st.h = v), { label: 'Height cm', placeholder: 'height' }))),
          h('div', h('label label', 'Its bottom edge above the floor (cm)'), numInput(st.floor, (v) => (st.floor = v || 0), { label: 'Bottom edge above floor', min: 0 }),
            h('p mt-1 text-xs text-text-muted', '0 if it starts at the floor.')));
      } else {
        const refSel = h('select input', {
          'aria-label': 'Reference object',
          onchange: (e) => { const r = CONFIG.references.find((x) => x.id === e.target.value); Object.assign(st.ref, { id: r.id, label: r.label, w: r.w || st.ref.w, h: r.h || st.ref.h }); paint(); },
        }, CONFIG.references.map((r) => h('option', { value: r.id, selected: st.ref.id === r.id ? 'selected' : null }, r.label)));
        fill(side, 
          h('p text-sm text-text-muted', 'Tape a sheet of paper flat on the wall, take the photo, then put the corners on the sheet. Next you will choose the wall area.'),
          h('div', h('label label', 'Reference'), refSel),
          st.ref.id === 'custom' ? h('div', h('label label', 'Its size (cm)'), h('div flex items-center gap-2',
            numInput(st.ref.w, (v) => (st.ref.w = v), { label: 'Reference width' }), h('span', '×'), numInput(st.ref.h, (v) => (st.ref.h = v), { label: 'Reference height' }))) : null,
          h('div', h('label label', 'Bottom of the sheet above the floor (cm)'), numInput(st.ref.floorCm, (v) => (st.ref.floorCm = v), { label: 'Sheet bottom above floor', min: 0 }),
            h('p mt-1 text-xs text-text-muted', 'Measure with a tape. Heights in the guide are counted from here.')));
      }
    }
    paint();

    const next = btn('Next', 'check', {
      onclick: async () => {
        err.textContent = '';
        try {
          if (method === 'corners') {
            if (!(st.w > 0 && st.h > 0)) { err.textContent = 'Enter the width and height you measured.'; return; }
            next.disabled = true;
            const { w, h: hh } = outSize(st.w, st.h, CONFIG.wallImageMaxPx);
            const img = straighten(photo, picker.quad, w, hh);
            await finish({ method, corners: picker.quad, widthCm: st.w, heightCm: st.h, floorOffsetCm: st.floor || 0 }, img);
          } else {
            if (!(st.ref.w > 0 && st.ref.h > 0)) { err.textContent = 'Enter the size of your reference.'; return; }
            if (!(st.ref.floorCm >= 0)) { err.textContent = 'Measure how high the bottom of the sheet is above the floor.'; return; }
            const plane = planeFromReference(photo, picker.quad, st.ref.w, st.ref.h);
            cropStep(plane, picker.quad);
          }
        } catch (e) { err.textContent = e.message; next.disabled = false; }
      },
    }, 'btn-primary');

    function cropStep(plane, quad) {
      const { canvas, pxPerCm, originCm } = plane;
      const ref = plane.refRect;
      const PW = canvas.width / pxPerCm, PH = canvas.height / pxPerCm;
      // Default crop: everything, in cm of the plane (0,0 = canvas top-left).
      let r = { x: 0, y: 0, w: PW, h: PH };
      const svg = s('svg absolute inset-0 h-full w-full', { viewBox: `0 0 ${PW} ${PH}`, preserveAspectRatio: 'none', style: 'touch-action:none' });
      const rect = s('rect', { fill: 'none', stroke: 'var(--at-accent)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
      const refR = s('rect', { x: ref.x, y: ref.y, width: ref.w, height: ref.h, fill: 'var(--at-primary)', 'fill-opacity': 0.35 });
      const corners = [0, 1, 2, 3].map(() => s('circle', { r: PW / 60, fill: 'var(--at-accent)', stroke: '#fff', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
      svg.append(refR, rect, ...corners);
      const drawR = () => {
        rect.setAttribute('x', r.x); rect.setAttribute('y', r.y); rect.setAttribute('width', r.w); rect.setAttribute('height', r.h);
        [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].forEach(([x, y], i) => { corners[i].setAttribute('cx', x); corners[i].setAttribute('cy', y); });
      };
      drawR();
      const toP = (e) => { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
      let drag = null;
      svg.addEventListener('pointerdown', (e) => {
        const p = toP(e);
        const cs = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
        let i = 0;
        cs.forEach((c, j) => { if (Math.hypot(c[0] - p[0], c[1] - p[1]) < Math.hypot(cs[i][0] - p[0], cs[i][1] - p[1])) i = j; });
        drag = { i, p0: p, r0: { ...r } };
        svg.setPointerCapture(e.pointerId);
      });
      svg.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const p = toP(e), dx = p[0] - drag.p0[0], dy = p[1] - drag.p0[1], o = drag.r0;
        let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
        if (drag.i === 0 || drag.i === 3) x1 += dx; else x2 += dx;
        if (drag.i < 2) y1 += dy; else y2 += dy;
        x1 = Math.max(0, x1); y1 = Math.max(0, y1); x2 = Math.min(PW, x2); y2 = Math.min(PH, y2);
        r = { x: Math.min(x1, x2 - 5), y: Math.min(y1, y2 - 5), w: Math.max(5, x2 - x1), h: Math.max(5, y2 - y1) };
        drawR();
        size.textContent = `${fmt(r.w)} × ${fmt(r.h)} cm`;
      });
      svg.addEventListener('pointerup', () => { drag = null; });
      const size = h('span measure', `${fmt(r.w)} × ${fmt(r.h)} cm`);
      const img = h('img block w-full', { src: canvas.toDataURL('image/jpeg', 0.85), alt: '' });
      const box = h('div relative mx-auto overflow-hidden rounded-md bg-black', { style: { width: `min(100%, calc(62dvh * ${PW / PH}))` } }, img, svg);
      const done = btn('Use this area', 'check', {
        onclick: async () => {
          done.disabled = true;
          try {
            const k = pxPerCm;
            const out = crop(canvas, r.x * k, r.y * k, r.w * k, r.h * k, CONFIG.wallImageMaxPx);
            // Plane cm: reference top-left at (0,0); canvas origin at originCm.
            const cropBottom = r.y + r.h + originCm[1];
            const floorOffsetCm = Math.max(0, st.ref.floorCm - (cropBottom - st.ref.h));
            await finish({ method: 'reference', corners: quad, ref: st.ref, crop: { x: r.x + originCm[0], y: r.y + originCm[1], w: r.w, h: r.h }, widthCm: r.w, heightCm: r.h, floorOffsetCm }, out);
          } catch (e) { err.textContent = e.message; done.disabled = false; }
        },
      }, 'btn-primary');
      fill(sh.body, h('div grid gap-5 md:grid-cols-[1.4fr_1fr]',
        h('div', box),
        h('div flex flex-col gap-3',
          h('p text-sm text-text-muted', 'The photo is now flat and to scale (your sheet is shaded green). Drag the corners to the part of the wall you want to plan on. Skip the very edges if they look stretched.'),
          h('div', h('label label', 'Area'), size),
          err,
          h('div mt-auto flex justify-end gap-2', btn('Back', 'back', { onclick: () => { fill(sh.body, layout); } }), done))));
    }

    async function finish(fields, canvas) {
      const photoName = file ? await api.upload(project.id, await toBlob(photo)) : old.photo;
      const image = await api.upload(project.id, await toBlob(canvas));
      const moved = project.wall && (project.wall.widthCm !== fields.widthCm || project.wall.heightCm !== fields.heightCm);
      project.wall = { ...fields, photo: photoName, image, items: old.items || [] };
      changed();
      saved = true;
      if (moved && project.wall.items.length) toast('The wall size changed: check the marked items still line up.', 4200);
      sh.close();
    }

    const layout = h('div grid gap-5 md:grid-cols-[1.4fr_1fr]',
      h('div', picker.el, h('p mt-2 text-xs text-text-muted', 'Drag anywhere to move the nearest corner. The magnifier shows what is under it.')),
      h('div flex flex-col gap-3', tabs, side, err, h('div mt-auto flex justify-end', next)));
    fill(sh.body, layout);
  });
}
