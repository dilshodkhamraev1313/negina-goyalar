// G'oyalar banki — jamoa kunlik fikrlarni bo'limlarga yozib boradigan sahifa.
// Mustaqil loyiha: o'z Supabase bazasi, o'z loginlari, o'z jamoasi.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const CFG = window.GB_CONFIG || {};
const BRAND = CFG.BRAND || 'Negina Zufarova';
const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const STATUS = { new: 'Yangi', doing: 'Ishda', done: 'Bajarildi', archived: 'Arxiv' };
const DEFAULT_SECTIONS = [
  ['Barter', 'Kimlar bilan barter: blogerlar, sahifalar, brendlar'],
  ["G'oyalar", 'Umumiy fikrlar va kuzatuvlar'],
  ['Target', "Reklama uchun g'oya, kreativ, auditoriya"],
  ['Ssenariy', 'Reels va video ssenariylar, hooklar'],
  ['Karusel', 'Karusel mavzulari'],
  ['Sotuv', 'Sotuvni oshirish, aksiya, taklif'],
  ['Shaxsiy brend', 'Shaxsiyat, hayot, qadriyatlar, infopovod'],
];

const S = {
  user: null, me: null, role: null,
  sections: [], ideas: [], members: [],
  sec: 'all',          // 'all' | 'none' | section id
  status: 'active',    // 'active' | new | doing | done | archived | 'all'
  starred: false, search: '',
  draftSec: localStorage.getItem('gb_sec') || '',
  view: localStorage.getItem('gb_view') === 'kanban' ? 'kanban' : 'list',
  tag: '',             // teg filtri
  by: '',              // kim qo'shgan (user_id)
  who: '',             // mas'ul (member id) | 'none'
};
const TPL = {
  ssenariy: 'Hook:\nAsosiy qism:\nCTA:',
  barter: 'Kim / sahifa:\nAuditoriya:\nTaklif:\nShartlar:\nAloqa:',
};
const BUCKET = 'idea-images';

const $ = sel => document.querySelector(sel);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const canManage = () => S.role === 'owner';
const me = () => S.user?.id;

let toastT;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hide'), 2600);
}
async function q(p, okMsg) {
  const { data, error } = await p;
  if (error) { toast(error.message || 'Xatolik', true); throw error; }
  if (okMsg) toast(okMsg);
  return data;
}

