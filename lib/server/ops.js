// Recruitment, offers, onboarding portal, travel and expenses, visitors, helpdesk, assets, cases,
// privacy, budgets, recognition, exit feedback and appraisals (FR-05..FR-23, FR-29, FR-30).
import { M } from './models.js';
import * as db from './db.js';
import { now, today, addDays, diffDays } from './db.js';
import { hooks, fail, SYSTEM, display, post, notify, setState, create, canRead, userOfEmp, usersWithRole, schedule } from './engine.js';
import { need, S, inr, dmy, merge, activeEmps, launchPlan, completeness, refuseDuplicate } from './hr.js';
import { breakup } from './payroll.js';

export const rpc = {};
const rid = () => crypto.randomUUID().replace(/-/g, '');
const dm = s => db.toDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const fy = (d = today()) => { const y = +d.slice(0, 4) - (+d.slice(5, 7) < 4 ? 1 : 0); return `${y}-${String(y + 1).slice(2)}`; };
const inFy = (d, year) => { const y = +year.slice(0, 4); return d >= `${y}-04-01` && d <= `${y + 1}-03-31`; };

// ============================== recruitment (FR-05) ==============================
hooks.job = { compute: j => ({ _new: db.find('candidate', c => c.job === j.id && c.stage === 'new' && c.active !== false).length, _applications: db.find('candidate', c => c.job === j.id && c.active !== false && c.stage !== 'refused').length, _filled: activeEmps().filter(e => e.job === j.id).length }) };
hooks.candidate = {
  beforeSave(rec, old) {
    if (!old) { // FR-05.9 duplicate detection on create and import
      const norm = p => String(p || '').replace(/\D/g, '').slice(-10);
      const dup = db.one('candidate', c => c.active !== false && ((rec.email && c.email?.toLowerCase() === rec.email.toLowerCase()) || (rec.phone && norm(c.phone) === norm(rec.phone))));
      if (dup) fail(`${dup.name} already applied with this ${dup.email?.toLowerCase() === rec.email?.toLowerCase() ? 'email' : 'phone'} (${display('job', dup.job)}). Open that application instead.`);
      return { stage: rec.stage || 'new', stage_since: today(), rating: rec.rating || 0 };
    }
    if (rec.stage !== old.stage) {
      if (rec.stage === 'refused' && !rec.refuse_reason) fail('Choose a refusal reason');
      if (rec.stage === 'joined' && !db.one('offer', o => o.candidate === rec.id && o.state === 'accepted')) fail('A candidate joins after accepting an offer');
      return { stage_since: today() };
    }
  },
  afterWrite(rec, old, ctx) { // PRD 7.12: moving to Offer opens the Offer Letter Maker with fields pre-filled
    if (rec.stage === 'offer' && old.stage !== 'offer' && !db.one('offer', o => o.candidate === rec.id && !['withdrawn', 'declined', 'expired'].includes(o.state))) {
      const t = db.one('template', x => x.kind === 'offer' && x.state === 'published'); if (t) create(ctx, 'offer', { candidate: rec.id, template: t.id });
    }
  },
  compute: c => ({ _days: diffDays(c.stage_since || today(), today()), _idle: !['joined', 'refused'].includes(c.stage) && diffDays(c.stage_since || today(), today()) > S('recruitment.idle_days', 7), _offer: db.find('offer', o => o.candidate === c.id).at(-1)?.id }),
};
hooks.requisition = { approvalInfo: r => ({ summary: `${r.count || 1} × ${display('job', r.job)} (${r.kind || 'new'})`, lines: [{ label: 'Budget', after: r.budget ? inr(r.budget) : '-' }, { label: 'Justification', after: r.justification || '-' }, { label: 'Recruitment budget left', after: budgetLeft('recruitment') }] }) };

