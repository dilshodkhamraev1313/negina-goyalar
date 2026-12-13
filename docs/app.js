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
};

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

/* bir nechta havola / eslatma maydonlari */
const LIM = { link: 20, note: 30 };
function multiRow(k, v = '') {
  return k === 'link'
    ? `<div class="mrow2"><input class="inp" data-v placeholder="Havola: bloger sahifasi, referens…" value="${esc(v)}" maxlength="500"><button class="x" data-x type="button" title="Olib tashlash">✕</button></div>`
    : `<div class="mrow2"><textarea class="inp" data-v rows="3" placeholder="Eslatma: ssenariy, qisqa g'oya…" maxlength="10000">${esc(v)}</textarea><button class="x" data-x type="button" title="Olib tashlash">✕</button></div>`;
}
function bindMulti(root, submit) {
  root.addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const k = add.dataset.add, box = root.querySelector(`.multi[data-k="${k}"]`);
      if (box.children.length >= LIM[k]) { toast(`Ko'pi bilan ${LIM[k]} ta`, true); return; }
      box.insertAdjacentHTML('beforeend', multiRow(k));
      box.lastElementChild.querySelector('[data-v]').focus();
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
      q(sb.from('ideas').select('id,section_id,body,link,links,notes,status,starred,created_by,created_at,updated_at').order('created_at', { ascending: false })),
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
    if (s && ![i.body, ...(i.links || []), ...(i.notes || [])].join('\n').toLowerCase().includes(s)) return false;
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
          <button class="addm" data-add="link" type="button">+ Havola</button>
          <button class="addm" data-add="note" type="button">+ Eslatma</button>
          <span class="kbd">⌘ + Enter</span>
          <button class="btn dark" id="cAdd">Qo'shish</button>
        </div>
      </div>
      <div class="tabs" id="tabs"></div>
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
  if (!items.length) {
    const searching = S.search || S.starred || S.status !== 'active';
    list.innerHTML = `<div class="empty"><div class="big">${searching ? 'Hech narsa topilmadi' : "Bu yerda hali g'oya yo'q"}</div><div>${searching ? 'Filtrni o\'zgartirib ko\'ring.' : 'Birinchi fikrni yuqoridagi maydonga yozing.'}</div></div>`;
    return;
  }
  list.innerHTML = `<div class="grid">${items.map(card).join('')}</div>`;
  list.querySelectorAll('.card').forEach(c => c.onclick = e => {
    if (e.target.closest('a')) return;
    if (e.target.closest('.starb')) { toggleStar(c.dataset.id); return; }
    editIdea(c.dataset.id);
  });
}

function card(i) {
  const { title, rest } = splitIdea(i.body);
  const urls = (i.links || []).map(safeUrl).filter(Boolean);
  const notes = i.notes || [];
  const showSec = S.sec === 'all' && i.section_id;
  return `<article class="card ${i.status === 'done' || i.status === 'archived' ? 'done' : ''}" data-id="${i.id}">
    <button class="starb ${i.starred ? 'on' : ''}" title="Muhim">${i.starred ? '★' : '☆'}</button>
    ${showSec ? `<div class="sec">${esc(secName(i.section_id))}</div>` : ''}
    <h3 class="title">${esc(title)}</h3>
    ${rest ? `<div class="body">${esc(rest)}</div>` : ''}
    ${notes.length ? `<div class="cnote"><span class="nk">Eslatma${notes.length > 1 ? ` · ${notes.length}` : ''}</span>${esc(notes[0])}</div>` : ''}
    ${urls.length ? `<div class="lnks">${urls.slice(0, 4).map(u => `<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(shortUrl(u))}</a>`).join('')}${urls.length > 4 ? `<span class="more">+${urls.length - 4}</span>` : ''}</div>` : ''}
    <div class="meta"><span>${esc(author(i.created_by))} · ${fmtDate(i.created_at)}</span><span class="pill ${i.status}">${STATUS[i.status]}</span></div>
  </article>`;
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
    const row = await q(sb.from('ideas').insert({ section_id: $('#cSec').value || null, body, links, notes }).select().single(), "G'oya qo'shildi");
    S.ideas.unshift(row);
    ta.value = ''; ta.style.height = 'auto'; document.querySelectorAll('.composer .multi').forEach(x => { x.innerHTML = ''; });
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
    <div class="mhead"><label>Havolalar</label><button class="addm" data-add="link" type="button">+ Havola</button></div>
    <div class="multi" data-k="link">${(i.links || []).map(v => multiRow('link', v)).join('')}</div>
    <div class="mhead"><label>Eslatmalar <span class="sub">ssenariy, qisqa g'oya, matn</span></label><button class="addm" data-add="note" type="button">+ Eslatma</button></div>
    <div class="multi" data-k="note">${(i.notes || []).map(v => multiRow('note', v)).join('')}</div>
    <div class="note">${esc(author(i.created_by))} · ${fmtDate(i.created_at)}${i.updated_at && i.updated_at !== i.created_at ? ` · tahrir: ${fmtDate(i.updated_at)}` : ''}</div>
    <div class="acts">
      ${canDel ? `<button class="btn danger left" id="eDel">O'chirish</button>` : ''}
      <button class="btn ghost" id="eCancel">Bekor</button>
      <button class="btn dark" id="eSave">Saqlash</button>
    </div>`, (m, close) => {
    m.querySelector('#eCancel').onclick = close;
    bindMulti(m, () => m.querySelector('#eSave').click());
    m.querySelector('#eBody').onkeydown = e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) m.querySelector('#eSave').click(); };
    m.querySelector('#eSave').onclick = async e => {
      const body = m.querySelector('#eBody').value.trim();
      if (!body) { toast("Matn bo'sh bo'lmasin", true); return; }
      e.target.disabled = true;
      try {
        const row = await q(sb.from('ideas').update({ body, section_id: m.querySelector('#eSec').value || null, status: m.querySelector('#eSt').value, ...readMulti(m) }).eq('id', id).select().single(), 'Saqlandi');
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
