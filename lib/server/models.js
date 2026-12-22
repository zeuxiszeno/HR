// Model registry: every HRMS record type, declared once. The generic engine (engine.js) and the
// generic client views are driven by this file, which is how one shell serves all modules (PRD 5.2).
//
// Field spec: "type[:arg] [flags]|Label"   types: char text int num money date datetime bool sel m2o tags json file
//   flags: req · track (logged in chatter) · mask (last 4 shown, reveal is audited) · ro · g:<group> · by:<role code that may set it> · pii:<category>
// Access per role (PRD 4.3): F configure/full · C create+update all · R read all · A read all (approves via engine)
//   T own team read · TC team create/update · O own record read · OC own create/update
// The roles people are given. Each one grants the internal permission codes the access rules below use.
export const ROLES = {
  su: 'Super Admin', hr: 'HR', dm: 'Department Manager', ac: 'Area Coordinator', rs: 'Reception / Security', em: 'Employee',
};
// hh HR Head, ho HR operations, rc recruitment, pf payroll/finance, sa system settings, mg management (big approvals)
export const ROLE_GRANTS = { hr: ['hh', 'ho', 'rc', 'pf'], su: ['sa', 'mg'] };
export const expandRoles = roles => [...new Set((roles || []).flatMap(r => [r, ...(ROLE_GRANTS[r] || [])]))];
// field groups (FR-01.8). `own` lets the employee see their own value.
export const GROUPS = {
  priv: { roles: ['hh', 'ho'], own: true },
  bank: { roles: ['hh', 'ho', 'pf'], own: true },
  pay: { roles: ['hh', 'pf'], own: true },
  hrset: { roles: ['hh', 'ho', 'sa'], own: false },
  secret: { roles: [], own: false },
};

const title = k => k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
function field(name, spec) {
  const [body, label] = spec.split('|');
  const [t, ...flags] = body.trim().split(/\s+/);
  const [type, arg] = t.split(':');
  const f = { name, type, label: label || title(name) };
  if (type === 'm2o') f.rel = arg;
  if (type === 'sel') f.options = arg.split(',');
  for (const fl of flags) {
    if (fl === 'req') f.required = true; else if (fl === 'track') f.track = true; else if (fl === 'mask') f.mask = true;
    else if (fl === 'ro') f.readonly = true; else if (fl.startsWith('g:')) f.group = fl.slice(2); else if (fl.startsWith('by:')) f.by = fl.slice(3); else if (fl.startsWith('pii:')) f.pii = fl.slice(4);
  }
  return f;
}
const acc = s => Object.fromEntries(s.split(/\s+/).filter(Boolean).map(p => p.split(':')));
const ALL_R = 'mg:R hh:R ho:R rc:R pf:R dm:R em:R rs:R sa:R';
const CONFIG = ALL_R.replace('hh:R', 'hh:F').replace('sa:R', 'sa:F');