// ============================== offer letter maker (FR-19) ==============================
function renderOffer(o) {
  const c = db.get('candidate', o.candidate) || {}; const t = db.get('template', o.template) || {};
  const comp = breakup(db.get('structure', o.structure), o.ctc).map(l => `${l.name}: ${inr(l.amount)} per month`).join('\n');
  const body = merge(t.body, { name: c.name, job_title: o.designation, department: o.department, manager: o.manager, location: o.location, joining: o.joining, ctc: o.ctc, entity: t.entity }, { offer_number: o.number, probation_months: o.probation_months ?? '', expiry: dmy(o.expiry), compensation: comp });
  return [body, o.clauses, t.locked_clauses].filter(Boolean).join('\n\n');
}
const oneAccepted = (o) => { if (db.one('offer', x => x.id !== o.id && x.candidate === o.candidate && x.state === 'accepted')) fail('This candidate has already accepted an offer'); };
hooks.offer = {
  beforeSave(rec, old) {
    const t = db.get('template', rec.template);
    if (!t || t.kind !== 'offer' || t.state !== 'published') fail('Offers can only use a published offer template'); // BR-08
    if (old && !['draft', 'in_approval'].includes(old.state)) { if (Object.keys(M.offer.fields).some(k => JSON.stringify(rec[k] ?? null) !== JSON.stringify(old[k] ?? null))) fail('An offer can only be edited while it is a draft. Create a new version instead.'); return; } // in approval: only while the approver has asked for information
    if (!old) oneAccepted(rec);
    const c = db.get('candidate', rec.candidate) || fail('Choose a candidate'); const j = db.get('job', rec.job || c.job) || {};
    const d = old ? {} : { number: rec.number || `OFR-${today().slice(0, 4)}-${String(db.all('offer').filter(o => !o.previous).length + 1).padStart(4, '0')}`, version: rec.version || 1, job: j.id, designation: rec.designation || j.name, department: rec.department || j.department, location: rec.location || j.location,
      manager: rec.manager || db.get('department', j.department)?.manager, ctc: rec.ctc || c.expected_ctc, joining: rec.joining || addDays(today(), 21), expiry: rec.expiry || addDays(today(), S('offer.validity_days', 7)), probation_months: rec.probation_months ?? 6, structure: rec.structure || db.all('structure')[0]?.id };
    return { ...d, body: renderOffer({ ...rec, ...d }) };
  },
  guard: {
    submit(rec) { if (!rec.ctc || !rec.joining) fail('Set the CTC and joining date first'); oneAccepted(rec); },
    send(rec) { oneAccepted(rec); if (rec.expiry && rec.expiry < today()) fail(`This offer expired on ${dmy(rec.expiry)}. Withdraw it and create a new one.`); return { token: rid(), sent_at: now() }; },
    revise(rec, ctx) { create({ ...ctx, system: true }, 'offer', { candidate: rec.candidate, template: rec.template, job: rec.job, designation: rec.designation, department: rec.department, manager: rec.manager, location: rec.location, joining: rec.joining, ctc: rec.ctc, structure: rec.structure, probation_months: rec.probation_months, clauses: rec.clauses, number: rec.number, version: (rec.version || 1) + 1, previous: rec.id }); },
  },
  onState(rec, old, ctx) {
    const c = db.get('candidate', rec.candidate);
    if (rec.state === 'sent') { // FR-19.7: delivered by portal link (email provider is an integration seam)
      db.insert('outbox', { channel: 'email', to: c.email, title: 'Your offer from G-TEC Education', link: `/portal/${rec.token}`, at: now(), status: 'queued (no provider configured)' });
      post(SYSTEM, 'offer', rec.id, 'track', 'Offer sent. HR can copy the candidate\'s private link from this page.'); // the link signs in as the candidate, so it is never written here
    }
    if (rec.state === 'accepted') acceptOffer(rec, c);
    if (['accepted', 'declined', 'change_requested', 'expired'].includes(rec.state)) notify({ employee: c.recruiter }, { title: `Offer ${rec.number} ${rec.state.replace('_', ' ')}`, body: c.name, link: `/r/offer/${rec.id}`, event: 'offer', channels: 'AE' });
  },
  compute: (o, ctx, full) => (full && o.previous ? { _prev: (p => p && { ctc: p.ctc, joining: p.joining, designation: p.designation, clauses: p.clauses, probation_months: p.probation_months, version: p.version })(db.get('offer', o.previous)) } : {}), // FR-19.11 compare
  approvalInfo: o => ({ summary: `${o.number}, ${o.designation}, CTC ${inr(o.ctc)}`, lines: [{ label: 'Candidate', after: display('candidate', o.candidate) }, { label: 'Joining', after: dmy(o.joining) }, { label: 'Version', after: o.version }] }),
};
rpc.offerLink = (ctx, { id }) => {
  need(ctx, 'hh', 'rc'); const o = db.get('offer', id); if (!o?.token || !['sent', 'accepted'].includes(o.state)) fail('There is no open link for this offer', 404);
  db.audit(ctx.user, 'offer_link', 'offer', o.id, 'Candidate link copied'); return { link: `/portal/${o.token}` };
};
/** Accepted offer → pre-joining employee + onboarding record, with nothing retyped (FR-20.8, BR-01). */
function acceptOffer(o, c) {
  const fields = { name: c.name, job_title: o.designation, department: o.department, job: o.job, manager: o.manager, location: o.location, joining: o.joining, ctc: o.ctc, structure: o.structure, personal_email: c.email, personal_phone: c.phone,
    probation_end: addDays(o.joining, (o.probation_months || 6) * 30), employee_type: 'probation', pf_applicable: true, state: 'pre_joining' };
  const was = db.find('onboarding', x => x.candidate === c.id && db.get('employee', x.employee)?.state === 'pre_joining').at(-1); // accepted before: keep one joiner record
  const emp = was ? db.update('employee', was.employee, fields) : create(SYSTEM, 'employee', fields); if (was) db.update('onboarding', was.id, { active: false });
  db.insert('document', { name: `Offer letter ${o.number} v${o.version}`, employee: emp.id, candidate: c.id, category: 'offer', status: 'verified', version: o.version, body: o.body, active: true, created_at: now() }); // FR-19.9
  db.insert('onboarding', { name: c.name, employee: emp.id, candidate: c.id, offer: o.id, joining: o.joining, stage: 'invited', token: o.token, token_expires: addDays(o.joining, 14), details: {}, state: undefined, active: true, created_at: now() });
  const plan = db.one('plan', p => p.kind === 'onboarding' && p.active !== false); if (plan) launchPlan(SYSTEM, db.get('employee', emp.id), plan);
  for (const u of usersWithRole('ho')) notify({ user: u.id }, { title: 'Offer accepted, joiner added', body: c.name, link: `/r/employee/${emp.id}`, event: 'onboarding' });
}
const REQ_DOCS = () => S('documents.mandatory', ['identity', 'address', 'education']);
hooks.onboarding = { compute(o) { const docs = db.find('document', d => d.employee === o.employee && d.active !== false && d.category !== 'offer'); const req = REQ_DOCS(); const ok = req.filter(c => docs.some(d => d.category === c && d.status === 'verified')).length;
  const acts = db.find('activity', a => a.model === 'employee' && a.record === o.employee && a.plan); const done = acts.filter(a => a.done).length;
  return { _progress: Math.round(((ok + done + (o.consent_at ? 1 : 0) + (Object.keys(o.details || {}).length ? 1 : 0)) / (req.length + acts.length + 2)) * 100), _docs: `${ok} / ${req.length}`, _overdue: acts.filter(a => !a.done && a.due < today()).length, _link: o.token ? `/portal/${o.token}` : null }; } };
