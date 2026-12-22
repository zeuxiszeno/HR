// One regression test for every Critical (C) and High (H) finding of the flow audit, December 2026.
process.env.HRMS_BACKEND = 'memory';
process.env.HRMS_NOW = '2026-11-16T16:03:00';
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
const db = await import('../lib/server/db.js');
const E = await import('../lib/server/engine.js');
const { rpc, handle } = await import('../lib/server/api.js');
const { seedAll } = await import('../lib/server/seed.js');
const hr = await import('../lib/server/hr.js');
const pay = await import('../lib/server/payroll.js');
const { portal, wallet, budgetLeft } = await import('../lib/server/ops.js');
const { tick } = await import('../lib/server/platform.js');

const S = fn => db.withStore(fn);
const as = name => E.mkctx(db.one('user', u => u.name.startsWith(name)));
const emp = name => db.one('employee', e => e.name.startsWith(name));
const type = code => db.one('leave_type', t => t.code === code);
const amt = (slip, code) => slip.lines.filter(l => l.code === code).reduce((s, l) => s + l.amount, 0);
const step = (who, run, action, extra = {}) => rpc.payrollStep(as(who), { id: run.id, action, ...extra });
const approvalOf = (model, id) => db.find('approval', a => a.model === model && a.record === id).at(-1);
const day = (d, fn) => { const was = process.env.HRMS_NOW; process.env.HRMS_NOW = d; try { return fn(); } finally { process.env.HRMS_NOW = was; } };
/** A person of their own pay group, so every payroll test stands alone. */
let n = 0;
const person = (o = {}) => { n++; const e = db.insert('employee', { name: `Audit Person ${n}`, employee_code: `T-${n}`, state: 'confirmed', active: true, joining: '2020-01-01', ctc: 600000, structure: db.one('structure', s => s.name.startsWith('Standard')).id, entity: db.all('entity')[0].id, department: emp('Aisha').department, location: emp('Aisha').location, shift: emp('Aisha').shift, manager: emp('Priya').id, pay_group: `T${n}`, bank_account: `9000000${n}`, tax_regime: 'new', ...o });
  const u = db.insert('user', { name: e.name, login: `t${n}@example.com`, roles: o.roles || [], employee: e.id, active: true }); return { ...e, ctx: () => E.mkctx(db.get('user', u.id)), user: u.id }; };
const makeRun = (period, group, o = {}) => { const r = E.create(as('Meera'), 'payroll_run', { name: `${period} ${group}`, period, pay_group: group, ...o }); step('Meera', r, 'lock'); step('Meera', r, 'compute'); return r; };
const slipOf = (run, e) => db.one('payslip', p => p.run === run.id && p.employee === e.id);
const payRun = run => { for (const x of db.get('payroll_run', run.id).exceptions) step('Meera', run, 'resolve', { exception: x.id, note: 'ok' }); step('Meera', run, 'send'); step('Anaswer', run, 'approve'); step('Meera', run, 'pay'); };
const open = period => { for (const l of db.find('period_lock', l => l.period === period)) db.remove('period_lock', l.id); };
const adj = (e, kind, amount, period = '2026-11') => db.insert('adjustment', { employee: e.id, period, kind, amount, note: kind, active: true });
before(async () => { await db.reserve(20000); await S(() => seedAll()); });

