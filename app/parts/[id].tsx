import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, Pressable, ScrollView, StyleSheet, TextInput, PanResponder, Platform, useWindowDimensions } from 'react-native';
import Svg, { Circle, G as SvgG, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { drag, Q, turn, VIEWS } from '../../lib/orbit';
import { addCircle, addLine, addPolygon, addRect, boltCircle, chamferCorner, filletCorner, emptySketch, solveSketch, uid, type Con, type ConBody, type Sketch } from '../../lib/sketch';
import { ALL_TEMPLATES as TEMPLATES } from '../../lib/templates';
import { BRANDS } from '../../lib/brands';
import { CATALOG } from '../../lib/catalog';
import { paintMeshURL, paintVehicleURL } from '../../lib/vpaint';
import { buildAssembly } from '../../lib/assembly';
import { drawingOf, sheetSvgs } from '../../lib/dwgEdit';
import DrawingStudio from '../../components/DrawingStudio';
import { defaultSetup, PAPERS, pageMm, type PageSetup } from '../../lib/paper';
import { printSvgs, savePdf } from '../../lib/pdf';
import PrintOptions from '../../components/PrintOptions';
import { evalParams } from '../../lib/sketch';
import { buildVehicle } from '../../lib/vmodel';
import { FINISHES, finishLook, paintFor } from '../../lib/materials';
import { newVehicleProject, VEHICLE_KINDS } from '../../lib/vproject';
import { PRIM_LABEL, type PrimShape } from '../../lib/prims';
import { blankDoc } from '../../lib/dwg';
import { newPart, rebuild, sampleBracket, type CombineStep, type PrimStep, type XformStep, type FeatureStep, type HoleStep, type LoftStep, type MirrorStep, type Op, type PartDoc, type PatternStep, type SketchStep, type Step, type SweepStep, type ThreadStep } from '../../lib/parts';
import { featureEdges, toStl } from '../../lib/solid';
import { wirePath } from '../../lib/wire';
import WorkspaceBar from '../../components/WorkspaceBar';
import PartScene from '../../components/PartScene';
import { saveFile } from '../../components/saveFile';
import { askConfirm } from '../../components/confirm';

type Tool = 'select' | 'line' | 'rect' | 'circle' | 'axis' | 'polygon';
// Each workspace (Mechanical, Automotive) has the same six tabs; what is inside Templates differs
const EMPTY_MESH = { v: [] as number[], f: [] as number[] };
export const boardDoc = (): PartDoc => { const d = newPart('Sketch board'); const dd = blankDoc({ key: 'L-2', orient: 'landscape', custom: [3000, 2000], margin: 0 }); dd.border = false; dd.zones = false; dd.titleBlock = false; return { ...d, drawing: dd }; };
function loadBoard(): PartDoc { try { const j = typeof localStorage !== 'undefined' ? localStorage.getItem('ub-board') : null; if (j) { const d = JSON.parse(j); if (d?.drawing?.sheets?.length) return d; } } catch { /* fresh */ } return boardDoc(); }
const TABS = [['tpl', 'Templates'], ['home', 'Home'], ['solid', 'Solid'], ['edit', 'Sketch'], ['board', '2D Board'], ['inspect', 'Analysis'], ['draw', 'Drawing'], ['opts', 'View'], ['file', 'File'], ['mods', 'Modules']] as const;
type Tab = typeof TABS[number][0];
type WS = 'mech' | 'auto';
const PLANES = ['XY', 'XZ', 'YZ'] as const;
const r1 = (n: number) => Math.round(n * 100) / 100;

// an expression box that only commits when you leave it, so half-typed text never reaches the solver
function Exp({ value, onCommit, width = 90, testID }: { value: string; onCommit: (v: string) => void; width?: number; testID?: string }) {
  const [t, setT] = useState(value);
  useEffect(() => setT(value), [value]);
  return <TextInput testID={testID} value={t} onChangeText={setT} onBlur={() => t !== value && onCommit(t)} onSubmitEditing={() => t !== value && onCommit(t)} style={[s.inp, { width }]} autoCapitalize="none" autoCorrect={false} />;
}
const Chip = ({ label, on, go, testID, danger }: { label: string; on?: boolean; go: () => void; testID?: string; danger?: boolean }) => (
  <Pressable testID={testID} onPress={go} style={[s.chip, on && s.chipOn, danger && s.chipDanger]}><Text style={[s.chipT, on && { color: '#fff' }, danger && { color: '#b71c1c' }]}>{label}</Text></Pressable>
);

const Grp = ({ title, children }: { title: string; children: any }) => (<View style={s.grp}><View style={s.grpRow}>{children}</View><Text style={s.grpT}>{title}</Text></View>);
const THUMBS = new Map<string, string>();
const IMGS = new Map<string, string>();   // shaded previews of the realistic vehicle models   // wireframe previews of the templates, drawn once
let seeded: Promise<number> | null = null;
function seedThumbs(): Promise<number> {
  return (seeded ??= (async () => { try { const m: any = await import('../../assets/thumbs.json'); const d: Record<string, string> = m.default ?? m; let n = 0; for (const k in d) { if (IMGS.has(k) || THUMBS.has(k)) continue; const v = d[k]; if (v[0] === 'I') IMGS.set(k, v.slice(1)); else THUMBS.set(k, v.slice(1)); n++; } return n; } catch { return 0; } })());
}
const B = ({ icon, label, go, on, testID, danger, sub, wide, thumb, img }: { icon: string; label: string; go: () => void; on?: boolean; testID?: string; danger?: boolean; sub?: string; wide?: boolean; thumb?: string; img?: string }) => (
  <Pressable testID={testID} onPress={go} style={[s.rb, wide && { width: 150 }, on && s.rbOn, danger && s.rbDanger]}>
    {wide && img ? <Image source={{ uri: img }} style={[s.thumb, { width: 130, height: 76 }]} resizeMode="contain" /> : wide ? <Svg width={130} height={76} style={s.thumb}><Path d={thumb ?? ''} stroke="#146c43" strokeWidth={1} fill="none" /></Svg> : <Text style={[s.rbI, on && { color: '#fff' }]}>{icon}</Text>}<Text style={[s.rbT, on && { color: '#fff' }]}>{label}</Text>{!!sub && <Text style={[s.rbS, on && { color: '#dff' }]} numberOfLines={3}>{sub}</Text>}
  </Pressable>
);

const ICON: Record<Step['type'], string> = { prim: '▣ ', xform: '✥ ', combine: '⊖ ', sketch: '✎ ', extrude: '▮ ', revolve: '◐ ', pattern: '✲ ', hole: '◎ ', loft: '◭ ', sweep: '〰 ', mirror: '⇋ ', thread: '⌇ ' };

export default function Parts() {
  const { id, tpl, tab: tabQ, ws: wsQ } = useLocalSearchParams<{ id: string; tpl?: string; tab?: string; ws?: string }>();
  const { width } = useWindowDimensions(), wide = width >= 900;
  const key = `unibuild.parts.${id}`;
  const [parts, setParts] = useState<PartDoc[]>([sampleBracket()]), [ci, setCi] = useState(0), [ready, setReady] = useState(false);
  const [selStep, setSelStep] = useState<string | null>('f1'), [view, setView] = useState<'sketch' | '3d'>('3d');
  const doc = parts[Math.min(ci, parts.length - 1)];
  const router = useRouter();
  const hist = useRef<PartDoc[]>([]), fut = useRef<PartDoc[]>([]);
  const railRef = useRef<ScrollView>(null), railX = useRef(0);
  const rail = (dir: number) => { const x = Math.max(0, railX.current + dir * 420); railX.current = x; railRef.current?.scrollTo({ x, animated: true }); };
  const [msg, setMsg] = useState('');
  const [board, setBoard] = useState<PartDoc>(loadBoard);
  const commitBoard = (fn: (d: PartDoc) => PartDoc) => setBoard(b => { const n = fn(b); try { localStorage.setItem('ub-board', JSON.stringify(n)); } catch { /* full or blocked */ } return n; });

  useEffect(() => { AsyncStorage.getItem(key).then(v => { try { const p = v ? JSON.parse(v) : null; if (Array.isArray(p) && p.length) setParts(p); } catch { /* start fresh */ } setReady(true); }).catch(() => setReady(true)); }, [key]);
  useEffect(() => { if (ready) AsyncStorage.setItem(key, JSON.stringify(parts)).catch(() => {}); }, [parts, ready, key]);

  const commit = useCallback((fn: (d: PartDoc) => PartDoc) => setParts(ps => ps.map((p, i) => { if (i !== Math.min(ci, ps.length - 1)) return p; hist.current = [...hist.current.slice(-99), p]; fut.current = []; return fn(p); })), [ci]);
  const undo = () => { const p = hist.current.pop(); if (!p) return; const cur = parts[Math.min(ci, parts.length - 1)]; fut.current.push(cur); setParts(ps => ps.map((q, i) => (i === Math.min(ci, ps.length - 1) ? p : q))); };
  const redo = () => { const p = fut.current.pop(); if (!p) return; const cur = parts[Math.min(ci, parts.length - 1)]; hist.current.push(cur); setParts(ps => ps.map((q, i) => (i === Math.min(ci, ps.length - 1) ? p : q))); };
  const undoRef = useRef({ undo, redo }); undoRef.current = { undo, redo };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const k = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return; if (!(e.ctrlKey || e.metaKey)) return; const key = e.key.toLowerCase(); if (key === 'z' && !e.shiftKey) { e.preventDefault(); undoRef.current.undo(); } else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); undoRef.current.redo(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const R = useMemo(() => rebuild(doc), [doc]);
  const step = doc.steps.find(x => x.id === selStep) ?? null;
  const editingSketch = step?.type === 'sketch' ? step : null;
  const errOf = (sid: string) => R.errors.find(e => e.step === sid)?.msg;

  // ----- timeline editing -----
  const setStep = (sid: string, patch: Record<string, any>) => commit(d => ({ ...d, steps: d.steps.map(x => (x.id === sid ? ({ ...x, ...patch } as Step) : x)) }));
  const addSketch = (plane: 'XY' | 'XZ' | 'YZ') => { const sid = uid('s'); commit(d => ({ ...d, upTo: undefined, steps: [...d.steps, { id: sid, type: 'sketch', name: `Sketch ${d.steps.filter(x => x.type === 'sketch').length + 1} (${plane})`, plane, offset: '0', sk: emptySketch() }] })); setSelStep(sid); setView('sketch'); setTool('line'); };
  const lastSketchId = () => (editingSketch?.id ?? [...doc.steps].reverse().find(x => x.type === 'sketch')?.id);
  const addFeature = (type: 'extrude' | 'revolve') => {
    const sk = lastSketchId(); if (!sk) { setMsg('Draw a sketch first.'); return; }
    const fid = uid('f'), hasBody = doc.steps.some(x => x.type !== 'sketch' && !(x as FeatureStep).off);
    commit(d => ({ ...d, upTo: undefined, steps: [...d.steps, { id: fid, type, name: type === 'extrude' ? 'Extrude' : 'Revolve', sketch: sk, op: hasBody ? 'join' : 'new', depth: '20', angle: '360' } as FeatureStep] })); setSelStep(fid); setView('3d');
  };
  const move = (sid: string, dir: -1 | 1) => commit(d => { const i = d.steps.findIndex(x => x.id === sid), j = i + dir; if (i < 0 || j < 0 || j >= d.steps.length) return d; const a = [...d.steps]; [a[i], a[j]] = [a[j], a[i]]; return { ...d, steps: a }; });
  const remove = (sid: string) => { commit(d => ({ ...d, upTo: undefined, steps: d.steps.filter(x => x.id !== sid && (x as any).sketch !== sid && (x as any).sketch2 !== sid && (x as any).of !== sid) })); if (selStep === sid) setSelStep(null); };
  const roll = (to: number | undefined) => commit(d => ({ ...d, upTo: to }));
  const shown = R.shown;

  // ----- sketch editing -----
  const [tool, setTool] = useState<Tool>('select'), [pend, setPend] = useState<[number, number][]>([]), [sel, setSel] = useState<string[]>([]);
  const [snap, setSnap] = useState(5), [cur, setCur] = useState<[number, number] | null>(null), [dimv, setDimv] = useState('');
  const [vpName, setVpName] = useState(''), [vpKind, setVpKind] = useState('blank');
  const [thumbTick, setThumbTick] = useState(0), [wire, setWire] = useState(false);
  const glOk = useMemo(() => Platform.OS !== 'web' || (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })(), []);
  const [ws, setWs] = useState<WS>(wsQ === 'auto' || tabQ === 'auto' || tabQ === 'veh' || tabQ === 'brand' ? 'auto' : 'mech'), [tab, setTab] = useState<Tab>('tpl'), [opt, setOpt] = useState({ sides: '6', chamfer: '2', fillet: '5', bn: '6', pcd: '100', bd: '10', pc: '4', pd: '20', pa: '360' }), [paste, setPaste] = useState<string | null>(null);
  const setO = (k: keyof typeof opt) => (v: string) => setOpt(o => ({ ...o, [k]: v }));
  const [box, setBox] = useState({ w: 600, h: 420 }), [vw, setVw] = useState({ cx: 40, cy: 30, k: 4 });
  const sk: Sketch | null = editingSketch ? (R.solved[editingSketch.id]?.sk ?? editingSketch.sk) : null;
  const info = editingSketch ? R.solved[editingSketch.id]?.info : null;
  const toPx = (p: [number, number]): [number, number] => [box.w / 2 + (p[0] - vw.cx) * vw.k, box.h / 2 - (p[1] - vw.cy) * vw.k];
  const toMm = (x: number, y: number): [number, number] => [vw.cx + (x - box.w / 2) / vw.k, vw.cy - (y - box.h / 2) / vw.k];
  const edit = (fn: (s: Sketch) => Sketch) => { if (!editingSketch) return; commit(d => ({ ...d, steps: d.steps.map(x => { if (x.id !== editingSketch.id || x.type !== 'sketch') return x; const next = fn(x.sk), r = solveSketch(next, R.values); return { ...x, sk: r.info.ok ? r.sketch : next }; }) })); };
  const fit = () => {
    if (!sk || !sk.pts.length) { setVw({ cx: 40, cy: 30, k: 4 }); return; }
    const xs = sk.pts.map(p => p.x).concat(sk.circles.flatMap(c => { const p = sk.pts.find(q => q.id === c.c)!; return [p.x - c.r, p.x + c.r]; })), ys = sk.pts.map(p => p.y).concat(sk.circles.flatMap(c => { const p = sk.pts.find(q => q.id === c.c)!; return [p.y - c.r, p.y + c.r]; }));
    const w = Math.max(10, Math.max(...xs) - Math.min(...xs)), h = Math.max(10, Math.max(...ys) - Math.min(...ys));
    setVw({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min((box.w - 80) / w, (box.h - 80) / h) });
  };
  const snapPt = (p: [number, number]): [number, number] => {
    if (sk) for (const q of sk.pts) if (Math.hypot(q.x - p[0], q.y - p[1]) * vw.k < 12) return [q.x, q.y];
    return [Math.round(p[0] / snap) * snap, Math.round(p[1] / snap) * snap];
  };
  const hit = (p: [number, number]): string | null => {
    if (!sk) return null; const tol = 10 / vw.k, at = (pid: string) => sk.pts.find(q => q.id === pid)!;
    for (const q of sk.pts) if (Math.hypot(q.x - p[0], q.y - p[1]) < tol) return q.id;
    for (const c of sk.circles) { const o = at(c.c); if (Math.abs(Math.hypot(o.x - p[0], o.y - p[1]) - c.r) < tol) return c.id; }
    for (const l of sk.lines) { const a = at(l.a), b = at(l.b), dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / L2)); if (Math.hypot(a.x + t * dx - p[0], a.y + t * dy - p[1]) < tol) return l.id; }
    return null;
  };
  const tap = (x: number, y: number) => {
    if (!editingSketch || !sk) return;
    const raw = toMm(x, y);
    if (tool === 'select') { const h = hit(raw); setSel(h ? (sel.includes(h) ? sel.filter(q => q !== h) : [...sel, h]) : []); return; }
    const p = snapPt(raw), first = pend[0];
    if (!first) { setPend([p]); return; }
    if (tool === 'line' || tool === 'axis') {
      if (Math.hypot(p[0] - first[0], p[1] - first[1]) < 1e-6) return;
      const dy = Math.abs(p[1] - first[1]), dx = Math.abs(p[0] - first[0]);
      edit(s => {
        const r = addLine(s, first, p, { axis: tool === 'axis', snap: 1e-6 }); let n = r.sketch;
        if (tool === 'line' && dy < 1e-9) n = { ...n, cons: [...n.cons, { id: uid('c'), t: 'horizontal', l: r.line }] };
        else if (tool === 'line' && dx < 1e-9) n = { ...n, cons: [...n.cons, { id: uid('c'), t: 'vertical', l: r.line }] };
        return n;
      });
      setPend(tool === 'line' ? [p] : []);
    } else if (tool === 'polygon') {
      if (Math.hypot(p[0] - first[0], p[1] - first[1]) < 1e-6) return;
      edit(s => addPolygon(s, first, p, parseInt(opt.sides) || 6)); setPend([]);
    } else if (tool === 'rect') {
      if (Math.abs(p[0] - first[0]) < 1e-6 || Math.abs(p[1] - first[1]) < 1e-6) return;
      edit(s => addRect(s, first, p)); setPend([]);
    } else if (tool === 'circle') {
      const r = Math.hypot(p[0] - first[0], p[1] - first[1]); if (r < 1e-6) return;
      edit(s => addCircle(s, first, r).sketch); setPend([]);
    }
  };
  const lines = sk ? sk.lines.filter(l => sel.includes(l.id)) : [], pts = sk ? sk.pts.filter(p => sel.includes(p.id)) : [], circs = sk ? sk.circles.filter(c => sel.includes(c.id)) : [];
  const addCon = (c: ConBody) => { edit(s => ({ ...s, cons: [...s.cons, { ...c, id: uid('c') } as Con] })); setDimv(''); };
  const delSel = () => edit(s => {
    const lineIds = new Set(sel.filter(q => s.lines.some(l => l.id === q))), circIds = new Set(sel.filter(q => s.circles.some(c => c.id === q)));
    const lines2 = s.lines.filter(l => !lineIds.has(l.id)), circles2 = s.circles.filter(c => !circIds.has(c.id));
    const used = new Set([...lines2.flatMap(l => [l.a, l.b]), ...circles2.map(c => c.c)]);
    const pts2 = s.pts.filter(p => used.has(p.id));
    const alive = new Set([...pts2.map(p => p.id), ...lines2.map(l => l.id), ...circles2.map(c => c.id)]);
    return { pts: pts2, lines: lines2, circles: circles2, cons: s.cons.filter(c => Object.entries(c).every(([k, v]) => k === 'id' || k === 't' || k === 'v' || alive.has(v as string))) };
  });
  useEffect(() => { setSel([]); setPend([]); }, [selStep]);

  // ----- 3D view -----
  const [vn, setVn] = useState('SW Isometric'), [grid, setGrid] = useState(true), [ortho, setOrtho] = useState(false), [zxy, setZxy] = useState<[number, number, number] | null>(null);
  const [quat, setQuat] = useState<Q>(VIEWS.iso.q), [zoom, setZoom] = useState(1), last = useRef({ x: 0, y: 0 }), wrap = useRef<any>(null);
  useEffect(() => {
    if (tab !== 'tpl') return;
    let off = false, stop = () => {};
    // the preview pictures ship with the app, so they appear at once; only a template without one is built here
    void seedThumbs().then(n => { if (off) return; if (n) setThumbTick(t => t + 1); stop = buildThumbs(); });
    return () => { off = true; stop(); };
    function buildThumbs() {
    const todo = [...TEMPLATES.map(x => ({ key: x.key, group: x.group as string, make: x.make })), { key: 'bracket', group: 'mechanical', make: sampleBracket }].filter(x => (ws === 'mech' ? x.group === 'mechanical' : x.group !== 'mechanical') && !THUMBS.has(x.key) && !IMGS.has(x.key));
    let dead = false;
    // previews are kept between visits, so the heavy boolean rebuilds run once per template, not on every open
    const LS = (() => { try { return Platform.OS === 'web' ? (globalThis as any).localStorage as Storage : null; } catch { return null; } })();
    const ck = (k: string) => `ucad:thumb2:${k}`;
    for (let j = todo.length - 1; j >= 0; j--) { try { const c = LS?.getItem(ck(todo[j].key)); if (c) { if (c[0] === 'I') IMGS.set(todo[j].key, c.slice(1)); else THUMBS.set(todo[j].key, c.slice(1)); todo.splice(j, 1); } } catch { /* storage unavailable */ } }
    const save = (k: string, v: string) => { try { LS?.setItem(ck(k), v); } catch { /* quota: fine */ } };
    const next = (i: number) => { if (dead || i >= todo.length) return; setTimeout(() => { if (dead) return; try { const d = todo[i].make(); let u = ''; if (d.vspec && Platform.OS === 'web') { const pv = evalParams(d.params).values; u = paintVehicleURL(buildVehicle(d.vspec, pv, paintFor(d.name)), VIEWS.iso.q, 130, 76, 2, 4); } if (!u) { const rb = rebuild(d); if (Platform.OS === 'web') { const lk = finishLook(d.density, d.finish); u = paintMeshURL(rb.mesh, VIEWS.iso.q, 130, 76, lk.color, lk.metal); } if (!u) { const wp = wirePath(rb.mesh, VIEWS.iso.q, 130, 76, 6); THUMBS.set(todo[i].key, wp); if (wp) save(todo[i].key, 'W' + wp); } } if (u) { IMGS.set(todo[i].key, u); save(todo[i].key, 'I' + u); } } catch { THUMBS.set(todo[i].key, ''); } setThumbTick(n => n + 1); next(i + 1); }, 30); };
    next(0); return () => { dead = true; };
    }
  }, [tab, ws]);
  const edges = useMemo(() => featureEdges(R.mesh, 30), [R.mesh]);
  const matName = useMemo(() => FINISHES.find(x => x.key === doc.finish)?.label ?? FINISHES.find(x => x.density === doc.density)?.label ?? 'Steel', [doc.finish, doc.density]);
  const matOf = (d: PartDoc) => FINISHES.find(x => x.key === d.finish)?.label ?? FINISHES.find(x => x.density === d.density)?.label ?? 'Steel';
  const asmData = useMemo(() => (doc.asm?.on && doc.kind !== 'vehicle' ? buildAssembly(parts, doc.asm, matOf) : null), [doc.asm, parts]);
  const dMesh = asmData?.mesh ?? R.mesh, dMass = asmData ? asmData.mass : R.stats?.mass ?? 0;
  const lookD = useMemo(() => finishLook(doc.density, doc.finish), [doc.density, doc.finish]);
  const sheetList = (): string[] => { if (Platform.OS !== 'web' || doc.kind === 'vehicle') return []; try { const ctx = { doc, mesh: dMesh, values: R.values, material: asmData ? 'VARIOUS' : matName, mass: dMass, date: new Date().toISOString().slice(0, 10), color: lookD.color, shine: lookD.metal, bom: asmData?.bom }; return sheetSvgs(drawingOf(ctx), ctx).map(x => x.svg); } catch (e: any) { return []; } };

  // ----- print and PDF: the drawing sheet (machine parts) or a picture of the current 3D view (any design, vehicles too) -----
  const [pset, setPset] = useState<PageSetup>(() => ({ ...defaultSetup(), margin: 10 }));
  const [what, setWhat] = useState<'sheet' | 'view'>('sheet');
  const printWhat: 'sheet' | 'view' = doc.kind === 'vehicle' ? 'view' : what;
  const viewSvg = (long: number): string => {
    const [pw, ph] = pageMm(pset), aw = Math.max(20, pw - 2 * pset.margin), ah = Math.max(20, ph - 2 * pset.margin), k = long / Math.max(aw, ah), w = Math.round(aw * k), h = Math.round(ah * k);
    let u = '';
    try { if (doc.vspec) u = paintVehicleURL(buildVehicle(doc.vspec, R.values, paintFor(doc.name)), quat, w, h, 1, Math.round(w * 0.04)); else { const lk = finishLook(doc.density, doc.finish); u = paintMeshURL(R.mesh, quat, w, h, lk.color, lk.metal, 1, Math.round(w * 0.04)); } } catch { u = ''; }
    if (!u) return '';
    const fs = Math.round(h * 0.022), nm = doc.name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#ffffff"/><image href="${u}" xlink:href="${u}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/><text x="${Math.round(fs * 0.8)}" y="${h - Math.round(fs * 0.9)}" font-family="Arial" font-size="${fs}" fill="#0a2e1f">${nm}  ·  ${new Date().toISOString().slice(0, 10)}</text></svg>`;
  };
  const viewPrev = useMemo(() => (tab === 'draw' && printWhat === 'view' && Platform.OS === 'web' ? viewSvg(900) : ''), [tab, printWhat, pset, quat, R.mesh, R.values, doc.name, doc.finish, doc.density, doc.vspec]);
  const printArts = (long: number): string[] => (printWhat === 'sheet' ? sheetList() : [viewSvg(long)].filter(Boolean));
  const printArt = (long: number): string => printArts(long)[0] ?? '';
  const pageName = (PAPERS.find(q => q.key === pset.key)?.label ?? 'Custom').replace(/[^A-Za-z0-9]+/g, '');
  const doPrint = () => { const a = printArts(2000); if (!a.length) { setMsg('Nothing to print yet. Build a solid first.'); return; } setMsg(printSvgs(a, pageMm(pset), doc.name, pset.margin, true)); };
  const doPdf = async () => { const a = printArts(2000); if (!a.length) { setMsg('Nothing to save yet. Build a solid first.'); return; } try { setMsg('Making the PDF…'); await savePdf(a, pageMm(pset), `${base}-${printWhat === 'sheet' ? 'drawing' : 'view'}-${pageName}`, pset.margin, true); setMsg('PDF saved'); } catch (e: any) { setMsg('Could not make the PDF: ' + (e?.message ?? e)); } };
  const showWire = wire || !glOk;
  const vpaint = useMemo(() => (showWire && !wire && Platform.OS === 'web' && doc.vspec ? paintVehicleURL(buildVehicle(doc.vspec, R.values, paintFor(doc.name)), quat, 700, 460, 1.5, 30) : ''), [showWire, wire, doc.vspec, doc.name, R.values, quat]);
  const wireD = useMemo(() => (showWire ? wirePath(R.mesh, quat, 700, 460, 30, edges) : ''), [showWire, R.mesh, quat, edges]);

  const pan = useMemo(() => PanResponder.create({ onStartShouldSetPanResponder: () => true, onPanResponderGrant: () => { last.current = { x: 0, y: 0 }; }, onPanResponderMove: (_e, g) => { const dx = g.dx - last.current.x, dy = g.dy - last.current.y; last.current = { x: g.dx, y: g.dy }; setQuat(q => drag(q, dx, dy)); } }), []);
  useEffect(() => {
    if (Platform.OS !== 'web') return; const node = wrap.current as HTMLElement | null;
    const w = (e: WheelEvent) => { e.preventDefault(); setZoom(z => Math.min(6, Math.max(0.2, z * (e.deltaY > 0 ? 0.92 : 1.09)))); };
    node?.addEventListener?.('wheel', w, { passive: false }); return () => node?.removeEventListener?.('wheel', w);
  }, [view]);

  // ----- parts list and files -----
  const base = (doc.name || 'part').replace(/[^A-Za-z0-9_-]+/g, '_');
  const exportStl = async () => { if (!R.mesh.f.length) { setMsg('Nothing to export yet.'); return; } try { await saveFile(`${base}.stl`, toStl(doc.name, R.mesh)); setMsg('STL saved'); } catch (e: any) { setMsg('Export failed: ' + (e?.message ?? e)); } };
  const exportJson = async () => { try { await saveFile(`${base}.unibuild-part.json`, JSON.stringify(doc, null, 1)); setMsg('Part file saved'); } catch (e: any) { setMsg('Export failed: ' + (e?.message ?? e)); } };
  const newDoc = (d: PartDoc) => { hist.current = []; fut.current = []; setParts(ps => [...ps, d]); setCi(parts.length); setSelStep(d.steps[0]?.id ?? null); setView(d.steps.length ? '3d' : 'sketch'); };

  // ----- pieces -----
  const Timeline = (
    <View style={s.card}>
      <Text style={s.h}>Timeline</Text>
      {doc.steps.map((x, i) => {
        const e = errOf(x.id), on = i < shown, off = x.type !== 'sketch' && (x as FeatureStep).off;
        return (
          <View key={x.id} style={[s.step, selStep === x.id && s.stepOn, !on && { opacity: 0.4 }]}>
            <Pressable testID={`step-${x.id}`} style={{ flex: 1 }} onPress={() => { setSelStep(x.id); setView(x.type === 'sketch' ? 'sketch' : '3d'); if (x.type === 'sketch') setTool('select'); }}>
              <Text style={[s.stepT, off && { textDecorationLine: 'line-through' }]}>{ICON[x.type]} {x.name}</Text>
              {!!e && <Text style={s.errT}>{e}</Text>}
            </Pressable>
            <Pressable onPress={() => move(x.id, -1)}><Text style={s.ic}>↑</Text></Pressable><Pressable onPress={() => move(x.id, 1)}><Text style={s.ic}>↓</Text></Pressable>
            {x.type !== 'sketch' && <Pressable onPress={() => setStep(x.id, { off: !off })}><Text style={s.ic}>{off ? '○' : '●'}</Text></Pressable>}
            <Pressable testID={`del-${x.id}`} onPress={() => remove(x.id)}><Text style={[s.ic, { color: '#b71c1c' }]}>✕</Text></Pressable>
          </View>
        );
      })}
      {!doc.steps.length && <Text style={s.k}>Empty. Add a sketch, draw a closed shape and extrude it.</Text>}
      {doc.upTo !== undefined && <Text style={s.k}>Showing the first {shown} of {doc.steps.length} steps.</Text>}
    </View>
  );
  const Params = (
    <View style={s.card}>
      <Text style={s.h}>Parameters</Text>
      <Text style={s.k}>Use names in any dimension: width/2, depth + 5.</Text>
      {doc.params.map((p, i) => (
        <View key={i} style={s.row}>
          <Exp value={p.name} width={90} onCommit={v => commit(d => ({ ...d, params: d.params.map((q, j) => (j === i ? { ...q, name: v.trim() } : q)) }))} />
          <Text style={s.k}>=</Text>
          <Exp testID={`param-${p.name}`} value={p.expr} width={90} onCommit={v => commit(d => ({ ...d, params: d.params.map((q, j) => (j === i ? { ...q, expr: v } : q)) }))} />
          <Text style={s.k}>{R.values[p.name] !== undefined ? r1(R.values[p.name]) : '?'}</Text>
          <Pressable onPress={() => commit(d => ({ ...d, params: d.params.filter((_, j) => j !== i) }))}><Text style={[s.ic, { color: '#b71c1c' }]}>✕</Text></Pressable>
        </View>
      ))}
      <Chip label="＋ Parameter" go={() => commit(d => ({ ...d, params: [...d.params, { name: `p${d.params.length + 1}`, expr: '10' }] }))} />
    </View>
  );
  const Props = (
    <View style={s.card}>
      <Text style={s.h}>{step ? step.name : 'Properties'}</Text>
      {step && <View style={s.row}><Text style={s.k}>Name</Text><Exp value={step.name} width={150} onCommit={v => setStep(step.id, { name: v })} /></View>}
      {step && step.type === 'pattern' && (
        <>
          <View style={s.row}><Text style={s.k}>Repeats</Text>{doc.steps.filter(x => x.type !== 'sketch' && x.type !== 'pattern').map(x => <Chip key={x.id} label={x.name} on={step.of === x.id} go={() => setStep(step.id, { of: x.id })} />)}</View>
          <View style={s.row}><Chip label="Linear" on={step.mode === 'linear'} go={() => setStep(step.id, { mode: 'linear' })} /><Chip label="Circular" on={step.mode === 'circular'} go={() => setStep(step.id, { mode: 'circular' })} /></View>
          <View style={s.row}><Text style={s.k}>Count</Text><Exp testID="pat-count" value={step.count} width={70} onCommit={v => setStep(step.id, { count: v })} /></View>
          {step.mode === 'linear' ? (
            <View style={s.row}><Text style={s.k}>Spacing x y z</Text><Exp value={step.dx} width={56} onCommit={v => setStep(step.id, { dx: v })} /><Exp value={step.dy} width={56} onCommit={v => setStep(step.id, { dy: v })} /><Exp value={step.dz} width={56} onCommit={v => setStep(step.id, { dz: v })} /></View>
          ) : (
            <>
              <View style={s.row}><Text style={s.k}>Axis</Text>{(['x', 'y', 'z'] as const).map(a => <Chip key={a} label={a} on={step.axis === a} go={() => setStep(step.id, { axis: a })} />)}<Text style={s.k}>Angle</Text><Exp value={step.angle} width={60} onCommit={v => setStep(step.id, { angle: v })} /></View>
              <View style={s.row}><Text style={s.k}>Through x y z</Text><Exp value={step.cx} width={56} onCommit={v => setStep(step.id, { cx: v })} /><Exp value={step.cy} width={56} onCommit={v => setStep(step.id, { cy: v })} /><Exp value={step.cz} width={56} onCommit={v => setStep(step.id, { cz: v })} /></View>
            </>
          )}
        </>
      )}
      {step && (step.type === 'extrude' || step.type === 'revolve') && (
        <>
          <View style={s.row}><Text style={s.k}>Sketch</Text>{doc.steps.filter(x => x.type === 'sketch').map(x => <Chip key={x.id} label={x.name.split(' (')[0]} on={step.sketch === x.id} go={() => setStep(step.id, { sketch: x.id })} />)}</View>
          <View style={s.row}><Text style={s.k}>Operation</Text>{(['new', 'join', 'cut'] as Op[]).map(o => <Chip key={o} testID={`op-${o}`} label={o === 'new' ? 'New body' : o === 'join' ? 'Join' : 'Cut'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</View>
          {step.type === 'extrude' ? (
            <>
              <View style={s.row}><Text style={s.k}>Depth (mm)</Text><Exp testID="depth" value={step.depth} onCommit={v => setStep(step.id, { depth: v })} /></View>
              <View style={s.row}><Chip label="Symmetric about the sketch" on={!!step.symmetric} go={() => setStep(step.id, { symmetric: !step.symmetric })} /></View>
              <View style={s.row}><Text style={s.k}>Round edges R</Text><Exp testID="fillet" value={step.fillet ?? '0'} width={56} onCommit={v => setStep(step.id, { fillet: v })} /><Text style={s.k}>Chamfer</Text><Exp testID="chamfer" value={step.chamfer ?? '0'} width={56} onCommit={v => setStep(step.id, { chamfer: v })} /></View>
              <View style={s.row}><Text style={s.k}>Edges</Text>{(['both', 'top', 'bottom'] as const).map(e => <Chip key={e} label={e === 'both' ? 'Both ends' : e === 'top' ? 'Far end' : 'Near end'} on={(step.edges ?? 'both') === e} go={() => setStep(step.id, { edges: e })} />)}<Text style={s.k}>Draft °</Text><Exp value={step.draft ?? '0'} width={56} onCommit={v => setStep(step.id, { draft: v })} /></View>
              <View style={s.row}><Text style={s.k}>Shell wall</Text><Exp testID="wall" value={step.wall ?? '0'} width={56} onCommit={v => setStep(step.id, { wall: v })} />{(['top', 'bottom', 'both', 'none'] as const).map(e => <Chip key={e} label={e === 'top' ? 'Open far end' : e === 'bottom' ? 'Open near end' : e === 'both' ? 'Open both' : 'Closed'} on={(step.open ?? 'top') === e} go={() => setStep(step.id, { open: e })} />)}</View>
            </>
          ) : <View style={s.row}><Text style={s.k}>Angle (°)</Text><Exp value={step.angle} onCommit={v => setStep(step.id, { angle: v })} /></View>}
        </>
      )}
      {step?.type === 'hole' && (
        <>
          <View style={s.row}><Text style={s.k}>Sketch (circle centres)</Text>{doc.steps.filter(x => x.type === 'sketch').map(x => <Chip key={x.id} label={x.name.split(' (')[0]} on={step.sketch === x.id} go={() => setStep(step.id, { sketch: x.id })} />)}</View>
          <View style={s.row}><Text style={s.k}>Type</Text>{([['simple', 'Simple'], ['cbore', 'Counterbore'], ['csink', 'Countersink']] as const).map(([k, l]) => <Chip key={k} testID={`hole-${k}`} label={l} on={step.hole === k} go={() => setStep(step.id, { hole: k })} />)}</View>
          <View style={s.row}><Text style={s.k}>Diameter (0 = circle size)</Text><Exp testID="hole-dia" value={step.dia} width={64} onCommit={v => setStep(step.id, { dia: v })} /></View>
          <View style={s.row}><Text style={s.k}>Depth (negative flips)</Text><Exp testID="hole-depth" value={step.depth} width={64} onCommit={v => setStep(step.id, { depth: v })} /></View>
          {step.hole !== 'simple' && <View style={s.row}><Text style={s.k}>{step.hole === 'cbore' ? 'C-bore' : 'C-sink'} dia</Text><Exp value={step.cdia} width={64} onCommit={v => setStep(step.id, { cdia: v })} />{step.hole === 'cbore' && <><Text style={s.k}>depth</Text><Exp value={step.cdepth} width={64} onCommit={v => setStep(step.id, { cdepth: v })} /></>}</View>}
        </>
      )}
      {step?.type === 'loft' && (
        <>
          <View style={s.row}><Text style={s.k}>From</Text>{doc.steps.filter(x => x.type === 'sketch').map(x => <Chip key={x.id} label={x.name.split(' (')[0]} on={step.sketch === x.id} go={() => setStep(step.id, { sketch: x.id })} />)}</View>
          <View style={s.row}><Text style={s.k}>To</Text>{doc.steps.filter(x => x.type === 'sketch').map(x => <Chip key={x.id} label={x.name.split(' (')[0]} on={step.sketch2 === x.id} go={() => setStep(step.id, { sketch2: x.id })} />)}</View>
          <View style={s.row}><Text style={s.k}>Operation</Text>{(['new', 'join', 'cut'] as Op[]).map(o => <Chip key={o} label={o === 'new' ? 'New body' : o === 'join' ? 'Join' : 'Cut'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</View>
        </>
      )}
      {step?.type === 'sweep' && (
        <>
          <View style={s.row}><Text style={s.k}>Path x,y,z; x,y,z; …</Text></View>
          <TextInput testID="sweep-path" style={[s.inp, { minHeight: 48 }]} multiline defaultValue={step.path} onEndEditing={e => setStep(step.id, { path: e.nativeEvent.text })} />
          <View style={s.row}><Text style={s.k}>Diameter</Text><Exp value={step.dia} width={60} onCommit={v => setStep(step.id, { dia: v })} /><Text style={s.k}>Bore</Text><Exp value={step.bore} width={60} onCommit={v => setStep(step.id, { bore: v })} /><Text style={s.k}>Bend R</Text><Exp value={step.bend} width={60} onCommit={v => setStep(step.id, { bend: v })} /></View>
          <View style={s.row}><Text style={s.k}>Operation</Text>{(['new', 'join', 'cut'] as Op[]).map(o => <Chip key={o} label={o === 'new' ? 'New body' : o === 'join' ? 'Join' : 'Cut'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</View>
        </>
      )}
      {step?.type === 'thread' && (
        <>
          <View style={s.row}><Text style={s.k}>Axis</Text>{(['x', 'y', 'z'] as const).map(a => <Chip key={a} label={a.toUpperCase()} on={step.axis === a} go={() => setStep(step.id, { axis: a })} />)}<Text style={s.k}>Start x</Text><Exp value={step.cx} width={50} onCommit={v => setStep(step.id, { cx: v })} /><Text style={s.k}>y</Text><Exp value={step.cy} width={50} onCommit={v => setStep(step.id, { cy: v })} /><Text style={s.k}>z</Text><Exp value={step.cz} width={50} onCommit={v => setStep(step.id, { cz: v })} /></View>
          <View style={s.row}><Text style={s.k}>Radius</Text><Exp value={step.r} width={56} onCommit={v => setStep(step.id, { r: v })} /><Text style={s.k}>Pitch</Text><Exp value={step.pitch} width={56} onCommit={v => setStep(step.id, { pitch: v })} /><Text style={s.k}>Length</Text><Exp value={step.length} width={56} onCommit={v => setStep(step.id, { length: v })} /><Text style={s.k}>Depth</Text><Exp value={step.depth} width={56} onCommit={v => setStep(step.id, { depth: v })} /></View>
          <View style={s.row}><Text style={s.k}>Operation</Text>{(['new', 'join', 'cut'] as Op[]).map(o => <Chip key={o} label={o === 'new' ? 'New body' : o === 'join' ? 'Join (ridge)' : 'Cut (groove)'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</View>
        </>
      )}
      {step?.type === 'mirror' && (
        <>
          <View style={s.row}><Text style={s.k}>Mirrors</Text>{doc.steps.filter(x => isSolid(x) && x.id !== step.id && x.type !== 'mirror').map(x => <Chip key={x.id} label={x.name} on={step.of === x.id} go={() => setStep(step.id, { of: x.id })} />)}</View>
          <View style={s.row}><Text style={s.k}>In plane</Text>{([['YZ', 'Left–right (YZ)'], ['XZ', 'Front–back (XZ)'], ['XY', 'Top–bottom (XY)']] as const).map(([p, l]) => <Chip key={p} label={l} on={step.plane === p} go={() => setStep(step.id, { plane: p })} />)}<Text style={s.k}>Offset</Text><Exp value={step.offset} width={60} onCommit={v => setStep(step.id, { offset: v })} /></View>
        </>
      )}
      {step?.type === 'prim' && (
        <>
          <View style={s.row}><Text style={s.k}>Shape</Text>{(['box', 'cylinder', 'sphere', 'cone', 'wedge', 'torus'] as PrimShape[]).map(k => <Chip key={k} label={PRIM_LABEL[k]} on={step.shape === k} go={() => setStep(step.id, { shape: k, name: PRIM_LABEL[k] })} />)}</View>
          <View style={s.row}><Text style={s.k}>{step.shape === 'box' || step.shape === 'wedge' ? 'Length, width, height' : step.shape === 'cylinder' ? 'Radius, –, height' : step.shape === 'sphere' ? 'Radius' : step.shape === 'cone' ? 'Base radius, top radius, height' : 'Ring radius, tube radius'}</Text></View>
          <View style={s.row}><Exp value={step.a} width={64} onCommit={v => setStep(step.id, { a: v })} /><Exp value={step.b} width={64} onCommit={v => setStep(step.id, { b: v })} /><Exp value={step.c} width={64} onCommit={v => setStep(step.id, { c: v })} /></View>
          <View style={s.row}><Text style={s.k}>At x y z</Text><Exp value={step.x} width={56} onCommit={v => setStep(step.id, { x: v })} /><Exp value={step.y} width={56} onCommit={v => setStep(step.id, { y: v })} /><Exp value={step.z} width={56} onCommit={v => setStep(step.id, { z: v })} /></View>
          <View style={s.row}><Text style={s.k}>Operation</Text>{(['new', 'join', 'cut'] as Op[]).map(o => <Chip key={o} label={o === 'new' ? 'New solid' : o === 'join' ? 'Join' : 'Cut'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</View>
        </>
      )}
      {step?.type === 'xform' && (
        <>
          <View style={s.row}>{(['move', 'rotate', 'copy'] as const).map(m => <Chip key={m} label={m === 'move' ? 'Move' : m === 'rotate' ? 'Rotate' : 'Copy'} on={step.mode === m} go={() => setStep(step.id, { mode: m, name: m === 'move' ? 'Move' : m === 'rotate' ? 'Rotate' : 'Copy' })} />)}</View>
          {step.mode !== 'rotate' ? <View style={s.row}><Text style={s.k}>Distance x y z</Text><Exp value={step.dx} width={56} onCommit={v => setStep(step.id, { dx: v })} /><Exp value={step.dy} width={56} onCommit={v => setStep(step.id, { dy: v })} /><Exp value={step.dz} width={56} onCommit={v => setStep(step.id, { dz: v })} /></View>
            : <>
              <View style={s.row}><Text style={s.k}>Angle °</Text><Exp value={step.angle} width={64} onCommit={v => setStep(step.id, { angle: v })} />{(['x', 'y', 'z'] as const).map(a => <Chip key={a} label={a} on={step.axis === a} go={() => setStep(step.id, { axis: a })} />)}</View>
              <View style={s.row}><Text style={s.k}>About point</Text><Exp value={step.cx} width={56} onCommit={v => setStep(step.id, { cx: v })} /><Exp value={step.cy} width={56} onCommit={v => setStep(step.id, { cy: v })} /><Exp value={step.cz} width={56} onCommit={v => setStep(step.id, { cz: v })} /></View>
            </>}
          <Text style={s.k}>Acts on the most recent solid before this step.</Text>
        </>
      )}
      {step?.type === 'combine' && (
        <View style={s.row}>{(['union', 'subtract', 'intersect'] as const).map(m => <Chip key={m} label={m === 'union' ? 'Union' : m === 'subtract' ? 'Subtract' : 'Intersect'} on={step.mode === m} go={() => setStep(step.id, { mode: m, name: m === 'union' ? 'Union' : m === 'subtract' ? 'Subtract' : 'Intersect' })} />)}<Text style={s.k}>The first solid is the base; the others are taken from it.</Text></View>
      )}
      {step?.type === 'sketch' && (
        <>
          <View style={s.row}><Text style={s.k}>Plane</Text>{PLANES.map(p => <Chip key={p} label={p} on={step.plane === p} go={() => setStep(step.id, { plane: p })} />)}</View>
          <View style={s.row}><Text style={s.k}>Offset (mm)</Text><Exp value={step.offset} onCommit={v => setStep(step.id, { offset: v })} /></View>
        </>
      )}
      {!step && <Text style={s.k}>Select a step in the timeline.</Text>}
    </View>
  );
  const Stats = (
    <View style={s.card} testID="stats">
      <Text style={s.h}>Part</Text>
      {R.stats ? (
        <>
          <Text style={s.v}>Volume {r1(R.stats.volume / 1000)} cm³</Text>
          <Text style={s.v}>Mass {R.stats.mass < 1 ? `${r1(R.stats.mass * 1000)} g` : `${r1(R.stats.mass)} kg`} <Text style={s.k}>at {doc.density} kg/m³</Text></Text>
          <Text style={s.v}>Surface {r1(R.stats.area / 100)} cm²</Text>
          <Text style={s.v}>Centre of mass {R.stats.com.map(r1).join(', ')} mm</Text>
          <Text style={s.v}>Size {R.stats.size.map(r1).join(' × ')} mm</Text>
        </>
      ) : <Text style={s.k}>No solid yet.</Text>}
      <View style={s.row}><Text style={s.k}>Density kg/m³</Text><Exp value={String(doc.density)} width={80} onCommit={v => { const n = parseFloat(v); if (n > 0) commit(d => ({ ...d, density: n })); }} /></View>
      <View style={s.row}>{[['Steel', 7850], ['Aluminium', 2700], ['Cast iron', 7200], ['Brass', 8500]].map(([n, v]) => <Chip key={n as string} label={n as string} on={doc.density === v} go={() => commit(d => ({ ...d, density: v as number }))} />)}</View>
      {R.errors.filter(e => e.step === 'params').map((e, i) => <Text key={i} style={s.errT}>{e.msg}</Text>)}
    </View>
  );

  const SketchTools = editingSketch && sk && (
    <Text style={[s.k, info && !info.ok && { color: '#b71c1c' }]}>{info?.message || (sk.pts.length ? '' : 'Pick a drawing tool in the ribbon and tap the canvas.')}{tool !== 'select' && pend.length ? '  Tap the next point.' : ''}{tool === 'select' ? `  ${sel.length} selected. Tap a line, point or circle to select it.` : ''}</Text>
  );

  const SketchCanvas = editingSketch && sk && (
    <Pressable testID="sketch-canvas" style={s.canvas} onLayout={e => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onPress={e => { const n: any = e.nativeEvent ?? {}; const r = (e as any).currentTarget?.getBoundingClientRect?.(); const [x, y] = typeof n.locationX === 'number' && isFinite(n.locationX) ? [n.locationX, n.locationY] : r ? [n.clientX - r.left, n.clientY - r.top] : [0, 0]; tap(x, y); }}
      {...(Platform.OS === 'web' ? ({ onMouseMove: (e: any) => { const r = e.currentTarget.getBoundingClientRect(); const q = snapPt(toMm(e.clientX - r.left, e.clientY - r.top)); setCur(o => (o && o[0] === q[0] && o[1] === q[1] ? o : q)); } } as any) : {})}>
      <Svg width={box.w} height={box.h} pointerEvents="none">
        <Rect x={0} y={0} width={box.w} height={box.h} fill="#fbfdfb" />
        {(() => { const g = vw.k * 10 >= 14 ? 10 : 50, out: any[] = []; const [x0, y1] = toMm(0, 0), [x1, y0] = toMm(box.w, box.h); for (let x = Math.ceil(x0 / g) * g; x <= x1; x += g) out.push(<Line key={'x' + x} x1={toPx([x, 0])[0]} y1={0} x2={toPx([x, 0])[0]} y2={box.h} stroke={x === 0 ? '#5d8f74' : '#e1ece5'} strokeWidth={x === 0 ? 1.5 : 1} />); for (let y = Math.ceil(y0 / g) * g; y <= y1; y += g) out.push(<Line key={'y' + y} x1={0} y1={toPx([0, y])[1]} x2={box.w} y2={toPx([0, y])[1]} stroke={y === 0 ? '#5d8f74' : '#e1ece5'} strokeWidth={y === 0 ? 1.5 : 1} />); return out; })()}
        {sk.lines.map(l => { const a = sk.pts.find(p => p.id === l.a)!, b = sk.pts.find(p => p.id === l.b)!, A = toPx([a.x, a.y]), B = toPx([b.x, b.y]); return <Line key={l.id} x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} stroke={sel.includes(l.id) ? '#d81b60' : l.axis ? '#e08a00' : '#146c43'} strokeWidth={sel.includes(l.id) ? 3.5 : 2.5} strokeDasharray={l.axis ? '10 5' : undefined} />; })}
        {sk.circles.map(c => { const o = sk.pts.find(p => p.id === c.c)!, P = toPx([o.x, o.y]); return <Circle key={c.id} cx={P[0]} cy={P[1]} r={c.r * vw.k} fill="none" stroke={sel.includes(c.id) ? '#d81b60' : '#146c43'} strokeWidth={sel.includes(c.id) ? 3.5 : 2.5} />; })}
        {sk.pts.map(p => { const P = toPx([p.x, p.y]), fixed = sk.cons.some(c => c.t === 'fix' && c.p === p.id); return <Rect key={p.id} x={P[0] - 4} y={P[1] - 4} width={8} height={8} fill={sel.includes(p.id) ? '#d81b60' : fixed ? '#0a2e1f' : '#fff'} stroke="#146c43" strokeWidth={1.5} />; })}
        {sk.cons.map(c => {
          if (c.t === 'length') { const l = sk.lines.find(q => q.id === c.l); if (!l) return null; const a = sk.pts.find(p => p.id === l.a)!, b = sk.pts.find(p => p.id === l.b)!, M = toPx([(a.x + b.x) / 2, (a.y + b.y) / 2]); return <SvgText key={c.id} x={M[0] + 6} y={M[1] - 6} fontSize={12} fill="#1565c0">{r1(Math.hypot(b.x - a.x, b.y - a.y))}</SvgText>; }
          if (c.t === 'radius') { const ci = sk.circles.find(q => q.id === c.c); if (!ci) return null; const o = sk.pts.find(p => p.id === ci.c)!, P = toPx([o.x, o.y]); return <SvgText key={c.id} x={P[0] + 4} y={P[1] - 4} fontSize={12} fill="#1565c0">R{r1(ci.r)}</SvgText>; }
          if (c.t === 'horizontal' || c.t === 'vertical') { const l = sk.lines.find(q => q.id === c.l); if (!l) return null; const a = sk.pts.find(p => p.id === l.a)!, b = sk.pts.find(p => p.id === l.b)!, M = toPx([(a.x + b.x) / 2, (a.y + b.y) / 2]); return <SvgText key={c.id} x={M[0] - 4} y={M[1] + 14} fontSize={11} fill="#8a3ffc">{c.t === 'horizontal' ? '—' : '|'}</SvgText>; }
          return null;
        })}
        {pend[0] && cur && <SvgG>{tool === 'rect' ? <Rect x={Math.min(toPx(pend[0])[0], toPx(cur)[0])} y={Math.min(toPx(pend[0])[1], toPx(cur)[1])} width={Math.abs(toPx(cur)[0] - toPx(pend[0])[0])} height={Math.abs(toPx(cur)[1] - toPx(pend[0])[1])} fill="none" stroke="#ffb300" strokeWidth={1.5} strokeDasharray="6 4" /> : tool === 'circle' ? <Circle cx={toPx(pend[0])[0]} cy={toPx(pend[0])[1]} r={Math.hypot(cur[0] - pend[0][0], cur[1] - pend[0][1]) * vw.k} fill="none" stroke="#ffb300" strokeWidth={1.5} strokeDasharray="6 4" /> : <Line x1={toPx(pend[0])[0]} y1={toPx(pend[0])[1]} x2={toPx(cur)[0]} y2={toPx(cur)[1]} stroke="#ffb300" strokeWidth={1.5} strokeDasharray="6 4" />}</SvgG>}
        {cur && tool !== 'select' && <Circle cx={toPx(cur)[0]} cy={toPx(cur)[1]} r={5} fill="none" stroke="#ffb300" strokeWidth={1.5} />}
      </Svg>
      {cur && <Text style={s.coord}>{r1(cur[0])}, {r1(cur[1])} mm</Text>}
    </Pressable>
  );

  const Viewport = (
    <View ref={wrap} testID="viewport3d" style={s.canvas} {...pan.panHandlers}>
      {R.mesh.f.length ? (showWire && !wire && vpaint ? <Image source={{ uri: vpaint }} style={{ width: '100%', height: '100%', transform: [{ scale: zoom }] }} resizeMode="contain" /> : showWire ? <Svg width="100%" height="100%" viewBox="0 0 700 460" preserveAspectRatio="xMidYMid meet"><SvgG transform={`translate(350 230) scale(${zoom}) translate(-350 -230)`}><Path d={wireD} stroke="#146c43" strokeWidth={1.2} fill="none" /></SvgG></Svg> : <PartScene mesh={R.mesh} quat={quat} zoom={zoom} name={doc.name} density={doc.density} vehicle={doc.kind === 'vehicle'} vspec={doc.vspec} params={R.values} finish={doc.finish} />) : <Text style={[s.k, { padding: 20 }]}>Nothing to show yet. Sketch a closed shape on a plane and extrude it.</Text>}
      <Text style={s.vtag}>[−][{vn}][{showWire ? 'Wireframe' : 'Shaded with edges'}]</Text>
      <View style={s.vcube}>{([['top', 'Top', 'TOP'], ['front', 'Front', 'FRONT'], ['right', 'Right', 'RIGHT'], ['iso', 'SW Isometric', 'ISO']] as const).map(([k, l, t]) => <Pressable key={k} onPress={() => look(k, l)} style={[s.vcf, vn === l && { backgroundColor: '#146c43' }]}><Text style={[s.vcfT, vn === l && { color: '#fff' }]}>{t}</Text></Pressable>)}</View>
      <View style={s.vbtns}>{Object.entries(VIEWS).filter(([k]) => ['iso', 'front', 'right', 'top'].includes(k)).map(([k, v]) => <Chip key={k} label={v.label} go={() => { setQuat(v.q); setVn(k === 'iso' ? 'SW Isometric' : v.label); }} />)}<Chip label="Turn 15° ↻" go={() => setQuat(q => turn(q, 'y', Math.PI / 12))} />{glOk && <Chip label={wire ? 'Solid view' : 'Wire view'} go={() => setWire(w => !w)} />}</View>
    </View>
  );

  const Center = (
    <View style={s.center}>
      {tab === 'board' ? (
        Platform.OS === 'web' ? <DrawingStudio key="board" doc={board} parts={[board]} mesh={EMPTY_MESH} values={{}} mass={0} matName="" look={lookD} commit={commitBoard} setMsg={setMsg} base="sketch" save={saveFile} onPdf={() => setMsg('Use File ▸ Print / PDF inside the board')} onPrint={() => setMsg('Use File ▸ Print / PDF inside the board')} phone={!wide} startGroup="sketch" startGrid /> : <Text style={s.hint}>The 2D board needs the web or desktop app.</Text>
      ) : tab === 'draw' && Platform.OS === 'web' && doc.kind !== 'vehicle' && printWhat === 'sheet' ? (
        <DrawingStudio doc={doc} parts={parts} bom={asmData?.bom} mesh={dMesh} values={R.values} mass={dMass} matName={asmData ? 'VARIOUS' : matName} look={lookD} commit={commit} setMsg={setMsg} base={base} save={saveFile} onPdf={() => { void doPdf(); }} onPrint={doPrint} phone={!wide} />
      ) : tab === 'draw' ? (
        <ScrollView contentContainerStyle={{ padding: 10 }}>
          {Platform.OS !== 'web' ? <Text style={s.errT}>Printing and PDF are in the web version.</Text> : <>
            <View style={s.printBox}><Text style={s.printH}>Print or save as PDF: choose the paper or canvas size</Text><PrintOptions setup={pset} set={setPset} testID="print-options" /></View>
            {printWhat === 'sheet'
              ? <Text style={s.errT}>Nothing to draw yet. Build a solid first.</Text>
              : (viewPrev ? React.createElement('div', { 'data-testid': 'view-sheet', style: { width: '100%', maxWidth: 900, background: '#fff', borderRadius: 4, lineHeight: 0, border: '1px solid #cfdcd4', aspectRatio: `${pageMm(pset)[0] - 2 * pset.margin} / ${pageMm(pset)[1] - 2 * pset.margin}`, padding: 0 }, dangerouslySetInnerHTML: { __html: viewPrev.replace(/width="\d+" height="\d+"/, 'style="width:100%;height:100%;display:block"') } }) : <Text style={s.errT}>Nothing to show yet. Build a solid first.</Text>)}
          </>}
        </ScrollView>
      ) : view === 'sketch' && editingSketch ? <>{SketchTools}{SketchCanvas}{editingSketch && sk && sk.cons.length > 0 && (
        <ScrollView horizontal style={{ maxHeight: 34 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>{sk.cons.map(c => <Pressable key={c.id} onPress={() => edit(s2 => ({ ...s2, cons: s2.cons.filter(q => q.id !== c.id) }))}><Text style={s.conT}>{c.t}{'v' in c ? ` ${c.v}` : ''} ✕</Text></Pressable>)}</ScrollView>
      )}</> : Viewport}
    </View>
  );

  // ----- commands -----
  const conLine = (c: 'horizontal' | 'vertical') => (lines.length === 1 ? addCon({ t: c, l: lines[0].id }) : setMsg('Select one line: choose Select in Draw, then tap a line.'));
  const conPair = (c: 'parallel' | 'perpendicular' | 'equal') => (lines.length === 2 ? addCon({ t: c, l1: lines[0].id, l2: lines[1].id }) : setMsg('Select two lines.'));
  const dimLine = (c: 'length' | 'angle') => (lines.length === 1 && dimv ? addCon({ t: c, l: lines[0].id, v: dimv }) : setMsg('Select one line and type the value first.'));
  const dimPts = (c: 'dx' | 'dy') => (pts.length === 2 && dimv ? addCon({ t: c, a: pts[0].id, b: pts[1].id, v: dimv }) : setMsg('Select two points and type the distance first.'));
  const doChamfer = () => { if (pts.length !== 1) { setMsg('Select one corner point where two lines meet.'); return; } const r = chamferCorner(sk!, pts[0].id, parseFloat(opt.chamfer)); if (!r) { setMsg('That point is not a corner of exactly two lines, or the cut is longer than a line.'); return; } edit(() => r); setSel([]); };
  const doBolt = () => { edit(s2 => boltCircle(s2, [0, 0], parseFloat(opt.pcd) || 100, parseInt(opt.bn) || 4, parseFloat(opt.bd) || 10)); setMsg('Bolt circle drawn about the sketch origin. Select a circle to dimension or move it.'); };
  const isSolid = (x: Step) => x.type !== 'sketch' && x.type !== 'pattern' && x.type !== 'xform' && x.type !== 'combine';
  const featureId = () => (step && isSolid(step) ? step.id : [...doc.steps].reverse().find(isSolid)?.id);
  const addStep = (st: Step, name: string) => { commit(d => ({ ...d, upTo: undefined, steps: [...d.steps, st] })); setSelStep(st.id); setView('3d'); setMsg(name); };
  const addHole = (kind: 'simple' | 'cbore' | 'csink') => {
    const sk = lastSketchId(); if (!sk || !doc.steps.some(x => x.type !== 'sketch' && x.type !== 'pattern')) { setMsg('Make a body first, then sketch circles where the holes go on one of its faces and add a hole.'); return; }
    addStep({ id: uid('f'), type: 'hole', name: kind === 'simple' ? 'Hole' : kind === 'cbore' ? 'Counterbored hole' : 'Countersunk hole', sketch: sk, hole: kind, dia: '0', cdia: kind === 'simple' ? '0' : '18', cdepth: '6', depth: '20' } as HoleStep, 'Hole added. Each circle centre in the sketch gets a hole. Depth goes along the sketch normal; use a negative depth to drill the other way.');
  };
  const addLoft = () => {
    const sks = doc.steps.filter(x => x.type === 'sketch'); if (sks.length < 2) { setMsg('Draw two closed sketches on the same plane (give the second one an offset), then loft.'); return; }
    addStep({ id: uid('f'), type: 'loft', name: 'Loft', sketch: sks[sks.length - 2].id, sketch2: sks[sks.length - 1].id, op: doc.steps.some(isSolid) ? 'join' : 'new' } as LoftStep, 'Loft added. Choose the two sketches it blends between.');
  };
  const addThread = () => addStep({ id: uid('f'), type: 'thread', name: 'Thread', axis: 'z', cx: '0', cy: '0', cz: '0', r: '5', pitch: '1.5', length: '20', depth: '0.9', op: doc.steps.some(isSolid) ? 'join' : 'new' } as ThreadStep, 'Thread added: a helical ridge about the axis. Set the radius of the surface it starts from, the pitch and the length. Depth above zero grows outward, below zero grows inward; use Cut for a groove or an internal thread.');
  const addSweep = () => addStep({ id: uid('f'), type: 'sweep', name: 'Sweep', path: '0,0,0; 0,0,80; 60,0,80; 60,0,0', dia: '16', bore: '0', bend: '15', op: doc.steps.some(isSolid) ? 'join' : 'new' } as SweepStep, 'Sweep added: a bar or tube along the path, with rounded bends. Edit the path points, diameter and bend radius.');
  const addMirror = () => { const f = featureId(); if (!f) { setMsg('Add a feature first, then mirror it.'); return; } addStep({ id: uid('f'), type: 'mirror', name: 'Mirror', of: f, plane: 'YZ', offset: '0' } as MirrorStep, 'Mirror added. Choose the feature and the plane.'); };
  const doFillet = () => { if (pts.length !== 1) { setMsg('Select one corner point where two lines meet.'); return; } const r = filletCorner(sk!, pts[0].id, parseFloat(opt.fillet)); if (!r) { setMsg('That point is not a corner of exactly two lines, or the radius is too big for the lines.'); return; } edit(() => r); setMsg('Corner rounded.'); };
  const addPattern = (mode: 'linear' | 'circular') => {
    const f = featureId(); if (!f) { setMsg('Add an extrude or revolve first, then pattern it.'); return; }
    const pid = uid('f');
    commit(d => ({ ...d, upTo: undefined, steps: [...d.steps, { id: pid, type: 'pattern', name: mode === 'linear' ? 'Linear pattern' : 'Circular pattern', of: f, mode, count: mode === 'linear' ? '3' : '4', dx: '20', dy: '0', dz: '0', axis: 'z', angle: '360', cx: '0', cy: '0', cz: '0' } as PatternStep] })); setSelStep(pid); setView('3d');
  };
  // ----- 3D modelling from scratch: primitives, move/rotate/copy, arrays, union/subtract/intersect, and a command line -----
  const [pz, setPz] = useState({ x: '0', y: '0', z: '0', a: '40', b: '40', c: '40' }), setP = (k: keyof typeof pz) => (v: string) => setPz(o => ({ ...o, [k]: v }));
  const [xf, setXf] = useState({ dx: '50', dy: '0', dz: '0', angle: '45', axis: 'z' as 'x' | 'y' | 'z', n: '4' }), setX = (k: keyof typeof xf) => (v: string) => setXf(o => ({ ...o, [k]: v }));
  const [cmd, setCmd] = useState(''), [log, setLog] = useState<string[]>(['Type a command (BOX, CYLINDER, SPHERE, CONE, MOVE, ROTATE, COPY, ARRAYPOLAR, ARRAYRECT, MIRROR, UNION, SUBTRACT, INTERSECT, VIEW, UNDO) or HELP.']);
  const say = (t: string) => setLog(l => [...l.slice(-30), t]);
  const addPrim = (shape: PrimShape, nums?: number[], at?: number[]) => {
    const dflt: Record<PrimShape, [string, string, string]> = { box: [pz.a, pz.b, pz.c], cylinder: [pz.a, '0', pz.c], sphere: [pz.a, '0', '0'], cone: [pz.a, '0', pz.c], wedge: [pz.a, pz.b, pz.c], torus: [pz.a, String(Math.max(1, parseFloat(pz.a) / 4 || 5)), '0'] };
    const v = dflt[shape].map(String), n = nums && nums.length ? nums.map(String) : null;
    let a = v[0], b = v[1], c = v[2];
    if (n) { if (shape === 'box' || shape === 'wedge') { a = n[0]; b = n[1] ?? n[0]; c = n[2] ?? n[0]; } else if (shape === 'cylinder') { a = n[0]; c = n[1] ?? n[0]; } else if (shape === 'sphere') a = n[0]; else if (shape === 'cone') { a = n[0]; b = n.length > 2 ? n[1] : '0'; c = n[n.length - 1]; } else { a = n[0]; b = n[1] ?? String(parseFloat(n[0]) / 4); } }
    const sid = uid('f'), has = doc.steps.some(x => isSolid(x) && !(x as any).off);
    // a new solid is a separate body so it can be copied, arrayed and then subtracted, as in AutoCAD
    addStep({ id: sid, type: 'prim', name: PRIM_LABEL[shape], shape, x: String(at?.[0] ?? pz.x), y: String(at?.[1] ?? pz.y), z: String(at?.[2] ?? pz.z), a, b, c, op: 'new' } as PrimStep, `${PRIM_LABEL[shape]} added${has ? ' as a separate solid' : ''}. Change its size and position in Properties.`);
  };
  const addXform = (mode: 'move' | 'rotate' | 'copy', over: Partial<XformStep> = {}) => {
    if (!doc.steps.some(x => isSolid(x) && !(x as any).off)) { setMsg('Make a solid first.'); return; }
    addStep({ id: uid('f'), type: 'xform', name: mode === 'move' ? 'Move' : mode === 'rotate' ? 'Rotate' : 'Copy', mode, dx: xf.dx, dy: xf.dy, dz: xf.dz, axis: xf.axis, angle: xf.angle, cx: '0', cy: '0', cz: '0', ...over } as XformStep, `${mode === 'move' ? 'Moved' : mode === 'rotate' ? 'Rotated' : 'Copied'} the last solid. Edit the numbers in Properties.`);
  };
  const addCombine = (mode: 'union' | 'subtract' | 'intersect') => {
    addStep({ id: uid('f'), type: 'combine', name: mode === 'union' ? 'Union' : mode === 'subtract' ? 'Subtract' : 'Intersect', mode } as CombineStep, mode === 'subtract' ? 'Subtracted the other solids from the first one.' : mode === 'union' ? 'United all solids into one.' : 'Kept only what the solids share.');
  };
  const arrayOf = (mode: 'linear' | 'circular', n: number, angle = 360) => {
    const f = featureId(); if (!f) { setMsg('Make a solid first, then array it.'); return; }
    const pid = uid('f');
    commit(d => ({ ...d, upTo: undefined, steps: [...d.steps, { id: pid, type: 'pattern', name: mode === 'linear' ? 'Rectangular array' : 'Polar array', of: f, mode, count: String(n), dx: xf.dx, dy: xf.dy, dz: xf.dz, axis: xf.axis, angle: String(angle), cx: '0', cy: '0', cz: '0' } as PatternStep] })); setSelStep(pid); setView('3d'); setMsg(`${mode === 'linear' ? 'Rectangular' : 'Polar'} array of ${n}. Edit spacing or centre in Properties.`);
  };
  const look = (n: string, label: string) => { const v = (VIEWS as any)[n]; if (v) { setQuat(v.q); setVn(label); } return !!v; };
  const runCmd = (raw: string) => {
    const t = raw.trim(); if (!t) return; say(`Command: ${t}`);
    const [c0, ...rest] = t.split(/[\s,]+/), c = c0.toLowerCase(), nums = rest.map(Number).filter(n => Number.isFinite(n));
    const prim: Record<string, PrimShape> = { box: 'box', cylinder: 'cylinder', cyl: 'cylinder', sphere: 'sphere', cone: 'cone', wedge: 'wedge', torus: 'torus' };
    if (prim[c]) { addPrim(prim[c], nums); say(`${PRIM_LABEL[prim[c]]} created.`); }
    else if (c === 'move' || c === 'm') { addXform('move', nums.length ? { dx: String(nums[0] ?? 0), dy: String(nums[1] ?? 0), dz: String(nums[2] ?? 0) } : {}); say('Moved.'); }
    else if (c === 'copy' || c === 'co') { addXform('copy', nums.length ? { dx: String(nums[0] ?? 0), dy: String(nums[1] ?? 0), dz: String(nums[2] ?? 0) } : {}); say('Copied.'); }
    else if (c === 'rotate' || c === 'ro') { const ax = (rest.find(w => /^[xyz]$/i.test(w)) ?? xf.axis).toLowerCase() as 'x' | 'y' | 'z'; addXform('rotate', { angle: String(nums[0] ?? xf.angle), axis: ax }); say('Rotated.'); }
    else if (c === 'arraypolar' || c === 'ap') { arrayOf('circular', Math.round(nums[0] ?? parseFloat(xf.n)) || 4, nums[1] ?? 360); say('Polar array made.'); }
    else if (c === 'arrayrect' || c === 'array' || c === 'ar') { if (nums.length >= 2) { setXf(o => ({ ...o, dx: String(nums[1]), dy: String(nums[2] ?? 0), dz: String(nums[3] ?? 0) })); xf.dx = String(nums[1]); xf.dy = String(nums[2] ?? 0); xf.dz = String(nums[3] ?? 0); } arrayOf('linear', Math.round(nums[0] ?? parseFloat(xf.n)) || 3); say('Rectangular array made.'); }
    else if (c === 'mirror' || c === 'mi') { addMirror(); say('Mirrored.'); }
    else if (c === 'union' || c === 'uni') addCombine('union');
    else if (c === 'subtract' || c === 'su') addCombine('subtract');
    else if (c === 'intersect' || c === 'in') addCombine('intersect');
    else if (c === 'extrude' || c === 'ext') { addFeature('extrude'); if (nums[0]) { const f = [...doc.steps].reverse().find(x => x.type === 'extrude'); void f; } say('Extruded the last sketch.'); }
    else if (c === 'revolve' || c === 'rev') { addFeature('revolve'); say('Revolved the last sketch.'); }
    else if (c === 'loft') addLoft(); else if (c === 'sweep') addSweep();
    else if (c === 'undo' || c === 'u') undo(); else if (c === 'redo') redo();
    else if (c === 'view' || c === 'v') { const w = (rest[0] ?? 'iso').toLowerCase(); const m: Record<string, [string, string]> = { front: ['front', 'Front'], top: ['top', 'Top'], right: ['right', 'Right'], left: ['left', 'Left'], back: ['back', 'Back'], iso: ['iso', 'SW Isometric'] }; if (!m[w] || !look(m[w][0], m[w][1])) say('Views: front, top, right, left, back, iso.'); }
    else if (c === 'wire' || c === 'wireframe') { setWire(true); say('Wireframe.'); } else if (c === 'shaded' || c === 'shade') { setWire(false); say('Shaded with edges.'); }
    else if (c === 'zoom' || c === 'z') { setZoom(1); setQuat(VIEWS.iso.q); setVn('SW Isometric'); say('Zoom extents.'); }
    else if (c === 'help' || c === '?') say('BOX l w h · CYLINDER r h · SPHERE r · CONE r1 r2 h · WEDGE l w h · TORUS R r · MOVE dx dy dz · COPY dx dy dz · ROTATE deg [x|y|z] · ARRAYPOLAR n [angle] · ARRAYRECT n dx dy dz · MIRROR · UNION · SUBTRACT · INTERSECT · EXTRUDE · REVOLVE · VIEW front|top|right|iso · WIRE · SHADED · UNDO · REDO');
    else say(`Unknown command "${c0}". Type HELP.`);
  };
  const finishSketch = () => { setView('3d'); setTool('select'); };
  const tplDone = useRef('');
  useEffect(() => {
    if (!ready) return;
    const k = `${tpl ?? ''}|${tabQ ?? ''}`; if (tplDone.current === k) return; tplDone.current = k;
    const x = TEMPLATES.find(q => q.key === tpl);
    if (x) { newDoc(x.make()); setWs(x.group === 'mechanical' ? 'mech' : 'auto'); setTab('tpl'); setMsg(`${x.label} opened. Change its parameters on the left or any step in the timeline.`); }
    else if (tabQ === 'mech' || tabQ === 'auto' || tabQ === 'veh' || tabQ === 'brand') { setWs(tabQ === 'mech' ? 'mech' : 'auto'); setTab('tpl'); }
  }, [ready, tpl, tabQ]);
  const fromTemplate = (mk: () => PartDoc) => { newDoc(mk()); setTab('home'); setMsg('Template opened as a new part. Change its parameters on the left, or any step in the timeline.'); };
  const TAB_HINT: Record<Tab, string> = {
    board: 'A blank, very large 2D sheet with no template: draw, modify, dimension and constrain like AutoCAD or SolidWorks. Saved on this device.',
    draw: 'An engineering drawing sheet made from the part: three views, a hatched half section, an isometric view, sizes, callouts and a title block. Download it as SVG or print it.',
    tpl: ws === 'mech' ? 'Ready-made parametric machine parts. Each opens as a new part: change the parameters (left) to resize it, or open any step to see how it was built.' : 'Complete vehicles, brand models, vehicle parts and components. Open one, then change its parameters and the whole thing rebuilds. Brand models use the maker\'s published dimensions and kerb weight with a generic body style, not the maker\'s own design.',
    home: 'Build from scratch: add a Box, Cylinder, Sphere or Cone, copy it, arrange copies with an Array, then Subtract them from the first solid. Or type commands in the command line under the view.',
    solid: 'Extrude, revolve, loft and sweep sketches, drill holes, repeat features and set whether each one joins, cuts or is a new body.',
    edit: '1 New sketch on a plane. 2 Draw a closed shape and constrain it. 3 Extrude or revolve it into a solid (join, cut or new body). 4 Repeat features with patterns.',
    file: 'Parts are kept on this device. Export STL for printing or CAM; save a part file to share or back up, and paste one back to open it. Sign out is here too.',
    inspect: 'Volume, mass, size and centre of mass update as you edit. Use the view buttons to look at the part from any side.',
    opts: 'Material sets the mass and the finish of the 3D view. Choose how the part is shown.',
    mods: 'Switch between the three workspaces, open the manual, or go back to the launcher.',
  };

  const Ribbon = (
    <View style={s.ribbon}>
      <View style={s.tabs}>{TABS.map(([k, l]) => <Pressable key={k} testID={`tab-${k}`} onPress={() => { setTab(k); if (k === 'edit' && !editingSketch) { const f = doc.steps.find(x => x.type === 'sketch'); if (f) { setSelStep(f.id); setView('sketch'); } } }} style={[s.tab, tab === k && s.tabOn]}><Text style={[s.tabT, tab === k && { color: '#0a2e1f' }]}>{l}</Text></Pressable>)}</View>
      <View style={s.railRow}>
      <Pressable testID="ribbon-left" accessibilityLabel="Scroll ribbon left" onPress={() => rail(-1)} style={s.arrow}><Text style={s.arrowT}>◀</Text></Pressable>
      <ScrollView ref={railRef} horizontal showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={e => { railX.current = e.nativeEvent.contentOffset.x; }} style={{ flex: 1 }} contentContainerStyle={s.groups}>
        {tab === 'edit' && <>
          <Grp title="Sketch">{PLANES.map(p => <B key={p} testID={`add-sketch-${p}`} icon="✎" label={`New on ${p}`} go={() => addSketch(p)} />)}<B testID="finish-sketch" icon="✓" label="Finish" go={finishSketch} /></Grp>
          <Grp title="Draw">
            <B testID="tool-select" icon="⌖" label="Select" on={tool === 'select'} go={() => { setTool('select'); setPend([]); }} />
            <B testID="tool-line" icon="∕" label="Line" on={tool === 'line'} go={() => { setTool('line'); setPend([]); }} />
            <B testID="tool-rect" icon="▭" label="Rectangle" on={tool === 'rect'} go={() => { setTool('rect'); setPend([]); }} />
            <B testID="tool-circle" icon="◯" label="Circle" on={tool === 'circle'} go={() => { setTool('circle'); setPend([]); }} />
            <B testID="tool-polygon" icon="⬡" label="Polygon" on={tool === 'polygon'} go={() => { setTool('polygon'); setPend([]); }} />
            <B testID="tool-axis" icon="┄" label="Axis line" on={tool === 'axis'} go={() => { setTool('axis'); setPend([]); }} />
            <View style={s.fld}><Text style={s.fl}>Sides</Text><Exp value={opt.sides} width={48} onCommit={setO('sides')} /></View>
          </Grp>
          <Grp title="Constrain"><B icon="—" label="Horizontal" go={() => conLine('horizontal')} /><B icon="|" label="Vertical" go={() => conLine('vertical')} /><B icon="∥" label="Parallel" go={() => conPair('parallel')} /><B icon="⟂" label="Perpendicular" go={() => conPair('perpendicular')} /><B icon="＝" label="Equal" go={() => conPair('equal')} /><B icon="●" label="Coincident" go={() => (pts.length === 2 ? addCon({ t: 'coincident', a: pts[0].id, b: pts[1].id }) : setMsg('Select two points.'))} /><B testID="fix-pt" icon="⚓" label="Fix point" go={() => (pts.length === 1 ? addCon({ t: 'fix', p: pts[0].id }) : setMsg('Select one point.'))} /></Grp>
          <Grp title="Dimension">
            <View style={s.fld}><Text style={s.fl}>Value</Text><Exp testID="dim-input" value={dimv} width={84} onCommit={setDimv} /></View>
            <B testID="set-length" icon="↔" label="Length" go={() => dimLine('length')} /><B icon="∠" label="Angle°" go={() => dimLine('angle')} /><B testID="set-radius" icon="R" label="Radius" go={() => (circs.length === 1 && dimv ? addCon({ t: 'radius', c: circs[0].id, v: dimv }) : setMsg('Select one circle and type the radius first.'))} /><B icon="⇥" label="Δ X" go={() => dimPts('dx')} /><B icon="⇧" label="Δ Y" go={() => dimPts('dy')} />
          </Grp>
          <Grp title="Modify">
            <View style={s.fld}><Text style={s.fl}>Dist.</Text><Exp value={opt.chamfer} width={48} onCommit={setO('chamfer')} /></View><B icon="◣" label="Chamfer corner" go={doChamfer} /><View style={s.fld}><Text style={s.fl}>R</Text><Exp value={opt.fillet} width={48} onCommit={setO('fillet')} /></View><B testID="fillet-corner" icon="◜" label="Round corner" go={doFillet} />
            <View style={s.fld}><Text style={s.fl}>Count</Text><Exp value={opt.bn} width={44} onCommit={setO('bn')} /><Text style={s.fl}>PCD</Text><Exp value={opt.pcd} width={56} onCommit={setO('pcd')} /><Text style={s.fl}>Hole ⌀</Text><Exp value={opt.bd} width={48} onCommit={setO('bd')} /></View><B testID="bolt-circle" icon="✲" label="Bolt circle" go={doBolt} />
            <B testID="del-sel" icon="🗑" label="Delete" danger go={delSel} /><B icon="⤢" label="Fit view" go={fit} />
            <View style={s.fld}><Text style={s.fl}>Snap</Text>{[1, 5, 10].map(n => <Chip key={n} label={`${n}`} on={snap === n} go={() => setSnap(n)} />)}</View>
          </Grp>
        </>}
        {tab === 'home' && <>
          <Grp title="Modeling">
            {(['box', 'cylinder', 'sphere', 'cone', 'wedge', 'torus'] as PrimShape[]).map(k => <B key={k} testID={`prim-${k}`} icon={{ box: '▣', cylinder: '⬭', sphere: '●', cone: '▲', wedge: '◢', torus: '◎' }[k]} label={PRIM_LABEL[k]} go={() => addPrim(k)} />)}
            <View style={{ gap: 3 }}>
              <View style={s.fld}><Text style={s.fl}>Size</Text><Exp value={pz.a} width={46} onCommit={setP('a')} /><Exp value={pz.b} width={46} onCommit={setP('b')} /><Exp value={pz.c} width={46} onCommit={setP('c')} /></View>
              <View style={s.fld}><Text style={s.fl}>At</Text><Exp value={pz.x} width={46} onCommit={setP('x')} /><Exp value={pz.y} width={46} onCommit={setP('y')} /><Exp value={pz.z} width={46} onCommit={setP('z')} /></View>
            </View>
            <B testID="home-extrude" icon="▮" label="Extrude" go={() => addFeature('extrude')} /><B icon="◐" label="Revolve" go={() => addFeature('revolve')} /><B icon="◭" label="Loft" go={addLoft} /><B icon="〰" label="Sweep" go={addSweep} />
          </Grp>
          <Grp title="Draw">
            {PLANES.map(p => <B key={p} icon="✎" label={`Sketch ${p}`} go={() => { addSketch(p); setTab('edit'); }} />)}
            <B icon="∕" label="Line" go={() => { addSketch('XY'); setTab('edit'); setTool('line'); }} /><B icon="▭" label="Rectangle" go={() => { addSketch('XY'); setTab('edit'); setTool('rect'); }} /><B icon="◯" label="Circle" go={() => { addSketch('XY'); setTab('edit'); setTool('circle'); }} />
          </Grp>
          <Grp title="Modify">
            <View style={{ gap: 3 }}>
              <View style={s.fld}><Text style={s.fl}>Move X Y Z</Text><Exp value={xf.dx} width={46} onCommit={setX('dx')} /><Exp value={xf.dy} width={46} onCommit={setX('dy')} /><Exp value={xf.dz} width={46} onCommit={setX('dz')} /></View>
              <View style={s.fld}><Text style={s.fl}>Rotate °</Text><Exp value={xf.angle} width={46} onCommit={setX('angle')} />{(['x', 'y', 'z'] as const).map(a => <Chip key={a} label={a} on={xf.axis === a} go={() => setXf(o => ({ ...o, axis: a }))} />)}</View>
            </View>
            <B testID="mod-move" icon="✥" label="Move" go={() => addXform('move')} /><B testID="mod-rotate" icon="⟳" label="Rotate" go={() => addXform('rotate')} /><B testID="mod-copy" icon="⧉" label="Copy" go={() => addXform('copy')} /><B icon="⇋" label="Mirror" go={addMirror} />
            <View style={s.fld}><Text style={s.fl}>Items</Text><Exp value={xf.n} width={44} onCommit={setX('n')} /></View>
            <B testID="mod-arrayrect" icon="⋮⋮" label="Array" sub="Rectangular" go={() => arrayOf('linear', parseInt(xf.n) || 3)} /><B testID="mod-arraypolar" icon="✲" label="Array" sub="Polar" go={() => arrayOf('circular', parseInt(xf.n) || 4)} />
            <B icon="↶" label="Undo" go={undo} /><B icon="↷" label="Redo" go={redo} />
          </Grp>
          <Grp title="Solid Editing"><B testID="se-union" icon="∪" label="Union" go={() => addCombine('union')} /><B testID="se-subtract" icon="−" label="Subtract" sub="First minus the rest" go={() => addCombine('subtract')} /><B testID="se-intersect" icon="∩" label="Intersect" go={() => addCombine('intersect')} /><B icon="○" label="Hole" go={() => addHole('simple')} /></Grp>
          <Grp title="Section"><B icon="◧" label="Section Plane" sub="Half-section on the drawing sheet" go={() => setTab('draw')} /></Grp>
          <Grp title="Coordinates and view">
            {([['iso', 'SW Isometric', 'Iso'], ['front', 'Front', 'Front'], ['top', 'Top', 'Top'], ['right', 'Right', 'Right']] as const).map(([k, l, t]) => <B key={k} icon="⬚" label={t} on={vn === l} go={() => look(k, l)} />)}
            <B icon="◩" label={wire ? 'Shaded' : 'Wireframe'} on={wire} go={() => setWire(w => !w)} />
          </Grp>
        </>}
        {tab === 'solid' && <>
          <Grp title="Create"><B testID="add-extrude" icon="▮" label="Extrude" sub="Push a sketch into a solid" go={() => addFeature('extrude')} /><B testID="add-revolve" icon="◐" label="Revolve" sub="Turn a sketch about its axis" go={() => addFeature('revolve')} /><B testID="add-loft" icon="◭" label="Loft" sub="Blend two sketches" go={addLoft} /><B testID="add-sweep" icon="〰" label="Sweep" sub="Bar or tube along a path" go={addSweep} /><B testID="add-thread" icon="⌇" label="Thread" sub="Helical ridge or groove" go={addThread} /><B testID="add-mirror" icon="⇋" label="Mirror" sub="Reflect a feature" go={addMirror} /></Grp>
          <Grp title="Hole wizard"><B testID="add-hole" icon="○" label="Simple hole" sub="Drill at circle centres" go={() => addHole('simple')} /><B testID="add-cbore" icon="◎" label="Counterbore" sub="Socket-head seat" go={() => addHole('cbore')} /><B testID="add-csink" icon="◉" label="Countersink" sub="Flat-head seat" go={() => addHole('csink')} /></Grp>
          <Grp title="Pattern"><B testID="add-linear" icon="⋮⋮" label="Linear" sub="Copies along a line" go={() => addPattern('linear')} /><B testID="add-circular" icon="✲" label="Circular" sub="Copies around an axis" go={() => addPattern('circular')} /></Grp>
          {step && (step.type === 'extrude' || step.type === 'revolve' || step.type === 'loft' || step.type === 'sweep') && <Grp title={`Operation: ${step.name}`}>{(['new', 'join', 'cut'] as Op[]).map(o => <B key={o} testID={`op-${o}`} icon={o === 'new' ? '＋' : o === 'join' ? '∪' : '−'} label={o === 'new' ? 'New body' : o === 'join' ? 'Join' : 'Cut'} on={step.op === o} go={() => setStep(step.id, { op: o })} />)}</Grp>}
          <Grp title="History"><B testID="undo" icon="↶" label="Undo" sub="Ctrl+Z" go={undo} /><B testID="redo" icon="↷" label="Redo" sub="Ctrl+Y" go={redo} /><B icon="◀" label="Roll back" go={() => roll(Math.max(0, shown - 1))} /><B icon="▶" label="Roll forward" go={() => roll(shown + 1 >= doc.steps.length ? undefined : shown + 1)} /></Grp>
        </>}
        {tab === 'tpl' && <Grp title="Empty canvas"><B testID="blank-part" icon="▢" label="Empty design" sub="Nothing in it, start from zero" go={() => { newDoc(newPart(`Design ${parts.length + 1}`)); setView('3d' as any); setTab('home'); setMsg('Empty design. Add a sketch, then extrude or revolve it. Undo (Ctrl+Z) reverses any step.'); }} /><B testID="blank-sketch" icon="✎" label="Blank sketch" sub="Empty drawing sheet, ready to draw" go={() => { const sid = uid('s'), d = newPart(`Design ${parts.length + 1}`); d.steps = [{ id: sid, type: 'sketch', name: 'Sketch 1 (XY)', plane: 'XY', offset: '0', sk: emptySketch() }]; newDoc(d); setSelStep(sid); setView('sketch'); setTool('line'); setTab('edit'); setMsg('Blank sketch. Pick Line, Rectangle or Circle and draw; undo reverses the last change.'); }} /></Grp>}
        {tab === 'tpl' && ws === 'mech' && <Grp title="Standard machine parts">{TEMPLATES.filter(x => x.group === 'mechanical' && !x.brand).map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="⚙" label={x.label} sub={x.blurb} thumb={THUMBS.get(x.key)} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}<B testID="tpl-bracket" icon="∟" label="L bracket" sub="Bent bracket with a bolt hole" thumb={THUMBS.get('bracket')} img={IMGS.get('bracket')} go={() => fromTemplate(sampleBracket)} wide /></Grp>}
        {tab === 'tpl' && ws === 'mech' && ['Brackets & housings', 'Plates & blocks', 'Turned parts & discs', 'Pipes, hoses & gears'].map(c => <Grp key={c} title={`${c} (${TEMPLATES.filter(x => x.group === 'mechanical' && x.brand === c).length})`}>{TEMPLATES.filter(x => x.group === 'mechanical' && x.brand === c).map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="⚙" label={x.label} sub={x.blurb} img={IMGS.get(x.key)} thumb={THUMBS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>)}
        {tab === 'tpl' && ws === 'auto' && <Grp title="New vehicle project"><View style={{ gap: 6, width: 250 }}>
          <TextInput testID="vp-name" value={vpName} onChangeText={setVpName} placeholder="Project name, e.g. City runabout" style={s.inp} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{VEHICLE_KINDS.map(k => <Chip key={k.key} testID={`vp-${k.key}`} label={k.label} on={vpKind === k.key} go={() => setVpKind(k.key)} />)}</View>
          <Text style={s.hint}>{VEHICLE_KINDS.find(k => k.key === vpKind)?.blurb}</Text>
          <B testID="vp-create" icon="🚘" label="Create project" go={() => { newDoc(newVehicleProject(vpName, vpKind)); setVpName(''); setMsg('New vehicle project created. It is listed with a car icon below. Change its parameters or any step, and add your own sketches and features.'); }} />
        </View></Grp>}
        {tab === 'tpl' && ws === 'auto' && <Grp title="Complete vehicles">{TEMPLATES.filter(x => x.group === 'vehicle').map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="🚙" label={x.label} sub={x.blurb} thumb={THUMBS.get(x.key)} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>}
        {tab === 'tpl' && ws === 'auto' && <Grp title="Build from scratch: vehicle components">{TEMPLATES.filter(x => x.group === 'component').map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="🔩" label={x.label} sub={x.blurb} thumb={THUMBS.get(x.key)} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>}
        {tab === 'tpl' && ws === 'auto' && CATALOG.map(c => <Grp key={c.title} title={`${c.icon} ${c.title} (${c.items.length})`}>{c.items.map(x => <B key={x.key} testID={`tpl-${x.key}`} icon={c.icon} label={x.label} sub={x.blurb} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>)}
        {tab === 'tpl' && ws === 'auto' && BRANDS.filter(b => TEMPLATES.some(x => x.group === 'brand' && x.brand === b)).map(b => <Grp key={b} title={b}>{TEMPLATES.filter(x => x.group === 'brand' && x.brand === b).map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="🚗" label={x.label} sub={x.blurb} thumb={THUMBS.get(x.key)} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>)}
        {tab === 'tpl' && ws === 'auto' && <Grp title="Vehicle parts">{TEMPLATES.filter(x => x.group === 'automotive').map(x => <B key={x.key} testID={`tpl-${x.key}`} icon="🚗" label={x.label} sub={x.blurb} thumb={THUMBS.get(x.key)} img={IMGS.get(x.key)} go={() => fromTemplate(x.make)} wide />)}</Grp>}
        {tab === 'inspect' && <>
          <Grp title="View"><B testID="view-sketch" icon="✎" label="Sketch" on={view === 'sketch'} go={() => { if (!editingSketch) { const f = doc.steps.find(x => x.type === 'sketch'); if (f) setSelStep(f.id); else return; } setView('sketch'); }} /><B testID="view-3d" icon="🧊" label="3D" on={view === '3d'} go={() => setView('3d')} />{Object.entries(VIEWS).filter(([k]) => ['iso', 'front', 'right', 'top'].includes(k)).map(([k, v]) => <B key={k} icon="◫" label={v.label} go={() => { setView('3d'); setQuat(v.q); }} />)}<B icon="↻" label="Turn 15°" go={() => { setView('3d'); setQuat(q => turn(q, 'y', Math.PI / 12)); }} /></Grp>
          <Grp title="Measure"><View style={{ minWidth: 220 }}>{R.stats ? <><Text style={s.v}>Volume {r1(R.stats.volume / 1000)} cm³</Text><Text style={s.v}>Mass {R.stats.mass < 1 ? `${r1(R.stats.mass * 1000)} g` : `${r1(R.stats.mass)} kg`}</Text><Text style={s.v}>Size {R.stats.size.map(r1).join(' × ')} mm</Text><Text style={s.v}>Centre of mass {R.stats.com.map(r1).join(', ')} mm</Text></> : <Text style={s.k}>No solid yet.</Text>}</View></Grp>
        </>}
        {tab === 'file' && <>
          <Grp title="Parts"><B testID="new-part" icon="＋" label="New part" go={() => newDoc(newPart(`Part ${parts.length + 1}`))} /><B icon="∟" label="Sample bracket" go={() => newDoc(sampleBracket())} /><B testID="delete-design" icon="🗑" label="Delete design" danger go={() => { void (async () => { const i = Math.min(ci, parts.length - 1); if (!(await askConfirm(`Delete "${parts[i]?.name ?? 'this design'}"?`, 'This design is removed from this project. This cannot be undone.'))) return; hist.current = []; fut.current = []; setParts(ps => { const r = ps.filter((_, j) => j !== i); return r.length ? r : [newPart('Design 1')]; }); setCi(0); setSelStep(null); setMsg('Design deleted'); })(); }} /></Grp>
          <Grp title="Export"><B testID="export-stl" icon="⬇" label="STL (print, CAM)" go={exportStl} /><B icon="💾" label="Part file" go={exportJson} /></Grp>
          <Grp title="Account"><B testID="parts-signout" icon="⏻" label="Sign out" sub="Leave Unibuild on this device" danger wide go={() => { void supabase.auth.signOut(); }} /><B testID="parts-launcher" icon="⬡" label="Launcher" go={() => router.replace('/launcher' as any)} /><B icon="▤" label="All projects" go={() => router.replace('/projects' as any)} /></Grp>
          <Grp title="Open"><B testID="paste-open" icon="⬆" label="Paste a part file" go={() => setPaste(paste === null ? '' : null)} /></Grp>
        </>}
        {tab === 'draw' && <>
          {doc.kind !== 'vehicle' && <Grp title="What to print"><B testID="what-sheet" icon="📐" label="Drawing sheet" sub="Views, section, sizes, title block" on={printWhat === 'sheet'} go={() => setWhat('sheet')} /><B testID="what-view" icon="🖼" label="3D picture" sub="The view you are looking at" on={printWhat === 'view'} go={() => setWhat('view')} /></Grp>}
          <Grp title="Print and PDF"><B testID="draw-pdf" icon="⬇" label="Save as PDF" sub="Any paper or canvas size" go={() => { void doPdf(); }} /><B testID="draw-print" icon="🖨" label="Print" sub="Opens the printer dialog" go={doPrint} />
            <B testID="draw-svg" icon="◇" label="Download SVG" sub="Vector, opens in any CAD or editor" go={() => { const a = printArt(2000); if (!a) { setMsg('Nothing to save yet.'); return; } void saveFile(`${base}-${printWhat === 'sheet' ? 'drawing' : 'view'}.svg`, a).then(() => setMsg('Saved')); }} /></Grp>
          <Grp title="What is on the sheet"><Text style={s.errT2}>{printWhat === 'view' ? 'A shaded picture of the current 3D view, filling the chosen page, with the design name and date.' : 'An editable drawing: standard, projected, section, detail, auxiliary, broken and cropped views, dimensions with tolerances, symbols, tables, several sheets and a title block. Save as PDF, SVG or DXF.'}</Text></Grp>
        </>}
        {tab === 'opts' && <>
          <Grp title="View"><B testID="view-sketch" icon="✎" label="Sketch" on={view === 'sketch'} go={() => { if (!editingSketch) { const f = doc.steps.find(x => x.type === 'sketch'); if (f) setSelStep(f.id); else return; } setView('sketch'); }} /><B testID="view-3d" icon="🧊" label="3D" on={view === '3d'} go={() => setView('3d')} />{Object.entries(VIEWS).filter(([k]) => ['iso', 'front', 'right', 'top'].includes(k)).map(([k, v]) => <B key={k} icon="◫" label={v.label} go={() => { setView('3d'); setQuat(v.q); }} />)}<B icon="↻" label="Turn 15°" go={() => { setView('3d'); setQuat(q => turn(q, 'y', Math.PI / 12)); }} /></Grp>
          <Grp title="Material and finish">{FINISHES.map(x => <B key={x.key} testID={`fin-${x.key}`} icon="◼" label={x.label} on={doc.finish ? doc.finish === x.key : doc.density === x.density && x.key !== 'yellow' && x.key !== 'cream' && x.key !== 'blue' && FINISHES.find(y => y.density === doc.density)?.key === x.key} go={() => commit(d => ({ ...d, density: x.density, finish: x.key }))} />)}</Grp>
          <Grp title="Display"><B icon="◩" label={wire ? 'Solid view' : 'Wire view'} on={wire} go={() => setWire(w => !w)} /></Grp>
        </>}
        {tab === 'mods' && <>
          <Grp title="Help"><B icon="📖" label="Manual" go={() => router.push('/manual' as any)} /><B icon="⬡" label="Launcher" go={() => router.replace('/launcher' as any)} /></Grp>
        </>}
      </ScrollView>
      <Pressable testID="ribbon-right" accessibilityLabel="Scroll ribbon right" onPress={() => rail(1)} style={s.arrow}><Text style={s.arrowT}>▶</Text></Pressable>
      </View>
      <Text style={s.hint}>{TAB_HINT[tab]}</Text>
      {paste !== null && (
        <View style={s.card}>
          <TextInput testID="paste-box" multiline value={paste} onChangeText={setPaste} placeholder="Paste the contents of a .unibuild-part.json file" style={[s.inp, { height: 90, width: '100%' }]} autoCapitalize="none" autoCorrect={false} />
          <Chip testID="paste-load" label="Open part" go={() => { try { const d = JSON.parse(paste); if (!d || !Array.isArray(d.steps) || !Array.isArray(d.params)) throw new Error('Not a part file'); newDoc({ ...newPart(d.name || 'Imported'), ...d }); setPaste(null); setMsg('Part opened.'); } catch (e: any) { setMsg('Could not open that: ' + (e?.message ?? e)); } }} />
        </View>
      )}
    </View>
  );

  useEffect(() => { if (wsQ === 'mech' || wsQ === 'auto') { setWs(wsQ); setTab('tpl'); } }, [wsQ]);
  const CmdLine = (
    <View style={s.cmd} testID="cmdline">
      <ScrollView style={{ maxHeight: 70 }} ref={r => { r?.scrollToEnd?.({ animated: false }); }}>{log.slice(-8).map((l, i) => <Text key={i} style={s.cmdLog}>{l}</Text>)}</ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={s.cmdP}>▸ Type a command</Text>
        <TextInput testID="cmd-input" value={cmd} onChangeText={setCmd} onSubmitEditing={() => { runCmd(cmd); setCmd(''); }} placeholder="e.g. cylinder 10 40" placeholderTextColor="#8aa" style={s.cmdIn} autoCapitalize="none" autoCorrect={false} blurOnSubmit={false} />
      </View>
    </View>
  );
  const StatusBar = (
    <View style={s.status}>
      <Text style={s.stT}>{(cur ? `${r1(cur[0])}, ${r1(cur[1])}, 0` : zxy ? zxy.join(', ') : '0, 0, 0')}</Text>
      <Text style={[s.stT, s.stOn]}>MODEL</Text>
      <Pressable onPress={() => setGrid(g => !g)}><Text style={[s.stT, grid && s.stOn]}>GRID</Text></Pressable>
      <Pressable onPress={() => setSnap(n => (n === 1 ? 5 : n === 5 ? 10 : 1))}><Text style={[s.stT, s.stOn]}>SNAP {snap}</Text></Pressable>
      <Pressable onPress={() => setOrtho(o => !o)}><Text style={[s.stT, ortho && s.stOn]}>ORTHO</Text></Pressable>
      <Text style={s.stT}>{doc.steps.length} steps · {R.bodies.length} solid{R.bodies.length === 1 ? '' : 's'}</Text>
    </View>
  );
  const Head = (
    <View style={s.head}>
      <WorkspaceBar current={ws} />
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <Chip testID="undo-top" label={`↶ Undo${hist.current.length ? ` (${hist.current.length})` : ''}`} go={undo} />
        <Chip testID="redo-top" label="↷ Redo" go={redo} />
      </View>
      <Text style={s.t1}>{ws === 'mech' ? 'Mechanical design' : 'Automotive design'}</Text>
      <Exp testID="part-name" value={doc.name} width={170} onCommit={v => commit(d => ({ ...d, name: v }))} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
        {parts.map((p, i) => <Chip key={i} label={(p.kind === 'vehicle' ? '🚘 ' : '') + p.name} on={i === Math.min(ci, parts.length - 1)} go={() => { setCi(i); hist.current = []; fut.current = []; setSelStep(p.steps[0]?.id ?? null); }} />)}
      </ScrollView>
    </View>
  );

  return (
    <ScrollView style={s.page} contentContainerStyle={{ padding: 10, gap: 10 }}>
      {Head}
      {Ribbon}
      {!!msg && <Text style={s.msg}>{msg}</Text>}
      {wide ? (
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <View style={{ width: 280, gap: 10 }}>{Timeline}{Params}</View>
          <View style={{ flex: 1 }}>{Center}{CmdLine}{StatusBar}</View>
          <View style={{ width: 290, gap: 10 }}>{Props}{Stats}</View>
        </View>
      ) : <View style={{ gap: 10 }}>{Center}{CmdLine}{StatusBar}{Timeline}{Props}{Stats}{Params}</View>}
      <Text style={s.k}>Parts are kept in this browser or device. Use Save part file and Export STL to keep or share them. Modelled in millimetres. Joins and cuts use a mesh boolean, so curved faces are faceted.</Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  vtag: { position: 'absolute', left: 10, top: 8, fontSize: 12, color: '#33413a', fontWeight: '600' },
  vcube: { position: 'absolute', right: 10, top: 8, width: 92, flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  vcf: { width: 44, paddingVertical: 5, borderRadius: 4, borderWidth: 1, borderColor: '#9db8aa', backgroundColor: '#eef5f0', alignItems: 'center' },
  vcfT: { fontSize: 9, fontWeight: '800', color: '#0a2e1f' },
  cmd: { backgroundColor: '#1f2a24', borderRadius: 8, padding: 8, gap: 6 },
  cmdLog: { color: '#bfe3cf', fontSize: 12, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  cmdP: { color: '#7fd1a0', fontSize: 12, fontWeight: '700' },
  cmdIn: { flex: 1, color: '#fff', fontSize: 14, paddingVertical: 4, paddingHorizontal: 6, borderWidth: 1, borderColor: '#3a4a41', borderRadius: 4 },
  status: { flexDirection: 'row', gap: 14, flexWrap: 'wrap', backgroundColor: '#e6f0ea', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  stT: { fontSize: 11, fontWeight: '700', color: '#6b8576' }, stOn: { color: '#146c43' },
  ribbon: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#dde7e0', overflow: 'hidden' },
  tabs: { flexDirection: 'row', backgroundColor: '#e6f0ea', paddingHorizontal: 6, paddingTop: 6, gap: 2 },
  tab: { paddingHorizontal: 14, paddingVertical: 7, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { backgroundColor: '#fff' },
  tabT: { fontSize: 13, fontWeight: '700', color: '#4f6a5b' },
  railRow: { flexDirection: 'row', alignItems: 'stretch' },
  arrow: { width: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e3efe8', borderRadius: 6, marginHorizontal: 2 },
  arrowT: { fontSize: 16, color: '#146c43', fontWeight: '700' },
  groups: { padding: 6, gap: 0, alignItems: 'stretch' },
  grp: { paddingHorizontal: 8, borderRightWidth: 1, borderColor: '#e2ece6', justifyContent: 'space-between' },
  grpRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, flexWrap: 'nowrap' },
  grpT: { fontSize: 11, color: '#6b8576', textAlign: 'center', marginTop: 4, fontWeight: '600' },
  rb: { minWidth: 64, paddingHorizontal: 6, paddingVertical: 5, borderRadius: 6, alignItems: 'center', gap: 2 },
  rbOn: { backgroundColor: '#146c43' },
  rbDanger: { backgroundColor: '#fdf3f3' },
  thumb: { backgroundColor: '#f4f9f6', borderRadius: 6 },
  rbI: { fontSize: 20, color: '#146c43', height: 26 },
  rbT: { fontSize: 11, fontWeight: '700', color: '#0a2e1f', textAlign: 'center' },
  rbS: { fontSize: 10, color: '#5f7a6b', textAlign: 'center' },
  fld: { alignItems: 'center', gap: 3, paddingHorizontal: 4, flexDirection: 'row' },
  fl: { fontSize: 11, color: '#4f6a5b' },
  hint: { fontSize: 12, color: '#355846', backgroundColor: '#f1f7f3', paddingHorizontal: 12, paddingVertical: 6 },
  printBox: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cfdcd4', borderRadius: 8, padding: 10, marginBottom: 10 }, printH: { fontWeight: '700', color: '#0a2e1f', marginBottom: 6 },
  msg: { fontSize: 12, color: '#7a4b00', backgroundColor: '#fff6e0', padding: 8, borderRadius: 6 },
  page: { flex: 1, backgroundColor: '#f1f5f2' },
  head: { gap: 6 },
  t1: { fontSize: 20, fontWeight: '800', color: '#0a2e1f' },
  card: { backgroundColor: '#fff', borderRadius: 10, padding: 10, gap: 6, borderWidth: 1, borderColor: '#dde7e0' },
  h: { fontSize: 14, fontWeight: '800', color: '#0a2e1f' },
  k: { fontSize: 12, color: '#4f6a5b' },
  v: { fontSize: 13, color: '#0a2e1f', fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: '#bccfc3', backgroundColor: '#f4f9f6' },
  chipOn: { backgroundColor: '#146c43', borderColor: '#146c43' },
  chipDanger: { borderColor: '#e6b8b8', backgroundColor: '#fdf3f3' },
  chipT: { fontSize: 12, fontWeight: '700', color: '#0a2e1f' },
  inp: { borderWidth: 1, borderColor: '#bccfc3', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, fontSize: 13, backgroundColor: '#fff', color: '#0a2e1f' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 6 },
  stepOn: { backgroundColor: '#e3f2ea' },
  stepT: { fontSize: 13, fontWeight: '600', color: '#0a2e1f' },
  errT: { fontSize: 11, color: '#b71c1c' },
  errT2: { fontSize: 11, color: '#33413a', maxWidth: 260 },
  ic: { fontSize: 15, paddingHorizontal: 4, color: '#146c43', fontWeight: '800' },
  center: { gap: 8 },
  tools: { gap: 6 },
  canvas: { height: 460, backgroundColor: '#fbfdfb', borderRadius: 10, borderWidth: 1, borderColor: '#dde7e0', overflow: 'hidden' },
  coord: { position: 'absolute', right: 8, bottom: 6, fontSize: 11, color: '#4f6a5b' },
  vbtns: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  conT: { fontSize: 11, color: '#6a3fb8', backgroundColor: '#f1ebfb', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4 },
});
