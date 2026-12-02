// The Start screen, modelled on AutoCAD's Start tab: a rail on the left (Create, Recent, Learn, What's new), big "start" cards,
// a searchable list of recent projects with pinning, and the licence, storage and install status at the top.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { supabase } from '../lib/supabase';
import { BUILDINGS, type Building } from '../lib/buildings';
import { STYLED } from '../lib/styles';
import { loadBuilding } from '../lib/loadbuilding';
import { backend } from '../lib/backend';
import { status, type Status } from '../lib/licence';
import { canInstall, install, isInstalled, onInstallChange } from '../lib/pwa';
import { lastFor, loadRecents, rememberFor, rememberProject, session, togglePin, type Recents } from '../lib/session';
import { C } from '../lib/theme';
import { applyUpdate, checkForUpdate, isShell, online, RELEASES, thisBuild, type Check } from '../lib/update';

const REL = 'https://github.com/Agally2023/UnibuildCAD2026/releases/latest/download';
type Proj = { id: string; name: string; created_at: string };
type Tab = 'create' | 'templates' | 'recent' | 'learn' | 'new' | 'update';
type Ws = { id: string; title: string; sub: string; tone: string; open: (id: string) => string; name: string; icon: 'gear' | 'building' | 'car' };
const WS: Ws[] = [
  { id: 'mech', title: 'Mechanical', sub: 'Parts, assemblies, 2D drawings with dimensions, threads and screws', tone: '#ffb02e', name: 'Mechanical project', open: id => `/parts/${id}?tab=mech`, icon: 'gear' },
  { id: 'build', title: 'Construction & Civil', sub: 'Plans, storeys, structure, MEP, schedules and sheets', tone: '#27c6e8', name: 'Building project', open: id => `/project/${id}`, icon: 'building' },
  { id: 'veh', title: 'Automotive', sub: 'Cars, trucks and brands: body, wheels, finishes', tone: '#ff6fae', name: 'Vehicle project', open: id => `/parts/${id}?tab=veh`, icon: 'car' },
];
const NEWS = [
  ['Works with no internet', 'Install Unibuild on Windows or Android and keep working in the field or on site. Your projects stay on the device, with a backup file for safe keeping.'],
  ['Sketch and drawing tools', 'Line, polyline, circle, arc, rectangle, offset, trim-style fillet, mirror and array, with a command line like AutoCAD.'],
  ['Threads and screws', 'Cut or add true helical threads on any cylinder, and start from a ready countersunk screw.'],
  ['Full-screen canvas', 'The drawing canvas fills the screen. Wheel to zoom, drag to pan, pinch on a phone or tablet.'],
];
const TIPS = [
  ['Draw fast', 'In the Sketch tab type L, C, A, REC, O, M, F, MI or AR in the command line, then click points.'],
  ['Zoom to fit', 'Double-tap the canvas or press the fit button to see the whole sheet.'],
  ['Take a backup', 'On the Licence page choose Save backup file. Restore it on any other device.'],
  ['Keys', '1, 2 and 3 on the Create view open Mechanical, Construction and Automotive.'],
];
const ago = (t: number) => { if (!t) return 'Not opened yet'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

const ALL_TEMPLATES: Building[] = [...BUILDINGS, ...STYLED];
const isHouse = (b: Building) => b.group === 'Houses' || /^House/.test(b.label);
const tname = (b: Building) => b.label.replace(/^[A-Za-z]+ · /, '');
// a small plan of the ground floor: walls, with the roof outline dashed
function Thumb({ b, w = 190, h = 96 }: { b: Building; w?: number; h?: number }) {
  const g0 = b.els.filter(e => e.s === 0), ws = g0.filter(e => e.type === 'wall' && e.g.start), pts = ws.flatMap(e => [e.g.start, e.g.end]) as [number, number][];
  if (!pts.length) return <View style={{ width: w, height: h }} />;
  const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1])), pad = 4;
  const k = Math.min((w - 2 * pad) / Math.max(x1 - x0, 1), (h - 2 * pad) / Math.max(y1 - y0, 1)), ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  const X = (x: number) => ox + (x - x0) * k, Y = (y: number) => h - (oy + (y - y0) * k);
  const roofs = g0.filter(e => e.type === 'roof' && e.g.rect);
  return <Svg width={w} height={h}>
    {roofs.map((e, i) => <Rect key={i} x={X(e.g.rect[0])} y={Y(e.g.rect[3])} width={(e.g.rect[2] - e.g.rect[0]) * k} height={(e.g.rect[3] - e.g.rect[1]) * k} stroke="#ffb02e" strokeWidth={1} strokeDasharray="3 3" fill="none" />)}
    {ws.map((e, i) => <Path key={i} d={`M${X(e.g.start[0])} ${Y(e.g.start[1])}L${X(e.g.end[0])} ${Y(e.g.end[1])}`} stroke="#2f8cff" strokeWidth={Math.max(1, (e.g.thickness ?? 0.2) * k * 0.9)} />)}
  </Svg>;
}