// ---------- critical ----------
test('C-01 reopening a paid run gives adjustments back and hides the payslips', () => S(() => {
  const e = person(), a = adj(e, 'bonus', 5000); const run = makeRun('2026-11', e.pay_group); payRun(run);
  assert.equal(db.get('adjustment', a.id).run, run.id);
  step('Anaswer', run, 'reopen', { reason: 'Wrong bonus' });
  assert.deepEqual([db.get('adjustment', a.id).run, db.get('adjustment', a.id).recovered, slipOf(run, e).published], [null, 0, false]);
  step('Meera', run, 'compute'); assert.equal(amt(slipOf(run, e), 'BONUS'), 5000);
}));
test('C-02 an off-cycle run pays only what is outstanding, not a second salary', () => S(() => {
  const e = person(), other = person({ pay_group: e.pay_group }); payRun(makeRun('2026-11', e.pay_group)); adj(e, 'bonus', 5000);
  const run = makeRun('2026-11', e.pay_group, { kind: 'off_cycle' }); const s = slipOf(run, e);
  assert.equal(s.gross, 5000); assert.deepEqual([amt(s, 'PF'), amt(s, 'PT'), amt(s, 'LOAN')], [0, 0, 0]); assert.equal(slipOf(run, other), undefined);
}));
test('C-03 one person is in one regular run per month', () => S(() => {
  const e = person(); makeRun('2026-11', e.pay_group); db.update('employee', e.id, { pay_group: e.pay_group + 'b' });
  const second = makeRun('2026-11', e.pay_group + 'b'); assert.equal(slipOf(second, e), undefined);
  assert.ok(db.get('payroll_run', second.id).exceptions.some(x => x.check === 'Already in another run' && x.severity === 'high'));
}));
test('C-04 and H-10 the settlement pays the last month with deductions, needs a second person, and no run pays it again', () => S(() => {
  const e = person({ pf_applicable: true, probation_end: null }); const a = adj(e, 'bonus', 1000);
  const sep = rpc.depart(as('Meera'), { employee: e.id, reason: 'relocation', lwd: '2026-11-10', waiver: true });
  for (const c of ['Department', 'IT', 'Finance', 'Assets']) rpc.clearance(as(c === 'IT' || c === 'Assets' ? 'Anaswer' : 'Meera'), { id: sep.id, area: c, done: true });
  E.act(as('Meera'), 'separation', sep.id, 'start_clearance'); E.act(as('Meera'), 'separation', sep.id, 'compute_ff');
  const s = db.get('separation', sep.id); assert.equal(s.state, 'ff_computed'); assert.equal(s.ff_slip.days_paid, 10); assert.ok(amt(s.ff_slip, 'PF') > 0); assert.equal(amt(s.ff_slip, 'BONUS'), 1000);
  assert.throws(() => E.act(as('Meera'), 'separation', sep.id, 'pay_ff'), /not possible/); assert.throws(() => E.decide(as('Meera'), approvalOf('separation', sep.id).id, 'approve'), /own request|not waiting/);
  E.decide(as('Anaswer'), approvalOf('separation', sep.id).id, 'approve'); E.act(as('Meera'), 'separation', sep.id, 'pay_ff');
  assert.equal(db.get('adjustment', a.id).separation, sep.id); assert.equal(db.find('payslip', p => p.employee === e.id && p.published).length, 1);
  assert.equal(slipOf(makeRun('2026-11', e.pay_group), e), undefined);
}));
test('C-05 a profile change cannot carry other fields, also not when it is edited', () => S(() => {
  const e = person(), r = E.create(e.ctx(), 'profile_change', { values: { bank_name: 'X Bank' } }); const ap = approvalOf('profile_change', r.id);
  E.decide(as('Meera'), ap.id, 'info', 'Which branch?'); E.write(e.ctx(), 'profile_change', r.id, { values: { bank_name: 'Y Bank', ctc: 9900000, state: 'separated' } });
  assert.deepEqual(db.get('profile_change', r.id).values, { bank_name: 'Y Bank' }); db.update('profile_change', r.id, { values: { bank_name: 'Y Bank', ctc: 9900000 } });
  E.setState(E.SYSTEM, 'profile_change', r.id, 'approved'); assert.deepEqual([db.get('employee', e.id).ctc, db.get('employee', e.id).bank_name], [600000, 'Y Bank']);
}));
test('C-06 a request cannot be edited while it waits or after approval', () => S(() => {
  const e = person(), o = E.create(e.ctx(), 'overtime', { date: '2026-11-12', hours: 2, reason: 'x' }); assert.throws(() => E.write(e.ctx(), 'overtime', o.id, { hours: 9 }), /cannot be changed after submission/);
  E.setState({ ...E.SYSTEM, deciding: true }, 'overtime', o.id, 'approved'); assert.throws(() => E.write(as('Meera'), 'overtime', o.id, { hours: 9 }), /cannot be changed/); assert.equal(db.get('overtime', o.id).hours, 2);
}));
test('C-07 nobody creates their own bonus, leave credit or benefit', () => S(() => {
  const m = as('Meera');
  for (const [model, data] of [['adjustment', { period: '2026-11', kind: 'bonus', amount: 1 }], ['leave_alloc', { type: type('CL').id, days: 5 }], ['benefit', { plan: 'medical' }]]) assert.throws(() => E.create(m, model, { employee: m.emp, ...data }), /for yourself/, model);
  assert.ok(E.create(m, 'adjustment', { employee: person().id, period: '2026-11', kind: 'bonus', amount: 1 }).id);
}));
test('C-08 maker, checker, totals and payslips cannot be written by hand', () => S(() => {
  const e = person(), run = makeRun('2026-11', e.pay_group); const maker = db.get('payroll_run', run.id).maker;
  E.write(as('Meera'), 'payroll_run', run.id, { maker: 1, checker: 1, totals: {}, name: 'Renamed' }); const r = db.get('payroll_run', run.id); assert.deepEqual([r.maker, r.checker ?? null, r.name], [maker, null, 'Renamed']); assert.ok(r.totals.net > 0);
  assert.throws(() => E.write(as('Meera'), 'payroll_run', run.id, { period: '2026-10' }), /fixed once/); assert.throws(() => E.write(as('Meera'), 'payslip', slipOf(run, e).id, { net: 1 }), /not allowed/);
}));
test('C-09 the candidate link is not in history or outbox; HR copies it and that is logged', () => S(() => {
  const o = db.one('offer', o => o.token); const seen = JSON.stringify([db.find('message', m => m.model === 'offer' && m.record === o.id), db.find('outbox', x => x.link).map(({ link, ...x }) => x), E.list(as('Meera'), 'outbox').rows]); assert.ok(!seen.includes(o.token));
  assert.equal(rpc.offerLink(as('Meera'), { id: o.id }).link, `/portal/${o.token}`); assert.throws(() => rpc.offerLink(as('Priya'), { id: o.id }), /permission/);
  db.insert('message', { model: 'offer', record: o.id, kind: 'message', body: `see /portal/${o.token}`, author: 1, at: db.now(), files: [] }); assert.ok(!JSON.stringify(E.thread(as('Priya'), 'offer', o.id)).includes(o.token));
}));
test('C-10 name lookup shows only records the user may open', () => S(() => {
  const loan = db.all('loan')[0], u = as('Aisha'); assert.equal(rpc.names(u, { model: 'loan', q: '' }).length, 0); assert.deepEqual(rpc.names(u, { model: 'loan', ids: [loan.id] }), [{ id: loan.id, name: `#${loan.id}` }]);
  assert.ok(rpc.names(u, { model: 'employee', q: 'rah' }).length); assert.throws(() => rpc.names(u, { model: 'attachment', ids: [1] }), /Not available/);
}));
test('C-11 a confidential case leaves no trace in audit, titles or files for others', async () => { await S(() => {
  const e = person(), c = E.create(e.ctx(), 'case', { name: 'SECRET SUBJECT', kind: 'grievance' }); E.setState(E.SYSTEM, 'case', c.id, 'resolved', 'SECRET REASON'); E.post(as('Meera'), 'case', c.id, 'message', 'hello');
  const f = db.insert('attachment', { name: 'SECRET.pdf', model: 'case', record: c.id, by: e.user, active: true }); assert.equal(E.canOpenFile(as('Anaswer'), f), false); assert.equal(E.canOpenFile(as('Meera'), f), true);
  assert.ok(!JSON.stringify(db.all('notification')).includes('SECRET'));
}); assert.ok(!JSON.stringify(await db.auditLog({ limit: 9000 })).includes('SECRET')); });
test('C-12 internal notes and files on a record are for its handlers only', () => S(() => {
  const e = person(), id = e.id; E.post(as('Meera'), 'employee', id, 'note', 'PRIVATE NOTE'); E.post(as('Meera'), 'employee', id, 'track', 'Annual CTC: changed'); db.insert('attachment', { name: 'medical.pdf', model: 'employee', record: id, by: as('Meera').user.id, active: true });
  const t = who => E.thread(who, 'employee', id); const kinds = who => [...new Set(t(who).messages.map(m => m.kind))];
  assert.ok(kinds(as('Priya')).includes('note')); assert.ok(!kinds(e.ctx()).includes('note')); assert.ok(kinds(e.ctx()).includes('track')); assert.deepEqual(kinds(as('Fathima')), []); assert.equal(t(as('Fathima')).files.length, 0); assert.equal(t(e.ctx()).files.length, 1);
}));
test('C-13 a traveller cannot set their own advance or change an approved trip', () => S(() => {
  const e = person(), t = E.create(e.ctx(), 'trip', { destination: 'Kochi', from: '2026-11-20', to: '2026-11-21', estimate: 100, advance: 9000 }); assert.equal(t.advance, undefined);
  E.setState({ ...E.SYSTEM, deciding: true }, 'trip', t.id, 'approved'); E.act(e.ctx(), 'trip', t.id, 'cancel'); db.update('trip', t.id, { state: 'in_progress' }); E.write(e.ctx(), 'trip', t.id, { mode: 'bus', advance: 500 }); assert.equal(db.get('trip', t.id).advance ?? null, null);
  assert.throws(() => E.write(as('Meera'), 'trip', t.id, { to: '2026-12-21' }), /cannot be changed|fixed/); E.write(as('Meera'), 'trip', t.id, { advance: 2000 }); assert.equal(db.get('trip', t.id).advance, 2000);
  assert.throws(() => E.create(as('Meera'), 'expense', { trip: t.id, employee: as('Meera').emp, date: '2026-11-20', kind: 'local', amount: 10 }), /belongs to someone else/);
}));
test('C-14 a mid-month raise is paid from its date, and a backdated one is paid once', () => S(() => {
  const e = person(), change = (values, effective) => { const c = rpc.transfer(as('Meera'), { employee: e.id, values, effective, reason: 'Raise' }); E.decide(as('Anaswer'), approvalOf('change', c.id).id, 'approve'); return db.get('change', c.id); };
  change({ ctc: 1200000 }, '2026-11-16'); const s = pay.computePayslip(db.get('employee', e.id), '2026-11'); assert.ok(Math.abs(s.gross - 75000) <= 1, String(s.gross));
  assert.throws(() => rpc.transfer(as('Meera'), { employee: e.id, values: { ctc: 700000 }, effective: '2026-11-01' }), /already recorded/);
  const b = person(); const run = makeRun('2026-10', b.pay_group); payRun(run); const paid = slipOf(run, b).gross;
  const c = rpc.transfer(as('Meera'), { employee: b.id, values: { ctc: 1200000 }, effective: '2026-10-16' }); E.decide(as('Anaswer'), approvalOf('change', c.id).id, 'approve');
  const a = db.one('adjustment', x => x.source === `revision:${c.id}`); assert.equal(a.amount, Math.round(50000 * 16 / 31));
  assert.equal(pay.computePayslip(db.get('employee', b.id), '2026-10').gross - amt(pay.computePayslip(db.get('employee', b.id), '2026-10'), 'ARREAR'), paid); // reopening October keeps the old rate
}));

