// Ready-made building templates for the Plan: storeys, grid lines, columns, beams, slabs, walls, doors, windows, stairs, roofs and
// rooms, placed in metres. A template is plain data (no database here); loadBuilding in lib/loadbuilding.ts writes it into a project.
import type { Pt } from './model';
import { sizeOf } from './trees';

export type TEl = { s: number; type: string; g: any; key?: string; wall?: string; lib?: 'door' | 'window' | 'column' | 'beam' };
export type Building = { key: string; label: string; group: string; blurb: string; storeys: { name: string; h: number }[]; els: TEl[] };

const WT = 0.2, PT = 0.1, SLAB = 0.2;

export class Draft {
  els: TEl[] = [];
  n = 0;
  constructor(readonly storeys: { name: string; h: number }[]) {}
  h(s: number) { return this.storeys[s].h; }
  wall(s: number, a: Pt, b: Pt, t = WT, core = false): string { const key = `w${this.n++}`; this.els.push({ s, type: 'wall', key, g: { start: a, end: b, height: this.h(s), thickness: t, ...(core ? { core: true } : {}) } }); return key; }
  open(s: number, wall: string, type: 'door' | 'window', off: number, w: number) {
    // an opening never sits on top of another: a door replaces windows in its way, a window gives way to anything already there
    const clash = (e: TEl) => e.wall === wall && e.g.offset_m !== undefined && Math.abs(e.g.offset_m - off) < (e.g.width_m + w) / 2 - 0.01;
    if (type === 'window' && this.els.some(clash)) return;
    if (type === 'door') this.els = this.els.filter(e => !(e.lib === 'window' && clash(e)));
    this.els.push({ s, type, wall, lib: type, g: { offset_m: off, width_m: w } });
  }
  // furniture and garden items are plain 'deco' blocks, in the storey's own height scale
  items0(r: [number, number, number, number], z0: number, z1: number, color: string) { this.item(0, r, z0, z1, color); }
  item(s: number, r: [number, number, number, number], z0: number, z1: number, color: string) { this.els.push({ s, type: 'deco', g: { shape: 'box', rect: r, z0, z1, color } }); }
  tree(x: number, y: number, k = 1, kind: 'pine' | 'round' | 'palm' | 'cypress' | 'shrub' = 'round') {
    const z = sizeOf(kind, k), col = { round: '#3f8a3a', pine: '#2b6a3a', palm: '#4a9a3a', cypress: '#2e6a3a', shrub: '#4d9a42' }[kind];
    this.els.push({ s: 0, type: 'deco', g: { shape: 'tree', kind, at: [x, y], r: z.r, z0: 0, z1: z.h, color: col, seed: Math.round(x * 7.3 + y * 3.1 + k * 11) } });
  }
  col(s: number, x: number, y: number, size = 0.3) { this.els.push({ s, type: 'column', lib: 'column', g: { at: [x, y], b: size, h: size, height: this.h(s) } }); }
  beam(s: number, a: Pt, b: Pt) { this.els.push({ s, type: 'beam', lib: 'beam', g: { start: a, end: b } }); }
  slab(s: number, r: [number, number, number, number]) { const H = this.h(s); this.els.push({ s, type: 'slab', g: { rect: r, z0: +(H - SLAB).toFixed(2), z1: H } }); }
  roof(s: number, r: [number, number, number, number], form: 'flat' | 'gable' | 'hip' | 'mono' = 'flat', pitch = 25) {
    const H = this.h(s); this.els.push({ s, type: 'roof', g: { rect: r, z0: H, z1: +(H + SLAB).toFixed(2), ...(form !== 'flat' ? { form, pitch, overhang: 0.4 } : {}) } });
  }
  stair(s: number, r: [number, number, number, number]) { this.els.push({ s, type: 'stair', g: { rect: r, z0: 0, z1: this.h(s) } }); }
  zone(s: number, r: [number, number, number, number], name: string) { this.els.push({ s, type: 'zone', g: { rect: r, poly: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], name } }); }
  grid(a: Pt, b: Pt, label: string) { this.els.push({ s: -1, type: 'grid', g: { start: a, end: b, label } }); }
  // a partition with an optional door at the given offset
  part(s: number, a: Pt, b: Pt, doorAt?: number, t = PT) { const k = this.wall(s, a, b, t); if (doorAt !== undefined) this.open(s, k, 'door', doorAt, 0.9); return k; }
  // four outer walls round a rectangle; returns their keys (south, east, north, west)
  box(s: number, r: [number, number, number, number], core = false, t = WT): string[] {
    const [x0, y0, x1, y1] = r;
    return [this.wall(s, [x0, y0], [x1, y0], t, core), this.wall(s, [x1, y0], [x1, y1], t, core), this.wall(s, [x1, y1], [x0, y1], t, core), this.wall(s, [x0, y1], [x0, y0], t, core)];
  }
  grids(nx: number, ny: number, bx: number, by: number) {
    const W = nx * bx, D = ny * by;
    for (let i = 0; i <= nx; i++) this.grid([i * bx, -1.5], [i * bx, D + 1.5], String(i + 1));
    for (let j = 0; j <= ny; j++) this.grid([-1.5, j * by], [W + 1.5, j * by], String.fromCharCode(65 + j));
  }
  // a wall lying wholly on top of a longer collinear wall on the same storey is a duplicate (it z-fights in 3D):
  // drop it and hand its openings to the wall underneath, unless that wall already has an opening there
  dedupe() {
    const walls = () => this.els.filter(e => e.type === 'wall');
    for (const b of walls()) {
      const [bx0, by0] = b.g.start, [bx1, by1] = b.g.end, bl = Math.hypot(bx1 - bx0, by1 - by0);
      for (const a of walls()) {
        if (a === b || a.s !== b.s) continue;
        const [ax0, ay0] = a.g.start, [ax1, ay1] = a.g.end, al = Math.hypot(ax1 - ax0, ay1 - ay0); if (al < bl - 1e-6) continue;
        const ux = (ax1 - ax0) / al, uy = (ay1 - ay0) / al, off = (x: number, y: number) => (x - ax0) * ux + (y - ay0) * uy, perp = (x: number, y: number) => Math.abs((x - ax0) * uy - (y - ay0) * ux);
        if (perp(bx0, by0) > 0.03 || perp(bx1, by1) > 0.03) continue;
        const o0 = off(bx0, by0), o1 = off(bx1, by1), lo = Math.min(o0, o1), hi = Math.max(o0, o1);
        if (lo < -0.03 || hi > al + 0.03 || (a.g.thickness ?? 0) + 0.001 < (b.g.thickness ?? 0) - 0.06) continue;
        const mine = this.els.filter(o => o.wall === b.key), theirs = this.els.filter(o => o.wall === a.key);
        for (const o of mine) {
          const c = o0 <= o1 ? lo + o.g.offset_m : hi - o.g.offset_m, w = o.g.width_m;
          if (theirs.some(t => Math.abs(t.g.offset_m - c) < (t.g.width_m + w) / 2 + 0.05)) { this.els.splice(this.els.indexOf(o), 1); continue; }
          o.wall = a.key; o.g = { ...o.g, offset_m: +c.toFixed(3) };
        }
        this.els.splice(this.els.indexOf(b), 1); break;
      }
    }
    // a window with another wall running into it is bricked up by that wall: drop it
    for (const o of this.els.filter(e => e.lib === 'window')) {
      const w = this.els.find(e => e.key === o.wall); if (!w) continue;
      const [x0, y0] = w.g.start, [x1, y1] = w.g.end, L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      const hit = this.els.some(v => v.type === 'wall' && v !== w && v.s === w.s && [v.g.start, v.g.end].some((p: Pt) => {
        const t = (p[0] - x0) * ux + (p[1] - y0) * uy, perp = Math.abs((p[0] - x0) * uy - (p[1] - y0) * ux);
        return perp <= (w.g.thickness + v.g.thickness) / 2 + 0.05 && t > o.g.offset_m - o.g.width_m / 2 - 0.05 && t < o.g.offset_m + o.g.width_m / 2 + 0.05;
      }));
      if (hit) this.els.splice(this.els.indexOf(o), 1);
    }
  }
  done(b: Omit<Building, 'els' | 'storeys'>): Building { this.dedupe(); return { ...b, storeys: this.storeys, els: this.els }; }
}