function fmtDate(iso) {
  const d = new Date(iso), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  const hm = d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (days === 0) return `Bugun, ${hm}`;
  if (days === 1) return `Kecha, ${hm}`;
  const months = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];
  return `${d.getDate()}-${months[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`;
}
const author = id => {
  if (!id) return '—';
  const m = S.members.find(x => x.user_id === id);
  if (m) return m.display_name || m.email || '—';
  return id === me() ? 'Siz' : 'Admin';
};
const secName = id => S.sections.find(s => s.id === id)?.name || '';
const splitIdea = body => {
  const t = body.trim(); const i = t.indexOf('\n');
  return i === -1 ? { title: t, rest: '' } : { title: t.slice(0, i).trim(), rest: t.slice(i + 1).trim() };
};
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const normLink = v => { v = (v || '').trim(); if (!v) return null; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; return v.slice(0, 500); };
const shortUrl = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isOverdue = i => i.due_date && i.due_date < todayStr() && i.status !== 'done' && i.status !== 'archived';
const fmtDue = d => { if (!d) return ''; const [y, m, dd] = d.split('-').map(Number); const months = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek']; return `${dd}-${months[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`; };
const memberName = mid => { const m = S.members.find(x => x.id === mid); return m ? (m.display_name || m.email) : ''; };
const parseTags = s => [...new Set(String(s || '').split(/[\s,]+/).map(t => t.replace(/^#+/, '').toLowerCase().trim()).filter(Boolean).map(t => t.slice(0, 30)))].slice(0, 12);
const tagStr = tags => (tags || []).map(t => '#' + t).join(' ');

function ideaText(i) {
  const L = [i.body.trim()];
  const add = (k, v) => { if (v) L.push(`${k}: ${v}`); };
  L.push('');
  add("Bo'lim", secName(i.section_id));
  add('Holat', STATUS[i.status]);
  add('Teglar', tagStr(i.tags));
  add("Mas'ul", memberName(i.assignee));
  add('Muddat', i.due_date ? fmtDue(i.due_date) : '');
  add("Qo'shgan", author(i.created_by));
  if ((i.links || []).length) L.push('Havolalar:', ...i.links.map(u => '  ' + u));
  if ((i.notes || []).length) L.push('Eslatmalar:', ...i.notes.map(n => '  — ' + n.replace(/\n/g, '\n    ')));
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
async function copyText(t, msg = 'Nusxa olindi') {
  try { await navigator.clipboard.writeText(t); toast(msg); }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch { toast("Nusxa olib bo'lmadi", true); }
    ta.parentNode.removeChild(ta);
  }
}
function printIdeas(items, title) {
  let p = $('#print');
  if (!p) { p = document.createElement('div'); p.id = 'print'; document.body.appendChild(p); }
  const one = i => {
    const { title: t, rest } = splitIdea(i.body);
    const meta = [secName(i.section_id), STATUS[i.status], tagStr(i.tags), memberName(i.assignee) && "Mas'ul: " + memberName(i.assignee), i.due_date && 'Muddat: ' + fmtDue(i.due_date), author(i.created_by) + ' · ' + fmtDate(i.created_at)].filter(Boolean).join('  ·  ');
    return `<section class="pi"><h2>${esc(t)}</h2><div class="pm">${esc(meta)}</div>${rest ? `<p>${esc(rest)}</p>` : ''}
      ${(i.notes || []).map(n => `<div class="pn">${esc(n)}</div>`).join('')}
      ${(i.links || []).length ? `<ul>${i.links.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}</section>`;
  };
  p.innerHTML = `<header><div class="pb">${esc(BRAND)} · G'oyalar banki</div><h1>${esc(title)}</h1><div class="pm">${items.length} ta g'oya · ${esc(fmtDate(new Date().toISOString()))}</div></header>${items.map(one).join('')}`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); p.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

/* bir nechta havola / eslatma maydonlari */
const LIM = { link: 20, note: 30 };
function multiRow(k, v = '') {
  return k === 'link'
    ? `<div class="mrow2"><input class="inp" data-v placeholder="Havola: bloger sahifasi, referens…" value="${esc(v)}" maxlength="500"><button class="x" data-x type="button" title="Olib tashlash">✕</button></div>`
    : `<div class="mrow2"><textarea class="inp" data-v rows="3" placeholder="Eslatma: ssenariy, qisqa g'oya…" maxlength="10000">${esc(v)}</textarea><button class="x" data-x type="button" title="Olib tashlash">✕</button></div>`;
}
function bindMulti(root, submit) {
  root.addEventListener('click', e => {
    const add = e.target.closest('[data-add], [data-tpl]');
    if (add) {
      const tpl = add.dataset.tpl, k = tpl ? 'note' : add.dataset.add, box = root.querySelector(`.multi[data-k="${k}"]`);
      if (box.children.length >= LIM[k]) { toast(`Ko'pi bilan ${LIM[k]} ta`, true); return; }
      box.insertAdjacentHTML('beforeend', multiRow(k, tpl ? TPL[tpl] : ''));
      const f = box.lastElementChild.querySelector('[data-v]');
      f.focus();
      if (tpl) { const p = f.value.indexOf(':') + 1; f.setSelectionRange(p, p); }
      return;
    }
    const x = e.target.closest('[data-x]');
    if (x) x.closest('.mrow2').remove();
  });
  root.addEventListener('keydown', e => {
    if (!e.target.matches('.multi [data-v]')) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.target.tagName === 'INPUT')) { e.preventDefault(); submit(); }
  });
}
function readMulti(root) {
  const vals = k => [...root.querySelectorAll(`.multi[data-k="${k}"] [data-v]`)].map(el => el.value);
  const links = [...new Set(vals('link').map(normLink).filter(Boolean))].slice(0, LIM.link);
  const notes = vals('note').map(v => v.trim()).filter(Boolean).map(v => v.slice(0, 10000)).slice(0, LIM.note);
  return { links, notes };
}

/* ---------------- auth ---------------- */
function renderLogin(msg = '', mode = 'in') {
  const up = mode === 'up';
  app.innerHTML = `
  <div class="login"><form class="login-card" id="lf">
    <div class="mark">${esc(BRAND)}</div>
    <h1>G'oyalar banki</h1>
    <p class="sub">${up ? "Sizni jamoaga qo'shishgan bo'lsa, shu emailga parol o'rnating." : "Har kungi fikrlar bir joyda — bo'limma-bo'lim."}</p>
    <label>Email</label><input class="inp" name="email" type="email" autocomplete="username" required>
    <label>Parol</label><input class="inp" name="pass" type="password" minlength="${up ? 8 : 1}" autocomplete="${up ? 'new-password' : 'current-password'}" required>
    ${up ? `<label>Parolni takrorlang</label><input class="inp" name="pass2" type="password" minlength="8" autocomplete="new-password" required>` : ''}
    <button class="btn dark wide" type="submit">${up ? "Parol o'rnatish" : 'Kirish'}</button>
    <div class="err">${esc(msg)}</div>
    <button type="button" class="swap" id="swap">${up ? 'Parolim bor — kirish' : "Birinchi marta? Parol o'rnatish"}</button>
  </form></div>`;
  $('#swap').onclick = () => renderLogin('', up ? 'in' : 'up');
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, b = f.querySelector('[type=submit]'), err = f.querySelector('.err');
    const email = f.email.value.trim().toLowerCase(), password = f.pass.value;
    if (up && password !== f.pass2.value) { err.textContent = 'Parollar bir xil emas'; return; }
    b.disabled = true; err.textContent = '';
    if (up) {
      const { data, error } = await sb.auth.signUp({ email, password });
      b.disabled = false;
      if (error) { err.textContent = /registered|exists/i.test(error.message) ? "Bu email bilan parol allaqachon o'rnatilgan — kirish tugmasini bosing" : error.message; return; }
      if (!data.session) renderLogin("Emailingizga tasdiqlash xati yuborildi. Havolani bosing, keyin shu yerdan kiring.");
      return;
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    b.disabled = false;
    if (error) err.textContent = /confirm/i.test(error.message) ? 'Avval emailingizdagi tasdiqlash havolasini bosing' : 'Email yoki parol noto\'g\'ri';
  };
}

let booted = false;
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'SIGNED_OUT' || !session) { booted = false; S.user = null; renderLogin(); return; }
  if (!booted && (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN')) { booted = true; setTimeout(() => boot(session), 0); }
});

async function boot(session) {
  S.user = session.user;
  try {
    S.me = await q(sb.rpc('whoami'));
  } catch { renderLogin('Ma\'lumotni yuklab bo\'lmadi'); return; }
  if (!S.me) {
    app.innerHTML = `<div class="login"><div class="login-card"><div class="mark">${esc(BRAND)}</div><h1>Ruxsat yo'q</h1><p class="sub">${esc(S.user.email)} jamoaga qo'shilmagan. Egasidan sizni qo'shishini so'rang.</p><button class="btn" id="lo">Chiqish</button></div></div>`;
    $('#lo').onclick = () => sb.auth.signOut();
    return;
  }
  S.role = S.me.role;
  await load();
  setInterval(() => { if (!document.hidden && !$('#modal:not(.hide)')) load(true); }, 60000);
  window.addEventListener('focus', () => { if (!$('#modal:not(.hide)')) load(true); });
}

