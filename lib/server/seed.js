// seedConfig(): starting configuration for a real installation. seedDemo(): sample people and records modelled on the PRD
// mockups (Figures 1-8). Run inside db.withStore(); seedAll() returns the users that need Supabase Auth accounts.
import * as db from './db.js';
import { now, today, addDays, dow } from './db.js';
import * as E from './engine.js';
import { rpc, handle } from './api.js';
import { portal } from './ops.js';

const ins = (model, data) => db.insert(model, { active: true, created_at: now(), ...data });
const C = (code, name, calc, value, wage) => ({ code, name, kind: 'earning', calc, value, wage: !!wage });

/** Everything a real installation needs before the first employee: organisation, settings, workflows, leave types, templates. No people. */
export function seedConfig() {
  const T = today(); const year = +T.slice(0, 4);

  // ---------- organisation ----------
  const ent = ins('entity', { name: 'G-TEC Education', id_pattern: 'GT-EMP-', next_no: 1, letterhead: 'G-TEC Education' });
  const loc = {}; for (const [k, name, type, lat, lng] of [['kochi', 'Kochi HQ', 'hq', 9.9938, 76.2996], ['thrissur', 'Thrissur', 'centre', 10.5276, 76.2144], ['kozhikode', 'Kozhikode', 'centre', 11.2588, 75.7804]]) loc[k] = ins('location', { name, entity: ent.id, type, state: 'Kerala', lat, lng, geofence_m: 200 }).id;
  const dep = {}; for (const [k, name, parent, cc] of [['acad', 'Academics', null, 'CC-ACD'], ['adm', 'Admissions', null, 'CC-ADM'], ['ops', 'Operations', null, 'CC-OPS'], ['ac', 'Area Coordinators', 'ops', 'CC-OPS-AC'], ['fin', 'Finance', null, 'CC-FIN'], ['hr', 'Human Resources', null, 'CC-HR'], ['prod', 'Product Wing', null, 'CC-PRD'], ['career', 'Career Services', null, 'CC-CAR'], ['admin', 'Administration', null, 'CC-ADN']]) dep[k] = ins('department', { name, parent: parent ? dep[parent] : null, cost_centre: cc }).id;
  const shift = ins('shift', { name: 'General shift', start: '09:30', end: '18:00', grace_min: 10, break_min: 45, weekly_off: ['sun'] }).id;
  ins('shift', { name: 'Evening batch', start: '13:00', end: '21:00', grace_min: 10, break_min: 30, weekly_off: ['sun'] });
  for (const [md, name, opt] of [['01-26', 'Republic Day'], ['04-14', 'Vishu'], ['05-01', 'May Day'], ['08-15', 'Independence Day'], ['08-26', 'Thiruvonam'], ['10-02', 'Gandhi Jayanti'], ['11-14', "Children's Day"], ['12-25', 'Christmas'], ['03-04', 'Holi', true], ['11-08', 'Deepavali', true]]) ins('holiday', { name, date: `${year}-${md}`, optional: !!opt });

  // ---------- configuration (all "proposed" values; PRD 1.2) ----------
  const set = (key, label, module, value, description) => ins('setting', { key, label, module, value, description, effective: `${year - 1}-04-01` });
  set('pf.rate', 'PF employee rate', 'payroll', 0.12, 'Share of the wage base deducted for Provident Fund');
  set('pf.rate_employer', 'PF employer rate', 'payroll', 0.12, 'Employer contribution on the same base');
  set('pf.wage_ceiling', 'PF wage ceiling (monthly)', 'payroll', 15000, 'PF is computed on wages up to this amount');
  set('esi.rate_employee', 'ESI employee rate', 'payroll', 0.0075, 'Applies when gross is within the ESI limit');
  set('esi.rate_employer', 'ESI employer rate', 'payroll', 0.0325, '');
  set('esi.gross_limit', 'ESI gross limit (monthly)', 'payroll', 21000, 'Employees above this gross are outside ESI');
  set('pt.slabs', 'Professional Tax slabs (monthly gross)', 'payroll', [{ upto: 11999, amount: 0 }, { upto: 17999, amount: 120 }, { upto: 29999, amount: 180 }, { upto: 44999, amount: 300 }, { upto: null, amount: 208 }], 'Kerala slabs, proposed. Confirm with the payroll adviser.');
  set('tds.new', 'Income tax, new regime', 'payroll', { standard_deduction: 75000, rebate_upto: 1200000, cess: 0.04, slabs: [{ upto: 400000, rate: 0 }, { upto: 800000, rate: 0.05 }, { upto: 1200000, rate: 0.1 }, { upto: 1600000, rate: 0.15 }, { upto: 2000000, rate: 0.2 }, { upto: 2400000, rate: 0.25 }, { upto: null, rate: 0.3 }] }, 'Slabs, standard deduction and rebate limit');
  set('tds.old', 'Income tax, old regime', 'payroll', { standard_deduction: 50000, rebate_upto: 500000, cess: 0.04, cap_80c: 150000, slabs: [{ upto: 250000, rate: 0 }, { upto: 500000, rate: 0.05 }, { upto: 1000000, rate: 0.2 }, { upto: null, rate: 0.3 }] }, '');
  set('tax.forms', 'Tax form mapping', 'payroll', [{ from: '2026-04', certificate: 'Form 130', statement: 'Form 138', term: 'Tax year' }, { from: '0000-00', certificate: 'Form 16', statement: 'Form 24Q', term: 'Financial year' }], 'Income Tax Act 2025: Form 130 and 138 from tax year 2026-27 (FR-04.7)');
  set('wage.min_share', 'Minimum wage share of remuneration', 'payroll', 0.5, 'Labour Codes: basic + DA + retaining allowance should be at least this share (FR-04.6)');
  set('gratuity', 'Gratuity rule', 'payroll', { min_years: 5, fixed_term_min_years: 1, days_per_year: 15, divisor: 26 }, 'Fixed-term staff qualify pro rata after one year (FR-04.8)');
  set('ff.due_working_days', 'F&F due (working days after last day)', 'payroll', 2, 'Labour Codes expectation; legal to confirm (FR-04.9)');
  set('payroll.variance', 'Variance flag threshold', 'payroll', 0.2, 'Flag when net pay changes by more than this share month on month');
  set('overtime.multiplier', 'Overtime rate multiplier', 'payroll', 2, '');
  set('loan.max_multiple', 'Loan limit (multiple of monthly pay)', 'payroll', 2, '');
  set('loan.min_service_days', 'Minimum service for a loan (days)', 'payroll', 180, '');
  set('probation.days', 'Probation length (days)', 'core', 180, '');
  set('notice.days', 'Default notice period (days)', 'core', 30, '');
  set('documents.mandatory', 'Mandatory document categories', 'core', ['identity', 'address', 'education'], 'Joiners must have one verified document in each');
  set('device.offline_minutes', 'Device offline after (minutes)', 'attendance', 30, 'Admin and HR are alerted after this gap without a sync');
  set('attendance.geofence_required', 'Require geofence for mobile check-in', 'attendance', false, 'Staff marked as field are always exempt');
  set('compoff.expiry_days', 'Comp-off expires after (days)', 'timeoff', 90, '');
  set('expense.limits', 'Daily expense limits', 'travel', { food: 500, stay: 2500, local: 400 }, 'Per person per day; over-limit lines are flagged, not blocked');
  set('expense.per_diem', 'Food per-diem (per day)', 'travel', 400, '');
  set('expense.mileage_rate', 'Mileage rate (per km)', 'travel', 9, '');
  set('offer.validity_days', 'Offer validity (days)', 'recruitment', 7, '');
  set('recruitment.idle_days', 'Highlight candidates idle for (days)', 'recruitment', 7, '');
  set('helpdesk.sla_hours', 'Helpdesk SLA by priority (hours)', 'helpdesk', { high: 8, normal: 24, low: 72 }, '');
  set('privacy.response_days', 'Data request response time (days)', 'privacy', 30, '');
  set('import.rollback_hours', 'Import rollback window (hours)', 'settings', 24, '');
  set('recognition.monthly_limit', 'Nominations per person per month', 'recognition', 3, '');
  for (const [name, kind, status] of [['Fingerprint devices', 'Push API at /api/device/push', 'Register terminals under Attendance, Devices'], ['GEMS ERP and CRM', 'Shared masters', 'Not connected (master per field: Q-03)'], ['Banking', 'Bulk payment file', 'File export'], ['Email', 'Notifications', 'Not connected'], ['WhatsApp Business API', 'Reminders and approval alerts', 'Not connected (Q-12)'], ['E-signature', 'Offers and contracts', 'Not connected (Q-13)'], ['Identity / SSO', 'Supabase Auth', 'Connected']]) ins('setting', { key: 'integration.' + name, label: name, module: 'integration', value: status, description: kind });
  const wf = (type, name, steps, extra = {}) => ins('workflow', { name, type, mode: 'sequential', sla_hours: 24, steps, ...extra });
  wf('leave', 'Leave: manager, then HR for 2 or more days', [{ approver: 'leave_approver' }, { approver: 'role:hh', when: { field: 'days', op: '>=', value: 2 } }]);
  wf('attendance', 'Attendance correction: manager', [{ approver: 'manager' }], { sla_hours: 48 });
  wf('overtime', 'Overtime: manager, then HR', [{ approver: 'manager' }, { approver: 'role:hh' }], { sla_hours: 48 });
  wf('profile', 'Profile and bank changes: HR', [{ approver: 'role:hh' }]);
  wf('loan', 'Loans: manager, then HR', [{ approver: 'manager' }, { approver: 'role:hh' }], { sla_hours: 72 });
  wf('requisition', 'Requisition: HR, then Super Admin', [{ approver: 'role:hh' }, { approver: 'role:mg' }], { sla_hours: 72 });
  wf('offer', 'Offer: HR, Super Admin above ₹6 L', [{ approver: 'role:hh' }, { approver: 'role:mg', when: { field: 'ctc', op: '>', value: 600000 } }], { sla_hours: 72 });
  wf('travel', 'Travel request: manager, Super Admin above ₹5,000', [{ approver: 'manager' }, { approver: 'role:mg', when: { field: 'estimate', op: '>', value: 5000 } }]);
  wf('expense', 'Expense claim: manager, then HR', [{ approver: 'expense_approver' }, { approver: 'role:hh' }], { sla_hours: 48 });
  wf('budget', 'Budget: Super Admin', [{ approver: 'role:mg' }], { sla_hours: 96 });
  wf('recognition', 'Nomination: HR (peer appreciation is automatic)', [{ approver: 'role:hh' }], { sla_hours: 96, auto_approve: { field: 'category', op: '=', value: 'peer_appreciation' } });
  wf('resignation', 'Resignation: manager, then HR', [{ approver: 'manager' }, { approver: 'role:hh' }], { sla_hours: 48 });
  wf('change', 'Pay or job change: Super Admin', [{ approver: 'role:mg' }], { sla_hours: 72 });
  wf('settlement', 'Final settlement: Super Admin', [{ approver: 'role:mg' }], { sla_hours: 48 });

  const lt = {}; const leaveType = (k, d) => (lt[k] = ins('leave_type', { unit: 'half', paid: true, gender: 'any', probation_allowed: true, notice_allowed: true, ...d }).id);
  leaveType('cl', { name: 'Casual Leave', code: 'CL', color: '#2F7EE6', annual_days: 12, sandwich: true, long_days: 3, long_notice: 7, max_consecutive: 5, hint: 'Casual leave of more than 3 days needs 7 days notice. Weekends between leave days are counted as per Kochi policy.' });
  leaveType('sl', { name: 'Sick Leave', code: 'SL', color: '#1A9E5C', annual_days: 10, doc_after_days: 2, hint: 'A medical certificate is needed for more than 2 days.' });
  leaveType('el', { name: 'Earned Leave', code: 'EL', color: '#8E5BD6', accrual_per_month: 1.5, carry_forward_max: 30, encashable: true, probation_allowed: false, min_notice_days: 7, unit: 'day', hint: 'Earned leave accrues 1.5 days a month and is not available during probation.' });
  leaveType('comp', { name: 'Compensatory Off', code: 'COMP', color: '#E8A317', hint: 'Earned by approved work on a weekly off or holiday. Expires after 90 days.' });
  leaveType('lwp', { name: 'Leave Without Pay', code: 'LWP', color: '#6B7686', paid: false, allow_negative: true, hint: 'Unpaid. Reduces pay for the month.' });
  leaveType('mat', { name: 'Maternity Leave', code: 'ML', color: '#D64583', annual_days: 182, gender: 'female', unit: 'day', probation_allowed: false, min_service_days: 80 });

  const stStd = ins('structure', { name: 'Standard (Basic 50%)', grade: 'All', components: [C('BASIC', 'Basic', 'pct_ctc', 50, true), C('HRA', 'House Rent Allowance', 'pct_basic', 40), C('CONV', 'Conveyance', 'fixed', 1600), C('SPL', 'Special Allowance', 'balance', 0)] }).id;

  // ---------- plans, letter templates, privacy ----------
  const plan = (name, kind, tasks) => ins('plan', { name, kind, tasks });
  plan('Onboarding', 'onboarding', [{ summary: 'Collect and verify documents', role: 'ho', offset_days: -3, type: 'upload' }, { summary: 'Create email and system accounts', role: 'sa', offset_days: -1 }, { summary: 'Issue laptop and ID card', role: 'sa', offset_days: 0 }, { summary: 'Orientation and policy walkthrough', role: 'ho', offset_days: 0, type: 'meeting' }, { summary: 'Assign buddy and first-week plan', role: 'manager', offset_days: 1 }, { summary: 'Day-7 check-in', role: 'manager', offset_days: 7, type: 'call' }]);
  plan('Confirmation', 'confirmation', [{ summary: 'Probation review by manager', role: 'manager', offset_days: 0 }, { summary: 'HR review and confirmation letter', role: 'ho', offset_days: 3 }]);
  plan('Transfer', 'transfer', [{ summary: 'Handover in current team', role: 'manager', offset_days: 0 }, { summary: 'Update system access', role: 'sa', offset_days: 1 }]);
  const offPlan = plan('Offboarding', 'offboarding', [{ summary: 'Knowledge transfer plan', role: 'manager', offset_days: -14 }, { summary: 'Exit interview', role: 'ho', offset_days: -3, type: 'meeting' }, { summary: 'Recover assets', role: 'sa', offset_days: 0 }, { summary: 'Revoke system access', role: 'sa', offset_days: 0 }, { summary: 'Finance clearance', role: 'pf', offset_days: 0 }]);
  const tpl = (name, kind, body, locked) => ins('template', { name, kind, entity: ent.id, body, locked_clauses: locked || '', version: 1, state: 'published' });
  const offerT = tpl('Standard offer letter', 'offer', 'Offer {{offer_number}}\n{{today}}\n\nDear {{name}},\n\nWe are pleased to offer you the position of {{job_title}} in {{department}} at {{location}}, reporting to {{manager}}.\n\nYour proposed date of joining is {{joining}}. Your annual cost to company will be {{ctc}}, structured as follows:\n{{compensation}}\n\nYou will be on probation for {{probation_months}} months from the date of joining.\n\nThis offer is valid until {{expiry}}.', 'This offer is subject to verification of your documents and references. Employment is governed by the policies of {{entity}} as amended from time to time.').id;
  tpl('Appointment letter', 'appointment', 'Dear {{name}},\n\nFurther to your acceptance of our offer, you are appointed as {{job_title}} in {{department}}, {{location}}, with effect from {{joining}}. Your employee ID is {{employee_id}}.');
  const confT = tpl('Confirmation letter', 'confirmation', 'Dear {{name}},\n\nWe are pleased to confirm your employment as {{job_title}} with effect from {{confirmation}}. Your employee ID is {{employee_id}}.');
  tpl('Transfer letter', 'transfer', 'Dear {{name}},\n\nYou are transferred to {{department}}, {{location}}, reporting to {{manager}}, as recorded on {{today}}.');
  tpl('Salary revision letter', 'salary_revision', 'Dear {{name}},\n\nYour annual cost to company is revised to {{ctc}} as recorded on {{today}}.');
  tpl('Experience certificate', 'experience', 'To whom it may concern\n\nThis is to certify that {{name}} ({{employee_id}}) worked with {{entity}} as {{job_title}} from {{joining}} to {{last_working_day}}.');
  tpl('Relieving letter', 'relieving', 'Dear {{name}},\n\nYou are relieved from the services of {{entity}} at the close of working hours on {{last_working_day}}. Your dues have been settled.');
  tpl('Employment verification', 'verification', 'This is to confirm that {{name}} ({{employee_id}}) is employed with {{entity}} as {{job_title}} since {{joining}}.');
  tpl('Warning letter', 'warning', 'Dear {{name}},\n\nThis letter records a formal warning issued on {{today}}.');
  for (const a of ['employee', 'candidate', 'visitor']) ins('notice', { name: `Privacy notice for ${a}s`, audience: a, version: '2026.1', published: T, body: `G-TEC Education collects and uses your personal data to ${a === 'visitor' ? 'manage safe access to our premises' : a === 'candidate' ? 'assess your application and, if you join, to administer your employment' : 'administer your employment, pay and statutory obligations'}. We keep only what we need, for as long as the retention schedule allows, and you can ask to see, correct or erase your data from the Privacy page.` });
  for (const [name, model, months, action] of [['Visitor records', 'visit', 12, 'purge'], ['Unsuccessful candidates (no consent)', 'candidate', 6, 'anonymise'], ['Notifications', 'notification', 6, 'purge'], ['Attendance events', 'punch', 36, 'purge'], ['Payroll and statutory records', 'payslip', 96, 'purge']]) ins('retention', { name, model, months, action, basis: 'Proposed; confirm with legal adviser (Q-18)' });
  return { ent, loc, dep, shift, lt, stStd, offPlan };
}

