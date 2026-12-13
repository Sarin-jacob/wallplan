import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homography, apply, invert, warpImageData } from './homography.js';
import { generate, placeOnWall, tooClose, bbox, GENERATORS } from './layouts.js';
import { nails, guideRows, fromFloor } from './hanging.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('homography maps the four corners exactly and inverts', () => {
  const src = [[103, 88], [612, 140], [590, 701], [80, 655]];
  const dst = [[0, 0], [40, 0], [40, 50], [0, 50]];
  const H = homography(src, dst);
  src.forEach((p, i) => { const q = apply(H, p); near(q[0], dst[i][0]); near(q[1], dst[i][1]); });
  const Hi = invert(H);
  const back = apply(Hi, apply(H, [300, 400]));
  near(back[0], 300, 1e-6); near(back[1], 400, 1e-6);
});

test('warp of an identity mapping copies pixels', () => {
  const data = new Uint8ClampedArray(4 * 4 * 4).map((_, i) => (i * 7) % 256);
  const out = warpImageData({ width: 4, height: 4, data }, [1, 0, 0, 0, 1, 0, 0, 0, 1], 4, 4);
  assert.deepEqual([...out.data], [...data]);
});

// 25 frames of mixed real-world sizes, like a box of frames from a cupboard.
const sizes = [[40, 50], [30, 40], [20, 25], [21, 30], [50, 70], [13, 18], [10, 15], [30, 30], [25, 25], [60, 40], [18, 24], [24, 30],
  [15, 20], [35, 28], [42, 30], [20, 20], [70, 50], [28, 35], [12, 12], [45, 60], [16, 21], [30, 45], [22, 28], [18, 18], [33, 48]];
const boxes = sizes.map(([w, h], i) => ({ id: `f${i}`, w, h }));

for (const kind of Object.keys(GENERATORS)) {
  test(`${kind}: every frame placed once, none closer than the gap`, () => {
    const gap = 6;
    const out = generate(kind, boxes, { gap, seed: 7, cols: 5 });
    assert.equal(out.length, boxes.length);
    assert.deepEqual(out.map((b) => b.id).sort(), boxes.map((b) => b.id).sort());
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      assert.ok(!tooClose(out[i], out[j], gap), `${out[i].id} and ${out[j].id} closer than ${gap} cm`);
    }
    const bb = bbox(out);
    if (kind !== 'symmetric') near(bb.x + bb.w / 2, 0, 1e-6);
    near(bb.y + bb.h / 2, 0, 1e-6);
  });
}

