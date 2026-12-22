'use client';
// Model-specific parts of the record page: the employee form (PRD 7.6) and the panels other records need.
import { useState } from 'react';
import Link from 'next/link';
import { api, x, useLoad, useApp, Icon, Avatar, Chip, StateChip, Tag, Dialog, Input, Select, FileInput, fdate, fdt, inr, title, today, addDays } from './core';
import { menuFor } from './apps';
import { Lines, Field, Row } from './form';

const isHR = me => ['su', 'hh', 'ho'].some(r => me.roles.includes(r));
const Steps = ({ steps, at }) => <div className="steps" style={{ marginBottom: 16 }}>{steps.map((s, i) => <span key={s} className="row" style={{ flex: i < steps.length - 1 ? 1 : 'none' }}><span className={`st ${i === at ? 'on' : i < at ? 'done' : ''}`}><span className="n">{i < at ? <Icon name="check" size={16} /> : i + 1}</span>{s}</span>{i < steps.length - 1 && <span className="ln" />}</span>)}</div>;

// ============================== employee ==============================
function SmartButtons({ id }) {
  const { apps } = useApp(); const { data } = useLoad(() => x('employeeSummary', { id }), [id]);
  if (!data?.length) return null;
  return <div className="smart">{data.map(s => { const t = s.model && menuFor(apps, s.model); const href = s.link || (t?.app ? `/a/${t.app.key}/${t.menu.key}?v=list&cf=${encodeURIComponent(JSON.stringify(s.domain))}` : '#');
    return <Link key={s.key} href={href} className={s.warn ? 'warn' : ''}><Icon name={s.icon} size={20} style={{ color: 'var(--navy)' }} /><span><b className="num">{s.value}</b><small>{s.label}</small></span></Link>; })}</div>;
}
export function EmployeeHeader({ m, rec, draft, set, canWrite, refresh, toast }) {
  const { me } = useApp(); const p = rec._presence || {}; const F = n => <Field key={n} m={m} name={n} {...{ rec, draft, set, canWrite }} />;
  const request = async () => { try { await x('schedule', { model: 'employee', record: rec.id, type: 'upload', summary: `Complete your profile: ${rec._complete.missing.join(', ')}`, assignee: rec.user, due: addDays(today(), 7) }); toast('Request sent to the employee'); refresh(); } catch (e) { toast(e.message, { error: true }); } };
  return <>
    <SmartButtons id={rec.id} />
    {(rec._upcoming || []).map(c => <div key={c.id} className="banner info" style={{ margin: '12px 24px 0' }}><Icon name="calendar" /><div className="grow"><b>Upcoming change on {fdate(c.effective)}:</b> {c.summary}</div><Link href={`/r/change/${c.id}`}>View</Link></div>)}
    <div className="titleblock"><div className="grow">
      <div className="row wrap"><h1>{rec.name}</h1><span className={`dot ${p.status}`} aria-hidden="true" /><Chip tone={{ present: 'success', away: 'warning', leave: 'info' }[p.status]}>{p.text}</Chip></div>
      <div className="muted" style={{ fontSize: 17, margin: '4px 0 8px' }}>{rec.job_title}</div>
      <div className="row wrap gap4">{(rec.tags || []).map(t => <Tag key={t}>{t}</Tag>)}</div></div>
      <Avatar name={rec.name} photo={rec.photo} size={132} square /></div>
    <div className="fgrid"><Row label="Employee ID"><span className="num">{rec.employee_code}</span></Row>{['department', 'work_email', 'job', 'work_mobile', 'manager', 'grade', 'coach'].map(F)}</div>
    {rec._complete && rec._complete.pct < 100 && <div className="banner warning" style={{ margin: '0 24px 12px' }}><div className="grow"><b>Profile {rec._complete.pct}% complete.</b> Missing: {rec._complete.missing.join(', ')}</div>{isHR(me) && rec.user && rec.id !== me.employee && <button className="btn sm" onClick={request}>Request from employee</button>}</div>}
    {(rec._plans || []).map(pl => <div key={pl.name} className="row" style={{ margin: '0 24px 12px' }}><b style={{ width: 130 }}>{pl.name} plan</b><div className="meter grow"><i style={{ width: `${(pl.done / pl.total) * 100}%`, background: 'var(--success)' }} /></div><span className="muted num">{pl.done} / {pl.total} tasks</span></div>)}
  </>;
}
const TABS = [
  ['Resume', null], ['Work Information', ['entity', 'location', 'work_address', 'cost_centre', 'employee_type', 'work_arrangement', 'shift', 'leave_approver', 'expense_approver', 'timezone', 'joining', 'confirmation', 'probation_end', 'notice_days', 'lwd', 'secondary_roles', 'tags', 'job_title']],
  ['Private Information', ['private_address', 'personal_email', 'personal_phone', 'emergency_contact', 'emergency_phone', 'dob', 'gender', 'marital', 'nationality', 'dependants', 'passport', 'pan', 'aadhaar_ref', 'uan', 'esic_no', 'bank_name', 'bank_account', 'ifsc', 'birthday_optin'], true],
  ['Payroll', ['pay_group', 'structure', 'ctc', 'tax_regime', 'pf_applicable', 'esi_applicable'], true], ['Skills', null], ['HR Settings', ['user', 'kiosk_pin', 'badge_id', 'device_user_id', 'rehire_eligible', 'retention_category', 'departure_reason']], ['Documents', null], ['Reporting Line', null],
];
const LEVEL = { Beginner: 25, Intermediate: 55, Advanced: 75, Expert: 92, Fluent: 85, Native: 100 };
export function EmployeeTabs({ m, rec, draft, set, canWrite, tab, setTab, toast, refresh }) {
  const { me } = useApp(); const hidden = rec._hidden || []; const tabs = TABS.filter(([, fs]) => !fs || fs.some(f => !hidden.includes(f)));
  const [name, fs, lock] = tabs[Math.min(tab, tabs.length - 1)]; const resume = draft.resume ?? rec.resume ?? []; const skills = draft.skills ?? rec.skills ?? [];
  const canSkill = canWrite || rec.id === me.employee; const [editResume, setEditResume] = useState(false);
  return <>
    <div className="tabs" role="tablist">{tabs.map(([t, , lk], i) => <button key={t} role="tab" aria-selected={i === tab} className={i === tab ? 'on' : ''} onClick={() => setTab(i)}>{t}{lk && <Icon name="lock" size={14} style={{ color: 'var(--warning)' }} />}</button>)}</div>
    <div className="pad24" role="tabpanel">
      {name === 'Resume' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 36 }}>
        <div><div className="sect">Experience and education</div>
          {canWrite && editResume ? <Lines value={resume} onChange={v => set('resume', v)} cols={[{ name: 'title', label: 'Title', w: 180 }, { name: 'org', label: 'Organisation', w: 160 }, { name: 'from', label: 'From', w: 70 }, { name: 'to', label: 'To', w: 70 }]} />
            : resume.length ? resume.map((r, i) => <div key={i} className="row" style={{ alignItems: 'flex-start', marginBottom: 14 }}><span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--navy)', marginTop: 6, flex: 'none' }} /><div><b>{r.title}</b><div className="muted" style={{ fontSize: 13 }}>{r.org}, {r.from} to {r.to}</div></div></div>) : <p className="muted">Nothing added yet.</p>}
          {canWrite && !editResume && <button className="btn sm" onClick={() => setEditResume(true)}><Icon name="plus" size={14} />Add line</button>}</div>
        <div><div className="sect">Skills</div>{skills.length ? skills.map((s, i) => <div key={i} style={{ marginBottom: 12 }}><div className="row"><span className="grow b">{s.skill}</span><span className="muted" style={{ fontSize: 12.5 }}>{s.level}</span></div><div className="meter" style={{ marginTop: 4 }}><i style={{ width: `${LEVEL[s.level] || 50}%` }} /></div></div>) : <p className="muted">No skills recorded.</p>}</div></div>}
      {fs && <><div className="fgrid" style={{ padding: 0 }}>{fs.map(n => <Field key={n} m={m} name={n} {...{ rec, draft, set, canWrite }} />)}</div>{lock && <p className="muted" style={{ marginBottom: 0 }}><Icon name="lock" size={13} /> Restricted. Masked values show the last four digits; every reveal is logged.</p>}</>}
      {name === 'Skills' && <Lines value={skills} readOnly={!canSkill} onChange={v => set('skills', v)} add="Add skill" cols={[{ name: 'type', label: 'Type', type: 'sel', options: ['technical', 'teaching', 'language', 'soft'] }, { name: 'skill', label: 'Skill', w: 200 }, { name: 'level', label: 'Level', type: 'sel', options: ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'Fluent', 'Native'] }, { name: 'assessed', label: 'Last assessed', type: 'date' }]} />}
      {name === 'Documents' && <EmployeeDocs id={rec.id} canVerify={isHR(me) && rec.id !== me.employee} canAdd={isHR(me) || rec.id === me.employee} />}
      {name === 'Reporting Line' && <div className="stack" style={{ alignItems: 'flex-start' }}>
        {rec.manager && <Link href={`/r/employee/${rec.manager}`} className="card pad row"><Avatar name={rec._n.manager} size={36} /><span><b>{rec._n.manager}</b><br /><span className="muted">Manager</span></span></Link>}
        <div className="card pad row" style={{ borderColor: 'var(--navy)', marginLeft: 28 }}><Avatar name={rec.name} size={36} /><span><b>{rec.name}</b><br /><span className="muted">{rec.job_title}</span></span></div>
        <div className="row wrap" style={{ marginLeft: 56 }}>{(rec._reports || []).map(r => <Link key={r.id} href={`/r/employee/${r.id}`} className="card pad row"><Avatar name={r.name} size={32} /><span><b>{r.name}</b><br /><span className="muted">{r.job_title}</span></span></Link>)}{!(rec._reports || []).length && <span className="muted">No direct reports</span>}</div>
        <Link href={`/a/employees/org?focus=${rec.id}`}>Open the full org chart</Link></div>}
    </div></>;
}
function EmployeeDocs({ id, canVerify, canAdd }) {
  const { toast } = useApp(); const { data, reload } = useLoad(() => api('r/document', { query: { domain: [['employee', '=', id]] } }), [id]); const [n, setN] = useState(null);
  const setStatus = (d, status) => api(`r/document/${d.id}`, { method: 'PATCH', body: { status } }).then(() => { toast(`Document ${status}`); reload(); }).catch(e => toast(e.message, { error: true }));
  const add = async () => { try { await api('r/document', { method: 'POST', body: { ...n, employee: id } }); setN(null); reload(); toast('Document added'); } catch (e) { toast(e.message, { error: true }); } };
  return <><div className="table-wrap"><table className="list"><thead><tr><th>Document</th><th>Category</th><th>Verification</th><th>Expiry</th><th>Version</th><th /></tr></thead>
    <tbody>{(data?.rows || []).map(d => <tr key={d.id}><td><Link className="b" href={`/r/document/${d.id}`}>{d.name}</Link>{d.file && <a href={`/api/file/${d.file}`} target="_blank" rel="noreferrer" style={{ marginLeft: 8 }}><Icon name="clip" size={14} /></a>}</td><td>{title(d.category)}</td><td><Chip tone={{ verified: 'success', rejected: 'danger', pending: 'warning' }[d.status]}>{title(d.status)}</Chip></td><td>{fdate(d.expiry)}</td><td>v{d.version}</td>
      <td>{canVerify && d.status === 'pending' && <span className="row"><button className="btn sm success" onClick={() => setStatus(d, 'verified')}>Verify</button><button className="btn sm danger" onClick={() => setStatus(d, 'rejected')}>Reject</button></span>}</td></tr>)}</tbody></table></div>
    {data && !data.rows.length && <p className="muted">No documents yet.</p>}
    {canAdd && <button className="btn sm" style={{ marginTop: 12 }} onClick={() => setN({ category: 'identity' })}><Icon name="plus" size={14} />Add document</button>}
    {n && <Dialog title="Add document" onClose={() => setN(null)} footer={<><button className="btn" onClick={() => setN(null)}>Cancel</button><button className="btn primary" disabled={!n.name} onClick={add}>Add</button></>}><div className="stack">
      <div><label className="lbl">Name</label><input className="input" value={n.name || ''} onChange={e => setN({ ...n, name: e.target.value })} /></div>
      <div><label className="lbl">Category</label><Input f={{ type: 'sel', options: ['identity', 'address', 'education', 'experience', 'contract', 'certificate', 'other'] }} value={n.category} onChange={v => setN({ ...n, category: v })} /></div>
      <div><label className="lbl">Expiry (if any)</label><input type="date" className="input" value={n.expiry || ''} onChange={e => setN({ ...n, expiry: e.target.value })} /></div><FileInput value={n.file} onChange={v => setN({ ...n, file: v })} capture /></div></Dialog>}</>;
}
// Lifecycle actions happen only through buttons whose guards the server enforces (FR-02.5).
export function employeeActions({ rec, refresh, setDialog, toast, ask }, me) {
  if (!isHR(me) || rec.id === me.employee) return [];
  const close = () => setDialog(null); const done = msg => { toast(msg); close(); refresh(); }; const active = ['probation', 'confirmed', 'on_hold'].includes(rec.state);
  const out = [];
  if (active || rec.state === 'notice') out.push(<button key="t" className="btn" onClick={() => setDialog(<TransferDialog rec={rec} onClose={close} onDone={() => done('Sent for approval')} />)}>Transfer / Promote</button>,
    <button key="l" className="btn" onClick={() => setDialog(<LetterDialog rec={rec} onClose={close} onDone={() => done('Letter issued')} />)}>Letter</button>,
    <button key="p" className="btn" onClick={() => setDialog(<PlanDialog rec={rec} onClose={close} onDone={() => done('Plan launched')} />)}>Launch plan</button>);
  if (rec.state === 'probation') out.push(<button key="e" className="btn" onClick={async () => { const r = await ask({ title: `Extend probation: ${rec.name}`, reason: true, fields: [{ name: 'date', label: 'New probation end date', type: 'date', required: true }], ok: 'Extend probation' }); if (!r) return; try { await x('extendProbation', { id: rec.id, ...r }); toast('Probation extended'); refresh(); } catch (e) { toast(e.message, { error: true }); } }}>Extend probation</button>);
  if (active) out.push(<button key="s" className="btn danger" onClick={() => setDialog(<DepartureWizard rec={rec} onClose={close} onDone={() => done('Separation started')} />)}>Separate</button>);
  return out;
}
function TransferDialog({ rec, onClose, onDone }) {
  const { meta, toast, me } = useApp(); const m = meta.models.employee; const [v, setV] = useState({}); const [eff, setEff] = useState(today()); const [reason, setReason] = useState(''); const [names, setNames] = useState({});
  const fields = ['department', 'job', 'job_title', 'manager', 'grade', 'location', 'shift', 'cost_centre', ...(me.roles.some(r => ['hh', 'su'].includes(r)) ? ['ctc', 'structure'] : [])];
  const go = () => x('transfer', { employee: rec.id, values: v, effective: eff, reason }).then(onDone).catch(e => toast(e.message, { error: true }));
  return <Dialog wide title={`Transfer or promote ${rec.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}>Send for approval</button></>}>
    <p className="muted" style={{ marginTop: 0 }}>Change only what is moving. After approval, the change is applied on its effective date and written to the record history.</p>
    <div className="fgrid" style={{ padding: 0 }}>{fields.map(n => <Row key={n} label={m.fields[n].label}><Input f={m.fields[n]} value={v[n] ?? rec[n]} name={names[n] ?? rec._n?.[n]} onChange={(val, nm) => { setV({ ...v, [n]: val }); setNames({ ...names, [n]: nm }); }} /></Row>)}</div>
    <div className="row wrap" style={{ marginTop: 16, alignItems: 'flex-end' }}><div><label className="lbl" htmlFor="eff">Effective date</label><input id="eff" type="date" className="input" value={eff} onChange={e => setEff(e.target.value)} /></div><div className="grow"><label className="lbl" htmlFor="why">Reason</label><input id="why" className="input" value={reason} onChange={e => setReason(e.target.value)} /></div></div></Dialog>;
}
function LetterDialog({ rec, onClose, onDone }) {
  const { toast } = useApp(); const { data } = useLoad(() => api('r/template', { query: { domain: [['state', '=', 'published'], ['kind', '!=', 'offer']] } }), []); const [t, setT] = useState(''); const [body, setBody] = useState('');
  const pick = id => { setT(id); setBody(''); if (id) x('letterPreview', { employee: rec.id, template: Number(id) }).then(r => setBody(r.body)).catch(e => toast(e.message, { error: true })); };
  return <Dialog wide title={`Letter for ${rec.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!body} onClick={() => x('letter', { employee: rec.id, template: Number(t) }).then(onDone).catch(e => toast(e.message, { error: true }))}>Issue letter</button></>}>
    <label className="lbl" htmlFor="tpl">Approved template</label><Select id="tpl" value={t} onChange={e => pick(e.target.value)}><option value="">Choose…</option>{(data?.rows || []).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</Select>
    {body && <div className="card letter" style={{ marginTop: 16 }}>{body}</div>}</Dialog>;
}
function PlanDialog({ rec, onClose, onDone }) {
  const { toast } = useApp(); const { data } = useLoad(() => api('r/plan'), []); const [p, setP] = useState(''); const plan = data?.rows.find(z => z.id === Number(p));
  return <Dialog title={`Launch a plan for ${rec.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!p} onClick={() => x('launchPlan', { employee: rec.id, plan: Number(p) }).then(onDone).catch(e => toast(e.message, { error: true }))}>Launch plan</button></>}>
    <Select aria-label="Plan" value={p} onChange={e => setP(e.target.value)}><option value="">Choose a plan…</option>{(data?.rows || []).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</Select>
    {plan && <ul style={{ paddingLeft: 18 }}>{(plan.tasks || []).map((t, i) => <li key={i}>{t.summary} <span className="muted">({title(t.role)}, day {t.offset_days >= 0 ? '+' : ''}{t.offset_days})</span></li>)}</ul>}</Dialog>;
}
function DepartureWizard({ rec, onClose, onDone }) { // FR-13.7
  const { toast, meta } = useApp(); const [step, setStep] = useState(0); const [v, setV] = useState({ lwd: addDays(today(), rec.notice_days || 30), archive: true, waiver: false });
  const { data: plans } = useLoad(() => api('r/plan', { query: { domain: [['kind', '=', 'offboarding']] } }), []); const { data: assets } = useLoad(() => api('r/asset', { query: { domain: [['employee', '=', rec.id], ['state', '=', 'issued']] } }), []);
  const reasons = meta.models.separation.fields.reason.options; const go = () => x('depart', { employee: rec.id, ...v }).then(onDone).catch(e => toast(e.message, { error: true }));
  return <Dialog wide title={`Separation: ${rec.name}`} onClose={onClose} footer={<><button className="btn" onClick={step ? () => setStep(step - 1) : onClose}>{step ? 'Back' : 'Cancel'}</button>{step < 2 ? <button className="btn primary" disabled={step === 0 && (!v.reason || !v.lwd)} onClick={() => setStep(step + 1)}>Next</button> : <button className="btn danger" onClick={go}>Start separation</button>}</>}>
    <Steps steps={['Departure', 'Offboarding', 'Review']} at={step} />
    {step === 0 && <div className="stack"><div><label className="lbl">Departure reason</label><Input f={{ type: 'sel', options: reasons }} value={v.reason} onChange={x1 => setV({ ...v, reason: x1 })} /></div>
      <div><label className="lbl">Last working day</label><input type="date" className="input" value={v.lwd} onChange={e => setV({ ...v, lwd: e.target.value })} /><div className="muted" style={{ marginTop: 4 }}>Notice period is {rec.notice_days || 30} days, which ends on {fdate(addDays(today(), rec.notice_days || 30))}.</div></div>
      <label className="row"><input type="checkbox" className="check" checked={v.waiver} onChange={e => setV({ ...v, waiver: e.target.checked })} />Waive or buy out the remaining notice</label><div><label className="lbl">Note</label><textarea className="input" value={v.note || ''} onChange={e => setV({ ...v, note: e.target.value })} /></div></div>}
    {step === 1 && <div className="stack"><div><label className="lbl">Offboarding plan</label><Select value={v.plan || ''} onChange={e => setV({ ...v, plan: e.target.value })}><option value="">Default offboarding plan</option>{(plans?.rows || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
      <div><div className="sect">Assets to recover</div>{(assets?.rows || []).map(a => <div key={a.id} className="row" style={{ padding: '4px 0' }}><Icon name="box" size={16} />{a.name} <span className="muted">{a.serial}</span></div>)}{assets && !assets.rows.length && <span className="muted">No assets are issued to this employee.</span>}</div>
      <label className="row"><input type="checkbox" className="check" checked={v.archive} onChange={e => setV({ ...v, archive: e.target.checked })} />Revoke system access on the last working day</label></div>}
    {step === 2 && <div className="banner danger"><div><b>{rec.name} will move to Notice.</b> Last working day {fdate(v.lwd)}, reason: {title(v.reason)}. The offboarding plan starts, {(assets?.rows || []).length} asset(s) are listed for recovery, and system access {v.archive ? `is revoked on ${fdate(v.lwd)}` : 'stays open until you disable it'}. Full-and-final is tracked against its due date.</div></div>}
  </Dialog>;
}

// ============================== other records ==============================
function TripPanel({ rec, refresh, toast }) {
  const { me } = useApp(); const w = rec._wallet || {}; const { data, reload } = useLoad(() => api('r/expense', { query: { domain: [['trip', '=', rec.id]], order: 'date asc' } }), [rec.id, rec.state]); const [n, setN] = useState(null);
  const canAdd = rec.employee === me.employee && ['approved', 'in_progress', 'needs_info'].includes(rec.state);
  const add = async () => { try { const r = await api('r/expense', { method: 'POST', body: { ...n, trip: rec.id, employee: rec.employee }, queue: { captured_at: new Date().toISOString().slice(0, 19) } }); setN(null); toast(r.queued ? 'Saved on this device. It will sync when you are back online.' : 'Expense added'); reload(); refresh(); } catch (e) { toast(e.message, { error: true }); } };
  return <div className="stack">
    <div className="kpis">{[['Advance received', w.advance], ['Spent', w.spent], [w.balance >= 0 ? 'Balance' : 'Over advance', Math.abs(w.balance), w.balance < 0 ? 'danger' : 'ok'], [w.reimburse ? 'To be reimbursed' : 'Due back to company', w.reimburse || w.due_back]].map(([l, val, t]) => <div key={l} className={`card kpi ${t || ''}`}><small>{l}</small><b className="num">{inr(val)}</b></div>)}</div>
    {rec._budget && <div className="muted">Travel budget remaining: {rec._budget}{w.per_diem ? `. Food is paid as per-diem (${inr(w.per_diem)} for this trip).` : ''}</div>}
    <div className="card"><div className="row pad"><h3 className="grow" style={{ fontSize: 16 }}>Expenses</h3>{canAdd && <button className="btn primary sm" onClick={() => setN({ date: today(), kind: 'food' })}><Icon name="plus" size={14} />Add expense</button>}</div>
      <div className="table-wrap"><table className="list"><thead><tr><th>Date</th><th>Description</th><th>Type</th><th className="r">Amount</th><th>Receipt</th><th>Flags</th></tr></thead><tbody>{(data?.rows || []).map(e => <tr key={e.id}><td>{fdate(e.date, true)}</td><td><Link href={`/r/expense/${e.id}`}>{e.name}</Link></td><td>{title(e.kind)}</td><td className="r num">{inr(e.amount)}</td><td>{e.receipt ? <a href={`/api/file/${e.receipt}`} target="_blank" rel="noreferrer">View</a> : <span className="muted">None</span>}</td><td>{(e.flags || []).map(f => <Chip key={f} tone="danger">{title(f)}</Chip>)}</td></tr>)}</tbody></table></div>
      {data && !data.rows.length && <p className="muted pad" style={{ margin: 0 }}>No expenses logged yet.</p>}</div>
    {n && <Dialog side title="Add expense" onClose={() => setN(null)} footer={<><button className="btn" onClick={() => setN(null)}>Cancel</button><button className="btn primary" onClick={add}>Add expense</button></>}><div className="stack">
      <div><label className="lbl">Date</label><input type="date" className="input" value={n.date} onChange={e => setN({ ...n, date: e.target.value })} /></div>
      <div><label className="lbl">Type</label><Input f={{ type: 'sel', options: ['food', 'stay', 'transport', 'local', 'mileage', 'other'] }} value={n.kind} onChange={v => setN({ ...n, kind: v })} /></div>
      {n.kind === 'mileage' ? <div><label className="lbl">Distance (km)</label><input type="number" className="input" value={n.km || ''} onChange={e => setN({ ...n, km: Number(e.target.value) })} /><div className="muted">Amount is calculated from the configured rate per km.</div></div> : <div><label className="lbl">Amount (₹)</label><input type="number" inputMode="decimal" className="input" value={n.amount || ''} onChange={e => setN({ ...n, amount: Number(e.target.value) })} /></div>}
      <div><label className="lbl">Description</label><input className="input" value={n.name || ''} onChange={e => setN({ ...n, name: e.target.value })} /></div>
      <div><label className="lbl">Receipt photo</label><FileInput value={n.receipt} onChange={v => setN({ ...n, receipt: v })} capture /></div></div></Dialog>}
  </div>;
}
const diff = (a, b, f = z => z) => (a === b || a == null ? f(b) : <><span className="diff-old">{f(a)}</span> <span className="diff-new">{f(b)}</span></>);
function OfferPanel({ rec, toast }) {
  const { me } = useApp(); const p = rec._prev; const hr = me.roles.some(r => ['su', 'hh', 'rc'].includes(r));
  const copy = () => x('offerLink', { id: rec.id }).then(r => navigator.clipboard.writeText(location.origin + r.link)).then(() => toast('Link copied. Send it only to the candidate.')).catch(e => toast(e.message, { error: true }));
  return <div className="stack">{rec.state === 'sent' && rec.response_note == null && <div className="banner info"><div className="grow">Sent to the candidate. They respond on the onboarding portal with a private link.</div>{hr && <button className="btn sm" onClick={copy}>Copy link</button>}</div>}
    {rec.response_note && <div className="banner warning"><div><b>Candidate response:</b> {rec.response_note}</div></div>}
    {p && <div className="card pad"><div className="sect">Changes from version {p.version}</div><div className="fgrid" style={{ padding: 0 }}><Row label="Annual CTC">{diff(p.ctc, rec.ctc, inr)}</Row><Row label="Joining date">{diff(p.joining, rec.joining, fdate)}</Row><Row label="Designation">{diff(p.designation, rec.designation)}</Row><Row label="Probation (months)">{diff(p.probation_months, rec.probation_months)}</Row><Row label="Additional clauses" wide>{diff(p.clauses || 'None', rec.clauses || 'None')}</Row></div></div>}
    <div className="card"><div className="pad row"><h3 className="grow" style={{ fontSize: 16 }}>Offer preview</h3><button className="btn sm noprint" onClick={() => window.print()}><Icon name="print" size={14} />Print or save as PDF</button></div><div className="letter">{rec.body}</div></div></div>;
}
function SeparationPanel({ rec, refresh, toast }) {
  const tick = (area, done) => x('clearance', { id: rec.id, area, done }).then(refresh).catch(e => toast(e.message, { error: true }));
  return <div className="stack">{rec._ff_overdue && <div className="banner danger"><div><b>Full-and-final is overdue.</b> It was due on {fdate(rec.ff_due)}. HR is alerted daily.</div></div>}
    <div className="card pad"><div className="sect">Clearances</div>{(rec.clearances || []).map(c => <label key={c.area} className="row" style={{ padding: '6px 0' }}><input type="checkbox" className="check" checked={!!c.done} disabled={!['accepted', 'clearance'].includes(rec.state)} onChange={e => tick(c.area, e.target.checked)} /><span className="grow">{c.area}</span>{c.done && <span className="muted">{c.by}, {fdt(c.at)}</span>}</label>)}</div>
    {rec._ff_lines && <div className="card pad"><div className="sect">Full-and-final settlement</div><table className="list"><tbody>{rec._ff_lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="r num">{inr(l.amount)}</td></tr>)}<tr><td className="b">Net payable</td><td className="r num b">{inr(rec.ff_amount)}</td></tr></tbody></table></div>}</div>;
}
function OnboardingPanel({ rec, refresh, toast }) {
  const { data, reload } = useLoad(() => api('r/document', { query: { domain: [['employee', '=', rec.employee]] } }), [rec.employee]); const d = rec.details || {};
  const setStatus = (doc, status) => api(`r/document/${doc.id}`, { method: 'PATCH', body: { status } }).then(() => { reload(); refresh(); }).catch(e => toast(e.message, { error: true }));
  return <div className="stack">
    <div className="card pad row wrap"><div className="grow"><b>Candidate portal link</b><div className="muted" style={{ overflowWrap: 'anywhere' }}>{rec._link ? `${typeof location !== 'undefined' ? location.origin : ''}${rec._link}` : 'Created when the offer is sent'}{rec.token_expires && `, valid until ${fdate(rec.token_expires)}`}</div></div>{rec._link && <><button className="btn sm" onClick={() => navigator.clipboard.writeText(location.origin + rec._link).then(() => toast('Link copied'))}>Copy link</button><a className="btn sm" href={rec._link} target="_blank" rel="noreferrer">Open portal</a></>}<Link className="btn sm" href={`/r/employee/${rec.employee}`}>Employee record</Link></div>
    <div className="card pad"><div className="row"><div className="sect grow">Details submitted by the joiner</div>{Object.keys(d).length > 0 && rec.stage !== 'verified' && rec.stage !== 'joined' && <button className="btn primary sm" onClick={() => x('onboardingTransfer', { id: rec.id }).then(r => { toast(r.missing.length ? `Details transferred. Still to verify: ${r.missing.join(', ')}` : 'Details verified and transferred'); refresh(); }).catch(e => toast(e.message, { error: true }))}>Verify and transfer to Core HR</button>}</div>
      {Object.keys(d).length ? <div className="fgrid" style={{ padding: 0 }}>{Object.entries(d).map(([k, v]) => <Row key={k} label={title(k)}>{['pan', 'bank_account', 'aadhaar_ref'].includes(k) ? '•••• ' + String(v).slice(-4) : String(v)}</Row>)}</div> : <p className="muted" style={{ margin: 0 }}>Nothing submitted yet.</p>}</div>
    <div className="card pad"><div className="sect">Documents</div>{(data?.rows || []).filter(z => z.category !== 'offer').map(doc => <div key={doc.id} className="row" style={{ padding: '6px 0' }}><span className="grow"><b>{doc.name}</b> <span className="muted">{title(doc.category)}, v{doc.version}</span> {doc.file && <a href={`/api/file/${doc.file}`} target="_blank" rel="noreferrer">View</a>}</span><Chip tone={{ verified: 'success', rejected: 'danger', pending: 'warning' }[doc.status]}>{title(doc.status)}</Chip>{doc.status === 'pending' && <><button className="btn sm success" onClick={() => setStatus(doc, 'verified')}>Verify</button><button className="btn sm danger" onClick={() => setStatus(doc, 'rejected')}>Reject</button></>}</div>)}{data && !data.rows.filter(z => z.category !== 'offer').length && <p className="muted" style={{ margin: 0 }}>No documents uploaded yet.</p>}</div></div>;
}
function Goals({ rec, draft, set, canWrite }) {
  const { me } = useApp(); const mine = rec.employee === me.employee; const self = mine && rec.state === 'self' && canWrite; const mgr = !mine && ['manager', 'calibration'].includes(rec.state) && canWrite;
  const c = (name, label, type, ro, w) => ({ name, label, type, ro, w });
  return <div style={{ padding: '0 16px 16px' }}><div className="sect" style={{ padding: '8px 8px 0' }}>Goals and competencies (rate 1 to 5)</div>
    <Lines value={draft.goals ?? rec.goals} onChange={v => set('goals', v)} readOnly={!self && !mgr} cols={[c('goal', 'Goal', 'char', !mgr && !self, 200), c('weight', 'Weight', 'num', !mgr, 70), c('self', 'Self', 'num', !self, 70), c('self_comment', 'Self comment', 'char', !self, 200), ...(mine && rec.state !== 'done' ? [] : [c('manager', 'Manager', 'num', !mgr, 70), c('manager_comment', 'Manager comment', 'char', !mgr, 200)])]} add="Add goal" />
    {mine && rec.state !== 'done' && rec.state !== 'self' && <p className="muted">Your manager's ratings appear here once the appraisal is finalised.</p>}</div>;
}
const steps2rows = v => (v || []).map(s => ({ approver: s.approver, when_field: s.when?.field, when_op: s.when?.op, when_value: s.when?.value }));
const rows2steps = v => v.map(r => ({ approver: r.approver, ...(r.when_field ? { when: { field: r.when_field, op: r.when_op || '=', value: r.when_value !== '' && !Number.isNaN(Number(r.when_value)) ? Number(r.when_value) : r.when_value } } : {}) }));
const Body = ({ text }) => (text ? <div className="letter" style={{ borderTop: '1px solid var(--border)' }}>{text}</div> : null);
function AckReport({ model, id }) { const { me } = useApp(); const hr = me.roles.some(r => ['su', 'hh', 'ho'].includes(r)); const { data } = useLoad(() => (hr ? x('ackReport', { model, id }) : Promise.resolve(null)), [id]); if (!data) return null;
  return <div className="card pad"><div className="sect">Acknowledgements</div><div className="row"><div className="meter grow"><i style={{ width: `${data.total ? (data.acknowledged / data.total) * 100 : 0}%`, background: 'var(--success)' }} /></div><b className="num">{data.acknowledged} / {data.total}</b></div>{data.pending.length > 0 && <p className="muted" style={{ marginBottom: 0 }}>Waiting for: {data.pending.slice(0, 12).map(p => p.name).join(', ')}{data.pending.length > 12 ? ` and ${data.pending.length - 12} more` : ''}</p>}</div>; }

export const EXTRA = {
  trip: { top: c => !c.isNew && <TripPanel {...c} /> },
  offer: { hide: ['body', 'token'], bottom: c => !c.isNew && <OfferPanel {...c} /> },
  letter: { hide: ['body'], body: c => <Body text={c.rec.body} /> },
  separation: { hide: ['clearances'], bottom: c => !c.isNew && <SeparationPanel {...c} /> },
  onboarding: { hide: ['token', 'details'], bottom: c => !c.isNew && <OnboardingPanel {...c} /> },
  appraisal: { hide: ['goals'], body: c => !c.isNew && <Goals {...c} /> },
  structure: { body: ({ rec, draft, set, canWrite, isNew }) => <div style={{ padding: '0 16px 16px' }}>{!isNew && <div className={`banner ${rec._wage_ok ? 'success' : 'danger'}`} style={{ margin: 8 }}><div>Wages (components marked "Counts as wages") are <b>{rec._wage_share}%</b> of total remuneration. {rec._wage_ok ? 'This meets the configured minimum.' : 'This is below the configured minimum share, which drives PF, ESI, bonus and gratuity under the Labour Codes. Payroll runs will flag it.'}</div></div>}
    <Lines value={draft.components ?? rec.components} readOnly={!canWrite} onChange={v => set('components', v.map(z => ({ kind: 'earning', ...z })))} add="Add component" cols={[{ name: 'code', label: 'Code', w: 90 }, { name: 'name', label: 'Name', w: 200 }, { name: 'calc', label: 'Calculation', type: 'sel', options: ['pct_ctc', 'pct_basic', 'fixed', 'balance'], labels: { pct_ctc: '% of CTC', pct_basic: '% of basic', fixed: 'Fixed monthly', balance: 'Balancing amount' } }, { name: 'value', label: 'Value', type: 'num', w: 90 }, { name: 'wage', label: 'Counts as wages', type: 'bool' }]} /></div> },
  workflow: { hide: ['auto_approve'], body: ({ rec, draft, set, canWrite }) => <div style={{ padding: '0 16px 16px' }}><div className="sect" style={{ padding: 8 }}>Approval steps</div>
    <Lines value={steps2rows(draft.steps ?? rec.steps)} readOnly={!canWrite} onChange={v => set('steps', rows2steps(v))} add="Add step" cols={[{ name: 'approver', label: 'Approver', type: 'sel', options: ['manager', 'leave_approver', 'expense_approver', 'department_head', 'role:hh', 'role:mg'], labels: { manager: 'Reporting manager', leave_approver: 'Time off approver', expense_approver: 'Expense approver', department_head: 'Department head', 'role:hh': 'HR', 'role:mg': 'Super Admin' }, w: 190 }, { name: 'when_field', label: 'Only when field', w: 130 }, { name: 'when_op', label: 'Is', type: 'sel', options: ['>', '>=', '=', '<', '<='] }, { name: 'when_value', label: 'Value', w: 110 }]} />
    <p className="muted" style={{ padding: '0 8px' }}>Sequential: one after another. Parallel: all must approve. Any: the first decision wins. A step with a condition is added only when the request matches it, for example Finance when the amount is above a limit.</p></div> },
  plan: { body: ({ rec, draft, set, canWrite }) => <div style={{ padding: '0 16px 16px' }}><Lines value={draft.tasks ?? rec.tasks} readOnly={!canWrite} onChange={v => set('tasks', v)} add="Add task" cols={[{ name: 'summary', label: 'Task', w: 280 }, { name: 'role', label: 'Assigned to', type: 'sel', options: ['manager', 'employee', 'ho', 'sa', 'pf'], labels: { ho: 'HR', sa: 'IT / Admin', pf: 'Finance' } }, { name: 'offset_days', label: 'Due (days from start)', type: 'int' }, { name: 'type', label: 'Type', type: 'sel', options: ['todo', 'call', 'meeting', 'upload'] }]} /></div> },
  candidate: { top: ({ rec, isNew }) => !isNew && rec._offer && <div className="banner info"><div className="grow">An offer exists for this candidate.</div><Link className="btn sm" href={`/r/offer/${rec._offer}`}>Open offer</Link></div>,
    actions: ({ rec, refresh, toast, ask }) => (rec.stage !== 'refused' && rec.stage !== 'joined' ? [<button key="r" className="btn danger" onClick={async () => { const r = await ask({ title: `Refuse ${rec.name}?`, fields: [{ name: 'refuse_reason', label: 'Reason', type: 'sel', options: ['not_a_fit', 'salary', 'withdrew', 'no_show', 'position_closed', 'other'], required: true }, { name: 'talent_pool', label: 'Keep in the talent pool (with consent)', type: 'bool' }], danger: true, ok: 'Refuse' }); if (!r) return; api(`r/candidate/${rec.id}`, { method: 'PATCH', body: { stage: 'refused', ...r } }).then(() => { toast('Candidate refused'); refresh(); }).catch(e => toast(e.message, { error: true })); }}>Refuse</button>] : []) },
  visit: { top: ({ rec }) => rec.pass_code && <div className="card pad row"><Icon name="shield" size={28} style={{ color: 'var(--navy)' }} /><div><small className="muted">Visitor pass</small><div style={{ font: '700 28px var(--font-head)', letterSpacing: 4 }}>{rec.pass_code}</div></div><div className="right muted">{rec.checkin && `In ${fdt(rec.checkin)}`}{rec.checkout && `, out ${fdt(rec.checkout)}`}</div></div> },
  policy: { bottom: ({ rec, isNew }) => !isNew && rec.ack_required && <AckReport model="policy" id={rec.id} /> },
  announcement: { bottom: ({ rec, isNew }) => !isNew && rec.ack_required && <AckReport model="announcement" id={rec.id} /> },
  profile_change: { hide: ['values', 'old'], body: ({ rec }) => <div style={{ padding: '0 24px 16px' }}><table className="list"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>{Object.keys(rec.values || {}).map(k => <tr key={k}><td className="b">{title(k)}</td><td><span className="diff-old">{String(rec.old?.[k] ?? 'empty')}</span></td><td><span className="diff-new">{['bank_account'].includes(k) ? '•••• ' + String(rec.values[k]).slice(-4) : String(rec.values[k])}</span></td></tr>)}</tbody></table></div> },
  case: { hide: ['team'], top: () => <div className="banner warning"><Icon name="lock" /><div>Confidential. Only the person who raised it and the assigned case team can open this record.</div></div> },
  retention: { actions: ({ rec, refresh, toast, ask }) => [<button key="p" className="btn" onClick={async () => { try { const p = await x('runRetention', { id: rec.id }); if (!(await ask({ title: `${title(rec.action)} ${p.count} records?`, text: `Records of "${rec.name}" dated before ${fdate(p.before)} will be ${rec.action === 'purge' ? 'permanently deleted' : 'anonymised'}. This cannot be undone and is written to the audit log.`, danger: true, ok: `${title(rec.action)} ${p.count} records` }))) return; const r = await x('runRetention', { id: rec.id, commit: true }); toast(`${r.count} records processed`); refresh(); } catch (e) { toast(e.message, { error: true }); } }}>Run now…</button>] },
  asset: { actions: ({ rec, refresh, toast }, me) => (rec.employee === me.employee && rec.state === 'issued' && !rec.acknowledged ? [<button key="a" className="btn primary" onClick={() => x('ackAsset', { id: rec.id }).then(() => { toast('Receipt acknowledged'); refresh(); }).catch(e => toast(e.message, { error: true }))}>Acknowledge receipt</button>] : []) },
  payslip: {}, user: { hide: ['password', 'prefs'] }, approval: { hide: ['steps'] }, template: {}, article: {},
};