const rows = (n: number, name: string) => Array.from({ length: n }, (_, i) => ({ name: i === 0 ? 'Ground floor' : `${name} ${i}`, h: 0 }));

type Framed = { key: string; label: string; blurb: string; nx: number; ny: number; bx: number; by: number; n: number; h: number; col: number; walls: boolean; corridor?: boolean; core?: boolean; use: [string, string]; ramp?: boolean; stairs?: boolean };
function framed(o: Framed): Building {
  const storeys = rows(o.n, 'Level').map(x => ({ ...x, h: o.h }));
  const d = new Draft(storeys), W = o.nx * o.bx, D = o.ny * o.by;
  d.grids(o.nx, o.ny, o.bx, o.by);
  const coreW = o.core ? 6 : 0, coreD = 5, cx0 = W - coreW, cy0 = (D - coreD) / 2;
  for (let s = 0; s < o.n; s++) {
    for (let i = 0; i <= o.nx; i++) for (let j = 0; j <= o.ny; j++) d.col(s, i * o.bx, j * o.by, o.col);
    for (let j = 0; j <= o.ny; j++) for (let i = 0; i < o.nx; i++) d.beam(s, [i * o.bx, j * o.by], [(i + 1) * o.bx, j * o.by]);
    for (let i = 0; i <= o.nx; i++) for (let j = 0; j < o.ny; j++) d.beam(s, [i * o.bx, j * o.by], [i * o.bx, (j + 1) * o.by]);
    d.slab(s, [0, 0, W, D]);
    if (o.walls) {
      const [south, east, north, west] = d.box(s, [0, 0, W, D]);
      for (let i = 0; i < o.nx; i++) { const off = i * o.bx + o.bx / 2; d.open(s, south, 'window', off, 1.5); d.open(s, north, 'window', off, 1.5); }
      if (s === 0) d.open(0, south, 'door', Math.floor(o.nx / 2) * o.bx + o.bx / 2, 1.8);
      for (let j = 0; j < o.ny; j++) { d.open(s, east, 'window', j * o.by + o.by / 2, 1.5); d.open(s, west, 'window', j * o.by + o.by / 2, 1.5); }
      if (o.corridor && o.ny >= 2) {
        const ya = D / 2 - 1.0, yb = D / 2 + 1.0, xe = o.core ? cx0 : W;
        const a = d.wall(s, [0, ya], [xe, ya], PT), b = d.wall(s, [0, yb], [xe, yb], PT);
        for (let i = 0; i < o.nx; i++) { if ((i + 1) * o.bx > xe + 0.01) break; d.open(s, a, 'door', i * o.bx + o.bx / 2, 0.9); d.open(s, b, 'door', i * o.bx + o.bx / 2, 0.9); }
        for (let i = 1; i < o.nx; i++) { const x = i * o.bx; if (x >= xe) break; d.wall(s, [x, 0], [x, ya], PT); d.wall(s, [x, yb], [x, D], PT); }
        for (let i = 0; i < o.nx; i++) { const x1 = Math.min((i + 1) * o.bx, xe); if (i * o.bx >= xe) break; d.zone(s, [i * o.bx + 0.1, 0.1, x1 - 0.1, ya - 0.1], `${o.use[0]} ${i + 1}`); d.zone(s, [i * o.bx + 0.1, yb + 0.1, x1 - 0.1, D - 0.1], `${o.use[0]} ${o.nx + i + 1}`); }
        d.zone(s, [0.1, ya + 0.1, xe - 0.1, yb - 0.1], 'Corridor');
      } else if (o.ny >= 1) d.zone(s, [0.2, 0.2, (o.core ? cx0 : W) - 0.2, D - 0.2], o.use[1]);
    }
    if (o.core) {
      d.box(s, [cx0, cy0, W, cy0 + coreD], true, 0.25);
      d.stair(s, [cx0 + 0.3, cy0 + 0.3, W - 3.2, cy0 + coreD - 0.3]);
      d.zone(s, [W - 3.0, cy0 + 0.3, W - 0.3, cy0 + 2.6], 'Lift');
    } else if (o.stairs) d.stair(s, [W - o.bx + 0.5, 0.5, W - 0.5, 3.4]);
  }
  d.roof(o.n - 1, [-0.2, -0.2, W + 0.2, D + 0.2]);
  if (o.ramp) d.stair(0, [-6, 0.5, -0.5, D - 0.5]);
  return d.done({ key: o.key, label: o.label, group: 'Framed buildings', blurb: o.blurb });
}


