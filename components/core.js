'use client';
// Client foundation: API access, formatting, and the shared UI primitives every module reuses (PRD 5.2).
import { Children, createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';

// ---------- API ----------
const QKEY = 'hrms:offline';
export async function api(path, { method = 'GET', body, query, queue } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : v])) : '';
  let res;
  try { res = await fetch(`/api/${path}${qs}`, { method, headers: body ? { 'content-type': 'application/json', 'x-hrms': '1' } : { 'x-hrms': '1' }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { // NFR-13: capture offline, sync later; the original time is sent as a claim
    if (queue) { const q = JSON.parse(localStorage.getItem(QKEY) || '[]'); q.push({ path, method, body: { ...body, ...queue } }); localStorage.setItem(QKEY, JSON.stringify(q)); return { queued: true }; }
    throw new Error('You are offline. Check your connection and try again.');
  }
  if (res.status === 401 && typeof window !== 'undefined' && !location.pathname.startsWith('/login')) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); return new Promise(() => {}); }
  const data = await res.json().catch(() => null);
  if (data?.code === 'mfa' && !location.pathname.startsWith('/login')) { location.href = '/login?mfa=1&next=' + encodeURIComponent(location.pathname + location.search); return new Promise(() => {}); }
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Request failed'), { status: res.status });
  return data;
}
export const x = (fn, args = {}, opt) => api('x/' + fn, { method: 'POST', body: args, ...opt });
export async function flushOffline() {
  const q = JSON.parse(localStorage.getItem(QKEY) || '[]'); if (!q.length || !navigator.onLine) return 0;
  const left = []; let n = 0;
  for (const it of q) { try { await api(it.path, { method: it.method, body: it.body }); n++; } catch (e) { if (!e.status) left.push(it); } }
  localStorage.setItem(QKEY, JSON.stringify(left)); return n;
}
export const offlineCount = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]').length; } catch { return 0; } };
export async function upload(file, extra = {}, base = 'upload') {
  const fd = new FormData(); fd.append('file', file); for (const [k, v] of Object.entries(extra)) if (v != null) fd.append(k, v);
  const res = await fetch(`/api/${base}`, { method: 'POST', headers: { 'x-hrms': '1' }, body: fd }); const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error(d?.error || 'Upload failed'); return d;
}
export function useLoad(fn, deps = []) {
  const [s, set] = useState({ loading: true }); const n = useRef(0);
  const reload = useCallback(() => { const me = ++n.current; set(p => ({ ...p, loading: true })); Promise.resolve().then(fn).then(data => me === n.current && set({ data, loading: false }), error => me === n.current && set({ error, loading: false })); }, deps); // eslint-disable-line
  useEffect(reload, [reload]);
  return { ...s, reload };
}

// ---------- app context ----------
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);
export function useNav() {
  const router = useRouter(); const pathname = usePathname(); const sp = useSearchParams();
  const setQ = useCallback((patch, replace = true) => { const p = new URLSearchParams(sp.toString()); for (const [k, v] of Object.entries(patch)) v == null || v === '' ? p.delete(k) : p.set(k, v); const url = `${pathname}${p.toString() ? '?' + p : ''}`; replace ? router.replace(url, { scroll: false }) : router.push(url); }, [router, pathname, sp]);
  return { path: pathname.split('/').filter(Boolean), q: sp, go: router.push, back: router.back, setQ, href: pathname + (sp.toString() ? '?' + sp : '') };
}

