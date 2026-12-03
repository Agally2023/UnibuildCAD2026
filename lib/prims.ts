// Solid primitives for building from scratch (Box, Cylinder, Sphere, Cone, Wedge, Torus): closed triangle meshes, outward facing.
import { outward, type Mesh } from './solid';

// a solid of revolution about Z from a profile of [radius, z] points running bottom to top; radius 0 makes a pole
function lathe(profile: [number, number][], seg: number): Mesh {
  const v: number[] = [], f: number[] = [], ring: number[][] = [];
  for (const [r, z] of profile) {
    if (r < 1e-9) { v.push(0, 0, z); ring.push([v.length / 3 - 1]); continue; }
    const row: number[] = [];
    for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; v.push(r * Math.cos(a), r * Math.sin(a), z); row.push(v.length / 3 - 1); }
    ring.push(row);
  }
  for (let k = 0; k + 1 < ring.length; k++) {
    const a = ring[k], b = ring[k + 1];
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      if (a.length === 1 && b.length === 1) continue;
      if (a.length === 1) f.push(a[0], b[j], b[i]);
      else if (b.length === 1) f.push(a[i], a[j], b[0]);
      else f.push(a[i], a[j], b[j], a[i], b[j], b[i]);
    }
  }
  // flat caps where the profile starts or ends away from the axis
  const cap = (row: number[], z: number, up: boolean) => { if (row.length < 2) return; v.push(0, 0, z); const c = v.length / 3 - 1; for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; if (up) f.push(c, row[i], row[j]); else f.push(c, row[j], row[i]); } };
  cap(ring[0], profile[0][1], false); cap(ring[ring.length - 1], profile[profile.length - 1][1], true);
  return outward({ v, f });
}

export function box(l: number, w: number, h: number): Mesh {
  const v: number[] = [], f: number[] = [];
  for (const z of [0, h]) for (const y of [0, w]) for (const x of [0, l]) v.push(x, y, z);
  const q = (a: number, b: number, c: number, d: number) => f.push(a, b, c, a, c, d);
  q(0, 2, 3, 1); q(4, 5, 7, 6); q(0, 1, 5, 4); q(2, 6, 7, 3); q(0, 4, 6, 2); q(1, 3, 7, 5);
  return outward({ v, f });
}
// a right-angled wedge: a box of l x w x h with the top sloping down along x
export function wedge(l: number, w: number, h: number): Mesh {
  // triangular prism: profile (0,0) (l,0) (0,h) extruded along y
  const v = [0, 0, 0, l, 0, 0, 0, 0, h, 0, w, 0, l, w, 0, 0, w, h];
  const f = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 0, 3, 5, 0, 5, 2];
  return outward({ v, f });
}
export const cylinder = (r: number, h: number, seg = 48): Mesh => lathe([[r, 0], [r, h]], seg);
export const cone = (r1: number, r2: number, h: number, seg = 48): Mesh => lathe([[r1, 0], [r2, h]], seg);
export function sphere(r: number, seg = 40): Mesh {
  const prof: [number, number][] = [];
  const rings = Math.max(8, Math.round(seg / 2));
  for (let i = 0; i <= rings; i++) { const t = -Math.PI / 2 + (i / rings) * Math.PI; prof.push([Math.max(0, r * Math.cos(t)), r + r * Math.sin(t)]); }
  prof[0][0] = 0; prof[prof.length - 1][0] = 0;
  return lathe(prof, seg);
}
export function torus(R: number, r: number, seg = 40): Mesh {
  const v: number[] = [], f: number[] = [], m = 20;
  for (let i = 0; i < seg; i++) for (let j = 0; j < m; j++) { const a = (i / seg) * Math.PI * 2, b = (j / m) * Math.PI * 2, rr = R + r * Math.cos(b); v.push(rr * Math.cos(a), rr * Math.sin(a), r + r * Math.sin(b)); }
  for (let i = 0; i < seg; i++) for (let j = 0; j < m; j++) { const i2 = (i + 1) % seg, j2 = (j + 1) % m, a = i * m + j, b = i2 * m + j, c = i2 * m + j2, d = i * m + j2; f.push(a, b, c, a, c, d); }
  return outward({ v, f });
}
export type PrimShape = 'box' | 'cylinder' | 'sphere' | 'cone' | 'wedge' | 'torus';
export const PRIM_LABEL: Record<PrimShape, string> = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', cone: 'Cone', wedge: 'Wedge', torus: 'Torus' };
// a, b, c: box/wedge length x, width y, height z; cylinder radius a, height c; sphere radius a; cone base radius a, top radius b, height c; torus ring radius a, tube radius b
export function makePrim(shape: PrimShape, a: number, b: number, c: number): Mesh {
  switch (shape) {
    case 'box': return box(a, b, c);
    case 'wedge': return wedge(a, b, c);
    case 'cylinder': return cylinder(a, c);
    case 'cone': return cone(a, b, c);
    case 'sphere': return sphere(a);
    case 'torus': return torus(a, b);
  }
}