const DETAILS = ['private_address', 'personal_email', 'personal_phone', 'emergency_contact', 'emergency_phone', 'dob', 'gender', 'marital', 'pan', 'aadhaar_ref', 'uan', 'bank_name', 'bank_account', 'ifsc'];
/** Portal input comes from outside: only known fields, only short text, only valid shapes. */
function cleanDetails(raw) {
  const d = {}; for (const k of DETAILS) if (raw?.[k] != null) { const f = M.employee.fields[k], v = String(raw[k]).trim(); if (v.length > 300) fail(`${f.label} is too long`); if (v && f.options && !f.options.includes(v)) fail(`Choose a valid value for ${f.label}`); d[k] = v; }
  if (d.pan && !/^[A-Z]{5}\d{4}[A-Z]$/i.test(d.pan)) fail('PAN should look like ABCDE1234F'); if (d.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(d.ifsc)) fail('IFSC should look like HDFC0001234');
  if (d.dob && (!/^\d{4}-\d{2}-\d{2}$/.test(d.dob) || Number.isNaN(Date.parse(d.dob)) || d.dob >= today())) fail('Enter a valid date of birth'); if (d.bank_account && !/^\d{6,20}$/.test(d.bank_account.replace(/\s/g, ''))) fail('The bank account number should have 6 to 20 digits');
  return d;
}
rpc.onboardingTransfer = (ctx, { id }) => { // HR verifies and transfers the joiner's details into Core HR
  need(ctx, 'ho', 'hh'); const o = db.get('onboarding', id) || fail('Not found', 404); const e = db.get('employee', o.employee);
  if (!o.consent_at) fail('The joiner has not accepted the privacy notice yet'); if (e.state !== 'pre_joining' && ['verified', 'joined'].includes(o.stage)) fail('These details were already transferred'); // later edits on the employee record win
  const d = Object.fromEntries(Object.entries(cleanDetails(o.details)).filter(([, v]) => v)); refuseDuplicate({ ...e, ...d }); db.update('employee', e.id, d);
  const missing = REQ_DOCS().filter(c => !db.one('document', x => x.employee === e.id && x.category === c && x.status === 'verified' && x.active !== false));
  if (!missing.length && o.stage !== 'joined') db.update('onboarding', id, { stage: 'verified' });
  post(ctx, 'onboarding', id, 'track', `Details transferred to the employee record${missing.length ? `. Still to verify: ${missing.join(', ')}` : ' and verified'}`); db.audit(ctx.user, 'onboarding_transfer', 'employee', e.id, Object.keys(d).join(', '));
  return { ok: true, missing };
};
/** Candidate portal (FR-20). The link token is the only credential, and it expires. OTP is an SMS/email integration seam. */
export function portal(token, body) {
  const offer = token && db.one('offer', o => o.token === token); const ob = token && db.one('onboarding', o => o.token === token);
  if (!offer) fail('This link is not valid. Ask your recruiter for a new one.', 404);
  if (ob ? ob.token_expires < today() : ['expired', 'withdrawn', 'declined'].includes(offer.state) || (offer.state === 'sent' && offer.expiry && offer.expiry < today())) fail('This link has expired. Ask your recruiter for a new one.', 410);
  const c = db.get('candidate', offer.candidate);
  if (body) {
    const { action } = body;
    if (['accept', 'decline', 'change'].includes(action)) {
      if (offer.state !== 'sent') fail('This offer is no longer open for a response');
      if (action !== 'accept' && !String(body.note || '').trim()) fail('Tell us a little more so the recruiter can respond');
      if (action === 'accept') oneAccepted(offer);
      if (action === 'accept' && !body.consent) fail('Please accept the privacy notice to continue'); // FR-20.10 consent before documents
      if (action === 'accept') db.insert('consent', { subject: c.name, purpose: 'processing', notice_version: db.find('notice', n => n.audience === 'candidate').at(-1)?.version, given: true, at: now(), active: true });
      db.update('offer', offer.id, { response_note: body.note || null });
      setState(SYSTEM, 'offer', offer.id, { accept: 'accepted', decline: 'declined', change: 'change_requested' }[action], body.note);
      if (action === 'accept') { const o2 = db.one('onboarding', o => o.token === token); db.update('onboarding', o2.id, { consent_at: now() }); db.update('consent', db.all('consent').at(-1).id, { employee: o2.employee }); }
    } else if (!ob) fail('Accept the offer first');
    else if (action === 'details') {
      if (['verified', 'joined'].includes(ob.stage)) fail('HR has already verified your details. Contact HR to change them.');
      const d = cleanDetails(body.details);
      db.update('onboarding', ob.id, { details: { ...ob.details, ...d }, stage: ob.stage === 'invited' ? 'details' : ob.stage });
    } else if (action === 'document') {
      if (!body.file || !body.category) fail('Choose a document type and a file'); if (!M.document.fields.category.options.includes(body.category) || body.category === 'offer') fail('Choose a document type from the list');
      const att = db.get('attachment', body.file); if (!att?.portal || att.record) fail('Upload the file again'); // only a file uploaded here, never someone else's by number
      const prev = db.find('document', d => d.employee === ob.employee && d.category === body.category && d.active !== false);
      const doc = db.insert('document', { name: String(body.name || body.category).slice(0, 120), employee: ob.employee, candidate: c.id, category: body.category, file: body.file, status: 'pending', version: prev.length + 1, mandatory: REQ_DOCS().includes(body.category), active: true, created_at: now() }); db.update('attachment', att.id, { model: 'document', record: doc.id });
      if (['invited', 'details'].includes(ob.stage)) db.update('onboarding', ob.id, { stage: 'documents' });
    } else fail('Unknown action');
  }
  const o = db.one('offer', x => x.token === token); const b = db.one('onboarding', x => x.token === token);
  return { name: c.name, offer: { number: o.number, state: o.state, body: o.body, expiry: o.expiry, designation: o.designation, joining: o.joining },
    notice: db.find('notice', n => n.audience === 'candidate' && n.active !== false).at(-1) || null,
    onboarding: b && { stage: b.stage, joining: b.joining, details: b.details || {}, required: REQ_DOCS(), documents: db.find('document', d => d.employee === b.employee && d.active !== false && d.category !== 'offer').map(d => ({ id: d.id, name: d.name, category: d.category, status: d.status, version: d.version })),
      tasks: db.find('activity', a => a.model === 'employee' && a.record === b.employee && a.plan).map(a => ({ summary: a.summary, due: a.due, done: a.done })) } };
}
hooks.document = {
  beforeSave(rec, old, ctx) { // only HR verifies, and never their own papers
    const hr = ctx.system || ((ctx.su || ctx.roles.has('ho') || ctx.roles.has('hh')) && rec.employee !== ctx.emp);
    if (!old) { const status = (hr && rec.status) || 'pending'; return { status, ...(status !== 'pending' ? { verified_by: ctx.user.id } : {}), version: rec.version || db.find('document', d => d.employee === rec.employee && d.category === rec.category).length + 1 }; }
    const judged = rec.status !== old.status; if (judged && !hr) fail('Only HR can verify a document, and not their own', 403);
    if (!judged && ['file', 'category', 'expiry'].some(k => (rec[k] ?? null) !== (old[k] ?? null))) return { status: 'pending', verified_by: null }; // a changed document has to be checked again
    if (judged) return { verified_by: rec.status === 'pending' ? null : ctx.user.id };
  },
  afterWrite(rec, old) { if (rec.status !== old.status && rec.employee) notify({ employee: rec.employee }, { title: `Document ${rec.status}`, body: rec.name, link: `/r/document/${rec.id}`, event: 'document' }); },
};