// ---- furniture, so a template looks lived in ----
const WOOD = '#8a5a2b', SOFA = '#4a6a8a', WHITE = '#f3f1ec', STEEL = '#b9c0c6';
function bed(d: Draft, s: number, x: number, y: number) { d.item(s, [x, y, x + 1.6, y + 2.0], 0, 0.4, WOOD); d.item(s, [x + 0.03, y + 0.03, x + 1.57, y + 1.97], 0.4, 0.58, '#e6dfd2'); d.item(s, [x + 0.1, y + 0.08, x + 0.75, y + 0.5], 0.58, 0.66, WHITE); d.item(s, [x + 0.85, y + 0.08, x + 1.5, y + 0.5], 0.58, 0.66, WHITE); d.item(s, [x - 0.45, y, x - 0.05, y + 0.4], 0, 0.5, WOOD); d.item(s, [x + 1.65, y, x + 2.05, y + 0.4], 0, 0.5, WOOD); }
function wardrobe(d: Draft, s: number, x: number, y: number, w = 1.5) { d.item(s, [x, y, x + w, y + 0.6], 0, 2.0, '#74482a'); d.item(s, [x + w / 2 - 0.01, y - 0.02, x + w / 2 + 0.01, y], 0.2, 1.8, '#3f2a18'); }
function bath(d: Draft, s: number, x0: number, x1: number) { d.item(s, [x0 + 0.2, 0.3, x0 + 1.9, 1.0], 0, 0.55, WHITE); d.item(s, [x0 + 0.3, 0.4, x0 + 1.8, 0.9], 0.45, 0.5, '#bcdff0'); d.item(s, [x1 - 1.0, 3.6, x1 - 0.4, 4.1], 0, 0.85, WHITE); d.item(s, [x0 + 0.3, 3.5, x0 + 0.8, 4.1], 0, 0.42, WHITE); d.item(s, [x0 + 0.3, 3.9, x0 + 0.8, 4.2], 0.42, 0.9, WHITE); }
function lounge(d: Draft, s: number, x0: number, y1: number) { d.item(s, [x0 + 0.4, y1 - 1.2, x0 + 2.7, y1 - 0.3], 0, 0.45, SOFA); d.item(s, [x0 + 0.4, y1 - 0.5, x0 + 2.7, y1 - 0.3], 0.45, 0.95, SOFA); d.item(s, [x0 + 0.4, y1 - 3.0, x0 + 1.3, y1 - 1.4], 0, 0.45, SOFA); d.item(s, [x0 + 1.5, y1 - 2.6, x0 + 2.7, y1 - 1.8], 0, 0.4, WOOD); d.item(s, [x0 + 4.8, y1 - 0.5, x0 + 6.3, y1 - 0.25], 0, 0.5, WOOD); d.item(s, [x0 + 5.0, y1 - 0.4, x0 + 6.1, y1 - 0.3], 0.5, 1.1, '#222'); }
function dining(d: Draft, s: number, x: number, y: number) { d.item(s, [x, y, x + 1.8, y + 1.0], 0.72, 0.78, WOOD); d.item(s, [x + 0.7, y + 0.3, x + 1.1, y + 0.7], 0, 0.72, WOOD); for (const [cx, cy] of [[0.2, -0.45], [1.2, -0.45], [0.2, 1.05], [1.2, 1.05]]) d.item(s, [x + cx, y + cy, x + cx + 0.4, y + cy + 0.4], 0, 0.5, '#6b4a2f'); }
function kitchen(d: Draft, s: number, x0: number, x1: number, yN: number) { d.item(s, [x0 + 0.3, yN - 0.65, x1 - 0.3, yN - 0.05], 0, 0.88, '#d9d4c7'); d.item(s, [x0 + 0.3, yN - 0.7, x1 - 0.3, yN - 0.05], 0.88, 0.92, '#4a4f55'); d.item(s, [x0 + 1.6, yN - 0.55, x0 + 2.3, yN - 0.2], 0.92, 0.95, '#222'); d.item(s, [x1 - 1.4, yN - 0.5, x1 - 0.7, yN - 0.15], 0.92, 0.96, STEEL); d.item(s, [x0 + 0.3, 4.9, x0 + 1.0, 5.6], 0, 1.8, STEEL); d.item(s, [x0 + 1.6, 5.6, x0 + 3.2, 6.4], 0, 0.9, '#d9d4c7'); }
// Furnishes every named room of a template from its name and size, so houses never look empty.
export function furnishZones(d: Draft) {
  for (const z of d.els.filter(e => e.type === 'zone' && e.g.rect && e.g.name)) {
    const [a, b, c, e2] = z.g.rect as number[], x0 = Math.min(a, c), x1 = Math.max(a, c), y0 = Math.min(b, e2), y1 = Math.max(b, e2), w = x1 - x0, h = y1 - y0, n = String(z.g.name), s = z.s, cx = (x0 + x1) / 2;
    if (w < 2.2 || h < 2.2) continue;
    if (/bath|toilet|wc|shower/i.test(n)) { if (w >= 2.6 && h >= 2.4) { d.item(s, [x0 + 0.2, y0 + 0.2, x0 + 1.8, y0 + 0.9], 0, 0.55, WHITE); d.item(s, [x1 - 0.8, y1 - 0.7, x1 - 0.2, y1 - 0.2], 0, 0.85, WHITE); d.item(s, [x0 + 0.3, y1 - 0.8, x0 + 0.8, y1 - 0.2], 0, 0.45, WHITE); } }
    else if (/bed|master|guest|hut/i.test(n) && !/kitchen/i.test(n)) { if (w >= 2.8 && h >= 2.8) { bed(d, s, Math.min(Math.max(cx - 0.8, x0 + 0.6), x1 - 2.2), y0 + 0.3); if (w >= 4) wardrobe(d, s, x1 - 1.9, y1 - 0.8, 1.5); } }
    else if (/kitchen/i.test(n)) { d.item(s, [x0 + 0.2, y1 - 0.8, x1 - 0.2, y1 - 0.2], 0, 0.88, '#d9d4c7'); d.item(s, [x0 + 0.2, y1 - 0.85, x1 - 0.2, y1 - 0.2], 0.88, 0.92, '#4a4f55'); if (w >= 3) d.item(s, [x0 + 0.2, y0 + 0.2, x0 + 0.9, y0 + 0.9], 0, 1.8, STEEL); }
    else if (/dining/i.test(n)) { if (w >= 3 && h >= 3) dining(d, s, cx - 0.9, (y0 + y1) / 2 - 0.5); }
    else if (/living|lounge|majlis|family|sitting|reception|room$/i.test(n)) { if (w >= 3.5 && h >= 3) { d.item(s, [x0 + 0.4, y1 - 1.2, Math.min(x0 + 3.1, x1 - 0.4), y1 - 0.3], 0, 0.45, SOFA); d.item(s, [x0 + 0.4, y1 - 0.5, Math.min(x0 + 3.1, x1 - 0.4), y1 - 0.3], 0.45, 0.95, SOFA); d.item(s, [x0 + 1.0, y1 - 2.6, Math.min(x0 + 2.4, x1 - 0.6), y1 - 1.8], 0, 0.4, WOOD); } }
    else if (/study|office/i.test(n)) { d.item(s, [x0 + 0.3, y1 - 0.9, x0 + 2.0, y1 - 0.2], 0.72, 0.78, WOOD); d.item(s, [x0 + 0.9, y1 - 1.6, x0 + 1.4, y1 - 1.1], 0, 0.5, '#444'); }
  }
}
function garden(d: Draft, W: number, D: number) {
  d.items0([-5, -5, W + 5, D + 5], -0.08, -0.01, '#86c06b'); d.items0([W - 2.2, D + 0.2, W - 0.8, D + 5], -0.01, 0.02, '#cdbf9f'); d.items0([7.8, D + 0.2, 9.2, D + 5], -0.01, 0.02, '#cdbf9f');
  d.tree(-2.5, 3, 1, 'round'); d.tree(W + 2.8, 2, 1.1, 'round'); d.tree(-2, D + 2.5, 0.8, 'palm'); for (const x of [1.5, 3.5, 5.5, 10]) d.tree(x, -0.9, 0.7, 'shrub');
}
function house(storeysN: 1 | 2): Building {
  const storeys = Array.from({ length: storeysN }, (_, i) => ({ name: i ? 'First floor' : 'Ground floor', h: 3.0 }));
  const d = new Draft(storeys), W = 12, D = 9;
  for (let s = 0; s < storeysN; s++) {
    const [south, east, north, west] = d.box(s, [0, 0, W, D]);
    d.open(s, south, 'window', 2, 1.2); d.open(s, south, 'window', 6, 1.2); d.open(s, south, 'window', 10, 1.2);
    d.open(s, north, 'window', 3, 1.5); d.open(s, north, 'window', 7, 1.5); d.open(s, east, 'window', 2.5, 1.2); d.open(s, west, 'window', 2.5, 1.2);
    if (s === 0) { d.open(0, north, 'door', 8.5, 1.0); d.open(0, south, 'door', 11.3, 0.9); }
    const hall = d.part(s, [0, 4.5], [W, 4.5], undefined);
    [2, 6, 10].forEach(x => d.open(s, hall, 'door', x, 0.9));
    d.part(s, [4, 0], [4, 4.5]); d.part(s, [8, 0], [8, 4.5]);
    if (s === 0 || storeysN === 1) { d.part(s, [7, 4.5], [7, D], 2.0); d.zone(s, [0.2, 4.7, 6.9, D - 0.2], 'Living and dining'); d.zone(s, [7.1, 4.7, W - 0.2, D - 0.2], 'Kitchen'); }
    d.zone(s, [0.2, 0.2, 3.9, 4.3], 'Bedroom 1'); d.zone(s, [4.1, 0.2, 7.9, 4.3], storeysN === 1 ? 'Bedroom 2' : 'Bathroom'); d.zone(s, [8.1, 0.2, W - 0.2, 4.3], storeysN === 1 ? 'Bathroom' : 'Bedroom 2');
    if (storeysN === 2 && s === 0) d.stair(0, [0.3, 5.0, 1.5, 8.7]);
    // furniture room by room
    const sb = (x: number) => { bed(d, s, x + 0.7, 0.35); wardrobe(d, s, x + 2.6, 3.7, 1.2); };
    sb(0); if (storeysN === 1) { sb(4); bath(d, s, 8.1, W - 0.2); } else { bath(d, s, 4.1, 7.9); sb(8); }
    if (s === 0) { lounge(d, s, 0.2, D - 0.2); dining(d, s, 3.9, 5.5); kitchen(d, s, 7.1, W - 0.2, D - 0.2); }
    else { bed(d, s, 3.6, 5.8); wardrobe(d, s, 0.6, D - 0.9, 1.6); d.item(s, [8.2, 7.6, 10.2, 8.4], 0.72, 0.78, WOOD); d.item(s, [8.8, 8.4, 9.3, 8.8], 0, 0.5, '#444'); }
    d.slab(s, [0, 0, W, D]);
  }
  garden(d, W, D);
  d.roof(storeysN - 1, [-0.4, -0.4, W + 0.4, D + 0.4], 'gable', 25);
  return d.done(storeysN === 1 ? { key: 'house-1', label: 'Detached house, 3 bedrooms', group: 'Houses', blurb: '12 x 9 m, gable roof' } : { key: 'house-2', label: 'Two-storey house', group: 'Houses', blurb: '12 x 9 m, two floors and stair' });
}

