// Sample data only. Names and numbers follow the web app's demo seed (lib/server/seed.js); nothing here is real.
// When the app is connected, the store (store.tsx) should load this from /api instead.
import type { Tone } from '@/theme';
import { addDays, fdate, fday, frange, isSunday, mins, shiftMonth, today } from '@/lib/format';

const T = today();
const D = (n: number) => addDays(T, n);
/** The first run of `length` days from n days ahead that does not touch a Sunday. */
const workdays = (n: number, length = 1): [string, string] => {
  let a = D(n);
  while (Array.from({ length }, (_, i) => addDays(a, i)).some(isSunday)) a = addDays(a, 1);
  return [a, addDays(a, length - 1)];
};
const fd = (n: number) => fdate(D(n));
const lastWorkday = (n: number) => { let d = D(-n); while (isSunday(d)) d = addDays(d, -1); return d; };

export const SHIFT = { name: 'General shift', start: '09:30', end: '18:00' };

// ---------- people ----------
export type Presence = 'in' | 'out' | 'leave' | 'field';
export type Person = { id: string; name: string; title: string; department: string; location: string; manager?: string; phone: string; email: string; presence: Presence; since?: string };
export const presence: Record<Presence, { label: string; tone: Tone }> = {
  in: { label: 'In', tone: 'success' }, leave: { label: 'On leave', tone: 'info' }, out: { label: 'Not in', tone: 'warning' }, field: { label: 'In the field', tone: 'neutral' },
};
const person = (id: string, name: string, title: string, department: string, location: string, manager: string | undefined, presence: Presence, since?: string, n = 0): Person =>
  ({ id, name, title, department, location, manager, presence, since, phone: `+91 98470 ${10000 + n * 137}`, email: `${id}@gteceducation.com` });

export const people: Person[] = [
  person('anil', 'Anil Kumar', 'Chief Executive Officer', 'Administration', 'Kochi HQ', undefined, 'in', '09:20', 1),
  person('meera', 'Meera Nair', 'HR Head', 'Human Resources', 'Kochi HQ', 'anil', 'in', '09:04', 2),
  person('priya', 'Priya Mathew', 'Head of Academics', 'Academics', 'Kochi HQ', 'anil', 'in', '09:18', 4),
  person('suresh', 'Suresh Babu', 'Head of Operations', 'Operations', 'Kochi HQ', 'anil', 'in', '09:11', 5),
  person('neha', 'Neha Joseph', 'HR Executive', 'Human Resources', 'Kochi HQ', 'meera', 'in', '09:07', 7),
  person('sneha', 'Sneha Pillai', 'Accounts Officer', 'Finance', 'Kochi HQ', 'anil', 'leave', undefined, 9),
  person('rahul', 'Rahul Menon', 'Senior Faculty, Data Science', 'Academics', 'Kochi HQ', 'priya', 'in', '09:12', 10),
  person('midhun', 'Midhun K', 'Faculty, Digital Marketing', 'Academics', 'Kochi HQ', 'priya', 'in', '09:26', 11),
  person('hari', 'Hari Krishnan', 'Faculty, Hardware', 'Academics', 'Kochi HQ', 'priya', 'out', undefined, 12),
  person('aisha', 'Aisha Rahman', 'Academic Counsellor', 'Admissions', 'Kochi HQ', 'priya', 'leave', undefined, 13),
  person('lakshmi', 'Lakshmi Nair', 'Placement Officer', 'Career Services', 'Kochi HQ', 'suresh', 'in', '09:20', 14),
  person('arjun', 'Arjun Das', 'Centre Manager', 'Operations', 'Thrissur', 'suresh', 'out', undefined, 15),
  person('fathima', 'Fathima Nazar', 'Area Coordinator', 'Area Coordinators', 'Kochi HQ', 'suresh', 'field', undefined, 16),
  person('deepak', 'Deepak S', 'IT Administrator', 'Administration', 'Kochi HQ', 'anil', 'in', '08:58', 19),
];
export const byId = (id?: string) => people.find(p => p.id === id);

/** Who the preview can be viewed as. Each one shows a different set of screens. */
export const accounts = [
  { id: 'rahul', label: 'Employee', shows: 'Attendance, leave, payslips' },
  { id: 'priya', label: 'Department Manager', shows: 'Adds team and approvals' },
  { id: 'fathima', label: 'Area Coordinator', shows: 'Adds trips and expenses' },
] as const;
export type AccountId = (typeof accounts)[number]['id'];