// ============================== travel and expenses (FR-10, FR-22) ==============================
function expenseFlags(x, self) {
  const flags = []; const trip = db.get('trip', x.trip); const lim = S('expense.limits', { food: 500, stay: 2500, local: 400 });
  if (lim[x.kind]) { const dayTotal = db.find('expense', e => e.id !== self && e.employee === x.employee && e.date === x.date && e.kind === x.kind && e.active !== false && e.state !== 'refused').reduce((s, e) => s + (e.amount || 0), 0) + (x.amount || 0); if (dayTotal > lim[x.kind]) flags.push('over_limit'); }
  if (!x.receipt && (x.amount || 0) > S('expense.receipt_above', 200) && x.kind !== 'mileage') flags.push('missing_receipt');
  if (db.one('expense', e => e.id !== self && e.employee === x.employee && e.date === x.date && e.kind === x.kind && e.amount === x.amount && e.active !== false)) flags.push('duplicate');
  if ((trip && (x.date < trip.from || x.date > trip.to)) || diffDays(x.date, today()) > S('expense.max_age_days', 30)) flags.push('out_of_date');
  return flags;
}
hooks.expense = {
  beforeSave(rec, old, ctx, raw) {
    const p = {};
    if (rec.kind === 'mileage') { if (!(rec.km > 0)) fail('Enter the distance in km'); p.amount = Math.round(rec.km * S('expense.mileage_rate', 9)); } // FR-22.12
    if (!((p.amount ?? rec.amount) > 0)) fail('Enter an amount');
    const trip = db.get('trip', rec.trip); if (trip && trip.employee !== rec.employee) fail('This trip belongs to someone else');
    if (trip && !['in_progress', 'needs_info', 'approved'].includes(trip.state)) fail('Expenses can be added while the trip is approved or in progress');
    if (trip?.per_diem && rec.kind === 'food') fail('This trip uses per-diem for food. Itemised food expenses are not needed.');
    if (!old && raw?.captured_at) p.captured_at = raw.captured_at; // offline capture keeps its original time (NFR-13)
    return { ...p, flags: expenseFlags({ ...rec, ...p }, rec.id), name: rec.name || `${rec.kind} ${dm(rec.date)}` };
  },
  approvalInfo: x => ({ summary: `${x.name}, ${inr(x.amount)}${x.flags?.length ? ` (${x.flags.map(f => f.replace('_', ' ')).join(', ')})` : ''}`, lines: [{ label: 'Receipt', after: x.receipt ? 'Attached' : 'Missing' }] }),
};
export function wallet(t) { // FR-22.10
  const xs = db.find('expense', e => e.trip === t.id && e.active !== false && e.state !== 'refused');
  const days = diffDays(t.from, t.to) + 1; const perDiem = t.per_diem ? days * S('expense.per_diem', 400) : 0; // FR-22.11
  const spent = xs.reduce((s, e) => s + (e.amount || 0), 0) + perDiem; const adv = t.advance || 0;
  return { advance: adv, spent, per_diem: perDiem, balance: adv - spent, due_back: Math.max(0, adv - spent), reimburse: Math.max(0, spent - adv), count: xs.length, flagged: xs.filter(e => e.flags?.length).length, nights: t.checkin && t.checkout ? diffDays(t.checkin, t.checkout) : 0 };
}
hooks.trip = {
  beforeSave(rec, old) {
    if (rec.to < rec.from) fail('The return date is before the start date'); if (rec.advance < 0) fail('The advance cannot be negative');
    if ((rec.advance || 0) !== (old?.advance || 0) && !['approved', 'in_progress'].includes(old?.state)) fail('An advance is issued after the trip is approved and before the claim');
    if (old && old.state !== 'requested' && ['from', 'to', 'per_diem', 'estimate', 'destination'].some(k => (rec[k] || null) !== (old[k] || null))) fail('Dates, destination, estimate and per-diem are fixed once the trip is approved');
    if (!old) return { name: rec.name || `${rec.destination}, ${dm(rec.from)}` };
  },
  guard: {
    start(rec) { if (rec.from > addDays(today(), 1)) fail(`This trip starts on ${dmy(rec.from)}`); },
    submit_claim(rec) { const w = wallet(rec); if (!w.count && !w.per_diem) fail('Add at least one expense before submitting the claim'); },
    settle: rec => ({ settled_amount: wallet(rec).reimburse - wallet(rec).due_back }),
  },
  onState(rec) {
    const st = { submitted: 'submitted', verified: 'approved', settled: 'settled' }[rec.state];
    if (st) for (const e of db.find('expense', e => e.trip === rec.id && e.active !== false && e.state !== 'refused')) db.update('expense', e.id, { state: st });
    if (rec.state === 'needs_info') for (const e of db.find('expense', e => e.trip === rec.id && e.state === 'submitted')) db.update('expense', e.id, { state: 'draft' });
  },
  compute: (t, ctx, full) => ({ _wallet: wallet(t), ...(full ? { _budget: budgetLeft('travel', db.get('employee', t.employee)?.department) } : {}) }),
  approvalInfo(t) {
    const w = wallet(t);
    return t.state === 'requested' ? { summary: `${t.destination}, ${dm(t.from)}-${dm(t.to)}, est. ${inr(t.estimate)}`, lines: [{ label: 'Purpose', after: t.purpose || '-' }, { label: 'Travel budget left', after: budgetLeft('travel', db.get('employee', t.employee)?.department) }] }
      : { summary: `${t.name} claim, ${inr(w.spent)}${w.flagged ? ` (${w.flagged} flagged)` : ''}`, lines: [{ label: 'Advance', after: inr(w.advance) }, { label: 'Spent', after: inr(w.spent) }, { label: w.reimburse ? 'To reimburse' : 'Due back', after: inr(w.reimburse || w.due_back) }, { label: 'Flagged lines', after: w.flagged }] };
  },
};

// ============================== visitors (FR-16) ==============================
hooks.visit = {
  beforeSave(rec, old, ctx, raw) {
    if (old) return;
    const ctr = db.get('contractor', rec.contractor);
    if (ctr && (ctr.valid_to < rec.date || ctr.valid_from > rec.date)) fail(`${ctr.name}'s access is not valid on ${dmy(rec.date)}`); // FR-16.6
    const walkIn = raw?.walk_in && rec.host !== ctx.emp; // walk-ins wait for the host (PRD 8.2)
    if (walkIn) notify({ employee: rec.host }, { title: 'A visitor is waiting for your approval', body: rec.name, link: '/a/visitors/today', event: 'visitor', channels: 'AMW' });
    return { state: walkIn ? 'awaiting_host' : 'expected', kind: rec.kind || (ctr ? 'contractor_worker' : 'visitor'), location: rec.location || db.get('employee', rec.host)?.location };
  },
  guard: {
    check_in(rec) { if (rec.date !== today()) fail(`This visit is planned for ${dmy(rec.date)}`); return { pass_code: rid().slice(0, 6).toUpperCase(), checkin: now() }; },
    approve: () => ({ pass_code: rid().slice(0, 6).toUpperCase(), checkin: now() }),
    check_out: () => ({ checkout: now() }),
  },
  onState(rec, old) { if (rec.state === 'checked_in') notify({ employee: rec.host }, { title: 'Your visitor has checked in', body: rec.name, link: `/r/visit/${rec.id}`, event: 'visitor', channels: 'AMW' }); }, // FR-16.9
};
hooks.contractor = { compute: c => ({ _expired: !!c.valid_to && c.valid_to < today(), _expiring: !!c.valid_to && c.valid_to >= today() && diffDays(today(), c.valid_to) <= 7 }) };
rpc.visitorsToday = ctx => {
  need(ctx, 'rs', 'sa', 'ho', 'hh', 'em'); const all = ctx.su || ['rs', 'sa', 'ho', 'hh'].some(r => ctx.roles.has(r));
  const rows = db.find('visit', v => v.active !== false && (v.date === today() || ['checked_in', 'overdue'].includes(v.state)) && (all || v.host === ctx.emp)).map(v => ({ ...v, host_name: display('employee', v.host), can_desk: all, mine: v.host === ctx.emp }));
  return { rows, contractors: all ? db.find('contractor', c => c.active !== false && c.valid_to && diffDays(today(), c.valid_to) <= 7).map(c => ({ id: c.id, name: c.name, valid_to: c.valid_to, expired: c.valid_to < today() })) : [] };
};

