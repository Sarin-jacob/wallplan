import { h, btn, sheet, confirmSheet, toast, numInput, icon, fill } from '../lib/dom.js';
import { api, imgUrl, changed, uid } from '../lib/api.js';
import { loadCanvas, toBlob, straighten, outSize } from '../lib/image.js';
import { quadPicker, defaultQuad } from './quad.js';
import { HANGERS, fmt } from '../lib/hanging.js';
import { CONFIG } from '../config.js';

// Common frame sizes (outer sizes vary by moulding, so always check with a tape).
const PRESETS = [[10, 15], [13, 18], [20, 25], [21, 30], [24, 30], [30, 40], [40, 50], [50, 70]];
const SWATCHES = ['#2f5a4c', '#b98236', '#8a5a6b', '#5d7f99', '#a3412f', '#2a2722', '#d8cfbf'];

export function frameThumb(project, f, cls = '') {
  const ratio = `${f.w} / ${f.h}`;
  if (f.image) return h('img block h-full w-full object-contain', { src: imgUrl(project.id, f.image), alt: f.name || 'Frame', loading: 'lazy', class: cls, style: { aspectRatio: ratio } });
  return h('div h-full border-[6px]', { class: cls, style: { aspectRatio: ratio, background: CONFIG.paint.mat, borderColor: f.color || 'var(--at-ink)', maxWidth: '100%' } });
}

export async function framesView(root, project) {
  const grid = h('div grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5');
  const files = h('input hidden', { type: 'file', accept: 'image/*', multiple: true });
  const camera = h('input hidden', { type: 'file', accept: 'image/*', capture: 'environment' });
  const queue = async (list) => {
    for (const file of [...list]) {
      const ok = await frameSheet(project, null, file);
      if (ok === 'stop') break;
    }
    paint();
  };
  files.onchange = () => { queue(files.files); files.value = ''; };
  camera.onchange = () => { queue(camera.files); camera.value = ''; };

  root.append(
    h('div mb-4 flex flex-wrap items-end gap-2',
      h('div mr-auto',
        h('h1 text-4xl', 'Frames'),
        h('p text-sm text-text-muted', 'Photograph each frame, tap its four outside corners, and type its outside size.')),
      btn('Take photo', 'camera', { onclick: () => camera.click() }, 'btn-primary'),
      btn('Choose photos', 'image', { onclick: () => files.click() }),
      btn('Add without photo', 'square', { onclick: async () => { await frameSheet(project, null, null); paint(); } }, 'btn-ghost'),
      files, camera),
    grid,
  );

  function paint() {
    fill(grid);
    if (!project.frames.length) {
      grid.append(h('div col-span-full card p-6 text-center',
        h('p font-display text-2xl mb-1', 'No frames yet'),
        h('p text-sm text-text-muted', 'Lay a frame flat or hold it against a wall, and take a photo from roughly straight on. An angle is fine: you will mark its corners.')));
    }
    for (const f of project.frames) {
      const hg = f.hanger?.type && f.hanger.type !== 'none';
      grid.append(h('button card group flex flex-col overflow-hidden text-left', {
        type: 'button', onclick: async () => { await frameSheet(project, f, null); paint(); }, 'aria-label': `Edit ${f.name || 'frame'}`,
      },
      h('div flex aspect-square items-center justify-center bg-surface-2 p-3', frameThumb(project, f, 'max-h-full shadow-md')),
      h('div p-2',
        h('div truncate text-sm font-medium', f.name || 'Untitled'),
        h('div flex items-center gap-1.5',
          h('span measure text-xs text-text-muted', `${fmt(f.w)} × ${fmt(f.h)} cm`),
          hg ? h('span chip', { title: HANGERS[f.hanger.type] }, h('span', { html: icon('pin', 'h-3 w-3') }), 'nail') : null,
          f.fromWall ? h('span chip', 'on wall') : null))));
    }
  }
  paint();
}