function shed(key: string, label: string, bays: number, span: number, bay: number, eaves: number, blurb: string, office: boolean): Building {
  const d = new Draft([{ name: 'Ground floor', h: eaves }]), W = bays * bay, D = span;
  d.grids(bays, 1, bay, span);
  for (let i = 0; i <= bays; i++) { d.col(0, i * bay, 0, 0.45); d.col(0, i * bay, D, 0.45); d.beam(0, [i * bay, 0], [i * bay, D]); }
  for (let i = 0; i < bays; i++) { d.beam(0, [i * bay, 0], [(i + 1) * bay, 0]); d.beam(0, [i * bay, D], [(i + 1) * bay, D]); }
  const [south, east, north, west] = d.box(0, [0, 0, W, D], false, 0.15);
  for (let i = 0; i < bays; i++) { d.open(0, north, 'window', i * bay + bay / 2, 2.4); if (i % 2 === 0) d.open(0, south, 'window', i * bay + bay / 2, 2.4); }
  d.open(0, south, 'door', bay * 1.5, 4.5); d.open(0, south, 'door', W - bay * 1.5, 4.5); d.open(0, west, 'door', D / 2, 1.2); d.open(0, east, 'door', D / 2, 4.5);
  if (office) { d.part(0, [0, 6], [bay * 2, 6], bay, 0.15); d.part(0, [bay * 2, 0], [bay * 2, 6], 3, 0.15); d.zone(0, [0.2, 0.2, bay * 2 - 0.2, 5.9], 'Office and welfare'); d.zone(0, [bay * 2 + 0.2, 0.2, W - 0.2, D - 0.2], 'Production floor'); } else d.zone(0, [0.2, 0.2, W - 0.2, D - 0.2], 'Storage hall');
  d.slab(0, [0, 0, W, D]);
  d.roof(0, [-0.5, -0.5, W + 0.5, D + 0.5], 'gable', 10);
  return d.done({ key, label, group: 'Industrial', blurb });
}

