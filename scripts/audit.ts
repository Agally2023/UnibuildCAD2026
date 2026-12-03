import { BUILDINGS } from '../lib/buildings';
import { STYLED } from '../lib/styles';
type Pt = [number, number];
export type Issue = { b: string; s: number; msg: string };
const len = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
// distance from point p to segment ab, plus parameter
function seg(p: Pt, a: Pt, b: Pt) { const L = len(a, b) || 1e-9; const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L); const c = Math.max(0, Math.min(1, t)); return { d: Math.hypot(p[0] - (a[0] + c * (b[0] - a[0])), p[1] - (a[1] + c * (b[1] - a[1]))), t }; }
const boxOverlap = (a: number[], b: number[], m = 0.02) => a[0] < b[2] - m && b[0] < a[2] - m && a[1] < b[3] - m && b[1] < a[3] - m;
export function audit(b: { key: string; els: any[]; storeys: any[] }): Issue[] {
  const out: Issue[] = []; const bad = (s: number, msg: string) => out.push({ b: b.key, s, msg });
  const walls = b.els.filter(e => e.type === 'wall'); const byKey = new Map(walls.map(w => [w.key, w]));
  const ops = b.els.filter(e => e.lib === 'door' || e.lib === 'window');
  // openings
  const perWall = new Map<string, any[]>();
  for (const o of ops) {
    const w = byKey.get(o.wall); if (!w) { bad(o.s, `${o.type} on missing wall ${o.wall}`); continue; }
    const L = len(w.g.start, w.g.end), a = o.g.offset_m - o.g.width_m / 2, z = o.g.offset_m + o.g.width_m / 2;
    if (a < 0.05 || z > L - 0.05) bad(o.s, `${o.type} ${o.wall} spills past wall ends (${a.toFixed(2)}..${z.toFixed(2)} of ${L.toFixed(2)})`);
    (perWall.get(o.wall) ?? perWall.set(o.wall, []).get(o.wall)!).push(o);
  }
  for (const [k, list] of perWall) { list.sort((p, q) => p.g.offset_m - q.g.offset_m); for (let i = 1; i < list.length; i++) if (list[i].g.offset_m - list[i].g.width_m / 2 < list[i - 1].g.offset_m + list[i - 1].g.width_m / 2 - 0.01) bad(list[i].s, `openings overlap on ${k}: ${list[i-1].lib}@${list[i-1].g.offset_m}w${list[i-1].g.width_m} vs ${list[i].lib}@${list[i].g.offset_m}w${list[i].g.width_m}`); }
  // partitions meeting a wall inside an opening span, or openings sitting on a T-junction
  for (const o of ops) {
    const w = byKey.get(o.wall); if (!w) continue; const L = len(w.g.start, w.g.end); const ux = (w.g.end[0] - w.g.start[0]) / L, uy = (w.g.end[1] - w.g.start[1]) / L;
    for (const v of walls) {
      if (v === w || v.s !== w.s) continue;
      for (const p of [v.g.start, v.g.end] as Pt[]) {
        const r = seg(p, w.g.start, w.g.end); if (r.d > Math.max(w.g.thickness, v.g.thickness) / 2 + 0.05) continue;
        const along = r.t * L, lo = o.g.offset_m - o.g.width_m / 2 - v.g.thickness / 2, hi = o.g.offset_m + o.g.width_m / 2 + v.g.thickness / 2;
        if (along > lo && along < hi) bad(o.s, `${o.type} on ${o.wall} blocked by wall ${v.key} joining at ${along.toFixed(2)}m`);
      }
    }
  }
  // wall sanity
  for (const w of walls) {
    if (len(w.g.start, w.g.end) < 0.2) bad(w.s, `wall ${w.key} too short`);
    for (const v of walls) if (v.key > w.key && v.s === w.s) {
      const A = w.g.start, B = w.g.end, C = v.g.start, D = v.g.end;
      if (seg(C, A, B).d < 0.02 && seg(D, A, B).d < 0.02 && Math.abs(seg(C, A, B).t - seg(D, A, B).t) > 0) { const t1 = seg(C, A, B).t, t2 = seg(D, A, B).t; if (Math.min(Math.max(t1, t2), 1) - Math.max(Math.min(t1, t2), 0) > 0.05) bad(w.s, `walls ${w.key} and ${v.key} overlap collinearly`); }
    }
  }
  // roofs vs walls
  const roofs = b.els.filter(e => e.type === 'roof');
  const wallsOf = (s: number) => walls.filter(w => w.s === s);
  for (let st = 0; st <= Math.max(...walls.map(w => w.s), 0); st++) {
    const rs = roofs.filter(r => r.s === st); const ws = wallsOf(st); if (!ws.length || !rs.length) continue;
    if (b.els.some(e => e.s === st && e.type === 'slab')) continue;
    let miss = 0, sample = '';
    for (const w of ws) { const L = len(w.g.start, w.g.end); for (let d = 0; d <= L + 1e-6; d += 0.5) { const p: Pt = [w.g.start[0] + (w.g.end[0] - w.g.start[0]) * d / L, w.g.start[1] + (w.g.end[1] - w.g.start[1]) * d / L]; if (!rs.some(r => p[0] >= r.g.rect[0] - 0.05 && p[0] <= r.g.rect[2] + 0.05 && p[1] >= r.g.rect[1] - 0.05 && p[1] <= r.g.rect[3] + 0.05)) { miss++; sample = `${w.key}@${p.map(n => +n.toFixed(1))}`; } } }
    if (miss) bad(st, `${miss} wall points have no roof above (e.g. ${sample})`);
  }
  const top = Math.max(...b.els.filter(e => e.type === 'wall').map(e => e.s), -1);
  if (top >= 0 && !roofs.some(r => r.s === top) && !b.key.startsWith('open')) bad(top, 'top storey has walls but no roof');
  // storeys with walls must have a slab/roof overhead except the top
  for (let s = 0; s < top; s++) if (wallsOf(s).length && !b.els.some(e => e.s === s && (e.type === 'slab' || e.type === 'roof'))) bad(s, 'no slab above storey');
  // furniture
  const items = b.els.filter(e => e.type === 'deco' && e.g.rect && e.g.shape === 'box' && e.g.z1 > 0.15 && Math.max(e.g.rect[2] - e.g.rect[0], e.g.rect[3] - e.g.rect[1]) < 9);
  for (const it of items) {
    for (const w of wallsOf(it.s)) {
      const t = w.g.thickness / 2; const x0 = Math.min(w.g.start[0], w.g.end[0]) - t, x1 = Math.max(w.g.start[0], w.g.end[0]) + t, y0 = Math.min(w.g.start[1], w.g.end[1]) - t, y1 = Math.max(w.g.start[1], w.g.end[1]) + t;
      if (boxOverlap(it.g.rect, [x0, y0, x1, y1], 0.04) && it.g.z0 < w.g.height * 0.8) { bad(it.s, `furniture [${it.g.rect.map((n: number) => +n.toFixed(2))}] intersects wall ${w.key}`); break; }
    }
  }
  // furniture in a door swing (door width square in front of the opening, either side)
  for (const o of ops.filter(o => o.lib === 'door')) {
    const w = byKey.get(o.wall); if (!w) continue; const L = len(w.g.start, w.g.end); const ux = (w.g.end[0] - w.g.start[0]) / L, uy = (w.g.end[1] - w.g.start[1]) / L;
    const cx = w.g.start[0] + ux * o.g.offset_m, cy = w.g.start[1] + uy * o.g.offset_m, hw = o.g.width_m / 2 + 0.05, r = [cx - hw - Math.abs(uy) * 0.7 + 0, cy - hw - Math.abs(ux) * 0.7, cx + hw + Math.abs(uy) * 0.7, cy + hw + Math.abs(ux) * 0.7];
    const zone = Math.abs(ux) > Math.abs(uy) ? [cx - hw, cy - 0.8, cx + hw, cy + 0.8] : [cx - 0.8, cy - hw, cx + 0.8, cy + hw];
    for (const it of items) if (it.s === o.s && it.g.z0 < 1.5 && boxOverlap(it.g.rect, zone, 0.02)) { bad(o.s, `furniture blocks door on ${o.wall} @${o.g.offset_m} by [${it.g.rect.map((n: number) => +n.toFixed(2))}] z${it.g.z0}-${it.g.z1}`); break; }
  }
  // furniture outside every zone/walls? trees inside footprint
  const all = walls.flatMap(w => [w.g.start, w.g.end]);
  if (all.length) {
    const bb = [Math.min(...all.map((p: Pt) => p[0])), Math.min(...all.map((p: Pt) => p[1])), Math.max(...all.map((p: Pt) => p[0])), Math.max(...all.map((p: Pt) => p[1]))];
    for (const t of b.els.filter(e => e.type === 'deco' && e.g.shape === 'tree')) { const [x, y] = t.g.at; if (x > bb[0] - 0.3 && x < bb[2] + 0.3 && y > bb[1] - 0.3 && y < bb[3] + 0.3) bad(0, `tree at ${x.toFixed(1)},${y.toFixed(1)} inside the building footprint`); }
    for (const it of items.filter(i => i.s > 0 || true)) if (it.g.z0 === 0 && walls.length && it.s === 0) { /* ground items outside the box are garden */ }
  }
  return out;
}
if (require.main === module) {
  const all = [...BUILDINGS, ...STYLED]; let n = 0; const seen = new Set<string>();
  for (const b of all) { if (seen.has(b.key + b.label)) continue; seen.add(b.key + b.label); const is = audit(b as any); n += is.length; for (const i of is) console.log(`${b.key.padEnd(24)} s${i.s} ${i.msg}`); }
  console.log(`${all.length} templates, ${n} issues`);
}
