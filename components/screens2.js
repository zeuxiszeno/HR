'use client';
// Payroll run (PRD 7.11, Fig 6), payslip, tax, settings, users, import, audit, org chart, departments,
// visitors, recognition wall, 9-box, skills, exit trends, policies, privacy centre and dashboards.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { api, x, useLoad, useApp, useNav, Icon, Avatar, Chip, StateChip, Tag, Skeleton, Empty, ErrorBanner, Dialog, Input, Select, Bars, downloadCsv, parseCsv, fdate, fdt, inr, title, today, addDays, period } from './core';
import { Head, Panel } from './screens';
import { Chatter } from './form';

const has = (me, ...r) => me.roles.includes('su') || r.some(z => me.roles.includes(z));

// ============================== payroll ==============================
const STEPS = ['Inputs locked', 'Computed', 'Review exceptions', 'Checker approval', 'Bank file', 'Payslips published'];
function PayrollRun({ id }) {
  const { toast, ask, me } = useApp(); const { data: run, reload, error } = useLoad(() => x('payrollRun', { id: Number(id) }), [id]); const [tab, setTab] = useState('exceptions'); const [stamp, setStamp] = useState(0);
  if (error) return <div className="content"><ErrorBanner error={error} /></div>; if (!run) return <div className="content"><div className="card"><Skeleton rows={10} /></div></div>;
  const step = async (action, extra = {}) => { try { await x('payrollStep', { id: run.id, action, ...extra }); reload(); setStamp(s => s + 1); return true; } catch (e) { toast(e.message, { error: true }); return false; } };
  const withReason = async (action, t, text, danger) => { const r = await ask({ title: t, text, reason: true, danger, ok: t.replace('?', '') }); if (r) (await step(action, { reason: r.reason })) && toast('Done'); };
  const resolve = async ex => { const r = await ask({ title: `Resolve: ${ex.check}`, text: `${ex.who}. ${ex.detail}`, reason: true, reasonLabel: 'Resolution note (required)', ok: 'Resolve' }); if (r) (await step('resolve', { exception: ex.id, note: r.reason })) && toast('Exception resolved'); };
  const bank = async () => { try { const f = await x('bankFile', { id: run.id }); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f.csv], { type: 'text/csv' })); a.download = f.name; a.click(); toast(f.missing.length ? `Bank file downloaded without ${f.missing.map(m => m.name).join(', ')}: no bank account. Pay them separately.` : 'Bank file downloaded. The export is recorded in the audit log.', { error: f.missing.length > 0 }); } catch (e) { toast(e.message, { error: true }); } };
  const s = run.state; const at = { draft: -1, locked: 0, computed: 1, review: 2, checker: 3, approved: 4, paid: 6 }[s]; const t = run.totals || {}; const open = (run.exceptions || []).filter(e => !e.resolved);
  const primary = s === 'draft' ? <button className="btn primary" onClick={async () => (await ask({ title: `Lock inputs for ${period(run.period)}?`, text: 'Attendance, leave and variable inputs are frozen. Later corrections are paid as arrears or recovered in the next run.', ok: 'Lock inputs' })) && step('lock')}>Lock inputs</button>
    : s === 'locked' ? <button className="btn primary" onClick={() => step('compute').then(ok => ok && toast('Payslips computed'))}>Compute payslips</button>
    : s === 'review' ? <button className="btn primary" disabled={!!run.block && !run.can.override} title={run.block ? `${run.block} must be resolved first` : ''} onClick={() => (run.block ? withReason('send', 'Override and send to checker?', `${run.block} still open. Sending anyway is recorded as an override and appears in the override report.`, true) : step('send').then(ok => ok && toast('Sent to checker')))}>Send to checker</button>
    : s === 'checker' ? <><button className="btn" disabled={run.can.isMaker} title={run.can.isMaker ? 'Checker must be a different user' : ''} onClick={() => withReason('return', 'Return to maker?', 'The maker can correct and resubmit.')}>Return</button><button className="btn success" disabled={run.can.isMaker} title={run.can.isMaker ? 'Checker must be a different user' : ''} onClick={() => step('approve').then(ok => ok && toast('Run approved'))}>Approve as checker</button></>
    : s === 'approved' ? <><button className="btn" onClick={bank}><Icon name="download" size={16} />Bank file</button><button className="btn primary" onClick={async () => (await ask({ title: 'Mark paid and publish payslips?', text: `${t.employees} payslips will be published to employees, who are notified. Loan balances and adjustments are updated.`, ok: 'Publish payslips' })) && step('pay').then(ok => ok && toast('Payslips published'))}>Mark paid and publish</button></>
    : <><button className="btn" onClick={bank}><Icon name="download" size={16} />Bank file</button>{me.roles.includes('su') && <button className="btn danger" onClick={() => withReason('reopen', 'Reopen paid run?', 'Reopening a paid run is exceptional and is recorded as an override.', true)}>Reopen</button>}</>;
  return <>
    <div className="cpanel"><h1 className="crumbs"><Link href="/a/payroll/runs">Payroll Runs</Link><span className="muted">/</span><span className="ellipsis">{run.name}</span></h1><StateChip model="payroll_run" state={s} />
      <span className="row right wrap">{['locked', 'computed', 'review'].includes(s) && s !== 'locked' && <button className="btn" onClick={() => step('compute').then(ok => ok && toast('Recomputed'))}>Recompute</button>}{s === 'locked' && <button className="btn" onClick={() => withReason('unlock', 'Unlock inputs?', 'Attendance and leave can change again until inputs are locked.')}>Unlock</button>}{primary}</span></div>
    <div className="content"><div className="page stack gap16">
      <div className="card pad"><div className="steps">{STEPS.map((l, i) => <span key={l} className="row" style={{ flex: i < 5 ? 1 : 'none' }}><span className={`st ${i === at || (s === 'draft' && i === 0) ? 'on' : i < at ? 'done' : ''}`}><span className="n">{i < at ? <Icon name="check" size={16} /> : i + 1}</span>{l}</span>{i < 5 && <span className="ln" />}</span>)}</div></div>
      <div className="kpis">{[['Employees', t.employees ?? '-'], ['Gross', inr(t.gross)], ['Deductions', inr(t.deductions)], ['Net pay', inr(t.net)], ['Employer PF + ESI', inr(t.employer)], [`vs ${run.vs_label || 'last run'}`, run.vs == null ? '-' : `${run.vs > 0 ? '+' : ''}${run.vs.toFixed(1)}%`]].map(([l, v]) => <div key={l} className="card kpi"><small>{l}</small><b className="num">{v || '-'}</b></div>)}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 400px)', gap: 16, alignItems: 'start' }} className="pr-grid">
        <div className="card"><div className="tabs" role="tablist"><button role="tab" aria-selected={tab === 'exceptions'} className={tab === 'exceptions' ? 'on' : ''} onClick={() => setTab('exceptions')}>Exceptions to clear before approval {open.length > 0 && <span className="badge">{open.length}</span>}</button><button role="tab" aria-selected={tab === 'slips'} className={tab === 'slips' ? 'on' : ''} onClick={() => setTab('slips')}>Payslips ({run.slips.length})</button></div>
          {tab === 'exceptions' ? ((run.exceptions || []).length ? <div className="table-wrap"><table className="list"><thead><tr><th>Severity</th><th>Check</th><th>Who</th><th>Detail</th><th /></tr></thead><tbody>{run.exceptions.map(ex => <tr key={ex.id} style={ex.resolved ? { opacity: 0.55 } : null}><td><Chip tone={{ high: 'danger', medium: 'warning', low: 'info' }[ex.severity]}>{title(ex.severity)}</Chip></td><td className="b">{ex.check}</td><td>{ex.who}</td><td className="muted" style={{ whiteSpace: 'normal' }}>{ex.detail}{ex.resolved && <div>Resolved by {ex.by}: {ex.note}</div>}</td>
            <td><span className="row">{ex.employee && <Link className="btn sm" href={`/r/employee/${ex.employee}`}>Open</Link>}{!ex.resolved && s === 'review' && run.can.maker && <button className="btn sm" onClick={() => resolve(ex)}>Resolve</button>}{ex.resolved && <Chip tone="success">Resolved</Chip>}</span></td></tr>)}</tbody></table></div> : <Empty icon="rupee" title={s === 'draft' || s === 'locked' ? 'Compute the run to see exceptions' : 'No exceptions. The run is clean.'} />)
            : <div className="table-wrap"><table className="list"><thead><tr><th>Employee</th><th className="r">Days paid</th><th className="r">LWP</th><th className="r">Gross</th><th className="r">Deductions</th><th className="r">Net pay</th></tr></thead><tbody>{run.slips.map(p => <tr key={p.id} className="rec"><td><Link className="b" href={`/payslip/${p.id}`}>{p.name}</Link></td><td className="r num">{p.days_paid}</td><td className="r num">{p.lwp || ''}</td><td className="r num">{inr(p.gross)}</td><td className="r num">{inr(p.deductions)}</td><td className="r num b" style={p.net < 0 ? { color: 'var(--danger-text)' } : null}>{inr(p.net)}</td></tr>)}</tbody></table></div>}</div>
        <div className="stack">
          <Panel title="Controls"><div className="stack gap4">{[[run.controls.attendance, run.controls.attendance || 'Attendance not locked yet'], [at >= 1, <>Maker: <b>{run.controls.maker}</b> (Payroll)</>], [run.controls.checker, <>Checker: <b>{run.controls.checker || 'not yet approved'}</b> (cannot be the maker)</>], [at >= 4, `Bank file: ${run.controls.bank}`]].map(([ok, l], i) => <div key={i} className="row"><Icon name={ok ? 'check' : 'clock'} size={16} style={{ color: ok ? 'var(--success)' : '#c3cad5' }} /><span>{l}</span></div>)}</div></Panel>
          {run.block && <div className="card pad" style={{ borderLeft: '4px solid var(--danger)' }}><h3 style={{ fontSize: 15 }}>{run.block}</h3><p className="muted" style={{ marginBottom: 0 }}>"Send to checker" stays disabled until high-severity items are resolved, or overridden with a reason by HR or the Super Admin.</p></div>}
          {s === 'checker' && run.can.isMaker && <div className="banner warning"><div>You prepared this run, so a different user must approve it.</div></div>}
        </div></div>
      <Chatter model="payroll_run" id={run.id} stamp={stamp} />
    </div></div><style>{'@media (max-width: 1100px) { .pr-grid { grid-template-columns: minmax(0, 1fr) !important; } }'}</style></>;
}
function Payslip({ id }) {
  const { data: p, error } = useLoad(() => x('payslip', { id: Number(id) }), [id]);
  if (error) return <div className="content"><ErrorBanner error={error} /></div>; if (!p) return <div className="content"><Skeleton /></div>;
  const earn = p.lines.filter(l => l.kind === 'earning'), ded = p.lines.filter(l => l.kind === 'deduction');
  return <><div className="cpanel"><h1 className="crumbs"><Link href="/a/payroll/payslips">Payslips</Link><span className="muted">/</span>{p.employee_name}, {period(p.period)}</h1>{!p.published && <Chip tone="warning">Draft, not published</Chip>}<button className="btn right" onClick={() => window.print()}><Icon name="print" size={16} />Print or save as PDF</button></div>
    <div className="content"><div className="card payslip pad24">
      <div className="row" style={{ borderBottom: '3px solid var(--navy)', paddingBottom: 12, marginBottom: 16 }}><div className="grow"><h2 style={{ color: 'var(--navy)' }}>{p.entity}</h2><div className="muted">{p.entity_address}</div></div><div className="center"><b>Payslip</b><div>{period(p.period)}</div></div></div>
      <div className="fgrid" style={{ padding: 0, marginBottom: 16 }}>{[['Employee', p.employee_name], ['Employee ID', p.employee_code], ['Designation', p.job_title], ['Department', p.department], ['Location', p.location], ['PAN', p.pan], ['UAN', p.uan], ['Bank account', p.bank], ['Days paid', p.days_paid], ['LWP days', p.lwp], ['Tax regime', title(p.regime)]].map(([l, v]) => <div className="frow" key={l}><label>{l}</label><div className="ro num">{v || '-'}</div></div>)}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
        <table><thead><tr><th>Earnings</th><th className="r">Amount</th></tr></thead><tbody>{earn.map((l, i) => <tr key={i}><td>{l.name}</td><td className="r num">{inr(l.amount)}</td></tr>)}<tr><td className="b">Gross</td><td className="r num b">{inr(p.gross)}</td></tr></tbody></table>
        <table><thead><tr><th>Deductions</th><th className="r">Amount</th></tr></thead><tbody>{ded.map((l, i) => <tr key={i}><td>{l.name}</td><td className="r num">{inr(l.amount)}</td></tr>)}<tr><td className="b">Total deductions</td><td className="r num b">{inr(p.deductions)}</td></tr></tbody></table></div>
      <div className="row" style={{ marginTop: 20, padding: 16, background: 'var(--navy-50)', borderRadius: 8 }}><b className="grow">Net pay</b><b className="num" style={{ fontSize: 22, color: 'var(--navy)' }}>{inr(p.net, 2)}</b></div>
      <p className="muted" style={{ marginBottom: 0 }}>Employer contributions for the month: {inr(p.employer)}. This is a system-generated payslip.</p></div></div></>;
}
function Tax() { // FR-04.7: Form 130 from tax year 2026-27, Form 16 before
  const { me } = useApp(); const y = +today().slice(0, 4) - (+today().slice(5, 7) < 4 ? 1 : 0); const years = [0, 1, 2].map(i => `${y - i}-${String(y - i + 1).slice(2)}`); const [ty, setTy] = useState(years[0]); const [emp, setEmp] = useState(me.employee); const pay = has(me, 'pf', 'hh');
  const { data: c, error } = useLoad(() => (emp ? x('taxCertificate', { employee: emp, tax_year: ty }) : null), [ty, emp]);
  const statTotal = c ? (c.tds || 0) + (c.pf || 0) + (c.pt || 0) : 0;
  return <><Head title="Tax"><Select style={{ width: 130 }} aria-label="Tax year" value={ty} onChange={e => setTy(e.target.value)}>{years.map(z => <option key={z}>{z}</option>)}</Select>{pay && <div style={{ width: 240 }}><Input f={{ type: 'm2o', rel: 'employee' }} value={emp} onChange={setEmp} /></div>}<Link className="btn" href="/a/payroll/declarations">Declarations</Link><button className="btn right" onClick={() => window.print()}><Icon name="print" size={16} />Print</button></Head>
    <div className="content">{error ? <ErrorBanner error={error} /> : !c ? <div className="page"><div className="card"><Empty title="Choose an employee" /></div></div> : <div className="page stack gap16">
      <div className="kpis">
        {[['Gross salary', inr(c.gross), `${c.months} month${c.months === 1 ? '' : 's'} covered`],
          ['Tax deducted (TDS)', inr(c.tds), `${title(c.regime)} regime`],
          ['Provident Fund', inr(c.pf), 'Employee statutory PF'],
          ['Professional Tax', inr(c.pt), `Filed as ${c.statement}`]].map(([l, v, s]) => (
          <div key={l} className="card kpi">
            <small>{l}</small>
            <b className="num">{v}</b>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{s}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(280px, 1fr)', gap: 16, alignItems: 'start' }} className="tax-grid">
        <div className="card pad24">
          <div className="row" style={{ borderBottom: '2px solid var(--navy)', paddingBottom: 12, marginBottom: 14 }}>
            <div className="grow">
              <h2 style={{ fontSize: 20, color: 'var(--navy)' }}>{c.form}</h2>
              <div className="muted" style={{ fontSize: 13 }}>Annual salary TDS certificate · Quarterly statement {c.statement}</div>
            </div>
            <Chip tone="info">{c.term} {c.tax_year}</Chip>
          </div>
          <div className="fgrid" style={{ padding: 0 }}>
            {[['Employer', c.entity], ['Employee', c.employee], ['Employee ID', c.employee_code], ['PAN', c.pan], ['Tax regime', title(c.regime)], ['Months covered', c.months], ['Gross salary', inr(c.gross)], ['Tax deducted (TDS)', inr(c.tds)], ['Provident Fund', inr(c.pf)], ['Professional Tax', inr(c.pt)], ['Total deductions', inr(statTotal)], ['Net after statutory', inr(Math.max(0, (c.gross || 0) - statTotal))]].map(([l, v]) => (
              <div className="frow" key={l}><label>{l}</label><div className="ro num">{v ?? '-'}</div></div>
            ))}
          </div>
          {!c.months && <div className="banner info" style={{ marginTop: 16 }}><div>No published payslips fall in this year yet.</div></div>}
        </div>

        <div className="stack gap16 noprint">
          <Panel title="Deductions breakdown">
            <Bars money data={[{ label: 'TDS', value: c.tds || 0 }, { label: 'Provident Fund', value: c.pf || 0 }, { label: 'Professional Tax', value: c.pt || 0 }]} color="var(--navy)" />
          </Panel>
          <Panel title="Filing & actions" action={<Chip>{title(c.regime)} regime</Chip>}>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.55 }}>
              For {c.term.toLowerCase()} <b>{c.tax_year}</b>, annual certificates use <b>{c.form}</b> and quarterly statements use <b>{c.statement}</b>. Mapping is configured under Payroll → Statutory.
            </p>
            <div className="row wrap" style={{ gap: 8 }}>
              <Link className="btn sm primary" href="/a/payroll/declarations">Investment declarations</Link>
              <Link className="btn sm" href="/a/payroll/payslips">View payslips</Link>
            </div>
          </Panel>
        </div>
      </div>
    </div>}</div>
    <style>{'@media (max-width: 1024px) { .tax-grid { grid-template-columns: minmax(0, 1fr) !important; } }'}</style></>;
}
function FFDue() { const { data } = useLoad(() => x('ffDue'), []);
  return <><Head title="Full-and-final due" /><div className="content"><div className="card table-wrap">{!data ? <Skeleton /> : !data.length ? <Empty icon="rupee" title="No settlements are pending" /> : <table className="list cards"><thead><tr><th>Employee</th><th>Last working day</th><th>F&amp;F due</th><th>Stage</th><th /></tr></thead><tbody>{data.map(s => <tr key={s.id} className="rec"><td><Link className="b" href={`/r/separation/${s.id}`}>{s.name}</Link></td><td>{fdate(s.lwd)}</td><td>{fdate(s.ff_due)}</td><td><StateChip model="separation" state={s.state} /></td><td>{s.overdue && <Chip tone="danger">Overdue</Chip>}</td></tr>)}</tbody></table>}</div></div></>; }

// ============================== settings ==============================
function Settings({ arg }) { // FR-15.7: grouped by module, searchable, shows who changed each setting and when
  const { toast, me } = useApp(); const { data, reload } = useLoad(() => api('r/setting', { query: { order: 'key asc' } }), []); const [q, setQ] = useState(''); const [edit, setEdit] = useState(null);
  const inForce = {}; for (const s of data?.rows || []) if ((s.effective || '') <= today() && (s.effective || '') >= (inForce[s.key]?.effective || '')) inForce[s.key] = s;
  const rows = (data?.rows || []).filter(s => (s.effective > today() || inForce[s.key] === s) && !['integration', 'system'].includes(s.module) && (!arg || s.module === arg) && (!q || `${s.label} ${s.key} ${s.description}`.toLowerCase().includes(q.toLowerCase()))); const mods = [...new Set(rows.map(s => s.module))];
  const show = v => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'number' && v > 0 && v < 1 ? `${+(v * 100).toFixed(2)}%` : String(v));
  const canEdit = s => has(me, 'hh', 'sa') || (s.module === 'payroll' && has(me, 'pf'));
  const save = async () => { let value = edit.raw; try { if (typeof edit.value === 'object') value = JSON.parse(edit.raw); else if (typeof edit.value === 'number') { value = Number(edit.raw); if (Number.isNaN(value)) throw new Error(); } else if (typeof edit.value === 'boolean') value = edit.raw === true || edit.raw === 'true'; } catch { return toast('That value is not valid for this setting', { error: true }); }
    try { await x('saveSetting', { key: edit.key, value, effective: edit.eff || null }); toast(edit.eff > today() ? `Saved. Applies from ${fdate(edit.eff)}` : 'Setting saved'); setEdit(null); reload(); } catch (e) { toast(e.message, { error: true }); } };
  return <><Head title={arg ? `${title(arg)} settings` : 'Settings'}><div className="search" style={{ maxWidth: 420 }}><Icon name="search" size={16} /><input id="hrms-search" placeholder="Search settings…" aria-label="Search settings" value={q} onChange={e => setQ(e.target.value)} /></div></Head>
    <div className="content"><div className="page stack gap16">{!data ? <Skeleton /> : mods.map(mod => <div className="card" key={mod}><div className="pad"><h3 style={{ fontSize: 16 }}>{title(mod)}</h3></div>{rows.filter(s => s.module === mod).map(s => <div key={s.id} className="row" style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', alignItems: 'flex-start' }}>
      <div className="grow"><b>{s.label}</b>{s.effective > today() && <Chip tone="info" style={{ marginLeft: 8 }}>From {fdate(s.effective)}</Chip>}<div className="muted">{s.description}</div><div className="muted" style={{ fontSize: 12.5 }}>{s.updated_by ? `Changed by ${s.updated_by}, ${fdt(s.updated_at)}` : `Effective ${fdate(s.effective)}`}</div></div>
      <code className="num" style={{ maxWidth: 420, overflowWrap: 'anywhere', textAlign: 'right' }}>{show(s.value)}</code>{canEdit(s) && <button className="btn sm" onClick={() => setEdit({ ...s, raw: typeof s.value === 'object' ? JSON.stringify(s.value, null, 2) : s.value, eff: '' })}>Change</button>}</div>)}</div>)}
      {data && !rows.length && <Empty title="No settings match" />}</div></div>
    {edit && <Dialog title={edit.label} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" onClick={save}>Save setting</button></>}><div className="stack"><p className="muted" style={{ margin: 0 }}>{edit.description}</p>
      {typeof edit.value === 'boolean' ? <label className="row"><input type="checkbox" className="check" checked={edit.raw === true || edit.raw === 'true'} onChange={e => setEdit({ ...edit, raw: e.target.checked })} />Enabled</label> : typeof edit.value === 'object' ? <textarea className="input" style={{ minHeight: 220, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} aria-label="Value" value={edit.raw} onChange={e => setEdit({ ...edit, raw: e.target.value })} /> : <input className="input" aria-label="Value" value={edit.raw} onChange={e => setEdit({ ...edit, raw: e.target.value })} />}
      <div><label className="lbl" htmlFor="eff">Effective from (leave empty to apply now)</label><input id="eff" type="date" className="input" min={addDays(today(), 1)} value={edit.eff} onChange={e => setEdit({ ...edit, eff: e.target.value })} /><div className="muted" style={{ marginTop: 4 }}>A future date keeps the current value until then, so past payroll is never recalculated with new rules.</div></div></div></Dialog>}</>;
}
function Users() {
  const { toast, meta, me } = useApp(); const { data, reload } = useLoad(() => api('r/user', { query: { order: 'name asc' } }), []); const [u, setU] = useState(null);
  const save = async () => { try { await x('userSave', u); toast(u.id ? 'User updated' : 'User created'); setU(null); reload(); } catch (e) { toast(e.message, { error: true }); } };
  return <><Head title="Users and Roles"><button className="btn primary" id="hrms-new" onClick={() => setU({ roles: [], active: true })}>New user</button></Head>
    <div className="content"><div className="card table-wrap">{!data ? <Skeleton /> : <table className="list cards"><thead><tr><th>Name</th><th>Sign-in email</th><th>Roles</th><th>Employee</th><th>Status</th></tr></thead><tbody>{data.rows.map(r => <tr key={r.id} className="rec" onClick={() => setU({ id: r.id, name: r.name, login: r.login, roles: r.roles || [], employee: r.employee, location: r.location, active: r.active !== false, _emp: r._n.employee })}><td className="b">{r.name}</td><td>{r.login}</td><td><span className="row wrap gap4">{(r.roles || []).map(z => <Chip key={z} tone={z === 'su' ? 'danger' : 'info'}>{meta.roles[z]}</Chip>)}{r.employee && <Chip>Employee</Chip>}</span></td><td>{r._n.employee}</td><td><Chip tone={r.active === false ? 'danger' : 'success'}>{r.active === false ? 'Disabled' : 'Active'}</Chip></td></tr>)}</tbody></table>}</div>
      <p className="muted">Access follows least privilege. HR, Payroll, Finance and admin roles should also have multi-factor authentication turned on in Supabase Auth.</p></div>
    {u && <Dialog title={u.id ? `Edit ${u.name}` : 'New user'} onClose={() => setU(null)} footer={<><button className="btn" onClick={() => setU(null)}>Cancel</button><button className="btn primary" onClick={save}>{u.id ? 'Save user' : 'Create user'}</button></>}><div className="stack">
      <div><label className="lbl">Name</label><input className="input" value={u.name || ''} onChange={e => setU({ ...u, name: e.target.value })} /></div>
      <div><label className="lbl">Sign-in email</label><input className="input" type="email" disabled={!!u.id} value={u.login || ''} onChange={e => setU({ ...u, login: e.target.value })} /></div>
      <div><label className="lbl">{u.id ? 'New password (leave empty to keep)' : 'Password (8 or more characters)'}</label><input className="input" type="password" autoComplete="new-password" value={u.password || ''} onChange={e => setU({ ...u, password: e.target.value })} /></div>
      <div><label className="lbl">Linked employee</label><Input f={{ type: 'm2o', rel: 'employee' }} value={u.employee} name={u._emp} onChange={v => setU({ ...u, employee: v })} /></div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="lbl">Roles</legend>{Object.entries(meta.roles).filter(([k]) => !['em'].includes(k) && (k !== 'su' || me.roles.includes('su'))).map(([k, l]) => <label key={k} className="row" style={{ padding: '4px 0' }}><input type="checkbox" className="check" checked={u.roles.includes(k)} onChange={e => setU({ ...u, roles: e.target.checked ? [...u.roles, k] : u.roles.filter(z => z !== k) })} />{l}</label>)}</fieldset>
      {u.id && <label className="row"><input type="checkbox" className="check" checked={u.active} onChange={e => setU({ ...u, active: e.target.checked })} />Account active</label>}</div></Dialog>}</>;
}
function Integrations() { const { data } = useLoad(() => api('r/setting', { query: { domain: [['module', '=', 'integration']] } }), []); const { data: out } = useLoad(() => api('r/outbox', { query: { limit: 15 } }).catch(() => null), []);
  return <><Head title="Integrations" /><div className="content"><div className="page stack gap16"><div className="kgrid">{(data?.rows || []).map(s => <div key={s.id} className="card pad stack gap4"><div className="row"><b className="grow">{s.label}</b><Chip tone={String(s.value).startsWith('Connected') ? 'success' : String(s.value).startsWith('File') ? 'info' : ''}>{String(s.value).split(' (')[0]}</Chip></div><span className="muted">{s.description}</span>{String(s.value).includes('(') && <span className="muted">{String(s.value).split('(')[1].replace(')', '')}</span>}</div>)}</div>
    <Panel title="Device push API"><p style={{ marginTop: 0 }}>Fingerprint devices or their sync agent post punch events here. Only the device user ID and time are sent; fingerprint templates never leave the device.</p><pre className="card pad" style={{ overflow: 'auto', margin: 0, fontSize: 13 }}>{`POST /api/device/push\nx-device-key: <key from Attendance, Devices>\n{ "events": [ { "user_id": "110", "at": "2026-11-16T09:12:00", "point": "in" } ] }`}</pre></Panel>
    {out?.rows?.length > 0 && <Panel title="Outbound messages waiting for a provider"><table className="list"><tbody>{out.rows.map(o => <tr key={o.id}><td><Chip>{title(o.channel)}</Chip></td><td>{o.to}</td><td style={{ whiteSpace: 'normal' }}>{o.title}</td><td className="muted">{o.status}</td></tr>)}</tbody></table></Panel>}</div></div></>; }
const IMPORTABLE = ['employee', 'department', 'leave_alloc', 'holiday', 'asset', 'candidate', 'adjustment', 'loan', 'punch', 'location'];
function Import() { // FR-26.5 / FR-28: template, validation preview, test run, error file, rollback
  const nav = useNav(); const { toast, meta, ask } = useApp(); const [model, setModel] = useState(nav.q.get('model') && IMPORTABLE.includes(nav.q.get('model')) ? nav.q.get('model') : 'employee'); const [rows, setRows] = useState(null); const [pre, setPre] = useState(null); const [done, setDone] = useState(null); const batches = useLoad(() => api('r/import_batch', { query: { limit: 10 } }), [done]); const recon = useLoad(() => x('reconcile').catch(() => null), [done]);
  const m = meta.models[model]; const cols = Object.values(m.fields).filter(f => !['json', 'file'].includes(f.type) && !f.readonly && f.group !== 'secret' && f.group !== 'hrset');
  const load = async e => { const f = e.target.files[0]; if (!f) return; const r = parseCsv(await f.text()); setRows(r); setDone(null); try { setPre(await x('importPreview', { model, rows: r })); } catch (ex) { toast(ex.message, { error: true }); setPre(null); } e.target.value = ''; };
  const commit = async dry => { try { const r = await x('importCommit', { model, rows, dry }); setDone(r); setPre(null); setRows(null); toast(`${r.imported} rows imported`); } catch (e) { toast(e.message, { error: e.status !== 422 }); } };
  const errFile = errs => downloadCsv(`${model}-errors.csv`, ['Row', 'Problem', ...Object.keys(errs[0].raw)], errs.map(e => [e.row, e.messages.join('; '), ...Object.values(e.raw)]));
  return <><Head title="Import" /><div className="content"><div className="page stack gap16">
    <div className="card pad24 stack"><div className="steps">{['Download template', 'Upload file', 'Check the preview', 'Import'].map((s, i) => <span key={s} className="row" style={{ flex: i < 3 ? 1 : 'none' }}><span className={`st ${(done ? 3 : pre ? 2 : 0) >= i ? 'on' : ''}`}><span className="n">{i + 1}</span>{s}</span>{i < 3 && <span className="ln" />}</span>)}</div>
      <div className="row wrap"><span className="row">Record type<Select style={{ width: 220 }} aria-label="Record type" value={model} onChange={e => { setModel(e.target.value); setPre(null); setRows(null); }}>{IMPORTABLE.map(k => <option key={k} value={k}>{meta.models[k].label}</option>)}</Select></span>
        <button className="btn" onClick={() => downloadCsv(`${model}-template.csv`, cols.map(c => c.label), [])}><Icon name="download" size={16} />Download template</button><label className="btn primary"><Icon name="upload" size={16} />Upload CSV<input type="file" accept=".csv,text/csv" className="sr" onChange={load} /></label></div>
      <p className="muted" style={{ margin: 0 }}>Dates as YYYY-MM-DD or DD/MM/YYYY. Linked records (department, manager, location) are matched by name or employee ID. Nothing is saved until you choose Import.</p></div>
    {pre && <div className="card"><div className="pad row wrap"><div className="grow"><b>{pre.valid} of {pre.total} rows are ready</b>{pre.errors.length > 0 && <span style={{ color: 'var(--danger-text)' }}>, {pre.errors.length} rejected</span>}</div>{pre.errors.length > 0 && <button className="btn sm" onClick={() => errFile(pre.errors)}>Download error file</button>}<button className="btn" disabled={!pre.valid} onClick={() => commit(true)}>Test run</button><button className="btn primary" disabled={!pre.valid} onClick={() => commit(false)}>Import {pre.valid} rows</button></div>
      {pre.errors.length > 0 && <div className="table-wrap"><table className="list"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{pre.errors.slice(0, 50).map(e => <tr key={e.row}><td className="num">{e.row}</td><td style={{ whiteSpace: 'normal', color: 'var(--danger-text)' }}>{e.messages.join('; ')}</td></tr>)}</tbody></table></div>}</div>}
    {done && <div className="banner success"><div className="grow"><b>{done.imported} rows imported</b> as batch {done.batch}.{done.errors.length > 0 && ` ${done.errors.length} rows were rejected.`}</div>{done.errors.length > 0 && <button className="btn sm" onClick={() => errFile(done.errors)}>Error file</button>}</div>}
    <Panel title="Recent imports">{(batches.data?.rows || []).filter(b => b.model !== 'year_end').map(b => <div key={b.id} className="row" style={{ padding: '6px 0' }}><span className="grow"><b>{meta.models[b.model]?.label || b.model}</b>, {b.count} records, {fdt(b.at)} by {b._n.by}</span>{b.rolled_back ? <Chip>Rolled back</Chip> : <button className="btn sm danger" onClick={async () => (await ask({ title: `Roll back ${b.count} imported records?`, text: 'The records created by this import are removed. This is only possible within the rollback window.', danger: true, ok: 'Roll back' })) && x('importRollback', { batch: b.id }).then(() => { toast('Import rolled back'); setDone({ imported: 0, errors: [], batch: b.id }); setDone(null); batches.reload(); }).catch(e => toast(e.message, { error: true }))}>Roll back</button>}</div>)}{!batches.data?.rows?.length && <span className="muted">No imports yet.</span>}</Panel>
    {recon.data && <Panel title="Migration reconciliation (sign-off by HR and Payroll)"><table className="list"><thead><tr><th>Entity</th><th className="r">Employees</th><th className="r">Total annual CTC</th><th className="r">With bank</th><th className="r">With PAN</th><th>By location</th></tr></thead><tbody>{recon.data.map(r => <tr key={r.entity}><td className="b">{r.entity}</td><td className="r num">{r.employees}</td><td className="r num">{inr(r.total_ctc)}</td><td className="r num">{r.with_bank}</td><td className="r num">{r.with_pan}</td><td>{r.by_location.map(l => `${l.label} ${l.value}`).join(', ')}</td></tr>)}</tbody></table></Panel>}
  </div></div></>;
}
function Audit() { const [f, setF] = useState({}); const { data, error } = useLoad(() => x('audit', { limit: 300, ...f }), [JSON.stringify(f)]);
  return <><Head title="Audit Log"><Select style={{ width: 200 }} aria-label="Action" value={f.action || ''} onChange={e => setF({ action: e.target.value || undefined })}><option value="">All actions</option>{['create', 'update', 'state', 'approve', 'refuse', 'override', 'reveal', 'export', 'export_bank_file', 'offer_link', 'download', 'import', 'setting', 'archive', 'retention_purge'].map(a => <option key={a} value={a}>{title(a)}</option>)}</Select><span className="muted">Append-only. Entries cannot be edited or deleted.</span></Head>
    <div className="content"><div className="card table-wrap">{error ? <ErrorBanner error={error} /> : !data ? <Skeleton /> : <table className="list"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>{data.map(a => <tr key={a.id}><td className="num nowrap">{fdt(a.at)}</td><td>{a.uname}</td><td><Chip tone={['override', 'reveal', 'retention_purge'].includes(a.action) ? 'danger' : a.action.startsWith('export') ? 'warning' : ''}>{title(a.action)}</Chip></td><td>{a.model && a.record ? <Link href={`/r/${a.model}/${a.record}`}>{title(a.model)} #{a.record}</Link> : title(a.model || '')}</td><td className="muted" style={{ whiteSpace: 'normal' }}>{a.detail}</td></tr>)}</tbody></table>}</div></div></>; }
function Overrides() { const { data } = useLoad(() => x('overrides'), []);
  return <><Head title="Overrides" /><div className="content"><div className="card table-wrap">{!data ? <Skeleton /> : !data.length ? <Empty icon="check" title="No rules have been overridden">Every override needs a reason and is listed here for the weekly review.</Empty> : <table className="list"><thead><tr><th>When</th><th>What</th><th>Reason</th></tr></thead><tbody>{data.map((o, i) => <tr key={i}><td className="nowrap">{fdt(o.at)}</td><td><Link href={o.link}>{o.what}</Link></td><td style={{ whiteSpace: 'normal' }}>{o.reason}</td></tr>)}</tbody></table>}</div></div></>; }

// ============================== people ==============================
function Departments() { const { data } = useLoad(() => x('departments'), []);
  const n = (v, label, href, t) => <Link href={href} className="center" style={{ flex: 1, color: 'var(--text)' }}><b className="num" style={{ fontSize: 20, color: t && v ? `var(--${t})` : 'var(--navy)' }}>{v}</b><div className="muted" style={{ fontSize: 12.5 }}>{label}</div></Link>;
  return <><Head title="Departments" /><div className="content">{!data ? <Skeleton /> : <div className="kgrid">{data.map(d => <div key={d.id} className="card pad stack"><div><h3 style={{ fontSize: 17 }}><Link href={`/r/department/${d.id}`}>{d.name}</Link></h3><span className="muted">{d.manager ? `Managed by ${d.manager}` : 'No manager set'}</span></div>
    <div className="row">{n(d.headcount, 'Employees', `/a/employees/employees?d=${d.id}`)}{n(d.open, 'Open positions', '/a/recruitment/jobs')}{n(d.absent, 'Absent today', `/a/attendance/day?dep=${d.id}&loc=`, 'warning-text')}{n(d.pending, 'Pending approvals', '/a/approvals/inbox', 'danger')}</div></div>)}</div>}</div></>; }
function OrgChart() { // FR-24.4: expandable tree; click-and-drag pan, zoom, and HR drag-to-reassign
  const nav = useNav(); const { me, toast, ask } = useApp(); const { data, reload } = useLoad(() => x('orgChart'), []);
  const [closed, setClosed] = useState({}); const [over, setOver] = useState(null);
  const [zoom, setZoom] = useState(1); const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false); const [reassign, setReassign] = useState(false);
  const fitted = useRef(false); const vpRef = useRef(); const stageRef = useRef();
  const zoomRef = useRef(1); const panRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef(null); const suppressClick = useRef(false);
  const hr = has(me, 'ho', 'hh'); const focus = Number(nav.q.get('focus')) || null;

  const clamp = z => Math.round(Math.min(1.6, Math.max(0.3, z)) * 100) / 100;
  const setView = (nextZ, nextP) => { zoomRef.current = nextZ; panRef.current = nextP; setZoom(nextZ); setPan(nextP); };
  const zoomAround = (nextZ, cx, cy) => {
    const vp = vpRef.current; const z = clamp(nextZ); const oldZ = zoomRef.current; const oldP = panRef.current;
    if (!vp) return setView(z, oldP);
    const px = cx ?? vp.clientWidth / 2, py = cy ?? vp.clientHeight / 2;
    const ratio = z / oldZ;
    setView(z, { x: Math.round(px - (px - oldP.x) * ratio), y: Math.round(py - (py - oldP.y) * ratio) });
  };
  const fit = () => {
    const vp = vpRef.current, st = stageRef.current;
    if (!vp || !st) return;
    const w = st.offsetWidth, h = st.offsetHeight, vw = vp.clientWidth, vh = vp.clientHeight;
    if (!w || !h) return;
    const z = clamp(Math.min(1, (vw - 24) / w, (vh - 24) / h));
    setView(z, { x: Math.round((vw - w * z) / 2), y: Math.max(10, Math.round((vh - h * z) / 2)) });
  };
  useEffect(() => {
    if (data && !fitted.current) { fitted.current = true; requestAnimationFrame(() => (focus ? focusNode(focus) : fit())); }
  }, [data]); // eslint-disable-line
  useEffect(() => {
    const vp = vpRef.current; if (!vp) return;
    const onWheel = e => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      zoomAround(zoomRef.current * factor, e.clientX - r.left, e.clientY - r.top);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [!!data]); // eslint-disable-line

  if (!data) return <><Head title="Org Chart" /><Skeleton /></>;

  const rawKids = id => data.filter(e => (e.manager || null) === id);
  const kids = id => rawKids(id).sort((a, b) => {
    const ah = rawKids(a.id).length > 0 ? 0 : 1, bh = rawKids(b.id).length > 0 ? 0 : 1;
    if (ah !== bh) return ah - bh;
    const depCmp = (a.department || '').localeCompare(b.department || '');
    return depCmp || a.name.localeCompare(b.name);
  });
  const size = id => rawKids(id).reduce((s, k) => s + 1 + size(k.id), 0);
  const managerIds = data.filter(e => e.manager && rawKids(e.id).length > 0).map(e => e.id);
  const anyClosed = managerIds.some(id => closed[id]);

  const toggleAll = () => {
    const next = {};
    if (!anyClosed) for (const id of managerIds) next[id] = true;
    setClosed(next);
    requestAnimationFrame(fit);
  };
  const focusNode = empId => {
    const next = { ...closed };
    let cur = data.find(e => e.id === empId)?.manager;
    while (cur) { delete next[cur]; cur = data.find(e => e.id === cur)?.manager; }
    setClosed(next);
    requestAnimationFrame(() => {
      const vp = vpRef.current, el = stageRef.current?.querySelector(`[data-emp-id="${empId}"]`);
      if (!vp || !el) return;
      const vr = vp.getBoundingClientRect(), er = el.getBoundingClientRect();
      const ecx = er.left - vr.left + er.width / 2, ecy = er.top - vr.top + er.height / 2;
      const wx = (ecx - panRef.current.x) / zoomRef.current, wy = (ecy - panRef.current.y) / zoomRef.current;
      const z = Math.max(0.95, zoomRef.current);
      setView(z, { x: Math.round(vr.width / 2 - wx * z), y: Math.round(vr.height / 2 - wy * z) });
    });
  };

  const drop = async (who, mgr) => {
    setOver(null);
    const e = data.find(z => z.id === who), m = data.find(z => z.id === mgr);
    let up = m; while (up) { if (up.id === who) return toast('A person cannot report to someone in their own team', { error: true }); up = data.find(z => z.id === up.manager); }
    if (!e || e.manager === mgr || who === mgr) return;
    const r = await ask({ title: `Move ${e.name} under ${m.name}?`, text: 'The Super Admin approves the change. It is applied on the effective date and written to the record history.', fields: [{ name: 'effective', label: 'Effective date', type: 'date', required: true }], values: { effective: today() }, reason: true, ok: 'Send for approval' });
    if (!r) return;
    x('transfer', { employee: who, values: { manager: mgr }, effective: r.effective, reason: r.reason }).then(() => { toast('Sent for approval'); reload(); }).catch(er => toast(er.message, { error: true }));
  };

  const onPtrDown = e => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.target.closest('button, input, [data-nodrag]')) return;
    if (hr && reassign && e.target.closest('.onode')) return;
    dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: panRef.current.x, oy: panRef.current.y, moved: false };
  };
  const onPtrMove = e => {
    const d = dragRef.current; if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      d.moved = true; setPanning(true);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    }
    const next = { x: Math.round(d.ox + dx), y: Math.round(d.oy + dy) };
    panRef.current = next; setPan(next);
  };
  const onPtrUp = e => {
    const d = dragRef.current; if (!d || d.id !== e.pointerId) return;
    if (d.moved) {
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 60);
      try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    }
    dragRef.current = null; setPanning(false);
  };

  const node = e => {
    const ks = kids(e.id);
    const startDrag = ev => {
      ev.stopPropagation();
      ev.dataTransfer.setData('text/plain', String(e.id));
      ev.dataTransfer.effectAllowed = 'move';
      const card = ev.currentTarget.closest('.onode');
      if (card && ev.dataTransfer.setDragImage) ev.dataTransfer.setDragImage(card, Math.round(card.offsetWidth / 2), 28);
    };
    return <li key={e.id}>
      <div
        data-emp-id={e.id}
        className={`card onode ${e.id === (focus || me.employee) ? 'me' : ''} ${over === e.id ? 'over' : ''}`}
        draggable={hr && reassign}
        onDragStart={hr && reassign ? startDrag : undefined}
        onDragOver={hr ? ev => { ev.preventDefault(); if (over !== e.id) setOver(e.id); } : undefined}
        onDragLeave={hr ? ev => { if (!ev.currentTarget.contains(ev.relatedTarget)) setOver(null); } : undefined}
        onDrop={hr ? ev => { ev.preventDefault(); const id = Number(ev.dataTransfer.getData('text/plain')); if (id) drop(id, e.id); else setOver(null); } : undefined}
      >
        {hr && <span className="onode-grip" data-nodrag="true" draggable onPointerDown={ev => ev.stopPropagation()} onDragStart={startDrag} title="Drag onto a new manager to reassign"><Icon name="grip" size={14} /></span>}
        <Link href={`/r/employee/${e.id}`} draggable={false} className="onode-link">
          <span style={{ position: 'relative', display: 'inline-block' }}>
            <Avatar name={e.name} size={42} />
            <span className={`dot ${e.presence}`} style={{ position: 'absolute', right: -2, top: -2 }} />
          </span>
          <div className="b ellipsis" style={{ marginTop: 6 }}>{e.name}</div>
          <div className="muted ellipsis" style={{ fontSize: 12 }}>{e.job_title}</div>
          {e.department && <div><span className="onode-dept">{e.department}</span></div>}
        </Link>
        {ks.length > 0 && <button type="button" className="btn ghost sm" style={{ marginTop: 4 }} aria-expanded={!closed[e.id]} onClick={() => setClosed({ ...closed, [e.id]: !closed[e.id] })}>{size(e.id)} in team <Icon name={closed[e.id] ? 'chev' : 'down'} size={13} /></button>}
      </div>
      {ks.length > 0 && !closed[e.id] && <ul className="org-branch">{ks.map(node)}</ul>}
    </li>;
  };

  const hasMe = !!(me.employee && data.some(e => e.id === me.employee));
  return <><Head title="Org Chart">
    <div className="row right wrap" style={{ gap: 8 }}>
      {managerIds.length > 0 && <button type="button" className="btn sm" onClick={toggleAll}>{anyClosed ? 'Expand all' : 'Collapse teams'}</button>}
      {hasMe && <button type="button" className="btn sm" onClick={() => focusNode(me.employee)}>Find me</button>}
      {hr && <div className="switcher" role="group" aria-label="Interaction mode" style={{ width: 'auto' }}>
        <button type="button" className={!reassign ? 'on' : ''} style={{ width: 'auto', padding: '0 10px', fontSize: 12.5, fontWeight: 600, borderRadius: 999 }} onClick={() => setReassign(false)}>Pan</button>
        <button type="button" className={reassign ? 'on' : ''} style={{ width: 'auto', padding: '0 10px', fontSize: 12.5, fontWeight: 600, borderRadius: 999 }} onClick={() => setReassign(true)}>Reassign</button>
      </div>}
      <div className="row" role="group" aria-label="Zoom controls" style={{ gap: 4 }}>
        <button type="button" className="btn sm icon" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.3} onClick={() => zoomAround(zoom - 0.15)}><Icon name="minus" size={14} /></button>
        <button type="button" className="btn sm num" title="Reset to 100%" onClick={() => zoomAround(1)}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="btn sm icon" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 1.6} onClick={() => zoomAround(zoom + 0.15)}><Icon name="plus" size={14} /></button>
        <button type="button" className="btn sm" title="Fit chart to screen" onClick={fit}><Icon name="fit" size={14} />Fit</button>
      </div>
    </div>
  </Head>
  <div className="content" style={{ paddingBottom: 14 }}>
    <div
      className={`org-viewport ${panning ? 'panning' : ''} ${hr && reassign ? 'reassign' : ''}`}
      ref={vpRef}
      onPointerDown={onPtrDown}
      onPointerMove={onPtrMove}
      onPointerUp={onPtrUp}
      onPointerCancel={onPtrUp}
      onClickCapture={e => { if (suppressClick.current) { e.preventDefault(); e.stopPropagation(); suppressClick.current = false; } }}
    >
      <div className="org-stage" ref={stageRef} style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}>
        <div className="org"><ul className="org-branch org-root">{kids(null).map(node)}</ul></div>
      </div>
      <div className="org-hud">
        {hr ? (reassign ? 'Drag any person card onto a manager to reassign · Drag empty space to pan' : 'Click and drag anywhere to pan · Scroll to zoom · Drag ⋮⋮ handle to reassign') : 'Click and drag anywhere to pan · Scroll to zoom'}
      </div>
    </div>
  </div></>;
}
function Visitors() { // FR-16: expected, inside, overdue
  const { toast, me } = useApp(); const { data, reload } = useLoad(() => x('visitorsToday'), []); const [n, setN] = useState(null); const desk = has(me, 'rs', 'sa');
  const act = (v, a) => api(`r/visit/${v.id}/do/${a}`, { method: 'POST', body: {} }).then(r => { toast(a === 'check_out' ? `${v.name} checked out` : a === 'deny' ? 'Entry denied' : `${v.name} checked in. Pass ${r.pass_code}`); reload(); }).catch(e => toast(e.message, { error: true }));
  const add = async () => { try { await api('r/visit', { method: 'POST', body: { ...n, date: n.date || today() } }); toast(n.walk_in ? 'Walk-in registered. The host has been asked to approve.' : 'Visitor pre-registered'); setN(null); reload(); } catch (e) { toast(e.message, { error: true }); } };
  const col = (label, states, t) => { const rs = (data?.rows || []).filter(v => states.includes(v.state)); return <section className="kcol" style={{ flex: '1 1 260px' }} aria-label={label}><header><b>{label}</b><span className="num">{rs.length}</span></header><div className="kbar"><i style={{ width: '100%', background: `var(--${t})` }} /></div>
    {rs.map(v => <div key={v.id} className="kcard" style={{ cursor: 'default' }}><Link href={`/r/visit/${v.id}`}><h4>{v.name}</h4></Link><div className="sub">{v.organisation ? `${v.organisation}, ` : ''}{v.purpose}</div><div className="sub">Host: {v.host_name}{v.expected_in ? `, ${v.expected_in}${v.expected_out ? ' to ' + v.expected_out : ''}` : ''}</div>
      <div className="row wrap">{v.pass_code && <Chip tone="navy">Pass {v.pass_code}</Chip>}{v.state === 'expected' && v.can_desk && <button className="btn sm primary" onClick={() => act(v, 'check_in')}>Check in</button>}{v.state === 'awaiting_host' && (v.mine || has(me, 'sa')) && <><button className="btn sm success" onClick={() => act(v, 'approve')}>Approve entry</button><button className="btn sm danger" onClick={() => act(v, 'deny')}>Deny</button></>}{v.state === 'awaiting_host' && !v.mine && <Chip tone="warning">Waiting for host</Chip>}{['checked_in', 'overdue'].includes(v.state) && v.can_desk && <button className="btn sm" onClick={() => act(v, 'check_out')}>Check out</button>}</div></div>)}{!rs.length && <p className="muted">None</p>}</section>; };
  return <><Head title="Visitors today"><button className="btn primary" id="hrms-new" onClick={() => setN({ host: desk ? null : me.employee })}>Pre-register visitor</button>{desk && <button className="btn" onClick={() => setN({ walk_in: true, date: today() })}>Register walk-in</button>}</Head>
    <div className="content">{!data ? <Skeleton /> : <div className="stack gap16">{data.contractors.map(c => <div key={c.id} className={`banner ${c.expired ? 'danger' : 'warning'}`}><div className="grow">Contractor access for <b>{c.name}</b> {c.expired ? 'expired' : 'expires'} on {fdate(c.valid_to)}.</div><Link href={`/r/contractor/${c.id}`}>Open</Link></div>)}
      <div className="row wrap" style={{ alignItems: 'flex-start', gap: 16 }}>{col('Expected', ['expected', 'awaiting_host'], 'info')}{col('Inside', ['checked_in'], 'success')}{col('Overdue', ['overdue'], 'danger')}{col('Left', ['checked_out', 'no_show', 'denied'], 'border')}</div></div>}</div>
    {n && <Dialog side title={n.walk_in ? 'Register walk-in' : 'Pre-register a visitor'} onClose={() => setN(null)} footer={<><button className="btn" onClick={() => setN(null)}>Cancel</button><button className="btn primary" disabled={!n.name || !n.host || !n.consent} onClick={add}>{n.walk_in ? 'Register and ask host' : 'Pre-register'}</button></>}><div className="stack">
      {[['name', 'Visitor name'], ['organisation', 'Organisation'], ['phone', 'Phone'], ['purpose', 'Purpose']].map(([k, l]) => <div key={k}><label className="lbl">{l}</label><input className="input" value={n[k] || ''} onChange={e => setN({ ...n, [k]: e.target.value })} /></div>)}
      <div><label className="lbl">Host</label><Input f={{ type: 'm2o', rel: 'employee' }} value={n.host} onChange={v => setN({ ...n, host: v })} /></div>
      {!n.walk_in && <div><label className="lbl">Date</label><input type="date" className="input" min={today()} value={n.date || today()} onChange={e => setN({ ...n, date: e.target.value })} /></div>}
      <div className="row"><div className="grow"><label className="lbl">Expected in</label><input type="time" className="input" value={n.expected_in || ''} onChange={e => setN({ ...n, expected_in: e.target.value })} /></div><div className="grow"><label className="lbl">Expected out</label><input type="time" className="input" value={n.expected_out || ''} onChange={e => setN({ ...n, expected_out: e.target.value })} /></div></div>
      {n.walk_in && <div><label className="lbl">ID shown</label><input className="input" value={n.id_doc || ''} onChange={e => setN({ ...n, id_doc: e.target.value })} /></div>}
      <label className="check-row"><input type="checkbox" className="check" checked={!!n.consent} onChange={e => setN({ ...n, consent: e.target.checked })} /><span>The visitor has been shown the visitor privacy notice. Visitor records are kept separately from employee attendance.</span></label></div></Dialog>}</>;
}
function Wall() { const { toast } = useApp(); const { data, reload } = useLoad(() => x('wall'), []); const [n, setN] = useState(null);
  const send = () => api('r/nomination', { method: 'POST', body: n }).then(() => { toast(n.category === 'peer_appreciation' ? 'Appreciation posted' : 'Nomination sent for approval'); setN(null); reload(); }).catch(e => toast(e.message, { error: true }));
  return <><Head title="Recognition wall"><button className="btn primary" id="hrms-new" onClick={() => setN({ category: 'peer_appreciation' })}>Appreciate a colleague</button></Head>
    <div className="content">{!data ? <Skeleton /> : !data.length ? <Empty title="No recognitions yet">Be the first to appreciate a colleague.</Empty> : <div className="kgrid">{data.map(w => <div key={w.id} className="card pad stack gap4"><div className="row"><Avatar name={w.name} size={44} /><div className="grow"><Link className="b" href={`/r/employee/${w.nominee}`}>{w.name}</Link><div className="muted">{w.location}</div></div><Icon name="award" size={26} style={{ color: 'var(--warning)' }} /></div><Chip tone="warning">{title(w.category)}</Chip><p style={{ margin: '4px 0' }}>{w.reason}</p><span className="muted">From {w.by}, {period(w.period)}{w.points ? `, ${w.points} points` : ''}</span></div>)}</div>}</div>
    {n && <Dialog title="Recognise a colleague" onClose={() => setN(null)} footer={<><button className="btn" onClick={() => setN(null)}>Cancel</button><button className="btn primary" disabled={!n.nominee || !n.reason} onClick={send}>Send</button></>}><div className="stack"><div><label className="lbl">Who</label><Input f={{ type: 'm2o', rel: 'employee' }} value={n.nominee} onChange={v => setN({ ...n, nominee: v })} /></div><div><label className="lbl">Award</label><Input f={{ type: 'sel', options: ['peer_appreciation', 'employee_of_the_month', 'employee_of_the_quarter', 'customer_champion', 'innovation'] }} value={n.category} onChange={v => setN({ ...n, category: v })} /></div><div><label className="lbl">What did they do?</label><textarea className="input" value={n.reason || ''} onChange={e => setN({ ...n, reason: e.target.value })} /></div><p className="muted" style={{ margin: 0 }}>Peer appreciation is posted straight away. Awards go to HR for approval. Recognition never changes pay.</p></div></Dialog>}</>; }
