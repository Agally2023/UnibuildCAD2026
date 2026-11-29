// A small database that answers the same calls the app makes to Supabase (from().select().eq()... insert, update, delete, count),
// so the whole app can run on one device with no network. Tables live in memory and are saved through `persist`.
export type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;
type Res<T = any> = { data: T; error: { message: string; code?: string } | null; count?: number | null };

const uuid = (): string => { const c: any = (globalThis as any).crypto; if (c?.randomUUID) return c.randomUUID(); const h = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join(''); return `${h(8)}-${h(4)}-4${h(3)}-a${h(3)}-${h(12)}`; };
const now = () => new Date().toISOString();

// columns a table fills in when the row does not give them (the same defaults the Postgres schema has)
const DEFAULTS: Record<string, () => Row> = {
  projects: () => ({ location: null, units: 'metric', currency: 'KES', created_by: 'local', created_at: now() }),
  stories: () => ({ height_m: 3.6, sort_order: 0 }),
  library_items: () => ({ project_id: null, unit: 'each', unit_cost: null, specs: {}, created_at: now() }),
  elements: () => ({ story_id: null, library_item_id: null, properties: {}, version: 1, updated_by: 'local', updated_at: now() }),
  issues: () => ({ kind: 'clash', status: 'open', severity: 'hard', element_a: null, element_b: null, location: null, story_id: null, created_at: now(), updated_at: now() }),
  snapshots: () => ({ summary: {}, created_by: 'local', created_at: now() }),
  documents: () => ({ created_at: now() }),
};
const REQUIRED: Record<string, string[]> = { projects: ['name'], stories: ['project_id', 'name', 'elevation_m'], elements: ['project_id', 'type', 'discipline', 'geometry'], issues: ['project_id', 'title'], snapshots: ['project_id', 'label'], library_items: ['discipline', 'category', 'name'] };
// deleting a project removes what hangs off it, as the foreign keys do in Postgres
const CASCADE = ['stories', 'elements', 'issues', 'snapshots', 'documents', 'library_items'];

export const STARTER_LIBRARY: Row[] = [
  { discipline: 'architecture', category: 'wall', name: 'Masonry 200 mm plastered', specs: { thickness_mm: 200, u_value: 1.9 }, unit: 'm2', unit_cost: 6000 },
  { discipline: 'architecture', category: 'window', name: 'Aluminium double glazed 1.5x1.2', specs: { w: 1.5, h: 1.2, u_value: 2.8 }, unit: 'each', unit_cost: 45000 },
  { discipline: 'architecture', category: 'door', name: 'Timber flush door 0.9x2.1', specs: { w: 0.9, h: 2.1 }, unit: 'each', unit_cost: 18000 },
  { discipline: 'structure', category: 'material', name: 'Concrete C30/37', specs: { fcu_mpa: 30, density_kn_m3: 25 }, unit: 'm3', unit_cost: 34000 },
  { discipline: 'structure', category: 'material', name: 'Reinforcement B500', specs: { fy_mpa: 500 }, unit: 'tonne', unit_cost: 130000 },
  { discipline: 'structure', category: 'section', name: 'RC column 300x300', specs: { b_mm: 300, h_mm: 300 }, unit: 'm', unit_cost: null },
  { discipline: 'structure', category: 'section', name: 'RC beam 250x500', specs: { b_mm: 250, h_mm: 500 }, unit: 'm', unit_cost: null },
  { discipline: 'mep', category: 'equipment', name: 'Chiller 100 TR', specs: { capacity_kw: 352, cop: 3.2 }, unit: 'each', unit_cost: null },
  { discipline: 'mep', category: 'duct', name: 'Rectangular duct 600x300', specs: { w_mm: 600, h_mm: 300 }, unit: 'm', unit_cost: null },
  { discipline: 'mep', category: 'pipe', name: 'uPVC pipe 110 mm', specs: { dia_mm: 110 }, unit: 'm', unit_cost: null },
];
export const emptyTables = (): Tables => ({ projects: [], stories: [], library_items: STARTER_LIBRARY.map(r => ({ id: uuid(), project_id: null, created_at: now(), ...r })), elements: [], issues: [], snapshots: [], documents: [] });

