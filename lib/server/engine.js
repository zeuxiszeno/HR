// Generic record engine: access control (PRD 4.3), field security and masking (FR-01.8), tracked
// changes and chatter (FR-25), guarded state transitions (PRD 8.2) and the single approval engine (FR-14).
import { M, GROUPS, nameField, expandRoles } from './models.js';
import * as db from './db.js';
import { now, today } from './db.js';

export class Err extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
export const fail = (msg, status) => { throw new Err(msg, status); };
export const hooks = {}; // filled by rules.js: hooks[model] = { beforeSave, afterCreate, guard:{action}, onState, compute, readRule, approvalInfo }
const hook = (model, name) => hooks[model]?.[name];

// ---------- context ----------
export const SYSTEM = { system: true, su: true, roles: new Set(), user: { id: null, name: 'System' }, emp: null, team: new Set() };
export function mkctx(user, extra = {}) {
  const roles = new Set(expandRoles(user.roles));
  if (user.employee) roles.add('em');
  if (user.employee && db.one('employee', e => e.manager === user.employee && e.active !== false)) roles.add('dm'); // anyone with direct reports manages a team
  const ctx = { user, roles, emp: user.employee || null, su: roles.has('su'), ...extra };
  let team;
  Object.defineProperty(ctx, 'team', { enumerable: true, get() { return team ||= teamOf(ctx.emp); } });
  return ctx;
}
export function teamOf(empId) {
  const out = new Set();
  if (!empId) return out;
  const emps = db.all('employee');
  let grew = true;
  while (grew) { grew = false; for (const e of emps) if (!out.has(e.id) && (e.manager === empId || out.has(e.manager)) && e.id !== empId) { out.add(e.id); grew = true; } }
  return out;
}
export const userOfEmp = empId => db.one('user', u => u.employee === empId && u.active !== false);
export const usersWithRole = role => db.find('user', u => u.active !== false && expandRoles(u.roles).includes(role));
export const ownerOf = (model, rec) => (M[model].owner === 'id' ? rec.id : rec[M[model].owner]);
export function display(model, id) {
  if (id == null || id === '') return '';
  const r = db.get(model, id); if (!r) return `#${id}`;
  if (model === 'leave' || model === 'regularization' || model === 'overtime') return `${display('employee', r.employee)} ${r.from || r.date || ''}`.trim();
  const nf = nameField(model);
  return (nf && r[nf]) || (r.employee ? `${M[model].label}, ${display('employee', r.employee)}` : `${M[model].label} #${id}`);
}