// ---------- formatting (PRD 7.16: Indian formats) ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
export const fdate = (s, short) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${+d} ${MON[+m - 1]}${short ? '' : ' ' + y}`; };
export const fdt = s => (s ? `${fdate(s, s.slice(0, 4) === String(new Date().getFullYear()))} ${s.slice(11, 16)}` : '');
export const inr = (n, dec = 0) => (n == null || n === '' ? '' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
export const title = k => String(k ?? '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export const period = p => (p ? `${MON[+p.slice(5, 7) - 1]} ${p.slice(0, 4)}` : '');
export const rel = s => { if (!s) return ''; const d = Math.round((new Date(String(s).slice(0, 10)) - new Date(today())) / 864e5); return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : d < 0 ? `Overdue ${-d}d` : `In ${d} days`; };
const TONE = { info: ['to_approve', 'submitted', 'sent', 'computed', 'requested', 'new', 'expected', 'in_approval', 'locked', 'invited', 'details', 'documents', 'scheduled', 'nominated', 'in_progress', 'self', 'manager', 'running', 'accepted_', 'assessing', 'investigating', 'open', 'probation', 'pre_joining'],
  warning: ['second', 'needs_info', 'change_requested', 'review', 'checker', 'waiting', 'awaiting_host', 'notice', 'on_hold', 'clearance', 'calibration', 'repair', 'extended', 'pending', 'ff_computed'],
  success: ['approved', 'ff_approved', 'settled', 'accepted', 'paid', 'confirmed', 'done', 'verified', 'checked_in', 'resolved', 'published', 'filed', 'active', 'issued', 'applied', 'joined', 'ff_paid', 'notified', 'available'],
  danger: ['refused', 'declined', 'expired', 'overdue', 'denied', 'separated', 'rejected', 'no_show', 'withdrawn', 'retired'] };
export const tone = state => Object.keys(TONE).find(t => TONE[t].includes(state)) || '';

// ---------- primitives ----------
const I = { // 24px stroke icons
  grid: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6 6 0 0 1 3.5 5.5', plane: 'M3 13l18-8-6 16-3-7z', rupee: 'M7 5h10M7 9h10M7 5c6 0 6 8 0 8l7 7', file: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', flag: 'M5 21V4h12l-2 4 2 4H5', check: 'M5 12l5 5 9-10', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', chev: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', left: 'M15 6l-6 6 6 6',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', kanban: 'M4 4h5v16H4zM10.5 4h5v10h-5zM17 4h3v13h-3z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', pivot: 'M4 4h16v16H4zM4 9h16M9 9v11', graph: 'M5 20V10M10 20V4M15 20v-7M20 20V8', activity: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4h3',
  org: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4', gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', clip: 'M20 11l-8 8a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', menu: 'M4 6h16M4 12h16M4 18h16', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8', brief: 'M4 8h16v11H4zM9 8V5h6v3', help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01',
  truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', door: 'M6 21V4h10v17M4 21h16M13 12h.01', award: 'M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM8.5 14L7 21l5-3 5 3-1.5-7', wallet: 'M4 7h14a2 2 0 0 1 2 2v9H4zM4 7V5h12M16 13h.01', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6', phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', download: 'M12 4v11M7 11l5 5 5-5M5 20h14', upload: 'M12 16V5M7 9l5-5 5 5M5 20h14', filter: 'M4 5h16l-6 8v6l-4-2v-4z', dots: 'M4.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M10.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0M16.75 12a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0', print: 'M7 8V4h10v4M5 8h14v8h-3v4H8v-4H5zM8 14h8', refresh: 'M4 12a8 8 0 0 1 14-5l2 2M20 5v4h-4M20 12a8 8 0 0 1-14 5l-2-2M4 19v-4h4', pin: 'M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', megaphone: 'M4 10v4h3l8 5V5l-8 5zM18 9a4 4 0 0 1 0 6',
  sidebar: 'M4 5h16v14H4zM9 5v14', alert: 'M12 9v4M12 17h.01M10.3 3.9L2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01', wifiOff: 'M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.5M14.5 10.7A10 10 0 0 1 19 13M12 20h.01',
  arrowUR: 'M7 17L17 7M9 7h8v8', play: 'M7 5l12 7-12 7z', pause: 'M8 5h3v14H8zM13 5h3v14h-3z', stop: 'M6 6h12v12H6z', minus: 'M5 12h14', fit: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', ticket: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4zM13 5v2M13 11v2M13 17v2', palette: 'M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 2.5-2.5c0-.6-.2-1.1-.6-1.5a1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3A8.5 8.5 0 0 0 12 3zM7.5 10.5h.01M10.5 7.5h.01M14.5 7.5h.01M17 10.5h.01',
  grip: 'M8.25 6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0M8.25 12a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0M8.25 18a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0M13.55 6a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0M13.55 12a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0M13.55 18a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0',
};
export const Icon = ({ name, size = 18, ...p }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}><path d={I[name] || I.file} /></svg>;
const COLORS = ['#2F7EE6', '#D64545', '#1A9E5C', '#8E5BD6', '#E8A317', '#0E8A8A', '#C2410C', '#004282', '#BE185D', '#4D7C0F'];
export const colorOf = s => COLORS[[...String(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
export const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const Avatar = ({ name, photo, size = 32, square }) => <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: colorOf(name), borderRadius: square ? 10 : '50%' }} aria-hidden="true">{photo ? <img src={`/api/file/${photo}`} alt="" draggable={false} /> : initials(name)}</span>;
export const Chip = ({ tone: t, children, ...p }) => <span className={`chip ${t || ''}`} {...p}>{children}</span>;
export const StateChip = ({ model, state }) => { const { meta } = useApp(); return state ? <Chip tone={tone(state)}>{meta.models[model]?.stateLabels?.[state] || title(state)}</Chip> : null; };
export const Tag = ({ children }) => { const c = colorOf(children); return <span className="tag" style={{ background: c + '1f', color: c }}>{children}</span>; };
export const Skeleton = ({ rows = 6, h = 20 }) => <div className="stack pad" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height: h, width: `${96 - (i % 4) * 14}%` }} />)}</div>;
export const Empty = ({ title: t, icon = 'file', children }) => <div className="empty"><div className="empty-ico"><Icon name={icon} size={22} /></div><h3>{t}</h3><div className="stack" style={{ alignItems: 'center' }}>{children}</div></div>;
export const ErrorBanner = ({ error, retry }) => <div className="banner danger" role="alert"><div className="grow">{error.message}</div>{retry && <button className="btn sm" onClick={retry}>Try again</button>}</div>;
export const Stars = ({ n = 0, onChange }) => <span className="stars" role="img" aria-label={`${n} of 5`}>{[1, 2, 3, 4, 5].map(i => <span key={i} onClick={onChange && (e => { e.preventDefault(); e.stopPropagation(); onChange(i === n ? 0 : i); })} style={onChange && { cursor: 'pointer' }}>{i <= n ? '★' : <i>★</i>}</span>)}</span>;

export function Dialog({ title: t, onClose, children, footer, wide, side, className = '' }) {
  const ref = useRef();
  useEffect(() => { const k = e => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', k); const prev = document.activeElement; ref.current?.querySelector('input:not([type=hidden]),select,textarea,button.primary')?.focus(); return () => { window.removeEventListener('keydown', k); prev?.focus?.(); }; }, []); // eslint-disable-line
  return <div className={`overlay ${side ? 'side' : ''} ${className}`} onMouseDown={e => e.target === e.currentTarget && onClose?.()}>
    <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={t} ref={ref}>
      {t && <header><h2>{t}</h2><button className="btn ghost icon sm" onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>}
      <div className="body">{children}</div>{footer && <footer>{footer}</footer>}
    </div></div>;
}
/** Confirmation / reason prompt (PRD 7.15): names the object and consequence, optionally requires a reason. */
export function AskDialog({ ask, done }) {
  const [v, setV] = useState(ask.values || {}); const [err, setErr] = useState('');
  const ok = () => { if (ask.reason && !String(v.reason || '').trim()) return setErr('A reason is required'); for (const f of ask.fields || []) if (f.required && !v[f.name]) return setErr(`${f.label} is required`); done(v); };
  return <Dialog title={ask.title} onClose={() => done(null)} footer={<><button className="btn" onClick={() => done(null)}>Cancel</button><button className={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={ok}>{ask.ok || 'Confirm'}</button></>}>
    <div className="stack">{ask.text && <p style={{ margin: 0 }}>{ask.text}</p>}
      {(ask.fields || []).map(f => <div key={f.name}><label className="lbl">{f.label}</label><Input f={f} value={v[f.name]} onChange={x => setV(p => ({ ...p, [f.name]: x }))} /></div>)}
      {ask.reason && <div><label className="lbl" htmlFor="ask-reason">{ask.reasonLabel || 'Reason'}</label><textarea id="ask-reason" className={`input ${err ? 'invalid' : ''}`} value={v.reason || ''} onChange={e => setV(p => ({ ...p, reason: e.target.value }))} /></div>}
      {err && <div className="err" role="alert">{err}</div>}</div>
  </Dialog>;
}

// ---------- field widgets ----------
export function M2O({ rel, value, name, onChange, placeholder, id }) {
  const [q, setQ] = useState(null); const [opts, setOpts] = useState(null); const [label, setLabel] = useState(name || '');
  useEffect(() => { setLabel(name || ''); if (value && !name) x('names', { model: rel, ids: [value] }).then(r => setLabel(r[0]?.name || '')).catch(() => {}); }, [value, name, rel]);
  useEffect(() => { if (q == null) return; const t = setTimeout(() => x('names', { model: rel, q }).then(setOpts).catch(() => setOpts([])), 150); return () => clearTimeout(t); }, [q, rel]);
  return <div style={{ position: 'relative' }}>
    <input id={id} className="input" role="combobox" aria-expanded={!!opts} aria-autocomplete="list" value={q ?? label} placeholder={placeholder || 'Search…'} onFocus={() => setQ('')} onChange={e => setQ(e.target.value)} onBlur={() => setTimeout(() => { setQ(null); setOpts(null); }, 180)} />
    {opts && q != null && <div className="pop" style={{ left: 0, right: 0, maxHeight: 260, overflow: 'auto' }} role="listbox">
      {value && <button type="button" className="item muted" onMouseDown={() => { onChange(null, ''); setLabel(''); }}>Clear</button>}
      {opts.map(o => <button type="button" key={o.id} className="item" role="option" aria-selected={o.id === value} onMouseDown={() => { onChange(o.id, o.name); setLabel(o.name); }}>{o.name}</button>)}
      {!opts.length && <div className="pad muted">No matches</div>}</div>}
  </div>;
}
export function FileInput({ value, name, onChange, extra, capture }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [nm, setNm] = useState(name);
  const pick = async e => { const f = e.target.files[0]; if (!f) return; setBusy(true); setErr(''); try { const a = await upload(f, extra); setNm(a.name); onChange(a.id, a.name); } catch (ex) { setErr(ex.message); } setBusy(false); };
  return <div className="row wrap">{value ? <a href={`/api/file/${value}`} target="_blank" rel="noreferrer" className="row"><Icon name="clip" size={16} />{nm || 'File'}</a> : null}
    <label className="btn sm">{busy ? 'Uploading…' : value ? 'Replace' : 'Choose file'}<input type="file" className="sr" onChange={pick} {...(capture ? { accept: 'image/*', capture: 'environment' } : {})} /></label>{err && <span className="err">{err}</span>}</div>;
}
export function Select({ value, onChange, children, id, className = '', style, disabled, placeholder, 'aria-label': ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const ref = useRef();
  const opts = Children.toArray(children).flatMap(ch => {
    if (!ch || ch.type !== 'option') return [];
    const text = Array.isArray(ch.props.children) ? ch.props.children.join('') : String(ch.props.children ?? '');
    const v = ch.props.value !== undefined ? String(ch.props.value) : text;
    return [{ value: v, label: text }];
  });
  const val = value == null ? '' : String(value);
  const current = opts.find(o => o.value === val);
  useEffect(() => {
    if (!open) return;
    const c = e => !ref.current?.contains(e.target) && setOpen(false);
    const k = e => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', c);
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', c); document.removeEventListener('keydown', k); };
  }, [open]);
  const pick = v => { setOpen(false); onChange?.({ target: { value: v } }); };
  const onKey = e => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault(); setOpen(true); setHi(Math.max(0, opts.findIndex(o => o.value === val))); return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(i => Math.min(opts.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && hi >= 0 && opts[hi]) { e.preventDefault(); pick(opts[hi].value); }
  };
  return (
    <div ref={ref} className="select-wrap" style={style}>
      <button
        type="button"
        id={id}
        disabled={disabled}
        className={`select select-trigger ${className}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => { if (!disabled) { setOpen(o => !o); setHi(Math.max(0, opts.findIndex(o => o.value === val))); } }}
        onKeyDown={onKey}
      >
        <span className={`ellipsis ${!current?.label ? 'muted' : ''}`}>{current?.label || placeholder || 'Choose…'}</span>
        <Icon name="down" size={14} className={`select-chev ${open ? 'open' : ''}`} />
      </button>
      {open && (
        <div className="pop select-pop" role="listbox">
          {opts.map((o, idx) => (
            <button
              type="button"
              key={`${o.value}-${idx}`}
              role="option"
              aria-selected={o.value === val}
              className={`item ${o.value === val ? 'on' : ''} ${idx === hi ? 'hi' : ''}`}
              onMouseEnter={() => setHi(idx)}
              onClick={() => pick(o.value)}
            >
              <span className="grow ellipsis">{o.label || '— Clear —'}</span>
              {o.value === val && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function Input({ f, value, name, onChange, id, invalid }) {
  const cls = `input ${invalid ? 'invalid' : ''}`;
  switch (f.type) {
    case 'm2o': return <M2O id={id} rel={f.rel} value={value} name={name} onChange={onChange} />;
    case 'sel': return <Select id={id} className={invalid ? 'invalid' : ''} value={value ?? ''} onChange={e => onChange(e.target.value || null)}><option value=""></option>{f.options.map(o => <option key={o} value={o}>{f.labels?.[o] || title(o)}</option>)}</Select>;
    case 'bool': return <input id={id} type="checkbox" className="check" checked={!!value} onChange={e => onChange(e.target.checked)} />;
    case 'date': return <input id={id} type="date" className={cls} value={value ?? ''} onChange={e => onChange(e.target.value || null)} />;
    case 'datetime': return <input id={id} type="datetime-local" className={cls} value={(value || '').slice(0, 16)} onChange={e => onChange(e.target.value ? e.target.value + ':00' : null)} />;
    case 'text': return <textarea id={id} className={cls} value={value ?? ''} onChange={e => onChange(e.target.value)} />;
    case 'int': case 'num': case 'money': return <input id={id} type="number" inputMode="decimal" step={f.type === 'int' ? 1 : 'any'} className={cls} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'tags': return <input id={id} className={cls} value={(value || []).join(', ')} placeholder="Comma separated" onChange={e => onChange(e.target.value.split(',').map(s => s.trimStart()).filter((s, i, a) => s || i === a.length - 1))} onBlur={e => onChange(e.target.value.split(',').map(s => s.trim()).filter(Boolean))} />;
    case 'file': return <FileInput value={value} name={name} onChange={onChange} />;
    case 'time': return <input id={id} type="time" className={cls} value={value ?? ''} onChange={e => onChange(e.target.value || null)} />;
    default: return <input id={id} className={cls} value={value ?? ''} onChange={e => onChange(e.target.value)} />;
  }
}
export function Value({ f, rec }) {
  const v = rec[f.name]; if (v == null || v === '') return <span className="muted">-</span>;
  switch (f.type) {
    case 'm2o': return ['employee', 'department', 'job', 'candidate', 'trip', 'offer', 'payroll_run', 'structure', 'template', 'campaign', 'contractor', 'course'].includes(f.rel) ? <a href={`/r/${f.rel}/${v}`} onClick={e => e.stopPropagation()}>{rec._n?.[f.name]}</a> : <>{rec._n?.[f.name]}</>;
    case 'date': return fdate(v); case 'datetime': return fdt(v); case 'money': return <span className="num">{inr(v)}</span>;
    case 'bool': return v ? 'Yes' : 'No'; case 'sel': return title(v); case 'tags': return <span className="row wrap gap4">{v.map(t => <Tag key={t}>{title(t)}</Tag>)}</span>;
    case 'file': return <a href={`/api/file/${v}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>{rec._n?.[f.name] || 'File'}</a>;
    case 'json': return <span className="muted">{Array.isArray(v) ? `${v.length} items` : 'Details'}</span>;
    default: return String(v);
  }
}
export function downloadCsv(name, header, rows) {
  const esc = c => `"${String(c ?? '').replace(/"/g, '""')}"`; const blob = new Blob(['﻿' + [header, ...rows].map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(c => c.trim())); return body.map(r => Object.fromEntries((head || []).map((h, i) => [h.replace(/^﻿/, '').trim(), r[i] ?? ''])));
}
export const Bars = ({ data, money, color }) => { const max = Math.max(1, ...data.map(d => d.value)); return <div className="bars">{data.map(d => <div className="b1" key={d.label}><span className="ellipsis" title={d.label}>{title(d.label)}</span><i style={{ width: `${(d.value / max) * 100}%`, background: color }} /><span className="num">{money ? inr(d.value) : d.value}</span></div>)}{!data.length && <span className="muted">No data yet</span>}</div>; };
