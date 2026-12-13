// Tiny DOM helpers. h('div card', { onclick }, child, 'text') builds elements.

const SVGNS = 'http://www.w3.org/2000/svg';

function build(ns, spec, attrs, children) {
  // Spec: tag then classes, space separated ('div grid gap-2'), so Tailwind can see every class.
  const [tag, ...classes] = spec.trim().split(/\s+/);
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag || 'div');
  if (classes.length) el.setAttribute('class', classes.join(' '));
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children = [attrs, ...children];
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', [el.getAttribute('class'), v].filter(Boolean).join(' '));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value' && !ns) el.value = v;
    else if (k === 'checked' && !ns) el.checked = !!v;
    else if (k === 'ref') v(el);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const h = (spec, attrs, ...children) => build(null, spec, attrs, children);
export const s = (spec, attrs, ...children) => build(SVGNS, spec, attrs, children);

/** Replace an element's children, skipping null/false (replaceChildren would print "null"). */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export function toast(msg, ms = 2600) {
  const t = h('div toast', { role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

/** Bottom sheet / dialog. Returns { el, body, close }. Escape and the backdrop close it. */
export function sheet({ title, onClose, wide = false } = {}) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const body = h('div flex-1 overflow-auto p-4');
  const panel = h('div sheet', { class: wide ? 'max-w-5xl' : '', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    h('div flex items-center justify-between border-b border-border px-4 py-2',
      h('h2 text-2xl', title || ''),
      h('button btn btn-ghost btn-icon', { onclick: close, 'aria-label': 'Close', html: icon('x') })),
    body);
  const backdrop = h('div sheet-backdrop', { onclick: (e) => { if (e.target === backdrop) close(); } }, panel);
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  return { el: panel, body, close };
}

export function confirmSheet(title, message, okLabel = 'Delete') {
  return new Promise((resolve) => {
    let answered = false;
    const sh = sheet({ title, onClose: () => { if (!answered) resolve(false); } });
    sh.body.append(
      h('p mb-4 text-text-muted', message),
      h('div flex justify-end gap-2',
        h('button btn', { onclick: () => sh.close() }, 'Cancel'),
        h('button btn btn-danger', { onclick: () => { answered = true; resolve(true); sh.close(); } }, okLabel)),
    );
  });
}

// Icons: 24px, stroke = currentColor. Drawn for Wallplan.
const P = {
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
  frame: 'M4 6h16v14H4zM7 9h10v8H7zM12 2L8 6M12 2l4 4',
  wall: 'M3 4h18v16H3zM3 9h18M3 14h18M9 4v5M15 9v5M9 14v6',
  plan: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  compare: 'M3 4h8v16H3zM13 4h8v16h-8z',
  wand: 'M4 20L15 9M14 4v2M18 6l-1.5 1.5M20 10h-2M10 6H8M17 13l-1.5-1.5',
  shuffle: 'M3 7h4c4 0 6 10 10 10h4M3 17h4c1.5 0 2.7-1.4 3.7-3M14.3 10c1-1.6 2.2-3 3.7-3h3M18 4l3 3-3 3M18 14l3 3-3 3',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 017.5-2',
  rotate: 'M20 12a8 8 0 11-2.3-5.7M20 4v5h-5',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  print: 'M7 9V3h10v6M6 18H4v-8h16v8h-2M7 14h10v7H7z',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  back: 'M15 5l-7 7 7 7',
  check: 'M5 12l5 5 9-10',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-4',
  redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 000 10h4',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  zoomIn: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4M11 8v6M8 11h6',
  zoomOut: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4M8 11h6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9.5a1.5 1.5 0 100-.01',
  pin: 'M12 21s-6-6-6-11a6 6 0 0112 0c0 5-6 11-6 11zM12 12a2 2 0 100-4 2 2 0 000 4z',
  square: 'M5 5h14v14H5z',
  dot: 'M12 14a2 2 0 100-4 2 2 0 000 4z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z',
  hand: 'M8 13V5.5a1.5 1.5 0 013 0V12M11 11V4.5a1.5 1.5 0 013 0V12M14 11.5V6.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L3 14.6a1.5 1.5 0 012.5-1.7L8 15',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export function icon(name, cls = 'h-4.5 w-4.5') {
  return `<svg class="${cls} shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || ''}"/></svg>`;
}

/** Button with an icon and optional text. */
export function btn(label, iconName, attrs = {}, variant = '') {
  return h(`button btn ${variant}`, { type: 'button', ...attrs, title: attrs.title || label, 'aria-label': attrs['aria-label'] || label },
    iconName ? h('span', { html: icon(iconName) }) : null,
    attrs.iconOnly ? null : h('span', label));
}

/** Logo mark from the Salon theme. */
export const MARK = `<svg viewBox="0 0 24 24" class="h-7 w-7" aria-hidden="true"><path d="M12 1.5L5 6M12 1.5L19 6" style="stroke:var(--at-ink);stroke-width:1;fill:none"/><circle cx="12" cy="1.6" r="1.3" style="fill:var(--at-accent)"/><rect x="2" y="6" width="20" height="17" rx="1" style="fill:var(--at-primary)"/><rect x="5" y="9" width="14" height="11" style="fill:var(--at-surface)"/><path d="M5 20L10 13.5L13 17L15.5 14.5L19 20Z" style="fill:var(--at-accent)"/></svg>`;

export function numInput(value, onchange, attrs = {}) {
  return h('input input input-num min-w-0', {
    type: 'number', inputmode: 'decimal', step: attrs.step || '0.1', min: attrs.min, max: attrs.max,
    value: value ?? '', placeholder: attrs.placeholder, 'aria-label': attrs.label,
    onchange: (e) => { const v = parseFloat(e.target.value); onchange(Number.isFinite(v) ? v : null); },
  });
}
