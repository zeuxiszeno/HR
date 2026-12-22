// In-memory state for the screen preview. Nothing is saved or sent: reloading the app resets it.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as sample from './sample';
import type { AccountId, Approval, Expense, LeaveRequest, LeaveTypeId, Punch, Ticket } from './sample';
import { nowTime, today } from '@/lib/format';

type Decision = 'approve' | 'refuse' | 'info';
type Toast = { text: string; undo?: () => void; key: number };

function usePreview() {
  const [account, setAccount] = useState<AccountId | null>(null);
  const [punches, setPunches] = useState<Punch[]>([]);
  const [leaves, setLeaves] = useState(sample.leaveRequests);
  const [approvals, setApprovals] = useState(sample.approvals);
  const [acked, setAcked] = useState<string[]>(['conduct']);
  const [documents, setDocuments] = useState(sample.documents);
  const [tickets, setTickets] = useState(sample.tickets);
  const [expenses, setExpenses] = useState(sample.expenses);
  const [corrections, setCorrections] = useState<string[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = useCallback((text: string, undo?: () => void) => {
    clearTimeout(timer.current);
    setToast({ text, undo, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const signIn = (id: AccountId) => {
    const start = sample.byId(id)?.since;
    // Start the day checked in when the clock is already past the sample arrival time.
    setPunches(start && start < nowTime() ? [{ time: start, point: 'in', source: 'Kochi main entry' }] : []);
    setLeaves(sample.leaveRequests); setApprovals(sample.approvals); setAcked(['conduct']); setDocuments(sample.documents);
    setTickets(sample.tickets); setExpenses(sample.expenses); setCorrections([]); setRead([]); setToast(null);
    setAccount(id);
  };

  const open = punches.at(-1)?.point === 'in';
  const punch = () => {
    const time = nowTime();
    setPunches(p => [...p, { time, point: open ? 'out' : 'in', source: 'Phone' }]);
    say(`Checked ${open ? 'out' : 'in'} at ${time}`);
  };

  const applyLeave = (r: Omit<LeaveRequest, 'id' | 'state'>) => {
    setLeaves(l => [{ ...r, id: `L-${119 + l.length}`, state: 'to_approve' }, ...l]);
  };
  const withdrawLeave = (id: string) => {
    const before = leaves;
    setLeaves(l => l.map(r => (r.id === id ? { ...r, state: 'withdrawn' } : r)));
    say('Request withdrawn', () => setLeaves(before));
  };
  /** Days still free to use: the balance less anything already waiting for approval. */
  const available = (type: LeaveTypeId) => {
    const b = sample.balances.find(x => x.type === type);
    if (!b) return null;
    const pending = leaves.filter(l => l.type === type && (l.state === 'to_approve' || l.state === 'second')).reduce((s, l) => s + l.days, 0);
    return { ...b, pending, free: b.left - pending };
  };

  const decide = (a: Approval, decision: Decision) => {
    const before = approvals;
    setApprovals(l => l.filter(x => x.id !== a.id));
    const who = sample.byId(a.person)?.name ?? '';
    say({ approve: `${a.kind} approved for ${who}`, refuse: `${a.kind} refused for ${who}`, info: `Sent back to ${who} for information` }[decision], () => setApprovals(before));
  };

  return {
    account, signIn, signOut: () => setAccount(null),
    punches, open, punch,
    leaves, applyLeave, withdrawLeave, available,
    approvals: account === 'priya' ? approvals : [], decide,
    acked, acknowledge: (id: string) => setAcked(a => [...a, id]),
    documents, uploadDocument: (id: string) => setDocuments(d => d.map(x => (x.id === id ? { ...x, state: 'pending' as const, note: undefined } : x))),
    tickets,
    addTicket: (t: Pick<Ticket, 'subject' | 'category'>, text: string) => setTickets(l => [{ ...t, id: `T-${55 + l.length}`, state: 'open', created: today(), messages: [{ from: 'me', text, when: 'Just now' }] }, ...l]),
    reply: (id: string, text: string) => setTickets(l => l.map(t => (t.id === id ? { ...t, messages: [...t.messages, { from: 'me', text, when: 'Just now' }] } : t))),
    expenses, addExpense: (e: Omit<Expense, 'id'>) => setExpenses(l => [{ ...e, id: `E${l.length + 1}` }, ...l]),
    corrections, addCorrection: (date: string) => setCorrections(c => [...c, date]),
    read, markRead: (ids: string[]) => setRead(r => [...new Set([...r, ...ids])]),
    toast, say, clearToast: () => setToast(null),
  };
}

const Ctx = createContext<ReturnType<typeof usePreview> | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  return <Ctx value={usePreview()}>{children}</Ctx>;
}
export function useStore() {
  const s = use(Ctx);
  if (!s) throw new Error('useStore needs StoreProvider');
  return s;
}
/** The signed-in person. Only call it on screens behind sign-in. */
export function useMe() {
  const { account } = useStore();
  const id = account ?? 'rahul';
  return useMemo(() => ({ ...sample.byId(id)!, id, isManager: id === 'priya', travels: id === 'fathima' }), [id]);
}
/** HH:MM, updated while the screen is open. */
export function useClock() {
  const [t, setT] = useState(nowTime);
  useEffect(() => { const h = setInterval(() => setT(nowTime()), 10000); return () => clearInterval(h); }, []);
  return t;
}