// ---------- access ----------
function scope(ctx, model) {
  if (ctx.system || (ctx.su && !M[model].restricted)) return { all: true, wall: true, full: true };
  const s = {}; const a = M[model].access || {};
  for (const role of ctx.roles) for (const tok of (a[role] || '').split('+')) {
    if (tok === 'F') s.full = s.all = s.wall = true; else if (tok === 'C') s.all = s.wall = true; else if (tok === 'R' || tok === 'A') s.all = true;
    else if (tok === 'T') s.team = true; else if (tok === 'TC') s.team = s.wteam = true; else if (tok === 'O') s.own = true; else if (tok === 'OC') s.own = s.wown = true;
  }
  return s;
}
const OWN_EDIT = { trip: ['requested', 'in_progress', 'needs_info'], appraisal: ['self'], ticket: ['new', 'waiting'], case: ['open'] };
const isMe = (ctx, id) => ctx.emp != null && id === ctx.emp;
/** The record is about the current user, whoever raised it: they must not decide it (BR-15). */
const concerns = (ctx, rec) => isMe(ctx, rec?.employee) || isMe(ctx, rec?.nominee);
/** Requests this person approves, now or earlier: an approver must be able to open what they decide. */
const approving = ctx => { const n = db.all('approval').length; if (ctx._stepsAt !== n) { ctx._stepsAt = n; ctx._steps = new Set(db.find('approval', a => a.steps?.some(s => (s.employee && (s.employee === ctx.emp || delegatedTo(s.employee, ctx.emp))) || (s.role && ctx.roles.has(s.role)))).map(a => `${a.model}:${a.record}`)); } return ctx._steps; };
export function canRead(ctx, model, rec) {
  const s = scope(ctx, model); const o = ownerOf(model, rec);
  if (M[model].restricted) return !!ctx.system || o === ctx.emp || (rec.team || []).includes(ctx.emp);
  const rule = hook(model, 'readRule');
  if (rule && !ctx.system) { const v = rule(rec, ctx, s); if (v != null) return v; }
  return !!(s.all || (s.team && ctx.team.has(o)) || (s.own && o != null && o === ctx.emp) || (M[model].approval && approving(ctx).has(`${model}:${rec.id}`)));
}
/** HR and the people who deal with a record. Reading it through the directory, or being its subject, is not enough for internal notes. */
export function handles(ctx, model, rec) {
  if (ctx.system) return true;
  if (M[model].restricted) return (rec.team || []).includes(ctx.emp);
  if (isMe(ctx, ownerOf(model, rec))) return false;
  const s = scope(ctx, model);
  return !!(s.wall || ctx.roles.has('hh') || ctx.roles.has('ho') || (s.team && ctx.team.has(ownerOf(model, rec))) || [rec.assignee, rec.manager, rec.recruiter, rec.interviewer].some(id => isMe(ctx, id)) || approving(ctx).has(`${model}:${rec.id}`));
}
export const isConfidential = model => !!M[model]?.restricted;
/** A file is as private as the record it hangs on; Super Admin gets no way round for confidential cases. */
export function canOpenFile(ctx, f) {
  if (f.by != null && f.by === ctx.user.id) return true;
  const m = M[f.model]; const rec = m && f.record && db.get(f.model, f.record);
  if (!rec) return !m?.restricted && (ctx.su || ['hh', 'ho'].some(r => ctx.roles.has(r)));
  if (!canRead(ctx, f.model, rec)) return false;
  const field = Object.values(m.fields).find(x => x.type === 'file' && rec[x.name] === f.id);
  return m.restricted || (field ? fieldVisible(ctx, f.model, field, rec) : handles(ctx, f.model, rec) || isMe(ctx, ownerOf(f.model, rec)));
}
// pay-related records: nobody creates or edits their own
const OWN_PAY = ['adjustment', 'payslip', 'leave_alloc', 'benefit'];
const ownPay = (ctx, model, rec) => !ctx.system && isMe(ctx, ownerOf(model, rec)) && (OWN_PAY.includes(model) || (model === 'declaration' && !!rec.state && rec.state !== 'draft'));
// after submission a request is locked: these fields stay open once it is approved, the rest reopens only through "ask for information"
const AFTER = { trip: ['advance', 'stay_name', 'stay_address', 'checkin', 'checkout', 'mode'], separation: ['lwd', 'waiver', 'rehire_eligible', 'note'] };
/** null: everything may change. A list: only those fields may. */
function openFields(model, rec) {
  if (!M[model].approval || ['draft', 'needs_info'].includes(rec.state) || (model === 'budget' && rec.state === 'refused')) return null;
  const ap = openApproval(model, rec.id);
  return ap?.state === 'needs_info' ? null : ap ? [] : AFTER[model] || [];
}
export function canWrite(ctx, model, rec) {
  const s = scope(ctx, model); const o = ownerOf(model, rec); const m = M[model];
  if (m.restricted) return (rec.team || []).includes(ctx.emp) || (o === ctx.emp && rec.state === 'open');
  if (ownPay(ctx, model, rec)) return false;
  if (s.wall) return true;
  const early = (m.approval && openApproval(model, rec.id)?.state === 'needs_info') || !m.states || (OWN_EDIT[model] || [m.states[0], 'draft', 'needs_info']).includes(rec.state);
  if (s.wown && o === ctx.emp && early) return true;
  return !!(s.wteam && ctx.team.has(o) && (!m.states || rec.state !== m.states.at(-1)));
}
export const canCreate = (ctx, model) => { const s = scope(ctx, model); return !!(s.wall || s.wown || s.wteam); };
function fieldVisible(ctx, model, f, rec) {
  if (!f.group) return true;
  if (f.group === 'secret') return !!ctx.system;
  if (ctx.system || ctx.su) return true;
  const g = GROUPS[f.group];
  return g.roles.some(r => ctx.roles.has(r)) || (g.own && ownerOf(model, rec) === ctx.emp);
}
const maskVal = v => (v ? '•••• ' + String(v).slice(-4) : v);
export function out(ctx, model, rec, full = false) {
  const m = M[model]; const o = { id: rec.id, _n: {} };
  for (const k of ['state', 'active', 'created_at', 'created_by', 'updated_at']) if (rec[k] !== undefined) o[k] = rec[k];
  for (const f of Object.values(m.fields)) {
    if (rec[f.name] === undefined || !fieldVisible(ctx, model, f, rec)) continue;
    o[f.name] = f.mask && !ctx.system ? maskVal(rec[f.name]) : rec[f.name];
    if (f.type === 'm2o' && rec[f.name] != null) o._n[f.name] = display(f.rel, rec[f.name]);
    if (f.type === 'file' && rec[f.name]) o._n[f.name] = db.get('attachment', rec[f.name])?.name || 'File';
  }
  o._name = display(model, rec.id);
  const comp = hook(model, 'compute'); if (comp) Object.assign(o, comp(rec, ctx, full) || {});
  if (full) {
    const open = openFields(model, rec); if (open) o._lock = open;
    o._can = { write: !ctx.readonly && canWrite(ctx, model, rec), actions: Object.entries(m.actions).filter(([, a]) => !a.hidden && a.from.includes(rec.state) && mayAct(ctx, model, rec, a)).map(([k]) => k) };
    o._hidden = Object.values(m.fields).filter(f => f.group && f.group !== 'secret' && !fieldVisible(ctx, model, f, rec)).map(f => f.name);
  }
  return o;
}