function Ico({ k, c, size = 44 }: { k: Ws['icon']; c: string; size?: number }) {
  const p = { stroke: c, strokeWidth: 2.2, fill: 'none', strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return <Svg width={size} height={size} viewBox="-40 -40 80 80">{k === 'gear'
    ? <G><Path d={(() => { const pts: string[] = []; for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.2832, w = Math.PI / 10; [[a - w * 0.55, 22], [a - w * 0.3, 30], [a + w * 0.3, 30], [a + w * 0.55, 22]].forEach(([t, r]) => pts.push(`${(Math.cos(t) * r).toFixed(1)},${(Math.sin(t) * r).toFixed(1)}`)); } return `M${pts.join('L')}Z`; })()} {...p} /><Circle r={9} {...p} /></G>
    : k === 'building' ? <G><Path d="M-22 30V-32H8V30M8 -6H26V30M-28 30H30" {...p} />{[0, 1, 2, 3, 4].map(r => [0, 1].map(q => <Rect key={`${r}${q}`} x={-17 + q * 15} y={-27 + r * 11} width={7} height={5} {...p} strokeWidth={1.6} />))}</G>
      : <G><Path d="M-34 12V2C-34 -2 -31 -4 -26 -5L-17 -6L-8 -18C-6 -20 -4 -21 0 -21H12C16 -21 18 -20 20 -18L27 -6L32 -4C35 -3 36 0 36 4V12M-34 12H-26M-10 12H18M34 12H36" {...p} /><Circle cx={-18} cy={12} r={8} {...p} /><Circle cx={26} cy={12} r={8} {...p} /></G>}</Svg>;
}