// ---------- high ----------
test('H-01 the requester can answer and send a request back to the approver', () => S(async () => {
  const e = person(), l = E.create(e.ctx(), 'loan', { amount: 10000, emi: 1000, kind: 'advance' }); const ap = approvalOf('loan', l.id); E.decide(as('Priya'), ap.id, 'info', 'Why?');
  assert.equal((await handle(e.ctx(), 'GET', ['approvals', 'for', 'loan', String(l.id)])).can_resend, true); await handle(e.ctx(), 'POST', ['approvals', 'resend'], {}, { id: ap.id, remarks: 'School fees' });
  assert.equal(db.get('approval', ap.id).state, 'pending'); assert.ok(E.myStep(as('Priya'), db.get('approval', ap.id)) >= 0);
}));
test('H-02 an override works only on an open request, never on your own', () => S(() => {
  const e = person({ roles: ['su'] }), l = E.create(e.ctx(), 'overtime', { date: '2026-11-11', hours: 1 }); const ap = approvalOf('overtime', l.id); assert.throws(() => E.decide(e.ctx(), ap.id, 'override', 'mine'), /own request/);
  E.decide(as('Anaswer'), ap.id, 'override', 'urgent'); assert.ok(db.one('notification', x => x.user === e.user && x.title === 'Overtime request approved')); assert.throws(() => E.decide(as('Anaswer'), ap.id, 'override', 'again'), /already approved/);
}));
test('H-03 deductions stop at zero and the rest is carried forward; no-account rows are reported', () => S(() => {
  const e = person({ bank_account: null }), a = adj(e, 'recovery', 60000); const run = makeRun('2026-11', e.pay_group), s = slipOf(run, e); assert.equal(s.net, 0); assert.ok(s.carried > 0);
  payRun(run); const x = db.get('adjustment', a.id); assert.equal(x.run ?? null, null); assert.equal(x.recovered, amt(s, 'RECOVERY')); assert.equal(amt(pay.computePayslip(e, '2026-12'), 'RECOVERY'), 60000 - x.recovered);
  const f = person({ bank_account: null }); const r2 = makeRun('2026-11', f.pay_group); payRun(r2); const b = rpc.bankFile(as('Meera'), { id: r2.id }); assert.deepEqual(b.missing.map(m => m.name), [f.name]); assert.ok(!b.csv.includes(f.name));
}));
test('H-04 overtime and unpaid leave approved after the payslip reach the next pay', () => S(() => {
  const e = person(); payRun(makeRun('2026-10', e.pay_group)); const o = db.insert('overtime', { employee: e.id, date: '2026-10-14', hours: 2, state: 'to_approve', active: true }); E.setState({ ...E.SYSTEM, deciding: true }, 'overtime', o.id, 'approved');
  assert.ok(db.one('adjustment', a => a.source === `overtime:${o.id}`).amount > 0);
  const l = db.insert('leave', { employee: e.id, type: type('LWP').id, from: '2026-10-15', to: '2026-10-15', days: 1, state: 'to_approve', active: true }); E.setState({ ...E.SYSTEM, deciding: true }, 'leave', l.id, 'approved');
  const a = db.one('adjustment', x => x.source === `leave:${l.id}:2026-10`); assert.deepEqual([a.kind, a.amount], ['recovery', Math.round(50000 / 31)]); E.setState(as('Meera'), 'leave', l.id, 'cancelled'); assert.equal(db.get('adjustment', a.id).active, false);
}));
test('H-05 a late correction pays only for a day that was taken off the pay', () => S(() => {
  const e = person(); const fix = date => { const r = E.create(e.ctx(), 'regularization', { date, kind: 'missed_punch', in_time: '09:30', reason: 'x' }); E.setState({ ...E.SYSTEM, deciding: true }, 'regularization', r.id, 'approved'); return db.one('adjustment', a => a.source === `regularization:${r.id}`).amount; };
  assert.equal(fix('2026-10-20'), 0); db.insert('leave', { employee: e.id, type: type('LWP').id, from: '2026-10-21', to: '2026-10-21', days: 1, state: 'approved', active: true }); assert.equal(fix('2026-10-21'), Math.round(50000 / 31)); assert.equal(fix('2026-10-21'), 0);
}));
test('H-06 a new joiner gets a pay group, and nobody drops out of a run silently', () => S(() => {
  const e = E.create(as('Meera'), 'employee', { name: 'No Group' }); assert.ok(e.pay_group); db.update('employee', e.id, { state: 'confirmed', pay_group: null, ctc: 300000 });
  const p = person(); assert.ok(db.get('payroll_run', makeRun('2026-11', p.pay_group).id).exceptions.some(x => x.employee === e.id && x.check === 'Not in payroll' && x.severity === 'high')); db.update('employee', e.id, { active: false });
}));
test('H-07 tax uses the verified declaration of that year, with the rent formula', () => S(() => {
  const e = person({ ctc: 1500000 }), tds = () => amt(pay.computePayslip(e, '2026-11'), 'TDS'); const plain = tds(); const d = db.insert('declaration', { employee: e.id, tax_year: '2025-26', regime: 'old', hra_rent: 300000, state: 'verified' }); assert.equal(tds(), plain);
  db.update('declaration', d.id, { tax_year: '2026-27', hra_rent: 0 }); const old = tds(); assert.notEqual(old, plain); db.update('declaration', d.id, { hra_rent: 10 }); assert.equal(tds(), old); /* below 10% of basic: no relief */ db.update('declaration', d.id, { hra_rent: 300000 }); assert.ok(tds() < old);
}));
test('H-08 a reimbursement is not wages for ESI or Professional Tax', () => S(() => {
  const e = person({ ctc: 240000, esi_applicable: true }), before = pay.computePayslip(e, '2026-11'); adj(e, 'reimbursement', 30000); const s = pay.computePayslip(e, '2026-11'); assert.ok(amt(before, 'ESI') > 0); assert.deepEqual([amt(s, 'ESI'), amt(s, 'PT')], [amt(before, 'ESI'), amt(before, 'PT')]);
}));
test('H-09 gratuity counts calendar years with the last day', () => S(() => {
  const years = (joining, lwd) => pay.ffCompute({ employee: person({ joining }).id, lwd, waiver: true }).lines.some(l => l.name.startsWith('Gratuity')); assert.equal(years('2021-11-17', '2026-11-16'), true); assert.equal(years('2021-11-18', '2026-11-16'), false);
}));
test('H-10 a pay change waits for a second person', () => S(() => {
  const e = person(), c = rpc.transfer(as('Meera'), { employee: e.id, values: { ctc: 900000 }, effective: '2026-11-16' }); assert.equal(db.get('employee', e.id).ctc, 600000); assert.throws(() => E.decide(as('Meera'), approvalOf('change', c.id).id, 'approve'), /own request|not waiting/);
  E.decide(as('Anaswer'), approvalOf('change', c.id).id, 'approve'); assert.equal(db.get('employee', e.id).ctc, 900000); assert.throws(() => E.write(as('Meera'), 'employee', e.id, { ctc: 1 }), /approval/);
}));
test('H-11 nobody acts on a record about themselves', () => S(() => {
  const m = as('Meera'), sep = db.insert('declaration', { employee: m.emp, tax_year: '2026-27', state: 'submitted', active: true }); assert.throws(() => E.act(m, 'declaration', sep.id, 'verify'), /not allowed/);
  const nom = E.create(as('Rahul'), 'nomination', { nominee: m.emp, category: 'innovation', reason: 'x' }); assert.equal(E.myStep(m, approvalOf('nomination', nom.id)), -1); assert.equal(approvalOf('nomination', nom.id).steps[0].role, 'mg');
}));
test('H-12 clearance needs the right role, never the leaver, and the amount is not public', () => S(() => {
  const e = person({ roles: ['hr'] }), sep = rpc.depart(as('Meera'), { employee: e.id, reason: 'personal', lwd: '2026-12-10' }); assert.throws(() => rpc.clearance(e.ctx(), { id: sep.id, area: 'Finance', done: true }), /own exit/); assert.throws(() => rpc.clearance(as('Priya'), { id: sep.id, area: 'Finance', done: true }), /permission/);
  rpc.clearance(as('Priya'), { id: sep.id, area: 'Department', done: true }); db.update('separation', sep.id, { ff_amount: 777, ff_lines: [] }); const seen = E.read(as('Priya'), 'separation', sep.id); assert.deepEqual([seen.ff_amount, seen._ff_lines], [undefined, undefined]); assert.equal(E.read(as('Meera'), 'separation', sep.id).ff_amount, 777);
}));
test('H-13 a record cannot be moved to another employee', () => S(() => { const a = person(), b = person(), l = E.create(a.ctx(), 'leave', { type: type('CL').id, from: '2026-12-01', to: '2026-12-01' }); assert.throws(() => E.write(as('Meera'), 'leave', l.id, { employee: b.id }), /cannot be changed/); }));
test('H-14 withdrawing notice restores the earlier state and closes the separation', () => S(() => {
  const e = person({ state: 'probation', probation_end: '2027-01-01' }), sep = rpc.depart(as('Meera'), { employee: e.id, reason: 'personal', lwd: '2026-12-10' }); E.act(as('Meera'), 'employee', e.id, 'withdraw_notice', { reason: 'Stays' });
  const now = db.get('employee', e.id); assert.deepEqual([now.state, now.lwd, db.get('separation', sep.id).state], ['probation', null, 'withdrawn']); assert.equal(db.find('activity', a => a.model === 'employee' && a.record === e.id && a.plan && !a.done).length, 0);
}));
test('H-15 approvals move on when the approver has left', () => S(() => {
  const boss = person({ manager: emp('Priya').id }), e = person({ manager: boss.id }), o = E.create(e.ctx(), 'overtime', { date: '2026-11-10', hours: 1 }); assert.equal(approvalOf('overtime', o.id).steps[0].employee, boss.id);
  E.setState(E.SYSTEM, 'employee', boss.id, 'separated'); assert.equal(approvalOf('overtime', o.id).steps[0].employee, emp('Priya').id); assert.equal(E.resolveApprover('manager', e.id, {}).employee, emp('Priya').id);
}));
test('H-16 a decision that fails leaves the approval as it was', async () => {
  let id; await S(() => { const e = person(); id = approvalOf('overtime', E.create(e.ctx(), 'overtime', { date: '2026-11-10', hours: 1 }).id).id; });
  await assert.rejects(S(() => { E.decide(as('Priya'), id, 'approve'); throw new Error('later step failed'); })); await S(() => assert.deepEqual(db.get('approval', id).steps.map(s => s.state), ['pending', 'waiting']));
});
test('H-17 every reminder of a series is sent', () => S(() => {
  const e = person({ state: 'probation', probation_end: '2026-12-10' }); for (const d of ['2026-11-16', '2026-11-28', '2026-12-05']) day(d + 'T08:00:00', tick); assert.equal(db.find('notification', x => x.user === as('Priya').user.id && x.key?.startsWith(`prob:${e.id}:`)).length, 3);
}));
test('H-18 leave over New Year uses both years', () => S(() => {
  const e = person(), t = type('SL').id; for (const y of [2026, 2027]) db.insert('leave_alloc', { employee: e.id, type: t, days: 2, year: y, kind: 'annual', active: true }); db.insert('leave', { employee: e.id, type: t, from: '2026-12-31', to: '2027-01-02', days: 3, state: 'approved', active: true });
  assert.deepEqual([hr.balance(e.id, t, 2026).remaining, hr.balance(e.id, t, 2027).remaining], [1, 0]);
}));
test('H-19 a used comp-off does not come back when the credit expires', () => S(() => {
  const e = person(), t = type('COMP').id; const credit = (days, expires) => db.insert('leave_alloc', { employee: e.id, type: t, days, year: 2026, kind: 'compoff', expires, active: true }); credit(1, '2026-10-31'); credit(1, '2027-01-31');
  db.insert('leave', { employee: e.id, type: t, from: '2026-10-20', to: '2026-10-20', days: 1, state: 'approved', active: true }); assert.equal(hr.balance(e.id, t, 2026).remaining, 1); assert.equal(hr.balance(e.id, t, 2027).remaining, 1);
}));
test('H-20 leave encashment uses the same day rate at year end and on exit', () => S(() => {
  const e = person(), t = db.one('leave_type', t => t.encashable && t.active !== false); db.insert('leave_alloc', { employee: e.id, type: t.id, days: (t.carry_forward_max || 0) + 2, year: 2026, kind: 'annual', active: true }); rpc.yearEnd(as('Meera'), { year: 2026, commit: true });
  assert.equal(db.one('adjustment', a => a.employee === e.id && a.source === 'year_end').amount, Math.round(2 * pay.dayWage(e, '2026-12-31'))); assert.equal(hr.balance(e.id, t.id, 2026).remaining, 0); rpc.yearEndUndo(as('Meera'), { year: 2026 });
}));
test('H-21 employees cannot verify their own documents', () => S(() => {
  const e = person(), d = E.create(e.ctx(), 'document', { name: 'ID', category: 'identity', status: 'verified' }); assert.equal(d.status, 'pending'); assert.throws(() => E.write(e.ctx(), 'document', d.id, { status: 'verified' }), /Only HR/);
  E.write(as('Meera'), 'document', d.id, { status: 'verified' }); E.write(e.ctx(), 'document', d.id, { expiry: '2030-01-01' }); assert.equal(db.get('document', d.id).status, 'pending');
}));
test('H-22 no field of an offer changes after approval', () => S(() => { const o = db.one('offer', o => o.state === 'accepted'); assert.throws(() => E.write(as('Meera'), 'offer', o.id, { expiry: '2030-01-01' }), /cannot be changed|only be edited/); }));
test('H-23 a night shift is one working day', () => S(() => {
  const sh = db.insert('shift', { name: 'Night', start: '22:00', end: '06:00', weekly_off: ['sun'], active: true }), e = person({ shift: sh.id }); const P = (at, point) => db.insert('punch', { employee: e.id, at, point, flag: 'ok', active: true }); P('2026-11-12T21:55:00', 'in'); P('2026-11-13T06:05:00', 'out');
  const row = d => rpc.dayView(as('Meera'), { date: d, employee: e.id }).rows[0]; assert.deepEqual(row('2026-11-12').intervals, [{ in: '21:55', out: '06:05' }]); assert.equal(row('2026-11-12').minutes, 490); assert.equal(row('2026-11-13').intervals.length, 0);
}));
test('H-24 one overtime claim per date', () => S(() => { const e = person(), d = { date: '2026-11-09', hours: 2 }; E.create(e.ctx(), 'overtime', d); assert.throws(() => E.create(e.ctx(), 'overtime', d), /already an overtime claim/); }));
test('H-25 sorting by a hidden field reveals nothing', () => S(() => { const ids = order => E.list(as('Aisha'), 'employee', { order }).rows.map(r => r.id).filter(id => id !== as('Aisha').emp); assert.deepEqual(ids('ctc desc'), ids('ctc asc')); }));
test('H-26 the person a case is about never handles it', () => S(() => {
  const e = person(), meera = as('Meera').emp, c = E.create(e.ctx(), 'case', { name: 'About HR', kind: 'grievance', respondent: meera }); assert.ok(!c.team.includes(meera) && c.team.length); const lead = E.mkctx(E.userOfEmp(c.team[0]));
  assert.throws(() => rpc.caseTeam(lead, { id: c.id, team: [meera] }), /cannot handle/); assert.throws(() => E.read(as('Meera'), 'case', c.id), /not accessible/);
}));
test('H-27 each cost is counted in one budget, with per-diem', () => S(() => {
  const d = db.insert('department', { name: 'Audit Dept', active: true }).id, e = person({ department: d }); const b = (name, department) => db.insert('budget', { name, year: '2026-27', category: 'travel', amount: 10000, department, state: 'approved', active: true }).id; const own = b('Dept', d), all = b('All', null);
  const before = E.read(as('Meera'), 'budget', all)._actual; const t = db.insert('trip', { employee: e.id, name: 'T', from: '2026-11-02', to: '2026-11-03', per_diem: true, state: 'settled', active: true }); db.insert('expense', { employee: e.id, date: '2026-11-02', kind: 'local', amount: 100, state: 'settled', active: true });
  assert.equal(E.read(as('Meera'), 'budget', own)._actual, 100 + wallet(t).per_diem); assert.equal(E.read(as('Meera'), 'budget', all)._actual, before); assert.match(budgetLeft('travel', d), /of/); db.remove('budget', own); db.remove('budget', all);
}));
test('H-28 a new rate does not change an earlier month', () => S(() => {
  const e = person({ pf_applicable: true }), pf = p => amt(pay.computePayslip(e, p), 'PF'), was = pf('2026-10'); rpc.saveSetting(as('Meera'), { key: 'pf.rate', value: 0.1 }); assert.equal(pf('2026-10'), was); assert.ok(pf('2026-11') < was);
  assert.throws(() => rpc.saveSetting(as('Meera'), { key: 'pf.rate', value: 'ten' }), /number/); assert.throws(() => E.create(as('Meera'), 'setting', { key: 'pf.rate', value: 5 }), /Settings page/); for (const s of db.find('setting', s => s.key === 'pf.rate' && s.effective === '2026-11-16')) db.remove('setting', s.id);
}));
test('H-29 anonymising a candidate clears every copy of who they were', () => S(() => {
  const c = db.insert('candidate', { name: 'Forget Me', email: 'forget@example.com', phone: '1', scorecard: 'Forget Me did well', stage: 'refused', stage_since: '2020-01-01', job: db.all('job')[0].id, active: true }); E.post(as('Meera'), 'candidate', c.id, 'message', 'Called Forget Me'); const o = db.insert('offer', { candidate: c.id, body: 'Dear Forget Me', token: 'tok', state: 'declined', active: true });
  const r = db.insert('retention', { name: 'C', model: 'candidate', months: 12, action: 'anonymise', active: true }); assert.equal(rpc.runRetention(as('Meera'), { id: r.id, commit: true }).count, 1); assert.equal(rpc.runRetention(as('Meera'), { id: r.id }).count, 0);
  assert.ok(!/Forget|forget@/.test(JSON.stringify([db.get('candidate', c.id), db.get('offer', o.id), db.all('message'), db.all('notification')])));
}));

