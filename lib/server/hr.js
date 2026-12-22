// Core HR, lifecycle, attendance and time-off rules (FR-01, FR-02, FR-03, FR-18, FR-24).
import { M } from './models.js';
import * as db from './db.js';
import { now, today, addDays, diffDays, dow } from './db.js';
import { hooks, fail, SYSTEM, display, post, schedule, notify, setState, create, pathFor, canRead, userOfEmp, usersWithRole, reroute } from './engine.js';
import { dayWage, dayGross, correctedOn, lateOvertime, lateLeave, lateRevision } from './payroll.js';

export const rpc = {};
export const need = (ctx, ...roles) => { if (!ctx.su && !ctx.system && !roles.some(r => ctx.roles.has(r))) fail('You do not have permission for this action', 403); };
export const memo = (ctx, k, f) => ((ctx._m ||= {})[k] ??= f());
/** Effective-dated configuration (PRD 3.4): the value in force on a date, today unless told otherwise. */
export function S(key, dflt, on = today()) {
  const rows = db.find('setting', s => s.key === key && s.active !== false).sort((a, b) => ((a.effective || '') < (b.effective || '') ? 1 : -1));
  const hit = rows.find(s => (s.effective || '') <= on) || rows.findLast(s => (s.effective || '') <= today()); // a date before the first value uses that first value
  return hit ? hit.value : dflt;
}
export const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hm = m => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
export const dmy = s => (s ? db.toDate(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const dm = s => db.toDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const ACTIVE = ['probation', 'confirmed', 'notice'];
export const activeEmps = () => db.find('employee', e => e.active !== false && ACTIVE.includes(e.state));
const rid = () => crypto.randomUUID().replace(/-/g, '');

// ============================== employee ==============================
const MANDATORY = ['work_email', 'work_mobile', 'department', 'manager', 'location', 'joining', 'dob', 'personal_phone', 'emergency_contact', 'emergency_phone', 'pan', 'bank_account', 'ifsc'];
export function completeness(e) {
  const missing = MANDATORY.filter(k => e[k] == null || e[k] === '').map(k => M.employee.fields[k].label);
  return { pct: Math.round(((MANDATORY.length - missing.length) / MANDATORY.length) * 100), missing };
}
function dayPunches(ctx, date) {
  return memo(ctx, 'p' + date, () => {
    const m = new Map();
    const next = addDays(date, 1); for (const p of db.all('punch')) if (p.employee && p.active !== false && [date, next].includes(p.at.slice(0, 10)) && workday(db.get('employee', p.employee), p.at) === date) (m.get(p.employee) || m.set(p.employee, []).get(p.employee)).push(p);
    for (const a of m.values()) a.sort((x, y) => (x.at < y.at ? -1 : 1));
    return m;
  });
}
const leavesOn = (ctx, date) => memo(ctx, 'l' + date, () => new Map(db.find('leave', l => l.state === 'approved' && l.from <= date && l.to >= date).map(l => [l.employee, l])));
/** FR-24.3: present (open entry) · away (exited) · out · leave. */
export function presence(ctx, empId) {
  const e = db.get('employee', empId), d = workday(e, now()); const lv = leavesOn(ctx, d).get(empId);
  if (lv && lv.unit === 'full') return { status: 'leave', text: 'On leave' };
  const day = pairDay(dayPunches(ctx, d).get(empId) || [], d, now(), e);
  if (day.open) return { status: 'present', text: `Present since ${day.open}` };
  if (day.intervals.length) return { status: 'away', text: `Away since ${day.intervals.at(-1).out}` };
  return { status: 'out', text: 'Not in' };
}
const actState = (ctx, model, id) => {
  const idx = memo(ctx, 'act' + model, () => { const m = new Map(); for (const a of db.all('activity')) if (!a.done && a.model === model) { const cur = m.get(a.record); if (!cur || a.due < cur) m.set(a.record, a.due); } return m; });
  const due = idx.get(id); return !due ? 'none' : due < today() ? 'overdue' : due === today() ? 'today' : 'planned';
};
/** FR-01.5: on every path that can set these fields, not only on creation. */
export function refuseDuplicate(rec) {
    const dup = db.one('employee', e => e.id !== rec.id && ((rec.pan && e.pan === rec.pan) || (rec.aadhaar_ref && e.aadhaar_ref === rec.aadhaar_ref) ||
      (e.name?.toLowerCase() === rec.name?.toLowerCase() && rec.dob && e.dob === rec.dob && rec.personal_phone && e.personal_phone === rec.personal_phone)));
    if (dup) fail(`Possible duplicate of ${dup.name} (${dup.employee_code}). Open that record or archive it before creating a new one.`);
}
const colleagueGroup = entity => db.find('employee', e => e.entity === entity && e.pay_group && e.active !== false).at(-1)?.pay_group;
/** The employee side of "notice withdrawn": back to the earlier state, no last working day, no open exit tasks. */
export function endNotice(e, sep) {
  const exits = new Set(db.find('plan', p => p.kind === 'offboarding').map(p => p.name));
  for (const a of db.find('activity', a => a.model === 'employee' && a.record === e.id && !a.done && exits.has(a.plan))) db.update('activity', a.id, { done: true, done_at: now(), feedback: 'Notice withdrawn' });
  return { state: sep?.prev_state || 'confirmed', lwd: null, departure_reason: null };
}
hooks.employee = {
  beforeSave(rec, old, ctx) {
    if (!old || ['pan', 'aadhaar_ref', 'name', 'dob', 'personal_phone'].some(k => rec[k] !== old[k])) refuseDuplicate(rec);
    if (old) {
      if (!ctx.system && old.state !== 'pre_joining' && ['ctc', 'structure'].some(k => old[k] && (rec[k] ?? null) !== old[k])) fail('Change pay through "Transfer / promote", so it has an effective date and an approval');
      return;
    }
    const ent = db.get('entity', rec.entity) || db.all('entity')[0];
    const patch = { entity: ent?.id, tax_regime: rec.tax_regime || 'new', pay_group: rec.pay_group || colleagueGroup(ent?.id), notice_days: rec.notice_days ?? S('notice.days', 30) };
    if (ent && !rec.employee_code) { // FR-01.7: per-entity pattern, numbers never reused
      patch.employee_code = `${ent.id_pattern || 'GT-EMP-'}${String(ent.next_no || 1).padStart(5, '0')}`;
      db.update('entity', ent.id, { next_no: (ent.next_no || 1) + 1 });
    }
    return patch;
  },
  guard: {
    join: (rec, ctx, a) => { const j = a.joining || rec.joining || today(); return { joining: j, pay_group: rec.pay_group || colleagueGroup(rec.entity), probation_end: rec.probation_end || addDays(j, S('probation.days', 180)), employee_type: rec.employee_type || 'probation' }; },
    confirm(rec, ctx, a) { // FR-02.5
      if (rec.probation_end && rec.probation_end > today() && !String(a.reason || '').trim()) fail(`Probation ends on ${dmy(rec.probation_end)}. Give a reason to confirm early.`);
      return { confirmation: today(), employee_type: rec.employee_type === 'probation' ? 'permanent' : rec.employee_type };
    },
    separate(rec) { if (!db.one('separation', s => s.employee === rec.id && s.active !== false && !['submitted', 'withdrawn'].includes(s.state) && s.lwd && s.lwd <= today())) fail('Start a departure first. The employee is separated after the last working day.'); },
    withdraw_notice(rec, ctx, a) {
      const sep = db.find('separation', s => s.employee === rec.id && s.active !== false && !['withdrawn', 'ff_paid'].includes(s.state)).at(-1);
      if (sep?.state.startsWith('ff_')) fail('The final settlement is already computed. Send it back to clearance first.');
      if (sep) setState({ ...ctx, fromEmployee: true }, 'separation', sep.id, 'withdrawn', a.reason);
      return endNotice(rec, sep);
    },
    rehire: (rec, ctx, a) => (rec.rehire_eligible === false ? fail('This person is marked as not eligible for rehire. HR can change that on the record first.') : { joining: a.joining || today(), lwd: null, departure_reason: null, confirmation: null, probation_end: addDays(a.joining || today(), S('probation.days', 180)), active: true }), // FR-02.8: history kept, same ID
  },
  onState(rec, old, ctx) {
    const u = userOfEmp(rec.id) || db.one('user', x => x.employee === rec.id);
    if (rec.state === 'separated') {
      const sep = db.find('separation', s => s.employee === rec.id && s.state !== 'withdrawn').at(-1);
      if (u && sep?.archive_user !== false) db.update('user', u.id, { active: false }); // FR-13.5 access revoked, unless HR chose to keep it
      reroute(rec.id);
    }
    if (rec.state === 'confirmed' && old === 'probation') { const t = db.one('template', x => x.kind === 'confirmation' && x.state === 'published' && x.active !== false); if (t) issueLetter(ctx, rec, t); }
    if (rec.state === 'probation' && old === 'separated' && u) db.update('user', u.id, { active: true });
    if (rec.state === 'probation' && old === 'pre_joining') { const c = db.one('onboarding', o => o.employee === rec.id); if (c) { db.update('onboarding', c.id, { stage: 'joined' }); if (c.candidate) db.update('candidate', c.candidate, { stage: 'joined' }); } }
  },
  compute(rec, ctx, full) {
    const x = { _presence: presence(ctx, rec.id), _activity: actState(ctx, 'employee', rec.id) };
    if (!full) return x;
    if (ctx.roles.has('ho') || ctx.roles.has('hh') || ctx.su || rec.id === ctx.emp) x._complete = completeness(rec);
    x._upcoming = db.find('change', c => c.employee === rec.id && c.state === 'scheduled').map(c => ({ id: c.id, summary: c.summary, effective: c.effective }));
    const acts = db.find('activity', a => a.model === 'employee' && a.record === rec.id && a.plan);
    const plans = {}; for (const a of acts) { const p = (plans[a.plan] ||= { name: a.plan, done: 0, total: 0 }); p.total++; if (a.done) p.done++; }
    x._plans = Object.values(plans);
    x._reports = db.find('employee', e => e.manager === rec.id && e.active !== false && e.state !== 'separated').map(e => ({ id: e.id, name: e.name, job_title: e.job_title }));
    return x;
  },
};
// Smart buttons (PRD 7.5): related counts, hidden when the viewer has no access.
rpc.employeeSummary = (ctx, { id }) => {
  const e = db.get('employee', id); if (!e || !canRead(ctx, 'employee', e)) fail('Not found', 404);
  const own = e.id === ctx.emp, hr = ctx.su || ctx.roles.has('ho') || ctx.roles.has('hh'), pay = ctx.su || ctx.roles.has('pf') || ctx.roles.has('hh'), mgr = ctx.team.has(e.id);
  const month = today().slice(0, 7); const out = [];
  if (own || hr || mgr) {
    let m = 0; for (let d = month + '-01'; d <= today(); d = addDays(d, 1)) m += pairDay(dayPunches(ctx, d).get(e.id) || [], d, now(), e).minutes;
    out.push({ key: 'attendance', icon: 'clock', value: `${(m / 60).toFixed(1)} h`, label: 'Attendance', link: `/a/attendance/day?employee=${e.id}` });
    const bal = balances(e.id).filter(b => b.entitlement > 0).slice(0, 1)[0];
    out.push({ key: 'leave', icon: 'plane', value: bal ? `${bal.remaining} / ${bal.entitlement}` : '0', label: 'Time Off', model: 'leave', domain: [['employee', '=', e.id]] });
  }
  if (own || pay) out.push({ key: 'payslips', icon: 'rupee', value: db.find('payslip', p => p.employee === e.id && (p.published || pay)).length, label: 'Payslips', model: 'payslip', domain: [['employee', '=', e.id]] });
  if (own || hr) {
    const docs = db.find('document', d => d.employee === e.id && d.active !== false); const req = S('documents.mandatory', ['identity', 'address', 'education']);
    const have = req.filter(c => docs.some(d => d.category === c && d.status === 'verified')).length;
    out.push({ key: 'documents', icon: 'file', value: `${have} / ${req.length}`, label: 'Documents', warn: have < req.length, model: 'document', domain: [['employee', '=', e.id]] });
    out.push({ key: 'assets', icon: 'box', value: db.find('asset', a => a.employee === e.id && a.state === 'issued').length, label: 'Assets', model: 'asset', domain: [['employee', '=', e.id]] });
  }
  if (own || hr || mgr) {
    const ap = db.find('appraisal', a => a.employee === e.id).at(-1);
    out.push({ key: 'appraisal', icon: 'star', value: ap ? (ap.state === 'done' ? ap.final_rating ?? 'Done' : 'Due') : '-', label: 'Appraisal', model: 'appraisal', domain: [['employee', '=', e.id]], warn: ap && ap.state !== 'done' });
  }
  if (own || pay || mgr) out.push({ key: 'expenses', icon: 'flag', value: db.find('expense', x => x.employee === e.id && ['draft', 'submitted'].includes(x.state)).length, label: 'Expenses', model: 'expense', domain: [['employee', '=', e.id]] });
  return out;
};
rpc.reveal = (ctx, { model, id, field }) => { // FR-01.8 / BR-17: every reveal is logged
  const rec = db.get(model, id); const f = M[model]?.fields[field];
  if (!rec || !f?.mask || !canRead(ctx, model, rec)) fail('Not found', 404);
  const g = { bank: ['hh', 'ho', 'pf'] }[f.group] || ['hh', 'ho'];
  if (!ctx.su && !g.some(r => ctx.roles.has(r)) && rec.id !== ctx.emp) fail('You are not allowed to see this value', 403);
  db.audit(ctx.user, 'reveal', model, rec.id, f.label);
  return { value: rec[field] };
};
rpc.extendProbation = (ctx, { id, date, reason }) => { // FR-02.7
  need(ctx, 'ho', 'hh'); const e = db.get('employee', id); if (e && e.id === ctx.emp) fail('You cannot extend your own probation', 403);
  if (e?.state !== 'probation') fail('Employee is not on probation');
  if (!date || date <= today() || !String(reason || '').trim()) fail('Give a future end date and a reason');
  db.update('employee', id, { probation_end: date }); db.audit(ctx.user, 'extend_probation', 'employee', id, reason);
  post(ctx, 'employee', id, 'track', `Probation extended to ${dmy(date)}\nReason: ${reason}`);
  return { ok: true };
};
// FR-01.6: transfers / promotions / salary changes are scheduled and applied on their date.
const CHANGE_FIELDS = ['department', 'manager', 'job', 'job_title', 'grade', 'location', 'shift', 'ctc', 'structure', 'cost_centre'];
function applyChange(c) {
  const e = db.get('employee', c.employee); if (!e) return;
  const lines = Object.entries(c.values).map(([k, v]) => { const f = M.employee.fields[k]; return `${f.label}: ${f.group === 'pay' ? 'changed' : `${f.type === 'm2o' ? display(f.rel, e[k]) || 'empty' : e[k] ?? 'empty'} → ${f.type === 'm2o' ? display(f.rel, v) : v}`}`; });
  const done = db.update('change', c.id, { state: 'applied', old: { ctc: e.ctc ?? null, structure: e.structure ?? null } }); db.update('employee', e.id, c.values); lateRevision(done);
  post(SYSTEM, 'employee', e.id, 'track', `${lines.join('\n')}\nEffective from: ${dmy(c.effective)}${c.reason ? `\nReason: ${c.reason}` : ''}`);
  db.audit(SYSTEM.user, 'apply_change', 'employee', e.id, Object.keys(c.values).join(', '));
}
/** Sent for approval; the maker never approves it (H-10). It applies on its date once approved. */
rpc.transfer = (ctx, { employee, values, effective, reason }) => {
  need(ctx, 'ho', 'hh'); if (!db.get('employee', employee)) fail('Employee not found', 404);
  return create(ctx, 'change', { employee: Number(employee), values, effective: effective || today(), reason });
};
hooks.change = {
  beforeSave(rec, old, ctx) {
    const e = db.get('employee', rec.employee) || fail('Employee not found', 404); if (e.id === ctx.emp && !ctx.su) fail('You cannot change your own record', 403);
    const values = {}; for (const k of CHANGE_FIELDS) { const v = rec.values?.[k]; if (v != null && v !== '' && v != e[k]) values[k] = M.employee.fields[k].type === 'char' ? v : Number(v); }
    if (!Object.keys(values).length) fail('Nothing to change'); if (Object.values(values).some(v => Number.isNaN(v)) || values.ctc <= 0) fail('Enter a valid amount');
    if (('ctc' in values || 'structure' in values) && !ctx.system && !ctx.su && !ctx.roles.has('hh')) fail('Only HR can schedule a salary change', 403);
    if (values.manager === e.id) fail('An employee cannot be their own manager');
    const c = { ...rec, values }; laterPay(c); return { values, summary: Object.keys(values).map(k => M.employee.fields[k].label).join(', ') };
  },
  onState(rec) {
    if (rec.state !== 'scheduled') return; laterPay(rec);
    if (rec.effective <= today()) applyChange(rec); else post(SYSTEM, 'employee', rec.employee, 'track', `Scheduled change (${rec.summary}) effective ${dmy(rec.effective)}`);
  },
  approvalInfo: c => { const e = db.get('employee', c.employee), show = (k, v) => { const f = M.employee.fields[k]; return v == null || v === '' ? 'empty' : f.type === 'm2o' ? display(f.rel, v) : f.type === 'money' ? inr(v) : v; };
    return { summary: `${e.name}: ${c.summary} from ${dmy(c.effective)}`, lines: [...Object.entries(c.values).map(([k, v]) => ({ label: M.employee.fields[k].label, before: show(k, e[k]), after: show(k, v) })), ...(c.reason ? [{ label: 'Reason', after: c.reason }] : [])] }; },
};
/** Pay history only grows forward: a change dated before an existing one would rewrite months already worked out. */
function laterPay(c) {
  const pay = x => 'ctc' in x.values || 'structure' in x.values; if (!pay(c)) return;
  const x = db.one('change', x => x.id !== c.id && x.employee === c.employee && ['scheduled', 'applied'].includes(x.state) && pay(x) && x.effective >= c.effective);
  if (x) fail(`A pay change from ${dmy(x.effective)} is already recorded. Choose a later date.`);
}
const PROFILE_FIELDS = ['private_address', 'personal_email', 'personal_phone', 'emergency_contact', 'emergency_phone', 'marital', 'bank_name', 'bank_account', 'ifsc', 'work_mobile'];
const pickProfile = values => Object.fromEntries(Object.entries(values || {}).filter(([k, v]) => PROFILE_FIELDS.includes(k) && v !== '' && v != null));
hooks.profile_change = { // FR-07.5 / FR-07.7
  beforeSave(rec) { // on every save: an edit must not smuggle in other fields
    const e = db.get('employee', rec.employee); const values = pickProfile(rec.values);
    if (!Object.keys(values).length) fail('Change at least one field'); refuseDuplicate({ ...e, ...values });
    return { values, old: Object.fromEntries(Object.keys(values).map(k => [k, M.employee.fields[k].mask && e[k] ? '•••• ' + String(e[k]).slice(-4) : e[k] ?? null])), summary: Object.keys(values).map(k => M.employee.fields[k].label).join(', ') };
  },
  onState(rec) { if (rec.state === 'approved') { db.update('employee', rec.employee, pickProfile(rec.values)); post(SYSTEM, 'employee', rec.employee, 'track', `Profile updated on request: ${rec.summary}`); } },
  approvalInfo: rec => ({ summary: `${rec.summary}`, lines: Object.keys(rec.values).map(k => ({ label: M.employee.fields[k].label, before: rec.old?.[k] ?? 'empty', after: M.employee.fields[k].mask ? '•••• ' + String(rec.values[k]).slice(-4) : rec.values[k] })) }),
};
// FR-02.6 activity plans
rpc.launchPlan = (ctx, { employee, plan }) => {
  need(ctx, 'ho', 'hh'); const p = db.get('plan', plan) || fail('Plan not found', 404); const e = db.get('employee', employee) || fail('Employee not found', 404);
  return launchPlan(ctx, e, p);
};
export function launchPlan(ctx, e, p) {
  const base = p.kind === 'offboarding' ? e.lwd || today() : p.kind === 'onboarding' ? e.joining || today() : today();
  const who = role => (role === 'manager' ? userOfEmp(e.manager)?.id : role === 'employee' ? userOfEmp(e.id)?.id : usersWithRole(role)[0]?.id) || ctx.user.id || usersWithRole('ho')[0]?.id;
  for (const t of p.tasks || []) schedule({ ...ctx, user: { ...ctx.user, id: ctx.user.id ?? who('ho') } }, { model: 'employee', record: e.id, type: t.type || 'todo', summary: t.summary, assignee: who(t.role), due: addDays(base, t.offset_days || 0), plan: p.name });
  post(ctx, 'employee', e.id, 'track', `Plan launched: ${p.name} (${(p.tasks || []).length} tasks)`);
  return { ok: true };
}
// FR-12.4 letters from approved templates
export function merge(body, e, extra = {}) {
  const v = { name: e.name, employee_id: e.employee_code, job_title: e.job_title, department: display('department', e.department), manager: display('employee', e.manager), location: display('location', e.location),
    joining: dmy(e.joining), confirmation: dmy(e.confirmation), last_working_day: dmy(e.lwd), ctc: e.ctc ? inr(e.ctc) : '', today: dmy(today()), entity: display('entity', e.entity) || 'G-TEC Education', grade: e.grade || '', ...extra };
  return String(body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => v[k] ?? m);
}
rpc.letterPreview = (ctx, { employee, template }) => { need(ctx, 'ho', 'hh', 'rc'); const e = db.get('employee', employee), t = db.get('template', template); if (!e || !t) fail('Not found', 404); return { body: merge(t.body, e) + (t.locked_clauses ? '\n\n' + t.locked_clauses : '') }; };
rpc.letter = (ctx, { employee, template }) => {
  need(ctx, 'ho', 'hh'); const e = db.get('employee', employee), t = db.get('template', template);
  if (!e || !t) fail('Not found', 404);
  if (t.state !== 'published') fail('Only a published template can be used'); // BR-08
  return issueLetter(ctx, e, t);
};
export function issueLetter(ctx, e, t) {
  const n = db.find('letter', l => l.kind === t.kind).length + 1;
  const l = db.insert('letter', { number: `GT/${t.kind.slice(0, 3).toUpperCase()}/${today().slice(0, 4)}/${String(n).padStart(4, '0')}`, employee: e.id, template: t.id, kind: t.kind, body: merge(t.body, e) + (t.locked_clauses ? '\n\n' + t.locked_clauses : ''), issued: today(), issued_by: ctx.user.id, active: true, created_at: now() });
  post(ctx, 'employee', e.id, 'track', `Letter issued: ${t.name} (${l.number})`); db.audit(ctx.user, 'letter', 'employee', e.id, l.number);
  notify({ employee: e.id }, { title: 'A new letter is available', body: t.name, link: `/r/letter/${l.id}`, event: 'letter', channels: 'AE' });
  return l;
}
rpc.orgChart = ctx => activeEmps().concat(db.find('employee', e => e.state === 'pre_joining' && e.active !== false)).map(e => ({ id: e.id, name: e.name, job_title: e.job_title, manager: e.manager, department: display('department', e.department), presence: presence(ctx, e.id).status }));
rpc.departments = ctx => {
  const emps = activeEmps(); const d0 = today(); const pend = db.find('approval', a => a.state === 'pending');
  return db.find('department', d => d.active !== false).map(d => {
    const mine = emps.filter(e => e.department === d.id);
    return { id: d.id, name: d.name, parent: d.parent, manager: display('employee', d.manager), headcount: mine.length,
      open: db.find('job', j => j.department === d.id && j.recruiting && j.active !== false).reduce((s, j) => s + Math.max(0, (j.budgeted || 0) - emps.filter(e => e.job === j.id).length), 0),
      absent: mine.filter(e => ['out', 'leave'].includes(presence(ctx, e.id).status) && isWorking(e, d0)).length, pending: pend.filter(a => a.department === d.id).length };
  });
};
rpc.searchPanel = (ctx) => { // FR-24.2 live counts for the Employees search panel
  const emps = db.find('employee', e => e.active !== false && e.state !== 'separated' && e.state !== 'withdrawn');
  const count = (k, id) => emps.filter(e => e[k] === id).length;
  return { total: emps.length, departments: db.find('department', d => d.active !== false).map(d => ({ id: d.id, name: d.name, parent: d.parent, count: count('department', d.id) })), locations: db.find('location', l => l.active !== false).map(l => ({ id: l.id, name: l.name, count: count('location', l.id) })) };
};

// ============================== attendance (FR-03, FR-18) ==============================
/** The working day a moment belongs to. A night shift's morning punches belong to the day it started: the cut is half way between its end and its start. */
export function workday(emp, at) {
  const sh = emp?.shift && db.get('shift', emp.shift); const d = at.slice(0, 10); if (!sh?.start || !sh?.end || sh.end >= sh.start) return d;
  return mins(at.slice(11, 16)) < (mins(sh.end) + mins(sh.start)) / 2 ? addDays(d, -1) : d;
}
/** BR-04: on-premises time comes only from paired entry/exit events; nothing is inferred. */
export function pairDay(list, date, nowStr = now(), emp) {
  const intervals = [], exceptions = [], dangling = []; let open = null, last = null, minutes = 0;
  for (const p of list) {
    if (p.flag === 'duplicate' || (p.offline_at && workday(emp, p.offline_at) !== date)) continue; // an offline capture from another day is not presence on the day it arrived
    const t = p.at.slice(11, 16), m = mins(t) + (p.at.slice(0, 10) > date ? 1440 : 0); const point = p.point || (open ? 'out' : 'in');
    if (last && last.point === point && Math.abs(m - last.m) <= 2) continue; // duplicate punch
    if (point === 'in') { if (open) { exceptions.push(`Missing exit after ${open.t}`); dangling.push(open.t); } open = { t, m }; }
    else if (open) { intervals.push({ in: open.t, out: t }); minutes += m - open.m; open = null; }
    else exceptions.push(`Missing entry before ${t}`);
    last = { point, m };
  }
  const isToday = date === workday(emp, nowStr);
  if (open && !isToday) { exceptions.push(`Missing exit after ${open.t}`); dangling.push(open.t); }
  return { intervals, open: open && isToday ? open.t : null, dangling, exceptions, minutes };
}
const offDays = emp => new Set((db.get('shift', emp.shift)?.weekly_off?.length ? db.get('shift', emp.shift).weekly_off : ['sun']).map(d => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(String(d).toLowerCase().slice(0, 3))));
export const holidaysFor = emp => db.find('holiday', h => h.active !== false && !h.optional && (!h.location || h.location === emp.location));
export const isWorking = (emp, date) => !offDays(emp).has(dow(date)) && !holidaysFor(emp).some(h => h.date === date);
export const deviceOnline = d => !!d.last_sync && (db.nowDate() - new Date(d.last_sync)) / 6e4 <= S('device.offline_minutes', 30);
export const periodLocked = (kind, period) => !!db.one('period_lock', l => l.kind === kind && l.period === period && l.active !== false);

function dayRow(ctx, e, date) {
  const day = pairDay(dayPunches(ctx, date).get(e.id) || [], date, now(), e);
  const lv = leavesOn(ctx, date).get(e.id);
  const fd = db.find('regularization', r => r.employee === e.id && r.date === date && r.kind === 'field_duty' && r.state === 'approved');
  const row = { id: e.id, name: e.name, intervals: day.intervals, open: day.open, dangling: day.dangling, minutes: day.minutes, field: fd.map(r => ({ in: r.in_time, out: r.out_time })), leave: lv ? display('leave_type', lv.type) : null, exceptions: [...day.exceptions] };
  const exitOffline = db.find('device', d => d.location === e.location && d.point !== 'entry' && d.active !== false).some(d => !deviceOnline(d));
  if (day.exceptions.length && exitOffline && day.exceptions.every(x => x.startsWith('Missing exit'))) { row.exceptions = []; row.note = 'Exit pending sync (device offline)'; row.tone = 'warn'; } // not "missing" while the reader is offline
  else if (row.exceptions.length) { row.note = row.exceptions[0] + '?'; row.tone = 'danger'; }
  else if (fd.length) { row.note = `Field visit approved ${fd[0].in_time}-${fd[0].out_time}`; row.tone = 'info'; }
  else if (lv) row.total = 'On leave';
  else if (!day.intervals.length && !day.open && isWorking(e, date) && !['field', 'remote'].includes(e.work_arrangement) && (date < today() || now().slice(11, 16) > addMin(db.get('shift', e.shift)?.start || '09:30', 60))) { row.exceptions = ['No punches, not on leave']; row.note = 'No punches, not on leave'; row.tone = 'danger'; }
  for (const p of dayPunches(ctx, date).get(e.id) || []) if (p.flag === 'review') { const m = `Offline check-in from ${dm(p.offline_at)} ${p.offline_at.slice(11, 16)}, received ${p.at.slice(11, 16)}`; row.exceptions.push(m); row.note ||= m; row.tone ||= 'warn'; }
  row.total ||= day.open ? 'Inside now' : hm(day.minutes);
  return row;
}
const addMin = (t, m) => { const x = mins(t) + m; return `${db.pad(Math.floor(x / 60))}:${db.pad(x % 60)}`; };
const visibleEmps = ctx => activeEmps().filter(e => canSee(ctx, e));
const canSee = (ctx, e) => ctx.su || ['hh', 'ho', 'pf'].some(r => ctx.roles.has(r)) || e.id === ctx.emp || ctx.team.has(e.id);
rpc.dayView = (ctx, { date = today(), location, department, employee } = {}) => {
  const emps = visibleEmps(ctx).filter(e => (!location || e.location === Number(location)) && (!department || e.department === Number(department)) && (!employee || e.id === Number(employee)));
  const rows = emps.map(e => dayRow(ctx, e, date)).sort((a, b) => a.name.localeCompare(b.name));
  const devs = db.find('device', d => d.active !== false && (!location || d.location === Number(location)));
  return { date, now: now().slice(11, 16), isToday: date === today(), rows,
    kpis: { expected: emps.filter(e => isWorking(e, date) && !leavesOn(ctx, date).has(e.id)).length, inside: rows.filter(r => r.open).length, exited: rows.filter(r => !r.open && r.intervals.length).length, leave: rows.filter(r => r.leave).length, exceptions: rows.filter(r => r.exceptions.length).length, online: devs.filter(deviceOnline).length, devices: devs.length } };
};
rpc.employeeDay = (ctx, { employee, date }) => {
  const e = db.get('employee', employee); if (!e || !canSee(ctx, e)) fail('Not found', 404);
  const list = dayPunches(ctx, date).get(e.id) || [];
  return { name: e.name, date, row: dayRow(ctx, e, date), punches: list.map(p => ({ id: p.id, time: p.at.slice(11, 16), point: p.point, source: p.source, device: display('device', p.device), flag: p.flag, offline_at: p.offline_at })), locked: periodLocked('attendance', date.slice(0, 7)) };
};
rpc.exceptions = (ctx, { from = addDays(today(), -14), to = today() } = {}) => {
  const out = [];
  for (let d = to; d >= from; d = addDays(d, -1)) for (const e of visibleEmps(ctx)) { if (e.joining && e.joining > d) continue; const r = dayRow(ctx, e, d); if (r.exceptions.length) out.push({ employee: e.id, name: e.name, date: d, issue: r.exceptions.join('; '), pending: !!db.one('regularization', x => x.employee === e.id && x.date === d && ['submitted', 'needs_info'].includes(x.state)) }); }
  return out;
};
function toggle(ctx, e, source, extra = {}) {
  const at = extra.flag === 'review' && extra.offline_at < now() ? extra.offline_at : now(); const date = workday(e, at); // an old offline capture is an in or an out of its own day
  const list = db.find('punch', p => p.employee === e.id && p.active !== false).map(p => ({ ...p, at: p.offline_at || p.at, offline_at: null })).filter(p => p.at <= at && workday(e, p.at) === date).sort((a, b) => (a.at < b.at ? -1 : 1));
  const day = pairDay(list, date, at, e); const point = day.open ? 'out' : 'in';
  const p = db.insert('punch', { employee: e.id, at: now(), point, source, flag: 'ok', active: true, ...extra });
  return { point, time: p.at.slice(11, 16), name: e.name, photo: e.photo, since: day.open };
}
const distM = (a, b, c, d) => { const R = 6371e3, r = x => (x * Math.PI) / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
rpc.myDay = ctx => {
  const e = db.get('employee', ctx.emp); if (!e) return null;
  const wd = workday(e, now()), day = pairDay(dayPunches(ctx, wd).get(e.id) || [], wd, now(), e); const sh = db.get('shift', e.shift); const loc = db.get('location', e.location);
  return { date: today(), time: now().slice(11, 16), shift: sh ? `${sh.name} ${sh.start}-${sh.end}` : '', open: day.open, minutes: day.minutes, location: loc?.name, geofence: !!(loc?.lat && loc?.geofence_m) && e.work_arrangement !== 'field' && S('attendance.geofence_required', false) };
};
rpc.punch = (ctx, { lat, lng, at } = {}) => { // FR-03.1 mobile / web check-in; `at` is the browser's time of an offline capture (NFR-13): kept as a claim, never trusted
  const e = db.get('employee', ctx.emp) || fail('No employee record is linked to your account');
  const loc = db.get('location', e.location);
  if (loc?.lat && loc?.geofence_m && e.work_arrangement !== 'field' && S('attendance.geofence_required', false)) {
    if (lat == null) fail('Location is needed to check in here. Allow location access and try again.');
    const d = distM(lat, lng, loc.lat, loc.lng);
    if (d > loc.geofence_m) fail(`You are ${Math.round(d)} m from ${loc.name}. Check-in works within ${loc.geofence_m} m.`);
  }
  const extra = db.find('consent', c => c.employee === e.id && c.purpose === 'gps_checkin').at(-1)?.given ? { lat, lng } : {}; // without consent the position is checked above but not kept
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(at || '')) { extra.offline_at = at; if (!(Math.abs(db.nowDate() - new Date(at)) <= 5 * 6e4)) extra.flag = 'review'; }
  return toggle(ctx, e, 'mobile', extra);
};
rpc.kioskPunch = (ctx, { code }) => { // FR-03.16
  need(ctx, 'rs', 'sa', 'ho', 'hh');
  const e = code && activeEmps().find(x => x.kiosk_pin === String(code) || x.badge_id === String(code));
  if (!e) fail('PIN or badge not recognised');
  const dev = db.one('device', d => d.location === (ctx.user.location || e.location));
  return toggle(ctx, e, 'kiosk', { device: dev?.id });
};
/** FR-18.1/.2: devices push {user_id, at, point}; templates never leave the device (BR-18). */
export function devicePush(key, events) {
  const dev = key && db.one('device', d => d.key === key && d.active !== false); if (!dev) fail('Unknown device key', 401);
  return savePunches(dev, events);
}
/** eSSL / ZKTeco ADMS ("iclock") push: the terminal is known only by its serial number, so it must be registered under Devices. */
export function deviceBySerial(sn) {
  const dev = sn && db.one('device', d => d.serial === String(sn) && d.active !== false); if (!dev) fail('Unknown device serial', 401);
  return dev;
}
const ATT_POINT = { 0: 'in', 3: 'in', 4: 'in', 1: 'out', 2: 'out', 5: 'out' }; // check-in, break-in, OT-in / check-out, break-out, OT-out
/** ATTLOG lines: PIN<TAB>YYYY-MM-DD HH:MM:SS<TAB>status<TAB>verify… in the terminal's local time. */
export const parseAttlog = text => String(text || '').split(/\r?\n/).map(l => l.split('\t')).filter(f => f[0]?.trim() && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(f[1]?.trim() || ''))
  .map(([pin, at, status]) => ({ user_id: pin.trim(), at: at.trim().replace(' ', 'T').padEnd(19, ':00'), point: ATT_POINT[status?.trim()] || null }));
/** The protocol has no password, so only the office's IP may push. Takes the last hop, which the proxy in front of the app wrote. */
export function iclockAllowed(forwardedFor) {
  const ips = (process.env.ICLOCK_ALLOWED_IPS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ips.length ? ips.includes((forwardedFor || '').split(',').at(-1).trim().replace(/^::ffff:/, '')) : process.env.NODE_ENV !== 'production';
}
export function iclockPush(sn, text) { const dev = deviceBySerial(sn); return savePunches(dev, parseAttlog(text)); }
export function iclockSeen(sn) { const dev = deviceBySerial(sn); db.update('device', dev.id, { last_sync: now() }); return dev; }
function savePunches(dev, events) {
  let saved = 0, dup = 0, unmapped = 0, rejected = 0; const limit = addDays(today(), 1) + now().slice(10); const key = (pin, at) => `${pin}|${at}`; // indexed: a first upload can be tens of thousands of lines
  const seen = new Set(db.find('punch', p => p.device === dev.id).map(p => key(p.device_user_id, p.at)));
  const byPin = new Map(db.all('employee').reverse().map(e => [e.device_user_id, e]));
  for (const ev of events || []) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(ev?.at) || Number.isNaN(Date.parse(ev.at)) || ev.at > limit || ev.user_id == null) { rejected++; continue; } // a terminal with a wrong clock
    const e = byPin.get(String(ev.user_id)); const k = key(ev.user_id, ev.at);
    if (seen.has(k)) { dup++; continue; }
    seen.add(k);
    if (!e) unmapped++;
    db.insert('punch', { employee: e?.id ?? null, at: ev.at, device: dev.id, device_user_id: String(ev.user_id), point: dev.point === 'entry' ? 'in' : dev.point === 'exit' ? 'out' : ev.point || null, source: 'biometric', flag: e ? 'ok' : 'unmapped', active: true });
    saved++;
  }
  db.update('device', dev.id, { last_sync: now() });
  return { saved, duplicates: dup, unmapped, ...(rejected ? { rejected } : {}) };
}
hooks.device = { compute: d => ({ _online: deviceOnline(d), _events: db.find('punch', p => p.device === d.id && p.at.slice(0, 10) === today()).length }) };
rpc.lockAttendance = (ctx, { period }) => { need(ctx, 'ho', 'hh', 'pf'); if (!/^\d{4}-\d{2}$/.test(period || '')) fail('Choose a period'); if (!periodLocked('attendance', period)) { db.insert('period_lock', { period, kind: 'attendance', by: ctx.user.id, at: now(), active: true }); db.audit(ctx.user, 'lock_attendance', 'period_lock', null, period); } return { ok: true }; };
hooks.regularization = {
  beforeSave(rec, old) { if (rec.date > today()) fail('A correction cannot be for a future date'); if (!rec.in_time && !rec.out_time) fail('Give the time you are claiming'); },
  onState(rec, old, ctx) {
    if (rec.state !== 'approved') return;
    if (periodLocked('attendance', rec.date.slice(0, 7))) { // FR-03.17 / BR-14: the locked period is left untouched
      const e = db.get('employee', rec.employee); // a missing punch takes nothing off the pay, so only a day that was unpaid leave is owed back
      const off = db.one('leave', l => l.employee === e.id && l.state === 'approved' && l.from <= rec.date && l.to >= rec.date && db.get('leave_type', l.type)?.paid === false);
      const owed = off && isWorking(e, rec.date) && !correctedOn(e.id, rec.date) ? (off.unit && off.unit !== 'full' ? off.days : 1) * dayGross(e, rec.date) : 0;
      db.insert('adjustment', { employee: e.id, period: today().slice(0, 7), kind: 'arrear', amount: Math.round(owed), note: `Attendance correction for ${dmy(rec.date)} approved after lock`, source: `regularization:${rec.id}`, active: true });
      return post(SYSTEM, 'regularization', rec.id, 'track', `${dmy(rec.date).slice(3)} attendance is locked. The correction flows to the next payroll as an arrear.`);
    }
    if (rec.kind === 'field_duty') return;
    for (const p of db.find('punch', p => p.employee === rec.employee && p.flag === 'review' && p.offline_at.slice(0, 10) === rec.date)) db.update('punch', p.id, { flag: 'duplicate' }); // the approved time replaces the offline claim
    const e = db.get('employee', rec.employee); const when = t => { const at = `${rec.date}T${t}:00`; return workday(e, at) < rec.date ? addDays(rec.date, 1) + at.slice(10) : at; }; // the morning end of a night shift
    if (rec.kind === 'wrong_punch') for (const [t, point] of [[rec.in_time, 'in'], [rec.out_time, 'out']]) { // the corrected time replaces the wrong punch
      const far = p => Math.abs(new Date(p.at) - new Date(when(t))); const wrong = t && (dayPunches({}, rec.date).get(e.id) || []).filter(p => p.point === point && p.flag === 'ok').sort((a, b) => far(a) - far(b))[0]; if (wrong) db.update('punch', wrong.id, { flag: 'duplicate' });
    }
    for (const [t, point] of [[rec.in_time, 'in'], [rec.out_time, 'out']]) if (t) db.insert('punch', { employee: rec.employee, at: when(t), point, source: 'correction', flag: 'ok', active: true });
  },
  approvalInfo: rec => ({ summary: `${rec.kind === 'field_duty' ? 'Field duty' : 'Missed punch'}, ${dm(rec.date)}${rec.out_time ? `, claimed ${rec.out_time}` : ''}`, lines: [{ label: 'Reason', after: rec.reason }, { label: 'Period locked', after: periodLocked('attendance', rec.date.slice(0, 7)) ? 'Yes, will flow as arrear' : 'No' }] }),
};
hooks.overtime = {
  beforeSave(rec, old) {
    if (!(rec.hours > 0) || rec.hours > 16) fail('Overtime hours must be between 0 and 16');
    if (db.one('overtime', o => o.id !== old?.id && o.employee === rec.employee && o.date === rec.date && ['to_approve', 'approved'].includes(o.state) && o.active !== false)) fail(`There is already an overtime claim for ${dmy(rec.date)}`);
  },
  onState(rec) { // FR-03.10 comp-off for work on a weekly off or holiday
    const e = db.get('employee', rec.employee);
    if (rec.state !== 'approved') return; if (isWorking(e, rec.date)) return lateOvertime(rec);
    if (!S('overtime.compoff_on_offday', true)) return;
    const t = db.one('leave_type', x => x.code === 'COMP'); if (!t) return;
    db.insert('leave_alloc', { employee: e.id, type: t.id, days: rec.hours >= 6 ? 1 : 0.5, year: +rec.date.slice(0, 4), kind: 'compoff', expires: addDays(rec.date, S('compoff.expiry_days', 90)), note: `Worked ${dm(rec.date)}`, active: true });
  },
  approvalInfo: rec => ({ summary: `${rec.hours} h on ${dm(rec.date)}${isWorking(db.get('employee', rec.employee), rec.date) ? '' : ' (off day, earns comp-off)'}`, lines: [{ label: 'Reason', after: rec.reason }] }),
};

// ============================== time off ==============================
/** BR-19: the dates counted, following the type's sandwich rule on the employee's location calendar. */
function countedDates(emp, type, from, to) {
  const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); const work = out.filter(d => isWorking(emp, d));
  return type.sandwich && work.length ? out.filter(d => d >= work[0] && d <= work.at(-1)) : work;
}
export function countDays(emp, type, from, to, unit, hours) {
  if (unit && unit !== 'full' && !isWorking(emp, from)) return 0;
  if (unit === 'first_half' || unit === 'second_half') return 0.5;
  if (unit === 'hours') return Math.round(((hours || 0) / 8) * 100) / 100;
  return countedDates(emp, type, from, to).length;
}
/** The leave's days that fall in one calendar year: leave over New Year uses both years' balances. */
function daysIn(l, year) {
  const y = String(year); if (l.from.slice(0, 4) === y && l.to.slice(0, 4) === y) return l.days || 0;
  return l.from.slice(0, 4) > y || l.to.slice(0, 4) < y ? 0 : countedDates(db.get('employee', l.employee), db.get('leave_type', l.type), l.from, l.to).filter(d => d.slice(0, 4) === y).length;
}
const round2 = n => Math.round(n * 100) / 100;
/** Credits that expire (comp-off) are used oldest expiry first by the leave taken while they were valid, whatever the calendar year. */
function creditsLeft(all, leaves, year, on) {
  const pool = all.filter(a => a.days > 0).map(a => ({ left: a.days, expires: a.expires || `${a.year || year}-12-31` })).sort((a, b) => (a.expires < b.expires ? -1 : 1));
  const use = (n, date) => { for (const c of pool) if (n > 0 && c.expires >= date) { const x = Math.min(n, c.left); c.left -= x; n -= x; } };
  for (const l of leaves.sort((a, b) => (a.from < b.from ? -1 : 1))) if (l.unit && l.unit !== 'full') use(l.days, l.from); else for (const d of countedDates(db.get('employee', l.employee), db.get('leave_type', l.type), l.from, l.to)) use(1, d);
  use(-all.filter(a => a.days < 0).reduce((s, a) => s + a.days, 0), '');
  const open = pool.filter(c => c.expires >= on); return { left: open.reduce((s, c) => s + c.left, 0), next: open.find(c => c.left > 0)?.expires };
}
export function balance(empId, typeId, year, skip, on = today()) {
  const every = db.find('leave_alloc', a => a.employee === empId && a.type === typeId && a.active !== false), alloc = every.filter(a => (a.year || year) === year); const credits = every.some(a => a.expires);
  const mine = db.find('leave', l => l.employee === empId && l.type === typeId && l.id !== skip && l.active !== false);
  const sum = states => mine.filter(l => states.includes(l.state)).reduce((s, l) => s + daysIn(l, year), 0); const taken = sum(['approved']);
  const pending = mine.filter(l => ['to_approve', 'second'].includes(l.state) && (credits || daysIn(l, year) > 0));
  const c = credits && creditsLeft(every, mine.filter(l => l.state === 'approved'), year, on);
  return { entitlement: alloc.filter(a => !['lapse', 'encash'].includes(a.kind) && a.days > 0).reduce((s, a) => s + a.days, 0), remaining: round2(c ? c.left : alloc.reduce((s, a) => s + a.days, 0) - taken),
    pending: credits ? pending.reduce((s, l) => s + (l.days || 0), 0) : sum(['to_approve', 'second']), pendingCount: pending.length, taken, credits, expires: c ? c.next : undefined };
}
export const balances = (empId, year = +today().slice(0, 4)) => db.find('leave_type', t => t.active !== false).map(t => ({ type: t.id, name: t.name, code: t.code, color: t.color, unlimited: !!t.allow_negative, accrual: t.accrual_per_month, ...balance(empId, t.id, year) }));
const HALVES = ['first_half', 'second_half'];
function leaveCheck(l, skip) {
  const emp = db.get('employee', l.employee), type = db.get('leave_type', l.type); const hard = [], soft = [];
  if (!emp || !type || !l.from || !l.to) return { days: 0, hard: ['Choose a type and dates'], soft };
  if (l.to < l.from) return { days: 0, hard: ['The end date is before the start date'], soft };
  const unit = l.unit || 'full'; const days = countDays(emp, type, l.from, l.to, unit, l.hours);
  if (unit !== 'full' && l.from !== l.to) hard.push('Half-day and hourly leave must be for a single date');
  if (unit !== 'full' && type.unit === 'day') hard.push(`${type.name} can only be taken as full days`);
  if (unit === 'hours' && type.unit !== 'hour') hard.push(`${type.name} cannot be taken by the hour`);
  if (unit === 'hours' && !(l.hours > 0 && l.hours <= 8)) hard.push('Hours must be more than 0 and at most 8');
  else if (!days) hard.push('These dates are weekly offs or holidays. No leave is needed.');
  let after = null;
  if (!type.allow_negative) for (let y = +l.from.slice(0, 4); y <= +l.to.slice(0, 4); y++) {
    const b = balance(emp.id, type.id, y, skip, l.to > today() ? l.to : today()); const avail = round2(b.remaining - b.pending), need = b.credits ? days : daysIn({ ...l, days }, y); after ??= round2(avail - need);
    if (need > avail) { hard.push(`Only ${Math.max(0, avail)} day${avail === 1 ? '' : 's'} available${l.from.slice(0, 4) === l.to.slice(0, 4) ? '' : ` in ${y}`}. Use LWP for the remaining day${need - avail === 1 ? '' : 's'} or change dates.`); break; }
  }
  if (emp.state === 'probation' && !type.probation_allowed) hard.push(`${type.name} is not available during probation`);
  if (emp.state === 'notice' && !type.notice_allowed) hard.push(`${type.name} is not available during the notice period`);
  if (type.gender && type.gender !== 'any' && emp.gender !== type.gender) hard.push(`${type.name} does not apply to this employee`);
  if (type.min_service_days && diffDays(emp.joining || today(), l.from) < type.min_service_days) hard.push(`${type.name} needs ${type.min_service_days} days of service`);
  if (type.max_consecutive && days > type.max_consecutive) hard.push(`${type.name} allows at most ${type.max_consecutive} days in a row`);
  if (db.one('leave', x => x.employee === emp.id && x.id !== skip && ['to_approve', 'second', 'approved'].includes(x.state) && x.from <= l.to && x.to >= l.from && !(HALVES.includes(unit) && HALVES.includes(x.unit) && x.unit !== unit))) hard.push('You already have time off on these dates');
  const notice = diffDays(today(), l.from);
  if (type.min_notice_days && notice < type.min_notice_days) soft.push(`${type.name} normally needs ${type.min_notice_days} days notice`);
  if (type.long_days && days > type.long_days && notice < (type.long_notice || 0)) soft.push(`${type.name} of more than ${type.long_days} days needs ${type.long_notice} days notice`);
  const needsDoc = !!type.doc_after_days && days > type.doc_after_days;
  if (needsDoc && !l.attachment) hard.push(`A supporting document is required for more than ${type.doc_after_days} days of ${type.name}`);
  const team = db.find('leave', x => x.employee !== emp.id && ['approved', 'to_approve', 'second'].includes(x.state) && x.from <= l.to && x.to >= l.from && db.get('employee', x.employee)?.department === emp.department);
  const size = activeEmps().filter(e => e.department === emp.department).length;
  return { days, hard, soft, needsDoc, after, approver: pathFor('leave', emp.id, { ...l, days }, 'leave')[0], sandwich: !!type.sandwich && days > 0 && unit === 'full', policy: type.name,
    team: [...new Set(team.map(x => display('employee', x.employee)))], teamSize: size };
}
rpc.leavePreview = (ctx, l) => { const emp = l.employee || ctx.emp; if (emp !== ctx.emp && !ctx.team.has(emp)) need(ctx, 'ho', 'hh'); return leaveCheck({ ...l, employee: emp, type: Number(l.type) }, l.id); }; // FR-03.12
hooks.leave = {
  beforeSave(rec) {
    const emp = db.get('employee', rec.employee), type = db.get('leave_type', rec.type);
    if (!emp || !type) fail('Choose a leave type');
    if (rec.to < rec.from) fail('The end date is before the start date');
    return { unit: rec.unit || 'full', days: countDays(emp, type, rec.from, rec.to, rec.unit || 'full', rec.hours) };
  },
  guard: {
    submit(rec) { const c = leaveCheck(rec, rec.id); if (c.hard.length) fail(c.hard[0]); },
    cancel(rec, ctx) { if (rec.state === 'approved' && rec.from <= today() && rec.employee === ctx.emp && !ctx.su && !ctx.roles.has('ho') && !ctx.roles.has('hh')) fail('This leave has already started. Ask HR to cancel it.'); },
  },
  onState(rec, old, ctx) {
    if (rec.state === 'approved') lateLeave(rec);
    if (rec.state !== 'cancelled') return; if (old === 'approved') lateLeave(rec, true);
    const msg = { title: 'Leave cancelled', body: `${display('employee', rec.employee)}, ${dm(rec.from)}`, link: `/r/leave/${rec.id}`, event: 'leave', channels: 'AM' };
    if (rec.employee !== ctx.emp) notify({ employee: rec.employee }, msg);
    const ap = old !== 'draft' && db.find('approval', a => a.model === 'leave' && a.record === rec.id).at(-1);
    for (const s of ap ? ap.steps.filter(s => s.by || s.state === 'pending') : []) if ((s.by || !s.employee) ? s.by !== ctx.user.id : s.employee !== ctx.emp) notify(s.by ? { user: s.by } : s.employee ? { employee: s.employee } : { role: s.role }, msg); // whoever decided, or was about to
  },
  approvalInfo(rec) {
    const c = leaveCheck(rec, rec.id); const t = display('leave_type', rec.type);
    const span = rec.from === rec.to ? dm(rec.from) : `${dm(rec.from).split(' ')[0]}-${dm(rec.to)}`;
    return { summary: `${t}, ${span} (${rec.days} day${rec.days === 1 ? '' : 's'})${rec.attachment ? ' + document' : ''}`, title: `${t}, ${display('employee', rec.employee)}`, subtitle: `${dmy(rec.from)}${rec.to !== rec.from ? ' to ' + dmy(rec.to) : ''}, ${rec.days} day${rec.days === 1 ? '' : 's'}`,
      lines: [{ label: 'Balance after approval', after: c.after == null ? 'Not tracked' : `${c.after} days` }, { label: 'Team on leave those days', after: `${c.team.length} of ${c.teamSize}${c.team.length ? ` (${c.team.join(', ')})` : ''}` }, ...(rec.reason ? [{ label: 'Reason', after: rec.reason }] : [])] };
  },
};
rpc.myTimeOff = (ctx, { employee } = {}) => {
  const id = employee && (ctx.team.has(Number(employee)) || ctx.su || ctx.roles.has('ho') || ctx.roles.has('hh')) ? Number(employee) : ctx.emp;
  const e = db.get('employee', id); if (!e) return { cards: [], leaves: [], holidays: [], team: [], types: [] };
  const wk = today(), wkEnd = addDays(wk, 7);
  return {
    employee: { id: e.id, name: e.name }, location: display('location', e.location),
    cards: balances(e.id).filter(b => b.entitlement > 0 || b.unlimited || b.taken > 0),
    leaves: db.find('leave', l => l.employee === e.id && l.state !== 'cancelled').map(l => ({ id: l.id, type: l.type, name: display('leave_type', l.type), from: l.from, to: l.to, state: l.state, days: l.days, unit: l.unit })),
    holidays: holidaysFor(e).map(h => ({ date: h.date, name: h.name })).concat(db.find('holiday', h => h.optional && h.active !== false).map(h => ({ date: h.date, name: h.name + ' (optional)' }))),
    team: db.find('leave', l => l.employee !== e.id && l.state === 'approved' && l.from <= wkEnd && l.to >= wk && db.get('employee', l.employee)?.department === e.department).map(l => ({ id: l.employee, name: display('employee', l.employee), from: l.from, to: l.to })),
    types: db.find('leave_type', t => t.active !== false).map(t => ({ id: t.id, name: t.name, unit: t.unit, color: t.color, hint: t.hint })),
  };
};
rpc.teamLeave = (ctx, { from = today(), days = 28 } = {}) => { // PRD 7.8 manager timeline
  const to = addDays(from, days - 1); const emps = visibleEmps(ctx).filter(e => e.id !== ctx.emp || ctx.roles.has('ho'));
  return { from, to, rows: emps.map(e => ({ id: e.id, name: e.name, leaves: db.find('leave', l => l.employee === e.id && ['approved', 'to_approve', 'second'].includes(l.state) && l.from <= to && l.to >= from).map(l => ({ id: l.id, from: l.from, to: l.to, state: l.state, name: display('leave_type', l.type), color: db.get('leave_type', l.type)?.color })) })).sort((a, b) => a.name.localeCompare(b.name)) };
};
rpc.bulkAllocate = (ctx, { type, days, year = +today().slice(0, 4), department, location, tag, note }) => { // FR-03.13
  need(ctx, 'ho', 'hh'); if (!db.get('leave_type', type) || !(days > 0)) fail('Choose a leave type and days');
  const emps = activeEmps().filter(e => (!department || e.department === Number(department)) && (!location || e.location === Number(location)) && (!tag || (e.tags || []).includes(tag)));
  if (emps.length && emps.every(e => e.id === ctx.emp)) fail('You cannot allocate leave only to yourself', 403);
  for (const e of emps) db.insert('leave_alloc', { employee: e.id, type: Number(type), days: Number(days), year: Number(year), kind: 'annual', note: note || 'Bulk allocation', active: true, created_by: ctx.user.id });
  db.audit(ctx.user, 'bulk_allocate', 'leave_alloc', null, `${emps.length} employees, ${days} days`);
  return { count: emps.length };
};
rpc.yearEnd = (ctx, { year = +today().slice(0, 4), commit }) => { // FR-03.14 preview, then commit as a reversible batch
  need(ctx, 'hh', 'ho'); const rows = [];
  for (const e of activeEmps()) for (const t of db.find('leave_type', t => t.active !== false && !t.allow_negative)) {
    const b = balance(e.id, t.id, year); if (b.credits || b.remaining <= 0) continue; // credits with an expiry date lapse on that date, not at year end
    const carry = Math.min(b.remaining, t.carry_forward_max || 0); const rest = b.remaining - carry;
    rows.push({ employee: e.id, name: e.name, type: t.id, type_name: t.name, remaining: b.remaining, carry, encash: t.encashable ? rest : 0, lapse: t.encashable ? 0 : rest });
  }
  if (!commit) return { year, rows };
  if (db.one('import_batch', b => b.model === 'year_end' && b.year === year && !b.rolled_back)) fail(`Year-end for ${year} has already been processed. Undo it first.`);
  const ids = [];
  for (const r of rows) {
    const e = db.get('employee', r.employee);
    if (r.carry) ids.push(['leave_alloc', db.insert('leave_alloc', { employee: r.employee, type: r.type, days: r.carry, year: year + 1, kind: 'carry', note: `Carried forward from ${year}`, active: true }).id]);
    const kind = r.encash ? 'encash' : 'lapse'; // one entry closes the whole old balance: what is carried now lives in the new year
    ids.push(['leave_alloc', db.insert('leave_alloc', { employee: r.employee, type: r.type, days: -r.remaining, year, kind, note: r.encash ? 'Year-end encashment' : 'Year-end lapse / carry out', active: true }).id]);
    const amount = Math.round(r.encash * dayWage(e, `${year}-12-31`));
    if (amount > 0) ids.push(['adjustment', db.insert('adjustment', { employee: r.employee, period: `${year + 1}-01`, kind: 'bonus', amount, note: `Leave encashment, ${r.encash} days of ${r.type_name}`, source: 'year_end', active: true }).id]);
  }
  db.insert('import_batch', { model: 'year_end', year, ids, count: ids.length, by: ctx.user.id, at: now(), rolled_back: false, active: true });
  db.audit(ctx.user, 'year_end', 'leave_alloc', null, `${year}: ${rows.length} balances`);
  return { year, rows, committed: true };
};
rpc.yearEndUndo = (ctx, { year }) => {
  need(ctx, 'hh'); const b = db.one('import_batch', x => x.model === 'year_end' && x.year === Number(year) && !x.rolled_back) || fail('Nothing to undo');
  if (b.ids.some(([m, id]) => m === 'adjustment' && (a => a?.run || a?.recovered || a?.separation)(db.get(m, id)))) fail('Payroll has already used this year-end. It can no longer be undone.');
  for (const [m, id] of b.ids) db.remove(m, id);
  db.update('import_batch', b.id, { rolled_back: true }); db.audit(ctx.user, 'year_end_undo', 'leave_alloc', null, String(year));
  return { ok: true };
};
/** Monthly accrual (FR-03.13), prorated for joiners. Idempotent per month. */
export function accrue() {
  const month = today().slice(0, 7), year = +month.slice(0, 4);
  for (const t of db.find('leave_type', t => t.active !== false && t.accrual_per_month > 0)) for (const e of activeEmps()) {
    const note = `Accrual ${month}`;
    if (db.one('leave_alloc', a => a.employee === e.id && a.type === t.id && a.note === note)) continue;
    const dim = new Date(year, +month.slice(5), 0).getDate();
    const share = e.joining && e.joining.slice(0, 7) === month ? (dim - +e.joining.slice(8) + 1) / dim : e.joining > today() ? 0 : 1;
    if (share > 0) db.insert('leave_alloc', { employee: e.id, type: t.id, days: Math.round(t.accrual_per_month * share * 2) / 2, year, kind: 'accrual', note, active: true });
  }
}
/** Apply scheduled changes whose date has arrived (FR-01.6). */
export const applyDueChanges = () => { for (const c of db.find('change', c => c.state === 'scheduled' && c.effective <= today()).sort((a, b) => (a.effective < b.effective ? -1 : 1))) applyChange(c); };
export { create, setState };
