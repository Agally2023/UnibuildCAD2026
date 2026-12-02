import { useMemo } from 'react';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Path, Shape } from 'three';
import { gableInfill, isPitched, roofFaces, roofThickness } from '../lib/roof';
import { beamSec, stairSteps, wallT } from '../lib/model';
import { lookFor } from '../lib/materials';
import Tree from './Tree';
import RealMat from './RealMat';

export type El = { id: string; type: string; geometry: any; library_item_id: string | null; story_id?: string | null };
export type Lib = { id: string; specs: any };
type Pt = [number, number];
// a roof face as a thin prism: the top polygon, the same polygon one thickness lower, and the sides
function prism(face: number[][], t: number) {
  const pos: number[] = [], v = (p: number[], dz = 0) => [p[0], p[2] - dz, p[1]];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  for (let i = 1; i < face.length - 1; i++) { tri(v(face[0]), v(face[i]), v(face[i + 1])); tri(v(face[0], t), v(face[i + 1], t), v(face[i], t)); }
  for (let i = 0; i < face.length; i++) { const a = face[i], b = face[(i + 1) % face.length]; tri(v(a), v(b), v(b, t)); tri(v(a), v(b, t), v(a, t)); }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
const BOX: Record<string, string> = { slab: '#cdd5da', roof: '#b9a99a', stair: '#9aa8b1', foundation: '#8a8f94' };

// One storey of the model as 3D meshes (plan x/y metres -> x, up, z). Shared by native and web scenes.
export default function Model({ els, lib, storeyH, center, real = true }: { els: El[]; lib: Record<string, Lib>; storeyH: number; center: Pt; real?: boolean }) {
  const L = (type: string, g: any) => lookFor(type, g, real);
  const items = useMemo(() => {
    const walls = els.filter(e => e.type === 'wall'), wallById = Object.fromEntries(walls.map(x => [x.id, x]));
    const opens = new Map<string, { type: string; g: any }[]>(); for (const o of els) if ((o.type === 'door' || o.type === 'window') && wallById[o.geometry.wall_id]) opens.set(o.geometry.wall_id, [...(opens.get(o.geometry.wall_id) ?? []), { type: o.type, g: o.geometry }]);
    const seg = (a: Pt, b: Pt) => ({ len: Math.hypot(b[0] - a[0], b[1] - a[1]), ang: -Math.atan2(b[1] - a[1], b[0] - a[0]) });
    const out: JSX.Element[] = [];
    for (const e of els) {
      const g = e.geometry, spec = lib[e.library_item_id ?? '']?.specs ?? {};
      if (e.type === 'wall') {
        const { len, ang } = seg(g.start, g.end), t = wallT(g), H = g.height, mid: [number, number, number] = [(g.start[0] + g.end[0]) / 2, 0, (g.start[1] + g.end[1]) / 2];
        const holes = (opens.get(e.id) ?? []).map(o => { const w = Math.min(o.g.width_m, len), c = Math.min(Math.max(o.g.offset_m, w / 2), len - w / 2), sill = Math.max(0, o.g.sill ?? (o.type === 'door' ? 0 : 0.9)), top = Math.min(H, sill + (o.g.h ?? (o.type === 'door' ? 2.1 : 1.2))); return { a: c - w / 2, b: c + w / 2, sill, top }; }).sort((p, q) => p.a - q.a);
        if (!holes.length) out.push(<mesh castShadow receiveShadow key={e.id} position={[mid[0], H / 2, mid[2]]} rotation={[0, ang, 0]}><boxGeometry args={[len, H, t]} /><RealMat {...L('wall', g)} /></mesh>);
        else {
          // the wall is built round its openings: solid between them, a sill piece under and a head piece over each one
          const pieces: { x0: number; x1: number; z0: number; z1: number }[] = []; let at = 0;
          for (const h of holes) { if (h.a > at + 1e-3) pieces.push({ x0: at, x1: h.a, z0: 0, z1: H }); if (h.sill > 1e-3) pieces.push({ x0: h.a, x1: h.b, z0: 0, z1: h.sill }); if (H - h.top > 1e-3) pieces.push({ x0: h.a, x1: h.b, z0: h.top, z1: H }); at = Math.max(at, h.b); }
          if (len - at > 1e-3) pieces.push({ x0: at, x1: len, z0: 0, z1: H });
          out.push(<group key={e.id} position={mid} rotation={[0, ang, 0]}>{pieces.map((q, i) => <mesh castShadow receiveShadow key={i} position={[(q.x0 + q.x1) / 2 - len / 2, (q.z0 + q.z1) / 2, 0]}><boxGeometry args={[q.x1 - q.x0, q.z1 - q.z0, t]} /><RealMat {...L('wall', g)} /></mesh>)}</group>);
        }
      } else if (e.type === 'column') {
        const b = (spec.b_mm ?? g.b * 1000) / 1000, h = (spec.h_mm ?? g.h * 1000) / 1000;
        out.push(<mesh castShadow receiveShadow key={e.id} position={[g.at[0], g.height / 2, g.at[1]]}><boxGeometry args={[b, g.height, h]} /><RealMat {...L('column', g)} /></mesh>);
      } else if (e.type === 'beam') {
        const { len, ang } = seg(g.start, g.end), { b: bw, d: bd } = beamSec(g, spec), top = g.top_m ?? storeyH;
        out.push(<mesh castShadow receiveShadow key={e.id} position={[(g.start[0] + g.end[0]) / 2, top - bd / 2, (g.start[1] + g.end[1]) / 2]} rotation={[0, ang, 0]}><boxGeometry args={[len, bd, bw]} /><RealMat {...L('beam', g)} /></mesh>);
      } else if (e.type === 'duct' || e.type === 'pipe') {
        const { len, ang } = seg(g.start, g.end), isD = e.type === 'duct';
        const w = (isD ? g.w_mm ?? spec.w_mm ?? 600 : g.dia_mm ?? spec.dia_mm ?? 110) / 1000, h = (isD ? g.h_mm ?? spec.h_mm ?? 300 : g.dia_mm ?? spec.dia_mm ?? 110) / 1000, c = g.elevation_m ?? (isD ? 3.15 : 3.2);
        out.push(<mesh castShadow receiveShadow key={e.id} position={[(g.start[0] + g.end[0]) / 2, c, (g.start[1] + g.end[1]) / 2]} rotation={[0, ang, 0]}><boxGeometry args={[len, h, w]} /><RealMat {...(real ? L(e.type, g) : { kind: 'paint' as const, color: isD ? '#0c9a87' : '#0b6b8a', opacity: 1 })} /></mesh>);
      } else if (e.type === 'door' || e.type === 'window') {
        const wl = wallById[g.wall_id]; if (!wl) continue;
        const [a, b] = [wl.geometry.start as Pt, wl.geometry.end as Pt], { len, ang } = seg(a, b), t = wallT(wl.geometry), H = wl.geometry.height, isD = e.type === 'door';
        const w = Math.min(g.width_m, len), c = Math.min(Math.max(g.offset_m, w / 2), len - w / 2), sill = Math.max(0, g.sill ?? (isD ? 0 : 0.9)), top = Math.min(H, sill + (g.h ?? (isD ? 2.1 : 1.2))), oh = top - sill;
        const f = Math.min(0.07, w / 6, oh / 6), fc = g.frame ?? (isD ? '#5a3a1e' : '#f1efe9'), paint = { kind: 'paint' as const, color: fc, opacity: 1 };
        const bars: [number, number, number, number][] = isD ? [[-w / 2 + f / 2, oh / 2, f, oh], [w / 2 - f / 2, oh / 2, f, oh], [0, oh - f / 2, w, f]] : [[-w / 2 + f / 2, oh / 2, f, oh], [w / 2 - f / 2, oh / 2, f, oh], [0, oh - f / 2, w, f], [0, f / 2, w, f]];
        const mullion = !isD && w > 1.1 ? [[0, oh / 2, f * 0.7, oh]] as [number, number, number, number][] : [];
        out.push(<group key={e.id} position={[(a[0] + b[0]) / 2, sill, (a[1] + b[1]) / 2]} rotation={[0, ang, 0]}><group position={[c - len / 2, 0, 0]}>
          {[...bars, ...mullion].map((q, i) => <mesh castShadow key={i} position={[q[0], q[1], 0]}><boxGeometry args={[q[2], q[3], t * 0.8]} /><RealMat {...(real ? paint : { kind: 'paint' as const, color: g.color ?? (isD ? '#1a8f4d' : '#4fd1c5'), opacity: 1 })} /></mesh>)}
          <mesh castShadow receiveShadow position={[0, oh / 2, 0]}><boxGeometry args={[w - 2 * f, oh - (isD ? f : 2 * f), isD ? 0.05 : 0.02]} /><RealMat {...(real ? L(e.type, g) : { kind: 'paint' as const, color: g.color ?? (isD ? '#1a8f4d' : '#4fd1c5'), opacity: isD ? 1 : 0.7 })} /></mesh>
          {!isD && <mesh castShadow position={[0, -0.025, t * 0.5]}><boxGeometry args={[w + 0.12, 0.05, 0.1]} /><RealMat {...paint} /></mesh>}
        </group></group>);
      } else if (e.type === 'equipment' && g.at) {
        out.push(<mesh castShadow receiveShadow key={e.id} position={[g.at[0], 0.5, g.at[1]]}><boxGeometry args={[1, 1, 1]} /><RealMat {...(real ? L('equipment', g) : { kind: 'paint' as const, color: '#0a6f61', opacity: 1 })} /></mesh>);
      } else if (e.type === 'fixture' && g.at) {
        out.push(<mesh castShadow receiveShadow key={e.id} position={[g.at[0], storeyH - 0.2, g.at[1]]}><boxGeometry args={[0.6, 0.1, 0.6]} /><RealMat {...(real ? L('fixture', g) : { kind: 'paint' as const, color: '#7fe0d2', opacity: 1 })} /></mesh>);
      } else if (e.type === 'stair' && g.rect) {
        // a flight of boxes rising along the longer side of the footprint
        const [x0, y0, x1, y1] = g.rect as number[], n = stairSteps(g), z0 = g.z0 ?? 0, z1 = g.z1 ?? storeyH, rise = (z1 - z0) / n, alongX = Math.abs(x1 - x0) >= Math.abs(y1 - y0), flip = g.flip ? -1 : 1;
        for (let i = 0; i < n; i++) {
          const f0 = i / n, f1 = (i + 1) / n, a = flip > 0 ? f0 : 1 - f1, b = flip > 0 ? f1 : 1 - f0, h = rise * (i + 1);
          const sx0 = alongX ? x0 + (x1 - x0) * a : x0, sx1 = alongX ? x0 + (x1 - x0) * b : x1, sy0 = alongX ? y0 : y0 + (y1 - y0) * a, sy1 = alongX ? y1 : y0 + (y1 - y0) * b;
          out.push(<mesh castShadow receiveShadow key={e.id + i} position={[(sx0 + sx1) / 2, z0 + h / 2, (sy0 + sy1) / 2]}><boxGeometry args={[Math.abs(sx1 - sx0), h, Math.abs(sy1 - sy0)]} /><RealMat {...L('stair', g)} /></mesh>);
        }
      } else if (e.type === 'deco' && g.shape === 'tree' && g.at) {
        out.push(<Tree key={e.id} g={g} />);
      } else if (e.type === 'deco') {
        const z0 = g.z0 ?? 0, z1 = g.z1 ?? 0.2, h = Math.max(z1 - z0, 0.02), col = g.color ?? '#9aa8b1';
        if (g.shape === 'cyl' && g.at) out.push(<mesh castShadow receiveShadow key={e.id} position={[g.at[0], z0 + h / 2, g.at[1]]}><cylinderGeometry args={[g.r ?? 0.5, g.r ?? 0.5, h, 28]} /><RealMat {...L('deco', g)} /></mesh>);
        else if (g.shape === 'cone' && g.at) out.push(<mesh castShadow receiveShadow key={e.id} position={[g.at[0], z0 + h / 2, g.at[1]]}><coneGeometry args={[g.r ?? 0.5, h, 28]} /><RealMat {...L('deco', g)} /></mesh>);
        else if (g.shape === 'pyramid' && g.rect) { const [x0, y0, x1, y1] = g.rect as number[], w = Math.abs(x1 - x0), dd = Math.abs(y1 - y0); out.push(<mesh castShadow receiveShadow key={e.id} position={[(x0 + x1) / 2, z0 + h / 2, (y0 + y1) / 2]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, dd / (w || 1)]}><coneGeometry args={[(w / 2) * Math.SQRT2, h, 4]} /><RealMat {...L('deco', g)} /></mesh>); }
        else if (g.rect) { const [x0, y0, x1, y1] = g.rect as number[]; out.push(<mesh castShadow receiveShadow key={e.id} position={[(x0 + x1) / 2, z0 + h / 2, (y0 + y1) / 2]}><boxGeometry args={[Math.abs(x1 - x0), h, Math.abs(y1 - y0)]} /><RealMat {...L('deco', g)} /></mesh>); }
      } else if (e.type === 'roof' && isPitched(g)) {
        const t = roofThickness(g);
        roofFaces(g).forEach((f, i) => out.push(<mesh castShadow receiveShadow key={e.id + 'f' + i} geometry={prism(f, t)}><RealMat {...L('roof', g)} side={DoubleSide} /></mesh>));
        // the triangles (or trapezoids) of wall between the eaves line and the roof, so no gap is left at the gable ends
        const mine = walls.filter(w => [w.geometry.start, w.geometry.end].every((q: Pt) => q[0] >= g.rect[0] - 1.2 && q[0] <= g.rect[2] + 1.2 && q[1] >= g.rect[1] - 1.2 && q[1] <= g.rect[3] + 1.2));
        if (mine.length) {
          const xs = mine.flatMap(w => [w.geometry.start[0], w.geometry.end[0]]), ys = mine.flatMap(w => [w.geometry.start[1], w.geometry.end[1]]), wt = Math.max(...mine.map(w => wallT(w.geometry)));
          const wb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          gableInfill(g, wb, wt).forEach((gi, i) => { const sh = new Shape(); gi.poly.forEach((q, k) => (k ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1])));
            out.push(<mesh castShadow receiveShadow key={e.id + 'g' + i} position={gi.axis === 'x' ? [gi.at, 0, 0] : [0, 0, gi.at]} rotation={[0, gi.axis === 'x' ? Math.PI / 2 : 0, 0]}><extrudeGeometry args={[sh, { depth: gi.t, bevelEnabled: false }]} /><RealMat {...L('wall', mine[0].geometry)} /></mesh>); });
        }
      } else if (BOX[e.type] && (e.type === 'slab' || e.type === 'roof') && ((Array.isArray(g.holes) && g.holes.length) || (Array.isArray(g.rounds) && g.rounds.length)) && (g.poly?.length >= 3 || g.rect)) {
        const z0 = g.z0 ?? 0, z1 = g.z1 ?? 0.2, outer: number[][] = g.poly?.length >= 3 ? g.poly : [[g.rect[0], g.rect[1]], [g.rect[2], g.rect[1]], [g.rect[2], g.rect[3]], [g.rect[0], g.rect[3]]], sh = new Shape();
        outer.forEach((q, i) => (i ? sh.lineTo(q[0], -q[1]) : sh.moveTo(q[0], -q[1])));
        for (const q of (g.rounds ?? []) as { c: number[]; r: number }[]) { const pc = new Path(); pc.absarc(q.c[0], -q.c[1], q.r, 0, Math.PI * 2, false); sh.holes.push(pc); }
        for (const h of (g.holes ?? []) as number[][]) { const ph = new Path(); ph.moveTo(h[0], -h[1]); ph.lineTo(h[2], -h[1]); ph.lineTo(h[2], -h[3]); ph.lineTo(h[0], -h[3]); ph.closePath(); sh.holes.push(ph); }
        out.push(<mesh castShadow receiveShadow key={e.id} position={[0, z0, 0]} rotation={[-Math.PI / 2, 0, 0]}><extrudeGeometry args={[sh, { depth: Math.max(z1 - z0, 0.02), bevelEnabled: false }]} /><RealMat {...L(e.type, g)} /></mesh>);
      } else if (BOX[e.type] && g.poly && g.poly.length >= 3) {
        const z0 = g.z0 ?? 0, z1 = g.z1 ?? 0.2, sh = new Shape(); (g.poly as number[][]).forEach((q, i) => (i ? sh.lineTo(q[0], -q[1]) : sh.moveTo(q[0], -q[1])));
        out.push(<mesh castShadow receiveShadow key={e.id} position={[0, z0, 0]} rotation={[-Math.PI / 2, 0, 0]}><extrudeGeometry args={[sh, { depth: Math.max(z1 - z0, 0.02), bevelEnabled: false }]} /><RealMat {...L(e.type, g)} /></mesh>);
      } else if (BOX[e.type] && g.rect) {
        const [x0, y0, x1, y1] = g.rect as number[], z0 = g.z0 ?? 0, z1 = g.z1 ?? 0.2;
        out.push(<mesh castShadow receiveShadow key={e.id} position={[(x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2]}><boxGeometry args={[Math.abs(x1 - x0), Math.max(z1 - z0, 0.02), Math.abs(y1 - y0)]} /><RealMat {...L(e.type, g)} /></mesh>);
      }
    }
    return out;
  }, [els, lib, storeyH, real]);
  return <group position={[-center[0], 0, -center[1]]}>{items}</group>;
}
