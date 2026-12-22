'use client';
// Record page (PRD 7.5): action bar, segmented stage stepper, structured field grid, approval path, and chatter.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { api, x, upload, useLoad, useApp, useNav, Icon, Avatar, Chip, Skeleton, ErrorBanner, Input, Select, Value, fdate, fdt, title, rel, today, addDays } from './core';
import { menuFor } from './apps';
import { EXTRA, EmployeeHeader, EmployeeTabs, employeeActions } from './extras';

export function Lines({ value, onChange, cols, readOnly, add = 'Add line' }) {
  const rows = value || [];
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="table-wrap">
      <table className="list">
        <thead><tr>{cols.map(c => <th key={c.name}>{c.label}</th>)}{!readOnly && <th />}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map(c => (
                <td key={c.name} style={{ minWidth: c.w || 110, whiteSpace: 'normal' }}>
                  {readOnly || c.ro
                    ? (c.type === 'bool' ? (r[c.name] ? 'Yes' : 'No') : c.type === 'sel' ? title(r[c.name]) : r[c.name] ?? '')
                    : <Input f={c} value={r[c.name]} onChange={v => set(i, c.name, v)} />}
                </td>
              ))}
              {!readOnly && (
                <td style={{ width: 40 }}>
                  <button className="btn ghost sm icon" aria-label="Remove line" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                    <Icon name="x" size={14} />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!readOnly && (
        <button className="btn sm" style={{ margin: 12 }} onClick={() => onChange([...rows, {}])}>
          <Icon name="plus" size={14} />{add}
        </button>
      )}
    </div>
  );
}

export const Row = ({ label, children, wide, htmlFor }) => (
  <div className={`frow ${wide ? 'wide' : ''}`}>
    <label htmlFor={htmlFor}>{label}</label>
    <div className="ro">{children}</div>
  </div>
);

export function Field({ m, name, rec, draft, set, canWrite: mayWrite, label }) {
  const { toast, me } = useApp();
  const f = m.fields[name];
  const fixed = rec.id && name === m.owner && rec[name] != null && !['visit', 'requisition'].includes(m.name);
  const canWrite = mayWrite && !fixed && !(rec._lock && !rec._lock.includes(name)) && !(f?.by && !(rec.id && [f.by, 'su'].some(r => me.roles.includes(r)) && rec[m.owner] !== me.employee)); // mirrors the server's rules
  const [shown, setShown] = useState(null);
  if (!f || (rec._hidden || []).includes(name) || (rec.id && !(name in rec) && f.group && !canWrite)) return null;
  const v = name in draft ? draft[name] : rec[name];
  const editable = canWrite && !f.readonly && f.type !== 'json';
  const id = `f-${name}`;
  const reveal = async () => {
    try { setShown((await x('reveal', { model: m.name, id: rec.id, field: name })).value); } catch (e) { toast(e.message, { error: true }); }
  };
  return (
    <div className={`frow ${f.type === 'text' ? 'wide' : ''}`}>
      <label htmlFor={id}>{label || f.label}{f.required && <span aria-hidden="true" style={{ color: 'var(--danger)' }}> *</span>}</label>
      {f.mask && rec.id && !(name in draft) ? (
        <div className="ro row">
          <span className="num">{shown ?? (v || '-')}</span>
          {v && !shown && <button className="btn ghost sm" onClick={reveal}><Icon name="eye" size={14} />Reveal</button>}
          {editable && <button className="btn ghost sm" onClick={() => set(name, '')}>Change</button>}
        </div>
      ) : editable ? (
        <Input id={id} f={f} value={v} name={draft['_n_' + name] ?? rec._n?.[name]} onChange={(val, nm) => { set(name, val); if (nm !== undefined) set('_n_' + name, nm); }} />
      ) : (
        <div className="ro"><Value f={f} rec={{ ...rec, [name]: v }} /></div>
      )}
    </div>
  );
}