const defs = {
  // ---------- organisation (FR-01.3) ----------
  entity: { label: 'Legal entity', module: 'core', access: CONFIG,
    fields: { name: 'char req', pan: 'char|PAN', tan: 'char|TAN', pf_code: 'char|PF code', esi_code: 'char|ESI code', address: 'text', id_pattern: 'char|Employee ID prefix', next_no: 'int|Next employee number', letterhead: 'text' } },
  location: { label: 'Location', module: 'core', access: CONFIG,
    fields: { name: 'char req', entity: 'm2o:entity', type: 'sel:hq,centre', state: 'char', lat: 'num', lng: 'num', geofence_m: 'int|Geofence radius (m)' } },
  department: { label: 'Department', module: 'core', access: CONFIG.replace('ho:R', 'ho:C'),
    fields: { name: 'char req', parent: 'm2o:department', manager: 'm2o:employee', cost_centre: 'char' } },
  job: { label: 'Job position', module: 'recruitment', access: ALL_R.replace('rc:R', 'rc:C').replace('hh:R', 'hh:F').replace('ho:R', 'ho:C'),
    fields: { name: 'char req|Title', department: 'm2o:department', location: 'm2o:location', family: 'char|Job family', grade_band: 'char', budgeted: 'int|Budgeted positions', recruiting: 'bool|Open for hiring', recruiter: 'm2o:employee', description: 'text' } },
  shift: { label: 'Shift', module: 'attendance', access: CONFIG,
    fields: { name: 'char req', start: 'char|Start (HH:MM)', end: 'char|End (HH:MM)', grace_min: 'int|Grace (minutes)', break_min: 'int|Break (minutes)', weekly_off: 'tags|Weekly off (sun, sat…)' } },
  holiday: { label: 'Holiday', module: 'timeoff', access: CONFIG.replace('ho:R', 'ho:C'),
    fields: { name: 'char req', date: 'date req', location: 'm2o:location', optional: 'bool|Optional (restricted) holiday' } },

  // ---------- employee (FR-01, FR-02, PRD 7.6) ----------
  employee: { label: 'Employee', module: 'core', owner: 'id', chatter: true,
    access: 'mg:R hh:C ho:C rc:R pf:R dm:R em:R sa:R',
    fields: {
      name: 'char req track pii:identity', employee_code: 'char ro|Employee ID', job_title: 'char track', tags: 'tags', photo: 'file',
      work_email: 'char pii:contact', work_mobile: 'char pii:contact', department: 'm2o:department track', job: 'm2o:job track|Job position',
      manager: 'm2o:employee track', coach: 'm2o:employee|Coach / Buddy', grade: 'char track|Grade / Band',
      entity: 'm2o:entity|Legal entity', location: 'm2o:location track', work_address: 'char', cost_centre: 'char',
      employee_type: 'sel:permanent,fixed_term,probation,intern,consultant track', work_arrangement: 'sel:onsite,hybrid,remote,field',
      shift: 'm2o:shift track', leave_approver: 'm2o:employee|Time off approver', expense_approver: 'm2o:employee', timezone: 'char',
      joining: 'date|Joining date', confirmation: 'date|Confirmation date', probation_end: 'date track', notice_days: 'int|Notice period (days)', lwd: 'date track|Last working day',
      secondary_roles: 'tags|Additional roles', resume: 'json', skills: 'json',
      private_address: 'text g:priv pii:contact', personal_email: 'char g:priv pii:contact', personal_phone: 'char g:priv pii:contact',
      emergency_contact: 'char g:priv pii:contact', emergency_phone: 'char g:priv pii:contact', dob: 'date g:priv pii:identity|Date of birth',
      gender: 'sel:female,male,other g:priv pii:identity', marital: 'sel:single,married,other g:priv pii:identity|Marital status', nationality: 'char g:priv', dependants: 'text g:priv pii:family', passport: 'char g:priv pii:identity|Passport / visa',
      pan: 'char mask g:bank pii:identity|PAN', aadhaar_ref: 'char mask g:bank pii:identity|Aadhaar reference', uan: 'char g:bank pii:statutory|UAN', esic_no: 'char g:bank pii:statutory|ESIC number',
      bank_name: 'char g:bank pii:financial', bank_account: 'char mask g:bank pii:financial', ifsc: 'char g:bank pii:financial|IFSC',
      pay_group: 'char g:pay', structure: 'm2o:structure g:pay|Salary structure', ctc: 'money track g:pay pii:financial|Annual CTC', tax_regime: 'sel:new,old g:pay',
      pf_applicable: 'bool g:pay|PF applicable', esi_applicable: 'bool g:pay|ESI applicable',
      user: 'm2o:user g:hrset|User account', kiosk_pin: 'char g:hrset|Kiosk PIN', badge_id: 'char g:hrset|Badge ID', device_user_id: 'char g:hrset pii:biometric|Biometric device user ID',
      rehire_eligible: 'bool g:hrset', retention_category: 'char g:hrset', departure_reason: 'char g:hrset', birthday_optin: 'bool|Show my birthday',
    },
    states: ['pre_joining', 'probation', 'confirmed', 'on_hold', 'notice', 'separated', 'withdrawn'],
    statusbar: ['pre_joining', 'probation', 'confirmed', 'notice', 'separated'],
    actions: {
      join: { label: 'Mark as joined', from: ['pre_joining'], to: 'probation', roles: ['ho', 'hh'], kind: 'primary' },
      withdraw: { label: 'Withdrawn', from: ['pre_joining'], to: 'withdrawn', roles: ['ho', 'hh'], reason: true },
      confirm: { label: 'Confirm', from: ['probation'], to: 'confirmed', roles: ['ho', 'hh'], kind: 'primary' },
      hold: { label: 'Put on hold', from: ['confirmed'], to: 'on_hold', roles: ['hh'], reason: true },
      resume: { label: 'Resume', from: ['on_hold'], to: 'confirmed', roles: ['hh'] },
      withdraw_notice: { label: 'Withdraw notice', from: ['notice'], to: 'confirmed', roles: ['ho', 'hh'], reason: true },
      separate: { label: 'Mark separated', from: ['notice'], to: 'separated', roles: ['ho', 'hh'], kind: 'danger', reason: true, hidden: true },
      rehire: { label: 'Rehire', from: ['separated'], to: 'probation', roles: ['ho', 'hh'], reason: true },
    } },
  change: { label: 'Scheduled change', module: 'core', approval: 'change', access: 'hh:F ho:C dm:T em:O',
    fields: { employee: 'm2o:employee req', summary: 'char', values: 'json g:pay', effective: 'date req|Effective date', reason: 'char' },
    states: ['to_approve', 'scheduled', 'applied', 'refused', 'cancelled'],
    actions: { cancel: { label: 'Cancel change', from: ['to_approve', 'scheduled'], to: 'cancelled', roles: ['ho', 'hh'], kind: 'danger' } } },
  profile_change: { label: 'Profile change request', module: 'core', chatter: true, access: 'hh:A ho:A em:OC', approval: 'profile',
    fields: { employee: 'm2o:employee req', summary: 'char', values: 'json', old: 'json', reason: 'char' },
    states: ['to_approve', 'approved', 'refused'] },
  document: { label: 'Document', module: 'core', access: 'hh:F ho:C em:OC',
    fields: { name: 'char req', employee: 'm2o:employee', candidate: 'm2o:candidate', category: 'sel:identity,address,education,experience,contract,offer,certificate,letter,other', file: 'file',
      status: 'sel:pending,verified,rejected|Verification', verified_by: 'm2o:user ro', expiry: 'date', version: 'int', mandatory: 'bool', retention: 'char|Retention category' } },
  plan: { label: 'Activity plan', module: 'core', access: CONFIG.replace('ho:R', 'ho:C'),
    fields: { name: 'char req', kind: 'sel:onboarding,confirmation,transfer,offboarding', tasks: 'json' } },

  // ---------- attendance (FR-03, FR-18) ----------
  device: { label: 'Device', module: 'attendance', access: 'hh:R ho:R sa:F',
    fields: { name: 'char req', serial: 'char', model: 'char', location: 'm2o:location', point: 'sel:entry,exit,both', key: 'char g:secret|Push key', last_sync: 'datetime' } },
  punch: { label: 'Attendance event', module: 'attendance', access: 'hh:R ho:R pf:R dm:T em:O sa:R',
    fields: { employee: 'm2o:employee', at: 'datetime req', device: 'm2o:device', point: 'sel:in,out', source: 'sel:biometric,kiosk,mobile,web,correction', device_user_id: 'char', flag: 'sel:ok,duplicate,pending_sync,review', offline_at: 'datetime|Offline capture time', lat: 'num', lng: 'num' } },
  regularization: { label: 'Attendance correction', module: 'attendance', chatter: true, approval: 'attendance', access: 'hh:A ho:C pf:R dm:T em:OC',
    fields: { employee: 'm2o:employee req', date: 'date req', kind: 'sel:missed_punch,field_duty,wrong_punch', in_time: 'char|In (HH:MM)', out_time: 'char|Out (HH:MM)', reason: 'text req' },
    states: ['submitted', 'needs_info', 'approved', 'refused'] },
  overtime: { label: 'Overtime', module: 'attendance', chatter: true, approval: 'overtime', access: 'hh:A ho:C pf:R dm:T em:OC',
    fields: { employee: 'm2o:employee req', date: 'date req', hours: 'num req', reason: 'text' },
    states: ['to_approve', 'approved', 'refused'] },
  period_lock: { label: 'Period lock', module: 'attendance', access: 'hh:R ho:R pf:R',
    fields: { period: 'char req', kind: 'sel:attendance,payroll', by: 'm2o:user', at: 'datetime' } },

  // ---------- time off (FR-03) ----------
  leave_type: { label: 'Leave type', module: 'timeoff', access: CONFIG,
    fields: { name: 'char req', code: 'char', color: 'char', unit: 'sel:day,half,hour|Smallest unit', paid: 'bool', annual_days: 'num', accrual_per_month: 'num',
      carry_forward_max: 'num', encashable: 'bool', sandwich: 'bool|Count weekly offs/holidays between leave days', probation_allowed: 'bool', notice_allowed: 'bool|Allowed in notice period',
      min_service_days: 'int', max_consecutive: 'num', min_notice_days: 'int', long_days: 'num|Long leave threshold (days)', long_notice: 'int|Notice for long leave (days)',
      gender: 'sel:any,female,male', doc_after_days: 'num|Document required after (days)', allow_negative: 'bool|Unlimited (no balance)', hint: 'text|Policy hint' } },
  leave_alloc: { label: 'Leave allocation', module: 'timeoff', access: 'hh:F ho:C pf:R dm:T em:O',
    fields: { employee: 'm2o:employee req', type: 'm2o:leave_type req', days: 'num req', year: 'int', kind: 'sel:annual,accrual,compoff,adjust,carry,lapse,encash', expires: 'date', note: 'char' } },
  leave: { label: 'Time off', module: 'timeoff', chatter: true, approval: 'leave', access: 'hh:A ho:C pf:R dm:T em:OC',
    fields: { employee: 'm2o:employee req', type: 'm2o:leave_type req', from: 'date req', to: 'date req', unit: 'sel:full,first_half,second_half,hours', hours: 'num', days: 'num ro|Days counted', reason: 'text', attachment: 'file' },
    states: ['draft', 'to_approve', 'second', 'approved', 'refused', 'cancelled'],
    stateLabels: { second: 'Second approval' },
    actions: {
      submit: { label: 'Submit', from: ['draft'], to: 'to_approve', own: true, roles: ['ho', 'hh'], kind: 'primary' },
      cancel: { label: 'Cancel', from: ['draft', 'to_approve', 'second', 'approved'], to: 'cancelled', own: true, roles: ['ho', 'hh'], kind: 'danger' },
      redraft: { label: 'Edit and resubmit', from: ['refused'], to: 'draft', own: true, roles: ['ho', 'hh'] },
    } },

  // ---------- payroll (FR-04, FR-27) ----------
  structure: { label: 'Salary structure', module: 'payroll', access: 'hh:R pf:F',
    fields: { name: 'char req', grade: 'char', components: 'json', note: 'text' } },
  payroll_run: { label: 'Payroll run', module: 'payroll', chatter: true, access: 'hh:R pf:C',
    fields: { name: 'char req', period: 'char req|Period (YYYY-MM)', pay_group: 'char', entity: 'm2o:entity', kind: 'sel:regular,off_cycle', maker: 'm2o:user ro', checker: 'm2o:user ro', locked_by: 'm2o:user ro', locked_at: 'datetime ro', bank_format: 'char', exceptions: 'json ro', totals: 'json ro' },
    states: ['draft', 'locked', 'computed', 'review', 'checker', 'approved', 'paid'],
    stateLabels: { locked: 'Inputs locked', review: 'In review', checker: 'Awaiting checker' } },
  payslip: { label: 'Payslip', module: 'payroll', access: 'hh:R pf:R em:O', // written only by the payroll steps
    fields: { run: 'm2o:payroll_run', employee: 'm2o:employee', period: 'char', days_paid: 'num', lwp: 'num|LWP days', gross: 'money', deductions: 'money', net: 'money|Net pay', employer: 'money|Employer contributions', lines: 'json', published: 'bool' } },
  adjustment: { label: 'Payroll adjustment', module: 'payroll', access: 'hh:R pf:C',
    fields: { employee: 'm2o:employee req', period: 'char req|Apply in period', kind: 'sel:arrear,recovery,bonus,reimbursement', amount: 'money req', note: 'char', source: 'char ro', recovered: 'money ro|Settled so far', run: 'm2o:payroll_run ro|Used in run', separation: 'm2o:separation ro|Used in final settlement' } },
  loan: { label: 'Loan / advance', module: 'payroll', chatter: true, approval: 'loan', access: 'hh:A pf:C em:OC',
    fields: { employee: 'm2o:employee req', kind: 'sel:advance,loan', amount: 'money req', emi: 'money req|Monthly recovery', balance: 'money ro', reason: 'text', disbursed: 'date' },
    states: ['to_approve', 'approved', 'active', 'closed', 'refused'],
    actions: { disburse: { label: 'Mark disbursed', from: ['approved'], to: 'active', roles: ['pf'], kind: 'primary' }, close: { label: 'Foreclose', from: ['active'], to: 'closed', roles: ['pf'], reason: true } } },
  declaration: { label: 'Tax declaration', module: 'payroll', access: 'hh:R pf:C em:OC',
    fields: { employee: 'm2o:employee req', tax_year: 'char req', regime: 'sel:new,old', section_80c: 'money|Investments (80C-equivalent)', hra_rent: 'money|Annual rent paid', other: 'money|Other deductions', proof: 'file' },
    states: ['draft', 'submitted', 'verified'],
    actions: { submit: { label: 'Submit', from: ['draft'], to: 'submitted', own: true, roles: ['pf'], kind: 'primary' }, verify: { label: 'Verify', from: ['submitted'], to: 'verified', roles: ['pf'], kind: 'primary' } } },
  setting: { label: 'Setting', module: 'settings', access: 'mg:R hh:F ho:R rc:R pf:F dm:R em:R rs:R sa:F',
    fields: { key: 'char req', label: 'char', module: 'char', value: 'json', description: 'char', effective: 'date|Effective from' } },

  // ---------- recruitment, offers, onboarding (FR-05, FR-19, FR-20) ----------
  requisition: { label: 'Requisition', module: 'recruitment', chatter: true, approval: 'requisition', access: 'hh:A ho:R rc:C pf:R dm:OC',
    owner: 'hiring_manager',
    fields: { name: 'char req', job: 'm2o:job req', count: 'int|Positions', kind: 'sel:new,replacement', priority: 'sel:low,normal,high', budget: 'money', hiring_manager: 'm2o:employee', justification: 'text' },
    states: ['draft', 'to_approve', 'approved', 'refused', 'closed'],
    actions: { submit: { label: 'Submit for approval', from: ['draft'], to: 'to_approve', own: true, roles: ['rc', 'hh'], kind: 'primary' }, close: { label: 'Close', from: ['approved'], to: 'closed', roles: ['rc', 'hh'] } } },
  candidate: { label: 'Application', module: 'recruitment', chatter: true, access: 'hh:R ho:R rc:C pf:R dm:R',
    fields: { name: 'char req pii:identity', job: 'm2o:job req|Applied for', email: 'char pii:contact', phone: 'char pii:contact', source: 'sel:naukri,linkedin,referral,walk_in,career_page,other', stage: 'sel:new,screening,interview,offer,joined,refused track',
      rating: 'int', recruiter: 'm2o:employee', resume: 'file', expected_ctc: 'money', stage_since: 'date ro', refuse_reason: 'sel:not_a_fit,salary,withdrew,no_show,position_closed,other', interview_at: 'datetime', interviewer: 'm2o:employee', scorecard: 'text',
      referred_by: 'm2o:employee', skills: 'tags', talent_pool: 'bool', consent: 'bool|Consent to keep data' } },
  offer: { label: 'Offer', module: 'recruitment', chatter: true, approval: 'offer', access: 'hh:A ho:R rc:C pf:R dm:R',
    fields: { number: 'char ro', candidate: 'm2o:candidate req', job: 'm2o:job', version: 'int ro', template: 'm2o:template req', designation: 'char', department: 'm2o:department', manager: 'm2o:employee', location: 'm2o:location',
      joining: 'date|Joining date', ctc: 'money track|Annual CTC', structure: 'm2o:structure|Salary structure', probation_months: 'int', clauses: 'text|Additional clauses', expiry: 'date track', body: 'text ro', token: 'char g:secret', previous: 'm2o:offer ro|Previous version', response_note: 'text ro|Candidate response' },
    states: ['draft', 'in_approval', 'approved', 'sent', 'change_requested', 'accepted', 'declined', 'expired', 'withdrawn'],
    actions: {
      submit: { label: 'Send for approval', from: ['draft'], to: 'in_approval', roles: ['rc', 'hh'], kind: 'primary' },
      send: { label: 'Send to candidate', from: ['approved'], to: 'sent', roles: ['rc', 'hh'], kind: 'primary' },
      revise: { label: 'Create new version', from: ['change_requested'], to: 'withdrawn', roles: ['rc', 'hh'], kind: 'primary' },
      withdraw: { label: 'Withdraw', from: ['draft', 'approved', 'sent', 'change_requested'], to: 'withdrawn', roles: ['rc', 'hh'], kind: 'danger', reason: true },
    } },
  template: { label: 'Letter template', module: 'compliance', access: CONFIG.replace('rc:R', 'rc:C').replace('ho:R', 'ho:C'),
    fields: { name: 'char req', kind: 'sel:offer,appointment,confirmation,promotion,transfer,salary_revision,experience,relieving,verification,warning,show_cause', entity: 'm2o:entity', body: 'text', locked_clauses: 'text', version: 'int' },
    states: ['draft', 'published'],
    actions: { publish: { label: 'Publish version', from: ['draft'], to: 'published', roles: ['hh'], kind: 'primary' }, unpublish: { label: 'Back to draft', from: ['published'], to: 'draft', roles: ['hh'] } } },
  letter: { label: 'Letter', module: 'compliance', access: 'hh:F ho:C em:O',
    fields: { number: 'char ro', employee: 'm2o:employee req', template: 'm2o:template', kind: 'char', body: 'text', issued: 'date', issued_by: 'm2o:user' } },
  onboarding: { label: 'Joiner', module: 'onboarding', chatter: true, access: 'hh:F ho:C rc:R',
    fields: { name: 'char', employee: 'm2o:employee', candidate: 'm2o:candidate', offer: 'm2o:offer', joining: 'date', stage: 'sel:invited,details,documents,verified,joined track', token: 'char g:secret', token_expires: 'date', consent_at: 'datetime', details: 'json' } },

  // ---------- performance (FR-06) ----------
  campaign: { label: 'Appraisal campaign', module: 'appraisal', access: 'hh:F ho:R dm:R',
    fields: { name: 'char req', period: 'char', department: 'm2o:department|Population (blank = all)', self_deadline: 'date', manager_deadline: 'date', calibration_deadline: 'date' },
    states: ['draft', 'running', 'closed'],
    actions: { launch: { label: 'Launch campaign', from: ['draft'], to: 'running', roles: ['hh'], kind: 'primary' }, close: { label: 'Close', from: ['running'], to: 'closed', roles: ['hh'] } } },
  appraisal: { label: 'Appraisal', module: 'appraisal', chatter: true, access: 'hh:C ho:R dm:TC em:OC',
    fields: { employee: 'm2o:employee req', campaign: 'm2o:campaign', manager: 'm2o:employee', kind: 'sel:annual,probation,confirmation', goals: 'json', self_rating: 'num', manager_rating: 'num', potential: 'sel:low,medium,high', final_rating: 'num', summary: 'text' },
    states: ['self', 'manager', 'calibration', 'done'],
    stateLabels: { self: 'Self-assessment', manager: 'Manager assessment' },
    actions: {
      submit_self: { label: 'Submit self-assessment', from: ['self'], to: 'manager', own: true, roles: ['hh'], kind: 'primary' },
      submit_manager: { label: 'Submit manager assessment', from: ['manager'], to: 'calibration', roles: ['dm', 'hh'], kind: 'primary' },
      finalise: { label: 'Finalise rating', from: ['calibration'], to: 'done', roles: ['hh'], kind: 'primary' },
    } },
  goal: { label: 'Goal', module: 'appraisal', access: 'hh:C ho:R dm:TC em:OC',
    fields: { name: 'char req', employee: 'm2o:employee req', kpi: 'char|KPI / measure', target: 'char', progress: 'int|Progress %', due: 'date' } },
  pip: { label: 'Improvement plan', module: 'appraisal', chatter: true, access: 'hh:C dm:TC em:O',
    fields: { employee: 'm2o:employee req', reason: 'text', expectations: 'text', milestones: 'text', review_date: 'date' },
    states: ['open', 'extended', 'closed'],
    actions: { extend: { label: 'Extend', from: ['open'], to: 'extended', roles: ['hh', 'dm'], reason: true }, close: { label: 'Close', from: ['open', 'extended'], to: 'closed', roles: ['hh'], reason: true } } },
  skill: { label: 'Skill', module: 'appraisal', access: CONFIG.replace('ho:R', 'ho:C'),
    fields: { name: 'char req', type: 'sel:technical,teaching,language,soft' } },
  course: { label: 'Training', module: 'appraisal', access: ALL_R.replace('hh:R', 'hh:F').replace('ho:R', 'ho:C'),
    fields: { name: 'char req', kind: 'sel:internal,external,mandatory', date: 'date', provider: 'char', department: 'm2o:department|Only department', budget: 'money' } },
  enrolment: { label: 'Training enrolment', module: 'appraisal', access: 'hh:F ho:C dm:T em:O',
    fields: { employee: 'm2o:employee req', course: 'm2o:course req', status: 'sel:assigned,completed', completed: 'date', expires: 'date|Certificate expiry' } },

  // ---------- travel & expenses (FR-10, FR-22) ----------
  region: { label: 'Region assignment', module: 'travel', access: 'hh:R ho:C pf:R dm:TC em:O',
    fields: { employee: 'm2o:employee req', region: 'char req', purpose: 'char', manager: 'm2o:employee', from: 'date', to: 'date' } },
  trip: { label: 'Trip', module: 'travel', chatter: true, approval: 'travel', access: 'hh:R pf:C dm:T em:OC',
    fields: { name: 'char req|Trip', employee: 'm2o:employee req', region: 'char', destination: 'char req', from: 'date req', to: 'date req', purpose: 'text', mode: 'sel:bus,train,own_vehicle,taxi,flight',
      estimate: 'money|Estimated cost', advance: 'money track by:pf|Advance issued', per_diem: 'bool|Use per-diem for food', stay_name: 'char|Accommodation', stay_address: 'char', checkin: 'date', checkout: 'date', settled_amount: 'money ro' },
    states: ['requested', 'approved', 'in_progress', 'submitted', 'needs_info', 'verified', 'settled', 'refused', 'cancelled'],
    actions: {
      start: { label: 'Start trip', from: ['approved'], to: 'in_progress', own: true, roles: ['pf'], kind: 'primary' },
      cancel: { label: 'Cancel trip', from: ['requested', 'approved'], to: 'cancelled', own: true, roles: ['pf'], kind: 'danger' },
      submit_claim: { label: 'Submit claim', from: ['in_progress', 'needs_info'], to: 'submitted', own: true, kind: 'primary' },
      settle: { label: 'Settle', from: ['verified'], to: 'settled', roles: ['pf'], kind: 'primary' },
    } },
  expense: { label: 'Expense', module: 'travel', chatter: true, access: 'hh:R pf:C dm:T em:OC',
    fields: { name: 'char|Description', employee: 'm2o:employee req', trip: 'm2o:trip', date: 'date req', kind: 'sel:food,stay,transport,local,mileage,other req', amount: 'money', km: 'num|Distance (km)', receipt: 'file', flags: 'tags ro', captured_at: 'datetime ro' },
    states: ['draft', 'submitted', 'approved', 'refused', 'settled'],
    approval: 'expense',
    actions: { submit: { label: 'Submit claim', from: ['draft'], to: 'submitted', own: true, kind: 'primary' }, settle: { label: 'Settle', from: ['approved'], to: 'settled', roles: ['pf'], kind: 'primary' } } },

  // ---------- visitors (FR-16) ----------
  visit: { label: 'Visit', module: 'visitors', owner: 'host', access: 'hh:R ho:R dm:C em:OC rs:C sa:F',
    fields: { name: 'char req pii:identity|Visitor name', organisation: 'char', phone: 'char pii:contact', host: 'm2o:employee req', purpose: 'char', date: 'date req', expected_in: 'char|Expected in (HH:MM)', expected_out: 'char|Expected out (HH:MM)', location: 'm2o:location',
      kind: 'sel:visitor,contractor_worker', contractor: 'm2o:contractor', id_doc: 'char|ID shown', pass_code: 'char ro', checkin: 'datetime ro', checkout: 'datetime ro', consent: 'bool|Privacy notice accepted' },
    states: ['expected', 'awaiting_host', 'checked_in', 'overdue', 'checked_out', 'no_show', 'denied'],
    actions: {
      check_in: { label: 'Check in', from: ['expected'], to: 'checked_in', roles: ['rs', 'sa'], kind: 'primary' },
      approve: { label: 'Approve entry', from: ['awaiting_host'], to: 'checked_in', own: true, roles: ['sa'], kind: 'primary' },
      deny: { label: 'Deny', from: ['awaiting_host'], to: 'denied', own: true, roles: ['sa'], kind: 'danger' },
      check_out: { label: 'Check out', from: ['checked_in', 'overdue'], to: 'checked_out', roles: ['rs', 'sa'], kind: 'primary' },
      no_show: { label: 'No-show', from: ['expected'], to: 'no_show', roles: ['rs', 'sa'] },
    } },
  contractor: { label: 'Contractor', module: 'visitors', access: 'hh:R ho:R dm:C rs:C sa:F',
    fields: { name: 'char req|Company', purpose: 'char', contact: 'm2o:employee|Internal contact', valid_from: 'date', valid_to: 'date', workers: 'text|Worker list', areas: 'char|Permitted areas', induction: 'bool|Safety induction done', permit: 'file|Work permit' } },

  // ---------- helpdesk, assets (FR-07.3, FR-11) ----------
  ticket: { label: 'Ticket', module: 'helpdesk', chatter: true, access: 'hh:C ho:C em:OC',
    fields: { name: 'char req|Subject', employee: 'm2o:employee req', category: 'sel:payroll,leave,attendance,documents,it,other', priority: 'sel:low,normal,high', assignee: 'm2o:employee', description: 'text', sla_due: 'datetime ro|SLA due', rating: 'int|Satisfaction (1-5)' },
    states: ['new', 'in_progress', 'waiting', 'resolved', 'closed'], stateLabels: { waiting: 'Waiting on employee' },
    actions: {
      start: { label: 'Start', from: ['new'], to: 'in_progress', roles: ['ho', 'hh'], kind: 'primary' },
      ask: { label: 'Ask employee', from: ['in_progress'], to: 'waiting', roles: ['ho', 'hh'] },
      reply: { label: 'I have replied', from: ['waiting'], to: 'in_progress', own: true, roles: ['ho', 'hh'], kind: 'primary' },
      resolve: { label: 'Resolve', from: ['in_progress'], to: 'resolved', roles: ['ho', 'hh'], kind: 'primary' },
      reopen: { label: 'Reopen', from: ['resolved'], to: 'in_progress', own: true },
      close: { label: 'Close', from: ['resolved', 'waiting'], to: 'closed', own: true, roles: ['ho', 'hh'] },
    } },
  article: { label: 'Knowledge article', module: 'helpdesk', access: ALL_R.replace('ho:R', 'ho:C').replace('hh:R', 'hh:F'),
    fields: { name: 'char req|Title', category: 'char', body: 'text' } },
  asset: { label: 'Asset', module: 'assets', chatter: true, access: 'hh:C ho:C sa:C em:O',
    fields: { name: 'char req', category: 'sel:laptop,desktop,mobile,id_card,uniform,tool,other', serial: 'char', condition: 'sel:new,good,fair,damaged', warranty: 'date', employee: 'm2o:employee track|Held by', issued: 'date', returned: 'date', acknowledged: 'bool' },
    states: ['available', 'issued', 'repair', 'retired'],
    actions: {
      issue: { label: 'Issue', from: ['available'], to: 'issued', roles: ['ho', 'hh', 'sa'], kind: 'primary' },
      take_back: { label: 'Return', from: ['issued'], to: 'available', roles: ['ho', 'hh', 'sa'] },
      repair: { label: 'Send for repair', from: ['available', 'issued'], to: 'repair', roles: ['ho', 'hh', 'sa'] },
      fixed: { label: 'Back from repair', from: ['repair'], to: 'available', roles: ['ho', 'hh', 'sa'] },
      retire: { label: 'Retire', from: ['available', 'repair'], to: 'retired', roles: ['hh', 'sa'], kind: 'danger', reason: true },
    } },

  // ---------- compliance, policies, cases (FR-09, FR-12, FR-29) ----------
  compliance: { label: 'Statutory item', module: 'compliance', access: 'mg:R hh:F ho:R pf:C',
    fields: { name: 'char req', kind: 'sel:pf,esi,pt,tds,lwf,return,inspection,other', due: 'date req', owner: 'm2o:employee', challan: 'char|Challan / reference', note: 'text' },
    states: ['pending', 'filed'], actions: { file: { label: 'Mark filed', from: ['pending'], to: 'filed', roles: ['pf', 'hh'], kind: 'primary' } } },
  policy: { label: 'Policy', module: 'compliance', access: ALL_R.replace('hh:R', 'hh:F'),
    fields: { name: 'char req', category: 'sel:leave,attendance,payroll,conduct,grievance,posh,travel,recruitment,performance,disciplinary,remote_work,security,separation', version: 'char', body: 'text', review: 'date|Review date', ack_required: 'bool|Acknowledgement required' },
    states: ['draft', 'published', 'retired'],
    actions: { publish: { label: 'Publish', from: ['draft'], to: 'published', roles: ['hh'], kind: 'primary' }, retire: { label: 'Retire', from: ['published'], to: 'retired', roles: ['hh'] } } },
  announcement: { label: 'Announcement', module: 'compliance', access: ALL_R.replace('hh:R', 'hh:F').replace('ho:R', 'ho:C'),
    fields: { name: 'char req|Title', body: 'text', department: 'm2o:department|Only department', location: 'm2o:location|Only location', publish: 'date', expiry: 'date', ack_required: 'bool|Acknowledgement required' } },
  ack: { label: 'Acknowledgement', module: 'compliance', access: 'hh:R ho:R em:OC',
    fields: { employee: 'm2o:employee req', model: 'char', record: 'int', title: 'char', at: 'datetime' } },
  case: { label: 'Case', module: 'compliance', chatter: true, restricted: true, access: 'em:OC',
    fields: { name: 'char req|Subject', kind: 'sel:grievance,employee_relations,posh,industrial_relations req', category: 'char', employee: 'm2o:employee|Raised by', respondent: 'm2o:employee', confidentiality: 'sel:normal,strict', team: 'json ro|Case team', description: 'text', resolution: 'text' },
    states: ['open', 'investigating', 'resolved', 'closed'],
    actions: {
      investigate: { label: 'Start investigation', from: ['open'], to: 'investigating', team: true, kind: 'primary' },
      resolve: { label: 'Resolve', from: ['open', 'investigating'], to: 'resolved', team: true, reason: true, kind: 'primary' },
      close: { label: 'Acknowledge closure', from: ['resolved'], to: 'closed', own: true, team: true },
    } },
  committee: { label: 'Internal Committee', module: 'compliance', access: 'hh:F em:R',
    fields: { name: 'char req', location: 'm2o:location', presiding: 'm2o:employee|Presiding officer', members: 'text', external: 'char|External member', term_from: 'date', term_to: 'date' } },
  suggestion: { label: 'Suggestion', module: 'compliance', anonymous: true, access: 'hh:R em:OC',
    fields: { name: 'char req|Suggestion', category: 'sel:workplace,process,culture,other', anonymous: 'bool|Submit anonymously', employee: 'm2o:employee' } },

  // ---------- privacy (FR-30) ----------
  notice: { label: 'Privacy notice', module: 'privacy', access: ALL_R.replace('hh:R', 'hh:F'),
    fields: { name: 'char req', audience: 'sel:employee,candidate,visitor', version: 'char', body: 'text', published: 'date' } },
  consent: { label: 'Consent', module: 'privacy', access: 'hh:R ho:R em:OC',
    fields: { employee: 'm2o:employee', subject: 'char|Data principal', purpose: 'sel:processing,biometric,background_verification,gps_checkin,whatsapp', notice_version: 'char', given: 'bool', at: 'datetime', withdrawn_at: 'datetime' } },
  privacy_request: { label: 'Data request', module: 'privacy', chatter: true, access: 'hh:C em:OC',
    fields: { name: 'char req|Request', employee: 'm2o:employee req', kind: 'sel:access,correction,erasure,grievance req', detail: 'text', due: 'date ro' },
    states: ['open', 'in_progress', 'done', 'rejected'],
    actions: { start: { label: 'Start', from: ['open'], to: 'in_progress', roles: ['hh'], kind: 'primary' }, done: { label: 'Complete', from: ['in_progress'], to: 'done', roles: ['hh'], reason: true, kind: 'primary' }, reject: { label: 'Reject (not lawful)', from: ['open', 'in_progress'], to: 'rejected', roles: ['hh'], reason: true, kind: 'danger' } } },
  retention: { label: 'Retention rule', module: 'privacy', access: 'hh:F sa:R',
    fields: { name: 'char req|Data category', model: 'char|Record type', months: 'int|Keep for (months)', action: 'sel:purge,anonymise', basis: 'char|Legal basis', last_run: 'datetime ro', last_count: 'int ro' } },
  breach: { label: 'Breach', module: 'privacy', chatter: true, access: 'hh:F sa:C',
    fields: { name: 'char req', detected: 'datetime', assessment: 'text', affected: 'int|People affected', notified_board: 'date|Board notified', notified_people: 'date|Data principals notified' },
    states: ['assessing', 'notified', 'closed'], actions: { notify: { label: 'Mark notified', from: ['assessing'], to: 'notified', roles: ['hh'], kind: 'primary' }, close: { label: 'Close', from: ['notified', 'assessing'], to: 'closed', roles: ['hh'], reason: true } } },

  // ---------- budget, recognition, separation (FR-13, FR-17, FR-21, FR-23) ----------
  budget: { label: 'Budget', module: 'budget', chatter: true, approval: 'budget', access: 'mg:A hh:C rc:R pf:C dm:R',
    fields: { name: 'char req', year: 'char req|Financial year', category: 'sel:recruitment,salaries,training,travel,engagement,welfare,rewards,administration req', department: 'm2o:department', location: 'm2o:location', amount: 'money req', note: 'text' },
    states: ['draft', 'to_approve', 'approved', 'refused'],
    actions: { submit: { label: 'Submit for approval', from: ['draft', 'refused'], to: 'to_approve', roles: ['hh', 'pf'], kind: 'primary' } } },
  nomination: { label: 'Nomination', module: 'recognition', approval: 'recognition', owner: 'nominator', access: 'hh:A ho:R dm:R em:OC',
    fields: { nominee: 'm2o:employee req', nominator: 'm2o:employee', category: 'sel:employee_of_the_month,employee_of_the_quarter,peer_appreciation,customer_champion,innovation req', reason: 'text req', period: 'char', points: 'int' },
    states: ['nominated', 'approved', 'refused'] },
  separation: { label: 'Separation', module: 'core', chatter: true, approval: 'resignation', access: 'hh:C ho:C pf:R dm:T em:OC',
    fields: { employee: 'm2o:employee req', reason: 'sel:better_opportunity,compensation,relocation,higher_studies,personal,health,termination,retirement,other req', resigned_on: 'date', notice_days: 'int', lwd: 'date track|Last working day', waiver: 'bool|Notice waived / bought out',
      clearances: 'json ro', ff_due: 'date ro|F&F due', ff_amount: 'money ro g:pay|F&F amount', rehire_eligible: 'bool', note: 'text' },
    states: ['submitted', 'accepted', 'clearance', 'ff_computed', 'ff_approved', 'ff_paid', 'withdrawn'],
    stateLabels: { submitted: 'Resignation submitted', ff_computed: 'F&F to approve', ff_approved: 'F&F approved', ff_paid: 'F&F paid' },
    actions: {
      withdraw: { label: 'Withdraw resignation', from: ['submitted', 'accepted'], to: 'withdrawn', own: true, roles: ['ho', 'hh'], reason: true },
      start_clearance: { label: 'Start clearance', from: ['accepted'], to: 'clearance', roles: ['ho', 'hh'], kind: 'primary' },
      compute_ff: { label: 'Compute F&F', from: ['clearance'], to: 'ff_computed', roles: ['pf'], kind: 'primary' },
      pay_ff: { label: 'Mark F&F paid', from: ['ff_approved'], to: 'ff_paid', roles: ['pf'], kind: 'primary' },
      reopen_ff: { label: 'Back to clearance', from: ['ff_computed', 'ff_approved'], to: 'clearance', roles: ['pf'], reason: true },
    } },
  exit_feedback: { label: 'Exit feedback', module: 'core', access: 'hh:R ho:R em:OC',
    fields: { employee: 'm2o:employee req', reason: 'sel:better_opportunity,compensation,relocation,higher_studies,personal,health,management,workload,culture,other', role: 'int|Role (1-5)', management: 'int|Management (1-5)', environment: 'int|Environment (1-5)',
      compensation: 'int|Compensation (1-5)', growth: 'int|Growth (1-5)', workload: 'int|Workload (1-5)', culture: 'int|Culture (1-5)', comments: 'text', interview: 'date|Exit interview' } },
  benefit: { label: 'Benefit enrolment', module: 'core', access: 'hh:F ho:C pf:R em:O',
    fields: { employee: 'm2o:employee req', plan: 'sel:medical,personal_accident,term_life req', dependants: 'char', enrolled: 'date', renewal: 'date', premium: 'money' } },

  // ---------- platform (FR-14, FR-25, FR-26) ----------
  user: { label: 'User', module: 'settings', access: 'sa:F hh:R',
    fields: { name: 'char req', login: 'char req', roles: 'tags', employee: 'm2o:employee', location: 'm2o:location', password: 'char g:secret', prefs: 'json' } },
  workflow: { label: 'Approval rule', module: 'settings', access: 'hh:F pf:F sa:F em:R',
    fields: { name: 'char req', type: 'char req|Request type', mode: 'sel:sequential,parallel,any', sla_hours: 'int|SLA (hours)', steps: 'json', auto_approve: 'json' } },
  approval: { label: 'Approval', module: 'approvals', owner: 'requester', access: 'em:O hh:R',
    fields: { type: 'char', model: 'char', record: 'int', requester: 'm2o:employee', summary: 'char', department: 'm2o:department', steps: 'json', level: 'int', mode: 'char', submitted: 'datetime', sla_due: 'datetime', decided: 'datetime', override: 'char', source: 'char' },
    states: ['pending', 'needs_info', 'approved', 'refused', 'cancelled'] },
  delegation: { label: 'Delegation', module: 'approvals', owner: 'from', access: 'hh:C em:OC',
    fields: { from: 'm2o:employee req|Approver', to: 'm2o:employee req|Delegate to', start: 'date req', end: 'date req', note: 'char' } },
  activity: { label: 'Activity', module: 'core', access: 'em:R',
    fields: { model: 'char', record: 'int', record_name: 'char', type: 'sel:todo,call,email,upload,approval,meeting', summary: 'char', note: 'text', assignee: 'm2o:user', due: 'date', done: 'bool', done_at: 'datetime', feedback: 'char', plan: 'char' } },
  message: { label: 'Message', module: 'core', access: '', fields: { model: 'char', record: 'int', kind: 'sel:message,note,track', body: 'text', author: 'm2o:user', at: 'datetime', files: 'json' } },
  notification: { label: 'Notification', module: 'core', access: '', fields: { user: 'm2o:user', title: 'char', body: 'char', link: 'char', read: 'bool', at: 'datetime', event: 'char', key: 'char' } },
  outbox: { label: 'Outbound message', module: 'settings', access: 'sa:R hh:R', fields: { channel: 'sel:email,whatsapp,push,sms', to: 'char', title: 'char', at: 'datetime', status: 'char' } },
  favourite: { label: 'Favourite', module: 'core', access: '', fields: { user: 'm2o:user', menu: 'char', name: 'char', state: 'json', shared: 'bool' } },
  attachment: { label: 'Attachment', module: 'core', access: '', fields: { name: 'char', path: 'char', mime: 'char', size: 'int', model: 'char', record: 'int', by: 'm2o:user', at: 'datetime' } },
  import_batch: { label: 'Import batch', module: 'settings', access: 'hh:R sa:R ho:R', fields: { model: 'char', ids: 'json', count: 'int', by: 'm2o:user', at: 'datetime', rolled_back: 'bool' } },
};

export const M = {};
for (const [name, d] of Object.entries(defs)) {
  const fields = {};
  for (const [k, spec] of Object.entries(d.fields)) fields[k] = field(k, spec);
  M[name] = { name, owner: 'employee', ...d, fields, access: typeof d.access === 'string' ? acc(d.access) : d.access, actions: d.actions || {} };
  if (M[name].states && !M[name].actions) M[name].actions = {};
}
export const nameField = m => (M[m].fields.name ? 'name' : M[m].fields.number ? 'number' : M[m].fields.summary ? 'summary' : null);
// What the browser needs (functions and secrets stay server-side)
export const publicMeta = () => JSON.parse(JSON.stringify({ models: M, roles: ROLES }));
