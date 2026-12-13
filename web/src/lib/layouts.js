// Layout generators. Pure functions: no DOM, all lengths in cm.
// A box is { id, w, h }. A generator returns boxes with x, y (top-left) around (0, 0).
// `arrange` then centres the group on the wall and steps it clear of obstacles.

export const EPS = 1e-6;

export function rng(seed = 1) {
  let a = (Math.floor(seed) * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, R) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const area = (b) => b.w * b.h;
const bySizeDesc = (a, b) => area(b) - area(a) || b.h - a.h || String(a.id).localeCompare(String(b.id));

/** True when rects overlap, or come closer than `gap` (touching at exactly `gap` is fine). */
export function tooClose(a, b, gap = 0) {
  return a.x < b.x + b.w + gap - EPS && b.x < a.x + a.w + gap - EPS && a.y < b.y + b.h + gap - EPS && b.y < a.y + a.h + gap - EPS;
}

export function bbox(rects) {
  if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function centre(rects, keepX = false) {
  const b = bbox(rects);
  const dx = keepX ? 0 : b.x + b.w / 2;
  return rects.map((r) => ({ ...r, x: r.x - dx, y: r.y - b.y - b.h / 2 }));
}

function ordered(boxes, order, R) {
  if (order === 'size') return [...boxes].sort(bySizeDesc);
  if (order === 'given') return [...boxes];
  return shuffle(boxes, R);
}

/** Rows and columns; each frame centred in its cell (or aligned to the cell's top/bottom). */
function grid(boxes, { gap, cols, align = 'center', order = 'mixed', uniform = false }, R) {
  const list = ordered(boxes, order, R);
  const n = list.length;
  const c = Math.max(1, Math.min(n, Math.round(cols) || Math.ceil(Math.sqrt(n * 1.4))));
  const rows = Math.ceil(n / c);
  const colW = Array(c).fill(0), rowH = Array(rows).fill(0);
  list.forEach((b, i) => {
    colW[i % c] = Math.max(colW[i % c], b.w);
    rowH[Math.floor(i / c)] = Math.max(rowH[Math.floor(i / c)], b.h);
  });
  if (uniform) {
    const mw = Math.max(...colW), mh = Math.max(...rowH);
    colW.fill(mw); rowH.fill(mh);
  }
  const xs = [0], ys = [0];
  for (let i = 1; i < c; i++) xs[i] = xs[i - 1] + colW[i - 1] + gap;
  for (let i = 1; i < rows; i++) ys[i] = ys[i - 1] + rowH[i - 1] + gap;
  // The last row is centred when it is short.
  const lastCount = n - (rows - 1) * c;
  const fullW = xs[c - 1] + colW[c - 1];
  let lastShift = 0;
  if (lastCount < c && rows > 1) {
    const lastW = xs[lastCount - 1] + colW[lastCount - 1];
    lastShift = (fullW - lastW) / 2;
  }
  return list.map((b, i) => {
    const ci = i % c, ri = Math.floor(i / c);
    const x = xs[ci] + (colW[ci] - b.w) / 2 + (ri === rows - 1 ? lastShift : 0);
    const y = align === 'top' ? ys[ri] : align === 'bottom' ? ys[ri] + rowH[ri] - b.h : ys[ri] + (rowH[ri] - b.h) / 2;
    return { ...b, x, y };
  });
}

/** One line, centred on a common line or aligned on top or bottom edges. */
function row(boxes, { gap, align = 'center', order = 'mixed' }, R) {
  const list = ordered(boxes, order, R);
  const H = Math.max(...list.map((b) => b.h));
  let x = 0;
  return list.map((b) => {
    const y = align === 'top' ? 0 : align === 'bottom' ? H - b.h : (H - b.h) / 2;
    const r = { ...b, x, y };
    x += b.w + gap;
    return r;
  });
}

/** Stack boxes into k columns, balancing column heights. Returns [{ items, w, h }]. */
function balanceColumns(list, k, gap) {
  const cols = Array.from({ length: k }, () => ({ items: [], h: -gap, w: 0 }));
  for (const b of [...list].sort((a, c) => c.h - a.h || bySizeDesc(a, c))) {
    const col = cols.reduce((best, c) => (c.h < best.h ? c : best));
    col.items.push(b);
    col.h += b.h + gap;
    col.w = Math.max(col.w, b.w);
  }
  return cols.filter((c) => c.items.length);
}

/** Tallest column in the middle, then alternating right and left. */
function centreOut(cols) {
  const sorted = [...cols].sort((a, b) => b.h - a.h);
  const out = [];
  sorted.forEach((c, i) => (i % 2 ? out.unshift(c) : out.push(c)));
  return out;
}

/** Salon columns: frames stacked in columns, each column centred on the hang line. */
function columns(boxes, { gap, cols, order = 'mixed' }, R) {
  const list = ordered(boxes, order, R);
  const k = Math.max(1, Math.min(list.length, Math.round(cols) || Math.round(Math.sqrt(list.length) * 1.3)));
  const cs = centreOut(balanceColumns(list, k, gap));
  const out = [];
  let x = 0;
  for (const c of cs) {
    const items = shuffle(c.items, R);
    let y = -c.h / 2;
    for (const b of items) {
      out.push({ ...b, x: x + (c.w - b.w) / 2, y });
      y += b.h + gap;
    }
    x += c.w + gap;
  }
  return out;
}

/**
 * Salon cluster: the largest frame first, then each next frame goes to the
 * free spot (edge-aligned to a placed frame, exactly `gap` away) that keeps the
 * cluster most compact for the target aspect ratio.
 */
function salon(boxes, { gap, aspect = 1.6, order = 'size' }, R) {
  let list = ordered(boxes, order, R);
  if (order === 'size') {
    // Keep big frames early but let the seed vary similar sizes.
    list = list.map((b, i) => ({ b, k: i + R() * 2.5 })).sort((a, c) => a.k - c.k).map((x) => x.b);
  }
  if (!list.length) return [];
  const placed = [{ ...list[0], x: -list[0].w / 2, y: -list[0].h / 2 }];
  for (const b of list.slice(1)) {
    let best = null;
    for (const p of placed) {
      const xs = [p.x, p.x + (p.w - b.w) / 2, p.x + p.w - b.w];
      const ys = [p.y, p.y + (p.h - b.h) / 2, p.y + p.h - b.h];
      const cands = [
        ...ys.map((y) => ({ x: p.x + p.w + gap, y })),
        ...ys.map((y) => ({ x: p.x - gap - b.w, y })),
        ...xs.map((x) => ({ x, y: p.y - gap - b.h })),
        ...xs.map((x) => ({ x, y: p.y + p.h + gap })),
      ];
      for (const c of cands) {
        const r = { ...b, ...c };
        if (placed.some((q) => tooClose(r, q, gap))) continue;
        const bb = bbox([...placed, r]);
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        const score = Math.max(bb.w / aspect, bb.h) + 0.08 * Math.hypot(cx / aspect, cy) + R() * gap * 0.6;
        if (!best || score < best.score) best = { r, score };
      }
    }
    placed.push(best.r);
  }
  return placed;
}

/**
 * Spiral: largest frame in the middle; each next frame takes the free spot
 * (one gap from a placed frame) that is closest to the centre and just past
 * the previous frame in the turning direction, so the hang winds outward.
 */
function spiral(boxes, { gap, spin = 'clockwise', order = 'size' }, R) {
  const list = order === 'size' ? [...boxes].sort(bySizeDesc) : ordered(boxes, order, R);
  if (!list.length) return [];
  const placed = [{ ...list[0], x: -list[0].w / 2, y: -list[0].h / 2 }];
  const turn = spin === 'counter' ? -1 : 1;
  const unit = list.reduce((a, b) => a + Math.sqrt(b.w * b.h), 0) / list.length;
  const fracs = [0, 0.25, 0.5, 0.75, 1];
  let prev = R() * Math.PI * 2;
  for (const b of list.slice(1)) {
    let best = null;
    for (const p of placed) {
      const xs = fracs.map((t) => p.x + (p.w - b.w) * t);
      const ys = fracs.map((t) => p.y + (p.h - b.h) * t);
      const cands = [
        ...ys.map((y) => ({ x: p.x + p.w + gap, y })),
        ...ys.map((y) => ({ x: p.x - gap - b.w, y })),
        ...xs.map((x) => ({ x, y: p.y - gap - b.h })),
        ...xs.map((x) => ({ x, y: p.y + p.h + gap })),
      ];
      for (const c of cands) {
        const r = { ...b, ...c };
        if (placed.some((q) => tooClose(r, q, gap))) continue;
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        const ang = Math.atan2(cy, cx);
        let adv = (((ang - prev) * turn) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        if (adv < 0.15) adv += 2 * Math.PI; // never stack straight on top of the last one
        const score = Math.hypot(cx, cy) + adv * unit * 0.9 + R() * 0.5;
        if (!best || score < best.score) best = { r, score, ang };
      }
    }
    placed.push(best.r);
    prev = best.ang;
  }
  return placed;
}

/**
 * Tight offset cluster: frames packed close around the centre with a small gap,
 * deliberately staggered so edges don't line up into rows or columns.
 */
function offset(boxes, { gap, aspect = 1.3, order = 'size' }, R) {
  let list = ordered(boxes, order, R);
  if (order === 'size') list = list.map((b, i) => ({ b, k: i + R() * 3 })).sort((a, c) => a.k - c.k).map((x) => x.b);
  if (!list.length) return [];
  const placed = [{ ...list[0], x: -list[0].w / 2, y: -list[0].h / 2 }];
  const fracs = [0.2, 0.35, 0.5, 0.65, 0.8];
  for (const b of list.slice(1)) {
    let best = null;
    for (const p of placed) {
      // Slide along each side of a placed frame, overlapping its edge by a fraction.
      const xs = fracs.map((t) => p.x + p.w * t - b.w * (1 - t));
      const ys = fracs.map((t) => p.y + p.h * t - b.h * (1 - t));
      const cands = [
        ...ys.map((y) => ({ x: p.x + p.w + gap, y })),
        ...ys.map((y) => ({ x: p.x - gap - b.w, y })),
        ...xs.map((x) => ({ x, y: p.y - gap - b.h })),
        ...xs.map((x) => ({ x, y: p.y + p.h + gap })),
      ];
      for (const c of cands) {
        const r = { ...b, ...c };
        if (placed.some((q) => tooClose(r, q, gap))) continue;
        const bb = bbox([...placed, r]);
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        // Penalise edges that line up with an existing edge: that is what makes rows and columns.
        let aligned = 0;
        for (const q of placed) {
          if (Math.abs(q.x - r.x) < 0.5 || Math.abs(q.x + q.w - r.x - r.w) < 0.5) aligned++;
          if (Math.abs(q.y - r.y) < 0.5 || Math.abs(q.y + q.h - r.y - r.h) < 0.5) aligned++;
        }
        const score = Math.max(bb.w / aspect, bb.h) + 0.35 * Math.hypot(cx / aspect, cy) + aligned * (gap + 4) + R() * gap;
        if (!best || score < best.score) best = { r, score };
      }
    }
    placed.push(best.r);
  }
  return placed;
}

/** Mirror image about a vertical axis: largest in the middle, similar-sized pairs left and right. */
function symmetric(boxes, { gap, cols }, R) {
  const list = [...boxes].sort(bySizeDesc);
  if (!list.length) return [];
  const middle = [list[0]];
  const rest = list.slice(1);
  if (rest.length % 2) middle.push(rest.pop());
  const pairs = [];
  for (let i = 0; i < rest.length; i += 2) {
    const [a, b] = [rest[i], rest[i + 1]];
    pairs.push({ id: `pair${i}`, a, b, w: Math.max(a.w, b.w), h: Math.max(a.h, b.h) });
  }
  const out = [];
  const midW = Math.max(...middle.map((b) => b.w));
  const midH = middle.reduce((s, b) => s + b.h, 0) + gap * (middle.length - 1);
  let y = -midH / 2;
  for (const b of middle) {
    out.push({ ...b, x: -b.w / 2, y });
    y += b.h + gap;
  }
  if (pairs.length) {
    // Columns per side: from `cols` (both sides together), else about sqrt(pairs / 1.5) to stay compact.
    const k = Math.max(1, Math.min(pairs.length, Math.round(cols / 2) || Math.round(Math.sqrt(pairs.length / 1.5))));
    const cs = balanceColumns(shuffle(pairs, R), k, gap).sort((a, b) => b.h - a.h);
    let x = midW / 2 + gap;
    for (const c of cs) {
      let yy = -c.h / 2;
      for (const p of c.items) {
        const cx = x + c.w / 2, cy = yy + p.h / 2;
        out.push({ ...p.a, x: cx - p.a.w / 2, y: cy - p.a.h / 2 });
        out.push({ ...p.b, x: -cx - p.b.w / 2, y: cy - p.b.h / 2 });
        yy += p.h + gap;
      }
      x += c.w + gap;
    }
  }
  return out;
}

/** Frames climb along a slope, for a staircase wall. */
function staircase(boxes, { gap, rise = 17, run = 28, direction = 'up-right', order = 'given' }, R) {
  const list = ordered(boxes, order, R);
  const slope = (rise / run) * (direction === 'up-left' ? -1 : 1);
  let x = 0;
  return list.map((b) => {
    const cx = x + b.w / 2;
    const r = { ...b, x, y: -slope * cx - b.h / 2 };
    x += b.w + gap;
    return r;
  });
}

export const GENERATORS = {
  salon: { label: 'Salon cluster', fn: salon, options: ['gap', 'aspect', 'seed'] },
  offset: { label: 'Tight offset', fn: offset, options: ['gap', 'aspect', 'seed'], defaults: { gap: 3, aspect: '1' } },
  spiral: { label: 'Spiral', fn: spiral, options: ['gap', 'spin', 'seed'], defaults: { gap: 4 } },
  columns: { label: 'Salon columns', fn: columns, options: ['gap', 'cols', 'seed'] },
  grid: { label: 'Grid', fn: grid, options: ['gap', 'cols', 'align', 'uniform', 'order', 'seed'] },
  row: { label: 'Single row', fn: row, options: ['gap', 'align', 'order', 'seed'] },
  symmetric: { label: 'Symmetric', fn: symmetric, options: ['gap', 'cols', 'seed'] },
  staircase: { label: 'Staircase', fn: staircase, options: ['gap', 'direction', 'order', 'seed'] },
};

/** Generate a layout and return group-relative boxes centred on (0, 0). */
export function generate(kind, boxes, opts = {}) {
  const g = GENERATORS[kind];
  if (!g) throw new Error(`unknown layout ${kind}`);
  if (!boxes.length) return [];
  const R = rng(opts.seed ?? 1);
  // A symmetric hang keeps its mirror axis (x = 0) on the centre line.
  return centre(g.fn(boxes, { gap: 6, ...opts }, R), kind === 'symmetric');
}

/**
 * Put a generated group on the wall, centred on (cx, cy), then move it as little
 * as possible so no frame overlaps an obstacle. Returns { boxes, moved, blocked }.
 * `blocked` is true when no clear spot was found (the centred position is kept);
 * `tooBig` when the group is wider or taller than the wall.
 */
export function placeOnWall(group, { cx, cy, wallW, wallH, obstacles = [], margin = 2, step = 2 }) {
  const at = (dx, dy) => group.map((b) => ({ ...b, x: b.x + cx + dx, y: b.y + cy + dy }));
  const clear = (rects) => !rects.some((r) => obstacles.some((o) => tooClose(r, o, margin)));
  const first = at(0, 0);
  const bb = bbox(first);
  const tooBig = bb.w > wallW || bb.h > wallH;
  if (clear(first)) return { boxes: first, moved: false, blocked: false, tooBig };
  if (tooBig) return { boxes: first, moved: false, blocked: true, tooBig };
  const maxR = Math.max(wallW, wallH);
  for (let rad = step; rad <= maxR; rad += step) {
    // Candidates on the square ring of this radius, nearest first.
    const ring = [];
    for (let d = -rad; d <= rad; d += step) {
      ring.push([d, -rad], [d, rad]);
      if (Math.abs(d) !== rad) ring.push([-rad, d], [rad, d]);
    }
    ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    for (const [dx, dy] of ring) {
      const inside = bb.x + dx >= 0 && bb.y + dy >= 0 && bb.x + bb.w + dx <= wallW && bb.y + bb.h + dy <= wallH;
      if (!inside) continue;
      const rects = at(dx, dy);
      if (clear(rects)) return { boxes: rects, moved: true, blocked: false };
    }
  }
  return { boxes: first, moved: false, blocked: true, tooBig };
}