async function load(quiet = false) {
  if (!S.me) return;
  try {
    const [sections, ideas, members] = await Promise.all([
      q(sb.from('sections').select('id,name,hint,sort').order('sort').order('created_at')),
      q(sb.from('ideas').select('id,section_id,body,link,links,notes,status,starred,created_by,created_at,updated_at,assignee,due_date,tags,images').order('created_at', { ascending: false })),
      q(sb.from('members').select('id,user_id,display_name,email,role,created_at').order('created_at')),
    ]);
    Object.assign(S, { sections, ideas, members });
  } catch { if (!quiet) return; }
  if (S.sec !== 'all' && S.sec !== 'none' && !S.sections.some(s => s.id === S.sec)) S.sec = 'all';
  if (quiet && document.activeElement?.closest('.composer, .head')) { renderSide(); renderList(); return; }
  render();
}

/* ---------------- render ---------------- */
function filtered({ ignoreStatus = false } = {}) {
  const s = S.search.trim().toLowerCase();
  return S.ideas.filter(i => {
    if (S.sec === 'none' ? i.section_id : (S.sec !== 'all' && i.section_id !== S.sec)) return false;
    if (S.starred && !i.starred) return false;
    if (!ignoreStatus) {
      if (S.status === 'active' ? i.status === 'archived' : (S.status !== 'all' && i.status !== S.status)) return false;
    }
    if (S.tag && !(i.tags || []).includes(S.tag)) return false;
    if (S.by && i.created_by !== S.by) return false;
    if (S.who === 'none' ? i.assignee : (S.who && i.assignee !== S.who)) return false;
    if (s && ![i.body, ...(i.links || []), ...(i.notes || []), tagStr(i.tags)].join('\n').toLowerCase().includes(s)) return false;
    return true;
  });
}

function render() {
  app.innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="brand">
        <div>
          <div class="who">${esc(BRAND)}</div>
          <div class="name">G'oyalar banki</div>
        </div>
      </div>
      <div class="nav-h">Bo'limlar</div>
      <nav class="nav" id="nav"></nav>
      <div class="side-foot">
        ${canManage() ? `<button id="team">Jamoa</button>` : `<span class="me">${esc(S.me.display_name || S.me.email)}</span>`}
        <button id="logout">Chiqish</button>
      </div>
    </aside>
    <main class="main">
      <div class="head">
        <div><h1 id="ttl"></h1><div class="hint" id="hint"></div></div>
        <div class="head-tools"><input class="search" id="search" placeholder="Qidirish" value="${esc(S.search)}"></div>
      </div>
      <div class="composer">
        <textarea id="cBody" rows="1" placeholder="Yangi g'oya… (birinchi qator — sarlavha)"></textarea>
        <div class="multi" data-k="link"></div>
        <div class="multi" data-k="note"></div>
        <div class="row">
          <select id="cSec"></select>
          <input class="ctags" id="cTags" placeholder="#teglar" maxlength="200">
          <button class="addm" data-add="link" type="button">+ Havola</button>
          <button class="addm" data-add="note" type="button">+ Eslatma</button>
          <button class="addm tpl" data-tpl="ssenariy" type="button" title="Hook / Asosiy qism / CTA">Ssenariy</button>
          <button class="addm tpl" data-tpl="barter" type="button" title="Barter uchun tayyor shablon">Barter</button>
          <span class="kbd">⌘ + Enter</span>
          <button class="btn dark" id="cAdd">Qo'shish</button>
        </div>
      </div>
      <div class="tabs" id="tabs"></div>
      <div class="tools" id="tools"></div>
      <div id="list"></div>
      <div class="mobile-foot">${canManage() ? `<button id="team2">Jamoa</button>` : '<span></span>'}<button id="logout2">Chiqish</button></div>
    </main>
  </div>`;

  [$('#team'), $('#team2')].forEach(b => b && (b.onclick = editTeam));
  $('#logout').onclick = $('#logout2').onclick = () => sb.auth.signOut();
  $('#search').oninput = e => { S.search = e.target.value; renderTabs(); renderList(); };
  const ta = $('#cBody');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  ta.oninput = grow;
  ta.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addIdea(); } };
  bindMulti($('.composer'), () => addIdea());
  $('#cAdd').onclick = addIdea;
  $('#cTags').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addIdea(); } };
  $('#cSec').onchange = e => { S.draftSec = e.target.value; localStorage.setItem('gb_sec', S.draftSec); };
  renderSide();
  renderList();
}

function renderSide() {
  const count = id => S.ideas.filter(i => i.status !== 'archived' && (id === 'all' || (id === 'none' ? !i.section_id : i.section_id === id))).length;
  const btn = (id, name) => `<button data-sec="${id}" class="${S.sec === id ? 'on' : ''}"><span>${esc(name)}</span><span class="cnt">${count(id)}</span></button>`;
  const noneN = count('none');
  $('#nav').innerHTML =
    btn('all', 'Hammasi') +
    S.sections.map(s => btn(s.id, s.name)).join('') +
    (noneN ? btn('none', "Bo'limsiz") : '') +
    (canManage() ? `<button class="add" id="secEdit"><span>${S.sections.length ? "Bo'limlarni sozlash" : "+ Bo'lim qo'shish"}</span></button>` : '');
  $('#nav').querySelectorAll('[data-sec]').forEach(b => b.onclick = () => {
    S.sec = b.dataset.sec;
    if (S.sec !== 'all' && S.sec !== 'none') { S.draftSec = S.sec; }
    renderSide(); renderList();
  });
  $('#secEdit')?.addEventListener('click', editSections);

  const cur = S.sections.find(s => s.id === S.sec);
  $('#ttl').textContent = cur ? cur.name : S.sec === 'none' ? "Bo'limsiz" : 'Hammasi';
  $('#hint').textContent = cur?.hint || (S.sec === 'all' ? 'Barcha bo\'limlardagi g\'oyalar' : '');

  const sel = $('#cSec');
  const want = S.sections.some(s => s.id === S.draftSec) ? S.draftSec : (S.sections[0]?.id || '');
  sel.innerHTML = `<option value="">Bo'limsiz</option>` + S.sections.map(s => `<option value="${s.id}" ${s.id === want ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  renderTabs();
}

