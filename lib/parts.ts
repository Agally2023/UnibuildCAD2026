// A part is a timeline of steps (sketches and solid features) driven by named parameters.
// Rebuilding replays the timeline from the top: parameters are evaluated, each sketch is solved, each feature adds to or cuts the body.
import { calc, evalParams, profiles, solveSketch, type Sketch, type SolveInfo } from './sketch';
import { extrudeEdges, holeProfile, insetRegions, latheAt, loft, mirrorMesh, sweepTube, threadMesh, type HoleKind } from './feat';
import { makePrim, type PrimShape } from './prims';
import { boolean, bounds, centroid, concat, extrude, revolve, rotateMesh, surfaceArea, translateMesh, volume, type Mesh, type Plane } from './solid';

export type Op = 'new' | 'join' | 'cut';
export type SketchStep = { id: string; type: 'sketch'; name: string; plane: Plane; offset: string; sk: Sketch };
export type FeatureStep = { id: string; type: 'extrude' | 'revolve'; name: string; sketch: string; op: Op; depth: string; angle: string; symmetric?: boolean; off?: boolean;
  // optional finishing: rounded or chamfered end edges, draft angle, shell (wall thickness, open end)
  fillet?: string; chamfer?: string; draft?: string; edges?: 'both' | 'top' | 'bottom'; wall?: string; open?: 'top' | 'bottom' | 'both' | 'none' };
// Repeats an earlier feature: along a line (spacing dx, dy, dz per copy) or around a world axis (copies spread over the angle).
export type PatternStep = { id: string; type: 'pattern'; name: string; of: string; mode: 'linear' | 'circular'; count: string; dx: string; dy: string; dz: string; axis: 'x' | 'y' | 'z'; angle: string; cx: string; cy: string; cz: string; off?: boolean };
// Hole wizard: drills simple, counterbored or countersunk holes at every circle centre of a sketch (dia 0 = use each circle's own diameter).
export type HoleStep = { id: string; type: 'hole'; name: string; sketch: string; hole: HoleKind; dia: string; cdia: string; cdepth: string; depth: string; off?: boolean };
// Loft: blends the sketch into a second sketch on a parallel plane.
export type LoftStep = { id: string; type: 'loft'; name: string; sketch: string; sketch2: string; op: Op; off?: boolean };
// Sweep: a round bar or tube along a path "x,y,z; x,y,z; ..." with rounded bends.
export type SweepStep = { id: string; type: 'sweep'; name: string; path: string; dia: string; bore: string; bend: string; op: Op; off?: boolean };
// Mirror: repeats an earlier feature reflected in a plane.
export type MirrorStep = { id: string; type: 'mirror'; name: string; of: string; plane: Plane; offset: string; off?: boolean };
// Helical thread about a world axis: a ridge (op add) or groove (op cut) that follows the pitch along the length.
// Depth is how far it reaches from radius r: positive outward, negative inward.
export type ThreadStep = { id: string; type: 'thread'; name: string; axis: 'x' | 'y' | 'z'; cx: string; cy: string; cz: string; r: string; pitch: string; length: string; depth: string; op: Op; off?: boolean };
// Primitive solid placed at x, y, z (its base centre; its corner for a box or wedge). Sizes by shape: see lib/prims.ts
export type PrimStep = { id: string; type: 'prim'; name: string; shape: PrimShape; x: string; y: string; z: string; a: string; b: string; c: string; op: Op; off?: boolean };
// Move, rotate or copy the most recent solid (copy leaves it where it is and adds a moved duplicate as a new solid)
export type XformStep = { id: string; type: 'xform'; name: string; mode: 'move' | 'rotate' | 'copy'; dx: string; dy: string; dz: string; axis: 'x' | 'y' | 'z'; angle: string; cx: string; cy: string; cz: string; off?: boolean };
// Union, subtract or intersect the separate solids: the first solid is the base, the others are the objects taken from it
export type CombineStep = { id: string; type: 'combine'; name: string; mode: 'union' | 'subtract' | 'intersect'; off?: boolean };
export type Step = PrimStep | XformStep | CombineStep | SketchStep | FeatureStep | PatternStep | HoleStep | LoftStep | SweepStep | MirrorStep | ThreadStep;
export type PartDoc = { v: 1; name: string; kind?: 'vehicle'; vspec?: VSpec; params: { name: string; expr: string }[]; steps: Step[]; upTo?: number; density: number; finish?: string; drawing?: import('./dwgTypes').DrawingDoc; asm?: import('./assembly').Asm };   // density kg/m³

