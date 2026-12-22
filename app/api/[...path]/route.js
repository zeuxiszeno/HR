// Single API entry: Supabase Auth identifies the user, the engine decides what they may do.
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { sessionClient } from '@/lib/supabase/server';
import * as db from '@/lib/server/db.js';
import * as E from '@/lib/server/engine.js';
import { handle } from '@/lib/server/api.js';
import { portal } from '@/lib/server/ops.js';
import { devicePush } from '@/lib/server/hr.js';
import { tick } from '@/lib/server/platform.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const IDLE_MS = 30 * 60 * 1000; // NFR-01: 30 minute idle timeout
const BUCKET = 'hrms-files';
const MAX_UPLOAD = 10 * 1024 * 1024;
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif|bmp|heic|heif)|application\/pdf)$/i; // everything else downloads: HTML and SVG can carry scripts
const MFA_ROLES = ['su', 'hr'];
const json = (data, status = 200) => NextResponse.json(data ?? null, { status });

async function store(file, meta) {
  if (!file || typeof file === 'string') E.fail('Choose a file');
  if (file.size > MAX_UPLOAD) E.fail('Files can be up to 10 MB');
  const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
  const path = `${db.today().slice(0, 7)}/${crypto.randomUUID()}-${safe}`;
  const { error } = await db.admin().storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type || 'application/octet-stream' });
  if (error) throw new Error(error.message);
  return db.withStore(() => { const a = db.insert('attachment', { name: file.name.slice(-120), path, mime: file.type, size: file.size, at: db.now(), active: true, ...meta }); return { id: a.id, name: a.name }; });
}

async function run(req, { params }) {
  const { path } = await params; const method = req.method; const url = new URL(req.url); const query = Object.fromEntries(url.searchParams);
  try {
    // ---- endpoints with their own credentials ----
    if (path[0] === 'portal') { // candidate link token (FR-20.1)
      if (path[2] === 'upload') { await db.withStore(() => portal(path[1])); return json(await store((await req.formData()).get('file'), { by: null, portal: true })); }
      const body = method === 'POST' ? await req.json() : null;
      return json(await db.withStore(() => portal(path[1], body)));
    }
    if (path[0] === 'device' && path[1] === 'push' && method === 'POST') { const body = await req.json(); return json(await db.withStore(async () => { await db.reserve(100 + (body.events?.length || 0)); return devicePush(req.headers.get('x-device-key'), body.events); })); }
    if (path[0] === 'cron') { // daily jobs; call from Vercel Cron or any scheduler
      if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return json({ error: 'Not authorised' }, 401);
      await db.withStore(async () => { await db.reserve(2000 + 10 * db.all('employee').length); tick(); }); return json({ ok: true });
    }

    // ---- signed-in users ----
    // CSRF: a custom header cannot be sent cross-site. It also keeps other sites from reading. Files open from plain links.
    if (!(method === 'GET' && path[0] === 'file') && req.headers.get('x-hrms') !== '1') return json({ error: 'Bad request' }, 400);
    const supa = await sessionClient();
    const { data: { user: authUser } } = await supa.auth.getUser();
    if (!authUser) return json({ error: 'Please sign in' }, 401);
    const jar = await cookies(); const seen = Number(jar.get('hrms_seen')?.value || 0);
    if (seen && Date.now() - seen > IDLE_MS) { await supa.auth.signOut(); jar.delete('hrms_seen'); return json({ error: 'You were signed out after 30 minutes without activity' }, 401); }
    jar.set('hrms_seen', String(Date.now()), { httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.NODE_ENV === 'production' });
    // Demo sign-ins have a public password, so a second factor would protect nothing there; the flag is never set in production.
    const mfaOk = process.env.NEXT_PUBLIC_DEMO_LOGINS === '1' || (await supa.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel === 'aal2';

    const ctxOf = () => {
      let u = db.one('user', x => x.auth_id === authUser.id);
      if (!u) { u = db.one('user', x => !x.auth_id && x.login?.toLowerCase() === authUser.email?.toLowerCase()); if (u) u = db.update('user', u.id, { auth_id: authUser.id }); }
      if (!u || u.active === false) E.fail('Your account has no access to the HRMS. Contact the administrator.', 403);
      if (!mfaOk && (u.roles || []).some(r => MFA_ROLES.includes(r))) throw Object.assign(new E.Err('Verify your sign-in with your authenticator app', 403), { code: 'mfa' });
      return E.mkctx(u, { source: /Mobi|Android|iPhone/.test(req.headers.get('user-agent') || '') ? 'mobile' : 'web' });
    };
    if (path[0] === 'upload' && method === 'POST') {
      const form = await req.formData(); const uid = await db.withStore(() => ctxOf().user.id);
      return json(await store(form.get('file'), { by: uid, model: form.get('model') || null, record: Number(form.get('record')) || null }));
    }
    if (path[0] === 'file') {
      const a = await db.withStore(() => {
        const ctx = ctxOf(); const f = db.get('attachment', path[1]); if (!f) E.fail('File not found', 404);
        if (!E.canOpenFile(ctx, f)) E.fail('File not found', 404);
        db.audit(ctx.user, 'download', f.model, f.record, E.isConfidential(f.model) ? 'A file of a confidential case' : f.name); return f;
      });
      const { data, error } = await db.admin().storage.from(BUCKET).download(a.path);
      if (error) throw new Error(error.message);
      const inline = INLINE.test(a.mime || '');
      return new Response(data, { headers: { 'content-type': a.mime || 'application/octet-stream', 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(a.name)}"`, 'cache-control': 'private, no-store',
        ...(a.mime === 'application/pdf' ? {} : { 'content-security-policy': 'sandbox' }) } }); // Chrome's PDF viewer does not open in a sandbox
    }
    const body = method === 'GET' ? {} : await req.json().catch(() => ({}));
    return json(await db.withStore(() => handle(ctxOf(), method, path, query, body)));
  } catch (e) {
    if (e.status) return json({ error: e.message, code: e.code }, e.status);
    const ref = `ERR-${Date.now().toString(36).toUpperCase()}`; console.error(`[hrms] ${ref}`, e);
    return json({ error: `Something went wrong on our side. Reference ${ref}. Try again or contact the administrator.` }, 500); // PRD 7.15 system error
  }
}
export { run as GET, run as POST, run as PATCH, run as DELETE };
