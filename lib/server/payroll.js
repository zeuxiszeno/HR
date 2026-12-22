// Payroll and compensation (FR-04, FR-27). Every rate, ceiling, slab and form name comes from
// effective-dated settings (PRD 3.4): nothing statutory is hardcoded. The seeded values are
// "proposed" starting points and must be validated by the payroll and legal advisers (PRD 15).
import * as db from './db.js';
import { now, today, addDays, diffDays } from './db.js';
import { hooks, fail, SYSTEM, display, post, notify, setState, canRead, create } from './engine.js';
import { need, S, inr, dmy, isWorking, pairDay, workday, periodLocked, balance, endNotice, activeEmps, launchPlan, issueLetter } from './hr.js';

export const rpc = {};
const r0 = n => Math.round(n);
const dim = period => new Date(+period.slice(0, 4), +period.slice(5), 0).getDate();
const monthEnd = period => `${period}-${dim(period)}`;
const prev = period => { const d = new Date(+period.slice(0, 4), +period.slice(5) - 2, 1); return `${d.getFullYear()}-${db.pad(d.getMonth() + 1)}`; };

/** Monthly amounts for a structure at a given annual CTC. */
export function breakup(structure, ctc) {
  const monthly = (ctc || 0) / 12; const out = []; let basic = 0, used = 0;
  for (const c of structure?.components || []) {
    if (c.kind === 'deduction') continue;
    let amt = c.calc === 'pct_ctc' ? (monthly * c.value) / 100 : c.calc === 'pct_basic' ? (basic * c.value) / 100 : c.calc === 'fixed' ? c.value : 0;
    if (c.calc === 'balance') amt = Math.max(0, monthly - used);
    if (c.code === 'BASIC') basic = amt;
    used += amt; out.push({ code: c.code, name: c.name, amount: amt, wage: !!c.wage });
  }
  return out;
}
/** FR-04.6 / BR-13: wages (basic + DA + retaining allowance) as a share of total remuneration. */
export function wageShare(structure, ctc = 600000) {
  const b = breakup(structure, ctc); const total = b.reduce((s, c) => s + c.amount, 0);
  return total ? Math.round((b.filter(c => c.wage).reduce((s, c) => s + c.amount, 0) / total) * 1e4) / 1e4 : 0;
}
hooks.structure = { compute: s => { const share = wageShare(s); return { _wage_share: Math.round(share * 100), _wage_ok: share >= S('wage.min_share', 0.5) }; } };

function slabTax(taxable, slabs) { let tax = 0, lower = 0; for (const s of slabs) { const upto = s.upto ?? Infinity; if (taxable > lower) tax += (Math.min(taxable, upto) - lower) * s.rate; lower = upto; } return tax; }
/** Old regime house rent relief: the lowest of HRA received, rent above 10% of basic, and a share of basic. */
function hraExempt(e, dec, cfg, annualGross, on) {
  if (!(dec?.hra_rent > 0)) return 0;
  const p = payOn(e, on); const b = breakup(db.get('structure', p.structure), p.ctc); const year = p.ctc ? 12 * Math.min(1, annualGross / p.ctc) : 0;
  const basic = b.filter(c => c.wage).reduce((s, c) => s + c.amount, 0) * year, hra = b.filter(c => c.code === 'HRA').reduce((s, c) => s + c.amount, 0) * year;
  return Math.max(0, Math.min(hra, dec.hra_rent - 0.1 * basic, basic * (cfg.hra_pct ?? 0.4))); // 40% outside the metros
}
/** The verified declaration of that tax year decides the regime; without one, the employee record does. */
const declared = (e, y) => db.find('declaration', d => d.employee === e.id && d.state === 'verified' && String(d.tax_year).trim().startsWith(String(y))).at(-1);
const regimeOf = (e, y) => declared(e, y)?.regime || e.tax_regime || 'new';
function annualTax(e, annualGross, y, on) {
  const regime = regimeOf(e, y); const cfg = S(`tds.${regime}`, null, on); if (!cfg) return 0;
  const dec = declared(e, y);
  const extra = regime === 'old' && dec ? Math.min(dec.section_80c || 0, cfg.cap_80c || 150000) + (dec.other || 0) + hraExempt(e, dec, cfg, annualGross, on) : 0;
  const taxable = Math.max(0, annualGross - (cfg.standard_deduction || 0) - extra);
  if (taxable <= (cfg.rebate_upto || 0)) return 0;
  return slabTax(taxable, cfg.slabs) * (1 + (cfg.cess || 0));
}
const taxableOf = lines => lines.filter(l => l.kind === 'earning' && !l.nontax).reduce((s, l) => s + l.amount, 0);
/** Tax on the projected year (paid so far + this month + months still to come), less TDS already deducted, spread over the months left. */
function monthlyTds(e, period, run, taxableNow, extraOnly) {
  const y = +period.slice(0, 4) - (+period.slice(5) < 4 ? 1 : 0); const months = Array.from({ length: 12 }, (_, i) => `${y + (i > 8 ? 1 : 0)}-${db.pad(((i + 3) % 12) + 1)}`); // April to March
  const starts = m => (e.joining > m + '-01' ? e.joining : m + '-01');
  const worked = m => { const to = e.lwd && e.lwd < monthEnd(m) ? e.lwd : monthEnd(m); return Math.max(0, diffDays(starts(m), to) + 1) / dim(m); };
  const income = ms => ms.reduce((s, m) => s + worked(m) * ((payOn(e, starts(m)).ctc || 0) / 12), 0);
  const slips = db.find('payslip', p => p.employee === e.id && p.published && p.run !== run?.id && p.period >= months[0] && p.period <= period);
  const salaried = m => slips.some(p => p.period === m && p.kind !== 'off_cycle');
  const ahead = months.filter(m => m > period && worked(m) > 0);
  // shortcut: months worked but not paid in this app (go-live during a tax year) count at the current CTC with their share of the tax already deducted; import real year-to-date figures if they differ
  const elsewhere = income(months.filter(m => m < period && !salaried(m)));
  const paidSoFar = slips.reduce((s, p) => s + taxableOf(p.lines), 0); const on = monthEnd(period);
  if (extraOnly) { const base = paidSoFar + elsewhere + income(ahead) + (salaried(period) ? 0 : income([period])); return Math.max(0, annualTax(e, base + taxableNow, y, on) - annualTax(e, base, y, on)); } // only the tax this extra payment causes
  const total = paidSoFar + taxableNow + elsewhere + income(ahead);
  const tax = total ? annualTax(e, total, y, on) * (1 - elsewhere / total) : 0;
  const deducted = slips.reduce((s, p) => s + p.lines.filter(l => l.code === 'TDS').reduce((a, l) => a + l.amount, 0), 0);
  return Math.max(0, tax - deducted) / (ahead.length + 1);
}
// ---------- pay by date ----------
const payChanges = e => db.find('change', c => c.employee === e.id && ['applied', 'scheduled'].includes(c.state) && ('ctc' in c.values || 'structure' in c.values)).sort((a, b) => (a.effective === b.effective ? a.id - b.id : a.effective < b.effective ? -1 : 1));
/** CTC and structure on a date, from the dated changes. Months already paid at the old rate keep it: the difference went out as an arrear. */
export function payOn(e, date) {
  const cs = payChanges(e); const month = date.slice(0, 7);
  const at = k => { const mine = cs.filter(c => k in c.values); const on = mine.filter(c => c.effective <= date && !(c.settled || []).includes(month)).at(-1);
    if (on) return on === mine.filter(c => c.state === 'applied').at(-1) ? e[k] : on.values[k]; // the last applied value is the one on the employee record
    const next = mine.find(c => c.state === 'applied' && c.old && k in c.old); return next ? next.old[k] : e[k]; };
  return { ctc: at('ctc'), structure: at('structure') };
}
/** The month cut where pay changes, so each part is paid at its own rate. */
function segments(e, start, end) {
  if (end < start) return [];
  const cuts = [start, ...new Set(payChanges(e).map(c => c.effective).filter(d => d > start && d <= end))];
  return cuts.map((from, i) => ({ from, to: cuts[i + 1] ? addDays(cuts[i + 1], -1) : end, ...payOn(e, from) }));
}
const wagesOn = (e, date) => { const p = payOn(e, date); return breakup(db.get('structure', p.structure), p.ctc).filter(c => c.wage).reduce((s, c) => s + c.amount, 0); };
/** One working day of wages (basic + DA): the rate for leave encashment, at year end and on exit. */
export const dayWage = (e, date) => wagesOn(e, date) / 26;
/** One calendar day of full pay: what a day of leave without pay takes off. */
export const dayGross = (e, date) => (payOn(e, date).ctc || 0) / 12 / dim(date.slice(0, 7));
const overtimePay = (e, o) => (wagesOn(e, o.date) / (26 * 8)) * o.hours * S('overtime.multiplier', 2, o.date);