export default function Start() {
  const router = useRouter();
  const { width } = useWindowDimensions(), wide = width >= 820;
  const { tab: want } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>((['create', 'templates', 'recent', 'learn', 'new', 'update'] as string[]).includes(want ?? '') ? (want as Tab) : 'create'), [projects, setProjects] = useState<Proj[]>([]), [rec, setRec] = useState<Recents>({});
  const [q, setQ] = useState(''), [sort, setSort] = useState<'recent' | 'name'>('recent'), [grid, setGrid] = useState(true), [err, setErr] = useState('');
  const [st, setSt] = useState<Status | null>(null), [email, setEmail] = useState(''), [inst, setInst] = useState(canInstall()), [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('projects').select('id,name,created_at').order('created_at', { ascending: false });
    if (error) setErr(error.message); else setProjects((data ?? []) as Proj[]);
    setRec(await loadRecents());
  }, []);
  useEffect(() => { void load(); void status().then(setSt); void supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? '')); return onInstallChange(() => setInst(canInstall())); }, [load]);

  const go = useCallback((route: string, id: string, ws?: string) => { rememberProject(id); if (ws) rememberFor(ws, id); session.autoOpened = true; router.push(route as any); }, [router]);
  const start = useCallback(async (w: Ws, fresh: boolean) => {
    if (busy) return; setBusy(true); setErr('');
    try {
      let id: string | null = null;
      if (!fresh) { const last = await lastFor(w.id); id = projects.find(p => p.id === last)?.id ?? null; }
      if (!id) {
        const n = projects.filter(p => p.name.startsWith(w.name)).length;
        const made = await supabase.from('projects').insert({ name: n ? `${w.name} ${n + 1}` : w.name }).select('id').single();
        if (made.error || !made.data) { setErr(made.error?.message ?? 'Could not create the project'); return; }
        id = made.data.id as string;
        await supabase.from('stories').insert({ project_id: id, name: 'Ground floor', elevation_m: 0, height_m: 3.6 });
        void load();
      }
      go(w.open(id), id, w.id);
    } finally { setBusy(false); }
  }, [busy, projects, go, load]);

  const [net, setNet] = useState(online()), [chk, setChk] = useState<Check | null>(null), [checking, setChecking] = useState(false), [checkedAt, setCheckedAt] = useState('');
  const doCheck = useCallback(async () => { setChecking(true); const r = await checkForUpdate(); setChk(r); setCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); setChecking(false); }, []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const on = () => { setNet(true); }, off = () => { setNet(false); setChk({ state: 'offline' }); };
    window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => { if (tab === 'update') void doCheck(); }, [tab, net, doCheck]);
  const [tf, setTf] = useState('Houses');
  const useTemplate = useCallback(async (b: Building) => {
    if (busy) return; setBusy(true); setErr('');
    try {
      const made = await supabase.from('projects').insert({ name: tname(b) }).select('id').single();
      if (made.error || !made.data) { setErr(made.error?.message ?? 'Could not create the project'); return; }
      const id = made.data.id as string;
      const st = await supabase.from('stories').insert({ project_id: id, name: 'Ground floor', elevation_m: 0, height_m: 3.6 }).select('id,name,elevation_m,height_m,sort_order').single();
      const lib = await supabase.from('library_items').select('id,category,name,specs,unit_cost');
      if (st.error || !st.data) { setErr(st.error?.message ?? 'Could not add the storey'); return; }
      await loadBuilding(b, id, [st.data as any], [], (lib.data ?? []) as any);
      go(`/project/${id}`, id, 'build');
    } catch (e: any) { setErr(e?.message ?? 'Could not add the template'); } finally { setBusy(false); }
  }, [busy, go]);
  const tgroups = useMemo(() => ['Houses', ...Array.from(new Set(ALL_TEMPLATES.map(b => (isHouse(b) ? 'Houses' : b.group)))).filter(g => g !== 'Houses'), 'All'], []);
  const tlist = useMemo(() => ALL_TEMPLATES.filter(b => tf === 'All' || (tf === 'Houses' ? isHouse(b) : !isHouse(b) && b.group === tf)), [tf]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT' || tab !== 'create') return; const i = ['1', '2', '3'].indexOf(e.key); if (i >= 0) void start(WS[i], false); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [start, tab]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase(), a = projects.filter(p => !t || p.name.toLowerCase().includes(t));
    return a.sort((x, y) => (rec[y.id]?.pin ? 1 : 0) - (rec[x.id]?.pin ? 1 : 0) || (sort === 'name' ? x.name.localeCompare(y.name) : (rec[y.id]?.t ?? Date.parse(y.created_at)) - (rec[x.id]?.t ?? Date.parse(x.created_at))));
  }, [projects, q, sort, rec]);

  const stText = !st ? '' : st.state === 'licensed' ? `${st.licence.edition} · ${st.licence.name}` : st.state === 'trial' ? `Trial · ${st.daysLeft} days left` : 'Licence needed';
  const stTone = st?.state === 'licensed' ? C.green : st?.state === 'trial' ? C.amber : C.red;

  const Card = ({ p }: { p: Proj }) => {
    const [h, setH] = useState(false), pin = !!rec[p.id]?.pin;
    return <Pressable testID={`recent-${p.id}`} onPress={() => go(`/hub/${p.id}`, p.id)} onHoverIn={() => setH(true)} onHoverOut={() => setH(false)} style={[grid ? s.rcard : s.rrow, h && { borderColor: C.blue, backgroundColor: '#2f373e' }]}>
      <View style={[s.thumb, grid ? { height: 96 } : { width: 44, height: 44 }]}><Text style={s.initial}>{p.name.trim().slice(0, 2).toUpperCase()}</Text></View>
      <View style={{ flex: 1, paddingHorizontal: grid ? 0 : 12, paddingTop: grid ? 8 : 0 }}><Text style={s.rname} numberOfLines={1}>{p.name}</Text><Text style={s.rsub}>{ago(rec[p.id]?.t ?? 0)}</Text></View>
      <Pressable testID={`pin-${p.id}`} accessibilityLabel={pin ? 'Unpin' : 'Pin'} onPress={() => { void togglePin(p.id).then(setRec); }} style={[s.pin, grid && { position: 'absolute', right: 6, top: 6 }]}><Text style={{ color: pin ? C.amber : C.dim, fontSize: 16 }}>{pin ? '★' : '☆'}</Text></Pressable>
    </Pressable>;
  };

  const TCard = ({ b }: { b: Building }) => {
    const [h, setH] = useState(false);
    return <Pressable testID={`tpl-${b.key}`} onPress={() => { void useTemplate(b); }} onHoverIn={() => setH(true)} onHoverOut={() => setH(false)} style={[s.rcard, { width: 230 }, h && { borderColor: C.blue, backgroundColor: '#2f373e' }]}>
      <View style={[s.thumb, { height: 104 }]}><Thumb b={b} w={214} h={100} /></View>
      <View style={{ paddingTop: 8 }}><Text style={s.rname} numberOfLines={1}>{tname(b)}</Text><Text style={s.rsub} numberOfLines={2}>{b.blurb}</Text><Text style={{ color: C.blue, fontWeight: '700', fontSize: 13, marginTop: 6 }}>{busy ? 'Working…' : 'Use template  ›'}</Text></View>
    </Pressable>;
  };
  const rail: [Tab, string][] = [['create', 'Create'], ['templates', 'Templates'], ['recent', 'Recent'], ['learn', 'Learn'], ['new', "What's new"], ['update', 'Update']];
  return (
    <View style={s.root}>
      <View style={s.top}>
        <Text style={s.brand}>UNIBUILD <Text style={{ color: C.blue }}>CAD</Text></Text>
        <View style={s.chips}>
          {inst && !isInstalled() && <Pressable testID="install-app" onPress={() => { void install(); }} style={[s.chip, { borderColor: C.blue }]}><Text style={[s.chipT, { color: C.blue }]}>⬇ Install app</Text></Pressable>}
          <Pressable testID="chip-storage" onPress={() => router.push('/licence' as any)} style={s.chip}><Text style={s.chipT}>{backend.mode === 'local' ? '● On this device' : '☁ Cloud'}</Text></Pressable>
          <Pressable testID="chip-licence" onPress={() => router.push('/licence' as any)} style={[s.chip, { borderColor: stTone }]}><Text style={[s.chipT, { color: stTone }]}>{stText}</Text></Pressable>
        </View>
      </View>

      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
        <View style={wide ? s.rail : s.railTop}>
          {rail.map(([k, label]) => <Pressable key={k} testID={`rail-${k}`} onPress={() => setTab(k)} style={[s.rbtn, tab === k && s.rbtnOn, !wide && { flex: 1, alignItems: 'center' }]}><Text style={[s.rtxt, tab === k && { color: '#fff', fontWeight: '700' }]}>{label}</Text></Pressable>)}
          {wide && <View style={{ flex: 1 }} />}
          {wide && <>
            <Pressable testID="launch-projects" onPress={() => { session.autoOpened = true; router.push('/projects' as any); }} style={s.rbtn}><Text style={s.rtxt}>All projects</Text></Pressable>
            <Pressable testID="launch-manual" onPress={() => router.push('/manual' as any)} style={s.rbtn}><Text style={s.rtxt}>Manual</Text></Pressable>
            <Pressable testID="launch-licence" onPress={() => router.push('/licence' as any)} style={s.rbtn}><Text style={s.rtxt}>Licence and storage</Text></Pressable>
            {backend.mode === 'cloud' && <Pressable testID="launch-signout" onPress={() => { void supabase.auth.signOut(); }} style={s.rbtn}><Text style={[s.rtxt, { color: C.red }]}>Sign out {email ? `(${email})` : ''}</Text></Pressable>}
          </>}
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={s.main}>
          {!!err && <Text style={{ color: C.red }}>{err}</Text>}

          {tab === 'create' && <>
            <Text style={s.h1}>Start</Text>
            <Text style={s.lead}>Choose a workspace. It opens your last project, or makes a new one.</Text>
            <View style={s.cards}>
              {WS.map((w, i) => <Hover key={w.id} testID={`start-${w.id}`} tone={w.tone} onPress={() => { void start(w, false); }}>
                <View style={s.big}><Ico k={w.icon} c={w.tone} /></View>
                <Text style={s.ct}>{w.title}</Text><Text style={s.cs}>{w.sub}</Text>
                <View style={s.crow}><Text style={[s.cgo, { color: w.tone }]}>Open  ›</Text><Pressable testID={`new-${w.id}`} onPress={() => { void start(w, true); }}><Text style={s.cnew}>＋ New project</Text></Pressable>{wide && <Text style={s.key}>{i + 1}</Text>}</View>
              </Hover>)}
            </View>
            <View style={s.crow}><Text style={s.h2}>House templates</Text><Pressable onPress={() => setTab('templates')}><Text style={{ color: C.blue }}>All templates ›</Text></Pressable></View>
            <View style={s.grid}>{ALL_TEMPLATES.filter(isHouse).slice(0, 4).map(b => <TCard key={b.key} b={b} />)}</View>
            <Text style={s.h2}>Recent projects</Text>
            {list.length === 0 ? <Text style={s.lead}>Nothing here yet. Your projects appear here as you make them.</Text> : <View style={s.grid}>{list.slice(0, 4).map(p => <Card key={p.id} p={p} />)}</View>}
            {Platform.OS === 'web' && !isInstalled() && <View testID="get-apps" style={s.note}>
              <Text style={s.ct}>Install Unibuild for offline use</Text>
              <Text style={s.cs}>Get the Windows setup or the Android app. Both work with no internet. Use your product key, or the 30-day trial.</Text>
              <View style={s.row}>
                {inst && <Pressable onPress={() => { void install(); }}><Text style={s.lnk}>Install from this browser</Text></Pressable>}
                <Pressable onPress={() => { void Linking.openURL(`${REL}/Unibuild-CAD-Setup.exe`); }}><Text style={s.lnk}>Windows setup (.exe)</Text></Pressable>
                <Pressable onPress={() => { void Linking.openURL(`${REL}/Unibuild-CAD.apk`); }}><Text style={s.lnk}>Android app (.apk)</Text></Pressable>
              </View>
            </View>}
            {list.length > 4 && <Pressable onPress={() => setTab('recent')}><Text style={{ color: C.blue }}>See all {list.length} projects ›</Text></Pressable>}
          </>}

          {tab === 'templates' && <>
            <Text style={s.h1}>Templates</Text>
            <Text style={s.lead}>Ready-made houses and buildings, furnished and roofed. Pick one to start a project with it.</Text>
            <View style={s.tool}>{tgroups.map(g => <Pressable key={g} testID={`tf-${g}`} onPress={() => setTf(g)} style={[s.tb, tf === g && { backgroundColor: C.blue, borderColor: C.blue }]}><Text style={[s.tbT, tf === g && { color: '#fff', fontWeight: '700' }]}>{g}</Text></Pressable>)}</View>
            <View style={s.grid}>{tlist.map(b => <TCard key={b.key} b={b} />)}</View>
          </>}

          {tab === 'recent' && <>
            <Text style={s.h1}>Recent</Text>
            <View style={s.tool}>
              <TextInput testID="recent-search" value={q} onChangeText={setQ} placeholder="Search projects" placeholderTextColor={C.dim} style={s.search} />
              <Pressable style={s.tb} onPress={() => setSort(sort === 'recent' ? 'name' : 'recent')}><Text style={s.tbT}>Sort: {sort === 'recent' ? 'Recent' : 'Name'}</Text></Pressable>
              <Pressable testID="view-toggle" style={s.tb} onPress={() => setGrid(!grid)}><Text style={s.tbT}>{grid ? '▤ List' : '▦ Tiles'}</Text></Pressable>
            </View>
            {list.length === 0 ? <Text style={s.lead}>{q ? 'No project matches that search.' : 'No projects yet. Start one from Create.'}</Text> : <View style={grid ? s.grid : { gap: 8 }}>{list.map(p => <Card key={p.id} p={p} />)}</View>}
          </>}

          {tab === 'learn' && <>
            <Text style={s.h1}>Learn</Text>
            <View style={s.cards}>{TIPS.map(([t, d]) => <View key={t} style={s.note}><Text style={s.ct}>{t}</Text><Text style={s.cs}>{d}</Text></View>)}</View>
            <Pressable testID="learn-manual" onPress={() => router.push('/manual' as any)} style={s.btn}><Text style={s.bt}>Open the manual and guides</Text></Pressable>
          </>}

          {tab === 'update' && <>
            <Text style={s.h1}>Update</Text>
            <View style={[s.note, { flexBasis: 'auto', flexGrow: 0 }]}>
              <Text style={s.ct}>Connection</Text>
              <Text testID="update-net" style={[s.cs, { color: net ? C.green : C.amber }]}>{net ? '● Online (Wi-Fi or mobile data). Updates can be checked.' : '● Offline. Everything still works; updates wait until you are online.'}</Text>
            </View>
            <View style={[s.note, { flexBasis: 'auto', flexGrow: 0 }]}>
              <Text style={s.ct}>Unibuild CAD</Text>
              <Text style={s.cs}>Version {require('../package.json').version}{thisBuild() ? ` · build ${thisBuild()}` : ' · development build'}</Text>
              <Text testID="update-status" style={[s.cs, { color: chk?.state === 'available' ? C.amber : chk?.state === 'current' ? C.green : C.dim }]}>
                {checking ? 'Checking…' : !chk ? '' : chk.state === 'available' ? 'A new version is ready.' : chk.state === 'current' ? `You have the latest version${checkedAt ? ` (checked ${checkedAt})` : ''}.` : chk.state === 'offline' ? 'Connect to Wi-Fi or mobile data to check for updates.' : chk.state === 'dev' ? 'Update checks work in the installed app.' : 'Could not reach the update server. Try again.'}
              </Text>
              <View style={s.row}>
                <Pressable testID="update-check" onPress={() => { void doCheck(); }} style={[s.btn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.line }]}><Text style={s.bt}>Check for updates</Text></Pressable>
                {chk?.state === 'available' && (isShell()
                  ? <Pressable testID="update-download" onPress={() => { void Linking.openURL(RELEASES); }} style={s.btn}><Text style={s.bt}>Download the new setup</Text></Pressable>
                  : <Pressable testID="update-now" onPress={() => { void applyUpdate(); }} style={s.btn}><Text style={s.bt}>Update now</Text></Pressable>)}
              </View>
              <Text style={s.cs}>Your projects stay on this device. Updating does not remove them.</Text>
            </View>
          </>}

          {tab === 'new' && <>
            <Text style={s.h1}>What's new</Text>
            {NEWS.map(([t, d]) => <View key={t} style={s.note}><Text style={s.ct}>{t}</Text><Text style={s.cs}>{d}</Text></View>)}
          </>}

          {!wide && <View style={[s.row, { marginTop: 12 }]}>
            <Pressable onPress={() => router.push('/projects' as any)}><Text style={s.lnk}>All projects</Text></Pressable>
            <Pressable onPress={() => router.push('/manual' as any)}><Text style={s.lnk}>Manual</Text></Pressable>
            <Pressable onPress={() => router.push('/licence' as any)}><Text style={s.lnk}>Licence</Text></Pressable>
            {backend.mode === 'cloud' && <Pressable onPress={() => { void supabase.auth.signOut(); }}><Text style={[s.lnk, { color: C.red }]}>Sign out</Text></Pressable>}
          </View>}
        </ScrollView>
      </View>
    </View>
  );
}