// ---------- queries ----------
function val(ctx, model, rec, path) {
  const [k, sub] = path.split('.');
  if (k === 'id' || k === 'state' || k === 'active' || k === 'created_by' || k === 'created_at' || k === 'updated_at') return rec[k];
  const f = M[model].fields[k]; if (!f || !fieldVisible(ctx, model, f, rec)) return undefined;
  if (!sub) return rec[k];
  const r = f.rel && db.get(f.rel, rec[k]); const sf = r && M[f.rel].fields[sub];
  return r && (sub === 'state' || (sf && fieldVisible(ctx, f.rel, sf, r))) ? r[sub] : undefined;
}
// no linked employee -> -1 so "$me" never matches records whose employee is empty
const resolve = (ctx, v) => (v === '$me' ? ctx.emp ?? -1 :v === '$uid' ? ctx.user.id : v === '$today' ? today() : v === '$month' ? today().slice(0, 8) + '01' : v === '$team' ? [...ctx.team] : v);
export function match(ctx, model, rec, domain) {
  return (domain || []).every(([path, op, raw]) => {
    const a = val(ctx, model, rec, path); const b = resolve(ctx, raw);
    switch (op) {
      case '=': return a == b || (b === false && !a) || (b == null && a == null);
      case '!=': return a != b;
      case 'in': return (b || []).some(x => x == a || (Array.isArray(a) && a.includes(x)));
      case 'not in': return !(b || []).some(x => x == a);
      case '>': return a > b; case '<': return a < b; case '>=': return a >= b; case '<=': return a != null && a <= b;
      case 'like': { const f = M[model].fields[path]; const txt = (f?.type === 'm2o' ? display(f.rel, a) : Array.isArray(a) ? a.join(' ') : String(a ?? '')).toLowerCase(); return [].concat(b).some(x => txt.includes(String(x).toLowerCase())); } // same-field facets combine with OR
      case 'has': return Array.isArray(a) && a.includes(b);
      case 'set': { const has = a != null && a !== '' && !(Array.isArray(a) && !a.length); return b ? has : !has; }
      default: return false;
    }
  });
}
export function list(ctx, model, { domain, q, order, limit = 500, offset = 0, archived } = {}) {
  const m = M[model] || fail('Unknown record type', 404);
  if (m.access === '' || (m.access && !Object.keys(m.access).length && !ctx.system)) fail('Not allowed', 403);
  const ql = q && String(q).toLowerCase();
  let rows = db.all(model).filter(r => (archived ? r.active === false : r.active !== false) && canRead(ctx, model, r) && match(ctx, model, r, domain));
  if (ql) rows = rows.filter(r => display(model, r.id).toLowerCase().includes(ql) || Object.values(m.fields).some(f => fieldVisible(ctx, model, f, r) && !f.mask &&
    ((f.type === 'char' && String(r[f.name] ?? '').toLowerCase().includes(ql)) || (f.type === 'm2o' && r[f.name] && display(f.rel, r[f.name]).toLowerCase().includes(ql)) || (f.type === 'tags' && (r[f.name] || []).some(t => String(t).toLowerCase().includes(ql))))));
  const [ok, dir] = (order || 'id desc').split(' '); const sgn = dir === 'desc' ? -1 : 1;
  const key = r => { const f = m.fields[ok], v = val(ctx, model, r, ok); return f?.type === 'm2o' ? display(f.rel, v) : v; }; // val() hides what the user may not see, so the order cannot reveal it
  rows.sort((a, b) => { const x = key(a), y = key(b); return (x == null && y == null ? 0 : x == null ? 1 : y == null ? -1 : x > y ? 1 : x < y ? -1 : 0) * sgn; });
  return { total: rows.length, rows: rows.slice(offset, offset + Number(limit)).map(r => out(ctx, model, r)) };
}
export function read(ctx, model, id) {
  const rec = db.get(model, id);
  if (!rec || !M[model] || !canRead(ctx, model, rec)) fail('Record not found or not accessible', 404);
  return out(ctx, model, rec, true);
}