function hatchery(): Building {
  const d = new Draft([{ name: 'Ground floor', h: 5 }]), W = 36, D = 24;
  d.grids(6, 4, 6, 6);
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 4; j++) d.col(0, i * 6, j * 6, 0.4);
  for (let j = 0; j <= 4; j++) for (let i = 0; i < 6; i++) d.beam(0, [i * 6, j * 6], [(i + 1) * 6, j * 6]);
  for (let i = 0; i <= 6; i++) for (let j = 0; j < 4; j++) d.beam(0, [i * 6, j * 6], [i * 6, (j + 1) * 6]);
  const [south, east, north, west] = d.box(0, [0, 0, W, D], false, 0.2);
  for (let i = 0; i < 6; i++) d.open(0, north, 'window', i * 6 + 3, 1.5);
  d.open(0, south, 'door', 3, 1.8); d.open(0, south, 'door', 18, 3.6); d.open(0, east, 'door', 12, 3.6);
  // front block (office, lab, feed store) and plant room on the west end; production hall with six tanks
  const fb = d.part(0, [0, 6], [18, 6], 3, 0.15), pr = d.part(0, [6, 6], [6, D], 4, 0.15);
  d.part(0, [6, 0], [6, 6], 3, 0.15); d.part(0, [12, 0], [12, 6], 3, 0.15); void fb; void pr;
  d.zone(0, [0.2, 0.2, 5.9, 5.8], 'Office'); d.zone(0, [6.2, 0.2, 11.9, 5.8], 'Water-quality lab'); d.zone(0, [12.2, 0.2, 17.9, 5.8], 'Feed and chemical store'); d.zone(0, [0.2, 6.2, 5.9, D - 0.2], 'Plant room: pumps, blowers, UV');
  const tank = (x: number, y: number, n: number) => d.zone(0, [x, y, x + 5, y + 5], `Tank T${n}`);
  [[8.5, 8], [15, 8], [21.5, 8], [8.5, 15], [15, 15], [21.5, 15]].forEach(([x, y], i) => tank(x, y, i + 1));
  d.zone(0, [28, 6.5, W - 0.5, D - 0.5], 'Drum filter and biofilter area'); d.zone(0, [18.5, 0.5, W - 0.5, 5.5], 'Loading and dispatch');
  d.slab(0, [0, 0, W, D]); d.roof(0, [-0.5, -0.5, W + 0.5, D + 0.5], 'gable', 8);
  return d.done({ key: 'hatchery', label: 'Hatchery / RAS building', group: 'Industrial', blurb: '36 x 24 m hall, 6 tanks, plant room, lab' });
}