import type { VSpec } from './vmodel';
export const newPart = (name = 'Part 1'): PartDoc => ({ v: 1, name, params: [], steps: [], density: 7850 });

export type Rebuilt = {
  values: Record<string, number>;
  solved: Record<string, { sk: Sketch; info: SolveInfo }>;
  bodies: Mesh[];
  mesh: Mesh;                               // all bodies together
  errors: { step: string; msg: string }[];
  stats: { volume: number; area: number; size: [number, number, number]; mass: number; com: [number, number, number] } | null;   // mm³, mm², mm, kg
  shown: number;                            // number of steps replayed
};

// Replaying the timeline is dominated by boolean operations, so the state after each solid step is remembered, keyed by everything
// that could affect it (the parameter values and every step up to it). Editing a late step then re-does only that step and after.
type Memo = { bodies: Mesh[]; tools: Record<string, { m: Mesh; op: Op }>; err?: string };
const MEMO = new Map<string, Memo>();
const remember = (k: string, e: Memo) => { MEMO.delete(k); MEMO.set(k, e); if (MEMO.size > 60) MEMO.delete(MEMO.keys().next().value as string); };
const disjoint = (a: Mesh, b: Mesh) => { const A = bounds(a), B = bounds(b); return [0, 1, 2].some(k => A.max[k] < B.min[k] - 1e-6 || B.max[k] < A.min[k] - 1e-6); };