function renderTabs() {
  const base = filtered({ ignoreStatus: true });
  const n = st => base.filter(i => st === 'active' ? i.status !== 'archived' : i.status === st).length;
  const tab = (st, name) => `<button data-st="${st}" class="${S.status === st ? 'on' : ''}">${name}<span class="n">${n(st)}</span></button>`;
  $('#tabs').innerHTML = tab('active', 'Faol') + tab('new', 'Yangi') + tab('doing', 'Ishda') + tab('done', 'Bajarildi') + tab('archived', 'Arxiv') +
    `<button class="star ${S.starred ? 'on' : ''}" id="starF">★ Muhim</button>`;
  $('#tabs').querySelectorAll('[data-st]').forEach(b => b.onclick = () => { S.status = b.dataset.st; renderTabs(); renderList(); });
  $('#starF').onclick = () => { S.starred = !S.starred; renderTabs(); renderList(); };
  renderTools();
}

function renderTools() {
  const el = $('#tools'); if (!el) return;
  const tags = {};
  S.ideas.forEach(i => i.status !== 'archived' && (i.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
  if (S.tag && !tags[S.tag]) tags[S.tag] = 0;
  const tagList = Object.entries(tags).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const creators = [...new Set(S.ideas.map(i => i.created_by).filter(Boolean))];
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  el.innerHTML = `
    <div class="trow">
      <div class="seg" role="group" aria-label="Ko'rinish">
        <button data-view="list" class="${S.view === 'list' ? 'on' : ''}">Ro'yxat</button>
        <button data-view="kanban" class="${S.view === 'kanban' ? 'on' : ''}">Kanban</button>
      </div>
      <select class="fsel ${S.by ? 'on' : ''}" id="fBy" title="Kim qo'shgan">${opt('', "Kim qo'shgan: hammasi", S.by)}${creators.map(u => opt(u, author(u), S.by)).join('')}</select>
      <select class="fsel ${S.who ? 'on' : ''}" id="fWho" title="Mas'ul">${opt('', "Mas'ul: hammasi", S.who)}${S.members.map(m => opt(m.id, m.display_name || m.email, S.who)).join('')}${opt('none', "Mas'ulsiz", S.who)}</select>
      <span class="grow"></span>
      <button class="tbtn" id="cpAll" title="Ko'rinib turgan g'oyalarni matn qilib nusxalash">Nusxa</button>
      <button class="tbtn" id="pdfAll" title="Ko'rinib turgan g'oyalarni PDF qilish">PDF</button>
    </div>
    ${tagList.length ? `<div class="chips">${tagList.map(([t, n]) => `<button class="chip ${S.tag === t ? 'on' : ''}" data-tag="${esc(t)}">#${esc(t)}${n ? `<span>${n}</span>` : ''}</button>`).join('')}</div>` : ''}`;
  el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { S.view = b.dataset.view; localStorage.setItem('gb_view', S.view); renderTabs(); renderList(); });
  $('#fBy').onchange = e => { S.by = e.target.value; renderTabs(); renderList(); };
  $('#fWho').onchange = e => { S.who = e.target.value; renderTabs(); renderList(); };
  el.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { S.tag = S.tag === b.dataset.tag ? '' : b.dataset.tag; renderTabs(); renderList(); });
  const visible = () => S.view === 'kanban' ? filtered({ ignoreStatus: true }).filter(i => i.status !== 'archived') : filtered();
  $('#cpAll').onclick = () => {
    const items = visible(); if (!items.length) { toast("Nusxalash uchun g'oya yo'q", true); return; }
    copyText(items.map(ideaText).join('\n\n— — —\n\n'), `${items.length} ta g'oya nusxalandi`);
  };
  $('#pdfAll').onclick = () => {
    const items = visible(); if (!items.length) { toast("PDF uchun g'oya yo'q", true); return; }
    printIdeas(items, $('#ttl').textContent + (S.tag ? ' · #' + S.tag : ''));
  };
}

function renderList() {
  const items = filtered();
  const list = $('#list');
  if (!S.sections.length && !S.ideas.length) {
    list.innerHTML = `<div class="empty"><div class="big">Bo'limlar hali yo'q</div><div>Barter, Target, Ssenariy, Karusel, Sotuv va boshqa bo'limlar bilan boshlang.</div>
      ${canManage() ? `<button class="btn dark" id="seed">Tayyor bo'limlarni qo'shish</button>` : '<div style="margin-top:8px">Administrator bo\'limlarni qo\'shadi.</div>'}</div>`;
    $('#seed')?.addEventListener('click', seedSections);
    return;
  }
  if (S.view === 'kanban') { renderKanban(list); return; }
  if (!items.length) {
    const searching = S.search || S.starred || S.status !== 'active' || S.tag || S.by || S.who;
    list.innerHTML = `<div class="empty"><div class="big">${searching ? 'Hech narsa topilmadi' : "Bu yerda hali g'oya yo'q"}</div><div>${searching ? 'Filtrni o\'zgartirib ko\'ring.' : 'Birinchi fikrni yuqoridagi maydonga yozing.'}</div></div>`;
    return;
  }
  list.innerHTML = `<div class="grid">${items.map(i => card(i)).join('')}</div>`;
  list.querySelectorAll('.card').forEach(c => c.onclick = e => {
    if (e.target.closest('a')) return;
    if (e.target.closest('.starb')) { toggleStar(c.dataset.id); return; }
    editIdea(c.dataset.id);
  });
}

