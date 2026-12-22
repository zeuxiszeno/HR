// Paths where a mistake costs money or stops the app (pre-production audit, finding 17).
process.env.HRMS_BACKEND = 'memory';
process.env.HRMS_NOW = '2026-11-16T16:03:00';
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const db = await import('../lib/server/db.js');
const E = await import('../lib/server/engine.js');
const { rpc, handle } = await import('../lib/server/api.js');
const { seedAll, seedConfig } = await import('../lib/server/seed.js');
const hr = await import('../lib/server/hr.js');
const { computePayslip, ffCompute } = await import('../lib/server/payroll.js');

const S = fn => db.withStore(fn);
const as = name => E.mkctx(db.one('user', u => u.name.startsWith(name)));
const emp = name => db.one('employee', e => e.name.startsWith(name));
const line = (slip, code) => slip.lines.filter(l => l.code === code).reduce((s, l) => s + l.amount, 0);
const drain = () => { globalThis.__hrms.ids.length = 0; };
before(async () => { await db.reserve(12000); await S(() => seedAll()); });

/** Take a run to paid, clearing whatever exceptions it raises. */
function pay(run) {
  const step = (who, action, extra = {}) => rpc.payrollStep(as(who), { id: run.id, action, ...extra });
  for (const x of db.get('payroll_run', run.id).exceptions) step('Meera', 'resolve', { exception: x.id, note: 'ok' });
  step('Meera', 'send'); step('Anaswer', 'approve'); step('Meera', 'pay');
}
const newRun = period => { const run = E.create(as('Meera'), 'payroll_run', { name: period, period, pay_group: 'Kerala entity' }); for (const action of ['lock', 'compute']) rpc.payrollStep(as('Meera'), { id: run.id, action }); return run; };
const slipOf = (run, e) => db.one('payslip', p => p.run === run.id && p.employee === e.id);