// ============================== helpdesk and assets (FR-07.3, FR-11) ==============================
hooks.ticket = {
  beforeSave(rec, old) { if (!old) { const h = S('helpdesk.sla_hours', { high: 8, normal: 24, low: 72 })[rec.priority || 'normal']; return { priority: rec.priority || 'normal', sla_due: db.stamp(new Date(db.nowDate().getTime() + h * 36e5)), assignee: rec.assignee || usersWithRole('ho')[0]?.employee }; } },
  onState(rec, old) {
    if (old === 'waiting' && rec.waiting_at) db.update('ticket', rec.id, { waiting_at: null, sla_due: db.stamp(new Date(new Date(rec.sla_due).getTime() + (db.nowDate() - new Date(rec.waiting_at)))) }); // time spent waiting for the employee is not HR's
    if (rec.state === 'resolved') { db.update('ticket', rec.id, { resolved_at: now() }); notify({ employee: rec.employee }, { title: 'Your ticket has an answer', body: rec.name, link: `/r/ticket/${rec.id}`, event: 'ticket' }); }
    if (rec.state === 'waiting') { db.update('ticket', rec.id, { waiting_since: today(), waiting_at: now() }); notify({ employee: rec.employee }, { title: 'HR needs more information', body: rec.name, link: `/r/ticket/${rec.id}`, event: 'ticket' }); }
  },
  compute: t => ({ _sla: ['resolved', 'closed'].includes(t.state) ? 'done' : t.state === 'waiting' ? 'paused' : t.sla_due < now() ? 'overdue' : t.sla_due?.slice(0, 10) === today() ? 'today' : 'ok' }),
};
hooks.asset = {
  guard: {
    issue(rec, ctx, a) { const emp = Number(a.employee) || rec.employee; if (!emp) fail('Choose who receives the asset'); return { employee: emp, issued: today(), returned: null, acknowledged: false }; },
    take_back: () => ({ employee: null, returned: today() }),
    repair: rec => (rec.employee ? { employee: null, returned: today() } : {}), fixed: () => ({ employee: null }), retire: () => ({ employee: null }),
  },
  onState(rec, old) { if (rec.state === 'issued') notify({ employee: rec.employee }, { title: 'An asset was issued to you', body: rec.name, link: `/r/asset/${rec.id}`, event: 'asset' }); },
};
rpc.ackAsset = (ctx, { id }) => { const a = db.get('asset', id); if (a?.employee !== ctx.emp) fail('Not your asset', 403); db.update('asset', id, { acknowledged: true }); post(ctx, 'asset', id, 'track', 'Receipt acknowledged by the holder'); return { ok: true }; };

// ============================== cases, suggestions, acknowledgements (FR-09, FR-29) ==============================
/** FR-09.6: the people handling a case are never the ones it is about. */
function caseHandlers(rec) {
  const about = new Set([rec.employee, rec.respondent].filter(Boolean)); const emp = db.get('employee', rec.employee); const free = ids => [...new Set((ids || []).filter(id => id && !about.has(id) && ['probation', 'confirmed', 'notice'].includes(db.get('employee', id)?.state)))];
  const ics = rec.kind === 'posh' ? db.find('committee', c => c.active !== false && c.presiding).sort((a, b) => (b.location === emp?.location) - (a.location === emp?.location)) : [];
  const ic = free(ics.map(c => c.presiding)).slice(0, 1); if (ic.length) return ic;
  for (const ids of [S('case.team', null), usersWithRole('hh').map(u => u.employee), usersWithRole('mg').map(u => u.employee), [db.get('employee', rec.respondent)?.manager]]) { const t = free(ids); if (t.length) return t; }
  fail('Nobody independent is available to handle this case. Please speak to the Super Admin.');
}
const askTeam = team => { for (const t of team) notify({ employee: t }, { title: 'A confidential case was assigned to you', body: 'Open the case list to review', link: '/a/compliance/cases', event: 'case' }); }; // BR-21: no case detail
hooks.case = {
  beforeSave(rec, old, ctx) {
    if (!old) { const team = caseHandlers(rec); askTeam(team); return { team, confidentiality: rec.kind === 'posh' ? 'strict' : rec.confidentiality || 'normal' }; }
    if (rec.respondent === old.respondent || !(old.team || []).includes(rec.respondent)) return;
    const rest = old.team.filter(t => t !== rec.respondent); const team = rest.length ? rest : caseHandlers(rec); if (!rest.length) askTeam(team); return { team };
  },
};
rpc.caseTeam = (ctx, { id, team }) => {
  const c = db.get('case', id); if (!c || !(c.team || []).includes(ctx.emp)) fail('Not found', 404); const ids = [...new Set((team || []).map(Number))]; if (!ids.length) fail('A case needs at least one team member');
  if (ids.some(t => t === c.employee || t === c.respondent)) fail('The person who raised the case and the person it is about cannot handle it'); if (ids.some(t => !db.get('employee', t))) fail('Employee not found', 404);
  db.update('case', id, { team: ids }); askTeam(ids.filter(t => !c.team.includes(t))); db.audit(ctx.user, 'case_team', 'case', id, `${ids.length} members`); return { ok: true };
};
rpc.poshReport = (ctx, { year = today().slice(0, 4) } = {}) => { need(ctx, 'hh'); const cs = db.find('case', c => c.kind === 'posh' && c.created_at?.startsWith(String(year))); return { year, received: cs.length, resolved: cs.filter(c => ['resolved', 'closed'].includes(c.state)).length, pending: cs.filter(c => ['open', 'investigating'].includes(c.state)).length, over_90_days: cs.filter(c => ['open', 'investigating'].includes(c.state) && diffDays(c.created_at.slice(0, 10), today()) > 90).length }; }; // counts only
const audience = (a, e) => (!a.department || a.department === e.department) && (!a.location || a.location === e.location);
/** New text needs a new acknowledgement: each one belongs to a revision. */
const nextRev = keys => (rec, old) => (old && keys.some(k => (rec[k] ?? null) !== (old[k] ?? null)) ? { rev: (old.rev || 0) + 1 } : undefined);
const ackKey = (model, id, rev) => `${model}:${id}:${rev || 0}`;
hooks.policy = { beforeSave: nextRev(['name', 'body', 'version']) };
hooks.announcement = { beforeSave: nextRev(['name', 'body']), afterCreate: a => announce(a), afterWrite: a => announce(a) };
/** Tell the audience once, on the publish date. */
function announce(a) {
  const from = a.publish || a.created_at?.slice(0, 10) || ''; if (a.announced || a.active === false || from > today() || from < addDays(today(), -7) || (a.expiry && a.expiry < today())) return; // older ones were live before this existed
  db.update('announcement', a.id, { announced: true }); for (const e of activeEmps().filter(e => audience(a, e))) notify({ employee: e.id }, { title: a.ack_required ? 'New announcement to acknowledge' : 'New announcement', body: a.name, link: '/', event: 'announcement', key: `ann:${a.id}` });
}
export const announceDue = () => { for (const a of db.all('announcement')) announce(a); };
rpc.myNotices = ctx => { // announcements and policies the user must read / acknowledge (FR-29)
  const e = db.get('employee', ctx.emp); if (!e) return [];
  const acked = new Set(db.find('ack', a => a.employee === e.id).map(a => ackKey(a.model, a.record, a.rev)));
  const ann = db.find('announcement', a => a.active !== false && (!a.publish || a.publish <= today()) && (!a.expiry || a.expiry >= today()) && audience(a, e)).map(a => ({ model: 'announcement', id: a.id, title: a.name, body: a.body, date: a.publish, ack_required: !!a.ack_required, rev: a.rev }));
  const pol = db.find('policy', p => p.active !== false && p.state === 'published' && p.ack_required).map(p => ({ model: 'policy', id: p.id, title: `${p.name} ${p.version || ''}`.trim(), body: '', date: p.updated_at?.slice(0, 10), ack_required: true, rev: p.rev }));
  return [...ann, ...pol].map(n => ({ ...n, acked: acked.has(ackKey(n.model, n.id, n.rev)) })).sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1));
};
rpc.acknowledge = (ctx, { model, id }) => {
  if (!['announcement', 'policy', 'notice'].includes(model) || !db.get(model, id)) fail('Not found', 404); if (!ctx.emp) fail('No employee record is linked to your account'); const rev = db.get(model, id).rev || 0;
  if (!db.one('ack', a => a.employee === ctx.emp && a.model === model && a.record === Number(id) && (a.rev || 0) === rev)) db.insert('ack', { employee: ctx.emp, model, record: Number(id), rev, title: display(model, id), at: now(), active: true });
  return { ok: true };
};
rpc.ackReport = (ctx, { model, id }) => { need(ctx, 'hh', 'ho'); const rec = db.get(model, id) || fail('Not found', 404); const emps = activeEmps().filter(e => model !== 'announcement' || audience(rec, e)); const done = new Set(db.find('ack', a => a.model === model && a.record === Number(id) && (a.rev || 0) === (rec.rev || 0)).map(a => a.employee)); return { total: emps.length, acknowledged: emps.filter(e => done.has(e.id)).length, pending: emps.filter(e => !done.has(e.id)).map(e => ({ id: e.id, name: e.name })) }; };