// ---------- writes ----------
function clean(ctx, model, data, rec) {
  const m = M[model]; const patch = {};
  for (const [k, v] of Object.entries(data || {})) {
    const f = m.fields[k]; if (!f || (f.readonly && !ctx.system)) continue;
    if (!fieldVisible(ctx, model, f, rec || { ...data, id: -1 })) continue;
    if (f.by && !ctx.system && (!(ctx.su || ctx.roles.has(f.by)) || isMe(ctx, Number(ownerOf(model, rec || data) ?? ctx.emp)))) continue; // set by one role, never for oneself
    if (f.mask && typeof v === 'string' && v.startsWith('••••')) continue; // unchanged masked value
    patch[k] = v === '' ? null : ['int', 'num', 'money'].includes(f.type) && v != null ? Number(v) : f.type === 'm2o' && v != null ? Number(v) : v;
    if (['int', 'num', 'money'].includes(f.type) && Number.isNaN(patch[k])) fail(`${f.label} must be a number`);
  }
  return patch;
}
const fmt = (f, v) => (v == null || v === '' ? 'empty' : f.type === 'm2o' ? display(f.rel, v) : f.type === 'bool' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.join(', ') : String(v));
export function create(ctx, model, data) {
  const m = M[model] || fail('Unknown record type', 404);
  if (!ctx.system && !canCreate(ctx, model)) fail(`You are not allowed to create ${m.label.toLowerCase()} records`, 403);
  return db.tx(() => {
    let rec = clean(ctx, model, data);
    const ownerF = m.owner !== 'id' && m.fields[m.owner];
    if (ownerF && rec[m.owner] == null && ctx.emp) rec[m.owner] = ctx.emp;
    if (m.states) rec.state = (ctx.system && data.state) || m.states[0];
    rec = { ...rec, ...(hook(model, 'beforeSave')?.(rec, null, ctx, data) || {}) };
    for (const f of Object.values(m.fields)) if (f.required && (rec[f.name] == null || rec[f.name] === '')) fail(`${f.label} is required`);
    if (!ctx.system) { // creating for someone else needs write-all or team scope
      const s = scope(ctx, model); const o = m.owner === 'id' ? null : rec[m.owner];
      if (!s.wall && !(o === ctx.emp && s.wown) && !(s.wteam && (ctx.team.has(o) || o === ctx.emp))) fail('You can only create this for yourself', 403);
    }
    if (ownPay(ctx, model, { ...rec, id: -1 })) fail('You cannot create pay records for yourself. Another HR user or the Super Admin has to do it.', 403);
    const anon = m.anonymous && rec.anonymous; // FR-09.7: identity is never stored
    if (anon) delete rec[m.owner];
    rec = db.insert(model, { ...rec, active: true, created_at: now(), created_by: anon ? null : ctx.user.id });
    if (!anon) db.audit(ctx.user, 'create', model, rec.id, safeName(model, rec.id));
    if (m.chatter && !anon) post(SYSTEM, model, rec.id, 'track', `${m.label} created by ${ctx.user.name}`);
    linkFiles(model, rec);
    hook(model, 'afterCreate')?.(rec, ctx);
    afterState(ctx, model, db.get(model, rec.id), null);
    return db.get(model, rec.id);
  });
}
export function write(ctx, model, id, data) {
  const m = M[model]; const old = db.get(model, id);
  if (!old || !canRead(ctx, model, old)) fail('Record not found', 404);
  if (!ctx.system && !canWrite(ctx, model, old)) fail('You are not allowed to change this record', 403);
  if (model === 'employee' && old.id === ctx.emp && !ctx.su && !ctx.system) fail('You cannot change your own employee record. Raise a profile change request instead.', 403); // BR-15
  if (data?._at !== undefined && (data._at || null) !== (old.updated_at || null)) fail('Someone else changed this record after you opened it. Reload the page, then make your change again.', 409);
  return db.tx(() => {
    let patch = clean(ctx, model, data, old);
    if (!ctx.system) {
      const changed = Object.keys(patch).filter(k => JSON.stringify(old[k] ?? null) !== JSON.stringify(patch[k] ?? null));
      const movable = scope(ctx, model).wall && (['visit', 'requisition'].includes(model) || old[m.owner] == null);
      if (m.owner !== 'id' && changed.includes(m.owner) && !movable) fail(`${m.fields[m.owner].label} cannot be changed after the record is created`, 403);
      const open = openFields(model, old); const shut = open && changed.filter(k => !open.includes(k));
      if (shut?.length) fail(`${shut.map(k => m.fields[k].label).join(', ')} cannot be changed after submission. The approver can send the request back for more information.`);
    }
    patch = { ...patch, ...(hook(model, 'beforeSave')?.({ ...old, ...patch }, old, ctx) || {}) };
    for (const f of Object.values(m.fields)) if (f.required && f.name in patch && (patch[f.name] == null || patch[f.name] === '')) fail(`${f.label} is required`);
    const lines = [];
    for (const [k, v] of Object.entries(patch)) {
      const f = m.fields[k];
      if (f?.track && JSON.stringify(old[k] ?? null) !== JSON.stringify(v ?? null)) lines.push(`${f.label}: ${f.mask || f.group === 'pay' ? 'changed' : `${fmt(f, old[k])} → ${fmt(f, v)}`}`);
    }
    const rec = db.update(model, id, { ...patch, updated_at: now() });
    db.audit(ctx.user, 'update', model, rec.id, Object.keys(patch).join(', '));
    if (lines.length && m.chatter) post(ctx, model, rec.id, 'track', lines.join('\n'));
    linkFiles(model, rec);
    hook(model, 'afterWrite')?.(rec, old, ctx);
    return rec;
  });
}
function linkFiles(model, rec) {
  for (const f of Object.values(M[model].fields)) if (f.type === 'file' && rec[f.name]) { const a = db.get('attachment', rec[f.name]); if (a && !a.record) db.update('attachment', a.id, { model, record: rec.id }); }
}
export function archive(ctx, model, id, active = false) {
  const rec = db.get(model, id);
  if (!rec || !canRead(ctx, model, rec)) fail('Record not found', 404);
  const s = scope(ctx, model);
  hook(model, 'beforeArchive')?.(rec, ctx, active);
  if (!s.wall) fail('You are not allowed to archive this record', 403); // BR-20: archive, never delete
  db.update(model, id, { active });
  db.audit(ctx.user, active ? 'unarchive' : 'archive', model, id, safeName(model, id));
  if (M[model].chatter) post(ctx, model, id, 'track', active ? 'Restored from archive' : 'Archived');
}

