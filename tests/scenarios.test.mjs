// PRD 16.1 and 16.3 acceptance scenarios, run against the real rules with an in-memory store.
process.env.HRMS_BACKEND = 'memory';
process.env.HRMS_NOW = '2026-11-16T16:03:00'; // Monday, as in the PRD mockups
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
const db = await import('../lib/server/db.js');
const E = await import('../lib/server/engine.js');
const { rpc, handle } = await import('../lib/server/api.js');
const { seedAll } = await import('../lib/server/seed.js');
const hr = await import('../lib/server/hr.js');
const { wageShare } = await import('../lib/server/payroll.js');
const { tick } = await import('../lib/server/platform.js');
const M = await import('../lib/server/models.js');

const S = fn => db.withStore(fn);
const as = name => E.mkctx(db.one('user', u => u.name.startsWith(name)));
const emp = name => db.one('employee', e => e.name.startsWith(name));
const type = code => db.one('leave_type', t => t.code === code);
before(async () => { await db.reserve(12000); await S(() => seedAll()); });

test('leave over balance is blocked with the PRD message', () => S(() => {
  const r = emp('Rahul'); const b = hr.balance(r.id, type('CL').id, 2026); const avail = b.remaining - b.pending;
  db.insert('leave_alloc', { employee: r.id, type: type('CL').id, days: 2 - avail, year: 2026, kind: 'adjust', active: true }); // leave exactly 2
  const p = rpc.leavePreview(as('Rahul'), { type: type('CL').id, from: '2026-12-01', to: '2026-12-03', unit: 'full' });
  assert.equal(p.hard[0], 'Only 2 days available. Use LWP for the remaining day or change dates.');
  const l = E.create(as('Rahul'), 'leave', { type: type('CL').id, from: '2026-12-01', to: '2026-12-03' });
  assert.throws(() => E.act(as('Rahul'), 'leave', l.id, 'submit'), /Only 2 days available/);
}));
test('sandwich rule: Friday to Monday counts 4 days', () => S(() => {
  const p = rpc.leavePreview(as('Midhun'), { type: type('CL').id, from: '2026-12-04', to: '2026-12-07', unit: 'full' });
  assert.equal(p.days, 4); assert.equal(p.policy, 'Casual Leave'); assert.equal(p.sandwich, true);
  assert.equal(rpc.leavePreview(as('Midhun'), { type: type('SL').id, from: '2026-12-04', to: '2026-12-07', unit: 'full' }).days, 3); // no sandwich: Fri, Sat, Mon
}));
test('correction approved after lock leaves October unchanged and creates a November arrear', () => S(() => {
  const a = emp('Aisha'); const before = db.find('punch', p => p.employee === a.id && p.at.startsWith('2026-10-28')).length;
  assert.ok(hr.periodLocked('attendance', '2026-10'));
  const r = E.create(as('Aisha'), 'regularization', { date: '2026-10-28', kind: 'missed_punch', out_time: '18:30', reason: 'Missed exit punch' });
  E.decide(as('Priya'), db.one('approval', x => x.record === r.id).id, 'approve');
  assert.equal(db.get('regularization', r.id).state, 'approved');
  assert.equal(db.find('punch', p => p.employee === a.id && p.at.startsWith('2026-10-28')).length, before);
  const adj = db.one('adjustment', x => x.source === `regularization:${r.id}`);
  assert.equal(adj.period, '2026-11'); assert.equal(adj.kind, 'arrear'); assert.match(adj.note, /28 Oct 2026/);
}));
test('payroll: high-severity exceptions block the checker step; maker cannot be checker', () => S(() => {
  const run = db.one('payroll_run', r => r.period === '2026-10'); const sneha = as('Meera');
  assert.equal(run.state, 'review');
  const checks = run.exceptions.map(x => x.check);
  assert.ok(checks.includes('Recovery carried forward'), checks.join()); assert.ok(checks.includes('Wage rule check')); assert.ok(checks.some(c => c.startsWith('Variance')), checks.join());
  assert.throws(() => rpc.payrollStep(sneha, { id: run.id, action: 'send' }), /high-severity/);
  assert.throws(() => rpc.payrollStep(sneha, { id: run.id, action: 'resolve', exception: 1 }), /requires a note/);
  for (const x of run.exceptions.filter(x => x.severity === 'high')) rpc.payrollStep(sneha, { id: run.id, action: 'resolve', exception: x.id, note: 'Checked with Finance Head' });
  rpc.payrollStep(sneha, { id: run.id, action: 'send' });
  assert.throws(() => rpc.payrollStep(sneha, { id: run.id, action: 'approve' }), /Checker must be a different user/);
  rpc.payrollStep(as('Anaswer'), { id: run.id, action: 'approve' });
  assert.equal(db.get('payroll_run', run.id).state, 'approved');
}));
test('wage rule and tax forms are configuration-driven', () => S(() => {
  assert.ok(wageShare(db.one('structure', s => s.name.startsWith('Grade F1'))) < 0.5);
  assert.ok(wageShare(db.one('structure', s => s.name.startsWith('Standard'))) >= 0.5);
  assert.equal(rpc.taxCertificate(as('Rahul'), { tax_year: '2026-27' }).form, 'Form 130');
  assert.equal(rpc.taxCertificate(as('Rahul'), { tax_year: '2025-26' }).form, 'Form 16');
}));
test('attendance pairing never infers time; offline reader shows pending sync, not missing', () => S(() => {
  const P = (t, point) => ({ at: `2026-11-12T${t}:00`, point });
  const d = hr.pairDay([P('09:00', 'in'), P('12:30', 'in'), P('18:00', 'out')], '2026-11-12');
  assert.deepEqual(d.intervals, [{ in: '12:30', out: '18:00' }]); assert.equal(d.minutes, 330); assert.deepEqual(d.exceptions, ['Missing exit after 09:00']);
  const open = hr.pairDay([{ at: '2026-11-16T09:12:00', point: 'in' }], '2026-11-16'); assert.equal(open.open, '09:12'); assert.equal(open.minutes, 0);
  const tx = db.one('device', x => x.name === 'Thrissur exit'); assert.equal(hr.deviceOnline(tx), false);
  const n = emp('Nimmy'); for (const p of db.find('punch', p => p.employee === n.id && p.at.startsWith('2026-11-13') && p.point === 'out')) db.remove('punch', p.id);
  const row = rpc.dayView(as('Meera'), { date: '2026-11-13' }).rows.find(r => r.id === n.id);
  assert.equal(row.note, 'Exit pending sync (device offline)'); assert.equal(row.exceptions.length, 0);
  const v = rpc.dayView(as('Meera'), { location: db.one('location', l => l.name === 'Kochi HQ').id });
  assert.ok(v.kpis.inside > 0); assert.equal(v.kpis.devices, 3);
  tick(); assert.ok(db.one('notification', x => x.event === 'device' && x.title === 'Attendance device offline'));
}));
test('a scheduled transfer applies on its effective date and is written to chatter', async () => {
  let id, mgr;
  await S(() => { const m = emp('Midhun'); id = m.id; mgr = m.manager; assert.equal(E.read(as('Meera'), 'employee', id)._upcoming.length, 1); });
  process.env.HRMS_NOW = '2026-12-01T08:00:00';
  await S(() => { tick(); const m = db.get('employee', id); assert.equal(m.manager, emp('Rahul').id); assert.notEqual(m.manager, mgr);
    assert.ok(db.find('message', x => x.model === 'employee' && x.record === id).some(x => /Manager: Priya Mathew → Rahul Menon/.test(x.body) && /Effective from: 01 Dec 2026/.test(x.body))); });
  process.env.HRMS_NOW = '2026-11-16T16:03:00';
});
test('access: least privilege, masking, segregation of duties', () => S(async () => {
  const rahul = as('Rahul'), neha = as('Meera'), anjali = as('Anjali'), priya = as('Priya');
  const mine = E.read(rahul, 'employee', emp('Rahul').id); const other = E.read(rahul, 'employee', emp('Aisha').id);
  assert.match(mine.bank_account, /^•••• \d{4}$/); assert.equal(other.bank_account, undefined); assert.equal(other.ctc, undefined); assert.equal(other.dob, undefined); assert.ok(other.work_email);
  assert.ok(E.list(rahul, 'payslip').rows.every(p => p.employee === emp('Rahul').id && p.published));
  assert.equal(E.list(rahul, 'leave').rows.some(l => l.employee !== emp('Rahul').id && !rahul.team.has(l.employee)), false);
  assert.equal(E.list(anjali, 'employee').rows.filter(r => r.id !== emp('Anjali').id).some(r => r.ctc !== undefined || r.dob !== undefined), false);
  assert.equal(E.list(anjali, 'payslip').rows.some(p => p.employee !== emp('Anjali').id), false);
  assert.throws(() => E.write(neha, 'employee', emp('Meera').id, { job_title: 'HR Head' }), /cannot change your own/);
  assert.throws(() => E.write(rahul, 'employee', emp('Aisha').id, { job_title: 'x' }), /not allowed/);
  const own = E.create(priya, 'leave', { type: type('SL').id, from: '2026-12-10', to: '2026-12-10' }); E.act(priya, 'leave', own.id, 'submit');
  const ap = db.one('approval', a => a.record === own.id); assert.equal(E.myStep(priya, ap), -1); assert.throws(() => E.decide(priya, ap.id, 'approve'), /own request|not waiting/);
  assert.throws(() => E.decide(neha, ap.id, 'override', 'x'), /Super Admin/);
  assert.equal(rpc.reveal(neha, { model: 'employee', id: emp('Aisha').id, field: 'bank_account' }).value.length > 8, true);
  assert.throws(() => rpc.reveal(rahul, { model: 'employee', id: emp('Aisha').id, field: 'bank_account' }), /not allowed|Not found/);
  const me = await handle(rahul, 'GET', ['me']); assert.equal(me.can.leave, true); assert.equal(me.can.payroll_run, false);
}));
test('approval flow: two levels, refuse needs remarks, leave reaches Approved', () => S(() => {
  const l = db.one('leave', x => x.employee === emp('Midhun').id && x.state === 'to_approve'); const ap = db.one('approval', a => a.record === l.id);
  assert.equal(ap.steps.length, 2); assert.throws(() => E.decide(as('Priya'), ap.id, 'refuse', ''), /Remarks are required/);
  assert.throws(() => E.decide(as('Meera'), ap.id, 'approve'), /not waiting for you/);
  E.decide(as('Priya'), ap.id, 'approve'); assert.equal(db.get('leave', l.id).state, 'second');
  E.decide(as('Meera'), ap.id, 'approve'); assert.equal(db.get('leave', l.id).state, 'approved');
  assert.ok(db.one('notification', n => n.title === 'Leave request approved'));
}));
test('import: validation preview, error rows, rollback', () => S(() => {
  const neha = as('Meera'); const rows = [{ name: 'Test Person', work_email: 'test.person@gteceducation.com', department: 'Academics', joining: '01/11/2026', ctc: '3,60,000' }, { name: '', department: 'Nowhere', joining: 'soon' }];
  const p = rpc.importPreview(neha, { model: 'employee', rows }); assert.equal(p.valid, 1); assert.equal(p.errors.length, 1); assert.ok(p.errors[0].messages.length >= 3);
  const r = rpc.importCommit(neha, { model: 'employee', rows }); assert.equal(r.imported, 1); const e = db.one('employee', x => x.name === 'Test Person'); assert.match(e.employee_code, /^GT-EMP-\d{5}$/); assert.equal(e.joining, '2026-11-01');
  rpc.importRollback(neha, { batch: r.batch }); assert.equal(db.one('employee', x => x.name === 'Test Person'), undefined);
}));
test('recruitment to onboarding: accepted offer creates the joiner without retyping', () => S(() => {
  const j = db.one('onboarding', o => o.name === 'Ajmal N'); const e = db.get('employee', j.employee);
  assert.equal(e.state, 'pre_joining'); assert.equal(e.ctc, 408000); assert.ok(db.one('document', d => d.employee === e.id && d.category === 'offer'));
  rpc.onboardingTransfer(as('Meera'), { id: j.id }); assert.equal(db.get('employee', e.id).pan, 'BKLPN4821M');
  assert.throws(() => E.create(as('Meera'), 'candidate', { name: 'Dup', job: db.get('candidate', j.candidate).job, email: 'ajmal@example.com' }), /already applied/);
}));

