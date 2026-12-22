// Platform services: home badges, dashboards and KPIs (FR-08, PRD 12), global search, activities,
// notifications, favourites, import/export (FR-26, FR-28), settings and the scheduled jobs (PRD 11).
import { M, nameField } from './models.js';
import * as db from './db.js';
import { now, today, addDays, diffDays } from './db.js';
import { hooks, fail, SYSTEM, display, post, notify, setState, create, list, canRead, canCreate, inbox, myStep, usersWithRole, userOfEmp, schedule, TYPE_LABEL } from './engine.js';
import { need, S, inr, dmy, activeEmps, presence, isWorking, completeness, accrue, applyDueChanges, deviceOnline, rpc as hr } from './hr.js';
import { announceDue } from './ops.js';

export const rpc = {};
const median = a => { const s = a.filter(x => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const hours = (a, b) => (new Date(b) - new Date(a)) / 36e5;
const month = (d = today()) => d.slice(0, 7);
const is = (ctx, ...r) => ctx.su || r.some(x => ctx.roles.has(x));

// ---------- home (PRD 7.1): badges for pending items per app ----------
rpc.home = ctx => {
  const d = today(); const badge = {};
  badge.approvals = inbox(ctx).length;
  badge.timeoff = db.find('leave', l => l.employee === ctx.emp && ['to_approve', 'second'].includes(l.state)).length;
  badge.helpdesk = db.find('ticket', t => (is(ctx, 'ho', 'hh') ? ['new', 'in_progress'].includes(t.state) : t.employee === ctx.emp && t.state === 'waiting')).length;
  if (is(ctx, 'rc', 'hh')) badge.recruitment = db.find('candidate', c => c.stage === 'new' && c.active !== false).length;
  if (is(ctx, 'ho', 'hh')) badge.onboarding = db.find('onboarding', o => o.stage !== 'joined' && o.active !== false).length;
  if (is(ctx, 'rs', 'sa')) badge.visitors = db.find('visit', v => v.date === d && ['expected', 'awaiting_host', 'overdue'].includes(v.state)).length;
  if (is(ctx, 'pf')) badge.payroll = db.find('payroll_run', r => ['review', 'checker', 'approved'].includes(r.state)).length;
  if (is(ctx, 'pf', 'hh')) badge.compliance = db.find('compliance', c => c.state === 'pending' && diffDays(d, c.due) <= 7).length;
  badge.travel = db.find('trip', t => t.employee === ctx.emp && ['approved', 'in_progress', 'needs_info'].includes(t.state)).length;
  badge.appraisals = db.find('appraisal', a => (a.employee === ctx.emp && a.state === 'self') || (a.manager === ctx.emp && a.state === 'manager')).length;
  return { badge, activities: db.find('activity', a => a.assignee === ctx.user.id && !a.done).length, unread: db.find('notification', n => n.user === ctx.user.id && !n.read).length, notices: (hr_myNotices(ctx) || []).filter(n => n.ack_required && !n.acked).length };
};
let hr_myNotices = () => [];
export const wire = fns => { hr_myNotices = fns.myNotices; };

// ---------- ESS / manager home (FR-07.6, FR-07.8) ----------
rpc.ess = ctx => {
  const e = db.get('employee', ctx.emp); if (!e) return { none: true };
  const slip = db.find('payslip', p => p.employee === e.id && p.published).sort((a, b) => (a.period < b.period ? 1 : -1))[0];
  const tasks = db.find('activity', a => a.assignee === ctx.user.id && !a.done).sort((a, b) => (a.due > b.due ? 1 : -1)).slice(0, 5).map(a => ({ id: a.id, summary: a.summary, due: a.due, link: `/r/${a.model}/${a.record}`, overdue: a.due < today() }));
  const todo = n => n.ack_required && !n.acked; // to-acknowledge first, acknowledged ones stay visible as done
  const notices = hr_myNotices(ctx).sort((a, b) => todo(b) - todo(a)).slice(0, 6);
  const out = { name: e.name.split(' ')[0], day: hr.myDay(ctx), balances: hr.myTimeOff(ctx).cards.slice(0, 4), payslip: slip ? { id: slip.id, period: slip.period } : null, tasks, notices, approvals: inbox(ctx).length };
  if (ctx.team.size) { // manager home
    const team = [...ctx.team].map(id => db.get('employee', id)).filter(x => x && x.active !== false && !['separated', 'withdrawn'].includes(x.state));
    const soon = addDays(today(), 30);
    out.team = { in: [], out: [], leave: [] };
    for (const t of team) { const p = presence(ctx, t.id).status; out.team[p === 'present' ? 'in' : p === 'leave' ? 'leave' : 'out'].push({ id: t.id, name: t.name }); }
    out.probation = team.filter(t => t.state === 'probation' && t.probation_end && t.probation_end <= soon).map(t => ({ id: t.id, name: t.name, date: t.probation_end }));
  }
  return out;
};

// ---------- dashboards (PRD 12) ----------
function kpis() {
  const emps = activeEmps(); const m = month(); const seps = db.find('separation', s => s.state !== 'withdrawn' && s.lwd?.slice(0, 7) === m);
  const decided = db.find('approval', a => a.decided && ['approved', 'refused'].includes(a.state));
  const offers = db.find('offer', o => o.state === 'accepted');
  const tth = offers.map(o => { const c = db.get('candidate', o.candidate); const req = db.find('approval', a => a.model === 'requisition' && a.state === 'approved' && db.get('requisition', a.record)?.job === o.job).at(-1); return diffDays((req?.decided || c?.created_at || o.created_at).slice(0, 10), (o.updated_at || o.created_at).slice(0, 10)); });
  const prob = db.find('employee', e => e.confirmation && e.probation_end?.slice(0, 4) === today().slice(0, 4));
  const tickets = db.find('ticket', t => t.resolved_at);
  const self = db.find('approval', a => a.submitted?.slice(0, 7) === m);
  const run = db.find('payroll_run', r => r.state === 'paid').sort((a, b) => (a.period < b.period ? 1 : -1))[0];
  return {
    headcount: emps.length, joiners: emps.filter(e => e.joining?.slice(0, 7) === m).length, separations: seps.length,
    attrition: emps.length ? Math.round((seps.length / emps.length) * 1000) / 10 : 0,
    voluntary: emps.length ? Math.round((seps.filter(s => !['termination', 'retirement'].includes(s.reason)).length / emps.length) * 1000) / 10 : 0,
    time_to_hire: median(tth), turnaround: (x => (x == null ? null : Math.round(x * 10) / 10))(median(decided.map(a => hours(a.submitted, a.decided)))),
    overdue_approvals: db.find('approval', a => a.state === 'pending' && a.sla_due < now()).length, pending_approvals: db.find('approval', a => a.state === 'pending').length,
    confirmation_rate: prob.length ? Math.round((prob.filter(e => e.confirmation <= addDays(e.probation_end, 7)).length / prob.length) * 100) : null,
    ticket_hours: (x => (x == null ? null : Math.round(x)))(median(tickets.map(t => hours(t.created_at, t.resolved_at)))),
    self_service: self.length ? Math.round((self.filter(a => db.get(a.model, a.record)?.created_by === userOfEmp(a.requester)?.id).length / self.length) * 100) : null,
    completeness: emps.length ? Math.round(emps.reduce((s, e) => s + completeness(e).pct, 0) / emps.length) : 0,
    payroll: run ? { period: run.period, ...run.totals, per_employee: run.totals.employees ? Math.round((run.totals.gross + run.totals.employer) / run.totals.employees) : 0 } : null,
    overtime_cost: db.find('payslip', p => p.period === (run?.period || m)).reduce((s, p) => s + p.lines.filter(l => l.code === 'OT').reduce((a, l) => a + l.amount, 0), 0),
    training: (en => (en.length ? Math.round((en.filter(x => x.status === 'completed').length / en.length) * 100) : null))(db.find('enrolment', x => db.get('course', x.course)?.kind === 'mandatory')),
  };
}
const group = (rows, key) => Object.entries(rows.reduce((m, r) => { const k = key(r) || 'Not set'; m[k] = (m[k] || 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
function trend(months = 6) { const out = []; const d = db.nowDate(); for (let i = months - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); const k = `${x.getFullYear()}-${db.pad(x.getMonth() + 1)}`; out.push({ label: x.toLocaleDateString('en-GB', { month: 'short' }), joined: db.find('employee', e => e.joining?.slice(0, 7) === k && e.state !== 'withdrawn').length, left: db.find('separation', s => s.lwd?.slice(0, 7) === k && s.state !== 'withdrawn').length }); } return out; }
rpc.dashboard = (ctx, { kind }) => {
  const k = kpis(); const emps = activeEmps(); const t = (label, value, opt = {}) => ({ label, value: value ?? '-', ...opt }); const pct = v => (v == null ? '-' : v + '%');
  const dayStats = () => { const s = { present: 0, away: 0, leave: 0, out: 0 }; for (const e of emps) s[presence(ctx, e.id).status]++; return s; };
  switch (kind) {
    case 'management': need(ctx, 'mg', 'hh'); return { title: 'Management', tiles: [t('Headcount', k.headcount, { link: '/a/employees/employees' }), t('Joined this month', k.joiners), t('Attrition this month', pct(k.attrition), { tone: k.attrition > 3 ? 'danger' : '' }), t('Voluntary attrition', pct(k.voluntary)),
      t('Payroll cost per employee', k.payroll ? inr(k.payroll.per_employee) : '-', { hint: k.payroll?.period }), t('Workforce cost', k.payroll ? inr(k.payroll.gross + k.payroll.employer) : '-', { hint: 'last paid run' }), t('Time to hire', k.time_to_hire == null ? '-' : k.time_to_hire + ' days'), t('Compliance due in 7 days', db.find('compliance', c => c.state === 'pending' && diffDays(today(), c.due) <= 7).length, { tone: 'warn', link: '/a/compliance/calendar' })],
      charts: [{ title: 'Headcount by department', type: 'bar', data: group(emps, e => display('department', e.department)) }, { title: 'Joiners and leavers', type: 'bars2', data: trend(), keys: ['joined', 'left'] }, { title: 'Headcount by location', type: 'bar', data: group(emps, e => display('location', e.location)) }] };
    case 'hr': need(ctx, 'hh', 'ho'); return { title: 'HR', tiles: [t('Active employees', k.headcount, { link: '/a/employees/employees' }), t('Profile completeness', pct(k.completeness), { tone: k.completeness < 98 ? 'warn' : 'ok', hint: 'target 98%' }), t('On probation', emps.filter(e => e.state === 'probation').length, { link: '/a/employees/employees?f=probation' }), t('In notice', emps.filter(e => e.state === 'notice').length),
      t('Pending approvals', k.pending_approvals, { link: '/a/approvals/inbox' }), t('Overdue approvals', k.overdue_approvals, { tone: k.overdue_approvals ? 'danger' : 'ok' }), t('Approval turnaround', k.turnaround == null ? '-' : k.turnaround + ' h', { hint: 'median' }), t('Joiners in onboarding', db.find('onboarding', o => o.stage !== 'joined').length, { link: '/a/onboarding/joiners' }),
      t('Ticket resolution', k.ticket_hours == null ? '-' : k.ticket_hours + ' h', { hint: 'median' }), t('Self-service adoption', pct(k.self_service), { hint: 'target 80%' }), t('Probation confirmed on time', pct(k.confirmation_rate)), t('Mandatory training done', pct(k.training))],
      charts: [{ title: 'Today', type: 'bar', data: Object.entries(dayStats()).map(([label, value]) => ({ label: { present: 'Inside', away: 'Exited', leave: 'On leave', out: 'Not in' }[label], value })) }, { title: 'Joiners and leavers', type: 'bars2', data: trend(), keys: ['joined', 'left'] }, { title: 'Employees by type', type: 'bar', data: group(emps, e => String(e.employee_type || '').replace('_', ' ')) }],
      lists: [{ title: 'Probation ending in 30 days', rows: emps.filter(e => e.state === 'probation' && e.probation_end && e.probation_end <= addDays(today(), 30)).map(e => ({ text: e.name, sub: dmy(e.probation_end), link: `/r/employee/${e.id}` })) }, { title: 'Overrides and reveals to review', rows: db.find('approval', a => a.override).slice(-5).map(a => ({ text: `${TYPE_LABEL[a.type]}: ${a.summary}`, sub: a.override, link: `/r/${a.model}/${a.record}` })) }] };
    case 'payroll': need(ctx, 'pf', 'hh'); { const runs = db.find('payroll_run', r => r.active !== false).sort((a, b) => (a.period < b.period ? 1 : -1)); const ff = db.find('separation', s => !['ff_paid', 'withdrawn'].includes(s.state));
      return { title: 'Payroll', tiles: [t('Current run', runs[0] ? runs[0].state.replace('_', ' ') : 'None', { hint: runs[0]?.name, link: runs[0] ? `/r/payroll_run/${runs[0].id}` : '' }), t('Open exceptions', (runs[0]?.exceptions || []).filter(x => !x.resolved).length, { tone: 'warn' }), t('Net pay, last paid run', k.payroll ? inr(k.payroll.net) : '-', { hint: k.payroll?.period }), t('Employer PF + ESI', k.payroll ? inr(k.payroll.employer) : '-'),
        t('Overtime cost', inr(k.overtime_cost)), t('Active loans', db.find('loan', l => l.state === 'active').length, { link: '/a/payroll/loans' }), t('F&F due', ff.length, { link: '/a/payroll/ff' }), t('F&F overdue', ff.filter(s => s.ff_due < today()).length, { tone: ff.some(s => s.ff_due < today()) ? 'danger' : 'ok' })],
        charts: [{ title: 'Net pay by run', type: 'bar', money: true, data: runs.filter(r => r.totals?.net).slice(0, 6).reverse().map(r => ({ label: r.period, value: r.totals.net })) }, { title: 'Statutory deductions, last run', type: 'bar', money: true, data: ['PF', 'ESI', 'PT', 'TDS'].map(c => ({ label: c, value: db.find('payslip', p => p.run === runs.find(r => r.totals?.net)?.id).reduce((s, p) => s + p.lines.filter(l => l.code === c).reduce((a, l) => a + l.amount, 0), 0) })) }] }; }
    case 'recruitment': need(ctx, 'rc', 'hh'); { const cs = db.find('candidate', c => c.active !== false);
      return { title: 'Recruitment', tiles: [t('Open positions', db.find('job', j => j.recruiting && j.active !== false).length, { link: '/a/recruitment/jobs' }), t('New applications', cs.filter(c => c.stage === 'new').length), t('Interviews', cs.filter(c => c.stage === 'interview').length), t('Offers out', db.find('offer', o => o.state === 'sent').length, { link: '/a/recruitment/offers' }), t('Time to hire', k.time_to_hire == null ? '-' : k.time_to_hire + ' days', { hint: 'median' }), t('Idle candidates', cs.filter(c => hooks.candidate.compute(c)._idle).length, { tone: 'warn' })],
        charts: [{ title: 'Pipeline by stage', type: 'bar', data: ['new', 'screening', 'interview', 'offer', 'joined'].map(s => ({ label: s, value: cs.filter(c => c.stage === s).length })) }, { title: 'Applications by source', type: 'bar', data: group(cs, c => String(c.source || '').replace('_', ' ')) }] }; }
    default: { // team
      const team = [...ctx.team].map(id => db.get('employee', id)).filter(e => e && e.active !== false && !['separated', 'withdrawn'].includes(e.state)); const ids = new Set(team.map(e => e.id)); const st = { present: 0, away: 0, leave: 0, out: 0 }; for (const e of team) st[presence(ctx, e.id).status]++;
      return { title: 'My team', tiles: [t('Team size', team.length), t('Inside now', st.present, { tone: 'ok' }), t('On leave today', st.leave), t('Not in', st.out + st.away), t('Waiting for my approval', inbox(ctx).length, { link: '/a/approvals/inbox', tone: 'warn' }), t('On probation', team.filter(e => e.state === 'probation').length)],
        charts: [{ title: 'Leave taken this year, days', type: 'bar', data: group(db.find('leave', l => ids.has(l.employee) && l.state === 'approved' && l.from.slice(0, 4) === today().slice(0, 4)).flatMap(l => Array(Math.ceil(l.days || 0)).fill(l)), l => display('leave_type', l.type)) }],
        lists: [{ title: 'Probation ending in 30 days', rows: team.filter(e => e.state === 'probation' && e.probation_end <= addDays(today(), 30)).map(e => ({ text: e.name, sub: dmy(e.probation_end), link: `/r/employee/${e.id}` })) }] };
    }
  }
};

// ---------- search, activities, notifications, favourites ----------
rpc.search = (ctx, { q }) => { // FR-26.1: only what the user may see
  if (!q || q.length < 2) return [];
  const out = [];
  for (const model of ['employee', 'candidate', 'ticket', 'trip', 'offer', 'visit', 'asset', 'policy', 'article', 'job']) {
    if (!Object.keys(M[model].access || {}).some(r => ctx.roles.has(r)) && !ctx.su) continue;
    try { for (const r of list(ctx, model, { q, limit: 4 }).rows) out.push({ model, id: r.id, name: r._name, sub: M[model].label + (r.employee_code ? ` ${r.employee_code}` : r.job_title ? `, ${r.job_title}` : '') }); } catch { /* no access */ }
  }
  return out;
};
// what a picker may show to anyone; every other record type shows only what the user can open
const OPEN_NAMES = new Set(['employee', 'department', 'job', 'location', 'entity', 'shift', 'leave_type', 'course', 'skill', 'contractor', 'plan', 'template', 'user']);
rpc.names = (ctx, { model, q, ids }) => { // id + display name only, for pickers (works even where the record itself is restricted)
  if (!M[model] || ['message', 'notification', 'case', 'exit_feedback', 'payslip'].includes(model)) fail('Not available', 404);
  const see = r => OPEN_NAMES.has(model) || canRead(ctx, model, r); if (!Object.keys(M[model].access).length) fail('Not available', 404);
  if (ids) return ids.map(id => { const r = db.get(model, id); return { id, name: r && see(r) ? display(model, id) : `#${id}` }; });
  const ql = String(q || '').toLowerCase();
  return db.find(model, r => r.active !== false && see(r) && !['separated', 'withdrawn'].includes(model === 'employee' ? r.state : '') && display(model, r.id).toLowerCase().includes(ql)).slice(0, 30).map(r => ({ id: r.id, name: display(model, r.id) }));
};
rpc.myActivities = ctx => db.find('activity', a => a.assignee === ctx.user.id && !a.done).sort((a, b) => (a.due > b.due ? 1 : -1)).map(a => ({ ...a, state: a.due < today() ? 'overdue' : a.due === today() ? 'today' : 'planned', model_label: M[a.model]?.label }));
rpc.activityBoard = (ctx, { model }) => { const types = ['todo', 'call', 'email', 'upload', 'approval', 'meeting']; const rows = {}; // FR-25.4 activity view
  for (const a of db.find('activity', a => a.model === model && !a.done)) { const rec = db.get(model, a.record); if (!rec || !canRead(ctx, model, rec)) continue; const r = (rows[a.record] ||= { id: a.record, name: display(model, a.record), cells: {} }); const st = a.due < today() ? 'overdue' : a.due === today() ? 'today' : 'planned'; const c = (r.cells[a.type] ||= { n: 0, state: 'planned', due: a.due }); c.n++; if (st === 'overdue' || (st === 'today' && c.state !== 'overdue')) c.state = st; if (a.due < c.due) c.due = a.due; }
  return { types, rows: Object.values(rows) }; };
rpc.schedule = (ctx, a) => { const rec = db.get(a.model, a.record); if (!rec || !canRead(ctx, a.model, rec)) fail('Not found', 404); if (!String(a.summary || '').trim()) fail('Say what needs doing'); return schedule(ctx, a); };
rpc.activityDone = (ctx, { id, feedback }) => { const a = db.get('activity', id); if (!a || (a.assignee !== ctx.user.id && a.created_by !== ctx.user.id && !is(ctx, 'ho', 'hh'))) fail('Not found', 404); db.update('activity', id, { done: true, done_at: now(), feedback }); if (M[a.model]?.chatter) post(ctx, a.model, a.record, 'track', `Done: ${a.summary}${feedback ? `\n${feedback}` : ''}`); return { ok: true }; };
rpc.notifications = ctx => db.find('notification', n => n.user === ctx.user.id).sort((a, b) => b.id - a.id).slice(0, 40);
rpc.readNotifications = (ctx, { id } = {}) => { for (const n of db.find('notification', n => n.user === ctx.user.id && !n.read && (!id || n.id === id))) db.update('notification', n.id, { read: true }); return { ok: true }; };
rpc.favourites = (ctx, { menu }) => db.find('favourite', f => f.menu === menu && (f.user === ctx.user.id || f.shared));
rpc.saveFavourite = (ctx, { menu, name, state, shared }) => { if (!String(name || '').trim()) fail('Name the favourite'); return db.insert('favourite', { user: ctx.user.id, menu, name, state, shared: !!shared, active: true }); };
rpc.deleteFavourite = (ctx, { id }) => { const f = db.get('favourite', id); if (f?.user !== ctx.user.id) fail('Not found', 404); db.remove('favourite', id); return { ok: true }; };
rpc.prefs = (ctx, { prefs }) => { db.update('user', ctx.user.id, { prefs: { ...(db.get('user', ctx.user.id).prefs || {}), ...prefs } }); return { ok: true }; }; // FR-26.7, FR-25.5

// ---------- import / export (FR-26.5, FR-26.6, FR-28) ----------
const toIso = v => { const s = String(v).trim(); const m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s; };
function validateRows(ctx, model, rows) {
  const m = M[model]; const ok = [], at = [], errors = []; const seen = new Set();
  rows.forEach((raw, i) => {
    const rec = {}, msgs = [];
    for (const [k, v0] of Object.entries(raw)) {
      const f = m.fields[k] || Object.values(m.fields).find(x => x.label.toLowerCase() === String(k).trim().toLowerCase()); const v = typeof v0 === 'string' ? v0.trim() : v0;
      if (!f || v === '' || v == null) continue;
      if (f.type === 'm2o') { const hit = db.one(f.rel, r => display(f.rel, r.id).toLowerCase() === String(v).toLowerCase() || r.employee_code === v || String(r.id) === String(v)); hit ? (rec[f.name] = hit.id) : msgs.push(`${f.label}: "${v}" not found`); }
      else if (f.type === 'date') { const d = toIso(v); /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? (rec[f.name] = d) : msgs.push(`${f.label}: "${v}" is not a date (use YYYY-MM-DD)`); }
      else if (['int', 'num', 'money'].includes(f.type)) { const n = Number(String(v).replace(/[₹,\s]/g, '')); Number.isNaN(n) ? msgs.push(`${f.label}: "${v}" is not a number`) : (rec[f.name] = n); }
      else if (f.type === 'sel') { const o = String(v).toLowerCase().replace(/[\s-]+/g, '_'); f.options.includes(o) ? (rec[f.name] = o) : msgs.push(`${f.label}: "${v}" is not one of ${f.options.join(', ')}`); }
      else if (f.type === 'bool') rec[f.name] = /^(1|y|yes|true)$/i.test(String(v));
      else if (f.type === 'tags') rec[f.name] = String(v).split(/[;|]/).map(s => s.trim()).filter(Boolean);
      else if (f.type !== 'json' && f.type !== 'file') rec[f.name] = String(v);
    }
    for (const f of Object.values(m.fields)) if (f.required && rec[f.name] == null) msgs.push(`${f.label} is required`);
    const key = model === 'employee' ? rec.work_email || `${rec.name}|${rec.dob}` : model === 'candidate' ? rec.email || rec.phone : null;
    if (key) { if (seen.has(key)) msgs.push('Duplicate of an earlier row in this file'); seen.add(key);
      if (model === 'employee' && rec.work_email && db.one('employee', e => e.work_email?.toLowerCase() === rec.work_email.toLowerCase())) msgs.push(`An employee with ${rec.work_email} already exists`); }
    msgs.length ? errors.push({ row: i + 2, messages: msgs, raw }) : (ok.push(rec), at.push(i + 2));
  });
  return { ok, at, errors };
}
rpc.importPreview = (ctx, { model, rows }) => { if (!M[model] || !canCreate(ctx, model)) fail('You cannot import this record type', 403); if (!rows?.length) fail('The file has no rows'); if (rows.length > 1000) fail('Import at most 1,000 rows at a time'); const v = validateRows(ctx, model, rows); return { valid: v.ok.length, errors: v.errors, sample: v.ok.slice(0, 5), total: rows.length }; };
rpc.importCommit = (ctx, { model, rows, dry }) => {
  if (!M[model] || !canCreate(ctx, model)) fail('You cannot import this record type', 403);
  const v = validateRows(ctx, model, rows || []); const ids = [], errors = [...v.errors];
  for (const [i, rec] of v.ok.entries()) { try { ids.push(create(ctx, model, { ...rec, ...(model === 'employee' ? { state: undefined } : {}) }).id); } catch (e) { errors.push({ row: v.at[i], messages: [e.message], raw: rec }); } }
  if (dry) fail(`Test run finished: ${ids.length} rows would be imported, ${errors.length} rejected. Nothing was saved.`, 422); // thrown so the whole request rolls back
  if (model === 'employee') for (const id of ids) { const e = db.get('employee', id); if (e.joining && e.joining <= today()) db.update('employee', id, { state: e.confirmation ? 'confirmed' : 'probation' }); }
  const b = db.insert('import_batch', { model, ids, count: ids.length, by: ctx.user.id, at: now(), rolled_back: false, active: true });
  db.audit(ctx.user, 'import', model, null, `${ids.length} imported, ${errors.length} rejected (batch ${b.id})`);
  return { batch: b.id, imported: ids.length, errors };
};
rpc.importRollback = (ctx, { batch }) => { // FR-28.3
  need(ctx, 'hh', 'sa', 'ho'); const b = db.get('import_batch', batch); if (!b || b.rolled_back || b.model === 'year_end') fail('Batch not found', 404);
  if (hours(b.at, now()) > S('import.rollback_hours', 24)) fail(`The rollback window of ${S('import.rollback_hours', 24)} hours has passed`);
  const ids = new Set(b.ids); // a record that others already point to cannot simply vanish
  for (const m of Object.values(M)) { const fs = Object.values(m.fields).filter(f => f.rel === b.model && !['approval'].includes(m.name)); if (!fs.length) continue;
    const hit = db.one(m.name, r => !(m.name === b.model && ids.has(r.id)) && r.active !== false && fs.some(f => ids.has(r[f.name]))); if (hit) fail(`${display(b.model, fs.map(f => hit[f.name]).find(x => ids.has(x)))} is already used in ${m.label.toLowerCase()} records, so this import can no longer be rolled back. Archive the records instead.`); }
  for (const m of ['message', 'activity', 'approval', 'attachment']) for (const r of db.find(m, r => r.model === b.model && ids.has(r.record))) db.remove(m, r.id);
  for (const id of b.ids) db.remove(b.model, id);
  db.update('import_batch', b.id, { rolled_back: true }); db.audit(ctx.user, 'import_rollback', b.model, null, `batch ${b.id}, ${b.ids.length} records`);
  return { removed: b.ids.length };
};
rpc.reconcile = ctx => { need(ctx, 'hh', 'ho', 'pf'); return db.find('entity', () => true).map(en => { const es = activeEmps().filter(e => e.entity === en.id); return { entity: en.name, employees: es.length, total_ctc: es.reduce((s, e) => s + (e.ctc || 0), 0), with_bank: es.filter(e => e.bank_account).length, with_pan: es.filter(e => e.pan).length, by_location: group(es, e => display('location', e.location)) }; }); }; // FR-28.4
rpc.export = (ctx, { model, domain, q, fields, archived }) => { // exports respect permissions and are logged
  const { rows } = list(ctx, model, { domain, q, archived, limit: 5000 }); const fs = (fields?.length ? fields : Object.keys(M[model].fields)).map(k => M[model].fields[k]).filter(f => f && !['json', 'file'].includes(f.type) && f.group !== 'secret');
  db.audit(ctx.user, 'export', model, null, `${rows.length} rows: ${fs.map(f => f.name).join(', ')}`);
  return { name: `${model}-${today()}.csv`, header: [...fs.map(f => f.label), ...(M[model].states ? ['Status'] : [])], rows: rows.map(r => [...fs.map(f => (r[f.name] == null ? '' : f.type === 'm2o' ? r._n[f.name] : Array.isArray(r[f.name]) ? r[f.name].join('; ') : r[f.name])), ...(M[model].states ? [r.state] : [])]) };
};

// ---------- settings (FR-15.7) ----------
const shape = v => (Array.isArray(v) ? 'list' : v === null ? 'empty' : typeof v);
/** One row per date, so a month already paid keeps the rates it was paid with. No date means today. */
rpc.saveSetting = (ctx, { key, value, effective }) => {
  need(ctx, 'hh', 'sa', 'pf'); const rows = db.find('setting', s => s.key === key && s.active !== false).sort((a, b) => ((a.effective || '') < (b.effective || '') ? 1 : -1)); const cur = rows.find(s => (s.effective || '') <= today()) || rows[0] || fail('Unknown setting', 404);
  if (cur.module === 'payroll' && !is(ctx, 'pf', 'hh')) fail('Only Payroll can change statutory settings', 403);
  if (value === undefined || (shape(cur.value) !== 'empty' && shape(value) !== shape(cur.value)) || (typeof value === 'number' && !(value >= 0))) fail(`This setting needs a ${shape(cur.value)} value`);
  if (shape(value) === 'object') { const missing = Object.keys(cur.value).filter(k => !(k in value)); if (missing.length) fail(`Missing in the new value: ${missing.join(', ')}`); }
  const from = effective || today(); if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(Date.parse(from))) fail('Choose a valid date');
  const same = rows.find(s => s.effective === from); const by = { value, updated_by: ctx.user.name, updated_at: now() };
  const rec = same ? db.update('setting', same.id, by) : db.insert('setting', { key, label: cur.label, module: cur.module, description: cur.description, effective: from, active: true, ...by });
  db.audit(ctx.user, 'setting', 'setting', rec.id, `${key} effective ${from}`);
  return { ok: true };
};
hooks.setting = { beforeSave(rec, old, ctx) { if (!ctx.system) fail('Change settings on the Settings page, so the earlier value is kept'); }, beforeArchive(rec, ctx) { if (!ctx.system) fail('Settings cannot be archived. Save a new value instead.'); } };
rpc.overrides = ctx => { need(ctx, 'hh', 'sa'); return db.find('approval', a => a.override).map(a => ({ what: `${TYPE_LABEL[a.type]}: ${a.summary}`, reason: a.override, at: a.decided, link: `/r/${a.model}/${a.record}` })).concat(db.find('payroll_run', r => r.override).map(r => ({ what: `Payroll ${r.name}: high-severity exceptions`, reason: r.override, at: r.updated_at, link: `/r/payroll_run/${r.id}` }))).sort((a, b) => (a.at < b.at ? 1 : -1)); };

// ---------- scheduled jobs (PRD 11 notification matrix). Idempotent: every reminder has a key. ----------
export function tick() {
  const d = today(); const hrs = usersWithRole('ho').concat(usersWithRole('hh'));
  applyDueChanges(); accrue(); announceDue();
  for (const v of db.find('visit', v => v.state === 'awaiting_host' && v.date < d)) setState(SYSTEM, 'visit', v.id, 'denied', 'The host did not answer that day');
  for (const e of db.find('employee', e => e.state === 'probation' && e.probation_end)) { const left = diffDays(d, e.probation_end); // 30 / 15 / 7 days
    for (const n of [7, 15, 30]) if (left <= n && left >= 0) { const key = `prob:${e.id}:${e.probation_end}:${n}`; notify({ employee: e.manager }, { title: `Probation ends in ${left} days`, body: e.name, link: `/r/employee/${e.id}`, key, event: 'probation', channels: 'AE' }); for (const u of hrs) notify({ user: u.id }, { title: `Probation ends in ${left} days`, body: e.name, link: `/r/employee/${e.id}`, key, event: 'probation', channels: 'AE' }); break; } }
  for (const e of db.find('employee', e => e.state === 'notice' && e.lwd && e.lwd < d)) setState(SYSTEM, 'employee', e.id, 'separated', 'Last working day passed');
  for (const doc of db.find('document', x => x.expiry && x.active !== false)) { const left = diffDays(d, doc.expiry); for (const n of [15, 60]) if (left <= n && left >= 0) { notify({ employee: doc.employee }, { title: `Document expires in ${left} days`, body: doc.name, link: `/r/document/${doc.id}`, key: `doc:${doc.id}:${n}`, event: 'document', channels: 'AE' }); break; } }
  for (const o of db.find('offer', o => o.state === 'sent' && o.expiry)) { if (o.expiry < d) setState(SYSTEM, 'offer', o.id, 'expired', 'Offer validity passed'); else if (diffDays(d, o.expiry) <= 2) notify({ employee: db.get('candidate', o.candidate)?.recruiter }, { title: 'Offer expires soon', body: o.number, link: `/r/offer/${o.id}`, key: `offer:${o.id}`, event: 'offer', channels: 'AE' }); }
  for (const v of db.find('visit', v => v.state === 'checked_in' && (v.date < d || (v.expected_out && v.expected_out < now().slice(11, 16))))) { setState(SYSTEM, 'visit', v.id, 'overdue'); for (const u of usersWithRole('rs')) notify({ user: u.id }, { title: 'Visitor overdue for check-out', body: v.name, link: `/r/visit/${v.id}`, key: `visit:${v.id}`, event: 'visitor' }); }
  for (const v of db.find('visit', v => v.state === 'expected' && v.date < d)) setState(SYSTEM, 'visit', v.id, 'no_show');
  for (const c of db.find('contractor', c => c.valid_to && c.active !== false)) { const left = diffDays(d, c.valid_to); for (const n of [1, 7]) if (left <= n && left >= 0) { notify({ employee: c.contact }, { title: `Contractor access expires in ${left} day${left === 1 ? '' : 's'}`, body: c.name, link: `/r/contractor/${c.id}`, key: `ctr:${c.id}:${n}`, event: 'contractor', channels: 'AE' }); break; } }
  for (const dev of db.find('device', x => x.active !== false && !deviceOnline(x))) for (const u of usersWithRole('sa').concat(hrs)) notify({ user: u.id }, { title: 'Attendance device offline', body: dev.name, link: '/a/attendance/devices', key: `dev:${dev.id}:${d}`, event: 'device', channels: 'AE' });
  for (const a of db.find('approval', a => a.state === 'pending' && a.sla_due < now())) for (const s of a.steps.filter(s => s.state === 'pending')) notify(s.employee ? { employee: s.employee } : { role: s.role }, { title: 'An approval is past its SLA', body: TYPE_LABEL[a.type], link: '/a/approvals/inbox', key: `sla:${a.id}:${d}`, event: 'sla', channels: 'AEW' });
  for (const a of db.find('approval', a => a.state === 'pending' && a.sla_due < now())) for (const s of a.steps.filter(s => s.state === 'pending')) { // a day late: also tell the next level. Who decides does not change
    if (hours(a.sla_due, now()) < 24) continue; const boss = s.employee && db.get('employee', s.employee)?.manager; const up = boss && boss !== a.requester && userOfEmp(boss) ? { employee: boss } : { role: 'mg' };
    notify(up, { title: 'An approval is overdue', body: `${TYPE_LABEL[a.type]}, waiting for ${s.label}`, link: '/a/approvals/inbox', key: `esc:${a.id}:${a.steps.indexOf(s)}`, event: 'sla', channels: 'AE' }); }
  for (const s of db.find('separation', s => !['ff_paid', 'withdrawn'].includes(s.state) && s.ff_due < d)) for (const u of usersWithRole('pf').concat(usersWithRole('hh'))) notify({ user: u.id }, { title: 'Full-and-final settlement overdue', body: display('employee', s.employee), link: `/r/separation/${s.id}`, key: `ff:${s.id}:${d}`, event: 'ff', channels: 'AE' }); // BR-22
  for (const c of db.find('compliance', c => c.state === 'pending')) { const left = diffDays(d, c.due); for (const n of [1, 7]) if (left <= n && left >= 0) { notify({ employee: c.owner }, { title: `Statutory due in ${left} day${left === 1 ? '' : 's'}`, body: c.name, link: `/r/compliance/${c.id}`, key: `cmp:${c.id}:${n}`, event: 'compliance', channels: 'AE' }); break; } }
  for (const t of db.find('ticket', t => t.state === 'waiting' && t.waiting_since && diffDays(t.waiting_since, d) >= 7)) setState(SYSTEM, 'ticket', t.id, 'closed', 'No reply for 7 days');
  for (const a of db.find('activity', a => !a.done && a.plan && a.due < d)) notify({ user: a.assignee }, { title: 'Onboarding task overdue', body: a.summary, link: `/r/${a.model}/${a.record}`, key: `act:${a.id}:${d}`, event: 'task', channels: 'AE' });
  for (const b of db.find('budget', b => b.state === 'approved' && b.amount)) { const pct = hooks.budget.compute(b)._pct; for (const n of [100, 80]) if (pct >= n) { for (const u of usersWithRole('hh').concat(usersWithRole('pf'))) notify({ user: u.id }, { title: `Budget at ${n}%`, body: b.name, link: `/r/budget/${b.id}`, key: `bud:${b.id}:${n}`, event: 'budget', channels: 'AE' }); break; } }
}
