// Lokal sinov serveri: PostgREST + GoTrue'ning CRM ishlatadigan qismini lokal Postgres ustida taqlid qiladi
// va docs/ papkani tarqatadi. Faqat dasturchi sinovi uchun — productionda Supabase ishlatiladi.
// Ishga tushirish: deno run -A dev/shim.ts   (PGPORT, PGDATABASE, PORT env bilan sozlanadi)
import postgres from 'npm:postgres@3';

const PORT = Number(Deno.env.get('PORT') || 8788);
const sql = postgres({
  host: Deno.env.get('PGHOST') || '127.0.0.1', port: Number(Deno.env.get('PGPORT') || 55432),
  user: Deno.env.get('PGUSER') || 'postgres', database: Deno.env.get('PGDATABASE') || 'goyalar', max: 5,
  onnotice: () => {},
});
const WEB = new URL('../docs/', import.meta.url);
const ANON = 'local-anon-key';

await sql`create table if not exists auth.passwords (user_id uuid primary key, pw text not null)`;

const b64u = (s: string) => btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
function makeToken(u: { id: string; email: string }) {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const tok = [b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    b64u(JSON.stringify({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp })), 'local'].join('.');
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, user_metadata: {}, app_metadata: { provider: 'email' },
    created_at: new Date().toISOString(), email_confirmed_at: new Date().toISOString() };
  return { access_token: tok, token_type: 'bearer', expires_in: 3600 * 24, expires_at: exp, refresh_token: 'r.' + u.id, user };
}
function uidFrom(req: Request): string | null {
  const a = req.headers.get('authorization') || '';
  const t = a.replace(/^Bearer\s+/i, '');
  const parts = t.split('.');
  if (parts.length !== 3) return null;
  try { return JSON.parse(unb64u(parts[1])).sub || null; } catch { return null; }
}
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors, ...extra } });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };

// --- ustun turlari
const colTypes = new Map<string, Record<string, string>>();
async function types(table: string) {
  if (!colTypes.has(table)) {
    const rows = await sql`select a.attname, format_type(a.atttypid, a.atttypmod) t from pg_attribute a
      where a.attrelid = ${'public.' + table}::regclass and a.attnum > 0 and not a.attisdropped`;
    colTypes.set(table, Object.fromEntries(rows.map((r) => [r.attname, r.t])));
  }
  return colTypes.get(table)!;
}
const ident = (s: string) => '"' + s.replace(/"/g, '""') + '"';

function pgErr(e: any) {
  const code = e.code || 'XX000';
  const status = code === '42501' ? 403 : code === '23505' ? 409 : code.startsWith('P0') ? 400 : 400;
  return json({ code, message: e.message, details: e.detail || null, hint: e.hint || null }, status);
}

async function asUser<T>(uid: string | null, fn: (tx: any) => Promise<T>) {
  return await sql.begin(async (tx: any) => {
    await tx.unsafe(`set local role ${uid ? 'authenticated' : 'anon'}`);
    await tx`select set_config('test.uid', ${uid || ''}, true)`;
    return await fn(tx);
  });
}

function buildWhere(params: URLSearchParams, ty: Record<string, string>, args: unknown[]) {
  const reserved = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);
  const conds: string[] = [];
  for (const [k, raw] of params) {
    if (reserved.has(k)) continue;
    if (!(k in ty)) throw Object.assign(new Error('column ' + k + ' does not exist'), { code: '42703' });
    const m = raw.match(/^(not\.)?(eq|neq|gt|gte|lt|lte|in|is|like|ilike)\.(.*)$/s);
    if (!m) throw new Error('bad filter ' + k + '=' + raw);
    const [, not, op, val] = m;
    const c = ident(k), t = ty[k];
    let cond: string;
    if (op === 'is') cond = `${c} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`;
    else if (op === 'in') {
      const items = val.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
      args.push(items); cond = `${c} = any($${args.length}::${t}[])`;
    } else {
      const sqlop = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', like: 'like', ilike: 'ilike' }[op]!;
      args.push(op.endsWith('like') ? val.replace(/\*/g, '%') : val);
      cond = op.endsWith('like') ? `${c}::text ${sqlop} $${args.length}` : `${c} ${sqlop} $${args.length}::${t}`;
    }
    conds.push(not ? `not (${cond})` : cond);
  }
  return conds.length ? ' where ' + conds.join(' and ') : '';
}
function buildSelect(params: URLSearchParams, ty: Record<string, string>) {
  const s = params.get('select') || '*';
  if (s === '*') return '*';
  return s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    if (!(x in ty)) throw Object.assign(new Error('column ' + x + ' does not exist'), { code: '42703' });
    return ident(x);
  }).join(', ');
}
function buildOrder(params: URLSearchParams) {
  const o = params.get('order');
  if (!o) return '';
  return ' order by ' + o.split(',').map((p) => {
    const [col, ...mods] = p.split('.');
    return ident(col) + (mods.includes('desc') ? ' desc' : ' asc') + (mods.includes('nullsfirst') ? ' nulls first' : mods.includes('nullslast') ? ' nulls last' : '');
  }).join(', ');
}