test('"$me" matches nothing for a user without an employee record', () => S(() => {
  const su = as('Anaswer'); assert.equal(su.emp ?? null, null);
  const unassigned = { id: -5, employee: null };
  assert.equal(E.match(su, 'asset', unassigned, [['employee', '=', '$me']]), false);
  assert.equal(rpc.myTimeOff(su).types.length, 0);
}));

test('six roles: HR does everything HR, Super Admin makes the big approvals', () => S(async () => {
  const { ROLES } = M; assert.deepEqual(Object.keys(ROLES).sort(), ['ac', 'dm', 'em', 'hr', 'rs', 'su']);
  const meera = as('Meera'), su = as('Anaswer');
  for (const r of ['hh', 'ho', 'rc', 'pf']) assert.ok(meera.roles.has(r), r); // one HR person covers HR, recruitment and payroll
  assert.ok(!meera.roles.has('mg')); assert.ok(su.roles.has('mg'));
  assert.ok(as('Rajesh').roles.has('dm')); // has direct reports, so manages a team without the role ticked
  assert.ok(!as('Rahul').roles.has('dm') || db.find('employee', e => e.manager === emp('Rahul').id).length > 0);
  // payroll: HR prepares and pays, only the Super Admin can be the checker
  const checkerRun = db.insert('payroll_run', { name: 'Test run', period: '2026-12', state: 'checker', maker: su.user.id, exceptions: [], totals: {} });
  assert.throws(() => rpc.payrollStep(meera, { id: checkerRun.id, action: 'approve' }), /permission/);
  // HR's own leave of 2+ days: manager first, then the Super Admin instead of HR approving it
  const l = E.create(meera, 'leave', { type: type('LWP').id, from: '2027-01-11', to: '2027-01-12' }); E.act(meera, 'leave', l.id, 'submit');
  const ap = db.one('approval', a => a.record === l.id && a.model === 'leave');
  assert.equal(ap.steps.at(-1).role, 'mg'); assert.equal(ap.steps.at(-1).label, 'Super Admin');
  // old role codes can no longer be granted
  await assert.rejects(async () => rpc.userSave(su, { name: 'X', login: 'x.test@gteceducation.com', password: 'longenough', roles: ['pf'] }), /Unknown role/);
}));