export function rebuild(doc: PartDoc): Rebuilt {
  const { values, errors: pe } = evalParams(doc.params);
  const errors = pe.filter(Boolean).map(msg => ({ step: 'params', msg }));
  const solved: Rebuilt['solved'] = {}, steps = doc.steps.slice(0, doc.upTo === undefined ? undefined : Math.max(0, doc.upTo));
  let bodies: Mesh[] = [];
  const tools: Record<string, { m: Mesh; op: Op }> = {};
  const apply = (m: Mesh, op: Op) => {
    if (op === 'new' || !bodies.length) { if (op === 'cut') throw new Error('Nothing to cut yet'); bodies.push(m); }
    else if (op === 'join') bodies = [...bodies.slice(0, -1), boolean(bodies[bodies.length - 1], m, 'join')];
    else bodies = bodies.map(b => boolean(b, m, 'cut'));
  };
  const vkey = JSON.stringify(values);
  for (let si = 0; si < steps.length; si++) {
    const st = steps[si];
    let mkey = '';
    try {
      if (st.type === 'sketch') {
        const r = solveSketch(st.sk, values); solved[st.id] = { sk: r.sketch, info: r.info };
        if (!r.info.ok) errors.push({ step: st.id, msg: r.info.message });
        continue;
      }
      if (st.off) continue;
      mkey = `${vkey}|${JSON.stringify(steps.slice(0, si + 1))}`;
      const hit = MEMO.get(mkey);
      if (hit) { bodies = [...hit.bodies]; Object.keys(tools).forEach(k => delete tools[k]); Object.assign(tools, hit.tools); if (hit.err) errors.push({ step: st.id, msg: hit.err }); remember(mkey, hit); continue; }
      if (st.type === 'pattern') {
        const tool = tools[st.of]; if (!tool) throw new Error('The feature to repeat is missing, switched off or comes later');
        const n = Math.round(calc(st.count, values)); if (n < 2 || n > 200) throw new Error('Count must be from 2 to 200');
        const copies: Mesh[] = [];
        for (let k = 1; k < n; k++) {
          if (st.mode === 'linear') copies.push(translateMesh(tool.m, [k * calc(st.dx, values), k * calc(st.dy, values), k * calc(st.dz, values)]));
          else { const total = calc(st.angle || '360', values), step = Math.abs(total) >= 359.999 ? total / n : total / (n - 1); copies.push(rotateMesh(tool.m, st.axis, k * step, [calc(st.cx || '0', values), calc(st.cy || '0', values), calc(st.cz || '0', values)])); }
        }
        // copies that do not touch each other act in one pass (much faster than one boolean per copy)
        if (tool.op !== 'new' && copies.every((c, i) => copies.every((d, j) => i === j || disjoint(c, d)))) apply(copies.reduce((a, b) => concat(a, b)), tool.op);
        else copies.forEach(c => apply(c, tool.op));
        remember(mkey, { bodies: [...bodies], tools: { ...tools } });
        continue;
      }
      if (st.type === 'mirror') {
        const tool = tools[st.of]; if (!tool) throw new Error('The feature to mirror is missing, switched off or comes later');
        const m = mirrorMesh(tool.m, st.plane, calc(st.offset || '0', values)); tools[st.id] = { m, op: tool.op }; apply(m, tool.op);
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'prim') {
        const a = calc(st.a || '0', values), b = calc(st.b || '0', values), c = calc(st.c || '0', values);
        if (a <= 0 || (st.shape !== 'sphere' && st.shape !== 'torus' && c <= 0) || ((st.shape === 'box' || st.shape === 'wedge' || st.shape === 'torus') && b <= 0)) throw new Error('Sizes must be above zero');
        if (st.shape === 'cone' && (b < 0 || b >= a && a <= 0)) throw new Error('Top radius cannot be negative');
        const m = translateMesh(makePrim(st.shape, a, b, c), [calc(st.x || '0', values), calc(st.y || '0', values), calc(st.z || '0', values)]);
        tools[st.id] = { m, op: st.op }; apply(m, st.op);
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'xform') {
        if (!bodies.length) throw new Error('Nothing to move yet. Make a solid first.');
        const last = bodies[bodies.length - 1];
        const mv = (m: Mesh) => translateMesh(m, [calc(st.dx || '0', values), calc(st.dy || '0', values), calc(st.dz || '0', values)]);
        const ro = (m: Mesh) => rotateMesh(m, st.axis, calc(st.angle || '0', values), [calc(st.cx || '0', values), calc(st.cy || '0', values), calc(st.cz || '0', values)]);
        // arrays and mirrors repeat the solid where it now stands, so the latest independent tool follows the move
        const lastNew = Object.keys(tools).filter(k => tools[k].op === 'new').pop(), xfm = st.mode === 'rotate' ? ro : mv;
        if (st.mode === 'copy') { bodies = [...bodies, mv(last)]; tools[st.id] = { m: mv(lastNew ? tools[lastNew].m : last), op: 'new' }; }
        else { bodies = [...bodies.slice(0, -1), xfm(last)]; if (lastNew) tools[lastNew] = { m: xfm(tools[lastNew].m), op: 'new' }; }
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'combine') {
        if (bodies.length < 2) throw new Error('Needs at least two separate solids. Add the second with op New body.');
        const [base, ...rest] = bodies; let r = base;
        for (const o of rest) r = st.mode === 'union' ? boolean(r, o, 'join') : st.mode === 'subtract' ? boolean(r, o, 'cut') : boolean(r, boolean(r, o, 'cut'), 'cut');
        bodies = [r];
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'thread') {
        const m = threadMesh(st.axis, [calc(st.cx || '0', values), calc(st.cy || '0', values), calc(st.cz || '0', values)], calc(st.r, values), calc(st.pitch, values), calc(st.length, values), calc(st.depth, values));
        tools[st.id] = { m, op: st.op }; apply(m, st.op);
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'sweep') {
        const pts = st.path.split(';').map(p => p.trim()).filter(Boolean).map(p => p.split(',').map(c => calc(c.trim(), values))).map(p => { if (p.length !== 3) throw new Error('Each path point needs x, y, z'); return p as [number, number, number]; });
        const dia = calc(st.dia, values); if (dia <= 0) throw new Error('Diameter must be above zero');
        const m = sweepTube(pts, dia, calc(st.bore || '0', values), calc(st.bend || '0', values)); tools[st.id] = { m, op: st.op }; apply(m, st.op);
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      if (st.type === 'hole' || st.type === 'loft') {
        const hs = steps.find(s => s.id === st.sketch && s.type === 'sketch') as SketchStep | undefined, hsol = solved[st.sketch];
        if (!hs || !hsol) throw new Error('The sketch for this feature is missing or comes later in the timeline');
        let m: Mesh, op: Op = 'cut';
        if (st.type === 'hole') {
          const dpt = calc(st.depth, values); if (!dpt) throw new Error('Depth is zero');
          const dia0 = calc(st.dia || '0', values), cd = calc(st.cdia || '0', values), ch = calc(st.cdepth || '0', values), hoff = calc(hs.offset || '0', values);
          if (!hsol.sk.circles.length) throw new Error('Draw a circle where each hole goes (its centre is used)');
          const parts = hsol.sk.circles.map(c => { const p = hsol.sk.pts.find(q => q.id === c.c)!; return latheAt(holeProfile(st.hole, dia0 > 0 ? dia0 : c.r * 2, dpt, cd, ch), hs.plane, hoff, [p.x, p.y], dpt < 0 ? -1 : 1); });
          m = parts.reduce((a, b) => concat(a, b));
        } else {
          const hs2 = steps.find(s => s.id === st.sketch2 && s.type === 'sketch') as SketchStep | undefined, hsol2 = solved[st.sketch2];
          if (!hs2 || !hsol2) throw new Error('Choose the second sketch to loft to');
          if (hs2.plane !== hs.plane) throw new Error('Both sketches must be on the same plane (use an offset to separate them)');
          const r1 = profiles(hsol.sk).regions[0], r2 = profiles(hsol2.sk).regions[0]; if (!r1 || !r2) throw new Error('Both sketches need a closed shape');
          m = loft(r1, r2, hs.plane, calc(hs.offset || '0', values), calc(hs2.offset || '0', values)); op = st.op;
        }
        tools[st.id] = { m, op }; apply(m, op);
        remember(mkey, { bodies: [...bodies], tools: { ...tools } }); continue;
      }
      const src = steps.find(s => s.id === st.sketch && s.type === 'sketch') as SketchStep | undefined, sol = solved[st.sketch];
      if (!src || !sol) throw new Error('The sketch for this feature is missing or comes later in the timeline');
      const { regions, open } = profiles(sol.sk);
      if (!regions.length) throw new Error(open ? 'The sketch is not closed. Join the lines end to end.' : 'The sketch has no closed profile');
      const off = calc(src.offset || '0', values);
      let m: Mesh;
      if (st.type === 'extrude') {
        const d = calc(st.depth, values); if (!d) throw new Error('Depth is zero');
        const fl = calc(st.fillet || '0', values), chf = calc(st.chamfer || '0', values), dr = calc(st.draft || '0', values), wall = calc(st.wall || '0', values);
        m = fl > 0 || chf > 0 || dr ? extrudeEdges(regions, src.plane, off, d, { symmetric: st.symmetric, fillet: fl, chamfer: chf, draft: dr, edges: st.edges }) : extrude(regions, src.plane, off, d, st.symmetric);
        if (wall > 0) {
          const L = Math.abs(d), zlo = st.symmetric ? -L / 2 : Math.min(0, d), zhi = zlo + L, open = st.open ?? 'top', inner = insetRegions(regions, wall);
          const a = open === 'top' || open === 'none' ? zlo + wall : zlo - 1, b = open === 'bottom' || open === 'none' ? zhi - wall : zhi + 1;
          if (b - a > 0.01 && inner.every(r => r.outer.length >= 3)) m = boolean(m, extrude(inner, src.plane, off + a, b - a), 'cut');
        }
      } else {
        const ax = sol.sk.lines.find(l => l.axis); if (!ax) throw new Error('Draw an axis line (construction line) in the sketch to revolve about');
        const a = sol.sk.pts.find(p => p.id === ax.a)!, b = sol.sk.pts.find(p => p.id === ax.b)!;
        m = revolve(regions, src.plane, off, [[a.x, a.y], [b.x, b.y]], calc(st.angle || '360', values));
      }
      tools[st.id] = { m, op: st.op };
      apply(m, st.op);
      remember(mkey, { bodies: [...bodies], tools: { ...tools } });
    } catch (e: any) { errors.push({ step: st.id, msg: e?.message ?? String(e) }); if (mkey) remember(mkey, { bodies: [...bodies], tools: { ...tools }, err: e?.message ?? String(e) }); }
  }
  const mesh = bodies.reduce<Mesh>((a, b) => concat(a, b), { v: [], f: [] });
  let stats: Rebuilt['stats'] = null;
  if (mesh.f.length) {
    const vol = bodies.reduce((a, b) => a + volume(b), 0), bb = bounds(mesh);
    stats = { volume: vol, area: bodies.reduce((a, b) => a + surfaceArea(b), 0), size: [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]], mass: (vol * 1e-9) * doc.density, com: centroid(mesh) };
  }
  return { values, solved, bodies, mesh, errors, stats, shown: steps.length };
}

