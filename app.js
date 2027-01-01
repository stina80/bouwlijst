/* Bouwlijst · klikbare takenlijst per figuur, met Supabase als database.
   Rollen: owner (alles), crew (melden + foto's), viewer (alleen lezen). */
(() => {
const CFG = window.BOUWLIJST || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct = (d, n) => n ? Math.round(d / n * 100) : 0;
const num = x => x.toLocaleString('nl-NL', {maximumFractionDigits: 1});
const RM = matchMedia('(prefers-reduced-motion:reduce)');
const BUCKET = 'bouwlijst';
const I_ED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const I_AL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20L12 3ZM12 10v4M12 17.2v.1"/></svg>';
const I_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
const I_NOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v12l-6 6H5z"/><path d="M13 21v-6h6M8 8h8M8 12h5"/></svg>';
const I_HALF = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg>';
const I_CHK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const I_CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';

/* ---------- staat ---------- */
let sb = null, me = null, live = false, loaded = false;
let META = {}, TAGS = {}, FIGS = [], byId = {}, DRAW = null, drawUrl = '';
let tasks = [], rev = {}, members = [], memList = [], msgs = [], tph = [], openT = null;
let lastRead = 0, mto = new Set();
try { lastRead = +localStorage.getItem('bouwlijst-read') || 0 } catch (e) {}
let sel = '', tagF = '', stF = '', hideDone = false, pf = '', upFor = null;
const urls = {};      /* foto-pad -> tijdelijke url */
try { pf = localStorage.getItem('bouwlijst-pf') || '' } catch (e) {}
const ALL = {id: 'alles', n: 0, name: 'Alle figuren', blurb: 'Alle taken van de hele wagen. Filter op soort werk, bijvoorbeeld Inkoop voor je boodschappenlijst.'};
const W = () => META.w || 1326, H = () => META.h || 529;
const dbox = () => DRAW && Array.isArray(DRAW.box) && DRAW.box.length === 4 ? DRAW.box : [0, 0, W(), H()];

const myPerms = () => !me ? [] : Array.isArray(me.perms) ? me.perms : me.role === 'owner' ? ['admin'] : me.role === 'crew' ? ['melden', 'checken'] : [];
const has = p => myPerms().includes('admin') || myPerms().includes(p);
const isOwner = () => has('admin');
const canMark = () => has('melden'), canChk = () => has('checken'), canEdit = () => has('taken');
const tagOf = t => Object.hasOwn(TAGS, t) ? TAGS[t] : {l: 'Overig', c: '#8a8a8a'};
const nameOf = id => (members.find(m => m.id === id) || {}).name || '';
const isPend = t => !t.done && Object.hasOwn(rev, t.id);
const stOf = t => t.done ? 'done' : isPend(t) ? 'pend' : t.started_at ? 'bezig' : 'todo';
const ST_L = {todo: 'Te doen', bezig: 'Bezig', pend: 'Wacht op check', done: 'Klaar'};
const myReport = t => isPend(t) && me && rev[t.id].member_id === me.id;
const isUrg = t => !!t.urgent && !t.done;
const canTodo = t => canEdit() || (!t.done && canMark() && (!isPend(t) || myReport(t)) && (!t.started_by || t.started_by === me.id));
const canCheck = t => isPend(t) && canChk() && !myReport(t);
let KIDS = {}, PARENT = {};
const list = id => id === 'alles' ? tasks : KIDS[id] ? tasks.filter(t => t.fig === id || KIDS[id].includes(t.fig)) : tasks.filter(t => t.fig === id);
const blockOfSel = () => KIDS[sel] ? sel : PARENT[sel] || '';
const polys = f => String(f.poly || '').split('|').map(x => x.trim()).filter(Boolean);
const area = f => f.box ? f.box[2] * f.box[3] : 0;
const photosOf = t => { const r = isPend(t) ? rev[t.id] : null; return [...(t.photo ? [{path: t.photo, lab: 'Foto bij afvinken'}] : []), ...(r && r.photo ? [{path: r.photo, lab: 'Foto bij melding'}] : []), ...tph.filter(p => p.task_id === t.id)] };
const noteKid = f => !!(PARENT[f.id] && byId[PARENT[f.id]] && byId[PARENT[f.id]].note);
const cnt = a => [a.filter(t => t.done).length, a.length, a.filter(isPend).length];
/* Iedereen kan een taak toegewezen krijgen, ook wie alleen mag kijken. */
const byName = a => [...a].sort((x, y) => x.name.localeCompare(y.name, 'nl', {sensitivity: 'base'}));
const byPerson = t => !pf || (pf === '-' ? !t.who : t.who === pf);
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()) };
const deadline = () => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(META.deadline || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null };
const daysLeft = () => { const d = deadline(); return d ? Math.max(0, Math.round((d - today()) / 864e5)) : 0 };
const fmtDate = d => { d = d instanceof Date ? d : new Date(d); return isNaN(d) ? '' : d.toLocaleDateString('nl-NL', {day: 'numeric', month: 'short'}) };
const setBar = (el, d, p, n) => { el.querySelector('i').style.width = pct(d, n) + '%'; el.querySelector('b').style.width = (n ? p / n * 100 : 0) + '%' };
const baseUrl = () => location.origin + location.pathname;

/* ---------- melding ---------- */
let tt;
function toast(msg, undo) {
  const el = $('#toast'), b = el.querySelector('button');
  el.querySelector('span').textContent = msg; b.hidden = !undo;
  b.onclick = () => { el.hidden = true; undo && undo() };
  el.hidden = false; clearTimeout(tt); tt = setTimeout(() => el.hidden = true, 5000);
}
function showLb({html = '', title = '', text = '', buttons = []}) {
  $('#lbm').innerHTML = html; $('#lbt').textContent = title; $('#lbp').textContent = text;
  const bb = $('#lbb'); bb.innerHTML = '';
  [...buttons, {label: 'Sluiten', sec: buttons.length > 0, fn: hideLb}].forEach(b => {
    const x = document.createElement('button'); x.type = 'button'; x.className = 'btn' + (b.sec ? ' sec' : ''); x.textContent = b.label; x.onclick = b.fn; bb.appendChild(x);
  });
  $('#lb').hidden = false; bb.lastChild.focus();
}
const hideLb = () => { $('#lb').hidden = true };
$('#lg-b').innerHTML = I_HALF; $('#lg-p').innerHTML = I_CHK; $('#lg-d').innerHTML = I_CHK;
$('#lb').addEventListener('click', e => { if (e.target.id === 'lb') hideLb() });
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!$('#lb').hidden) { hideLb(); return } $('#qrsheet').hidden = true; if (!$('#msgs').hidden) closeMsgs(); if (!$('#td').hidden) closeTask() });

/* ---------- opstarten en inloggen ---------- */
async function boot() {
  if (!CFG.url || !CFG.key || !window.supabase) { showLogin('De site is nog niet gekoppeld aan de database (config.js).'); $('#lf').hidden = true; return }
  sb = window.supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true}});
  const qs = new URLSearchParams(location.search), code = qs.get('code');
  if (code) { qs.delete('code'); history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash) }
  const {data: {session}} = await sb.auth.getSession();
  if (!session) {
    const r = await sb.auth.signInAnonymously();
    if (r.error) { showLogin('Inloggen lukt nu niet. Staat “anonymous sign-ins” aan in Supabase?'); return }
  }
  if (code) { const ok = await claim(code); if (ok) return; }
  const w = await sb.rpc('whoami');
  if (w.data) start(w.data); else showLogin(code ? 'Deze code klopt niet (meer). Vraag de eigenaar om een nieuwe.' : '');
}
async function claim(code) {
  const r = await sb.rpc('claim', {p_code: code});
  if (r.data) { start(r.data); return true }
  return false;
}
function showLogin(msg) {
  window.BouwParades?.hideAdmin();
  $('#app').hidden = true; $('#stats').hidden = true; $('#login').hidden = false;
  $('#lerr').textContent = msg || ''; if (!$('#lf').hidden) $('#lc').focus();
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); const v = $('#lc').value.trim(); if (!v || !sb) return;
  $('#lerr').textContent = 'Even controleren…';
  if (!await claim(v)) $('#lerr').textContent = 'Deze code klopt niet. Kijk of je hem goed hebt overgenomen.';
});
$('#logout').addEventListener('click', async () => {
  if (!sb) return; await sb.rpc('leave'); me = null; location.reload();
});

async function start(who) {
  me = who; $('#login').hidden = true; $('#app').hidden = false; $('#stats').hidden = false;
  $('#qrall').hidden = !isOwner(); $('#drawb').hidden = !isOwner(); $('#catlink').hidden = !isOwner();
  await Promise.all([load('settings'), load('tasks'), load('reviews'), load('members'), load('messages'), load('task_photos')]);
  if (isOwner()) await loadMemList();
  loaded = true;
  window.BouwParades.configure({client: sb, getMe: () => me, getMembers: () => members, isAdmin: isOwner, notify: toast});
  const h = location.hash.slice(1); sel = byId[h] ? h : (byId[META.start] ? META.start : (FIGS[0] || ALL).id);
  render(); requestAnimationFrame(center);
  subscribe();
}

