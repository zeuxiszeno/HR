// Indian formats, as on the web (PRD 7.16): 16 Nov 2026, 24-hour time, ₹ with lakh grouping.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s: string) => new Date(`${s}T00:00:00`);
export const today = () => iso(new Date());
export const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = (s: string) => WEEKDAYS[parse(s).getDay()];
export const isSunday = (s: string) => parse(s).getDay() === 0;

export const fdate = (s: string, year = false) => `${+s.slice(8, 10)} ${MONTHS[+s.slice(5, 7) - 1].slice(0, 3)}${year ? ` ${s.slice(0, 4)}` : ''}`;
export const fday = (s: string) => `${weekday(s).slice(0, 3)}, ${fdate(s)}`;
export const frange = (a: string, b: string) => {
  if (a === b) return fday(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)} to ${fdate(b)}` : `${fdate(a)} to ${fdate(b)}`;
};
export const monthName = (ym: string) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
export const shiftMonth = (ym: string, n: number) => iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).slice(0, 7);

export const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const duration = (m: number) => `${Math.floor(m / 60)}h ${pad(m % 60)}m`;
export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

export const inr = (n: number) => {
  const s = String(Math.abs(Math.round(n)));
  const head = s.slice(0, -3);
  return `${n < 0 ? '-' : ''}₹${head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},` : ''}${s.slice(-3)}`;
};
export const initials = (name: string) => name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
/** Keeps a typed time in HH:MM shape so a number pad is enough. */
export const typeTime = (t: string) => { const d = t.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d; };