// ---------- leave ----------
export type LeaveTypeId = 'cl' | 'sl' | 'el' | 'lwp';
export const leaveTypes: { id: LeaveTypeId; name: string; halfDay: boolean; sandwich?: boolean; docAfter?: number; hint: string }[] = [
  { id: 'cl', name: 'Casual Leave', halfDay: true, sandwich: true, hint: 'Weekly offs and holidays between leave days are counted.' },
  { id: 'sl', name: 'Sick Leave', halfDay: true, docAfter: 2, hint: 'More than 2 days needs a medical certificate.' },
  { id: 'el', name: 'Earned Leave', halfDay: false, hint: 'Adds 1.5 days a month. Full days only.' },
  { id: 'lwp', name: 'Leave Without Pay', halfDay: true, hint: 'Unpaid. Reduces pay for the month.' },
];
export const leaveType = (id: LeaveTypeId) => leaveTypes.find(t => t.id === id)!;
export const balances: { type: LeaveTypeId; left: number; of: number }[] = [
  { type: 'cl', left: 6, of: 12 },
  { type: 'sl', left: 8, of: 10 },
  { type: 'el', left: 16, of: 18 },
];

export type LeaveUnit = 'full' | 'first_half' | 'second_half';
export type RequestState = 'to_approve' | 'second' | 'approved' | 'refused' | 'withdrawn' | 'needs_info';
export type LeaveRequest = { id: string; type: LeaveTypeId; from: string; to: string; unit: LeaveUnit; days: number; reason: string; state: RequestState; submitted: string; document?: string };
export const requestStates: Record<RequestState, { label: string; tone: Tone }> = {
  to_approve: { label: 'To approve', tone: 'info' },
  second: { label: 'Second approval', tone: 'warning' },
  needs_info: { label: 'Needs info', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  refused: { label: 'Refused', tone: 'danger' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};
const [lvA, lvB] = workdays(8, 2);
const [dent] = workdays(2);
export const leaveRequests: LeaveRequest[] = [
  { id: 'L-118', type: 'cl', from: lvA, to: lvB, unit: 'full', days: 2, reason: 'Family function', state: 'second', submitted: D(-1) },
  { id: 'L-112', type: 'sl', from: dent, to: dent, unit: 'first_half', days: 0.5, reason: 'Dental appointment', state: 'approved', submitted: D(-4) },
  { id: 'L-097', type: 'cl', from: lastWorkday(20), to: lastWorkday(20), unit: 'full', days: 1, reason: 'Personal work', state: 'approved', submitted: D(-26) },
  { id: 'L-081', type: 'cl', from: lastWorkday(48), to: lastWorkday(48), unit: 'full', days: 1, reason: 'Travel', state: 'refused', submitted: D(-52) },
];

const FIXED = [['01-26', 'Republic Day'], ['04-14', 'Vishu'], ['05-01', 'May Day'], ['08-15', 'Independence Day'], ['08-26', 'Thiruvonam'], ['10-02', 'Gandhi Jayanti'], ['12-25', 'Christmas']];
export const holidays = [0, 1].flatMap(y => FIXED.map(([md, name]) => ({ date: `${+T.slice(0, 4) + y}-${md}`, name })));
export const holidayOn = (d: string) => holidays.find(h => h.date === d);
export const isOff = (d: string) => isSunday(d) || !!holidayOn(d);

export function countDays(type: LeaveTypeId, from: string, to: string, unit: LeaveUnit) {
  if (unit !== 'full') return isOff(from) ? 0 : 0.5;
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (leaveType(type).sandwich ? !((d === from || d === to) && isOff(d)) : !isOff(d)) n++;
  return n;
}

// ---------- attendance ----------
export type DayStatus = 'present' | 'late' | 'exception' | 'leave' | 'absent' | 'off' | 'holiday';
export const dayStatus: Record<DayStatus, { label: string; tone: Tone }> = {
  present: { label: 'Present', tone: 'success' },
  late: { label: 'Late', tone: 'warning' },
  exception: { label: 'Missing punch', tone: 'danger' },
  leave: { label: 'Leave', tone: 'info' },
  absent: { label: 'Absent', tone: 'danger' },
  off: { label: 'Weekly off', tone: 'neutral' },
  holiday: { label: 'Holiday', tone: 'neutral' },
};
export type Punch = { time: string; point: 'in' | 'out'; source: string };
export type Day = { date: string; status: DayStatus; punches: Punch[]; note?: string };

const missing = lastWorkday(3);
/** A past day. Deterministic, so the same date always shows the same punches. */
export function pastDay(date: string, leaves: LeaveRequest[]): Day {
  const holiday = holidayOn(date);
  if (holiday) return { date, status: 'holiday', punches: [], note: holiday.name };
  if (isSunday(date)) return { date, status: 'off', punches: [] };
  const leave = leaves.find(l => l.state === 'approved' && l.unit === 'full' && l.from <= date && l.to >= date);
  if (leave) return { date, status: 'leave', punches: [], note: leaveType(leave.type).name };
  const n = +date.slice(8) * 7 + +date.slice(5, 7) * 3;
  const late = n % 9 === 0;
  const arrive = late ? `09:${46 + (n % 7)}` : `09:${String(5 + (n % 24)).padStart(2, '0')}`;
  const punches: Punch[] = [
    { time: arrive, point: 'in', source: 'Kochi main entry' },
    { time: `13:0${n % 8}`, point: 'out', source: 'Kochi main exit' },
    { time: `13:4${n % 9}`, point: 'in', source: 'Kochi main entry' },
    { time: `18:${String(2 + (n % 36)).padStart(2, '0')}`, point: 'out', source: 'Kochi main exit' },
  ];
  if (date === missing) return { date, status: 'exception', punches: punches.slice(0, 3), note: 'No exit recorded after 13:40' };
  return { date, status: late ? 'late' : 'present', punches };
}
export const workedMinutes = (punches: Punch[], until?: string) => {
  let total = 0, open: string | undefined;
  for (const p of punches) { if (p.point === 'in') open = p.time; else if (open) { total += mins(p.time) - mins(open); open = undefined; } }
  return total + (open && until ? Math.max(0, mins(until) - mins(open)) : 0);
};

// ---------- approvals ----------
export type ApprovalKind = 'Leave' | 'Attendance' | 'Overtime' | 'Expense';
export type Approval = {
  id: string; kind: ApprovalKind; person: string; summary: string; due: number; submitted: string; reason: string;
  lines: { label: string; value: string; before?: string }[]; next?: string;
};
const [mA, mB] = workdays(9, 2);
export const approvals: Approval[] = [
  { id: 'A-301', kind: 'Attendance', person: 'aisha', summary: 'Missed punch', due: -1, submitted: D(-3), reason: 'Forgot to punch out for lunch, reader was crowded.', lines: [{ label: 'Date', value: fday(lastWorkday(2)) }, { label: 'Exit', before: 'Not recorded', value: '13:05' }, { label: 'On premises', before: '3h 52m', value: '8h 11m' }] },
  { id: 'A-304', kind: 'Leave', person: 'midhun', summary: 'Casual Leave, 2 days', due: 0, submitted: D(-1), reason: "Sister's wedding", lines: [{ label: 'Dates', value: frange(mA, mB) }, { label: 'Balance after', value: '7 of 12 days' }, { label: 'Also away', value: 'Nobody in Academics' }], next: 'Meera Nair, HR Head' },
  { id: 'A-306', kind: 'Overtime', person: 'rahul', summary: 'Overtime, 3.5 hours', due: 2, submitted: D(-1), reason: 'Sunday batch for the Data Science weekend cohort.', lines: [{ label: 'Hours', value: '3.5' }, { label: 'This month', value: '7 hours' }], next: 'Meera Nair, HR Head' },
  { id: 'A-307', kind: 'Expense', person: 'aisha', summary: 'Local travel, ₹180', due: 2, submitted: T, reason: 'Auto to school fair venue', lines: [{ label: 'Amount', value: '₹180' }, { label: 'Daily limit', value: '₹400' }, { label: 'Receipt', value: 'Not attached' }], next: 'Meera Nair, HR Head' },
];
export const dueLabel = (due: number): { label: string; tone: Tone } =>
  due < 0 ? { label: `Overdue ${-due}d`, tone: 'danger' } : due === 0 ? { label: 'Due today', tone: 'warning' } : { label: `${due}d left`, tone: 'success' };

// ---------- pay ----------
export type Payslip = { period: string; paidOn: string; daysPaid: number; earnings: [string, number][]; deductions: [string, number][] };
const pay: Record<AccountId, Pick<Payslip, 'earnings' | 'deductions'>> = {
  rahul: { earnings: [['Basic', 32500], ['House Rent Allowance', 13000], ['Conveyance', 1600], ['Special Allowance', 17900]], deductions: [['Provident Fund', 1800], ['Professional Tax', 208]] },
  priya: { earnings: [['Basic', 54167], ['House Rent Allowance', 21667], ['Conveyance', 1600], ['Special Allowance', 30899]], deductions: [['Provident Fund', 1800], ['Professional Tax', 208], ['Income Tax (TDS)', 2167]] },
  fathima: { earnings: [['Basic', 18000], ['House Rent Allowance', 7200], ['Conveyance', 1600], ['Special Allowance', 9200], ['Travel reimbursement', 8400]], deductions: [['Provident Fund', 1800], ['Professional Tax', 300]] },
};
const lastDay = (ym: string) => addDays(`${shiftMonth(ym, 1)}-01`, -1);
export const payslips = (id: AccountId): Payslip[] => [1, 2, 3, 4].map(k => {
  const period = shiftMonth(T, -k);
  const slip = pay[id];
  return { period, paidOn: lastDay(period), daysPaid: +lastDay(period).slice(8), deductions: slip.deductions, earnings: k === 1 ? slip.earnings : slip.earnings.filter(([n]) => n !== 'Travel reimbursement') };
});
export const total = (lines: [string, number][]) => lines.reduce((s, [, n]) => s + n, 0);

// ---------- notices, documents, notifications ----------
export type Notice = { id: string; kind: 'policy' | 'announcement'; title: string; meta: string; body: string; ack: boolean };
export const notices: Notice[] = [
  { id: 'leave-policy', kind: 'policy', title: 'Leave Policy v3', meta: 'Policy', ack: true, body: 'Leave Policy v3 replaces v2. Casual leave of more than 3 days needs 7 days notice. Weekly offs and holidays between two casual leave days are counted as leave. Sick leave of more than 2 days needs a medical certificate.' },
  { id: 'annual-day', kind: 'announcement', title: 'Annual day at Kochi HQ', meta: 'Announcement', ack: false, body: 'All centres close at 3 pm on the day of the G-TEC annual day at Kochi HQ. Transport from Thrissur and Kozhikode will be arranged by the centre managers.' },
  { id: 'conduct', kind: 'policy', title: 'Code of Conduct v4', meta: 'Policy', ack: true, body: 'The Code of Conduct sets out how we treat students, colleagues and G-TEC property. Version 4 adds guidance on using social media.' },
  { id: 'attendance-policy', kind: 'policy', title: 'Attendance Policy v2', meta: 'Policy', ack: false, body: 'Entry after 09:40 is marked late. Ask for a correction within the month if a punch is missing.' },
];

export type Doc = { id: string; name: string; category: string; state: 'needed' | 'pending' | 'verified'; note?: string };
export const documents: Doc[] = [
  { id: 'pan', name: 'PAN card', category: 'Tax', state: 'needed', note: 'HR asked for this two days ago' },
  { id: 'rent', name: 'Rental agreement', category: 'Address', state: 'pending' },
  { id: 'aadhaar', name: 'Aadhaar card', category: 'Identity', state: 'verified' },
  { id: 'degree', name: 'Degree certificate', category: 'Education', state: 'verified' },
  { id: 'letter', name: 'Appointment letter', category: 'Contract', state: 'verified' },
];

export type Notification = { id: string; title: string; body: string; when: string; group: 'Today' | 'Earlier'; href: string; icon: 'plane' | 'rupee' | 'file' | 'check' | 'ticket' | 'truck'; read: boolean };
export const notifications = (id: AccountId): Notification[] => [
  ...(id === 'priya' ? [{ id: 'n0', title: 'Aisha Rahman is waiting for you', body: 'Attendance correction, overdue by 1 day', when: '09:30', group: 'Today', href: '/approvals/A-301', icon: 'check', read: false } as Notification] : []),
  ...(id === 'fathima' ? [{ id: 'n1', title: 'Trip advance paid', body: '₹5,000 for Kozhikode centres', when: '09:15', group: 'Today', href: '/trips', icon: 'truck', read: false } as Notification] : []),
  { id: 'n2', title: 'Leave moved to second approval', body: `Casual Leave, ${frange(lvA, lvB)}. Now with Meera Nair`, when: '08:50', group: 'Today', href: '/leave/L-118', icon: 'plane', read: false },
  { id: 'n3', title: 'Upload your PAN card', body: 'HR needs it for tax records', when: '2 days ago', group: 'Earlier', href: '/documents', icon: 'file', read: true },
  { id: 'n4', title: 'Your ticket got a reply', body: 'Form 130 for home loan application', when: '3 days ago', group: 'Earlier', href: '/helpdesk/T-54', icon: 'ticket', read: true },
  { id: 'n5', title: 'Payslip is ready', body: 'See your latest payslip', when: '3 weeks ago', group: 'Earlier', href: '/payslips', icon: 'rupee', read: true },
];

// ---------- helpdesk ----------
export type Ticket = { id: string; subject: string; category: string; state: 'open' | 'in_progress' | 'resolved'; created: string; messages: { from: string; text: string; when: string }[] };
export const ticketCategories = ['Payroll', 'Leave', 'Attendance', 'Documents', 'IT', 'Other'];
export const ticketStates: Record<Ticket['state'], { label: string; tone: Tone }> = { open: { label: 'Open', tone: 'info' }, in_progress: { label: 'In progress', tone: 'warning' }, resolved: { label: 'Resolved', tone: 'success' } };
export const tickets: Ticket[] = [
  { id: 'T-54', subject: 'Form 130 for home loan application', category: 'Payroll', state: 'in_progress', created: D(-4), messages: [{ from: 'me', text: 'Need the annual tax certificate for my bank.', when: fd(-4) }, { from: 'neha', text: 'We are preparing it with Finance. You will have it by Friday.', when: fd(-3) }] },
  { id: 'T-41', subject: 'ID card reprint', category: 'Documents', state: 'resolved', created: D(-38), messages: [{ from: 'me', text: 'The name on my ID card has faded.', when: fd(-38) }, { from: 'neha', text: 'The new card is at the front office.', when: fd(-35) }] },
];

// ---------- travel ----------
export type ExpenseKind = 'Transport' | 'Food' | 'Stay' | 'Local';
export type Expense = { id: string; trip: string; date: string; kind: ExpenseKind; name: string; amount: number; receipt: boolean };
export type Trip = { id: string; name: string; destination: string; from: string; to: string; purpose: string; advance: number; state: { label: string; tone: Tone } };
export const expenseLimits: Partial<Record<ExpenseKind, number>> = { Food: 500, Stay: 2500, Local: 400 };
export const trips: Trip[] = [
  { id: 'TR-22', name: 'Kozhikode centres', destination: 'Kozhikode', from: D(-2), to: D(1), purpose: 'New batch launch support', advance: 5000, state: { label: 'In progress', tone: 'info' } },
  { id: 'TR-25', name: 'Kannur audit', destination: 'Kannur', from: D(4), to: D(6), purpose: 'Quarterly audit of Kannur and Thalassery', advance: 0, state: { label: 'To approve', tone: 'info' } },
];
export const expenses: Expense[] = [
  { id: 'E5', trip: 'TR-22', date: D(-1), kind: 'Local', name: 'Auto to centre', amount: 220, receipt: false },
  { id: 'E4', trip: 'TR-22', date: D(-1), kind: 'Food', name: 'Lunch and dinner', amount: 410, receipt: true },
  { id: 'E3', trip: 'TR-22', date: D(-1), kind: 'Stay', name: 'Hotel Malabar Gate, night 1', amount: 1800, receipt: true },
  { id: 'E2', trip: 'TR-22', date: D(-2), kind: 'Food', name: 'Dinner', amount: 320, receipt: true },
  { id: 'E1', trip: 'TR-22', date: D(-2), kind: 'Transport', name: 'Train Kochi to Kozhikode', amount: 640, receipt: true },
];