/** Add or edit a frame. Resolves when the sheet closes ('stop' if the user cancelled a queue). */
export function frameSheet(project, frame, file) {
  return new Promise(async (resolve) => {
    const isNew = !frame;
    const f = frame ? structuredClone(frame) : { id: uid('f'), name: file ? file.name.replace(/\.[^.]+$/, '').slice(0, 40) : '', w: null, h: null, hanger: { type: 'none' }, tags: [], color: SWATCHES[project.frames.length % SWATCHES.length] };
    let saved = false;
    const sh = sheet({ title: isNew ? 'New frame' : 'Edit frame', wide: true, onClose: () => resolve(saved ? 'saved' : 'stop') });

    let photo = null, picker = null, newPhoto = false;
    const photoBox = h('div min-h-40');
    const preview = h('canvas mx-auto block max-h-48 max-w-full rounded-sm shadow-md', { 'aria-label': 'Straightened preview' });
    const replace = h('input hidden', { type: 'file', accept: 'image/*' });

    const refreshPreview = () => {
      if (!photo || !picker) { preview.style.display = 'none'; return; }
      const ratio = f.w > 0 && f.h > 0 ? f.w / f.h : 0.8;
      const { w, h: hh } = outSize(ratio, 1, 260);
      const c = straighten(photo, picker.quad, w, hh);
      preview.width = c.width; preview.height = c.height;
      preview.getContext('2d').drawImage(c, 0, 0);
      preview.style.display = 'block';
    };

    async function setPhoto(src, quad) {
      fill(photoBox, h('p p-6 text-center text-text-muted', 'Loading photo…'));
      try {
        photo = await loadCanvas(src, CONFIG.photoMaxPx);
      } catch (e) {
        fill(photoBox, h('p text-danger', `Could not read that image: ${e.message}`));
        return;
      }
      picker?.destroy();
      picker = quadPicker(photo, quad || defaultQuad(photo.width, photo.height), { onChange: refreshPreview, label: 'frame corner' });
      fill(photoBox, picker.el, h('p mt-2 text-xs text-text-muted', 'Drag anywhere to move the nearest corner. Put each corner on the outside edge of the frame. Arrow keys nudge a focused corner.'));
      refreshPreview();
    }
    replace.onchange = () => { if (replace.files[0]) { newPhoto = true; setPhoto(replace.files[0]); } };

    if (file) { newPhoto = true; await setPhoto(file); }
    else if (f.photo) await setPhoto(imgUrl(project.id, f.photo), f.corners);
    else fill(photoBox, h('div flex h-40 items-center justify-center rounded-md border border-dashed border-border-strong text-sm text-text-muted', 'No photo: shown as a plain frame'));

    const wIn = numInput(f.w, (v) => { f.w = v; refreshPreview(); }, { label: 'Width in cm', min: 1, placeholder: 'width' });
    const hIn = numInput(f.h, (v) => { f.h = v; refreshPreview(); }, { label: 'Height in cm', min: 1, placeholder: 'height' });
    const dropRow = h('div');
    const spreadRow = h('div');
    const hangerSel = h('select input', { 'aria-label': 'Hanger type', onchange: (e) => { f.hanger.type = e.target.value; paintHanger(); } },
      Object.entries(HANGERS).map(([k, v]) => h('option', { value: k, selected: f.hanger.type === k ? 'selected' : null }, v)));
    function paintHanger() {
      const t = f.hanger.type;
      fill(dropRow, t === 'none' ? '' : h('div',
        h('label label', 'Top edge to hanger (cm)'),
        numInput(f.hanger.drop, (v) => { f.hanger.drop = v; }, { label: 'Top edge to hanger', min: 0 }),
        h('p mt-1 text-xs text-text-muted', t === 'wire' ? 'Pull the wire up taut with one finger, then measure from the top of the frame down to the wire.' : 'Measure from the top of the frame down to the hook or D-ring.')));
      fill(spreadRow, t === 'two' ? h('div', h('label label', 'Between the D-rings (cm)'), numInput(f.hanger.spread, (v) => { f.hanger.spread = v; }, { label: 'Distance between D-rings', min: 0 })) : '');
    }
    paintHanger();

    const swatches = h('div flex gap-1.5', SWATCHES.map((c) => h('button h-7 w-7 rounded-full border-2', {
      type: 'button', 'aria-label': `Colour ${c}`, style: { background: c, borderColor: f.color === c ? 'var(--at-text)' : 'transparent' },
      onclick: (e) => { f.color = c; [...swatches.children].forEach((b) => (b.style.borderColor = 'transparent')); e.currentTarget.style.borderColor = 'var(--at-text)'; },
    })));

    const err = h('p text-sm text-danger', { role: 'alert' });
    const saveBtn = btn(isNew ? 'Add frame' : 'Save', 'check', {}, 'btn-primary');
    saveBtn.onclick = async () => {
      if (!(f.w > 0 && f.h > 0)) { err.textContent = 'Enter the width and height in cm.'; return; }
      saveBtn.disabled = true;
      err.textContent = '';
      try {
        if (photo && picker) {
          if (newPhoto || !f.photo) f.photo = await api.upload(project.id, await toBlob(photo));
          f.corners = picker.quad;
          const { w, h: hh } = outSize(f.w, f.h, CONFIG.frameImageMaxPx);
          f.image = await api.upload(project.id, await toBlob(straighten(photo, f.corners, w, hh)));
        }
        f.name = f.name?.trim() || `Frame ${project.frames.length + (isNew ? 1 : 0)}`;
        if (isNew) project.frames.push(f);
        else project.frames[project.frames.findIndex((x) => x.id === f.id)] = f;
        changed();
        saved = true;
        sh.close();
      } catch (e) {
        err.textContent = `Could not save: ${e.message}`;
        saveBtn.disabled = false;
      }
    };

    const del = !isNew && btn('Delete frame', 'trash', {
      onclick: async () => {
        if (!(await confirmSheet('Delete this frame?', 'It is also taken off every layout.'))) return;
        project.frames = project.frames.filter((x) => x.id !== f.id);
        for (const l of project.layouts) l.placements = l.placements.filter((p) => p.fid !== f.id);
        changed();
        saved = true;
        toast('Frame deleted');
        sh.close();
      },
    }, 'btn-danger');

    sh.body.append(h('div grid gap-5 md:grid-cols-[1.4fr_1fr]',
      h('div', photoBox, h('div mt-2 flex gap-2', btn(photo ? 'Replace photo' : 'Add photo', 'camera', { onclick: () => replace.click() }, 'btn-sm'), replace)),
      h('div flex flex-col gap-3',
        h('div', h('label label', 'Name'), h('input input', { value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('div',
          h('label label', 'Outside size (cm)'),
          h('div flex items-center gap-2', wIn, h('span text-text-muted', '×'), hIn),
          h('div mt-1.5 flex flex-wrap gap-1', PRESETS.map(([w, hh]) => h('button chip measure', {
            type: 'button', onclick: () => { f.w = w; f.h = hh; wIn.value = w; hIn.value = hh; refreshPreview(); },
          }, `${w}×${hh}`))),
          h('p mt-1 text-xs text-text-muted', 'Width × height as it will hang. Measure the outside of the moulding.')),
        h('div', h('label label', 'Hanger'), hangerSel),
        dropRow, spreadRow,
        photo ? null : h('div', h('label label', 'Frame colour'), swatches),
        h('div', h('label label', 'Straightened'), preview),
        err,
        h('div mt-auto flex flex-wrap justify-end gap-2', del, saveBtn))));
  });
}