// ============================== privacy and consent centre (FR-30) ==============================
hooks.privacy_request = { beforeSave: (rec, old) => (!old ? { due: addDays(today(), S('privacy.response_days', 30)) } : undefined), afterCreate(rec) { for (const u of usersWithRole('hh')) notify({ user: u.id }, { title: 'Data request received', body: 'Open the privacy centre', link: `/r/privacy_request/${rec.id}`, event: 'privacy', channels: 'AE' }); } };
hooks.consent = { beforeSave: (rec, old) => ({ ...(old ? {} : { at: now(), notice_version: rec.notice_version || db.find('notice', n => n.audience === 'employee').at(-1)?.version }), ...(old && old.given && !rec.given ? { withdrawn_at: now() } : {}) }) };
rpc.myConsents = ctx => ['biometric', 'gps_checkin', 'whatsapp', 'background_verification'].map(purpose => { const c = db.find('consent', x => x.employee === ctx.emp && x.purpose === purpose).at(-1); return { purpose, given: !!c?.given, at: c?.at, id: c?.id }; });
rpc.setConsent = (ctx, { purpose, given }) => { // FR-30.2 capture and withdrawal
  const c = db.find('consent', x => x.employee === ctx.emp && x.purpose === purpose).at(-1);
  if (c) db.update('consent', c.id, { given: !!given, ...(given ? { at: now(), withdrawn_at: null } : { withdrawn_at: now() }) });
  else db.insert('consent', { employee: ctx.emp, subject: ctx.user.name, purpose, given: !!given, at: now(), notice_version: db.find('notice', n => n.audience === 'employee').at(-1)?.version, active: true });
  db.audit(ctx.user, given ? 'consent_given' : 'consent_withdrawn', 'consent', null, purpose); return { ok: true };
};
rpc.dataInventory = ctx => { // FR-30.6: generated from the model registry, so it cannot drift from the product
  need(ctx, 'hh', 'sa'); const out = [];
  for (const m of Object.values(M)) { const cats = {}; for (const f of Object.values(m.fields)) if (f.pii) (cats[f.pii] ||= []).push(f.label); const ret = db.one('retention', r => r.model === m.name && r.active !== false);
    for (const [cat, fields] of Object.entries(cats)) out.push({ module: m.module, record: m.label, category: cat, fields: fields.join(', '), purpose: { identity: 'Employment administration', contact: 'Communication', financial: 'Payroll and statutory payments', statutory: 'Statutory compliance', biometric: 'Attendance (device user ID only, no templates)', family: 'Benefits and emergencies' }[cat], retention: ret ? `${ret.months} months, then ${ret.action}` : 'Not set' }); }
  return out;
};
/** Everything that says who it was: personal, free-text and file fields. Dates, stage and source stay for the statistics. */
const blank = model => ({ ...Object.fromEntries(Object.values(M[model].fields).filter(f => f.pii || ['char', 'text', 'file', 'json', 'tags'].includes(f.type) || (model === 'candidate' && ['expected_ctc', 'referred_by', 'interview_at'].includes(f.name))).map(f => [f.name, null])), name: 'Anonymised', active: false, anonymised_at: now() });
/** The copies a record leaves elsewhere: chatter, tasks, notifications, approvals, files, and a candidate's offers. */
function eraseTraces(model, x) {
  if (['notification', 'outbox', 'punch'].includes(model)) return; const on = r => r.model === model && r.record === x.id; const link = `/r/${model}/${x.id}`;
  if (model === 'candidate') {
    for (const o of db.find('offer', o => o.candidate === x.id)) { eraseTraces('offer', o); db.update('offer', o.id, { body: null, token: null, clauses: null, response_note: null, ctc: null, designation: null, active: false }); }
    for (const d of db.find('document', d => d.candidate === x.id && !d.employee)) { eraseTraces('document', d); db.remove('document', d.id); }
    for (const m of db.find('outbox', m => x.email && m.to === x.email)) db.remove('outbox', m.id);
  }
  for (const m of ['message', 'activity', 'approval']) for (const r of db.find(m, on)) db.remove(m, r.id);
  for (const n of db.find('notification', n => n.link === link)) db.remove('notification', n.id);
  const own = Object.values(M[model].fields).filter(f => f.type === 'file').map(f => x[f.name]).filter(Boolean);
  for (const f of db.find('attachment', a => on(a) || own.includes(a.id))) { db.remove('attachment', f.id); if (f.path && process.env.HRMS_BACKEND !== 'memory') db.onSaved(async () => { const { error } = await db.admin().storage.from('hrms-files').remove([f.path]); if (error) throw error; }); }
}
const PURGEABLE = { visit: 'date', notification: 'at', outbox: 'at', candidate: 'stage_since', punch: 'at' };
rpc.runRetention = (ctx, { id, commit }) => { // FR-30.4: the only hard-delete path (BR-20), logged
  need(ctx, 'hh'); const r = db.get('retention', id) || fail('Not found', 404); const key = PURGEABLE[r.model];
  if (!key) fail(`Automatic purge is not available for "${r.model}". Supported: ${Object.keys(PURGEABLE).join(', ')}.`);
  const cut = addDays(today(), -Math.round((r.months || 0) * 30.44));
  const rows = db.find(r.model, x => String(x[key] || '9999').slice(0, 10) < cut && !x.anonymised_at && (r.model !== 'candidate' || (['refused'].includes(x.stage) && !x.consent)));
  if (!commit) return { count: rows.length, before: cut };
  for (const x of rows) { eraseTraces(r.model, x); r.action === 'anonymise' && M[r.model].fields.name ? db.update(r.model, x.id, blank(r.model)) : db.remove(r.model, x.id); }
  db.update('retention', id, { last_run: now(), last_count: rows.length }); db.audit(ctx.user, 'retention_purge', r.model, null, `${rows.length} records before ${cut} (${r.action})`);
  return { count: rows.length, before: cut, done: true };
};