// ---------- approval path (FR-14) ----------
function ApprovalPanel({ model, id, onDone }) {
  const { toast, ask } = useApp();
  const { data: a, reload } = useLoad(() => api(`approvals/for/${model}/${id}`), [model, id]);
  if (!a) return null;
  const resend = async () => {
    const r = await ask({ title: 'Send back to the approver?', text: 'Save your corrections first. If the request changed, everyone approves it again.', fields: [{ name: 'remarks', label: 'Your answer', type: 'text', required: true }], ok: 'Send back' });
    if (!r) return;
    try { await api('approvals/resend', { method: 'POST', body: { id: a.id, remarks: r.remarks } }); toast('Sent back to the approver'); reload(); onDone(); }
    catch (e) { toast(e.message, { error: true }); }
  };
  const decide = async decision => {
    let remarks = '';
    if (decision !== 'approve') {
      const r = await ask({
        title: { refuse: 'Refuse this request?', info: 'Ask for more information', override: 'Override the approval rule?' }[decision],
        text: decision === 'override' ? 'This approves the request without the remaining approvers. The reason is shown on the record and in the weekly override report.' : null,
        reason: true,
        reasonLabel: decision === 'info' ? 'What do you need?' : 'Remarks',
        danger: decision !== 'info',
        ok: { refuse: 'Refuse', info: 'Send', override: 'Override' }[decision],
      });
      if (!r) return;
      remarks = r.reason;
    }
    try {
      await api('approvals/decide', { method: 'POST', body: { id: a.id, decision, remarks } });
      toast({ approve: 'Approved', refuse: 'Refused', info: 'Sent back for information', override: 'Rule overridden' }[decision]);
      reload();
      onDone();
    } catch (e) { toast(e.message, { error: true }); }
  };

  return (
    <div className="card pad stack" style={{ gap: 10 }}>
      <div className="row">
        <h3 className="grow" style={{ fontSize: 15 }}>Approval path</h3>
        <Chip tone={{ pending: 'info', approved: 'success', refused: 'danger', needs_info: 'warning' }[a.state]}>{title(a.state)}</Chip>
      </div>
      {a.steps.map((s, i) => (
        <div key={i} className="row" style={{ alignItems: 'flex-start' }}>
          <span style={{ color: { approved: 'var(--success)', refused: 'var(--danger)', pending: 'var(--warning)' }[s.state] || '#CBD5E1', paddingTop: 2 }}>
            <Icon name={s.state === 'approved' ? 'check' : s.state === 'refused' ? 'x' : 'clock'} size={16} />
          </span>
          <div className="grow">
            <b>{s.label}</b>{' '}
            <span className="muted" style={{ fontSize: 13 }}>
              {s.state === 'pending' ? 'waiting' : s.state === 'waiting' ? 'next' : `${s.state}${s.by_name ? ` by ${s.by_name}` : ''}${s.delegated ? ' (delegate)' : ''}, ${fdt(s.at)}`}
            </span>
            {s.remarks && <div className="muted" style={{ fontSize: 13 }}>{s.remarks}</div>}
          </div>
        </div>
      ))}
      {a.state === 'needs_info' && (
        <div className="banner warning"><div><b>{a.asked_by} asked:</b> {a.asked}{a.can_resend ? <div style={{ marginTop: 8 }}><button className="btn sm primary" onClick={resend}>Send back to approver</button></div> : null}</div></div>
      )}
      {(a.mine || a.can_override) && (
        <div className="row wrap" style={{ marginTop: 4 }}>
          {a.mine && (
            <>
              <button className="btn success" id="hrms-approve" onClick={() => decide('approve')}>Approve</button>
              <button className="btn danger" id="hrms-refuse" onClick={() => decide('refuse')}>Refuse</button>
              <button className="btn" onClick={() => decide('info')}>Ask for info</button>
            </>
          )}
          {a.can_override && <button className="btn" onClick={() => decide('override')}>Override rule</button>}
        </div>
      )}
    </div>
  );
}

