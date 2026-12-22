// Store. Records are JSON documents in Supabase Postgres (`records` table, see supabase/migrations).
// Each server instance keeps a full in-memory copy, refreshed by a cheap "what changed since seq N"
// pull at the start of every request, so the rules engine can stay synchronous. A request's writes are
// buffered and pushed in one transaction with optimistic version checks (hrms_push).
//
// ponytail: whole dataset in memory and requests serialised per instance. Fine for G-TEC's size
// (hundreds of staff, a few hundred thousand rows). Cold starts are paged, but still read every row: before a few million rows,
// move `punch`/`message`/`notification` to their own tables and query them directly.
import { createClient } from '@supabase/supabase-js';

const G = (globalThis.__hrms ||= { cache: null, seq: new Map(), last: 0, ids: [], epoch: null, queue: Promise.resolve(), uow: null, client: null, mem: { id: 0, audit: [] } });
const MEMORY = () => process.env.HRMS_BACKEND === 'memory';

export function admin() {
  if (G.client) return G.client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local');
  return (G.client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
}
async function rpc(fn, args) {
  const { data, error } = await admin().rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}
const PAGE = 10000; // rows per pull: one jsonb value may not pass 255 MB
const backend = {
  ids: async n => (MEMORY() ? Array.from({ length: n }, () => ++G.mem.id) : (await rpc('hrms_ids', { n })).map(Number)),
  pull: async since => (MEMORY() ? { seq: 0, epoch: 0, rows: [] } : rpc('hrms_pull', { since, lim: PAGE })),
  push: async (writes, audits) => (MEMORY() ? (G.mem.audit.push(...audits), {}) : rpc('hrms_push', { writes, audits })),
};

// ---- time (India wall-clock strings, whatever the host's time zone; HRMS_NOW pins the clock for tests) ----
export const pad = n => String(n).padStart(2, '0');
const IST = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' }); // sv-SE prints YYYY-MM-DD HH:MM:SS
/** A Date whose local parts (getHours, getDate...) read as India time. Compare it only with parsed stamps, not with Date.now(). */
export const nowDate = () => new Date(process.env.HRMS_NOW || IST.format(new Date()).replace(' ', 'T'));
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const stamp = d => `${iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const now = () => stamp(nowDate());
export const today = () => iso(nowDate());
export const toDate = s => new Date(String(s).slice(0, 10) + 'T00:00:00');
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const dow = s => toDate(s).getDay(); // 0 = Sunday

// ---- sync + unit of work ----
function apply(rows) {
  for (const r of rows) {
    const id = Number(r.id);
    if (r.deleted) { G.cache.get(r.model)?.delete(id); G.seq.delete(id); continue; }
    if (!G.cache.has(r.model)) G.cache.set(r.model, new Map());
    G.cache.get(r.model).set(id, { ...r.data, id });
    G.seq.set(id, Number(r.seq));
  }
}
const fresh = () => { G.cache = new Map(); G.seq = new Map(); G.last = 0; };
async function sync() {
  if (!G.cache) fresh();
  for (;;) {
    const d = await backend.pull(G.last);
    if (G.last && (d.epoch !== G.epoch || Number(d.seq) < G.last)) { fresh(); continue; } // wiped or restored: reload in full
    G.epoch = d.epoch; apply(d.rows);
    if (d.rows.length) G.last = Number(d.rows.at(-1).seq);
    if (d.rows.length < PAGE) break;
  }
  const want = 500 + 4 * (G.cache.get('employee')?.size || 0); // enough for any action that writes a few records per employee
  if (G.ids.length < want) await reserve(want + 1000);
}
/** Make sure n new records fit in this request. Call it (inside withStore) before creating records in proportion to the input. */
export const reserve = async n => { while (G.ids.length < n) G.ids.push(...(await backend.ids(Math.max(1500, n - G.ids.length)))); };
async function commit() {
  const u = G.uow; G.uow = null;
  if (!u.writes.size && !u.audits.length) return;
  const writes = [...u.writes.values()].map(w => {
    if (w.op === 'd') return { ...w, seq: G.seq.get(w.id) };
    const { id, ...data } = G.cache.get(w.model).get(w.id);
    return { ...w, data, seq: G.seq.get(w.id) };
  });
  try {
    const seqs = await backend.push(writes, u.audits);
    for (const w of writes) w.op === 'd' ? G.seq.delete(w.id) : G.seq.set(w.id, Number(seqs[w.id] ?? 0));
  } catch (e) {
    G.cache = null; // local copy can no longer be trusted: reload on next request
    if (e.code === '40001') throw Object.assign(new Error('Someone else changed this at the same moment. Please try again.'), { status: 409 });
    throw e;
  }
}
/** Undo something outside the database (e.g. a new Auth account) if this request ends up not being saved. */
export const onFail = fn => G.uow.onFail.push(fn);
/** Do something outside the database that cannot be undone (e.g. delete a stored file), only once this request is saved. */
export const onSaved = fn => G.uow.onSaved.push(fn);
function rollback() { const u = G.uow; G.uow = null; if (u && G.cache) for (const undo of u.undo.reverse()) undo(); }
/** Run fn against a fresh snapshot; its writes are saved together or not at all. Serialised per instance. */
export function withStore(fn) {
  const run = async () => {
    await sync();
    const u = (G.uow = { undo: [], writes: new Map(), audits: [], onFail: [], onSaved: [] });
    let r;
    try { r = await fn(); await commit(); } catch (e) {
      rollback();
      for (const f of u.onFail) await f().catch(x => console.error('[hrms] clean-up after a failed request also failed', x));
      throw e;
    }
    for (const f of u.onSaved) await f().catch(x => console.error('[hrms] a step after saving failed', x));
    return r;
  };
  const p = G.queue.then(run, run);
  G.queue = p.catch(() => {});
  return p;
}
export const resetStore = () => { G.cache = null; G.seq = new Map(); G.last = 0; G.ids = []; G.mem = { id: 0, audit: [] }; };
export async function wipe() { if (!MEMORY()) await rpc('hrms_wipe', {}); resetStore(); }
/** Nested "transactions" are just the surrounding request; kept so callers read naturally. */
export const tx = fn => fn();

// ---- records (synchronous, on the snapshot) ----
const table = model => { let m = G.cache.get(model); if (!m) G.cache.set(model, (m = new Map())); return m; };
const mark = (id, model, op) => {
  const w = G.uow.writes.get(id);
  if (op === 'd' && w?.op === 'i') G.uow.writes.delete(id); else G.uow.writes.set(id, { op: w?.op === 'i' ? 'i' : op, id, model });
};
export const all = model => [...table(model).values()];
export const get = (model, id) => table(model).get(Number(id));
export const find = (model, fn) => all(model).filter(fn);
export const one = (model, fn) => all(model).find(fn);
export function insert(model, data) {
  const id = G.ids.shift(); // ascending, so a higher id is always a newer record
  if (!id) throw Object.assign(new Error('Too many records in one request. Split the batch.'), { status: 413 });
  const rec = { ...data, id };
  table(model).set(id, rec); G.uow.undo.push(() => table(model).delete(id)); mark(id, model, 'i');
  return rec;
}
export function update(model, id, patch) {
  const old = get(model, id);
  if (!old) throw new Error(`${model} ${id} not found`);
  const rec = { ...old, ...patch, id: old.id };
  table(model).set(rec.id, rec); G.uow.undo.push(() => table(model).set(old.id, old)); mark(rec.id, model, 'u');
  return rec;
}
export function remove(model, id) {
  const old = get(model, id); if (!old) return;
  table(model).delete(old.id); G.uow.undo.push(() => table(model).set(old.id, old)); mark(old.id, model, 'd');
}
export function audit(user, action, model, record, detail) {
  G.uow.audits.push({ at: now(), user: user?.id ?? null, uname: user?.name ?? 'System', action, model: model ?? null, record: record ?? null, detail: detail == null ? null : String(detail).slice(0, 2000) });
}
export async function auditLog({ limit = 200, model, record, action } = {}) {
  if (MEMORY()) return G.mem.audit.slice(-limit).reverse();
  let q = admin().from('audit').select('*').order('id', { ascending: false }).limit(limit);
  if (model) q = q.eq('model', model); if (record) q = q.eq('record', record); if (action) q = q.eq('action', action);
  const { data, error } = await q; if (error) throw new Error(error.message);
  return data;
}
export const isEmpty = () => ![...G.cache.values()].some(m => m.size);