test('pay, reopen, recompute and pay again deducts one EMI', () => S(() => {
  const loan = db.one('loan', l => l.state === 'active'), e = db.get('employee', loan.employee); const start = loan.balance;
  const run = newRun('2026-11'); const net = slipOf(run, e).net; pay(run);
  assert.equal(db.get('loan', loan.id).balance, start - loan.emi);
  rpc.payrollStep(as('Anaswer'), { id: run.id, action: 'reopen', reason: 'Wrong overtime' });
  assert.equal(db.get('loan', loan.id).balance, start);
  rpc.payrollStep(as('Meera'), { id: run.id, action: 'compute' }); assert.equal(slipOf(run, e).net, net); pay(run);
  assert.equal(db.get('loan', loan.id).balance, start - loan.emi);
}));
test('reopening a run that closed the loan opens the loan again', () => S(() => {
  const loan = db.one('loan', l => l.state === 'active'); db.update('loan', loan.id, { balance: 3000 });
  const run = newRun('2026-12'); pay(run); assert.equal(db.get('loan', loan.id).state, 'closed');
  rpc.payrollStep(as('Anaswer'), { id: run.id, action: 'reopen', reason: 'x' });
  assert.deepEqual([db.get('loan', loan.id).state, db.get('loan', loan.id).balance], ['active', 3000]);
}));
test('a leaver is paid the last month once: by the regular run if it was paid, else by the settlement', () => S(() => {
  const e = emp('Lakshmi'); const sep = rpc.depart(as('Meera'), { employee: e.id, reason: 'better_opportunity', lwd: '2027-01-10' });
  assert.equal(ffCompute(sep).slip.days_paid, 10); // nothing paid for January yet
  db.update('employee', e.id, { state: 'separated' });
  const slip = slipOf(newRun('2027-01'), e); assert.equal(slip.days_paid, 10);
  assert.ok(slipOf(newRun('2026-08'), e)); // an earlier month still includes someone who left later
}));
test('TDS follows the projected year, not twelve times the CTC', () => S(() => {
  const e = { ...emp('Aisha'), ctc: 2400000, lwd: null }; const mk = (joining, period) => line(computePayslip({ ...e, id: -1, joining }, period), 'TDS');
  // 24 L, new regime: (24 L - 75,000) = 20,000 + 40,000 + 60,000 + 80,000 + 81,250 tax + 4% cess = 292,500 a year
  assert.equal(mk('2020-01-01', '2026-04'), 24375);
  assert.equal(mk('2020-01-01', '2026-12'), 24375); // go-live mid-year: earlier months count as already taxed
  assert.equal(line(computePayslip({ ...e, id: -1, ctc: 1200000, joining: '2026-10-01' }, '2026-10'), 'TDS'), 0); // 6 L in the year: under the rebate
  // the year's deductions add up to the year's tax when the salary changes half way
  const id = db.insert('employee', { ...e, joining: '2020-01-01', ctc: 1800000 }).id; let total = 0, income = 0;
  for (const [i, period] of ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'].entries()) {
    if (i === 6) db.update('employee', id, { ctc: 2400000 });
    const s = computePayslip(db.get('employee', id), period, { id: -10 - i }); db.insert('payslip', { ...s, run: -10 - i, published: true, active: true }); total += line(s, 'TDS'); income += s.gross;
  }
  assert.ok(Math.abs(income - 2100000) < 50); assert.ok(Math.abs(total - (200000 + 0.25 * (2025000 - 2000000)) * 1.04) < 50, String(total)); // 21 L less 75,000
  db.remove('employee', id);
}));
test('large requests reserve their record ids: 1,000-row import, payroll, terminal upload', async () => {
  drain();
  const rows = Array.from({ length: 1000 }, (_, i) => ({ name: `Bulk ${i}`, work_email: `bulk${i}@example.com`, department: 'Academics', joining: '2026-01-05', ctc: 300000 }));
  const r = await S(() => handle(as('Meera'), 'POST', ['x', 'importCommit'], {}, { model: 'employee', rows })); assert.equal(r.imported, 1000, JSON.stringify(r.errors.slice(0, 2)));
  drain();
  await S(async () => { const run = E.create(as('Meera'), 'payroll_run', { name: 'All', period: '2027-02' }); for (const action of ['lock', 'compute']) await handle(as('Meera'), 'POST', ['x', 'payrollStep'], {}, { id: run.id, action }); pay(run); assert.ok(db.find('payslip', p => p.run === run.id).length > 1000); });
  const dev = await S(() => db.one('device', d => d.serial)); drain();
  const log = Array.from({ length: 20000 }, (_, i) => `${i % 50}\t2026-0${1 + (i % 9)}-1${i % 10} ${db.pad(i % 24)}:${db.pad(i % 60)}:${db.pad((i / 400) | 0)}\t0\t1`).join('\n');
  const p = await S(async () => { await db.reserve(20100); return hr.iclockPush(dev.serial, log); }); assert.equal(p.saved + p.duplicates, 20000);
});
test('a failed request undoes what it did outside the database', async () => {
  let undone = 0; await assert.rejects(S(() => { db.onFail(async () => { undone++; }); throw new Error('no'); })); assert.equal(undone, 1);
  await S(() => { db.onFail(async () => { undone++; }); }); assert.equal(undone, 1);
});
test('an offline check-in keeps the server time and is flagged', () => S(() => {
  const ctx = as('Deepak'); const last = () => db.find('punch', p => p.employee === ctx.emp).at(-1);
  rpc.punch(ctx, { at: '2026-11-16T09:00:00' }); assert.deepEqual([last().at, last().offline_at, last().flag], ['2026-11-16T16:03:00', '2026-11-16T09:00:00', 'review']);
  assert.ok(rpc.dayView(as('Meera')).rows.find(r => r.id === ctx.emp).exceptions.some(x => /Offline check-in from 16 Nov 09:00/.test(x)));
  rpc.punch(ctx, { at: '2026-11-16T16:01:00' }); assert.equal(last().flag, 'ok');
  assert.equal(hr.pairDay([{ at: '2026-11-16T08:00:00', offline_at: '2026-11-15T09:00:00', point: 'in', flag: 'review' }], '2026-11-16').open, null); // yesterday's capture is not presence today
  for (const l of db.find('period_lock', l => l.period === '2026-11')) db.remove('period_lock', l.id); // locked by the payroll tests above
  const r = E.create(ctx, 'regularization', { date: '2026-11-16', kind: 'missed_punch', in_time: '09:00', reason: 'No signal' }); E.setState(E.SYSTEM, 'regularization', r.id, 'approved');
  assert.equal(db.find('punch', p => p.employee === ctx.emp && p.flag === 'review').length, 0);
}));
test('bank file cells cannot start a spreadsheet formula', () => S(() => {
  const run = db.one('payroll_run', r => r.state === 'paid'); const e = db.get('employee', db.one('payslip', p => p.run === run.id && p.net > 0).employee); db.update('employee', e.id, { name: '=1+1' });
  assert.match(rpc.bankFile(as('Meera'), { id: run.id }).csv, /"'=1\+1"/); db.update('employee', e.id, { name: e.name });
}));
test('bulk action on an unknown record type is a clean 404', () => S(() => assert.rejects(handle(as('Meera'), 'POST', ['bulk'], {}, { model: 'nope', ids: [1], op: 'archive' }), e => e.status === 404)));
test('terminal pushes are accepted only from the listed IPs, and never by default in production', () => {
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'production';
  try {
    assert.equal(hr.iclockAllowed('203.0.113.7'), false);
    process.env.ICLOCK_ALLOWED_IPS = '203.0.113.7'; assert.equal(hr.iclockAllowed('::ffff:203.0.113.7'), true); assert.equal(hr.iclockAllowed('203.0.113.7, 198.51.100.1'), false); // the client wrote the first entry
  } finally { delete process.env.ICLOCK_ALLOWED_IPS; if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env; }
});
test('the clock is India time on a UTC host', () => {
  const env = { ...process.env, TZ: 'UTC' }; delete env.HRMS_NOW;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const db = await import(${JSON.stringify(new URL('../lib/server/db.js', import.meta.url).href)}); console.log(db.now(), new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 19), new Date().getTimezoneOffset())`], { env, encoding: 'utf8' }).trim().split(' ');
  assert.equal(out[2], '0'); assert.ok(Math.abs(Date.parse(out[0]) - Date.parse(out[1])) <= 2000, out.join(' '));
});
test('configuration seed has no people, users or sample statutory numbers', async () => {
  db.resetStore();
  await S(async () => { await db.reserve(1000); seedConfig(); for (const m of ['employee', 'user', 'payslip', 'leave', 'device', 'candidate']) assert.equal(db.all(m).length, 0, m); assert.equal(db.all('entity')[0].pan, undefined); for (const m of ['leave_type', 'structure', 'workflow', 'template', 'holiday', 'plan', 'setting']) assert.ok(db.all(m).length, m); });
});