// ---------- medium, the ones where a mistake would go unnoticed ----------
test('M-01 to M-06 payroll locks, expired offers, kept access, approver reading, user without an employee', () => S(() => {
  open('2028-02'); const e = person(), run = E.create(as('Meera'), 'payroll_run', { name: 'x', period: '2028-02', pay_group: e.pay_group }); step('Meera', run, 'lock'); assert.ok(hr.periodLocked('attendance', '2028-02')); step('Meera', run, 'unlock', { reason: 'late data' }); assert.equal(hr.periodLocked('attendance', '2028-02'), false);
  const r2 = makeRun('2026-11', e.pay_group); for (const x of db.get('payroll_run', r2.id).exceptions) step('Meera', r2, 'resolve', { exception: x.id, note: 'ok' }); step('Meera', r2, 'send'); assert.throws(() => step('Meera', r2, 'return', { reason: 'x' }), /permission/);
  const c = db.insert('candidate', { name: 'Late', stage: 'offer', active: true }), o = db.insert('offer', { candidate: c.id, state: 'sent', token: 'late1', expiry: '2026-11-15', active: true }); assert.throws(() => portal('late1', { action: 'accept', consent: true }), /expired/); db.remove('offer', o.id);
  const k = person(); rpc.depart(as('Meera'), { employee: k.id, reason: 'personal', lwd: '2026-11-16', archive: false }); E.setState(E.SYSTEM, 'employee', k.id, 'separated'); assert.equal(db.get('user', k.user).active, true);
  const boss = person({ manager: null }), t = person({ manager: person().id }); const l = E.create(t.ctx(), 'loan', { amount: 1, emi: 1 }); assert.throws(() => E.read(boss.ctx(), 'loan', l.id)); db.insert('approval', { model: 'loan', record: l.id, type: 'loan', state: 'approved', steps: [{ employee: boss.id, state: 'approved' }] }); assert.ok(E.read(boss.ctx(), 'loan', l.id));
}));
test('M-07 and M-08 a stale save is refused and a GET never changes data', () => S(async () => {
  const id = String(person().id), m = as('Meera'); await handle(m, 'PATCH', ['r', 'employee', id], {}, { grade: 'A', _at: null }); db.update('employee', id, { updated_at: '2026-11-16T10:00:00' }); await assert.rejects(handle(m, 'PATCH', ['r', 'employee', id], {}, { grade: 'B', _at: null }), e => e.status === 409);
  await assert.rejects(handle(m, 'GET', ['x', 'readNotifications']), e => e.status === 405); await assert.rejects(handle(m, 'GET', ['r', 'employee', id, 'restore']), e => e.status === 405);
}));
test('M-12, M-13, M-15 to M-17, M-20, M-22, M-24, M-27, M-28, M-30 guards', () => S(async () => {
  const m = as('Meera'), e = person({ state: 'separated', rehire_eligible: false }); assert.throws(() => E.act(m, 'employee', e.id, 'rehire', { reason: 'x' }), /not eligible/); const a = person({ state: 'notice', lwd: '2026-12-30' }); assert.throws(() => E.act(m, 'employee', a.id, 'separate', { reason: 'x' }), /departure first/);
  const p = person(); db.insert('leave_alloc', { employee: p.id, type: type('SL').id, days: 5, year: 2026, kind: 'annual', active: true }); const half = u => { const l = E.create(p.ctx(), 'leave', { type: type('SL').id, from: '2026-11-19', to: '2026-11-19', unit: u }); return E.act(p.ctx(), 'leave', l.id, 'submit'); }; half('first_half'); assert.equal(half('second_half').state, 'to_approve'); assert.throws(() => half('second_half'), /already have time off/);
  assert.match(rpc.leavePreview(p.ctx(), { type: type('SL').id, from: '2026-11-22', to: '2026-11-22', unit: 'first_half' }).hard.join(), /weekly offs/);
  const dev = db.one('device', d => d.key); assert.deepEqual(hr.devicePush(dev.key, [{ user_id: 'zz', at: '2030-01-01T10:00:00' }, { user_id: 'zz', at: 'junk' }]), { saved: 0, duplicates: 0, unmapped: 0, rejected: 2 });
  const pol = db.insert('policy', { name: 'P', body: 'one', state: 'published', ack_required: true, active: true }), acked = () => rpc.myNotices(p.ctx()).find(x => x.model === 'policy' && x.id === pol.id).acked; rpc.acknowledge(p.ctx(), { model: 'policy', id: pol.id }); assert.equal(acked(), true); E.write(m, 'policy', pol.id, { body: 'two' }); assert.equal(acked(), false);
  const ap = E.create(m, 'appraisal', { employee: p.id, goals: [{ goal: 'g', weight: 1 }] }); assert.throws(() => E.write(p.ctx(), 'appraisal', ap.id, { goals: [{ goal: 'g', weight: 1, self: 9 }] }), /1 to 5/);
  const su = as('Anaswer'); await assert.rejects(rpc.userSave(su, { id: su.user.id, name: su.user.name, roles: [], active: true }), /your own/); assert.throws(() => E.archive(su, 'user', su.user.id), /your own/);
  db.update('employee', p.id, { pan: 'AAAAA1111A' }); assert.throws(() => E.write(m, 'employee', a.id, { pan: 'AAAAA1111A' }), /Possible duplicate/);
}));
test('M-09 to M-11, M-19, M-21, M-23, M-25, M-26, M-29, M-31, L-02 and L-03', () => S(async () => {
  const m = as('Meera'), e = person(); const ff = reason => pay.ffCompute({ employee: e.id, lwd: '2026-11-30', short_days: 10, reason }).lines.some(l => l.name.startsWith('Notice shortfall')); assert.deepEqual([ff('personal'), ff('termination')], [true, false]);
  const ob = db.one('onboarding', o => o.name === 'Ajmal N'); assert.throws(() => portal(ob.token, { action: 'details', details: { gender: 'x' } }), /valid value/); portal(ob.token, { action: 'details', details: { ctc: 1, marital: 'single' } }); assert.equal(db.get('onboarding', ob.id).details.ctc, undefined); assert.throws(() => portal(ob.token, { action: 'document', category: 'identity', file: 1 }), /Upload the file again/);
  open('2026-11'); const P = (at, point) => db.insert('punch', { employee: e.id, at, point, flag: 'ok', active: true }); P('2026-11-12T09:00:00', 'in'); const wrong = P('2026-11-12T12:00:00', 'out'); const r = E.create(e.ctx(), 'regularization', { date: '2026-11-12', kind: 'wrong_punch', out_time: '18:00', reason: 'x' }); E.setState({ ...E.SYSTEM, deciding: true }, 'regularization', r.id, 'approved');
  assert.equal(db.get('punch', wrong.id).flag, 'duplicate'); assert.deepEqual(rpc.dayView(m, { date: '2026-11-12', employee: e.id }).rows[0].intervals, [{ in: '09:00', out: '18:00' }]);
  rpc.punch(e.ctx(), { lat: 1, lng: 2 }); assert.equal(db.find('punch', p => p.employee === e.id).at(-1).lat, undefined);
  const t = E.create(e.ctx(), 'ticket', { name: 'Q' }), due = t.sla_due; E.act(m, 'ticket', t.id, 'start'); E.act(m, 'ticket', t.id, 'ask'); day('2026-11-17T16:03:00', () => E.act(e.ctx(), 'ticket', t.id, 'reply')); assert.equal(new Date(db.get('ticket', t.id).sla_due) - new Date(due), 864e5);
  const an = E.create(m, 'announcement', { name: 'Later', publish: '2026-11-18' }); const told = () => db.find('notification', x => x.key === `ann:${an.id}` && x.user === e.user).length; assert.equal(told(), 0); const o = E.create(e.ctx(), 'overtime', { date: '2026-11-05', hours: 1 }); const v = db.insert('visit', { name: 'W', host: e.id, date: '2026-11-16', state: 'awaiting_host', active: true });
  day('2026-11-20T08:00:00', () => { tick(); tick(); }); assert.equal(told(), 1); assert.ok(db.one('notification', x => x.key?.startsWith(`esc:${approvalOf('overtime', o.id).id}:`))); assert.equal(db.get('visit', v.id).state, 'denied');
  const im = rpc.importCommit(m, { model: 'employee', rows: [{ name: '' }, { name: 'Imp One' }, { name: 'Imp One', pan: 'AAAAA1111A' }] }); assert.deepEqual(im.errors.map(x => x.row), [2, 4]); const one = db.one('employee', x => x.name === 'Imp One'); db.insert('leave', { employee: one.id, active: true }); assert.throws(() => rpc.importRollback(m, { batch: im.batch }), /already used/);
  const as1 = db.insert('asset', { name: 'L', employee: e.id, state: 'issued', active: true }); E.act(m, 'asset', as1.id, 'repair'); assert.equal(db.get('asset', as1.id).employee, null);
  const s = pay.computePayslip({ ...e, ctc: 500001 }, '2026-11'); assert.equal(s.lines.filter(l => l.kind === 'earning').reduce((a, l) => a + l.amount, 0), Math.round(500001 / 12));
}));
test('M-06, M-14 and L-04 budget by a second Super Admin, confirmation letter, tax certificate', () => S(() => {
  const su2 = person({ roles: ['su'] }), b = E.create(as('Anaswer'), 'budget', { name: 'Own', year: '2026-27', category: 'travel', amount: 1 }); let ap = approvalOf('budget', b.id); if (!ap) { E.act(as('Anaswer'), 'budget', b.id, 'submit'); ap = approvalOf('budget', b.id); }
  assert.throws(() => E.decide(as('Anaswer'), ap.id, 'approve'), /own request|not waiting/); E.decide(su2.ctx(), ap.id, 'approve'); assert.equal(db.get('budget', b.id).state, 'approved');
  if (!db.one('template', t => t.kind === 'confirmation' && t.state === 'published')) db.insert('template', { name: 'Confirmation', kind: 'confirmation', body: 'Dear {{name}}', state: 'published', active: true });
  const e = person({ state: 'probation', probation_end: '2026-11-01' }), docs = () => db.find('letter', l => l.employee === e.id && l.kind === 'confirmation').length, was = docs(); E.act(as('Meera'), 'employee', e.id, 'confirm'); assert.equal(docs(), was + 1);
  let err; try { rpc.taxCertificate(e.ctx(), { employee: e.id }); } catch (x) { err = x; } assert.ok(!err || err.status < 500, String(err));
}));