/* ---------- gegevens ophalen ---------- */
async function load(t) {
  if (t === 'settings') {
    const {data} = await sb.from('settings').select('key,value');
    const s = Object.fromEntries((data || []).map(r => [r.key, r.value]));
    META = s.meta || {}; TAGS = Object.fromEntries(Object.entries(s.tags || {}).sort((a, b) => (a[1].o ?? 999) - (b[1].o ?? 999))); FIGS = (Array.isArray(s.figs) ? s.figs : []).slice().sort((a, b) => (!!b.note - !!a.note) || String(a.n).localeCompare(String(b.n), 'nl', {numeric: true}));
    byId = Object.fromEntries([ALL, ...FIGS].map(f => [f.id, f]));
    KIDS = {}; PARENT = {};
    FIGS.forEach(f => { const m = /^(\d+)[a-z]$/i.exec(String(f.n)), p = f.parent ? FIGS.find(g => g.id === f.parent && g !== f) : m && !f.note && FIGS.find(g => !g.note && String(g.n) === m[1]); if (p) { PARENT[f.id] = p.id; (KIDS[p.id] = KIDS[p.id] || []).push(f.id) } });
    FIGS = FIGS.filter(f => !PARENT[f.id]).flatMap(t => [t, ...FIGS.filter(k => PARENT[k.id] === t.id)]);
    const nd = s.drawing && typeof s.drawing.path === 'string' ? s.drawing : null;
    if (!DRAW || !nd || DRAW.path !== nd.path) {
      DRAW = nd; drawUrl = '';
      if (DRAW) { const r = await sb.storage.from(BUCKET).createSignedUrl(DRAW.path, 60 * 60 * 12); drawUrl = r.data ? r.data.signedUrl : '' }
    }
    if (tagF && !Object.hasOwn(TAGS, tagF)) tagF = '';
    setupStatic(); if ($('#parade-admin-dialog').open && !catDirty) openCats();
  }
  if (t === 'tasks') { const {data, error} = await sb.from('tasks').select('*').order('sort'); if (!error) tasks = data || [] }
  if (t === 'reviews') { const {data, error} = await sb.from('reviews').select('*'); if (!error) rev = Object.fromEntries((data || []).map(r => [r.task_id, r])) }
  if (t === 'members') { const {data, error} = await sb.from('members').select('id,name,role').order('name'); if (!error) members = data || [] }
  if (t === 'task_photos') { const {data, error} = await sb.from('task_photos').select('*').order('created_at'); if (!error) tph = data || [] }
  if (t === 'messages') { const {data, error} = await sb.from('messages').select('*').order('created_at', {ascending: false}).limit(200); if (!error) msgs = data || [] }
}
async function loadMemList() { const {data} = await sb.rpc('member_list'); memList = data || [] }

const pending = new Set(); let lt;
function later(t) {
  pending.add(t); clearTimeout(lt);
  lt = setTimeout(async () => {
    const ts = [...pending]; pending.clear();
    await Promise.all(ts.map(load));
    if (ts.includes('members')) {
      const w = await sb.rpc('whoami');
      if (!w.data) { showLogin('Je toegang is ingetrokken of je code is vernieuwd. Vraag de eigenaar om een nieuwe code.'); return }
      me = w.data; $('#qrall').hidden = !isOwner(); $('#drawb').hidden = !isOwner(); $('#catlink').hidden = !isOwner(); if (isOwner()) await loadMemList();
    }
    render();
  }, 250);
}
function subscribe() {
  const ch = sb.channel('bouwlijst');
  ['tasks', 'reviews', 'members', 'settings', 'messages', 'task_photos'].forEach(t => ch.on('postgres_changes', {event: '*', schema: 'public', table: t}, () => later(t)));
  ch.subscribe(st => { live = st === 'SUBSCRIBED'; renderStatus() });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded) ['tasks', 'reviews', 'members', 'settings', 'messages', 'task_photos'].forEach(later) });
}

/* ---------- vaste onderdelen (na laden van instellingen) ---------- */
function crop(f) {
  const [x, y, w, h] = f.box || [0, 0, W(), H()], side = Math.min(Math.max(w, h), H()), [bx, by, bw, bh] = dbox();
  const l = Math.max(0, Math.min(W() - side, x + w / 2 - side / 2)), t = Math.max(0, Math.min(H() - side, y + h / 2 - side / 2));
  const sw = bw / side, shh = bh / side, ox = (bx - l) / side, oy = (by - t) / side;
  return `background-image:url("${drawUrl}");background-size:${sw * 100}% ${shh * 100}%;background-position:${sw !== 1 ? ox / (1 - sw) * 100 : 0}% ${shh !== 1 ? oy / (1 - shh) * 100 : 0}%`;
}
const thumb = f => f.note ? `<span class="th nt">${I_NOTE}</span>` : f.id !== 'alles' && drawUrl ? `<span class="th" style='${crop(f)}'></span>` : `<span class="th">${f.id === 'alles' ? '∑' : esc(f.n)}</span>`;
function setupStatic() {
  $('#title').textContent = META.title || 'Bouwlijst'; $('#sub').textContent = META.sub || '';
  document.title = (META.title ? META.title + ' – ' : '') + 'bouwlijst';
  $('#dlabel').textContent = `dagen tot ${META.deadlineLabel || 'de deadline'}`; $('#days').textContent = daysLeft();
  const svg = $('#hs'); svg.setAttribute('viewBox', `0 0 ${W()} ${H()}`);
  svg.innerHTML = '<path id="dim" d="" fill-rule="evenodd" opacity="0"/>' + FIGS.filter(f => f.poly).sort((a, b) => area(b) - area(a)).map(f => polys(f).map(pt => `<polygon class="hs${KIDS[f.id] ? ' blk' : ''}" data-id="${esc(f.id)}" points="${esc(pt)}" vector-effect="non-scaling-stroke"><title>${esc(f.name)}</title></polygon>`).join('')).join('');
  $('#pins').innerHTML = FIGS.filter(f => f.pin).map(f => `<button class="pin${PARENT[f.id] ? ' sm' : ''}${noteKid(f) ? ' nt' : ''}" type="button" data-id="${esc(f.id)}" style="left:${f.pin[0] / W() * 100}%;top:${f.pin[1] / H() * 100}%" aria-label="${noteKid(f) ? '' : esc(f.n) + '. '}${esc(f.name)}">${noteKid(f) ? I_NOTE : esc(f.n)}</button>`).join('')
    + FIGS.filter(f => Array.isArray(f.note)).map(f => `<button class="note" type="button" data-id="${esc(f.id)}" style="left:${f.note[0] / W() * 100}%;top:${f.note[1] / H() * 100}%"><b>${esc(f.name)}</b><small data-c></small></button>`).join('');
  const img = $('#img'), noimg = $('#noimg'), art = $('#art'), [bx, by, bw, bh] = dbox();
  art.style.setProperty('--ar', W() / H()); art.classList.toggle('has', !!drawUrl);
  Object.assign(img.style, {left: bx / W() * 100 + '%', top: by / H() * 100 + '%', width: bw / W() * 100 + '%', height: bh / H() * 100 + '%'});
  if (drawUrl) { if (img.src !== drawUrl) img.src = drawUrl; img.hidden = false; noimg.hidden = true; svg.style.display = ''; $('#pins').style.display = '' }
  else {
    img.hidden = true; noimg.hidden = false; svg.style.display = 'none'; $('#pins').style.display = 'none';
    noimg.innerHTML = isOwner() ? '<div><p>Er staat nog geen ontwerptekening in.</p><button class="btn" type="button" id="up1">Tekening uploaden</button></div>' : '<p>Er staat nog geen ontwerptekening in. Kies hieronder een figuur.</p>';
  }
  $('#chips').innerHTML = [ALL, ...FIGS].map(f => `<button class="chip${PARENT[f.id] ? ' sub' : ''}" type="button" role="tab" data-id="${esc(f.id)}"${PARENT[f.id] ? ` data-p="${esc(PARENT[f.id])}"` : ''}>${thumb(f)}<span>${esc(f.name)}<small data-c>–</small></span></button>`).join('');
  $('#frows').innerHTML = FIGS.map(f => { return `<button class="row${PARENT[f.id] ? ' sub' : ''}${KIDS[f.id] ? ' blk' : ''}" type="button" data-id="${esc(f.id)}"><span class="n${f.note || noteKid(f) ? ' nt' : ''}">${f.note || noteKid(f) ? I_NOTE : esc(f.n)}</span><span class="nm">${esc(f.name)}</span><span class="ct" data-c>–</span><span class="bar"><i></i><b></b></span></button>` }).join('');
  const tg = Object.entries(TAGS);
  $('#trows').innerHTML = tg.map(([k, t]) => `<button class="row" type="button" data-tag="${esc(k)}"><span class="n d" style="background:${esc(t.c)}"></span><span class="nm">${esc(t.l)}</span><span class="ct" data-c>–</span><span class="bar"><i style="background:${esc(t.c)}"></i><b></b></span></button>`).join('');
  $('#tools').innerHTML = `<button class="tg" type="button" data-tag="">Alle soorten</button>` + tg.map(([k, t]) => `<button class="tg" type="button" data-tag="${esc(k)}"><i class="dot" style="background:${esc(t.c)}"></i>${esc(t.l)}</button>`).join('');
  $('#tools2').innerHTML = `<button class="tg" type="button" id="mine" hidden><span>Mijn taken</span></button><label id="pfl" hidden>Taken van <select id="pf"></select></label><label id="sfl">Status <select id="sf"></select></label><button class="tg hd" type="button" id="hd" aria-pressed="false">Verberg klaar</button>`;
  $('#ag').innerHTML = tg.map(([k, t]) => `<option value="${esc(k)}">${esc(t.l)}</option>`).join('');
  if (Object.hasOwn(TAGS, 'constructie')) $('#ag').value = 'constructie';
  $('#pf').addEventListener('change', e => { pf = e.target.value; try { localStorage.setItem('bouwlijst-pf', pf) } catch (err) {} render() });
}