function hall(): Building {
  const d = new Draft([{ name: 'Ground floor', h: 4.5 }]), W = 20, D = 12;
  d.grids(4, 1, 5, D);
  const [south, , north, west] = d.box(0, [0, 0, W, D], false, 0.25);
  for (let i = 0; i < 4; i++) { d.open(0, north, 'window', i * 5 + 2.5, 1.2); d.open(0, south, 'window', i * 5 + 2.5, 1.2); }
  d.open(0, west, 'door', 6, 2.0);
  d.zone(0, [0.3, 0.3, 15.7, D - 0.3], 'Main hall');
  d.part(0, [16, 0], [16, D], undefined, 0.15); const ar = d.wall(0, [16, 6], [W, 6], 0.1); d.open(0, ar, 'door', 2, 0.9);
  d.zone(0, [16.2, 0.3, W - 0.3, 5.9], 'Vestry'); d.zone(0, [16.2, 6.1, W - 0.3, D - 0.3], 'Store');
  d.slab(0, [0, 0, W, D]); d.roof(0, [-0.5, -0.5, W + 0.5, D + 0.5], 'gable', 30);
  return d.done({ key: 'hall', label: 'Church or community hall', group: 'Public', blurb: '20 x 12 m hall with annex, gable roof' });
}

const FR: Framed[] = [
  { key: 'apartments', label: 'Apartment block, ground + 4', blurb: '5 floors, flats either side of a corridor, lift core', nx: 6, ny: 2, bx: 5, by: 6.5, n: 5, h: 3.0, col: 0.4, walls: true, corridor: true, core: true, use: ['Flat', 'Flat'] },
  { key: 'office', label: 'Office block, ground + 5', blurb: '6 floors, open plan, lift and stair core', nx: 6, ny: 3, bx: 8, by: 8, n: 6, h: 3.6, col: 0.5, walls: true, core: true, use: ['Office', 'Open-plan office'] },
  { key: 'hotel', label: 'Hotel, ground + 6', blurb: '7 floors of rooms off a central corridor', nx: 8, ny: 2, bx: 4, by: 6, n: 7, h: 3.2, col: 0.4, walls: true, corridor: true, core: true, use: ['Room', 'Room'] },
  { key: 'school', label: 'School block, ground + 1', blurb: '2 floors of classrooms on a corridor', nx: 8, ny: 2, bx: 7.5, by: 8, n: 2, h: 3.6, col: 0.4, walls: true, corridor: true, stairs: true, use: ['Classroom', 'Classroom'] },
  { key: 'clinic', label: 'Clinic or hospital wing, ground + 2', blurb: '3 floors of wards and consulting rooms', nx: 6, ny: 3, bx: 6, by: 6, n: 3, h: 3.8, col: 0.45, walls: true, corridor: true, core: true, use: ['Ward', 'Ward'] },
  { key: 'retail', label: 'Shop or mall, ground + 1', blurb: '2 floors of open retail space', nx: 6, ny: 4, bx: 8, by: 8, n: 2, h: 4.5, col: 0.5, walls: true, stairs: true, use: ['Retail', 'Retail floor'] },
  { key: 'parking', label: 'Parking garage, ground + 3', blurb: 'Open deck, 4 levels, ramp', nx: 6, ny: 3, bx: 7.5, by: 5.4, n: 4, h: 2.9, col: 0.5, walls: false, ramp: true, stairs: true, use: ['Bay', 'Parking'] },
];

export const BUILDINGS: Building[] = [
  house(1), house(2), ...FR.map(framed),
  shed('warehouse', 'Warehouse', 8, 24, 6, 8, '48 x 24 m portal frame shed, loading doors', false),
  shed('factory', 'Factory with office', 10, 30, 6, 9, '60 x 30 m portal frame, office block, production floor', true),
  hatchery(), hall(),
];
export const BUILDING_GROUPS = Array.from(new Set(BUILDINGS.map(b => b.group)));