const contains = (have: any, want: any): boolean => {
  if (want === null || typeof want !== 'object') return have === want;
  if (Array.isArray(want)) return Array.isArray(have) && want.every(w => have.some((h: any) => contains(h, w)));
  return have !== null && typeof have === 'object' && Object.keys(want).every(k => contains(have[k], want[k]));
};
const cmp = (a: any, b: any) => (a == null ? (b == null ? 0 : -1) : b == null ? 1 : typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const same = (a: any, b: any) => (a === b) || (a != null && b != null && String(a) === String(b));
const clone = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

class Query implements PromiseLike<Res> {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private cols = '*'; private head = false; private wantCount = false; private rowsIn: Row[] = []; private patch: Row = {};
  private filters: ((r: Row) => boolean)[] = []; private sorts: { col: string; asc: boolean }[] = []; private lim: number | null = null;
  private one: 'single' | 'maybe' | null = null; private returning = false;
  constructor(private db: LocalDb, private table: string) {}
  select(cols = '*', opts?: { count?: string; head?: boolean }) { if (this.op === 'select') { this.cols = cols; this.head = !!opts?.head; } else { this.returning = true; this.cols = cols; } if (opts?.count) this.wantCount = true; return this; }
  insert(rows: Row | Row[]) { this.op = 'insert'; this.rowsIn = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows: Row | Row[]) { this.op = 'insert'; this.rowsIn = Array.isArray(rows) ? rows : [rows]; return this; }
  update(patch: Row) { this.op = 'update'; this.patch = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(col: string, v: any) { this.filters.push(r => same(r[col], v)); return this; }
  neq(col: string, v: any) { this.filters.push(r => !same(r[col], v)); return this; }
  in(col: string, vs: any[]) { this.filters.push(r => vs.some(v => same(r[col], v))); return this; }
  is(col: string, v: any) { this.filters.push(r => (v === null ? r[col] == null : r[col] === v)); return this; }
  gte(col: string, v: any) { this.filters.push(r => cmp(r[col], v) >= 0); return this; }
  lte(col: string, v: any) { this.filters.push(r => cmp(r[col], v) <= 0); return this; }
  contains(col: string, v: any) { this.filters.push(r => contains(r[col], v)); return this; }
  order(col: string, o?: { ascending?: boolean }) { this.sorts.push({ col, asc: o?.ascending !== false }); return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, bad?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> { return Promise.resolve().then(() => this.run()).then(ok, bad); }

  private shape(rows: Row[]): any {
    const keep = this.cols.trim() === '*' ? null : this.cols.split(',').map(c => c.trim()).filter(Boolean);
    const out = rows.map(r => { if (!keep) return clone(r); const o: Row = {}; for (const k of keep) o[k] = clone(r[k]); return o; });
    if (!this.one) return out;
    if (out.length === 1) return out[0];
    return null;
  }
  private fail(message: string, code?: string): Res { return { data: null, error: { message, code }, count: null }; }
  private run(): Res {
    const t = this.db.tables[this.table]; if (!t) return this.fail(`relation "${this.table}" does not exist`, '42P01');
    const match = () => t.filter(r => this.filters.every(f => f(r)));
    if (this.op === 'insert') {
      const made: Row[] = [];
      for (const raw of this.rowsIn) {
        const miss = (REQUIRED[this.table] ?? []).find(k => raw[k] === undefined || raw[k] === null);
        if (miss) return this.fail(`null value in column "${miss}" of relation "${this.table}" violates not-null constraint`, '23502');
        if (this.table === 'stories' && [...t, ...made].some(s => same(s.project_id, raw.project_id) && Number(s.elevation_m) === Number(raw.elevation_m))) return this.fail('duplicate key value violates unique constraint "stories_project_elevation_uq"', '23505');
        if (raw.id && [...t, ...made].some(r => r.id === raw.id)) return this.fail(`duplicate key value violates unique constraint "${this.table}_pkey"`, '23505');
        made.push({ id: uuid(), ...(DEFAULTS[this.table]?.() ?? {}), ...clone(raw) });
      }
      t.push(...made); this.db.changed(this.table);
      return this.returning || this.one ? this.finish(made) : { data: null, error: null, count: null };
    }
    if (this.op === 'update') {
      const hit = match(); for (const r of hit) { Object.assign(r, clone(this.patch)); if (this.table === 'elements') { r.version = (r.version ?? 1) + 1; r.updated_at = now(); } }
      if (hit.length) this.db.changed(this.table);
      return this.returning || this.one ? this.finish(hit) : { data: null, error: null, count: null };
    }
    if (this.op === 'delete') {
      const hit = match(), ids = new Set(hit.map(r => r.id));
      this.db.tables[this.table] = t.filter(r => !ids.has(r.id));
      if (this.table === 'projects') for (const c of CASCADE) this.db.tables[c] = this.db.tables[c].filter(r => !hit.some(p => same(p.id, r.project_id)));
      if (this.table === 'stories') for (const e of this.db.tables.elements) if (hit.some(p => same(p.id, e.story_id))) e.story_id = null;
      if (this.table === 'elements') for (const i of this.db.tables.issues) { if (ids.has(i.element_a)) i.element_a = null; if (ids.has(i.element_b)) i.element_b = null; }
      if (hit.length) this.db.changed(this.table);
      return this.returning || this.one ? this.finish(hit) : { data: null, error: null, count: null };
    }
    // select
    let rows = match();
    for (const s of [...this.sorts].reverse()) rows = [...rows].sort((a, b) => (s.asc ? 1 : -1) * cmp(a[s.col], b[s.col]));
    const count = rows.length; if (this.lim !== null) rows = rows.slice(0, this.lim);
    // a project's own library items are visible only to that project; global ones (project_id null) to all
    const res = this.finish(rows); return { ...res, count: this.wantCount ? count : null, data: this.head ? null : res.data };
  }
  private finish(rows: Row[]): Res {
    if (this.one === 'single' && rows.length !== 1) return this.fail(rows.length ? 'JSON object requested, multiple (or no) rows returned' : 'JSON object requested, multiple (or no) rows returned', 'PGRST116');
    return { data: this.shape(rows), error: null, count: null };
  }
}

export class LocalDb {
  tables: Tables;
  private listeners = new Set<(table: string) => void>();
  constructor(tables: Tables | null, private persist: (t: Tables) => void = () => {}) { this.tables = tables ?? emptyTables(); for (const k of Object.keys(emptyTables())) if (!this.tables[k]) this.tables[k] = []; }
  changed(table: string) { this.persist(this.tables); this.listeners.forEach(l => l(table)); }
  onChange(fn: (table: string) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  from(table: string) { return new Query(this, table); }
  /** The part of the Supabase client the app uses, answered locally. */
  client(identity: () => { email: string }) {
    const user = () => ({ id: 'local', email: identity().email, app_metadata: {}, user_metadata: {}, aud: 'local', created_at: now() });
    const session = () => ({ access_token: 'local', refresh_token: 'local', token_type: 'bearer', expires_in: 1e9, expires_at: Math.floor(Date.now() / 1000) + 1e9, user: user() });
    return {
      from: (t: string) => this.from(t),
      channel: (_n: string) => { const ch: any = { on: () => ch, subscribe: () => ch }; return ch; },
      removeChannel: async (_c: any) => 'ok',
      auth: {
        getSession: async () => ({ data: { session: session() }, error: null }),
        getUser: async () => ({ data: { user: user() }, error: null }),
        onAuthStateChange: (_cb: any) => ({ data: { subscription: { unsubscribe() {} } } }),
        signOut: async () => ({ error: null }),
        signInWithPassword: async () => ({ data: { user: user(), session: session() }, error: null }),
        signUp: async () => ({ data: { user: user(), session: session() }, error: null }),
      },
    };
  }
}