/* ---------- prognose ---------- */
function forecast() {
  const [d, n] = cnt(tasks), open = n - d, left = daysLeft(), fc = $('#fc');
  const need = open ? (left ? open / left * 7 : open) : 0;
  const now = Date.now(), since = now - 14 * 864e5;
  const rec = tasks.filter(t => t.done && t.done_at).map(t => Date.parse(t.done_at)).filter(x => !isNaN(x) && x >= since);
  const span = rec.length ? Math.min(14, Math.max(3, (now - Math.min(...rec)) / 864e5)) : 14, rate = rec.length / span * 7;
  $('#need').textContent = `${num(need)} per week`; $('#rate').textContent = rec.length ? `${num(rate)} per week` : '–';
  const mx = Math.max(need, rate, 1); $('#needb').style.width = need / mx * 100 + '%';
  const rb = $('#rateb'); rb.style.width = rate / mx * 100 + '%'; rb.style.background = rate >= need ? 'var(--teal)' : 'var(--mag)';
  fc.classList.remove('ok');
  if (!n) { fc.textContent = 'Nog geen taken.'; return }
  if (!open) { fc.classList.add('ok'); fc.innerHTML = '<b>Alles is klaar.</b> Tijd voor een biertje.'; return }
  if (rec.length < 3) { fc.innerHTML = `Nog <b>${open}</b> taken in ${left} dagen. Na een paar afgeronde taken zie je hier wanneer je op dit tempo klaar bent.`; return }
  const dl = deadline(), end = new Date(today().getTime() + Math.ceil(open / (rate / 7)) * 864e5), diff = dl ? Math.round((dl - end) / 864e5) : 0;
  fc.classList.toggle('ok', diff >= 0);
  fc.innerHTML = `Op dit tempo klaar rond <b>${esc(fmtDate(end))}</b>: ` + (diff >= 0 ? `${diff} dagen vóór ${esc(META.deadlineLabel || 'de deadline')}.` : `${-diff} dagen te laat. Er moet een tandje bij.`);
}

/* ---------- tekenen ---------- */
function render() {
  if (!loaded) return;
  tasks.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const [td, tn, tp] = cnt(tasks);
  $('#tot').textContent = tn ? `${td}/${tn}` : '–'; setBar($('#totbar').parentNode, td, tp, tn);
  const ur = tasks.filter(isUrg), al = $('#alarm'); al.hidden = !ur.length;
  if (ur.length) { al.dataset.one = ur.length === 1 ? ur[0].id : ''; al.innerHTML = `${I_AL}<span><b>${ur.length === 1 ? 'Alarm' : ur.length + '× alarm'}:</b> ${esc(ur.slice(0, 2).map(t => t.text + (byId[t.fig] ? ` (${byId[t.fig].name})` : '')).join(' · '))}${ur.length > 2 ? ` · en nog ${ur.length - 2}` : ''}</span>` }
  document.querySelectorAll('.pin,.note,.chip').forEach(x => x.classList.toggle('urg', x.dataset.id !== 'alles' && list(x.dataset.id).some(isUrg)));
  $('#pend').hidden = !tp; $('#pendn').textContent = tp; $('#days').textContent = daysLeft();
  const f = byId[sel] || ALL, dim = $('#dim');
  document.querySelectorAll('.hs').forEach(p => p.classList.toggle('on', p.dataset.id === sel));
  document.querySelectorAll('.pin').forEach(p => p.classList.toggle('on', p.dataset.id === sel));
  document.querySelectorAll('.note').forEach(n => { const [d, c] = cnt(list(n.dataset.id)); n.classList.toggle('on', n.dataset.id === sel); n.querySelector('[data-c]').textContent = c ? (c - d ? `${c - d} open` : 'alles klaar') : 'nog leeg' });
  if (dim) { if (f.poly) { dim.setAttribute('d', `M0 0H${W()}V${H()}H0Z ` + polys(f).map(pt => `M${pt.split(/\s+/).join(' L')}Z`).join(' ')); dim.setAttribute('opacity', '1') } else dim.setAttribute('opacity', '0') }
  const ob = blockOfSel(); document.querySelectorAll('.chip').forEach(c => { c.hidden = !!c.dataset.p && c.dataset.p !== ob; const on = c.dataset.id === sel, [d, n, p] = cnt(list(c.dataset.id)); c.classList.toggle('on', on); c.setAttribute('aria-selected', on); c.querySelector('[data-c]').textContent = `${d}/${n} klaar` + (p ? ` · ${p} wacht` : '') });
  document.querySelectorAll('#frows .row').forEach(r => { const [d, n, p] = cnt(list(r.dataset.id)); r.classList.toggle('on', r.dataset.id === sel); r.querySelector('[data-c]').textContent = `${d}/${n}`; setBar(r, d, p, n); r.querySelector('i').style.background = n && d === n ? 'var(--teal)' : '' });
  document.querySelectorAll('#trows .row').forEach(r => { const [d, n, p] = cnt(tasks.filter(t => t.tag === r.dataset.tag)); r.classList.toggle('on', sel === 'alles' && tagF === r.dataset.tag); r.querySelector('[data-c]').textContent = `${d}/${n}`; setBar(r, d, p, n) });
  forecast();
  /* paneel */
  $('#pth').outerHTML = thumb(f).replace('<span class="th', '<span id="pth" class="th');
  $('#pname').textContent = f.name; $('#pblurb').textContent = f.blurb || '';
  const mine = list(sel), [d, n, p] = cnt(mine);
  const nb = mine.filter(t => stOf(t) === 'bezig').length;
  $('#pcount').textContent = n ? `${d} van ${n} klaar` + (nb ? `, ${nb} bezig` : '') + (p ? `, ${p} te checken` : '') : 'Nog geen taken';
  $('#ppct').textContent = n ? pct(d, n) + '%' : ''; setBar($('#pbar').parentNode, d, p, n);
  document.querySelectorAll('#tools .tg').forEach(b => { const k = b.dataset.tag; b.classList.toggle('on', k === tagF); b.hidden = k && k !== tagF && !mine.some(t => t.tag === k) });
  const sfs = $('#sf'), sc = k => mine.filter(t => stOf(t) === k).length;
  const sfh = `<option value="">alles</option>` + ['todo', 'bezig', 'pend', 'done'].map(k => `<option value="${k}">${k === 'pend' ? 'Te checken' : ST_L[k]} (${sc(k)})</option>`).join('') + (mine.some(isUrg) || stF === 'urg' ? `<option value="urg">Alarm (${mine.filter(isUrg).length})</option>` : '');
  if (sfs.dataset.h !== sfh && document.activeElement !== sfs) { sfs.innerHTML = sfh; sfs.dataset.h = sfh }
  sfs.value = stF; sfs.classList.toggle('on', !!stF);
  $('#hd').classList.toggle('on', hideDone); $('#hd').setAttribute('aria-pressed', hideDone);
  const crew = byName(members);
  if (pf && pf !== '-' && !crew.some(m => m.id === pf)) pf = '';
  const pfs = $('#pf'), opts = [['', 'iedereen'], ...(crew.length ? [['-', 'niemand toegewezen']] : []), ...crew.map(m => [m.id, m.name])];
  const html = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  if (pfs.dataset.h !== html && document.activeElement !== pfs) { pfs.innerHTML = html; pfs.dataset.h = html }
  pfs.value = pf; $('#pfl').hidden = crew.length < 1;
  const myOpen = tasks.filter(t => t.who === me.id && !t.done).length, mb = $('#mine');
  mb.hidden = !tasks.some(t => t.who === me.id) && pf !== me.id; mb.classList.toggle('on', pf === me.id);
  mb.querySelector('span').textContent = `Mijn taken (${myOpen} open)`;
  renderPeople(crew); renderMsgBadge();
  $('#add').hidden = !canEdit(); const afs = sel === 'alles' ? FIGS : KIDS[sel] ? [byId[sel], ...KIDS[sel].map(k => byId[k])] : [], af = $('#af'), afh = afs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if (af.dataset.h !== afh && document.activeElement !== af) { af.innerHTML = afh; af.dataset.h = afh; if (KIDS[sel]) af.value = sel }
  af.hidden = !afs.length;
  $('#at').placeholder = sel === 'alles' ? 'Nieuwe taak…' : `Nieuwe taak voor ${f.name}…`;
  renderList(mine); renderCrew(); renderStatus(); renderTask();
  window.BouwParades.sync({visible: sel === 'optochten', available: !!byId.optochten});
  signPhotos();
}