test('eSSL X990 (ADMS iclock) push: parsed, matched by serial and PIN, duplicates skipped', () => S(() => {
  const dev = db.one('device', d => d.serial); const e = db.one('employee', x => x.device_user_id);
  const log = `${e.device_user_id}\t2026-11-16 09:01:05\t0\t1\t0\t0\r\n${e.device_user_id}\t2026-11-16 18:02\t1\t1\n${e.device_user_id}\t2026-11-16 18:02\t1\t1\nnot a punch\n`;
  assert.deepEqual(hr.parseAttlog(log).map(p => [p.at, p.point]), [['2026-11-16T09:01:05', 'in'], ['2026-11-16T18:02:00', 'out'], ['2026-11-16T18:02:00', 'out']]);
  assert.deepEqual(hr.iclockPush(dev.serial, log), { saved: 2, duplicates: 1, unmapped: 0 });
  assert.equal(hr.iclockPush(dev.serial, log).saved, 0); // the terminal resends after a lost OK: nothing doubles
  assert.throws(() => hr.iclockPush('SOMEONE-ELSES', log), /Unknown device serial/);
}));

test('an employee adds documents only to their own record', () => S(() => {
  assert.throws(() => E.create(as('Aisha'), 'document', { name: 'Aadhaar', employee: emp('Suresh').id }), /only create this for yourself/);
  assert.equal(E.create(as('Aisha'), 'document', { name: 'Aadhaar', employee: emp('Aisha').id }).employee, emp('Aisha').id);
}));