// ---------- inputs approved after the payslip was made (they are settled by an adjustment, never by the old payslip) ----------
const bySource = source => db.one('adjustment', a => a.source === source && a.active !== false);
const liveSlip = p => p.published || p.run == null || db.get('payroll_run', p.run)?.active !== false;
const slipFor = (employee, period) => db.one('payslip', p => p.employee === employee && p.period === period && p.kind !== 'off_cycle' && liveSlip(p));
const adjust = (employee, kind, amount, note, source) => r0(amount) > 0 && db.insert('adjustment', { employee, period: today().slice(0, 7), kind, amount: r0(amount), note, source, active: true, created_at: now() });
export function lateOvertime(o) {
  const e = db.get('employee', o.employee);
  if (slipFor(o.employee, o.date.slice(0, 7))) adjust(o.employee, 'arrear', overtimePay(e, o), `Overtime on ${dmy(o.date)}, approved after the payslip`, `overtime:${o.id}`);
}
const monthsOf = l => { const out = []; for (let m = l.from.slice(0, 7); m <= l.to.slice(0, 7); m = addDays(monthEnd(m), 1).slice(0, 7)) out.push(m); return out; };
/** Unpaid leave dates in a range with their share of a day. */
function unpaidDates(e, l, from, to) {
  if (l.unit && l.unit !== 'full') return l.from >= from && l.from <= to ? [[l.from, l.days]] : [];
  const out = []; for (let d = l.from < from ? from : l.from; d <= (l.to > to ? to : l.to); d = addDays(d, 1)) if (isWorking(e, d)) out.push([d, 1]); return out;
}
/** Leave without pay approved (or cancelled again) after that month's payslip exists. */
export function lateLeave(l, cancelled) {
  if (db.get('leave_type', l.type)?.paid !== false) return; const e = db.get('employee', l.employee);
  for (const m of monthsOf(l)) {
    const src = `leave:${l.id}:${m}`, amount = unpaidDates(e, l, m + '-01', monthEnd(m)).filter(([d]) => !cancelled || !correctedOn(e.id, d)).reduce((s, [d, n]) => s + n * dayGross(e, d), 0); const late = bySource(src);
    if (!cancelled) { if (slipFor(e.id, m)) adjust(e.id, 'recovery', amount, `Leave without pay in ${m}, approved after the payslip`, src); } else if (late) { adjust(e.id, 'arrear', late.recovered || 0, `Leave without pay in ${m} cancelled`, `leave-refund:${l.id}:${m}`); db.update('adjustment', late.id, { active: false }); } else if (slipFor(e.id, m)) adjust(e.id, 'arrear', amount, `Leave without pay in ${m} cancelled`, `leave-cancel:${l.id}:${m}`);
  }
}
/** A pay change dated in the past: slips that already exist keep the old rate and the difference goes out once (FR-04.11). */
export function lateRevision(c) {
  if (!('ctc' in c.values)) return; const e = db.get('employee', c.employee); let total = 0; const settled = [];
  for (const p of db.find('payslip', p => p.employee === e.id && p.kind !== 'off_cycle' && p.period >= c.effective.slice(0, 7) && p.period <= today().slice(0, 7) && liveSlip(p))) {
    const last = monthEnd(p.period); const from = [c.effective, p.period + '-01', e.joining || ''].sort().at(-1), to = e.lwd && e.lwd < last ? e.lwd : last;
    if (to >= from) total += ((c.values.ctc - (c.old.ctc || 0)) / 12) * (Math.max(0, diffDays(from, to) + 1 - lwpDays(e, from, to)) / dim(p.period)); settled.push(p.period);
  }
  if (settled.length) db.update('change', c.id, { settled });
  adjust(e.id, total > 0 ? 'arrear' : 'recovery', Math.abs(total), `Back-dated revision from ${dmy(c.effective)}`, `revision:${c.id}`);
}
/** An attendance correction already paid this day back. */
export const correctedOn = (employee, date) => !!db.one('adjustment', a => a.employee === employee && a.active !== false && a.amount > 0 && a.source?.startsWith('regularization:') && db.get('regularization', a.source.split(':')[1])?.date === date);
/** What is still open on an adjustment: a recovery that did not fit into one month's pay continues in the next. */
const due = a => r0(a.amount) - (a.recovered || 0);
const openAdjustments = (employee, period) => db.find('adjustment', a => a.employee === employee && a.active !== false && !a.run && !a.separation && a.period <= period && due(a) > 0);
function lwpDays(e, from, to) {
  const m = from.slice(0, 7);
  return db.find('leave', l => l.employee === e.id && l.from <= to && l.to >= from && db.get('leave_type', l.type)?.paid === false
    && (l.state === 'approved' ? !bySource(`leave:${l.id}:${m}`) : l.state === 'cancelled' && !!bySource(`leave-cancel:${l.id}:${m}`)))
    .reduce((n, l) => n + unpaidDates(e, l, from, to).reduce((s, [, d]) => s + d, 0), 0);
}
/** Rounded so the parts add up to the rounded total: a stray rupee must not move anyone into another slab. */
function rounded(parts) {
  const total = r0(parts.reduce((s, c) => s + c.amount, 0)); const out = parts.map(c => ({ ...c, amount: r0(c.amount) })); const gap = total - out.reduce((s, c) => s + c.amount, 0);
  if (gap) out.reduce((a, b) => (b.amount > a.amount ? b : a)).amount += gap; return out;
}
/** run.kind 'off_cycle' pays only open adjustments. 'final' is the last month inside a full-and-final settlement: loans are settled there, and nothing is carried forward. */
export function computePayslip(e, period, run) {
  const D = dim(period), first = period + '-01', last = monthEnd(period); const R = (key, dflt) => S(key, dflt, last); // rates in force at the end of the period
  const final = run?.kind === 'final', extraOnly = run?.kind === 'off_cycle' || !!run?.salaryPaid;
  const start = e.joining && e.joining > first ? e.joining : first; const end = e.lwd && e.lwd < last ? e.lwd : last;
  const span = extraOnly ? 0 : Math.max(0, diffDays(start, end) + 1); let lwp = 0; const parts = new Map();
  for (const s of extraOnly ? [] : segments(e, start, end)) {
    const off = lwpDays(e, s.from, s.to); lwp += off; const f = Math.max(0, diffDays(s.from, s.to) + 1 - off) / D;
    for (const c of breakup(db.get('structure', s.structure), s.ctc)) { const p = parts.get(c.code) || parts.set(c.code, { ...c, amount: 0 }).get(c.code); p.amount += c.amount * f; }
  }
  const paid = Math.max(0, span - lwp);
  const lines = rounded([...parts.values()]).map(c => ({ code: c.code, name: c.name, kind: 'earning', amount: c.amount, wage: c.wage }));
  const ots = extraOnly ? [] : db.find('overtime', o => o.employee === e.id && o.state === 'approved' && o.date.slice(0, 7) === period && isWorking(e, o.date) && !bySource(`overtime:${o.id}`));
  if (ots.length) lines.push({ code: 'OT', name: `Overtime (${ots.reduce((s, o) => s + o.hours, 0)} h)`, kind: 'earning', amount: r0(ots.reduce((s, o) => s + overtimePay(e, o), 0)) });
  const adjustments = openAdjustments(e.id, final ? '9999-12' : period);
  for (const a of adjustments.filter(a => a.kind !== 'recovery')) lines.push({ code: a.kind.toUpperCase(), name: a.note || a.kind, kind: 'earning', amount: due(a), adjustment: a.id, nontax: a.kind === 'reimbursement' });
  const gross = lines.filter(l => l.kind === 'earning').reduce((s, l) => s + l.amount, 0);
  const pay = taxableOf(lines); // reimbursements are not wages: no ESI, Professional Tax or income tax on them
  const wage = lines.filter(l => l.wage).reduce((s, l) => s + l.amount, 0);
  let room = gross; const ded = (code, name, amount, more) => { if (r0(amount) > 0) { lines.push({ code, name, kind: 'deduction', amount: r0(amount), ...more }); room -= r0(amount); } };
  const pfBase = Math.min(wage, R('pf.wage_ceiling', 15000));
  if (e.pf_applicable) ded('PF', 'Provident Fund (employee)', pfBase * R('pf.rate', 0.12));
  const esi = !extraOnly && e.esi_applicable && pay <= R('esi.gross_limit', 21000);
  if (esi) ded('ESI', 'ESI (employee)', pay * R('esi.rate_employee', 0.0075));
  if (!extraOnly) ded('PT', 'Professional Tax', (R('pt.slabs', []).find(s => pay <= (s.upto ?? Infinity)) || {}).amount || 0);
  ded('TDS', 'Income tax (TDS)', Math.min(Math.max(0, room), monthlyTds(e, period, run, pay, extraOnly)));
  // what the pay cannot cover stays open (loan balance, or the rest of the recovery) and is taken next time
  let carried = 0; const take = wanted => { const n = final ? wanted : Math.max(0, Math.min(wanted, room)); carried += wanted - n; return n; };
  if (!extraOnly && !final) for (const l of db.find('loan', l => l.employee === e.id && l.state === 'active' && l.balance > 0)) ded('LOAN', `${l.kind === 'loan' ? 'Loan' : 'Advance'} recovery`, take(Math.min(l.emi, l.balance)), { loan: l.id });
  for (const a of adjustments.filter(a => a.kind === 'recovery')) ded('RECOVERY', a.note || a.kind, take(due(a)), { adjustment: a.id });
  const deductions = lines.filter(l => l.kind === 'deduction').reduce((s, l) => s + l.amount, 0);
  const employer = r0((e.pf_applicable ? pfBase * R('pf.rate_employer', 0.12) : 0) + (esi ? pay * R('esi.rate_employer', 0.0325) : 0));
  return { employee: e.id, period, kind: run?.kind === 'off_cycle' || final ? run.kind : 'regular', days_paid: paid, lwp, gross, deductions, net: gross - deductions, employer, lines, carried, regime: regimeOf(e, +period.slice(0, 4) - (+period.slice(5) < 4 ? 1 : 0)), prorated: !extraOnly && span < D, wage_share: gross ? wage / gross : 0 };
}
/** Regular payslips of the same month in other live runs, by employee. */
const paidElsewhere = run => new Map(db.find('payslip', p => p.period === run.period && p.run !== run.id && !['off_cycle', 'final'].includes(p.kind) && liveSlip(p)).map(p => [p.employee, p]));
function exceptionsFor(run, slips) {
  const out = []; let n = 0; const add = (severity, check, who, detail, employee) => out.push({ id: ++n, severity, check, who, detail, employee, resolved: false });
  const minShare = S('wage.min_share', 0.5); const seen = new Set(); const pp = prev(run.period); const idx = monthPunches(run.period);
  for (const p of slips) {
    const e = db.get('employee', p.employee);
    if (p.carried > 0) add('high', 'Recovery carried forward', e.name, `${inr(p.carried)} does not fit into this month's pay and stays open for the next run`, e.id);
    if (!e.bank_account) add('medium', 'Missing bank account', e.name, 'Payment cannot be included in the bank file', e.id);
    if (run.kind === 'off_cycle') continue;
    const st = db.get('structure', e.structure);
    if (!st) add('high', 'No salary structure', e.name, 'Assign a structure and CTC before computing', e.id);
    else if (wageShare(st, e.ctc) < minShare && !seen.has(st.id)) { seen.add(st.id); add('high', 'Wage rule check', `${st.name} template`, `Basic + DA is ${Math.round(wageShare(st, e.ctc) * 100)}% of total remuneration, below ${Math.round(minShare * 100)}% rule`); }
    const last = db.one('payslip', x => x.employee === e.id && x.period === pp && x.published && x.kind !== 'off_cycle');
    if (last?.net > 0 && Math.abs(p.net - last.net) / last.net > S('payroll.variance', 0.2)) add('medium', `Variance > ${Math.round(S('payroll.variance', 0.2) * 100)}%`, e.name, `Net pay ${p.net > last.net ? '+' : ''}${Math.round(((p.net - last.net) / last.net) * 100)}% vs previous month`, e.id);
    if (!['field', 'remote'].includes(e.work_arrangement)) {
      let miss = 0; const lv = db.find('leave', l => l.employee === e.id && l.state === 'approved');
      for (let d = run.period + '-01'; d <= `${run.period}-${dim(run.period)}` && d <= today(); d = addDays(d, 1)) {
        if ((e.joining && d < e.joining) || !isWorking(e, d) || lv.some(l => l.from <= d && l.to >= d)) continue;
        const day = pairDay(idx.get(e.id + d) || [], d, now(), e); if ((!day.intervals.length && !day.open) || day.exceptions.length) miss++;
      }
      if (miss >= S('payroll.missing_days_flag', 3)) add('medium', 'Missing attendance', e.name, `${miss} days with unresolved exceptions, LWP not confirmed`, e.id);
    }
  }
  if (run.kind !== 'off_cycle') { // nobody drops out of payroll silently
    const have = new Set(slips.map(p => p.employee)), others = paidElsewhere(run); const elsewhere = {};
    for (const e of db.find('employee', e => e.active !== false && ['probation', 'confirmed', 'notice', 'on_hold'].includes(e.state) && inMonth(e, run.period) && (!run.entity || !e.entity || e.entity === run.entity) && !have.has(e.id) && !settledIn(e, run.period))) {
      if (others.has(e.id)) { if (inGroup(e, run)) add('high', 'Already in another run', e.name, `Left out here: this month's payslip is in "${display('payroll_run', others.get(e.id).run)}"`, e.id); } else if (e.state === 'on_hold') add('medium', 'On hold', e.name, 'Not paid while on hold', e.id);
      else if (!e.ctc) add('high', 'Not in payroll', e.name, 'No annual CTC is set', e.id);
      else if (!e.pay_group) add('high', 'Not in payroll', e.name, 'No pay group is set', e.id);
      else elsewhere[e.pay_group] = (elsewhere[e.pay_group] || 0) + 1;
    }
    for (const [g, k] of Object.entries(elsewhere)) add('medium', 'Another pay group', g, `${k} employee${k > 1 ? 's have' : ' has'} no payslip for this month yet. Run that pay group too.`);
  }
  const pro = slips.filter(p => p.prorated); if (pro.length) add('low', 'Proration', `${pro.length} employee${pro.length > 1 ? 's' : ''}`, 'Joined or left during the month, prorated by calendar days');
  return out;
}
function monthPunches(period) { const m = new Map(); for (const p of db.all('punch')) if (p.employee && p.at.slice(0, 10) >= period + '-01' && p.at.slice(0, 10) <= addDays(monthEnd(period), 1)) { const k = p.employee + workday(db.get('employee', p.employee), p.at); (m.get(k) || m.set(k, []).get(k)).push(p); } for (const a of m.values()) a.sort((x, y) => (x.at < y.at ? -1 : 1)); return m; }
const totalsOf = slips => ({ employees: slips.length, gross: slips.reduce((s, p) => s + p.gross, 0), deductions: slips.reduce((s, p) => s + p.deductions, 0), net: slips.reduce((s, p) => s + p.net, 0), employer: slips.reduce((s, p) => s + p.employer, 0) });