async function rest(req: Request, path: string, url: URL) {
  const uid = uidFrom(req);
  const accept = req.headers.get('accept') || '';
  const single = accept.includes('vnd.pgrst.object');
  const prefer = req.headers.get('prefer') || '';
  const wantRep = prefer.includes('return=representation');

  if (path.startsWith('rpc/')) {
    const fn = path.slice(4);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    const meta = await sql`select proretset, prorettype::regtype::text rt from pg_proc where proname = ${fn} and pronamespace = 'public'::regnamespace limit 1`;
    if (!meta.length) return json({ code: 'PGRST202', message: 'function not found: ' + fn }, 404);
    const args: unknown[] = []; const named: string[] = [];
    for (const [k, v] of Object.entries(body)) { args.push(v === null ? null : typeof v === 'object' ? v : String(v)); named.push(`${ident(k)} := $${args.length}`); }
    const call = `public.${ident(fn)}(${named.join(', ')})`;
    const q = meta[0].proretset
      ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) v from ${call} r`
      : meta[0].rt === 'void' ? `select ${call}, null::jsonb v` : `select to_jsonb(${call}) v`;
    try {
      const rows = await asUser(uid, (tx) => tx.unsafe(q, args));
      return json(rows[0].v ?? null);
    } catch (e) { return pgErr(e); }
  }

  const table = path;
  let ty: Record<string, string>;
  try { ty = await types(table); } catch { return json({ code: '42P01', message: 'relation ' + table + ' does not exist' }, 404); }
  const args: unknown[] = [];
  try {
    const where = buildWhere(url.searchParams, ty, args);
    let q: string; let returns = true;
    if (req.method === 'GET' || req.method === 'HEAD') {
      let lim = url.searchParams.get('limit'), off = url.searchParams.get('offset');
      const range = req.headers.get('range');
      if (range && !lim) { const [a, b] = range.split('-').map(Number); off = String(a); lim = String(b - a + 1); }
      q = `select ${buildSelect(url.searchParams, ty)} from public.${ident(table)}${where}${buildOrder(url.searchParams)}` +
        (lim ? ` limit ${Number(lim)}` : '') + (off ? ` offset ${Number(off)}` : '');
    } else if (req.method === 'POST') {
      const body = await req.json(); const arr = Array.isArray(body) ? body : [body];
      const cols = [...new Set(arr.flatMap((r) => Object.keys(r)))];
      args.push(JSON.stringify(arr));
      q = `insert into public.${ident(table)} (${cols.map(ident).join(', ')}) select ${cols.map(ident).join(', ')} from jsonb_populate_recordset(null::public.${ident(table)}, $${args.length}::text::jsonb) returning *`;
      returns = wantRep;
    } else if (req.method === 'PATCH') {
      const body = await req.json();
      args.push(JSON.stringify(body)); const n = args.length;
      const sets = Object.keys(body).map((k) => `${ident(k)} = (jsonb_populate_record(null::public.${ident(table)}, $${n}::text::jsonb)).${ident(k)}`);
      q = `update public.${ident(table)} set ${sets.join(', ')}${where} returning *`;
      returns = wantRep;
    } else if (req.method === 'DELETE') {
      q = `delete from public.${ident(table)}${where} returning *`; returns = wantRep;
    } else return json({ message: 'method' }, 405);
    const rows = await asUser(uid, (tx) => tx.unsafe(q.includes('returning') ? `with w as (${q}) select coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) v from w` : `select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) v from (${q}) x`, args));
    const data = rows[0].v as unknown[];
    const extra = { 'content-range': `0-${Math.max(data.length - 1, 0)}/*` };
    if (!returns) return new Response(null, { status: req.method === 'POST' ? 201 : 204, headers: cors });
    if (single) {
      if (data.length !== 1) return json({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${data.length} rows` }, 406);
      return json(data[0], 200, extra);
    }
    return json(data, req.method === 'POST' ? 201 : 200, extra);
  } catch (e) { return pgErr(e); }
}

async function auth(req: Request, path: string, url: URL) {
  if (path === 'token') {
    const b = await req.json().catch(() => ({}));
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const id = String(b.refresh_token || '').replace(/^r\./, '');
      const u = await sql`select id::text, email from auth.users where id::text = ${id}`;
      return u.length ? json(makeToken(u[0] as any)) : json({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400);
    }
    const u = await sql`select u.id::text, u.email from auth.users u join auth.passwords p on p.user_id = u.id
      where lower(u.email) = lower(${b.email || ''}) and p.pw = ${b.password || ''}`;
    if (!u.length) return json({ error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    return json(makeToken(u[0] as any));
  }
  if (path === 'signup') {
    const b = await req.json();
    const ex = await sql`select 1 from auth.users where lower(email) = lower(${b.email})`;
    if (ex.length) return json({ code: 422, error_code: 'user_already_exists', msg: 'User already registered' }, 422);
    const [u] = await sql`insert into auth.users(email) values (${b.email}) returning id::text, email`;
    await sql`insert into auth.passwords(user_id, pw) values (${u.id}, ${b.password})`;
    return json(makeToken(u as any));
  }
  if (path === 'user') {
    const id = uidFrom(req);
    const u = id ? await sql`select id::text, email from auth.users where id::text = ${id}` : [];
    return u.length ? json(makeToken(u[0] as any).user) : json({ msg: 'invalid' }, 401);
  }
  if (path === 'logout') return new Response(null, { status: 204, headers: cors });
  return json({ msg: 'not implemented: ' + path }, 404);
}

Deno.serve({ port: PORT }, async (req) => {
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, url.pathname.slice(9), url);
    if (url.pathname.startsWith('/auth/v1/')) return await auth(req, url.pathname.slice(9), url);
    if (url.pathname === '/config.js')
      return new Response(`window.GB_CONFIG = { SUPABASE_URL: '${url.origin}', SUPABASE_ANON_KEY: '${ANON}' };`,
        { headers: { 'content-type': 'text/javascript' } });
    const p = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (p.includes('..')) return new Response('no', { status: 400 });
    const file = await Deno.readFile(new URL(p, WEB));
    const ext = p.split('.').pop()!;
    const ct = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', json: 'application/json' }[ext] || 'application/octet-stream';
    return new Response(file, { headers: { 'content-type': ct } });
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return new Response('not found', { status: 404 });
    console.error(e); return json({ message: String(e) }, 500);
  }
});
console.log("G'oyalar banki lokal sinov: http://localhost:" + PORT);