// ============================== budgets (FR-17) ==============================
/** Each cost counts once, in the most specific budget that covers it (department and location before company-wide). */
function actual(b) {
  const covers = (x, dept, loc) => (!x.department || x.department === dept) && (!x.location || x.location === loc); const weight = x => (x.department ? 2 : 0) + (x.location ? 1 : 0);
  const rivals = db.find('budget', x => x.id !== b.id && x.category === b.category && x.year === b.year && x.state === 'approved' && x.active !== false);
  const here = (dept, loc) => covers(b, dept, loc) && !rivals.some(x => covers(x, dept, loc) && (weight(x) > weight(b) || (weight(x) === weight(b) && x.id < b.id)));
  const mine = id => { const e = db.get('employee', id); return here(e?.department, e?.location); }; const sum = (rows, f) => rows.reduce((s, x) => s + (f(x) || 0), 0);
  switch (b.category) { // BR-07: each actual traces to one source transaction
    case 'travel': return sum(db.find('expense', x => ['approved', 'settled'].includes(x.state) && x.active !== false && inFy(x.date, b.year) && mine(x.employee)), x => x.amount)
      + sum(db.find('trip', t => t.per_diem && ['verified', 'settled'].includes(t.state) && t.active !== false && inFy(t.from, b.year) && mine(t.employee)), t => wallet(t).per_diem);
    case 'salaries': return sum(db.find('payslip', p => p.published && inFy(p.period + '-01', b.year) && mine(p.employee)), p => p.gross + p.employer);
    case 'training': return sum(db.find('course', c => c.date && inFy(c.date, b.year) && c.active !== false && here(c.department)), c => c.budget);
    case 'recruitment': return sum(db.find('requisition', r => ['approved', 'closed'].includes(r.state) && inFy(r.created_at.slice(0, 10), b.year) && here(db.get('job', r.job)?.department, db.get('job', r.job)?.location)), r => r.budget);
    case 'rewards': return sum(db.find('nomination', n => n.state === 'approved' && inFy(n.created_at.slice(0, 10), b.year) && mine(n.nominee)), n => n.points * S('rewards.point_value', 0));
    case 'welfare': return sum(db.find('benefit', x => x.active !== false && inFy(x.enrolled || x.created_at?.slice(0, 10) || '', b.year) && mine(x.employee)), x => x.premium);
    default: return 0;
  }
}
hooks.budget = {
  beforeSave: (rec, old) => (!old ? { year: rec.year || fy() } : undefined),
  compute(b) { const a = actual(b); return { _actual: a, _variance: (b.amount || 0) - a, _pct: b.amount ? Math.round((a / b.amount) * 100) : 0 }; },
  approvalInfo: b => ({ summary: `${b.name}, ${inr(b.amount)} for ${b.year}`, lines: [{ label: 'Category', after: b.category }, { label: 'Department', after: display('department', b.department) || 'All' }] }),
};
export function budgetLeft(category, department) { // FR-17.9 shown at request time
  const bs = db.find('budget', b => b.category === category && b.state === 'approved' && b.year === fy() && (!b.department || b.department === department) && b.active !== false);
  if (!bs.length) return 'No budget set'; const amt = bs.reduce((s, b) => s + b.amount, 0), act = bs.reduce((s, b) => s + actual(b), 0);
  return `${inr(amt - act)} of ${inr(amt)}${act > amt ? ' (overspent)' : ''}`;
}
rpc.budgetCheck = (ctx, { category, department }) => ({ text: budgetLeft(category, department ?? db.get('employee', ctx.emp)?.department) });

// ============================== recognition and exit feedback (FR-21, FR-23) ==============================
hooks.nomination = {
  beforeSave(rec, old, ctx) {
    if (old) return; if (rec.nominee === rec.nominator) fail('You cannot nominate yourself');
    const n = db.find('nomination', x => x.nominator === rec.nominator && x.created_at?.slice(0, 7) === today().slice(0, 7)).length;
    if (n >= S('recognition.monthly_limit', 3)) fail(`You can make ${S('recognition.monthly_limit', 3)} nominations a month`); // FR-21.3
    return { period: rec.period || today().slice(0, 7), points: 0 }; // FR-21.7: nothing posts to payroll
  },
  onState(rec) { if (rec.state === 'approved') { db.update('nomination', rec.id, { points: S('recognition.points', { peer_appreciation: 10 })[rec.category] ?? 50 }); notify({ employee: rec.nominee }, { title: 'You have been recognised', body: String(rec.category).replace(/_/g, ' '), link: '/a/recognition/wall', event: 'recognition' }); } },
  approvalInfo: n => ({ summary: `${display('employee', n.nominee)} for ${String(n.category).replace(/_/g, ' ')}`, lines: [{ label: 'Why', after: n.reason }] }),
};
rpc.wall = (ctx, { location } = {}) => db.find('nomination', n => n.state === 'approved' && n.active !== false && (!location || db.get('employee', n.nominee)?.location === Number(location))).sort((a, b) => b.id - a.id).slice(0, 60)
  .map(n => ({ id: n.id, nominee: n.nominee, name: display('employee', n.nominee), by: display('employee', n.nominator), category: n.category, reason: n.reason, period: n.period, points: n.points, location: display('location', db.get('employee', n.nominee)?.location) }));