// ---------- transitions ----------
function mayAct(ctx, model, rec, a) {
  if (ctx.system) return true;
  if (ctx.readonly) return false;
  if (model === 'employee' && rec.id === ctx.emp && !ctx.su) return false; // BR-15
  if (M[model].restricted) return (a.team && (rec.team || []).includes(ctx.emp)) || (a.own && ownerOf(model, rec) === ctx.emp);
  if (a.own && isMe(ctx, ownerOf(model, rec))) return true;
  return !concerns(ctx, rec) && (ctx.su || (a.roles || []).some(r => ctx.roles.has(r)));
}
export function act(ctx, model, id, action, args = {}) {
  const m = M[model]; const rec = db.get(model, id); const a = m?.actions[action];
  if (!rec || !a || !canRead(ctx, model, rec)) fail('Action not available', 404);
  if (!a.from.includes(rec.state)) fail(`"${a.label}" is not possible while the record is ${label(model, rec.state)}`);
  if (!mayAct(ctx, model, rec, a)) fail(`You are not allowed to ${a.label.toLowerCase()}`, 403);
  if (a.reason && !String(args.reason || '').trim()) fail('A reason is required');
  return db.tx(() => {
    const { state = a.to, ...patch } = hook(model, 'guard')?.[action]?.(rec, ctx, args) || {};
    return setState(ctx, model, id, state, args.reason, patch);
  });
}
export const label = (model, state) => M[model].stateLabels?.[state] || String(state).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export function setState(ctx, model, id, state, note, patch = {}) {
  const old = db.get(model, id);
  const rec = db.update(model, id, { ...patch, state, updated_at: now() });
  db.audit(ctx.user, 'state', model, id, `${old.state} → ${state}${note && !M[model].restricted ? ` (${note})` : ''}`); // the audit log never carries case text
  if (M[model].chatter) post(ctx, model, id, 'track', `Status: ${label(model, old.state)} → ${label(model, state)}${note ? `\nReason: ${note}` : ''}`);
  hook(model, 'onState')?.(rec, old.state, ctx, note);
  afterState(ctx, model, db.get(model, id), old.state);
  return db.get(model, id);
}

// ---------- chatter, activities, notifications (FR-25) ----------
export function post(ctx, model, id, kind, body, files) {
  const msg = db.insert('message', { model, record: Number(id), kind, body, author: ctx.user.id, author_name: ctx.user.name, at: now(), files: files || [] });
  if (kind === 'track' || ctx.system) return msg;
  const rec = db.get(model, id); const link = `/r/${model}/${id}`; const title = `${ctx.user.name} on ${safeName(model, id)}`;
  const targets = new Set();
  for (const u of db.all('user')) if (u.employee && body.includes('@' + display('employee', u.employee))) targets.add(u.id); // @mentions
  if (kind === 'message') { // followers: record owner and everyone who already wrote here
    const ou = userOfEmp(ownerOf(model, rec)); if (ou) targets.add(ou.id);
    for (const x of db.find('message', x => x.model === model && x.record === Number(id) && x.kind === 'message')) targets.add(x.author);
  }
  targets.delete(ctx.user.id); targets.delete(null);
  for (const u of targets) if (mayHear(db.get('user', u), model, rec, kind)) notify({ user: u }, { title, body: kind === 'note' ? 'Mentioned you in a note' : 'New message', link, event: 'message' });
  return msg;
}
/** Nobody is notified about something they may not open. */
function mayHear(user, model, rec, kind) { if (!user || user.active === false) return false; const c = mkctx(user); return canRead(c, model, rec) && (kind !== 'note' || handles(c, model, rec)); }
/** For titles and logs that people outside the record can read. */
const safeName = (model, id) => (M[model].restricted ? `a confidential ${M[model].label.toLowerCase()}` : display(model, id));
export function thread(ctx, model, id) {
  read(ctx, model, id);
  const rec = db.get(model, id), inside = handles(ctx, model, rec), own = isMe(ctx, ownerOf(model, rec));
  const mine = x => x.model === model && x.record === Number(id);
  return {
    messages: db.find('message', x => mine(x) && (x.kind === 'message' || inside || (own && x.kind === 'track'))).sort((a, b) => b.id - a.id) // notes are for HR and handlers; the owner also sees tracked changes
      .map(x => (/\/portal\/\w/.test(x.body) ? { ...x, body: x.body.replace(/\/portal\/\w+/g, '(private link removed)') } : x)), // written before links were kept out of the history
    activities: db.find('activity', x => mine(x) && !x.done && (inside || own || [x.assignee, x.created_by].includes(ctx.user.id))).sort((a, b) => (a.due > b.due ? 1 : -1)).map(a => ({ ...a, assignee_name: db.get('user', a.assignee)?.name })),
    files: db.find('attachment', x => mine(x) && canOpenFile(ctx, x)).map(({ path, ...a }) => a),
  };
}
export function schedule(ctx, { model, record, type = 'todo', summary, note, assignee, due, plan }) {
  const a = db.insert('activity', { model, record: Number(record), record_name: safeName(model, record), type, summary, note, assignee: assignee || ctx.user.id, due: due || today(), done: false, plan, created_by: ctx.user.id, active: true });
  if (a.assignee !== ctx.user.id) notify({ user: a.assignee }, { title: `Activity assigned: ${summary}`, body: a.record_name, link: `/r/${model}/${record}`, event: 'activity' });
  return a;
}
// BR-21: titles/bodies passed here must never carry salary, bank, health or case detail; they link to the app.
export function notify(target, { title, body = '', link = '', event = '', key, channels = 'A' }) {
  const users = target.user ? [target.user] : target.employee ? [userOfEmp(target.employee)?.id] : target.role ? usersWithRole(target.role).map(u => u.id) : [];
  for (const user of new Set(users.filter(Boolean))) {
    if (key && db.one('notification', n => n.key === key && n.user === user)) continue;
    db.insert('notification', { user, title, body, link, read: false, at: now(), event, key });
    // Integration seam (FR-15.1): email / WhatsApp / push providers consume the outbox. No provider is wired in this build.
    for (const [c, channel] of [['E', 'email'], ['W', 'whatsapp'], ['M', 'push']]) if (channels.includes(c)) db.insert('outbox', { channel, to: db.get('user', user)?.login, title, at: now(), status: 'queued (no provider configured)' });
  }
}