hooks.payroll_run = {
  beforeSave(rec, old, ctx) {
    if (old) { if (old.state !== 'draft' && ['period', 'pay_group', 'entity', 'kind'].some(k => (rec[k] ?? null) !== (old[k] ?? null))) fail('Period, pay group, entity and kind are fixed once the inputs are locked'); return; }
    if (!/^\d{4}-\d{2}$/.test(rec.period || '')) fail('Period must look like 2026-11');
    if (db.one('payroll_run', r => r.period === rec.period && (r.pay_group || '') === (rec.pay_group || '') && (r.kind || 'regular') === (rec.kind || 'regular') && r.active !== false && r.kind !== 'off_cycle')) fail('A run already exists for this period and pay group');
    return { kind: rec.kind || 'regular', maker: ctx.user.id, exceptions: [], totals: {}, bank_format: rec.bank_format || S('payroll.bank_format', 'Generic bulk CSV') };
  },
};
const STEPS = ['locked', 'computed', 'review', 'checker', 'approved', 'paid'];
const openHigh = run => (run.exceptions || []).filter(x => x.severity === 'high' && !x.resolved);
// leavers are paid up to their last working day, also when an earlier month is run or reopened after they left
const inMonth = (e, period) => (!e.joining || e.joining <= monthEnd(period)) && (!e.lwd || e.lwd >= period + '-01');
const inGroup = (e, run) => (!run.pay_group || e.pay_group === run.pay_group) && (!run.entity || e.entity === run.entity);
/** The last month's salary is in this person's full-and-final settlement, so no run may pay it as well. */
const settledIn = (e, period) => !!db.one('separation', s => s.employee === e.id && s.ff_period === period && ['ff_computed', 'ff_approved', 'ff_paid'].includes(s.state) && s.active !== false);
const population = run => {
  if (run.kind === 'off_cycle') return db.find('employee', e => e.active !== false && inGroup(e, run) && openAdjustments(e.id, run.period).length > 0);
  const others = paidElsewhere(run);
  return regular(run).filter(e => !others.has(e.id) && !settledIn(e, run.period));
};
const regular = run => activeEmps().concat(db.find('employee', e => e.state === 'separated' && e.lwd?.slice(0, 7) >= run.period)).filter(e => e.ctc && inGroup(e, run) && inMonth(e, run.period));
rpc.payrollRun = (ctx, { id }) => {
  const run = db.get('payroll_run', id); if (!run || !canRead(ctx, 'payroll_run', run)) fail('Not found', 404);
  const slips = db.find('payslip', p => p.run === run.id); const last = db.one('payroll_run', r => r.period === prev(run.period) && r.state === 'paid' && (r.pay_group || '') === (run.pay_group || ''));
  const high = openHigh(run).length; const att = db.one('period_lock', l => l.kind === 'attendance' && l.period === run.period && l.active !== false);
  return { ...run, state_label: run.state, step: Math.max(0, STEPS.indexOf(run.state)), slips: slips.map(p => ({ id: p.id, employee: p.employee, name: display('employee', p.employee), gross: p.gross, deductions: p.deductions, net: p.net, days_paid: p.days_paid, lwp: p.lwp })).sort((a, b) => a.name.localeCompare(b.name)),
    vs: last?.totals?.net && run.totals?.net ? ((run.totals.net - last.totals.net) / last.totals.net) * 100 : null, vs_label: last ? new Date(prev(run.period) + '-01').toLocaleDateString('en-GB', { month: 'short' }) : null,
    high, block: run.state === 'review' && high ? `${high} high-severity exception${high > 1 ? 's' : ''}` : null,
    controls: { attendance: att ? `Attendance locked on ${dmy(att.at)} by ${display('user', att.by)}` : null, maker: display('user', run.maker), checker: run.checker ? display('user', run.checker) : null, bank: run.bank_format },
    can: { maker: ctx.su || ctx.roles.has('pf'), checker: (ctx.su || ctx.roles.has('mg')) && ctx.user.id !== run.maker, isMaker: ctx.user.id === run.maker, override: ctx.su || ctx.roles.has('hh') } };
};
/** FR-04.10 stepped run. Only the transitions in PRD 8.2 are possible. */
const settle = (l, by) => { const a = db.get('adjustment', l.adjustment); const recovered = (a.recovered || 0) + l.amount; db.update('adjustment', a.id, { recovered, ...(recovered >= r0(a.amount) ? by : {}) }); };
rpc.payrollStep = (ctx, { id, action, reason, exception, note }) => {
  const run = db.get('payroll_run', id) || fail('Run not found', 404); need(ctx, 'pf', 'mg', 'hh');
  const at = (...s) => { if (!s.includes(run.state)) fail(`Not possible while the run is ${run.state}`); };
  const why = () => { if (!String(reason || '').trim()) fail('A reason is required'); return reason; };
  const go = (state, n, patch) => setState(ctx, 'payroll_run', id, state, n, patch);
  switch (action) {
    case 'lock': at('draft'); need(ctx, 'pf');
      if (run.kind !== 'off_cycle') for (const kind of ['attendance', 'payroll']) if (!periodLocked(kind, run.period)) db.insert('period_lock', { period: run.period, kind, run: id, by: ctx.user.id, at: now(), active: true });
      return go('locked', null, { locked_by: ctx.user.id, locked_at: now() });
    case 'unlock': at('locked'); need(ctx, 'pf', 'hh'); why();
      if (!db.one('payroll_run', r => r.id !== id && r.period === run.period && r.kind !== 'off_cycle' && r.active !== false && r.state !== 'draft')) // another run still relies on the lock
        for (const l of db.find('period_lock', l => l.period === run.period && l.active !== false && (l.run === id || l.run == null && l.kind === 'payroll'))) db.update('period_lock', l.id, { active: false });
      return go('draft', reason);
    case 'compute': { at('locked', 'computed', 'review'); need(ctx, 'pf');
      for (const p of db.find('payslip', p => p.run === id)) db.remove('payslip', p.id);
      const slips = population(run).map(e => db.insert('payslip', { ...computePayslip(e, run.period, run), run: id, published: false, active: true, created_at: now() }));
      db.update('payroll_run', id, { exceptions: exceptionsFor(run, slips), totals: totalsOf(slips), maker: ctx.user.id });
      if (run.state !== 'computed') setState(ctx, 'payroll_run', id, 'computed');
      return go('review'); }
    case 'resolve': { at('review'); need(ctx, 'pf');
      if (!String(note || '').trim()) fail('Resolving an exception requires a note');
      const ex = run.exceptions.map(x => (x.id === exception ? { ...x, resolved: true, note, by: ctx.user.name } : x));
      db.audit(ctx.user, 'resolve_exception', 'payroll_run', id, note); post(ctx, 'payroll_run', id, 'note', `Exception resolved: ${run.exceptions.find(x => x.id === exception)?.check}\n${note}`);
      return db.update('payroll_run', id, { exceptions: ex }); }
    case 'send': { at('review'); if (ctx.user.id !== run.maker && !ctx.su) need(ctx, 'pf');
      const high = openHigh(run);
      if (high.length) { // acceptance 16.1: blocked unless overridden with a reason by an authorised role
        if (!(ctx.su || ctx.roles.has('hh')) || !String(reason || '').trim()) fail(`${high.length} high-severity exception${high.length > 1 ? 's are' : ' is'} open. Resolve them, or ask HR or the Super Admin to override with a reason.`);
        db.audit(ctx.user, 'override', 'payroll_run', id, reason); post(ctx, 'payroll_run', id, 'note', `High-severity exceptions overridden by ${ctx.user.name}. Reason: ${reason}`);
        db.update('payroll_run', id, { override: reason });
      }
      notify({ role: 'mg' }, { title: 'Payroll run waiting for checker approval', body: run.name, link: `/r/payroll_run/${id}`, event: 'payroll_checker', channels: 'AE' });
      return go('checker', reason); }
    case 'approve': at('checker');
      if (ctx.user.id === run.maker) fail('Checker must be a different user'); // BR-15
      need(ctx, 'mg'); return go('approved', null, { checker: ctx.user.id });
    case 'return': at('checker', 'approved'); need(ctx, 'mg'); if (ctx.user.id === run.maker) fail('Checker must be a different user'); return go('review', why());
    case 'pay': { at('approved'); need(ctx, 'pf');
      const slips = db.find('payslip', p => p.run === id); const others = run.kind === 'off_cycle' ? new Map() : paidElsewhere(run);
      for (const p of slips) { // things settled elsewhere since the run was computed
        const stale = others.get(p.employee)?.published || (run.kind !== 'off_cycle' && settledIn({ id: p.employee }, run.period)) || p.lines.some(l => (l.adjustment && (a => !a || a.active === false || a.run || a.separation || due(a) < l.amount)(db.get('adjustment', l.adjustment))) || (l.loan && (db.get('loan', l.loan)?.balance || 0) < l.amount));
        if (stale) fail(`Pay for ${display('employee', p.employee)} was settled elsewhere after this run was computed. The checker must return the run so it can be recomputed.`);
      }
      for (const p of slips) {
        db.update('payslip', p.id, { published: true });
        for (const l of p.lines) {
          if (l.adjustment) settle(l, { run: id });
          if (l.loan) { const ln = db.get('loan', l.loan); const bal = Math.max(0, ln.balance - l.amount); db.update('loan', ln.id, { balance: bal, state: bal ? 'active' : 'closed' }); }
        }
        notify({ employee: p.employee }, { title: 'Your payslip is ready', body: new Date(run.period + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), link: `/payslip/${p.id}`, event: 'payslip', key: `payslip:${p.id}`, channels: 'AME' }); // BR-21: no amounts
      }
      return go('paid'); }
    case 'reopen': at('paid'); if (!ctx.su) fail('Only a Super Admin can reopen a paid run', 403); // BR-14
      db.audit(ctx.user, 'override', 'payroll_run', id, why());
      for (const p of db.find('payslip', p => p.run === id)) { // undo everything "pay" did, so paying again does it once
        for (const l of p.lines) {
          if (l.loan) { const ln = db.get('loan', l.loan); db.update('loan', ln.id, { balance: ln.balance + l.amount, state: 'active' }); }
          if (l.adjustment) { const a = db.get('adjustment', l.adjustment); db.update('adjustment', a.id, { recovered: Math.max(0, (a.recovered ?? l.amount) - l.amount), run: null }); }
        }
        db.update('payslip', p.id, { published: false });
      }
      return go('review', reason);
    default: fail('Unknown step');
  }
};
rpc.bankFile = (ctx, { id }) => { // BR-17: full account numbers only where processing needs them; the export is logged
  need(ctx, 'pf'); const run = db.get('payroll_run', id) || fail('Not found', 404);
  if (!['approved', 'paid'].includes(run.state)) fail('The bank file is available after checker approval');
  db.audit(ctx.user, 'export_bank_file', 'payroll_run', id, run.name);
  const slips = db.find('payslip', p => p.run === id && p.net > 0); const banked = p => !!db.get('employee', p.employee).bank_account; const missing = slips.filter(p => !banked(p));
  const rows = slips.filter(banked).map(p => { const e = db.get('employee', p.employee); return [e.employee_code, e.name, e.bank_name || '', e.bank_account || '', e.ifsc || '', p.net]; });
  return { name: `bank-${run.period}.csv`, csv: [['Employee ID', 'Name', 'Bank', 'Account', 'IFSC', 'Amount'], ...rows].map(r => r.map(c => `"${String(c).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`).join(',')).join('\n'), missing: missing.map(p => ({ name: display('employee', p.employee), net: p.net })) };
};
hooks.payslip = { readRule: (p, ctx, s) => (s.all ? true : p.employee === ctx.emp && !!p.published) };
rpc.payslip = (ctx, { id }) => {
  const p = db.get('payslip', id); if (!p || !canRead(ctx, 'payslip', p)) fail('Payslip not found', 404);
  const e = db.get('employee', p.employee); const ent = db.get('entity', e.entity) || {};
  return { ...p, employee_name: e.name, employee_code: e.employee_code, job_title: e.job_title, department: display('department', e.department), location: display('location', e.location), pan: e.pan ? '•••• ' + e.pan.slice(-4) : '', uan: e.uan, bank: e.bank_account ? '•••• ' + e.bank_account.slice(-4) : '', entity: ent.name, entity_address: ent.address, regime: p.regime || e.tax_regime };
};
/** FR-04.7: the annual TDS certificate is Form 130 from tax year 2026-27, Form 16 before (mapping is configuration). */
export const taxForms = taxYear => { const start = `${taxYear.slice(0, 4)}-04`; return (S('tax.forms', [{ from: '2026-04', certificate: 'Form 130', statement: 'Form 138', term: 'Tax year' }, { from: '0000-00', certificate: 'Form 16', statement: 'Form 24Q', term: 'Financial year' }]).slice().sort((a, b) => (a.from < b.from ? 1 : -1)).find(f => f.from <= start)); };
rpc.taxCertificate = (ctx, { employee, tax_year } = {}) => {
  if (!/^\d{4}(-\d{2})?$/.test(tax_year || '')) fail('Choose a tax year, for example 2026-27');
  const id = Number(employee) || ctx.emp; if (id !== ctx.emp) need(ctx, 'pf', 'hh');
  const e = db.get('employee', id) || fail('Not found', 404); const y = +tax_year.slice(0, 4); const form = taxForms(tax_year);
  const slips = db.find('payslip', p => p.employee === id && p.published && p.period >= `${y}-04` && p.period <= `${y + 1}-03`);
  const sum = code => slips.reduce((s, p) => s + p.lines.filter(l => l.code === code).reduce((a, l) => a + l.amount, 0), 0);
  return { form: form.certificate, statement: form.statement, term: form.term, tax_year, employee: e.name, employee_code: e.employee_code, pan: e.pan ? '•••• ' + e.pan.slice(-4) : '', months: slips.length, gross: slips.reduce((s, p) => s + p.gross, 0), tds: sum('TDS'), pf: sum('PF'), pt: sum('PT'), regime: regimeOf(e, y), entity: display('entity', e.entity) };
};
rpc.wageCompliance = ctx => { need(ctx, 'pf', 'hh'); return db.find('structure', s => s.active !== false).map(s => ({ id: s.id, name: s.name, share: Math.round(wageShare(s) * 100), ok: wageShare(s) >= S('wage.min_share', 0.5), employees: activeEmps().filter(e => e.structure === s.id).length })); };