function NineBox() { const { data } = useLoad(() => x('nineBox'), []); const lv = ['high', 'medium', 'low'];
  return <><Head title="9-box calibration" /><div className="content">{!data ? <Skeleton /> : !data.length ? <Empty title="No calibrated appraisals yet">The grid fills in once managers submit ratings and potential.</Empty> : <div className="ninebox" style={{ maxWidth: 1100 }}><div />{['Low', 'Medium', 'High'].map(p => <div key={p} className="center b muted">{p} performance</div>)}
    {lv.map(pot => [<div key={pot} className="b muted" style={{ alignSelf: 'center' }}>{title(pot)} potential</div>, ...['low', 'medium', 'high'].map(perf => <div key={pot + perf} className="card cell" style={{ background: pot === 'high' && perf === 'high' ? 'var(--success-bg)' : pot === 'low' && perf === 'low' ? 'var(--danger-bg)' : undefined }}>{data.filter(d => d.potential === pot && d.performance === perf).map(d => <Link key={d.id} href={`/r/appraisal/${d.id}`} className="row" style={{ padding: '3px 0' }}><Avatar name={d.name} size={24} />{d.name} <span className="muted num">{d.rating}</span></Link>)}</div>)])}</div>}</div></>; }
function Skills() { const [q, setQ] = useState({ skill: '' }); const { data } = useLoad(() => (q.skill.length > 1 ? x('skillSearch', q) : []), [JSON.stringify(q)]); const { data: locs } = useLoad(() => api('r/location'), []);
  return <><Head title="Find people by skill"><div className="search" style={{ maxWidth: 320 }}><Icon name="search" size={16} /><input id="hrms-search" placeholder="Skill, for example Python" aria-label="Skill" value={q.skill} onChange={e => setQ({ ...q, skill: e.target.value })} /></div><Select style={{ width: 160 }} aria-label="Level" value={q.level || ''} onChange={e => setQ({ ...q, level: e.target.value || undefined })}><option value="">Any level</option>{['Beginner', 'Intermediate', 'Advanced', 'Expert', 'Fluent', 'Native'].map(l => <option key={l}>{l}</option>)}</Select><Select style={{ width: 170 }} aria-label="Location" value={q.location || ''} onChange={e => setQ({ ...q, location: e.target.value || undefined })}><option value="">Any location</option>{(locs?.rows || []).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Head>
    <div className="content">{q.skill.length < 2 ? <Empty title="Search the skills of everyone in the company">Try "Python", then narrow by level and location.</Empty> : !data ? <Skeleton /> : !data.length ? <Empty title="Nobody has that skill recorded" /> : <div className="kgrid">{data.map(e => <Link key={e.id} href={`/r/employee/${e.id}`} className="kcard"><Avatar name={e.name} size={52} /><div><h4>{e.name}</h4><div className="sub">{e.job_title}, {e.location}</div><div className="row wrap gap4" style={{ marginTop: 6 }}>{e.skills.map(s => <Chip key={s.skill} tone="info">{s.skill}: {s.level}</Chip>)}</div></div></Link>)}</div>}</div></>; }
function ExitTrends() { const { data, error } = useLoad(() => x('exitTrends'), []);
  return <><Head title="Exit trends"><Link className="btn" href="/r/exit_feedback/new">Add exit feedback</Link></Head><div className="content">{error ? <ErrorBanner error={error} /> : !data ? <Skeleton /> : <div className="page stack gap16"><div className="kpis"><div className="card kpi"><small>Separations</small><b>{data.total}</b></div><div className="card kpi"><small>Feedback responses</small><b>{data.responses}</b></div></div>
    <div className="kgrid"><Panel title="Reasons for leaving"><Bars data={data.reasons} /></Panel><Panel title="By department"><Bars data={data.departments} /></Panel><Panel title="By tenure"><Bars data={data.tenure} /></Panel><Panel title="Average ratings (1 to 5)">{data.small ? <span className="muted">Shown once there are at least three responses, so no individual can be identified.</span> : <Bars data={data.ratings} />}</Panel></div>
    <p className="muted">Only totals are shown here. Individual feedback is restricted to authorised HR users.</p></div>}</div></>; }
function Policies() { const { toast } = useApp(); const notices = useLoad(() => x('myNotices'), []); const { data } = useLoad(() => api('r/policy', { query: { domain: [['state', '=', 'published']], order: 'name asc' } }), []); const [open, setOpen] = useState(null); const acked = id => notices.data?.find(n => n.model === 'policy' && n.id === id)?.acked;
  return <><Head title="Policies" /><div className="content">{!data ? <Skeleton /> : <div className="kgrid">{data.rows.map(p => <button key={p.id} className="kcard" style={{ flexDirection: 'column', gap: 6, textAlign: 'left', cursor: 'pointer' }} onClick={() => setOpen(p)}><div className="row"><h4 className="grow">{p.name}</h4><Chip>{p.version}</Chip></div><span className="sub">{title(p.category)}</span>{p.ack_required && (acked(p.id) ? <Chip tone="success">Acknowledged</Chip> : <Chip tone="warning">Needs your acknowledgement</Chip>)}</button>)}</div>}</div>
    {open && <Dialog wide title={`${open.name} ${open.version || ''}`} onClose={() => setOpen(null)} footer={open.ack_required && !acked(open.id) ? <button className="btn primary" onClick={() => x('acknowledge', { model: 'policy', id: open.id }).then(() => { toast('Acknowledged'); notices.reload(); setOpen(null); })}>I have read and understood this policy</button> : <button className="btn" onClick={() => setOpen(null)}>Close</button>}><div className="pre">{open.body}</div></Dialog>}</>; }
const PURPOSE = { biometric: ['Fingerprint attendance', 'Use the fingerprint reader for entry and exit. Without it you check in by PIN, badge or the app.'], gps_checkin: ['GPS location at check-in', 'Share your location when you check in away from the office or at a centre visit.'], whatsapp: ['WhatsApp notifications', 'Receive reminders and approval alerts on WhatsApp. Messages never contain salary or personal details.'], background_verification: ['Background verification', 'Allow verification of your education and employment history.'] };
function Privacy() { // FR-30
  const { toast, me } = useApp(); const cons = useLoad(() => x('myConsents'), []); const notice = useLoad(() => api('r/notice', { query: { domain: [['audience', '=', 'employee']] } }), []); const reqs = useLoad(() => api('r/privacy_request'), []); const admin = has(me, 'hh', 'sa'); const inv = useLoad(() => (admin ? x('dataInventory') : null), []); const [n, setN] = useState(null);
  const send = () => api('r/privacy_request', { method: 'POST', body: { ...n, name: `${title(n.kind)} request` } }).then(() => { toast('Request sent to the privacy owner'); setN(null); reqs.reload(); }).catch(e => toast(e.message, { error: true }));
  return <><Head title="Privacy"><button className="btn primary" onClick={() => setN({ kind: 'access' })}>Make a data request</button>{admin && <><Link className="btn" href="/a/settings/retention">Retention rules</Link><Link className="btn" href="/r/breach/new">Record a breach</Link></>}</Head>
    <div className="content"><div className="page stack gap16">
      {notice.data?.rows[0] && <Panel title={`${notice.data.rows[0].name}, version ${notice.data.rows[0].version}`}><p style={{ margin: 0 }}>{notice.data.rows[0].body}</p></Panel>}
      {me.employee && <Panel title="My consents">{(cons.data || []).map(c => <label key={c.purpose} className="check-row consent-row"><input type="checkbox" className="check" checked={c.given} onChange={e => x('setConsent', { purpose: c.purpose, given: e.target.checked }).then(() => { toast(e.target.checked ? 'Consent recorded' : 'Consent withdrawn'); cons.reload(); })} /><span className="grow" style={{ minWidth: 0 }}><b style={{ display: 'block', lineHeight: 1.4 }}>{PURPOSE[c.purpose][0]}</b><div className="muted" style={{ marginTop: 2 }}>{PURPOSE[c.purpose][1]}</div></span>{c.at && <Chip tone={c.given ? 'success' : undefined}>{c.given ? 'Given' : 'Withdrawn'} {fdate(c.at)}</Chip>}</label>)}<p className="muted" style={{ marginBottom: 0, marginTop: 10 }}>You can withdraw a consent at any time. Processing needed for your employment, pay and statutory filings does not depend on consent.</p></Panel>}
      <Panel title={admin ? 'Data requests' : 'My data requests'}>{(reqs.data?.rows || []).map(r => <Link key={r.id} href={`/r/privacy_request/${r.id}`} className="act"><StateChip model="privacy_request" state={r.state} /><span className="grow">{r.name}{admin ? `, ${r._n.employee}` : ''}</span><span className="muted">Due {fdate(r.due)}</span></Link>)}{!reqs.data?.rows.length && <span className="muted">No requests. You can ask to see, correct or erase your personal data.</span>}</Panel>
      {inv.data && <Panel title="Data inventory" action={<button className="btn sm" onClick={() => downloadCsv('data-inventory.csv', ['Module', 'Record', 'Category', 'Fields', 'Purpose', 'Retention'], inv.data.map(i => [i.module, i.record, i.category, i.fields, i.purpose, i.retention]))}>Export</button>}><div className="table-wrap"><table className="list"><thead><tr><th>Record</th><th>Category</th><th>Fields</th><th>Purpose</th><th>Retention</th></tr></thead><tbody>{inv.data.map((i, k) => <tr key={k}><td className="b">{i.record}</td><td><Chip tone={['biometric', 'financial'].includes(i.category) ? 'danger' : 'info'}>{title(i.category)}</Chip></td><td style={{ whiteSpace: 'normal' }}>{i.fields}</td><td style={{ whiteSpace: 'normal' }}>{i.purpose}</td><td className={i.retention === 'Not set' ? 'muted' : ''}>{i.retention}</td></tr>)}</tbody></table></div></Panel>}
    </div></div>
    {n && <Dialog title="Make a data request" onClose={() => setN(null)} footer={<><button className="btn" onClick={() => setN(null)}>Cancel</button><button className="btn primary" onClick={send}>Send request</button></>}><div className="stack"><div><label className="lbl">I want to</label><Input f={{ type: 'sel', options: ['access', 'correction', 'erasure', 'grievance'], labels: { access: 'See the data held about me', correction: 'Correct my data', erasure: 'Erase data where the law allows', grievance: 'Raise a privacy grievance' } }} value={n.kind} onChange={v => setN({ ...n, kind: v })} /></div><div><label className="lbl">Details</label><textarea className="input" value={n.detail || ''} onChange={e => setN({ ...n, detail: e.target.value })} /></div></div></Dialog>}</>;
}
function Dash({ arg }) { // PRD 12: every tile drills down where a list exists
  const { data, error } = useLoad(() => x('dashboard', { kind: arg }), [arg]);
  if (error) return <div className="content"><ErrorBanner error={error} /></div>; if (!data) return <div className="content"><Skeleton rows={8} /></div>;
  return <><Head title={`${data.title} dashboard`} /><div className="content"><div className="page stack gap16">
    <div className="kpis">{data.tiles.map(t => t.link ? <Link key={t.label} href={t.link} className={`card kpi ${t.tone || ''}`}><small>{t.label}</small><b className="num">{t.value}</b>{t.hint && <em>{t.hint}</em>}</Link> : <div key={t.label} className={`card kpi ${t.tone || ''}`}><small>{t.label}</small><b className="num">{t.value}</b>{t.hint && <em>{t.hint}</em>}</div>)}</div>
    <div className="kgrid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))' }}>{(data.charts || []).map(c => <Panel key={c.title} title={c.title}>{c.type === 'bars2' ? <table className="list"><thead><tr><th>Month</th><th className="r">Joined</th><th className="r">Left</th><th style={{ width: '45%' }} /></tr></thead><tbody>{c.data.map(d => <tr key={d.label}><td>{d.label}</td><td className="r num">{d.joined}</td><td className="r num">{d.left}</td><td><span className="row gap4"><i style={{ height: 10, width: d.joined * 16, background: 'var(--success)', borderRadius: 2 }} /><i style={{ height: 10, width: d.left * 16, background: 'var(--danger)', borderRadius: 2 }} /></span></td></tr>)}</tbody></table> : <Bars data={c.data} money={c.money} />}</Panel>)}
      {(data.lists || []).map(l => <Panel key={l.title} title={l.title}>{l.rows.map((r, i) => <Link key={i} href={r.link} className="act"><span className="grow">{r.text}</span><span className="muted">{r.sub}</span></Link>)}{!l.rows.length && <span className="muted">Nothing to show.</span>}</Panel>)}</div>
  </div></div></>;
}

export const SCREENS2 = { payrollrun: PayrollRun, payslip: Payslip, tax: Tax, ffdue: FFDue, statutory: () => <Settings arg="payroll" />, settings: Settings, users: Users, integrations: Integrations, import: Import, audit: Audit, overrides: Overrides, departments: Departments, orgchart: OrgChart, visitors: Visitors, wall: Wall, ninebox: NineBox, skills: Skills, exittrends: ExitTrends, policies: Policies, privacy: Privacy, dash: Dash };