// ---------- chatter (PRD 7.7) ----------
export function Chatter({ model, id, stamp, onEmptyChange }) {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api(`thread/${model}/${id}`), [model, id, stamp]);
  const [mode, setMode] = useState(null);
  const [body, setBody] = useState('');
  const [act, setAct] = useState({ type: 'todo', due: today() });
  const [busy, setBusy] = useState(false);
  const drop = useRef();

  const isEmpty = !data || (!data.messages.length && !data.activities.length && !data.files.length && !mode);
  useEffect(() => { onEmptyChange?.(isEmpty); }, [isEmpty, onEmptyChange]);

  const send = async () => {
    setBusy(true);
    try { await api(`thread/${model}/${id}`, { method: 'POST', body: { kind: mode, body } }); setBody(''); setMode(null); reload(); }
    catch (e) { toast(e.message, { error: true }); }
    setBusy(false);
  };
  const plan = async () => {
    try { await x('schedule', { model, record: id, ...act }); setAct({ type: 'todo', due: today() }); setMode(null); reload(); toast('Activity scheduled'); }
    catch (e) { toast(e.message, { error: true }); }
  };
  const done = async (a, next) => {
    const feedback = window.prompt('Feedback (optional)') ?? '';
    try {
      await x('activityDone', { id: a.id, feedback });
      reload();
      if (next) { setAct({ type: a.type, due: addDays(today(), 7), summary: a.summary }); setMode('activity'); }
    } catch (e) { toast(e.message, { error: true }); }
  };
  const files = async list => {
    for (const f of list) { try { await upload(f, { model, record: id }); } catch (e) { toast(e.message, { error: true }); } }
    reload();
  };

  if (!data) return null;
  return (
    <div className={`chatter ${isEmpty ? 'is-empty' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); files(e.dataTransfer.files); }}>
      <div className="row wrap" style={{ marginBottom: isEmpty ? 0 : 10 }}>
        <button className={`btn sm ${mode === 'message' ? 'primary' : ''}`} onClick={() => setMode(mode === 'message' ? null : 'message')}>Send message</button>
        <button className={`btn sm ${mode === 'note' ? 'primary' : ''}`} onClick={() => setMode(mode === 'note' ? null : 'note')}>Log note</button>
        <button className={`btn sm ${mode === 'activity' ? 'primary' : ''}`} onClick={() => setMode(mode === 'activity' ? null : 'activity')}>Activities</button>
        <label className="row muted right" style={{ cursor: 'pointer', fontSize: 13 }} title="Attach files (or drop them here)">
          <Icon name="clip" size={15} />{data.files.length}
          <input ref={drop} type="file" multiple className="sr" onChange={e => files(e.target.files)} />
        </label>
        <span className="row muted" style={{ fontSize: 13 }} title="Followers">
          <Icon name="users" size={15} />{new Set(data.messages.filter(z => z.kind === 'message').map(z => z.author)).size + 1}
        </span>
      </div>

      {!isEmpty && (
      <div className="card pad">
        {(mode === 'message' || mode === 'note') && (
          <div className="stack" style={{ marginBottom: 14 }}>
            <label className="sr" htmlFor="chat-body">{mode === 'note' ? 'Internal note' : 'Message'}</label>
            <textarea
              id="chat-body"
              className="input"
              autoFocus
              placeholder={mode === 'note' ? 'Internal note. Not shown to the employee. Use @Name to notify someone.' : 'Message to followers. Use @Name to notify someone.'}
              value={body}
              onChange={e => setBody(e.target.value)}
              style={mode === 'note' ? { background: '#FFFBEB' } : null}
            />
            <div className="row">
              <button className="btn sm primary" disabled={busy || !body.trim()} onClick={send}>{mode === 'note' ? 'Log note' : 'Send'}</button>
              <button className="btn sm ghost" onClick={() => setMode(null)}>Cancel</button>
            </div>
          </div>
        )}

        {mode === 'activity' && (
          <div className="stack" style={{ marginBottom: 14 }}>
            <div className="row wrap">
              <Select aria-label="Activity type" style={{ width: 150 }} value={act.type} onChange={e => setAct({ ...act, type: e.target.value })}>
                {['todo', 'call', 'email', 'upload', 'approval', 'meeting'].map(t => <option key={t} value={t}>{{ todo: 'To-do', upload: 'Upload document' }[t] || title(t)}</option>)}
              </Select>
              <input type="date" className="input" aria-label="Due date" style={{ width: 155 }} value={act.due} onChange={e => setAct({ ...act, due: e.target.value })} />
              {[['Today', 0], ['Tomorrow', 1], ['Next week', 7]].map(([l, n]) => (
                <button key={l} className="btn sm" onClick={() => setAct({ ...act, due: addDays(today(), n) })}>{l}</button>
              ))}
            </div>
            <input className="input" placeholder="Summary, e.g. Collect signed appointment letter" aria-label="Summary" value={act.summary || ''} onChange={e => setAct({ ...act, summary: e.target.value })} />
            <div>
              <label className="lbl">Assign to</label>
              <Input f={{ type: 'm2o', rel: 'user' }} value={act.assignee} onChange={v => setAct({ ...act, assignee: v })} />
            </div>
            <div className="row">
              <button className="btn sm primary" onClick={plan}>Schedule</button>
              <button className="btn sm ghost" onClick={() => setMode(null)}>Cancel</button>
            </div>
          </div>
        )}

        {data.activities.length > 0 && (
          <>
            <div className="sect">Planned activities</div>
            {data.activities.map(a => {
              const st = a.due < today() ? 'danger' : a.due === today() ? 'warning' : 'success';
              return (
                <div className="act" key={a.id}>
                  <Chip tone={st}>{rel(a.due)}</Chip>
                  <span className="grow"><b>{a.summary}</b> <span className="muted" style={{ fontSize: 12.5 }}>{a.assignee_name}</span></span>
                  <button className="btn sm" onClick={() => done(a)}>Done</button>
                  <button className="btn ghost sm" title="Done and schedule next" onClick={() => done(a, true)}>+ next</button>
                </div>
              );
            })}
          </>
        )}

        {data.files.length > 0 && (
          <div className="row wrap" style={{ padding: '8px 0' }}>
            {data.files.map(f => <a key={f.id} className="chip" href={`/api/file/${f.id}`} target="_blank" rel="noreferrer"><Icon name="clip" size={12} />{f.name}</a>)}
          </div>
        )}

        {data.messages.map(mg => (
          <div key={mg.id} className={`msg ${mg.kind}`}>
            <Avatar name={mg.author_name || 'System'} size={32} />
            <div className="grow">
              <div>
                <b>{mg.author_name || 'System'}</b> <span className="muted" style={{ fontSize: 12 }}>{fdt(mg.at)}</span>
                {mg.kind === 'note' && <Chip tone="warning" style={{ marginLeft: 8 }}>Internal note</Chip>}
              </div>
              <div className="body">{mg.body}</div>
            </div>
          </div>
        ))}
        {!data.messages.length && <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>No messages yet.</p>}
      </div>
      )}
    </div>
  );
}

// ---------- record page ----------
export function RecordPage({ model, id }) {
  const { meta, toast, ask, can, apps, me } = useApp();
  const nav = useNav();
  const m = meta.models[model];
  const isNew = id === 'new';
  const defaults = useMemo(() => {
    try {
      const d = JSON.parse(nav.q.get('d') || '{}');
      if (nav.q.get('date') && nav.q.get('df')) d[nav.q.get('df')] = nav.q.get('date');
      return d;
    } catch { return {}; }
  }, []); // eslint-disable-line
  const { data: rec0, error, reload } = useLoad(() => (isNew ? Promise.resolve({ ...defaults, _n: {}, _can: { write: true, actions: [] }, _hidden: [] }) : api(`r/${model}/${id}`)), [model, id]);
  const [draft, setDraft] = useState({});
  const [errs, setErrs] = useState('');
  const [tab, setTab] = useState(0);
  const [stamp, setStamp] = useState(0);
  const [chatterEmpty, setChatterEmpty] = useState(true);
  const [dialog, setDialog] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setDraft(isNew ? defaults : {}); setErrs(''); setChatterEmpty(true); }, [model, id]); // eslint-disable-line
  const dirty = Object.keys(draft).some(k => !k.startsWith('_n_'));
  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const list = useMemo(() => { try { return JSON.parse(sessionStorage.getItem('hrms:list') || 'null'); } catch { return null; } }, [id]);
  const refresh = () => { reload(); setStamp(s => s + 1); };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setErrs('');
    const body = Object.fromEntries(Object.entries(draft).filter(([k]) => !k.startsWith('_n_')));
    try {
      if (isNew) {
        const r = await api(`r/${model}`, { method: 'POST', body });
        toast(`${m.label} created`);
        nav.go(`/r/${model}/${r.id}`);
      } else {
        await api(`r/${model}/${id}`, { method: 'PATCH', body: { ...body, _at: rec0.updated_at || null } }); // refused if someone else saved in between
        setDraft({});
        toast('Saved');
        refresh();
      }
    } catch (e) {
      setErrs(e.message);
      const f = Object.values(m.fields).find(z => e.message.startsWith(z.label));
      if (f) document.getElementById(`f-${f.name}`)?.focus();
    }
    setSaving(false);
  };

  useEffect(() => {
    const k = e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (dirty || isNew) save(); }
      if (e.altKey && e.key.toLowerCase() === 'd' && dirty) { e.preventDefault(); setDraft({}); }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && list?.ids) {
        const i = list.ids.indexOf(Number(id));
        const n = list.ids[i + (e.key === 'ArrowRight' ? 1 : -1)];
        if (n) { e.preventDefault(); nav.go(`/r/${model}/${n}`); }
      }
      if (e.altKey && e.key.toLowerCase() === 'a') document.getElementById('hrms-approve')?.click();
      if (e.altKey && e.key.toLowerCase() === 'r') document.getElementById('hrms-refuse')?.click();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  useEffect(() => {
    if (!dirty) return;
    const w = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', w);
    return () => window.removeEventListener('beforeunload', w);
  }, [dirty]);

  if (error) return <div className="content"><ErrorBanner error={error} /></div>;
  if (!rec0) return <div className="content"><div className="card pad"><Skeleton rows={10} /></div></div>;

  const rec = rec0;
  const canWrite = isNew ? can[model] : rec._can.write;
  const X = EXTRA[model] || {};
  const { app, menu } = menuFor(apps, model);
  const back = list?.href || (app ? `/a/${app.key}/${menu.key}` : '/');
  const pos = list?.ids?.indexOf(Number(id));

  const run = async (key, args = {}) => {
    const a = m.actions[key];
    if (dirty) return toast('Save or discard your changes first', { error: true });
    const fields = {
      join: [{ name: 'joining', label: 'Joining date', type: 'date' }],
      rehire: [{ name: 'joining', label: 'New joining date', type: 'date', required: true }],
      issue: [{ name: 'employee', label: 'Issue to', type: 'm2o', rel: 'employee', required: true }],
      finalise: [{ name: 'final_rating', label: 'Final rating (1-5)', type: 'num' }],
    }[key];
    const early = model === 'employee' && key === 'confirm' && rec.probation_end > today();
    if (a.reason || fields || a.kind === 'danger' || early) {
      const r = await ask({
        title: `${a.label}: ${rec._name}`,
        text: early ? `Probation ends on ${fdate(rec.probation_end)}. Confirming early needs a reason, which is recorded.` : a.kind === 'danger' ? 'This is recorded in the history of the record.' : null,
        reason: a.reason || early,
        fields,
        danger: a.kind === 'danger',
        ok: a.label,
      });
      if (!r) return;
      args = { ...args, ...r };
    }
    try { await api(`r/${model}/${id}/do/${key}`, { method: 'POST', body: args }); toast(`${a.label}: done`); refresh(); }
    catch (e) { toast(e.message, { error: true }); }
  };

  const archive = async () => {
    if (!(await ask({ title: `Archive ${rec._name}?`, text: model === 'employee' ? 'The employee leaves default views and keeps full history. Find them again with the Archived filter.' : 'It stays searchable with the Archived filter.', danger: true, ok: 'Archive' }))) return;
    try { await api(`r/${model}/${id}`, { method: 'DELETE' }); toast('Archived'); nav.go(back); }
    catch (e) { toast(e.message, { error: true }); }
  };

  const states = m.states && (m.statusbar || m.states).filter((s, i, arr) => m.statusbar || arr.length <= 6 || s === rec.state || !['refused', 'cancelled', 'withdrawn', 'declined', 'expired', 'no_show', 'denied'].includes(s));
  const shown = states && (states.includes(rec.state) || isNew ? states : [...states, rec.state]);
  const activeIdx = shown ? shown.indexOf(rec.state) : -1;
  const ctx = { m, rec, draft, set, canWrite, refresh, run, setDialog, isNew, toast, ask };
  const fields = Object.values(m.fields).filter(f => f.type !== 'json' && f.group !== 'secret' && !(X.hide || []).includes(f.name) && f.name !== 'name' && !(isNew && f.readonly));
  const extraActions = model === 'employee' && !isNew ? employeeActions(ctx, me) : X.actions?.(ctx, me) || [];

  return (
    <>
      <div className="cpanel">
        <h1 className="crumbs">
          <Link href={back}>{list?.label || menu?.label || m.label}</Link>
          <span className="muted">/</span>
          <span className="ellipsis">{isNew ? `New ${m.label.toLowerCase()}` : rec._name}</span>
        </h1>
        {can[model] && !isNew && <Link className="btn sm" href={`/r/${model}/new`}><Icon name="plus" size={14} />New</Link>}
        {(dirty || isNew) && (
          <>
            {!isNew && <Chip tone="warning">Unsaved changes</Chip>}
            <button className="btn primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : isNew ? 'Create' : 'Save'}</button>
            <button className="btn" onClick={() => (isNew ? nav.go(back) : setDraft({}))}>Discard</button>
          </>
        )}
        {!isNew && rec._can.write && !dirty && (
          <details style={{ position: 'relative' }} onClick={e => e.target.closest('a,button.item') && e.currentTarget.removeAttribute('open')}>
            <summary className="btn sm icon" aria-label="Record actions" title="Record actions" style={{ listStyle: 'none' }}><Icon name="dots" size={16} /></summary>
            <div className="pop" style={{ left: 0, top: 38 }}>
              <button className="item" onClick={archive}>Archive</button>
              <button className="item" onClick={() => window.print()}>Print</button>
            </div>
          </details>
        )}
        {pos >= 0 && list.ids.length > 1 && (
          <span className="row right muted num">
            {pos + 1} / {list.ids.length}
            <button className="btn ghost sm icon" aria-label="Previous record" disabled={pos === 0} onClick={() => nav.go(`/r/${model}/${list.ids[pos - 1]}`)}><Icon name="left" size={16} /></button>
            <button className="btn ghost sm icon" aria-label="Next record" disabled={pos === list.ids.length - 1} onClick={() => nav.go(`/r/${model}/${list.ids[pos + 1]}`)}><Icon name="chev" size={16} /></button>
          </span>
        )}
      </div>

      <div className="content">
        <div className={`form-layout page ${m.chatter && !isNew && !chatterEmpty ? 'has-chatter' : ''}`}>
          <div className="stack">
            {errs && <div className="banner danger" role="alert">{errs}</div>}
            {rec.active === false && (
              <div className="banner warning">
                <div className="grow">This record is archived.</div>
                {rec._can.write && <button className="btn sm" onClick={() => api(`r/${model}/${id}/restore`, { method: 'POST', body: {} }).then(refresh)}>Restore</button>}
              </div>
            )}
            {!isNew && (states || rec._can.actions.length > 0 || extraActions.length > 0) && (() => {
              const hasActions = rec._can.actions.length > 0 || extraActions.length > 0;
              return (
                <div className={`actionbar ${hasActions ? '' : 'status-only'}`}>
                  {rec._can.actions.map(k => <button key={k} className={`btn ${m.actions[k].kind || ''}`} onClick={() => run(k)}>{m.actions[k].label}</button>)}
                  {extraActions}
                  {shown && (
                    <div className="statusbar" aria-label={`Status: ${title(rec.state)}`}>
                      {shown.map((s, idx) => (
                        <span key={s} className={s === rec.state ? 'on' : activeIdx > idx ? 'done' : ''}>
                          {activeIdx > idx && <Icon name="check" size={12} />}
                          {m.stateLabels?.[s] || title(s)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
            {X.top?.(ctx)}
            <div className="card">
              {model === 'employee' && !isNew ? (
                <>
                  <EmployeeHeader {...ctx} />
                  <EmployeeTabs {...ctx} tab={tab} setTab={setTab} />
                </>
              ) : (
                <>
                  <div className="titleblock">
                    <div className="grow">
                      {m.fields.name ? (
                        canWrite && !(rec._lock && !rec._lock.includes('name')) ? (
                          <input className="input" style={{ font: '700 24px var(--font-head)', height: 48 }} aria-label={m.fields.name.label} placeholder={m.fields.name.label} id="f-name" value={draft.name ?? rec.name ?? ''} onChange={e => set('name', e.target.value)} />
                        ) : (
                          <h1>{rec._name}</h1>
                        )
                      ) : (
                        <h1>{isNew ? `New ${m.label.toLowerCase()}` : rec._name}</h1>
                      )}
                    </div>
                  </div>
                  <div className="fgrid">{fields.map(f => <Field key={f.name} m={m} name={f.name} {...{ rec, draft, set, canWrite }} />)}</div>
                  {X.body?.(ctx)}
                </>
              )}
            </div>
            {!isNew && m.approval && <ApprovalPanel model={model} id={id} onDone={refresh} key={stamp} />}
            {X.bottom?.(ctx)}
          </div>
          {m.chatter && !isNew && <Chatter model={model} id={id} stamp={stamp} onEmptyChange={setChatterEmpty} />}
        </div>
      </div>
      {dialog}
    </>
  );
}