// ---------- approval engine (FR-14) ----------
// model@state that opens an approval → { type, ok, no, mid, info }
export const FLOW = {
  'leave@to_approve': { type: 'leave', ok: 'approved', no: 'refused', mid: 'second' },
  'regularization@submitted': { type: 'attendance', ok: 'approved', no: 'refused', info: 'needs_info' },
  'overtime@to_approve': { type: 'overtime', ok: 'approved', no: 'refused' },
  'profile_change@to_approve': { type: 'profile', ok: 'approved', no: 'refused' },
  'loan@to_approve': { type: 'loan', ok: 'approved', no: 'refused' },
  'requisition@to_approve': { type: 'requisition', ok: 'approved', no: 'refused' },
  'offer@in_approval': { type: 'offer', ok: 'approved', no: 'draft' },
  'trip@requested': { type: 'travel', ok: 'approved', no: 'refused' },
  'trip@submitted': { type: 'expense', ok: 'verified', no: 'needs_info', info: 'needs_info' },
  'expense@submitted': { type: 'expense', ok: 'approved', no: 'refused' },
  'budget@to_approve': { type: 'budget', ok: 'approved', no: 'refused' },
  'nomination@nominated': { type: 'recognition', ok: 'approved', no: 'refused' },
  'separation@submitted': { type: 'resignation', ok: 'accepted', no: 'withdrawn' },
  // maker: HR starts it about someone else, so the person who started it counts as the requester
  'separation@ff_computed': { type: 'settlement', ok: 'ff_approved', no: 'clearance', maker: true },
  'change@to_approve': { type: 'change', ok: 'scheduled', no: 'refused', maker: true },
};
export const TYPE_LABEL = { leave: 'Leave', attendance: 'Regularization', overtime: 'Overtime', profile: 'Profile change', loan: 'Loan', requisition: 'Requisition', offer: 'Offer letter', travel: 'Travel request', expense: 'Expense claim', budget: 'Budget', recognition: 'Nomination', resignation: 'Resignation', settlement: 'Final settlement', change: 'Pay or job change' };
const openApproval = (model, id) => db.one('approval', a => a.model === model && a.record === Number(id) && ['pending', 'needs_info'].includes(a.state));