hooks.exit_feedback = { readRule: (r, ctx, s) => (r.employee === ctx.emp ? true : s.all && (ctx.su || S('exit.identifiable_roles', ['hh', 'ho']).some(x => ctx.roles.has(x)))) }; // FR-23.6, BR-09
rpc.exitTrends = ctx => { // aggregates only
  need(ctx, 'hh', 'ho', 'mg', 'dm'); const fb = db.all('exit_feedback'); const seps = db.find('separation', s => s.state !== 'withdrawn');
  const by = (rows, key) => Object.entries(rows.reduce((m, r) => { const k = key(r) || 'Not stated'; m[k] = (m[k] || 0) + 1; return m; }, {})).map(([label, value]) => ({ label: label.replace(/_/g, ' '), value })).sort((a, b) => b.value - a.value);
  const dims = ['role', 'management', 'environment', 'compensation', 'growth', 'workload', 'culture'];
  return { total: seps.length, responses: fb.length, reasons: by(seps, s => s.reason), departments: by(seps, s => display('department', db.get('employee', s.employee)?.department)),
    tenure: by(seps, s => { const y = diffDays(db.get('employee', s.employee)?.joining || s.lwd, s.lwd) / 365; return y < 1 ? 'Under 1 year' : y < 3 ? '1-3 years' : 'Over 3 years'; }),
    ratings: fb.length >= S('exit.min_group', 3) ? dims.map(d => ({ label: d, value: Math.round((fb.reduce((s, f) => s + (f[d] || 0), 0) / fb.filter(f => f[d]).length || 0) * 10) / 10 })) : [], small: fb.length < S('exit.min_group', 3) };
};

// ============================== appraisals (FR-06) ==============================
const wavg = (goals, k) => { const g = (goals || []).filter(x => x[k] > 0); const w = g.reduce((s, x) => s + (x.weight || 1), 0); return w ? Math.round((g.reduce((s, x) => s + x[k] * (x.weight || 1), 0) / w) * 10) / 10 : null; };
hooks.campaign = { onState(rec, old, ctx) { // FR-06.6
  if (rec.state !== 'running') return; let n = 0;
  for (const e of activeEmps().filter(e => !rec.department || e.department === rec.department)) { if (db.one('appraisal', a => a.campaign === rec.id && a.employee === e.id)) continue;
    const goals = db.find('goal', g => g.employee === e.id && g.active !== false).map(g => ({ goal: g.name, kpi: g.kpi, weight: 1 }));
    create(SYSTEM, 'appraisal', { employee: e.id, campaign: rec.id, manager: e.manager, kind: 'annual', goals: goals.length ? goals : S('appraisal.default_goals', ['Quality of work', 'Ownership', 'Teamwork']).map(goal => ({ goal, weight: 1 })) }); n++;
    notify({ employee: e.id }, { title: 'Your self-assessment is open', body: rec.name, link: '/a/appraisals/mine', event: 'appraisal' }); }
  db.audit(ctx.user, 'launch_campaign', 'campaign', rec.id, `${n} appraisals`);
}, compute(c) { const a = db.find('appraisal', x => x.campaign === c.id); return { _total: a.length, _self_done: a.filter(x => x.state !== 'self').length, _manager_done: a.filter(x => ['calibration', 'done'].includes(x.state)).length, _done: a.filter(x => x.state === 'done').length }; } };
hooks.appraisal = {
  beforeSave(rec, old, ctx) {
    if (old?.state === 'done') fail('This appraisal is finalised and can no longer be changed');
    let goals = rec.goals || [];
    for (const g of goals) { if (['self', 'manager'].some(k => g[k] != null && g[k] !== '' && Number(g[k]) !== 0 && !(g[k] >= 1 && g[k] <= 5))) fail('Ratings go from 1 to 5'); if (g.weight != null && g.weight !== '' && !(g.weight > 0)) fail('A goal weight must be more than 0'); }
    if (old && !ctx.system && !ctx.su) { // each side can only write its own columns (FR-06.7)
      const mine = rec.employee === ctx.emp; const keep = mine ? ['manager', 'manager_comment'] : ['self', 'self_comment'];
      goals = goals.map((g, i) => ({ ...g, ...Object.fromEntries(keep.map(k => [k, old.goals?.[i]?.[k]])) }));
      if (mine) return { goals, self_rating: wavg(goals, 'self'), manager_rating: old.manager_rating, potential: old.potential, final_rating: old.final_rating, summary: old.summary };
    }
    return { goals, self_rating: wavg(goals, 'self'), manager_rating: wavg(goals, 'manager') };
  },
  guard: {
    submit_self(rec) { if ((rec.goals || []).some(g => !(g.self > 0))) fail('Rate every goal before submitting'); },
    submit_manager(rec, ctx) { if (rec.employee === ctx.emp) fail('You cannot assess yourself', 403); if ((rec.goals || []).some(g => !(g.manager > 0))) fail('Rate every goal before submitting'); if (!rec.potential) fail('Set the potential rating'); },
    finalise(rec, ctx, a) { const final_rating = Number(a.final_rating) || rec.manager_rating; if (!(final_rating >= 1 && final_rating <= 5)) fail('Ratings go from 1 to 5'); return { final_rating }; },
  },
  onState(rec) { if (rec.state === 'manager') notify({ employee: rec.manager }, { title: 'Self-assessment submitted', body: display('employee', rec.employee), link: `/r/appraisal/${rec.id}`, event: 'appraisal' }); if (rec.state === 'done') notify({ employee: rec.employee }, { title: 'Your appraisal is complete', body: '', link: `/r/appraisal/${rec.id}`, event: 'appraisal' }); },
  compute: (a, ctx, full) => (a.employee === ctx.emp && !['done'].includes(a.state) && !ctx.su ? { goals: (a.goals || []).map(({ manager, manager_comment, ...g }) => g), manager_rating: undefined, potential: undefined, final_rating: undefined } : {}), // manager view stays hidden until done
};
rpc.nineBox = (ctx, { campaign } = {}) => { // FR-06.8
  need(ctx, 'hh', 'dm'); const perf = r => (r >= 4 ? 'high' : r >= 3 ? 'medium' : 'low');
  return db.find('appraisal', a => (!campaign || a.campaign === Number(campaign)) && a.manager_rating && a.potential && (ctx.su || ctx.roles.has('hh') || ctx.team.has(a.employee))).map(a => ({ id: a.id, employee: a.employee, name: display('employee', a.employee), performance: perf(a.final_rating || a.manager_rating), potential: a.potential, rating: a.final_rating || a.manager_rating }));
};
rpc.skillSearch = (ctx, { skill, level, location }) => activeEmps().filter(e => (!location || e.location === Number(location)) && (e.skills || []).some(s => s.skill?.toLowerCase().includes(String(skill || '').toLowerCase()) && (!level || s.level === level))) // FR-06.9
  .map(e => ({ id: e.id, name: e.name, job_title: e.job_title, location: display('location', e.location), skills: (e.skills || []).filter(s => s.skill?.toLowerCase().includes(String(skill || '').toLowerCase())) }));
hooks.compliance = { compute: c => ({ _overdue: c.state === 'pending' && c.due < today(), _soon: c.state === 'pending' && c.due >= today() && diffDays(today(), c.due) <= 7 }) };
export { completeness };