hooks.adjustment = { beforeSave(rec, old) {
  if (old && (old.run || old.separation || old.recovered)) fail('This adjustment is already used in payroll. Add a new one to correct it.');
  if (!(rec.amount > 0)) fail('Amount must be above zero. Use "recovery" to take money back.'); if (!/^\d{4}-\d{2}$/.test(rec.period || '')) fail('Period must look like 2026-11');
} };

// ---------- loans and advances (FR-27) ----------
hooks.loan = {
  beforeSave(rec, old) {
    const e = db.get('employee', rec.employee);
    if (diffDays(e.joining || today(), today()) < S('loan.min_service_days', 180)) fail(`Loans need ${S('loan.min_service_days', 180)} days of service`);
    if (e.state === 'notice') fail('Loans are not available during the notice period');
    if (db.one('loan', l => l.id !== old?.id && l.employee === e.id && ['to_approve', 'approved', 'active'].includes(l.state))) fail('You already have an active loan or request');
    const max = ((e.ctc || 0) / 12) * S('loan.max_multiple', 2);
    if (rec.amount > max) fail(`The maximum is ${S('loan.max_multiple', 2)} times monthly pay (${inr(max)})`);
    if (!(rec.emi > 0) || rec.emi > rec.amount) fail('Monthly recovery must be between 1 and the amount');
    return { kind: rec.kind || 'advance', balance: old?.balance || 0 };
  },
  guard: { disburse: rec => ({ balance: rec.amount, disbursed: today() }), close: () => ({ balance: 0 }) },
  approvalInfo: rec => ({ summary: `${rec.kind === 'loan' ? 'Loan' : 'Salary advance'} ${inr(rec.amount)}, recovery ${inr(rec.emi)}/month`, lines: [{ label: 'Months to recover', after: Math.ceil(rec.amount / rec.emi) }, { label: 'Reason', after: rec.reason || '-' }] }),
};