function Hover({ children, onPress, tone, testID }: { children: any; onPress: () => void; tone: string; testID: string }) {
  const [h, setH] = useState(false);
  return <Pressable testID={testID} onPress={onPress} onHoverIn={() => setH(true)} onHoverOut={() => setH(false)} style={[s.card, h && { borderColor: tone, transform: [{ translateY: -2 }], backgroundColor: '#2f373e' }]}>{children}</Pressable>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.panel2, borderBottomWidth: 1, borderColor: C.line },
  brand: { color: C.text, fontWeight: '800', letterSpacing: 3, fontSize: 15 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 }, chipT: { color: C.dim, fontSize: 12, fontWeight: '600' },
  rail: { width: 220, backgroundColor: C.panel2, borderRightWidth: 1, borderColor: C.line, paddingVertical: 12 },
  railTop: { flexDirection: 'row', backgroundColor: C.panel2, borderBottomWidth: 1, borderColor: C.line },
  rbtn: { paddingVertical: 11, paddingHorizontal: 18, borderLeftWidth: 3, borderLeftColor: 'transparent' }, rbtnOn: { backgroundColor: '#303941', borderLeftColor: C.blue },
  rtxt: { color: C.dim, fontSize: 14 },
  main: { padding: 24, gap: 16, maxWidth: 1100, width: '100%' },
  h1: { color: C.text, fontSize: 28, fontWeight: '300' }, h2: { color: C.text, fontSize: 18, fontWeight: '600', marginTop: 12 }, lead: { color: C.dim, fontSize: 14 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  card: { flexGrow: 1, flexBasis: 250, minWidth: 240, backgroundColor: C.panel, borderRadius: 8, borderWidth: 1, borderColor: C.line, padding: 16, gap: 8 },
  big: { height: 84, borderRadius: 6, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  ct: { color: C.text, fontSize: 16, fontWeight: '700' }, cs: { color: C.dim, fontSize: 13, lineHeight: 18 },
  crow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }, cgo: { fontWeight: '700', fontSize: 14 }, cnew: { color: C.text, fontSize: 13 },
  key: { color: C.dim, borderWidth: 1, borderColor: C.line, borderRadius: 3, paddingHorizontal: 6, fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  rcard: { width: 210, backgroundColor: C.panel, borderRadius: 8, borderWidth: 1, borderColor: C.line, padding: 8 },
  rrow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.panel, borderRadius: 8, borderWidth: 1, borderColor: C.line, padding: 8 },
  thumb: { backgroundColor: C.bg, borderRadius: 5, alignItems: 'center', justifyContent: 'center' }, initial: { color: C.blue, fontSize: 24, fontWeight: '800', letterSpacing: 1 },
  rname: { color: C.text, fontWeight: '600', fontSize: 14 }, rsub: { color: C.dim, fontSize: 12, marginTop: 2 }, pin: { padding: 6 },
  tool: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  search: { flex: 1, minWidth: 180, backgroundColor: C.panel, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14 },
  tb: { borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 }, tbT: { color: C.text, fontSize: 13 },
  note: { flexGrow: 1, flexBasis: 300, backgroundColor: C.panel, borderRadius: 8, borderWidth: 1, borderColor: C.line, padding: 16, gap: 6 },
  btn: { alignSelf: 'flex-start', backgroundColor: C.blue, borderRadius: 6, paddingVertical: 10, paddingHorizontal: 16 }, bt: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', gap: 18, flexWrap: 'wrap' }, lnk: { color: C.blue, fontSize: 14 },
});