function renderList(mine) {
  const el = $('#list');
  if (!tasks.length) { el.innerHTML = '<li class="empty">De lijst is nog leeg.</li>'; return }
  const vis = mine.filter(t => (!tagF || t.tag === tagF) && (!stF || (stF === 'urg' ? isUrg(t) : stOf(t) === stF)) && !(hideDone && t.done) && byPerson(t)).sort((a, b) => isUrg(b) - isUrg(a));
  if (!vis.length) { el.innerHTML = `<li class="empty">${stF === 'urg' ? 'Geen taken met alarm.' : stF ? `Geen taken met status “${stF === 'pend' ? 'te checken' : ST_L[stF].toLowerCase()}”.` : pf ? 'Geen taken voor deze persoon hier.' : mine.length && mine.every(t => t.done) ? 'Alles van deze figuur is klaar.' : 'Geen taken met dit filter.'}</li>`; return }
  const a = document.activeElement, fid = a && a.closest && a.closest('.task') ? a.closest('.task').dataset.id : null, fcl = a && typeof a.className === 'string' ? a.className.split(' ')[0] : '';
  const own = canEdit(), mark = canMark(), chk2 = canChk(), crew = byName(members);
  el.innerHTML = vis.map(t => {
    const g = tagOf(t.tag), fg = byId[t.fig], pd = isPend(t), r = pd ? rev[t.id] : null;
    const by = r ? (nameOf(r.member_id) || 'iemand') : '';
    const mine2 = pd && me && r.member_id === me.id, so = stOf(t);
    const act = so === 'todo' ? (mark ? 'beginnen (bezig)' : '') : so === 'bezig' ? (mark ? 'klaar te melden' : '') : so === 'pend' ? (mine2 ? (canTodo(t) ? 'terug te gaan naar te doen' : 'je melding in te trekken') : '') : (own ? 'weer open te zetten' : '');
    const sbtn = `<button class="sb s-${so}" type="button"${act ? '' : ' disabled'} aria-label="Status: ${ST_L[so]}${act ? '. Tik om ' + act : ''}" title="${ST_L[so]}${act ? ' · tik om ' + act : ''}">${so === 'bezig' ? I_HALF : so === 'todo' ? '' : I_CHK}</button>`;
    const bz = so === 'bezig' ? ` · <span class="bz">Bezig${t.started_by && nameOf(t.started_by) ? ': ' + esc(nameOf(t.started_by)) : ''}</span>` : '';
    const ph = (photosOf(t)[0] || {}).path || '';
    const wait = pd ? ` · <span class="wait">${mine2 ? 'Jij meldde klaar' : 'Klaar gemeld door ' + esc(by)}${r.at ? ', ' + esc(fmtDate(r.at)) : ''} · wacht op check</span>` : t.done && t.done_by ? ` · <span class="chk">${esc(nameOf(t.done_by) || 'iemand')} ✓ ${esc(nameOf(t.checked_by) || 'iemand')}</span>` : '';
    const whoSel = own && crew.length ? `<select class="who" aria-label="Wie doet dit"><option value="">wie?</option>${crew.map(m => `<option value="${esc(m.id)}"${m.id === t.who ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>` : '';
    const whoMeta = !whoSel && t.who && nameOf(t.who) && !(t.started_at && !t.done && t.who === t.started_by) ? ` · <b>${esc(nameOf(t.who))}</b>` : '';
    const tail = whoSel
      + (ph ? `<button class="pht" type="button" data-ph="${esc(ph)}" aria-label="Foto bekijken">${urls[ph] ? `<img src="${esc(urls[ph])}" alt="" loading="lazy">` : ''}</button>` : '')
      + (mark && !t.done && (!pd || mine2) ? `<button class="ib cam" type="button" aria-label="Foto toevoegen">${I_CAM}</button>` : '')
      + (own ? `<button class="ib e" type="button" aria-label="Bewerk taak">${I_ED}</button><button class="ib x" type="button" aria-label="Verwijder taak">${I_X}</button>` : '');
    const np = photosOf(t).length, ind = (np ? ` · <span class="ic">${I_CAM}${np}</span>` : '') + (t.notes ? ` · <span class="ic">${I_NOTE}</span>` : '');
    return `<li class="task${t.done ? ' done' : ''}${pd ? ' pend' : ''}${isUrg(t) ? ' urg' : ''}" data-id="${esc(t.id)}">${sbtn}<button class="tb" type="button" aria-label="Details van ${esc(t.text)}">${isUrg(t) ? `<span class="urgb">${I_AL}Dringend</span>` : ''}<span class="tx">${esc(t.text)}</span><span class="meta"><i class="dot" style="background:${esc(g.c)}"></i> ${esc(g.l)}${(sel === 'alles' || (KIDS[sel] && t.fig !== sel)) && fg ? ' · ' + esc(fg.name) : ''}${whoMeta}${bz}${ind}${wait}</span></button>${tail ? `<span class="tail">${tail}</span>` : ''}${pd && chk2 && !mine2 ? '<span class="acts"><button class="ok" type="button">Good to go</button><button class="no" type="button">Nog niet</button></span>' : ''}</li>`;
  }).join('');
  if (fid) { const li = [...el.children].find(x => x.dataset.id === fid); const tg = li && ((fcl && li.querySelector('.' + fcl)) || li.querySelector('input')); if (tg) tg.focus() }
}

function renderPeople(crew) {
  const box = $('#pbox'), withTasks = crew.filter(m => tasks.some(t => t.who === m.id));
  box.hidden = !withTasks.length; if (box.hidden) return;
  const rows = [...withTasks.map(m => [m.id, m.name, tasks.filter(t => t.who === m.id)]), ['-', 'Niet toegewezen', tasks.filter(t => !t.who)]];
  $('#prows').innerHTML = rows.map(([id, name, a]) => { const [d, n, p] = cnt(a); return `<button class="row${pf === id ? ' on' : ''}" type="button" data-pid="${esc(id)}"><span class="n av">${id === '-' ? '?' : esc(name.trim().charAt(0).toUpperCase())}</span><span class="nm">${esc(name)}${id === me.id ? ' (jij)' : ''}</span><span class="ct">${d}/${n}</span><span class="bar"><i style="width:${pct(d, n)}%"></i><b style="width:${n ? p / n * 100 : 0}%"></b></span></button>` }).join('');
}

/* ---------- berichten ---------- */
const unread = () => msgs.filter(m => m.sender !== me.id && Date.parse(m.created_at) > lastRead).length;
function renderMsgBadge() { const n = unread(), b = $('#msgn'); b.hidden = !n; b.textContent = n; if (!$('#msgs').hidden) renderMsgs() }
const fmtTime = s => { const d = new Date(s); if (isNaN(d)) return ''; const t = d.toLocaleTimeString('nl-NL', {hour: '2-digit', minute: '2-digit'}); return d.toDateString() === new Date().toDateString() ? t : `${fmtDate(d)} ${t}` };
function renderTo() {
  const others = members.filter(m => m.id !== me.id);
  $('#mto').innerHTML = `<button type="button" class="rc${mto.size ? '' : ' on'}" data-to="" aria-pressed="${!mto.size}">Iedereen</button>` + others.map(m => `<button type="button" class="rc${mto.has(m.id) ? ' on' : ''}" data-to="${esc(m.id)}" aria-pressed="${mto.has(m.id)}">${esc(m.name)}</button>`).join('');
  const fs = $('#mfig'), html = `<option value="">algemeen</option>` + FIGS.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('');
  if (fs.dataset.h !== html) { const v = fs.value; fs.innerHTML = html; fs.dataset.h = html; fs.value = v }
}
function renderMsgs() {
  renderTo();
  const el = $('#mlist');
  if (!msgs.length) { el.innerHTML = '<li class="empty">Nog geen berichten. Stuur hierboven het eerste.</li>'; return }
  el.innerHTML = msgs.map(m => {
    const mine = m.sender === me.id, from = mine ? 'Jij' : (nameOf(m.sender) || 'Iemand');
    const to = !(m.recipients || []).length ? 'iedereen' : m.recipients.map(id => id === me.id ? 'jou' : (nameOf(id) || 'iemand')).join(', ');
    const f = m.fig && byId[m.fig], isNew = !mine && Date.parse(m.created_at) > lastRead;
    return `<li class="msg${mine ? ' me' : ''}${isNew ? ' new' : ''}" data-id="${esc(m.id)}"><div class="mh"><b>${esc(from)}</b> aan ${esc(to)}<span>${esc(fmtTime(m.created_at))}</span></div><p>${esc(m.body)}</p><div class="ma">${f ? `<button type="button" class="tg" data-fig="${esc(f.id)}">${esc(f.name)}</button>` : ''}${mine ? '' : '<button type="button" data-a="re">Antwoord</button>'}${mine || isOwner() ? '<button type="button" data-a="del">Verwijderen</button>' : ''}</div></li>`;
  }).join('');
}
function openMsgs() {
  if (!$('#mfig').value && sel && sel !== 'alles' && byId[sel]) { renderTo(); $('#mfig').value = sel }
  $('#msgs').hidden = false; renderMsgs();
  lastRead = Date.now(); try { localStorage.setItem('bouwlijst-read', lastRead) } catch (e) {}
  renderMsgBadge(); $('#mb').focus();
}
const closeMsgs = () => { $('#msgs').hidden = true; lastRead = Date.now(); try { localStorage.setItem('bouwlijst-read', lastRead) } catch (e) {} renderMsgBadge() };
$('#msgb').addEventListener('click', openMsgs);
$('#msgx').addEventListener('click', closeMsgs);
$('#msgs').addEventListener('click', e => { if (e.target.id === 'msgs') closeMsgs() });
$('#mto').addEventListener('click', e => { const b = e.target.closest('.rc'); if (!b) return; const id = b.dataset.to; if (!id) mto.clear(); else mto.has(id) ? mto.delete(id) : mto.add(id); renderTo() });
$('#mf').addEventListener('submit', async e => {
  e.preventDefault(); const body = $('#mb').value.trim(); if (!body) return;
  const btn = $('#mf .btn'); btn.disabled = true;
  const ok = await run(sb.from('messages').insert({recipients: [...mto], fig: $('#mfig').value || null, body: body.slice(0, 2000)}), mto.size ? 'Bericht verstuurd' : 'Bericht verstuurd aan iedereen');
  btn.disabled = false; if (ok) { $('#mb').value = ''; await load('messages'); lastRead = Date.now(); try { localStorage.setItem('bouwlijst-read', lastRead) } catch (err) {} renderMsgs(); renderMsgBadge() }
});
$('#mlist').addEventListener('click', async e => {
  const li = e.target.closest('.msg'); if (!li) return; const m = msgs.find(x => x.id === li.dataset.id); if (!m) return;
  const fb = e.target.closest('[data-fig]');
  if (fb) { closeMsgs(); select(fb.dataset.fig, {scroll: true}); return }
  const a = e.target.closest('[data-a]'); if (!a) return;
  if (a.dataset.a === 're') { mto.clear(); if (m.sender) mto.add(m.sender); renderTo(); if (m.fig) $('#mfig').value = m.fig; $('#mb').focus(); $('#msgs .dbody').scrollTop = 0 }
  if (a.dataset.a === 'del' && await run(sb.from('messages').delete().eq('id', m.id), 'Bericht verwijderd')) { await load('messages'); renderMsgs(); renderMsgBadge() }
});

const PERMS = [['melden', 'Afvinken'], ['checken', 'Checken'], ['taken', 'Taken beheren'], ['admin', 'Admin']];
function renderCrew() {
  const box = $('#crewbox'); box.hidden = !isOwner(); if (box.hidden) return;
  $('#mems').innerHTML = memList.map(m => { const ps = m.perms || [], adm = ps.includes('admin'), self = me && m.id === me.id;
    return `<div class="mem" data-id="${esc(m.id)}"><b>${esc(m.name)}${self ? ' (jij)' : ''}</b><span class="rl">${Number(m.devices) || 0} apparaat${Number(m.devices) === 1 ? '' : 'en'}</span>
      <div class="pm" role="group" aria-label="Rechten van ${esc(m.name)}">${PERMS.map(([k, l]) => `<label class="pc${k === 'admin' ? ' adm' : ''}"><input type="checkbox" data-p="${k}"${ps.includes(k) || (adm && k !== 'admin') ? ' checked' : ''}${adm && k !== 'admin' ? ' disabled' : ''}><span>${l}</span></label>`).join('')}</div>
      <span class="mb"><button type="button" data-a="inv">Uitnodiging</button><button type="button" data-a="code">Nieuwe code</button>${self ? '' : '<button type="button" data-a="del">Verwijderen</button>'}</span></div>` }).join('');
}
function renderStatus() {
  const se = $('#status'); if (!se || !me) return;
  const msg = !loaded ? 'Laden…' : canMark() ? `Hoi ${me.name}! Tik op het rondje bij een taak: eerst Bezig, daarna Klaar. Een ander checkt het met Good to go.` : canChk() ? `Hoi ${me.name}! Je kunt werk van anderen checken met Good to go.` : canEdit() ? `Hoi ${me.name}! Je kunt taken toevoegen en bewerken.` : `Hoi ${me.name}, je kunt meekijken.`;
  se.classList.toggle('live', live); se.querySelector('span').textContent = msg + (live ? '' : ' (live bijwerken maakt verbinding…)');
}

/* foto's: tijdelijke links ophalen voor wat in beeld is */
let signing = false;
function fillPhotos() { document.querySelectorAll('[data-ph]').forEach(b => { if (!b.classList.contains('broken') && !b.querySelector('img') && urls[b.dataset.ph]) { const i = document.createElement('img'); i.src = urls[b.dataset.ph]; i.alt = ''; i.loading = 'lazy'; b.prepend(i) } }) }
async function signPhotos() {
  fillPhotos();
  if (signing) return;
  const need = [...new Set([...document.querySelectorAll('[data-ph]')].map(b => b.dataset.ph).filter(p => p && !urls[p]))];
  if (!need.length) return;
  signing = true;
  const {data} = await sb.storage.from(BUCKET).createSignedUrls(need, 60 * 60 * 12);
  (data || []).forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl });
  signing = false;
  fillPhotos();
  if ([...document.querySelectorAll('[data-ph]')].some(b => !urls[b.dataset.ph] && !need.includes(b.dataset.ph))) signPhotos();
}

/* ---------- schrijven ---------- */
const tagOpts = t => (Object.hasOwn(TAGS, t.tag) ? '' : '<option value="" selected disabled>Kies soort werk</option>') + Object.entries(TAGS).map(([k, x]) => `<option value="${esc(k)}"${k === t.tag ? ' selected' : ''}>${esc(x.l)}</option>`).join('');
const figOpts = t => (byId[t.fig] ? '' : '<option value="" selected disabled>Kies een figuur</option>') + FIGS.map(f => `<option value="${esc(f.id)}"${f.id === t.fig ? ' selected' : ''}>${f.note || f.parent ? '' : esc(f.n) + ' '}${esc(f.name)}</option>`).join('');
const find = id => tasks.find(t => t.id === id);
function step(t) {
  const so = stOf(t);
  if (so === 'todo' && canMark()) ops.start(t);
  else if (so === 'bezig' && canMark()) ops.mark(t);
  else if (so === 'pend' && myReport(t)) (canTodo(t) ? ops.todo(t) : ops.mark(t));
  else if (so === 'done' && canEdit()) ops.reopen(t);
}
async function run(q, okMsg) {
  const {error} = await q;
  if (error) { toast(/permission|security|policy/i.test(error.message || '') ? 'Dat mag je niet wijzigen.' : 'Opslaan lukte niet. Probeer het nog eens.'); return false }
  if (okMsg) toast(okMsg);
  return true;
}
const T = () => sb.from('tasks'), R = () => sb.from('reviews');
const ops = {
  async mark(t) {
    const was = Object.hasOwn(rev, t.id), ok = was ? await run(R().delete().eq('task_id', t.id), 'Melding ingetrokken') : await run(R().insert({task_id: t.id}));
    if (!ok) { render(); return }
    later('reviews');
    if (!was) toast('Status: wacht op check', async () => { if (await run(R().delete().eq('task_id', t.id))) later('reviews') });
  },
  async check(t) {
    if (!canCheck(t)) { toast(myReport(t) ? 'Je eigen melding moet door iemand anders gecheckt worden.' : 'Deze taak is nog niet klaar gemeld.'); render(); return }
    if (await run(sb.rpc('check_task', {p_task: t.id}))) { later('tasks'); later('reviews'); toast('Good to go!', () => ops.uncheck(t)) } else render();
  },
  async start(t) {
    const who = t.who;
    if (!await run(sb.rpc('set_started', {p_task: t.id, p_on: true}))) { render(); return }
    later('tasks');
    toast('Status: bezig', async () => {
      if (!await run(sb.rpc('set_started', {p_task: t.id, p_on: false}))) return;
      if (!who && canEdit()) await run(T().update({who: null}).eq('id', t.id));
      later('tasks');
    });
  },
  /* vanuit elke status terug naar te doen */
  async todo(t) {
    const r = isPend(t) ? rev[t.id] : null; let ok = true;
    if (r) {
      if (r.photo && !tph.some(p => p.task_id === t.id && p.path === r.photo) && canMark()) { ok = await run(sb.from('task_photos').insert({task_id: t.id, path: r.photo})); if (ok) later('task_photos') }
      if (ok) ok = await run(R().delete().eq('task_id', t.id));
      if (ok) later('reviews');
    }
    if (ok && (t.done || t.started_at)) ok = canEdit() ? await run(T().update({done: false, done_at: null, done_by: null, checked_by: null, started_at: null, started_by: null}).eq('id', t.id)) : await run(sb.rpc('set_started', {p_task: t.id, p_on: false}));
    if (ok) { later('tasks'); toast('Status: te doen') } else render();
  },
  async uncheck(t) { if (await run(sb.rpc('uncheck_task', {p_task: t.id}))) { later('tasks'); later('reviews') } else render() },
  async reopen(t) { if (await run(T().update({done: false, done_at: null, done_by: null, checked_by: null}).eq('id', t.id))) later('tasks'); else render() },
  async reject(t) { if (await run(R().delete().eq('task_id', t.id))) later('reviews') },
  async add(o) { if (await run(T().insert(o))) later('tasks') },
  async edit(t, o) {
    if (o.fig) o.sort = Math.max(0, ...tasks.filter(x => x.fig === o.fig).map(x => x.sort || 0)) + 10;
    const msg = o.fig ? 'Verplaatst naar ' + byId[o.fig].name : o.tag ? 'Soort werk: ' + tagOf(o.tag).l : 'Taak aangepast';
    if (await run(T().update(o).eq('id', t.id), msg)) { Object.assign(t, o); later('tasks'); return true }
    if (!o.text) { render(); renderTask(true) } return false;
  },
  async notes(t, v) { const ok = await run(T().update({notes: v || null}).eq('id', t.id), 'Notities opgeslagen'); if (ok) { t.notes = v || null; later('tasks') } return ok },
  async urgent(t, on) { const ok = await run(T().update({urgent: on}).eq('id', t.id), on ? 'Alarm staat aan' : 'Alarm staat uit'); if (ok) { t.urgent = on; later('tasks'); render(); renderTask(true) } return ok },
  async who(t, w) { const ok = await run(T().update({who: w || null}).eq('id', t.id), w ? 'Toegewezen aan ' + (nameOf(w) || 'iemand') : 'Niemand toegewezen'); if (ok) { t.who = w || null; later('tasks') } else { render(); renderTask(true) } return ok },
  async del(t) {
    const copy = {...t};
    if (await run(T().delete().eq('id', t.id))) { later('tasks'); later('reviews'); toast('Taak verwijderd', async () => { const {id, fig, tag, text, done, done_at, who, photo, sort, notes, done_by, checked_by, urgent} = copy; if (await run(T().insert({id, fig, tag, text, done, done_at, who, photo, sort, notes, done_by, checked_by, urgent}))) later('tasks') }) }
  }
};

/* foto verkleinen en uploaden */
function shrink(file, max) {
  return new Promise(res => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(b => res(b ? {blob: b, w: c.width, h: c.height} : null), 'image/jpeg', .85) };
    im.onerror = () => { URL.revokeObjectURL(u); res(null) };
    im.src = u;
  });
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
$('#file').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0], t = upFor && find(upFor); e.target.value = ''; upFor = null;
  if (!file || !t) return;
  toast('Foto uploaden…');
  const s = await shrink(file, 1600); if (!s) { toast('Deze foto kan ik niet lezen. Kies een JPG of PNG.'); return }
  const path = `photos/${uid()}.jpg`;
  const up = await sb.storage.from(BUCKET).upload(path, s.blob, {contentType: 'image/jpeg', upsert: false});
  if (up.error) { toast('Uploaden lukte niet. Probeer het nog eens.'); return }
  if (await run(R().upsert({task_id: t.id, photo: path}), isPend(t) ? 'Foto toegevoegd aan je melding' : 'Foto toegevoegd: klaar gemeld, wacht op check')) later('reviews');
});
/* tekening (eigenaar) */
$('#dfile').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file || !isOwner()) return;
  toast('Tekening uploaden…');
  const s = await shrink(file, 2400); if (!s) { toast('Deze afbeelding kan ik niet lezen.'); return }
  const path = `app/tekening-${Date.now()}.jpg`;
  const up = await sb.storage.from(BUCKET).upload(path, s.blob, {contentType: 'image/jpeg', upsert: true});
  if (up.error) { toast('Uploaden lukte niet.'); return }
  if (await run(sb.from('settings').upsert({key: 'drawing', value: {path}}), 'Tekening bijgewerkt')) { await load('settings'); render() }
});
const pickDrawing = () => { if (isOwner()) $('#dfile').click() };
$('#drawb').addEventListener('click', () => showLb({title: 'Ontwerptekening', text: 'Upload een nieuwe versie van de tekening. De klikbare vlakken blijven op dezelfde plek staan, dus gebruik dezelfde opbouw en verhouding.', buttons: [{label: 'Nieuwe tekening kiezen', fn: () => { hideLb(); pickDrawing() }}]}));
$('#noimg').addEventListener('click', e => { if (e.target.id === 'up1') pickDrawing() });

/* ---------- categorieën beheren (admin) ---------- */
let cats = [], catDirty = false, catBusy = false;
const catN = k => tasks.filter(t => t.tag === k).length;
const taken = n => n === 1 ? '1 taak' : n + ' taken';
function catMsg(m, bad) { const e = $('#catmsg'); e.textContent = m || ''; e.classList.toggle('bad', !!bad) }
function catState() { $('#catsave').disabled = !catDirty || catBusy; $('#catreset').hidden = !catDirty; }
function openCats() {
  if (!catDirty) cats = Object.entries(TAGS).map(([k, t]) => ({k, l: t.l, c: t.c, del: false, to: ''}));
  renderCats();
}
function renderCats() {
  $('#catrows').innerHTML = cats.map((c, i) => {
    const n = c.k ? catN(c.k) : 0;
    if (c.del) {
      const opt = cats.filter(x => x.k && !x.del); if (!opt.some(x => x.k === c.to)) c.to = '';
      return `<li class="cat del" data-i="${i}"><span class="catd"><b>${esc(c.l)}</b> wordt verwijderd</span><button class="btn sec" type="button" data-c="back">Terugzetten</button>${n ? `<label class="catto">${taken(n)} verplaatsen naar<select class="tdtag" data-c="to"><option value="">Kies een categorie</option>${opt.map(x => `<option value="${esc(x.k)}"${x.k === c.to ? ' selected' : ''}>${esc(x.l)}</option>`).join('')}</select></label>` : ''}</li>`;
    }
    return `<li class="cat" data-i="${i}"><input type="color" data-c="c" value="${esc(c.c)}" aria-label="Kleur van ${esc(c.l || 'nieuwe categorie')}"><input class="catl" type="text" data-c="l" maxlength="30" value="${esc(c.l)}" placeholder="Naam" aria-label="Naam van categorie"><span class="catn">${c.k ? taken(n) : 'nieuw'}</span><button class="ib" type="button" data-c="del" aria-label="${esc(c.l || 'Nieuwe categorie')} verwijderen">${I_X}</button></li>`;
  }).join('');
  catState();
}
async function saveCats() {
  if (!isOwner() || catBusy) return;
  const keep = cats.filter(c => !c.del), gone = cats.filter(c => c.del), names = keep.map(c => c.l.trim().toLowerCase());
  if (!keep.length) return catMsg('Er moet minstens één categorie overblijven.', true);
  if (names.some(n => !n)) return catMsg('Vul bij elke categorie een naam in.', true);
  if (new Set(names).size < names.length) return catMsg('Twee categorieën hebben dezelfde naam.', true);
  const wait = gone.find(c => catN(c.k) && !c.to);
  if (wait) return catMsg(`Kies waar de taken van ${wait.l} naartoe gaan.`, true);
  catBusy = true; catState(); catMsg('Opslaan…');
  const used = new Set(cats.map(c => c.k).filter(Boolean)), out = {};
  keep.forEach((c, i) => {
    let k = c.k;
    if (!k) { const b = c.l.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '') || 'soort'; k = b; for (let n = 2; used.has(k); n++) k = b + n; used.add(k) }
    out[k] = {...(TAGS[k] || {}), l: c.l.trim(), c: c.c, o: i};
  });
  let bad = false;
  for (const c of gone) { if (!c.to) continue; const {error} = await T().update({tag: c.to}).eq('tag', c.k); if (error) { bad = true; break } }
  if (!bad) { const {error} = await sb.from('settings').upsert({key: 'tags', value: out}); bad = !!error }
  catBusy = false;
  if (bad) { catState(); later('tasks'); return catMsg('Opslaan lukte niet. Probeer het nog eens.', true) }
  catDirty = false; await Promise.all([load('tasks'), load('settings')]); openCats(); render(); catMsg('Opgeslagen');
}
$('#catrows').addEventListener('input', e => {
  const li = e.target.closest('.cat'), k = e.target.dataset.c; if (!li || !['c', 'l', 'to'].includes(k)) return;
  cats[+li.dataset.i][k] = e.target.value; catDirty = true; catMsg('Nog niet opgeslagen'); catState();
});
$('#catrows').addEventListener('click', e => {
  const b = e.target.closest('button[data-c]'); if (!b || catBusy) return;
  const i = +b.closest('.cat').dataset.i, c = cats[i];
  if (b.dataset.c === 'del') { if (c.k) c.del = true; else cats.splice(i, 1) } else c.del = false;
  catDirty = true; catMsg('Nog niet opgeslagen'); renderCats();
});
$('#catadd').addEventListener('click', () => {
  const pal = ['#5b7f2b', '#8a5a2b', '#3a5ba0', '#a8325e', '#4b6b6b', '#b08900'];
  cats.push({k: '', l: '', c: pal.find(x => !cats.some(c => c.c === x)) || '#8a8a8a', del: false, to: ''});
  catDirty = true; catMsg('Nog niet opgeslagen'); renderCats(); $('#catrows').lastElementChild.querySelector('.catl').focus();
});
$('#catreset').addEventListener('click', () => { catDirty = false; catMsg(''); openCats() });
$('#catform').addEventListener('submit', e => { e.preventDefault(); saveCats() });
$('#parade-admin-link').addEventListener('click', () => { if (isOwner()) { if (!catDirty) catMsg(''); openCats() } });
$('#catlink').addEventListener('click', () => { $('#parade-admin-link').click(); $('#parade-admin-dialog').scrollTop = 0 });

/* ---------- taakdetail: notities en foto's ---------- */
function openTask(id) { openT = id; $('#td').hidden = false; renderTask(true); }
let saving = Promise.resolve(true); /* laatste opslag in het taakscherm; de knop wacht hierop */
function closeTask() { openT = null; $('#td').hidden = true; }
function stateText(t) {
  if (t.done) return 'Klaar' + (t.done_at ? ' sinds ' + fmtDate(t.done_at) : '') + (t.done_by ? ` · gedaan door ${nameOf(t.done_by) || 'iemand'}, gecheckt door ${nameOf(t.checked_by) || 'iemand'}` : '');
  if (isPend(t)) { const r = rev[t.id]; return `${myReport(t) ? 'Jij meldde klaar' : 'Klaar gemeld door ' + (nameOf(r.member_id) || 'iemand')}${r.at ? ', ' + fmtDate(r.at) : ''} · wacht op check door een ander` }
  if (t.started_at) return `${nameOf(t.started_by) || 'Iemand'} is ermee bezig sinds ${fmtDate(t.started_at)}`;
  return '';
}
function renderTask(first) {
  if (!openT) return;
  const t = find(openT); if (!t) { closeTask(); return }
  const ae = document.activeElement; if (!first && ae && ['tdn', 'tdtext', 'tdwho', 'tdtag', 'tdmove'].includes(ae.id)) return;
  const f = byId[t.fig], g = tagOf(t.tag), own = canEdit(), pd = isPend(t), ps = photosOf(t);
  $('#tdsave').textContent = own ? 'Opslaan en sluiten' : 'Sluiten';
  $('#tdfig').textContent = f ? f.name : 'Taak'; $('#tdfig').dataset.fig = f ? f.id : '';
  const so = stOf(t), act = so === 'done' ? (own ? '<button class="btn sec" type="button" data-a="reopen">Weer openzetten</button>' : '')
    : so === 'pend' ? (canCheck(t) ? '<button class="btn" type="button" data-a="ok">Good to go</button><button class="btn sec" type="button" data-a="no">Nog niet</button>' : myReport(t) ? '<button class="btn sec" type="button" data-a="mark">Melding intrekken</button>' : '')
    : !canMark() ? '' : so === 'todo' ? '<button class="btn" type="button" data-a="start">Ik begin eraan</button><button class="btn sec" type="button" data-a="mark">Al klaar</button>'
    : '<button class="btn" type="button" data-a="mark">Klaar, ik heb het gedaan</button>';
  const back = so !== 'todo' && canTodo(t) ? '<button class="btn sec" type="button" data-a="todo">Terug naar te doen</button>' : '';
  const canDel = p => p.id && (canEdit() || (me && p.by === me.id));
  $('#tdb').innerHTML = `${own ? `<label class="tdl" id="tdt" for="tdtext">Taak</label><textarea id="tdtext" class="tdtext" maxlength="200" rows="2"></textarea>` : `<h2 class="tdt" id="tdt">${esc(t.text)}</h2>`}
    <p class="tdm"><span class="stp s-${stOf(t)}">${ST_L[stOf(t)]}</span>${own ? '' : ` <i class="dot" style="background:${esc(g.c)}"></i> ${esc(g.l)}${t.who && nameOf(t.who) ? ` · <b>${esc(nameOf(t.who))}</b>` : ''}`}${stateText(t) ? ' · ' + esc(stateText(t)) : ''}</p>
    ${t.done ? '' : own ? `<button class="alb${t.urgent ? ' on' : ''}" type="button" data-a="urg" aria-pressed="${!!t.urgent}">${I_AL}<span>${t.urgent ? 'Alarm staat aan · tik om uit te zetten' : 'Alarm: dit is super dringend'}</span></button>` : t.urgent ? `<p class="alb on">${I_AL}<span>Alarm: super dringend</span></p>` : ''}
    ${act || back ? `<div class="tda">${act}${back}</div>` : ''}
    ${own ? `<div class="tdsel"><label class="wide">Wie doet het<select id="tdwho" class="tdtag"><option value="">Niemand toegewezen</option>${members.map(m => `<option value="${esc(m.id)}"${m.id === t.who ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label><label>Soort werk<select id="tdtag" class="tdtag">${tagOpts(t)}</select></label><label>Figuur<select id="tdmove" class="tdtag">${figOpts(t)}</select></label></div>` : ''}
    <h3 class="tdh">Notities</h3>
    ${own ? `<textarea id="tdn" maxlength="2000" rows="4" placeholder="Waar ligt het, hoe moet het, waar moet je op letten…" aria-label="Notities"></textarea>` : t.notes ? `<p class="tdnote">${esc(t.notes)}</p>` : '<p class="small">Nog geen notities.</p>'}
    <h3 class="tdh">Foto's${ps.length ? ` (${ps.length})` : ''}</h3>
    ${ps.length ? `<div class="tdg">${ps.map((p, i) => `<div class="tdp"><button class="tph" type="button" data-i="${i}" data-ph="${esc(p.path)}" aria-label="Foto ${i + 1} groot bekijken"></button>${canDel(p) ? `<button class="tpx" type="button" data-del="${esc(p.id)}" aria-label="Foto verwijderen">${I_X}</button>` : ''}<small>${esc(p.lab || [nameOf(p.by), p.created_at ? fmtDate(p.created_at) : ''].filter(Boolean).join(', '))}</small></div>`).join('')}</div>` : '<p class="small">Nog geen foto\'s. Voeg een foto toe van hoe het er nu bij staat, of een schets.</p>'}
    ${canMark() || canEdit() ? `<button class="btn sec tdadd" type="button" id="tdadd">${I_CAM}<span>Foto's toevoegen</span></button>` : ''}
    ${own ? '<div class="tddel"><button class="btn sec" type="button" data-a="del">Taak verwijderen</button></div>' : ''}`;
  const n = $('#tdn'); if (n) n.value = t.notes || '';
  const x = $('#tdtext'); if (x) x.value = t.text;
  signPhotos();
}
function showPhoto(t, i) {
  const ps = photosOf(t), p = ps[i]; if (!p) return; const u = urls[p.path];
  showLb({html: u ? `<img src="${esc(u)}" alt="">` : '', title: t.text, text: `Foto ${i + 1} van ${ps.length}` + (p.lab ? ' · ' + p.lab : ''),
    buttons: ps.length > 1 ? [{label: 'Vorige', sec: true, fn: () => showPhoto(t, (i - 1 + ps.length) % ps.length)}, {label: 'Volgende', fn: () => showPhoto(t, (i + 1) % ps.length)}] : []});
}
$('#tdx').addEventListener('click', closeTask);
$('#tdsave').addEventListener('click', async e => {
  const b = e.currentTarget, id = openT; if (!canEdit()) { closeTask(); return }
  const ae = document.activeElement; if (ae && ae !== b && $('#tdb').contains(ae)) ae.blur();
  b.disabled = true; let ok = await saving; saving = Promise.resolve(true);
  const t = openT === id && find(id); if (t) { saveText(t); ok = await saving; saving = Promise.resolve(true) } /* mislukte poging opnieuw */
  b.disabled = false;
  if (ok && openT === id) { closeTask(); toast('Opgeslagen') }
});
$('#td').addEventListener('error', e => { if (e.target.tagName === 'IMG') { const b = e.target.closest('.tph'); if (b) { b.classList.add('broken'); e.target.remove() } } }, true);
$('#td').addEventListener('click', async e => {
  if (e.target.id === 'td') { closeTask(); return }
  const t = openT && find(openT); if (!t) return;
  if (e.target.closest('#tdfig')) { const id = $('#tdfig').dataset.fig; closeTask(); if (id) select(id, {scroll: true}); return }
  const ph = e.target.closest('.tph'); if (ph) { showPhoto(t, +ph.dataset.i); return }
  const del = e.target.closest('[data-del]');
  if (del) {
    const p = tph.find(x => x.id === del.dataset.del); if (!p) return;
    if (await run(sb.from('task_photos').delete().eq('id', p.id), 'Foto verwijderd')) {
      tph = tph.filter(x => x.id !== p.id);
      if (isOwner() && !tph.some(x => x.path === p.path) && !tasks.some(x => x.photo === p.path)) sb.storage.from(BUCKET).remove([p.path]);
      later('task_photos'); renderTask(true); render();
    }
    return;
  }
  if (e.target.closest('#tdadd')) { if (canMark() || canEdit()) $('#tdfile').click(); return }
  const a = e.target.closest('[data-a]'); if (!a) return;
  const k = a.dataset.a;
  if (k === 'mark' && canMark() && (!isPend(t) || myReport(t))) ops.mark(t);
  else if (k === 'start' && canMark()) ops.start(t);
  else if (k === 'todo' && canTodo(t)) ops.todo(t);
  else if (k === 'urg' && canEdit()) ops.urgent(t, !t.urgent);
  else if (k === 'del' && canEdit()) showLb({title: 'Taak verwijderen?', text: t.text, buttons: [{label: 'Ja, verwijderen', fn: () => { hideLb(); closeTask(); ops.del(t) }}]});
  else if (k === 'ok') ops.check(t);
  else if (k === 'no' && canCheck(t)) ops.reject(t);
  else if (k === 'reopen' && canEdit()) ops.reopen(t);
});
/* schrijft weg wat er in het taakscherm is veranderd */
const keep = p => { saving = Promise.all([saving, p]).then(a => a.every(Boolean)) };
function saveText(t) {
  const x = $('#tdtext'), n = $('#tdn'); if (!x || !n) return;
  const v = x.value.replace(/\s+/g, ' ').trim().slice(0, 200), w = n.value.trim().slice(0, 2000);
  if (!v) { x.value = t.text; toast('Een taak kan niet leeg zijn.') } else if (v !== t.text) keep(ops.edit(t, {text: v}));
  if (w !== (t.notes || '')) keep(ops.notes(t, w));
}
$('#td').addEventListener('change', e => {
  const t = openT && find(openT), id = e.target.id, v = e.target.value; if (!t || !canEdit()) return;
  if (id === 'tdtext' || id === 'tdn') { saveText(t); return }
  if (!['tdwho', 'tdtag', 'tdmove'].includes(id)) return;
  e.target.blur();
  if (id === 'tdwho' && v !== (t.who || '')) keep(ops.who(t, v));
  if (id === 'tdtag' && Object.hasOwn(TAGS, v) && v !== t.tag) keep(ops.edit(t, {tag: v}));
  if (id === 'tdmove' && v !== 'alles' && byId[v] && v !== t.fig) keep(ops.edit(t, {fig: v}));
});
$('#td').addEventListener('keydown', e => { if (e.target.id === 'tdtext' && e.key === 'Enter') { e.preventDefault(); e.target.blur() } });
$('#tdfile').addEventListener('change', async e => {
  const files = [...(e.target.files || [])], t = openT && find(openT); e.target.value = '';
  if (!files.length || !t || !(canMark() || canEdit())) return;
  let ok = 0;
  for (const [i, file] of files.entries()) {
    toast(files.length > 1 ? `Foto ${i + 1} van ${files.length} uploaden…` : 'Foto uploaden…');
    const s = await shrink(file, 1600); if (!s) continue;
    const path = `photos/${uid()}.jpg`;
    const up = await sb.storage.from(BUCKET).upload(path, s.blob, {contentType: 'image/jpeg', upsert: false});
    if (up.error) continue;
    const {error} = await sb.from('task_photos').insert({task_id: t.id, path}); if (!error) ok++;
  }
  toast(ok === files.length ? (ok > 1 ? `${ok} foto's toegevoegd` : 'Foto toegevoegd') : `${ok} van ${files.length} foto's toegevoegd. Probeer de rest nog eens.`);
  await load('task_photos'); render();
});

/* ---------- QR-codes ---------- */
function qrSvg(url) {
  if (typeof window.qrcode !== 'function') return '';
  const q = window.qrcode(0, 'Q'); q.addData(url); q.make();
  return q.createSvgTag({cellSize: 8, margin: 2, scalable: true});
}
const figUrl = id => `${baseUrl()}#${id}`;
$('#qrb').addEventListener('click', () => { const f = byId[sel] || ALL; showLb({html: `<div class="qr">${qrSvg(figUrl(f.id))}</div>`, title: f.name, text: `Scan om de takenlijst te openen:\n${figUrl(f.id)}`}) });
$('#qrall').addEventListener('click', () => {
  $('#qrgrid').innerHTML = [...FIGS, ALL].map(f => `<div class="qc" data-id="${esc(f.id)}">${qrSvg(figUrl(f.id))}<div class="nm"><span>${f.id === 'alles' ? '∑' : f.note || noteKid(f) ? '✎' : esc(f.n)}</span>${esc(f.name)}</div><small>Scan voor de takenlijst</small><button type="button">SVG voor laser</button></div>`).join('');
  $('#qrsheet').hidden = false;
});
$('#qrclose').addEventListener('click', () => { $('#qrsheet').hidden = true });
$('#qrprint').addEventListener('click', () => window.print());
$('#qrgrid').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const c = b.closest('.qc'), f = byId[c.dataset.id];
  const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n` + qrSvg(figUrl(f.id))], {type: 'image/svg+xml'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `qr-${f.note || noteKid(f) ? 'briefje' : String(f.n).padStart(2, '0')}-${f.id}.svg`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

/* ---------- ploeg (eigenaar) ---------- */
async function copy(text) { try { await navigator.clipboard.writeText(text); return true } catch (e) { return false } }
function invite(m) {
  const link = `${baseUrl()}?code=${encodeURIComponent(m.code)}`;
  const text = `Hoi ${m.name}! Hier is de bouwlijst van ${META.title || 'de wagen'}: ${link}\nTik op de link, dan ben je meteen ingelogd. Je code is ${m.code}.`;
  showLb({html: `<div class="qr">${qrSvg(link)}</div>`, title: `Uitnodiging voor ${m.name}`, text,
    buttons: [{label: 'Kopieer bericht', fn: async () => toast(await copy(text) ? 'Gekopieerd: plak het in WhatsApp' : 'Kopiëren lukte niet: selecteer de tekst zelf')}]});
}
$('#mems').addEventListener('click', async e => {
  const b = e.target.closest('button[data-a]'); if (!b || !isOwner()) return;
  const m = memList.find(x => x.id === b.closest('.mem').dataset.id); if (!m) return;
  const a = b.dataset.a;
  if (a === 'inv') invite(m);
  if (a === 'code') showLb({title: `Nieuwe code voor ${m.name}?`, text: 'De oude code en link werken dan niet meer, en de apparaten van deze persoon worden uitgelogd.', buttons: [{label: 'Ja, nieuwe code', fn: async () => { hideLb(); if (await run(sb.rpc('new_code', {p_id: m.id}))) { await loadMemList(); renderCrew(); invite(memList.find(x => x.id === m.id) || m) } }}]});
  if (a === 'del') showLb({title: `${m.name} verwijderen?`, text: 'Deze persoon kan daarna niet meer inloggen. Taken die aan hem of haar hingen, worden “niemand toegewezen”.', buttons: [{label: 'Verwijderen', fn: async () => { hideLb(); if (await run(sb.rpc('remove_member', {p_id: m.id}), `${m.name} verwijderd`)) { await loadMemList(); later('members'); later('tasks') } }}]});
});
$('#mems').addEventListener('change', async e => {
  const cb = e.target.closest('input[data-p]'); if (!cb || !isOwner()) return;
  const row = cb.closest('.mem'), m = memList.find(x => x.id === row.dataset.id); if (!m) return;
  let ps = [...row.querySelectorAll('input[data-p]')].filter(x => x.checked && !x.disabled).map(x => x.dataset.p);
  if (ps.includes('admin')) ps = ['admin', 'taken', 'melden', 'checken'];
  const {error} = await sb.rpc('set_perms', {p_id: m.id, p_perms: ps});
  if (error) toast(/admin/.test(error.message || '') ? 'Er moet minstens één admin blijven.' : 'Opslaan lukte niet.');
  else toast(`Rechten van ${m.name} bijgewerkt`);
  await loadMemList(); renderCrew(); later('members');
});
$('#madd').addEventListener('submit', async e => {
  e.preventDefault(); const n = $('#mn').value.trim().slice(0, 40); if (!n || !isOwner()) return;
  const pre = {ploeg: ['melden', 'checken'], melden: ['melden'], kijker: [], admin: ['admin', 'taken', 'melden', 'checken']}[$('#mr').value] || [];
  const {data, error} = await sb.rpc('add_member', {p_name: n, p_perms: pre});
  if (error) { toast('Toevoegen lukte niet.'); return }
  $('#mn').value = ''; await loadMemList(); later('members'); renderCrew();
  const m = memList.find(x => x.id === data); if (m) invite(m);
});

/* ---------- selectie en bediening ---------- */
function center() { const f = byId[sel], st = $('.stage'), at = f && (f.pin || f.note || (f.box && [f.box[0] + f.box[2] / 2, 0])); if (!at || st.scrollWidth <= st.clientWidth) return; st.scrollTo({left: Math.max(0, at[0] / W() * st.scrollWidth - st.clientWidth / 2), behavior: RM.matches ? 'auto' : 'smooth'}) }
function select(id, opt = {}) {
  if (!byId[id]) return;
  if (id !== sel) { tagF = ''; stF = '' }
  if ('tag' in opt) tagF = opt.tag;
  if ('st' in opt) stF = opt.st;
  sel = id; render(); center();
  try { history.replaceState(null, '', '#' + id) } catch (e) {}
  if (opt.scroll) { const p = $('#panel'); if (p.getBoundingClientRect().top > innerHeight * .55) p.scrollIntoView({behavior: RM.matches ? 'auto' : 'smooth', block: 'start'}) }
}
$('#hs').addEventListener('click', e => { const p = e.target.closest('.hs'); if (p) select(p.dataset.id, {scroll: true}) });
$('#pins').addEventListener('click', e => { const p = e.target.closest('.pin, .note'); if (p) select(p.dataset.id, {scroll: true}) });
$('#chips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) select(c.dataset.id) });
$('#frows').addEventListener('click', e => { const r = e.target.closest('.row'); if (r) select(r.dataset.id, {scroll: true}) });
$('#trows').addEventListener('click', e => { const r = e.target.closest('.row'); if (r) select('alles', {tag: r.dataset.tag, st: '', scroll: true}) });
$('#alarm').addEventListener('click', e => { const id = e.currentTarget.dataset.one; if (id && find(id)) { openTask(id); return } setPf(''); select('alles', {tag: '', st: 'urg', scroll: true}) });
$('#pend').addEventListener('click', () => select('alles', {tag: '', st: 'pend', scroll: true}));
$('#parade-link').addEventListener('click', () => select('optochten', {scroll: true}));
document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded) window.BouwParades.refresh() });
const setPf = v => { pf = v; try { localStorage.setItem('bouwlijst-pf', pf) } catch (e) {} };
$('#prows').addEventListener('click', e => { const r = e.target.closest('.row'); if (!r) return; const id = r.dataset.pid; setPf(pf === id ? '' : id); select('alles', {tag: '', st: '', scroll: true}); render() });
$('#tools').addEventListener('click', e => { const b = e.target.closest('.tg'); if (!b) return; tagF = b.dataset.tag; if (tagF) $('#ag').value = tagF; render() });
$('#tools2').addEventListener('click', e => { const b = e.target.closest('.tg'); if (!b) return; if (b.id === 'mine') { const on = pf !== me.id; setPf(on ? me.id : ''); if (on && sel !== 'alles') { select('alles', {tag: '', st: ''}); return } } else if (b.id === 'hd') hideDone = !hideDone; render() });
$('#tools2').addEventListener('change', e => { if (e.target.id === 'sf') { stF = e.target.value; render() } });
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== sel) select(h) });

const L = $('#list');
L.addEventListener('error', e => { if (e.target.tagName === 'IMG') { const b = e.target.closest('.pht'); if (b) b.classList.add('broken') } }, true);
L.addEventListener('change', e => {
  const li = e.target.closest('.task'), t = li && find(li.dataset.id); if (!t) return;
  if (e.target.classList.contains('who')) { if (canEdit()) ops.who(t, e.target.value); return }

});
L.addEventListener('click', e => {
  const li = e.target.closest('.task'); if (!li) return; const t = find(li.dataset.id); if (!t) return;
  const ph = e.target.closest('.pht');
  if (ph || e.target.closest('.tb')) { openTask(t.id); return }
  if (e.target.closest('.sb')) { step(t); return }
  if (e.target.closest('.cam')) { if (canMark()) { upFor = t.id; $('#file').click() } return }
  if (e.target.closest('.ok')) { ops.check(t); return }
  if (e.target.closest('.no')) { if (canCheck(t)) ops.reject(t); return }
  if (!canEdit()) return;
  if (e.target.closest('.x')) ops.del(t);
  else if (e.target.closest('.e')) openTask(t.id);
});
$('#add').addEventListener('submit', e => {
  e.preventDefault(); const text = $('#at').value.trim(); if (!text || !canEdit()) return;
  const fig = (sel === 'alles' || KIDS[sel]) ? $('#af').value : sel, max = Math.max(0, ...tasks.filter(t => t.fig === fig).map(t => t.sort || 0));
  const o = {fig, tag: $('#ag').value, text: text.slice(0, 200), sort: max + 10}; if (pf && pf !== '-') o.who = pf;
  ops.add(o); $('#at').value = '';
});

boot().catch(() => showLogin('Er ging iets mis bij het laden. Ververs de pagina.'));
})();