function afterState(ctx, model, rec, oldState) {
  const flow = FLOW[`${model}@${rec.state}`];
  const open = openApproval(model, rec.id);
  if (flow && rec.state !== oldState) {
    if (open?.state === 'needs_info') resume(ctx, open, rec, flow);
    else if (!open && !(model === 'expense' && rec.trip)) startApproval(ctx, model, rec, flow); // trip expenses ride on the trip claim
  } else if (open && !ctx.deciding && ![flow && rec.state, FLOW[`${model}@${oldState}`]?.mid, FLOW[`${model}@${oldState}`]?.info].includes(rec.state)) {
    db.update('approval', open.id, { state: 'cancelled', decided: now() });
  }
}
/** What the approvers saw. If it changed while the request was back with the requester, everyone approves again. */
const snapshot = (model, rec) => JSON.stringify(Object.values(M[model].fields).filter(f => !f.readonly).map(f => rec[f.name] ?? null));
function resume(ctx, a, rec, flow) {
  if (a.model === 'trip' || a.snap !== snapshot(a.model, rec)) { db.update('approval', a.id, { state: 'cancelled', decided: now() }); return startApproval(ctx, a.model, rec, flow); } // a trip claim's expenses are separate records
  pingApprovers(db.update('approval', a.id, { state: 'pending', sla_due: slaDue(workflowFor(a.type)) }));
}
/** "Send back to approver" after "ask for information", for every request type. */
export const canResend = (ctx, a) => a.state === 'needs_info' && (isMine(ctx, a) || db.get(a.model, a.record)?.created_by === ctx.user.id);
export function resend(ctx, id, remarks = '') {
  const a = db.get('approval', id); if (!a || !canResend(ctx, a)) fail('This request is not waiting for information from you', 403);
  const [key, flow] = Object.entries(FLOW).find(([k, f]) => f.type === a.type && k.startsWith(a.model + '@')); const home = key.split('@')[1];
  const rec = db.get(a.model, a.record); const g = hook(a.model, 'guard') || {}; (home === 'submitted' ? g.submit_claim || g.submit : g.submit)?.(rec, ctx, {});
  if (remarks.trim() && M[a.model].chatter) post(ctx, a.model, a.record, 'message', remarks);
  if (rec.state !== home) setState(ctx, a.model, a.record, home, 'Information provided'); else resume(ctx, a, rec, flow);
  return db.get(a.model, a.record);
}
const gone = e => !e || e.active === false || ['separated', 'withdrawn'].includes(e.state);
const people = (requester, rec) => [requester, rec?.employee, rec?.nominee].filter(Boolean);
export function resolveApprover(spec, requester, rec, uid) {
  const skip = people(requester, rec); const emp = db.get('employee', requester) || {};
  const [kind, arg] = String(spec).split(':');
  let e = kind === 'manager' ? emp.manager : kind === 'leave_approver' ? emp.leave_approver || emp.manager : kind === 'expense_approver' ? emp.expense_approver || emp.manager
    : kind === 'department_head' ? db.get('department', rec.department || emp.department)?.manager : kind === 'employee' ? Number(arg) : null;
  if (kind === 'role') return roleStep(arg, skip, uid);
  for (let n = 0; e && n < 20 && (skip.includes(e) || gone(db.get('employee', e)) || !userOfEmp(e)); n++) e = db.get('employee', e)?.manager; // BR-15: not themselves; nor someone who left or cannot sign in
  if (!e || skip.includes(e) || !userOfEmp(e)) return roleStep('hh', skip, uid);
  return { employee: e, label: display('employee', e) };
}
const ROLE_STEP_LABEL = { hh: 'HR', ho: 'HR', rc: 'HR', pf: 'HR', mg: 'Super Admin', sa: 'Super Admin' };
// BR-15: when only the people involved hold the role, HR's step goes to the Super Admin and the Super Admin's step to HR
function roleStep(role, skip, uid) {
  const free = x => usersWithRole(x).some(u => u.id !== uid && !(u.employee && skip.includes(u.employee)));
  const other = role === 'mg' ? 'hh' : 'mg'; const r = free(role) || (role === 'mg' && !free(other)) ? role : other;
  return { role: r, label: ROLE_STEP_LABEL[r] || r };
}
export const workflowFor = type => db.one('workflow', w => w.type === type && w.active !== false) || { mode: 'sequential', sla_hours: 24, steps: [{ approver: ['change', 'settlement'].includes(type) ? 'role:mg' : 'manager' }] };
const slaDue = wf => db.stamp(new Date(db.nowDate().getTime() + (wf.sla_hours || 24) * 36e5));
/** Labels of the approvers a request would go to (shown before submit, PRD 5.2). */
export const pathFor = (type, requester, rec, model) => (workflowFor(type).steps || []).filter(s => !s.when?.field || match(SYSTEM, model, rec, [[s.when.field, s.when.op, s.when.value]])).map(s => resolveApprover(s.approver, requester, rec).label);
export function startApproval(ctx, model, rec, flow) {
  const wf = workflowFor(flow.type);
  const requester = (flow.maker ? ctx.emp : ownerOf(model, rec) ?? ctx.emp) ?? null; const uid = requester == null || flow.maker ? ctx.user.id : null;
  const info = hook(model, 'approvalInfo')?.(rec) || {};
  const base = { type: flow.type, model, record: rec.id, requester, summary: info.summary || display(model, rec.id), started_by: ctx.user.id, department: db.get('employee', flow.maker ? rec.employee : requester)?.department, mode: wf.mode || 'sequential', submitted: now(), source: ctx.source || 'web', active: true };
  if (wf.auto_approve?.field && match(SYSTEM, model, rec, [[wf.auto_approve.field, wf.auto_approve.op, wf.auto_approve.value]])) { // FR-14.7 auto-approve
    db.insert('approval', { ...base, steps: [{ label: 'Auto-approved by rule', state: 'approved', at: now() }], level: 0, state: 'approved', decided: now() });
    return setState({ ...SYSTEM, deciding: true }, model, rec.id, flow.ok, 'Auto-approved by rule');
  }
  const steps = (wf.steps || []).filter(s => !s.when?.field || match(SYSTEM, model, rec, [[s.when.field, s.when.op, s.when.value]])).map(s => ({ ...resolveApprover(s.approver, requester, rec, uid), state: 'waiting' }));
  if (!steps.length) steps.push({ ...roleStep('hh', people(requester, rec), uid), state: 'waiting' });
  if (base.mode === 'sequential') steps[0].state = 'pending'; else steps.forEach(s => (s.state = 'pending'));
  const a = db.insert('approval', { ...base, steps, level: 0, state: 'pending', sla_due: slaDue(wf) });
  pingApprovers(a);
  return a;
}
function pingApprovers(a) {
  for (const s of a.steps.filter(s => s.state === 'pending'))
    notify(s.employee ? { employee: s.employee } : { role: s.role }, { title: `${TYPE_LABEL[a.type]} request to approve`, body: `From ${display('employee', a.requester) || db.get('user', a.started_by)?.name || ''}`, link: '/a/approvals/inbox', event: 'approval', channels: 'AMW' });
}
const delegatedTo = (from, emp) => !!db.one('delegation', d => d.active !== false && d.from === from && d.to === emp && d.start <= today() && d.end >= today());
/** Open steps of someone who has left move to their manager, or HR. */
export function reroute(empId) {
  const open = s => s.employee === empId && ['pending', 'waiting'].includes(s.state);
  for (const a of db.find('approval', a => ['pending', 'needs_info'].includes(a.state) && a.steps.some(open)))
    pingApprovers(db.update('approval', a.id, { steps: a.steps.map(s => (open(s) ? { ...resolveApprover(`employee:${empId}`, a.requester, db.get(a.model, a.record)), state: s.state } : s)) }));
}
const isMine = (ctx, a) => (a.requester != null ? a.requester === ctx.emp : a.started_by != null && a.started_by === ctx.user.id); // a Super Admin without an employee record is known by their user
export const ownRequest = (ctx, a) => isMine(ctx, a) || concerns(ctx, db.get(a.model, a.record));
export function myStep(ctx, a) {
  if (a.state !== 'pending' || ownRequest(ctx, a)) return -1; // BR-15
  return a.steps.findIndex(s => s.state === 'pending' && ((s.employee && (s.employee === ctx.emp || delegatedTo(s.employee, ctx.emp))) || (s.role && ctx.roles.has(s.role))));
}
export function decide(ctx, id, decision, remarks = '') {
  const a = db.get('approval', id) || fail('Approval not found', 404);
  const flow = FLOW[`${a.model}@${db.get(a.model, a.record)?.state}`] || Object.values(FLOW).find(f => f.type === a.type);
  const sys = { ...SYSTEM, deciding: true };
  const steps = a.steps.map(s => ({ ...s })); // copies: a failed decision must leave the stored approval as it was
  const tell = (title) => notify(a.requester != null ? { employee: a.requester } : { user: a.started_by }, { title, body: a.summary.replace(/₹[\d,.]+/g, ''), link: `/r/${a.model}/${a.record}`, event: 'decision', channels: 'AM' });
  return db.tx(() => {
    if (decision === 'override') { // FR-14.8, BR-16
      if (!ctx.su) fail('Only a Super Admin can override an approval rule', 403);
      if (!['pending', 'needs_info'].includes(a.state)) fail(`This request is already ${a.state}`);
      if (ownRequest(ctx, a)) fail('You cannot approve your own request', 403);
      if (!remarks.trim()) fail('An override needs a reason');
      steps.forEach(s => { if (s.state !== 'approved') Object.assign(s, { state: 'approved', by: ctx.user.id, by_name: ctx.user.name, at: now(), remarks: `Override: ${remarks}` }); });
      db.update('approval', id, { steps, state: 'approved', decided: now(), override: remarks });
      db.audit(ctx.user, 'override', a.model, a.record, remarks);
      if (M[a.model].chatter) post(ctx, a.model, a.record, 'note', `Approval rule overridden by ${ctx.user.name}. Reason: ${remarks}`);
      tell(`${TYPE_LABEL[a.type]} request approved`);
      return setState(sys, a.model, a.record, flow.ok, `Override: ${remarks}`);
    }
    const i = myStep(ctx, a);
    if (i < 0) fail(ownRequest(ctx, a) ? 'You cannot approve your own request' : 'This request is not waiting for you', 403);
    if (decision !== 'approve' && !remarks.trim()) fail(decision === 'refuse' ? 'Remarks are required to refuse' : 'Say what information you need');
    const step = steps[i];
    const stamp = { by: ctx.user.id, by_name: ctx.user.name, at: now(), remarks, ...(step.employee && step.employee !== ctx.emp ? { delegated: true } : {}) };
    db.audit(ctx.user, decision, a.model, a.record, remarks);
    const say = t => M[a.model].chatter && post(ctx, a.model, a.record, 'note', t + (remarks ? `\n${remarks}` : ''));
    if (decision === 'info') {
      db.update('approval', id, { state: 'needs_info', asked: remarks, asked_by: ctx.user.name, snap: snapshot(a.model, db.get(a.model, a.record)) });
      say(`${ctx.user.name} asked for more information`); tell('More information needed on your request');
      return flow.info ? setState(sys, a.model, a.record, flow.info, remarks) : db.get(a.model, a.record);
    }
    if (decision === 'refuse') {
      Object.assign(step, stamp, { state: 'refused' });
      db.update('approval', id, { steps, state: 'refused', decided: now() });
      say(`Refused by ${ctx.user.name}`); tell(`${TYPE_LABEL[a.type]} request refused`);
      return setState(sys, a.model, a.record, flow.no, remarks);
    }
    Object.assign(step, stamp, { state: 'approved' });
    if (a.mode === 'any') steps.forEach(s => { if (s.state === 'pending') s.state = 'skipped'; });
    const next = steps.find(s => s.state === 'waiting');
    if (a.mode === 'sequential' && next) {
      next.state = 'pending';
      const upd = db.update('approval', id, { steps, level: steps.indexOf(next) });
      say(`Approved by ${ctx.user.name} (step ${i + 1} of ${a.steps.length})`); pingApprovers(upd);
      return flow.mid && M[a.model].states.includes(flow.mid) ? setState(sys, a.model, a.record, flow.mid) : db.get(a.model, a.record);
    }
    if (steps.some(s => s.state === 'pending')) { db.update('approval', id, { steps }); say(`Approved by ${ctx.user.name}`); return db.get(a.model, a.record); }
    db.update('approval', id, { steps, state: 'approved', decided: now() });
    say(`Approved by ${ctx.user.name}`); tell(`${TYPE_LABEL[a.type]} request approved`);
    return setState(sys, a.model, a.record, flow.ok);
  });
}
export function inbox(ctx, mine = false) {
  const rows = db.find('approval', a => (mine ? isMine(ctx, a) : myStep(ctx, a) >= 0));
  return rows.sort((a, b) => (a.sla_due > b.sla_due ? 1 : -1)).map(a => {
    const rec = db.get(a.model, a.record);
    return { ...a, type_label: TYPE_LABEL[a.type], requester_name: display('employee', a.requester) || db.get('user', a.started_by)?.name || '', department_name: display('department', a.department),
      level_text: `${Math.min(a.level + 1, a.steps.length)} of ${a.steps.length}`, info: (rec && hook(a.model, 'approvalInfo')?.(rec)) || {} };
  });
}