// Starter parts, so the workspace opens with something to edit.
export function sampleBracket(): PartDoc {
  const d = newPart('L bracket');
  d.params = [{ name: 'width', expr: '80' }, { name: 'height', expr: '60' }, { name: 'thick', expr: '8' }, { name: 'depth', expr: '40' }, { name: 'hole', expr: '12' }];
  const pts = [[0, 0], [80, 0], [80, 8], [8, 8], [8, 60], [0, 60]].map(([x, y], i) => ({ id: `p${i}`, x, y }));
  const lines = pts.map((p, i) => ({ id: `l${i}`, a: p.id, b: pts[(i + 1) % pts.length].id }));
  const cons: Sketch['cons'] = [
    { id: 'c0', t: 'fix', p: 'p0' }, { id: 'c1', t: 'horizontal', l: 'l0' }, { id: 'c2', t: 'vertical', l: 'l1' }, { id: 'c3', t: 'horizontal', l: 'l2' }, { id: 'c4', t: 'vertical', l: 'l3' }, { id: 'c5', t: 'horizontal', l: 'l4' }, { id: 'c6', t: 'vertical', l: 'l5' },
    { id: 'c7', t: 'length', l: 'l0', v: 'width' }, { id: 'c8', t: 'length', l: 'l5', v: 'height' }, { id: 'c9', t: 'length', l: 'l1', v: 'thick' }, { id: 'c10', t: 'length', l: 'l4', v: 'thick' },
  ];
  d.steps = [
    { id: 's1', type: 'sketch', name: 'Profile', plane: 'XY', offset: '0', sk: { pts, lines, circles: [], cons } },
    { id: 'f1', type: 'extrude', name: 'Extrude profile', sketch: 's1', op: 'new', depth: 'depth', angle: '360' },
    { id: 's2', type: 'sketch', name: 'Bolt hole', plane: 'XZ', offset: '0', sk: { pts: [{ id: 'q0', x: 40, y: 20 }], lines: [], circles: [{ id: 'o0', c: 'q0', r: 6 }], cons: [{ id: 'k0', t: 'radius', c: 'o0', v: 'hole/2' }, { id: 'k1', t: 'fix', p: 'q0' }] } },
    { id: 'f2', type: 'extrude', name: 'Cut hole', sketch: 's2', op: 'cut', depth: '-20', angle: '360' },
  ];
  return d;
}
