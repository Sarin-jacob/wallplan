// Where the nails go. Wall coordinates: x from the wall's left edge, y down from
// the top of the wall image, in cm. `floorOffsetCm` is how far the bottom edge of
// the wall image sits above the floor (0 when the photo area ends at the floor).

export const HANGERS = {
  none: 'No hanger info',
  wire: 'Wire (one nail)',
  one: 'One hook or sawtooth',
  two: 'Two D-rings (two nails)',
};

/** Size of a placed frame as it sits on the wall (rotation swaps width and height). */
export function placedSize(frame, pl) {
  return pl?.rot ? { w: frame.h, h: frame.w } : { w: frame.w, h: frame.h };
}

export function fromFloor(wall, y) {
  return (wall.floorOffsetCm || 0) + wall.heightCm - y;
}

/**
 * Nail points for one placed frame, or a reason there are none.
 * `drop` is from the top edge of the frame down to where the hanger sits when
 * pulled taut (for a wire: lift it with a finger to the nail position and measure).
 */
export function nails(frame, pl) {
  const hg = frame.hanger || { type: 'none' };
  if (pl.rot) return { points: [], note: 'Turned sideways: measure the hanger again' };
  if (!hg.type || hg.type === 'none' || !(hg.drop >= 0)) return { points: [], note: 'Add hanger info to get nail positions' };
  const cx = pl.x + frame.w / 2, y = pl.y + Number(hg.drop);
  if (hg.type === 'two') {
    const s = Number(hg.spread) || 0;
    if (!(s > 0)) return { points: [], note: 'Add the distance between the D-rings' };
    return { points: [{ x: cx - s / 2, y }, { x: cx + s / 2, y }], note: '' };
  }
  return { points: [{ x: cx, y }], note: '' };
}

/** Rows for the printed guide, anchor first, then outward from the middle of the hang. */
export function guideRows(frames, placements, wall) {
  const byId = new Map(frames.map((f) => [f.id, f]));
  const items = placements.map((pl) => ({ pl, f: byId.get(pl.fid) })).filter((x) => x.f);
  if (!items.length) return [];
  const rects = items.map(({ pl, f }) => ({ ...placedSize(f, pl), x: pl.x, y: pl.y }));
  const x1 = Math.min(...rects.map((r) => r.x)), x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.min(...rects.map((r) => r.y)), y2 = Math.max(...rects.map((r) => r.y + r.h));
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  return items
    .map(({ pl, f }, i) => {
      const s = rects[i];
      const d = Math.hypot(s.x + s.w / 2 - mx, s.y + s.h / 2 - my) - Math.sqrt(s.w * s.h) * 0.25;
      return { pl, f, s, d };
    })
    .sort((a, b) => a.d - b.d)
    .map(({ pl, f, s }, i) => {
      const n = nails(f, pl);
      return {
        n: i + 1,
        frame: f,
        placement: pl,
        size: s,
        left: pl.x,
        topFromFloor: fromFloor(wall, pl.y),
        bottomFromFloor: fromFloor(wall, pl.y + s.h),
        nails: n.points.map((p) => ({ ...p, fromLeft: p.x, fromFloor: fromFloor(wall, p.y) })),
        note: n.note,
      };
    });
}

export const fmt = (v, digits = 1) => (Number.isFinite(v) ? (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits) : '');