test('generators are deterministic for a seed and vary across seeds', () => {
  const a = generate('salon', boxes, { gap: 5, seed: 3 });
  const b = generate('salon', boxes, { gap: 5, seed: 3 });
  const c = generate('salon', boxes, { gap: 5, seed: 4 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('salon cluster keeps the gap exact on at least one neighbour per frame', () => {
  const gap = 5;
  const out = generate('salon', boxes, { gap, seed: 11 });
  for (const r of out) {
    const touching = out.some((q) => q !== r && (
      Math.abs(q.x - (r.x + r.w + gap)) < 1e-6 || Math.abs(r.x - (q.x + q.w + gap)) < 1e-6 ||
      Math.abs(q.y - (r.y + r.h + gap)) < 1e-6 || Math.abs(r.y - (q.y + q.h + gap)) < 1e-6));
    assert.ok(touching, `${r.id} floats with no neighbour at the gap`);
  }
});

test('symmetric places pair centres as mirror images', () => {
  const out = generate('symmetric', boxes.slice(0, 7), { gap: 6, seed: 2 });
  const xs = out.map((b) => b.x + b.w / 2);
  for (const x of xs) assert.ok(xs.some((o) => Math.abs(o + x) < 1e-6), `no mirror for centre ${x}`);
});

test('tight offset staggers edges far more than a grid does', () => {
  const sharedEdges = (out) => {
    let n = 0;
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      if (Math.abs(a.x - b.x) < 0.5) n++;
      if (Math.abs(a.y - b.y) < 0.5) n++;
    }
    return n;
  };
  const off = generate('offset', boxes, { gap: 3, seed: 5 });
  const grid = generate('grid', boxes, { gap: 3, seed: 5, cols: 5, align: 'top' });
  assert.ok(sharedEdges(off) * 2 < sharedEdges(grid), `offset ${sharedEdges(off)} vs grid ${sharedEdges(grid)}`);
  // Close: the cluster is no bigger than the grid of the same frames.
  assert.ok(bbox(off).w * bbox(off).h <= bbox(grid).w * bbox(grid).h * 1.1);
});

test('spiral puts the largest frame in the middle and keeps everything close', () => {
  const out = generate('spiral', boxes, { gap: 4, seed: 2 });
  const big = out[0]; // placed first
  assert.equal(big.w * big.h, Math.max(...boxes.map((x) => x.w * x.h)));
  const bb = bbox(out);
  const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
  assert.ok(Math.hypot(big.x + big.w / 2 - cx, big.y + big.h / 2 - cy) < Math.max(bb.w, bb.h) * 0.25, 'largest frame is near the centre');
  // Every frame touches the cluster: some neighbour within a few cm of the gap.
  for (const r of out) {
    const close = out.some((q) => q !== r && tooClose(r, q, 4 + 2));
    assert.ok(close, `${r.id} drifted away from the spiral`);
  }
});

test('grid aligns tops when asked', () => {
  const out = generate('grid', boxes.slice(0, 6), { gap: 4, cols: 3, align: 'top', order: 'given' });
  near(out[0].y, out[1].y); near(out[1].y, out[2].y);
});

test('placeOnWall centres the group, then steps clear of an obstacle', () => {
  const group = generate('row', [{ id: 'a', w: 40, h: 50 }, { id: 'b', w: 30, h: 40 }], { gap: 6, order: 'given' });
  const wall = { cx: 150, cy: 100, wallW: 300, wallH: 250 };
  const free = placeOnWall(group, wall);
  assert.equal(free.moved, false);
  near(bbox(free.boxes).x + bbox(free.boxes).w / 2, 150);
  const socket = { x: 140, y: 90, w: 10, h: 10 };
  const moved = placeOnWall(group, { ...wall, obstacles: [socket] });
  assert.equal(moved.moved, true);
  assert.equal(moved.blocked, false);
  assert.ok(!moved.boxes.some((b) => tooClose(b, socket, 2)));
  const bb = bbox(moved.boxes);
  assert.ok(bb.x >= 0 && bb.y >= 0 && bb.x + bb.w <= 300 && bb.y + bb.h <= 250);
});

test('nails: wire, two D-rings, rotated and missing info', () => {
  const pl = { fid: 'a', x: 100, y: 40, rot: 0 };
  const wire = nails({ w: 40, h: 50, hanger: { type: 'wire', drop: 8 } }, pl);
  assert.deepEqual(wire.points, [{ x: 120, y: 48 }]);
  const two = nails({ w: 40, h: 50, hanger: { type: 'two', drop: 5, spread: 30 } }, pl);
  assert.deepEqual(two.points, [{ x: 105, y: 45 }, { x: 135, y: 45 }]);
  assert.equal(nails({ w: 40, h: 50, hanger: { type: 'wire', drop: 8 } }, { ...pl, rot: 90 }).points.length, 0);
  assert.equal(nails({ w: 40, h: 50 }, pl).points.length, 0);
});

test('heights are measured from the floor, including the photo offset', () => {
  const wall = { widthCm: 300, heightCm: 200, floorOffsetCm: 30 };
  near(fromFloor(wall, 200), 30);
  near(fromFloor(wall, 0), 230);
  const rows = guideRows(
    [{ id: 'a', w: 40, h: 50, hanger: { type: 'wire', drop: 10 } }, { id: 'b', w: 20, h: 20 }],
    [{ fid: 'b', x: 10, y: 10 }, { fid: 'a', x: 100, y: 50 }],
    wall,
  );
  assert.equal(rows[0].frame.id, 'a', 'larger frame near the middle hangs first');
  near(rows[0].nails[0].fromFloor, 30 + 200 - 60);
  near(rows[0].nails[0].fromLeft, 120);
});