function card(i, compact = false) {
  const { title, rest } = splitIdea(i.body);
  const urls = (i.links || []).map(safeUrl).filter(Boolean);
  const notes = i.notes || [];
  const showSec = S.sec === 'all' && i.section_id;
  const who = memberName(i.assignee), imgs = (i.images || []).length;
  const badges = [
    who ? `<span class="bdg who" title="Mas'ul">${esc(who)}</span>` : '',
    i.due_date ? `<span class="bdg due ${isOverdue(i) ? 'overdue' : ''}" title="${isOverdue(i) ? "Muddati o'tgan" : 'Muddat'}">${isOverdue(i) ? '⚠ ' : ''}${esc(fmtDue(i.due_date))}</span>` : '',
    imgs ? `<span class="bdg" title="Rasmlar">🖼 ${imgs}</span>` : '',
  ].join('');
  return `<article class="card ${i.status === 'done' || i.status === 'archived' ? 'done' : ''} ${isOverdue(i) ? 'late' : ''}" data-id="${i.id}" ${compact ? 'draggable="true"' : ''}>
    <button class="starb ${i.starred ? 'on' : ''}" title="Muhim">${i.starred ? '★' : '☆'}</button>
    ${showSec ? `<div class="sec">${esc(secName(i.section_id))}</div>` : ''}
    <h3 class="title">${esc(title)}</h3>
    ${rest && !compact ? `<div class="body">${esc(rest)}</div>` : ''}
    ${notes.length && !compact ? `<div class="cnote"><span class="nk">Eslatma${notes.length > 1 ? ` · ${notes.length}` : ''}</span>${esc(notes[0])}</div>` : ''}
    ${urls.length && !compact ? `<div class="lnks">${urls.slice(0, 4).map(u => `<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(u))}</a>`).join('')}${urls.length > 4 ? `<span class="more">+${urls.length - 4}</span>` : ''}</div>` : ''}
    ${(i.tags || []).length ? `<div class="ctags2">${i.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
    ${badges ? `<div class="bdgs">${badges}</div>` : ''}
    <div class="meta"><span>${esc(author(i.created_by))} · ${fmtDate(i.created_at)}</span>${compact ? '' : `<span class="pill ${i.status}">${STATUS[i.status]}</span>`}</div>
  </article>`;
}

function renderKanban(list) {
  const items = filtered({ ignoreStatus: true });
  const cols = [['new', 'Yangi'], ['doing', 'Ishda'], ['done', 'Bajarildi']];
  list.innerHTML = `<div class="kanban">${cols.map(([st, name]) => {
    const its = items.filter(i => i.status === st);
    return `<div class="kcol" data-st="${st}"><div class="khead"><span>${name}</span><span class="n">${its.length}</span></div><div class="kbody">${its.map(i => card(i, true)).join('') || '<div class="kempty">Bu yerga torting</div>'}</div></div>`;
  }).join('')}</div>`;
  list.querySelectorAll('.card').forEach(c => {
    c.onclick = e => {
      if (e.target.closest('.starb')) { toggleStar(c.dataset.id); return; }
      editIdea(c.dataset.id);
    };
    c.ondragstart = e => { e.dataTransfer.setData('text/plain', c.dataset.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); };
    c.ondragend = () => { c.classList.remove('dragging'); list.querySelectorAll('.kcol').forEach(k => k.classList.remove('over')); };
  });
  list.querySelectorAll('.kcol').forEach(col => {
    col.ondragover = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.classList.add('over'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = e => { e.preventDefault(); col.classList.remove('over'); setStatus(e.dataTransfer.getData('text/plain'), col.dataset.st); };
  });
}

async function setStatus(id, st) {
  const i = S.ideas.find(x => x.id === id); if (!i || i.status === st) return;
  const old = i.status; i.status = st; renderTabs(); renderList();
  try { await q(sb.from('ideas').update({ status: st }).eq('id', id), `${STATUS[st]} — o'tkazildi`); }
  catch { i.status = old; renderTabs(); renderList(); }
}

/* ---------------- actions ---------------- */
let adding = false;
async function addIdea() {
  if (adding) return;
  const ta = $('#cBody'), body = ta.value.trim();
  if (!body) { ta.focus(); return; }
  if (body.length > 5000) { toast('Matn juda uzun (5000 belgigacha)', true); return; }
  adding = true; $('#cAdd').disabled = true;
  try {
    const { links, notes } = readMulti($('.composer'));
    const row = await q(sb.from('ideas').insert({ section_id: $('#cSec').value || null, body, links, notes, tags: parseTags($('#cTags').value) }).select().single(), "G'oya qo'shildi");
    S.ideas.unshift(row);
    ta.value = ''; $('#cTags').value = ''; ta.style.height = 'auto'; document.querySelectorAll('.composer .multi').forEach(x => { x.innerHTML = ''; });
    if (S.status !== 'active' && S.status !== 'new' && S.status !== 'all') S.status = 'active';
    renderSide(); renderList(); ta.focus();
  } catch { /* toast ko'rsatildi */ }
  adding = false; const b = $('#cAdd'); if (b) b.disabled = false;
}

async function toggleStar(id) {
  const i = S.ideas.find(x => x.id === id); if (!i) return;
  i.starred = !i.starred; renderList();
  try { await q(sb.from('ideas').update({ starred: i.starred }).eq('id', id)); }
  catch { i.starred = !i.starred; renderList(); }
}

function modal(html, bind) {
  const m = $('#modal');
  m.innerHTML = `<div class="box">${html}</div>`;
  m.classList.remove('hide');
  const close = () => { m.classList.add('hide'); m.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  m.onclick = e => { if (e.target === m) close(); };
  bind(m, close);
}

const ACT = {
  created: () => "g'oya qo'shdi",
  status: d => 'holat: ' + (STATUS[d] || d),
  assignee: d => d ? "mas'ul: " + d : "mas'ulni olib tashladi",
  due: d => d ? 'muddat: ' + fmtDue(d) : 'muddatni olib tashladi',
  section: d => d ? "bo'lim: " + d : "bo'limsiz qildi",
  edited: () => 'tahrirladi',
  comment: d => 'izoh: ' + (d || ''),
};

function editIdea(id) {
  const i = S.ideas.find(x => x.id === id); if (!i) return;
  const canDel = i.created_by === me() || canManage();
  modal(`
    <h2>G'oya</h2>
    <label>Matn</label><textarea class="inp" id="eBody">${esc(i.body)}</textarea>
    <div class="two">
      <div><label>Bo'lim</label><select class="inp" id="eSec"><option value="">Bo'limsiz</option>${S.sections.map(s => `<option value="${s.id}" ${s.id === i.section_id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div><label>Holat</label><select class="inp" id="eSt">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === i.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    </div>
    <div class="two">
      <div><label>Mas'ul</label><select class="inp" id="eWho"><option value="">Belgilanmagan</option>${S.members.map(m => `<option value="${m.id}" ${m.id === i.assignee ? 'selected' : ''}>${esc(m.display_name || m.email)}</option>`).join('')}</select></div>
      <div><label>Muddat ${isOverdue(i) ? `<span class="overdue-t">muddati o'tgan</span>` : ''}</label><input class="inp" type="date" id="eDue" value="${esc(i.due_date || '')}"></div>
    </div>
    <label>Teglar <span class="sub">vergul yoki bo'sh joy bilan: #reels #barter</span></label>
    <input class="inp" id="eTags" value="${esc(tagStr(i.tags))}" maxlength="400" placeholder="#reels #barter">
    <div class="mhead"><label>Havolalar</label><button class="addm" data-add="link" type="button">+ Havola</button></div>
    <div class="multi" data-k="link">${(i.links || []).map(v => multiRow('link', v)).join('')}</div>
    <div class="mhead"><label>Eslatmalar <span class="sub">ssenariy, qisqa g'oya, matn</span></label>
      <span class="mbtns"><button class="addm tpl" data-tpl="ssenariy" type="button">Ssenariy</button><button class="addm tpl" data-tpl="barter" type="button">Barter</button><button class="addm" data-add="note" type="button">+ Eslatma</button></span></div>
    <div class="multi" data-k="note">${(i.notes || []).map(v => multiRow('note', v)).join('')}</div>
    <div class="mhead"><label>Rasmlar <span class="sub">skrinshot, referens · 5 MB gacha</span></label>
      <label class="addm upl">+ Rasm<input type="file" id="eImg" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden></label></div>
    <div class="thumbs" id="eThumbs"></div>
    <div class="acts">
      ${canDel ? `<button class="btn danger left" id="eDel">O'chirish</button>` : ''}
      <button class="btn ghost" id="eCopy" title="Matn qilib nusxalash">Nusxa</button>
      <button class="btn ghost" id="ePdf">PDF</button>
      <button class="btn ghost" id="eCancel">Bekor</button>
      <button class="btn dark" id="eSave">Saqlash</button>
    </div>
    <div class="comments">
      <label>Izohlar</label>
      <div id="eCm" class="cmlist"><div class="note">Yuklanmoqda…</div></div>
      <div class="cmadd"><textarea class="inp" id="eCmBody" rows="2" maxlength="2000" placeholder="Izoh yozing… (⌘ + Enter)"></textarea><button class="btn" id="eCmAdd">Yuborish</button></div>
    </div>
    <details class="hist" id="eHist"><summary>Tarix</summary><div id="eHistL"><div class="note">Yuklanmoqda…</div></div></details>
    <div class="note">${esc(author(i.created_by))} · ${fmtDate(i.created_at)}${i.updated_at && i.updated_at !== i.created_at ? ` · tahrir: ${fmtDate(i.updated_at)}` : ''}</div>`, (m, close) => {
    m.querySelector('#eCancel').onclick = close;
    bindMulti(m, () => m.querySelector('#eSave').click());
    m.querySelector('#eBody').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) m.querySelector('#eSave').click(); };
    m.querySelector('#eCopy').onclick = () => copyText(ideaText(i), "G'oya nusxalandi");
    m.querySelector('#ePdf').onclick = () => printIdeas([i], splitIdea(i.body).title);
    m.querySelector('#eSave').onclick = async e => {
      const body = m.querySelector('#eBody').value.trim();
      if (!body) { toast("Matn bo'sh bo'lmasin", true); return; }
      e.target.disabled = true;
      try {
        const row = await q(sb.from('ideas').update({
          body, section_id: m.querySelector('#eSec').value || null, status: m.querySelector('#eSt').value,
          assignee: m.querySelector('#eWho').value || null, due_date: m.querySelector('#eDue').value || null,
          tags: parseTags(m.querySelector('#eTags').value), ...readMulti(m),
        }).eq('id', id).select().single(), 'Saqlandi');
        Object.assign(i, row); close(); renderSide(); renderList();
      } catch { e.target.disabled = false; }
    };
    m.querySelector('#eDel')?.addEventListener('click', async e => {
      if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Rostdan o\'chirilsinmi?'; return; }
      e.target.disabled = true;
      try {
        await q(sb.from('ideas').delete().eq('id', id), "O'chirildi");
        S.ideas = S.ideas.filter(x => x.id !== id); close(); renderSide(); renderList();
      } catch { e.target.disabled = false; }
    });

    /* rasmlar */
    const thumbs = m.querySelector('#eThumbs');
    const drawImgs = async () => {
      const paths = i.images || [];
      if (!paths.length) { thumbs.innerHTML = ''; return; }
      let urls = {};
      try {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
        if (error) throw error;
        (data || []).forEach(d => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
      } catch { /* rasm ochilmasa — faqat nomi */ }
      thumbs.innerHTML = paths.map(pth => `<div class="th">${urls[pth] ? `<a href="${esc(urls[pth])}" target="_blank" rel="noopener"><img src="${esc(urls[pth])}" alt=""></a>` : `<span class="noimg">🖼</span>`}<button class="x" data-rm="${esc(pth)}" type="button" title="Olib tashlash">✕</button></div>`).join('');
    };
    drawImgs();
    const saveImgs = async next => {
      const row = await q(sb.from('ideas').update({ images: next }).eq('id', id).select('images,updated_at').single());
      Object.assign(i, row); renderList();
    };
    m.querySelector('#eImg').onchange = async e => {
      const files = [...e.target.files]; e.target.value = '';
      if (!files.length) return;
      if ((i.images || []).length + files.length > 12) { toast("Ko'pi bilan 12 ta rasm", true); return; }
      const added = [];
      for (const f of files) {
        if (f.size > 5 * 1024 * 1024) { toast(`${f.name}: 5 MB dan katta`, true); continue; }
        const safe = f.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || 'rasm';
        const path = `${id}/${Date.now()}-${safe}`;
        try {
          const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
          if (error) throw error;
          added.push(path);
        } catch { toast('Rasm yuklash hozir ishlamayapti', true); break; }
      }
      if (!added.length) return;
      try { await saveImgs([...(i.images || []), ...added]); toast('Rasm qo\'shildi'); drawImgs(); } catch { /* toast */ }
    };
    thumbs.onclick = async e => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const pth = b.dataset.rm;
      try {
        await saveImgs((i.images || []).filter(x => x !== pth));
        sb.storage.from(BUCKET).remove([pth]).catch(() => {});
        drawImgs();
      } catch { /* toast */ }
    };

    /* izohlar */
    const cm = m.querySelector('#eCm');
    const drawCm = async () => {
      try {
        const rows = await q(sb.from('idea_comments').select('id,author,body,created_at').eq('idea_id', id).order('created_at'));
        cm.innerHTML = rows.length ? rows.map(c => `<div class="cm"><div class="cmh"><b>${esc(author(c.author))}</b> · ${fmtDate(c.created_at)}${c.author === me() || canManage() ? `<button class="x" data-cdel="${c.id}" type="button" title="O'chirish">✕</button>` : ''}</div><div class="cmb">${esc(c.body)}</div></div>`).join('') : '<div class="note">Hali izoh yo\'q</div>';
      } catch { cm.innerHTML = '<div class="note">Izohlarni yuklab bo\'lmadi</div>'; }
    };
    drawCm();
    const cmBody = m.querySelector('#eCmBody');
    const sendCm = async () => {
      const body = cmBody.value.trim(); if (!body) { cmBody.focus(); return; }
      const btn = m.querySelector('#eCmAdd'); btn.disabled = true;
      try { await q(sb.from('idea_comments').insert({ idea_id: id, body })); cmBody.value = ''; await drawCm(); hist.dataset.ok = ''; if (hist.open) drawHist(); }
      catch { /* toast */ }
      btn.disabled = false;
    };
    m.querySelector('#eCmAdd').onclick = sendCm;
    cmBody.onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); sendCm(); } };
    cm.onclick = async e => {
      const b = e.target.closest('[data-cdel]'); if (!b) return;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'O\'chirilsinmi?'; return; }
      try { await q(sb.from('idea_comments').delete().eq('id', b.dataset.cdel), "Izoh o'chirildi"); drawCm(); } catch { /* toast */ }
    };

    /* tarix */
    const hist = m.querySelector('#eHist');
    const drawHist = async () => {
      const box = m.querySelector('#eHistL');
      try {
        const rows = await q(sb.from('idea_activity').select('actor,action,detail,created_at').eq('idea_id', id).order('created_at', { ascending: false }).limit(50));
        box.innerHTML = rows.length ? rows.map(r => `<div class="hrow"><span>${esc(fmtDate(r.created_at))}</span><b>${esc(author(r.actor))}</b> ${esc((ACT[r.action] || (() => r.action))(r.detail))}</div>`).join('') : '<div class="note">Tarix bo\'sh</div>';
        hist.dataset.ok = '1';
      } catch { box.innerHTML = '<div class="note">Tarixni yuklab bo\'lmadi</div>'; }
    };
    hist.ontoggle = () => { if (hist.open && !hist.dataset.ok) drawHist(); };

    setTimeout(() => m.querySelector('#eBody').focus(), 30);
  });
}

async function seedSections() {
  try {
    await q(sb.from('sections').insert(DEFAULT_SECTIONS.map(([name, hint], k) => ({ name, hint, sort: k + 1 }))), "Bo'limlar qo'shildi");
    await load();
  } catch { /* */ }
}

function editSections() {
  let rows = S.sections.map(s => ({ ...s }));
  const draw = m => {
    m.querySelector('#rows').innerHTML = rows.map((s, k) => `
      <div class="secrow" data-k="${k}">
        <input class="inp nm" value="${esc(s.name)}" maxlength="40" placeholder="Nomi">
        <input class="inp ht" value="${esc(s.hint || '')}" maxlength="120" placeholder="Izoh">
        <button class="mv" data-mv="-1" title="Yuqoriga">↑</button>
        <button class="mv" data-mv="1" title="Pastga">↓</button>
        <button class="mv" data-del title="O'chirish">✕</button>
      </div>`).join('') || '<div class="note">Bo\'lim yo\'q</div>';
    m.querySelectorAll('.secrow').forEach(r => {
      const k = +r.dataset.k;
      r.querySelector('.nm').oninput = e => rows[k].name = e.target.value;
      r.querySelector('.ht').oninput = e => rows[k].hint = e.target.value;
      r.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
        const j = k + +b.dataset.mv; if (j < 0 || j >= rows.length) return;
        [rows[k], rows[j]] = [rows[j], rows[k]]; draw(m);
      });
      r.querySelector('[data-del]').onclick = () => {
        const n = rows[k].id ? S.ideas.filter(i => i.section_id === rows[k].id).length : 0;
        if (n && !confirm(`"${rows[k].name}" bo'limida ${n} ta g'oya bor. Ular "Bo'limsiz"ga o'tadi. O'chirilsinmi?`)) return;
        rows.splice(k, 1); draw(m);
      };
    });
  };
  modal(`
    <h2>Bo'limlar</h2>
    <div id="rows"></div>
    <button class="btn ghost" id="sAdd" style="margin-top:10px">+ Yangi bo'lim</button>
    <div class="acts"><button class="btn ghost" id="sCancel">Bekor</button><button class="btn dark" id="sSave">Saqlash</button></div>`,
  (m, close) => {
    draw(m);
    m.querySelector('#sAdd').onclick = () => { rows.push({ name: '', hint: '' }); draw(m); m.querySelector('.secrow:last-child .nm')?.focus(); };
    m.querySelector('#sCancel').onclick = close;
    m.querySelector('#sSave').onclick = async e => {
      rows = rows.map(r => ({ ...r, name: (r.name || '').trim(), hint: (r.hint || '').trim() || null }));
      if (rows.some(r => !r.name)) { toast("Bo'lim nomi bo'sh bo'lmasin", true); return; }
      e.target.disabled = true;
      try {
        const keep = new Set(rows.filter(r => r.id).map(r => r.id));
        const gone = S.sections.filter(s => !keep.has(s.id)).map(s => s.id);
        if (gone.length) await q(sb.from('sections').delete().in('id', gone));
        for (const [k, r] of rows.entries()) {
          const old = S.sections.find(s => s.id === r.id);
          if (!r.id) await q(sb.from('sections').insert({ name: r.name, hint: r.hint, sort: k + 1 }));
          else if (old.name !== r.name || (old.hint || null) !== r.hint || old.sort !== k + 1)
            await q(sb.from('sections').update({ name: r.name, hint: r.hint, sort: k + 1 }).eq('id', r.id));
        }
        toast('Saqlandi'); close(); await load();
      } catch { e.target.disabled = false; }
    };
  });
}

/* ---------------- jamoa (faqat ega) ---------------- */
function editTeam() {
  const draw = m => {
    m.querySelector('#mrows').innerHTML = S.members.map(x => `
      <div class="mrow" data-id="${x.id}">
        <div class="mwho"><b>${esc(x.display_name || x.email)}</b><span>${esc(x.email)} · ${x.user_id ? 'kirgan' : 'hali kirmagan'}</span></div>
        <select class="inp role" ${x.user_id === me() ? 'disabled' : ''}><option value="member" ${x.role === 'member' ? 'selected' : ''}>A'zo</option><option value="owner" ${x.role === 'owner' ? 'selected' : ''}>Ega</option></select>
        ${x.user_id === me() ? '<span class="mv" style="visibility:hidden">✕</span>' : `<button class="mv" data-rm title="Olib tashlash">✕</button>`}
      </div>`).join('');
    m.querySelectorAll('.mrow').forEach(r => {
      const x = S.members.find(y => y.id === r.dataset.id);
      r.querySelector('.role').onchange = async e => {
        try { await q(sb.from('members').update({ role: e.target.value }).eq('id', x.id), 'Saqlandi'); x.role = e.target.value; }
        catch { e.target.value = x.role; }
      };
      r.querySelector('[data-rm]')?.addEventListener('click', async e => {
        if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = '?'; e.target.title = 'Yana bosing — olib tashlanadi'; return; }
        try { await q(sb.from('members').delete().eq('id', x.id), 'Olib tashlandi'); S.members = S.members.filter(y => y.id !== x.id); draw(m); } catch { /* */ }
      });
    });
  };
  modal(`
    <h2>Jamoa</h2>
    <div class="note" style="margin:0 0 12px">Odamni emaili bilan qo'shing. U shu sahifada «Birinchi marta? Parol o'rnatish» orqali o'z parolini qo'yadi.</div>
    <div id="mrows"></div>
    <div class="two" style="margin-top:14px">
      <div><label>Email</label><input class="inp" id="mEmail" type="email" placeholder="ism@email.uz"></div>
      <div><label>Ismi</label><input class="inp" id="mName" maxlength="60" placeholder="Masalan: Madina (SMM)"></div>
    </div>
    <div class="acts"><button class="btn ghost" id="mClose">Yopish</button><button class="btn dark" id="mAdd">Qo'shish</button></div>`,
  (m, close) => {
    draw(m);
    m.querySelector('#mClose').onclick = close;
    m.querySelector('#mAdd').onclick = async e => {
      const email = m.querySelector('#mEmail').value.trim().toLowerCase(), display_name = m.querySelector('#mName').value.trim() || null;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("Email noto'g'ri", true); return; }
      if (S.members.some(x => x.email === email)) { toast("Bu email allaqachon ro'yxatda", true); return; }
      e.target.disabled = true;
      try {
        const row = await q(sb.from('members').insert({ email, display_name, role: 'member' }).select('id,user_id,display_name,email,role,created_at').single(), "Qo'shildi");
        S.members.push(row); m.querySelector('#mEmail').value = ''; m.querySelector('#mName').value = ''; draw(m);
      } catch { /* */ }
      e.target.disabled = false;
    };
  });
}