// ---------- separation and full-and-final (FR-13, FR-04.8, FR-04.9) ----------
/** Whole years between two dates counted by calendar anniversary, the last day included, plus the rest in days. */
function service(joining, lwd) {
  const end = addDays(lwd, 1); const at = (n, months = 0) => { const d = db.toDate(joining); d.setFullYear(d.getFullYear() + n, d.getMonth() + months); return db.iso(d); };
  let years = 0; while (at(years + 1) <= end) years++;
  return { years, exact: years + diffDays(at(years), end) / 365, rounded: years + (at(years, 6) < end ? 1 : 0) }; // Gratuity: more than six months counts as a year
}
/** Full-and-final. It pays the last month's salary with its deductions, unless the regular run already paid that month; either way it is paid once. */
export function ffCompute(sep) {
  const lwd = sep.lwd || today(); const e = { ...db.get('employee', sep.employee), lwd }; const month = lwd.slice(0, 7), wage = dayWage(e, lwd) * 26; const lines = [];
  const salaryPaid = !!db.one('payslip', p => p.employee === e.id && p.period === month && p.published && !['off_cycle', 'final'].includes(p.kind));
  const slip = computePayslip(e, month, { kind: 'final', salaryPaid });
  for (const l of slip.lines) lines.push({ name: `${l.name}${l.adjustment ? '' : `, ${month}`}`, amount: l.kind === 'earning' ? l.amount : -l.amount });
  for (const t of db.find('leave_type', t => t.encashable && t.active !== false)) { const b = balance(e.id, t.id, +lwd.slice(0, 4)); if (b.remaining > 0) lines.push({ name: `${t.name} encashment (${b.remaining} days)`, amount: r0((wage / 26) * b.remaining) }); }
  const sv = service(e.joining || lwd, lwd); const g = S('gratuity', { min_years: 5, fixed_term_min_years: 1, days_per_year: 15, divisor: 26 }, lwd); const fixed = e.employee_type === 'fixed_term'; // FR-04.8 pro-rata for fixed-term staff after one year
  if (sv.years >= (fixed ? g.fixed_term_min_years : g.min_years)) lines.push({ name: `Gratuity (${sv.exact.toFixed(1)} years${fixed ? ', fixed-term pro rata' : ''})`, amount: r0((wage * g.days_per_year * (fixed ? sv.exact : sv.rounded)) / g.divisor) });
  for (const l of db.find('loan', l => l.employee === e.id && l.state === 'active' && l.balance > 0)) lines.push({ name: 'Loan balance recovered', amount: -l.balance });
  // notice is counted in calendar days, so a short day costs a thirtieth of the month; not when the company ended the employment
  if (!sep.waiver && sep.short_days > 0 && !['termination', 'retirement'].includes(sep.reason)) lines.push({ name: `Notice shortfall (${sep.short_days} days)`, amount: -r0((wage / 30) * sep.short_days) });
  return { lines, total: lines.reduce((s, l) => s + l.amount, 0), slip, period: salaryPaid ? null : month };
}
function ffDue(lwd) { let d = lwd, n = S('ff.due_working_days', 2); while (n > 0) { d = addDays(d, 1); if (db.dow(d) !== 0) n--; } return d; }
hooks.separation = {
  beforeSave(rec, old, ctx) {
    const e = db.get('employee', rec.employee); const hr = ctx.system || ctx.su || ctx.roles.has('hh') || ctx.roles.has('ho');
    if (old && ['ff_computed', 'ff_approved', 'ff_paid'].includes(old.state) && ['lwd', 'waiver', 'notice_days', 'resigned_on'].some(k => (rec[k] ?? null) !== (old[k] ?? null))) fail('The settlement is already computed. Send it back to clearance first.');
    if (!old) {
      if (!['probation', 'confirmed', 'on_hold'].includes(e?.state)) fail('This employee is not in active service');
      if (db.one('separation', s => s.employee === e.id && !['withdrawn', 'ff_paid'].includes(s.state) && s.active !== false)) fail('A separation is already in progress');
      const resigned = rec.resigned_on || today(); const nd = (hr ? rec.notice_days : null) ?? e.notice_days ?? 30; const lwd = rec.lwd || addDays(resigned, nd);
      return { resigned_on: resigned, notice_days: nd, lwd, short_days: Math.max(0, nd - diffDays(resigned, lwd)), ff_due: ffDue(lwd), clearances: ['Department', 'IT', 'Finance', 'Assets'].map(area => ({ area, done: false })), waiver: hr ? !!rec.waiver : false, rehire_eligible: (hr ? rec.rehire_eligible : null) ?? true };
    }
    if (['lwd', 'notice_days', 'resigned_on'].some(k => rec[k] !== old[k])) return { ff_due: ffDue(rec.lwd), short_days: Math.max(0, (rec.notice_days || 0) - diffDays(rec.resigned_on, rec.lwd)) };
  },
  afterWrite(rec, old) { if (rec.lwd !== old.lwd && ['accepted', 'clearance'].includes(rec.state)) db.update('employee', rec.employee, { lwd: rec.lwd }); },
  guard: {
    reopen_ff: () => ({ ff_amount: null, ff_lines: null, ff_slip: null, ff_period: null }),
    compute_ff(rec) {
      const open = (rec.clearances || []).filter(c => !c.done).map(c => c.area); if (open.length) fail(`Clearance still open: ${open.join(', ')}`);
      const out = db.find('asset', a => a.employee === rec.employee && a.state === 'issued'); if (out.length) fail(`${out.length} asset${out.length > 1 ? 's are' : ' is'} still with the employee: ${out.map(a => a.name).join(', ')}`);
      const open_run = db.one('payslip', p => p.employee === rec.employee && !p.published && p.run != null && liveSlip(p)); if (open_run) fail(`This employee is in "${display('payroll_run', open_run.run)}", which is not paid yet. Pay that run first.`);
      const ff = ffCompute(rec); return { ff_amount: ff.total, ff_lines: ff.lines, ff_slip: ff.slip, ff_period: ff.period };
    },
  },
  onState(rec, old, ctx) {
    const e = db.get('employee', rec.employee);
    if (rec.state === 'accepted') { // notice starts (PRD 8.2)
      if (e.state !== 'notice') db.update('separation', rec.id, { prev_state: e.state }); // where "withdraw" goes back to
      db.update('employee', e.id, { lwd: rec.lwd, departure_reason: rec.reason, rehire_eligible: rec.rehire_eligible });
      if (['probation', 'confirmed', 'on_hold'].includes(e.state)) setState(SYSTEM, 'employee', e.id, 'notice', `Last working day ${dmy(rec.lwd)}`);
      const plan = db.get('plan', rec.plan) || db.one('plan', p => p.kind === 'offboarding' && p.active !== false); if (plan) launchPlan(SYSTEM, db.get('employee', e.id), plan);
    }
    if (rec.state === 'withdrawn' && e.state === 'notice' && !ctx.fromEmployee) { const { state, ...patch } = endNotice(e, rec); setState(SYSTEM, 'employee', e.id, state, 'Resignation withdrawn', patch); }
    if (rec.state === 'ff_paid') { // FR-13.4 letters, FR-13.5 access
      if (rec.ff_slip?.lines.length) { // the last payslip, so tax and PF totals for the year stay complete
        const p = db.insert('payslip', { ...rec.ff_slip, run: null, separation: rec.id, published: true, active: true, created_at: now() });
        for (const l of p.lines) if (l.adjustment) settle(l, { separation: rec.id });
      }
      for (const kind of ['relieving', 'experience']) { const t = db.one('template', x => x.kind === kind && x.state === 'published'); if (t) issueLetter(SYSTEM, db.get('employee', e.id), t); }
      for (const l of db.find('loan', l => l.employee === e.id && l.state === 'active')) db.update('loan', l.id, { balance: 0, state: 'closed' });
      if (db.get('employee', e.id).state === 'notice' && rec.lwd <= today()) setState(SYSTEM, 'employee', e.id, 'separated', 'Full-and-final settled');
    }
  },
  compute: (rec, ctx, full) => (full ? { _ff_overdue: !['ff_paid', 'withdrawn'].includes(rec.state) && rec.ff_due < today(), _ff_lines: ctx.su || ctx.system || ['pf', 'hh'].some(r => ctx.roles.has(r)) || rec.employee === ctx.emp ? rec.ff_lines : undefined } : { _ff_overdue: !['ff_paid', 'withdrawn'].includes(rec.state) && rec.ff_due < today() }),
  approvalInfo: rec => (rec.state === 'ff_computed' ? { summary: `Final settlement for ${display('employee', rec.employee)}, ${inr(rec.ff_amount)}`, lines: (rec.ff_lines || []).map(l => ({ label: l.name, after: inr(l.amount) })) } : { summary: `Resignation, last working day ${dmy(rec.lwd)}`, lines: [{ label: 'Reason', after: String(rec.reason).replace(/_/g, ' ') }, { label: 'Notice', after: `${rec.notice_days} days${rec.short_days ? `, ${rec.short_days} short` : ''}` }] }),
};
/** FR-13.7 departure wizard (HR-initiated): skips the resignation approval. */
rpc.depart = (ctx, { employee, reason, lwd, waiver, plan, archive, note }) => {
  need(ctx, 'ho', 'hh'); if (Number(employee) === ctx.emp && !ctx.su) fail('You cannot start your own separation here', 403);
  if (!reason || !lwd) fail('Choose a reason and the last working day');
  const sep = create(SYSTEM, 'separation', { employee: Number(employee), reason, lwd, waiver: !!waiver, resigned_on: today(), note, state: 'accepted' });
  db.update('separation', sep.id, { plan: plan ? Number(plan) : null, archive_user: !!archive, created_by: ctx.user.id });
  db.audit(ctx.user, 'departure', 'employee', employee, `${reason}, LWD ${lwd}`);
  hooks.separation.onState(db.get('separation', sep.id), 'submitted', ctx);
  return sep;
};
/** Who may sign off each area; the Super Admin may sign any. */
const CLEARS = { IT: ['sa', 'ho'], Finance: ['pf'], Assets: ['sa', 'ho'] };
rpc.clearance = (ctx, { id, area, done }) => {
  const s = db.get('separation', id); if (!s || !canRead(ctx, 'separation', s)) fail('Not found', 404);
  if (!(s.clearances || []).some(c => c.area === area)) fail('Unknown clearance area');
  if (s.employee === ctx.emp) fail('You cannot clear your own exit', 403);
  if (!['accepted', 'clearance'].includes(s.state)) fail('Clearance is open only between acceptance and settlement');
  if (area === 'Department') { if (!ctx.team.has(s.employee)) need(ctx, 'hh'); } else need(ctx, ...(CLEARS[area] || ['ho']));
  db.update('separation', id, { clearances: s.clearances.map(c => (c.area === area ? { ...c, done: !!done, by: ctx.user.name, at: now() } : c)) });
  post(ctx, 'separation', id, 'track', `${area} clearance ${done ? 'completed' : 'reopened'}`); return { ok: true };
};
rpc.ffDue = ctx => { need(ctx, 'pf', 'hh', 'ho'); return db.find('separation', s => !['ff_paid', 'withdrawn'].includes(s.state) && s.active !== false).map(s => ({ id: s.id, name: display('employee', s.employee), lwd: s.lwd, ff_due: s.ff_due, state: s.state, overdue: s.ff_due < today() })); };