/** Sample people, requests and payroll history on top of seedConfig(). Never for a real installation. */
export function seedDemo({ ent, loc, dep, shift, lt, stStd, offPlan }) {
  const T = today(); const D = n => addDays(T, n);
  const pm = k => { const d = db.nowDate(); const x = new Date(d.getFullYear(), d.getMonth() - k, 1); return `${x.getFullYear()}-${db.pad(x.getMonth() + 1)}`; };
  const year = +T.slice(0, 4);
  let seedN = 7; const rnd = n => { seedN = (seedN * 1103515245 + 12345) % 2147483648; return seedN % n; };
  db.update('entity', ent.id, { pan: 'AAACG1234K', tan: 'CHNG01234A', pf_code: 'KR/KCH/0012345', esi_code: '47000123450001001', address: 'G-TEC Tower, Kaloor, Kochi, Kerala 682017', next_no: 401 });
  const stF1 = ins('structure', { name: 'Grade F1 (legacy)', grade: 'F1', components: [C('BASIC', 'Basic', 'pct_ctc', 36, true), C('DA', 'Dearness Allowance', 'pct_ctc', 5, true), C('HRA', 'House Rent Allowance', 'pct_basic', 50), C('SPL', 'Special Allowance', 'balance', 0)], note: 'Below the 50% wage rule; to be restructured (Q-08).' }).id;

  // ---------- people ----------
  const P = [ // key, name, title, dept, loc, roles, ctc, opts
    ['anil', 'Anil Kumar', 'Chief Executive Officer', 'admin', 'kochi', ['dm'], 3000000, {}],
    ['meera', 'Meera Nair', 'HR Head', 'hr', 'kochi', ['hr'], 1500000, { mgr: 'anil' }],
    ['rajesh', 'Rajesh Varghese', 'Finance Head', 'fin', 'kochi', ['dm'], 1600000, { mgr: 'anil' }],
    ['priya', 'Priya Mathew', 'Head of Academics', 'acad', 'kochi', ['dm'], 1300000, { mgr: 'anil' }],
    ['suresh', 'Suresh Babu', 'Head of Operations', 'ops', 'kochi', ['dm'], 1250000, { mgr: 'anil' }],
    ['vishnu', 'Vishnu Prasad', 'Full Stack Developer', 'prod', 'kochi', ['dm'], 960000, { mgr: 'anil', tags: ['Core Dev'] }],
    ['neha', 'Neha Joseph', 'HR Executive', 'hr', 'kochi', [], 540000, { mgr: 'meera', tags: ['HR'] }],
    ['divya', 'Divya Raj', 'Talent Acquisition Executive', 'hr', 'kochi', [], 480000, { mgr: 'meera', tags: ['HR'] }],
    ['sneha', 'Sneha Pillai', 'Accounts Officer', 'fin', 'kochi', [], 520000, { mgr: 'rajesh', tags: ['Kochi'] }],
    ['rahul', 'Rahul Menon', 'Senior Faculty, Data Science', 'acad', 'kochi', [], 780000, { mgr: 'priya', tags: ['Kochi', 'Trainer', 'Python'], grade: 'F3 / Band B', joined: -760, st: stF1 }],
    ['midhun', 'Midhun K', 'Faculty, Digital Marketing', 'acad', 'kochi', [], 420000, { mgr: 'priya', tags: ['Probation'], state: 'probation', joined: -152, st: stF1 }],
    ['hari', 'Hari Krishnan', 'Faculty, Hardware', 'acad', 'kochi', [], 396000, { mgr: 'priya', tags: ['Notice'], joined: -1500, st: stF1 }],
    ['aisha', 'Aisha Rahman', 'Academic Counsellor', 'adm', 'kochi', [], 360000, { mgr: 'priya', tags: ['Kochi'], esi: false }],
    ['lakshmi', 'Lakshmi Nair', 'Placement Officer', 'career', 'kochi', [], 450000, { mgr: 'suresh', tags: ['Kochi'] }],
    ['arjun', 'Arjun Das', 'Centre Manager', 'ops', 'thrissur', ['dm'], 600000, { mgr: 'suresh', tags: ['Thrissur'] }],
    ['fathima', 'Fathima Nazar', 'Area Coordinator', 'ac', 'kochi', ['ac'], 432000, { mgr: 'suresh', tags: ['Field'], arr: 'field' }],
    ['joseph', 'Joseph Thomas', 'Area Coordinator', 'ac', 'kozhikode', ['ac'], 420000, { mgr: 'suresh', tags: ['Field'], arr: 'field' }],
    ['anjali', 'Anjali Varma', 'Front Office Executive', 'admin', 'kochi', ['rs'], 240000, { mgr: 'suresh', tags: ['Reception'], esi: true }],
    ['deepak', 'Deepak S', 'IT Administrator', 'admin', 'kochi', [], 600000, { mgr: 'vishnu' }],
    ['nimmy', 'Nimmy George', 'Faculty, Accounting', 'acad', 'thrissur', [], 372000, { mgr: 'arjun', tags: ['Thrissur', 'Trainer'], joined: -40, state: 'probation' }],
    ['akash', 'Akash Mohan', 'Lab Assistant', 'acad', 'kozhikode', [], 216000, { mgr: 'arjun', tags: ['Kozhikode'], joined: -36, state: 'probation', esi: true, type: 'fixed_term' }],
  ];
  const emp = {}, usr = {}, users = []; let n = 0;
  for (const [k, name, title, d, l, roles, ctc, o] of P) {
    n++; const joining = D(o.joined ?? -(900 + n * 37)); const st = o.state || 'confirmed'; const first = name.split(' ')[0].toLowerCase();
    const e = ins('employee', { name, employee_code: `GT-EMP-${String(400 - P.length + n).padStart(5, '0')}`, job_title: title, tags: o.tags || [], work_email: `${first}@gteceducation.com`, work_mobile: `+91 98470 ${10000 + n * 137}`, department: dep[d], location: loc[l], entity: ent.id, grade: o.grade || null,
      employee_type: o.type || (st === 'probation' ? 'probation' : 'permanent'), work_arrangement: o.arr || 'onsite', shift, joining, probation_end: addDays(joining, 180), confirmation: st === 'confirmed' ? addDays(joining, 180) : null, notice_days: 30, timezone: 'Asia/Kolkata', cost_centre: null,
      private_address: `${10 + n}, MG Road, ${l[0].toUpperCase() + l.slice(1)}, Kerala`, personal_email: `${first}.personal@example.com`, personal_phone: `+91 94470 ${20000 + n * 211}`, emergency_contact: 'Family member', emergency_phone: `+91 94460 ${30000 + n * 97}`, dob: `${1980 + (n * 3) % 18}-${db.pad((n % 12) + 1)}-${db.pad((n * 2) % 27 + 1)}`, gender: ['Rahul', 'Midhun', 'Hari', 'Arjun', 'Joseph', 'Deepak', 'Akash', 'Anil', 'Rajesh', 'Suresh', 'Vishnu'].some(x => name.startsWith(x)) ? 'male' : 'female', marital: n % 2 ? 'married' : 'single', nationality: 'Indian',
      pan: `ABCPK${1000 + n * 13}${'ABCDEFGHJKLMNPQRSTUVW'[n]}`, aadhaar_ref: `XXXX-XXXX-${4100 + n * 7}`, uan: `1009${10000000 + n * 4321}`, bank_name: n % 2 ? 'HDFC Bank' : 'Federal Bank', bank_account: `50100${200000000 + n * 7919}`, ifsc: n % 2 ? 'HDFC0001234' : 'FDRL0001101',
      pay_group: 'Kerala entity', structure: o.st || stStd, ctc, tax_regime: 'new', pf_applicable: true, esi_applicable: o.esi ?? ctc <= 252000, kiosk_pin: String(1000 + n), badge_id: `B${2000 + n}`, device_user_id: String(100 + n), rehire_eligible: true, state: st,
      resume: [], skills: [] });
    emp[k] = e.id;
    const u = ins('user', { name, login: `${first}@gteceducation.com`, roles, employee: e.id, location: loc[l], prefs: {} }); usr[k] = u; users.push(u);
    db.update('employee', e.id, { user: u.id });
  }
  const su = ins('user', { name: 'Anaswer (Super Admin)', login: 'admin@gteceducation.com', roles: ['su'], employee: null, location: loc.kochi, prefs: {} }); users.push(su);
  for (const [k, , , , , , , o] of P) if (o.mgr) db.update('employee', emp[k], { manager: emp[o.mgr], leave_approver: emp[o.mgr], expense_approver: emp[o.mgr] });
  for (const [d, m] of [['acad', 'priya'], ['adm', 'priya'], ['ops', 'suresh'], ['ac', 'suresh'], ['fin', 'rajesh'], ['hr', 'meera'], ['prod', 'vishnu'], ['career', 'suresh'], ['admin', 'anil']]) db.update('department', dep[d], { manager: emp[m] });
  db.update('employee', emp.rahul, { coach: emp.lakshmi, pan: null, probation_end: D(-580),
    resume: [{ title: 'Senior Faculty, Data Science', org: 'G-TEC Education, Kochi', from: '2024', to: 'now', kind: 'experience' }, { title: 'Faculty, Python & Analytics', org: 'G-TEC Education, Thrissur', from: '2021', to: '2024', kind: 'experience' }, { title: 'B.Tech Computer Science', org: 'Education', from: '2017', to: '2021', kind: 'education' }],
    skills: [{ type: 'technical', skill: 'Python', level: 'Expert' }, { type: 'technical', skill: 'Machine Learning', level: 'Advanced' }, { type: 'technical', skill: 'Power BI', level: 'Intermediate' }, { type: 'language', skill: 'Malayalam', level: 'Native' }, { type: 'language', skill: 'English', level: 'Fluent' }] });
  db.update('employee', emp.midhun, { probation_end: D(28), skills: [{ type: 'technical', skill: 'SEO', level: 'Advanced' }, { type: 'teaching', skill: 'Classroom delivery', level: 'Intermediate' }] });
  db.update('employee', emp.vishnu, { skills: [{ type: 'technical', skill: 'Python', level: 'Advanced' }, { type: 'technical', skill: 'React', level: 'Expert' }] });
  db.update('employee', emp.akash, { emergency_contact: null, emergency_phone: null, bank_account: null, ifsc: null });
  for (const [name, type] of [['Python', 'technical'], ['Machine Learning', 'technical'], ['Power BI', 'technical'], ['React', 'technical'], ['SEO', 'technical'], ['Tally', 'technical'], ['Classroom delivery', 'teaching'], ['Curriculum design', 'teaching'], ['English', 'language'], ['Malayalam', 'language'], ['Hindi', 'language'], ['Counselling', 'soft'], ['Presentation', 'soft']]) ins('skill', { name, type });
  const ctx = k => E.mkctx(usr[k]); const suCtx = E.mkctx(su);

  // ---------- policies ----------
  const pol = (name, category, version, ack) => ins('policy', { name, category, version, body: `${name}\n\nThis is the approved policy text for ${category.replace('_', ' ')}. Replace with the signed-off policy document.`, review: D(180), ack_required: !!ack, state: 'published', updated_at: now() });
  pol('Leave Policy', 'leave', 'v3', true); pol('Attendance Policy', 'attendance', 'v2'); pol('Travel and Expense Policy', 'travel', 'v2'); pol('Code of Conduct', 'conduct', 'v4', true); pol('POSH Policy', 'posh', 'v2', true); pol('Information Security Policy', 'security', 'v1');
  ins('announcement', { name: 'Annual day on 12 December', body: 'All centres close at 3 pm on 12 December for the G-TEC annual day at Kochi HQ.', publish: D(-2), expiry: D(26) });
  ins('announcement', { name: 'New leave policy from 1 December', body: 'Leave Policy v3 applies from 1 December. Please read and acknowledge it.', publish: D(-1), expiry: D(30), ack_required: true });
  ins('committee', { name: 'Internal Committee, Kochi', location: loc.kochi, presiding: emp.meera, members: 'Meera Nair, Priya Mathew, Rajesh Varghese', external: 'Adv. Latha Menon', term_from: `${year}-01-01`, term_to: `${year + 2}-12-31` });
  for (const [name, kind, day, owner] of [['PF contribution payment', 'pf', 15, 'sneha'], ['ESI contribution payment', 'esi', 15, 'sneha'], ['TDS deposit', 'tds', 7, 'sneha'], ['Professional Tax payment', 'pt', 30, 'sneha'], ['Labour Welfare Fund', 'lwf', 20, 'rajesh']])
    for (const off of [0, 1]) { const d = new Date(db.nowDate().getFullYear(), db.nowDate().getMonth() + off, day); const due = db.iso(d); ins('compliance', { name, kind, due, owner: emp[owner], state: due < T ? 'filed' : 'pending', challan: due < T ? `CH${due.replace(/-/g, '')}` : null }); }
  ins('compliance', { name: `Quarterly TDS statement (${rpcTaxForm()})`, kind: 'return', due: D(20), owner: emp.rajesh, state: 'pending' });
  function rpcTaxForm() { return 'Form 138'; }

  // ---------- devices and attendance ----------
  const dev = {}; for (const [k, name, l, point, mins] of [['ke', 'Kochi main entry', 'kochi', 'entry', 3], ['kx', 'Kochi main exit', 'kochi', 'exit', 4], ['kb', 'Kochi back gate', 'kochi', 'both', 6], ['te', 'Thrissur entry', 'thrissur', 'entry', 5], ['tx', 'Thrissur exit', 'thrissur', 'exit', 95], ['kz', 'Kozhikode gate', 'kozhikode', 'both', 8]])
    dev[k] = ins('device', { name, serial: `ZK-${k.toUpperCase()}-2291`, model: 'Fingerprint reader', location: loc[l], point, key: `demo-device-${k}`, last_sync: db.stamp(new Date(db.nowDate().getTime() - mins * 6e4)) }).id;
  const nowT = now().slice(11, 16); const t = (h, m) => `${db.pad(h)}:${db.pad(m)}`;
  const punch = (k, date, time, point, d) => ins('punch', { employee: emp[k], at: `${date}T${time}:00`, point, device: d, source: 'biometric', device_user_id: String(db.get('employee', emp[k]).device_user_id), flag: 'ok' });
  const start = pm(1) + '-01'; const onsite = P.filter(p => !p[7].arr).map(p => p[0]);
  const isHol = d => dow(d) === 0 || db.all('holiday').some(h => h.date === d && !h.optional);
  const lastWork = (() => { let d = D(-2); while (isHol(d)) d = addDays(d, -1); return d; })();
  for (let d = start; d <= T; d = addDays(d, 1)) {
    if (dow(d) === 0 || db.all('holiday').some(h => h.date === d && !h.optional)) continue;
    for (const k of onsite) {
      const e = db.get('employee', emp[k]); if (e.joining > d) continue;
      if (k === 'arjun' && (d >= D(-5) || (d.slice(0, 7) === pm(1) && ['12', '13', '14', '15'].includes(d.slice(8))))) continue; // no punches, not on leave
      if (k === 'sneha' && d === T) continue;   // on leave today
      const inD = e.location === loc.kochi ? dev.ke : e.location === loc.thrissur ? dev.te : dev.kz; const outD = e.location === loc.kochi ? dev.kx : e.location === loc.thrissur ? dev.tx : dev.kz;
      const tin = t(9, rnd(28)); const tout = t(18, rnd(40)); const lunch = ['rahul', 'anjali', 'aisha'].includes(k);
      const ev = [[tin, 'in', inD]]; if (lunch) ev.push([t(13, rnd(10)), 'out', outD], [t(13, 40 + rnd(15)), 'in', inD]); ev.push([tout, 'out', outD]);
      if (k === 'aisha' && d === lastWork) ev.splice(1, 1); // missing exit before lunch
      if (k === 'lakshmi' && d === T) { ev.length = 0; ev.push([t(9, 20), 'in', inD], [t(10, 55), 'out', outD], [t(15, 5), 'in', inD], [t(18, 10), 'out', outD]); }
      for (const [time, point, dv] of ev) if (d < T || time <= nowT) punch(k, d, time, point, dv);
    }
  }

  // ---------- leave ----------
  for (const k of Object.keys(emp)) { const e = db.get('employee', emp[k]); const months = Math.min(+T.slice(5, 7), 12);
    for (const y of [year, year + 1]) { ins('leave_alloc', { employee: e.id, type: lt.cl, days: 12, year: y, kind: 'annual', note: `Annual ${y}` }); ins('leave_alloc', { employee: e.id, type: lt.sl, days: 10, year: y, kind: 'annual', note: `Annual ${y}` }); } // next year too: the sample requests can fall after New Year
    if (e.state !== 'probation') for (let m = 1; m <= months; m++) ins('leave_alloc', { employee: e.id, type: lt.el, days: 1.5, year, kind: 'accrual', note: `Accrual ${year}-${db.pad(m)}` }); }
  ins('leave_alloc', { employee: emp.rahul, type: lt.comp, days: 2, year, kind: 'compoff', expires: `${year}-12-31`, note: 'Worked on holidays' });
  const lv = (k, type, from, to, state, days, reason) => ins('leave', { employee: emp[k], type: lt[type], from, to, unit: 'full', days, reason, state, created_by: usr[k].id });
  lv('rahul', 'cl', D(-200), D(-197), 'approved', 4, 'Family trip'); lv('rahul', 'cl', D(-13), D(-12), 'approved', 2, 'Personal work'); lv('rahul', 'sl', D(-90), D(-90), 'approved', 1, 'Fever'); lv('rahul', 'el', D(-150), D(-149), 'approved', 2, 'Travel');
  lv('sneha', 'cl', T, D(2), 'approved', 3, 'Family function'); lv('hari', 'cl', D(-30), D(-30), 'approved', 1, 'Personal');
  const mk = (k, model, data) => E.create({ ...ctx(k), source: 'mobile' }, model, data);
  const sub = (k, id) => E.act(ctx(k), 'leave', id, 'submit');
  let d1 = D(8); while (dow(d1) === 0 || dow(addDays(d1, 1)) === 0) d1 = addDays(d1, 1);
  sub('rahul', mk('rahul', 'leave', { type: lt.cl, from: d1, to: addDays(d1, 1), reason: 'Family function' }).id);
  let d2 = D(9); while (dow(d2) === 0 || dow(addDays(d2, 1)) === 0) d2 = addDays(d2, 1);
  sub('midhun', mk('midhun', 'leave', { type: lt.cl, from: d2, to: addDays(d2, 1), reason: 'Sister\'s wedding' }).id);
  let d3 = D(-3); while (dow(d3) === 0) d3 = addDays(d3, -1);
  sub('arjun', mk('arjun', 'leave', { type: lt.sl, from: d3, to: d3, reason: 'Fever, medical certificate attached' }).id);
  let d4 = D(2); while (dow(d4) === 0) d4 = addDays(d4, 1);
  const rl = mk('rahul', 'leave', { type: lt.sl, from: d4, to: d4, reason: 'Dental appointment' }); sub('rahul', rl.id); E.decide(ctx('priya'), db.one('approval', a => a.record === rl.id).id, 'approve', '');

  // ---------- other requests waiting in inboxes (Figure 4) ----------
  mk('aisha', 'regularization', { date: lastWork, kind: 'missed_punch', out_time: '13:05', reason: 'Forgot to punch out for lunch, reader was crowded' });
  mk('lakshmi', 'regularization', { date: T, kind: 'field_duty', in_time: '11:00', out_time: '15:00', reason: 'Campus drive at Rajagiri College' });
  E.decide(ctx('suresh'), db.all('approval').at(-1).id, 'approve', 'Planned visit');
  let sun = D(-1); while (dow(sun) !== 0) sun = addDays(sun, -1);
  mk('rahul', 'overtime', { date: sun, hours: 3.5, reason: 'Sunday batch for Data Science weekend cohort' });
  mk('lakshmi', 'profile_change', { values: { bank_name: 'State Bank of India', bank_account: '30211458790', ifsc: 'SBIN0070123' }, reason: 'Moved salary account from HDFC to SBI, cancelled cheque attached' });
  const loan = ins('loan', { employee: emp.vishnu, kind: 'loan', amount: 30000, emi: 5000, balance: 20000, reason: 'Medical', disbursed: D(-70), state: 'active' });

  // ---------- travel (Figure 4, FR-22) ----------
  ins('region', { employee: emp.fathima, region: 'North Kerala', purpose: 'Centre quality visits', manager: emp.suresh, from: `${year}-04-01`, to: `${year + 1}-03-31` });
  ins('region', { employee: emp.joseph, region: 'Malabar', purpose: 'Centre quality visits', manager: emp.suresh, from: `${year}-04-01`, to: `${year + 1}-03-31` });
  mk('fathima', 'trip', { destination: 'Kochi to Kannur', from: D(4), to: D(6), purpose: 'Quarterly audit of Kannur and Thalassery centres', mode: 'train', estimate: 6800, region: 'North Kerala' });
  const trip2 = ins('trip', { name: 'Kozhikode centres, this week', employee: emp.fathima, region: 'North Kerala', destination: 'Kozhikode', from: D(-2), to: D(1), purpose: 'New batch launch support', mode: 'train', estimate: 5200, advance: 5000, state: 'in_progress', stay_name: 'Hotel Malabar Gate', stay_address: 'Mavoor Road, Kozhikode', checkin: D(-2), checkout: D(1), created_by: usr.fathima.id });
  for (const [dd, kind, amount, name, rc] of [[-2, 'transport', 640, 'Train Kochi to Kozhikode', 1], [-2, 'food', 320, 'Dinner', 1], [-1, 'stay', 1800, 'Hotel Malabar Gate, night 1', 1], [-1, 'food', 410, 'Lunch and dinner', 1], [-1, 'local', 220, 'Auto to centre', 0]]) mk('fathima', 'expense', { trip: trip2.id, date: D(dd), kind, amount, name, receipt: null, ...(rc ? {} : {}) });
  const trip3 = ins('trip', { name: 'Palakkad trip', employee: emp.joseph, region: 'Malabar', destination: 'Palakkad', from: D(-9), to: D(-7), purpose: 'Centre audit', mode: 'bus', estimate: 4000, advance: 3000, state: 'in_progress', stay_name: 'KTDC Garden House', checkin: D(-9), checkout: D(-7), created_by: usr.joseph.id });
  for (const [dd, kind, amount, name] of [[-9, 'transport', 380, 'Bus to Palakkad'], [-9, 'stay', 2700, 'Stay, night 1'], [-8, 'food', 455, 'Meals'], [-8, 'stay', 0, ''], [-7, 'transport', 380, 'Return bus'], [-8, 'local', 300, 'Local conveyance']]) if (amount) mk('joseph', 'expense', { trip: trip3.id, date: D(dd), kind, amount, name });
  E.act(ctx('joseph'), 'trip', trip3.id, 'submit_claim');
  mk('aisha', 'expense', { date: D(-2), kind: 'local', amount: 180, name: 'Auto to school fair venue' });

  // ---------- recruitment (Figure 7) ----------
  const job = (name, d, l, budgeted, recruiting) => ins('job', { name, department: dep[d], location: loc[l], family: 'Faculty', grade_band: 'F1-F3', budgeted, recruiting, recruiter: emp.divya, description: `${name}. Deliver classroom and lab sessions, mentor students and maintain course material.` }).id;
  const jUx = job('Faculty, UI/UX Design (Kochi)', 'acad', 'kochi', 2, true); const jCo = job('Counsellor', 'adm', 'kochi', 3, true); const jAc = job('Area Coordinator', 'ac', 'kozhikode', 3, true); job('Senior Faculty', 'acad', 'kochi', 4, false);
  const cand = (name, j, stage, rating, source, since) => ins('candidate', { name, job: j, email: `${name.split(' ')[0].toLowerCase()}@example.com`, phone: `+91 90000 ${10000 + rnd(89999)}`, source, stage, rating, recruiter: emp.divya, stage_since: D(since), expected_ctc: 360000 + rnd(8) * 30000, consent: true, created_by: usr.divya.id }).id;
  cand('Akhil S', jUx, 'new', 2, 'naukri', -2); cand('Riya Thomas', jCo, 'new', 3, 'referral', -1); cand('Nikhil P', jUx, 'new', 1, 'career_page', -9);
  cand('Devika R', jUx, 'screening', 3, 'linkedin', -3); cand('Sanjay M', jAc, 'screening', 2, 'walk_in', -11);
  const cMeera = cand('Meera Krishna', jUx, 'interview', 4, 'referral', -2); cand('Tom Jacob', jCo, 'interview', 3, 'naukri', -4);
  db.update('candidate', cMeera, { interview_at: `${D(1)}T11:00:00`, interviewer: emp.priya, referred_by: emp.rahul });
  const cGay = cand('Gayathri V', jUx, 'screening', 5, 'linkedin', -1); const cAj = cand('Ajmal N', jAc, 'interview', 4, 'referral', -6);
  mk('priya', 'requisition', { name: 'Second UI/UX faculty for weekend batches', job: jUx, count: 1, kind: 'new', priority: 'high', budget: 40000, justification: 'Weekend batches are oversubscribed.' });
  E.act(ctx('priya'), 'requisition', db.all('requisition').at(-1).id, 'submit');
  E.write(ctx('meera'), 'candidate', cGay, { stage: 'offer' }); // opens a draft offer from the published template
  const oGay = db.one('offer', o => o.candidate === cGay); E.write(ctx('meera'), 'offer', oGay.id, { ctc: 420000, joining: D(25) }); E.act(ctx('meera'), 'offer', oGay.id, 'submit');
  E.write(ctx('meera'), 'candidate', cAj, { stage: 'offer' });
  const oAj = db.one('offer', o => o.candidate === cAj); E.write(ctx('meera'), 'offer', oAj.id, { ctc: 408000, joining: D(10) });
  E.setState(E.SYSTEM, 'offer', oAj.id, 'approved'); E.act(ctx('meera'), 'offer', oAj.id, 'send');
  const tokAj = db.get('offer', oAj.id).token; portal(tokAj, { action: 'accept', consent: true });
  portal(tokAj, { action: 'details', details: { dob: '1996-03-14', gender: 'male', private_address: 'Nadakkavu, Kozhikode', emergency_contact: 'Naseer N', emergency_phone: '+91 94470 55210', pan: 'BKLPN4821M', bank_name: 'Federal Bank', bank_account: '11220100345678', ifsc: 'FDRL0001122' } });

  // ---------- separation, assets, helpdesk, visitors ----------
  rpc.depart(ctx('meera'), { employee: emp.hari, reason: 'better_opportunity', lwd: D(12), waiver: false, plan: offPlan.id, note: 'Resignation letter received by email' });
  const asset = (name, category, serial, k) => ins('asset', { name, category, serial, condition: 'good', warranty: D(400), employee: k ? emp[k] : null, issued: k ? D(-300) : null, acknowledged: !!k, state: k ? 'issued' : 'available' });
  asset('Dell Latitude 5440', 'laptop', 'DL5440-88121', 'rahul'); asset('ID card', 'id_card', 'ID-00412', 'rahul'); asset('Wacom tablet', 'tool', 'WCM-2211', 'rahul'); asset('HP ProBook 440', 'laptop', 'HP440-55310', 'hari'); asset('ID card', 'id_card', 'ID-00398', 'hari');
  asset('Lenovo ThinkPad E14', 'laptop', 'LN-E14-77120', 'neha'); asset('Samsung Galaxy A35', 'mobile', 'SM-A35-10091', 'fathima'); asset('Dell Latitude 5440', 'laptop', 'DL5440-88140', null); asset('Projector Epson EB', 'tool', 'EP-EB-3301', null);
  const tk = (k, name, category, priority, desc) => mk(k, 'ticket', { name, category, priority, description: desc }).id;
  tk('rahul', 'Form 130 for home loan application', 'payroll', 'normal', 'Need the annual tax certificate for my bank.'); const t2 = tk('midhun', 'Leave balance looks wrong after joining', 'leave', 'normal', 'I joined mid-year, casual leave shows 12.'); tk('aisha', 'Biometric reader did not read my finger', 'attendance', 'high', 'Entry reader at the main gate failed twice.'); tk('lakshmi', 'Address proof for passport', 'documents', 'low', 'Need an employment verification letter.');
  E.act(ctx('meera'), 'ticket', t2, 'start');
  ins('article', { name: 'How do I fix a missed punch?', category: 'Attendance', body: 'Open Attendance, pick the day and choose Request correction. Your manager approves it. If the month is already locked for payroll, the correction is paid as an arrear next month.' });
  ins('article', { name: 'When is my payslip published?', category: 'Payroll', body: 'Payslips are published after the payroll run is approved by the checker and marked paid, normally on the last working day.' });
  ins('article', { name: 'How does the sandwich rule work?', category: 'Leave', body: 'For Casual Leave, weekly offs and holidays that fall between two leave days are counted as leave. The request form shows the days counted before you submit.' });
  const visit = (name, org, host, purpose, tin, tout, state, extra = {}) => ins('visit', { name, organisation: org, phone: `+91 98950 ${10000 + rnd(89999)}`, host: emp[host], purpose, date: T, expected_in: tin, expected_out: tout, location: loc.kochi, kind: 'visitor', state, consent: true, ...extra });
  visit('Ramesh Iyer', 'Infopark Recruiters', 'lakshmi', 'Placement drive planning', '11:00', '12:00', 'expected'); visit('Sara Kurian', 'Parent', 'aisha', 'Admission enquiry', '14:30', '15:00', 'expected');
  visit('Vinod P', 'Dell Service', 'deepak', 'Laptop repair pickup', '10:00', '10:30', 'checked_in', { pass_code: 'K7Q2ZD', checkin: `${T}T10:04:00` }); visit('Latha Menon', 'Advocate', 'meera', 'IC meeting', '09:30', '10:30', 'checked_out', { pass_code: 'P3M8XA', checkin: `${T}T09:28:00`, checkout: `${T}T10:41:00` });
  ins('contractor', { name: 'CoolAir HVAC Services', purpose: 'AC maintenance', contact: emp.deepak, valid_from: D(-80), valid_to: D(5), workers: 'Biju K, Shaji T', areas: 'Labs 1-4, server room', induction: true });
  ins('contractor', { name: 'BrightClean Facility', purpose: 'Housekeeping', contact: emp.anjali, valid_from: D(-200), valid_to: D(160), workers: 'Team of 4', areas: 'All floors', induction: true });

  // ---------- budgets, recognition, appraisal, training, benefits, documents ----------
  const fyNow = `${year - (+T.slice(5, 7) < 4 ? 1 : 0)}-${String(year - (+T.slice(5, 7) < 4 ? 1 : 0) + 1).slice(2)}`;
  for (const [name, category, amount, d] of [['Travel, Area Coordinators', 'travel', 600000, 'ac'], ['Recruitment', 'recruitment', 400000, null], ['Training and certification', 'training', 500000, null], ['Rewards and recognition', 'rewards', 150000, null], ['Salaries and benefits', 'salaries', 82000000, null]]) ins('budget', { name, year: fyNow, category, amount, department: d ? dep[d] : null, state: 'approved' });
  ins('nomination', { nominee: emp.rahul, nominator: emp.priya, category: 'employee_of_the_month', reason: 'Took two extra weekend batches and kept placement scores above 90%.', period: pm(1), points: 50, state: 'approved' });
  ins('nomination', { nominee: emp.neha, nominator: emp.rahul, category: 'peer_appreciation', reason: 'Sorted my address change and PF transfer in a day.', period: pm(0), points: 10, state: 'approved' });
  mk('suresh', 'nomination', { nominee: emp.fathima, category: 'employee_of_the_quarter', reason: 'Audited all eleven North Kerala centres on schedule and closed every finding.' });
  for (const [name, kpi] of [['Placement rate for Data Science batches', '85% placed within 90 days'], ['Student feedback score', '4.5 / 5 average'], ['New course material', 'Publish Power BI module']]) ins('goal', { name, employee: emp.rahul, kpi, target: kpi, progress: 60, due: `${year}-12-31` });
  ins('campaign', { name: `Annual appraisal ${year}`, period: String(year), self_deadline: D(14), manager_deadline: D(28), calibration_deadline: D(40), state: 'draft' });
  const c1 = ins('course', { name: 'POSH awareness', kind: 'mandatory', date: D(-30), provider: 'Internal Committee', budget: 0 }).id; const c2 = ins('course', { name: 'Train the trainer', kind: 'internal', date: D(20), provider: 'Academics', budget: 45000 }).id;
  for (const k of ['rahul', 'neha', 'midhun', 'aisha']) ins('enrolment', { employee: emp[k], course: c1, status: k === 'midhun' ? 'assigned' : 'completed', completed: k === 'midhun' ? null : D(-28) });
  ins('enrolment', { employee: emp.rahul, course: c2, status: 'assigned' });
  ins('benefit', { employee: emp.rahul, plan: 'medical', dependants: 'Spouse', enrolled: `${year}-04-01`, renewal: `${year + 1}-03-31`, premium: 8400 });
  for (const [name, category, status, exp] of [['Aadhaar card', 'identity', 'verified'], ['Degree certificate', 'education', 'verified'], ['Rental agreement', 'address', 'pending'], ['Appointment letter', 'contract', 'verified'], ['AWS certification', 'certificate', 'verified', D(40)]]) ins('document', { name, employee: emp.rahul, category, status, expiry: exp || null, version: 1, mandatory: ['identity', 'address', 'education'].includes(category) });

  // ---------- chatter and activities on Rahul's record (Figure 2) ----------
  E.schedule(ctx('meera'), { model: 'employee', record: emp.rahul, type: 'upload', summary: 'Upload PAN copy', assignee: usr.rahul.id, due: D(-2) });
  E.schedule(ctx('meera'), { model: 'employee', record: emp.rahul, type: 'todo', summary: 'Confirmation letter', assignee: usr.meera.id, due: T });
  E.schedule(ctx('meera'), { model: 'employee', record: emp.rahul, type: 'meeting', summary: 'Annual appraisal kickoff', assignee: usr.priya.id, due: D(5) });
  E.post(ctx('rahul'), 'employee', emp.rahul, 'message', 'Uploaded Degree_Certificate.pdf');
  E.post(ctx('priya'), 'employee', emp.rahul, 'note', 'Please share the updated KPI sheet before confirmation. @Neha Joseph');
  E.post(E.SYSTEM, 'employee', emp.rahul, 'track', 'Probation review completed. Rating: Meets expectations');
  const nextMonth = (() => { const x = new Date(db.nowDate().getFullYear(), db.nowDate().getMonth() + 1, 1); return db.iso(x); })();
  rpc.transfer(ctx('meera'), { employee: emp.vishnu, values: { cost_centre: 'CC-PRD-CORE' }, effective: nextMonth, reason: 'Core development cost centre split' });
  rpc.transfer(ctx('meera'), { employee: emp.midhun, values: { manager: emp.rahul }, effective: nextMonth, reason: 'Reporting line moves to senior faculty' });
  for (const a of db.find('approval', a => a.type === 'change' && a.state === 'pending')) E.decide(suCtx, a.id, 'approve');
  ins('consent', { employee: emp.rahul, subject: 'Rahul Menon', purpose: 'biometric', notice_version: '2026.1', given: true, at: now() });

  // ---------- payroll history: two months ago paid, last month in review (Figure 6) ----------
  db.update('employee', emp.arjun, {}); const pay = ctx('meera'), chk = suCtx;
  const run = (period) => E.create(pay, 'payroll_run', { name: `${new Date(period + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}, Kerala entity`, period, pay_group: 'Kerala entity', entity: ent.id });
  const r1 = run(pm(2)); rpc.payrollStep(pay, { id: r1.id, action: 'lock' }); rpc.payrollStep(pay, { id: r1.id, action: 'compute' });
  for (const x of db.get('payroll_run', r1.id).exceptions) rpc.payrollStep(pay, { id: r1.id, action: 'resolve', exception: x.id, note: 'Reviewed during parallel run; accepted for this period.' });
  rpc.payrollStep(pay, { id: r1.id, action: 'send' }); rpc.payrollStep(chk, { id: r1.id, action: 'approve' }); rpc.payrollStep(pay, { id: r1.id, action: 'pay' });
  ins('adjustment', { employee: emp.fathima, period: pm(1), kind: 'reimbursement', amount: 8400, note: 'Travel reimbursement', source: 'travel' });
  ins('adjustment', { employee: emp.hari, period: pm(1), kind: 'recovery', amount: 36000, note: 'Notice-period recovery', source: 'separation' });
  const r2 = run(pm(1)); rpc.payrollStep(pay, { id: r2.id, action: 'lock' }); rpc.payrollStep(pay, { id: r2.id, action: 'compute' });
  db.update('loan', loan.id, { balance: 20000 });
  ins('declaration', { employee: emp.rahul, tax_year: fyNow, regime: 'new', section_80c: 0, state: 'submitted' });

  E.schedule(suCtx, { model: 'payroll_run', record: r2.id, type: 'todo', summary: 'Clear high-severity exceptions before sending to checker', assignee: usr.meera.id, due: T });
  return users.map(u => ({ id: u.id, login: u.login, name: u.name, roles: u.roles }));
}
export const seedAll = () => seedDemo(seedConfig());
